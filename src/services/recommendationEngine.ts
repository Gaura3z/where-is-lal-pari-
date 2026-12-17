import type {
  AlternativeBusSuggestion,
  CandidateBusService,
  ConnectingJourneyOption,
  DelayAlertInfo,
  DepartureTimeWindow,
  PassengerJourneyPreferences,
  RecommendationReasonCode,
  RecommendationScoringConfig,
  RecommendedBusOption,
  ScoreBreakdown,
} from '../types/aiRecommendation';
import { SupportedLanguage } from '../types/navigation.ts';

export const DEFAULT_RECOMMENDATION_SCORING_CONFIG: RecommendationScoringConfig = {
  availabilityWeight: 28,
  arrivalWeight: 22,
  departurePreferenceWeight: 18,
  durationWeight: 16,
  punctualityWeight: 16,
  directRouteBonus: 10,
  significantDelayThresholdMinutes: 15,
  minTransferMinutes: 15,
  maxTransferMinutes: 180,
};

export const DEFAULT_PASSENGER_PREFERENCES: PassengerJourneyPreferences = {
  mode: 'balanced',
  departureWindow: 'any',
  directOnly: false,
  minSeatsRequired: 1,
};

export function normalizePreferences(
  partial?: Partial<PassengerJourneyPreferences>
): PassengerJourneyPreferences {
  const validModes = new Set([
    'balanced',
    'earliest_arrival',
    'earliest_departure',
    'shortest_duration',
    'direct_preferred',
  ]);
  const validWindows = new Set(['any', 'morning', 'afternoon', 'evening', 'night']);

  const mode =
    partial?.mode && validModes.has(partial.mode)
      ? partial.mode
      : DEFAULT_PASSENGER_PREFERENCES.mode;
  const departureWindow =
    partial?.departureWindow && validWindows.has(partial.departureWindow)
      ? partial.departureWindow
      : DEFAULT_PASSENGER_PREFERENCES.departureWindow;
  const directOnly = Boolean(partial?.directOnly);
  const rawSeats = Number(partial?.minSeatsRequired ?? 1);
  const minSeatsRequired = Number.isFinite(rawSeats)
    ? Math.max(1, Math.min(6, Math.floor(rawSeats)))
    : 1;

  return {
    mode,
    departureWindow,
    directOnly,
    minSeatsRequired,
  };
}

function parseIsoMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function getEffectiveArrivalMs(service: CandidateBusService): number | null {
  const expected = parseIsoMs(service.expectedArrival);
  if (expected !== null) return expected;
  const sched = parseIsoMs(service.scheduledArrival);
  if (
    sched !== null &&
    typeof service.estimatedDelayMinutes === 'number' &&
    service.estimatedDelayMinutes > 0
  ) {
    return sched + service.estimatedDelayMinutes * 60_000;
  }
  return sched;
}

function getEffectiveDepartureMs(service: CandidateBusService): number | null {
  return parseIsoMs(service.expectedDeparture ?? service.scheduledDeparture);
}

function getDurationMinutes(service: CandidateBusService): number | null {
  if (typeof service.durationMinutes === 'number' && service.durationMinutes > 0) {
    return service.durationMinutes;
  }
  const dep = parseIsoMs(service.scheduledDeparture);
  const arr = parseIsoMs(service.scheduledArrival);
  if (dep !== null && arr !== null && arr > dep) {
    return Math.round((arr - dep) / 60_000);
  }
  return null;
}

/**
 * Extracts IST (Asia/Kolkata, UTC+5:30) hour [0..23] from an ISO timestamp so
 * morning/afternoon/evening/night preferences behave consistently across servers.
 */
export function getIstHour(iso: string): number | null {
  const ms = parseIsoMs(iso);
  if (ms === null) return null;
  const istMs = ms + 330 * 60_000;
  return new Date(istMs).getUTCHours();
}

export function matchesDepartureWindow(
  iso: string,
  window: DepartureTimeWindow
): boolean {
  if (window === 'any') return true;
  const hour = getIstHour(iso);
  if (hour === null) return false;
  switch (window) {
    case 'morning':
      return hour >= 5 && hour < 12;
    case 'afternoon':
      return hour >= 12 && hour < 17;
    case 'evening':
      return hour >= 17 && hour < 21;
    case 'night':
      return hour >= 21 || hour < 5;
  }
}

export function isServiceSignificantlyDelayed(
  service: CandidateBusService,
  config: RecommendationScoringConfig = DEFAULT_RECOMMENDATION_SCORING_CONFIG
): boolean {
  if (service.tripStatus === 'cancelled' || service.tripStatus === 'completed') {
    return false;
  }
  if (service.tripStatus === 'delayed') {
    return true;
  }
  if (
    service.delayStatus === 'DELAYED' &&
    typeof service.estimatedDelayMinutes === 'number' &&
    service.estimatedDelayMinutes >= config.significantDelayThresholdMinutes
  ) {
    return true;
  }
  return false;
}

