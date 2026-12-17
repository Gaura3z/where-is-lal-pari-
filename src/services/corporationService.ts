import { getSupabaseClient, SupabaseServiceError } from './supabaseClient';
import { executeEmployeeLifecycleAction } from './staffOnboardingService';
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
  ProfileStatus,
  RoleRecord,
  RouteRecord,
  RouteStopRecord,
  TripRecord,
  TripStatus,
} from '../types/database';
import {
  BusInput,
  BusStandInput,
  BusTypeInput,
  CorporationAuditLogView,
  CorporationBusView,
  CorporationEmployeeView,
  CorporationOverviewMetrics,
  CorporationPendingApprovalPreview,
  CorporationRegistrationSummary,
  CorporationRouteStopView,
  CorporationRouteView,
  CorporationSnapshot,
  CorporationTripView,
  DepotInput,
  DivisionInput,
  RouteInput,
  TripInput,
  TripUpdateInput,
} from '../types/corporation';

export function getLocalTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Clearly identifies Phase 2B sample/development seed records so the dashboard
 * distinguishes development test data from verified official MSRTC records.
 */
export function isSampleDevRecord(...values: Array<string | null | undefined>): boolean {
  return values.some((raw) => {
    if (!raw) return false;
    const val = raw.trim().toUpperCase();
    return (
      val.startsWith('DEV-') ||
      val.startsWith('DEV_') ||
      val.startsWith('MH-00-DEV-') ||
      val.includes('(DEV ONLY)') ||
      val.includes('(DEV)') ||
      val.startsWith('SAMPLE ') ||
      val.startsWith('VERIFY-')
    );
  });
}

function throwQueryError(context: string, error: { message?: string; code?: string }): never {
  throw new SupabaseServiceError(
    error.message
      ? `${context}: ${error.message}`
      : `${context} failed due to a database or permission error.`,
    error.code ?? 'CORPORATION_DB_ERROR',
    error
  );
}

/**
 * Fetches the full corporation-level operational snapshot strictly through
 * the authenticated Supabase client under PostgreSQL Row Level Security.
 * Never fabricates fallback statistics when tables are empty.
 */
