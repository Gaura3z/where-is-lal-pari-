import crypto from 'crypto';
import { Router, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  BusLiveLocationRecord,
  TripStatus,
  TripStopEventRecord,
} from '../src/types/database.ts';
import type {
  ConductorAssignedTrip,
  ConductorBoardingPassenger,
  ConductorDashboardPayload,
  ConductorIncidentRecord,
  ConductorLiveLocationState,
  ConductorProfileInfo,
  ConductorTicketVerificationResult,
  ConductorTripBoardingPayload,
  ConductorTripStopItem,
  PassengerBoardingState,
} from '../src/types/conductor.ts';
import {
  checkGpsSourceConflict,
  CONDUCTOR_INCIDENT_CATEGORY_LABELS,
  getTodayIsoDateIst,
  parseTicketLookupInput,
  resolveConductorDisplayStatus,
  VALID_BOARDING_STATES,
  validateConductorGpsReading,
  validateConductorIncidentInput,
  validateConductorProfileUpdate,
  validateConductorStopAction,
  validateConductorTripComplete,
  validateConductorTripStart,
} from './conductor/conductorValidation.ts';
import { verifyTicketQrPayload } from './bookingRoutes.ts';
import { createInAppNotifications } from './notifications/notificationService.ts';
import {
  enforceRateLimit,
  SlidingWindowRateLimiter,
} from './security/rateLimiter.ts';
import { isModuleAllowed } from '../src/config/staffModulePermissions.ts';

function extractApprovedModulesList(
  profileModules: unknown,
  appMetadata: unknown
): string[] | null {
  if (Array.isArray(profileModules)) {
    return profileModules.filter((x): x is string => typeof x === 'string');
  }
  const metaModules = (appMetadata as { approved_modules?: unknown } | null | undefined)
    ?.approved_modules;
  if (Array.isArray(metaModules)) {
    return metaModules.filter((x): x is string => typeof x === 'string');
  }
  return null;
}

interface ConductorRouterDeps {
  getClients: () => {
    userAuthClient: SupabaseClient;
    adminClient: SupabaseClient;
  } | null;
  extractBearerToken: (req: Request) => string;
}

interface VerifiedConductor {
  id: string;
  fullName: string;
  employeeCode: string;
  email: string;
  phone: string | null;
  designation: string | null;
  status: string;
  depotId: string;
  depotCode: string | null;
  depotName: string;
  divisionId: string | null;
  divisionName: string | null;
  activatedAt: string | null;
  approvedAt: string | null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const gpsRateLimiter = new SlidingWindowRateLimiter(30, 60_000);
const incidentRateLimiter = new SlidingWindowRateLimiter(12, 10 * 60_000);
const verifyRateLimiter = new SlidingWindowRateLimiter(60, 60_000);

function isMissingSchemaError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = err.code ?? '';
  const msg = (err.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the')
  );
}

