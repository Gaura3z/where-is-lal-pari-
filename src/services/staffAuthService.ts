import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  setRememberStaffSession,
  SupabaseServiceError,
} from './supabaseClient';
import { recordAuthAuditEvent } from './auditLogService';
import { notifyAccountActivatedServer } from './notificationService';
import {
  StaffAccessDenial,
  StaffAccessDenialCode,
  StaffAuthResult,
  StaffLoginCredentials,
  StaffProfile,
  StaffProfileValidationResult,
  StaffRoleSource,
} from '../types/auth';
import { OrganizationStatus, ProfileStatus } from '../types/database';
import {
  DatabaseStaffRole,
  getStaffRouteForDatabaseRole,
  mapDatabaseRoleToPortal,
  StaffRole,
} from '../types/staff';

interface JoinedRoleRow {
  id: string;
  code: string;
  name: string;
  portal_group: string;
}

interface JoinedDivisionRow {
  id: string;
  name: string;
  status: string;
}

interface JoinedDepotRow {
  id: string;
  name: string;
  division_id: string;
  status: string;
}

interface ProfileWithRelationsRow {
  id: string;
  full_name: string | null;
  employee_code: string | null;
  phone: string | null;
  role_id: string | null;
  division_id: string | null;
  depot_id: string | null;
  status: string | null;
  roles: JoinedRoleRow | JoinedRoleRow[] | null;
  divisions: JoinedDivisionRow | JoinedDivisionRow[] | null;
  depots: JoinedDepotRow | JoinedDepotRow[] | null;
}

interface EmployeeLoginEdgeResponse {
  access_token?: string;
  refresh_token?: string;
  error?: string;
  code?: string;
}

const VALID_DATABASE_ROLES = new Set<string>(Object.values(DatabaseStaffRole));

function pickSingleRelation<T>(relation: T | T[] | null | undefined): T | null {
  if (!relation) {
    return null;
  }
  return Array.isArray(relation) ? (relation[0] ?? null) : relation;
}

function parseDatabaseRole(value: unknown): DatabaseStaffRole | null {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  if (VALID_DATABASE_ROLES.has(normalized)) {
    return normalized as DatabaseStaffRole;
  }
  return null;
}

function parseProfileStatus(value: unknown): ProfileStatus {
  if (value === 'active' || value === 'invited' || value === 'inactive' || value === 'suspended') {
    return value;
  }
  return 'inactive';
}

function parseOrgStatus(value: unknown): OrganizationStatus | null {
  if (value === 'active' || value === 'inactive') {
    return value;
  }
  return null;
}

export function getStaffPortalRouteForRole(role: StaffRole): string {
  switch (role) {
    case StaffRole.Admin:
      return '/staff/corporation';
    case StaffRole.Operations:
      return '/staff/depot-operations';
    case StaffRole.Crew:
      return '/staff/driver';
  }
}

export { getStaffRouteForDatabaseRole };

/**
 * Validates that an authenticated staff user's database profile satisfies all
 * MSRTC authorization and organizational hierarchy requirements:
 *  1. Profile exists in `public.profiles`
 *  2. Account status is approved and active
 *  3. Assigned canonical database role exists (one of the 8 MSRTC roles)
 *  4. Division assignment is valid and active where required
 *  5. Depot assignment is valid, active, and belongs to the assigned division where required
 */