export async function fetchCorporationSnapshot(): Promise<CorporationSnapshot> {
  const client = getSupabaseClient();
  const todayIsoDate = getLocalTodayIsoDate();
  const warnings: string[] = [];

  const [
    rolesRes,
    divisionsRes,
    depotsRes,
    busTypesRes,
    busesRes,
    busStandsRes,
    profilesRes,
    routesRes,
    routeStopsRes,
    tripsRes,
    auditLogsRes,
    accountRequestsRes,
  ] = await Promise.all([
    client.from('roles').select('*').order('code', { ascending: true }),
    client.from('divisions').select('*').order('name', { ascending: true }),
    client.from('depots').select('*').order('name', { ascending: true }),
    client.from('bus_types').select('*').order('name', { ascending: true }),
    client.from('buses').select('*').order('registration_number', { ascending: true }),
    client.from('bus_stands').select('*').order('name', { ascending: true }),
    client.from('profiles').select('*').order('full_name', { ascending: true }),
    client.from('routes').select('*').order('route_code', { ascending: true }),
    client.from('route_stops').select('*').order('stop_sequence', { ascending: true }),
    client
      .from('trips')
      .select('*')
      .order('journey_date', { ascending: false })
      .order('scheduled_departure', { ascending: true })
      .limit(500),
    client
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200),
    client
      .from('employee_account_requests')
      .select(
        'id, employee_name, employee_code, designation, requested_role_id, division_id, depot_id, approval_status, no_approver_escalated, created_at'
      )
      .order('created_at', { ascending: false })
      .limit(500),
  ]);

  if (divisionsRes.error) throwQueryError('Loading divisions', divisionsRes.error);
  if (depotsRes.error) throwQueryError('Loading depots', depotsRes.error);
  if (busesRes.error) throwQueryError('Loading bus fleet', busesRes.error);
  if (profilesRes.error) throwQueryError('Loading employees', profilesRes.error);
  if (tripsRes.error) throwQueryError('Loading trips', tripsRes.error);

  if (rolesRes.error) warnings.push(`Roles lookup warning: ${rolesRes.error.message}`);
  if (busTypesRes.error) warnings.push(`Bus types lookup warning: ${busTypesRes.error.message}`);
  if (busStandsRes.error) warnings.push(`Bus stands lookup warning: ${busStandsRes.error.message}`);
  if (routesRes.error) warnings.push(`Routes lookup warning: ${routesRes.error.message}`);
  if (routeStopsRes.error)
    warnings.push(`Route stops lookup warning: ${routeStopsRes.error.message}`);
  if (auditLogsRes.error)
    warnings.push(`Audit logs lookup warning: ${auditLogsRes.error.message}`);
  if (accountRequestsRes.error)
    warnings.push(`Registration approvals lookup warning: ${accountRequestsRes.error.message}`);

  const roles = (rolesRes.data ?? []) as RoleRecord[];
  const divisions = (divisionsRes.data ?? []) as DivisionRecord[];
  const depots = (depotsRes.data ?? []) as DepotRecord[];
  const busTypes = (busTypesRes.data ?? []) as BusTypeRecord[];
  const rawBuses = (busesRes.data ?? []) as BusRecord[];
  const busStands = (busStandsRes.data ?? []) as BusStandRecord[];
  const rawProfiles = (profilesRes.data ?? []) as ProfileRecord[];
  const rawRoutes = (routesRes.data ?? []) as RouteRecord[];
  const rawRouteStops = (routeStopsRes.data ?? []) as RouteStopRecord[];
  const rawTrips = (tripsRes.data ?? []) as TripRecord[];
  const rawAuditLogs = (auditLogsRes.data ?? []) as AuditLogRecord[];
  const rawAccountRequests = (accountRequestsRes.data ?? []) as Array<
    Pick<
      EmployeeAccountRequestRecord,
      | 'id'
      | 'employee_name'
      | 'employee_code'
      | 'designation'
      | 'requested_role_id'
      | 'division_id'
      | 'depot_id'
      | 'approval_status'
      | 'no_approver_escalated'
      | 'created_at'
    >
  >;

  const roleMap = new Map(roles.map((r) => [r.id, r]));
  const divisionMap = new Map(divisions.map((d) => [d.id, d]));
  const depotMap = new Map(depots.map((d) => [d.id, d]));
  const busTypeMap = new Map(busTypes.map((t) => [t.id, t]));
  const standMap = new Map(busStands.map((s) => [s.id, s]));
  const profileMap = new Map(rawProfiles.map((p) => [p.id, p]));
  const busMap = new Map(rawBuses.map((b) => [b.id, b]));

  const buses: CorporationBusView[] = rawBuses.map((bus) => {
    const busType = busTypeMap.get(bus.bus_type_id);
    const depot = depotMap.get(bus.depot_id);
    const division = depot ? divisionMap.get(depot.division_id) : undefined;
    return {
      ...bus,
      busTypeName: busType?.name ?? 'Unknown Bus Type',
      busTypeCode: busType?.code ?? 'UNKNOWN',
      depotName: depot?.name ?? 'Unassigned Depot',
      depotCode: depot?.code ?? '—',
      divisionId: depot?.division_id ?? '',
      divisionName: division?.name ?? 'Unknown Division',
      isSampleRecord: isSampleDevRecord(bus.registration_number, depot?.code, busType?.code),
    };
  });

  const employees: CorporationEmployeeView[] = rawProfiles.map((prof) => {
    const role = roleMap.get(prof.role_id);
    const division = prof.division_id ? divisionMap.get(prof.division_id) : undefined;
    const depot = prof.depot_id ? depotMap.get(prof.depot_id) : undefined;
    return {
      id: prof.id,
      fullName: prof.full_name,
      employeeCode: prof.employee_code,
      phone: prof.phone,
      designation: prof.designation ?? null,
      roleId: prof.role_id,
      roleCode: role?.code ?? 'unknown',
      roleName: role?.name ?? 'Unassigned Role',
      roleScope: role?.scope_level ?? 'unknown',
      divisionId: prof.division_id,
      divisionName: division?.name ?? null,
      depotId: prof.depot_id,
      depotName: depot?.name ?? null,
      status: prof.status,
      createdAt: prof.created_at,
      updatedAt: prof.updated_at,
      isSampleRecord: isSampleDevRecord(prof.employee_code, prof.full_name),
    };
  });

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

  const routes: CorporationRouteView[] = rawRoutes.map((route) => {
    const sourceStand = standMap.get(route.source_stand_id);
    const destinationStand = standMap.get(route.destination_stand_id);
    const depot = depotMap.get(route.depot_id);
    const division = depot ? divisionMap.get(depot.division_id) : undefined;
    return {
      ...route,
      sourceStandName: sourceStand?.name ?? 'Unknown Origin',
      sourceStandCity: sourceStand?.city ?? '—',
      destinationStandName: destinationStand?.name ?? 'Unknown Destination',
      destinationStandCity: destinationStand?.city ?? '—',
      depotName: depot?.name ?? 'Unknown Depot',
      divisionId: depot?.division_id ?? '',
      divisionName: division?.name ?? 'Unknown Division',
      stops: stopsByRouteId.get(route.id) ?? [],
      isSampleRecord: isSampleDevRecord(route.route_code, route.route_name),
    };
  });

  const routeViewMap = new Map(routes.map((r) => [r.id, r]));

  const trips: CorporationTripView[] = rawTrips.map((trip) => {
    const route = routeViewMap.get(trip.route_id);
    const bus = trip.bus_id ? busMap.get(trip.bus_id) : undefined;
    const depot = depotMap.get(trip.depot_id);
    const division = depot ? divisionMap.get(depot.division_id) : undefined;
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
      divisionId: depot?.division_id ?? '',
      divisionName: division?.name ?? 'Unknown Division',
      driverName: driver?.full_name ?? null,
      conductorName: conductor?.full_name ?? null,
      isSampleRecord: isSampleDevRecord(trip.trip_code, route?.route_code, bus?.registration_number),
    };
  });

  const auditLogs: CorporationAuditLogView[] = rawAuditLogs.map((log) => {
    const actor = log.user_id ? profileMap.get(log.user_id) : undefined;
    const division = log.division_id ? divisionMap.get(log.division_id) : undefined;
    const depot = log.depot_id ? depotMap.get(log.depot_id) : undefined;
    return {
      ...log,
      actorLabel: actor
        ? `${actor.full_name} (${actor.employee_code})`
        : log.user_id
          ? `User ${log.user_id.slice(0, 8)}`
          : 'System Trigger',
      divisionName: division?.name ?? null,
      depotName: depot?.name ?? null,
    };
  });

  const todayTrips = trips.filter((t) => t.journey_date === todayIsoDate);

  const registrationSummary: CorporationRegistrationSummary = {
    total: rawAccountRequests.length,
    pendingApproval: 0,
    approved: 0,
    invited: 0,
    activated: 0,
    rejected: 0,
    cancelled: 0,
  };

  const pendingApprovalPreviews: CorporationPendingApprovalPreview[] = [];

  for (const reqRow of rawAccountRequests) {
    switch (reqRow.approval_status) {
      case 'pending_approval':
        registrationSummary.pendingApproval += 1;
        if (pendingApprovalPreviews.length < 6) {
          const reqRole = roleMap.get(reqRow.requested_role_id);
          const reqDiv = reqRow.division_id ? divisionMap.get(reqRow.division_id) : undefined;
          const reqDepot = reqRow.depot_id ? depotMap.get(reqRow.depot_id) : undefined;
          pendingApprovalPreviews.push({
            id: reqRow.id,
            employeeName: reqRow.employee_name,
            employeeCode: reqRow.employee_code,
            designation: reqRow.designation ?? null,
            roleName: reqRole?.name ?? 'Staff Role',
            divisionName: reqDiv?.name ?? null,
            depotName: reqDepot?.name ?? null,
            escalated: Boolean(reqRow.no_approver_escalated),
            createdAt: reqRow.created_at,
          });
        }
        break;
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

  const metrics: CorporationOverviewMetrics = {
    totalDivisions: divisions.length,
    totalDepots: depots.length,
    totalRegisteredBuses: buses.length,
    activeBuses: buses.filter((b) => b.operational_status === 'active').length,
    maintenanceBuses: buses.filter((b) => b.operational_status === 'maintenance').length,
    totalEmployees: employees.length,
    todayScheduledTrips: todayTrips.length,
    runningTrips: trips.filter((t) =>
      ['boarding', 'departed', 'in_transit'].includes(t.trip_status)
    ).length,
    delayedTrips: trips.filter((t) => t.trip_status === 'delayed').length,
    completedTrips: trips.filter((t) => t.trip_status === 'completed').length,
    pendingEmployeeApprovals: registrationSummary.pendingApproval,
  };

  let sampleRecordsCount = 0;
  let officialRecordsCount = 0;

  for (const d of divisions) {
    if (isSampleDevRecord(d.code, d.name)) sampleRecordsCount += 1;
    else officialRecordsCount += 1;
  }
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
    roles,
    divisions,
    depots,
    busTypes,
    buses,
    busStands,
    employees,
    routes,
    trips,
    auditLogs,
    pendingApprovalPreviews,
    registrationSummary,
    metrics,
    dataOrigin: {
      sampleRecordsCount,
      officialRecordsCount,
      hasAnySampleRecords: sampleRecordsCount > 0,
    },
    warnings,
  };
}

