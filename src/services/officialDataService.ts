import { StaffProfile } from '../types/auth';
import { DatabaseStaffRole } from '../types/staff';
import {
  OfficialApiServerStatus,
  OfficialDatasetKind,
  OfficialDataSourceRecord,
  OfficialDataWorkspaceSnapshot,
  OfficialImportBatchRecord,
  OfficialImportBatchType,
  OfficialValidationIssue,
  ParsedBusImportRow,
  ParsedBusStandImportRow,
  ParsedDailyTripImportRow,
  ParsedDepotImportRow,
  ParsedOfficialImportRow,
  ParsedRouteImportRow,
  ParsedTimetableImportRow,
  ServiceTimetableRecord,
  ServiceTimetableView,
} from '../types/officialData';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  SupabaseServiceError,
} from './supabaseClient';

function isMissingPhase9TableError(
  error: { code?: string; message?: string } | null
): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  const msg = (error.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('official_data_sources') && msg.includes('does not exist')) ||
    (msg.includes('official_data_import_batches') && msg.includes('does not exist')) ||
    (msg.includes('service_timetables') && msg.includes('does not exist'))
  );
}

function buildIsoTimestampFromDateAndTime(
  isoDate: string,
  sqlTime: string,
  dayOffset: number = 0
): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const [hh, mm, ss = 0] = sqlTime.split(':').map(Number);
  const baseDate = new Date(Date.UTC(year, month - 1, day + dayOffset, hh, mm, ss));
  // Interpret MSRTC schedule times as IST (+05:30) and convert to UTC ISO
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  return new Date(baseDate.getTime() - istOffsetMs).toISOString();
}

