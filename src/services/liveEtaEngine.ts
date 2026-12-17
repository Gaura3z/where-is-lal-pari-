import type {
  DelayStatus,
  GpsValidationResult,
  LiveTripEtaEvaluation,
  LiveTripEvaluationInput,
  OrderedRouteStopInput,
  RouteProgressStopItem,
  RouteStopProgressStatus,
  StaffLiveEtaSummary,
  UpcomingStopArrivalPrediction,
} from '../types/liveEta.ts';
import type { TripStatus, TripStopEventRecord } from '../types/database.ts';

export const GPS_STALE_THRESHOLD_SECONDS = 180; // 3 minutes
export const GPS_UNAVAILABLE_THRESHOLD_SECONDS = 600; // 10 minutes
export const MAX_FUTURE_CLOCK_DRIFT_SECONDS = 300; // 5 minutes
export const MAX_ACCEPTABLE_GPS_ACCURACY_METERS = 2500;
export const ROUTE_DEVIATION_THRESHOLD_KM = 5;
export const STOP_ARRIVAL_RADIUS_KM = 0.6;
export const ON_TIME_LATE_TOLERANCE_MINUTES = 5;
export const DEFAULT_FALLBACK_BUS_SPEED_KMPH = 40;
export const LIVE_LOCATION_UNAVAILABLE_MESSAGE =
  'Live location temporarily unavailable.';

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function isValidCoordinatePair(
  latitude: number | null | undefined,
  longitude: number | null | undefined
): boolean {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') {
    return false;
  }
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return false;
  }
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return false;
  }
  // Reject Null-Island (0, 0) default uninitialized coordinates
  if (Math.abs(latitude) < 0.0001 && Math.abs(longitude) < 0.0001) {
    return false;
  }
  return true;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Computes shortest distance in km from point P to segment AB using a local
 * equirectangular tangent projection centered at A (accurate for bus corridors).
 */
export function distancePointToSegmentKm(
  pLat: number,
  pLng: number,
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number
): { distanceKm: number; fractionAlongSegment: number } {
  const cosLat = Math.cos(toRadians((aLat + bLat) / 2));
  const kmPerDegLat = 111.32;
  const kmPerDegLng = 111.32 * cosLat;

  const ax = 0;
  const ay = 0;
  const bx = (bLng - aLng) * kmPerDegLng;
  const by = (bLat - aLat) * kmPerDegLat;
  const px = (pLng - aLng) * kmPerDegLng;
  const py = (pLat - aLat) * kmPerDegLat;

  const segLenSq = bx * bx + by * by;
  if (segLenSq < 1e-9) {
    return {
      distanceKm: haversineDistanceKm(pLat, pLng, aLat, aLng),
      fractionAlongSegment: 0,
    };
  }

  const rawT = ((px - ax) * bx + (py - ay) * by) / segLenSq;
  const t = Math.max(0, Math.min(1, rawT));
  const projLat = aLat + (bLat - aLat) * t;
  const projLng = aLng + (bLng - aLng) * t;

  return {
    distanceKm: haversineDistanceKm(pLat, pLng, projLat, projLng),
    fractionAlongSegment: t,
  };
}

