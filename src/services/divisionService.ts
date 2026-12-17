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
  OrganizationStatus,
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
  CorporationAuditLogView,
  CorporationRegistrationSummary,
  CorporationRouteStopView,
  CorporationRouteView,
  CorporationTripView,
  TripInput,
  TripUpdateInput,
} from '../types/corporation';
import {
  DivisionBusCurrentTripSummary,
  DivisionBusView,
  DivisionDepotInput,
  DivisionEmployeeView,
  DivisionLiveTripMonitorView,
  DivisionOverviewMetrics,
  DivisionPendingApprovalPreview,
  DivisionPermissions,
  DivisionSnapshot,
} from '../types/division';

const ACTIVE_TRIP_STATUSES: TripStatus[] = ['boarding', 'departed', 'in_transit'];
const DIVISION_MANAGEABLE_SUBORDINATE_ROLES = new Set<string>([
  DatabaseStaffRole.DepotManager,
  DatabaseStaffRole.DepotOperations,
  DatabaseStaffRole.TrafficOperations,
  DatabaseStaffRole.TrafficController,
  DatabaseStaffRole.Driver,
  DatabaseStaffRole.Conductor,
]);

function throwDivisionDbError(
  context: string,
  error: { message?: string; code?: string }
): never {
  throw new SupabaseServiceError(
    error.message
      ? `${context}: ${error.message}`
      : `${context} failed due to a database or authorization error.`,
    error.code ?? 'DIVISION_DB_ERROR',
    error
  );
}

function assertAuthorizedDivisionProfile(profile: StaffProfile): string {
  if (
    !profile.isActive ||
    profile.databaseRole !== DatabaseStaffRole.Division ||
    !profile.divisionId
  ) {
    throw new SupabaseServiceError(
      'Access denied: Active Division Officer role with a valid assigned division is required.',
      'UNAUTHORIZED_DIVISION_SCOPE'
    );
  }
  return profile.divisionId;
}

function assertDepotInDivision(depotId: string, allowedDepotIds: ReadonlySet<string>, action: string) {
  if (!depotId || !allowedDepotIds.has(depotId)) {
    throw new SupabaseServiceError(
      `Cross-division access blocked: Selected depot is outside your authorized division (${action}).`,
      'CROSS_DIVISION_BLOCKED'
    );
  }
}

/**
 * Fetches strictly division-scoped operational records via the authenticated
 * Supabase client. Both PostgreSQL RLS and explicit `.eq('division_id', ...)` /
 * `.in('depot_id', ...)` filters enforce strict single-division isolation.
 * Never fabricates statistics or GPS coordinates.
 */