export function validateStaffProfile(
  profile: StaffProfile | null
): StaffProfileValidationResult {
  if (!profile || !profile.profileExists) {
    return {
      valid: false,
      denial: {
        code: StaffAccessDenialCode.ProfileNotFound,
        title: 'Staff Profile Not Found',
        message:
          'Your account does not have an authorized MSRTC staff profile in the database. Access to the Staff Portal is denied.',
      },
    };
  }

  if (profile.status === 'invited') {
    return {
      valid: false,
      denial: {
        code: StaffAccessDenialCode.AccountNotActivated,
        title: 'Account Activation Pending',
        message:
          'Your approved staff account has been invited, but you must complete password setup using your official invitation link before accessing the Staff Portal.',
      },
    };
  }

  if (profile.status === 'suspended') {
    return {
      valid: false,
      denial: {
        code: StaffAccessDenialCode.AccountSuspended,
        title: 'Staff Account Suspended',
        message:
          'Your MSRTC staff account has been suspended. Please contact Vaijapur Depot or Division Administration.',
      },
    };
  }

  if (profile.status !== 'active' || !profile.isActive) {
    return {
      valid: false,
      denial: {
        code: StaffAccessDenialCode.AccountInactive,
        title: 'Staff Account Inactive',
        message:
          'Your MSRTC staff account is inactive or awaiting administrative approval. Staff Portal access is denied.',
      },
    };
  }

  if (!profile.databaseRole) {
    return {
      valid: false,
      denial: {
        code: StaffAccessDenialCode.RoleMissing,
        title: 'Authorized Role Missing',
        message:
          'No authorized MSRTC staff role is assigned to your database profile. Manual role selection is not permitted.',
      },
    };
  }

  const dbRole = profile.databaseRole;

  if (dbRole === DatabaseStaffRole.Corporation) {
    if (profile.divisionId !== null || profile.depotId !== null) {
      return {
        valid: false,
        denial: {
          code: StaffAccessDenialCode.InvalidDivisionScope,
          title: 'Invalid Organizational Assignment',
          message:
            'Corporation-level profiles must not be restricted to a single division or depot. Contact system administration.',
        },
      };
    }
    return { valid: true, denial: null };
  }

  if (dbRole === DatabaseStaffRole.Division) {
    if (!profile.divisionId || profile.depotId !== null) {
      return {
        valid: false,
        denial: {
          code: StaffAccessDenialCode.InvalidDivisionScope,
          title: 'Division Assignment Required',
          message:
            'Division-level staff must be assigned to a valid division without a single-depot lock. Contact MSRTC Administration.',
        },
      };
    }
    if (profile.divisionStatus && profile.divisionStatus !== 'active') {
      return {
        valid: false,
        denial: {
          code: StaffAccessDenialCode.InactiveOrganization,
          title: 'Assigned Division Inactive',
          message:
            'Your assigned MSRTC division is currently inactive. Access is temporarily restricted.',
        },
      };
    }
    return { valid: true, denial: null };
  }

  // Depot & Crew roles: require both valid active division and valid active depot within that division
  if (!profile.divisionId) {
    return {
      valid: false,
      denial: {
        code: StaffAccessDenialCode.InvalidDivisionScope,
        title: 'Division Assignment Missing',
        message:
          'Your staff profile is missing a required MSRTC division assignment. Access is denied.',
      },
    };
  }

  if (!profile.depotId) {
    return {
      valid: false,
      denial: {
        code: StaffAccessDenialCode.InvalidDepotScope,
        title: 'Depot Assignment Missing',
        message:
          'Your staff profile is missing a required MSRTC depot assignment. Access is denied.',
      },
    };
  }

  if (profile.depotDivisionId && profile.depotDivisionId !== profile.divisionId) {
    return {
      valid: false,
      denial: {
        code: StaffAccessDenialCode.InvalidDepotScope,
        title: 'Organizational Scope Mismatch',
        message:
          'Your assigned depot does not match your assigned division. Contact MSRTC Administration to correct your profile.',
      },
    };
  }

  if (
    (profile.divisionStatus && profile.divisionStatus !== 'active') ||
    (profile.depotStatus && profile.depotStatus !== 'active')
  ) {
    return {
      valid: false,
      denial: {
        code: StaffAccessDenialCode.InactiveOrganization,
        title: 'Assigned Depot or Division Inactive',
        message:
          'Your assigned MSRTC division or depot is currently inactive. Access to the Staff Portal is denied.',
      },
    };
  }

  return { valid: true, denial: null };
}

