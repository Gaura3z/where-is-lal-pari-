import { RealtimeChannel } from '@supabase/supabase-js';
import {
  BusLiveLocationRecord,
  GpsTrackingState,
  StopEventConfirmedBy,
  TripStopEventRecord,
  TripStopEventType,
} from '../types/database';
import {
  OrderedRouteStopInput,
  PassengerSearchTripPayload,
  PublicBusStandOption,
} from '../types/liveEta';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  SupabaseServiceError,
} from './supabaseClient';
import { getLocalTodayIsoDate } from './corporationService';

function isMissingPhase8SchemaError(error: { code?: string; message?: string } | null): boolean {
  if (!error) {
    return false;
  }
  const code = error.code ?? '';
  const msg = (error.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    msg.includes('bus_live_locations') && msg.includes('does not exist') ||
    msg.includes('trip_stop_events') && msg.includes('does not exist') ||
    msg.includes('search_passenger_live_trips') && msg.includes('could not find') ||
    msg.includes('get_public_bus_stands') && msg.includes('could not find')
  );
}

export interface PublicBusStandsResult {
  stands: PublicBusStandOption[];
  schemaPending: boolean;
}

export async function fetchPublicBusStands(): Promise<PublicBusStandsResult> {
  if (!isSupabaseConfigured) {
    return { stands: [], schemaPending: false };
  }

  const client = getSupabaseClient();
  const { data, error } = await client.rpc('get_public_bus_stands');

  if (error) {
    if (isMissingPhase8SchemaError(error)) {
      return { stands: [], schemaPending: true };
    }
    throw new SupabaseServiceError(
      `Unable to load MSRTC bus stand directory: ${error.message}`,
      error.code
    );
  }

  return {
    stands: (data ?? []) as PublicBusStandOption[],
    schemaPending: false,
  };
}

export interface PassengerLiveSearchResult {
  trips: PassengerSearchTripPayload[];
  schemaPending: boolean;
}

export async function searchPassengerLiveTrips(
  fromQuery: string,
  toQuery: string,
  journeyDate: string
): Promise<PassengerLiveSearchResult> {
  if (!isSupabaseConfigured) {
    return { trips: [], schemaPending: false };
  }

  const client = getSupabaseClient();
  const { data, error } = await client.rpc('search_passenger_live_trips', {
    p_from_query: fromQuery.trim(),
    p_to_query: toQuery.trim(),
    p_journey_date: journeyDate,
  });

  if (error) {
    if (isMissingPhase8SchemaError(error)) {
      return { trips: [], schemaPending: true };
    }
    throw new SupabaseServiceError(
      `Unable to search live MSRTC trips: ${error.message}`,
      error.code
    );
  }

  const rows = Array.isArray(data) ? (data as PassengerSearchTripPayload[]) : [];
  return {
    trips: rows,
    schemaPending: false,
  };
}

export interface StaffLiveTelemetrySnapshot {
  liveLocationsByTripId: Record<string, BusLiveLocationRecord>;
  stopEventsByTripId: Record<string, TripStopEventRecord[]>;
  schemaPending: boolean;
}

/**
 * Fetches live GPS telemetry and confirmed stop events scoped by Supabase RLS
 * (and optional depot_id filter). Gracefully returns empty maps if Migration 14
 * has not been applied yet so existing staff dashboards never break.
 */