export async function fetchDivisionSnapshot(
  profile: StaffProfile
): Promise<DivisionSnapshot> {
  const divisionId = assertAuthorizedDivisionProfile(profile);
  const client = getSupabaseClient();
  const todayIsoDate = getLocalTodayIsoDate();
  const warnings: string[] = [];

  // Phase 1: Load division metadata, division depots, roles, bus types, permissions, profiles, and requests
  const [
    divisionRes,
    depotsRes,
    rolesRes,
    busTypesRes,
    busStandsRes,
    profilesRes,
    requestsRes,
    creationPermsRes,
    approvalPermsRes,
    auditLogsRes,
  ] = await Promise.all([
    client.from('divisions').select('*').eq('id', divisionId).maybeSingle(),
    client
      .from('depots')
      .select('*')
      .eq('division_id', divisionId)
      .order('name', { ascending: true }),
    client.from('roles').select('*').order('code', { ascending: true }),
    client.from('bus_types').select('*').order('name', { ascending: true }),
    client.from('bus_stands').select('*').order('name', { ascending: true }),
    client
      .from('profiles')
      .select('*')
      .eq('division_id', divisionId)
      .order('full_name', { ascending: true }),
    client
      .from('employee_account_requests')
      .select(
        'id, employee_name, employee_code, email, phone, designation, requested_role_id, division_id, depot_id, assigned_approver_id, created_by, approval_status, no_approver_escalated, provisioned_user_id, created_at'
      )
      .eq('division_id', divisionId)
      .order('created_at', { ascending: false })
      .limit(500),
    client.from('role_creation_permissions').select('*'),
    client.from('role_approval_permissions').select('*'),
    client
      .from('audit_logs')
      .select('*')
      .eq('division_id', divisionId)
      .order('created_at', { ascending: false })
      .limit(150),
  ]);

  if (divisionRes.error) throwDivisionDbError('Loading authorized division', divisionRes.error);
  if (depotsRes.error) throwDivisionDbError('Loading division depots', depotsRes.error);
  if (profilesRes.error) throwDivisionDbError('Loading division employees', profilesRes.error);

  if (rolesRes.error) warnings.push(`Roles lookup warning: ${rolesRes.error.message}`);
  if (busTypesRes.error) warnings.push(`Bus types lookup warning: ${busTypesRes.error.message}`);
  if (busStandsRes.error) warnings.push(`Bus stands lookup warning: ${busStandsRes.error.message}`);
  if (requestsRes.error)
    warnings.push(`Registration approvals lookup warning: ${requestsRes.error.message}`);
  if (auditLogsRes.error)
    warnings.push(`Audit logs lookup warning: ${auditLogsRes.error.message}`);

  const division = (divisionRes.data ?? null) as DivisionRecord | null;
  // Double-check every returned depot belongs strictly to this division
  const depots = ((depotsRes.data ?? []) as DepotRecord[]).filter(
    (d) => d.division_id === divisionId
  );
  const roles = (rolesRes.data ?? []) as RoleRecord[];
  const busTypes = (busTypesRes.data ?? []) as BusTypeRecord[];
  const busStands = (busStandsRes.data ?? []) as BusStandRecord[];
  const rawProfiles = ((profilesRes.data ?? []) as ProfileRecord[]).filter(
    (p) => p.division_id === divisionId
  );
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
  >).filter((req) => req.division_id === divisionId);
  const creationPermissions = (creationPermsRes.data ?? []) as RoleCreationPermissionRecord[];
  const approvalPermissions = (approvalPermsRes.data ?? []) as RoleApprovalPermissionRecord[];
  const rawAuditLogs = (auditLogsRes.data ?? []) as AuditLogRecord[];

  const divisionDepotIds = depots.map((d) => d.id);
  const allowedDepotIdSet = new Set(divisionDepotIds);

  // Phase 2: Query depot-scoped fleet, routes, and trips strictly for this division's depots
  let rawBuses: BusRecord[] = [];
  let rawRoutes: RouteRecord[] = [];
  let rawRouteStops: RouteStopRecord[] = [];
  let rawTrips: TripRecord[] = [];

  if (divisionDepotIds.length > 0) {
    const [busesRes, routesRes, tripsRes] = await Promise.all([
      client
        .from('buses')
        .select('*')
        .in('depot_id', divisionDepotIds)
        .order('registration_number', { ascending: true }),
      client
        .from('routes')
        .select('*')
        .in('depot_id', divisionDepotIds)
        .order('route_code', { ascending: true }),
      client
        .from('trips')
        .select('*')
        .in('depot_id', divisionDepotIds)
        .order('journey_date', { ascending: false })
        .order('scheduled_departure', { ascending: true })
        .limit(600),
    ]);

    if (busesRes.error) throwDivisionDbError('Loading division bus fleet', busesRes.error);
    if (tripsRes.error) throwDivisionDbError('Loading division trips', tripsRes.error);
    if (routesRes.error) warnings.push(`Routes lookup warning: ${routesRes.error.message}`);

    rawBuses = ((busesRes.data ?? []) as BusRecord[]).filter((b) =>
      allowedDepotIdSet.has(b.depot_id)
    );
    rawRoutes = ((routesRes.data ?? []) as RouteRecord[]).filter((r) =>
      allowedDepotIdSet.has(r.depot_id)
    );
    rawTrips = ((tripsRes.data ?? []) as TripRecord[]).filter((t) =>
      allowedDepotIdSet.has(t.depot_id)
    );

    const routeIds = rawRoutes.map((r) => r.id);
    if (routeIds.length > 0) {
      const stopsRes = await client
        .from('route_stops')
        .select('*')
        .in('route_id', routeIds)
        .order('stop_sequence', { ascending: true });

      if (stopsRes.error) {
        warnings.push(`Route stops lookup warning: ${stopsRes.error.message}`);
      } else {
        rawRouteStops = (stopsRes.data ?? []) as RouteStopRecord[];
      }
    }
  }

  // Lookup maps
  const roleMap = new Map(roles.map((r) => [r.id, r]));
  const depotMap = new Map(depots.map((d) => [d.id, d]));
  const busTypeMap = new Map(busTypes.map((t) => [t.id, t]));
  const standMap = new Map(busStands.map((s) => [s.id, s]));
  const profileMap = new Map(rawProfiles.map((p) => [p.id, p]));
  const busMap = new Map(rawBuses.map((b) => [b.id, b]));

  // Map real email addresses from employee_account_requests when linked to a profile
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

  // Ordered route stops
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

  const divisionName = division?.name ?? profile.divisionName ?? 'Assigned Division';

  const routes: CorporationRouteView[] = rawRoutes.map((route) => {
    const sourceStand = standMap.get(route.source_stand_id);
    const destinationStand = standMap.get(route.destination_stand_id);
    const depot = depotMap.get(route.depot_id);
    return {
      ...route,
      sourceStandName: sourceStand?.name ?? 'Unknown Origin',
      sourceStandCity: sourceStand?.city ?? '—',
      destinationStandName: destinationStand?.name ?? 'Unknown Destination',
      destinationStandCity: destinationStand?.city ?? '—',
      depotName: depot?.name ?? 'Unknown Depot',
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
    const depot = depotMap.get(trip.depot_id);
    const driver = trip.driver_id ? profileMap.get(trip.driver_id) : undefined;
    const conductor = trip.conductor_id ? profileMap.get(trip.conductor_id) : undefined;
    return {
      ...trip,
      routeCode: route?.route_code ?? '—',
      routeName: route?.route_name ?? 'Unknown Route',
      originStandName: route?.sourceStandName ?? '—',
      destinationStandName: route?.destinationStandName ?? '—',
      busRegistrationNumber: bus?.registration_number ?? null,
      depotName: depot?.name ?? 'Unknown Depot',
      divisionId,
      divisionName,
      driverName: driver?.full_name ?? null,
      conductorName: conductor?.full_name ?? null,
      isSampleRecord: isSampleDevRecord(trip.trip_code, route?.route_code, bus?.registration_number),
    };
  });

  // Determine each bus's real current trip (active/delayed today first, else next scheduled today)
  const todayTrips = trips.filter((t) => t.journey_date === todayIsoDate);
  const tripsByBusToday = new Map<string, CorporationTripView[]>();
  for (const trip of todayTrips) {
    if (!trip.bus_id) continue;
    const list = tripsByBusToday.get(trip.bus_id) ?? [];
    list.push(trip);
    tripsByBusToday.set(trip.bus_id, list);
  }

  const buses: DivisionBusView[] = rawBuses.map((bus) => {
    const busType = busTypeMap.get(bus.bus_type_id);
    const depot = depotMap.get(bus.depot_id);
    const todaysForBus = tripsByBusToday.get(bus.id) ?? [];

    const activeMatch =
      todaysForBus.find((t) =>
        ['in_transit', 'departed', 'boarding', 'delayed'].includes(t.trip_status)
      ) ??
      todaysForBus.find((t) => t.trip_status === 'scheduled') ??
      null;

    const currentTrip: DivisionBusCurrentTripSummary | null = activeMatch
      ? {
          id: activeMatch.id,
          tripCode: activeMatch.trip_code,
          routeCode: activeMatch.routeCode,
          routeName: activeMatch.routeName,
          journeyDate: activeMatch.journey_date,
          scheduledDeparture: activeMatch.scheduled_departure,
          scheduledArrival: activeMatch.scheduled_arrival,
          tripStatus: activeMatch.trip_status,
        }
      : null;

    return {
      ...bus,
      busTypeName: busType?.name ?? 'Unknown Bus Type',
      busTypeCode: busType?.code ?? 'UNKNOWN',
      depotName: depot?.name ?? 'Unassigned Depot',
      depotCode: depot?.code ?? '—',
      divisionId,
      divisionName,
      currentTrip,
      todayTripsCount: todaysForBus.length,
      isSampleRecord: isSampleDevRecord(bus.registration_number, depot?.code, busType?.code),
    };
  });

  const busViewMap = new Map(buses.map((b) => [b.id, b]));

  const employees: DivisionEmployeeView[] = rawProfiles.map((prof) => {
    const role = roleMap.get(prof.role_id);
    const depot = prof.depot_id ? depotMap.get(prof.depot_id) : undefined;
    const isSelf = prof.id === profile.id;
    const linkedEmail =
      (isSelf ? profile.email : null) ??
      emailByProfileId.get(prof.id) ??
      (prof.account_request_id ? emailByRequestId.get(prof.account_request_id) : undefined) ??
      emailByEmployeeCode.get(prof.employee_code.trim().toUpperCase()) ??
      null;

    const roleCode = role?.code ?? 'unknown';
    const canManageLifecycle =
      !isSelf &&
      DIVISION_MANAGEABLE_SUBORDINATE_ROLES.has(roleCode) &&
      Boolean(prof.depot_id && allowedDepotIdSet.has(prof.depot_id));

    return {
      id: prof.id,
      fullName: prof.full_name,
      employeeCode: prof.employee_code,
      email: linkedEmail,
      phone: prof.phone,
      designation: prof.designation ?? null,
      roleId: prof.role_id,
      roleCode,
      roleName: role?.name ?? 'Unassigned Role',
      roleScope: role?.scope_level ?? 'unknown',
      divisionId: prof.division_id,
      divisionName,
      depotId: prof.depot_id,
      depotName: depot?.name ?? null,
      status: prof.status,
      approvedAt: prof.approved_at ?? null,
      activatedAt: prof.activated_at ?? null,
      createdAt: prof.created_at,
      updatedAt: prof.updated_at,
      isSelf,
      canManageLifecycle,
      isSampleRecord: isSampleDevRecord(prof.employee_code, prof.full_name),
    };
  });

  // Registration approvals summary (division-scoped)
  const registrationSummary: CorporationRegistrationSummary = {
    total: rawRequests.length,
    pendingApproval: 0,
    approved: 0,
    invited: 0,
    activated: 0,
    rejected: 0,
    cancelled: 0,
  };

  const pendingApprovalPreviews: DivisionPendingApprovalPreview[] = [];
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
        if (pendingApprovalPreviews.length < 8) {
          const reqRole = roleMap.get(reqRow.requested_role_id);
          const reqDepot = reqRow.depot_id ? depotMap.get(reqRow.depot_id) : undefined;
          pendingApprovalPreviews.push({
            id: reqRow.id,
            employeeName: reqRow.employee_name,
            employeeCode: reqRow.employee_code,
            designation: reqRow.designation ?? null,
            roleName: reqRole?.name ?? 'Staff Role',
            divisionName,
            depotName: reqDepot?.name ?? null,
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

  // Live Operations Monitor — strictly honest GPS states (no fake coordinates!)
  // Currently the database schema has no live GPS telemetry table/columns,
  // so every active/delayed trip is explicitly reported as `unavailable` until real GPS is integrated.
  const activeOperationalTrips = trips.filter((t) =>
    ['boarding', 'departed', 'in_transit', 'delayed'].includes(t.trip_status)
  );

  const liveTripMonitors: DivisionLiveTripMonitorView[] = activeOperationalTrips.map((trip) => ({
    trip,
    bus: trip.bus_id ? (busViewMap.get(trip.bus_id) ?? null) : null,
    gpsState: 'unavailable',
    gpsLatitude: null,
    gpsLongitude: null,
    gpsLastPingAt: null,
    gpsReason: trip.bus_id
      ? 'GPS hardware telemetry feed is not connected for this vehicle.'
      : 'No bus assigned to this trip; GPS telemetry unavailable.',
  }));

  const auditLogs: CorporationAuditLogView[] = rawAuditLogs.map((log) => {
    const actor = log.user_id ? profileMap.get(log.user_id) : undefined;
    const depot = log.depot_id ? depotMap.get(log.depot_id) : undefined;
    return {
      ...log,
      actorLabel: actor
        ? `${actor.full_name} (${actor.employee_code})`
        : log.user_id === profile.id
          ? `${profile.fullName ?? 'Division Officer'} (${profile.employeeCode ?? 'You'})`
          : log.user_id
            ? `User ${log.user_id.slice(0, 8)}`
            : 'System Trigger',
      divisionName,
      depotName: depot?.name ?? null,
    };
  });

  // Derive division officer permissions from active database state & permission tables
  const divisionIsActive = division?.status === 'active';
  const myRoleId = profile.roleId;
  const permissions: DivisionPermissions = {
    canManageDepots: Boolean(profile.isActive && divisionIsActive),
    canManageBuses: Boolean(profile.isActive && divisionIsActive && depots.length > 0),
    canManageRoutes: Boolean(profile.isActive && divisionIsActive && depots.length > 0),
    canManageTrips: Boolean(profile.isActive && divisionIsActive && depots.length > 0),
    canApproveRequests: Boolean(
      myRoleId &&
        approvalPermissions.some((p) => p.approver_role_id === myRoleId && p.allowed)
    ),
    canCreateEmployeeRequests: Boolean(
      myRoleId &&
        creationPermissions.some((p) => p.creator_role_id === myRoleId && p.allowed)
    ),
  };

  const metrics: DivisionOverviewMetrics = {
    totalDepots: depots.length,
    totalRegisteredBuses: buses.length,
    activeBuses: buses.filter((b) => b.operational_status === 'active').length,
    maintenanceBuses: buses.filter((b) => b.operational_status === 'maintenance').length,
    totalEmployees: employees.length,
    activeEmployees: employees.filter((e) => e.status === 'active').length,
    todayScheduledTrips: todayTrips.length,
    activeTrips: trips.filter((t) => ACTIVE_TRIP_STATUSES.includes(t.trip_status)).length,
    delayedTrips: trips.filter((t) => t.trip_status === 'delayed').length,
    pendingEmployeeApprovals: registrationSummary.pendingApproval,
    pendingAssignedToOfficer,
  };

  let sampleRecordsCount = 0;
  let officialRecordsCount = 0;
  for (const dep of depots) {
    if (isSampleDevRecord(dep.code, dep.name)) sampleRecordsCount += 1;
    else officialRecordsCount += 1;
  }
  for (const b of buses) {
    if (b.isSampleRecord) sampleRecordsCount += 1;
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
    roles,
    depots,
    busTypes,
    buses,
    busStands,
    employees,
    routes,
    trips,
    liveTripMonitors,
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
// Strictly Division-Scoped Authorized Operations (Enforced by RLS + Client Guard)
// -----------------------------------------------------------------------------

export async function createDivisionDepot(
  divisionId: string,
  input: DivisionDepotInput
): Promise<void> {
  if (!divisionId) {
    throw new SupabaseServiceError(
      'Authorized division context is required to create a depot.',
      'UNAUTHORIZED_DIVISION_SCOPE'
    );
  }
  const client = getSupabaseClient();
  const { error } = await client.from('depots').insert({
    division_id: divisionId,
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    city: input.city.trim(),
    district: input.district.trim() || null,
    state: input.state.trim() || 'Maharashtra',
    status: input.status,
  });
  if (error) throwDivisionDbError('Creating depot in division', error);
}

export async function updateDivisionDepot(
  divisionId: string,
  depotId: string,
  input: DivisionDepotInput
): Promise<void> {
  if (!divisionId) {
    throw new SupabaseServiceError(
      'Authorized division context is required to update a depot.',
      'UNAUTHORIZED_DIVISION_SCOPE'
    );
  }
  const client = getSupabaseClient();
  const { error } = await client
    .from('depots')
    .update({
      division_id: divisionId,
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
      city: input.city.trim(),
      district: input.district.trim() || null,
      state: input.state.trim() || 'Maharashtra',
      status: input.status,
    })
    .eq('id', depotId)
    .eq('division_id', divisionId);
  if (error) throwDivisionDbError('Updating depot', error);
}

export async function setDivisionDepotStatus(
  divisionId: string,
  depotId: string,
  status: OrganizationStatus
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('depots')
    .update({ status })
    .eq('id', depotId)
    .eq('division_id', divisionId);
  if (error) throwDivisionDbError('Updating depot status', error);
}

export async function createDivisionBus(
  allowedDepotIds: ReadonlySet<string>,
  input: BusInput
): Promise<void> {
  assertDepotInDivision(input.depot_id, allowedDepotIds, 'register bus');
  const client = getSupabaseClient();
  const { error } = await client.from('buses').insert({
    registration_number: input.registration_number.trim().toUpperCase(),
    bus_type_id: input.bus_type_id,
    capacity: Number(input.capacity),
    depot_id: input.depot_id,
    operational_status: input.operational_status,
  });
  if (error) throwDivisionDbError('Registering division bus', error);
}

export async function updateDivisionBus(
  allowedDepotIds: ReadonlySet<string>,
  busId: string,
  input: BusInput
): Promise<void> {
  assertDepotInDivision(input.depot_id, allowedDepotIds, 'update bus');
  const client = getSupabaseClient();
  const { error } = await client
    .from('buses')
    .update({
      registration_number: input.registration_number.trim().toUpperCase(),
      bus_type_id: input.bus_type_id,
      capacity: Number(input.capacity),
      depot_id: input.depot_id,
      operational_status: input.operational_status,
    })
    .eq('id', busId);
  if (error) throwDivisionDbError('Updating bus record', error);
}

export async function setDivisionBusOperationalStatus(
  allowedDepotIds: ReadonlySet<string>,
  busId: string,
  depotId: string,
  operational_status: BusOperationalStatus
): Promise<void> {
  assertDepotInDivision(depotId, allowedDepotIds, 'update bus status');
  const client = getSupabaseClient();
  const { error } = await client
    .from('buses')
    .update({ operational_status })
    .eq('id', busId)
    .eq('depot_id', depotId);
  if (error) throwDivisionDbError('Updating bus operational status', error);
}

export async function createDivisionTrip(
  allowedDepotIds: ReadonlySet<string>,
  input: TripInput
): Promise<void> {
  assertDepotInDivision(input.depot_id, allowedDepotIds, 'schedule trip');
  const client = getSupabaseClient();
  const { error } = await client.from('trips').insert({
    trip_code: input.trip_code.trim().toUpperCase(),
    route_id: input.route_id,
    depot_id: input.depot_id,
    journey_date: input.journey_date,
    bus_id: input.bus_id || null,
    driver_id: input.driver_id || null,
    conductor_id: input.conductor_id || null,
    scheduled_departure: input.scheduled_departure,
    scheduled_arrival: input.scheduled_arrival,
    trip_status: input.trip_status,
    notes: input.notes.trim() || null,
  });
  if (error) throwDivisionDbError('Scheduling division trip', error);
}

export async function updateDivisionTrip(
  allowedDepotIds: ReadonlySet<string>,
  tripId: string,
  depotId: string,
  input: TripUpdateInput
): Promise<void> {
  assertDepotInDivision(depotId, allowedDepotIds, 'update trip');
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
  if (error) throwDivisionDbError('Updating division trip', error);
}

export async function updateDivisionTripStatus(
  allowedDepotIds: ReadonlySet<string>,
  tripId: string,
  depotId: string,
  trip_status: TripStatus
): Promise<void> {
  assertDepotInDivision(depotId, allowedDepotIds, 'update trip status');
  const client = getSupabaseClient();
  const { error } = await client
    .from('trips')
    .update({ trip_status })
    .eq('id', tripId)
    .eq('depot_id', depotId);
  if (error) throwDivisionDbError('Updating trip status', error);
}