async function getAccessToken(): Promise<string | null> {
  if (!isSupabaseConfigured) return null;
  const client = getSupabaseClient();
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function fetchOfficialApiServerStatus(): Promise<OfficialApiServerStatus | null> {
  const token = await getAccessToken();
  if (!token) return null;
  try {
    const res = await fetch('/api/official-data/api-status', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as OfficialApiServerStatus;
  } catch {
    return null;
  }
}

export async function triggerOfficialApiSync(): Promise<{
  ok: boolean;
  message: string;
}> {
  const token = await getAccessToken();
  if (!token) {
    throw new SupabaseServiceError(
      'Active staff authentication session is required to run synchronization.'
    );
  }
  const res = await fetch('/api/official-data/sync', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    error?: string;
  };
  if (!res.ok) {
    return {
      ok: false,
      message: payload.error ?? 'Official API synchronization failed.',
    };
  }
  return {
    ok: true,
    message: payload.message ?? 'Synchronization completed.',
  };
}

export async function fetchOfficialDataWorkspaceSnapshot(
  profile: StaffProfile
): Promise<OfficialDataWorkspaceSnapshot> {
  if (!isSupabaseConfigured) {
    return {
      sources: [],
      importBatches: [],
      timetables: [],
      apiServerStatus: null,
      totals: {
        totalBuses: 0,
        totalRoutes: 0,
        totalBusStands: 0,
        totalTimetables: 0,
        totalFailedBatches: 0,
        lastSuccessfulSyncAt: null,
      },
      schemaPending: false,
    };
  }

  const client = getSupabaseClient();
  const isDepotScoped =
    profile.databaseRole === DatabaseStaffRole.DepotManager ||
    profile.databaseRole === DatabaseStaffRole.DepotOperations;
  const scopedDepotId = isDepotScoped ? profile.depotId : null;

  let timetablesQuery = client
    .from('service_timetables')
    .select('*')
    .order('scheduled_departure_time', { ascending: true });
  let batchesQuery = client
    .from('official_data_import_batches')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);
  let busesCountQuery = client
    .from('buses')
    .select('id', { count: 'exact', head: true });
  let routesCountQuery = client
    .from('routes')
    .select('id', { count: 'exact', head: true });
  let standsCountQuery = client
    .from('bus_stands')
    .select('id', { count: 'exact', head: true });

  if (scopedDepotId) {
    timetablesQuery = timetablesQuery.eq('depot_id', scopedDepotId);
    batchesQuery = batchesQuery.eq('depot_id', scopedDepotId);
    busesCountQuery = busesCountQuery.eq('depot_id', scopedDepotId);
    routesCountQuery = routesCountQuery.eq('depot_id', scopedDepotId);
  }

  const [
    sourcesRes,
    batchesRes,
    timetablesRes,
    busesCountRes,
    routesCountRes,
    standsCountRes,
    routesRes,
    depotsRes,
    busTypesRes,
    apiServerStatus,
  ] = await Promise.all([
    client.from('official_data_sources').select('*').order('source_name', { ascending: true }),
    batchesQuery,
    timetablesQuery,
    busesCountQuery,
    routesCountQuery,
    standsCountQuery,
    client.from('routes').select('id, route_code, route_name'),
    client.from('depots').select('id, code, name'),
    client.from('bus_types').select('id, name'),
    fetchOfficialApiServerStatus(),
  ]);

  if (
    isMissingPhase9TableError(sourcesRes.error) ||
    isMissingPhase9TableError(batchesRes.error) ||
    isMissingPhase9TableError(timetablesRes.error)
  ) {
    return {
      sources: [],
      importBatches: [],
      timetables: [],
      apiServerStatus,
      totals: {
        totalBuses: busesCountRes.count ?? 0,
        totalRoutes: routesCountRes.count ?? 0,
        totalBusStands: standsCountRes.count ?? 0,
        totalTimetables: 0,
        totalFailedBatches: 0,
        lastSuccessfulSyncAt: null,
      },
      schemaPending: true,
    };
  }

  if (sourcesRes.error) {
    throw new SupabaseServiceError(
      `Failed to load official data sources: ${sourcesRes.error.message}`,
      sourcesRes.error.code
    );
  }
  if (batchesRes.error) {
    throw new SupabaseServiceError(
      `Failed to load import batch history: ${batchesRes.error.message}`,
      batchesRes.error.code
    );
  }
  if (timetablesRes.error) {
    throw new SupabaseServiceError(
      `Failed to load service timetables: ${timetablesRes.error.message}`,
      timetablesRes.error.code
    );
  }

  const routeMap = new Map(
    ((routesRes.data ?? []) as Array<{ id: string; route_code: string; route_name: string }>).map(
      (r) => [r.id, r]
    )
  );
  const depotMap = new Map(
    ((depotsRes.data ?? []) as Array<{ id: string; code: string; name: string }>).map(
      (d) => [d.id, d]
    )
  );
  const busTypeMap = new Map(
    ((busTypesRes.data ?? []) as Array<{ id: string; name: string }>).map((bt) => [
      bt.id,
      bt.name,
    ])
  );

  const sources = (sourcesRes.data ?? []) as OfficialDataSourceRecord[];
  const importBatches = (batchesRes.data ?? []) as OfficialImportBatchRecord[];
  const rawTimetables = (timetablesRes.data ?? []) as ServiceTimetableRecord[];

  const timetables: ServiceTimetableView[] = rawTimetables.map((tt) => {
    const route = routeMap.get(tt.route_id);
    const depot = depotMap.get(tt.depot_id);
    return {
      ...tt,
      routeCode: route?.route_code ?? '—',
      routeName: route?.route_name ?? 'Unknown Route',
      depotCode: depot?.code ?? '—',
      depotName: depot?.name ?? 'Unknown Depot',
      busTypeName: tt.bus_type_id ? busTypeMap.get(tt.bus_type_id) ?? null : null,
    };
  });

  const lastSuccessfulSyncAt =
    sources
      .map((s) => s.last_successful_sync_at)
      .filter((ts): ts is string => Boolean(ts))
      .sort()
      .reverse()[0] ??
    importBatches.find((b) => b.status === 'completed')?.completed_at ??
    null;

  return {
    sources,
    importBatches,
    timetables,
    apiServerStatus,
    totals: {
      totalBuses: busesCountRes.count ?? 0,
      totalRoutes: routesCountRes.count ?? 0,
      totalBusStands: standsCountRes.count ?? 0,
      totalTimetables: timetables.length,
      totalFailedBatches: importBatches.filter(
        (b) => b.status === 'failed' || b.status === 'completed_with_errors'
      ).length,
      lastSuccessfulSyncAt,
    },
    schemaPending: false,
  };
}

export interface CommitOfficialImportParams {
  profile: StaffProfile;
  datasetKind: OfficialDatasetKind;
  batchType: OfficialImportBatchType;
  fileName: string;
  validRows: ParsedOfficialImportRow[];
  validationErrors: OfficialValidationIssue[];
  totalRowsInFile: number;
  allowOverwrite: boolean;
}

export interface CommitOfficialImportResult {
  batchId: string | null;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  errorCount: number;
  runtimeErrors: OfficialValidationIssue[];
  summary: string;
}

export async function commitOfficialDatasetImport(
  params: CommitOfficialImportParams
): Promise<CommitOfficialImportResult> {
  const client = getSupabaseClient();
  const isCorporation =
    params.profile.databaseRole === DatabaseStaffRole.Corporation;
  const isDepotOfficer =
    params.profile.databaseRole === DatabaseStaffRole.DepotManager ||
    params.profile.databaseRole === DatabaseStaffRole.DepotOperations;

  if (!isCorporation && !isDepotOfficer) {
    throw new SupabaseServiceError(
      'Your role does not have permission to import official MSRTC operational data.'
    );
  }

  if (isDepotOfficer && !params.profile.depotId) {
    throw new SupabaseServiceError(
      'Depot officer account must be linked to an official depot before importing data.'
    );
  }

  // Load lookup maps for resolving codes -> UUIDs cleanly under RLS
  const [
    divisionsRes,
    depotsRes,
    busTypesRes,
    standsRes,
    busesRes,
    routesRes,
    timetablesRes,
    tripsRes,
    fileSourceRes,
  ] = await Promise.all([
    client.from('divisions').select('id, code'),
    client.from('depots').select('id, code, division_id'),
    client.from('bus_types').select('id, code'),
    client.from('bus_stands').select('id, code, depot_id'),
    client.from('buses').select('id, registration_number, depot_id'),
    client.from('routes').select('id, route_code, depot_id'),
    client.from('service_timetables').select('id, timetable_code, depot_id'),
    client.from('trips').select('id, trip_code, depot_id'),
    client
      .from('official_data_sources')
      .select('id')
      .eq('source_code', 'msrtc_verified_file_import')
      .maybeSingle(),
  ]);

  const divisionByCode = new Map(
    ((divisionsRes.data ?? []) as Array<{ id: string; code: string }>).map((d) => [
      d.code.toUpperCase(),
      d.id,
    ])
  );
  const depotByCode = new Map(
    ((depotsRes.data ?? []) as Array<{ id: string; code: string; division_id: string }>).map(
      (d) => [d.code.toUpperCase(), d]
    )
  );
  const busTypeByCode = new Map(
    ((busTypesRes.data ?? []) as Array<{ id: string; code: string }>).map((bt) => [
      bt.code.toUpperCase(),
      bt.id,
    ])
  );
  const standByCode = new Map(
    ((standsRes.data ?? []) as Array<{ id: string; code: string; depot_id: string | null }>).map(
      (s) => [s.code.toUpperCase(), s]
    )
  );
  const busByReg = new Map(
    (
      (busesRes.data ?? []) as Array<{
        id: string;
        registration_number: string;
        depot_id: string;
      }>
    ).map((b) => [b.registration_number.toUpperCase(), b])
  );
  const routeByCode = new Map(
    ((routesRes.data ?? []) as Array<{ id: string; route_code: string; depot_id: string }>).map(
      (r) => [r.route_code.toUpperCase(), r]
    )
  );
  const timetableByCode = new Map(
    (
      (timetablesRes.data ?? []) as Array<{
        id: string;
        timetable_code: string;
        depot_id: string;
      }>
    ).map((t) => [t.timetable_code.toUpperCase(), t])
  );
  const tripByCode = new Map(
    ((tripsRes.data ?? []) as Array<{ id: string; trip_code: string; depot_id: string }>).map(
      (t) => [t.trip_code.toUpperCase(), t]
    )
  );

  const dataSourceId = fileSourceRes.data?.id ?? null;
  const startedAt = new Date().toISOString();
  const scopedDepotId = isDepotOfficer ? params.profile.depotId : null;

  // Create batch tracking row first so timetables can reference import_batch_id
  const { data: batchRow, error: batchInsertErr } = await client
    .from('official_data_import_batches')
    .insert({
      data_source_id: dataSourceId,
      batch_type: params.batchType,
      dataset_kind: params.datasetKind,
      file_name: params.fileName,
      depot_id: scopedDepotId,
      uploaded_by: params.profile.id,
      overwrite_confirmed: params.allowOverwrite,
      status: 'validated',
      total_rows: params.totalRowsInFile,
      started_at: startedAt,
    })
    .select('id')
    .single();

  if (batchInsertErr) {
    throw new SupabaseServiceError(
      `Unable to initialize import batch record: ${batchInsertErr.message}`,
      batchInsertErr.code
    );
  }

  const batchId = batchRow.id;
  let insertedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const runtimeErrors: OfficialValidationIssue[] = [...params.validationErrors];

  const enforceDepotAuth = (
    targetDepotId: string,
    rowNumber: number
  ): boolean => {
    if (isDepotOfficer && targetDepotId !== params.profile.depotId) {
      runtimeErrors.push({
        rowNumber,
        field: 'depot_code',
        code: 'DEPOT_SCOPE_VIOLATION',
        message:
          'Blocked: Depot users are strictly restricted to modifying records for their assigned depot.',
        severity: 'error',
      });
      return false;
    }
    return true;
  };

  const verifiedAt = new Date().toISOString();

  for (const rawRow of params.validRows) {
    try {
      if (params.datasetKind === 'depots') {
        if (!isCorporation) {
          runtimeErrors.push({
            rowNumber: rawRow.rowNumber,
            field: 'depot_code',
            code: 'CORPORATION_ONLY',
            message: 'Only Corporation administrators may import depots.',
            severity: 'error',
          });
          continue;
        }
        const row = rawRow as ParsedDepotImportRow;
        const divisionId = divisionByCode.get(row.division_code);
        if (!divisionId) {
          runtimeErrors.push({
            rowNumber: row.rowNumber,
            field: 'division_code',
            code: 'DIVISION_NOT_FOUND',
            message: `Division "${row.division_code}" not found.`,
            severity: 'error',
          });
          continue;
        }
        const existing = depotByCode.get(row.depot_code);
        if (existing) {
          if (!params.allowOverwrite) {
            skippedCount += 1;
            continue;
          }
          const { error } = await client
            .from('depots')
            .update({
              division_id: divisionId,
              name: row.depot_name,
              city: row.city,
              district: row.district,
              state: row.state,
              status: row.status,
            })
            .eq('id', existing.id);
          if (error) throw error;
          updatedCount += 1;
        } else {
          const { error } = await client.from('depots').insert({
            division_id: divisionId,
            code: row.depot_code,
            name: row.depot_name,
            city: row.city,
            district: row.district,
            state: row.state,
            status: row.status,
          });
          if (error) throw error;
          insertedCount += 1;
        }
      } else if (params.datasetKind === 'bus_stands') {
        const row = rawRow as ParsedBusStandImportRow;
        const depot = row.depot_code ? depotByCode.get(row.depot_code) : null;
        if (depot && !enforceDepotAuth(depot.id, row.rowNumber)) continue;
        const existing = standByCode.get(row.stand_code);
        if (existing) {
          if (!params.allowOverwrite) {
            skippedCount += 1;
            continue;
          }
          if (existing.depot_id && !enforceDepotAuth(existing.depot_id, row.rowNumber)) {
            continue;
          }
          const { error } = await client
            .from('bus_stands')
            .update({
              name: row.stand_name,
              city: row.city,
              district: row.district,
              state: row.state,
              depot_id: depot?.id ?? existing.depot_id,
              latitude: row.latitude,
              longitude: row.longitude,
              status: row.status,
              data_source_id: dataSourceId,
              last_verified_at: verifiedAt,
            })
            .eq('id', existing.id);
          if (error) throw error;
          updatedCount += 1;
        } else {
          const { error } = await client.from('bus_stands').insert({
            code: row.stand_code,
            name: row.stand_name,
            city: row.city,
            district: row.district,
            state: row.state,
            depot_id: depot?.id ?? scopedDepotId,
            latitude: row.latitude,
            longitude: row.longitude,
            status: row.status,
            data_source_id: dataSourceId,
            last_verified_at: verifiedAt,
          });
          if (error) throw error;
          insertedCount += 1;
        }
      } else if (params.datasetKind === 'buses') {
        const row = rawRow as ParsedBusImportRow;
        const depot = depotByCode.get(row.depot_code);
        const busTypeId = busTypeByCode.get(row.bus_type_code);
        if (!depot || !busTypeId) {
          runtimeErrors.push({
            rowNumber: row.rowNumber,
            field: !depot ? 'depot_code' : 'bus_type_code',
            code: 'REFERENCE_NOT_FOUND',
            message: `Missing reference for bus "${row.registration_number}".`,
            severity: 'error',
          });
          continue;
        }
        if (!enforceDepotAuth(depot.id, row.rowNumber)) continue;
        const existing = busByReg.get(row.registration_number);
        if (existing) {
          if (!params.allowOverwrite) {
            skippedCount += 1;
            continue;
          }
          if (!enforceDepotAuth(existing.depot_id, row.rowNumber)) continue;
          const { error } = await client
            .from('buses')
            .update({
              bus_type_id: busTypeId,
              capacity: row.capacity,
              depot_id: depot.id,
              operational_status: row.operational_status,
              data_source_id: dataSourceId,
              last_verified_at: verifiedAt,
            })
            .eq('id', existing.id);
          if (error) throw error;
          updatedCount += 1;
        } else {
          const { error } = await client.from('buses').insert({
            registration_number: row.registration_number,
            bus_type_id: busTypeId,
            capacity: row.capacity,
            depot_id: depot.id,
            operational_status: row.operational_status,
            data_source_id: dataSourceId,
            last_verified_at: verifiedAt,
          });
          if (error) throw error;
          insertedCount += 1;
        }
      } else if (params.datasetKind === 'routes') {
        const row = rawRow as ParsedRouteImportRow;
        const depot = depotByCode.get(row.depot_code);
        const sourceStand = standByCode.get(row.source_stand_code);
        const destStand = standByCode.get(row.destination_stand_code);
        if (!depot || !sourceStand || !destStand) {
          runtimeErrors.push({
            rowNumber: row.rowNumber,
            field: 'route_code',
            code: 'REFERENCE_NOT_FOUND',
            message: `Missing depot or bus stand reference for route "${row.route_code}".`,
            severity: 'error',
          });
          continue;
        }
        if (!enforceDepotAuth(depot.id, row.rowNumber)) continue;

        const existing = routeByCode.get(row.route_code);
        let routeId: string;
        if (existing) {
          if (!params.allowOverwrite) {
            skippedCount += 1;
            continue;
          }
          if (!enforceDepotAuth(existing.depot_id, row.rowNumber)) continue;
          const { error } = await client
            .from('routes')
            .update({
              route_name: row.route_name,
              source_stand_id: sourceStand.id,
              destination_stand_id: destStand.id,
              depot_id: depot.id,
              distance_km: row.distance_km,
              estimated_duration_minutes: row.estimated_duration_minutes,
              status: row.status,
              data_source_id: dataSourceId,
              last_verified_at: verifiedAt,
            })
            .eq('id', existing.id);
          if (error) throw error;
          routeId = existing.id;
          await client.from('route_stops').delete().eq('route_id', routeId);
          updatedCount += 1;
        } else {
          const { data: insertedRoute, error } = await client
            .from('routes')
            .insert({
              route_code: row.route_code,
              route_name: row.route_name,
              source_stand_id: sourceStand.id,
              destination_stand_id: destStand.id,
              depot_id: depot.id,
              distance_km: row.distance_km,
              estimated_duration_minutes: row.estimated_duration_minutes,
              status: row.status,
              data_source_id: dataSourceId,
              last_verified_at: verifiedAt,
            })
            .select('id')
            .single();
          if (error) throw error;
          routeId = insertedRoute.id;
          insertedCount += 1;
        }

        const stopsPayload = row.stops.map((s) => ({
          route_id: routeId,
          bus_stand_id: standByCode.get(s.stand_code)!.id,
          stop_sequence: s.stop_sequence,
          distance_from_origin_km: s.distance_from_origin_km,
          scheduled_offset_minutes: s.scheduled_offset_minutes,
        }));
        const { error: stopsErr } = await client
          .from('route_stops')
          .insert(stopsPayload);
        if (stopsErr) throw stopsErr;
      } else if (params.datasetKind === 'timetables') {
        const row = rawRow as ParsedTimetableImportRow;
        const depot = depotByCode.get(row.depot_code);
        const route = routeByCode.get(row.route_code);
        const busTypeId = row.bus_type_code
          ? busTypeByCode.get(row.bus_type_code) ?? null
          : null;
        if (!depot || !route) {
          runtimeErrors.push({
            rowNumber: row.rowNumber,
            field: !depot ? 'depot_code' : 'route_code',
            code: 'REFERENCE_NOT_FOUND',
            message: `Missing depot or route for timetable "${row.timetable_code}".`,
            severity: 'error',
          });
          continue;
        }
        if (!enforceDepotAuth(depot.id, row.rowNumber)) continue;

        const existing = timetableByCode.get(row.timetable_code);
        if (existing) {
          if (!params.allowOverwrite) {
            skippedCount += 1;
            continue;
          }
          if (!enforceDepotAuth(existing.depot_id, row.rowNumber)) continue;
          const { error } = await client
            .from('service_timetables')
            .update({
              service_name: row.service_name,
              route_id: route.id,
              depot_id: depot.id,
              bus_type_id: busTypeId,
              scheduled_departure_time: row.scheduled_departure_time,
              scheduled_arrival_time: row.scheduled_arrival_time,
              arrival_day_offset: row.arrival_day_offset,
              operating_days: row.operating_days,
              service_status: row.service_status,
              effective_from: row.effective_from,
              effective_to: row.effective_to,
              data_source_id: dataSourceId,
              import_batch_id: batchId,
              is_verified: true,
              notes: row.notes,
            })
            .eq('id', existing.id);
          if (error) throw error;
          updatedCount += 1;
        } else {
          const { error } = await client.from('service_timetables').insert({
            timetable_code: row.timetable_code,
            service_name: row.service_name,
            route_id: route.id,
            depot_id: depot.id,
            bus_type_id: busTypeId,
            scheduled_departure_time: row.scheduled_departure_time,
            scheduled_arrival_time: row.scheduled_arrival_time,
            arrival_day_offset: row.arrival_day_offset,
            operating_days: row.operating_days,
            service_status: row.service_status,
            effective_from: row.effective_from,
            effective_to: row.effective_to,
            data_source_id: dataSourceId,
            import_batch_id: batchId,
            is_verified: true,
            notes: row.notes,
            created_by: params.profile.id,
          });
          if (error) throw error;
          insertedCount += 1;
        }
      } else if (params.datasetKind === 'daily_trips') {
        const row = rawRow as ParsedDailyTripImportRow;
        const depot = depotByCode.get(row.depot_code);
        const route = routeByCode.get(row.route_code);
        const bus = row.bus_registration_number
          ? busByReg.get(row.bus_registration_number) ?? null
          : null;
        const timetable = row.timetable_code
          ? timetableByCode.get(row.timetable_code) ?? null
          : null;

        if (!depot || !route) {
          runtimeErrors.push({
            rowNumber: row.rowNumber,
            field: !depot ? 'depot_code' : 'route_code',
            code: 'REFERENCE_NOT_FOUND',
            message: `Missing depot or route for trip "${row.trip_code}".`,
            severity: 'error',
          });
          continue;
        }
        if (!enforceDepotAuth(depot.id, row.rowNumber)) continue;

        const depIso = buildIsoTimestampFromDateAndTime(
          row.journey_date,
          row.scheduled_departure_time,
          0
        );
        const arrIso = buildIsoTimestampFromDateAndTime(
          row.journey_date,
          row.scheduled_arrival_time,
          row.arrival_day_offset
        );

        const existing = tripByCode.get(row.trip_code);
        if (existing) {
          if (!params.allowOverwrite) {
            skippedCount += 1;
            continue;
          }
          if (!enforceDepotAuth(existing.depot_id, row.rowNumber)) continue;
          const { error } = await client
            .from('trips')
            .update({
              route_id: route.id,
              depot_id: depot.id,
              timetable_id: timetable?.id ?? null,
              journey_date: row.journey_date,
              bus_id: bus?.id ?? null,
              scheduled_departure: depIso,
              scheduled_arrival: arrIso,
              trip_status: row.trip_status,
              notes: row.notes,
            })
            .eq('id', existing.id);
          if (error) throw error;
          updatedCount += 1;
        } else {
          const { error } = await client.from('trips').insert({
            trip_code: row.trip_code,
            route_id: route.id,
            depot_id: depot.id,
            timetable_id: timetable?.id ?? null,
            journey_date: row.journey_date,
            bus_id: bus?.id ?? null,
            scheduled_departure: depIso,
            scheduled_arrival: arrIso,
            trip_status: row.trip_status,
            notes: row.notes,
          });
          if (error) throw error;
          insertedCount += 1;
        }
      }
    } catch (err) {
      runtimeErrors.push({
        rowNumber: rawRow.rowNumber,
        field: 'database',
        code: 'DB_WRITE_ERROR',
        message:
          err instanceof Error
            ? err.message
            : 'Database rejected this row (constraint or permission check).',
        severity: 'error',
      });
    }
  }

  const completedAt = new Date().toISOString();
  const finalStatus =
    runtimeErrors.length === 0
      ? 'completed'
      : insertedCount > 0 || updatedCount > 0
        ? 'completed_with_errors'
        : 'failed';

  const summary = `Processed ${params.totalRowsInFile} row(s) for ${params.datasetKind}: ${insertedCount} inserted, ${updatedCount} updated, ${skippedCount} skipped, ${runtimeErrors.length} error(s).`;

  await client
    .from('official_data_import_batches')
    .update({
      status: finalStatus,
      inserted_count: insertedCount,
      updated_count: updatedCount,
      skipped_count: skippedCount,
      error_count: runtimeErrors.length,
      validation_errors: runtimeErrors.slice(0, 100),
      summary,
      completed_at: completedAt,
    })
    .eq('id', batchId);

  if (dataSourceId && (insertedCount > 0 || updatedCount > 0)) {
    await client
      .from('official_data_sources')
      .update({
        last_successful_sync_at: completedAt,
        last_sync_error: null,
        records_synced_count: insertedCount + updatedCount,
      })
      .eq('id', dataSourceId);
  }

  return {
    batchId,
    insertedCount,
    updatedCount,
    skippedCount,
    errorCount: runtimeErrors.length,
    runtimeErrors,
    summary,
  };
}

export async function createDailyTripFromTimetable(params: {
  timetable: ServiceTimetableView;
  journeyDate: string;
  busId: string | null;
  tripCode: string;
  notes?: string | null;
}): Promise<void> {
  const client = getSupabaseClient();
  const depIso = buildIsoTimestampFromDateAndTime(
    params.journeyDate,
    params.timetable.scheduled_departure_time,
    0
  );
  const arrIso = buildIsoTimestampFromDateAndTime(
    params.journeyDate,
    params.timetable.scheduled_arrival_time,
    params.timetable.arrival_day_offset
  );

  const { error } = await client.from('trips').insert({
    trip_code: params.tripCode.trim().toUpperCase(),
    route_id: params.timetable.route_id,
    depot_id: params.timetable.depot_id,
    timetable_id: params.timetable.id,
    journey_date: params.journeyDate,
    bus_id: params.busId,
    scheduled_departure: depIso,
    scheduled_arrival: arrIso,
    trip_status: 'scheduled',
    notes: params.notes?.trim() || null,
  });

  if (error) {
    throw new SupabaseServiceError(
      `Unable to create daily trip assignment: ${error.message}`,
      error.code
    );
  }
}