/**
 * Retrieves the authenticated staff user's authorized database profile,
 * assigned role (from `public.profiles -> public.roles`), and organizational scope.
 *
 * Security rules:
 * - Never trusts browser-supplied role claims or client-editable `user_metadata`.
 * - Reads strictly from `public.profiles` protected by Supabase RLS.
 */
export async function fetchStaffProfileAndRole(user: User): Promise<StaffProfile> {
  const client = getSupabaseClient();

  try {
    // Query profiles without embedded `roles (...)` join to avoid PostgreSQL RLS
    // cycle (profiles -> roles_select_authenticated_staff -> profiles).
    type ProfileQueryRow = {
      id: string;
      full_name: string | null;
      employee_code: string | null;
      phone: string | null;
      role_id: string | null;
      division_id: string | null;
      depot_id: string | null;
      status: string | null;
      approved_modules?: string[] | null;
    };

    let profileQuery = await client
      .from('profiles')
      .select(
        'id, full_name, employee_code, phone, role_id, division_id, depot_id, status, approved_modules'
      )
      .eq('id', user.id)
      .maybeSingle<ProfileQueryRow>();

    if (
      profileQuery.error &&
      (profileQuery.error.code === '42703' ||
        profileQuery.error.code === 'PGRST204' ||
        (profileQuery.error.message ?? '').toLowerCase().includes('approved_modules'))
    ) {
      profileQuery = await client
        .from('profiles')
        .select('id, full_name, employee_code, phone, role_id, division_id, depot_id, status')
        .eq('id', user.id)
        .maybeSingle<ProfileQueryRow>();
    }

    const { data: profileRow, error: profileError } = profileQuery;

    if (profileError) {
      throw new SupabaseServiceError(
        `Unable to verify your authorized staff profile from the database ([${profileError.code ?? 'DB_ERROR'}]: ${profileError.message}).`,
        'PROFILE_FETCH_FAILED',
        profileError
      );
    }

    if (!profileRow) {
      return {
        id: user.id,
        email: user.email ?? '',
        fullName: null,
        employeeCode: null,
        phone: null,
        roleId: null,
        databaseRole: null,
        roleLabel: null,
        role: null,
        divisionId: null,
        divisionName: null,
        divisionStatus: null,
        depotId: null,
        depotName: null,
        depotStatus: null,
        depotDivisionId: null,
        status: 'inactive',
        profileExists: false,
        isActive: false,
        roleSource: StaffRoleSource.Unassigned,
        approvedModules: null,
      };
    }

    const [roleResult, divisionResult, depotResult] = await Promise.all([
      profileRow.role_id
        ? client
            .from('roles')
            .select('id, code, name, portal_group')
            .eq('id', profileRow.role_id)
            .maybeSingle<JoinedRoleRow>()
        : Promise.resolve({ data: null, error: null }),
      profileRow.division_id
        ? client
            .from('divisions')
            .select('id, name, status')
            .eq('id', profileRow.division_id)
            .maybeSingle<JoinedDivisionRow>()
        : Promise.resolve({ data: null, error: null }),
      profileRow.depot_id
        ? client
            .from('depots')
            .select('id, name, division_id, status')
            .eq('id', profileRow.depot_id)
            .maybeSingle<JoinedDepotRow>()
        : Promise.resolve({ data: null, error: null }),
    ]);

    if (roleResult.error) {
      throw new SupabaseServiceError(
        `Unable to verify your assigned MSRTC staff role ([${roleResult.error.code ?? 'DB_ERROR'}]: ${roleResult.error.message}).`,
        'PROFILE_FETCH_FAILED',
        roleResult.error
      );
    }

    const roleRow = pickSingleRelation(roleResult.data);
    const divisionRow = pickSingleRelation(divisionResult.data);
    const depotRow = pickSingleRelation(depotResult.data);

    const databaseRole = parseDatabaseRole(roleRow?.code);
    const portalRole = databaseRole ? mapDatabaseRoleToPortal(databaseRole) : null;
    const status = parseProfileStatus(profileRow.status);

    // Server-managed `profiles.approved_modules` takes precedence; fallback to
    // server-managed (non-client-editable) `user.app_metadata.approved_modules`
    const rawMetaModules = (
      user.app_metadata as { approved_modules?: unknown } | undefined
    )?.approved_modules;
    const approvedModules: string[] | null = Array.isArray(profileRow.approved_modules)
      ? profileRow.approved_modules.filter((m): m is string => typeof m === 'string')
      : Array.isArray(rawMetaModules)
        ? rawMetaModules.filter((m): m is string => typeof m === 'string')
        : null;

    return {
      id: profileRow.id,
      email: user.email ?? '',
      fullName: profileRow.full_name ?? null,
      employeeCode: profileRow.employee_code ?? null,
      phone: profileRow.phone ?? null,
      roleId: profileRow.role_id ?? roleRow?.id ?? null,
      databaseRole,
      roleLabel: roleRow?.name ?? databaseRole,
      role: portalRole,
      divisionId: profileRow.division_id ?? divisionRow?.id ?? null,
      divisionName: divisionRow?.name ?? null,
      divisionStatus: parseOrgStatus(divisionRow?.status),
      depotId: profileRow.depot_id ?? depotRow?.id ?? null,
      depotName: depotRow?.name ?? null,
      depotStatus: parseOrgStatus(depotRow?.status),
      depotDivisionId: depotRow?.division_id ?? null,
      status,
      profileExists: true,
      isActive: status === 'active',
      roleSource: databaseRole
        ? StaffRoleSource.ProfilesTable
        : StaffRoleSource.Unassigned,
      approvedModules,
    };
  } catch (error) {
    if (error instanceof SupabaseServiceError) {
      throw error;
    }

    throw new SupabaseServiceError(
      'An unexpected error occurred while retrieving your authorized staff profile.',
      'PROFILE_FETCH_UNEXPECTED',
      error
    );
  }
}

