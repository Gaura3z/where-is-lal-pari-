import { getSupabaseClient, SupabaseServiceError } from './supabaseClient';
import { getLocalTodayIsoDate, isSampleDevRecord } from './corporationService';
import {
  AuditLogRecord,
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
  CorporationRegistrationSummary,
  CorporationRouteStopView,
  CorporationRouteView,
  CorporationTripView,
} from '../types/corporation';
import { DivisionBusCurrentTripSummary } from '../types/division';
import { CrewAvailabilityStatus } from '../types/depotOperations';
import {
  DepotManagerBusView,
  DepotManagerEmployeeView,
  DepotManagerGpsView,
  DepotManagerMaintenanceHistoryItem,
  DepotManagerOperationalIssue,
  DepotManagerOverviewMetrics,
  DepotManagerPendingApprovalPreview,
  DepotManagerPermissions,
  DepotManagerSnapshot,
} from '../types/depotManager';

const ACTIVE_TRIP_STATUSES: TripStatus[] = ['boarding', 'departed', 'in_transit'];
const NON_UPCOMING_TRIP_STATUSES: TripStatus[] = ['completed', 'cancelled'];

/**
 * Matches `public.can_manage_staff_profile` RLS for `depot_manager`:
 * Depot Managers may suspend/reactivate strictly subordinate roles in their own depot.
 */
const DEPOT_MANAGER_SUBORDINATE_ROLES = new Set<string>([
  'depot_operations',
  'traffic_operations',
  'traffic_controller',
  'driver',
  'conductor',
]);

function throwDepotManagerDbError(
  context: string,
  error: { message?: string; code?: string }
): never {
  throw new SupabaseServiceError(
    error.message
      ? `${context}: ${error.message}`
      : `${context} failed due to a database or authorization error.`,
    error.code ?? 'DEPOT_MANAGER_DB_ERROR',
    error
  );
}

function assertAuthorizedDepotManagerProfile(profile: StaffProfile): {
  depotId: string;
  divisionId: string;
} {
  if (
    !profile.isActive ||
    profile.databaseRole !== DatabaseStaffRole.DepotManager ||
    !profile.depotId ||
    !profile.divisionId
  ) {
    throw new SupabaseServiceError(
      'Access denied: Active Depot Manager role linked to an official MSRTC depot and division is required.',
      'UNAUTHORIZED_DEPOT_MANAGER_SCOPE'
    );
  }
  return { depotId: profile.depotId, divisionId: profile.divisionId };
}

/**
 * Fetches strictly single-depot operational, fleet, employee, maintenance, and audit data
 * for the authenticated Depot Manager under Supabase PostgreSQL RLS + explicit `.eq('depot_id', depotId)` guards.
 * Never fabricates statistics, maintenance issues, or GPS coordinates.
 */
