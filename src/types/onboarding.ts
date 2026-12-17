import {
  AccountRequestSource,
  AccountRequestStatus,
  DepotRecord,
  DivisionRecord,
  EmployeeAccountRequestRecord,
  PermissionScope,
  ProfileStatus,
  RoleApprovalPermissionRecord,
  RoleCreationPermissionRecord,
  RoleRecord,
  StaffGovernanceNotificationRecord,
} from './database';

export type StaffLifecycleAction =
  | 'resend_invitation'
  | 'initiate_password_reset'
  | 'set_employee_password'
  | 'update_module_permissions'
  | 'suspend_employee'
  | 'reactivate_employee'
  | 'permanently_disable_employee'
  | 'remove_employee';

export interface ScopedEmployeeView {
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
  createdBy: string | null;
  createdByLabel: string | null;
  reportsTo: string | null;
  reportsToLabel: string | null;
  approvedBy: string | null;
  approvedByLabel: string | null;
  approvedAt: string | null;
  activatedAt: string | null;
  status: ProfileStatus;
  approvedModules: string[] | null;
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeAccountRequestView extends EmployeeAccountRequestRecord {
  requestedRoleCode: string;
  requestedRoleName: string;
  requestedRoleScope: string;
  divisionName: string | null;
  depotName: string | null;
  departmentLabel: string;
  requestSource: AccountRequestSource;
  noApproverEscalated: boolean;
  reportsToLabel: string | null;
  createdByLabel: string;
  assignedApproverLabel: string;
  approvedByLabel: string | null;
  rejectedByLabel: string | null;
}

export interface EligibleApproverOption {
  approver_id: string;
  full_name: string;
  employee_code: string;
  role_code: string;
  role_name: string;
}

export interface SubmitAccountRequestInput {
  employeeName: string;
  employeeCode: string;
  email: string;
  phone: string;
  designation: string;
  requestedRoleId: string;
  divisionId: string | null;
  depotId: string | null;
  reportsTo: string | null;
  preferredApproverId: string | null;
}

export interface RoleCreationPermissionUpsertInput {
  creator_role_id: string;
  target_role_id: string;
  organizational_scope: PermissionScope;
  allowed: boolean;
  allow_self_reporting_officer: boolean;
  requires_additional_approval: boolean;
}

export interface RoleApprovalPermissionUpsertInput {
  approver_role_id: string;
  target_role_id: string;
  organizational_scope: PermissionScope;
  allowed: boolean;
  priority: number;
}

export interface OnboardingWorkspaceSnapshot {
  roles: RoleRecord[];
  divisions: DivisionRecord[];
  depots: DepotRecord[];
  employees: ScopedEmployeeView[];
  requests: EmployeeAccountRequestView[];
  creationPermissions: RoleCreationPermissionRecord[];
  approvalPermissions: RoleApprovalPermissionRecord[];
  governanceNotifications: StaffGovernanceNotificationRecord[];
  canCreateAnyRole: boolean;
  canApproveAnyRole: boolean;
  pendingAssignedToMeCount: number;
  escalatedUnassignedCount: number;
}

export type RequestFilterStatus = 'all' | AccountRequestStatus;

// -----------------------------------------------------------------------------
// Public Staff Self-Registration Types
// -----------------------------------------------------------------------------
export interface PublicRegistrationRoleOption {
  id: string;
  code: string;
  name: string;
  scope_level: string;
  description: string;
}

export interface PublicRegistrationDivisionOption {
  id: string;
  code: string;
  name: string;
  region: string | null;
}

export interface PublicRegistrationDepotOption {
  id: string;
  division_id: string;
  code: string;
  name: string;
  city: string;
}

export interface SelfRegistrationCatalog {
  roles: PublicRegistrationRoleOption[];
  divisions: PublicRegistrationDivisionOption[];
  depots: PublicRegistrationDepotOption[];
  departments: string[];
}

export interface HierarchyPreviewResult {
  reportingOfficerTitle: string;
  expectedApproverRoleName: string;
  hasActiveApprover: boolean;
}

export interface StaffSelfRegistrationInput {
  fullName: string;
  employeeCode: string;
  email: string;
  mobileNumber: string;
  roleCode: string;
  designationTitle: string;
  divisionId: string;
  depotId: string | null;
  department: string;
}

export interface StaffSelfRegistrationResult {
  requestId: string;
  employeeCode: string;
  approvalStatus: AccountRequestStatus;
  statusLabel: string;
  submittedAt: string;
  roleName: string;
  divisionName: string;
  depotName: string | null;
  department: string;
  reportingOfficerTitle: string;
  routedApproverRole: string;
  escalatedToCorporationAdmin: boolean;
  message: string;
}

export interface StaffRegistrationStatusResult {
  requestId: string;
  employeeName: string;
  employeeCode: string;
  designation: string;
  roleName: string;
  divisionName: string | null;
  depotName: string | null;
  department: string | null;
  reportingOfficerTitle: string;
  approvalStatus: AccountRequestStatus;
  statusLabel: string;
  rejectionReason: string | null;
  escalatedToCorporationAdmin: boolean;
  submittedAt: string;
  approvedAt: string | null;
  rejectedAt: string | null;
  invitedAt: string | null;
  activatedAt: string | null;
}
