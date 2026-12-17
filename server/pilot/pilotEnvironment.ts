import type {
  MsrtcAuthorizationStatus,
  PilotAnalyticsSummary,
  PilotChecklistItemRecord,
  PilotChecklistStatus,
  PilotEnvironmentInfo,
  PilotEnvironmentMode,
  PilotFeedbackCategory,
  PilotFeedbackTriageStatus,
  PilotIncidentCategory,
  PilotIncidentSeverity,
  PilotIncidentStatus,
  PilotOperationalMode,
} from '../../src/types/pilot.ts';

const SERVER_STARTED_AT_MS = Date.now();
const SERVER_STARTED_AT_ISO = new Date(SERVER_STARTED_AT_MS).toISOString();

export const PILOT_SAFETY_RULES: readonly string[] = [
  'Informational pilot mode only by default: this application does not replace official MSRTC dispatch, ticketing, or road-safety systems.',
  'Never issue driving, speed, or operational dispatch instructions to bus drivers from the pilot portal.',
  'Never claim official MSRTC approval or official MSRTC app status unless formal written authorization has been obtained and verified.',
  'Never mix simulated GPS test coordinates with real pilot production bus tracking data.',
  'Never delete historical trip or passenger booking records during routine maintenance or cleanup.',
];

export const VALID_FEEDBACK_CATEGORIES = new Set<PilotFeedbackCategory>([
  'incorrect_timetable',
  'incorrect_bus_location',
  'incorrect_eta',
  'gps_problem',
  'booking_problem',
  'application_error',
  'general_suggestion',
]);

export const VALID_FEEDBACK_TRIAGE_STATUSES = new Set<PilotFeedbackTriageStatus>([
  'new',
  'reviewing',
  'categorized',
  'converted_to_incident',
  'resolved',
  'dismissed',
]);

export const VALID_INCIDENT_CATEGORIES = new Set<PilotIncidentCategory>([
  'incorrect_timetable',
  'incorrect_bus_location',
  'incorrect_eta',
  'gps_problem',
  'booking_problem',
  'application_error',
  'staff_onboarding',
  'data_sync',
  'security_or_access',
  'other',
]);

export const VALID_INCIDENT_SEVERITIES = new Set<PilotIncidentSeverity>([
  'low',
  'medium',
  'high',
  'critical',
]);

export const VALID_INCIDENT_STATUSES = new Set<PilotIncidentStatus>([
  'open',
  'investigating',
  'resolved',
  'closed',
]);

export const VALID_CHECKLIST_STATUSES = new Set<PilotChecklistStatus>([
  'pending',
  'in_progress',
  'completed',
  'blocked',
]);

export const VALID_OPERATIONAL_MODES = new Set<PilotOperationalMode>([
  'informational_pilot',
  'authorized_booking',
]);

export const VALID_AUTHORIZATION_STATUSES = new Set<MsrtcAuthorizationStatus>([
  'pending',
  'in_review',
  'approved',
  'suspended',
]);

export const VALID_LANGUAGES = new Set(['en', 'mr', 'hi', 'gu', 'kn', 'te']);

/**
 * Resolves strict pilot environment isolation settings from server env vars.
 * HARD RULE: In `pilot_production`, simulated GPS is unconditionally disabled
 * even if ALLOW_SIMULATED_GPS=true is misconfigured in the environment.
 */
export function resolvePilotEnvironment(
  env: Record<string, string | undefined> = process.env
): PilotEnvironmentInfo {
  const rawMode = (env.APP_ENV ?? '').trim().toLowerCase();
  let environmentMode: PilotEnvironmentMode = 'development';
  if (rawMode === 'pilot_production' || rawMode === 'production') {
    environmentMode = 'pilot_production';
  } else if (rawMode === 'testing' || rawMode === 'test' || rawMode === 'staging') {
    environmentMode = 'testing';
  }

  const isPilotProduction = environmentMode === 'pilot_production';
  const rawSimFlag = (env.ALLOW_SIMULATED_GPS ?? '').trim().toLowerCase();
  const simRequested = rawSimFlag === 'true' || rawSimFlag === '1';

  const allowSimulatedGps = !isPilotProduction && (simRequested || environmentMode === 'testing' || environmentMode === 'development');
  const simulatedGpsBlockReason = isPilotProduction
    ? 'Simulated GPS Test Mode is permanently locked off in pilot_production to guarantee zero mixing with real MSRTC vehicle telemetry.'
    : null;

  const defaultPilotDepotCode = (env.PILOT_DEPOT_CODE ?? 'DEP-VJP').trim() || 'DEP-VJP';
  const serverUptimeMinutes = Math.max(
    1,
    Math.round((Date.now() - SERVER_STARTED_AT_MS) / 60_000)
  );

  return {
    environmentMode,
    isPilotProduction,
    allowSimulatedGps,
    simulatedGpsBlockReason,
    defaultPilotDepotCode,
    serverStartedAt: SERVER_STARTED_AT_ISO,
    serverUptimeMinutes,
  };
}

