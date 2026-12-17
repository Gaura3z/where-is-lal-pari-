import express, { type Request, type Response, type Router } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BookableBusServiceItem } from '../src/types/booking.ts';
import type { OrderedRouteStopInput } from '../src/types/liveEta.ts';
import type { BusLiveLocationRecord, TripStatus, TripStopEventRecord } from '../src/types/database.ts';
import { SupportedLanguage } from '../src/types/navigation.ts';
import type {
  AiChatHistoryTurn,
  AiProviderHealthStatus,
  AiProviderStatus,
  AiTravelAssistantChatResponse,
  CandidateBusService,
  ConnectingJourneyOption,
  PassengerJourneyPreferences,
  RecommendationScoringConfig,
  SmartRecommendationResponse,
  StaffAiAnalyticsRouteRow,
  StaffAiAnalyticsSnapshot,
} from '../src/types/aiRecommendation.ts';
import { evaluateTripLiveEta } from '../src/services/liveEtaEngine.ts';
import {
  buildAlternativeSuggestions,
  buildDelayAlert,
  buildDeterministicLocalizedSummary,
  DEFAULT_RECOMMENDATION_SCORING_CONFIG,
  findVerifiedConnectingJourneys,
  normalizePreferences,
  rankDirectBusServices,
} from '../src/services/recommendationEngine.ts';
import {
  GEMINI_RECOMMENDATION_MODEL,
  generateGroundedMsrtcAdvice,
  isGeminiConfigured,
} from './ai/geminiClient.ts';
import {
  enforceRateLimit,
  SlidingWindowRateLimiter,
} from './security/rateLimiter.ts';

const aiRecommendLimiter = new SlidingWindowRateLimiter(30, 60_000);
const aiChatLimiter = new SlidingWindowRateLimiter(20, 60_000);