// -----------------------------------------------------------------------------
// Division Authorized Operations (RLS: corporation only)
// -----------------------------------------------------------------------------
export async function createDivision(input: DivisionInput): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.from('divisions').insert({
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    region: input.region.trim() || null,
    status: input.status,
  });
  if (error) throwQueryError('Creating division', error);
}

export async function updateDivision(id: string, input: DivisionInput): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('divisions')
    .update({
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
      region: input.region.trim() || null,
      status: input.status,
    })
    .eq('id', id);
  if (error) throwQueryError('Updating division', error);
}

export async function setDivisionStatus(
  id: string,
  status: OrganizationStatus
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.from('divisions').update({ status }).eq('id', id);
  if (error) throwQueryError('Updating division status', error);
}

// -----------------------------------------------------------------------------
// Depot Authorized Operations (RLS: corporation / division)
// -----------------------------------------------------------------------------
export async function createDepot(input: DepotInput): Promise<void> {
  if (!input.division_id) {
    throw new SupabaseServiceError(
      'Select a valid parent division before creating a depot.',
      'VALIDATION_ERROR'
    );
  }
  const client = getSupabaseClient();
  const { error } = await client.from('depots').insert({
    division_id: input.division_id,
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    city: input.city.trim(),
    district: input.district.trim() || null,
    state: input.state.trim() || 'Maharashtra',
    status: input.status,
  });
  if (error) throwQueryError('Creating depot', error);
}

