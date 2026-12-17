import { getSupabaseClient, SupabaseServiceError } from './supabaseClient';
import { getLocalTodayIsoDate, isSampleDevRecord } from './corporationService';
import {
  BusOperationalStatus,
  BusRecord,
  BusStandRecord,
  BusTypeRecord,
  DepotRecord,
  DivisionRecord,
  EmployeeAccountRequestRecord,
  ProfileRecord,
  RoleApprovalPermissionRecord,
  RoleCreationPermissionRecord,
  RoleRecord,
  RouteRecord,
  RouteStopRecord,
  TripRecord,
  TripStatus,
} from '../types/database';
import { StaffProfile } from '../types/auth';
import { DatabaseStaffRole } from '../types/staff';
import {
  BusInput,
  CorporationRegistrationSummary,
  CorporationRouteStopView,
  CorporationRouteView,
  CorporationTripView,
  RouteInput,
  TripInput,
  TripUpdateInput,
} from '../types/corporation';
import { DivisionBusCurrentTripSummary } from '../types/division';
import {
  CrewAvailabilityStatus,
  DepotOpsBusView,
  DepotOpsCrewMemberView,
  DepotOpsGpsMonitorView,
  DepotOpsOverviewMetrics,
  DepotOpsPendingApprovalPreview,
  DepotOpsPermissions,
  DepotOpsSnapshot,
  TripConflictCandidate,
  TripConflictCheckResult,
} from '../types/depotOperations';

const ACTIVE_TRIP_STATUSES: TripStatus[] = ['boarding', 'departed', 'in_transit'];
const NON_CONFLICT_TRIP_STATUSES: TripStatus[] = ['completed', 'cancelled'];

function throwDepotOpsDbError(
  context: string,
  error: { message?: string; code?: string }
): never {
  if (error.code === '23505') {
    throw new SupabaseServiceError(
      `${context}: Duplicate record detected (${error.message ?? 'unique constraint violated'}).`,
      'DUPLICATE_RECORD',
      error
    );
  }
  throw new SupabaseServiceError(
    error.message
      ? `${context}: ${error.message}`
      : `${context} failed due to a database or authorization error.`,
    error.code ?? 'DEPOT_OPS_DB_ERROR',
    error
  );
}

function assertAuthorizedDepotOpsProfile(profile: StaffProfile): {
  depotId: string;
  divisionId: string;
} {
  if (
    !profile.isActive ||
    profile.databaseRole !== DatabaseStaffRole.DepotOperations ||
    !profile.depotId ||
    !profile.divisionId
  ) {
    throw new SupabaseServiceError(
      'Access denied: Active Depot Operations role linked to an official depot and division is required.',
      'UNAUTHORIZED_DEPOT_SCOPE'
    );
  }
  return { depotId: profile.depotId, divisionId: profile.divisionId };
}

/**
 * Validates bus, driver, and conductor availability and time-window conflicts
 * for date-specific trip scheduling or assignment edits.
 */
