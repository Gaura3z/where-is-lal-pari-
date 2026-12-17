import type { TripStatus } from './database';
import type { DelayStatus } from './liveEta';
import type { SupportedLanguage } from './navigation';

export type RecommendationPreferenceMode =
  | 'balanced'
  | 'earliest_arrival'
  | 'earliest_departure'
  | 'shortest_duration'
  | 'direct_preferred';

export type DepartureTimeWindow =
  | 'any'
  | 'morning'     // 05:00 - 11:59
  | 'afternoon'   // 12:00 - 16:59
  | 'evening'     // 17:00 - 20:59
  | 'night';      // 21:00 - 04:59

export interface PassengerJourneyPreferences {
  mode: RecommendationPreferenceMode;
  departureWindow: DepartureTimeWindow;
  directOnly: boolean;
  minSeatsRequired: number;
}

export interface RecommendationScoringConfig {
  availabilityWeight: number;
  arrivalWeight: number;
  departurePreferenceWeight: number;
  durationWeight: number;
  punctualityWeight: number;
  directRouteBonus: number;
  significantDelayThresholdMinutes: number;
  minTransferMinutes: number;
  maxTransferMinutes: number;
}

export type AiProviderStatus =
  | 'gemini_live'
  | 'unavailable_fallback'
  | 'deterministic_only';

export type RecommendationReasonCode =
  | 'earliest_arrival'
  | 'earliest_departure'
  | 'shortest_duration'
  | 'ample_seats'
  | 'limited_seats'
  | 'on_time_live'
  | 'matches_time_window'
  | 'direct_service'
  | 'verified_fare_available'
  | 'verified_timetable_schedule'
  | 'delayed_warning'
  | 'full_unavailable'
  | 'cancelled_unavailable';

export interface CandidateBusService {
  tripId: string;
  tripCode: string;
  journeyDate: string;
  tripStatus: TripStatus;
  serviceMode: 'daily_trip' | 'verified_timetable';
  isBookable: boolean;
  busId: string | null;
  busRegistrationNumber: string | null;
  busTypeName: string | null;
  depotId: string;
  depotName: string;
  divisionId?: string | null;
  routeId: string;
  routeCode: string;
  routeName: string;
  serviceName: string | null;
  boardingStopId: string;
  boardingStandId: string;
  boardingStandName: string;
  droppingStopId: string;
  droppingStandId: string;
  droppingStandName: string;
  scheduledDeparture: string;
  scheduledArrival: string;
  expectedDeparture?: string | null;
  expectedArrival?: string | null;
  durationMinutes: number | null;
  totalSeats: number | null;
  bookedSeatsCount: number;
  lockedSeatsCount: number;
  availableSeats: number | null;
  baseFareInr: number | null;
  reservationFeeInr: number | null;
  fareVerified: boolean;
  delayStatus: DelayStatus;
  estimatedDelayMinutes: number | null;
  isLiveGpsActive: boolean;
  currentLocationLabel: string | null;
  lastGpsUpdateTime: string | null;
}

export interface ScoreBreakdown {
  availabilityScore: number;
  arrivalScore: number;
  departurePreferenceScore: number;
  durationScore: number;
  punctualityScore: number;
  directBonus: number;
  totalScore: number;
}

export interface RecommendedBusOption {
  service: CandidateBusService;
  rank: number;
  isEligibleForRecommendation: boolean;
  ineligibleReason: 'cancelled' | 'sold_out' | 'completed' | 'insufficient_seats' | null;
  isSignificantlyDelayed: boolean;
  score: number;
  scoreBreakdown: ScoreBreakdown;
  reasonCodes: RecommendationReasonCode[];
  explanation: string;
}

export interface AlternativeBusSuggestion {
  service: CandidateBusService;
  alternativeType: 'next_available' | 'earlier_arrival' | 'alternative_route' | 'less_delayed';
  availableSeats: number | null;
  expectedArrival: string;
  departureDifferenceMinutes: number | null;
  additionalTravelMinutes: number | null;
  reasonCodes: RecommendationReasonCode[];
  explanation: string;
}