export async function updateDepot(id: string, input: DepotInput): Promise<void> {
  if (!input.division_id) {
    throw new SupabaseServiceError(
      'A depot must be assigned to a valid division.',
      'VALIDATION_ERROR'
    );
  }
  const client = getSupabaseClient();
  const { error } = await client
    .from('depots')
    .update({
      division_id: input.division_id,
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
      city: input.city.trim(),
      district: input.district.trim() || null,
      state: input.state.trim() || 'Maharashtra',
      status: input.status,
    })
    .eq('id', id);
  if (error) throwQueryError('Updating depot', error);
}

export async function setDepotStatus(
  id: string,
  status: OrganizationStatus
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.from('depots').update({ status }).eq('id', id);
  if (error) throwQueryError('Updating depot status', error);
}

// -----------------------------------------------------------------------------
// Bus Fleet & Configurable Bus Types Operations
// -----------------------------------------------------------------------------
export async function createBus(input: BusInput): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.from('buses').insert({
    registration_number: input.registration_number.trim().toUpperCase(),
    bus_type_id: input.bus_type_id,
    capacity: Number(input.capacity),
    depot_id: input.depot_id,
    operational_status: input.operational_status,
  });
  if (error) throwQueryError('Registering bus', error);
}

export async function updateBus(id: string, input: BusInput): Promise<void> {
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
    .eq('id', id);
  if (error) throwQueryError('Updating bus record', error);
}

export async function setBusOperationalStatus(
  id: string,
  operational_status: BusOperationalStatus
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('buses')
    .update({ operational_status })
    .eq('id', id);
  if (error) throwQueryError('Updating bus status', error);
}

export async function createBusType(input: BusTypeInput): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.from('bus_types').insert({
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    description: input.description.trim() || null,
    default_capacity: Number(input.default_capacity),
    is_active: input.is_active,
  });
  if (error) throwQueryError('Creating bus type', error);
}

// -----------------------------------------------------------------------------
// Employee Authorized Status Operations (Server-Verified Edge Function Lifecycle)
// -----------------------------------------------------------------------------
export async function updateEmployeeAccountStatus(
  employeeId: string,
  nextStatus: ProfileStatus,
  currentUserId: string
): Promise<void> {
  if (employeeId === currentUserId) {
    throw new SupabaseServiceError(
      'You cannot modify your own account status, role, or organizational assignment.',
      'SELF_MODIFICATION_BLOCKED'
    );
  }
  if (nextStatus === 'suspended') {
    await executeEmployeeLifecycleAction('suspend_employee', employeeId);
    return;
  }
  if (nextStatus === 'active') {
    await executeEmployeeLifecycleAction('reactivate_employee', employeeId);
    return;
  }
  throw new SupabaseServiceError(
    'Direct client status transitions to invited or inactive are disabled. Use the authorized account request and lifecycle workflow.',
    'INVALID_LIFECYCLE_TRANSITION'
  );
}

// -----------------------------------------------------------------------------
// Bus Stands & Routes Management
// -----------------------------------------------------------------------------
export async function createBusStand(input: BusStandInput): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.from('bus_stands').insert({
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    city: input.city.trim(),
    district: input.district.trim() || null,
    state: input.state.trim() || 'Maharashtra',
    depot_id: input.depot_id || null,
    status: input.status,
  });
  if (error) throwQueryError('Creating bus stand', error);
}