function getEffectiveWeights(
  base: RecommendationScoringConfig,
  prefs: PassengerJourneyPreferences
): RecommendationScoringConfig {
  const weights = { ...base };
  switch (prefs.mode) {
    case 'earliest_arrival':
      weights.arrivalWeight = Math.round(base.arrivalWeight * 1.8);
      break;
    case 'earliest_departure':
      weights.departurePreferenceWeight = Math.round(base.departurePreferenceWeight * 1.9);
      break;
    case 'shortest_duration':
      weights.durationWeight = Math.round(base.durationWeight * 1.9);
      break;
    case 'direct_preferred':
      weights.directRouteBonus = Math.round(base.directRouteBonus * 1.8);
      break;
    case 'balanced':
    default:
      break;
  }
  return weights;
}

function formatClockIst(iso: string | null | undefined): string {
  const ms = parseIsoMs(iso);
  if (ms === null) return '--:--';
  const ist = new Date(ms + 330 * 60_000);
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function buildEnglishReasonExplanation(
  service: CandidateBusService,
  reasonCodes: RecommendationReasonCode[],
  ineligibleReason: RecommendedBusOption['ineligibleReason']
): string {
  if (ineligibleReason === 'cancelled') {
    return 'This scheduled trip has been cancelled and cannot be recommended for travel.';
  }
  if (ineligibleReason === 'completed') {
    return 'This service has already completed its journey.';
  }
  if (ineligibleReason === 'sold_out') {
    return 'All seats on this bus are currently booked or temporarily locked.';
  }
  if (ineligibleReason === 'insufficient_seats') {
    return `Only ${service.availableSeats ?? 0} seat(s) currently available, fewer than requested.`;
  }

  const parts: string[] = [];
  if (reasonCodes.includes('earliest_arrival')) {
    parts.push(`earliest expected arrival (${formatClockIst(service.expectedArrival ?? service.scheduledArrival)})`);
  } else if (reasonCodes.includes('earliest_departure')) {
    parts.push(`earliest departure (${formatClockIst(service.scheduledDeparture)})`);
  }
  if (reasonCodes.includes('shortest_duration') && service.durationMinutes) {
    parts.push(`shortest journey duration (${service.durationMinutes} min)`);
  }
  if (reasonCodes.includes('on_time_live')) {
    parts.push('running on time with live GPS tracking');
  } else if (reasonCodes.includes('delayed_warning')) {
    const mins = service.estimatedDelayMinutes;
    parts.push(
      typeof mins === 'number' && mins > 0
        ? `currently delayed by ~${mins} min`
        : 'currently marked delayed'
    );
  }
  if (reasonCodes.includes('ample_seats') && typeof service.availableSeats === 'number') {
    parts.push(`${service.availableSeats} verified seats available`);
  } else if (reasonCodes.includes('limited_seats') && typeof service.availableSeats === 'number') {
    parts.push(`limited availability (${service.availableSeats} seats left)`);
  } else if (reasonCodes.includes('verified_timetable_schedule')) {
    parts.push('verified official timetable schedule (daily bus assignment pending)');
  }
  if (reasonCodes.includes('matches_time_window')) {
    parts.push('matches your preferred departure window');
  }
  if (reasonCodes.includes('verified_fare_available') && typeof service.baseFareInr === 'number') {
    parts.push(`verified fare ₹${service.baseFareInr.toFixed(0)}`);
  }

  if (parts.length === 0) {
    return 'Verified direct MSRTC service operating on this route.';
  }
  const sentence = parts.join(', ');
  return `Recommended for ${sentence}.`;
}

/**
 * Deterministic scoring and ranking engine.
 * Hard guarantee: cancelled, completed, sold-out, or insufficient-seat buses
 * are NEVER placed in `recommendedBuses` — they are separated into
 * `unavailableDirectServices` so alternatives are triggered automatically.
 */
export function rankDirectBusServices(params: {
  candidates: CandidateBusService[];
  preferences?: Partial<PassengerJourneyPreferences>;
  config?: Partial<RecommendationScoringConfig>;
}): {
  recommendedBuses: RecommendedBusOption[];
  unavailableDirectServices: RecommendedBusOption[];
} {
  const prefs = normalizePreferences(params.preferences);
  const config: RecommendationScoringConfig = {
    ...DEFAULT_RECOMMENDATION_SCORING_CONFIG,
    ...(params.config ?? {}),
  };
  const weights = getEffectiveWeights(config, prefs);

  const eligiblePool: CandidateBusService[] = [];
  const unavailableDirectServices: RecommendedBusOption[] = [];

  for (const service of params.candidates) {
    let ineligibleReason: RecommendedBusOption['ineligibleReason'] = null;

    if (service.tripStatus === 'cancelled') {
      ineligibleReason = 'cancelled';
    } else if (service.tripStatus === 'completed') {
      ineligibleReason = 'completed';
    } else if (
      service.serviceMode === 'daily_trip' &&
      service.availableSeats !== null &&
      service.availableSeats <= 0
    ) {
      ineligibleReason = 'sold_out';
    } else if (
      service.serviceMode === 'daily_trip' &&
      service.availableSeats !== null &&
      service.availableSeats < prefs.minSeatsRequired
    ) {
      ineligibleReason = 'insufficient_seats';
    }

    if (ineligibleReason) {
      const reasonCodes: RecommendationReasonCode[] =
        ineligibleReason === 'cancelled'
          ? ['cancelled_unavailable']
          : ['full_unavailable'];
      unavailableDirectServices.push({
        service,
        rank: 0,
        isEligibleForRecommendation: false,
        ineligibleReason,
        isSignificantlyDelayed: false,
        score: 0,
        scoreBreakdown: {
          availabilityScore: 0,
          arrivalScore: 0,
          departurePreferenceScore: 0,
          durationScore: 0,
          punctualityScore: 0,
          directBonus: 0,
          totalScore: 0,
        },
        reasonCodes,
        explanation: buildEnglishReasonExplanation(service, reasonCodes, ineligibleReason),
      });
    } else {
      eligiblePool.push(service);
    }
  }

  if (eligiblePool.length === 0) {
    return { recommendedBuses: [], unavailableDirectServices };
  }

  // Normalization ranges across eligible services
  const arrivalMsList = eligiblePool
    .map(getEffectiveArrivalMs)
    .filter((v): v is number => v !== null);
  const minArrMs = arrivalMsList.length > 0 ? Math.min(...arrivalMsList) : null;
  const maxArrMs = arrivalMsList.length > 0 ? Math.max(...arrivalMsList) : null;

  const depMsList = eligiblePool
    .map(getEffectiveDepartureMs)
    .filter((v): v is number => v !== null);
  const minDepMs = depMsList.length > 0 ? Math.min(...depMsList) : null;
  const maxDepMs = depMsList.length > 0 ? Math.max(...depMsList) : null;

  const durations = eligiblePool
    .map(getDurationMinutes)
    .filter((v): v is number => v !== null);
  const minDuration = durations.length > 0 ? Math.min(...durations) : null;
  const maxDuration = durations.length > 0 ? Math.max(...durations) : null;

  const scored: RecommendedBusOption[] = eligiblePool.map((service) => {
    const reasonCodes: RecommendationReasonCode[] = ['direct_service'];

    // 1. Seat availability score
    let availabilityRatio = 0.45;
    if (service.serviceMode === 'daily_trip' && service.isBookable) {
      if (typeof service.availableSeats === 'number') {
        const total = Math.max(service.totalSeats ?? 44, service.availableSeats, 1);
        const seatFraction = Math.min(1, service.availableSeats / total);
        availabilityRatio = 0.55 + seatFraction * 0.45;
        if (service.availableSeats >= 10) {
          reasonCodes.push('ample_seats');
        } else if (service.availableSeats > 0) {
          reasonCodes.push('limited_seats');
        }
      } else {
        availabilityRatio = 0.7;
      }
    } else if (service.serviceMode === 'verified_timetable') {
      availabilityRatio = 0.35;
      reasonCodes.push('verified_timetable_schedule');
    }
    const availabilityScore = Math.round(weights.availabilityWeight * availabilityRatio * 10) / 10;

    // 2. Arrival time score (earlier effective arrival scores higher)
    const arrMs = getEffectiveArrivalMs(service);
    let arrivalRatio = 0.5;
    if (arrMs !== null && minArrMs !== null && maxArrMs !== null) {
      arrivalRatio =
        maxArrMs === minArrMs ? 1 : 1 - (arrMs - minArrMs) / (maxArrMs - minArrMs);
      if (arrMs === minArrMs) {
        reasonCodes.push('earliest_arrival');
      }
    }
    const arrivalScore = Math.round(weights.arrivalWeight * arrivalRatio * 10) / 10;

    // 3. Departure preference score
    const depMs = getEffectiveDepartureMs(service);
    let depRatio = 0.5;
    if (prefs.departureWindow !== 'any') {
      if (matchesDepartureWindow(service.scheduledDeparture, prefs.departureWindow)) {
        depRatio = 1;
        reasonCodes.push('matches_time_window');
      } else {
        depRatio = 0.2;
      }
    } else if (depMs !== null && minDepMs !== null && maxDepMs !== null) {
      depRatio =
        maxDepMs === minDepMs ? 1 : 1 - (depMs - minDepMs) / (maxDepMs - minDepMs);
      if (depMs === minDepMs) {
        reasonCodes.push('earliest_departure');
      }
    }
    const departurePreferenceScore =
      Math.round(weights.departurePreferenceWeight * depRatio * 10) / 10;

    // 4. Duration score
    const dur = getDurationMinutes(service);
    let durationRatio = 0.5;
    if (dur !== null && minDuration !== null && maxDuration !== null) {
      durationRatio =
        maxDuration === minDuration
          ? 1
          : 1 - (dur - minDuration) / (maxDuration - minDuration);
      if (dur === minDuration) {
        reasonCodes.push('shortest_duration');
      }
    }
    const durationScore = Math.round(weights.durationWeight * durationRatio * 10) / 10;

    // 5. Punctuality / Delay score (Phase 8 integration)
    const significantlyDelayed = isServiceSignificantlyDelayed(service, config);
    let punctualityRatio = 0.65;
    if (service.delayStatus === 'ON_TIME' || service.delayStatus === 'AHEAD_OF_SCHEDULE') {
      punctualityRatio = 1.0;
      if (service.isLiveGpsActive) {
        reasonCodes.push('on_time_live');
      }
    } else if (significantlyDelayed) {
      const delayMins = service.estimatedDelayMinutes ?? config.significantDelayThresholdMinutes;
      punctualityRatio = Math.max(0.05, 0.45 - Math.min(delayMins, 90) / 200);
      reasonCodes.push('delayed_warning');
    } else if (service.delayStatus === 'DELAYED') {
      punctualityRatio = 0.45;
      reasonCodes.push('delayed_warning');
    }
    const punctualityScore = Math.round(weights.punctualityWeight * punctualityRatio * 10) / 10;

    if (service.fareVerified && typeof service.baseFareInr === 'number') {
      reasonCodes.push('verified_fare_available');
    }

    const directBonus = weights.directRouteBonus;
    const totalScore =
      Math.round(
        (availabilityScore +
          arrivalScore +
          departurePreferenceScore +
          durationScore +
          punctualityScore +
          directBonus) *
          10
      ) / 10;

    const scoreBreakdown: ScoreBreakdown = {
      availabilityScore,
      arrivalScore,
      departurePreferenceScore,
      durationScore,
      punctualityScore,
      directBonus,
      totalScore,
    };

    return {
      service,
      rank: 0,
      isEligibleForRecommendation: true,
      ineligibleReason: null,
      isSignificantlyDelayed: significantlyDelayed,
      score: totalScore,
      scoreBreakdown,
      reasonCodes,
      explanation: buildEnglishReasonExplanation(service, reasonCodes, null),
    };
  });

  // Sort by preference tie-breakers + totalScore descending
  scored.sort((a, b) => {
    if (prefs.mode === 'earliest_arrival') {
      const aArr = getEffectiveArrivalMs(a.service) ?? Number.MAX_SAFE_INTEGER;
      const bArr = getEffectiveArrivalMs(b.service) ?? Number.MAX_SAFE_INTEGER;
      if (aArr !== bArr) return aArr - bArr;
    } else if (prefs.mode === 'earliest_departure') {
      const aDep = getEffectiveDepartureMs(a.service) ?? Number.MAX_SAFE_INTEGER;
      const bDep = getEffectiveDepartureMs(b.service) ?? Number.MAX_SAFE_INTEGER;
      if (aDep !== bDep) return aDep - bDep;
    } else if (prefs.mode === 'shortest_duration') {
      const aDur = getDurationMinutes(a.service) ?? Number.MAX_SAFE_INTEGER;
      const bDur = getDurationMinutes(b.service) ?? Number.MAX_SAFE_INTEGER;
      if (aDur !== bDur) return aDur - bDur;
    }
    if (b.score !== a.score) return b.score - a.score;
    const aDep = getEffectiveDepartureMs(a.service) ?? Number.MAX_SAFE_INTEGER;
    const bDep = getEffectiveDepartureMs(b.service) ?? Number.MAX_SAFE_INTEGER;
    return aDep - bDep;
  });

  const ranked = scored.map((item, idx) => ({ ...item, rank: idx + 1 }));
  return {
    recommendedBuses: ranked,
    unavailableDirectServices,
  };
}

/**
 * Generates verified alternative bus suggestions when a selected or queried
 * service is full, cancelled, significantly delayed, or unsuitable.
 * Strictly NEVER includes cancelled or 0-seat buses.
 */
export function buildAlternativeSuggestions(params: {
  referenceService: CandidateBusService | null;
  recommendedBuses: RecommendedBusOption[];
  config?: Partial<RecommendationScoringConfig>;
}): AlternativeBusSuggestion[] {
  const config: RecommendationScoringConfig = {
    ...DEFAULT_RECOMMENDATION_SCORING_CONFIG,
    ...(params.config ?? {}),
  };
  const ref = params.referenceService;
  const refDepMs = ref ? parseIsoMs(ref.scheduledDeparture) : null;
  const refDur = ref ? getDurationMinutes(ref) : null;
  const refEffArrMs = ref ? getEffectiveArrivalMs(ref) : null;

  const alternatives: AlternativeBusSuggestion[] = [];

  for (const option of params.recommendedBuses) {
    const cand = option.service;
    if (ref && cand.tripId === ref.tripId) continue;
    if (!option.isEligibleForRecommendation) continue;
    if (cand.tripStatus === 'cancelled' || cand.tripStatus === 'completed') continue;
    if (cand.serviceMode === 'daily_trip' && cand.availableSeats !== null && cand.availableSeats <= 0) {
      continue;
    }

    // If reference bus is delayed, prefer alternatives that are NOT significantly delayed
    const candDelayed = isServiceSignificantlyDelayed(cand, config);
    if (ref && isServiceSignificantlyDelayed(ref, config) && candDelayed) {
      continue;
    }

    const candDepMs = parseIsoMs(cand.scheduledDeparture);
    const candEffArrMs = getEffectiveArrivalMs(cand);
    const candDur = getDurationMinutes(cand);

    const departureDifferenceMinutes =
      refDepMs !== null && candDepMs !== null
        ? Math.round((candDepMs - refDepMs) / 60_000)
        : null;
    const additionalTravelMinutes =
      refDur !== null && candDur !== null ? candDur - refDur : null;

    let alternativeType: AlternativeBusSuggestion['alternativeType'] = 'next_available';
    if (ref && cand.routeId !== ref.routeId) {
      alternativeType = 'alternative_route';
    } else if (refEffArrMs !== null && candEffArrMs !== null && candEffArrMs < refEffArrMs) {
      alternativeType = 'earlier_arrival';
    } else if (ref && isServiceSignificantlyDelayed(ref, config) && !candDelayed) {
      alternativeType = 'less_delayed';
    }

    const expectedArrival = cand.expectedArrival ?? cand.scheduledArrival;
    const seatsText =
      cand.serviceMode === 'daily_trip' && typeof cand.availableSeats === 'number'
        ? `${cand.availableSeats} seats available`
        : 'verified timetable service';
    const diffText =
      departureDifferenceMinutes !== null
        ? departureDifferenceMinutes >= 0
          ? `departs ${departureDifferenceMinutes} min later`
          : `departs ${Math.abs(departureDifferenceMinutes)} min earlier`
        : `departs ${formatClockIst(cand.scheduledDeparture)}`;
    const extraDurText =
      additionalTravelMinutes !== null && additionalTravelMinutes !== 0
        ? additionalTravelMinutes > 0
          ? `, +${additionalTravelMinutes} min travel time`
          : `, ${Math.abs(additionalTravelMinutes)} min faster`
        : '';

    alternatives.push({
      service: cand,
      alternativeType,
      availableSeats: cand.availableSeats,
      expectedArrival,
      departureDifferenceMinutes,
      additionalTravelMinutes,
      reasonCodes: option.reasonCodes,
      explanation: `Verified alternative (${cand.busRegistrationNumber ?? cand.tripCode}): ${diffText}, ${seatsText}, expected arrival ${formatClockIst(expectedArrival)}${extraDurText}.`,
    });

    if (alternatives.length >= 4) break;
  }

  return alternatives;
}

/**
 * Evaluates Phase 8 delay alert for a selected/booked or queried bus.
 * NEVER cancels or modifies bookings — strictly advisory.
 */
export function buildDelayAlert(params: {
  affectedService: CandidateBusService | null;
  alternatives: AlternativeBusSuggestion[];
  config?: Partial<RecommendationScoringConfig>;
}): DelayAlertInfo | null {
  const config: RecommendationScoringConfig = {
    ...DEFAULT_RECOMMENDATION_SCORING_CONFIG,
    ...(params.config ?? {}),
  };
  const service = params.affectedService;
  if (!service || !isServiceSignificantlyDelayed(service, config)) {
    return null;
  }

  const confirmedAlternatives = params.alternatives.filter(
    (alt) =>
      alt.service.serviceMode === 'daily_trip' &&
      alt.service.isBookable &&
      (alt.availableSeats === null || alt.availableSeats > 0)
  );

  const delayMins = service.estimatedDelayMinutes;
  const delayFragment =
    typeof delayMins === 'number' && delayMins > 0
      ? `by approximately ${delayMins} minutes`
      : 'based on current operational status';

  const alertMessage =
    confirmedAlternatives.length > 0
      ? `Your selected bus (${service.busRegistrationNumber ?? service.tripCode}) is currently delayed ${delayFragment}. Another verified service may be available.`
      : `Your selected bus (${service.busRegistrationNumber ?? service.tripCode}) is currently delayed ${delayFragment}. No confirmed alternative daily trip with available seats was found on this corridor right now.`;

  return {
    affectedTripId: service.tripId,
    affectedTripCode: service.tripCode,
    affectedBusRegistrationNumber: service.busRegistrationNumber,
    affectedRouteName: service.routeName,
    estimatedDelayMinutes: service.estimatedDelayMinutes,
    delayStatus: service.delayStatus,
    alertMessage,
    hasConfirmedAlternatives: confirmedAlternatives.length > 0,
    bookingUntouchedNotice:
      'Advisory only: Your existing booking is never automatically cancelled or modified. Any ticket change must be done explicitly by you.',
  };
}

/**
 * Finds verified 1-transfer connecting journeys ONLY when verified first-leg
 * and second-leg services share a verified transfer stand, have a positive
 * transfer window within [minTransferMinutes, maxTransferMinutes], are not
 * cancelled/completed, and have available seats (or verified timetable).
 * NEVER fabricates connections.
 */
export function findVerifiedConnectingJourneys(params: {
  firstLegCandidates: CandidateBusService[];
  secondLegCandidates: CandidateBusService[];
  minSeatsRequired?: number;
  config?: Partial<RecommendationScoringConfig>;
}): ConnectingJourneyOption[] {
  const config: RecommendationScoringConfig = {
    ...DEFAULT_RECOMMENDATION_SCORING_CONFIG,
    ...(params.config ?? {}),
  };
  const minSeats = Math.max(1, params.minSeatsRequired ?? 1);

  const isLegEligible = (leg: CandidateBusService): boolean => {
    if (leg.tripStatus === 'cancelled' || leg.tripStatus === 'completed') return false;
    if (
      leg.serviceMode === 'daily_trip' &&
      leg.availableSeats !== null &&
      leg.availableSeats < minSeats
    ) {
      return false;
    }
    return true;
  };

  const eligibleFirst = params.firstLegCandidates.filter(isLegEligible);
  const eligibleSecond = params.secondLegCandidates.filter(isLegEligible);

  const results: ConnectingJourneyOption[] = [];
  const seenPairs = new Set<string>();

  for (const leg1 of eligibleFirst) {
    const leg1ArrMs = getEffectiveArrivalMs(leg1);
    const leg1DepMs = parseIsoMs(leg1.scheduledDeparture);
    if (leg1ArrMs === null || leg1DepMs === null) continue;

    for (const leg2 of eligibleSecond) {
      if (leg1.tripId === leg2.tripId) continue;
      if (leg1.droppingStandId !== leg2.boardingStandId) continue;

      const leg2DepMs = parseIsoMs(leg2.scheduledDeparture);
      const leg2ArrMs = getEffectiveArrivalMs(leg2);
      if (leg2DepMs === null || leg2ArrMs === null) continue;

      const layoverMinutes = Math.round((leg2DepMs - leg1ArrMs) / 60_000);
      if (
        layoverMinutes < config.minTransferMinutes ||
        layoverMinutes > config.maxTransferMinutes
      ) {
        continue;
      }

      const pairKey = `${leg1.tripId}::${leg2.tripId}::${leg1.droppingStandId}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      const totalTravelMinutes = Math.max(1, Math.round((leg2ArrMs - leg1DepMs) / 60_000));
      const bothFaresVerified =
        leg1.fareVerified &&
        leg2.fareVerified &&
        typeof leg1.baseFareInr === 'number' &&
        typeof leg2.baseFareInr === 'number';
      const combinedFareInr = bothFaresVerified
        ? Math.round(((leg1.baseFareInr ?? 0) + (leg2.baseFareInr ?? 0)) * 100) / 100
        : null;
      const bothLegsBookable =
        leg1.serviceMode === 'daily_trip' &&
        leg1.isBookable &&
        leg2.serviceMode === 'daily_trip' &&
        leg2.isBookable;

      results.push({
        id: pairKey,
        transferStandId: leg1.droppingStandId,
        transferStandName: leg1.droppingStandName,
        layoverMinutes,
        totalTravelMinutes,
        combinedFareInr,
        bothFaresVerified,
        bothLegsBookable,
        firstLeg: {
          service: leg1,
          fromStandName: leg1.boardingStandName,
          toStandName: leg1.droppingStandName,
          departureTime: leg1.scheduledDeparture,
          arrivalTime: leg1.expectedArrival ?? leg1.scheduledArrival,
          availableSeats: leg1.availableSeats,
        },
        secondLeg: {
          service: leg2,
          fromStandName: leg2.boardingStandName,
          toStandName: leg2.droppingStandName,
          departureTime: leg2.scheduledDeparture,
          arrivalTime: leg2.expectedArrival ?? leg2.scheduledArrival,
          availableSeats: leg2.availableSeats,
        },
        explanation: `Verified 1-transfer journey via ${leg1.droppingStandName}: Leg 1 (${leg1.busRegistrationNumber ?? leg1.tripCode}) arrives ${formatClockIst(leg1.expectedArrival ?? leg1.scheduledArrival)}, transfer wait ${layoverMinutes} min, Leg 2 (${leg2.busRegistrationNumber ?? leg2.tripCode}) departs ${formatClockIst(leg2.scheduledDeparture)} and arrives ${formatClockIst(leg2.expectedArrival ?? leg2.scheduledArrival)}.`,
      });
    }
  }

  results.sort((a, b) => a.totalTravelMinutes - b.totalTravelMinutes || a.layoverMinutes - b.layoverMinutes);
  return results.slice(0, 3);
}

/**
 * Deterministic multilingual summary generator used both as structured baseline
 * and as graceful fallback whenever the AI provider is unavailable.
 * Strictly grounded in verified backend facts and preserves official numbers/codes.
 */
export function buildDeterministicLocalizedSummary(params: {
  language: SupportedLanguage;
  fromStand: string;
  toStand: string;
  journeyDate: string;
  recommendedBuses: RecommendedBusOption[];
  unavailableDirectServices: RecommendedBusOption[];
  alternatives: AlternativeBusSuggestion[];
  connectingJourneys: ConnectingJourneyOption[];
  delayAlert: DelayAlertInfo | null;
}): string {
  const {
    language,
    fromStand,
    toStand,
    journeyDate,
    recommendedBuses,
    unavailableDirectServices,
    alternatives,
    connectingJourneys,
    delayAlert,
  } = params;

  const top = recommendedBuses[0] ?? null;
  const topCode = top
    ? `${top.service.busRegistrationNumber ?? top.service.tripCode} (${formatClockIst(top.service.scheduledDeparture)} → ${formatClockIst(top.service.expectedArrival ?? top.service.scheduledArrival)})`
    : '';
  const topSeats =
    top && typeof top.service.availableSeats === 'number'
      ? String(top.service.availableSeats)
      : null;

  const noDirect = recommendedBuses.length === 0;
  const hasConnecting = connectingJourneys.length > 0;
  const firstConn = connectingJourneys[0] ?? null;

  switch (language) {
    case SupportedLanguage.Marathi: {
      if (noDirect && hasConnecting && firstConn) {
        return `${fromStand} ते ${toStand} (${journeyDate}) साठी थेट उपलब्ध बस सापडली नाही. सत्यापित जोडप्रवास उपलब्ध आहे: ${firstConn.transferStandName} मार्गे (${firstConn.layoverMinutes} मिनिटे बदल वेळ, एकूण ${firstConn.totalTravelMinutes} मिनिटे).`;
      }
      if (noDirect) {
        return `${fromStand} ते ${toStand} (${journeyDate}) साठी सध्या कोणतीही सत्यापित उपलब्ध MSRTC बस सेवा किंवा जोडप्रवास उपलब्ध नाही.${unavailableDirectServices.length > 0 ? ` (${unavailableDirectServices.length} सेवा पूर्ण भरलेल्या किंवा रद्द झालेल्या आहेत.)` : ''}`;
      }
      const delayNote = delayAlert
        ? ` सूचना: निवडलेली बस (${delayAlert.affectedBusRegistrationNumber ?? delayAlert.affectedTripCode}) उशिराने धावत आहे. तुमचे विद्यमान बुकिंग आपोआप बदलले जात नाही.`
        : '';
      const altNote =
        alternatives.length > 0
          ? ` अतिरिक्त ${alternatives.length} सत्यापित पर्यायी सेवा उपलब्ध आहेत.`
          : '';
      return `${fromStand} ते ${toStand} (${journeyDate}) साठी ${recommendedBuses.length} सत्यापित बस सेवा उपलब्ध आहेत. सर्वोत्तम शिफारस: ${topCode}${topSeats ? ` · ${topSeats} जागा उपलब्ध` : ''}.${altNote}${delayNote}`;
    }

    case SupportedLanguage.Hindi: {
      if (noDirect && hasConnecting && firstConn) {
        return `${fromStand} से ${toStand} (${journeyDate}) के लिए कोई सीधी उपलब्ध बस नहीं मिली। सत्यापित कनेक्टिंग यात्रा उपलब्ध है: ${firstConn.transferStandName} के माध्यम से (${firstConn.layoverMinutes} मिनट ट्रांसफर समय, कुल ${firstConn.totalTravelMinutes} मिनट)।`;
      }
      if (noDirect) {
        return `${fromStand} से ${toStand} (${journeyDate}) के लिए वर्तमान में कोई सत्यापित उपलब्ध MSRTC बस सेवा या कनेक्टिंग विकल्प उपलब्ध नहीं है।${unavailableDirectServices.length > 0 ? ` (${unavailableDirectServices.length} सेवाएँ फुल या रद्द हैं।)` : ''}`;
      }
      const delayNote = delayAlert
        ? ` सूचना: चयनित बस (${delayAlert.affectedBusRegistrationNumber ?? delayAlert.affectedTripCode}) विलंबित है। आपकी मौजूदा बुकिंग स्वतः रद्द या परिवर्तित नहीं की जाती है।`
        : '';
      const altNote =
        alternatives.length > 0
          ? ` ${alternatives.length} सत्यापित वैकल्पिक बस सेवाएँ भी उपलब्ध हैं।`
          : '';
      return `${fromStand} से ${toStand} (${journeyDate}) के लिए ${recommendedBuses.length} सत्यापित बस सेवाएँ उपलब्ध हैं। शीर्ष अनुशंसा: ${topCode}${topSeats ? ` · ${topSeats} सीटें उपलब्ध` : ''}।${altNote}${delayNote}`;
    }

    case SupportedLanguage.Gujarati: {
      if (noDirect && hasConnecting && firstConn) {
        return `${fromStand} થી ${toStand} (${journeyDate}) માટે સીધી ઉપલબ્ધ બસ મળી નથી. ચકાસાયેલ કનેક્ટિંગ મુસાફરી ઉપલબ્ધ છે: ${firstConn.transferStandName} મારફતે (${firstConn.layoverMinutes} મિનિટ બદલવાનો સમય, કુલ ${firstConn.totalTravelMinutes} મિનિટ).`;
      }
      if (noDirect) {
        return `${fromStand} થી ${toStand} (${journeyDate}) માટે હાલમાં કોઈ ચકાસાયેલ ઉપલબ્ધ MSRTC બસ સેવા અથવા કનેક્ટિંગ વિકલ્પ ઉપલબ્ધ નથી.`;
      }
      const delayNote = delayAlert
        ? ` સૂચના: પસંદ કરેલી બસ (${delayAlert.affectedBusRegistrationNumber ?? delayAlert.affectedTripCode}) મોડી ચાલી રહી છે. તમારું હાલનું બુકિંગ આપમેળે રદ કે બદલાતું નથી.`
        : '';
      return `${fromStand} થી ${toStand} (${journeyDate}) માટે ${recommendedBuses.length} ચકાસાયેલ બસ સેવાઓ ઉપલબ્ધ છે. શ્રેષ્ઠ ભલામણ: ${topCode}${topSeats ? ` · ${topSeats} બેઠકો ઉપલબ્ધ` : ''}.${delayNote}`;
    }

    case SupportedLanguage.Kannada: {
      if (noDirect && hasConnecting && firstConn) {
        return `${fromStand} ಇಂದ ${toStand} (${journeyDate}) ಗೆ ನೇರ ಲಭ್ಯವಿರುವ ಬಸ್ ಕಂಡುಬಂದಿಲ್ಲ. ಪರಿಶೀಲಿಸಿದ ಸಂಪರ್ಕ ಪ್ರಯಾಣ ಲಭ್ಯವಿದೆ: ${firstConn.transferStandName} ಮೂಲಕ (${firstConn.layoverMinutes} ನಿಮಿಷ ಬದಲಾವಣೆ ಸಮಯ, ಒಟ್ಟು ${firstConn.totalTravelMinutes} ನಿಮಿಷ).`;
      }
      if (noDirect) {
        return `${fromStand} ಇಂದ ${toStand} (${journeyDate}) ಗೆ ಪ್ರಸ್ತುತ ಯಾವುದೇ ಪರಿಶೀಲಿಸಿದ ಲಭ್ಯವಿರುವ MSRTC ಬಸ್ ಸೇವೆ ಅಥವಾ ಸಂಪರ್ಕ ಮಾರ್ಗ ಲಭ್ಯವಿಲ್ಲ.`;
      }
      const delayNote = delayAlert
        ? ` ಎಚ್ಚರಿಕೆ: ಆಯ್ಕೆಮಾಡಿದ ಬಸ್ (${delayAlert.affectedBusRegistrationNumber ?? delayAlert.affectedTripCode}) ವಿಳಂಬವಾಗಿದೆ. ನಿಮ್ಮ ಪ್ರಸ್ತುತ ಬುಕಿಂಗ್ ಸ್ವಯಂಚಾಲಿತವಾಗಿ ರದ್ದಾಗುವುದಿಲ್ಲ.`
        : '';
      return `${fromStand} ಇಂದ ${toStand} (${journeyDate}) ಗೆ ${recommendedBuses.length} ಪರಿಶೀಲಿಸಿದ ಬಸ್ ಸೇವೆಗಳು ಲಭ್ಯವಿವೆ. ಉತ್ತಮ ಶಿಫಾರಸು: ${topCode}${topSeats ? ` · ${topSeats} ಸೀಟುಗಳು ಲಭ್ಯ` : ''}.${delayNote}`;
    }

    case SupportedLanguage.Telugu: {
      if (noDirect && hasConnecting && firstConn) {
        return `${fromStand} నుండి ${toStand} (${journeyDate}) కు నేరుగా అందుబాటులో ఉన్న బస్సు లేదు. ధృవీకరించబడిన కనెక్టింగ్ ప్రయాణం అందుబాటులో ఉంది: ${firstConn.transferStandName} ద్వారా (${firstConn.layoverMinutes} నిమిషాల మార్పిడి సమయం, మొత్తం ${firstConn.totalTravelMinutes} నిమిషాలు).`;
      }
      if (noDirect) {
        return `${fromStand} నుండి ${toStand} (${journeyDate}) కు ప్రస్తుతం ధృవీకరించబడిన అందుబాటులో ఉన్న MSRTC బస్సు సేవ లేదా కనెక్టింగ్ మార్గం అందుబాటులో లేదు.`;
      }
      const delayNote = delayAlert
        ? ` గమనిక: ఎంచుకున్న బస్సు (${delayAlert.affectedBusRegistrationNumber ?? delayAlert.affectedTripCode}) ఆలస్యంగా నడుస్తోంది. మీ ప్రస్తుత బుకింగ్ స్వయంచాలకంగా రద్దు చేయబడదు.`
        : '';
      return `${fromStand} నుండి ${toStand} (${journeyDate}) కు ${recommendedBuses.length} ధృవీకరించబడిన బస్సు సేవలు అందుబాటులో ఉన్నాయి. ప్రధాన సిఫార్సు: ${topCode}${topSeats ? ` · ${topSeats} సీట్లు అందుబాటులో ఉన్నాయి` : ''}.${delayNote}`;
    }

    case SupportedLanguage.English:
    default: {
      if (noDirect && hasConnecting && firstConn) {
        return `No direct available MSRTC bus was found from ${fromStand} to ${toStand} on ${journeyDate}. A verified connecting journey is available via ${firstConn.transferStandName} (${firstConn.layoverMinutes} min transfer wait, total ${firstConn.totalTravelMinutes} min).`;
      }
      if (noDirect) {
        return `No verified available direct MSRTC bus or connecting journey was found from ${fromStand} to ${toStand} on ${journeyDate}.${unavailableDirectServices.length > 0 ? ` (${unavailableDirectServices.length} scheduled service(s) are currently full or cancelled.)` : ''}`;
      }
      const delayNote = delayAlert ? ` Alert: ${delayAlert.alertMessage}` : '';
      const altNote =
        alternatives.length > 0
          ? ` ${alternatives.length} verified alternative bus option(s) are also available.`
          : '';
      return `Found ${recommendedBuses.length} verified available MSRTC service(s) from ${fromStand} to ${toStand} on ${journeyDate}. Top recommendation: ${topCode}${topSeats ? ` with ${topSeats} seats available` : ''}.${altNote}${delayNote}`;
    }
  }
}
