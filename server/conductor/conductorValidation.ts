import type { TripStatus } from '../../src/types/database.ts';
import type {
  ConductorDisplayTripStatus,
  ConductorIncidentCategory,
  PassengerBoardingState,
} from '../../src/types/conductor.ts';

export const CONDUCTOR_INCIDENT_CATEGORIES: readonly ConductorIncidentCategory[] = [
  'traffic_congestion',
  'vehicle_breakdown',
  'gps_failure',
  'route_obstruction',
  'passenger_emergency',
  'unexpected_delay',
  'other',
] as const;

export const CONDUCTOR_INCIDENT_CATEGORY_LABELS: Record<ConductorIncidentCategory, string> = {
  traffic_congestion: 'Traffic Congestion',
  vehicle_breakdown: 'Vehicle Breakdown',
  gps_failure: 'GPS Failure',
  route_obstruction: 'Route Obstruction',
  passenger_emergency: 'Passenger Emergency',
  unexpected_delay: 'Unexpected Delay',
  other: 'Other Operational Issue',
};

export const VALID_BOARDING_STATES: readonly PassengerBoardingState[] = [
  'not_boarded',
  'boarded',
  'no_show',
] as const;

export const DRIVER_GPS_ACTIVE_WINDOW_MS = 2 * 60_000;

