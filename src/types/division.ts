import {
  AuditLogRecord,
  BusStandRecord,
  BusTypeRecord,
  DepotRecord,
  DivisionRecord,
  ProfileStatus,
  RoleRecord,
  TripStatus,
} from './database';
import {
  CorporationAuditLogView,
  CorporationBusView,
  CorporationDataCounts,
  CorporationPendingApprovalPreview,
  CorporationRegistrationSummary,
  CorporationRouteView,
  CorporationTripView,
} from './corporation';

export enum DivisionSection {
  Overview = 'overview',
  Depots = 'depots',
  Employees = 'employees',
  Approvals = 'approvals',
  BusFleet = 'bus_fleet',
  RoutesAndTrips = 'routes_and_trips',
  Reservations = 'reservations',
  LiveOperations = 'live_operations',
  Reports = 'reports',
  AiAnalytics = 'ai_analytics',
  PilotDeployment = 'pilot_deployment',
}

export interface DivisionEmployeeView {
  id: string;
  fullName: string;
  employeeCode: string;
  email: string | null;
  phone: string | null;
  designation: string | null;
  roleId: string;
  roleCode: string;
  roleName: string;
  roleScope: string;
  divisionId: string | null;
  divisionName: string | null;
  depotId: string | null;
  depotName: string | null;
  status: ProfileStatus;
  approvedAt: string | null;
  activatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isSelf: boolean;
  canManageLifecycle: boolean;
  isSampleRecord: boolean;
}

export interface DivisionBusCurrentTripSummary {
  id: string;
  tripCode: string;
  routeCode: string;
  routeName: string;
  journeyDate: string;
  scheduledDeparture: string;
  scheduledArrival: string;
  tripStatus: TripStatus;
}

export interface DivisionBusView extends CorporationBusView {
  currentTrip: DivisionBusCurrentTripSummary | null;
  todayTripsCount: number;
}

export type DivisionGpsState = 'live' | 'stale' | 'unavailable';

export interface DivisionLiveTripMonitorView {
  trip: CorporationTripView;
  bus: DivisionBusView | null;
  gpsState: DivisionGpsState;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  gpsLastPingAt: string | null;
  gpsReason: string;
}

export interface DivisionOverviewMetrics {
  totalDepots: number;
  totalRegisteredBuses: number;
  activeBuses: number;
  maintenanceBuses: number;
  totalEmployees: number;
  activeEmployees: number;
  todayScheduledTrips: number;
  activeTrips: number;
  delayedTrips: number;
  pendingEmployeeApprovals: number;
  pendingAssignedToOfficer: number;
}

export interface DivisionPermissions {
  canManageDepots: boolean;
  canManageBuses: boolean;
  canManageRoutes: boolean;
  canManageTrips: boolean;
  canApproveRequests: boolean;
  canCreateEmployeeRequests: boolean;
}

export interface DivisionPendingApprovalPreview extends CorporationPendingApprovalPreview {
  assignedToMe: boolean;
  assignedApproverId: string | null;
}

export interface DivisionSnapshot {
  fetchedAt: string;
  todayIsoDate: string;
  division: DivisionRecord | null;
  roles: RoleRecord[];
  depots: DepotRecord[];
  busTypes: BusTypeRecord[];
  buses: DivisionBusView[];
  busStands: BusStandRecord[];
  employees: DivisionEmployeeView[];
  routes: CorporationRouteView[];
  trips: CorporationTripView[];
  liveTripMonitors: DivisionLiveTripMonitorView[];
  auditLogs: CorporationAuditLogView[];
  pendingApprovalPreviews: DivisionPendingApprovalPreview[];
  registrationSummary: CorporationRegistrationSummary;
  metrics: DivisionOverviewMetrics;
  permissions: DivisionPermissions;
  dataOrigin: CorporationDataCounts;
  warnings: string[];
}

export interface DivisionDepotInput {
  code: string;
  name: string;
  city: string;
  district: string;
  state: string;
  status: 'active' | 'inactive';
}

export type DivisionAuditLogRecord = AuditLogRecord;