export function checkTripAssignmentConflicts(
  trips: CorporationTripView[],
  buses: DepotOpsBusView[],
  employees: DepotOpsCrewMemberView[],
  candidate: TripConflictCandidate,
  excludeTripId?: string
): TripConflictCheckResult {
  const messages: string[] = [];

  const depMs = new Date(candidate.scheduled_departure).getTime();
  const arrMs = new Date(candidate.scheduled_arrival).getTime();
  if (Number.isNaN(depMs) || Number.isNaN(arrMs) || arrMs <= depMs) {
    messages.push('Scheduled arrival time must be later than scheduled departure time.');
    return { hasConflict: true, messages };
  }

  // Validate vehicle operational readiness
  if (candidate.bus_id) {
    const bus = buses.find((b) => b.id === candidate.bus_id);
    if (!bus) {
      messages.push('Selected bus does not belong to your authorized depot.');
    } else if (bus.operational_status !== 'active') {
      messages.push(
        `Bus ${bus.registration_number} is currently "${bus.operational_status.replace(
          /_/g,
          ' '
        )}" and cannot be assigned to a trip.`
      );
    }
  }

  // Validate driver active & role
  if (candidate.driver_id) {
    const driver = employees.find((e) => e.id === candidate.driver_id);
    if (!driver || driver.roleCode !== 'driver' || driver.status !== 'active') {
      messages.push('Selected driver must be an active authorized driver in your depot.');
    }
  }

  // Validate conductor active & role
  if (candidate.conductor_id) {
    const conductor = employees.find((e) => e.id === candidate.conductor_id);
    if (!conductor || conductor.roleCode !== 'conductor' || conductor.status !== 'active') {
      messages.push('Selected conductor must be an active authorized conductor in your depot.');
    }
  }

  if (
    candidate.driver_id &&
    candidate.conductor_id &&
    candidate.driver_id === candidate.conductor_id
  ) {
    messages.push('Driver and conductor cannot be the same employee.');
  }

  // Time-window overlap check against other active/scheduled trips on the same service date
  const sameDateTrips = trips.filter(
    (t) =>
      t.journey_date === candidate.journey_date &&
      t.id !== excludeTripId &&
      !NON_CONFLICT_TRIP_STATUSES.includes(t.trip_status)
  );

  for (const existing of sameDateTrips) {
    const exDepMs = new Date(existing.scheduled_departure).getTime();
    const exArrMs = new Date(existing.scheduled_arrival).getTime();
    if (Number.isNaN(exDepMs) || Number.isNaN(exArrMs)) continue;

    const overlaps = depMs < exArrMs && arrMs > exDepMs;
    if (!overlaps) continue;

    if (candidate.bus_id && existing.bus_id === candidate.bus_id) {
      messages.push(
        `Bus ${existing.busRegistrationNumber ?? 'selected'} is already assigned to overlapping trip ${existing.trip_code} (${existing.routeName}) on ${existing.journey_date}.`
      );
    }
    if (candidate.driver_id && existing.driver_id === candidate.driver_id) {
      messages.push(
        `Driver ${existing.driverName ?? 'selected'} is already assigned to overlapping trip ${existing.trip_code} (${existing.routeName}) on ${existing.journey_date}.`
      );
    }
    if (candidate.conductor_id && existing.conductor_id === candidate.conductor_id) {
      messages.push(
        `Conductor ${existing.conductorName ?? 'selected'} is already assigned to overlapping trip ${existing.trip_code} (${existing.routeName}) on ${existing.journey_date}.`
      );
    }
  }

  return {
    hasConflict: messages.length > 0,
    messages,
  };
}

/**
 * Fetches strictly depot-scoped operational data via the authenticated Supabase
 * client under PostgreSQL RLS + explicit `.eq('depot_id', depotId)` guards.
 * Never fabricates statistics, maintenance issues, or GPS coordinates.
 */