export function getTodayIsoDateIst(nowMs: number = Date.now()): string {
  const ist = new Date(nowMs + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

/**
 * Derives the conductor-facing trip display status from database trip state.
 */
export function resolveConductorDisplayStatus(params: {
  tripStatus: TripStatus;
  journeyDate: string;
  scheduledDeparture: string;
  todayIst?: string;
  nowMs?: number;
}): ConductorDisplayTripStatus {
  const nowMs = params.nowMs ?? Date.now();
  const todayIst = params.todayIst ?? getTodayIsoDateIst(nowMs);

  switch (params.tripStatus) {
    case 'completed':
      return 'completed';
    case 'cancelled':
      return 'cancelled';
    case 'delayed':
      return 'delayed';
    case 'departed':
    case 'in_transit':
      return 'in_progress';
    case 'boarding':
      return 'ready_to_start';
    case 'scheduled': {
      if (params.journeyDate > todayIst) {
        return 'scheduled';
      }
      const depMs = Date.parse(params.scheduledDeparture);
      if (Number.isFinite(depMs) && depMs - nowMs <= 60 * 60_000) {
        return 'ready_to_start';
      }
      return 'scheduled';
    }
    default:
      return 'scheduled';
  }
}

export function validateConductorTripStart(params: {
  tripStatus: TripStatus;
  journeyDate: string;
  actualDeparture: string | null;
  busId: string | null;
  todayIst?: string;
}): { ok: true } | { ok: false; code: string; error: string } {
  const todayIst = params.todayIst ?? getTodayIsoDateIst();

  if (params.tripStatus === 'cancelled') {
    return {
      ok: false,
      code: 'TRIP_CANCELLED',
      error: 'Cancelled trips cannot be started.',
    };
  }
  if (params.tripStatus === 'completed') {
    return {
      ok: false,
      code: 'TRIP_ALREADY_COMPLETED',
      error: 'This trip has already been completed and is locked.',
    };
  }
  if (
    params.actualDeparture ||
    params.tripStatus === 'departed' ||
    params.tripStatus === 'in_transit' ||
    params.tripStatus === 'delayed'
  ) {
    return {
      ok: false,
      code: 'TRIP_ALREADY_STARTED',
      error: 'Trip has already been started. Duplicate start actions are blocked.',
    };
  }
  if (params.journeyDate > todayIst) {
    return {
      ok: false,
      code: 'TRIP_FUTURE_DATE',
      error: `This trip is scheduled for ${params.journeyDate} and cannot be started before its operating date.`,
    };
  }
  if (!params.busId) {
    return {
      ok: false,
      code: 'BUS_NOT_ASSIGNED',
      error: 'Cannot start trip because no bus registration is assigned yet. Contact Depot Operations.',
    };
  }

  return { ok: true };
}

export function validateConductorTripComplete(params: {
  tripStatus: TripStatus;
  actualDeparture: string | null;
  actualArrival: string | null;
}): { ok: true } | { ok: false; code: string; error: string } {
  if (params.tripStatus === 'cancelled') {
    return {
      ok: false,
      code: 'TRIP_CANCELLED',
      error: 'Cancelled trips cannot be marked as completed.',
    };
  }
  if (params.tripStatus === 'completed' || params.actualArrival) {
    return {
      ok: false,
      code: 'TRIP_ALREADY_COMPLETED',
      error: 'Trip is already completed. Duplicate completion actions are blocked.',
    };
  }
  if (
    !params.actualDeparture &&
    params.tripStatus !== 'departed' &&
    params.tripStatus !== 'in_transit' &&
    params.tripStatus !== 'delayed'
  ) {
    return {
      ok: false,
      code: 'TRIP_NOT_STARTED',
      error: 'Start the trip before marking it as completed.',
    };
  }
  return { ok: true };
}

export function validateConductorStopAction(params: {
  tripStatus: TripStatus;
  eventType: string;
}): { ok: true; eventType: 'arrived' | 'departed' } | { ok: false; error: string } {
  if (params.tripStatus === 'cancelled' || params.tripStatus === 'completed') {
    return {
      ok: false,
      error: `Historical ${params.tripStatus} trip stop records cannot be modified by a conductor.`,
    };
  }
  if (params.eventType !== 'arrived' && params.eventType !== 'departed') {
    return {
      ok: false,
      error: 'Stop action must be either arrived or departed.',
    };
  }
  return { ok: true, eventType: params.eventType };
}

export function validateConductorGpsReading(params: {
  trackingState: string;
  latitude: unknown;
  longitude: unknown;
  accuracyMeters: unknown;
  speedKmph: unknown;
  headingDeg: unknown;
}):
  | {
      ok: true;
      trackingState: 'active' | 'paused' | 'permission_denied' | 'offline' | 'stopped';
      latitude: number | null;
      longitude: number | null;
      accuracyMeters: number | null;
      speedKmph: number | null;
      headingDeg: number | null;
    }
  | { ok: false; error: string } {
  const validStates = ['active', 'paused', 'permission_denied', 'offline', 'stopped'] as const;
  if (!validStates.includes(params.trackingState as (typeof validStates)[number])) {
    return { ok: false, error: 'Invalid GPS tracking state.' };
  }
  const trackingState = params.trackingState as (typeof validStates)[number];

  const lat =
    typeof params.latitude === 'number' && Number.isFinite(params.latitude)
      ? params.latitude
      : null;
  const lng =
    typeof params.longitude === 'number' && Number.isFinite(params.longitude)
      ? params.longitude
      : null;

  if (trackingState === 'active') {
    if (lat === null || lng === null) {
      return { ok: false, error: 'Active GPS update requires valid latitude and longitude.' };
    }
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return { ok: false, error: 'GPS coordinates are outside valid WGS-84 bounds.' };
    }
    if (lat === 0 && lng === 0) {
      return { ok: false, error: 'Invalid (0, 0) GPS coordinates rejected.' };
    }
  }

  const accuracyMeters =
    typeof params.accuracyMeters === 'number' &&
    Number.isFinite(params.accuracyMeters) &&
    params.accuracyMeters >= 0
      ? Math.round(params.accuracyMeters * 10) / 10
      : null;
  const speedKmph =
    typeof params.speedKmph === 'number' &&
    Number.isFinite(params.speedKmph) &&
    params.speedKmph >= 0 &&
    params.speedKmph <= 180
      ? Math.round(params.speedKmph * 10) / 10
      : null;
  const headingDeg =
    typeof params.headingDeg === 'number' &&
    Number.isFinite(params.headingDeg) &&
    params.headingDeg >= 0 &&
    params.headingDeg <= 360
      ? Math.round(params.headingDeg)
      : null;

  return {
    ok: true,
    trackingState,
    latitude: lat,
    longitude: lng,
    accuracyMeters,
    speedKmph,
    headingDeg,
  };
}

/**
 * Checks whether an active driver GPS stream would conflict with a conductor
 * attempting to broadcast for the same trip.
 */
export function checkGpsSourceConflict(params: {
  existingLocation: {
    is_active?: boolean;
    tracking_state?: string;
    active_source_role?: string | null;
    active_source_user_id?: string | null;
    updated_at?: string | null;
    gps_recorded_at?: string | null;
  } | null;
  conductorUserId: string;
  takeOverSource: boolean;
  nowMs?: number;
}): { conflict: false } | { conflict: true; activeSourceRole: string; lastUpdatedAt: string } {
  const existing = params.existingLocation;
  if (!existing || !existing.is_active || existing.tracking_state !== 'active') {
    return { conflict: false };
  }
  if (params.takeOverSource) {
    return { conflict: false };
  }

  const sourceRole = existing.active_source_role ?? 'driver';
  const sourceUserId = existing.active_source_user_id ?? null;

  // Same conductor continuing their own stream -> no conflict
  if (sourceRole === 'conductor' && (!sourceUserId || sourceUserId === params.conductorUserId)) {
    return { conflict: false };
  }

  const timestampStr = existing.updated_at ?? existing.gps_recorded_at ?? null;
  const tsMs = timestampStr ? Date.parse(timestampStr) : NaN;
  const nowMs = params.nowMs ?? Date.now();

  if (Number.isFinite(tsMs) && nowMs - tsMs <= DRIVER_GPS_ACTIVE_WINDOW_MS) {
    return {
      conflict: true,
      activeSourceRole: sourceRole,
      lastUpdatedAt: timestampStr as string,
    };
  }

  return { conflict: false };
}

export function validateConductorIncidentInput(body: {
  category?: unknown;
  description?: unknown;
  severity?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  locationLabel?: unknown;
}):
  | {
      ok: true;
      category: ConductorIncidentCategory;
      title: string;
      description: string;
      severity: 'low' | 'medium' | 'high' | 'critical';
      latitude: number | null;
      longitude: number | null;
      locationLabel: string | null;
    }
  | { ok: false; error: string } {
  const rawCategory = typeof body.category === 'string' ? body.category.trim() : '';
  if (!CONDUCTOR_INCIDENT_CATEGORIES.includes(rawCategory as ConductorIncidentCategory)) {
    return { ok: false, error: 'Select a valid operational incident category.' };
  }
  const category = rawCategory as ConductorIncidentCategory;

  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (description.length < 8 || description.length > 2500) {
    return {
      ok: false,
      error: 'Incident description must be between 8 and 2500 characters.',
    };
  }

  const defaultSeverity: Record<ConductorIncidentCategory, 'low' | 'medium' | 'high' | 'critical'> = {
    passenger_emergency: 'critical',
    vehicle_breakdown: 'high',
    route_obstruction: 'high',
    gps_failure: 'medium',
    traffic_congestion: 'medium',
    unexpected_delay: 'medium',
    other: 'low',
  };

  const validSeverities = ['low', 'medium', 'high', 'critical'] as const;
  const rawSeverity = typeof body.severity === 'string' ? body.severity.trim() : '';
  const severity = validSeverities.includes(rawSeverity as (typeof validSeverities)[number])
    ? (rawSeverity as 'low' | 'medium' | 'high' | 'critical')
    : defaultSeverity[category];

  const lat =
    typeof body.latitude === 'number' &&
    Number.isFinite(body.latitude) &&
    body.latitude >= -90 &&
    body.latitude <= 90 &&
    !(body.latitude === 0 && body.longitude === 0)
      ? body.latitude
      : null;
  const lng =
    typeof body.longitude === 'number' &&
    Number.isFinite(body.longitude) &&
    body.longitude >= -180 &&
    body.longitude <= 180 &&
    lat !== null
      ? body.longitude
      : null;

  const locationLabel =
    typeof body.locationLabel === 'string' && body.locationLabel.trim().length > 0
      ? body.locationLabel.trim().slice(0, 160)
      : null;

  const title = `${CONDUCTOR_INCIDENT_CATEGORY_LABELS[category]} Report`;

  return {
    ok: true,
    category,
    title,
    description,
    severity,
    latitude: lat,
    longitude: lng,
    locationLabel,
  };
}

export function validateConductorProfileUpdate(body: Record<string, unknown>):
  | { ok: true; phone: string | null }
  | { ok: false; error: string } {
  const forbiddenKeys = [
    'role',
    'role_id',
    'roleCode',
    'employee_code',
    'employeeCode',
    'status',
    'depot_id',
    'depotId',
    'division_id',
    'divisionId',
    'approved_by',
    'approved_at',
  ];

  for (const key of forbiddenKeys) {
    if (key in body && body[key] !== undefined) {
      return {
        ok: false,
        error: `Conductors are not permitted to modify protected staff field: ${key}.`,
      };
    }
  }

  const rawPhone = body.phone;
  if (rawPhone === null || rawPhone === undefined || rawPhone === '') {
    return { ok: true, phone: null };
  }
  if (typeof rawPhone !== 'string') {
    return { ok: false, error: 'Phone number must be a valid 10-digit mobile number.' };
  }

  const cleaned = rawPhone.replace(/[\s\-+]/g, '').replace(/^91(?=[6-9]\d{9}$)/, '');
  if (!/^[6-9][0-9]{9}$/.test(cleaned)) {
    return {
      ok: false,
      error: 'Enter a valid 10-digit Indian mobile number starting with 6–9.',
    };
  }

  return { ok: true, phone: cleaned };
}

/**
 * Extracts either a PNR (`MSRTC-...`) or QR verification code (`MSRTC-TKT-...`)
 * from a scanned QR payload (`MSRTC:V1:MSRTC-TKT-...`) or manual search text.
 */
export function parseTicketLookupInput(rawInput: string):
  | { kind: 'qr_code'; verificationCode: string }
  | { kind: 'pnr'; pnrNumber: string }
  | { kind: 'invalid' } {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 160) {
    return { kind: 'invalid' };
  }

  const upper = trimmed.toUpperCase();
  if (upper.startsWith('MSRTC:V1:')) {
    const code = upper.slice('MSRTC:V1:'.length).trim();
    if (/^MSRTC-TKT-[A-Z0-9-]+$/.test(code)) {
      return { kind: 'qr_code', verificationCode: code };
    }
    return { kind: 'invalid' };
  }
  if (/^MSRTC-TKT-[A-Z0-9-]+$/.test(upper)) {
    return { kind: 'qr_code', verificationCode: upper };
  }
  if (/^MSRTC-[A-Z0-9]{4,16}$/.test(upper)) {
    return { kind: 'pnr', pnrNumber: upper };
  }
  // Allow searching alphanumeric booking ref suffix or full PNR
  if (/^[A-Z0-9-]{4,32}$/.test(upper)) {
    return { kind: 'pnr', pnrNumber: upper };
  }
  return { kind: 'invalid' };
}