/**
 * Authenticates an existing, admin-provisioned MSRTC staff member using either:
 *  - Registered email address (direct Supabase Auth password sign-in), OR
 *  - Employee ID (`employee_code`) via the server-side `staff-employee-login`
 *    Supabase Edge Function (never exposing private email mappings to the browser).
 *
 * Open staff self-registration and manual role selection are strictly disabled.
 */
export async function signInStaff(
  credentials: StaffLoginCredentials
): Promise<StaffAuthResult> {
  const identifier = credentials.identifier.trim();
  const password = credentials.password;

  if (!identifier || !password) {
    throw new SupabaseServiceError(
      'Enter both your Employee ID (or registered email) and password.',
      'VALIDATION_ERROR'
    );
  }

  // Configure browser storage persistence mode before creating a new session.
  setRememberStaffSession(credentials.rememberSession);

  const client = getSupabaseClient();
  let session: Session | null = null;
  let user: User | null = null;

  const isEmailLogin = identifier.includes('@');

  if (isEmailLogin) {
    const { data, error } = await client.auth.signInWithPassword({
      email: identifier.toLowerCase(),
      password,
    });

    if (error) {
      throw new SupabaseServiceError(
        'Invalid credentials. Verify your registered email and password.',
        'AUTH_SIGN_IN_FAILED',
        error
      );
    }

    session = data.session;
    user = data.user;
  } else {
    // Employee ID login strictly via server-side API (Express backend first, then Edge Function fallback)
    let tokenPayload: EmployeeLoginEdgeResponse | null = null;
    let triedServer = false;

    try {
      const resp = await fetch('/api/staff/employee-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeCode: identifier.toUpperCase(),
          password,
        }),
      });
      const contentType = resp.headers.get('content-type') ?? '';
      if (contentType.includes('application/json')) {
        const parsed = (await resp.json()) as EmployeeLoginEdgeResponse;
        if (resp.ok && parsed.access_token && parsed.refresh_token) {
          tokenPayload = parsed;
          triedServer = true;
        } else if (
          resp.status !== 503 &&
          parsed.code !== 'SERVER_PROVISIONING_NOT_CONFIGURED'
        ) {
          throw new SupabaseServiceError(
            parsed.error || 'Invalid Employee ID or password.',
            parsed.code || 'AUTH_SIGN_IN_FAILED'
          );
        }
      }
    } catch (err) {
      if (err instanceof SupabaseServiceError) {
        throw err;
      }
    }

    if (!triedServer) {
      const { data, error } =
        await client.functions.invoke<EmployeeLoginEdgeResponse>(
          'staff-employee-login',
          {
            body: {
              employeeCode: identifier.toUpperCase(),
              password,
            },
          }
        );

      if (error) {
        const errorMsg = error.message?.toLowerCase() ?? '';
        if (
          errorMsg.includes('failed to send a request') ||
          errorMsg.includes('404') ||
          errorMsg.includes('not found')
        ) {
          throw new SupabaseServiceError(
            'Employee ID sign-in requires SUPABASE_SERVICE_ROLE_KEY in server secrets (or sign in with your registered official email).',
            'EMPLOYEE_ID_FUNCTION_UNAVAILABLE',
            error
          );
        }

        throw new SupabaseServiceError(
          'Invalid Employee ID or password. Please verify your credentials or sign in with your registered email.',
          'AUTH_SIGN_IN_FAILED',
          error
        );
      }

      tokenPayload = data;
    }

    if (!tokenPayload?.access_token || !tokenPayload?.refresh_token) {
      throw new SupabaseServiceError(
        tokenPayload?.error || 'Invalid Employee ID or password.',
        tokenPayload?.code || 'AUTH_SIGN_IN_FAILED'
      );
    }

    const { data: sessionData, error: setSessionError } =
      await client.auth.setSession({
        access_token: tokenPayload.access_token,
        refresh_token: tokenPayload.refresh_token,
      });

    if (setSessionError || !sessionData.session || !sessionData.user) {
      throw new SupabaseServiceError(
        'Unable to establish verified staff session.',
        'AUTH_SESSION_MISSING',
        setSessionError
      );
    }

    session = sessionData.session;
    user = sessionData.user;
  }

  if (!session || !user) {
    throw new SupabaseServiceError(
      'Authentication did not return an active staff session.',
      'AUTH_SESSION_MISSING'
    );
  }

  // Strictly retrieve and validate the database profile under Supabase RLS
  const profile = await fetchStaffProfileAndRole(user);
  const validation = validateStaffProfile(profile);

  if (!validation.valid && validation.denial) {
    await client.auth.signOut();
    throw new SupabaseServiceError(
      validation.denial.message,
      validation.denial.code
    );
  }

  // Record audit log entry for successful staff sign-in (non-blocking)
  void recordAuthAuditEvent('login', {
    role: profile.databaseRole,
    employee_code: profile.employeeCode,
    login_method: isEmailLogin ? 'email' : 'employee_id',
  });

  return {
    session,
    user,
    profile,
    role: profile.role,
    databaseRole: profile.databaseRole,
  };
}

