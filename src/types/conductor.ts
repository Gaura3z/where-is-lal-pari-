import type {
  BusLiveLocationRecord,
  GpsTrackingState,
  TripStatus,
  TripStopEventRecord,
} from './database';

export enum ConductorNavSection {
  Dashboard = 'dashboard',
  MyTrips = 'my-trips',
  TripDetails = 'trip-details',
  LiveLocation = 'live-location',
  PassengerBoarding = 'passenger-boarding',
  BusStands = 'bus-stands',
  ReportIssue = 'report-issue',
  Notifications = 'notifications',
  Profile = 'profile',
}

export type ConductorDisplayTripStatus =
  | 'scheduled'
  | 'ready_to_start'
  | 'in_progress'
  | 'delayed'
  | 'completed'
  | 'cancelled';

export type ConductorIncidentCategory =
  | 'traffic_congestion'
  | 'vehicle_breakdown'
  | 'gps_failure'
  | 'route_obstruction'
  | 'passenger_emergency'
  | 'unexpected_delay'
  | 'other';

export type PassengerBoardingState = 'not_boarded' | 'boarded' | 'no_show';

export interface ConductorTripStopItem {
  routeStopId: string;
  busStandId: string;
  standCode: string;
  standName: string;
  city: string;
  stopSequence: number;
  distanceFromOriginKm: number | null;
  scheduledOffsetMinutes: number | null;
  scheduledArrivalTime: string | null;
  scheduledDepartureTime: string | null;
  latitude: number | null;
  longitude: number | null;
  actualArrivalTime: string | null;
  actualDepartureTime: string | null;
  eventType: TripStopEventRecord['event_type'] | null;
  confirmedBy: TripStopEventRecord['confirmed_by'] | null;
  delayMinutes: number | null;
  stopStatus: 'completed' | 'current' | 'upcoming';
}

export interface ConductorLiveLocationState extends BusLiveLocationRecord {
  active_source_role?: 'driver' | 'conductor' | 'depot_staff';
  active_source_user_id?: string | null;
  source_claimed_at?: string | null;
}

export interface ConductorAssignedTrip {
  id: string;
  tripCode: string;
  journeyDate: string;
  tripStatus: TripStatus;
  displayStatus: ConductorDisplayTripStatus;
  scheduledDeparture: string;
  scheduledArrival: string;
  actualDeparture: string | null;
  actualArrival: string | null;
  depotId: string;
  depotName: string;
  busId: string | null;
  busRegistrationNumber: string | null;
  busTypeName: string | null;
  busCapacity: number | null;
  routeId: string;
  routeCode: string;
  routeName: string;
  startingStandName: string;
  destinationStandName: string;
  routeDistanceKm: number | null;
  routeEstimatedDurationMinutes: number | null;
  driverId: string | null;
  driverName: string | null;
  driverEmployeeCode: string | null;
  driverPhone: string | null;
  notes: string | null;
  stops: ConductorTripStopItem[];
  liveLocation: ConductorLiveLocationState | null;
  stopEvents: TripStopEventRecord[];
  confirmedPassengerCount: number;
  boardedPassengerCount: number;
  pendingBoardingCount: number;
}

export interface ConductorDashboardSummary {
  todayDateIst: string;
  todaysAssignedTrips: number;
  completedTrips: number;
  activeTrips: number;
  pendingBoardingActivities: number;
  unreadNotifications: number;
  openIncidentsCount: number;
}

export interface ConductorProfileInfo {
  id: string;
  fullName: string;
  employeeCode: string;
  email: string;
  phone: string | null;
  designation: string | null;
  status: string;
  roleCode: 'conductor';
  roleName: string;
  depotId: string;
  depotCode: string | null;
  depotName: string;
  divisionId: string | null;
  divisionName: string | null;
  activatedAt: string | null;
  approvedAt: string | null;
}

export interface ConductorDashboardPayload {
  profile: ConductorProfileInfo;
  summary: ConductorDashboardSummary;
  trips: ConductorAssignedTrip[];
  bookingIntegrationAvailable: boolean;
  liveGpsSchemaAvailable: boolean;
  incidentSchemaAvailable: boolean;
  migrationWarnings: string[];
}

export interface ConductorBoardingPassenger {
  passengerId: string;
  bookingId: string;
  pnrNumber: string;
  passengerName: string;
  seatNumber: string;
  boardingStandName: string;
  droppingStandName: string;
  bookingStatus: string;
  paymentStatus: string;
  boardingStatus: PassengerBoardingState;
  boardedAt: string | null;
}

export interface ConductorTripBoardingPayload {
  tripId: string;
  tripCode: string;
  bookingIntegrationAvailable: boolean;
  boardingColumnAvailable: boolean;
  totalPassengers: number;
  boardedCount: number;
  notBoardedCount: number;
  passengers: ConductorBoardingPassenger[];
}

export interface ConductorTicketVerificationResult {
  verified: boolean;
  reason: string;
  pnrNumber: string | null;
  bookingStatus: string | null;
  paymentStatus: string | null;
  boardingStandName: string | null;
  droppingStandName: string | null;
  belongsToAssignedTrip: boolean;
  passengers: ConductorBoardingPassenger[];
}

export interface ConductorIncidentRecord {
  id: string;
  incidentCode: string;
  category: ConductorIncidentCategory | string;
  title: string;
  description: string;
  relatedTripId: string | null;
  relatedBusNumber: string | null;
  severity: 'low' | 'medium' | 'high' | 'critical';
  status: 'open' | 'investigating' | 'resolved' | 'closed';
  latitude: number | null;
  longitude: number | null;
  locationLabel: string | null;
  reportedAt: string;
  resolutionNotes: string | null;
}

export interface ConductorGpsPublishInput {
  tripId: string;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  speedKmph: number | null;
  headingDeg: number | null;
  gpsRecordedAt: string;
  trackingState: GpsTrackingState;
  takeOverSource?: boolean;
}

export interface ConductorGpsConflictError {
  code: 'GPS_SOURCE_ACTIVE_ON_DRIVER';
  error: string;
  activeSourceRole: string;
  lastUpdatedAt: string;
}
