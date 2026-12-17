import { DatabaseStaffRole, StaffRole } from './staff';

export type OrganizationStatus = 'active' | 'inactive';
export type ProfileStatus = 'invited' | 'active' | 'inactive' | 'suspended';
export type PermissionScope = 'corporation' | 'division' | 'depot';
export type AccountRequestStatus =
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'invited'
  | 'activated'
  | 'cancelled';
export type BusOperationalStatus =
  | 'active'
  | 'maintenance'
  | 'out_of_service'
  | 'retired';
export type RouteStatus = 'active' | 'inactive' | 'draft';
export type TripStatus =
  | 'scheduled'
  | 'boarding'
  | 'departed'
  | 'in_transit'
  | 'delayed'
  | 'completed'
  | 'cancelled';

export type AuditAction =
  | 'login'
  | 'logout'
  | 'employee_created'
  | 'employee_updated'
  | 'employee_deactivated'
  | 'employee_activated'
  | 'employee_suspended'
  | 'employee_reactivated'
  | 'employee_activated_by_officer'
  | 'employee_password_set_by_officer'
  | 'employee_permanently_disabled'
  | 'employee_removed'
  | 'employee_module_permissions_updated'
  | 'account_request_created'
  | 'account_request_approved'
  | 'account_request_rejected'
  | 'self_registration_submitted'
  | 'registration_no_approver_escalated'
  | 'approver_reassigned'
  | 'invitation_sent'
  | 'invitation_resent'
  | 'password_reset_initiated'
  | 'permission_updated'
  | 'organization_settings_updated'
  | 'organization_setup_completed'
  | 'division_created'
  | 'division_updated'
  | 'division_status_changed'
  | 'depot_created'
  | 'depot_updated'
  | 'depot_status_changed'
  | 'department_created'
  | 'department_updated'
  | 'department_status_changed'
  | 'designation_created'
  | 'designation_updated'
  | 'designation_status_changed'
  | 'position_created'
  | 'position_updated'
  | 'position_status_changed'
  | 'officer_assigned'
  | 'officer_assignment_updated'
  | 'officer_replaced'
  | 'officer_deactivated'
  | 'approval_rule_created'
  | 'approval_rule_updated'
  | 'approval_rule_status_changed'
  | 'organization_csv_imported'
  | 'bus_created'
  | 'bus_updated'
  | 'trip_created'
  | 'trip_updated'
  | 'status_changed';

export type AuditEntityType =
  | 'auth'
  | 'profile'
  | 'account_request'
  | 'role_permission'
  | 'notification'
  | 'organization_settings'
  | 'division'
  | 'depot'
  | 'department'
  | 'designation'
  | 'organizational_position'
  | 'officer_assignment'
  | 'approval_hierarchy_rule'
  | 'organization_import'
  | 'bus'
  | 'bus_stand'
  | 'route'
  | 'route_stop'
  | 'trip';

export type RoleScopeLevel = 'corporation' | 'division' | 'depot' | 'crew';

