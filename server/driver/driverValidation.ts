import type { TripStatus } from '../../src/types/database.ts';
import type {
  DriverDisplayTripStatus,
  DriverIncidentCategory,
  VehicleInspectionChecklistInput,
  VehicleInspectionOverallStatus,
} from '../../src/types/driver.ts';

export const DRIVER_INCIDENT_CATEGORIES: readonly DriverIncidentCategory[] = [
  'engine_problem',
  'brake_problem',
  'tyre_problem',
  'electrical_problem',
  'accident_road_incident',
  'traffic_problem',
  'route_obstruction',
  'gps_problem',
  'other',
] as const;

export const DRIVER_INCIDENT_CATEGORY_LABELS: Record<DriverIncidentCategory, string> = {
  engine_problem: 'Engine Problem',
  brake_problem: 'Brake Problem',
  tyre_problem: 'Tyre Problem',
  electrical_problem: 'Electrical Problem',
  accident_road_incident: 'Accident or Road Incident',
  traffic_problem: 'Traffic Problem',
  route_obstruction: 'Route Obstruction',
  gps_problem: 'GPS Problem',
  other: 'Other',
};

export const VEHICLE_INSPECTION_ITEM_LABELS: Record<
  keyof VehicleInspectionChecklistInput,
  string
> = {
  brakesOk: 'Brakes',
  tyresOk: 'Tyres',
  headlightsOk: 'Headlights',
  indicatorsOk: 'Indicators',
  mirrorsOk: 'Mirrors',
  hornOk: 'Horn',
  doorsOk: 'Doors',
  emergencyEquipmentOk: 'Emergency Equipment',
  fuelLevelOk: 'Fuel Level',
  generalConditionOk: 'General Vehicle Condition',
};

export const CONDUCTOR_GPS_ACTIVE_WINDOW_MS = 2 * 60_000;

export function getTodayIsoDateIst(nowMs: number = Date.now()): string {
  const ist = new Date(nowMs + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

/**
 * Maps database trip state into the 6 Driver Dashboard display statuses:
 * upcoming | ready_to_start | in_progress | delayed | completed | cancelled
 */
export function resolveDriverDisplayStatus(params: {
  tripStatus: TripStatus;
  journeyDate: string;
  scheduledDeparture: string;
  todayIst?: string;
  nowMs?: number;
}): DriverDisplayTripStatus {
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
        return 'upcoming';
      }
      if (params.journeyDate === todayIst) {
        const depMs = Date.parse(params.scheduledDeparture);
        if (Number.isFinite(depMs) && depMs - nowMs <= 90 * 60_000) {
          return 'ready_to_start';
        }
        return 'upcoming';
      }
      return 'ready_to_start';
    }
    default:
      return 'upcoming';
  }
}

export function validateDriverTripStart(params: {
  tripStatus: TripStatus;
  journeyDate: string;
  actualDeparture: string | null;
  busId: string | null;
  latestInspectionStatus?: VehicleInspectionOverallStatus | null;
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
      error: 'This trip is already completed and locked in trip history.',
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
      error: 'This trip has already been started. Duplicate start actions are blocked.',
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
  if (params.latestInspectionStatus === 'problem_reported') {
    return {
      ok: false,
      code: 'UNRESOLVED_VEHICLE_SAFETY_ISSUE',
      error:
        'A vehicle safety problem was reported during pre-trip inspection. Complete a cleared safety check or obtain a replacement bus from Depot Operations before starting.',
    };
  }

  return { ok: true };
}

export function validateDriverTripComplete(params: {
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
      error: 'Trip is already completed. Duplicate end-trip actions are blocked.',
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
      error: 'Start the trip before ending it.',
    };
  }
  return { ok: true };
}

