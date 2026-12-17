import type {
  BusLiveLocationRecord,
  GpsTrackingState,
  TripStatus,
  TripStopEventRecord,
} from './database';

export enum DriverNavSection {
  Dashboard = 'dashboard',
  MyTrips = 'my-trips',
  TripDetails = 'trip-details',
  LiveGps = 'live-gps',
  VehicleInspection = 'vehicle-inspection',
  ReportProblem = 'report-problem',
  RouteInfo = 'route-info',
  Notifications = 'notifications',
  Profile = 'profile',
}

export type DriverDisplayTripStatus =
  | 'upcoming'
  | 'ready_to_start'
  | 'in_progress'
  | 'delayed'
  | 'completed'
  | 'cancelled';

export type DriverGpsDisplayState =
  | 'gps_active'
  | 'connecting'
  | 'permission_denied'
  | 'gps_unavailable'
  | 'connection_lost';

export type DriverIncidentCategory =
  | 'engine_problem'
  | 'brake_problem'
  | 'tyre_problem'
  | 'electrical_problem'
  | 'accident_road_incident'
  | 'traffic_problem'
  | 'route_obstruction'
  | 'gps_problem'
  | 'other';

export type VehicleInspectionOverallStatus = 'ready' | 'problem_reported';

export interface VehicleInspectionChecklistInput {
  brakesOk: boolean;
  tyresOk: boolean;
  headlightsOk: boolean;
  indicatorsOk: boolean;
  mirrorsOk: boolean;
  hornOk: boolean;
  doorsOk: boolean;
  emergencyEquipmentOk: boolean;
  fuelLevelOk: boolean;
  generalConditionOk: boolean;
}

export interface DriverVehicleInspectionRecord extends VehicleInspectionChecklistInput {
  id: string;
  tripId: string;
  busId: string;
  depotId: string;
  driverId: string;
  overallStatus: VehicleInspectionOverallStatus;
  notes: string | null;
  linkedIncidentId: string | null;
  inspectedAt: string;
}

export interface DriverTripStopItem {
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

export interface DriverLiveLocationState extends BusLiveLocationRecord {
  active_source_role?: 'driver' | 'conductor' | 'depot_staff';
  active_source_user_id?: string | null;
  source_claimed_at?: string | null;
}

export interface DriverAssignedTrip {
  id: string;
  tripCode: string;
  journeyDate: string;
  tripStatus: TripStatus;
  displayStatus: DriverDisplayTripStatus;
  scheduledDeparture: string;
  scheduledArrival: string;
  actualDeparture: string | null;
  actualArrival: string | null;
  depotId: string;
  depotName: string;
  depotCode: string | null;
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
  conductorId: string | null;
  conductorName: string | null;
  conductorEmployeeCode: string | null;
  conductorPhone: string | null;
  notes: string | null;
  stops: DriverTripStopItem[];
  liveLocation: DriverLiveLocationState | null;
  stopEvents: TripStopEventRecord[];
  latestInspection: DriverVehicleInspectionRecord | null;
  inspections: DriverVehicleInspectionRecord[];
}

export interface DriverDashboardSummary {
  todayDateIst: string;
  todaysAssignedTrips: number;
  upcomingTripsCount: number;
  completedTrips: number;
  activeTrips: number;
  currentTripStatusLabel: string;
  unreadNotifications: number;
  openIncidentsCount: number;
}

export interface DriverProfileInfo {
  id: string;
  fullName: string;
  employeeCode: string;
  email: string;
  phone: string | null;
  designation: string | null;
  status: string;
  roleCode: 'driver';
  roleName: string;
  depotId: string;
  depotCode: string | null;
  depotName: string;
  divisionId: string | null;
  divisionName: string | null;
  activatedAt: string | null;
  approvedAt: string | null;
}

export interface DriverDashboardPayload {
  profile: DriverProfileInfo;
  summary: DriverDashboardSummary;
  trips: DriverAssignedTrip[];
  liveGpsSchemaAvailable: boolean;
  inspectionSchemaAvailable: boolean;
  incidentSchemaAvailable: boolean;
  photoStorageAvailable: boolean;
  migrationWarnings: string[];
}

export interface DriverIncidentRecord {
  id: string;
  incidentCode: string;
  category: DriverIncidentCategory | string;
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

export interface DriverGpsPublishInput {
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

export interface DriverGpsConflictError {
  code: 'GPS_SOURCE_ACTIVE_ON_CONDUCTOR';
  error: string;
  activeSourceRole: string;
  lastUpdatedAt: string;
}
