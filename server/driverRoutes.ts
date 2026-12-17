import crypto from 'crypto';
import { Router, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  BusLiveLocationRecord,
  TripStatus,
  TripStopEventRecord,
} from '../src/types/database.ts';
import type {
  DriverAssignedTrip,
  DriverDashboardPayload,
  DriverIncidentRecord,
  DriverLiveLocationState,
  DriverProfileInfo,
  DriverTripStopItem,
  DriverVehicleInspectionRecord,
  VehicleInspectionOverallStatus,
} from '../src/types/driver.ts';
import {
  checkDriverGpsSourceConflict,
  DRIVER_INCIDENT_CATEGORY_LABELS,
  getTodayIsoDateIst,
  resolveDriverDisplayStatus,
  validateDriverGpsReading,
  validateDriverIncidentInput,
  validateDriverProfileUpdate,
  validateDriverTripComplete,
  validateDriverTripStart,
  validateVehicleInspectionInput,
} from './driver/driverValidation.ts';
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

interface DriverRouterDeps {
  getClients: () => {
    userAuthClient: SupabaseClient;
    adminClient: SupabaseClient;
  } | null;
  extractBearerToken: (req: Request) => string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const driverActionLimiter = new SlidingWindowRateLimiter(60, 60_000);
const driverGpsLimiter = new SlidingWindowRateLimiter(30, 60_000);

function isMissingSchemaError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  const msg = (error.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the column')
  );
}

function addMinutesIso(baseIso: string, offsetMinutes: number | null): string | null {
  if (offsetMinutes === null || !Number.isFinite(offsetMinutes)) return null;
  const ms = Date.parse(baseIso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + offsetMinutes * 60_000).toISOString();
}

async function writeDriverAuditLog(
  adminClient: SupabaseClient,
  driver: DriverProfileInfo,
  action: 'trip_updated' | 'status_changed' | 'employee_updated',
  entityType: 'trip' | 'profile',
  entityId: string,
  metadata: Record<string, unknown>
): Promise<void> {
  try {
    await adminClient.from('audit_logs').insert({
      actor_id: driver.id,
      actor_role_code: 'driver',
      action,
      entity_type: entityType,
      entity_id: entityId,
      division_id: driver.divisionId,
      depot_id: driver.depotId,
      metadata,
    });
  } catch {
    // Non-blocking audit logging
  }
}

async function notifyDepotOfficers(
  adminClient: SupabaseClient,
  depotId: string,
  title: string,
  message: string,
  relatedRecordId: string,
  metadata: Record<string, unknown>
): Promise<void> {
  try {
    const { data: depotOfficers } = await adminClient
      .from('profiles')
      .select('id, roles:role_id(code)')
      .eq('depot_id', depotId)
      .eq('status', 'active');

    const recipientIds = (depotOfficers ?? [])
      .filter((officer) => {
        const r = Array.isArray(officer.roles)
          ? officer.roles[0]
          : (officer.roles as { code?: string } | null);
        return (
          r?.code === 'depot_operations' ||
          r?.code === 'depot_manager' ||
          r?.code === 'traffic_operations'
        );
      })
      .map((o) => String(o.id));

    if (recipientIds.length > 0) {
      await createInAppNotifications(
        adminClient,
        recipientIds.map((recipientUserId) => ({
          recipientUserId,
          notificationType: 'account_update',
          title,
          message,
          relatedRecordId,
          relatedEntityType: 'system',
          actionPath: '/staff/depot-operations',
          metadata,
        }))
      );
    }
  } catch {
    // Non-blocking depot notification
  }
}