export async function fetchDepotManagerSnapshot(
  profile: StaffProfile
): Promise<DepotManagerSnapshot> {
  const { depotId, divisionId } = assertAuthorizedDepotManagerProfile(profile);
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
    auditLogsRes,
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
    client
      .from('audit_logs')
      .select('*')
      .eq('depot_id', depotId)
      .order('created_at', { ascending: false })
      .limit(150),
  ]);

  if (depotRes.error) throwDepotManagerDbError('Loading authorized depot', depotRes.error);
  if (busesRes.error) throwDepotManagerDbError('Loading depot buses', busesRes.error);
  if (profilesRes.error) throwDepotManagerDbError('Loading depot employees', profilesRes.error);
  if (tripsRes.error) throwDepotManagerDbError('Loading depot trips', tripsRes.error);

  if (divisionRes.error) warnings.push(`Division lookup warning: ${divisionRes.error.message}`);
  if (rolesRes.error) warnings.push(`Roles lookup warning: ${rolesRes.error.message}`);
  if (busTypesRes.error) warnings.push(`Bus types lookup warning: ${busTypesRes.error.message}`);
  if (busStandsRes.error) warnings.push(`Bus stands lookup warning: ${busStandsRes.error.message}`);
  if (routesRes.error) warnings.push(`Routes lookup warning: ${routesRes.error.message}`);
  if (requestsRes.error) {
    warnings.push(`Registration approvals lookup warning: ${requestsRes.error.message}`);
  }
  if (auditLogsRes.error) {
    warnings.push(`Depot audit history lookup warning: ${auditLogsRes.error.message}`);
  }

  const division = (divisionRes.data ?? null) as DivisionRecord | null;
  const depot = (depotRes.data ?? null) as DepotRecord | null;
  const roles = (rolesRes.data ?? []) as RoleRecord[];
  const busTypes = (busTypesRes.data ?? []) as BusTypeRecord[];
  const busStands = (busStandsRes.data ?? []) as BusStandRecord[];

  // Double-filter client-side to guarantee strict single-depot isolation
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
  const auditLogs = ((auditLogsRes.data ?? []) as AuditLogRecord[]).filter(
    (a) => a.depot_id === depotId
  );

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

  const pickActiveOrNextTrip = (
    list: CorporationTripView[]
  ): CorporationTripView | null => {
    return (
      list.find((t) =>
        ['in_transit', 'departed', 'boarding', 'delayed'].includes(t.trip_status)
      ) ??
      list.find((t) => t.trip_status === 'scheduled') ??
      null
    );
  };

  const toCurrentTripSummary = (
    trip: CorporationTripView | null
  ): DivisionBusCurrentTripSummary | null => {
    if (!trip) return null;
    return {
      id: trip.id,
      tripCode: trip.trip_code,
      routeCode: trip.routeCode,
      routeName: trip.routeName,
      journeyDate: trip.journey_date,
      scheduledDeparture: trip.scheduled_departure,
      scheduledArrival: trip.scheduled_arrival,
      tripStatus: trip.trip_status,
    };
  };

  const orgIsActive = depot?.status === 'active' && division?.status === 'active';

  // Enrich Buses with current trip, assigned crew, and last updated metadata
  const buses: DepotManagerBusView[] = rawBuses.map((bus) => {
    const busType = busTypeMap.get(bus.bus_type_id);
    const todaysForBus = todayTrips.filter((t) => t.bus_id === bus.id);
    const upcomingForBus = trips.filter(
      (t) =>
        t.bus_id === bus.id &&
        t.journey_date >= todayIsoDate &&
        !NON_UPCOMING_TRIP_STATUSES.includes(t.trip_status)
    );
    const activeTrip = pickActiveOrNextTrip(todaysForBus) ?? pickActiveOrNextTrip(upcomingForBus);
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
      currentTrip: toCurrentTripSummary(activeTrip),
      assignedDriverName: activeTrip?.driverName ?? null,
      assignedConductorName: activeTrip?.conductorName ?? null,
      todayTripsCount: todaysForBus.length,
      upcomingTripsCount: upcomingForBus.length,
      maintenanceDate: isMaintOrOut ? bus.updated_at : null,
      reportedIssue: null, // public.buses does not store a free-text maintenance issue column
      lastUpdatedAt: bus.updated_at,
      isSampleRecord: isSampleDevRecord(bus.registration_number, depotCode, busType?.code),
    };
  });

  // Enrich Depot Employees with current assignment, completion counts, and real trip issues
  const employees: DepotManagerEmployeeView[] = rawProfiles.map((prof) => {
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
    const activeTrip = pickActiveOrNextTrip(todaysForEmp);
    const currentAssignment = toCurrentTripSummary(activeTrip);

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

    const reportedIssues: DepotManagerOperationalIssue[] = allForEmp
      .filter(
        (t) =>
          t.trip_status === 'delayed' ||
          t.trip_status === 'cancelled' ||
          Boolean(t.notes && t.notes.trim().length > 0)
      )
      .slice(0, 10)
      .map((t) => ({
        tripId: t.id,
        tripCode: t.trip_code,
        journeyDate: t.journey_date,
        routeName: t.routeName,
        tripStatus: t.trip_status,
        note: t.notes,
      }));

    const canManageLifecycle =
      Boolean(profile.isActive && orgIsActive) &&
      !isSelf &&
      DEPOT_MANAGER_SUBORDINATE_ROLES.has(roleCode) &&
      (prof.status === 'active' || prof.status === 'suspended');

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
      completedTripsCount: allForEmp.filter((t) => t.trip_status === 'completed').length,
      activeTripsCount: allForEmp.filter((t) => ACTIVE_TRIP_STATUSES.includes(t.trip_status)).length,
      delayedTripsCount: allForEmp.filter((t) => t.trip_status === 'delayed').length,
      cancelledTripsCount: allForEmp.filter((t) => t.trip_status === 'cancelled').length,
      availability,
      reportedIssues,
      canManageLifecycle,
      isSelf,
      approvedAt: prof.approved_at ?? null,
      activatedAt: prof.activated_at ?? null,
      isSampleRecord: isSampleDevRecord(prof.employee_code, prof.full_name),
    };
  });

  const drivers = employees.filter((e) => e.roleCode === 'driver');
  const conductors = employees.filter((e) => e.roleCode === 'conductor');
  const otherEmployees = employees.filter(
    (e) => e.roleCode !== 'driver' && e.roleCode !== 'conductor'
  );

  // Live Bus Monitoring — strictly honest (zero fake coordinates, never marks unavailable/stale as live)
  const gpsMonitors: DepotManagerGpsView[] = [];
  const coveredBusIds = new Set<string>();

  const activeOrDelayedTrips = trips.filter((t) =>
    ['boarding', 'departed', 'in_transit', 'delayed'].includes(t.trip_status)
  );

  for (const trip of activeOrDelayedTrips) {
    if (trip.bus_id) coveredBusIds.add(trip.bus_id);
    const route = routeViewMap.get(trip.route_id);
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
      lastGpsUpdate: null,
      gpsState: 'unavailable',
      gpsReason: trip.bus_id
        ? 'No live GPS hardware telemetry feed is connected for this bus in Supabase.'
        : 'No bus assigned to this active trip.',
      routeStops: route?.stops ?? [],
    });
  }

  for (const bus of buses) {
    if (coveredBusIds.has(bus.id) || bus.operational_status !== 'active') continue;
    const route = bus.currentTrip
      ? routes.find((r) => r.route_code === bus.currentTrip?.routeCode)
      : undefined;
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
      lastGpsUpdate: null,
      gpsState: 'unavailable',
      gpsReason: 'GPS hardware telemetry feed is not connected for this depot vehicle.',
      routeStops: route?.stops ?? [],
    });
  }

  // Real maintenance history extracted from depot-scoped `audit_logs` (never invented)
  const maintenanceHistory: DepotManagerMaintenanceHistoryItem[] = auditLogs
    .filter(
      (log) =>
        log.entity_type === 'bus' ||
        log.action.toLowerCase().includes('bus') ||
        log.action.toLowerCase().includes('maintenance')
    )
    .slice(0, 50)
    .map((log) => {
      const actor = log.user_id ? profileMap.get(log.user_id) : undefined;
      return {
        id: log.id,
        action: log.action,
        entityId: log.entity_id,
        actorName: actor ? `${actor.full_name} (${actor.employee_code})` : null,
        details: log.metadata ?? {},
        createdAt: log.created_at,
      };
    });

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

  const pendingApprovalPreviews: DepotManagerPendingApprovalPreview[] = [];
  let pendingAssignedToManager = 0;

  for (const reqRow of rawRequests) {
    switch (reqRow.approval_status) {
      case 'pending_approval': {
        registrationSummary.pendingApproval += 1;
        const assignedToMe =
          reqRow.assigned_approver_id === profile.id && reqRow.created_by !== profile.id;
        if (assignedToMe) {
          pendingAssignedToManager += 1;
        }
        if (pendingApprovalPreviews.length < 8) {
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

  const myRoleId = profile.roleId;
  const permissions: DepotManagerPermissions = {
    canManageBuses: Boolean(profile.isActive && orgIsActive),
    canManageTrips: Boolean(profile.isActive && orgIsActive),
    canManageSubordinateLifecycle: Boolean(profile.isActive && orgIsActive),
    canApproveRequests: Boolean(
      myRoleId &&
        approvalPermissions.some((p) => p.approver_role_id === myRoleId && p.allowed)
    ),
    canCreateEmployeeRequests: Boolean(
      myRoleId &&
        creationPermissions.some((p) => p.creator_role_id === myRoleId && p.allowed)
    ),
  };

  const metrics: DepotManagerOverviewMetrics = {
    totalBuses: buses.length,
    activeBuses: buses.filter((b) => b.operational_status === 'active').length,
    maintenanceBuses: buses.filter((b) => b.operational_status === 'maintenance').length,
    inactiveBuses: buses.filter(
      (b) => b.operational_status === 'out_of_service' || b.operational_status === 'retired'
    ).length,
    totalDrivers: drivers.length,
    totalConductors: conductors.length,
    otherDepotEmployees: otherEmployees.length,
    todayScheduledTrips: todayTrips.length,
    activeTrips: trips.filter((t) => ACTIVE_TRIP_STATUSES.includes(t.trip_status)).length,
    completedTrips: trips.filter((t) => t.trip_status === 'completed').length,
    delayedTrips: trips.filter((t) => t.trip_status === 'delayed').length,
    cancelledTrips: trips.filter((t) => t.trip_status === 'cancelled').length,
    pendingEmployeeApprovals: registrationSummary.pendingApproval,
    pendingAssignedToManager,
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
    otherEmployees,
    routes,
    trips,
    gpsMonitors,
    maintenanceHistory,
    auditLogs,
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
// Strictly Single-Depot Scoped Authorized Mutations (Enforced by RLS + Depot Lock)
// -----------------------------------------------------------------------------

export async function createManagedDepotBus(
  depotId: string,
  input: {
    registration_number: string;
    bus_type_id: string;
    capacity: number;
    operational_status: BusOperationalStatus;
  }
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
    throwDepotManagerDbError('Registering depot bus', error);
  }
}

export async function updateManagedDepotBusStatus(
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
  if (error) throwDepotManagerDbError('Updating bus status', error);
}

export async function updateManagedDepotTripStatus(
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
  if (error) throwDepotManagerDbError('Updating trip operational status', error);
}