export async function fetchStaffLiveTelemetry(
  depotId?: string | null
): Promise<StaffLiveTelemetrySnapshot> {
  if (!isSupabaseConfigured) {
    return {
      liveLocationsByTripId: {},
      stopEventsByTripId: {},
      schemaPending: false,
    };
  }

  const client = getSupabaseClient();
  let locationsQuery = client
    .from('bus_live_locations')
    .select('*')
    .order('updated_at', { ascending: false });

  let stopEventsQuery = client
    .from('trip_stop_events')
    .select('*')
    .order('created_at', { ascending: true });

  if (depotId) {
    locationsQuery = locationsQuery.eq('depot_id', depotId);
    stopEventsQuery = stopEventsQuery.eq('depot_id', depotId);
  }

  const [locationsRes, stopEventsRes] = await Promise.all([
    locationsQuery,
    stopEventsQuery,
  ]);

  if (
    isMissingPhase8SchemaError(locationsRes.error) ||
    isMissingPhase8SchemaError(stopEventsRes.error)
  ) {
    return {
      liveLocationsByTripId: {},
      stopEventsByTripId: {},
      schemaPending: true,
    };
  }

  if (locationsRes.error) {
    throw new SupabaseServiceError(
      `Failed to load live bus locations: ${locationsRes.error.message}`,
      locationsRes.error.code
    );
  }

  if (stopEventsRes.error) {
    throw new SupabaseServiceError(
      `Failed to load trip stop events: ${stopEventsRes.error.message}`,
      stopEventsRes.error.code
    );
  }

  const liveLocationsByTripId: Record<string, BusLiveLocationRecord> = {};
  for (const row of (locationsRes.data ?? []) as BusLiveLocationRecord[]) {
    liveLocationsByTripId[row.trip_id] = row;
  }

  const stopEventsByTripId: Record<string, TripStopEventRecord[]> = {};
  for (const evt of (stopEventsRes.data ?? []) as TripStopEventRecord[]) {
    if (!stopEventsByTripId[evt.trip_id]) {
      stopEventsByTripId[evt.trip_id] = [];
    }
    stopEventsByTripId[evt.trip_id].push(evt);
  }

  return {
    liveLocationsByTripId,
    stopEventsByTripId,
    schemaPending: false,
  };
}

export interface DriverAssignedTripItem {
  id: string;
  trip_code: string;
  journey_date: string;
  trip_status: string;
  scheduled_departure: string;
  scheduled_arrival: string;
  bus_id: string | null;
  bus_registration_number: string | null;
  depot_id: string;
  route_id: string;
  route_code: string;
  route_name: string;
  stops: OrderedRouteStopInput[];
  liveLocation: BusLiveLocationRecord | null;
  stopEvents: TripStopEventRecord[];
}