/**
 * Initiates Supabase Auth password recovery for a registered staff email address.
 * Always returns a uniform confirmation state to avoid email enumeration.
 */
export async function requestStaffPasswordReset(email: string): Promise<void> {
  const trimmedEmail = email.trim().toLowerCase();
  if (!trimmedEmail || !trimmedEmail.includes('@')) {
    throw new SupabaseServiceError(
      'Enter your registered official MSRTC email address.',
      'VALIDATION_ERROR'
    );
  }

  const client = getSupabaseClient();
  const redirectTo =
    typeof window !== 'undefined'
      ? `${window.location.origin}/staff/reset-password`
      : undefined;

  const { error } = await client.auth.resetPasswordForEmail(trimmedEmail, {
    redirectTo,
  });

  if (error) {
    throw new SupabaseServiceError(
      error.message || 'Unable to process password recovery request right now.',
      'PASSWORD_RESET_REQUEST_FAILED',
      error
    );
  }
}

/**
 * Completes password recovery using the active Supabase Auth recovery session,
 * then signs out so the staff member logs in cleanly with their new password.
 */
export async function completeStaffPasswordReset(
  newPassword: string
): Promise<void> {
  if (newPassword.length < 8) {
    throw new SupabaseServiceError(
      'New password must be at least 8 characters long.',
      'VALIDATION_ERROR'
    );
  }

  const client = getSupabaseClient();
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) {
    throw new SupabaseServiceError(
      'Password recovery link has expired or is invalid. Please request a new recovery email.',
      'RECOVERY_SESSION_MISSING'
    );
  }

  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) {
    throw new SupabaseServiceError(
      error.message || 'Unable to update password. Please request a new recovery link.',
      'PASSWORD_UPDATE_FAILED',
      error
    );
  }

  await client.auth.signOut();
}