export async function updateBusStand(id: string, input: BusStandInput): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('bus_stands')
    .update({
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
      city: input.city.trim(),
      district: input.district.trim() || null,
      state: input.state.trim() || 'Maharashtra',
      depot_id: input.depot_id || null,
      status: input.status,
    })
    .eq('id', id);
  if (error) throwQueryError('Updating bus stand', error);
}

export async function setBusStandStatus(
  id: string,
  status: OrganizationStatus
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.from('bus_stands').update({ status }).eq('id', id);
  if (error) throwQueryError('Updating bus stand status', error);
}

export async function createRouteWithStops(input: RouteInput): Promise<void> {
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
      depot_id: input.depot_id,
      distance_km: input.distance_km,
      estimated_duration_minutes: input.estimated_duration_minutes,
      status: input.status,
    })
    .select('id')
    .single<{ id: string }>();

  if (routeError || !insertedRoute) {
    throwQueryError('Creating route', routeError ?? { message: 'No route ID returned' });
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
    if (stopsError) throwQueryError('Saving route stops', stopsError);
  }
}

export async function updateRouteWithStops(id: string, input: RouteInput): Promise<void> {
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
      depot_id: input.depot_id,
      distance_km: input.distance_km,
      estimated_duration_minutes: input.estimated_duration_minutes,
      status: input.status,
    })
    .eq('id', id);

  if (routeError) throwQueryError('Updating route', routeError);

  const { error: deleteStopsError } = await client
    .from('route_stops')
    .delete()
    .eq('route_id', id);
  if (deleteStopsError) throwQueryError('Updating route stops', deleteStopsError);

  if (input.stops.length > 0) {
    const stopRows = input.stops.map((stop, idx) => ({
      route_id: id,
      bus_stand_id: stop.bus_stand_id,
      stop_sequence: idx + 1,
      distance_from_origin_km: stop.distance_from_origin_km,
      scheduled_offset_minutes: stop.scheduled_offset_minutes,
    }));
    const { error: insertStopsError } = await client.from('route_stops').insert(stopRows);
    if (insertStopsError) throwQueryError('Inserting updated route stops', insertStopsError);
  }
}

// -----------------------------------------------------------------------------
// Date-Specific Trips Operations
// -----------------------------------------------------------------------------
export async function createScheduledTrip(input: TripInput): Promise<void> {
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
  if (error) throwQueryError('Scheduling trip', error);
}

export async function updateTripStatus(id: string, trip_status: TripStatus): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.from('trips').update({ trip_status }).eq('id', id);
  if (error) throwQueryError('Updating trip status', error);
}

export async function updateScheduledTrip(id: string, input: TripUpdateInput): Promise<void> {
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
    .eq('id', id);
  if (error) throwQueryError('Updating scheduled trip', error);
}

// -----------------------------------------------------------------------------
// State-Wide 31 MSRTC Divisions & 260 Depots Synchronization
// -----------------------------------------------------------------------------
export interface Msrtc31SyncResult {
  divisionsAdded: number;
  depotsAdded: number;
  totalDivisions: number;
  totalDepots: number;
  catalogDivisions: number;
  catalogDepots: number;
  message: string;
}

export async function syncAll31MsrtcDivisionsAndDepots(): Promise<Msrtc31SyncResult> {
  const client = getSupabaseClient();
  const {
    data: { session },
    error: sessionErr,
  } = await client.auth.getSession();

  if (sessionErr || !session?.access_token) {
    throw new SupabaseServiceError(
      'Active Corporation Administrator session is required to synchronize MSRTC divisions and depots.',
      'AUTH_REQUIRED'
    );
  }

  const response = await fetch('/api/staff/sync-msrtc-divisions-depots', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
  });

  const payload = (await response.json().catch(() => ({}))) as Partial<Msrtc31SyncResult> & {
    error?: string;
  };

  if (!response.ok) {
    throw new SupabaseServiceError(
      payload.error ?? 'Unable to synchronize the 31 MSRTC divisions and depots catalog.',
      `HTTP_${response.status}`
    );
  }

  return {
    divisionsAdded: payload.divisionsAdded ?? 0,
    depotsAdded: payload.depotsAdded ?? 0,
    totalDivisions: payload.totalDivisions ?? 31,
    totalDepots: payload.totalDepots ?? 260,
    catalogDivisions: payload.catalogDivisions ?? 31,
    catalogDepots: payload.catalogDepots ?? 260,
    message:
      payload.message ??
      'Synchronized all 31 official MSRTC divisions and their depots into Supabase.',
  };
}

