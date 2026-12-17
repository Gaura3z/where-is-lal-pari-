import crypto from 'crypto';
import { Router, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  MsrtcAuthorizationStatus,
  PilotBusReadinessItem,
  PilotChecklistItemRecord,
  PilotChecklistStatus,
  PilotConfigRecord,
  PilotDepotOption,
  PilotFeedbackCategory,
  PilotFeedbackRecord,
  PilotFeedbackTriageStatus,
  PilotIncidentCategory,
  PilotIncidentRecord,
  PilotIncidentSeverity,
  PilotIncidentStatus,
  PilotOfficerOption,
  PilotOperationalMode,
  PilotPublicStatus,
  PilotUpcomingDepartureItem,
  PilotWorkspaceResponse,
} from '../src/types/pilot.ts';
import {
  buildPassengerPilotNotice,
  computePilotAnalytics,
  DEFAULT_ACCEPTANCE_CHECKLIST_FALLBACK,
  PILOT_SAFETY_RULES,
  resolvePilotEnvironment,
  VALID_AUTHORIZATION_STATUSES,
  VALID_CHECKLIST_STATUSES,
  VALID_FEEDBACK_CATEGORIES,
  VALID_FEEDBACK_TRIAGE_STATUSES,
  VALID_INCIDENT_SEVERITIES,
  VALID_INCIDENT_STATUSES,
  VALID_OPERATIONAL_MODES,
  validatePilotFeedbackPayload,
  validatePilotIncidentPayload,
} from './pilot/pilotEnvironment.ts';
import {
  enforceRateLimit,
  SlidingWindowRateLimiter,
} from './security/rateLimiter.ts';

interface PilotRouterDeps {
  getClients: () => {
    userAuthClient: SupabaseClient;
    adminClient: SupabaseClient;
  } | null;
  extractBearerToken: (req: Request) => string;
}

interface VerifiedOfficer {
  id: string;
  fullName: string;
  employeeCode: string;
  roleCode: string;
  divisionId: string | null;
  depotId: string | null;
}

const ALLOWED_WORKSPACE_ROLES = new Set([
  'corporation',
  'division',
  'depot_manager',
  'depot_operations',
]);