/**
 * Builds the honest, non-misleading passenger pilot notice.
 * Never claims MSRTC official approval unless authorization is explicitly 'approved'.
 */
export function buildPassengerPilotNotice(params: {
  depotName: string;
  operationalMode: PilotOperationalMode;
  msrtcAuthorizationStatus: MsrtcAuthorizationStatus;
  noticeOverride?: string | null;
}): string {
  const custom = (params.noticeOverride ?? '').trim();
  if (custom.length >= 10 && params.msrtcAuthorizationStatus === 'approved') {
    return custom;
  }
  if (params.msrtcAuthorizationStatus === 'approved') {
    return `${params.depotName} Authorized Pilot (${params.operationalMode === 'authorized_booking' ? 'Information & Authorized Booking' : 'Informational Pilot Mode'}). Displayed schedules, ETAs, and live locations come strictly from verified depot records.`;
  }
  return `Controlled Pilot Preview for ${params.depotName} (Informational Pilot Mode — awaiting formal MSRTC institutional authorization). This portal does not replace official MSRTC depot enquiry counters, dispatch, or ticketing systems.`;
}

export interface PilotAnalyticsInput {
  windowLabel: string;
  successfulBusSearches: number;
  activeOrCompletedTripsForGps: number;
  tripsWithLiveGpsReadings: number;
  etaEvaluatedStopArrivals: number;
  etaWithinToleranceArrivals: number;
  timetableVerifiedCount: number;
  timetableIncorrectReportsCount: number;
  passengerFeedbackCount: number;
  applicationErrorCount: number;
  scheduledTripsInWindow: number;
  completedTripsInWindow: number;
  serverUptimeMinutes: number;
  feedbackByCategory: Array<{ category: PilotFeedbackCategory; count: number }>;
  incidentsByStatus: Array<{ status: PilotIncidentStatus; count: number }>;
}

/**
 * Computes strictly real, DB-backed pilot analytics.
 * NEVER fabricates numbers; explicitly marks insufficientData = true whenever
 * sample denominators are zero or below minimum statistical thresholds.
 */
