import {
  BusLiveLocationRecord,
  TripStatus,
  TripStopEventRecord,
} from './database';

export type DelayStatus =
  | 'ON_TIME'
  | 'DELAYED'
  | 'AHEAD_OF_SCHEDULE'
  | 'LOCATION_UNAVAILABLE'
  | 'CANCELLED'
  | 'SCHEDULE_UNAVAILABLE';

export type RouteStopProgressStatus =
  | 'completed'
  | 'current'
  | 'upcoming'
  | 'delayed';

export type GpsValidationState =
  | 'valid'
  | 'stale'
  | 'unavailable'
  | 'invalid_coordinates'
  | 'bus_reassigned'
  | 'permission_denied'
  | 'device_offline'
  | 'trip_inactive'
  | 'route_deviation';

export interface GpsValidationResult {
  isValidLive: boolean;
  isRouteDeviated: boolean;
  state: GpsValidationState;
  reason: string;
  publicMessage: string;
  ageSeconds: number | null;
  deviationDistanceKm: number | null;
}

export interface OrderedRouteStopInput {
  route_stop_id: string;
  bus_stand_id: string;
  stand_code: string;
  stand_name: string;
  city: string;
  stop_sequence: number;
  distance_from_origin_km: number | null;
  scheduled_offset_minutes: number | null;
  latitude: number | null;
  longitude: number | null;
}

export type PassengerServiceMode =
  | 'live_tracked'
  | 'scheduled_trip'
  | 'verified_timetable';

export interface LiveTripEvaluationInput {
  tripId: string;
  tripCode: string;
  journeyDate: string;
  tripStatus: TripStatus;
  scheduledDeparture: string | null;
  scheduledArrival: string | null;
  actualDeparture: string | null;
  actualArrival: string | null;
  busId: string | null;
  busRegistrationNumber: string | null;
  busTypeName: string | null;
  depotName: string | null;
  routeId: string;
  routeCode: string;
  routeName: string;
  routeDistanceKm: number | null;
  routeEstimatedDurationMinutes: number | null;
  stops: OrderedRouteStopInput[];
  liveLocation: BusLiveLocationRecord | null;
  stopEvents: TripStopEventRecord[];
  selectedBoardingStopId?: string | null;
  selectedDestinationStopId?: string | null;
  serviceMode?: PassengerServiceMode;
  serviceName?: string | null;
  timetableCode?: string | null;
  operatingDays?: string[];
  isVerifiedTimetable?: boolean;
}

export interface RouteProgressStopItem {
  routeStopId: string;
  busStandId: string;
  standCode: string;
  standName: string;
  city: string;
  stopSequence: number;
  distanceFromOriginKm: number | null;
  remainingDistanceKm: number | null;
  scheduledArrivalTime: string | null;
  expectedArrivalTime: string | null;
  actualArrivedAt: string | null;
  actualDepartedAt: string | null;
  delayMinutes: number | null;
  status: RouteStopProgressStatus;
  isConfirmedStop: boolean;
  confirmedBy: string | null;
  isSelectedBoarding: boolean;
  isSelectedDestination: boolean;
}

export interface UpcomingStopArrivalPrediction {
  routeStopId: string;
  standName: string;
  city: string;
  stopSequence: number;
  scheduledArrivalTime: string | null;
  expectedArrivalTime: string | null;
  remainingDistanceKm: number | null;
  delayMinutes: number | null;
  delayStatus: DelayStatus;
}

export interface LiveTripEtaEvaluation {
  tripId: string;
  tripCode: string;
  tripStatus: TripStatus;
  busRegistrationNumber: string;
  busTypeName: string | null;
  depotName: string | null;
  routeCode: string;
  routeName: string;
  currentLocationLabel: string;
  currentStopSequence: number | null;
  selectedBoardingStandName: string | null;
  selectedDestinationStandName: string | null;
  scheduledBoardingArrivalTime: string | null;
  expectedBoardingArrivalTime: string | null;
  remainingDistanceToBoardingKm: number | null;
  estimatedDelayMinutes: number | null;
  delayStatus: DelayStatus;
  gpsValidation: GpsValidationResult;
  lastGpsUpdateTime: string | null;
  effectiveSpeedKmph: number | null;
  completionPercentage: number;
  hasScheduleInformation: boolean;
  warnings: string[];
  routeProgress: RouteProgressStopItem[];
  nextUpcomingArrival: UpcomingStopArrivalPrediction | null;
  serviceMode: PassengerServiceMode;
  serviceName: string | null;
  timetableCode: string | null;
  operatingDays: string[];
  isVerifiedTimetable: boolean;
  scheduledDepartureTime: string | null;
  scheduledDestinationArrivalTime: string | null;
}

export interface PublicBusStandOption {
  id: string;
  code: string;
  name: string;
  city: string;
  district: string | null;
  state: string;
  latitude: number | null;
  longitude: number | null;
}

export interface PassengerSearchTripPayload {
  trip_id: string;
  trip_code: string;
  journey_date: string;
  trip_status: TripStatus;
  scheduled_departure: string;
  scheduled_arrival: string;
  actual_departure: string | null;
  actual_arrival: string | null;
  bus_id: string | null;
  bus_registration_number: string | null;
  bus_type_name: string | null;
  depot_name: string | null;
  route_id: string;
  route_code: string;
  route_name: string;
  route_distance_km: number | null;
  route_estimated_duration_minutes: number | null;
  boarding_stop_id: string;
  boarding_stand_id: string;
  boarding_stand_name: string;
  boarding_stop_sequence: number;
  destination_stop_id: string;
  destination_stand_id: string;
  destination_stand_name: string;
  destination_stop_sequence: number;
  service_name?: string | null;
  timetable_code?: string | null;
  operating_days?: string[];
  is_verified_timetable?: boolean;
  service_mode?: PassengerServiceMode;
  stops: OrderedRouteStopInput[];
  live_location: BusLiveLocationRecord | null;
  stop_events: TripStopEventRecord[];
}

export interface StaffLiveEtaSummary {
  totalActiveBuses: number;
  onTimeBuses: number;
  aheadOfScheduleBuses: number;
  delayedBuses: number;
  busesWithoutGps: number;
  routeDeviatedBuses: number;
  evaluations: LiveTripEtaEvaluation[];
  upcomingArrivals: Array<{
    tripId: string;
    tripCode: string;
    busRegistrationNumber: string;
    routeName: string;
    depotName: string | null;
    prediction: UpcomingStopArrivalPrediction;
    gpsValidation: GpsValidationResult;
    lastGpsUpdateTime: string | null;
  }>;
}