export async function fetchDepotOperationsSnapshot(
  profile: StaffProfile
): Promise<DepotOpsSnapshot> {
  const { depotId, divisionId } = assertAuthorizedDepotOpsProfile(profile);
  const client = getSupabaseClient();
  const todayIsoDate = getLocalTodayIsoDate();
  const warnings: string[] = [];

  const [
    divisionRes,
    depotRes,
    rolesRes,
    busTypesRes,
    busStandsRes,
    profilesRes,
    busesRes,
    routesRes,
    tripsRes,
    requestsRes,
    creationPermsRes,
    approvalPermsRes,
  ] = await Promise.all([
    client.from('divisions').select('*').eq('id', divisionId).maybeSingle(),
    client.from('depots').select('*').eq('id', depotId).maybeSingle(),
    client.from('roles').select('*').order('code', { ascending: true }),
    client.from('bus_types').select('*').order('name', { ascending: true }),
    client.from('bus_stands').select('*').order('name', { ascending: true }),
    client
      .from('profiles')
      .select('*')
      .eq('depot_id', depotId)
      .order('full_name', { ascending: true }),
    client
      .from('buses')
      .select('*')
      .eq('depot_id', depotId)
      .order('registration_number', { ascending: true }),
    client
      .from('routes')
      .select('*')
      .eq('depot_id', depotId)
      .order('route_code', { ascending: true }),
    client
      .from('trips')
      .select('*')
      .eq('depot_id', depotId)
      .order('journey_date', { ascending: false })
      .order('scheduled_departure', { ascending: true })
      .limit(600),
    client
      .from('employee_account_requests')
      .select(
        'id, employee_name, employee_code, email, phone, designation, requested_role_id, division_id, depot_id, assigned_approver_id, created_by, approval_status, no_approver_escalated, provisioned_user_id, created_at'
      )
      .eq('depot_id', depotId)
      .order('created_at', { ascending: false })
      .limit(300),
    client.from('role_creation_permissions').select('*'),
    client.from('role_approval_permissions').select('*'),
  ]);

  if (depotRes.error) throwDepotOpsDbError('Loading authorized depot', depotRes.error);
  if (busesRes.error) throwDepotOpsDbError('Loading depot buses', busesRes.error);
  if (profilesRes.error) throwDepotOpsDbError('Loading depot personnel', profilesRes.error);
  if (tripsRes.error) throwDepotOpsDbError('Loading depot trips', tripsRes.error);

  if (divisionRes.error) warnings.push(`Division lookup warning: ${divisionRes.error.message}`);
  if (rolesRes.error) warnings.push(`Roles lookup warning: ${rolesRes.error.message}`);
  if (busTypesRes.error) warnings.push(`Bus types lookup warning: ${busTypesRes.error.message}`);
  if (busStandsRes.error) warnings.push(`Bus stands lookup warning: ${busStandsRes.error.message}`);
  if (routesRes.error) warnings.push(`Routes lookup warning: ${routesRes.error.message}`);
  if (requestsRes.error)
    warnings.push(`Registration approvals lookup warning: ${requestsRes.error.message}`);

  const division = (divisionRes.data ?? null) as DivisionRecord | null;
  const depot = (depotRes.data ?? null) as DepotRecord | null;
  const roles = (rolesRes.data ?? []) as RoleRecord[];
  const busTypes = (busTypesRes.data ?? []) as BusTypeRecord[];
  const busStands = (busStandsRes.data ?? []) as BusStandRecord[];

  // Double-filter client-side to guarantee single-depot isolation
  const rawProfiles = ((profilesRes.data ?? []) as ProfileRecord[]).filter(
    (p) => p.depot_id === depotId
  );
  const rawBuses = ((busesRes.data ?? []) as BusRecord[]).filter((b) => b.depot_id === depotId);
  const rawRoutes = ((routesRes.data ?? []) as RouteRecord[]).filter((r) => r.depot_id === depotId);
  const rawTrips = ((tripsRes.data ?? []) as TripRecord[]).filter((t) => t.depot_id === depotId);
  const rawRequests = ((requestsRes.data ?? []) as Array<
    Pick<
      EmployeeAccountRequestRecord,
      | 'id'
      | 'employee_name'
      | 'employee_code'
      | 'email'
      | 'phone'
      | 'designation'
      | 'requested_role_id'
      | 'division_id'
      | 'depot_id'
      | 'assigned_approver_id'
      | 'created_by'
      | 'approval_status'
      | 'no_approver_escalated'
      | 'provisioned_user_id'
      | 'created_at'
    >
  >).filter((r) => r.depot_id === depotId);

  const creationPermissions = (creationPermsRes.data ?? []) as RoleCreationPermissionRecord[];
  const approvalPermissions = (approvalPermsRes.data ?? []) as RoleApprovalPermissionRecord[];

  // Load ordered route stops strictly for this depot's routes
  let rawRouteStops: RouteStopRecord[] = [];
  const depotRouteIds = rawRoutes.map((r) => r.id);
  if (depotRouteIds.length > 0) {
    const stopsRes = await client
      .from('route_stops')
      .select('*')
      .in('route_id', depotRouteIds)
      .order('stop_sequence', { ascending: true });
    if (stopsRes.error) {
      warnings.push(`Route stops lookup warning: ${stopsRes.error.message}`);
    } else {
      rawRouteStops = (stopsRes.data ?? []) as RouteStopRecord[];
    }
  }

  const roleMap = new Map(roles.map((r) => [r.id, r]));
  const busTypeMap = new Map(busTypes.map((t) => [t.id, t]));
  const standMap = new Map(busStands.map((s) => [s.id, s]));
  const profileMap = new Map(rawProfiles.map((p) => [p.id, p]));
  const busMap = new Map(rawBuses.map((b) => [b.id, b]));

  const emailByProfileId = new Map<string, string>();
  const emailByRequestId = new Map<string, string>();
  const emailByEmployeeCode = new Map<string, string>();
  for (const req of rawRequests) {
    if (req.email) {
      emailByRequestId.set(req.id, req.email);
      if (req.provisioned_user_id) {
        emailByProfileId.set(req.provisioned_user_id, req.email);
      }
      if (req.employee_code) {
        emailByEmployeeCode.set(req.employee_code.trim().toUpperCase(), req.email);
      }
    }
  }

  const stopsByRouteId = new Map<string, CorporationRouteStopView[]>();
  for (const stop of rawRouteStops) {
    const stand = standMap.get(stop.bus_stand_id);
    const list = stopsByRouteId.get(stop.route_id) ?? [];
    list.push({
      ...stop,
      standName: stand?.name ?? 'Unknown Stand',
      standCode: stand?.code ?? '—',
      standCity: stand?.city ?? '—',
    });
    stopsByRouteId.set(stop.route_id, list);
  }
  for (const [, list] of stopsByRouteId) {
    list.sort((a, b) => a.stop_sequence - b.stop_sequence);
  }

  const depotName = depot?.name ?? profile.depotName ?? 'Assigned Depot';
  const depotCode = depot?.code ?? '—';
  const divisionName = division?.name ?? profile.divisionName ?? 'Assigned Division';

  const routes: CorporationRouteView[] = rawRoutes.map((route) => {
    const sourceStand = standMap.get(route.source_stand_id);
    const destinationStand = standMap.get(route.destination_stand_id);
    return {
      ...route,
      sourceStandName: sourceStand?.name ?? 'Unknown Origin',
      sourceStandCity: sourceStand?.city ?? '—',
      destinationStandName: destinationStand?.name ?? 'Unknown Destination',
      destinationStandCity: destinationStand?.city ?? '—',
      depotName,
      divisionId,
      divisionName,
      stops: stopsByRouteId.get(route.id) ?? [],
      isSampleRecord: isSampleDevRecord(route.route_code, route.route_name),
    };
  });

  const routeViewMap = new Map(routes.map((r) => [r.id, r]));

  const trips: CorporationTripView[] = rawTrips.map((trip) => {
    const route = routeViewMap.get(trip.route_id);
    const bus = trip.bus_id ? busMap.get(trip.bus_id) : undefined;
    const driver = trip.driver_id ? profileMap.get(trip.driver_id) : undefined;
    const conductor = trip.conductor_id ? profileMap.get(trip.conductor_id) : undefined;
    return {
      ...trip,
      routeCode: route?.route_code ?? '—',
      routeName: route?.route_name ?? 'Unknown Route',
      originStandName: route?.sourceStandName ?? '—',
      destinationStandName: route?.destinationStandName ?? '—',
      busRegistrationNumber: bus?.registration_number ?? null,
      depotName,
      divisionId,
      divisionName,
      driverName: driver?.full_name ?? null,
      conductorName: conductor?.full_name ?? null,
      isSampleRecord: isSampleDevRecord(trip.trip_code, route?.route_code, bus?.registration_number),
    };
  });

  const todayTrips = trips.filter((t) => t.journey_date === todayIsoDate);

  const pickCurrentTripSummary = (
    list: CorporationTripView[]
  ): DivisionBusCurrentTripSummary | null => {
    const match =
      list.find((t) =>
        ['in_transit', 'departed', 'boarding', 'delayed'].includes(t.trip_status)
      ) ??
      list.find((t) => t.trip_status === 'scheduled') ??
      null;
    if (!match) return null;
    return {
      id: match.id,
      tripCode: match.trip_code,
      routeCode: match.routeCode,
      routeName: match.routeName,
      journeyDate: match.journey_date,
      scheduledDeparture: match.scheduled_departure,
      scheduledArrival: match.scheduled_arrival,
      tripStatus: match.trip_status,
    };
  };

  // Enrich Buses
  const buses: DepotOpsBusView[] = rawBuses.map((bus) => {
    const busType = busTypeMap.get(bus.bus_type_id);
    const todaysForBus = todayTrips.filter((t) => t.bus_id === bus.id);
    const upcomingForBus = trips.filter(
      (t) =>
        t.bus_id === bus.id &&
        t.journey_date >= todayIsoDate &&
        !NON_CONFLICT_TRIP_STATUSES.includes(t.trip_status)
    );
    const isMaintOrOut =
      bus.operational_status === 'maintenance' || bus.operational_status === 'out_of_service';
    return {
      ...bus,
      busTypeName: busType?.name ?? 'Unknown Bus Type',
      busTypeCode: busType?.code ?? 'UNKNOWN',
      depotName,
      depotCode,
      divisionId,
      divisionName,
      currentTrip: pickCurrentTripSummary(todaysForBus),
      todayTripsCount: todaysForBus.length,
      upcomingTripsCount: upcomingForBus.length,
      maintenanceDate: isMaintOrOut ? bus.updated_at : null,
      reportedIssue: null, // Schema does not store a free-text maintenance issue column on public.buses
      isSampleRecord: isSampleDevRecord(bus.registration_number, depotCode, busType?.code),
    };
  });

  // Enrich Depot Crew & Employees
  const employees: DepotOpsCrewMemberView[] = rawProfiles.map((prof) => {
    const role = roleMap.get(prof.role_id);
    const roleCode = role?.code ?? 'unknown';
    const isSelf = prof.id === profile.id;

    const linkedEmail =
      (isSelf ? profile.email : null) ??
      emailByProfileId.get(prof.id) ??
      (prof.account_request_id ? emailByRequestId.get(prof.account_request_id) : undefined) ??
      emailByEmployeeCode.get(prof.employee_code.trim().toUpperCase()) ??
      null;

    const todaysForEmp = todayTrips.filter(
      (t) => t.driver_id === prof.id || t.conductor_id === prof.id
    );
    const allForEmp = trips.filter(
      (t) => t.driver_id === prof.id || t.conductor_id === prof.id
    );
    const currentAssignment = pickCurrentTripSummary(todaysForEmp);

    let availability: CrewAvailabilityStatus = 'available';
    if (prof.status !== 'active') {
      availability = 'unavailable';
    } else if (
      currentAssignment &&
      ['boarding', 'departed', 'in_transit', 'delayed'].includes(currentAssignment.tripStatus)
    ) {
      availability = 'on_trip';
    } else if (todaysForEmp.some((t) => t.trip_status === 'scheduled')) {
      availability = 'assigned_today';
    }

    const canAssignToTrips =
      prof.status === 'active' && (roleCode === 'driver' || roleCode === 'conductor');

    return {
      id: prof.id,
      fullName: prof.full_name,
      employeeCode: prof.employee_code,
      designation: prof.designation ?? null,
      roleId: prof.role_id,
      roleCode,
      roleName: role?.name ?? 'Unassigned Role',
      email: linkedEmail,
      phone: prof.phone,
      status: prof.status,
      currentAssignment,
      todayTripsCount: todaysForEmp.length,
      totalAssignedTrips: allForEmp.length,
      availability,
      canAssignToTrips,
      isSelf,
      isSampleRecord: isSampleDevRecord(prof.employee_code, prof.full_name),
    };
  });

  const drivers = employees.filter((e) => e.roleCode === 'driver');
  const conductors = employees.filter((e) => e.roleCode === 'conductor');

  // GPS Monitoring list: active/delayed trips first + active depot buses without active trips
  // Strictly honest: no fake GPS coordinates are ever created!
  const gpsMonitors: DepotOpsGpsMonitorView[] = [];
  const coveredBusIds = new Set<string>();

  const monitoredTrips = trips.filter((t) =>
    ['boarding', 'departed', 'in_transit', 'delayed'].includes(t.trip_status)
  );
  for (const trip of monitoredTrips) {
    if (trip.bus_id) coveredBusIds.add(trip.bus_id);
    gpsMonitors.push({
      id: `trip-${trip.id}`,
      busId: trip.bus_id,
      busRegistrationNumber: trip.busRegistrationNumber ?? 'Bus Unassigned',
      tripId: trip.id,
      tripCode: trip.trip_code,
      routeCode: trip.routeCode,
      routeName: trip.routeName,
      journeyDate: trip.journey_date,
      tripStatus: trip.trip_status,
      lastKnownLocation: null,
      lastUpdateTime: null,
      gpsState: 'unavailable',
      gpsReason: trip.bus_id
        ? 'No live GPS hardware telemetry feed is connected for this bus.'
        : 'No bus assigned to this active trip.',
    });
  }

  for (const bus of buses) {
    if (coveredBusIds.has(bus.id) || bus.operational_status !== 'active') continue;
    gpsMonitors.push({
      id: `bus-${bus.id}`,
      busId: bus.id,
      busRegistrationNumber: bus.registration_number,
      tripId: bus.currentTrip?.id ?? null,
      tripCode: bus.currentTrip?.tripCode ?? null,
      routeCode: bus.currentTrip?.routeCode ?? null,
      routeName: bus.currentTrip?.routeName ?? null,
      journeyDate: bus.currentTrip?.journeyDate ?? null,
      tripStatus: bus.currentTrip?.tripStatus ?? null,
      lastKnownLocation: null,
      lastUpdateTime: null,
      gpsState: 'unavailable',
      gpsReason: 'GPS hardware telemetry feed is not connected for this depot vehicle.',
    });
  }

  // Registration approvals summary (depot-scoped)
  const registrationSummary: CorporationRegistrationSummary = {
    total: rawRequests.length,
    pendingApproval: 0,
    approved: 0,
    invited: 0,
    activated: 0,
    rejected: 0,
    cancelled: 0,
  };

  const pendingApprovalPreviews: DepotOpsPendingApprovalPreview[] = [];
  let pendingAssignedToOfficer = 0;

  for (const reqRow of rawRequests) {
    switch (reqRow.approval_status) {
      case 'pending_approval': {
        registrationSummary.pendingApproval += 1;
        const assignedToMe =
          reqRow.assigned_approver_id === profile.id && reqRow.created_by !== profile.id;
        if (assignedToMe) {
          pendingAssignedToOfficer += 1;
        }
        if (pendingApprovalPreviews.length < 6) {
          const reqRole = roleMap.get(reqRow.requested_role_id);
          pendingApprovalPreviews.push({
            id: reqRow.id,
            employeeName: reqRow.employee_name,
            employeeCode: reqRow.employee_code,
            designation: reqRow.designation ?? null,
            roleName: reqRole?.name ?? 'Staff Role',
            divisionName,
            depotName,
            escalated: Boolean(reqRow.no_approver_escalated),
            assignedToMe,
            assignedApproverId: reqRow.assigned_approver_id,
            createdAt: reqRow.created_at,
          });
        }
        break;
      }
      case 'approved':
        registrationSummary.approved += 1;
        break;
      case 'invited':
        registrationSummary.invited += 1;
        break;
      case 'activated':
        registrationSummary.activated += 1;
        break;
      case 'rejected':
        registrationSummary.rejected += 1;
        break;
      case 'cancelled':
        registrationSummary.cancelled += 1;
        break;
      default:
        break;
    }
  }

  const pendingOperationalAssignments = trips.filter(
    (t) =>
      t.journey_date >= todayIsoDate &&
      (t.trip_status === 'scheduled' || t.trip_status === 'boarding') &&
      (!t.bus_id || !t.driver_id || !t.conductor_id)
  ).length;

  const orgIsActive = depot?.status === 'active' && division?.status === 'active';
  const myRoleId = profile.roleId;

  const permissions: DepotOpsPermissions = {
    canManageBuses: Boolean(profile.isActive && orgIsActive),
    canManageRoutes: Boolean(profile.isActive && orgIsActive),
    canManageTrips: Boolean(profile.isActive && orgIsActive),
    canApproveRequests: Boolean(
      myRoleId &&
        approvalPermissions.some((p) => p.approver_role_id === myRoleId && p.allowed)
    ),
    canCreateEmployeeRequests: Boolean(
      myRoleId &&
        creationPermissions.some((p) => p.creator_role_id === myRoleId && p.allowed)
    ),
  };

  const metrics: DepotOpsOverviewMetrics = {
    totalBuses: buses.length,
    activeBuses: buses.filter((b) => b.operational_status === 'active').length,
    maintenanceBuses: buses.filter((b) => b.operational_status === 'maintenance').length,
    inactiveBuses: buses.filter(
      (b) => b.operational_status === 'out_of_service' || b.operational_status === 'retired'
    ).length,
    totalDrivers: drivers.length,
    totalConductors: conductors.length,
    todayScheduledTrips: todayTrips.length,
    activeTrips: trips.filter((t) => ACTIVE_TRIP_STATUSES.includes(t.trip_status)).length,
    completedTrips: trips.filter((t) => t.trip_status === 'completed').length,
    delayedTrips: trips.filter((t) => t.trip_status === 'delayed').length,
    pendingOperationalAssignments,
    pendingEmployeeApprovals: registrationSummary.pendingApproval,
    pendingAssignedToOfficer,
  };

  let sampleRecordsCount = 0;
  let officialRecordsCount = 0;
  for (const b of buses) {
    if (b.isSampleRecord) sampleRecordsCount += 1;
    else officialRecordsCount += 1;
  }
  for (const r of routes) {
    if (r.isSampleRecord) sampleRecordsCount += 1;
    else officialRecordsCount += 1;
  }
  for (const t of trips) {
    if (t.isSampleRecord) sampleRecordsCount += 1;
    else officialRecordsCount += 1;
  }

  return {
    fetchedAt: new Date().toISOString(),
    todayIsoDate,
    division,
    depot,
    roles,
    busTypes,
    busStands,
    buses,
    employees,
    drivers,
    conductors,
    routes,
    trips,
    gpsMonitors,
    pendingApprovalPreviews,
    registrationSummary,
    metrics,
    permissions,
    dataOrigin: {
      sampleRecordsCount,
      officialRecordsCount,
      hasAnySampleRecords: sampleRecordsCount > 0,
    },
    warnings,
  };
}