export function computePilotAnalytics(input: PilotAnalyticsInput): PilotAnalyticsSummary {
  const gpsRate =
    input.activeOrCompletedTripsForGps > 0
      ? Math.round(
          (input.tripsWithLiveGpsReadings / input.activeOrCompletedTripsForGps) * 100
        )
      : null;

  const etaRate =
    input.etaEvaluatedStopArrivals >= 3
      ? Math.round(
          (input.etaWithinToleranceArrivals / input.etaEvaluatedStopArrivals) * 100
        )
      : null;

  const timetableDenominator =
    input.timetableVerifiedCount + input.timetableIncorrectReportsCount;
  const timetableRate =
    input.timetableVerifiedCount > 0
      ? Math.max(
          0,
          Math.round(
            ((timetableDenominator - input.timetableIncorrectReportsCount) /
              timetableDenominator) *
              100
          )
        )
      : null;

  const tripCompletionRate =
    input.scheduledTripsInWindow > 0
      ? Math.round(
          (input.completedTripsInWindow / input.scheduledTripsInWindow) * 100
        )
      : null;

  return {
    windowLabel: input.windowLabel,
    metrics: [
      {
        key: 'successful_bus_searches',
        label: 'Successful Bus Searches',
        value: input.successfulBusSearches > 0 ? input.successfulBusSearches : null,
        unit: 'count',
        sampleSize: input.successfulBusSearches,
        insufficientData: input.successfulBusSearches === 0,
        statusNote:
          input.successfulBusSearches > 0
            ? `${input.successfulBusSearches} recorded passenger searches in verified telemetry.`
            : 'Insufficient pilot data — no passenger bus searches recorded in this window yet.',
      },
      {
        key: 'gps_availability_rate',
        label: 'GPS Availability Rate',
        value: gpsRate,
        unit: 'percent',
        sampleSize: input.activeOrCompletedTripsForGps,
        insufficientData: input.activeOrCompletedTripsForGps === 0,
        statusNote:
          input.activeOrCompletedTripsForGps > 0
            ? `${input.tripsWithLiveGpsReadings} of ${input.activeOrCompletedTripsForGps} active/completed pilot trips reported live GPS.`
            : 'Insufficient pilot data — no active or completed trips with GPS tracking yet.',
      },
      {
        key: 'eta_accuracy_rate',
        label: 'ETA Accuracy (±10 min)',
        value: etaRate,
        unit: 'percent',
        sampleSize: input.etaEvaluatedStopArrivals,
        insufficientData: input.etaEvaluatedStopArrivals < 3,
        statusNote:
          input.etaEvaluatedStopArrivals >= 3
            ? `${input.etaWithinToleranceArrivals} of ${input.etaEvaluatedStopArrivals} confirmed stop arrivals within ±10 min.`
            : `Insufficient pilot data — requires at least 3 confirmed stop arrival events (currently ${input.etaEvaluatedStopArrivals}).`,
      },
      {
        key: 'timetable_accuracy_rate',
        label: 'Timetable Accuracy Rate',
        value: timetableRate,
        unit: 'percent',
        sampleSize: input.timetableVerifiedCount,
        insufficientData: input.timetableVerifiedCount === 0,
        statusNote:
          input.timetableVerifiedCount > 0
            ? `${input.timetableVerifiedCount} verified timetable entries with ${input.timetableIncorrectReportsCount} timetable mismatch report(s).`
            : 'Insufficient pilot data — no verified timetable entries configured for this depot yet.',
      },
      {
        key: 'passenger_feedback_count',
        label: 'Passenger Feedback Reports',
        value: input.passengerFeedbackCount > 0 ? input.passengerFeedbackCount : null,
        unit: 'count',
        sampleSize: input.passengerFeedbackCount,
        insufficientData: input.passengerFeedbackCount === 0,
        statusNote:
          input.passengerFeedbackCount > 0
            ? `${input.passengerFeedbackCount} verified passenger pilot feedback submission(s).`
            : 'Insufficient pilot data — no passenger feedback submitted yet.',
      },
      {
        key: 'application_error_count',
        label: 'Application Errors Logged',
        value: input.applicationErrorCount,
        unit: 'count',
        sampleSize: input.applicationErrorCount,
        insufficientData: false,
        statusNote:
          input.applicationErrorCount === 0
            ? '0 application errors recorded in pilot telemetry.'
            : `${input.applicationErrorCount} error event(s) logged for engineering triage.`,
      },
      {
        key: 'trip_completion_rate',
        label: 'Trip Completion Rate',
        value: tripCompletionRate,
        unit: 'percent',
        sampleSize: input.scheduledTripsInWindow,
        insufficientData: input.scheduledTripsInWindow === 0,
        statusNote:
          input.scheduledTripsInWindow > 0
            ? `${input.completedTripsInWindow} of ${input.scheduledTripsInWindow} scheduled pilot trips completed.`
            : 'Insufficient pilot data — no scheduled trips recorded for this pilot depot yet.',
      },
      {
        key: 'system_uptime_minutes',
        label: 'API Process Uptime',
        value: input.serverUptimeMinutes,
        unit: 'minutes',
        sampleSize: 1,
        insufficientData: false,
        statusNote: `Current API server process running continuously for ${input.serverUptimeMinutes} min.`,
      },
    ],
    feedbackByCategory: input.feedbackByCategory,
    incidentsByStatus: input.incidentsByStatus,
  };
}