export interface RoleRecord {
  id: string;
  code: DatabaseStaffRole;
  name: string;
  scope_level: RoleScopeLevel;
  portal_group: StaffRole;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface DivisionRecord {
  id: string;
  code: string;
  name: string;
  region: string | null;
  status: OrganizationStatus;
  created_at: string;
  updated_at: string;
}

export interface DepotRecord {
  id: string;
  division_id: string;
  code: string;
  name: string;
  city: string;
  district: string | null;
  state: string;
  status: OrganizationStatus;
  created_at: string;
  updated_at: string;
}

export interface ProfileRecord {
  id: string;
  full_name: string;
  employee_code: string;
  phone: string | null;
  designation?: string | null;
  role_id: string;
  division_id: string | null;
  depot_id: string | null;
  created_by?: string | null;
  reports_to?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  activated_at?: string | null;
  account_request_id?: string | null;
  status: ProfileStatus;
  approved_modules?: string[] | null;
  created_at: string;
  updated_at: string;
}

export interface RoleCreationPermissionRecord {
  id: string;
  creator_role_id: string;
  target_role_id: string;
  organizational_scope: PermissionScope;
  allowed: boolean;
  allow_self_reporting_officer: boolean;
  requires_additional_approval: boolean;
  created_at: string;
  updated_at: string;
}

export interface RoleApprovalPermissionRecord {
  id: string;
  approver_role_id: string;
  target_role_id: string;
  organizational_scope: PermissionScope;
  allowed: boolean;
  priority: number;
  created_at: string;
  updated_at: string;
}

export type AccountRequestSource = 'officer_initiated' | 'self_registration';

export interface EmployeeAccountRequestRecord {
  id: string;
  employee_name: string;
  employee_code: string;
  email: string;
  phone: string | null;
  designation: string | null;
  department?: string | null;
  request_source?: AccountRequestSource;
  no_approver_escalated?: boolean;
  reporting_officer_label?: string | null;
  requested_role_id: string;
  division_id: string | null;
  depot_id: string | null;
  reports_to: string | null;
  created_by: string | null;
  assigned_approver_id: string | null;
  approval_status: AccountRequestStatus;
  approval_reason: string | null;
  approved_modules?: string[] | null;
  approved_by: string | null;
  approved_at: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  provisioned_user_id: string | null;
  invited_at: string | null;
  activated_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface StaffGovernanceNotificationRecord {
  id: string;
  notification_type: 'no_approver_found' | 'registration_escalated';
  target_role_scope: 'corporation';
  account_request_id: string | null;
  division_id: string | null;
  depot_id: string | null;
  title: string;
  message: string;
  is_resolved: boolean;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
}

export interface BusTypeRecord {
  id: string;
  code: string;
  name: string;
  description: string | null;
  default_capacity: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface BusRecord {
  id: string;
  registration_number: string;
  bus_type_id: string;
  capacity: number;
  depot_id: string;
  operational_status: BusOperationalStatus;
  created_at: string;
  updated_at: string;
}

export interface BusStandRecord {
  id: string;
  code: string;
  name: string;
  city: string;
  district: string | null;
  state: string;
  depot_id: string | null;
  status: OrganizationStatus;
  latitude?: number | null;
  longitude?: number | null;
  created_at: string;
  updated_at: string;
}

export interface RouteRecord {
  id: string;
  route_code: string;
  route_name: string;
  source_stand_id: string;
  destination_stand_id: string;
  depot_id: string;
  distance_km: number | null;
  estimated_duration_minutes: number | null;
  status: RouteStatus;
  created_at: string;
  updated_at: string;
}

export interface RouteStopRecord {
  id: string;
  route_id: string;
  bus_stand_id: string;
  stop_sequence: number;
  distance_from_origin_km: number | null;
  scheduled_offset_minutes: number | null;
  created_at: string;
  updated_at: string;
}

export interface TripRecord {
  id: string;
  trip_code: string;
  route_id: string;
  depot_id: string;
  journey_date: string;
  bus_id: string | null;
  driver_id: string | null;
  conductor_id: string | null;
  scheduled_departure: string;
  scheduled_arrival: string;
  actual_departure: string | null;
  actual_arrival: string | null;
  trip_status: TripStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type GpsTrackingState =
  | 'active'
  | 'paused'
  | 'permission_denied'
  | 'offline'
  | 'stopped';

export interface BusLiveLocationRecord {
  trip_id: string;
  bus_id: string;
  depot_id: string;
  latitude: number | null;
  longitude: number | null;
  accuracy_meters: number | null;
  speed_kmph: number | null;
  heading_deg: number | null;
  gps_recorded_at: string;
  server_received_at: string;
  tracking_state: GpsTrackingState;
  is_active: boolean;
  updated_at: string;
}

export type TripStopEventType = 'arrived' | 'departed' | 'skipped';
export type StopEventConfirmedBy =
  | 'driver_gps_auto'
  | 'driver'
  | 'conductor'
  | 'depot_staff';

export interface TripStopEventRecord {
  id: string;
  trip_id: string;
  route_stop_id: string;
  bus_stand_id: string;
  depot_id: string;
  event_type: TripStopEventType;
  confirmed_by: StopEventConfirmedBy;
  arrived_at: string | null;
  departed_at: string | null;
  delay_minutes: number | null;
  created_at: string;
  updated_at: string;
}

export interface AuditLogRecord {
  id: string;
  user_id: string | null;
  division_id: string | null;
  depot_id: string | null;
  action: AuditAction;
  entity_type: AuditEntityType;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}
