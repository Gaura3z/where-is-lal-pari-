import {
  DepotRecord,
  DivisionRecord,
  OrganizationStatus,
  ProfileStatus,
  RoleApprovalPermissionRecord,
  RoleCreationPermissionRecord,
  RoleRecord,
  RoleScopeLevel,
} from './database';

export type DepartmentScope = 'corporation' | 'division' | 'depot' | 'all';
export type PositionScope = 'corporation' | 'division' | 'depot';
export type OfficerAssignmentStatus = 'active' | 'inactive' | 'replaced';
export type OrgImportEntityType =
  | 'divisions'
  | 'depots'
  | 'departments'
  | 'designations'
  | 'positions';

export interface OrganizationSettingsRecord {
  id: string;
  singleton_key: string;
  organization_name: string;
  organization_short_name: string | null;
  organization_description: string | null;
  official_email: string | null;
  official_phone: string | null;
  official_website: string | null;
  headquarters_address: string | null;
  setup_completed: boolean;
  setup_current_step: number;
  setup_progress: Record<string, unknown>;
  setup_completed_at: string | null;
  setup_completed_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DepartmentRecord {
  id: string;
  code: string;
  name: string;
  description: string | null;
  organizational_scope: DepartmentScope;
  status: OrganizationStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DesignationRecord {
  id: string;
  code: string;
  name: string;
  role_id: string;
  department_id: string | null;
  organizational_level: RoleScopeLevel;
  description: string | null;
  allow_public_registration: boolean;
  status: OrganizationStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrganizationalPositionRecord {
  id: string;
  code: string;
  title: string;
  role_id: string;
  department_id: string | null;
  designation_id: string | null;
  organizational_scope: PositionScope;
  division_id: string | null;
  depot_id: string | null;
  reports_to_position_id: string | null;
  can_approve_registrations: boolean;
  status: OrganizationStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface OfficerAssignmentRecord {
  id: string;
  position_id: string;
  profile_id: string;
  division_id: string | null;
  depot_id: string | null;
  reports_to_profile_id: string | null;
  is_primary: boolean;
  assignment_status: OfficerAssignmentStatus;
  assigned_by: string | null;
  assigned_at: string;
  ended_at: string | null;
  ended_by: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApprovalHierarchyRuleRecord {
  id: string;
  rule_name: string;
  target_role_id: string;
  approver_role_id: string;
  organizational_scope: PositionScope;
  division_id: string | null;
  depot_id: string | null;
  assigned_approver_profile_id: string | null;
  priority: number;
  status: OrganizationStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrganizationImportLogRecord {
  id: string;
  import_type: OrgImportEntityType;
  file_name: string;
  uploaded_by: string | null;
  division_id: string | null;
  depot_id: string | null;
  total_rows: number;
  valid_rows: number;
  inserted_rows: number;
  skipped_duplicates: number;
  failed_rows: number;
  status: 'completed' | 'completed_with_errors' | 'failed';
  error_summary: Array<{ rowNumber: number; code?: string; reason: string }>;
  created_at: string;
}

export interface OrgStaffProfileSummary {
  id: string;
  full_name: string;
  employee_code: string;
  phone: string | null;
  designation: string | null;
  role_id: string;
  role_code: string;
  role_name: string;
  role_scope: RoleScopeLevel;
  division_id: string | null;
  depot_id: string | null;
  department_id: string | null;
  designation_id: string | null;
  reports_to: string | null;
  status: ProfileStatus;
}

export interface OrganizationSetupReadiness {
  hasOrganizationDetails: boolean;
  hasActiveDivision: boolean;
  hasActiveDepot: boolean;
  hasActiveDepartment: boolean;
  hasActiveDesignation: boolean;
  hasActiveApprovalRule: boolean;
  canComplete: boolean;
  missingItems: string[];
}

export interface OrganizationWorkspaceSnapshot {
  schemaReady: boolean;
  schemaNotice: string | null;
  callerScope: {
    userId: string;
    roleCode: string;
    divisionId: string | null;
    depotId: string | null;
    canManageCorporation: boolean;
    canManageDivision: boolean;
    canImport: boolean;
  };
  organizationSettings: OrganizationSettingsRecord | null;
  roles: RoleRecord[];
  divisions: DivisionRecord[];
  depots: DepotRecord[];
  departments: DepartmentRecord[];
  designations: DesignationRecord[];
  positions: OrganizationalPositionRecord[];
  officerAssignments: OfficerAssignmentRecord[];
  approvalRules: ApprovalHierarchyRuleRecord[];
  roleApprovalPermissions: RoleApprovalPermissionRecord[];
  roleCreationPermissions: RoleCreationPermissionRecord[];
  staffProfiles: OrgStaffProfileSummary[];
  importLogs: OrganizationImportLogRecord[];
  readiness: OrganizationSetupReadiness;
}

export interface OrganizationDetailsInput {
  organization_name: string;
  organization_short_name: string;
  organization_description: string;
  official_email: string;
  official_phone: string;
  official_website: string;
  headquarters_address: string;
  setup_current_step?: number;
  setup_progress?: Record<string, unknown>;
}

export interface DepartmentInput {
  code: string;
  name: string;
  description: string;
  organizational_scope: DepartmentScope;
  status: OrganizationStatus;
}

export interface DesignationInput {
  code: string;
  name: string;
  role_id: string;
  department_id: string | null;
  organizational_level: RoleScopeLevel;
  description: string;
  allow_public_registration: boolean;
  status: OrganizationStatus;
}

export interface OrganizationalPositionInput {
  code: string;
  title: string;
  role_id: string;
  department_id: string | null;
  designation_id: string | null;
  organizational_scope: PositionScope;
  division_id: string | null;
  depot_id: string | null;
  reports_to_position_id: string | null;
  can_approve_registrations: boolean;
  status: OrganizationStatus;
}

export interface OfficerAssignmentInput {
  position_id: string;
  profile_id: string;
  reports_to_profile_id: string | null;
  is_primary: boolean;
  notes: string;
  replace_existing_active?: boolean;
}

export interface ApprovalHierarchyRuleInput {
  rule_name: string;
  target_role_id: string;
  approver_role_id: string;
  organizational_scope: PositionScope;
  division_id: string | null;
  depot_id: string | null;
  assigned_approver_profile_id: string | null;
  priority: number;
  status: OrganizationStatus;
}

export interface CsvImportRowResult {
  rowNumber: number;
  code: string;
  status: 'inserted' | 'skipped_duplicate' | 'error';
  reason?: string;
}

export interface CsvImportExecutionResult {
  importLogId: string | null;
  importType: OrgImportEntityType;
  fileName: string;
  totalRows: number;
  validRows: number;
  insertedRows: number;
  skippedDuplicates: number;
  failedRows: number;
  status: 'completed' | 'completed_with_errors' | 'failed';
  rowResults: CsvImportRowResult[];
  message: string;
}