export interface ValidatedFeedbackInput {
  category: PilotFeedbackCategory;
  description: string;
  relatedBusNumber: string | null;
  relatedTripId: string | null;
  routeLabel: string | null;
  reporterContact: string | null;
  languageCode: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validatePilotFeedbackPayload(
  body: Record<string, unknown>
): { ok: true; data: ValidatedFeedbackInput } | { ok: false; error: string } {
  const category = String(body.category ?? '').trim() as PilotFeedbackCategory;
  if (!VALID_FEEDBACK_CATEGORIES.has(category)) {
    return {
      ok: false,
      error:
        'Please select a valid feedback category (timetable, bus location, ETA, GPS, booking, application error, or general suggestion).',
    };
  }

  const description = String(body.description ?? '').trim();
  if (description.length < 5 || description.length > 2000) {
    return {
      ok: false,
      error: 'Feedback description must be between 5 and 2000 characters.',
    };
  }

  const relatedBusNumberRaw = String(body.relatedBusNumber ?? '').trim().toUpperCase();
  if (relatedBusNumberRaw.length > 32) {
    return { ok: false, error: 'Bus registration number cannot exceed 32 characters.' };
  }

  const relatedTripIdRaw = String(body.relatedTripId ?? '').trim();
  if (relatedTripIdRaw && !UUID_REGEX.test(relatedTripIdRaw)) {
    return { ok: false, error: 'Related trip reference is not a valid trip identifier.' };
  }

  const routeLabelRaw = String(body.routeLabel ?? '').trim();
  if (routeLabelRaw.length > 160) {
    return { ok: false, error: 'Route name cannot exceed 160 characters.' };
  }

  const reporterContactRaw = String(body.reporterContact ?? '').trim();
  if (reporterContactRaw.length > 120) {
    return { ok: false, error: 'Optional contact details cannot exceed 120 characters.' };
  }

  const langRaw = String(body.languageCode ?? 'en').trim().toLowerCase();
  const languageCode = VALID_LANGUAGES.has(langRaw) ? langRaw : 'en';

  return {
    ok: true,
    data: {
      category,
      description,
      relatedBusNumber: relatedBusNumberRaw || null,
      relatedTripId: relatedTripIdRaw || null,
      routeLabel: routeLabelRaw || null,
      reporterContact: reporterContactRaw || null,
      languageCode,
    },
  };
}

export interface ValidatedIncidentInput {
  category: PilotIncidentCategory;
  title: string;
  description: string;
  relatedBusNumber: string | null;
  relatedTripId: string | null;
  severity: PilotIncidentSeverity;
  assignedOfficerId: string | null;
  sourceFeedbackId: string | null;
}

export function validatePilotIncidentPayload(
  body: Record<string, unknown>
): { ok: true; data: ValidatedIncidentInput } | { ok: false; error: string } {
  const category = String(body.category ?? '').trim() as PilotIncidentCategory;
  if (!VALID_INCIDENT_CATEGORIES.has(category)) {
    return { ok: false, error: 'Select a valid incident category.' };
  }

  const title = String(body.title ?? '').trim();
  if (title.length < 4 || title.length > 200) {
    return { ok: false, error: 'Incident title must be between 4 and 200 characters.' };
  }

  const description = String(body.description ?? '').trim();
  if (description.length < 5 || description.length > 3000) {
    return {
      ok: false,
      error: 'Incident description must be between 5 and 3000 characters.',
    };
  }

  const severity = String(body.severity ?? 'medium').trim() as PilotIncidentSeverity;
  if (!VALID_INCIDENT_SEVERITIES.has(severity)) {
    return { ok: false, error: 'Select a valid incident severity (low, medium, high, critical).' };
  }

  const relatedBusNumber = String(body.relatedBusNumber ?? '').trim().toUpperCase() || null;
  if (relatedBusNumber && relatedBusNumber.length > 32) {
    return { ok: false, error: 'Bus number cannot exceed 32 characters.' };
  }

  const relatedTripId = String(body.relatedTripId ?? '').trim() || null;
  if (relatedTripId && !UUID_REGEX.test(relatedTripId)) {
    return { ok: false, error: 'Invalid trip identifier.' };
  }

  const assignedOfficerId = String(body.assignedOfficerId ?? '').trim() || null;
  if (assignedOfficerId && !UUID_REGEX.test(assignedOfficerId)) {
    return { ok: false, error: 'Invalid assigned officer identifier.' };
  }

  const sourceFeedbackId = String(body.sourceFeedbackId ?? '').trim() || null;
  if (sourceFeedbackId && !UUID_REGEX.test(sourceFeedbackId)) {
    return { ok: false, error: 'Invalid feedback reference identifier.' };
  }

  return {
    ok: true,
    data: {
      category,
      title,
      description,
      relatedBusNumber,
      relatedTripId,
      severity,
      assignedOfficerId,
      sourceFeedbackId,
    },
  };
}

export const DEFAULT_ACCEPTANCE_CHECKLIST_FALLBACK: PilotChecklistItemRecord[] = [
  {
    itemKey: 'msrtc_authorization_obtained',
    displayOrder: 1,
    title: 'MSRTC authorization obtained',
    category: 'authorization',
    description:
      'Written formal pilot deployment approval received from authorized MSRTC leadership.',
    requiresExternalApproval: true,
    status: 'pending',
    ownerRole: 'corporation',
    notes: 'Awaiting formal MSRTC institutional authorization.',
    updatedByName: null,
    updatedAt: null,
  },
  {
    itemKey: 'authorized_data_access_confirmed',
    displayOrder: 2,
    title: 'Authorized data access confirmed',
    category: 'authorization',
    description:
      'Official MSRTC timetable, fleet, and depot dataset access confirmed via authorized CSV/Excel import or institutional API.',
    requiresExternalApproval: true,
    status: 'pending',
    ownerRole: 'corporation',
    notes: 'Awaiting authorized official MSRTC dataset handover.',
    updatedByName: null,
    updatedAt: null,
  },
  {
    itemKey: 'pilot_depot_configuration_verified',
    displayOrder: 3,
    title: 'Pilot depot configuration verified',
    category: 'configuration',
    description:
      'Vaijapur Depot ID, name, location, operational mode, and environment isolation verified.',
    requiresExternalApproval: false,
    status: 'in_progress',
    ownerRole: 'depot_manager',
    notes: 'Apply Phase 14 Supabase migration to persist configuration.',
    updatedByName: null,
    updatedAt: null,
  },
  {
    itemKey: 'staff_accounts_approved',
    displayOrder: 4,
    title: 'Staff accounts approved',
    category: 'operations',
    description:
      'Pilot depot officers, drivers, and conductors onboarded through controlled hierarchical approval.',
    requiresExternalApproval: false,
    status: 'pending',
    ownerRole: 'depot_manager',
    notes: null,
    updatedByName: null,
    updatedAt: null,
  },
  {
    itemKey: 'bus_assignments_verified',
    displayOrder: 5,
    title: 'Bus assignments verified',
    category: 'operations',
    description:
      'Assigned depot buses, seating layouts, drivers, conductors, and daily trips verified.',
    requiresExternalApproval: false,
    status: 'pending',
    ownerRole: 'depot_operations',
    notes: null,
    updatedByName: null,
    updatedAt: null,
  },
  {
    itemKey: 'timetable_data_verified',
    displayOrder: 6,
    title: 'Timetable data verified',
    category: 'operations',
    description:
      'Verified Vaijapur Depot routes, stops, scheduled departures, and arrival times confirmed.',
    requiresExternalApproval: false,
    status: 'pending',
    ownerRole: 'depot_operations',
    notes: null,
    updatedByName: null,
    updatedAt: null,
  },
  {
    itemKey: 'gps_permissions_tested',
    displayOrder: 7,
    title: 'GPS permissions tested',
    category: 'testing',
    description:
      'Driver mobile GPS permission flow, low-signal fallback, and offline recovery verified on physical devices.',
    requiresExternalApproval: false,
    status: 'pending',
    ownerRole: 'depot_operations',
    notes: null,
    updatedByName: null,
    updatedAt: null,
  },
  {
    itemKey: 'passenger_portal_tested',
    displayOrder: 8,
    title: 'Passenger portal tested',
    category: 'testing',
    description:
      'Passenger search, live ETA, route progress, 6 languages, pilot notice, and feedback submission verified.',
    requiresExternalApproval: false,
    status: 'in_progress',
    ownerRole: 'depot_manager',
    notes: null,
    updatedByName: null,
    updatedAt: null,
  },
  {
    itemKey: 'security_testing_passed',
    displayOrder: 9,
    title: 'Security testing passed',
    category: 'testing',
    description:
      'Role isolation, Supabase RLS, rate limits, environment isolation, and zero secret exposure verified.',
    requiresExternalApproval: false,
    status: 'in_progress',
    ownerRole: 'corporation',
    notes: null,
    updatedByName: null,
    updatedAt: null,
  },
  {
    itemKey: 'backup_and_recovery_tested',
    displayOrder: 10,
    title: 'Backup and recovery tested',
    category: 'governance',
    description:
      'Automated database backup snapshot, recovery drill, and historical record preservation confirmed.',
    requiresExternalApproval: false,
    status: 'pending',
    ownerRole: 'corporation',
    notes: null,
    updatedByName: null,
    updatedAt: null,
  },
  {
    itemKey: 'support_contact_established',
    displayOrder: 11,
    title: 'Support contact established',
    category: 'governance',
    description:
      'Designated Vaijapur Depot pilot support desk officer, phone, and email configured.',
    requiresExternalApproval: false,
    status: 'pending',
    ownerRole: 'depot_manager',
    notes: null,
    updatedByName: null,
    updatedAt: null,
  },
];