function parseIsoMs(iso: string | null | undefined): number | null {
  if (!iso) {
    return null;
  }
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function classifyDelayStatus(
  delayMinutes: number | null,
  hasValidLiveBasis: boolean,
  tripStatus: TripStatus,
  hasScheduleInformation: boolean
): DelayStatus {
  if (tripStatus === 'cancelled') {
    return 'CANCELLED';
  }
  if (!hasScheduleInformation) {
    return 'SCHEDULE_UNAVAILABLE';
  }
  if (!hasValidLiveBasis || delayMinutes === null || !Number.isFinite(delayMinutes)) {
    return 'LOCATION_UNAVAILABLE';
  }
  if (delayMinutes < 0) {
    return 'AHEAD_OF_SCHEDULE';
  }
  if (delayMinutes <= ON_TIME_LATE_TOLERANCE_MINUTES) {
    return 'ON_TIME';
  }
  return 'DELAYED';
}

export function formatDelayStatusLabel(status: DelayStatus): string {
  switch (status) {
    case 'ON_TIME':
      return 'ON TIME';
    case 'DELAYED':
      return 'DELAYED';
    case 'AHEAD_OF_SCHEDULE':
      return 'AHEAD OF SCHEDULE';
    case 'LOCATION_UNAVAILABLE':
      return 'LOCATION UNAVAILABLE';
    case 'CANCELLED':
      return 'TRIP CANCELLED';
    case 'SCHEDULE_UNAVAILABLE':
      return 'SCHEDULE UNAVAILABLE';
  }
}

export function formatDelayMinutesSummary(
  delayMinutes: number | null,
  status: DelayStatus
): string {
  if (status === 'CANCELLED') {
    return 'Trip cancelled';
  }
  if (status === 'SCHEDULE_UNAVAILABLE') {
    return 'Schedule unavailable';
  }
  if (status === 'LOCATION_UNAVAILABLE' || delayMinutes === null) {
    return 'Delay unavailable';
  }
  if (delayMinutes === 0) {
    return 'On schedule (0 min)';
  }
  if (delayMinutes < 0) {
    return `${Math.abs(delayMinutes)} min early`;
  }
  if (delayMinutes <= ON_TIME_LATE_TOLERANCE_MINUTES) {
    return `+${delayMinutes} min (within 5 min tolerance)`;
  }
  return `${delayMinutes} min late`;
}

export function validateGpsTelemetry(
  input: Pick<LiveTripEvaluationInput, 'tripStatus' | 'busId' | 'liveLocation' | 'stops'>,
  nowMs: number = Date.now()
): GpsValidationResult {
  if (input.tripStatus === 'cancelled') {
    return {
      isValidLive: false,
      isRouteDeviated: false,
      state: 'trip_inactive',
      reason: 'Trip has been cancelled.',
      publicMessage: 'Trip cancelled by depot operations.',
      ageSeconds: null,
      deviationDistanceKm: null,
    };
  }

  if (input.tripStatus === 'completed') {
    return {
      isValidLive: false,
      isRouteDeviated: false,
      state: 'trip_inactive',
      reason: 'Trip has already completed.',
      publicMessage: 'Trip completed.',
      ageSeconds: null,
      deviationDistanceKm: null,
    };
  }

  const gps = input.liveLocation;
  if (!gps) {
    return {
      isValidLive: false,
      isRouteDeviated: false,
      state: 'unavailable',
      reason: 'No GPS telemetry received from assigned driver device.',
      publicMessage: LIVE_LOCATION_UNAVAILABLE_MESSAGE,
      ageSeconds: null,
      deviationDistanceKm: null,
    };
  }

  if (!input.busId || gps.bus_id !== input.busId) {
    return {
      isValidLive: false,
      isRouteDeviated: false,
      state: 'bus_reassigned',
      reason:
        'Bus assignment changed after the last GPS ping; previous vehicle telemetry is discarded.',
      publicMessage: LIVE_LOCATION_UNAVAILABLE_MESSAGE,
      ageSeconds: null,
      deviationDistanceKm: null,
    };
  }

  if (gps.tracking_state === 'permission_denied') {
    return {
      isValidLive: false,
      isRouteDeviated: false,
      state: 'permission_denied',
      reason: 'Driver mobile device denied GPS location permission.',
      publicMessage: LIVE_LOCATION_UNAVAILABLE_MESSAGE,
      ageSeconds: null,
      deviationDistanceKm: null,
    };
  }

  if (gps.tracking_state === 'offline') {
    return {
      isValidLive: false,
      isRouteDeviated: false,
      state: 'device_offline',
      reason: 'Driver device is offline or switched off.',
      publicMessage: LIVE_LOCATION_UNAVAILABLE_MESSAGE,
      ageSeconds: null,
      deviationDistanceKm: null,
    };
  }

  if (gps.tracking_state !== 'active' || !gps.is_active) {
    return {
      isValidLive: false,
      isRouteDeviated: false,
      state: 'unavailable',
      reason: `Driver GPS tracking is currently ${gps.tracking_state}.`,
      publicMessage: LIVE_LOCATION_UNAVAILABLE_MESSAGE,
      ageSeconds: null,
      deviationDistanceKm: null,
    };
  }

  const recordedMs = parseIsoMs(gps.gps_recorded_at);
  if (recordedMs === null) {
    return {
      isValidLive: false,
      isRouteDeviated: false,
      state: 'unavailable',
      reason: 'GPS update timestamp is invalid or missing.',
      publicMessage: LIVE_LOCATION_UNAVAILABLE_MESSAGE,
      ageSeconds: null,
      deviationDistanceKm: null,
    };
  }

  const ageSeconds = Math.round((nowMs - recordedMs) / 1000);
  if (ageSeconds < -MAX_FUTURE_CLOCK_DRIFT_SECONDS) {
    return {
      isValidLive: false,
      isRouteDeviated: false,
      state: 'invalid_coordinates',
      reason: 'GPS timestamp is invalid (excessive future device clock skew).',
      publicMessage: LIVE_LOCATION_UNAVAILABLE_MESSAGE,
      ageSeconds,
      deviationDistanceKm: null,
    };
  }

  if (ageSeconds > GPS_UNAVAILABLE_THRESHOLD_SECONDS) {
    return {
      isValidLive: false,
      isRouteDeviated: false,
      state: 'unavailable',
      reason: `Last GPS ping is ${Math.floor(ageSeconds / 60)} minutes old (device offline or switched off).`,
      publicMessage: LIVE_LOCATION_UNAVAILABLE_MESSAGE,
      ageSeconds,
      deviationDistanceKm: null,
    };
  }

  if (ageSeconds > GPS_STALE_THRESHOLD_SECONDS) {
    return {
      isValidLive: false,
      isRouteDeviated: false,
      state: 'stale',
      reason: `Last GPS ping is outdated (${Math.floor(ageSeconds / 60)}m ${ageSeconds % 60}s ago).`,
      publicMessage: LIVE_LOCATION_UNAVAILABLE_MESSAGE,
      ageSeconds,
      deviationDistanceKm: null,
    };
  }

  if (!isValidCoordinatePair(gps.latitude, gps.longitude)) {
    return {
      isValidLive: false,
      isRouteDeviated: false,
      state: 'invalid_coordinates',
      reason: 'GPS coordinates are missing or outside valid WGS-84 bounds.',
      publicMessage: LIVE_LOCATION_UNAVAILABLE_MESSAGE,
      ageSeconds,
      deviationDistanceKm: null,
    };
  }

  if (
    typeof gps.accuracy_meters === 'number' &&
    gps.accuracy_meters > MAX_ACCEPTABLE_GPS_ACCURACY_METERS
  ) {
    return {
      isValidLive: false,
      isRouteDeviated: false,
      state: 'invalid_coordinates',
      reason: `GPS signal accuracy is too low (${Math.round(gps.accuracy_meters)}m).`,
      publicMessage: LIVE_LOCATION_UNAVAILABLE_MESSAGE,
      ageSeconds,
      deviationDistanceKm: null,
    };
  }

  // Check route corridor deviation if route stops have valid coordinates
  const geoStops = [...input.stops]
    .sort((a, b) => a.stop_sequence - b.stop_sequence)
    .filter((stop) => isValidCoordinatePair(stop.latitude, stop.longitude));

  let minCorridorDistKm: number | null = null;
  if (geoStops.length >= 2 && gps.latitude !== null && gps.longitude !== null) {
    minCorridorDistKm = Number.POSITIVE_INFINITY;
    for (let i = 0; i < geoStops.length - 1; i += 1) {
      const a = geoStops[i];
      const b = geoStops[i + 1];
      const { distanceKm } = distancePointToSegmentKm(
        gps.latitude,
        gps.longitude,
        a.latitude as number,
        a.longitude as number,
        b.latitude as number,
        b.longitude as number
      );
      if (distanceKm < minCorridorDistKm) {
        minCorridorDistKm = distanceKm;
      }
    }
  } else if (geoStops.length === 1 && gps.latitude !== null && gps.longitude !== null) {
    minCorridorDistKm = haversineDistanceKm(
      gps.latitude,
      gps.longitude,
      geoStops[0].latitude as number,
      geoStops[0].longitude as number
    );
  }

  if (
    minCorridorDistKm !== null &&
    Number.isFinite(minCorridorDistKm) &&
    minCorridorDistKm > ROUTE_DEVIATION_THRESHOLD_KM
  ) {
    const roundedDist = Math.round(minCorridorDistKm * 10) / 10;
    return {
      isValidLive: true,
      isRouteDeviated: true,
      state: 'route_deviation',
      reason: `Bus is ${roundedDist} km away from the scheduled route corridor.`,
      publicMessage: `Possible route deviation (${roundedDist} km off corridor).`,
      ageSeconds: Math.max(0, ageSeconds),
      deviationDistanceKm: roundedDist,
    };
  }

  return {
    isValidLive: true,
    isRouteDeviated: false,
    state: 'valid',
    reason: 'Live GPS telemetry verified.',
    publicMessage: 'Live GPS active',
    ageSeconds: Math.max(0, ageSeconds),
    deviationDistanceKm:
      minCorridorDistKm !== null && Number.isFinite(minCorridorDistKm)
        ? Math.round(minCorridorDistKm * 100) / 100
        : null,
  };
}

function buildStopCumulativeDistances(
  orderedStops: OrderedRouteStopInput[],
  routeDistanceKm: number | null
): Array<number | null> {
  if (orderedStops.length === 0) {
    return [];
  }

  // Prefer explicit distance_from_origin_km when present
  const hasExplicitDistances = orderedStops.some(
    (s) => typeof s.distance_from_origin_km === 'number' && s.distance_from_origin_km > 0
  );

  if (hasExplicitDistances) {
    return orderedStops.map((stop, index) => {
      if (typeof stop.distance_from_origin_km === 'number') {
        return Math.max(0, stop.distance_from_origin_km);
      }
      if (index === 0) {
        return 0;
      }
      return null;
    });
  }

  // Otherwise derive cumulative distances from stop GPS coordinates when all stops have them
  const allHaveCoords = orderedStops.every((s) =>
    isValidCoordinatePair(s.latitude, s.longitude)
  );
  if (allHaveCoords) {
    const cumulative: number[] = [0];
    for (let i = 1; i < orderedStops.length; i += 1) {
      const prev = orderedStops[i - 1];
      const curr = orderedStops[i];
      const leg = haversineDistanceKm(
        prev.latitude as number,
        prev.longitude as number,
        curr.latitude as number,
        curr.longitude as number
      );
      cumulative.push(Math.round((cumulative[i - 1] + leg) * 100) / 100);
    }
    return cumulative;
  }

  // Fallback: proportional split of routeDistanceKm across stops
  if (typeof routeDistanceKm === 'number' && routeDistanceKm > 0 && orderedStops.length > 1) {
    return orderedStops.map((_, idx) =>
      Math.round(((routeDistanceKm * idx) / (orderedStops.length - 1)) * 100) / 100
    );
  }

  return orderedStops.map((_, idx) => (idx === 0 ? 0 : null));
}

function computeStopScheduledArrivalMs(
  orderedStops: OrderedRouteStopInput[],
  cumulativeDistances: Array<number | null>,
  scheduledDepartureMs: number | null,
  scheduledArrivalMs: number | null
): Array<number | null> {
  if (scheduledDepartureMs === null || orderedStops.length === 0) {
    return orderedStops.map(() => null);
  }

  const totalDurationMs =
    scheduledArrivalMs !== null && scheduledArrivalMs > scheduledDepartureMs
      ? scheduledArrivalMs - scheduledDepartureMs
      : null;

  const lastDistance = cumulativeDistances[cumulativeDistances.length - 1];

  return orderedStops.map((stop, idx) => {
    if (
      typeof stop.scheduled_offset_minutes === 'number' &&
      stop.scheduled_offset_minutes >= 0
    ) {
      return scheduledDepartureMs + stop.scheduled_offset_minutes * 60_000;
    }

    if (idx === 0) {
      return scheduledDepartureMs;
    }
    if (idx === orderedStops.length - 1 && scheduledArrivalMs !== null) {
      return scheduledArrivalMs;
    }

    const stopDist = cumulativeDistances[idx];
    if (
      totalDurationMs !== null &&
      typeof stopDist === 'number' &&
      typeof lastDistance === 'number' &&
      lastDistance > 0
    ) {
      return Math.round(scheduledDepartureMs + (stopDist / lastDistance) * totalDurationMs);
    }

    if (totalDurationMs !== null && orderedStops.length > 1) {
      return Math.round(
        scheduledDepartureMs + (idx / (orderedStops.length - 1)) * totalDurationMs
      );
    }

    return null;
  });
}

function computeEffectiveSpeedKmph(
  gpsSpeedKmph: number | null | undefined,
  totalDistanceKm: number | null,
  scheduledDepartureMs: number | null,
  scheduledArrivalMs: number | null
): number {
  let scheduleSpeedKmph = DEFAULT_FALLBACK_BUS_SPEED_KMPH;
  if (
    typeof totalDistanceKm === 'number' &&
    totalDistanceKm > 0 &&
    scheduledDepartureMs !== null &&
    scheduledArrivalMs !== null &&
    scheduledArrivalMs > scheduledDepartureMs
  ) {
    const durationHours = (scheduledArrivalMs - scheduledDepartureMs) / 3_600_000;
    if (durationHours > 0) {
      const derived = totalDistanceKm / durationHours;
      scheduleSpeedKmph = Math.max(20, Math.min(72, derived));
    }
  }

  if (typeof gpsSpeedKmph === 'number' && Number.isFinite(gpsSpeedKmph)) {
    if (gpsSpeedKmph >= 8 && gpsSpeedKmph <= 110) {
      // Blend live speed with corridor schedule speed for realistic ETA stability
      const blended = gpsSpeedKmph * 0.65 + scheduleSpeedKmph * 0.35;
      return Math.round(Math.max(15, Math.min(85, blended)) * 10) / 10;
    }
    if (gpsSpeedKmph >= 0 && gpsSpeedKmph < 8) {
      // Bus is momentarily paused at stand or traffic; keep conservative schedule pace
      return Math.round(Math.max(15, scheduleSpeedKmph * 0.85) * 10) / 10;
    }
  }

  return Math.round(scheduleSpeedKmph * 10) / 10;
}

export function evaluateTripLiveEta(
  input: LiveTripEvaluationInput,
  nowMs: number = Date.now()
): LiveTripEtaEvaluation {
  const orderedStops = [...input.stops].sort(
    (a, b) => a.stop_sequence - b.stop_sequence
  );
  const warnings: string[] = [];

  const scheduledDepartureMs = parseIsoMs(input.scheduledDeparture);
  const scheduledArrivalMs = parseIsoMs(input.scheduledArrival);
  const hasScheduleInformation =
    scheduledDepartureMs !== null &&
    scheduledArrivalMs !== null &&
    scheduledArrivalMs > scheduledDepartureMs &&
    orderedStops.length > 0;

  if (!hasScheduleInformation) {
    warnings.push('Schedule timing or stop sequence information is incomplete.');
  }

  const cumulativeDistances = buildStopCumulativeDistances(
    orderedStops,
    input.routeDistanceKm
  );
  const totalRouteDistanceKm =
    cumulativeDistances.length > 0 &&
    typeof cumulativeDistances[cumulativeDistances.length - 1] === 'number'
      ? (cumulativeDistances[cumulativeDistances.length - 1] as number)
      : input.routeDistanceKm;

  const stopScheduledMs = computeStopScheduledArrivalMs(
    orderedStops,
    cumulativeDistances,
    scheduledDepartureMs,
    scheduledArrivalMs
  );

  // Map confirmed stop events by route_stop_id
  const eventByStopId = new Map<string, TripStopEventRecord>();
  for (const evt of input.stopEvents) {
    eventByStopId.set(evt.route_stop_id, evt);
  }

  // Highest confirmed stop index
  let highestConfirmedStopIdx = -1;
  let lastConfirmedEvent: TripStopEventRecord | null = null;
  for (let i = 0; i < orderedStops.length; i += 1) {
    const evt = eventByStopId.get(orderedStops[i].route_stop_id);
    if (evt && (evt.event_type === 'arrived' || evt.event_type === 'departed')) {
      highestConfirmedStopIdx = i;
      lastConfirmedEvent = evt;
    }
  }

  const gpsValidation = validateGpsTelemetry(input, nowMs);
  if (gpsValidation.state === 'bus_reassigned') {
    warnings.push(
      'Bus assignment changed for this trip. Waiting for live GPS from the newly assigned bus.'
    );
  } else if (gpsValidation.state === 'permission_denied') {
    warnings.push('Driver device location permission is disabled.');
  } else if (gpsValidation.state === 'device_offline') {
    warnings.push('Driver device is currently offline or switched off.');
  } else if (gpsValidation.state === 'stale') {
    warnings.push('GPS update is outdated; previous coordinates are hidden.');
  } else if (gpsValidation.isRouteDeviated) {
    warnings.push(gpsValidation.reason);
  }

  // Determine selected boarding & destination stop indices
  const selectedBoardingIdx = input.selectedBoardingStopId
    ? orderedStops.findIndex((s) => s.route_stop_id === input.selectedBoardingStopId)
    : -1;
  const selectedDestinationIdx = input.selectedDestinationStopId
    ? orderedStops.findIndex((s) => s.route_stop_id === input.selectedDestinationStopId)
    : -1;

  // Locate bus along route when GPS is valid & live
  let currentStopIdx = -1; // Bus is currently AT this stop
  let lastPassedStopIdx = highestConfirmedStopIdx; // Bus has passed up to this stop
  let currentProgressKm: number | null = null;
  let currentLocationLabel = LIVE_LOCATION_UNAVAILABLE_MESSAGE;
  let effectiveSpeedKmph: number | null = null;

  if (input.tripStatus === 'cancelled') {
    currentLocationLabel = 'Trip cancelled';
  } else if (input.tripStatus === 'completed') {
    currentLocationLabel =
      orderedStops.length > 0
        ? `Completed at ${orderedStops[orderedStops.length - 1].stand_name}`
        : 'Trip completed';
    lastPassedStopIdx = orderedStops.length - 1;
  } else if (
    gpsValidation.isValidLive &&
    input.liveLocation &&
    input.liveLocation.latitude !== null &&
    input.liveLocation.longitude !== null
  ) {
    const lat = input.liveLocation.latitude;
    const lng = input.liveLocation.longitude;

    effectiveSpeedKmph = computeEffectiveSpeedKmph(
      input.liveLocation.speed_kmph,
      totalRouteDistanceKm,
      scheduledDepartureMs,
      scheduledArrivalMs
    );

    // Build indices of stops with valid coordinates
    const geoIndices: number[] = [];
    for (let i = 0; i < orderedStops.length; i += 1) {
      if (isValidCoordinatePair(orderedStops[i].latitude, orderedStops[i].longitude)) {
        geoIndices.push(i);
      }
    }

    if (geoIndices.length > 0) {
      // First check if bus is directly at any stop (within STOP_ARRIVAL_RADIUS_KM)
      let nearestStopIdx = geoIndices[0];
      let nearestStopDistKm = Number.POSITIVE_INFINITY;
      for (const idx of geoIndices) {
        const stop = orderedStops[idx];
        const dist = haversineDistanceKm(
          lat,
          lng,
          stop.latitude as number,
          stop.longitude as number
        );
        if (dist < nearestStopDistKm) {
          nearestStopDistKm = dist;
          nearestStopIdx = idx;
        }
      }

      if (nearestStopDistKm <= STOP_ARRIVAL_RADIUS_KM) {
        currentStopIdx = Math.max(nearestStopIdx, highestConfirmedStopIdx);
        lastPassedStopIdx = Math.max(currentStopIdx - 1, highestConfirmedStopIdx - 1);
        const stopAt = orderedStops[currentStopIdx];
        currentProgressKm = cumulativeDistances[currentStopIdx];
        currentLocationLabel = `At ${stopAt.stand_name}`;
      } else if (geoIndices.length >= 2) {
        // Project onto best route segment (preferring segments at or after confirmed stops)
        let bestSegStartIdx = geoIndices[0];
        let bestSegEndIdx = geoIndices[1];
        let bestSegDist = Number.POSITIVE_INFINITY;
        let bestFraction = 0;

        for (let g = 0; g < geoIndices.length - 1; g += 1) {
          const iA = geoIndices[g];
          const iB = geoIndices[g + 1];
          if (iB < highestConfirmedStopIdx) {
            continue;
          }
          const a = orderedStops[iA];
          const b = orderedStops[iB];
          const proj = distancePointToSegmentKm(
            lat,
            lng,
            a.latitude as number,
            a.longitude as number,
            b.latitude as number,
            b.longitude as number
          );
          if (proj.distanceKm < bestSegDist) {
            bestSegDist = proj.distanceKm;
            bestSegStartIdx = iA;
            bestSegEndIdx = iB;
            bestFraction = proj.fractionAlongSegment;
          }
        }

        lastPassedStopIdx = Math.max(bestSegStartIdx, highestConfirmedStopIdx);
        const distA = cumulativeDistances[bestSegStartIdx];
        const distB = cumulativeDistances[bestSegEndIdx];
        if (typeof distA === 'number' && typeof distB === 'number') {
          currentProgressKm =
            Math.round((distA + (distB - distA) * bestFraction) * 100) / 100;
        }

        const startStand = orderedStops[bestSegStartIdx].stand_name;
        const endStand = orderedStops[bestSegEndIdx].stand_name;
        if (gpsValidation.isRouteDeviated) {
          currentLocationLabel = `Off route near ${startStand} → ${endStand} (${gpsValidation.deviationDistanceKm} km deviation)`;
        } else {
          currentLocationLabel = `Between ${startStand} and ${endStand}`;
        }
      } else {
        // Only one stop has coordinates
        const singleStop = orderedStops[geoIndices[0]];
        currentLocationLabel = `${Math.round(nearestStopDistKm * 10) / 10} km from ${singleStop.stand_name}`;
      }
    } else if (highestConfirmedStopIdx >= 0) {
      // Bus stands don't have lat/lng yet, but GPS is live and a stop was confirmed
      const evt = lastConfirmedEvent;
      if (evt?.event_type === 'arrived' && !evt.departed_at) {
        currentStopIdx = highestConfirmedStopIdx;
        currentLocationLabel = `At ${orderedStops[currentStopIdx].stand_name}`;
      } else if (highestConfirmedStopIdx < orderedStops.length - 1) {
        currentLocationLabel = `Departed ${orderedStops[highestConfirmedStopIdx].stand_name} toward ${orderedStops[highestConfirmedStopIdx + 1].stand_name}`;
      } else {
        currentLocationLabel = `At ${orderedStops[highestConfirmedStopIdx].stand_name}`;
      }
      currentProgressKm = cumulativeDistances[highestConfirmedStopIdx];
    } else {
      currentLocationLabel = `Live GPS active (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
      currentProgressKm = 0;
    }
  } else {
    // GPS not valid/live — strictly do NOT show stale GPS coordinates
    currentLocationLabel = LIVE_LOCATION_UNAVAILABLE_MESSAGE;
    if (highestConfirmedStopIdx >= 0 && lastConfirmedEvent) {
      const evt = lastConfirmedEvent;
      if (evt.event_type === 'arrived' && !evt.departed_at) {
        currentStopIdx = highestConfirmedStopIdx;
      }
    }
  }

  // Reference timestamp for ETA projection
  const gpsRefMs =
    gpsValidation.isValidLive && input.liveLocation
      ? parseIsoMs(input.liveLocation.gps_recorded_at) ?? nowMs
      : null;

  // Build per-stop progress timeline with ETA & delay
  const routeProgress: RouteProgressStopItem[] = orderedStops.map((stop, idx) => {
    const evt = eventByStopId.get(stop.route_stop_id);
    const schedMs = stopScheduledMs[idx];
    const stopDistKm = cumulativeDistances[idx];
    const isConfirmedStop = Boolean(
      evt && (evt.event_type === 'arrived' || evt.event_type === 'departed')
    );

    let isCompleted = false;
    let isCurrent = false;

    if (input.tripStatus === 'completed') {
      isCompleted = true;
    } else if (input.tripStatus !== 'cancelled') {
      if (evt?.event_type === 'departed') {
        isCompleted = true;
      } else if (evt?.event_type === 'arrived' && !evt.departed_at) {
        if (idx < highestConfirmedStopIdx || (currentStopIdx > idx)) {
          isCompleted = true;
        } else {
          isCurrent = true;
        }
      } else if (currentStopIdx === idx) {
        isCurrent = true;
      } else if (
        (currentStopIdx >= 0 && idx < currentStopIdx) ||
        idx <= lastPassedStopIdx
      ) {
        isCompleted = true;
      }
    }

    // Calculate remaining distance & expected arrival for non-completed stops when GPS is valid
    let remainingDistanceKm: number | null = null;
    let expectedArrivalMs: number | null = null;
    let stopDelayMinutes: number | null = null;

    if (isCompleted) {
      remainingDistanceKm = 0;
      const actualMs = parseIsoMs(evt?.arrived_at ?? evt?.departed_at);
      if (actualMs !== null) {
        expectedArrivalMs = actualMs;
        if (schedMs !== null) {
          stopDelayMinutes = Math.round((actualMs - schedMs) / 60_000);
        }
      } else if (typeof evt?.delay_minutes === 'number') {
        stopDelayMinutes = evt.delay_minutes;
      }
    } else if (isCurrent) {
      remainingDistanceKm = 0;
      const actualMs = parseIsoMs(evt?.arrived_at) ?? gpsRefMs;
      expectedArrivalMs = actualMs;
      if (actualMs !== null && schedMs !== null) {
        stopDelayMinutes = Math.round((actualMs - schedMs) / 60_000);
      } else if (typeof evt?.delay_minutes === 'number') {
        stopDelayMinutes = evt.delay_minutes;
      }
    } else if (
      gpsValidation.isValidLive &&
      gpsRefMs !== null &&
      effectiveSpeedKmph !== null &&
      effectiveSpeedKmph > 0 &&
      input.tripStatus !== 'cancelled'
    ) {
      // Compute remaining distance along corridor or Haversine
      if (
        typeof stopDistKm === 'number' &&
        typeof currentProgressKm === 'number' &&
        stopDistKm >= currentProgressKm
      ) {
        remainingDistanceKm = Math.round((stopDistKm - currentProgressKm) * 10) / 10;
      } else if (
        input.liveLocation &&
        isValidCoordinatePair(input.liveLocation.latitude, input.liveLocation.longitude) &&
        isValidCoordinatePair(stop.latitude, stop.longitude)
      ) {
        // Road factor 1.18 applied to straight-line Haversine when corridor distance is missing
        const directKm = haversineDistanceKm(
          input.liveLocation.latitude as number,
          input.liveLocation.longitude as number,
          stop.latitude as number,
          stop.longitude as number
        );
        remainingDistanceKm = Math.round(directKm * 1.18 * 10) / 10;
      }

      if (remainingDistanceKm !== null) {
        const travelMs = (remainingDistanceKm / effectiveSpeedKmph) * 3_600_000;
        expectedArrivalMs = Math.max(nowMs, Math.round(gpsRefMs + travelMs));
        if (schedMs !== null) {
          stopDelayMinutes = Math.round((expectedArrivalMs - schedMs) / 60_000);
        }
      }
    }

    let status: RouteStopProgressStatus;
    if (isCompleted) {
      status = 'completed';
    } else if (isCurrent) {
      status = 'current';
    } else if (
      gpsValidation.isValidLive &&
      stopDelayMinutes !== null &&
      stopDelayMinutes > ON_TIME_LATE_TOLERANCE_MINUTES
    ) {
      status = 'delayed';
    } else {
      status = 'upcoming';
    }

    return {
      routeStopId: stop.route_stop_id,
      busStandId: stop.bus_stand_id,
      standCode: stop.stand_code,
      standName: stop.stand_name,
      city: stop.city,
      stopSequence: stop.stop_sequence,
      distanceFromOriginKm: stopDistKm,
      remainingDistanceKm,
      scheduledArrivalTime: schedMs !== null ? new Date(schedMs).toISOString() : null,
      expectedArrivalTime:
        expectedArrivalMs !== null ? new Date(expectedArrivalMs).toISOString() : null,
      actualArrivedAt: evt?.arrived_at ?? null,
      actualDepartedAt: evt?.departed_at ?? null,
      delayMinutes: stopDelayMinutes,
      status,
      isConfirmedStop,
      confirmedBy: evt?.confirmed_by ?? null,
      isSelectedBoarding: idx === selectedBoardingIdx,
      isSelectedDestination: idx === selectedDestinationIdx,
    };
  });

  // Identify next upcoming stop on route
  const nextUpcomingStopItem =
    routeProgress.find(
      (item) => item.status === 'upcoming' || item.status === 'delayed'
    ) ?? null;

  // Target stop for primary ETA readout:
  // If passenger selected a boarding stand, use that; otherwise use next upcoming stop or final stop.
  const primaryTargetStop =
    (selectedBoardingIdx >= 0 ? routeProgress[selectedBoardingIdx] : null) ??
    nextUpcomingStopItem ??
    routeProgress[routeProgress.length - 1] ??
    null;

  const primaryDelayMinutes = primaryTargetStop?.delayMinutes ?? null;
  const hasValidLiveBasis =
    gpsValidation.isValidLive &&
    primaryTargetStop !== null &&
    primaryTargetStop.expectedArrivalTime !== null;

  const overallDelayStatus = classifyDelayStatus(
    primaryDelayMinutes,
    hasValidLiveBasis,
    input.tripStatus,
    hasScheduleInformation
  );

  const nextUpcomingArrival: UpcomingStopArrivalPrediction | null = nextUpcomingStopItem
    ? {
        routeStopId: nextUpcomingStopItem.routeStopId,
        standName: nextUpcomingStopItem.standName,
        city: nextUpcomingStopItem.city,
        stopSequence: nextUpcomingStopItem.stopSequence,
        scheduledArrivalTime: nextUpcomingStopItem.scheduledArrivalTime,
        expectedArrivalTime: nextUpcomingStopItem.expectedArrivalTime,
        remainingDistanceKm: nextUpcomingStopItem.remainingDistanceKm,
        delayMinutes: nextUpcomingStopItem.delayMinutes,
        delayStatus: classifyDelayStatus(
          nextUpcomingStopItem.delayMinutes,
          gpsValidation.isValidLive && nextUpcomingStopItem.expectedArrivalTime !== null,
          input.tripStatus,
          hasScheduleInformation
        ),
      }
    : null;

  // Compute completion percentage
  const completedCount = routeProgress.filter((s) => s.status === 'completed').length;
  let completionPercentage = 0;
  if (input.tripStatus === 'completed') {
    completionPercentage = 100;
  } else if (
    typeof currentProgressKm === 'number' &&
    typeof totalRouteDistanceKm === 'number' &&
    totalRouteDistanceKm > 0
  ) {
    completionPercentage = Math.max(
      0,
      Math.min(100, Math.round((currentProgressKm / totalRouteDistanceKm) * 100))
    );
  } else if (routeProgress.length > 0) {
    completionPercentage = Math.round((completedCount / routeProgress.length) * 100);
  }

  const derivedServiceMode =
    input.serviceMode ??
    (gpsValidation.isValidLive
      ? 'live_tracked'
      : input.busId
        ? 'scheduled_trip'
        : 'verified_timetable');

  const destinationTargetStop =
    selectedDestinationIdx >= 0
      ? routeProgress[selectedDestinationIdx]
      : routeProgress[routeProgress.length - 1] ?? null;

  return {
    tripId: input.tripId,
    tripCode: input.tripCode,
    tripStatus: input.tripStatus,
    busRegistrationNumber: input.busRegistrationNumber ?? 'Scheduled (Bus assigned on travel day)',
    busTypeName: input.busTypeName,
    depotName: input.depotName,
    routeCode: input.routeCode,
    routeName: input.routeName,
    currentLocationLabel,
    currentStopSequence:
      currentStopIdx >= 0
        ? orderedStops[currentStopIdx].stop_sequence
        : lastPassedStopIdx >= 0
          ? orderedStops[lastPassedStopIdx].stop_sequence
          : null,
    selectedBoardingStandName:
      selectedBoardingIdx >= 0 ? orderedStops[selectedBoardingIdx].stand_name : null,
    selectedDestinationStandName:
      selectedDestinationIdx >= 0
        ? orderedStops[selectedDestinationIdx].stand_name
        : null,
    scheduledBoardingArrivalTime: primaryTargetStop?.scheduledArrivalTime ?? null,
    expectedBoardingArrivalTime:
      gpsValidation.isValidLive || primaryTargetStop?.status === 'completed'
        ? primaryTargetStop?.expectedArrivalTime ?? null
        : null,
    remainingDistanceToBoardingKm: primaryTargetStop?.remainingDistanceKm ?? null,
    estimatedDelayMinutes:
      gpsValidation.isValidLive || primaryTargetStop?.status === 'completed'
        ? primaryDelayMinutes
        : null,
    delayStatus: overallDelayStatus,
    gpsValidation,
    lastGpsUpdateTime:
      gpsValidation.state === 'bus_reassigned' ||
      gpsValidation.state === 'invalid_coordinates' ||
      gpsValidation.state === 'trip_inactive'
        ? null
        : input.liveLocation?.gps_recorded_at ?? null,
    effectiveSpeedKmph,
    completionPercentage,
    hasScheduleInformation,
    warnings,
    routeProgress,
    nextUpcomingArrival,
    serviceMode: derivedServiceMode,
    serviceName: input.serviceName ?? null,
    timetableCode: input.timetableCode ?? null,
    operatingDays: input.operatingDays ?? [],
    isVerifiedTimetable: Boolean(input.isVerifiedTimetable),
    scheduledDepartureTime:
      primaryTargetStop?.scheduledArrivalTime ?? input.scheduledDeparture,
    scheduledDestinationArrivalTime:
      destinationTargetStop?.scheduledArrivalTime ?? input.scheduledArrival,
  };
}

export function buildStaffLiveEtaSummary(
  evaluations: LiveTripEtaEvaluation[]
): StaffLiveEtaSummary {
  let onTimeBuses = 0;
  let aheadOfScheduleBuses = 0;
  let delayedBuses = 0;
  let busesWithoutGps = 0;
  let routeDeviatedBuses = 0;

  for (const item of evaluations) {
    if (item.gpsValidation.isRouteDeviated) {
      routeDeviatedBuses += 1;
    }

    if (!item.gpsValidation.isValidLive) {
      busesWithoutGps += 1;
    } else if (item.delayStatus === 'DELAYED') {
      delayedBuses += 1;
    } else if (item.delayStatus === 'AHEAD_OF_SCHEDULE') {
      aheadOfScheduleBuses += 1;
      onTimeBuses += 1;
    } else if (item.delayStatus === 'ON_TIME') {
      onTimeBuses += 1;
    } else {
      busesWithoutGps += 1;
    }
  }

  const upcomingArrivals = evaluations
    .filter((item) => item.nextUpcomingArrival !== null)
    .map((item) => ({
      tripId: item.tripId,
      tripCode: item.tripCode,
      busRegistrationNumber: item.busRegistrationNumber,
      routeName: item.routeName,
      depotName: item.depotName,
      prediction: item.nextUpcomingArrival as UpcomingStopArrivalPrediction,
      gpsValidation: item.gpsValidation,
      lastGpsUpdateTime: item.lastGpsUpdateTime,
    }))
    .sort((a, b) => {
      const aTime =
        parseIsoMs(a.prediction.expectedArrivalTime ?? a.prediction.scheduledArrivalTime) ??
        Number.MAX_SAFE_INTEGER;
      const bTime =
        parseIsoMs(b.prediction.expectedArrivalTime ?? b.prediction.scheduledArrivalTime) ??
        Number.MAX_SAFE_INTEGER;
      return aTime - bTime;
    });

  return {
    totalActiveBuses: evaluations.length,
    onTimeBuses,
    aheadOfScheduleBuses,
    delayedBuses,
    busesWithoutGps,
    routeDeviatedBuses,
    evaluations,
    upcomingArrivals,
  };
}