/**
 * Verifies a direct single-use Supabase Auth `token_hash` activation link
 * (`/staff/activate-account?token_hash=...&type=invite|recovery`).
 * Clears any previous browser session first so testing/activating in the same
 * browser never collides with a senior officer's active session.
 */
export async function verifyStaffActivationToken(
  tokenHash: string,
  type: 'invite' | 'recovery' = 'invite'
): Promise<{ session: Session; user: User }> {
  const cleanedHash = tokenHash.trim();
  if (!cleanedHash) {
    throw new SupabaseServiceError(
      'Activation token is missing from the link.',
      'INVITE_TOKEN_MISSING'
    );
  }

  const client = getSupabaseClient();
  // Ensure no prior officer session interferes with the invited employee's activation
  await client.auth.signOut({ scope: 'local' }).catch(() => undefined);

  const primaryType = type === 'recovery' ? 'recovery' : 'invite';
  const fallbackType = primaryType === 'invite' ? 'recovery' : 'invite';

  let { data, error } = await client.auth.verifyOtp({
    token_hash: cleanedHash,
    type: primaryType,
  });

  if ((error || !data.session || !data.user) && fallbackType) {
    const retry = await client.auth.verifyOtp({
      token_hash: cleanedHash,
      type: fallbackType,
    });
    if (!retry.error && retry.data.session && retry.data.user) {
      data = retry.data;
      error = null;
    }
  }

  if (error || !data.session || !data.user) {
    throw new SupabaseServiceError(
      error?.message ||
        'This activation link has expired or has already been used. Ask your senior officer to click Resend Invite.',
      'INVITE_TOKEN_INVALID',
      error
    );
  }

  return { session: data.session, user: data.user };
}

/**
 * Completes onboarding activation for an approved, invited MSRTC staff member:
 *   1. Confirms an authenticated Supabase Auth session exists (from invitation link)
 *   2. Sets the employee's password via Supabase Auth (never stored in profiles)
 *   3. Invokes `activate_invited_staff_account()` RPC to transition profile status
 *      from `invited` -> `active` and account request from `invited` -> `activated`
 *   4. Signs out so the newly activated employee signs in cleanly with active credentials
 */
export async function completeInvitedStaffActivation(
  newPassword: string
): Promise<void> {
  if (
    newPassword.length < 8 ||
    !/[A-Z]/.test(newPassword) ||
    !/[a-z]/.test(newPassword) ||
    !/[0-9]/.test(newPassword) ||
    !/[^A-Za-z0-9]/.test(newPassword)
  ) {
    throw new SupabaseServiceError(
      'Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.',
      'VALIDATION_ERROR'
    );
  }

  const client = getSupabaseClient();
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) {
    throw new SupabaseServiceError(
      'Your invitation link is missing or expired. Ask your superior officer to resend your invitation.',
      'INVITE_SESSION_MISSING'
    );
  }

  const { error: pwError } = await client.auth.updateUser({ password: newPassword });
  if (pwError) {
    throw new SupabaseServiceError(
      pwError.message || 'Unable to set your staff password. Ask your supervisor to resend the invitation.',
      'INVITE_PASSWORD_FAILED',
      pwError
    );
  }

  const { error: activateError } = await client.rpc('activate_invited_staff_account');
  if (activateError) {
    throw new SupabaseServiceError(
      activateError.message || 'Unable to activate your invited staff profile.',
      'ACCOUNT_ACTIVATION_FAILED',
      activateError
    );
  }

  // Record & dispatch official Account Activated confirmation email while token is still valid
  const { data: refreshedSession } = await client.auth.getSession();
  const activeAccessToken =
    refreshedSession.session?.access_token ?? sessionData.session.access_token;
  if (activeAccessToken) {
    await notifyAccountActivatedServer(activeAccessToken);
  }

  await client.auth.signOut();
}

