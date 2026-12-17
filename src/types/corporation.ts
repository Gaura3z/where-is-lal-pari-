import {
  AuditLogRecord,
  BusOperationalStatus,
  BusRecord,
  BusStandRecord,
  BusTypeRecord,
  DepotRecord,
  DivisionRecord,
  OrganizationStatus,
  ProfileStatus,
  RoleRecord,
  RouteRecord,
  RouteStopRecord,
  RouteStatus,
  TripRecord,
  TripStatus,
} from './database';

export enum CorporationSection {
  Overview = 'overview',
  OrganizationManagement = 'organization_management',
  ApprovalHierarchy = 'approval_hierarchy',
  OfficialData = 'official_data',
  DataImport = 'data_import',
  Divisions = 'divisions',
  Depots = 'depots',
  BusFleet = 'bus_fleet',
  Employees = 'employees',
  RolePermissions = 'role_permissions',
  Routes = 'routes',
  BusStands = 'bus_stands',
  TripsAndServices = 'trips_and_services',
  Reservations = 'reservations',
  DelaysAndIncidents = 'delays_and_incidents',
  ReportsAndAnalytics = 'reports_and_analytics',
  AiAnalytics = 'ai_analytics',
  Notifications = 'notifications',
  AuditLogs = 'audit_logs',
  PilotDeployment = 'pilot_deployment',
  Settings = 'settings',
}

export interface CorporationEmployeeView {
  id: string;
  fullName: string;
  employeeCode: string;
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
  createdAt: string;
  updatedAt: string;
  isSampleRecord: boolean;
}

export interface CorporationBusView extends BusRecord {
  busTypeName: string;
  busTypeCode: string;
  depotName: string;
  depotCode: string;
  divisionId: string;
  divisionName: string;
  isSampleRecord: boolean;
}

export interface CorporationRouteStopView extends RouteStopRecord {
  standName: string;
  standCode: string;
  standCity: string;
}

export interface CorporationRouteView extends RouteRecord {
  sourceStandName: string;
  sourceStandCity: string;
  destinationStandName: string;
  destinationStandCity: string;
  depotName: string;
  divisionId: string;
  divisionName: string;
  stops: CorporationRouteStopView[];
  isSampleRecord: boolean;
}

export interface CorporationTripView extends TripRecord {
  routeCode: string;
  routeName: string;
  originStandName: string;
  destinationStandName: string;
  busRegistrationNumber: string | null;
  depotName: string;
  divisionId: string;
  divisionName: string;
  driverName: string | null;
  conductorName: string | null;
  isSampleRecord: boolean;
}

export interface CorporationAuditLogView extends AuditLogRecord {
  actorLabel: string;
  divisionName: string | null;
  depotName: string | null;
}

export interface CorporationOverviewMetrics {
  totalDivisions: number;
  totalDepots: number;
  totalRegisteredBuses: number;
  activeBuses: number;
  maintenanceBuses: number;
  totalEmployees: number;
  todayScheduledTrips: number;
  runningTrips: number;
  delayedTrips: number;
  completedTrips: number;
  pendingEmployeeApprovals: number;
}

export interface CorporationRegistrationSummary {
  total: number;
  pendingApproval: number;
  approved: number;
  invited: number;
  activated: number;
  rejected: number;
  cancelled: number;
}

export interface CorporationPendingApprovalPreview {
  id: string;
  employeeName: string;
  employeeCode: string;
  designation: string | null;
  roleName: string;
  divisionName: string | null;
  depotName: string | null;
  escalated: boolean;
  createdAt: string;
}

export interface CorporationDataCounts {
  sampleRecordsCount: number;
  officialRecordsCount: number;
  hasAnySampleRecords: boolean;
}

export interface CorporationSnapshot {
  fetchedAt: string;
  todayIsoDate: string;
  roles: RoleRecord[];
  divisions: DivisionRecord[];
  depots: DepotRecord[];
  busTypes: BusTypeRecord[];
  buses: CorporationBusView[];
  busStands: BusStandRecord[];
  employees: CorporationEmployeeView[];
  routes: CorporationRouteView[];
  trips: CorporationTripView[];
  auditLogs: CorporationAuditLogView[];
  pendingApprovalPreviews: CorporationPendingApprovalPreview[];
  registrationSummary: CorporationRegistrationSummary;
  metrics: CorporationOverviewMetrics;
  dataOrigin: CorporationDataCounts;
  warnings: string[];
}

export interface DivisionInput {
  code: string;
  name: string;
  region: string;
  status: OrganizationStatus;
}

export interface DepotInput {
  division_id: string;
  code: string;
  name: string;
  city: string;
  district: string;
  state: string;
  status: OrganizationStatus;
}

export interface BusInput {
  registration_number: string;
  bus_type_id: string;
  capacity: number;
  depot_id: string;
  operational_status: BusOperationalStatus;
}

export interface BusTypeInput {
  code: string;
  name: string;
  description: string;
  default_capacity: number;
  is_active: boolean;
}

export interface BusStandInput {
  code: string;
  name: string;
  city: string;
  district: string;
  state: string;
  depot_id: string | null;
  status: OrganizationStatus;
}

export interface RouteStopDraft {
  bus_stand_id: string;
  stop_sequence: number;
  distance_from_origin_km: number | null;
  scheduled_offset_minutes: number | null;
}

export interface RouteInput {
  route_code: string;
  route_name: string;
  source_stand_id: string;
  destination_stand_id: string;
  depot_id: string;
  distance_km: number | null;
  estimated_duration_minutes: number | null;
  status: RouteStatus;
  stops: RouteStopDraft[];
}

export interface TripInput {
  trip_code: string;
  route_id: string;
  depot_id: string;
  journey_date: string;
  bus_id: string | null;
  driver_id: string | null;
  conductor_id: string | null;
  scheduled_departure: string;
  scheduled_arrival: string;
  trip_status: TripStatus;
  notes: string;
}

export interface TripUpdateInput {
  bus_id: string | null;
  driver_id: string | null;
  conductor_id: string | null;
  scheduled_departure: string;
  scheduled_arrival: string;
  trip_status: TripStatus;
  notes: string;
}