export function validateDriverGpsReading(params: {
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
 * Checks whether an active Conductor GPS stream would conflict with a Driver
 * attempting to broadcast for the same trip without explicit source selection.
 */
export function checkDriverGpsSourceConflict(params: {
  existingLocation: {
    is_active?: boolean;
    tracking_state?: string;
    active_source_role?: string | null;
    active_source_user_id?: string | null;
    updated_at?: string | null;
    gps_recorded_at?: string | null;
  } | null;
  driverUserId: string;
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

  // Same driver continuing their own stream -> no conflict
  if (sourceRole === 'driver' && (!sourceUserId || sourceUserId === params.driverUserId)) {
    return { conflict: false };
  }

  const timestampStr = existing.updated_at ?? existing.gps_recorded_at ?? null;
  const tsMs = timestampStr ? Date.parse(timestampStr) : NaN;
  const nowMs = params.nowMs ?? Date.now();

  if (Number.isFinite(tsMs) && nowMs - tsMs <= CONDUCTOR_GPS_ACTIVE_WINDOW_MS) {
    return {
      conflict: true,
      activeSourceRole: sourceRole,
      lastUpdatedAt: timestampStr as string,
    };
  }

  return { conflict: false };
}

export function validateVehicleInspectionInput(body: {
  brakesOk?: unknown;
  tyresOk?: unknown;
  headlightsOk?: unknown;
  indicatorsOk?: unknown;
  mirrorsOk?: unknown;
  hornOk?: unknown;
  doorsOk?: unknown;
  emergencyEquipmentOk?: unknown;
  fuelLevelOk?: unknown;
  generalConditionOk?: unknown;
  overallStatus?: unknown;
  notes?: unknown;
}):
  | {
      ok: true;
      checklist: VehicleInspectionChecklistInput;
      overallStatus: VehicleInspectionOverallStatus;
      failedItems: string[];
      notes: string | null;
    }
  | { ok: false; error: string } {
  const keys: Array<keyof VehicleInspectionChecklistInput> = [
    'brakesOk',
    'tyresOk',
    'headlightsOk',
    'indicatorsOk',
    'mirrorsOk',
    'hornOk',
    'doorsOk',
    'emergencyEquipmentOk',
    'fuelLevelOk',
    'generalConditionOk',
  ];

  const checklist = {} as VehicleInspectionChecklistInput;
  const failedItems: string[] = [];

  for (const key of keys) {
    const val = body[key];
    if (typeof val !== 'boolean') {
      return {
        ok: false,
        error: `Please inspect and mark "${VEHICLE_INSPECTION_ITEM_LABELS[key]}" before submitting.`,
      };
    }
    checklist[key] = val;
    if (!val) {
      failedItems.push(VEHICLE_INSPECTION_ITEM_LABELS[key]);
    }
  }

  const rawStatus = typeof body.overallStatus === 'string' ? body.overallStatus.trim() : '';
  if (rawStatus !== 'ready' && rawStatus !== 'problem_reported') {
    return {
      ok: false,
      error: 'Select either "Vehicle Ready" or "Report Vehicle Problem".',
    };
  }

  // Critical safety rule: never allow falsely clearing unresolved safety failures
  if (rawStatus === 'ready' && failedItems.length > 0) {
    return {
      ok: false,
      error: `Cannot mark Vehicle Ready while safety items failed: ${failedItems.join(', ')}. Use "Report Vehicle Problem" to alert Depot Operations.`,
    };
  }

  const notes =
    typeof body.notes === 'string' && body.notes.trim().length > 0
      ? body.notes.trim().slice(0, 1500)
      : null;

  if (rawStatus === 'problem_reported' && failedItems.length === 0 && !notes) {
    return {
      ok: false,
      error: 'Specify which safety item failed or describe the vehicle issue in remarks.',
    };
  }

  return {
    ok: true,
    checklist,
    overallStatus: rawStatus,
    failedItems,
    notes,
  };
}

export function validateDriverIncidentInput(body: {
  category?: unknown;
  description?: unknown;
  severity?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  locationLabel?: unknown;
}):
  | {
      ok: true;
      category: DriverIncidentCategory;
      title: string;
      description: string;
      severity: 'low' | 'medium' | 'high' | 'critical';
      latitude: number | null;
      longitude: number | null;
      locationLabel: string | null;
    }
  | { ok: false; error: string } {
  const rawCategory = typeof body.category === 'string' ? body.category.trim() : '';
  if (!DRIVER_INCIDENT_CATEGORIES.includes(rawCategory as DriverIncidentCategory)) {
    return { ok: false, error: 'Select a valid vehicle or road issue category.' };
  }
  const category = rawCategory as DriverIncidentCategory;

  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (description.length < 8 || description.length > 2500) {
    return {
      ok: false,
      error: 'Issue description must be between 8 and 2500 characters.',
    };
  }

  const defaultSeverity: Record<DriverIncidentCategory, 'low' | 'medium' | 'high' | 'critical'> = {
    accident_road_incident: 'critical',
    brake_problem: 'critical',
    engine_problem: 'high',
    tyre_problem: 'high',
    electrical_problem: 'high',
    route_obstruction: 'high',
    gps_problem: 'medium',
    traffic_problem: 'medium',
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

  const title = `${DRIVER_INCIDENT_CATEGORY_LABELS[category]} Report`;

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

export function validateDriverProfileUpdate(body: Record<string, unknown>):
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
        error: `Drivers are not permitted to modify protected staff field: ${key}.`,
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