// -----------------------------------------------------------------------------
// Strictly Single-Depot Scoped Mutations (Enforced by RLS + Client Depot Lock)
// -----------------------------------------------------------------------------

export async function ensureStandardBusTypes(): Promise<BusTypeRecord[]> {
  const client = getSupabaseClient();
  const { data: sessionData } = await client.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new SupabaseServiceError(
      'Active staff session required to initialize MSRTC bus types.',
      'AUTH_REQUIRED'
    );
  }

  const response = await fetch('/api/staff/ensure-bus-types', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
  });

  const payload = (await response.json().catch(() => ({}))) as {
    busTypes?: BusTypeRecord[];
    error?: string;
  };

  if (!response.ok) {
    throw new SupabaseServiceError(
      payload.error ?? 'Unable to initialize standard MSRTC bus types.',
      'BUS_TYPES_INIT_ERROR'
    );
  }

  return payload.busTypes ?? [];
}

export async function ensureStandardBusStands(): Promise<BusStandRecord[]> {
  const client = getSupabaseClient();
  const { data: sessionData } = await client.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new SupabaseServiceError(
      'Active staff session required to load MSRTC bus stands.',
      'AUTH_REQUIRED'
    );
  }

  const response = await fetch('/api/staff/ensure-bus-stands', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
  });

  const payload = (await response.json().catch(() => ({}))) as {
    busStands?: BusStandRecord[];
    error?: string;
  };

  if (!response.ok) {
    throw new SupabaseServiceError(
      payload.error ?? 'Unable to load standard MSRTC bus stands.',
      'BUS_STANDS_INIT_ERROR'
    );
  }

  return payload.busStands ?? [];
}