/**
 * Signs out the currently authenticated staff member and logs the logout audit event.
 */
export async function signOutStaff(): Promise<void> {
  if (!isSupabaseConfigured) {
    return;
  }

  // Record logout event while session token is still valid (non-blocking)
  await recordAuthAuditEvent('logout');

  const client = getSupabaseClient();
  const { error } = await client.auth.signOut();

  if (error) {
    throw new SupabaseServiceError(
      error.message || 'Unable to sign out cleanly. Please try again.',
      'AUTH_SIGN_OUT_FAILED',
      error
    );
  }
}

/**
 * Restores and re-validates the current Supabase staff session, profile, and role.
 * Denies access if profile is missing, suspended, inactive, or improperly scoped.
 */
export async function getCurrentStaffAuth(options?: {
  preserveInvitedSession?: boolean;
}): Promise<{
  auth: StaffAuthResult;
  denial: StaffAccessDenial | null;
  isInvitedSession: boolean;
}> {
  const emptyResult: StaffAuthResult = {
    session: null,
    user: null,
    profile: null,
    role: null,
    databaseRole: null,
  };

  if (!isSupabaseConfigured) {
    return { auth: emptyResult, denial: null, isInvitedSession: false };
  }

  const client = getSupabaseClient();
  const { data: sessionData, error: sessionError } = await client.auth.getSession();

  if (sessionError) {
    throw new SupabaseServiceError(
      sessionError.message || 'Failed to read current staff session.',
      'AUTH_SESSION_ERROR',
      sessionError
    );
  }

  const session = sessionData.session;
  if (!session) {
    return { auth: emptyResult, denial: null, isInvitedSession: false };
  }

  // Always verify session token with Supabase Auth server
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) {
    await client.auth.signOut();
    return { auth: emptyResult, denial: null, isInvitedSession: false };
  }

  const profile = await fetchStaffProfileAndRole(userData.user);
  const validation = validateStaffProfile(profile);

  if (!validation.valid) {
    // Allow invited user to remain authenticated ONLY on /staff/activate-account to finish password setup.
    if (
      options?.preserveInvitedSession &&
      validation.denial?.code === StaffAccessDenialCode.AccountNotActivated
    ) {
      return {
        auth: {
          session,
          user: userData.user,
          profile: null,
          role: null,
          databaseRole: null,
        },
        denial: validation.denial,
        isInvitedSession: true,
      };
    }

    await client.auth.signOut();
    return {
      auth: emptyResult,
      denial: validation.denial,
      isInvitedSession: false,
    };
  }

  return {
    auth: {
      session,
      user: userData.user,
      profile,
      role: profile.role,
      databaseRole: profile.databaseRole,
    },
    denial: null,
    isInvitedSession: false,
  };
}

/**
 * Subscribes to Supabase auth session lifecycle changes.
 */
export function subscribeToStaffAuthChanges(
  handler: (event: AuthChangeEvent, session: Session | null) => void
): () => void {
  if (!isSupabaseConfigured) {
    return () => undefined;
  }

  const client = getSupabaseClient();
  const {
    data: { subscription },
  } = client.auth.onAuthStateChange(handler);

  return () => {
    subscription.unsubscribe();
  };
}