export async function fetchDriverAssignedTrips(
  driverId: string,
  journeyDate: string = getLocalTodayIsoDate()
): Promise<{ trips: DriverAssignedTripItem[]; schemaPending: boolean }> {
  const client = getSupabaseClient();

  const { data: tripRows, error: tripsError } = await client
    .from('trips')
    .select('*')
    .eq('driver_id', driverId)
    .eq('journey_date', journeyDate)
    .order('scheduled_departure', { ascending: true });

  if (tripsError) {
    throw new SupabaseServiceError(
      `Unable to load your assigned trips: ${tripsError.message}`,
      tripsError.code
    );
  }

  const trips = tripRows ?? [];
  if (trips.length === 0) {
    return { trips: [], schemaPending: false };
  }

  const routeIds = Array.from(new Set(trips.map((t) => t.route_id)));
  const busIds = Array.from(
    new Set(trips.map((t) => t.bus_id).filter((id): id is string => Boolean(id)))
  );
  const tripIds = trips.map((t) => t.id);

  const [routesRes, stopsRes, standsRes, busesRes, locationsRes, eventsRes] =
    await Promise.all([
      client.from('routes').select('*').in('id', routeIds),
      client
        .from('route_stops')
        .select('*')
        .in('route_id', routeIds)
        .order('stop_sequence', { ascending: true }),
      client.from('bus_stands').select('*'),
      busIds.length > 0
        ? client.from('buses').select('id, registration_number').in('id', busIds)
        : Promise.resolve({ data: [], error: null }),
      client.from('bus_live_locations').select('*').in('trip_id', tripIds),
      client.from('trip_stop_events').select('*').in('trip_id', tripIds),
    ]);

  const schemaPending =
    isMissingPhase8SchemaError(locationsRes.error) ||
    isMissingPhase8SchemaError(eventsRes.error);

  const routeMap = new Map((routesRes.data ?? []).map((r) => [r.id, r]));
  const standMap = new Map((standsRes.data ?? []).map((s) => [s.id, s]));
  const busMap = new Map(
    ((busesRes.data ?? []) as Array<{ id: string; registration_number: string }>).map(
      (b) => [b.id, b.registration_number]
    )
  );
  const locMap = new Map(
    (!schemaPending ? ((locationsRes.data ?? []) as BusLiveLocationRecord[]) : []).map(
      (l) => [l.trip_id, l]
    )
  );
  const eventsByTrip = new Map<string, TripStopEventRecord[]>();
  if (!schemaPending) {
    for (const evt of (eventsRes.data ?? []) as TripStopEventRecord[]) {
      const list = eventsByTrip.get(evt.trip_id) ?? [];
      list.push(evt);
      eventsByTrip.set(evt.trip_id, list);
    }
  }

  const stopsByRoute = new Map<string, OrderedRouteStopInput[]>();
  for (const rs of stopsRes.data ?? []) {
    const stand = standMap.get(rs.bus_stand_id);
    if (!stand) {
      continue;
    }
    const list = stopsByRoute.get(rs.route_id) ?? [];
    list.push({
      route_stop_id: rs.id,
      bus_stand_id: stand.id,
      stand_code: stand.code,
      stand_name: stand.name,
      city: stand.city,
      stop_sequence: rs.stop_sequence,
      distance_from_origin_km: rs.distance_from_origin_km,
      scheduled_offset_minutes: rs.scheduled_offset_minutes,
      latitude: typeof stand.latitude === 'number' ? stand.latitude : null,
      longitude: typeof stand.longitude === 'number' ? stand.longitude : null,
    });
    stopsByRoute.set(rs.route_id, list);
  }

  return {
    schemaPending,
    trips: trips.map((t) => {
      const route = routeMap.get(t.route_id);
      return {
        id: t.id,
        trip_code: t.trip_code,
        journey_date: t.journey_date,
        trip_status: t.trip_status,
        scheduled_departure: t.scheduled_departure,
        scheduled_arrival: t.scheduled_arrival,
        bus_id: t.bus_id,
        bus_registration_number: t.bus_id ? busMap.get(t.bus_id) ?? null : null,
        depot_id: t.depot_id,
        route_id: t.route_id,
        route_code: route?.route_code ?? '—',
        route_name: route?.route_name ?? 'Assigned Route',
        stops: stopsByRoute.get(t.route_id) ?? [],
        liveLocation: locMap.get(t.id) ?? null,
        stopEvents: eventsByTrip.get(t.id) ?? [],
      };
    }),
  };
}

export interface PublishDriverGpsPayload {
  tripId: string;
  busId: string;
  depotId: string;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  speedKmph: number | null;
  headingDeg: number | null;
  gpsRecordedAt: string;
  trackingState: GpsTrackingState;
}

export async function publishDriverGpsPing(
  payload: PublishDriverGpsPayload
): Promise<BusLiveLocationRecord> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('bus_live_locations')
    .upsert(
      {
        trip_id: payload.tripId,
        bus_id: payload.busId,
        depot_id: payload.depotId,
        latitude: payload.latitude,
        longitude: payload.longitude,
        accuracy_meters: payload.accuracyMeters,
        speed_kmph: payload.speedKmph,
        heading_deg: payload.headingDeg,
        gps_recorded_at: payload.gpsRecordedAt,
        tracking_state: payload.trackingState,
        is_active: payload.trackingState === 'active',
      },
      { onConflict: 'trip_id' }
    )
    .select('*')
    .single();

  if (error) {
    throw new SupabaseServiceError(
      `Unable to publish GPS telemetry: ${error.message}`,
      error.code
    );
  }

  return data as BusLiveLocationRecord;
}