export async function createOperationalBusStand(input: {
  name: string;
  city: string;
  district?: string;
}): Promise<BusStandRecord> {
  const client = getSupabaseClient();
  const { data: sessionData } = await client.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new SupabaseServiceError(
      'Active staff session required to add a bus stand.',
      'AUTH_REQUIRED'
    );
  }

  const response = await fetch('/api/staff/create-bus-stand', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    busStand?: BusStandRecord;
    error?: string;
  };

  if (!response.ok || !payload.busStand) {
    throw new SupabaseServiceError(
      payload.error ?? 'Unable to create bus stand.',
      'BUS_STAND_CREATE_ERROR'
    );
  }

  return payload.busStand;
}

export async function createDepotBus(
  depotId: string,
  input: Omit<BusInput, 'depot_id'>
): Promise<void> {
  const cleanReg = input.registration_number.trim().toUpperCase();
  if (cleanReg.length < 4) {
    throw new SupabaseServiceError(
      'Registration number must be at least 4 characters.',
      'VALIDATION_ERROR'
    );
  }
  const client = getSupabaseClient();
  const { error } = await client.from('buses').insert({
    registration_number: cleanReg,
    bus_type_id: input.bus_type_id,
    capacity: Number(input.capacity),
    depot_id: depotId,
    operational_status: input.operational_status,
  });
  if (error) {
    if (error.code === '23505') {
      throw new SupabaseServiceError(
        `Registration number ${cleanReg} already exists in MSRTC fleet records.`,
        'DUPLICATE_REGISTRATION',
        error
      );
    }
    throwDepotOpsDbError('Registering depot bus', error);
  }
}