async function requireAuthenticatedDriver(
  req: Request,
  res: Response,
  deps: DriverRouterDeps,
  requiredModules?: string[]
): Promise<{
  adminClient: SupabaseClient;
  driver: DriverProfileInfo;
  approvedModules: string[] | null;
} | null> {
  const token = deps.extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error: 'Authentication required. Sign in with an approved MSRTC Driver account.',
    });
    return null;
  }

  const clients = deps.getClients();
  if (!clients) {
    res.status(503).json({
      error: 'Server database service is not configured yet.',
    });
    return null;
  }

  const { userAuthClient, adminClient } = clients;

  const { data: authData, error: authError } = await userAuthClient.auth.getUser(token);
  if (authError || !authData.user) {
    res.status(401).json({
      error: 'Invalid or expired staff session. Please sign in again.',
    });
    return null;
  }

  let profileQuery = await adminClient
    .from('profiles')
    .select(
      `
      id,
      full_name,
      employee_code,
      email,
      phone,
      designation,
      status,
      depot_id,
      division_id,
      activated_at,
      approved_at,
      approved_modules,
      roles:role_id ( code, name ),
      depots:depot_id ( id, code, name ),
      divisions:division_id ( id, name )
    `
    )
    .eq('id', authData.user.id)
    .maybeSingle();

  if (profileQuery.error && isMissingSchemaError(profileQuery.error)) {
    profileQuery = (await adminClient
      .from('profiles')
      .select(
        `
        id,
        full_name,
        employee_code,
        email,
        phone,
        designation,
        status,
        depot_id,
        division_id,
        activated_at,
        approved_at,
        roles:role_id ( code, name ),
        depots:depot_id ( id, code, name ),
        divisions:division_id ( id, name )
      `
      )
      .eq('id', authData.user.id)
      .maybeSingle()) as typeof profileQuery;
  }

  const { data: profileRow, error: profileError } = profileQuery;

  if (profileError || !profileRow) {
    res.status(403).json({
      error: 'No approved MSRTC staff profile was found for this account.',
    });
    return null;
  }

  const roleJoin = Array.isArray(profileRow.roles)
    ? profileRow.roles[0]
    : (profileRow.roles as { code?: string; name?: string } | null);
  const depotJoin = Array.isArray(profileRow.depots)
    ? profileRow.depots[0]
    : (profileRow.depots as { id?: string; code?: string; name?: string } | null);
  const divisionJoin = Array.isArray(profileRow.divisions)
    ? profileRow.divisions[0]
    : (profileRow.divisions as { id?: string; name?: string } | null);

  if (roleJoin?.code !== 'driver') {
    res.status(403).json({
      error: 'Access denied. This portal is restricted strictly to approved MSRTC Driver accounts.',
    });
    return null;
  }

  if (profileRow.status !== 'active') {
    res.status(403).json({
      error: `Driver account status is "${profileRow.status}". Only approved, active Driver accounts may access this dashboard.`,
    });
    return null;
  }

  if (!profileRow.depot_id) {
    res.status(403).json({
      error: 'Driver account is missing an assigned MSRTC depot. Contact your Depot Manager.',
    });
    return null;
  }

  const approvedModules = extractApprovedModulesList(
    (profileRow as { approved_modules?: unknown }).approved_modules,
    authData.user.app_metadata
  );

  if (requiredModules && requiredModules.length > 0) {
    const allowed = requiredModules.some((mod) =>
      isModuleAllowed('driver', approvedModules, mod)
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

  const driver: DriverProfileInfo = {
    id: String(profileRow.id),
    fullName: String(profileRow.full_name ?? ''),
    employeeCode: String(profileRow.employee_code ?? ''),
    email: String(profileRow.email ?? authData.user.email ?? ''),
    phone: profileRow.phone ? String(profileRow.phone) : null,
    designation: profileRow.designation ? String(profileRow.designation) : 'Bus Driver',
    status: String(profileRow.status),
    roleCode: 'driver',
    roleName: String(roleJoin?.name ?? 'Driver'),
    depotId: String(profileRow.depot_id),
    depotCode: depotJoin?.code ? String(depotJoin.code) : null,
    depotName: String(depotJoin?.name ?? 'Assigned Depot'),
    divisionId: profileRow.division_id ? String(profileRow.division_id) : null,
    divisionName: divisionJoin?.name ? String(divisionJoin.name) : null,
    activatedAt: profileRow.activated_at ? String(profileRow.activated_at) : null,
    approvedAt: profileRow.approved_at ? String(profileRow.approved_at) : null,
  };

  return { adminClient, driver, approvedModules };
}

function mapInspectionRow(row: Record<string, unknown>): DriverVehicleInspectionRecord {
  return {
    id: String(row.id),
    tripId: String(row.trip_id),
    busId: String(row.bus_id),
    depotId: String(row.depot_id),
    driverId: String(row.driver_id),
    brakesOk: Boolean(row.brakes_ok),
    tyresOk: Boolean(row.tyres_ok),
    headlightsOk: Boolean(row.headlights_ok),
    indicatorsOk: Boolean(row.indicators_ok),
    mirrorsOk: Boolean(row.mirrors_ok),
    hornOk: Boolean(row.horn_ok),
    doorsOk: Boolean(row.doors_ok),
    emergencyEquipmentOk: Boolean(row.emergency_equipment_ok),
    fuelLevelOk: Boolean(row.fuel_level_ok),
    generalConditionOk: Boolean(row.general_condition_ok),
    overallStatus: row.overall_status as VehicleInspectionOverallStatus,
    notes: row.notes ? String(row.notes) : null,
    linkedIncidentId: row.linked_incident_id ? String(row.linked_incident_id) : null,
    inspectedAt: String(row.inspected_at ?? row.created_at),
  };
}

export function createDriverRouter(deps: DriverRouterDeps): Router {
  const router = Router();

  // ---------------------------------------------------------------------------
  // 1. GET /api/driver/dashboard — Driver profile, summary, assigned trips
  // ---------------------------------------------------------------------------
  router.get('/dashboard', async (req: Request, res: Response) => {
    const ctx = await requireAuthenticatedDriver(req, res, deps);
    if (!ctx) return;

    const { adminClient, driver } = ctx;
    const todayDateIst = getTodayIsoDateIst();
    const migrationWarnings: string[] = [];

    // Fetch trips assigned strictly to this driver across recent + upcoming dates
    const pastWindowDate = new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10);
    const futureWindowDate = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10);

    const { data: tripRows, error: tripsError } = await adminClient
      .from('trips')
      .select(
        `
        id,
        trip_code,
        journey_date,
        trip_status,
        scheduled_departure,
        scheduled_arrival,
        actual_departure,
        actual_arrival,
        depot_id,
        bus_id,
        route_id,
        driver_id,
        conductor_id,
        notes,
        depots:depot_id ( id, code, name ),
        buses:bus_id ( id, registration_number, capacity, bus_types:bus_type_id ( name ) ),
        routes:route_id ( id, code, name, origin_stand_id, destination_stand_id, distance_km, estimated_duration_minutes )
      `
      )
      .eq('driver_id', driver.id)
      .gte('journey_date', pastWindowDate)
      .lte('journey_date', futureWindowDate)
      .order('journey_date', { ascending: true })
      .order('scheduled_departure', { ascending: true });

    if (tripsError) {
      res.status(500).json({
        error: `Unable to load driver assigned trips: ${tripsError.message}`,
      });
      return;
    }

    const tripsList = tripRows ?? [];
    const tripIds = tripsList.map((t) => String(t.id));
    const routeIds = Array.from(
      new Set(tripsList.map((t) => String(t.route_id)).filter(Boolean))
    );
    const conductorIds = Array.from(
      new Set(
        tripsList
          .map((t) => (t.conductor_id ? String(t.conductor_id) : null))
          .filter((v): v is string => Boolean(v))
      )
    );

    // Fetch assigned conductor contact details (only for trips assigned to this driver)
    const conductorsById = new Map<
      string,
      { full_name: string; employee_code: string | null; phone: string | null }
    >();
    if (conductorIds.length > 0) {
      const { data: conductorRows } = await adminClient
        .from('profiles')
        .select('id, full_name, employee_code, phone')
        .in('id', conductorIds);
      for (const c of conductorRows ?? []) {
        conductorsById.set(String(c.id), {
          full_name: String(c.full_name ?? 'Assigned Conductor'),
          employee_code: c.employee_code ? String(c.employee_code) : null,
          phone: c.phone ? String(c.phone) : null,
        });
      }
    }

    // Fetch ordered route stops with bus stand coordinates
    const stopsByRouteId = new Map<
      string,
      Array<{
        id: string;
        route_id: string;
        bus_stand_id: string;
        stop_sequence: number;
        distance_from_origin_km: number | null;
        scheduled_offset_minutes: number | null;
        standCode: string;
        standName: string;
        city: string;
        latitude: number | null;
        longitude: number | null;
      }>
    >();

    if (routeIds.length > 0) {
      const { data: stopRows } = await adminClient
        .from('route_stops')
        .select(
          `
          id,
          route_id,
          bus_stand_id,
          stop_sequence,
          distance_from_origin_km,
          scheduled_offset_minutes,
          bus_stands:bus_stand_id ( id, code, name, city, latitude, longitude )
        `
        )
        .in('route_id', routeIds)
        .order('stop_sequence', { ascending: true });

      for (const s of stopRows ?? []) {
        const standJoin = Array.isArray(s.bus_stands)
          ? s.bus_stands[0]
          : (s.bus_stands as {
              code?: string;
              name?: string;
              city?: string;
              latitude?: number | null;
              longitude?: number | null;
            } | null);
        const list = stopsByRouteId.get(String(s.route_id)) ?? [];
        list.push({
          id: String(s.id),
          route_id: String(s.route_id),
          bus_stand_id: String(s.bus_stand_id),
          stop_sequence: Number(s.stop_sequence),
          distance_from_origin_km:
            typeof s.distance_from_origin_km === 'number'
              ? s.distance_from_origin_km
              : null,
          scheduled_offset_minutes:
            typeof s.scheduled_offset_minutes === 'number'
              ? s.scheduled_offset_minutes
              : null,
          standCode: String(standJoin?.code ?? ''),
          standName: String(standJoin?.name ?? 'Bus Stand'),
          city: String(standJoin?.city ?? ''),
          latitude: typeof standJoin?.latitude === 'number' ? standJoin.latitude : null,
          longitude: typeof standJoin?.longitude === 'number' ? standJoin.longitude : null,
        });
        stopsByRouteId.set(String(s.route_id), list);
      }
    }

    // Fetch live GPS locations & stop events (Phase 8 tables)
    let liveGpsSchemaAvailable = true;
    const liveLocationsByTripId = new Map<string, DriverLiveLocationState>();
    const stopEventsByTripId = new Map<string, TripStopEventRecord[]>();

    if (tripIds.length > 0) {
      const { data: liveRows, error: liveErr } = await adminClient
        .from('bus_live_locations')
        .select('*')
        .in('trip_id', tripIds);

      if (liveErr) {
        if (isMissingSchemaError(liveErr)) {
          liveGpsSchemaAvailable = false;
          migrationWarnings.push(
            'Phase 8 live GPS tables (bus_live_locations) are not yet applied in Supabase.'
          );
        }
      } else {
        for (const row of liveRows ?? []) {
          liveLocationsByTripId.set(
            String(row.trip_id),
            row as unknown as DriverLiveLocationState
          );
        }
      }

      const { data: eventRows, error: eventErr } = await adminClient
        .from('trip_stop_events')
        .select('*')
        .in('trip_id', tripIds)
        .order('stop_sequence', { ascending: true });

      if (!eventErr) {
        for (const ev of (eventRows ?? []) as unknown as TripStopEventRecord[]) {
          const list = stopEventsByTripId.get(ev.trip_id) ?? [];
          list.push(ev);
          stopEventsByTripId.set(ev.trip_id, list);
        }
      }
    }

    // Fetch vehicle inspections for these assigned trips
    let inspectionSchemaAvailable = true;
    const inspectionsByTripId = new Map<string, DriverVehicleInspectionRecord[]>();

    if (tripIds.length > 0) {
      const { data: inspRows, error: inspErr } = await adminClient
        .from('vehicle_inspections')
        .select('*')
        .eq('driver_id', driver.id)
        .in('trip_id', tripIds)
        .order('inspected_at', { ascending: false });

      if (inspErr) {
        if (isMissingSchemaError(inspErr)) {
          inspectionSchemaAvailable = false;
          migrationWarnings.push(
            'Vehicle inspection table (vehicle_inspections) is pending. Apply migration 20261207000400_driver_dashboard_and_vehicle_inspections.sql in Supabase.'
          );
        }
      } else {
        for (const row of inspRows ?? []) {
          const mapped = mapInspectionRow(row as Record<string, unknown>);
          const list = inspectionsByTripId.get(mapped.tripId) ?? [];
          list.push(mapped);
          inspectionsByTripId.set(mapped.tripId, list);
        }
      }
    }

    // Unread notifications count for this driver
    let unreadNotifications = 0;
    const { count: notifCount } = await adminClient
      .from('user_notifications')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_user_id', driver.id)
      .eq('is_read', false);
    if (typeof notifCount === 'number') {
      unreadNotifications = notifCount;
    }

    // Open driver-reported incidents count
    let incidentSchemaAvailable = true;
    let openIncidentsCount = 0;
    const { count: incCount, error: incErr } = await adminClient
      .from('pilot_incidents')
      .select('id', { count: 'exact', head: true })
      .eq('reported_by_user_id', driver.id)
      .in('status', ['open', 'investigating']);

    if (incErr) {
      if (isMissingSchemaError(incErr)) {
        incidentSchemaAvailable = false;
        migrationWarnings.push(
          'Incident reporting table (pilot_incidents) is pending in Supabase.'
        );
      }
    } else if (typeof incCount === 'number') {
      openIncidentsCount = incCount;
    }

    // Assemble enriched DriverAssignedTrip objects
    const nowMs = Date.now();
    const enrichedTrips: DriverAssignedTrip[] = tripsList.map((row) => {
      const tripId = String(row.id);
      const depotJoin = Array.isArray(row.depots)
        ? row.depots[0]
        : (row.depots as { code?: string; name?: string } | null);
      const busJoin = Array.isArray(row.buses)
        ? row.buses[0]
        : (row.buses as {
            registration_number?: string;
            capacity?: number | null;
            bus_types?: { name?: string } | Array<{ name?: string }> | null;
          } | null);
      const busTypeJoin = busJoin?.bus_types
        ? Array.isArray(busJoin.bus_types)
          ? busJoin.bus_types[0]
          : busJoin.bus_types
        : null;
      const routeJoin = Array.isArray(row.routes)
        ? row.routes[0]
        : (row.routes as {
            code?: string;
            name?: string;
            distance_km?: number | null;
            estimated_duration_minutes?: number | null;
          } | null);

      const conductorInfo = row.conductor_id
        ? conductorsById.get(String(row.conductor_id))
        : undefined;

      const rawStops = stopsByRouteId.get(String(row.route_id)) ?? [];
      const tripEvents = stopEventsByTripId.get(tripId) ?? [];
      const eventsByStopId = new Map<string, TripStopEventRecord>();
      for (const ev of tripEvents) {
        eventsByStopId.set(ev.route_stop_id, ev);
      }

      // Compute stop statuses cleanly from stop events + trip status
      const tripStatus = String(row.trip_status) as TripStatus;
      let lastCompletedIdx = -1;
      rawStops.forEach((s, idx) => {
        const ev = eventsByStopId.get(s.id);
        if (ev?.departed_at || ev?.event_type === 'departed') {
          lastCompletedIdx = idx;
        }
      });

      const stops: DriverTripStopItem[] = rawStops.map((s, idx) => {
        const ev = eventsByStopId.get(s.id);
        const schedIso = addMinutesIso(
          String(row.scheduled_departure),
          s.scheduled_offset_minutes
        );

        let stopStatus: 'completed' | 'current' | 'upcoming' = 'upcoming';
        if (tripStatus === 'completed') {
          stopStatus = 'completed';
        } else if (ev?.departed_at || ev?.event_type === 'departed') {
          stopStatus = 'completed';
        } else if (ev?.arrived_at || ev?.event_type === 'arrived') {
          stopStatus = 'current';
        } else if (
          idx === lastCompletedIdx + 1 &&
          ['boarding', 'departed', 'in_transit', 'delayed'].includes(tripStatus)
        ) {
          stopStatus = 'current';
        } else if (idx <= lastCompletedIdx) {
          stopStatus = 'completed';
        }

        return {
          routeStopId: s.id,
          busStandId: s.bus_stand_id,
          standCode: s.standCode,
          standName: s.standName,
          city: s.city,
          stopSequence: s.stop_sequence,
          distanceFromOriginKm: s.distance_from_origin_km,
          scheduledOffsetMinutes: s.scheduled_offset_minutes,
          scheduledArrivalTime: schedIso,
          scheduledDepartureTime: schedIso,
          latitude: s.latitude,
          longitude: s.longitude,
          actualArrivalTime: ev?.arrived_at ?? null,
          actualDepartureTime: ev?.departed_at ?? null,
          eventType: ev?.event_type ?? null,
          confirmedBy: ev?.confirmed_by ?? null,
          delayMinutes: typeof ev?.delay_minutes === 'number' ? ev.delay_minutes : null,
          stopStatus,
        };
      });

      const startingStandName = stops[0]?.standName ?? 'Origin Stand';
      const destinationStandName =
        stops.length > 0 ? stops[stops.length - 1].standName : 'Destination Stand';

      const displayStatus = resolveDriverDisplayStatus({
        tripStatus,
        journeyDate: String(row.journey_date),
        scheduledDeparture: String(row.scheduled_departure),
        todayIst: todayDateIst,
        nowMs,
      });

      const tripInspections = inspectionsByTripId.get(tripId) ?? [];

      return {
        id: tripId,
        tripCode: String(row.trip_code ?? ''),
        journeyDate: String(row.journey_date),
        tripStatus,
        displayStatus,
        scheduledDeparture: String(row.scheduled_departure),
        scheduledArrival: String(row.scheduled_arrival),
        actualDeparture: row.actual_departure ? String(row.actual_departure) : null,
        actualArrival: row.actual_arrival ? String(row.actual_arrival) : null,
        depotId: String(row.depot_id),
        depotName: String(depotJoin?.name ?? driver.depotName),
        depotCode: depotJoin?.code ? String(depotJoin.code) : driver.depotCode,
        busId: row.bus_id ? String(row.bus_id) : null,
        busRegistrationNumber: busJoin?.registration_number
          ? String(busJoin.registration_number)
          : null,
        busTypeName: busTypeJoin?.name ? String(busTypeJoin.name) : null,
        busCapacity: typeof busJoin?.capacity === 'number' ? busJoin.capacity : null,
        routeId: String(row.route_id),
        routeCode: String(routeJoin?.code ?? ''),
        routeName: String(routeJoin?.name ?? 'MSRTC Route'),
        startingStandName,
        destinationStandName,
        routeDistanceKm:
          typeof routeJoin?.distance_km === 'number' ? routeJoin.distance_km : null,
        routeEstimatedDurationMinutes:
          typeof routeJoin?.estimated_duration_minutes === 'number'
            ? routeJoin.estimated_duration_minutes
            : null,
        conductorId: row.conductor_id ? String(row.conductor_id) : null,
        conductorName: conductorInfo?.full_name ?? null,
        conductorEmployeeCode: conductorInfo?.employee_code ?? null,
        conductorPhone: conductorInfo?.phone ?? null,
        notes: row.notes ? String(row.notes) : null,
        stops,
        liveLocation: liveLocationsByTripId.get(tripId) ?? null,
        stopEvents: tripEvents,
        latestInspection: tripInspections[0] ?? null,
        inspections: tripInspections,
      };
    });

    const todaysAssignedTrips = enrichedTrips.filter(
      (t) => t.journeyDate === todayDateIst && t.tripStatus !== 'cancelled'
    ).length;
    const upcomingTripsCount = enrichedTrips.filter(
      (t) =>
        (t.displayStatus === 'upcoming' || t.displayStatus === 'ready_to_start') &&
        t.journeyDate >= todayDateIst
    ).length;
    const completedTrips = enrichedTrips.filter((t) => t.tripStatus === 'completed').length;
    const activeTripsList = enrichedTrips.filter((t) =>
      ['boarding', 'departed', 'in_transit', 'delayed'].includes(t.tripStatus)
    );

    const activeTrip = activeTripsList[0] ?? null;
    const nextReadyTrip = enrichedTrips.find(
      (t) => t.journeyDate === todayDateIst && t.displayStatus === 'ready_to_start'
    );

    let currentTripStatusLabel = 'No Active Trip';
    if (activeTrip) {
      currentTripStatusLabel =
        activeTrip.displayStatus === 'delayed' ? 'Delayed' : 'In Progress';
    } else if (nextReadyTrip) {
      currentTripStatusLabel = 'Ready to Start';
    } else if (upcomingTripsCount > 0) {
      currentTripStatusLabel = 'Upcoming Duty';
    }

    const payload: DriverDashboardPayload = {
      profile: driver,
      summary: {
        todayDateIst,
        todaysAssignedTrips,
        upcomingTripsCount,
        completedTrips,
        activeTrips: activeTripsList.length,
        currentTripStatusLabel,
        unreadNotifications,
        openIncidentsCount,
      },
      trips: enrichedTrips,
      liveGpsSchemaAvailable,
      inspectionSchemaAvailable,
      incidentSchemaAvailable,
      photoStorageAvailable: false,
      migrationWarnings,
    };

    res.status(200).json(payload);
  });

  // ---------------------------------------------------------------------------
  // 2. POST /api/driver/trips/:tripId/start — Start Assigned Trip
  // ---------------------------------------------------------------------------
  router.post('/trips/:tripId/start', async (req: Request, res: Response) => {
    const ctx = await requireAuthenticatedDriver(req, res, deps, ['my-trips', 'dashboard', 'trip-details']);
    if (!ctx) return;

    if (!enforceRateLimit(driverActionLimiter, req, res, `driver-start:${ctx.driver.id}`)) {
      return;
    }

    const tripId = String(req.params.tripId ?? '');
    if (!UUID_REGEX.test(tripId)) {
      res.status(400).json({ error: 'Invalid trip identifier.' });
      return;
    }

    const { adminClient, driver } = ctx;

    const { data: tripRow, error: tripErr } = await adminClient
      .from('trips')
      .select('id, trip_code, driver_id, depot_id, bus_id, journey_date, trip_status, actual_departure')
      .eq('id', tripId)
      .maybeSingle();

    if (tripErr || !tripRow) {
      res.status(404).json({ error: 'Assigned trip not found.' });
      return;
    }
    if (String(tripRow.driver_id) !== driver.id) {
      res.status(403).json({
        error: 'Access denied. You can only start trips officially assigned to you.',
      });
      return;
    }

    // Check latest vehicle inspection if schema exists (block unresolved safety issue)
    let latestInspectionStatus: VehicleInspectionOverallStatus | null = null;
    const { data: latestInsp, error: inspErr } = await adminClient
      .from('vehicle_inspections')
      .select('overall_status')
      .eq('trip_id', tripId)
      .eq('driver_id', driver.id)
      .order('inspected_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!inspErr && latestInsp?.overall_status) {
      latestInspectionStatus = latestInsp.overall_status as VehicleInspectionOverallStatus;
    }

    const check = validateDriverTripStart({
      tripStatus: String(tripRow.trip_status) as TripStatus,
      journeyDate: String(tripRow.journey_date),
      actualDeparture: tripRow.actual_departure ? String(tripRow.actual_departure) : null,
      busId: tripRow.bus_id ? String(tripRow.bus_id) : null,
      latestInspectionStatus,
    });

    if (!check.ok) {
      res.status(409).json({ error: check.error, code: check.code });
      return;
    }

    const actualDeparture = new Date().toISOString();
    const { error: updateErr } = await adminClient
      .from('trips')
      .update({
        trip_status: 'in_transit',
        actual_departure: actualDeparture,
        updated_at: actualDeparture,
      })
      .eq('id', tripId)
      .eq('driver_id', driver.id)
      .in('trip_status', ['scheduled', 'boarding']);

    if (updateErr) {
      res.status(500).json({ error: `Unable to start trip: ${updateErr.message}` });
      return;
    }

    await writeDriverAuditLog(adminClient, driver, 'trip_updated', 'trip', tripId, {
      driver_action: 'start_trip',
      actual_departure: actualDeparture,
    });

    await notifyDepotOfficers(
      adminClient,
      driver.depotId,
      `Trip Started (${String(tripRow.trip_code ?? tripId.slice(0, 8))})`,
      `Driver ${driver.fullName} (${driver.employeeCode}) started trip ${String(
        tripRow.trip_code ?? ''
      )}. Live tracking is now active for passengers.`,
      tripId,
      {
        tripId,
        driverEmployeeCode: driver.employeeCode,
        actualDeparture,
      }
    );

    res.status(200).json({
      tripId,
      tripStatus: 'in_transit',
      actualDeparture,
      message: 'Trip started successfully. Status is now In Progress.',
    });
  });

  // ---------------------------------------------------------------------------
  // 3. POST /api/driver/trips/:tripId/complete — End Assigned Trip
  // ---------------------------------------------------------------------------
  router.post('/trips/:tripId/complete', async (req: Request, res: Response) => {
    const ctx = await requireAuthenticatedDriver(req, res, deps, ['my-trips', 'dashboard', 'trip-details']);
    if (!ctx) return;

    if (!enforceRateLimit(driverActionLimiter, req, res, `driver-complete:${ctx.driver.id}`)) {
      return;
    }

    const tripId = String(req.params.tripId ?? '');
    if (!UUID_REGEX.test(tripId)) {
      res.status(400).json({ error: 'Invalid trip identifier.' });
      return;
    }

    const { adminClient, driver } = ctx;

    const { data: tripRow, error: tripErr } = await adminClient
      .from('trips')
      .select('id, trip_code, driver_id, depot_id, trip_status, actual_departure, actual_arrival')
      .eq('id', tripId)
      .maybeSingle();

    if (tripErr || !tripRow) {
      res.status(404).json({ error: 'Assigned trip not found.' });
      return;
    }
    if (String(tripRow.driver_id) !== driver.id) {
      res.status(403).json({
        error: 'Access denied. You can only complete trips officially assigned to you.',
      });
      return;
    }

    const check = validateDriverTripComplete({
      tripStatus: String(tripRow.trip_status) as TripStatus,
      actualDeparture: tripRow.actual_departure ? String(tripRow.actual_departure) : null,
      actualArrival: tripRow.actual_arrival ? String(tripRow.actual_arrival) : null,
    });

    if (!check.ok) {
      res.status(409).json({ error: check.error, code: check.code });
      return;
    }

    const actualArrival = new Date().toISOString();
    const { error: updateErr } = await adminClient
      .from('trips')
      .update({
        trip_status: 'completed',
        actual_arrival: actualArrival,
        updated_at: actualArrival,
      })
      .eq('id', tripId)
      .eq('driver_id', driver.id)
      .neq('trip_status', 'completed');

    if (updateErr) {
      res.status(500).json({ error: `Unable to complete trip: ${updateErr.message}` });
      return;
    }

    // Automatically stop active GPS sharing in Phase 8 bus_live_locations
    await adminClient
      .from('bus_live_locations')
      .update({
        tracking_state: 'stopped',
        is_active: false,
        updated_at: actualArrival,
      })
      .eq('trip_id', tripId);

    await writeDriverAuditLog(adminClient, driver, 'status_changed', 'trip', tripId, {
      driver_action: 'complete_trip',
      actual_arrival: actualArrival,
    });

    await notifyDepotOfficers(
      adminClient,
      driver.depotId,
      `Trip Completed (${String(tripRow.trip_code ?? tripId.slice(0, 8))})`,
      `Driver ${driver.fullName} (${driver.employeeCode}) completed trip ${String(
        tripRow.trip_code ?? ''
      )}. Live GPS sharing has been stopped.`,
      tripId,
      {
        tripId,
        driverEmployeeCode: driver.employeeCode,
        actualArrival,
      }
    );

    res.status(200).json({
      tripId,
      tripStatus: 'completed',
      actualArrival,
      message: 'Trip marked as Completed and live GPS sharing stopped.',
    });
  });

  // ---------------------------------------------------------------------------
  // 4. POST /api/driver/trips/:tripId/gps — Phase 8 Live GPS with Source Handover
  // ---------------------------------------------------------------------------
  router.post('/trips/:tripId/gps', async (req: Request, res: Response) => {
    const ctx = await requireAuthenticatedDriver(req, res, deps, ['live-gps']);
    if (!ctx) return;

    if (!enforceRateLimit(driverGpsLimiter, req, res, `driver-gps:${ctx.driver.id}`)) {
      return;
    }

    const tripId = String(req.params.tripId ?? '');
    if (!UUID_REGEX.test(tripId)) {
      res.status(400).json({ error: 'Invalid trip identifier.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const validation = validateDriverGpsReading({
      trackingState: String(body.trackingState ?? ''),
      latitude: body.latitude,
      longitude: body.longitude,
      accuracyMeters: body.accuracyMeters,
      speedKmph: body.speedKmph,
      headingDeg: body.headingDeg,
    });

    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const { adminClient, driver } = ctx;

    const { data: tripRow, error: tripErr } = await adminClient
      .from('trips')
      .select('id, driver_id, depot_id, bus_id, trip_status')
      .eq('id', tripId)
      .maybeSingle();

    if (tripErr || !tripRow) {
      res.status(404).json({ error: 'Assigned trip not found.' });
      return;
    }
    if (String(tripRow.driver_id) !== driver.id) {
      res.status(403).json({
        error: 'Access denied. Drivers may only share GPS for their own assigned trips.',
      });
      return;
    }
    if (!tripRow.bus_id) {
      res.status(409).json({
        error: 'No bus is assigned to this trip yet. GPS cannot be published.',
      });
      return;
    }
    if (
      validation.trackingState === 'active' &&
      (tripRow.trip_status === 'completed' || tripRow.trip_status === 'cancelled')
    ) {
      res.status(409).json({
        error: `Live GPS cannot be shared for a ${tripRow.trip_status} trip.`,
      });
      return;
    }

    // Check existing bus_live_locations record for Conductor vs Driver GPS source conflict
    const { data: existingLive, error: existingErr } = await adminClient
      .from('bus_live_locations')
      .select('*')
      .eq('trip_id', tripId)
      .maybeSingle();

    if (existingErr && isMissingSchemaError(existingErr)) {
      res.status(503).json({
        error: 'Phase 8 live GPS tracking tables are not configured in Supabase yet.',
      });
      return;
    }

    const takeOverSource = Boolean(body.takeOverSource);
    if (validation.trackingState === 'active') {
      const conflictCheck = checkDriverGpsSourceConflict({
        existingLocation: existingLive as Record<string, unknown> | null,
        driverUserId: driver.id,
        takeOverSource,
      });

      if (conflictCheck.conflict) {
        res.status(409).json({
          code: 'GPS_SOURCE_ACTIVE_ON_CONDUCTOR',
          error:
            'The assigned conductor device is already sharing live GPS for this trip. Confirm source switch to transfer live GPS to your driver device without conflicting streams.',
          activeSourceRole: conflictCheck.activeSourceRole,
          lastUpdatedAt: conflictCheck.lastUpdatedAt,
        });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const gpsRecordedAt =
      typeof body.gpsRecordedAt === 'string' && Number.isFinite(Date.parse(body.gpsRecordedAt))
        ? new Date(body.gpsRecordedAt).toISOString()
        : nowIso;

    const upsertBase = {
      trip_id: tripId,
      bus_id: String(tripRow.bus_id),
      depot_id: String(tripRow.depot_id),
      driver_id: driver.id,
      latitude: validation.latitude,
      longitude: validation.longitude,
      accuracy_meters: validation.accuracyMeters,
      speed_kmph: validation.speedKmph,
      heading_deg: validation.headingDeg,
      gps_recorded_at: gpsRecordedAt,
      server_received_at: nowIso,
      tracking_state: validation.trackingState,
      is_active: validation.trackingState === 'active',
      updated_at: nowIso,
    };

    const upsertWithSource = {
      ...upsertBase,
      active_source_role: 'driver',
      active_source_user_id: driver.id,
      source_claimed_at: nowIso,
    };

    let upsertRes = await adminClient
      .from('bus_live_locations')
      .upsert(upsertWithSource, { onConflict: 'trip_id' })
      .select('*')
      .single();

    // Graceful fallback if active_source_role columns have not been migrated yet
    if (
      upsertRes.error &&
      (upsertRes.error.code === '42703' ||
        (upsertRes.error.message ?? '').toLowerCase().includes('active_source_role'))
    ) {
      upsertRes = await adminClient
        .from('bus_live_locations')
        .upsert(upsertBase, { onConflict: 'trip_id' })
        .select('*')
        .single();
    }

    if (upsertRes.error) {
      res.status(500).json({
        error: `Unable to publish live bus location: ${upsertRes.error.message}`,
      });
      return;
    }

    res.status(200).json({
      liveLocation: upsertRes.data as unknown as BusLiveLocationRecord,
    });
  });

  // ---------------------------------------------------------------------------
  // 5. POST /api/driver/trips/:tripId/inspection — Before-Trip Vehicle Check
  // ---------------------------------------------------------------------------
  router.post('/trips/:tripId/inspection', async (req: Request, res: Response) => {
    const ctx = await requireAuthenticatedDriver(req, res, deps, ['vehicle-inspection']);
    if (!ctx) return;

    if (!enforceRateLimit(driverActionLimiter, req, res, `driver-inspect:${ctx.driver.id}`)) {
      return;
    }

    const tripId = String(req.params.tripId ?? '');
    if (!UUID_REGEX.test(tripId)) {
      res.status(400).json({ error: 'Invalid trip identifier.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const validation = validateVehicleInspectionInput(body);
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const { adminClient, driver } = ctx;

    const { data: tripRow, error: tripErr } = await adminClient
      .from('trips')
      .select('id, trip_code, driver_id, depot_id, bus_id, trip_status, buses:bus_id(registration_number)')
      .eq('id', tripId)
      .maybeSingle();

    if (tripErr || !tripRow) {
      res.status(404).json({ error: 'Assigned trip not found.' });
      return;
    }
    if (String(tripRow.driver_id) !== driver.id) {
      res.status(403).json({
        error: 'Access denied. Drivers may only submit vehicle inspections for their own trips.',
      });
      return;
    }
    if (!tripRow.bus_id) {
      res.status(409).json({
        error: 'No bus is assigned to this trip yet. Contact Depot Operations.',
      });
      return;
    }
    if (tripRow.trip_status === 'completed' || tripRow.trip_status === 'cancelled') {
      res.status(409).json({
        error: `Cannot submit vehicle inspection for a ${tripRow.trip_status} trip.`,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const { data: inserted, error: insertErr } = await adminClient
      .from('vehicle_inspections')
      .insert({
        trip_id: tripId,
        bus_id: String(tripRow.bus_id),
        depot_id: String(tripRow.depot_id),
        driver_id: driver.id,
        brakes_ok: validation.checklist.brakesOk,
        tyres_ok: validation.checklist.tyresOk,
        headlights_ok: validation.checklist.headlightsOk,
        indicators_ok: validation.checklist.indicatorsOk,
        mirrors_ok: validation.checklist.mirrorsOk,
        horn_ok: validation.checklist.hornOk,
        doors_ok: validation.checklist.doorsOk,
        emergency_equipment_ok: validation.checklist.emergencyEquipmentOk,
        fuel_level_ok: validation.checklist.fuelLevelOk,
        general_condition_ok: validation.checklist.generalConditionOk,
        overall_status: validation.overallStatus,
        notes: validation.notes,
        inspected_at: nowIso,
      })
      .select('*')
      .single();

    if (insertErr) {
      if (isMissingSchemaError(insertErr)) {
        res.status(503).json({
          error:
            'Vehicle inspection table is pending. Apply migration 20261207000400_driver_dashboard_and_vehicle_inspections.sql in Supabase.',
        });
        return;
      }
      res.status(500).json({
        error: `Unable to save vehicle inspection record: ${insertErr.message}`,
      });
      return;
    }

    const busJoin = Array.isArray(tripRow.buses)
      ? tripRow.buses[0]
      : (tripRow.buses as { registration_number?: string } | null);
    const busReg = busJoin?.registration_number ? String(busJoin.registration_number) : 'Assigned Bus';

    await writeDriverAuditLog(adminClient, driver, 'trip_updated', 'trip', tripId, {
      driver_action: 'vehicle_inspection_submitted',
      overall_status: validation.overallStatus,
      failed_items: validation.failedItems,
    });

    if (validation.overallStatus === 'problem_reported') {
      await notifyDepotOfficers(
        adminClient,
        driver.depotId,
        `Vehicle Inspection Safety Alert (${busReg})`,
        `Driver ${driver.fullName} (${driver.employeeCode}) flagged safety issues on ${busReg} before trip ${String(
          tripRow.trip_code ?? ''
        )}: ${validation.failedItems.join(', ') || 'See inspection notes'}.`,
        tripId,
        {
          tripId,
          busReg,
          failedItems: validation.failedItems,
          inspectionId: String(inserted.id),
        }
      );
    }

    res.status(201).json({
      inspection: mapInspectionRow(inserted as Record<string, unknown>),
      message:
        validation.overallStatus === 'ready'
          ? 'Vehicle inspection saved. Vehicle marked as Ready for departure.'
          : 'Vehicle safety issue recorded and Depot Operations has been alerted.',
    });
  });

  // ---------------------------------------------------------------------------
  // 6. GET /api/driver/incidents & POST /api/driver/incidents
  // ---------------------------------------------------------------------------
  router.get('/incidents', async (req: Request, res: Response) => {
    const ctx = await requireAuthenticatedDriver(req, res, deps, ['report-problem', 'dashboard']);
    if (!ctx) return;

    const { adminClient, driver } = ctx;
    const { data, error } = await adminClient
      .from('pilot_incidents')
      .select('*')
      .eq('reported_by_user_id', driver.id)
      .order('reported_at', { ascending: false })
      .limit(40);

    if (error) {
      if (isMissingSchemaError(error)) {
        res.status(200).json({ incidents: [], schemaPending: true });
        return;
      }
      res.status(500).json({ error: `Unable to load reported problems: ${error.message}` });
      return;
    }

    const incidents: DriverIncidentRecord[] = (data ?? []).map((row) => ({
      id: String(row.id),
      incidentCode: String(row.incident_code ?? ''),
      category: String(row.category ?? 'other'),
      title: String(row.title ?? 'Vehicle Problem Report'),
      description: String(row.description ?? ''),
      relatedTripId: row.related_trip_id ? String(row.related_trip_id) : null,
      relatedBusNumber: row.related_bus_number ? String(row.related_bus_number) : null,
      severity: (row.severity ?? 'medium') as DriverIncidentRecord['severity'],
      status: (row.status ?? 'open') as DriverIncidentRecord['status'],
      latitude: typeof row.latitude === 'number' ? row.latitude : null,
      longitude: typeof row.longitude === 'number' ? row.longitude : null,
      locationLabel: row.location_label ? String(row.location_label) : null,
      reportedAt: String(row.reported_at ?? row.created_at),
      resolutionNotes: row.resolution_notes ? String(row.resolution_notes) : null,
    }));

    res.status(200).json({ incidents, schemaPending: false });
  });

  router.post('/incidents', async (req: Request, res: Response) => {
    const ctx = await requireAuthenticatedDriver(req, res, deps, ['report-problem']);
    if (!ctx) return;

    if (!enforceRateLimit(driverActionLimiter, req, res, `driver-incident:${ctx.driver.id}`)) {
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const validation = validateDriverIncidentInput(body);
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const { adminClient, driver } = ctx;

    let relatedTripId: string | null = null;
    let relatedBusNumber: string | null = null;
    if (typeof body.tripId === 'string' && body.tripId.trim().length > 0) {
      const candidateTripId = body.tripId.trim();
      if (!UUID_REGEX.test(candidateTripId)) {
        res.status(400).json({ error: 'Invalid trip identifier.' });
        return;
      }

      const { data: tripRow } = await adminClient
        .from('trips')
        .select('id, driver_id, buses:bus_id(registration_number)')
        .eq('id', candidateTripId)
        .maybeSingle();

      if (!tripRow || String(tripRow.driver_id) !== driver.id) {
        res.status(403).json({
          error: 'Drivers may only attach incident reports to their own assigned trips.',
        });
        return;
      }

      relatedTripId = String(tripRow.id);
      const busJoin = Array.isArray(tripRow.buses)
        ? tripRow.buses[0]
        : (tripRow.buses as { registration_number?: string } | null);
      relatedBusNumber = busJoin?.registration_number
        ? String(busJoin.registration_number)
        : null;
    }

    const incidentCode = `DRV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const nowIso = new Date().toISOString();

    const baseInsert = {
      incident_code: incidentCode,
      depot_id: driver.depotId,
      reported_by_user_id: driver.id,
      reported_by_role: 'driver',
      category: validation.category,
      severity: validation.severity,
      title: validation.title,
      description: validation.description,
      related_trip_id: relatedTripId,
      related_bus_number: relatedBusNumber,
      status: 'open',
      reported_at: nowIso,
    };

    let insertRes = await adminClient
      .from('pilot_incidents')
      .insert({
        ...baseInsert,
        latitude: validation.latitude,
        longitude: validation.longitude,
        location_label: validation.locationLabel,
      })
      .select('*')
      .single();

    // Fallback if latitude/longitude columns or new categories have not been migrated yet
    if (insertRes.error && (insertRes.error.code === '42703' || insertRes.error.code === '23514')) {
      const fallbackCategory =
        insertRes.error.code === '23514'
          ? validation.category === 'gps_problem'
            ? 'gps_problem'
            : 'other'
          : validation.category;
      insertRes = await adminClient
        .from('pilot_incidents')
        .insert({
          ...baseInsert,
          category: fallbackCategory,
          description: validation.locationLabel
            ? `[${DRIVER_INCIDENT_CATEGORY_LABELS[validation.category]} | ${validation.locationLabel}] ${validation.description}`
            : `[${DRIVER_INCIDENT_CATEGORY_LABELS[validation.category]}] ${validation.description}`,
        })
        .select('*')
        .single();
    }

    if (insertRes.error) {
      if (isMissingSchemaError(insertRes.error)) {
        res.status(503).json({
          error: 'Incident reporting table is pending in Supabase. Apply migrations to enable.',
        });
        return;
      }
      res.status(500).json({
        error: `Unable to submit vehicle problem report: ${insertRes.error.message}`,
      });
      return;
    }

    await notifyDepotOfficers(
      adminClient,
      driver.depotId,
      `${DRIVER_INCIDENT_CATEGORY_LABELS[validation.category]} (${incidentCode})`,
      `Driver ${driver.fullName} (${driver.employeeCode}) reported ${
        DRIVER_INCIDENT_CATEGORY_LABELS[validation.category]
      }${relatedBusNumber ? ` on bus ${relatedBusNumber}` : ''}: ${validation.description.slice(
        0,
        180
      )}`,
      relatedTripId ?? String(insertRes.data.id),
      {
        incidentCode,
        category: validation.category,
        severity: validation.severity,
        driverEmployeeCode: driver.employeeCode,
      }
    );

    if (relatedTripId) {
      await writeDriverAuditLog(adminClient, driver, 'trip_updated', 'trip', relatedTripId, {
        driver_action: 'vehicle_problem_reported',
        incident_code: incidentCode,
        category: validation.category,
        severity: validation.severity,
      });
    }

    const row = insertRes.data;
    const incident: DriverIncidentRecord = {
      id: String(row.id),
      incidentCode: String(row.incident_code ?? incidentCode),
      category: String(row.category ?? validation.category),
      title: String(row.title ?? validation.title),
      description: String(row.description ?? validation.description),
      relatedTripId: row.related_trip_id ? String(row.related_trip_id) : null,
      relatedBusNumber: row.related_bus_number ? String(row.related_bus_number) : null,
      severity: (row.severity ?? validation.severity) as DriverIncidentRecord['severity'],
      status: (row.status ?? 'open') as DriverIncidentRecord['status'],
      latitude: typeof row.latitude === 'number' ? row.latitude : validation.latitude,
      longitude: typeof row.longitude === 'number' ? row.longitude : validation.longitude,
      locationLabel: row.location_label ? String(row.location_label) : validation.locationLabel,
      reportedAt: String(row.reported_at ?? nowIso),
      resolutionNotes: row.resolution_notes ? String(row.resolution_notes) : null,
    };

    res.status(201).json({
      incident,
      message: `Problem report ${incident.incidentCode} submitted to ${driver.depotName} Operations.`,
    });
  });

  // ---------------------------------------------------------------------------
  // 7. PATCH /api/driver/profile — Permitted phone-only profile update
  // ---------------------------------------------------------------------------
  router.patch('/profile', async (req: Request, res: Response) => {
    const ctx = await requireAuthenticatedDriver(req, res, deps, ['profile']);
    if (!ctx) return;

    if (!enforceRateLimit(driverActionLimiter, req, res, `driver-profile:${ctx.driver.id}`)) {
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const validation = validateDriverProfileUpdate(body);
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const { adminClient, driver } = ctx;
    const { error: updateErr } = await adminClient
      .from('profiles')
      .update({
        phone: validation.phone,
        updated_at: new Date().toISOString(),
      })
      .eq('id', driver.id);

    if (updateErr) {
      res.status(500).json({ error: `Unable to update mobile number: ${updateErr.message}` });
      return;
    }

    await writeDriverAuditLog(adminClient, driver, 'employee_updated', 'profile', driver.id, {
      driver_action: 'phone_updated',
      has_phone: Boolean(validation.phone),
    });

    res.status(200).json({
      phone: validation.phone,
      message: 'Registered mobile number updated successfully.',
    });
  });

  return router;
}