export interface RecordTripStopEventPayload {
  tripId: string;
  routeStopId: string;
  busStandId: string;
  depotId: string;
  eventType: TripStopEventType;
  confirmedBy: StopEventConfirmedBy;
  arrivedAt?: string | null;
  departedAt?: string | null;
  delayMinutes?: number | null;
}

export async function recordTripStopEvent(
  payload: RecordTripStopEventPayload
): Promise<TripStopEventRecord> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('trip_stop_events')
    .upsert(
      {
        trip_id: payload.tripId,
        route_stop_id: payload.routeStopId,
        bus_stand_id: payload.busStandId,
        depot_id: payload.depotId,
        event_type: payload.eventType,
        confirmed_by: payload.confirmedBy,
        arrived_at: payload.arrivedAt ?? new Date().toISOString(),
        departed_at: payload.departedAt ?? null,
        delay_minutes: payload.delayMinutes ?? null,
      },
      { onConflict: 'trip_id,route_stop_id' }
    )
    .select('*')
    .single();

  if (error) {
    throw new SupabaseServiceError(
      `Unable to record stop arrival confirmation: ${error.message}`,
      error.code
    );
  }

  return data as TripStopEventRecord;
}

export type RealtimeConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'offline'
  | 'unavailable';

export interface LiveTrackingSubscriptionOptions {
  channelName: string;
  depotId?: string | null;
  tripIds?: string[];
  onGpsUpdate?: (record: BusLiveLocationRecord) => void;
  onStopEventUpdate?: (record: TripStopEventRecord) => void;
  onConnectionStatusChange?: (status: RealtimeConnectionStatus) => void;
}

/**
 * Subscribes to Supabase Realtime postgres_changes on bus_live_locations and
 * trip_stop_events so passenger and staff views update automatically without
 * redundant polling queries.
 */
export function subscribeToLiveTrackingUpdates(
  options: LiveTrackingSubscriptionOptions
): () => void {
  if (!isSupabaseConfigured) {
    options.onConnectionStatusChange?.('unavailable');
    return () => undefined;
  }

  const client = getSupabaseClient();
  const tripIdSet = options.tripIds ? new Set(options.tripIds) : null;
  const depotFilter = options.depotId ? `depot_id=eq.${options.depotId}` : undefined;

  const notifyConnection = (status: RealtimeConnectionStatus) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      options.onConnectionStatusChange?.('offline');
      return;
    }
    options.onConnectionStatusChange?.(status);
  };

  notifyConnection('connecting');

  const channel: RealtimeChannel = client.channel(options.channelName);

  channel.on(
    'postgres_changes',
    {
      event: '*',
      schema: 'public',
      table: 'bus_live_locations',
      ...(depotFilter ? { filter: depotFilter } : {}),
    },
    (payload) => {
      const next = payload.new as BusLiveLocationRecord | undefined;
      if (!next || !next.trip_id) {
        return;
      }
      if (tripIdSet && !tripIdSet.has(next.trip_id)) {
        return;
      }
      options.onGpsUpdate?.(next);
    }
  );

  channel.on(
    'postgres_changes',
    {
      event: '*',
      schema: 'public',
      table: 'trip_stop_events',
      ...(depotFilter ? { filter: depotFilter } : {}),
    },
    (payload) => {
      const next = payload.new as TripStopEventRecord | undefined;
      if (!next || !next.trip_id) {
        return;
      }
      if (tripIdSet && !tripIdSet.has(next.trip_id)) {
        return;
      }
      options.onStopEventUpdate?.(next);
    }
  );

  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      notifyConnection('connected');
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      notifyConnection('unavailable');
    } else if (status === 'CLOSED') {
      notifyConnection('offline');
    }
  });

  const handleOnline = () => notifyConnection('connected');
  const handleOffline = () => options.onConnectionStatusChange?.('offline');

  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    }
    void client.removeChannel(channel);
  };
}