export async function updateDepotBus(
  depotId: string,
  busId: string,
  input: Omit<BusInput, 'depot_id'>
): Promise<void> {
  const cleanReg = input.registration_number.trim().toUpperCase();
  const client = getSupabaseClient();
  const { error } = await client
    .from('buses')
    .update({
      registration_number: cleanReg,
      bus_type_id: input.bus_type_id,
      capacity: Number(input.capacity),
      depot_id: depotId,
      operational_status: input.operational_status,
    })
    .eq('id', busId)
    .eq('depot_id', depotId);
  if (error) {
    if (error.code === '23505') {
      throw new SupabaseServiceError(
        `Registration number ${cleanReg} is already assigned to another vehicle.`,
        'DUPLICATE_REGISTRATION',
        error
      );
    }
    throwDepotOpsDbError('Updating depot bus', error);
  }
}

export async function setDepotBusStatus(
  depotId: string,
  busId: string,
  operational_status: BusOperationalStatus
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('buses')
    .update({ operational_status })
    .eq('id', busId)
    .eq('depot_id', depotId);
  if (error) throwDepotOpsDbError('Updating bus operational status', error);
}

export async function createDepotRouteWithStops(
  depotId: string,
  input: Omit<RouteInput, 'depot_id'>
): Promise<void> {
  if (input.source_stand_id === input.destination_stand_id) {
    throw new SupabaseServiceError(
      'Origin and destination bus stands must be different.',
      'VALIDATION_ERROR'
    );
  }
  const client = getSupabaseClient();
  const { data: insertedRoute, error: routeError } = await client
    .from('routes')
    .insert({
      route_code: input.route_code.trim().toUpperCase(),
      route_name: input.route_name.trim(),
      source_stand_id: input.source_stand_id,
      destination_stand_id: input.destination_stand_id,
      depot_id: depotId,
      distance_km: input.distance_km,
      estimated_duration_minutes: input.estimated_duration_minutes,
      status: input.status,
    })
    .select('id')
    .single<{ id: string }>();

  if (routeError || !insertedRoute) {
    throwDepotOpsDbError('Creating depot route', routeError ?? { message: 'No route ID returned' });
  }

  if (input.stops.length > 0) {
    const stopRows = input.stops.map((stop, idx) => ({
      route_id: insertedRoute.id,
      bus_stand_id: stop.bus_stand_id,
      stop_sequence: idx + 1,
      distance_from_origin_km: stop.distance_from_origin_km,
      scheduled_offset_minutes: stop.scheduled_offset_minutes,
    }));
    const { error: stopsError } = await client.from('route_stops').insert(stopRows);
    if (stopsError) throwDepotOpsDbError('Saving ordered route stops', stopsError);
  }
}

