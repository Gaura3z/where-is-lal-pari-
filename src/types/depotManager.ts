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
  CorporationDataCounts,
  CorporationPendingApprovalPreview,
  CorporationRegistrationSummary,
  CorporationRouteStopView,
  CorporationRouteView,
  CorporationTripView,
} from './corporation';
import { DivisionBusCurrentTripSummary, DivisionGpsState } from './division';
import { CrewAvailabilityStatus, DepotOpsBusView } from './depotOperations';

export enum DepotManagerSection {
  Overview = 'overview',
  Employees = 'employees',
  Approvals = 'approvals',
  Buses = 'buses',
  DailyService = 'daily_service',
  Reservations = 'reservations',
  CrewMonitoring = 'crew_monitoring',
  Maintenance = 'maintenance',
  LiveMonitoring = 'live_monitoring',
  OfficialData = 'official_data',
  Reports = 'reports',
  AiAnalytics = 'ai_analytics',
  PilotDeployment = 'pilot_deployment',
}

export interface DepotManagerOperationalIssue {
  tripId: string;
  tripCode: string;
  journeyDate: string;
  routeName: string;
  tripStatus: TripStatus;
  note: string | null;
}

export interface DepotManagerEmployeeView {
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
  completedTripsCount: number;
  activeTripsCount: number;
  delayedTripsCount: number;
  cancelledTripsCount: number;
  availability: CrewAvailabilityStatus;
  reportedIssues: DepotManagerOperationalIssue[];
  canManageLifecycle: boolean;
  isSelf: boolean;
  approvedAt: string | null;
  activatedAt: string | null;
  isSampleRecord: boolean;
}

export interface DepotManagerBusView extends DepotOpsBusView {
  assignedDriverName: string | null;
  assignedConductorName: string | null;
  lastUpdatedAt: string;
}

export interface DepotManagerGpsView {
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
  lastGpsUpdate: string | null;
  gpsState: DivisionGpsState;
  gpsReason: string;
  routeStops: CorporationRouteStopView[];
}

export interface DepotManagerMaintenanceHistoryItem {
  id: string;
  action: string;
  entityId: string | null;
  actorName: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface DepotManagerOverviewMetrics {
  totalBuses: number;
  activeBuses: number;
  maintenanceBuses: number;
  inactiveBuses: number;
  totalDrivers: number;
  totalConductors: number;
  otherDepotEmployees: number;
  todayScheduledTrips: number;
  activeTrips: number;
  completedTrips: number;
  delayedTrips: number;
  cancelledTrips: number;
  pendingEmployeeApprovals: number;
  pendingAssignedToManager: number;
}

export interface DepotManagerPermissions {
  canManageBuses: boolean;
  canManageTrips: boolean;
  canManageSubordinateLifecycle: boolean;
  canApproveRequests: boolean;
  canCreateEmployeeRequests: boolean;
}

export interface DepotManagerPendingApprovalPreview extends CorporationPendingApprovalPreview {
  assignedToMe: boolean;
  assignedApproverId: string | null;
}

export interface DepotManagerSnapshot {
  fetchedAt: string;
  todayIsoDate: string;
  division: DivisionRecord | null;
  depot: DepotRecord | null;
  roles: RoleRecord[];
  busTypes: BusTypeRecord[];
  busStands: BusStandRecord[];
  buses: DepotManagerBusView[];
  employees: DepotManagerEmployeeView[];
  drivers: DepotManagerEmployeeView[];
  conductors: DepotManagerEmployeeView[];
  otherEmployees: DepotManagerEmployeeView[];
  routes: CorporationRouteView[];
  trips: CorporationTripView[];
  gpsMonitors: DepotManagerGpsView[];
  maintenanceHistory: DepotManagerMaintenanceHistoryItem[];
  auditLogs: AuditLogRecord[];
  pendingApprovalPreviews: DepotManagerPendingApprovalPreview[];
  registrationSummary: CorporationRegistrationSummary;
  metrics: DepotManagerOverviewMetrics;
  permissions: DepotManagerPermissions;
  dataOrigin: CorporationDataCounts;
  warnings: string[];
}