const feedbackRateLimiter = new SlidingWindowRateLimiter(12, 10 * 60_000);
const clientEventRateLimiter = new SlidingWindowRateLimiter(45, 60_000);
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = err.code ?? '';
  const msg = (err.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

function generateShortCode(prefix: string): string {
  const bytes = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${bytes}`;
}

function getTodayIsoDateIst(): string {
  const nowIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return nowIst.toISOString().slice(0, 10);
}

function defaultPilotConfig(): PilotConfigRecord {
  const envInfo = resolvePilotEnvironment();
  return {
    id: null,
    configKey: 'active_pilot',
    pilotName: 'Vaijapur MSRTC Depot Controlled Pilot',
    depotId: null,
    depotCode: envInfo.defaultPilotDepotCode,
    depotName: 'Vaijapur Depot',
    depotLocation: 'Vaijapur, Chhatrapati Sambhajinagar Division, Maharashtra',
    operationalMode: 'informational_pilot',
    msrtcAuthorizationStatus: 'pending',
    msrtcAuthorizationReference: null,
    passengerNoticeOverride: null,
    supportContactName: 'Pilot Support Desk (Unassigned — Set Before Go-Live)',
    supportContactPhone: (process.env.PILOT_SUPPORT_CONTACT_PHONE ?? '').trim() || null,
    supportContactEmail: (process.env.PILOT_SUPPORT_CONTACT_EMAIL ?? '').trim() || null,
    backupScheduleDescription:
      'Automated daily PostgreSQL snapshots via Supabase PITR / daily dump with manual pre-change verification backups.',
    recoveryRtoMinutes: 60,
    recoveryRpoMinutes: 15,
    retentionTripsDays: 1095,
    retentionBookingsDays: 1825,
    retentionLogsDays: 365,
    neverPurgeHistoricalRecords: true,
    updatedAt: null,
  };
}

async function verifyAuthorizedOfficer(
  req: Request,
  deps: PilotRouterDeps
): Promise<
  | {
      ok: true;
      officer: VerifiedOfficer;
      adminClient: SupabaseClient;
    }
  | { ok: false; status: number; error: string }
> {
  const clients = deps.getClients();
  if (!clients) {
    return {
      ok: false,
      status: 503,
      error: 'Supabase server configuration is unavailable.',
    };
  }

  const token = deps.extractBearerToken(req);
  if (!token) {
    return { ok: false, status: 401, error: 'Authentication token is required.' };
  }

  const { data: authData, error: authErr } = await clients.userAuthClient.auth.getUser(token);
  if (authErr || !authData?.user) {
    return { ok: false, status: 401, error: 'Invalid or expired staff session.' };
  }

  const { data: profileRow, error: profileErr } = await clients.adminClient
    .from('profiles')
    .select('id, full_name, employee_code, status, division_id, depot_id, roles:role_id(code)')
    .eq('id', authData.user.id)
    .maybeSingle();

  if (profileErr || !profileRow) {
    return { ok: false, status: 403, error: 'Active staff profile not found.' };
  }

  if (profileRow.status !== 'active') {
    return {
      ok: false,
      status: 403,
      error: 'Your staff account is not active and cannot access pilot governance controls.',
    };
  }

  const roleJoin = Array.isArray(profileRow.roles) ? profileRow.roles[0] : profileRow.roles;
  const roleCode = String((roleJoin as { code?: string } | null)?.code ?? '').toLowerCase();

  if (!ALLOWED_WORKSPACE_ROLES.has(roleCode)) {
    return {
      ok: false,
      status: 403,
      error: 'Insufficient role permissions for Pilot Deployment workspace.',
    };
  }

  return {
    ok: true,
    officer: {
      id: String(profileRow.id),
      fullName: String(profileRow.full_name ?? 'MSRTC Officer'),
      employeeCode: String(profileRow.employee_code ?? ''),
      roleCode,
      divisionId: (profileRow.division_id as string | null) ?? null,
      depotId: (profileRow.depot_id as string | null) ?? null,
    },
    adminClient: clients.adminClient,
  };
}

async function resolveActivePilotConfig(
  adminClient: SupabaseClient
): Promise<{ config: PilotConfigRecord; schemaPending: boolean }> {
  const fallback = defaultPilotConfig();
  const { data: row, error } = await adminClient
    .from('pilot_configurations')
    .select('*')
    .eq('config_key', 'active_pilot')
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return { config: fallback, schemaPending: true };
    }
    return { config: fallback, schemaPending: false };
  }

  if (!row) {
    return { config: fallback, schemaPending: false };
  }

  let resolvedDepotName = String(row.depot_name_fallback ?? fallback.depotName);
  let resolvedDepotCode = String(row.depot_code ?? fallback.depotCode);
  let resolvedDepotId = (row.depot_id as string | null) ?? null;

  if (resolvedDepotId) {
    const { data: depotRow } = await adminClient
      .from('depots')
      .select('id, code, name')
      .eq('id', resolvedDepotId)
      .maybeSingle();
    if (depotRow) {
      resolvedDepotName = String(depotRow.name);
      resolvedDepotCode = String(depotRow.code);
    }
  } else {
    // Dynamically look up configured depot code without hardcoding
    const { data: matchingDepot } = await adminClient
      .from('depots')
      .select('id, code, name')
      .or(`code.eq.${resolvedDepotCode},name.ilike.%vaijapur%`)
      .limit(1)
      .maybeSingle();
    if (matchingDepot) {
      resolvedDepotId = String(matchingDepot.id);
      resolvedDepotName = String(matchingDepot.name);
      resolvedDepotCode = String(matchingDepot.code);
    }
  }

  return {
    schemaPending: false,
    config: {
      id: String(row.id),
      configKey: String(row.config_key),
      pilotName: String(row.pilot_name ?? fallback.pilotName),
      depotId: resolvedDepotId,
      depotCode: resolvedDepotCode,
      depotName: resolvedDepotName,
      depotLocation: String(row.depot_location ?? fallback.depotLocation),
      operationalMode: (row.operational_mode as PilotOperationalMode) ?? 'informational_pilot',
      msrtcAuthorizationStatus:
        (row.msrtc_authorization_status as MsrtcAuthorizationStatus) ?? 'pending',
      msrtcAuthorizationReference: (row.msrtc_authorization_reference as string | null) ?? null,
      passengerNoticeOverride: (row.passenger_notice_override as string | null) ?? null,
      supportContactName: String(row.support_contact_name ?? fallback.supportContactName),
      supportContactPhone:
        (row.support_contact_phone as string | null) ?? fallback.supportContactPhone,
      supportContactEmail:
        (row.support_contact_email as string | null) ?? fallback.supportContactEmail,
      backupScheduleDescription: String(
        row.backup_schedule_description ?? fallback.backupScheduleDescription
      ),
      recoveryRtoMinutes: Number(row.recovery_rto_minutes ?? 60),
      recoveryRpoMinutes: Number(row.recovery_rpo_minutes ?? 15),
      retentionTripsDays: Number(row.retention_trips_days ?? 1095),
      retentionBookingsDays: Number(row.retention_bookings_days ?? 1825),
      retentionLogsDays: Number(row.retention_logs_days ?? 365),
      neverPurgeHistoricalRecords: Boolean(row.never_purge_historical_records ?? true),
      updatedAt: (row.updated_at as string | null) ?? null,
    },
  };
}

async function writePilotAuditLog(
  adminClient: SupabaseClient,
  params: {
    actorId: string;
    action: string;
    entityType: string;
    entityId?: string | null;
    details: Record<string, unknown>;
  }
) {
  try {
    await adminClient.from('audit_logs').insert({
      actor_id: params.actorId,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId ?? null,
      details: params.details,
    });
  } catch {
    // Non-blocking audit fallback
  }
}

export function createPilotRouter(deps: PilotRouterDeps): Router {
  const router = Router();

  // ---------------------------------------------------------------------------
  // 1. Public Non-Sensitive Pilot Status (Passenger Banner & Simulated GPS Guard)
  // ---------------------------------------------------------------------------
  router.get('/public-status', async (_req: Request, res: Response) => {
    const envInfo = resolvePilotEnvironment();
    const clients = deps.getClients();
    let config = defaultPilotConfig();

    if (clients) {
      try {
        const resolved = await resolveActivePilotConfig(clients.adminClient);
        config = resolved.config;
      } catch {
        // Fallback safely to non-authorized informational mode
      }
    }

    const payload: PilotPublicStatus = {
      environmentMode: envInfo.environmentMode,
      allowSimulatedGps: envInfo.allowSimulatedGps,
      pilotName: config.pilotName,
      depotId: config.depotId,
      depotCode: config.depotCode,
      depotName: config.depotName,
      depotLocation: config.depotLocation,
      operationalMode: config.operationalMode,
      msrtcAuthorizationStatus: config.msrtcAuthorizationStatus,
      isOfficiallyAuthorizedByMsrtc: config.msrtcAuthorizationStatus === 'approved',
      passengerNotice: buildPassengerPilotNotice({
        depotName: config.depotName,
        operationalMode: config.operationalMode,
        msrtcAuthorizationStatus: config.msrtcAuthorizationStatus,
        noticeOverride: config.passengerNoticeOverride,
      }),
      supportContactName: config.supportContactName,
      supportContactPhone: config.supportContactPhone,
      supportContactEmail: config.supportContactEmail,
      safetyRules: [...PILOT_SAFETY_RULES],
    };

    res.json(payload);
  });

  // ---------------------------------------------------------------------------
  // 2. Public & Staff Pilot Feedback Submission (Rate-Limited)
  // ---------------------------------------------------------------------------
  router.post('/feedback', async (req: Request, res: Response) => {
    if (!enforceRateLimit(feedbackRateLimiter, req, res, 'pilot_feedback')) {
      return;
    }

    const validation = validatePilotFeedbackPayload(
      (req.body ?? {}) as Record<string, unknown>
    );
    if (validation.ok === false) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const clients = deps.getClients();
    if (!clients) {
      res.status(503).json({
        error: 'Pilot feedback service is temporarily unavailable because Supabase is not configured.',
      });
      return;
    }

    const envInfo = resolvePilotEnvironment();
    const { config, schemaPending } = await resolveActivePilotConfig(clients.adminClient);
    if (schemaPending) {
      res.status(503).json({
        error:
          'Phase 14 pilot migration has not been applied to the database yet. Please contact the pilot administrator.',
      });
      return;
    }

    let submittedByRole: 'passenger' | 'staff' = 'passenger';
    let submittedByUserId: string | null = null;
    let targetDepotId: string | null = config.depotId;

    const bearer = deps.extractBearerToken(req);
    if (bearer) {
      try {
        const { data: authData } = await clients.userAuthClient.auth.getUser(bearer);
        if (authData?.user) {
          const { data: staffProfile } = await clients.adminClient
            .from('profiles')
            .select('id, depot_id, status')
            .eq('id', authData.user.id)
            .maybeSingle();
          if (staffProfile && staffProfile.status === 'active') {
            submittedByRole = 'staff';
            submittedByUserId = String(staffProfile.id);
            if (staffProfile.depot_id) {
              targetDepotId = String(staffProfile.depot_id);
            }
          }
        }
      } catch {
        // Treat invalid/expired optional bearer token as anonymous passenger feedback
      }
    }

    const feedbackCode = generateShortCode('PILOT-FB');
    const { data: inserted, error: insertErr } = await clients.adminClient
      .from('pilot_feedback')
      .insert({
        feedback_code: feedbackCode,
        depot_id: targetDepotId,
        submitted_by_role: submittedByRole,
        submitted_by_user_id: submittedByUserId,
        category: validation.data.category,
        description: validation.data.description,
        related_bus_number: validation.data.relatedBusNumber,
        related_trip_id: validation.data.relatedTripId,
        route_label: validation.data.routeLabel,
        reporter_contact: validation.data.reporterContact,
        language_code: validation.data.languageCode,
        environment_mode: envInfo.environmentMode,
      })
      .select('id, feedback_code, created_at')
      .single();

    if (insertErr || !inserted) {
      res.status(500).json({
        error: 'Unable to save pilot feedback at this moment. Please try again shortly.',
      });
      return;
    }

    res.status(201).json({
      id: inserted.id,
      feedbackCode: inserted.feedback_code,
      createdAt: inserted.created_at,
      message: 'Thank you. Your pilot feedback has been recorded for depot officer review.',
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Anonymized Non-PII Client Event Logging (Bus Searches & App Errors)
  // ---------------------------------------------------------------------------
  router.post('/client-event', async (req: Request, res: Response) => {
    if (!enforceRateLimit(clientEventRateLimiter, req, res, 'pilot_client_event')) {
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const eventType = String(body.eventType ?? '').trim();
    if (eventType !== 'bus_search' && eventType !== 'app_error' && eventType !== 'gps_failure') {
      res.status(400).json({ error: 'Unsupported client event type.' });
      return;
    }

    const sourceModule = String(body.sourceModule ?? 'passenger_portal').trim().slice(0, 80);
    const message = String(body.message ?? eventType).trim().slice(0, 400);
    if (sourceModule.length < 2 || message.length < 2) {
      res.status(400).json({ error: 'Invalid event payload.' });
      return;
    }

    const clients = deps.getClients();
    if (!clients) {
      res.status(204).end();
      return;
    }

    const envInfo = resolvePilotEnvironment();
    const { config, schemaPending } = await resolveActivePilotConfig(clients.adminClient);
    if (schemaPending) {
      res.status(204).end();
      return;
    }

    await clients.adminClient.from('pilot_system_events').insert({
      event_type: eventType,
      depot_id: config.depotId,
      severity: eventType === 'bus_search' ? 'info' : 'error',
      source_module: sourceModule,
      message,
      metadata: {
        resultCount:
          typeof body.resultCount === 'number' && Number.isFinite(body.resultCount)
            ? Math.max(0, Math.round(body.resultCount))
            : null,
      },
      environment_mode: envInfo.environmentMode,
    });

    res.status(204).end();
  });

  // ---------------------------------------------------------------------------
  // 4. Authenticated Staff Pilot Deployment Workspace (Real DB Queries Only)
  // ---------------------------------------------------------------------------
  router.get('/workspace', async (req: Request, res: Response) => {
    const auth = await verifyAuthorizedOfficer(req, deps);
    if (auth.ok === false) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }

    const { officer, adminClient } = auth;
    const envInfo = resolvePilotEnvironment();
    const warnings: string[] = [];
    const todayIso = getTodayIsoDateIst();

    const { config, schemaPending } = await resolveActivePilotConfig(adminClient);

    // Depot scoping: depot-level officers monitor their own depot if assigned, else active pilot depot
    const effectiveDepotId =
      (officer.roleCode === 'depot_manager' || officer.roleCode === 'depot_operations') &&
      officer.depotId
        ? officer.depotId
        : config.depotId;

    // Fetch available depots for config selector
    const { data: depotsRaw } = await adminClient
      .from('depots')
      .select('id, code, name, city, status, divisions:division_id(name)')
      .order('name', { ascending: true });

    const availableDepots: PilotDepotOption[] = (depotsRaw ?? []).map((d) => {
      const divJoin = Array.isArray(d.divisions) ? d.divisions[0] : d.divisions;
      return {
        id: String(d.id),
        code: String(d.code),
        name: String(d.name),
        city: (d.city as string | null) ?? null,
        divisionName: (divJoin as { name?: string } | null)?.name ?? null,
        status: String(d.status ?? 'active'),
      };
    });

    // Query depot fleet, staff, routes, trips, GPS, official sync, and pilot tables
    const busesQuery = adminClient
      .from('buses')
      .select('id, registration_number, capacity, operational_status, depot_id, bus_types:bus_type_id(name)');
    if (effectiveDepotId) {
      busesQuery.eq('depot_id', effectiveDepotId);
    }
    const { data: busesRaw, error: busesErr } = await busesQuery.order('registration_number');
    if (busesErr) warnings.push('Unable to query fleet records.');

    const staffQuery = adminClient
      .from('profiles')
      .select('id, full_name, employee_code, status, depot_id, division_id, roles:role_id(code, name)');
    if (effectiveDepotId) {
      staffQuery.eq('depot_id', effectiveDepotId);
    } else if (officer.roleCode === 'division' && officer.divisionId) {
      staffQuery.eq('division_id', officer.divisionId);
    }
    const { data: staffRaw } = await staffQuery.order('full_name');

    const staffList = (staffRaw ?? []).map((p) => {
      const rJoin = Array.isArray(p.roles) ? p.roles[0] : p.roles;
      return {
        id: String(p.id),
        fullName: String(p.full_name ?? 'Staff Member'),
        employeeCode: String(p.employee_code ?? ''),
        status: String(p.status ?? 'pending'),
        roleCode: String((rJoin as { code?: string } | null)?.code ?? ''),
        roleName: String((rJoin as { name?: string } | null)?.name ?? 'Staff'),
      };
    });

    const staffNameById = new Map<string, string>(
      staffList.map((s) => [s.id, s.fullName])
    );

    // Pending staff onboarding requests for this depot
    const pendingReqQuery = adminClient
      .from('employee_registration_requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending');
    if (effectiveDepotId) {
      pendingReqQuery.eq('depot_id', effectiveDepotId);
    }
    const { count: pendingRequestsCount } = await pendingReqQuery;

    // Routes for depot
    const routesQuery = adminClient
      .from('routes')
      .select('id, route_code, name, depot_id, status');
    if (effectiveDepotId) {
      routesQuery.eq('depot_id', effectiveDepotId);
    }
    const { data: routesRaw } = await routesQuery;
    const routeMap = new Map<string, { code: string; name: string }>(
      (routesRaw ?? []).map((r) => [
        String(r.id),
        { code: String(r.route_code ?? ''), name: String(r.name ?? '') },
      ])
    );

    // Verified timetables count (Phase 9)
    let verifiedTimetableEntriesCount = 0;
    const ttQuery = adminClient
      .from('service_timetables')
      .select('id', { count: 'exact', head: true })
      .eq('is_active', true);
    if (effectiveDepotId) {
      ttQuery.eq('depot_id', effectiveDepotId);
    }
    const { count: ttCount, error: ttErr } = await ttQuery;
    if (!ttErr && typeof ttCount === 'number') {
      verifiedTimetableEntriesCount = ttCount;
    }

    // Recent & Today's Trips (last 7 days for completion analytics + today for live monitoring)
    const sevenDaysAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const tripsQuery = adminClient
      .from('trips')
      .select(
        'id, trip_code, route_id, bus_id, driver_id, conductor_id, depot_id, journey_date, scheduled_departure, scheduled_arrival, trip_status'
      )
      .gte('journey_date', sevenDaysAgoIso)
      .order('scheduled_departure', { ascending: true });
    if (effectiveDepotId) {
      tripsQuery.eq('depot_id', effectiveDepotId);
    }
    const { data: tripsRaw } = await tripsQuery;
    const allWindowTrips = tripsRaw ?? [];
    const todayTrips = allWindowTrips.filter((t) => String(t.journey_date) === todayIso);

    // Live GPS locations (Phase 8)
    const liveLocQuery = adminClient
      .from('bus_live_locations')
      .select('trip_id, bus_id, tracking_state, gps_recorded_at, updated_at, depot_id');
    if (effectiveDepotId) {
      liveLocQuery.eq('depot_id', effectiveDepotId);
    }
    const { data: liveLocsRaw, error: liveLocErr } = await liveLocQuery;
    const liveLocs = liveLocErr ? [] : liveLocsRaw ?? [];

    const liveLocByTrip = new Map<
      string,
      { trackingState: string; gpsRecordedAt: string | null }
    >();
    const liveLocByBus = new Map<
      string,
      { trackingState: string; gpsRecordedAt: string | null }
    >();
    let latestGpsAt: string | null = null;

    for (const loc of liveLocs) {
      const recorded = (loc.gps_recorded_at as string | null) ?? (loc.updated_at as string | null);
      const state = String(loc.tracking_state ?? 'offline');
      if (loc.trip_id) {
        liveLocByTrip.set(String(loc.trip_id), { trackingState: state, gpsRecordedAt: recorded });
      }
      if (loc.bus_id) {
        liveLocByBus.set(String(loc.bus_id), { trackingState: state, gpsRecordedAt: recorded });
      }
      if (recorded && (!latestGpsAt || recorded > latestGpsAt)) {
        latestGpsAt = recorded;
      }
    }

    // Confirmed Stop Arrivals (Phase 8 — for real ETA accuracy metric)
    const stopEventsQuery = adminClient
      .from('trip_stop_events')
      .select('id, delay_minutes, event_type, depot_id')
      .eq('event_type', 'arrived')
      .gte('created_at', new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString());
    if (effectiveDepotId) {
      stopEventsQuery.eq('depot_id', effectiveDepotId);
    }
    const { data: stopEventsRaw, error: stopEventsErr } = await stopEventsQuery;
    const arrivedEvents = stopEventsErr ? [] : stopEventsRaw ?? [];
    const evaluatedArrivals = arrivedEvents.filter(
      (e) => typeof e.delay_minutes === 'number' && Number.isFinite(e.delay_minutes)
    );
    const withinToleranceArrivals = evaluatedArrivals.filter(
      (e) => Math.abs(Number(e.delay_minutes)) <= 10
    );

    // Official Data Sources & Sync Status (Phase 9)
    const { data: dataSourcesRaw } = await adminClient
      .from('official_data_sources')
      .select('id, is_active, last_synced_at');
    const { data: lastBatchRaw } = await adminClient
      .from('official_data_import_batches')
      .select('status, completed_at, created_at')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const activeSourcesCount = (dataSourcesRaw ?? []).filter((s) => s.is_active).length;
    const lastSyncAt =
      (lastBatchRaw?.completed_at as string | null) ??
      (lastBatchRaw?.created_at as string | null) ??
      null;
    const lastSyncStatus = lastBatchRaw
      ? String(lastBatchRaw.status)
      : 'No official import batch executed yet';
    const officialApiConfigured = Boolean(
      (process.env.MSRTC_OFFICIAL_API_URL ?? '').trim() &&
        (process.env.MSRTC_OFFICIAL_API_KEY ?? '').trim()
    );

    // Phase 14 Tables: Feedback, Incidents, Checklist, System Events
    let feedbackList: PilotFeedbackRecord[] = [];
    let incidentsList: PilotIncidentRecord[] = [];
    let checklistList: PilotChecklistItemRecord[] = DEFAULT_ACCEPTANCE_CHECKLIST_FALLBACK;
    let recentBackupEvents: PilotWorkspaceResponse['recentBackupEvents'] = [];
    let recordedSearchesCount = 0;
    let recordedAppErrorsCount = 0;
    let recentAppErrors24h = 0;

    // Also include verified AI recommendation search counts from Phase 12 table if present
    const aiSearchQuery = adminClient
      .from('ai_recommendation_events')
      .select('id', { count: 'exact', head: true })
      .eq('event_type', 'recommendation_search');
    if (effectiveDepotId) {
      aiSearchQuery.eq('depot_id', effectiveDepotId);
    }
    const { count: aiSearchesCount } = await aiSearchQuery;
    if (typeof aiSearchesCount === 'number') {
      recordedSearchesCount += aiSearchesCount;
    }

    if (!schemaPending) {
      const fbQuery = adminClient
        .from('pilot_feedback')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      if (effectiveDepotId) {
        fbQuery.or(`depot_id.eq.${effectiveDepotId},depot_id.is.null`);
      }
      const { data: fbRaw } = await fbQuery;

      const incQuery = adminClient
        .from('pilot_incidents')
        .select('*')
        .order('reported_at', { ascending: false })
        .limit(100);
      if (effectiveDepotId) {
        incQuery.or(`depot_id.eq.${effectiveDepotId},depot_id.is.null`);
      }
      const { data: incRaw } = await incQuery;

      const { data: chkRaw } = await adminClient
        .from('pilot_acceptance_checklist')
        .select('*')
        .order('display_order', { ascending: true });

      const evtQuery = adminClient
        .from('pilot_system_events')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);
      if (effectiveDepotId) {
        evtQuery.or(`depot_id.eq.${effectiveDepotId},depot_id.is.null`);
      }
      const { data: evtRaw } = await evtQuery;

      // Resolve any extra actor names referenced by feedback/incidents/checklist
      const extraUserIds = new Set<string>();
      for (const f of fbRaw ?? []) {
        if (f.reviewed_by) extraUserIds.add(String(f.reviewed_by));
      }
      for (const i of incRaw ?? []) {
        if (i.assigned_officer_id) extraUserIds.add(String(i.assigned_officer_id));
      }
      for (const c of chkRaw ?? []) {
        if (c.updated_by) extraUserIds.add(String(c.updated_by));
      }
      const missingIds = [...extraUserIds].filter((id) => !staffNameById.has(id));
      if (missingIds.length > 0) {
        const { data: extraProfiles } = await adminClient
          .from('profiles')
          .select('id, full_name')
          .in('id', missingIds);
        for (const ep of extraProfiles ?? []) {
          staffNameById.set(String(ep.id), String(ep.full_name ?? 'MSRTC Officer'));
        }
      }

      feedbackList = (fbRaw ?? []).map((f) => ({
        id: String(f.id),
        feedbackCode: String(f.feedback_code),
        depotId: (f.depot_id as string | null) ?? null,
        submittedByRole: (f.submitted_by_role as 'passenger' | 'staff') ?? 'passenger',
        category: f.category as PilotFeedbackCategory,
        description: String(f.description),
        relatedBusNumber: (f.related_bus_number as string | null) ?? null,
        relatedTripId: (f.related_trip_id as string | null) ?? null,
        routeLabel: (f.route_label as string | null) ?? null,
        reporterContact: (f.reporter_contact as string | null) ?? null,
        languageCode: String(f.language_code ?? 'en'),
        triageStatus: f.triage_status as PilotFeedbackTriageStatus,
        adminNotes: (f.admin_notes as string | null) ?? null,
        reviewedByName: f.reviewed_by ? staffNameById.get(String(f.reviewed_by)) ?? null : null,
        reviewedAt: (f.reviewed_at as string | null) ?? null,
        environmentMode: f.environment_mode,
        createdAt: String(f.created_at),
      }));

      incidentsList = (incRaw ?? []).map((i) => ({
        id: String(i.id),
        incidentCode: String(i.incident_code),
        depotId: (i.depot_id as string | null) ?? null,
        category: i.category as PilotIncidentCategory,
        title: String(i.title),
        description: String(i.description),
        relatedBusId: (i.related_bus_id as string | null) ?? null,
        relatedBusNumber: (i.related_bus_number as string | null) ?? null,
        relatedTripId: (i.related_trip_id as string | null) ?? null,
        severity: i.severity as PilotIncidentSeverity,
        status: i.status as PilotIncidentStatus,
        reportedByLabel: String(i.reported_by_label ?? 'Pilot Operations'),
        assignedOfficerId: (i.assigned_officer_id as string | null) ?? null,
        assignedOfficerName: i.assigned_officer_id
          ? staffNameById.get(String(i.assigned_officer_id)) ?? null
          : null,
        resolutionNotes: (i.resolution_notes as string | null) ?? null,
        sourceFeedbackId: (i.source_feedback_id as string | null) ?? null,
        environmentMode: i.environment_mode,
        reportedAt: String(i.reported_at),
        resolvedAt: (i.resolved_at as string | null) ?? null,
        updatedAt: String(i.updated_at),
      }));

      if (chkRaw && chkRaw.length > 0) {
        checklistList = chkRaw.map((c) => ({
          itemKey: String(c.item_key),
          displayOrder: Number(c.display_order),
          title: String(c.title),
          category: c.category,
          description: String(c.description),
          requiresExternalApproval: Boolean(c.requires_external_approval),
          status: c.status as PilotChecklistStatus,
          ownerRole: String(c.owner_role),
          notes: (c.notes as string | null) ?? null,
          updatedByName: c.updated_by ? staffNameById.get(String(c.updated_by)) ?? null : null,
          updatedAt: (c.updated_at as string | null) ?? null,
        }));
      }

      const dayAgoMs = Date.now() - 24 * 60 * 60 * 1000;
      for (const evt of evtRaw ?? []) {
        if (evt.event_type === 'bus_search') {
          recordedSearchesCount += 1;
        } else if (evt.event_type === 'app_error' || evt.event_type === 'gps_failure') {
          recordedAppErrorsCount += 1;
          if (Date.parse(String(evt.created_at)) >= dayAgoMs) {
            recentAppErrors24h += 1;
          }
        } else if (evt.event_type === 'backup_verified') {
          recentBackupEvents.push({
            id: String(evt.id),
            message: String(evt.message),
            createdAt: String(evt.created_at),
            environmentMode: evt.environment_mode,
          });
        }
      }
    } else {
      warnings.push(
        'Phase 14 Supabase migration (20261207000100_phase14_vaijapur_pilot_deployment.sql) is not yet applied. Showing live depot fleet/trip telemetry with read-only default pilot configuration.'
      );
    }

    // Build Bus & Driver Daily Readiness Table
    const busRegById = new Map<string, string>();
    const todayTripByBusId = new Map<string, (typeof todayTrips)[number]>();
    for (const t of todayTrips) {
      if (t.bus_id && !todayTripByBusId.has(String(t.bus_id))) {
        todayTripByBusId.set(String(t.bus_id), t);
      }
    }

    const STALE_GPS_MS = 15 * 60 * 1000;
    let busesWithLiveGpsCount = 0;

    const busReadiness: PilotBusReadinessItem[] = (busesRaw ?? []).map((b) => {
      const busId = String(b.id);
      const reg = String(b.registration_number);
      busRegById.set(busId, reg);
      const btJoin = Array.isArray(b.bus_types) ? b.bus_types[0] : b.bus_types;
      const trip = todayTripByBusId.get(busId);
      const loc = (trip ? liveLocByTrip.get(String(trip.id)) : null) ?? liveLocByBus.get(busId) ?? null;

      const isGpsFresh =
        loc !== null &&
        loc.trackingState === 'active' &&
        loc.gpsRecordedAt !== null &&
        Date.now() - Date.parse(loc.gpsRecordedAt) <= STALE_GPS_MS;

      if (isGpsFresh) {
        busesWithLiveGpsCount += 1;
      }

      const routeInfo = trip?.route_id ? routeMap.get(String(trip.route_id)) : null;

      return {
        busId,
        registrationNumber: reg,
        busTypeName: String((btJoin as { name?: string } | null)?.name ?? 'MSRTC Standard'),
        capacity: Number(b.capacity ?? 0),
        operationalStatus: String(b.operational_status ?? 'active'),
        todayTripCode: trip ? String(trip.trip_code) : null,
        todayRouteName: routeInfo ? `${routeInfo.code} · ${routeInfo.name}` : null,
        todayDriverName: trip?.driver_id ? staffNameById.get(String(trip.driver_id)) ?? null : null,
        todayConductorName: trip?.conductor_id
          ? staffNameById.get(String(trip.conductor_id)) ?? null
          : null,
        assignmentComplete: Boolean(trip && trip.bus_id && trip.driver_id && trip.conductor_id),
        gpsTrackingState: loc?.trackingState ?? null,
        lastGpsRecordedAt: loc?.gpsRecordedAt ?? null,
      };
    });

    const activeBuses = busReadiness.filter((b) => b.operationalStatus === 'active').length;
    const maintenanceBuses = busReadiness.filter(
      (b) => b.operationalStatus === 'maintenance'
    ).length;
    const inactiveBuses = busReadiness.filter((b) => b.operationalStatus === 'inactive').length;
    const busesWithUnavailableGpsCount = Math.max(0, activeBuses - busesWithLiveGpsCount);

    const activeTrips = todayTrips.filter(
      (t) => t.trip_status === 'in_transit' || t.trip_status === 'boarding'
    ).length;
    const completedTrips = todayTrips.filter((t) => t.trip_status === 'completed').length;
    const delayedTrips = todayTrips.filter((t) => t.trip_status === 'delayed').length;
    const cancelledTrips = todayTrips.filter((t) => t.trip_status === 'cancelled').length;
    const tripsMissingCrewOrBusCount = todayTrips.filter(
      (t) =>
        t.trip_status !== 'cancelled' &&
        t.trip_status !== 'completed' &&
        (!t.bus_id || !t.driver_id || !t.conductor_id)
    ).length;

    const upcomingDepartures: PilotUpcomingDepartureItem[] = todayTrips
      .filter((t) => t.trip_status !== 'completed' && t.trip_status !== 'cancelled')
      .slice(0, 12)
      .map((t) => {
        const routeInfo = t.route_id ? routeMap.get(String(t.route_id)) : null;
        const loc = liveLocByTrip.get(String(t.id)) ?? (t.bus_id ? liveLocByBus.get(String(t.bus_id)) : null);
        const gpsAvailable = Boolean(
          loc &&
            loc.trackingState === 'active' &&
            loc.gpsRecordedAt &&
            Date.now() - Date.parse(loc.gpsRecordedAt) <= STALE_GPS_MS
        );
        return {
          tripId: String(t.id),
          tripCode: String(t.trip_code),
          routeCode: routeInfo?.code ?? null,
          routeName: routeInfo?.name ?? 'Route details pending',
          busRegistrationNumber: t.bus_id ? busRegById.get(String(t.bus_id)) ?? null : null,
          driverName: t.driver_id ? staffNameById.get(String(t.driver_id)) ?? null : null,
          conductorName: t.conductor_id ? staffNameById.get(String(t.conductor_id)) ?? null : null,
          scheduledDeparture: String(t.scheduled_departure),
          tripStatus: String(t.trip_status),
          gpsAvailable,
          lastGpsRecordedAt: loc?.gpsRecordedAt ?? null,
        };
      });

    // Real Analytics Aggregation (NEVER fabricates data)
    const activeOrCompletedWindowTrips = allWindowTrips.filter(
      (t) =>
        t.trip_status === 'in_transit' ||
        t.trip_status === 'boarding' ||
        t.trip_status === 'delayed' ||
        t.trip_status === 'completed'
    );
    const tripsWithGpsCount = activeOrCompletedWindowTrips.filter((t) =>
      liveLocByTrip.has(String(t.id))
    ).length;
    const windowCompletedTrips = allWindowTrips.filter(
      (t) => t.trip_status === 'completed'
    ).length;

    const feedbackByCategory = Array.from(VALID_FEEDBACK_CATEGORIES).map((category) => ({
      category,
      count: feedbackList.filter((f) => f.category === category).length,
    }));
    const incidentsByStatus = Array.from(VALID_INCIDENT_STATUSES).map((status) => ({
      status,
      count: incidentsList.filter((i) => i.status === status).length,
    }));

    const timetableIncorrectReportsCount = feedbackList.filter(
      (f) => f.category === 'incorrect_timetable' && f.triageStatus !== 'dismissed'
    ).length;

    const analytics = computePilotAnalytics({
      windowLabel: 'Last 7 Days (Verified Pilot Telemetry Only)',
      successfulBusSearches: recordedSearchesCount,
      activeOrCompletedTripsForGps: activeOrCompletedWindowTrips.length,
      tripsWithLiveGpsReadings: tripsWithGpsCount,
      etaEvaluatedStopArrivals: evaluatedArrivals.length,
      etaWithinToleranceArrivals: withinToleranceArrivals.length,
      timetableVerifiedCount: verifiedTimetableEntriesCount,
      timetableIncorrectReportsCount,
      passengerFeedbackCount: feedbackList.filter((f) => f.submittedByRole === 'passenger').length,
      applicationErrorCount: recordedAppErrorsCount,
      scheduledTripsInWindow: allWindowTrips.length,
      completedTripsInWindow: windowCompletedTrips,
      serverUptimeMinutes: envInfo.serverUptimeMinutes,
      feedbackByCategory,
      incidentsByStatus,
    });

    const assignableOfficers: PilotOfficerOption[] = staffList
      .filter(
        (s) =>
          s.status === 'active' &&
          (s.roleCode === 'corporation' ||
            s.roleCode === 'division' ||
            s.roleCode === 'depot_manager' ||
            s.roleCode === 'depot_operations' ||
            s.roleCode === 'traffic_controller')
      )
      .map((s) => ({
        id: s.id,
        fullName: s.fullName,
        employeeCode: s.employeeCode,
        roleCode: s.roleCode,
        roleName: s.roleName,
        status: s.status,
      }));

    const canEditConfig =
      officer.roleCode === 'corporation' ||
      (officer.roleCode === 'depot_manager' &&
        (!config.depotId || officer.depotId === config.depotId));

    const payload: PilotWorkspaceResponse = {
      fetchedAt: new Date().toISOString(),
      schemaPending,
      warnings,
      environment: envInfo,
      config,
      permissions: {
        canEditConfig,
        canManageChecklist: canEditConfig,
        canManageIncidents: true,
        canVerifyBackup: canEditConfig,
        viewerRoleCode: officer.roleCode,
      },
      availableDepots,
      assignableOfficers,
      monitoring: {
        todayIsoDate: todayIso,
        totalConfiguredBuses: busReadiness.length,
        activeBuses,
        maintenanceBuses,
        inactiveBuses,
        authorizedStaffCount: staffList.filter((s) => s.status === 'active').length,
        activeDriversCount: staffList.filter(
          (s) => s.status === 'active' && s.roleCode === 'driver'
        ).length,
        activeConductorsCount: staffList.filter(
          (s) => s.status === 'active' && s.roleCode === 'conductor'
        ).length,
        pendingStaffApprovalsCount: pendingRequestsCount ?? 0,
        suspendedOrInactiveStaffCount: staffList.filter(
          (s) => s.status === 'suspended' || s.status === 'inactive'
        ).length,
        verifiedRoutesCount: (routesRaw ?? []).filter((r) => r.status === 'active').length,
        verifiedTimetableEntriesCount,
        todayScheduledTrips: todayTrips.length,
        activeTrips,
        completedTrips,
        delayedTrips,
        cancelledTrips,
        tripsMissingCrewOrBusCount,
        busesWithLiveGpsCount,
        busesWithUnavailableGpsCount,
        lastGpsUpdateAt: latestGpsAt,
        gpsStatusSummary:
          busesWithLiveGpsCount > 0
            ? `${busesWithLiveGpsCount} of ${activeBuses} active bus(es) reporting live GPS within 15 min.`
            : activeBuses > 0
              ? `No active GPS pings received in last 15 min (${activeBuses} active bus(es) awaiting driver GPS lock).`
              : 'No active buses configured for this pilot depot yet.',
        dataSyncStatus: {
          activeSourcesCount,
          lastSyncAt,
          lastSyncStatus,
          officialApiConfigured,
        },
        systemHealth: {
          databaseStatus: busesErr ? 'degraded' : 'healthy',
          apiStatus: 'healthy',
          recentAppErrors24h,
          lastBackupVerifiedAt: recentBackupEvents[0]?.createdAt ?? null,
        },
        upcomingDepartures,
        busReadiness,
      },
      analytics,
      feedback: feedbackList,
      incidents: incidentsList,
      checklist: checklistList,
      recentBackupEvents: recentBackupEvents.slice(0, 8),
      safetyRules: [...PILOT_SAFETY_RULES],
    };

    res.json(payload);
  });

  // ---------------------------------------------------------------------------
  // 5. Update Configurable Pilot Depot & Governance Settings
  // ---------------------------------------------------------------------------
  router.patch('/config', async (req: Request, res: Response) => {
    const auth = await verifyAuthorizedOfficer(req, deps);
    if (auth.ok === false) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }

    const { officer, adminClient } = auth;
    const { config: currentConfig, schemaPending } = await resolveActivePilotConfig(adminClient);
    if (schemaPending) {
      res.status(503).json({
        error:
          'Apply migration 20261207000100_phase14_vaijapur_pilot_deployment.sql before modifying pilot configuration.',
      });
      return;
    }

    const canEdit =
      officer.roleCode === 'corporation' ||
      (officer.roleCode === 'depot_manager' &&
        (!currentConfig.depotId || officer.depotId === currentConfig.depotId));
    if (!canEdit) {
      res.status(403).json({
        error: 'Only Corporation Administrators or the assigned Pilot Depot Manager may edit pilot configuration.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const updates: Record<string, unknown> = {
      updated_by: officer.id,
    };

    if (typeof body.pilotName === 'string') {
      const trimmed = body.pilotName.trim();
      if (trimmed.length < 3 || trimmed.length > 160) {
        res.status(400).json({ error: 'Pilot name must be between 3 and 160 characters.' });
        return;
      }
      updates.pilot_name = trimmed;
    }

    if (typeof body.depotId === 'string' && body.depotId.trim()) {
      const depotId = body.depotId.trim();
      if (!UUID_REGEX.test(depotId)) {
        res.status(400).json({ error: 'Invalid depot identifier.' });
        return;
      }
      if (officer.roleCode === 'depot_manager' && officer.depotId && depotId !== officer.depotId) {
        res.status(403).json({
          error: 'Depot Managers cannot switch pilot configuration to another depot.',
        });
        return;
      }
      const { data: depotRow } = await adminClient
        .from('depots')
        .select('id, code, name, city')
        .eq('id', depotId)
        .maybeSingle();
      if (!depotRow) {
        res.status(404).json({ error: 'Selected depot does not exist.' });
        return;
      }
      updates.depot_id = depotRow.id;
      updates.depot_code = depotRow.code;
      updates.depot_name_fallback = depotRow.name;
    }

    if (typeof body.depotLocation === 'string') {
      const trimmed = body.depotLocation.trim();
      if (trimmed.length < 3 || trimmed.length > 240) {
        res.status(400).json({ error: 'Depot location must be between 3 and 240 characters.' });
        return;
      }
      updates.depot_location = trimmed;
    }

    if (typeof body.operationalMode === 'string') {
      const mode = body.operationalMode.trim() as PilotOperationalMode;
      if (!VALID_OPERATIONAL_MODES.has(mode)) {
        res.status(400).json({ error: 'Invalid operational mode.' });
        return;
      }
      updates.operational_mode = mode;
    }

    if (typeof body.msrtcAuthorizationStatus === 'string') {
      const authStatus = body.msrtcAuthorizationStatus.trim() as MsrtcAuthorizationStatus;
      if (!VALID_AUTHORIZATION_STATUSES.has(authStatus)) {
        res.status(400).json({ error: 'Invalid MSRTC authorization status.' });
        return;
      }
      const authRef = String(
        body.msrtcAuthorizationReference ?? currentConfig.msrtcAuthorizationReference ?? ''
      ).trim();
      if (authStatus === 'approved') {
        if (officer.roleCode !== 'corporation') {
          res.status(403).json({
            error: 'Only Corporation HQ Administrators may record formal MSRTC pilot approval.',
          });
          return;
        }
        if (authRef.length < 6) {
          res.status(400).json({
            error:
              'Formal MSRTC authorization reference number / circular ID (min 6 characters) is required before marking authorization as approved.',
          });
          return;
        }
      }
      updates.msrtc_authorization_status = authStatus;
      updates.msrtc_authorization_reference = authRef || null;
    }

    if (typeof body.supportContactName === 'string') {
      updates.support_contact_name = body.supportContactName.trim().slice(0, 160) || currentConfig.supportContactName;
    }
    if (typeof body.supportContactPhone === 'string') {
      updates.support_contact_phone = body.supportContactPhone.trim().slice(0, 40) || null;
    }
    if (typeof body.supportContactEmail === 'string') {
      updates.support_contact_email = body.supportContactEmail.trim().slice(0, 120) || null;
    }
    if (typeof body.backupScheduleDescription === 'string') {
      updates.backup_schedule_description = body.backupScheduleDescription.trim().slice(0, 400);
    }
    if (typeof body.recoveryRtoMinutes === 'number' && Number.isFinite(body.recoveryRtoMinutes)) {
      updates.recovery_rto_minutes = Math.min(1440, Math.max(5, Math.round(body.recoveryRtoMinutes)));
    }
    if (typeof body.recoveryRpoMinutes === 'number' && Number.isFinite(body.recoveryRpoMinutes)) {
      updates.recovery_rpo_minutes = Math.min(1440, Math.max(1, Math.round(body.recoveryRpoMinutes)));
    }
    if (typeof body.retentionTripsDays === 'number' && Number.isFinite(body.retentionTripsDays)) {
      updates.retention_trips_days = Math.max(365, Math.round(body.retentionTripsDays));
    }
    if (typeof body.retentionBookingsDays === 'number' && Number.isFinite(body.retentionBookingsDays)) {
      updates.retention_bookings_days = Math.max(365, Math.round(body.retentionBookingsDays));
    }
    if (typeof body.retentionLogsDays === 'number' && Number.isFinite(body.retentionLogsDays)) {
      updates.retention_logs_days = Math.max(90, Math.round(body.retentionLogsDays));
    }

    const { error: updateErr } = await adminClient
      .from('pilot_configurations')
      .update(updates)
      .eq('config_key', 'active_pilot');

    if (updateErr) {
      res.status(500).json({ error: `Failed to update pilot configuration: ${updateErr.message}` });
      return;
    }

    await writePilotAuditLog(adminClient, {
      actorId: officer.id,
      action: 'pilot_configuration_updated',
      entityType: 'pilot_configurations',
      entityId: currentConfig.id,
      details: {
        updatedFields: Object.keys(updates).filter((k) => k !== 'updated_by'),
        depotCode: updates.depot_code ?? currentConfig.depotCode,
        operationalMode: updates.operational_mode ?? currentConfig.operationalMode,
        msrtcAuthorizationStatus:
          updates.msrtc_authorization_status ?? currentConfig.msrtcAuthorizationStatus,
      },
    });

    const refreshed = await resolveActivePilotConfig(adminClient);
    res.json({ config: refreshed.config });
  });

  // ---------------------------------------------------------------------------
  // 6. Triage / Categorize / Escalate Pilot Feedback
  // ---------------------------------------------------------------------------
  router.patch('/feedback/:id', async (req: Request, res: Response) => {
    const auth = await verifyAuthorizedOfficer(req, deps);
    if (auth.ok === false) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const { officer, adminClient } = auth;
    const feedbackId = String(req.params.id ?? '').trim();
    if (!UUID_REGEX.test(feedbackId)) {
      res.status(400).json({ error: 'Invalid feedback identifier.' });
      return;
    }

    const { data: existing, error: fetchErr } = await adminClient
      .from('pilot_feedback')
      .select('*')
      .eq('id', feedbackId)
      .maybeSingle();

    if (fetchErr || !existing) {
      res.status(404).json({ error: 'Pilot feedback record not found.' });
      return;
    }

    if (
      (officer.roleCode === 'depot_manager' || officer.roleCode === 'depot_operations') &&
      existing.depot_id &&
      officer.depotId &&
      existing.depot_id !== officer.depotId
    ) {
      res.status(403).json({ error: 'Feedback belongs to a different depot.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const triageStatus = String(body.triageStatus ?? existing.triage_status).trim() as PilotFeedbackTriageStatus;
    if (!VALID_FEEDBACK_TRIAGE_STATUSES.has(triageStatus)) {
      res.status(400).json({ error: 'Invalid feedback triage status.' });
      return;
    }

    const category = String(body.category ?? existing.category).trim() as PilotFeedbackCategory;
    if (!VALID_FEEDBACK_CATEGORIES.has(category)) {
      res.status(400).json({ error: 'Invalid feedback category.' });
      return;
    }

    const adminNotes =
      typeof body.adminNotes === 'string'
        ? body.adminNotes.trim().slice(0, 2000) || null
        : (existing.admin_notes as string | null);

    const convertToIncident = Boolean(body.convertToIncident);
    const nextTriageStatus: PilotFeedbackTriageStatus = convertToIncident
      ? 'converted_to_incident'
      : triageStatus;

    const { error: updateErr } = await adminClient
      .from('pilot_feedback')
      .update({
        triage_status: nextTriageStatus,
        category,
        admin_notes: adminNotes,
        reviewed_by: officer.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', feedbackId);

    if (updateErr) {
      res.status(500).json({ error: `Unable to update feedback: ${updateErr.message}` });
      return;
    }

    let createdIncidentCode: string | null = null;
    if (convertToIncident) {
      const incidentCode = generateShortCode('PILOT-INC');
      const envInfo = resolvePilotEnvironment();
      const { data: inc } = await adminClient
        .from('pilot_incidents')
        .insert({
          incident_code: incidentCode,
          depot_id: existing.depot_id ?? officer.depotId,
          category: category === 'general_suggestion' ? 'other' : category,
          title: `Escalated from ${existing.feedback_code}: ${category.replace(/_/g, ' ')}`,
          description: String(existing.description),
          related_bus_number: existing.related_bus_number,
          related_trip_id: existing.related_trip_id,
          severity:
            category === 'gps_problem' || category === 'application_error' ? 'high' : 'medium',
          status: 'open',
          reported_by_user_id: officer.id,
          reported_by_label: `${officer.fullName} (from ${existing.feedback_code})`,
          assigned_officer_id: officer.id,
          source_feedback_id: feedbackId,
          environment_mode: envInfo.environmentMode,
        })
        .select('incident_code')
        .single();
      createdIncidentCode = inc?.incident_code ?? null;
    }

    await writePilotAuditLog(adminClient, {
      actorId: officer.id,
      action: convertToIncident ? 'pilot_feedback_escalated_to_incident' : 'pilot_feedback_triaged',
      entityType: 'pilot_feedback',
      entityId: feedbackId,
      details: {
        feedbackCode: existing.feedback_code,
        triageStatus: nextTriageStatus,
        category,
        createdIncidentCode,
      },
    });

    res.json({ ok: true, triageStatus: nextTriageStatus, createdIncidentCode });
  });

  // ---------------------------------------------------------------------------
  // 7. Create & Update Pilot Incidents (Every status change logged to audit_logs)
  // ---------------------------------------------------------------------------
  router.post('/incidents', async (req: Request, res: Response) => {
    const auth = await verifyAuthorizedOfficer(req, deps);
    if (auth.ok === false) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const { officer, adminClient } = auth;
    const validation = validatePilotIncidentPayload(
      (req.body ?? {}) as Record<string, unknown>
    );
    if (validation.ok === false) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const { config, schemaPending } = await resolveActivePilotConfig(adminClient);
    if (schemaPending) {
      res.status(503).json({ error: 'Apply Phase 14 migration before creating pilot incidents.' });
      return;
    }

    const envInfo = resolvePilotEnvironment();
    const incidentCode = generateShortCode('PILOT-INC');
    const depotId = officer.depotId ?? config.depotId;

    const { data: inserted, error: insertErr } = await adminClient
      .from('pilot_incidents')
      .insert({
        incident_code: incidentCode,
        depot_id: depotId,
        category: validation.data.category,
        title: validation.data.title,
        description: validation.data.description,
        related_bus_number: validation.data.relatedBusNumber,
        related_trip_id: validation.data.relatedTripId,
        severity: validation.data.severity,
        status: 'open',
        reported_by_user_id: officer.id,
        reported_by_label: `${officer.fullName} (${officer.employeeCode})`,
        assigned_officer_id: validation.data.assignedOfficerId ?? officer.id,
        source_feedback_id: validation.data.sourceFeedbackId,
        environment_mode: envInfo.environmentMode,
      })
      .select('id, incident_code')
      .single();

    if (insertErr || !inserted) {
      res.status(500).json({ error: `Unable to create pilot incident: ${insertErr?.message}` });
      return;
    }

    await writePilotAuditLog(adminClient, {
      actorId: officer.id,
      action: 'pilot_incident_created',
      entityType: 'pilot_incidents',
      entityId: String(inserted.id),
      details: {
        incidentCode: inserted.incident_code,
        category: validation.data.category,
        severity: validation.data.severity,
        status: 'open',
      },
    });

    res.status(201).json({ id: inserted.id, incidentCode: inserted.incident_code });
  });

  router.patch('/incidents/:id', async (req: Request, res: Response) => {
    const auth = await verifyAuthorizedOfficer(req, deps);
    if (auth.ok === false) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const { officer, adminClient } = auth;
    const incidentId = String(req.params.id ?? '').trim();
    if (!UUID_REGEX.test(incidentId)) {
      res.status(400).json({ error: 'Invalid incident identifier.' });
      return;
    }

    const { data: existing, error: fetchErr } = await adminClient
      .from('pilot_incidents')
      .select('*')
      .eq('id', incidentId)
      .maybeSingle();

    if (fetchErr || !existing) {
      res.status(404).json({ error: 'Pilot incident not found.' });
      return;
    }

    if (
      (officer.roleCode === 'depot_manager' || officer.roleCode === 'depot_operations') &&
      existing.depot_id &&
      officer.depotId &&
      existing.depot_id !== officer.depotId
    ) {
      res.status(403).json({ error: 'Incident belongs to a different depot.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const nextStatus = String(body.status ?? existing.status).trim() as PilotIncidentStatus;
    if (!VALID_INCIDENT_STATUSES.has(nextStatus)) {
      res.status(400).json({ error: 'Invalid incident status.' });
      return;
    }

    const nextSeverity = String(body.severity ?? existing.severity).trim() as PilotIncidentSeverity;
    if (!VALID_INCIDENT_SEVERITIES.has(nextSeverity)) {
      res.status(400).json({ error: 'Invalid incident severity.' });
      return;
    }

    let assignedOfficerId = (existing.assigned_officer_id as string | null) ?? null;
    if (body.assignedOfficerId !== undefined) {
      const rawAssignee = String(body.assignedOfficerId ?? '').trim();
      if (rawAssignee && !UUID_REGEX.test(rawAssignee)) {
        res.status(400).json({ error: 'Invalid assigned officer identifier.' });
        return;
      }
      assignedOfficerId = rawAssignee || null;
    }

    const resolutionNotes =
      typeof body.resolutionNotes === 'string'
        ? body.resolutionNotes.trim().slice(0, 3000) || null
        : (existing.resolution_notes as string | null);

    const resolvedAt =
      nextStatus === 'resolved' || nextStatus === 'closed'
        ? (existing.resolved_at as string | null) ?? new Date().toISOString()
        : null;

    const { error: updateErr } = await adminClient
      .from('pilot_incidents')
      .update({
        status: nextStatus,
        severity: nextSeverity,
        assigned_officer_id: assignedOfficerId,
        resolution_notes: resolutionNotes,
        resolved_at: resolvedAt,
      })
      .eq('id', incidentId);

    if (updateErr) {
      res.status(500).json({ error: `Unable to update incident: ${updateErr.message}` });
      return;
    }

    await writePilotAuditLog(adminClient, {
      actorId: officer.id,
      action: 'pilot_incident_updated',
      entityType: 'pilot_incidents',
      entityId: incidentId,
      details: {
        incidentCode: existing.incident_code,
        previousStatus: existing.status,
        nextStatus,
        previousSeverity: existing.severity,
        nextSeverity,
        assignedOfficerId,
      },
    });

    res.json({ ok: true, status: nextStatus, severity: nextSeverity });
  });

  // ---------------------------------------------------------------------------
  // 8. Update Pilot Acceptance Checklist Item (With External Approval Safeguard)
  // ---------------------------------------------------------------------------
  router.patch('/checklist/:itemKey', async (req: Request, res: Response) => {
    const auth = await verifyAuthorizedOfficer(req, deps);
    if (auth.ok === false) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const { officer, adminClient } = auth;
    if (officer.roleCode !== 'corporation' && officer.roleCode !== 'depot_manager') {
      res.status(403).json({
        error: 'Only Corporation Administrators or Depot Managers may update Pilot Acceptance Checklist items.',
      });
      return;
    }

    const itemKey = String(req.params.itemKey ?? '').trim();
    const { data: existing, error: fetchErr } = await adminClient
      .from('pilot_acceptance_checklist')
      .select('*')
      .eq('item_key', itemKey)
      .maybeSingle();

    if (fetchErr || !existing) {
      res.status(404).json({ error: 'Checklist item not found.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const nextStatus = String(body.status ?? existing.status).trim() as PilotChecklistStatus;
    if (!VALID_CHECKLIST_STATUSES.has(nextStatus)) {
      res.status(400).json({
        error: 'Checklist status must be pending, in_progress, completed, or blocked.',
      });
      return;
    }

    const notes =
      typeof body.notes === 'string'
        ? body.notes.trim().slice(0, 1500) || null
        : (existing.notes as string | null);

    // Guard against prematurely checking off formal MSRTC authorization / external data items
    if (existing.requires_external_approval && nextStatus === 'completed') {
      if (officer.roleCode !== 'corporation') {
        res.status(403).json({
          error:
            'Only Corporation HQ Administrators may mark formal MSRTC external authorization items as completed.',
        });
        return;
      }
      if (!notes || notes.length < 10) {
        res.status(400).json({
          error:
            'Provide formal written approval / circular reference notes (min 10 characters) before marking an external authorization item completed.',
        });
        return;
      }
    }

    const { error: updateErr } = await adminClient
      .from('pilot_acceptance_checklist')
      .update({
        status: nextStatus,
        notes,
        updated_by: officer.id,
      })
      .eq('item_key', itemKey);

    if (updateErr) {
      res.status(500).json({ error: `Unable to update checklist item: ${updateErr.message}` });
      return;
    }

    await writePilotAuditLog(adminClient, {
      actorId: officer.id,
      action: 'pilot_checklist_updated',
      entityType: 'pilot_acceptance_checklist',
      entityId: String(existing.id),
      details: {
        itemKey,
        previousStatus: existing.status,
        nextStatus,
      },
    });

    res.json({ ok: true, itemKey, status: nextStatus });
  });

  // ---------------------------------------------------------------------------
  // 9. Log Verified Backup & Recovery Check (Never Deletes Historical Records)
  // ---------------------------------------------------------------------------
  router.post('/backup-check', async (req: Request, res: Response) => {
    const auth = await verifyAuthorizedOfficer(req, deps);
    if (auth.ok === false) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const { officer, adminClient } = auth;
    if (officer.roleCode !== 'corporation' && officer.roleCode !== 'depot_manager') {
      res.status(403).json({
        error: 'Only Corporation Administrators or Depot Managers may record backup verification checks.',
      });
      return;
    }

    const { config, schemaPending } = await resolveActivePilotConfig(adminClient);
    if (schemaPending) {
      res.status(503).json({ error: 'Apply Phase 14 migration before recording backup checks.' });
      return;
    }

    const note = String((req.body as { note?: string } | undefined)?.note ?? '').trim().slice(0, 300);
    const message = note
      ? `Backup & recovery verified by ${officer.fullName}: ${note}`
      : `Backup snapshot & historical record retention verified by ${officer.fullName} (${officer.employeeCode}).`;
    const envInfo = resolvePilotEnvironment();

    const { data: evt, error: insertErr } = await adminClient
      .from('pilot_system_events')
      .insert({
        event_type: 'backup_verified',
        depot_id: officer.depotId ?? config.depotId,
        severity: 'info',
        source_module: 'backup_governance',
        message,
        metadata: {
          actorId: officer.id,
          neverPurgeHistoricalRecords: true,
        },
        environment_mode: envInfo.environmentMode,
      })
      .select('id, message, created_at')
      .single();

    if (insertErr || !evt) {
      res.status(500).json({ error: 'Unable to record backup verification check.' });
      return;
    }

    await writePilotAuditLog(adminClient, {
      actorId: officer.id,
      action: 'pilot_backup_verified',
      entityType: 'pilot_system_events',
      entityId: String(evt.id),
      details: {
        message,
        environmentMode: envInfo.environmentMode,
        historicalRecordsPreserved: true,
      },
    });

    res.status(201).json(evt);
  });

  return router;
}