export async function updateDepotRouteWithStops(
  depotId: string,
  routeId: string,
  input: Omit<RouteInput, 'depot_id'>
): Promise<void> {
  if (input.source_stand_id === input.destination_stand_id) {
    throw new SupabaseServiceError(
      'Origin and destination bus stands must be different.',
      'VALIDATION_ERROR'
    );
  }
  const client = getSupabaseClient();
  const { error: routeError } = await client
    .from('routes')
    .update({
      route_code: input.route_code.trim().toUpperCase(),
      route_name: input.route_name.trim(),
      source_stand_id: input.source_stand_id,
      destination_stand_id: input.destination_stand_id,
      depot_id: depotId,
      distance_km: input.distance_km,
      estimated_duration_minutes: input.estimated_duration_minutes,
      status: input.status,
    })
    .eq('id', routeId)
    .eq('depot_id', depotId);

  if (routeError) throwDepotOpsDbError('Updating depot route', routeError);

  const { error: deleteStopsError } = await client
    .from('route_stops')
    .delete()
    .eq('route_id', routeId);
  if (deleteStopsError) throwDepotOpsDbError('Replacing route stops', deleteStopsError);

  if (input.stops.length > 0) {
    const stopRows = input.stops.map((stop, idx) => ({
      route_id: routeId,
      bus_stand_id: stop.bus_stand_id,
      stop_sequence: idx + 1,
      distance_from_origin_km: stop.distance_from_origin_km,
      scheduled_offset_minutes: stop.scheduled_offset_minutes,
    }));
    const { error: insertStopsError } = await client.from('route_stops').insert(stopRows);
    if (insertStopsError) throwDepotOpsDbError('Saving updated route stops', insertStopsError);
  }
}

