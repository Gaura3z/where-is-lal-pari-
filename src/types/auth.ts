import type { Session, User } from '@supabase/supabase-js';
import { DatabaseStaffRole, StaffRole } from './staff';
import { OrganizationStatus, ProfileStatus } from './database';

export enum StaffRoleSource {
  ProfilesTable = 'profiles',
  Unassigned = 'unassigned',
}

export enum StaffAccessDenialCode {
  ProfileNotFound = 'PROFILE_NOT_FOUND',
  AccountNotActivated = 'ACCOUNT_NOT_ACTIVATED',
  AccountInactive = 'ACCOUNT_INACTIVE',
  AccountSuspended = 'ACCOUNT_SUSPENDED',
  RoleMissing = 'ROLE_MISSING',
  InvalidDivisionScope = 'INVALID_DIVISION_SCOPE',
  InvalidDepotScope = 'INVALID_DEPOT_SCOPE',
  InactiveOrganization = 'INACTIVE_ORGANIZATION',
  UnauthorizedRoleRoute = 'UNAUTHORIZED_ROLE_ROUTE',
}

export interface StaffAccessDenial {
  code: StaffAccessDenialCode;
  title: string;
  message: string;
}

export interface StaffProfile {
  id: string;
  email: string;
  fullName: string | null;
  employeeCode: string | null;
  phone: string | null;
  roleId: string | null;
  databaseRole: DatabaseStaffRole | null;
  roleLabel: string | null;
  role: StaffRole | null;
  divisionId: string | null;
  divisionName: string | null;
  divisionStatus: OrganizationStatus | null;
  depotId: string | null;
  depotName: string | null;
  depotStatus: OrganizationStatus | null;
  depotDivisionId: string | null;
  status: ProfileStatus;
  profileExists: boolean;
  isActive: boolean;
  roleSource: StaffRoleSource;
  /**
   * Granular allowlist of work module IDs approved for this staff account.
   * `null` means legacy/full access to all modules of the assigned role.
   */
  approvedModules: string[] | null;
}

export interface StaffProfileValidationResult {
  valid: boolean;
  denial: StaffAccessDenial | null;
}

export interface StaffLoginCredentials {
  /** Registered official email OR Employee ID (e.g. EMP-VJP-001) */
  identifier: string;
  password: string;
  rememberSession: boolean;
}

export interface StaffAuthResult {
  session: Session | null;
  user: User | null;
  profile: StaffProfile | null;
  role: StaffRole | null;
  databaseRole: DatabaseStaffRole | null;
}

export enum SupabaseConnectionState {
  Idle = 'idle',
  Checking = 'checking',
  Connected = 'connected',
  NotConfigured = 'not_configured',
  Error = 'error',
}

export interface SupabaseConnectionCheckResult {
  state: SupabaseConnectionState;
  checkedAt: string;
  latencyMs: number | null;
  authClientReady: boolean;
  hasActiveSession: boolean;
  projectHost: string | null;
  message: string;
}