export interface ConnectingJourneyLeg {
  service: CandidateBusService;
  fromStandName: string;
  toStandName: string;
  departureTime: string;
  arrivalTime: string;
  availableSeats: number | null;
}

export interface ConnectingJourneyOption {
  id: string;
  transferStandId: string;
  transferStandName: string;
  layoverMinutes: number;
  totalTravelMinutes: number;
  combinedFareInr: number | null;
  bothFaresVerified: boolean;
  bothLegsBookable: boolean;
  firstLeg: ConnectingJourneyLeg;
  secondLeg: ConnectingJourneyLeg;
  explanation: string;
}

export interface DelayAlertInfo {
  affectedTripId: string;
  affectedTripCode: string;
  affectedBusRegistrationNumber: string | null;
  affectedRouteName: string;
  estimatedDelayMinutes: number | null;
  delayStatus: DelayStatus;
  alertMessage: string;
  hasConfirmedAlternatives: boolean;
  bookingUntouchedNotice: string;
}

export interface SmartRecommendationResponse {
  query: {
    fromStand: string;
    toStand: string;
    journeyDate: string;
    language: SupportedLanguage;
    preferences: PassengerJourneyPreferences;
    selectedTripId?: string | null;
  };
  verifiedDataTimestamp: string;
  schemaPending: boolean;
  directServicesCount: number;
  eligibleServicesCount: number;
  recommendedBuses: RecommendedBusOption[];
  unavailableDirectServices: RecommendedBusOption[];
  alternatives: AlternativeBusSuggestion[];
  connectingJourneys: ConnectingJourneyOption[];
  delayAlert: DelayAlertInfo | null;
  summaryText: string;
  aiProviderStatus: AiProviderStatus;
  aiModel: string | null;
  aiNotice: string | null;
  scoringConfig: RecommendationScoringConfig;
}

export interface AiChatHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AiTravelAssistantChatRequest {
  message: string;
  language: SupportedLanguage;
  fromStand?: string;
  toStand?: string;
  journeyDate?: string;
  preferences?: Partial<PassengerJourneyPreferences>;
  selectedTripId?: string;
  pnrNumber?: string;
  contactMobile?: string;
  history?: AiChatHistoryTurn[];
}

export interface AiTravelAssistantChatResponse {
  reply: string;
  verifiedDataTimestamp: string;
  language: SupportedLanguage;
  aiProviderStatus: AiProviderStatus;
  aiModel: string | null;
  aiNotice: string | null;
  recommendationSnapshot: SmartRecommendationResponse | null;
  bookedTripContext: {
    pnrNumber: string;
    routeName: string;
    busRegistrationNumber: string | null;
    journeyDate: string;
    tripStatus: TripStatus;
    delayStatus: DelayStatus;
    estimatedDelayMinutes: number | null;
    bookingUntouchedNotice: string;
  } | null;
}

export interface AiProviderHealthStatus {
  geminiConfigured: boolean;
  activeModel: string | null;
  fallbackEnabled: boolean;
  statusMessage: string;
}

export interface StaffAiAnalyticsRouteRow {
  fromStand: string;
  toStand: string;
  searchCount: number;
  unavailableCount: number;
  alternativesShownCount: number;
  delayAlertsCount: number;
}

export interface StaffAiAnalyticsSnapshot {
  fetchedAt: string;
  schemaPending: boolean;
  scopeRole: string;
  totalRecommendationSearches: number;
  totalAssistantConversations: number;
  totalAlternativeRecommendations: number;
  totalDelayAlerts: number;
  totalUnavailableRouteQueries: number;
  totalConnectingSuggestions: number;
  geminiLiveResponses: number;
  fallbackResponses: number;
  mostSearchedRoutes: StaffAiAnalyticsRouteRow[];
  frequentlyRequestedJourneys: Array<{
    fromStand: string;
    toStand: string;
    journeyDate: string | null;
    requestCount: number;
  }>;
  commonUnavailableRoutes: Array<{
    fromStand: string;
    toStand: string;
    unavailableCount: number;
    connectingSuggestedCount: number;
  }>;
  languageUsage: Array<{
    languageCode: SupportedLanguage;
    count: number;
  }>;
  scoringConfig: RecommendationScoringConfig;
  warnings: string[];
}