export async function createDepotTrip(
  depotId: string,
  input: Omit<TripInput, 'depot_id'>
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.from('trips').insert({
    trip_code: input.trip_code.trim().toUpperCase(),
    route_id: input.route_id,
    depot_id: depotId,
    journey_date: input.journey_date,
    bus_id: input.bus_id || null,
    driver_id: input.driver_id || null,
    conductor_id: input.conductor_id || null,
    scheduled_departure: input.scheduled_departure,
    scheduled_arrival: input.scheduled_arrival,
    trip_status: input.trip_status,
    notes: input.notes.trim() || null,
  });
  if (error) throwDepotOpsDbError('Scheduling depot trip', error);
}

export async function updateDepotTripAssignment(
  depotId: string,
  tripId: string,
  input: TripUpdateInput
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('trips')
    .update({
      bus_id: input.bus_id || null,
      driver_id: input.driver_id || null,
      conductor_id: input.conductor_id || null,
      scheduled_departure: input.scheduled_departure,
      scheduled_arrival: input.scheduled_arrival,
      trip_status: input.trip_status,
      notes: input.notes.trim() || null,
    })
    .eq('id', tripId)
    .eq('depot_id', depotId);
  if (error) throwDepotOpsDbError('Updating trip assignment', error);
}

export async function updateDepotTripStatus(
  depotId: string,
  tripId: string,
  trip_status: TripStatus
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('trips')
    .update({ trip_status })
    .eq('id', tripId)
    .eq('depot_id', depotId);
  if (error) throwDepotOpsDbError('Updating trip status', error);
}