export function sanitizePostgrestFilterValue(raw: string): string {
  return raw
    .replace(/[,()%*\\"'`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

interface AiRouterDeps {
  getClients: () => {
    userAuthClient: SupabaseClient;
    adminClient: SupabaseClient;
  } | null;
  extractBearerToken: (req: Request) => string;
}

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PNR_REGEX = /^MSRTC-[A-Z0-9]{6,12}$/;
const MOBILE_REGEX = /^[6-9]\d{9}$/;

const VALID_LANGUAGES = new Set<SupportedLanguage>([
  SupportedLanguage.English,
  SupportedLanguage.Marathi,
  SupportedLanguage.Hindi,
  SupportedLanguage.Gujarati,
  SupportedLanguage.Kannada,
  SupportedLanguage.Telugu,
]);

const ALLOWED_ANALYTICS_STAFF_ROLES = new Set([
  'corporation',
  'division',
  'depot_manager',
  'depot_operations',
]);

function normalizeLanguage(raw: unknown): SupportedLanguage {
  if (typeof raw === 'string' && VALID_LANGUAGES.has(raw as SupportedLanguage)) {
    return raw as SupportedLanguage;
  }
  return SupportedLanguage.English;
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function getTodayIsoDateIst(): string {
  const istMs = Date.now() + 330 * 60_000;
  const d = new Date(istMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isMissingSchemaError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  const msg = (error.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

async function loadScoringConfig(adminClient: SupabaseClient): Promise<RecommendationScoringConfig> {
  try {
    const { data, error } = await adminClient
      .from('ai_recommendation_config')
      .select('*')
      .eq('is_active', true)
      .eq('config_code', 'default')
      .maybeSingle();

    if (error || !data) {
      return { ...DEFAULT_RECOMMENDATION_SCORING_CONFIG };
    }

    return {
      availabilityWeight: Number(data.availability_weight ?? DEFAULT_RECOMMENDATION_SCORING_CONFIG.availabilityWeight),
      arrivalWeight: Number(data.arrival_weight ?? DEFAULT_RECOMMENDATION_SCORING_CONFIG.arrivalWeight),
      departurePreferenceWeight: Number(
        data.departure_preference_weight ?? DEFAULT_RECOMMENDATION_SCORING_CONFIG.departurePreferenceWeight
      ),
      durationWeight: Number(data.duration_weight ?? DEFAULT_RECOMMENDATION_SCORING_CONFIG.durationWeight),
      punctualityWeight: Number(data.punctuality_weight ?? DEFAULT_RECOMMENDATION_SCORING_CONFIG.punctualityWeight),
      directRouteBonus: Number(data.direct_route_bonus ?? DEFAULT_RECOMMENDATION_SCORING_CONFIG.directRouteBonus),
      significantDelayThresholdMinutes: Number(
        data.significant_delay_threshold_minutes ??
          DEFAULT_RECOMMENDATION_SCORING_CONFIG.significantDelayThresholdMinutes
      ),
      minTransferMinutes: Number(
        data.min_transfer_minutes ?? DEFAULT_RECOMMENDATION_SCORING_CONFIG.minTransferMinutes
      ),
      maxTransferMinutes: Number(
        data.max_transfer_minutes ?? DEFAULT_RECOMMENDATION_SCORING_CONFIG.maxTransferMinutes
      ),
    };
  } catch {
    return { ...DEFAULT_RECOMMENDATION_SCORING_CONFIG };
  }
}

/**
 * Enriches verified bookable direct services from Phase 10 RPC with live Phase 8
 * GPS coordinates, stop events, ETA calculations, and depot division IDs.
 * Strictly read-only — never mutates database state.
 */
async function enrichDirectServicesWithLiveEta(
  adminClient: SupabaseClient,
  rawServices: BookableBusServiceItem[]
): Promise<CandidateBusService[]> {
  if (rawServices.length === 0) return [];

  const dailyTripIds = rawServices
    .filter((s) => s.service_mode === 'daily_trip' && UUID_REGEX.test(s.trip_id))
    .map((s) => s.trip_id);
  const routeIds = Array.from(new Set(rawServices.map((s) => s.route_id)));
  const depotIds = Array.from(new Set(rawServices.map((s) => s.depot_id)));

  const [liveRes, eventsRes, stopsRes, depotsRes] = await Promise.all([
    dailyTripIds.length > 0
      ? adminClient.from('bus_live_locations').select('*').in('trip_id', dailyTripIds)
      : Promise.resolve({ data: [] }),
    dailyTripIds.length > 0
      ? adminClient.from('trip_stop_events').select('*').in('trip_id', dailyTripIds)
      : Promise.resolve({ data: [] }),
    routeIds.length > 0
      ? adminClient
          .from('route_stops')
          .select(
            'id, route_id, bus_stand_id, stop_sequence, distance_from_origin_km, scheduled_offset_minutes, bus_stands(code, name, city, latitude, longitude)'
          )
          .in('route_id', routeIds)
          .order('stop_sequence', { ascending: true })
      : Promise.resolve({ data: [] }),
    depotIds.length > 0
      ? adminClient.from('depots').select('id, division_id').in('id', depotIds)
      : Promise.resolve({ data: [] }),
  ]);

  const liveByTrip = new Map<string, BusLiveLocationRecord>();
  for (const row of (liveRes.data ?? []) as BusLiveLocationRecord[]) {
    liveByTrip.set(String(row.trip_id), row);
  }

  const eventsByTrip = new Map<string, TripStopEventRecord[]>();
  for (const evt of (eventsRes.data ?? []) as TripStopEventRecord[]) {
    const key = String(evt.trip_id);
    const list = eventsByTrip.get(key) ?? [];
    list.push(evt);
    eventsByTrip.set(key, list);
  }

  const stopsByRoute = new Map<string, OrderedRouteStopInput[]>();
  for (const rs of (stopsRes.data ?? []) as Array<Record<string, unknown>>) {
    const rId = String(rs.route_id);
    const stand = Array.isArray(rs.bus_stands)
      ? (rs.bus_stands[0] as Record<string, unknown> | undefined)
      : (rs.bus_stands as Record<string, unknown> | null);
    const list = stopsByRoute.get(rId) ?? [];
    list.push({
      route_stop_id: String(rs.id),
      bus_stand_id: String(rs.bus_stand_id),
      stand_code: String(stand?.code ?? ''),
      stand_name: String(stand?.name ?? ''),
      city: String(stand?.city ?? ''),
      stop_sequence: Number(rs.stop_sequence),
      distance_from_origin_km:
        rs.distance_from_origin_km !== null ? Number(rs.distance_from_origin_km) : null,
      scheduled_offset_minutes:
        rs.scheduled_offset_minutes !== null ? Number(rs.scheduled_offset_minutes) : null,
      latitude:
        stand?.latitude !== null && stand?.latitude !== undefined ? Number(stand.latitude) : null,
      longitude:
        stand?.longitude !== null && stand?.longitude !== undefined
          ? Number(stand.longitude)
          : null,
    });
    stopsByRoute.set(rId, list);
  }

  const divisionByDepot = new Map<string, string | null>();
  for (const d of (depotsRes.data ?? []) as Array<{ id: string; division_id: string | null }>) {
    divisionByDepot.set(String(d.id), d.division_id ? String(d.division_id) : null);
  }

  const nowMs = Date.now();

  return rawServices.map((item) => {
    const availableSeats =
      item.service_mode === 'daily_trip' && typeof item.total_seats === 'number'
        ? Math.max(0, item.total_seats - item.booked_seats_count - item.locked_seats_count)
        : null;

    const liveLocation = liveByTrip.get(item.trip_id) ?? null;
    const stopEvents = eventsByTrip.get(item.trip_id) ?? [];
    const routeStops = stopsByRoute.get(item.route_id) ?? [];

    const etaEval = evaluateTripLiveEta(
      {
        tripId: item.trip_id,
        tripCode: item.trip_code,
        journeyDate: item.journey_date,
        tripStatus: item.trip_status,
        scheduledDeparture: item.scheduled_departure,
        scheduledArrival: item.scheduled_arrival,
        actualDeparture: null,
        actualArrival: null,
        busId: item.bus_id,
        busRegistrationNumber: item.bus_registration_number,
        busTypeName: item.bus_type_name,
        depotName: item.depot_name,
        routeId: item.route_id,
        routeCode: item.route_code,
        routeName: item.route_name,
        routeDistanceKm: null,
        routeEstimatedDurationMinutes: item.duration_minutes,
        stops: routeStops,
        liveLocation,
        stopEvents,
        selectedBoardingStopId: item.boarding_stop_id,
        selectedDestinationStopId: item.dropping_stop_id,
        serviceMode: item.service_mode === 'daily_trip' ? 'scheduled_trip' : 'verified_timetable',
        serviceName: item.service_name,
        timetableCode: item.timetable_code,
        operatingDays: item.operating_days,
        isVerifiedTimetable: item.service_mode === 'verified_timetable',
      },
      nowMs
    );

    const destProgress = etaEval.routeProgress.find((s) => s.isSelectedDestination);
    const expectedArrival =
      destProgress?.expectedArrivalTime ??
      (typeof etaEval.estimatedDelayMinutes === 'number' &&
      etaEval.estimatedDelayMinutes > 0 &&
      Number.isFinite(Date.parse(item.scheduled_arrival))
        ? new Date(
            Date.parse(item.scheduled_arrival) + etaEval.estimatedDelayMinutes * 60_000
          ).toISOString()
        : item.scheduled_arrival);

    return {
      tripId: item.trip_id,
      tripCode: item.trip_code,
      journeyDate: item.journey_date,
      tripStatus: item.trip_status,
      serviceMode: item.service_mode,
      isBookable: item.is_bookable,
      busId: item.bus_id,
      busRegistrationNumber: item.bus_registration_number,
      busTypeName: item.bus_type_name,
      depotId: item.depot_id,
      depotName: item.depot_name,
      divisionId: divisionByDepot.get(item.depot_id) ?? null,
      routeId: item.route_id,
      routeCode: item.route_code,
      routeName: item.route_name,
      serviceName: item.service_name,
      boardingStopId: item.boarding_stop_id,
      boardingStandId: item.boarding_stand_id,
      boardingStandName: item.boarding_stand_name,
      droppingStopId: item.dropping_stop_id,
      droppingStandId: item.dropping_stand_id,
      droppingStandName: item.dropping_stand_name,
      scheduledDeparture: item.scheduled_departure,
      scheduledArrival: item.scheduled_arrival,
      expectedDeparture: etaEval.expectedBoardingArrivalTime ?? item.scheduled_departure,
      expectedArrival,
      durationMinutes: item.duration_minutes,
      totalSeats: item.total_seats,
      bookedSeatsCount: item.booked_seats_count,
      lockedSeatsCount: item.locked_seats_count,
      availableSeats,
      baseFareInr: item.base_fare_inr,
      reservationFeeInr: item.reservation_fee_inr,
      fareVerified: item.fare_verified,
      delayStatus: etaEval.delayStatus,
      estimatedDelayMinutes: etaEval.estimatedDelayMinutes,
      isLiveGpsActive: etaEval.gpsValidation.isValidLive,
      currentLocationLabel: etaEval.gpsValidation.isValidLive ? etaEval.currentLocationLabel : null,
      lastGpsUpdateTime: etaEval.lastGpsUpdateTime,
    };
  });
}

/**
 * Discovers verified 1-transfer connecting journeys from real database tables
 * ONLY when verified daily trips on `journeyDate` share an intermediate stand
 * with positive transfer window and confirmed seat availability.
 */
async function queryVerifiedConnectingJourneys(params: {
  adminClient: SupabaseClient;
  fromStandQuery: string;
  toStandQuery: string;
  journeyDate: string;
  minSeatsRequired: number;
  scoringConfig: RecommendationScoringConfig;
}): Promise<ConnectingJourneyOption[]> {
  const { adminClient, fromStandQuery, toStandQuery, journeyDate, minSeatsRequired, scoringConfig } =
    params;

  const safeFromQuery = sanitizePostgrestFilterValue(fromStandQuery);
  const safeToQuery = sanitizePostgrestFilterValue(toStandQuery);
  if (!safeFromQuery || !safeToQuery) {
    return [];
  }

  // 1. Resolve matching origin & destination bus stands
  const [fromStandsRes, toStandsRes] = await Promise.all([
    adminClient
      .from('bus_stands')
      .select('id, name, city, code')
      .or(`name.ilike.%${safeFromQuery}%,city.ilike.%${safeFromQuery}%,code.ilike.%${safeFromQuery}%`)
      .limit(10),
    adminClient
      .from('bus_stands')
      .select('id, name, city, code')
      .or(`name.ilike.%${safeToQuery}%,city.ilike.%${safeToQuery}%,code.ilike.%${safeToQuery}%`)
      .limit(10),
  ]);

  const fromStandIds = new Set((fromStandsRes.data ?? []).map((s) => String(s.id)));
  const toStandIds = new Set((toStandsRes.data ?? []).map((s) => String(s.id)));
  if (fromStandIds.size === 0 || toStandIds.size === 0) {
    return [];
  }

  // 2. Load active daily trips on journeyDate (excluding cancelled/completed)
  const { data: dayTrips, error: tripsErr } = await adminClient
    .from('trips')
    .select(
      'id, trip_code, journey_date, trip_status, scheduled_departure, scheduled_arrival, bus_id, route_id, depot_id, depots(name, division_id), routes(route_code, route_name, estimated_duration_minutes), buses(registration_number, capacity, bus_types(name, default_capacity))'
    )
    .eq('journey_date', journeyDate)
    .in('trip_status', ['scheduled', 'boarding', 'in_transit', 'delayed'])
    .limit(120);

  if (tripsErr || !dayTrips || dayTrips.length === 0) {
    return [];
  }

  const routeIds = Array.from(new Set(dayTrips.map((t) => String(t.route_id))));
  const tripIds = dayTrips.map((t) => String(t.id));

  const [stopsRes, bookedRes, locksRes] = await Promise.all([
    adminClient
      .from('route_stops')
      .select('id, route_id, bus_stand_id, stop_sequence, scheduled_offset_minutes, bus_stands(name)')
      .in('route_id', routeIds)
      .order('stop_sequence', { ascending: true }),
    adminClient
      .from('booking_passengers')
      .select('trip_id')
      .in('trip_id', tripIds)
      .in('passenger_status', ['reserved', 'confirmed']),
    adminClient
      .from('booking_seat_locks')
      .select('trip_id')
      .in('trip_id', tripIds)
      .eq('status', 'active')
      .gt('expires_at', new Date().toISOString()),
  ]);

  const bookedCountByTrip = new Map<string, number>();
  for (const row of bookedRes.data ?? []) {
    const k = String(row.trip_id);
    bookedCountByTrip.set(k, (bookedCountByTrip.get(k) ?? 0) + 1);
  }
  const lockedCountByTrip = new Map<string, number>();
  for (const row of locksRes.data ?? []) {
    const k = String(row.trip_id);
    lockedCountByTrip.set(k, (lockedCountByTrip.get(k) ?? 0) + 1);
  }

  interface RouteStopLite {
    id: string;
    busStandId: string;
    standName: string;
    stopSequence: number;
    offsetMinutes: number | null;
  }

  const stopsByRoute = new Map<string, RouteStopLite[]>();
  for (const rs of (stopsRes.data ?? []) as Array<Record<string, unknown>>) {
    const rId = String(rs.route_id);
    const standObj = Array.isArray(rs.bus_stands)
      ? (rs.bus_stands[0] as { name?: string } | undefined)
      : (rs.bus_stands as { name?: string } | null);
    const list = stopsByRoute.get(rId) ?? [];
    list.push({
      id: String(rs.id),
      busStandId: String(rs.bus_stand_id),
      standName: standObj?.name ?? 'MSRTC Stand',
      stopSequence: Number(rs.stop_sequence),
      offsetMinutes:
        rs.scheduled_offset_minutes !== null ? Number(rs.scheduled_offset_minutes) : null,
    });
    stopsByRoute.set(rId, list);
  }

  const firstLegCandidates: CandidateBusService[] = [];
  const secondLegCandidates: CandidateBusService[] = [];

  const estimateStopTime = (
    tripDepIso: string,
    tripArrIso: string,
    stop: RouteStopLite,
    totalStops: number,
    stopIdx: number
  ): string => {
    const depMs = Date.parse(tripDepIso);
    const arrMs = Date.parse(tripArrIso);
    if (!Number.isFinite(depMs)) return tripDepIso;
    if (typeof stop.offsetMinutes === 'number' && stop.offsetMinutes >= 0) {
      return new Date(depMs + stop.offsetMinutes * 60_000).toISOString();
    }
    if (Number.isFinite(arrMs) && arrMs > depMs && totalStops > 1) {
      return new Date(depMs + ((arrMs - depMs) * stopIdx) / (totalStops - 1)).toISOString();
    }
    return stopIdx === totalStops - 1 && Number.isFinite(arrMs) ? tripArrIso : tripDepIso;
  };

  for (const trip of dayTrips as Array<Record<string, unknown>>) {
    const routeId = String(trip.route_id);
    const stops = stopsByRoute.get(routeId) ?? [];
    if (stops.length < 2) continue;

    const depotObj = Array.isArray(trip.depots)
      ? (trip.depots[0] as { name?: string; division_id?: string | null } | undefined)
      : (trip.depots as { name?: string; division_id?: string | null } | null);
    const routeObj = Array.isArray(trip.routes)
      ? (trip.routes[0] as { route_code?: string; route_name?: string; estimated_duration_minutes?: number | null } | undefined)
      : (trip.routes as { route_code?: string; route_name?: string; estimated_duration_minutes?: number | null } | null);
    const busObj = Array.isArray(trip.buses)
      ? (trip.buses[0] as { registration_number?: string; capacity?: number | null; bus_types?: { name?: string; default_capacity?: number | null } | Array<{ name?: string; default_capacity?: number | null }> | null } | undefined)
      : (trip.buses as { registration_number?: string; capacity?: number | null; bus_types?: { name?: string; default_capacity?: number | null } | Array<{ name?: string; default_capacity?: number | null }> | null } | null);
    const btObj = busObj?.bus_types
      ? Array.isArray(busObj.bus_types)
        ? busObj.bus_types[0]
        : busObj.bus_types
      : null;

    const totalSeats = Number(busObj?.capacity ?? btObj?.default_capacity ?? 44);
    const booked = bookedCountByTrip.get(String(trip.id)) ?? 0;
    const locked = lockedCountByTrip.get(String(trip.id)) ?? 0;
    const availableSeats = Math.max(0, totalSeats - booked - locked);
    const tripStatus = String(trip.trip_status) as TripStatus;
    const isBookable = ['scheduled', 'boarding'].includes(tripStatus) && availableSeats > 0;
    const tripDep = String(trip.scheduled_departure);
    const tripArr = String(trip.scheduled_arrival);

    const makeCandidate = (
      boardIdx: number,
      dropIdx: number
    ): CandidateBusService => {
      const bStop = stops[boardIdx];
      const dStop = stops[dropIdx];
      const segDep = estimateStopTime(tripDep, tripArr, bStop, stops.length, boardIdx);
      const segArr = estimateStopTime(tripDep, tripArr, dStop, stops.length, dropIdx);
      const dur = Math.max(1, Math.round((Date.parse(segArr) - Date.parse(segDep)) / 60_000));
      return {
        tripId: String(trip.id),
        tripCode: String(trip.trip_code),
        journeyDate: String(trip.journey_date),
        tripStatus,
        serviceMode: 'daily_trip',
        isBookable,
        busId: trip.bus_id ? String(trip.bus_id) : null,
        busRegistrationNumber: busObj?.registration_number ?? null,
        busTypeName: btObj?.name ?? null,
        depotId: String(trip.depot_id),
        depotName: depotObj?.name ?? 'MSRTC Depot',
        divisionId: depotObj?.division_id ?? null,
        routeId,
        routeCode: routeObj?.route_code ?? '',
        routeName: routeObj?.route_name ?? 'MSRTC Route',
        serviceName: null,
        boardingStopId: bStop.id,
        boardingStandId: bStop.busStandId,
        boardingStandName: bStop.standName,
        droppingStopId: dStop.id,
        droppingStandId: dStop.busStandId,
        droppingStandName: dStop.standName,
        scheduledDeparture: segDep,
        scheduledArrival: segArr,
        expectedArrival: segArr,
        durationMinutes: Number.isFinite(dur) ? dur : null,
        totalSeats,
        bookedSeatsCount: booked,
        lockedSeatsCount: locked,
        availableSeats,
        baseFareInr: null,
        reservationFeeInr: null,
        fareVerified: false,
        delayStatus: tripStatus === 'delayed' ? 'DELAYED' : 'LOCATION_UNAVAILABLE',
        estimatedDelayMinutes: null,
        isLiveGpsActive: false,
        currentLocationLabel: null,
        lastGpsUpdateTime: null,
      };
    };

    const fromIdx = stops.findIndex((s) => fromStandIds.has(s.busStandId));
    const toIdx = stops.findIndex((s) => toStandIds.has(s.busStandId));

    // Leg 1 candidates: trip stops at Origin, and continues to intermediate stands (not Destination)
    if (fromIdx >= 0 && (toIdx < 0 || toIdx < fromIdx)) {
      for (let j = fromIdx + 1; j < stops.length; j += 1) {
        if (!toStandIds.has(stops[j].busStandId)) {
          firstLegCandidates.push(makeCandidate(fromIdx, j));
        }
      }
    }

    // Leg 2 candidates: trip starts at intermediate stands (not Origin) and reaches Destination
    if (toIdx > 0 && (fromIdx < 0 || fromIdx > toIdx)) {
      for (let i = 0; i < toIdx; i += 1) {
        if (!fromStandIds.has(stops[i].busStandId)) {
          secondLegCandidates.push(makeCandidate(i, toIdx));
        }
      }
    }
  }

  return findVerifiedConnectingJourneys({
    firstLegCandidates,
    secondLegCandidates,
    minSeatsRequired,
    config: scoringConfig,
  });
}

async function logAnonymizedAnalyticsEvent(
  adminClient: SupabaseClient,
  payload: {
    eventType:
      | 'recommendation_search'
      | 'alternative_suggestion'
      | 'unavailable_route'
      | 'delay_alert'
      | 'connecting_journey'
      | 'assistant_chat';
    divisionId?: string | null;
    depotId?: string | null;
    routeId?: string | null;
    fromStand: string;
    toStand: string;
    journeyDate: string | null;
    language: SupportedLanguage;
    preferenceMode: PassengerJourneyPreferences['mode'];
    directServicesCount: number;
    availableServicesCount: number;
    alternativesCount: number;
    connectingCount: number;
    hadDelayedAlert: boolean;
    aiProviderStatus: AiProviderStatus;
  }
): Promise<void> {
  try {
    await adminClient.from('ai_recommendation_events').insert({
      event_type: payload.eventType,
      division_id: payload.divisionId ?? null,
      depot_id: payload.depotId ?? null,
      route_id: payload.routeId ?? null,
      from_stand: payload.fromStand.slice(0, 160),
      to_stand: payload.toStand.slice(0, 160),
      journey_date: payload.journeyDate && ISO_DATE_REGEX.test(payload.journeyDate)
        ? payload.journeyDate
        : null,
      language_code: payload.language,
      preference_mode: payload.preferenceMode,
      direct_services_count: Math.max(0, payload.directServicesCount),
      available_services_count: Math.max(0, payload.availableServicesCount),
      alternatives_count: Math.max(0, payload.alternativesCount),
      connecting_count: Math.max(0, payload.connectingCount),
      had_delayed_alert: payload.hadDelayedAlert,
      ai_provider_status: payload.aiProviderStatus,
    });
  } catch {
    // Non-blocking: analytics logging never interrupts passenger recommendations
  }
}

async function extractStandsFromFreeText(
  adminClient: SupabaseClient,
  message: string
): Promise<{ fromStand: string; toStand: string } | null> {
  const lower = message.toLowerCase();
  const { data: stands } = await adminClient
    .from('bus_stands')
    .select('name, city')
    .limit(200);

  if (!stands || stands.length === 0) return null;

  const matched: Array<{ name: string; index: number }> = [];
  const seenNames = new Set<string>();

  for (const s of stands as Array<{ name: string; city: string }>) {
    const candidates = [s.name, s.city]
      .filter((v) => typeof v === 'string' && v.trim().length >= 3)
      .map((v) => v.trim());

    for (const token of candidates) {
      const idx = lower.indexOf(token.toLowerCase());
      if (idx >= 0 && !seenNames.has(s.name)) {
        seenNames.add(s.name);
        matched.push({ name: s.name, index: idx });
        break;
      }
    }
  }

  matched.sort((a, b) => a.index - b.index);
  if (matched.length >= 2) {
    return {
      fromStand: matched[0].name,
      toStand: matched[1].name,
    };
  }
  return null;
}

async function executeRecommendationPipeline(params: {
  adminClient: SupabaseClient;
  fromStand: string;
  toStand: string;
  journeyDate: string;
  language: SupportedLanguage;
  preferences: PassengerJourneyPreferences;
  selectedTripId?: string | null;
  includeAiSummary: boolean;
}): Promise<SmartRecommendationResponse> {
  const {
    adminClient,
    fromStand,
    toStand,
    journeyDate,
    language,
    preferences,
    selectedTripId,
    includeAiSummary,
  } = params;

  const verifiedDataTimestamp = new Date().toISOString();
  const scoringConfig = await loadScoringConfig(adminClient);

  const { data: rpcData, error: rpcErr } = await adminClient.rpc('search_bookable_bus_services', {
    p_from_query: fromStand,
    p_to_query: toStand,
    p_journey_date: journeyDate,
  });

  if (rpcErr) {
    if (isMissingSchemaError(rpcErr)) {
      return {
        query: {
          fromStand,
          toStand,
          journeyDate,
          language,
          preferences,
          selectedTripId: selectedTripId ?? null,
        },
        verifiedDataTimestamp,
        schemaPending: true,
        directServicesCount: 0,
        eligibleServicesCount: 0,
        recommendedBuses: [],
        unavailableDirectServices: [],
        alternatives: [],
        connectingJourneys: [],
        delayAlert: null,
        summaryText:
          'Database schema migration is pending. Please apply Phase 10 and Phase 12 Supabase migrations.',
        aiProviderStatus: 'deterministic_only',
        aiModel: null,
        aiNotice: null,
        scoringConfig,
      };
    }
    throw new Error(rpcErr.message);
  }

  const rawServices = Array.isArray(rpcData) ? (rpcData as BookableBusServiceItem[]) : [];
  const enrichedCandidates = await enrichDirectServicesWithLiveEta(adminClient, rawServices);

  const { recommendedBuses, unavailableDirectServices } = rankDirectBusServices({
    candidates: enrichedCandidates,
    preferences,
    config: scoringConfig,
  });

  // Determine reference service for alternatives & delay detection
  const selectedCandidate = selectedTripId
    ? enrichedCandidates.find((c) => c.tripId === selectedTripId) ?? null
    : null;
  const firstDelayedCandidate =
    enrichedCandidates.find(
      (c) =>
        c.tripStatus === 'delayed' ||
        (c.delayStatus === 'DELAYED' &&
          typeof c.estimatedDelayMinutes === 'number' &&
          c.estimatedDelayMinutes >= scoringConfig.significantDelayThresholdMinutes)
    ) ?? null;
  const firstUnavailableCandidate = unavailableDirectServices[0]?.service ?? null;

  const referenceService =
    selectedCandidate ?? firstDelayedCandidate ?? firstUnavailableCandidate ?? null;

  const alternatives = referenceService
    ? buildAlternativeSuggestions({
        referenceService,
        recommendedBuses,
        config: scoringConfig,
      })
    : recommendedBuses.length > 1
      ? buildAlternativeSuggestions({
          referenceService: recommendedBuses[0].service,
          recommendedBuses,
          config: scoringConfig,
        })
      : [];

  const delayAlert = buildDelayAlert({
    affectedService: selectedCandidate ?? firstDelayedCandidate,
    alternatives,
    config: scoringConfig,
  });

  // Only search verified connecting journeys if direct services are unavailable/empty and passenger allows transfers
  const connectingJourneys =
    !preferences.directOnly && recommendedBuses.length === 0
      ? await queryVerifiedConnectingJourneys({
          adminClient,
          fromStandQuery: fromStand,
          toStandQuery: toStand,
          journeyDate,
          minSeatsRequired: preferences.minSeatsRequired,
          scoringConfig,
        })
      : [];

  const deterministicSummary = buildDeterministicLocalizedSummary({
    language,
    fromStand,
    toStand,
    journeyDate,
    recommendedBuses,
    unavailableDirectServices,
    alternatives,
    connectingJourneys,
    delayAlert,
  });

  let summaryText = deterministicSummary;
  let aiProviderStatus: AiProviderStatus = 'deterministic_only';
  let aiModel: string | null = null;
  let aiNotice: string | null = null;

  if (includeAiSummary) {
    const compactContext = {
      query: { fromStand, toStand, journeyDate, preferenceMode: preferences.mode, departureWindow: preferences.departureWindow },
      recommendedBuses: recommendedBuses.slice(0, 4).map((r) => ({
        rank: r.rank,
        busNumber: r.service.busRegistrationNumber,
        tripCode: r.service.tripCode,
        busType: r.service.busTypeName,
        routeName: r.service.routeName,
        depotName: r.service.depotName,
        scheduledDeparture: r.service.scheduledDeparture,
        expectedArrival: r.service.expectedArrival ?? r.service.scheduledArrival,
        durationMinutes: r.service.durationMinutes,
        availableSeats: r.service.availableSeats,
        fareInr: r.service.fareVerified ? r.service.baseFareInr : null,
        delayStatus: r.service.delayStatus,
        estimatedDelayMinutes: r.service.estimatedDelayMinutes,
        explanation: r.explanation,
      })),
      unavailableDirectServicesCount: unavailableDirectServices.length,
      alternatives: alternatives.slice(0, 3).map((a) => ({
        busNumber: a.service.busRegistrationNumber,
        tripCode: a.service.tripCode,
        availableSeats: a.availableSeats,
        expectedArrival: a.expectedArrival,
        explanation: a.explanation,
      })),
      connectingJourneys: connectingJourneys.slice(0, 2).map((c) => ({
        transferStand: c.transferStandName,
        layoverMinutes: c.layoverMinutes,
        totalTravelMinutes: c.totalTravelMinutes,
        explanation: c.explanation,
      })),
      delayAlert,
    };

    const aiRes = await generateGroundedMsrtcAdvice({
      language,
      userPrompt: `Summarize the best verified MSRTC bus recommendation from ${fromStand} to ${toStand} on ${journeyDate} according to the passenger's preference (${preferences.mode}). Mention any delay alert, verified alternatives, or verified connecting journey if applicable.`,
      verifiedContextJson: compactContext,
    });

    if (aiRes.ok && aiRes.text) {
      summaryText = aiRes.text;
      aiProviderStatus = 'gemini_live';
      aiModel = aiRes.model;
      aiNotice = null;
    } else {
      summaryText = deterministicSummary;
      aiProviderStatus = 'unavailable_fallback';
      aiModel = aiRes.model;
      aiNotice = aiRes.notice;
    }
  }

  // Log anonymized analytics event (strictly ZERO passenger PII)
  const primaryService = recommendedBuses[0]?.service ?? enrichedCandidates[0] ?? null;
  const eventType =
    recommendedBuses.length === 0 && connectingJourneys.length > 0
      ? 'connecting_journey'
      : recommendedBuses.length === 0
        ? 'unavailable_route'
        : delayAlert
          ? 'delay_alert'
          : alternatives.length > 0 && (Boolean(selectedTripId) || unavailableDirectServices.length > 0)
            ? 'alternative_suggestion'
            : 'recommendation_search';

  void logAnonymizedAnalyticsEvent(adminClient, {
    eventType,
    divisionId: primaryService?.divisionId ?? null,
    depotId: primaryService?.depotId ?? null,
    routeId: primaryService?.routeId ?? null,
    fromStand,
    toStand,
    journeyDate,
    language,
    preferenceMode: preferences.mode,
    directServicesCount: enrichedCandidates.length,
    availableServicesCount: recommendedBuses.length,
    alternativesCount: alternatives.length,
    connectingCount: connectingJourneys.length,
    hadDelayedAlert: Boolean(delayAlert),
    aiProviderStatus,
  });

  return {
    query: {
      fromStand,
      toStand,
      journeyDate,
      language,
      preferences,
      selectedTripId: selectedTripId ?? null,
    },
    verifiedDataTimestamp,
    schemaPending: false,
    directServicesCount: enrichedCandidates.length,
    eligibleServicesCount: recommendedBuses.length,
    recommendedBuses,
    unavailableDirectServices,
    alternatives,
    connectingJourneys,
    delayAlert,
    summaryText,
    aiProviderStatus,
    aiModel,
    aiNotice,
    scoringConfig,
  };
}

export function createAiRecommendationRouter(deps: AiRouterDeps): Router {
  const router = express.Router();

  // ---------------------------------------------------------------------------
  // 1. Non-sensitive AI Provider Status Check
  //    GET /api/ai/status
  // ---------------------------------------------------------------------------
  router.get('/status', (_req: Request, res: Response) => {
    const configured = isGeminiConfigured();
    const payload: AiProviderHealthStatus = configured
      ? {
          geminiConfigured: true,
          activeModel: GEMINI_RECOMMENDATION_MODEL,
          fallbackEnabled: true,
          statusMessage:
            'AI Travel Assistant is connected to the server-side Gemini recommendation advisor with verified MSRTC data grounding.',
        }
      : {
          geminiConfigured: false,
          activeModel: null,
          fallbackEnabled: true,
          statusMessage:
            'Server GEMINI_API_KEY is not configured. Smart bus recommendations operate in verified deterministic fallback mode using live MSRTC database data.',
        };
    res.status(200).json(payload);
  });

  // ---------------------------------------------------------------------------
  // 2. Smart Bus Recommendations + Alternatives + Connecting Journeys + Delay Alert
  //    POST /api/ai/recommend
  // ---------------------------------------------------------------------------
  router.post('/recommend', async (req: Request, res: Response) => {
    if (
      !enforceRateLimit(
        aiRecommendLimiter,
        req,
        res,
        'ai-recommend',
        'Too many recommendation searches. Please wait a moment and try again.'
      )
    ) {
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const fromStand = sanitizeText(body.fromStand, 120);
    const toStand = sanitizeText(body.toStand, 120);
    const journeyDate = sanitizeText(body.journeyDate, 20) || getTodayIsoDateIst();
    const language = normalizeLanguage(body.language);
    const preferences = normalizePreferences(
      (body.preferences ?? {}) as Partial<PassengerJourneyPreferences>
    );
    const selectedTripId =
      typeof body.selectedTripId === 'string' && UUID_REGEX.test(body.selectedTripId.trim())
        ? body.selectedTripId.trim()
        : null;
    const includeAiSummary = body.includeAiSummary !== false;

    if (!fromStand || !toStand) {
      res.status(400).json({
        error: 'Both From bus stand and To bus stand are required for smart bus recommendations.',
      });
      return;
    }
    if (fromStand.toLowerCase() === toStand.toLowerCase()) {
      res.status(400).json({
        error: 'Origin and destination bus stands must be different.',
      });
      return;
    }
    if (!ISO_DATE_REGEX.test(journeyDate)) {
      res.status(400).json({
        error: 'Enter a valid journey date in YYYY-MM-DD format.',
      });
      return;
    }

    const clients = deps.getClients();
    if (!clients) {
      res.status(503).json({
        error: 'Smart recommendation backend requires server-side Supabase configuration.',
      });
      return;
    }

    try {
      const result = await executeRecommendationPipeline({
        adminClient: clients.adminClient,
        fromStand,
        toStand,
        journeyDate,
        language,
        preferences,
        selectedTripId,
        includeAiSummary,
      });
      res.status(200).json(result);
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to compute smart bus recommendations right now.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Multilingual AI Travel Assistant Chat (Strictly Grounded & Read-Only)
  //    POST /api/ai/chat
  // ---------------------------------------------------------------------------
  router.post('/chat', async (req: Request, res: Response) => {
    if (
      !enforceRateLimit(
        aiChatLimiter,
        req,
        res,
        'ai-chat',
        'Too many travel assistant messages. Please wait a moment before sending another question.'
      )
    ) {
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const message = sanitizeText(body.message, 800);
    const language = normalizeLanguage(body.language);
    let fromStand = sanitizeText(body.fromStand, 120);
    let toStand = sanitizeText(body.toStand, 120);
    let journeyDate = sanitizeText(body.journeyDate, 20) || getTodayIsoDateIst();
    const preferences = normalizePreferences(
      (body.preferences ?? {}) as Partial<PassengerJourneyPreferences>
    );
    let selectedTripId =
      typeof body.selectedTripId === 'string' && UUID_REGEX.test(body.selectedTripId.trim())
        ? body.selectedTripId.trim()
        : null;
    const pnrNumber = sanitizeText(body.pnrNumber, 24).toUpperCase();
    const contactMobile =
      typeof body.contactMobile === 'string' ? body.contactMobile.replace(/\D/g, '') : '';

    if (message.length < 2) {
      res.status(400).json({
        error: 'Please enter a travel question for the AI Travel Assistant.',
      });
      return;
    }
    if (journeyDate && !ISO_DATE_REGEX.test(journeyDate)) {
      res.status(400).json({ error: 'Invalid journey date format. Use YYYY-MM-DD.' });
      return;
    }

    const history: AiChatHistoryTurn[] = Array.isArray(body.history)
      ? body.history
          .slice(-6)
          .filter(
            (item): item is AiChatHistoryTurn =>
              Boolean(item) &&
              typeof item === 'object' &&
              ((item as Record<string, unknown>).role === 'user' ||
                (item as Record<string, unknown>).role === 'assistant') &&
              typeof (item as Record<string, unknown>).text === 'string'
          )
          .map((item) => ({
            role: item.role,
            text: sanitizeText(item.text, 600),
          }))
      : [];

    const clients = deps.getClients();
    if (!clients) {
      res.status(503).json({
        error: 'AI Travel Assistant requires server-side Supabase configuration.',
      });
      return;
    }

    const { adminClient } = clients;
    const verifiedDataTimestamp = new Date().toISOString();

    try {
      // Optional strictly read-only booked-trip check (requires BOTH PNR + registered mobile)
      let bookedTripContext: AiTravelAssistantChatResponse['bookedTripContext'] = null;
      if (pnrNumber && contactMobile) {
        if (!PNR_REGEX.test(pnrNumber) || !MOBILE_REGEX.test(contactMobile)) {
          res.status(400).json({
            error:
              'To check a booked bus delay, enter both a valid PNR (MSRTC-...) and your registered 10-digit mobile number.',
          });
          return;
        }

        const { data: bookingRow } = await adminClient
          .from('bookings')
          .select(
            'pnr_number, trip_id, journey_date, boarding_stand_name, dropping_stand_name, booking_status'
          )
          .eq('pnr_number', pnrNumber)
          .eq('contact_mobile', contactMobile)
          .maybeSingle();

        if (bookingRow) {
          if (!fromStand) fromStand = String(bookingRow.boarding_stand_name);
          if (!toStand) toStand = String(bookingRow.dropping_stand_name);
          journeyDate = String(bookingRow.journey_date);
          selectedTripId = String(bookingRow.trip_id);

          const { data: tripRow } = await adminClient
            .from('trips')
            .select(
              'trip_status, buses(registration_number), routes(route_name)'
            )
            .eq('id', bookingRow.trip_id)
            .maybeSingle();

          const busObj = tripRow?.buses
            ? Array.isArray(tripRow.buses)
              ? (tripRow.buses[0] as { registration_number?: string } | undefined)
              : (tripRow.buses as { registration_number?: string } | null)
            : null;
          const routeObj = tripRow?.routes
            ? Array.isArray(tripRow.routes)
              ? (tripRow.routes[0] as { route_name?: string } | undefined)
              : (tripRow.routes as { route_name?: string } | null)
            : null;

          bookedTripContext = {
            pnrNumber: String(bookingRow.pnr_number),
            routeName: routeObj?.route_name ?? `${fromStand} → ${toStand}`,
            busRegistrationNumber: busObj?.registration_number ?? null,
            journeyDate,
            tripStatus: (tripRow?.trip_status ?? 'scheduled') as TripStatus,
            delayStatus: tripRow?.trip_status === 'delayed' ? 'DELAYED' : 'LOCATION_UNAVAILABLE',
            estimatedDelayMinutes: null,
            bookingUntouchedNotice:
              'Advisory only: The AI Travel Assistant cannot cancel or modify your booking.',
          };
        }
      }

      // If passenger didn't fill From/To inputs, try matching verified DB bus stands from the question
      if ((!fromStand || !toStand) && message.length >= 4) {
        const extracted = await extractStandsFromFreeText(adminClient, message);
        if (extracted) {
          if (!fromStand) fromStand = extracted.fromStand;
          if (!toStand) toStand = extracted.toStand;
        }
      }

      let recommendationSnapshot: SmartRecommendationResponse | null = null;
      if (fromStand && toStand && fromStand.toLowerCase() !== toStand.toLowerCase()) {
        recommendationSnapshot = await executeRecommendationPipeline({
          adminClient,
          fromStand,
          toStand,
          journeyDate,
          language,
          preferences,
          selectedTripId,
          includeAiSummary: false, // Chat endpoint generates a single tailored Gemini reply below
        });

        // Sync live Phase 8 delay into bookedTripContext if matched
        if (bookedTripContext && selectedTripId) {
          const matchedOption =
            recommendationSnapshot.recommendedBuses.find(
              (r) => r.service.tripId === selectedTripId
            ) ??
            recommendationSnapshot.unavailableDirectServices.find(
              (r) => r.service.tripId === selectedTripId
            );
          if (matchedOption) {
            bookedTripContext.delayStatus = matchedOption.service.delayStatus;
            bookedTripContext.estimatedDelayMinutes = matchedOption.service.estimatedDelayMinutes;
          }
        }
      }

      const verifiedContextForAi: Record<string, unknown> = {
        verifiedDataTimestamp,
        selectedLanguage: language,
        hasRouteQuery: Boolean(recommendationSnapshot),
        routeQuery: recommendationSnapshot?.query ?? null,
        bookedTripContext,
        recommendedBuses:
          recommendationSnapshot?.recommendedBuses.slice(0, 5).map((r) => ({
            rank: r.rank,
            busRegistrationNumber: r.service.busRegistrationNumber,
            tripCode: r.service.tripCode,
            busTypeName: r.service.busTypeName,
            routeName: r.service.routeName,
            depotName: r.service.depotName,
            boardingStand: r.service.boardingStandName,
            droppingStand: r.service.droppingStandName,
            scheduledDeparture: r.service.scheduledDeparture,
            expectedArrival: r.service.expectedArrival ?? r.service.scheduledArrival,
            durationMinutes: r.service.durationMinutes,
            availableSeats: r.service.availableSeats,
            totalSeats: r.service.totalSeats,
            fareInr: r.service.fareVerified ? r.service.baseFareInr : null,
            fareVerified: r.service.fareVerified,
            delayStatus: r.service.delayStatus,
            estimatedDelayMinutes: r.service.estimatedDelayMinutes,
            isLiveGpsActive: r.service.isLiveGpsActive,
            currentLocationLabel: r.service.currentLocationLabel,
            reason: r.explanation,
          })) ?? [],
        unavailableDirectServices:
          recommendationSnapshot?.unavailableDirectServices.slice(0, 4).map((u) => ({
            busRegistrationNumber: u.service.busRegistrationNumber,
            tripCode: u.service.tripCode,
            ineligibleReason: u.ineligibleReason,
            scheduledDeparture: u.service.scheduledDeparture,
          })) ?? [],
        alternatives:
          recommendationSnapshot?.alternatives.slice(0, 4).map((a) => ({
            busRegistrationNumber: a.service.busRegistrationNumber,
            tripCode: a.service.tripCode,
            alternativeType: a.alternativeType,
            availableSeats: a.availableSeats,
            expectedArrival: a.expectedArrival,
            additionalTravelMinutes: a.additionalTravelMinutes,
            explanation: a.explanation,
          })) ?? [],
        connectingJourneys:
          recommendationSnapshot?.connectingJourneys.slice(0, 2).map((c) => ({
            transferStandName: c.transferStandName,
            layoverMinutes: c.layoverMinutes,
            totalTravelMinutes: c.totalTravelMinutes,
            combinedFareInr: c.combinedFareInr,
            explanation: c.explanation,
          })) ?? [],
        delayAlert: recommendationSnapshot?.delayAlert ?? null,
        guidanceWhenNoRouteProvided:
          !recommendationSnapshot
            ? 'Ask the passenger to select or mention their From bus stand, To bus stand, and journey date so verified MSRTC services, live delays, and seat availability can be checked.'
            : null,
      };

      const aiRes = await generateGroundedMsrtcAdvice({
        language,
        userPrompt: message,
        verifiedContextJson: verifiedContextForAi,
        history,
      });

      let reply: string;
      let aiProviderStatus: AiProviderStatus;
      let aiNotice: string | null = null;

      if (aiRes.ok && aiRes.text) {
        reply = aiRes.text;
        aiProviderStatus = 'gemini_live';
      } else {
        aiProviderStatus = 'unavailable_fallback';
        aiNotice = aiRes.notice;
        if (recommendationSnapshot) {
          reply = recommendationSnapshot.summaryText;
        } else {
          reply = buildNoRouteGuidanceFallback(language);
        }
      }

      // Log anonymized assistant usage (never stores message text or PII)
      const primary = recommendationSnapshot?.recommendedBuses[0]?.service ?? null;
      void logAnonymizedAnalyticsEvent(adminClient, {
        eventType: 'assistant_chat',
        divisionId: primary?.divisionId ?? null,
        depotId: primary?.depotId ?? null,
        routeId: primary?.routeId ?? null,
        fromStand: fromStand || 'Unspecified',
        toStand: toStand || 'Unspecified',
        journeyDate: fromStand && toStand ? journeyDate : null,
        language,
        preferenceMode: preferences.mode,
        directServicesCount: recommendationSnapshot?.directServicesCount ?? 0,
        availableServicesCount: recommendationSnapshot?.eligibleServicesCount ?? 0,
        alternativesCount: recommendationSnapshot?.alternatives.length ?? 0,
        connectingCount: recommendationSnapshot?.connectingJourneys.length ?? 0,
        hadDelayedAlert: Boolean(recommendationSnapshot?.delayAlert),
        aiProviderStatus,
      });

      const responsePayload: AiTravelAssistantChatResponse = {
        reply,
        verifiedDataTimestamp,
        language,
        aiProviderStatus,
        aiModel: aiRes.model,
        aiNotice,
        recommendationSnapshot,
        bookedTripContext,
      };

      res.status(200).json(responsePayload);
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to process your travel assistant request right now.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Role-Scoped Staff AI Recommendation Analytics (ZERO Passenger PII)
  //    GET /api/ai/staff/analytics
  // ---------------------------------------------------------------------------
  router.get('/staff/analytics', async (req: Request, res: Response) => {
    const clients = deps.getClients();
    if (!clients) {
      res.status(503).json({ error: 'Server-side Supabase configuration is required.' });
      return;
    }

    const token = deps.extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Staff authentication token is required.' });
      return;
    }

    const { userAuthClient, adminClient } = clients;
    const { data: authData, error: authErr } = await userAuthClient.auth.getUser(token);
    if (authErr || !authData.user) {
      res.status(401).json({ error: 'Invalid or expired staff authentication session.' });
      return;
    }

    const { data: profileRow } = await adminClient
      .from('profiles')
      .select('id, status, division_id, depot_id, roles(code)')
      .eq('id', authData.user.id)
      .maybeSingle();

    const rawRoles = profileRow?.roles as
      | { code?: string }
      | Array<{ code?: string }>
      | null
      | undefined;
    const roleObj = Array.isArray(rawRoles) ? rawRoles[0] : rawRoles;
    const roleCode = roleObj?.code ?? '';

    if (!profileRow || profileRow.status !== 'active' || !ALLOWED_ANALYTICS_STAFF_ROLES.has(roleCode)) {
      res.status(403).json({
        error:
          'Only authorized Corporation, Division, Depot Manager, or Depot Operations staff may view AI recommendation analytics.',
      });
      return;
    }

    // Determine exact allowed scope per MSRTC hierarchy
    let allowedDepotIds: string[] | null = null;
    let allowedDivisionId: string | null = null;

    if (roleCode === 'depot_manager' || roleCode === 'depot_operations') {
      if (!profileRow.depot_id) {
        res.status(403).json({ error: 'Depot staff account is missing an assigned depot.' });
        return;
      }
      allowedDepotIds = [String(profileRow.depot_id)];
    } else if (roleCode === 'division') {
      if (!profileRow.division_id) {
        res.status(403).json({ error: 'Division staff account is missing an assigned division.' });
        return;
      }
      allowedDivisionId = String(profileRow.division_id);
      const { data: divDepots } = await adminClient
        .from('depots')
        .select('id')
        .eq('division_id', allowedDivisionId);
      allowedDepotIds = (divDepots ?? []).map((d) => String(d.id));
    }

    const fetchedAt = new Date().toISOString();
    const scoringConfig = await loadScoringConfig(adminClient);

    let eventsQuery = adminClient
      .from('ai_recommendation_events')
      .select(
        'event_type, division_id, depot_id, from_stand, to_stand, journey_date, language_code, available_services_count, alternatives_count, connecting_count, had_delayed_alert, ai_provider_status, created_at'
      )
      .order('created_at', { ascending: false })
      .limit(1000);

    if (roleCode === 'depot_manager' || roleCode === 'depot_operations') {
      eventsQuery = eventsQuery.in('depot_id', allowedDepotIds ?? []);
    } else if (roleCode === 'division' && allowedDivisionId) {
      if (allowedDepotIds && allowedDepotIds.length > 0) {
        eventsQuery = eventsQuery.or(
          `division_id.eq.${allowedDivisionId},depot_id.in.(${allowedDepotIds.join(',')})`
        );
      } else {
        eventsQuery = eventsQuery.eq('division_id', allowedDivisionId);
      }
    }

    const { data: eventRows, error: eventsErr } = await eventsQuery;
    if (eventsErr) {
      if (isMissingSchemaError(eventsErr)) {
        const pendingSnapshot: StaffAiAnalyticsSnapshot = {
          fetchedAt,
          schemaPending: true,
          scopeRole: roleCode,
          totalRecommendationSearches: 0,
          totalAssistantConversations: 0,
          totalAlternativeRecommendations: 0,
          totalDelayAlerts: 0,
          totalUnavailableRouteQueries: 0,
          totalConnectingSuggestions: 0,
          geminiLiveResponses: 0,
          fallbackResponses: 0,
          mostSearchedRoutes: [],
          frequentlyRequestedJourneys: [],
          commonUnavailableRoutes: [],
          languageUsage: [],
          scoringConfig,
          warnings: [
            'Apply migration 20261206000400_phase12_ai_recommendation_analytics.sql to enable AI recommendation analytics.',
          ],
        };
        res.status(200).json(pendingSnapshot);
        return;
      }
      res.status(500).json({ error: eventsErr.message });
      return;
    }

    const rows = (eventRows ?? []) as Array<Record<string, unknown>>;

    let totalRecommendationSearches = 0;
    let totalAssistantConversations = 0;
    let totalAlternativeRecommendations = 0;
    let totalDelayAlerts = 0;
    let totalUnavailableRouteQueries = 0;
    let totalConnectingSuggestions = 0;
    let geminiLiveResponses = 0;
    let fallbackResponses = 0;

    const routeMap = new Map<string, StaffAiAnalyticsRouteRow>();
    const journeyMap = new Map<
      string,
      { fromStand: string; toStand: string; journeyDate: string | null; requestCount: number }
    >();
    const unavailableMap = new Map<
      string,
      { fromStand: string; toStand: string; unavailableCount: number; connectingSuggestedCount: number }
    >();
    const langMap = new Map<SupportedLanguage, number>();

    for (const row of rows) {
      const eventType = String(row.event_type);
      const fromStand = String(row.from_stand ?? '');
      const toStand = String(row.to_stand ?? '');
      const journeyDate = row.journey_date ? String(row.journey_date) : null;
      const lang = normalizeLanguage(row.language_code);
      const availableCount = Number(row.available_services_count ?? 0);
      const altCount = Number(row.alternatives_count ?? 0);
      const connCount = Number(row.connecting_count ?? 0);
      const hadDelay = Boolean(row.had_delayed_alert);
      const providerStatus = String(row.ai_provider_status ?? 'deterministic_only');

      if (eventType === 'assistant_chat') {
        totalAssistantConversations += 1;
      } else {
        totalRecommendationSearches += 1;
      }
      if (altCount > 0) totalAlternativeRecommendations += 1;
      if (hadDelay) totalDelayAlerts += 1;
      if (connCount > 0) totalConnectingSuggestions += 1;
      if (eventType === 'unavailable_route' || (fromStand !== 'Unspecified' && availableCount === 0)) {
        totalUnavailableRouteQueries += 1;
      }
      if (providerStatus === 'gemini_live') geminiLiveResponses += 1;
      if (providerStatus === 'unavailable_fallback') fallbackResponses += 1;

      langMap.set(lang, (langMap.get(lang) ?? 0) + 1);

      if (fromStand !== 'Unspecified' && toStand !== 'Unspecified') {
        const routeKey = `${fromStand.toLowerCase()}::${toStand.toLowerCase()}`;
        const existing = routeMap.get(routeKey) ?? {
          fromStand,
          toStand,
          searchCount: 0,
          unavailableCount: 0,
          alternativesShownCount: 0,
          delayAlertsCount: 0,
        };
        existing.searchCount += 1;
        if (availableCount === 0) existing.unavailableCount += 1;
        if (altCount > 0) existing.alternativesShownCount += 1;
        if (hadDelay) existing.delayAlertsCount += 1;
        routeMap.set(routeKey, existing);

        const jKey = `${routeKey}::${journeyDate ?? 'any'}`;
        const jExisting = journeyMap.get(jKey) ?? {
          fromStand,
          toStand,
          journeyDate,
          requestCount: 0,
        };
        jExisting.requestCount += 1;
        journeyMap.set(jKey, jExisting);

        if (availableCount === 0) {
          const uExisting = unavailableMap.get(routeKey) ?? {
            fromStand,
            toStand,
            unavailableCount: 0,
            connectingSuggestedCount: 0,
          };
          uExisting.unavailableCount += 1;
          if (connCount > 0) uExisting.connectingSuggestedCount += 1;
          unavailableMap.set(routeKey, uExisting);
        }
      }
    }

    const snapshot: StaffAiAnalyticsSnapshot = {
      fetchedAt,
      schemaPending: false,
      scopeRole: roleCode,
      totalRecommendationSearches,
      totalAssistantConversations,
      totalAlternativeRecommendations,
      totalDelayAlerts,
      totalUnavailableRouteQueries,
      totalConnectingSuggestions,
      geminiLiveResponses,
      fallbackResponses,
      mostSearchedRoutes: Array.from(routeMap.values())
        .sort((a, b) => b.searchCount - a.searchCount)
        .slice(0, 10),
      frequentlyRequestedJourneys: Array.from(journeyMap.values())
        .sort((a, b) => b.requestCount - a.requestCount)
        .slice(0, 10),
      commonUnavailableRoutes: Array.from(unavailableMap.values())
        .sort((a, b) => b.unavailableCount - a.unavailableCount)
        .slice(0, 10),
      languageUsage: Array.from(langMap.entries())
        .map(([languageCode, count]) => ({ languageCode, count }))
        .sort((a, b) => b.count - a.count),
      scoringConfig,
      warnings: [],
    };

    res.status(200).json(snapshot);
  });

  return router;
}

function buildNoRouteGuidanceFallback(language: SupportedLanguage): string {
  switch (language) {
    case SupportedLanguage.Marathi:
      return 'कृपया प्रवासाचे सुरुवातीचे बसस्थानक (पासून), गंतव्य बसस्थानक (पर्यंत) आणि प्रवासाची तारीख निवडा, म्हणजे मी सत्यापित MSRTC बस सेवा, उपलब्ध जागा, विलंब आणि पर्यायी बस सुचवू शकेन.';
    case SupportedLanguage.Hindi:
      return 'कृपया अपना प्रारंभिक बस स्टैंड (से), गंतव्य बस स्टैंड (तक) और यात्रा की तारीख चुनें, ताकि मैं सत्यापित MSRTC बस सेवाएँ, उपलब्ध सीटें, विलंब और वैकल्पिक बसें सुझा सकूँ।';
    case SupportedLanguage.Gujarati:
      return 'કૃપા કરીને તમારું પ્રારંભિક બસ સ્ટેન્ડ (થી), ગંતવ્ય બસ સ્ટેન્ડ (સુધી) અને મુસાફરીની તારીખ પસંદ કરો, જેથી હું ચકાસાયેલ MSRTC બસ સેવાઓ, ઉપલબ્ધ બેઠકો અને વિકલ્પો સૂચવી શકું.';
    case SupportedLanguage.Kannada:
      return 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಹೊರಡುವ ಬಸ್ ನಿಲ್ದಾಣ (ಇಂದ), ತಲುಪುವ ಬಸ್ ನಿಲ್ದಾಣ (ಗೆ) ಮತ್ತು ಪ್ರಯಾಣದ ದಿನಾಂಕವನ್ನು ಆಯ್ಕೆಮಾಡಿ, ಇದರಿಂದ ನಾನು ಪರಿಶೀಲಿಸಿದ MSRTC ಬಸ್ ಸೇವೆಗಳು ಮತ್ತು ಪರ್ಯಾಯಗಳನ್ನು ಸೂಚಿಸಬಹುದು.';
    case SupportedLanguage.Telugu:
      return 'దయచేసి మీ బయలుదేరే బస్ స్టాండ్ (నుండి), చేరే బస్ స్టాండ్ (కు) మరియు ప్రయాణ తేదీని ఎంచుకోండి, తద్వారా నేను ధృవీకరించబడిన MSRTC బస్సు సేవలు మరియు ప్రత్యామ్నాయాలను సూచించగలను.';
    case SupportedLanguage.English:
    default:
      return 'Please select your From bus stand, To bus stand, and journey date above (or mention both bus stands in your question) so I can recommend verified MSRTC buses, live delay status, seat availability, and alternatives.';
  }
}