function generateIncidentCode(): string {
  return `INC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

async function verifyActiveConductor(
  req: Request,
  res: Response,
  deps: ConductorRouterDeps,
  requiredModules?: string[]
): Promise<{
  conductor: VerifiedConductor;
  adminClient: SupabaseClient;
  approvedModules: string[] | null;
} | null> {
  const clients = deps.getClients();
  if (!clients) {
    res.status(503).json({
      error: 'Supabase server credentials are not configured in this environment.',
    });
    return null;
  }

  const token = deps.extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Conductor authentication token is required.' });
    return null;
  }

  const { data: userData, error: userErr } = await clients.userAuthClient.auth.getUser(token);
  if (userErr || !userData.user) {
    res.status(401).json({ error: 'Invalid or expired staff session.' });
    return null;
  }

  let profileQuery = await clients.adminClient
    .from('profiles')
    .select(
      'id, full_name, employee_code, phone, designation, status, division_id, depot_id, activated_at, approved_at, approved_modules, roles:role_id(code, name), depots:depot_id(id, code, name), divisions:division_id(id, name)'
    )
    .eq('id', userData.user.id)
    .maybeSingle();

  if (profileQuery.error && isMissingSchemaError(profileQuery.error)) {
    profileQuery = (await clients.adminClient
      .from('profiles')
      .select(
        'id, full_name, employee_code, phone, designation, status, division_id, depot_id, activated_at, approved_at, roles:role_id(code, name), depots:depot_id(id, code, name), divisions:division_id(id, name)'
      )
      .eq('id', userData.user.id)
      .maybeSingle()) as typeof profileQuery;
  }

  const { data: profileRow, error: profileErr } = profileQuery;

  if (profileErr || !profileRow) {
    res.status(403).json({ error: 'Staff profile record not found.' });
    return null;
  }

  const roleObj = Array.isArray(profileRow.roles)
    ? profileRow.roles[0]
    : (profileRow.roles as { code?: string; name?: string } | null);
  const depotObj = Array.isArray(profileRow.depots)
    ? profileRow.depots[0]
    : (profileRow.depots as { id?: string; code?: string; name?: string } | null);
  const divisionObj = Array.isArray(profileRow.divisions)
    ? profileRow.divisions[0]
    : (profileRow.divisions as { id?: string; name?: string } | null);

  if (profileRow.status !== 'active') {
    res.status(403).json({
      error: 'Only approved and active conductor accounts can access the Conductor Dashboard.',
    });
    return null;
  }

  if (roleObj?.code !== 'conductor') {
    res.status(403).json({
      error: 'Access denied. This workspace is restricted exclusively to approved MSRTC conductors.',
    });
    return null;
  }

  if (!profileRow.depot_id) {
    res.status(403).json({
      error: 'Conductor account is missing an assigned MSRTC depot. Contact your Depot Manager.',
    });
    return null;
  }

  const approvedModules = extractApprovedModulesList(
    (profileRow as { approved_modules?: unknown }).approved_modules,
    userData.user.app_metadata
  );

  if (requiredModules && requiredModules.length > 0) {
    const allowed = requiredModules.some((mod) =>
      isModuleAllowed('conductor', approvedModules, mod)
    );
    if (!allowed) {
      res.status(403).json({
        code: 'MODULE_PERMISSION_DENIED',
        error:
          'This option is not enabled in your approved MSRTC staff permissions. Contact your approving officer if you need access.',
      });
      return null;
    }
  }

  return {
    adminClient: clients.adminClient,
    approvedModules,
    conductor: {
      id: String(profileRow.id),
      fullName: String(profileRow.full_name),
      employeeCode: String(profileRow.employee_code),
      email: userData.user.email ?? '',
      phone: profileRow.phone ? String(profileRow.phone) : null,
      designation: profileRow.designation ? String(profileRow.designation) : null,
      status: String(profileRow.status),
      depotId: String(profileRow.depot_id),
      depotCode: depotObj?.code ? String(depotObj.code) : null,
      depotName: depotObj?.name ? String(depotObj.name) : 'Assigned Depot',
      divisionId: profileRow.division_id ? String(profileRow.division_id) : null,
      divisionName: divisionObj?.name ? String(divisionObj.name) : null,
      activatedAt: profileRow.activated_at ? String(profileRow.activated_at) : null,
      approvedAt: profileRow.approved_at ? String(profileRow.approved_at) : null,
    },
  };
}

async function writeConductorAuditLog(
  adminClient: SupabaseClient,
  conductor: VerifiedConductor,
  action: 'trip_updated' | 'status_changed' | 'employee_updated',
  entityType: 'trip' | 'profile',
  entityId: string,
  metadata: Record<string, unknown>
): Promise<void> {
  try {
    await adminClient.from('audit_logs').insert({
      user_id: conductor.id,
      division_id: conductor.divisionId,
      depot_id: conductor.depotId,
      action,
      entity_type: entityType,
      entity_id: entityId,
      metadata: {
        ...metadata,
        actor_role: 'conductor',
        actor_employee_code: conductor.employeeCode,
      },
    });
  } catch {
    // Non-blocking audit backup (DB triggers also record primary mutations)
  }
}

async function loadOwnedTrip(
  adminClient: SupabaseClient,
  tripId: string,
  conductor: VerifiedConductor
) {
  const { data: trip, error } = await adminClient
    .from('trips')
    .select('*')
    .eq('id', tripId)
    .maybeSingle();

  if (error || !trip) {
    return { trip: null, errorStatus: 404, errorMessage: 'Assigned trip not found.' };
  }
  if (trip.conductor_id !== conductor.id || trip.depot_id !== conductor.depotId) {
    return {
      trip: null,
      errorStatus: 403,
      errorMessage: 'Access denied. You can only access trips explicitly assigned to you.',
    };
  }
  return { trip, errorStatus: 200, errorMessage: null };
}

function buildStopItems(
  scheduledDepartureIso: string,
  routeStops: Array<{
    id: string;
    bus_stand_id: string;
    stop_sequence: number;
    distance_from_origin_km: number | null;
    scheduled_offset_minutes: number | null;
  }>,
  standMap: Map<
    string,
    {
      id: string;
      code: string;
      name: string;
      city: string;
      latitude?: number | null;
      longitude?: number | null;
    }
  >,
  stopEvents: TripStopEventRecord[],
  tripStatus: TripStatus
): ConductorTripStopItem[] {
  const depMs = Date.parse(scheduledDepartureIso);
  const eventByRouteStopId = new Map(stopEvents.map((e) => [e.route_stop_id, e]));
  const sorted = [...routeStops].sort((a, b) => a.stop_sequence - b.stop_sequence);

  // Determine the highest arrived/departed stop index to classify completed / current / upcoming
  let lastArrivedIndex = -1;
  let lastDepartedIndex = -1;
  sorted.forEach((rs, idx) => {
    const evt = eventByRouteStopId.get(rs.id);
    if (!evt) return;
    if (evt.arrived_at || evt.event_type === 'arrived' || evt.event_type === 'departed') {
      lastArrivedIndex = idx;
    }
    if (evt.departed_at || evt.event_type === 'departed') {
      lastDepartedIndex = idx;
    }
  });

  return sorted.map((rs, idx) => {
    const stand = standMap.get(rs.bus_stand_id);
    const evt = eventByRouteStopId.get(rs.id);
    const offsetMin = typeof rs.scheduled_offset_minutes === 'number' ? rs.scheduled_offset_minutes : null;
    const scheduledArrivalTime =
      Number.isFinite(depMs) && offsetMin !== null
        ? new Date(depMs + offsetMin * 60_000).toISOString()
        : idx === 0
          ? scheduledDepartureIso
          : null;
    const scheduledDepartureTime =
      scheduledArrivalTime && idx < sorted.length - 1
        ? new Date(Date.parse(scheduledArrivalTime) + (idx === 0 ? 0 : 5 * 60_000)).toISOString()
        : scheduledArrivalTime;

    let stopStatus: 'completed' | 'current' | 'upcoming' = 'upcoming';
    if (tripStatus === 'completed') {
      stopStatus = 'completed';
    } else if (evt?.departed_at || evt?.event_type === 'departed') {
      stopStatus = 'completed';
    } else if (evt?.arrived_at || evt?.event_type === 'arrived') {
      stopStatus = 'current';
    } else if (lastDepartedIndex >= 0 && idx === lastDepartedIndex + 1) {
      stopStatus = 'current';
    } else if (lastArrivedIndex < 0 && idx === 0 && ['boarding', 'departed', 'in_transit', 'delayed'].includes(tripStatus)) {
      stopStatus = 'current';
    } else if (idx < lastArrivedIndex) {
      stopStatus = 'completed';
    }

    return {
      routeStopId: rs.id,
      busStandId: rs.bus_stand_id,
      standCode: stand?.code ?? '—',
      standName: stand?.name ?? 'Bus Stand',
      city: stand?.city ?? '',
      stopSequence: rs.stop_sequence,
      distanceFromOriginKm:
        typeof rs.distance_from_origin_km === 'number' ? rs.distance_from_origin_km : null,
      scheduledOffsetMinutes: offsetMin,
      scheduledArrivalTime,
      scheduledDepartureTime,
      latitude: typeof stand?.latitude === 'number' ? stand.latitude : null,
      longitude: typeof stand?.longitude === 'number' ? stand.longitude : null,
      actualArrivalTime: evt?.arrived_at ?? null,
      actualDepartureTime: evt?.departed_at ?? null,
      eventType: evt?.event_type ?? null,
      confirmedBy: evt?.confirmed_by ?? null,
      delayMinutes: typeof evt?.delay_minutes === 'number' ? evt.delay_minutes : null,
      stopStatus,
    };
  });
}

export function createConductorRouter(deps: ConductorRouterDeps): Router {
  const router = Router();

  // ---------------------------------------------------------------------------
  // 1. GET /api/conductor/dashboard
  //    Loads strictly the logged-in conductor's assigned trips, real stats,
  //    driver/bus/route/stop details, live GPS state, and booking summary.
  // ---------------------------------------------------------------------------
  router.get('/dashboard', async (req: Request, res: Response) => {
    const auth = await verifyActiveConductor(req, res, deps);
    if (!auth) return;
    const { conductor, adminClient } = auth;

    const todayIst = getTodayIsoDateIst();
    const sevenDaysAgo = getTodayIsoDateIst(Date.now() - 7 * 86_400_000);
    const migrationWarnings: string[] = [];

    // Fetch strictly trips assigned to this conductor (recent 7 days + today + upcoming)
    const { data: tripRows, error: tripErr } = await adminClient
      .from('trips')
      .select('*')
      .eq('conductor_id', conductor.id)
      .eq('depot_id', conductor.depotId)
      .gte('journey_date', sevenDaysAgo)
      .order('journey_date', { ascending: true })
      .order('scheduled_departure', { ascending: true });

    if (tripErr) {
      res.status(500).json({ error: `Unable to load assigned trips: ${tripErr.message}` });
      return;
    }

    const rawTrips = tripRows ?? [];
    const tripIds = rawTrips.map((t) => String(t.id));
    const routeIds = Array.from(new Set(rawTrips.map((t) => String(t.route_id))));
    const busIds = Array.from(
      new Set(rawTrips.map((t) => t.bus_id).filter((id): id is string => Boolean(id)))
    );
    const driverIds = Array.from(
      new Set(rawTrips.map((t) => t.driver_id).filter((id): id is string => Boolean(id)))
    );

    const [
      routesRes,
      routeStopsRes,
      standsRes,
      busesRes,
      busTypesRes,
      driversRes,
      liveLocRes,
      stopEventsRes,
      bookingsRes,
      unreadNotifRes,
      incidentsRes,
    ] = await Promise.all([
      routeIds.length > 0
        ? adminClient.from('routes').select('*').in('id', routeIds)
        : Promise.resolve({ data: [], error: null }),
      routeIds.length > 0
        ? adminClient
            .from('route_stops')
            .select('*')
            .in('route_id', routeIds)
            .order('stop_sequence', { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      adminClient.from('bus_stands').select('*'),
      busIds.length > 0
        ? adminClient.from('buses').select('id, registration_number, bus_type_id, capacity').in('id', busIds)
        : Promise.resolve({ data: [], error: null }),
      adminClient.from('bus_types').select('id, name'),
      driverIds.length > 0
        ? adminClient
            .from('profiles')
            .select('id, full_name, employee_code, phone')
            .in('id', driverIds)
        : Promise.resolve({ data: [], error: null }),
      tripIds.length > 0
        ? adminClient.from('bus_live_locations').select('*').in('trip_id', tripIds)
        : Promise.resolve({ data: [], error: null }),
      tripIds.length > 0
        ? adminClient.from('trip_stop_events').select('*').in('trip_id', tripIds)
        : Promise.resolve({ data: [], error: null }),
      tripIds.length > 0
        ? adminClient
            .from('booking_passengers')
            .select('id, trip_id, passenger_status, boarding_status')
            .in('trip_id', tripIds)
            .eq('passenger_status', 'confirmed')
        : Promise.resolve({ data: [], error: null }),
      adminClient
        .from('staff_notifications')
        .select('id', { count: 'exact', head: true })
        .eq('recipient_user_id', conductor.id)
        .eq('is_read', false),
      adminClient
        .from('pilot_incidents')
        .select('id', { count: 'exact', head: true })
        .eq('reported_by_user_id', conductor.id)
        .in('status', ['open', 'investigating']),
    ]);

    const liveGpsSchemaAvailable =
      !isMissingSchemaError(liveLocRes.error) && !isMissingSchemaError(stopEventsRes.error);
    if (!liveGpsSchemaAvailable) {
      migrationWarnings.push(
        'Live GPS & stop events tables are pending migration in Supabase.'
      );
    }

    let bookingIntegrationAvailable = true;
    let bookingPassengerRows: Array<{
      id: string;
      trip_id: string;
      passenger_status: string;
      boarding_status?: string;
    }> = [];

    if (bookingsRes.error) {
      if (
        bookingsRes.error.code === '42703' ||
        (bookingsRes.error.message ?? '').toLowerCase().includes('boarding_status')
      ) {
        // Phase 10 table exists, but conductor boarding_status column not yet migrated
        const fallbackRes =
          tripIds.length > 0
            ? await adminClient
                .from('booking_passengers')
                .select('id, trip_id, passenger_status')
                .in('trip_id', tripIds)
                .eq('passenger_status', 'confirmed')
            : { data: [], error: null };
        if (isMissingSchemaError(fallbackRes.error)) {
          bookingIntegrationAvailable = false;
        } else {
          bookingPassengerRows = (fallbackRes.data ?? []) as typeof bookingPassengerRows;
          migrationWarnings.push(
            'Run Conductor Dashboard migration to persist boarding confirmations.'
          );
        }
      } else if (isMissingSchemaError(bookingsRes.error)) {
        bookingIntegrationAvailable = false;
      }
    } else {
      bookingPassengerRows = (bookingsRes.data ?? []) as typeof bookingPassengerRows;
    }

    const incidentSchemaAvailable = !isMissingSchemaError(incidentsRes.error);
    if (!incidentSchemaAvailable) {
      migrationWarnings.push('Incident reporting table is pending migration in Supabase.');
    }

    const routeMap = new Map((routesRes.data ?? []).map((r) => [String(r.id), r]));
    const standMap = new Map(
      (standsRes.data ?? []).map((s) => [
        String(s.id),
        {
          id: String(s.id),
          code: String(s.code),
          name: String(s.name),
          city: String(s.city),
          latitude: typeof s.latitude === 'number' ? s.latitude : null,
          longitude: typeof s.longitude === 'number' ? s.longitude : null,
        },
      ])
    );
    const busTypeMap = new Map(
      (busTypesRes.data ?? []).map((bt) => [String(bt.id), String(bt.name)])
    );
    const busMap = new Map(
      (busesRes.data ?? []).map((b) => [
        String(b.id),
        {
          id: String(b.id),
          registrationNumber: String(b.registration_number),
          busTypeName: b.bus_type_id ? busTypeMap.get(String(b.bus_type_id)) ?? null : null,
          capacity: typeof b.capacity === 'number' ? b.capacity : null,
        },
      ])
    );
    const driverMap = new Map(
      (driversRes.data ?? []).map((d) => [
        String(d.id),
        {
          id: String(d.id),
          fullName: String(d.full_name),
          employeeCode: String(d.employee_code),
          phone: d.phone ? String(d.phone) : null,
        },
      ])
    );

    const routeStopsByRoute = new Map<
      string,
      Array<{
        id: string;
        bus_stand_id: string;
        stop_sequence: number;
        distance_from_origin_km: number | null;
        scheduled_offset_minutes: number | null;
      }>
    >();
    for (const rs of routeStopsRes.data ?? []) {
      const rId = String(rs.route_id);
      const list = routeStopsByRoute.get(rId) ?? [];
      list.push({
        id: String(rs.id),
        bus_stand_id: String(rs.bus_stand_id),
        stop_sequence: Number(rs.stop_sequence),
        distance_from_origin_km:
          typeof rs.distance_from_origin_km === 'number' ? rs.distance_from_origin_km : null,
        scheduled_offset_minutes:
          typeof rs.scheduled_offset_minutes === 'number' ? rs.scheduled_offset_minutes : null,
      });
      routeStopsByRoute.set(rId, list);
    }

    const liveLocMap = new Map<string, ConductorLiveLocationState>();
    if (liveGpsSchemaAvailable) {
      for (const row of (liveLocRes.data ?? []) as ConductorLiveLocationState[]) {
        liveLocMap.set(row.trip_id, row);
      }
    }

    const stopEventsByTrip = new Map<string, TripStopEventRecord[]>();
    if (liveGpsSchemaAvailable) {
      for (const evt of (stopEventsRes.data ?? []) as TripStopEventRecord[]) {
        const list = stopEventsByTrip.get(evt.trip_id) ?? [];
        list.push(evt);
        stopEventsByTrip.set(evt.trip_id, list);
      }
    }

    const paxStatsByTrip = new Map<
      string,
      { confirmed: number; boarded: number; pending: number }
    >();
    for (const p of bookingPassengerRows) {
      const entry = paxStatsByTrip.get(p.trip_id) ?? {
        confirmed: 0,
        boarded: 0,
        pending: 0,
      };
      entry.confirmed += 1;
      if (p.boarding_status === 'boarded') {
        entry.boarded += 1;
      } else if (p.boarding_status !== 'no_show') {
        entry.pending += 1;
      }
      paxStatsByTrip.set(p.trip_id, entry);
    }

    const trips: ConductorAssignedTrip[] = rawTrips.map((t) => {
      const route = routeMap.get(String(t.route_id));
      const bus = t.bus_id ? busMap.get(String(t.bus_id)) : null;
      const driver = t.driver_id ? driverMap.get(String(t.driver_id)) : null;
      const stopEvents = stopEventsByTrip.get(String(t.id)) ?? [];
      const stops = buildStopItems(
        String(t.scheduled_departure),
        routeStopsByRoute.get(String(t.route_id)) ?? [],
        standMap,
        stopEvents,
        t.trip_status as TripStatus
      );
      const sourceStand = route?.source_stand_id
        ? standMap.get(String(route.source_stand_id))
        : null;
      const destStand = route?.destination_stand_id
        ? standMap.get(String(route.destination_stand_id))
        : null;
      const paxStats = paxStatsByTrip.get(String(t.id)) ?? {
        confirmed: 0,
        boarded: 0,
        pending: 0,
      };

      const displayStatus = resolveConductorDisplayStatus({
        tripStatus: t.trip_status as TripStatus,
        journeyDate: String(t.journey_date),
        scheduledDeparture: String(t.scheduled_departure),
        todayIst,
      });

      return {
        id: String(t.id),
        tripCode: String(t.trip_code),
        journeyDate: String(t.journey_date),
        tripStatus: t.trip_status as TripStatus,
        displayStatus,
        scheduledDeparture: String(t.scheduled_departure),
        scheduledArrival: String(t.scheduled_arrival),
        actualDeparture: t.actual_departure ? String(t.actual_departure) : null,
        actualArrival: t.actual_arrival ? String(t.actual_arrival) : null,
        depotId: String(t.depot_id),
        depotName: conductor.depotName,
        busId: t.bus_id ? String(t.bus_id) : null,
        busRegistrationNumber: bus?.registrationNumber ?? null,
        busTypeName: bus?.busTypeName ?? null,
        busCapacity: bus?.capacity ?? null,
        routeId: String(t.route_id),
        routeCode: route?.route_code ? String(route.route_code) : '—',
        routeName: route?.route_name ? String(route.route_name) : 'Assigned Route',
        startingStandName:
          sourceStand?.name ?? stops[0]?.standName ?? 'Origin Bus Stand',
        destinationStandName:
          destStand?.name ?? stops[stops.length - 1]?.standName ?? 'Destination Bus Stand',
        routeDistanceKm:
          typeof route?.distance_km === 'number' ? route.distance_km : null,
        routeEstimatedDurationMinutes:
          typeof route?.estimated_duration_minutes === 'number'
            ? route.estimated_duration_minutes
            : null,
        driverId: driver?.id ?? null,
        driverName: driver?.fullName ?? null,
        driverEmployeeCode: driver?.employeeCode ?? null,
        driverPhone: driver?.phone ?? null,
        notes: t.notes ? String(t.notes) : null,
        stops,
        liveLocation: liveLocMap.get(String(t.id)) ?? null,
        stopEvents,
        confirmedPassengerCount: paxStats.confirmed,
        boardedPassengerCount: paxStats.boarded,
        pendingBoardingCount: paxStats.pending,
      };
    });

    const todaysTrips = trips.filter((t) => t.journeyDate === todayIst);
    const completedTrips = todaysTrips.filter((t) => t.tripStatus === 'completed').length;
    const activeTrips = todaysTrips.filter((t) =>
      ['boarding', 'departed', 'in_transit', 'delayed'].includes(t.tripStatus)
    ).length;
    const pendingBoardingActivities = todaysTrips.reduce((acc, t) => {
      if (t.tripStatus === 'cancelled' || t.tripStatus === 'completed') return acc;
      return acc + t.pendingBoardingCount;
    }, 0);

    const profileInfo: ConductorProfileInfo = {
      id: conductor.id,
      fullName: conductor.fullName,
      employeeCode: conductor.employeeCode,
      email: conductor.email,
      phone: conductor.phone,
      designation: conductor.designation,
      status: conductor.status,
      roleCode: 'conductor',
      roleName: 'Conductor',
      depotId: conductor.depotId,
      depotCode: conductor.depotCode,
      depotName: conductor.depotName,
      divisionId: conductor.divisionId,
      divisionName: conductor.divisionName,
      activatedAt: conductor.activatedAt,
      approvedAt: conductor.approvedAt,
    };

    const payload: ConductorDashboardPayload = {
      profile: profileInfo,
      summary: {
        todayDateIst: todayIst,
        todaysAssignedTrips: todaysTrips.length,
        completedTrips,
        activeTrips,
        pendingBoardingActivities,
        unreadNotifications: !isMissingSchemaError(unreadNotifRes.error)
          ? unreadNotifRes.count ?? 0
          : 0,
        openIncidentsCount: incidentSchemaAvailable ? incidentsRes.count ?? 0 : 0,
      },
      trips,
      bookingIntegrationAvailable,
      liveGpsSchemaAvailable,
      incidentSchemaAvailable,
      migrationWarnings,
    };

    res.status(200).json(payload);
  });

  // ---------------------------------------------------------------------------
  // 2. POST /api/conductor/trips/:tripId/start
  //    Starts an assigned trip (validates date & prevents duplicate start).
  // ---------------------------------------------------------------------------
  router.post('/trips/:tripId/start', async (req: Request, res: Response) => {
    const auth = await verifyActiveConductor(req, res, deps, ['my-trips', 'dashboard', 'trip-details']);
    if (!auth) return;
    const { conductor, adminClient } = auth;

    const tripId = String(req.params.tripId ?? '').trim();
    if (!UUID_REGEX.test(tripId)) {
      res.status(400).json({ error: 'Invalid trip identifier.' });
      return;
    }

    const owned = await loadOwnedTrip(adminClient, tripId, conductor);
    if (!owned.trip) {
      res.status(owned.errorStatus).json({ error: owned.errorMessage });
      return;
    }

    const validation = validateConductorTripStart({
      tripStatus: owned.trip.trip_status as TripStatus,
      journeyDate: String(owned.trip.journey_date),
      actualDeparture: owned.trip.actual_departure ? String(owned.trip.actual_departure) : null,
      busId: owned.trip.bus_id ? String(owned.trip.bus_id) : null,
    });

    if (!validation.ok) {
      res.status(400).json({ code: validation.code, error: validation.error });
      return;
    }

    const nowIso = new Date().toISOString();
    const { data: updated, error: updateErr } = await adminClient
      .from('trips')
      .update({
        trip_status: 'in_transit',
        actual_departure: nowIso,
      })
      .eq('id', tripId)
      .eq('conductor_id', conductor.id)
      .is('actual_departure', null)
      .select('*')
      .maybeSingle();

    if (updateErr || !updated) {
      res.status(409).json({
        error:
          updateErr?.message ??
          'Trip was already started or modified concurrently. Refresh to see latest status.',
      });
      return;
    }

    await writeConductorAuditLog(adminClient, conductor, 'status_changed', 'trip', tripId, {
      conductor_action: 'trip_started',
      trip_code: updated.trip_code,
      actual_departure: nowIso,
    });

    res.status(200).json({
      tripId,
      tripStatus: updated.trip_status,
      actualDeparture: updated.actual_departure,
      message: 'Trip started and actual departure time recorded.',
    });
  });

  // ---------------------------------------------------------------------------
  // 3. POST /api/conductor/trips/:tripId/complete
  //    Completes an active assigned trip, records actual_arrival, stops GPS.
  // ---------------------------------------------------------------------------
  router.post('/trips/:tripId/complete', async (req: Request, res: Response) => {
    const auth = await verifyActiveConductor(req, res, deps, ['my-trips', 'dashboard', 'trip-details']);
    if (!auth) return;
    const { conductor, adminClient } = auth;

    const tripId = String(req.params.tripId ?? '').trim();
    if (!UUID_REGEX.test(tripId)) {
      res.status(400).json({ error: 'Invalid trip identifier.' });
      return;
    }

    const owned = await loadOwnedTrip(adminClient, tripId, conductor);
    if (!owned.trip) {
      res.status(owned.errorStatus).json({ error: owned.errorMessage });
      return;
    }

    const validation = validateConductorTripComplete({
      tripStatus: owned.trip.trip_status as TripStatus,
      actualDeparture: owned.trip.actual_departure ? String(owned.trip.actual_departure) : null,
      actualArrival: owned.trip.actual_arrival ? String(owned.trip.actual_arrival) : null,
    });

    if (!validation.ok) {
      res.status(400).json({ code: validation.code, error: validation.error });
      return;
    }

    const nowIso = new Date().toISOString();
    const { data: updated, error: updateErr } = await adminClient
      .from('trips')
      .update({
        trip_status: 'completed',
        actual_arrival: nowIso,
      })
      .eq('id', tripId)
      .eq('conductor_id', conductor.id)
      .neq('trip_status', 'completed')
      .select('*')
      .maybeSingle();

    if (updateErr || !updated) {
      res.status(409).json({
        error:
          updateErr?.message ??
          'Trip was already completed or updated concurrently.',
      });
      return;
    }

    // Automatically stop active live GPS sharing when trip completes
    try {
      await adminClient
        .from('bus_live_locations')
        .update({
          tracking_state: 'stopped',
          is_active: false,
          updated_at: nowIso,
        })
        .eq('trip_id', tripId);
    } catch {
      // Non-blocking if live location row didn't exist
    }

    await writeConductorAuditLog(adminClient, conductor, 'status_changed', 'trip', tripId, {
      conductor_action: 'trip_completed',
      trip_code: updated.trip_code,
      actual_arrival: nowIso,
    });

    res.status(200).json({
      tripId,
      tripStatus: updated.trip_status,
      actualArrival: updated.actual_arrival,
      message: 'Trip marked completed and live GPS sharing stopped.',
    });
  });

  // ---------------------------------------------------------------------------
  // 4. POST /api/conductor/trips/:tripId/stops/:routeStopId
  //    Records official Bus Stand Arrival or Departure for an assigned trip.
  // ---------------------------------------------------------------------------
  router.post('/trips/:tripId/stops/:routeStopId', async (req: Request, res: Response) => {
    const auth = await verifyActiveConductor(req, res, deps, ['bus-stands']);
    if (!auth) return;
    const { conductor, adminClient } = auth;

    const tripId = String(req.params.tripId ?? '').trim();
    const routeStopId = String(req.params.routeStopId ?? '').trim();
    if (!UUID_REGEX.test(tripId) || !UUID_REGEX.test(routeStopId)) {
      res.status(400).json({ error: 'Valid trip ID and route stop ID are required.' });
      return;
    }

    const owned = await loadOwnedTrip(adminClient, tripId, conductor);
    if (!owned.trip) {
      res.status(owned.errorStatus).json({ error: owned.errorMessage });
      return;
    }

    const actionCheck = validateConductorStopAction({
      tripStatus: owned.trip.trip_status as TripStatus,
      eventType: typeof req.body?.eventType === 'string' ? req.body.eventType : '',
    });
    if (!actionCheck.ok) {
      res.status(400).json({ error: actionCheck.error });
      return;
    }

    // Ensure the stop genuinely belongs to this trip's official route
    const { data: stopRow, error: stopErr } = await adminClient
      .from('route_stops')
      .select('id, route_id, bus_stand_id, scheduled_offset_minutes')
      .eq('id', routeStopId)
      .eq('route_id', owned.trip.route_id)
      .maybeSingle();

    if (stopErr || !stopRow) {
      res.status(400).json({
        error: 'Selected bus stand is not part of this trip’s official route.',
      });
      return;
    }

    const { data: existingEvent } = await adminClient
      .from('trip_stop_events')
      .select('*')
      .eq('trip_id', tripId)
      .eq('route_stop_id', routeStopId)
      .maybeSingle();

    const nowIso = new Date().toISOString();
    const depMs = Date.parse(String(owned.trip.scheduled_departure));
    const offsetMin =
      typeof stopRow.scheduled_offset_minutes === 'number'
        ? stopRow.scheduled_offset_minutes
        : null;
    const scheduledMs =
      Number.isFinite(depMs) && offsetMin !== null ? depMs + offsetMin * 60_000 : null;
    const computedDelay =
      scheduledMs !== null ? Math.round((Date.now() - scheduledMs) / 60_000) : null;

    const arrivedAt =
      actionCheck.eventType === 'arrived'
        ? existingEvent?.arrived_at ?? nowIso
        : existingEvent?.arrived_at ?? nowIso;
    const departedAt =
      actionCheck.eventType === 'departed'
        ? nowIso
        : existingEvent?.departed_at ?? null;

    const { data: savedEvent, error: upsertErr } = await adminClient
      .from('trip_stop_events')
      .upsert(
        {
          trip_id: tripId,
          route_stop_id: routeStopId,
          bus_stand_id: stopRow.bus_stand_id,
          depot_id: owned.trip.depot_id,
          event_type: actionCheck.eventType,
          confirmed_by: 'conductor',
          arrived_at: arrivedAt,
          departed_at: departedAt,
          delay_minutes: computedDelay,
        },
        { onConflict: 'trip_id,route_stop_id' }
      )
      .select('*')
      .single();

    if (upsertErr) {
      if (isMissingSchemaError(upsertErr)) {
        res.status(503).json({
          error: 'Trip stop event tracking tables are not yet deployed in Supabase.',
        });
        return;
      }
      res.status(500).json({ error: `Unable to record bus stand event: ${upsertErr.message}` });
      return;
    }

    await writeConductorAuditLog(adminClient, conductor, 'trip_updated', 'trip', tripId, {
      conductor_action:
        actionCheck.eventType === 'arrived' ? 'stop_arrival_marked' : 'stop_departure_marked',
      route_stop_id: routeStopId,
      bus_stand_id: stopRow.bus_stand_id,
      arrived_at: arrivedAt,
      departed_at: departedAt,
    });

    res.status(200).json({
      event: savedEvent as TripStopEventRecord,
      message:
        actionCheck.eventType === 'arrived'
          ? 'Bus stand arrival recorded.'
          : 'Bus stand departure recorded.',
    });
  });

  // ---------------------------------------------------------------------------
  // 5. POST /api/conductor/trips/:tripId/gps
  //    Controlled Conductor Mobile GPS sharing with Driver stream conflict guard.
  // ---------------------------------------------------------------------------
  router.post('/trips/:tripId/gps', async (req: Request, res: Response) => {
    const auth = await verifyActiveConductor(req, res, deps, ['live-location']);
    if (!auth) return;
    const { conductor, adminClient } = auth;

    if (!enforceRateLimit(gpsRateLimiter, req, res, `conductor-gps:${conductor.id}`)) {
      return;
    }

    const tripId = String(req.params.tripId ?? '').trim();
    if (!UUID_REGEX.test(tripId)) {
      res.status(400).json({ error: 'Invalid trip identifier.' });
      return;
    }

    const owned = await loadOwnedTrip(adminClient, tripId, conductor);
    if (!owned.trip) {
      res.status(owned.errorStatus).json({ error: owned.errorMessage });
      return;
    }

    if (!owned.trip.bus_id) {
      res.status(400).json({
        error: 'No bus is assigned to this trip yet. Contact Depot Operations.',
      });
      return;
    }

    if (
      req.body?.trackingState === 'active' &&
      (owned.trip.trip_status === 'cancelled' || owned.trip.trip_status === 'completed')
    ) {
      res.status(400).json({
        error: `Cannot broadcast live GPS for a ${owned.trip.trip_status} trip.`,
      });
      return;
    }

    const gpsCheck = validateConductorGpsReading({
      trackingState: String(req.body?.trackingState ?? ''),
      latitude: req.body?.latitude,
      longitude: req.body?.longitude,
      accuracyMeters: req.body?.accuracyMeters,
      speedKmph: req.body?.speedKmph,
      headingDeg: req.body?.headingDeg,
    });

    if (!gpsCheck.ok) {
      res.status(400).json({ error: gpsCheck.error });
      return;
    }

    const takeOverSource = Boolean(req.body?.takeOverSource);

    // Check existing live location row for active driver GPS conflict
    const { data: existingLoc, error: existingErr } = await adminClient
      .from('bus_live_locations')
      .select('*')
      .eq('trip_id', tripId)
      .maybeSingle();

    if (isMissingSchemaError(existingErr)) {
      res.status(503).json({
        error: 'Live GPS table (bus_live_locations) is pending database migration.',
      });
      return;
    }

    if (gpsCheck.trackingState === 'active') {
      const conflict = checkGpsSourceConflict({
        existingLocation: existingLoc as ConductorLiveLocationState | null,
        conductorUserId: conductor.id,
        takeOverSource,
      });

      if (conflict.conflict) {
        res.status(409).json({
          code: 'GPS_SOURCE_ACTIVE_ON_DRIVER',
          error:
            'Driver device is already actively sharing live GPS for this trip. Confirm source handover only if the driver device is offline or switching to the conductor device.',
          activeSourceRole: conflict.activeSourceRole,
          lastUpdatedAt: conflict.lastUpdatedAt,
        });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const recordedAt =
      typeof req.body?.gpsRecordedAt === 'string' && Number.isFinite(Date.parse(req.body.gpsRecordedAt))
        ? new Date(req.body.gpsRecordedAt).toISOString()
        : nowIso;

    const basePayload = {
      trip_id: tripId,
      bus_id: owned.trip.bus_id,
      depot_id: owned.trip.depot_id,
      latitude: gpsCheck.latitude,
      longitude: gpsCheck.longitude,
      accuracy_meters: gpsCheck.accuracyMeters,
      speed_kmph: gpsCheck.speedKmph,
      heading_deg: gpsCheck.headingDeg,
      gps_recorded_at: recordedAt,
      tracking_state: gpsCheck.trackingState,
      is_active: gpsCheck.trackingState === 'active',
    };

    const extendedPayload = {
      ...basePayload,
      active_source_role: 'conductor',
      active_source_user_id: conductor.id,
      source_claimed_at: nowIso,
    };

    let upsertRes = await adminClient
      .from('bus_live_locations')
      .upsert(extendedPayload, { onConflict: 'trip_id' })
      .select('*')
      .single();

    // Graceful fallback if optional controlled-source columns haven't been migrated yet
    if (
      upsertRes.error &&
      (upsertRes.error.code === '42703' ||
        (upsertRes.error.message ?? '').toLowerCase().includes('active_source_role'))
    ) {
      upsertRes = await adminClient
        .from('bus_live_locations')
        .upsert(basePayload, { onConflict: 'trip_id' })
        .select('*')
        .single();
    }

    if (upsertRes.error) {
      res.status(500).json({
        error: `Unable to save live GPS telemetry: ${upsertRes.error.message}`,
      });
      return;
    }

    if (takeOverSource) {
      await writeConductorAuditLog(adminClient, conductor, 'trip_updated', 'trip', tripId, {
        conductor_action: 'gps_source_handover_to_conductor',
      });
    }

    res.status(200).json({
      liveLocation: upsertRes.data as BusLiveLocationRecord,
    });
  });

  // ---------------------------------------------------------------------------
  // 6. GET /api/conductor/trips/:tripId/boarding
  //    Privacy-safe passenger boarding manifest for this assigned trip.
  // ---------------------------------------------------------------------------
  router.get('/trips/:tripId/boarding', async (req: Request, res: Response) => {
    const auth = await verifyActiveConductor(req, res, deps, ['passenger-boarding', 'dashboard']);
    if (!auth) return;
    const { conductor, adminClient } = auth;

    const tripId = String(req.params.tripId ?? '').trim();
    if (!UUID_REGEX.test(tripId)) {
      res.status(400).json({ error: 'Invalid trip identifier.' });
      return;
    }

    const owned = await loadOwnedTrip(adminClient, tripId, conductor);
    if (!owned.trip) {
      res.status(owned.errorStatus).json({ error: owned.errorMessage });
      return;
    }

    const { data: bookingRows, error: bookingErr } = await adminClient
      .from('bookings')
      .select(
        'id, pnr_number, boarding_stand_name, dropping_stand_name, booking_status, payment_status'
      )
      .eq('trip_id', tripId)
      .in('booking_status', ['confirmed', 'completed']);

    if (isMissingSchemaError(bookingErr)) {
      const unavailablePayload: ConductorTripBoardingPayload = {
        tripId,
        tripCode: String(owned.trip.trip_code),
        bookingIntegrationAvailable: false,
        boardingColumnAvailable: false,
        totalPassengers: 0,
        boardedCount: 0,
        notBoardedCount: 0,
        passengers: [],
      };
      res.status(200).json(unavailablePayload);
      return;
    }

    if (bookingErr) {
      res.status(500).json({ error: `Unable to load trip bookings: ${bookingErr.message}` });
      return;
    }

    const bookings = bookingRows ?? [];
    if (bookings.length === 0) {
      const emptyPayload: ConductorTripBoardingPayload = {
        tripId,
        tripCode: String(owned.trip.trip_code),
        bookingIntegrationAvailable: true,
        boardingColumnAvailable: true,
        totalPassengers: 0,
        boardedCount: 0,
        notBoardedCount: 0,
        passengers: [],
      };
      res.status(200).json(emptyPayload);
      return;
    }

    const bookingIds = bookings.map((b) => String(b.id));
    const bookingMap = new Map(bookings.map((b) => [String(b.id), b]));

    let boardingColumnAvailable = true;
    type BoardingPaxRow = {
      id: unknown;
      booking_id: unknown;
      full_name: unknown;
      seat_number: unknown;
      passenger_status: unknown;
      boarding_status?: string | null;
      boarded_at?: string | null;
    };

    const paxRowsRes = await adminClient
      .from('booking_passengers')
      .select('id, booking_id, full_name, seat_number, passenger_status, boarding_status, boarded_at')
      .in('booking_id', bookingIds)
      .eq('passenger_status', 'confirmed')
      .order('seat_number', { ascending: true });

    let paxRows: BoardingPaxRow[] = [];
    let paxLoadError = paxRowsRes.error;

    if (
      paxRowsRes.error &&
      (paxRowsRes.error.code === '42703' ||
        (paxRowsRes.error.message ?? '').toLowerCase().includes('boarding_status'))
    ) {
      boardingColumnAvailable = false;
      const fallbackPax = await adminClient
        .from('booking_passengers')
        .select('id, booking_id, full_name, seat_number, passenger_status')
        .in('booking_id', bookingIds)
        .eq('passenger_status', 'confirmed')
        .order('seat_number', { ascending: true });
      paxLoadError = fallbackPax.error;
      paxRows = (fallbackPax.data ?? []).map((row) => ({
        ...row,
        boarding_status: 'not_boarded',
        boarded_at: null,
      }));
    } else {
      paxRows = (paxRowsRes.data ?? []) as BoardingPaxRow[];
    }

    if (paxLoadError) {
      res.status(500).json({
        error: `Unable to load passenger boarding manifest: ${paxLoadError.message}`,
      });
      return;
    }

    const passengers: ConductorBoardingPassenger[] = paxRows.map((row) => {
      const booking = bookingMap.get(String(row.booking_id));
      const bStatus = (row.boarding_status ?? 'not_boarded') as PassengerBoardingState;
      return {
        passengerId: String(row.id),
        bookingId: String(row.booking_id),
        pnrNumber: booking ? String(booking.pnr_number) : '—',
        passengerName: String(row.full_name),
        seatNumber: String(row.seat_number),
        boardingStandName: booking ? String(booking.boarding_stand_name) : '—',
        droppingStandName: booking ? String(booking.dropping_stand_name) : '—',
        bookingStatus: booking ? String(booking.booking_status) : 'confirmed',
        paymentStatus: booking ? String(booking.payment_status) : 'paid',
        boardingStatus: bStatus,
        boardedAt: row.boarded_at ? String(row.boarded_at) : null,
      };
    });

    const boardedCount = passengers.filter((p) => p.boardingStatus === 'boarded').length;
    const notBoardedCount = passengers.filter((p) => p.boardingStatus !== 'boarded').length;

    const payload: ConductorTripBoardingPayload = {
      tripId,
      tripCode: String(owned.trip.trip_code),
      bookingIntegrationAvailable: true,
      boardingColumnAvailable,
      totalPassengers: passengers.length,
      boardedCount,
      notBoardedCount,
      passengers,
    };

    res.status(200).json(payload);
  });

  // ---------------------------------------------------------------------------
  // 7. POST /api/conductor/trips/:tripId/boarding/verify
  //    Verifies a passenger's QR code or PNR against this conductor's trip.
  // ---------------------------------------------------------------------------
  router.post('/trips/:tripId/boarding/verify', async (req: Request, res: Response) => {
    const auth = await verifyActiveConductor(req, res, deps, ['passenger-boarding']);
    if (!auth) return;
    const { conductor, adminClient } = auth;

    if (!enforceRateLimit(verifyRateLimiter, req, res, `conductor-verify:${conductor.id}`)) {
      return;
    }

    const tripId = String(req.params.tripId ?? '').trim();
    if (!UUID_REGEX.test(tripId)) {
      res.status(400).json({ error: 'Invalid trip identifier.' });
      return;
    }

    const owned = await loadOwnedTrip(adminClient, tripId, conductor);
    if (!owned.trip) {
      res.status(owned.errorStatus).json({ error: owned.errorMessage });
      return;
    }

    const parsed = parseTicketLookupInput(String(req.body?.code ?? ''));
    if (parsed.kind === 'invalid') {
      res.status(400).json({
        error: 'Enter a valid booking PNR (e.g. MSRTC-XXXXXXXX) or digital ticket QR code.',
      });
      return;
    }

    let query = adminClient
      .from('bookings')
      .select(
        'id, pnr_number, trip_id, boarding_stand_name, dropping_stand_name, booking_status, payment_status, ticket_verification_code'
      );

    if (parsed.kind === 'qr_code') {
      query = query.eq('ticket_verification_code', parsed.verificationCode);
    } else {
      query = query.eq('pnr_number', parsed.pnrNumber);
    }

    const { data: bookingRow, error: bookingErr } = await query.maybeSingle();

    if (isMissingSchemaError(bookingErr)) {
      res.status(503).json({
        error: 'Official booking verification is not yet connected in this database environment.',
      });
      return;
    }

    if (bookingErr || !bookingRow) {
      const notFound: ConductorTicketVerificationResult = {
        verified: false,
        reason: 'No matching MSRTC reservation found for this booking reference or QR code.',
        pnrNumber: null,
        bookingStatus: null,
        paymentStatus: null,
        boardingStandName: null,
        droppingStandName: null,
        belongsToAssignedTrip: false,
        passengers: [],
      };
      res.status(200).json(notFound);
      return;
    }

    // Verify cryptographic ticket signature when QR code was provided
    if (parsed.kind === 'qr_code') {
      const sigOk = verifyTicketQrPayload(
        String(bookingRow.ticket_verification_code),
        String(bookingRow.pnr_number),
        String(bookingRow.id)
      );
      if (!sigOk) {
        const tampered: ConductorTicketVerificationResult = {
          verified: false,
          reason: 'Ticket QR signature verification failed. Do not accept altered digital tickets.',
          pnrNumber: String(bookingRow.pnr_number),
          bookingStatus: String(bookingRow.booking_status),
          paymentStatus: String(bookingRow.payment_status),
          boardingStandName: null,
          droppingStandName: null,
          belongsToAssignedTrip: false,
          passengers: [],
        };
        res.status(200).json(tampered);
        return;
      }
    }

    const belongsToAssignedTrip = String(bookingRow.trip_id) === tripId;
    if (!belongsToAssignedTrip) {
      const wrongTrip: ConductorTicketVerificationResult = {
        verified: false,
        reason:
          'Valid ticket found, but it is booked for a different bus trip or journey date — not this assigned trip.',
        pnrNumber: String(bookingRow.pnr_number),
        bookingStatus: String(bookingRow.booking_status),
        paymentStatus: String(bookingRow.payment_status),
        boardingStandName: String(bookingRow.boarding_stand_name),
        droppingStandName: String(bookingRow.dropping_stand_name),
        belongsToAssignedTrip: false,
        passengers: [],
      };
      res.status(200).json(wrongTrip);
      return;
    }

    const isConfirmed =
      bookingRow.booking_status === 'confirmed' &&
      (bookingRow.payment_status === 'paid' || bookingRow.payment_status === 'test_paid');

    type VerifyPaxRow = {
      id: unknown;
      booking_id: unknown;
      full_name: unknown;
      seat_number: unknown;
      passenger_status: unknown;
      boarding_status?: string | null;
      boarded_at?: string | null;
    };

    const paxRes = await adminClient
      .from('booking_passengers')
      .select('id, booking_id, full_name, seat_number, passenger_status, boarding_status, boarded_at')
      .eq('booking_id', bookingRow.id)
      .order('seat_number', { ascending: true });

    let verifiedPaxRows: VerifyPaxRow[] = [];
    if (
      paxRes.error &&
      (paxRes.error.code === '42703' ||
        (paxRes.error.message ?? '').toLowerCase().includes('boarding_status'))
    ) {
      const fallback = await adminClient
        .from('booking_passengers')
        .select('id, booking_id, full_name, seat_number, passenger_status')
        .eq('booking_id', bookingRow.id)
        .order('seat_number', { ascending: true });
      verifiedPaxRows = (fallback.data ?? []).map((r) => ({
        ...r,
        boarding_status: 'not_boarded',
        boarded_at: null,
      }));
    } else {
      verifiedPaxRows = (paxRes.data ?? []) as VerifyPaxRow[];
    }

    const passengers: ConductorBoardingPassenger[] = verifiedPaxRows.map((row) => ({
      passengerId: String(row.id),
      bookingId: String(row.booking_id),
      pnrNumber: String(bookingRow.pnr_number),
      passengerName: String(row.full_name),
      seatNumber: String(row.seat_number),
      boardingStandName: String(bookingRow.boarding_stand_name),
      droppingStandName: String(bookingRow.dropping_stand_name),
      bookingStatus: String(bookingRow.booking_status),
      paymentStatus: String(bookingRow.payment_status),
      boardingStatus: (row.boarding_status ?? 'not_boarded') as PassengerBoardingState,
      boardedAt: row.boarded_at ? String(row.boarded_at) : null,
    }));

    const result: ConductorTicketVerificationResult = {
      verified: isConfirmed,
      reason: isConfirmed
        ? 'Verified confirmed MSRTC ticket for this assigned trip.'
        : `Ticket status is "${bookingRow.booking_status}" (payment: "${bookingRow.payment_status}") and cannot be boarded.`,
      pnrNumber: String(bookingRow.pnr_number),
      bookingStatus: String(bookingRow.booking_status),
      paymentStatus: String(bookingRow.payment_status),
      boardingStandName: String(bookingRow.boarding_stand_name),
      droppingStandName: String(bookingRow.dropping_stand_name),
      belongsToAssignedTrip: true,
      passengers,
    };

    res.status(200).json(result);
  });

  // ---------------------------------------------------------------------------
  // 8. PATCH /api/conductor/trips/:tripId/boarding/:passengerId
  //    Marks a passenger as boarded / not_boarded / no_show on this trip.
  // ---------------------------------------------------------------------------
  router.patch('/trips/:tripId/boarding/:passengerId', async (req: Request, res: Response) => {
    const auth = await verifyActiveConductor(req, res, deps, ['passenger-boarding']);
    if (!auth) return;
    const { conductor, adminClient } = auth;

    const tripId = String(req.params.tripId ?? '').trim();
    const passengerId = String(req.params.passengerId ?? '').trim();
    if (!UUID_REGEX.test(tripId) || !UUID_REGEX.test(passengerId)) {
      res.status(400).json({ error: 'Valid trip ID and passenger ID are required.' });
      return;
    }

    const owned = await loadOwnedTrip(adminClient, tripId, conductor);
    if (!owned.trip) {
      res.status(owned.errorStatus).json({ error: owned.errorMessage });
      return;
    }

    if (owned.trip.trip_status === 'cancelled' || owned.trip.trip_status === 'completed') {
      res.status(400).json({
        error: `Cannot update boarding status on a ${owned.trip.trip_status} trip.`,
      });
      return;
    }

    const nextStatus = String(req.body?.boardingStatus ?? '').trim();
    if (!VALID_BOARDING_STATES.includes(nextStatus as PassengerBoardingState)) {
      res.status(400).json({ error: 'Invalid boarding status.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const { data: updated, error: updateErr } = await adminClient
      .from('booking_passengers')
      .update({
        boarding_status: nextStatus,
        boarded_at: nextStatus === 'boarded' ? nowIso : null,
        boarded_by: nextStatus === 'boarded' ? conductor.id : null,
      })
      .eq('id', passengerId)
      .eq('trip_id', tripId)
      .eq('passenger_status', 'confirmed')
      .select('id, seat_number, boarding_status, boarded_at')
      .maybeSingle();

    if (isMissingSchemaError(updateErr)) {
      res.status(503).json({
        error:
          'Apply migration 20261207000300_conductor_dashboard_and_permissions.sql in Supabase to save passenger boarding confirmations.',
      });
      return;
    }

    if (updateErr || !updated) {
      res.status(404).json({
        error: updateErr?.message ?? 'Confirmed passenger record not found on this trip.',
      });
      return;
    }

    await writeConductorAuditLog(adminClient, conductor, 'trip_updated', 'trip', tripId, {
      conductor_action: 'passenger_boarding_updated',
      passenger_id: passengerId,
      seat_number: updated.seat_number,
      boarding_status: nextStatus,
    });

    res.status(200).json({
      passengerId: String(updated.id),
      boardingStatus: updated.boarding_status as PassengerBoardingState,
      boardedAt: updated.boarded_at ? String(updated.boarded_at) : null,
    });
  });

  // ---------------------------------------------------------------------------
  // 9. GET /api/conductor/incidents & POST /api/conductor/incidents
  //    Operational delay & incident reporting routed to Depot Operations.
  //    NEVER alters official trip schedules automatically.
  // ---------------------------------------------------------------------------
  router.get('/incidents', async (req: Request, res: Response) => {
    const auth = await verifyActiveConductor(req, res, deps, ['report-issue', 'dashboard']);
    if (!auth) return;
    const { conductor, adminClient } = auth;

    const { data, error } = await adminClient
      .from('pilot_incidents')
      .select('*')
      .eq('reported_by_user_id', conductor.id)
      .order('reported_at', { ascending: false })
      .limit(50);

    if (isMissingSchemaError(error)) {
      res.status(200).json({ incidents: [], schemaPending: true });
      return;
    }
    if (error) {
      res.status(500).json({ error: `Unable to load incident reports: ${error.message}` });
      return;
    }

    const incidents: ConductorIncidentRecord[] = (data ?? []).map((row) => ({
      id: String(row.id),
      incidentCode: String(row.incident_code),
      category: String(row.category),
      title: String(row.title),
      description: String(row.description),
      relatedTripId: row.related_trip_id ? String(row.related_trip_id) : null,
      relatedBusNumber: row.related_bus_number ? String(row.related_bus_number) : null,
      severity: row.severity as ConductorIncidentRecord['severity'],
      status: row.status as ConductorIncidentRecord['status'],
      latitude: typeof row.latitude === 'number' ? row.latitude : null,
      longitude: typeof row.longitude === 'number' ? row.longitude : null,
      locationLabel: row.location_label ? String(row.location_label) : null,
      reportedAt: String(row.reported_at ?? row.created_at),
      resolutionNotes: row.resolution_notes ? String(row.resolution_notes) : null,
    }));

    res.status(200).json({ incidents, schemaPending: false });
  });

  router.post('/incidents', async (req: Request, res: Response) => {
    const auth = await verifyActiveConductor(req, res, deps, ['report-issue']);
    if (!auth) return;
    const { conductor, adminClient } = auth;

    if (!enforceRateLimit(incidentRateLimiter, req, res, `conductor-incident:${conductor.id}`)) {
      return;
    }

    const validation = validateConductorIncidentInput(req.body ?? {});
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const rawTripId = typeof req.body?.tripId === 'string' ? req.body.tripId.trim() : '';
    let relatedTripId: string | null = null;
    let relatedBusId: string | null = null;
    let relatedBusNumber: string | null = null;

    if (rawTripId) {
      if (!UUID_REGEX.test(rawTripId)) {
        res.status(400).json({ error: 'Invalid trip selection.' });
        return;
      }
      const owned = await loadOwnedTrip(adminClient, rawTripId, conductor);
      if (!owned.trip) {
        res.status(owned.errorStatus).json({ error: owned.errorMessage });
        return;
      }
      relatedTripId = String(owned.trip.id);
      relatedBusId = owned.trip.bus_id ? String(owned.trip.bus_id) : null;
      if (relatedBusId) {
        const { data: busRow } = await adminClient
          .from('buses')
          .select('registration_number')
          .eq('id', relatedBusId)
          .maybeSingle();
        relatedBusNumber = busRow?.registration_number ? String(busRow.registration_number) : null;
      }
    }

    const incidentCode = generateIncidentCode();
    const baseInsert = {
      incident_code: incidentCode,
      depot_id: conductor.depotId,
      category: validation.category,
      title: validation.title,
      description: validation.description,
      related_bus_id: relatedBusId,
      related_bus_number: relatedBusNumber,
      related_trip_id: relatedTripId,
      severity: validation.severity,
      status: 'open',
      reported_by_user_id: conductor.id,
      reported_by_label: `Conductor ${conductor.fullName} (${conductor.employeeCode})`,
    };

    const extendedInsert = {
      ...baseInsert,
      latitude: validation.latitude,
      longitude: validation.longitude,
      location_label: validation.locationLabel,
    };

    let insertRes = await adminClient
      .from('pilot_incidents')
      .insert(extendedInsert)
      .select('*')
      .single();

    // Fallback if optional lat/lng columns or new category constraint aren't migrated yet
    if (insertRes.error && (insertRes.error.code === '42703' || insertRes.error.code === '23514')) {
      const fallbackCategory =
        validation.category === 'gps_failure' ? 'gps_problem' : 'other';
      const fallbackDescription = `[${CONDUCTOR_INCIDENT_CATEGORY_LABELS[validation.category]}] ${validation.description}${
        validation.latitude !== null && validation.longitude !== null
          ? ` (GPS: ${validation.latitude.toFixed(5)}, ${validation.longitude.toFixed(5)})`
          : ''
      }`;
      insertRes = await adminClient
        .from('pilot_incidents')
        .insert({
          ...baseInsert,
          category: fallbackCategory,
          description: fallbackDescription,
        })
        .select('*')
        .single();
    }

    if (isMissingSchemaError(insertRes.error)) {
      res.status(503).json({
        error: 'Incident reporting table is pending migration in Supabase.',
      });
      return;
    }

    if (insertRes.error || !insertRes.data) {
      res.status(500).json({
        error: `Unable to submit incident report: ${insertRes.error?.message ?? 'Unknown error'}`,
      });
      return;
    }

    // Notify active Depot Operations & Depot Manager officers in the same depot
    try {
      const { data: depotOfficers } = await adminClient
        .from('profiles')
        .select('id, roles:role_id(code)')
        .eq('depot_id', conductor.depotId)
        .eq('status', 'active');

      const recipientIds = (depotOfficers ?? [])
        .filter((officer) => {
          const r = Array.isArray(officer.roles)
            ? officer.roles[0]
            : (officer.roles as { code?: string } | null);
          return r?.code === 'depot_operations' || r?.code === 'depot_manager';
        })
        .map((o) => String(o.id));

      if (recipientIds.length > 0) {
        const title = `${CONDUCTOR_INCIDENT_CATEGORY_LABELS[validation.category]} (${incidentCode})`;
        const message = `${conductor.fullName} (${conductor.employeeCode}) reported ${CONDUCTOR_INCIDENT_CATEGORY_LABELS[validation.category]}${
          relatedBusNumber ? ` on bus ${relatedBusNumber}` : ''
        }: ${validation.description.slice(0, 180)}`;

        await createInAppNotifications(
          adminClient,
          recipientIds.map((recipientUserId) => ({
            recipientUserId,
            notificationType: 'account_update',
            title,
            message,
            relatedRecordId: relatedTripId ?? String(insertRes.data.id),
            relatedEntityType: 'system',
            actionPath: '/staff/depot-operations',
            metadata: {
              incidentCode,
              category: validation.category,
              severity: validation.severity,
              conductorEmployeeCode: conductor.employeeCode,
            },
          }))
        );
      }
    } catch {
      // Non-blocking: incident is already persisted in Supabase
    }

    if (relatedTripId) {
      await writeConductorAuditLog(adminClient, conductor, 'trip_updated', 'trip', relatedTripId, {
        conductor_action: 'incident_reported',
        incident_code: incidentCode,
        category: validation.category,
        severity: validation.severity,
      });
    }

    const row = insertRes.data;
    const saved: ConductorIncidentRecord = {
      id: String(row.id),
      incidentCode: String(row.incident_code),
      category: String(row.category),
      title: String(row.title),
      description: String(row.description),
      relatedTripId: row.related_trip_id ? String(row.related_trip_id) : null,
      relatedBusNumber: row.related_bus_number ? String(row.related_bus_number) : null,
      severity: row.severity as ConductorIncidentRecord['severity'],
      status: row.status as ConductorIncidentRecord['status'],
      latitude: typeof row.latitude === 'number' ? row.latitude : null,
      longitude: typeof row.longitude === 'number' ? row.longitude : null,
      locationLabel: row.location_label ? String(row.location_label) : null,
      reportedAt: String(row.reported_at ?? row.created_at),
      resolutionNotes: row.resolution_notes ? String(row.resolution_notes) : null,
    };

    res.status(201).json({
      incident: saved,
      message: `Incident ${saved.incidentCode} sent to ${conductor.depotName} Operations.`,
    });
  });

  // ---------------------------------------------------------------------------
  // 10. PATCH /api/conductor/profile
  //     Updates ONLY permitted contact phone field. Blocks role/ID/status edits.
  // ---------------------------------------------------------------------------
  router.patch('/profile', async (req: Request, res: Response) => {
    const auth = await verifyActiveConductor(req, res, deps, ['profile']);
    if (!auth) return;
    const { conductor, adminClient } = auth;

    const validation = validateConductorProfileUpdate(
      (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>
    );

    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const { data: updated, error: updateErr } = await adminClient
      .from('profiles')
      .update({ phone: validation.phone })
      .eq('id', conductor.id)
      .select('id, phone')
      .single();

    if (updateErr || !updated) {
      res.status(500).json({
        error: `Unable to update conductor contact details: ${updateErr?.message ?? 'Unknown error'}`,
      });
      return;
    }

    await writeConductorAuditLog(adminClient, conductor, 'employee_updated', 'profile', conductor.id, {
      conductor_action: 'profile_phone_updated',
    });

    res.status(200).json({
      phone: updated.phone ? String(updated.phone) : null,
      message: 'Registered mobile number updated.',
    });
  });

  return router;
}
