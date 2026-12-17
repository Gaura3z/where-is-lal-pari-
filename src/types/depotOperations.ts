import {
  BusStandRecord,
  BusTypeRecord,
  DepotRecord,
  DivisionRecord,
  ProfileStatus,
  RoleRecord,
  TripStatus,
} from './database';
import {
  CorporationBusView,
  CorporationDataCounts,
  CorporationPendingApprovalPreview,
  CorporationRegistrationSummary,
  CorporationRouteView,
  CorporationTripView,
} from './corporation';
import { DivisionBusCurrentTripSummary, DivisionGpsState } from './division';

export enum DepotOpsSection {
  Overview = 'overview',
  BusManagement = 'bus_management',
  CrewManagement = 'crew_management',
  RouteManagement = 'route_management',
  TripScheduling = 'trip_scheduling',
  TripAssignments = 'trip_assignments',
  Reservations = 'reservations',
  DailyOperations = 'daily_operations',
  GpsMonitoring = 'gps_monitoring',
  Maintenance = 'maintenance',
  Reports = 'reports',
  AiAnalytics = 'ai_analytics',
  OfficialData = 'official_data',
  PilotDeployment = 'pilot_deployment',
  Approvals = 'approvals',
}

export type CrewAvailabilityStatus =
  | 'available'
  | 'assigned_today'
  | 'on_trip'
  | 'unavailable';

export interface DepotOpsCrewMemberView {
  id: string;
  fullName: string;
  employeeCode: string;
  designation: string | null;
  roleId: string;
  roleCode: string;
  roleName: string;
  email: string | null;
  phone: string | null;
  status: ProfileStatus;
  currentAssignment: DivisionBusCurrentTripSummary | null;
  todayTripsCount: number;
  totalAssignedTrips: number;
  availability: CrewAvailabilityStatus;
  canAssignToTrips: boolean;
  isSelf: boolean;
  isSampleRecord: boolean;
}

export interface DepotOpsBusView extends CorporationBusView {
  currentTrip: DivisionBusCurrentTripSummary | null;
  todayTripsCount: number;
  upcomingTripsCount: number;
  maintenanceDate: string | null;
  reportedIssue: string | null;
}

export interface DepotOpsGpsMonitorView {
  id: string;
  busId: string | null;
  busRegistrationNumber: string;
  tripId: string | null;
  tripCode: string | null;
  routeCode: string | null;
  routeName: string | null;
  journeyDate: string | null;
  tripStatus: TripStatus | null;
  lastKnownLocation: string | null;
  lastUpdateTime: string | null;
  gpsState: DivisionGpsState;
  gpsReason: string;
}

export interface DepotOpsOverviewMetrics {
  totalBuses: number;
  activeBuses: number;
  maintenanceBuses: number;
  inactiveBuses: number;
  totalDrivers: number;
  totalConductors: number;
  todayScheduledTrips: number;
  activeTrips: number;
  completedTrips: number;
  delayedTrips: number;
  pendingOperationalAssignments: number;
  pendingEmployeeApprovals: number;
  pendingAssignedToOfficer: number;
}

export interface DepotOpsPermissions {
  canManageBuses: boolean;
  canManageRoutes: boolean;
  canManageTrips: boolean;
  canApproveRequests: boolean;
  canCreateEmployeeRequests: boolean;
}

export interface DepotOpsPendingApprovalPreview extends CorporationPendingApprovalPreview {
  assignedToMe: boolean;
  assignedApproverId: string | null;
}

export interface DepotOpsSnapshot {
  fetchedAt: string;
  todayIsoDate: string;
  division: DivisionRecord | null;
  depot: DepotRecord | null;
  roles: RoleRecord[];
  busTypes: BusTypeRecord[];
  busStands: BusStandRecord[];
  buses: DepotOpsBusView[];
  employees: DepotOpsCrewMemberView[];
  drivers: DepotOpsCrewMemberView[];
  conductors: DepotOpsCrewMemberView[];
  routes: CorporationRouteView[];
  trips: CorporationTripView[];
  gpsMonitors: DepotOpsGpsMonitorView[];
  pendingApprovalPreviews: DepotOpsPendingApprovalPreview[];
  registrationSummary: CorporationRegistrationSummary;
  metrics: DepotOpsOverviewMetrics;
  permissions: DepotOpsPermissions;
  dataOrigin: CorporationDataCounts;
  warnings: string[];
}

export interface TripConflictCandidate {
  journey_date: string;
  scheduled_departure: string;
  scheduled_arrival: string;
  bus_id: string | null;
  driver_id: string | null;
  conductor_id: string | null;
}

export interface TripConflictCheckResult {
  hasConflict: boolean;
  messages: string[];
}
