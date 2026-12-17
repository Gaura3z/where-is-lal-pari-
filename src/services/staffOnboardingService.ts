import { getSupabaseClient, SupabaseServiceError } from './supabaseClient';
import { notifyRegistrationSubmittedServer } from './notificationService';
import {
  DepotRecord,
  DivisionRecord,
  EmployeeAccountRequestRecord,
  ProfileRecord,
  RoleApprovalPermissionRecord,
  RoleCreationPermissionRecord,
  RoleRecord,
  StaffGovernanceNotificationRecord,
} from '../types/database';
import { DatabaseStaffRole } from '../types/staff';
import { StaffProfile } from '../types/auth';
import {
  EligibleApproverOption,
  EmployeeAccountRequestView,
  OnboardingWorkspaceSnapshot,
  RoleApprovalPermissionUpsertInput,
  RoleCreationPermissionUpsertInput,
  ScopedEmployeeView,
  StaffLifecycleAction,
  SubmitAccountRequestInput,
} from '../types/onboarding';

interface EdgeFunctionResponse {
  message?: string;
  error?: string;
  code?: string;
  status?: string;
  requestId?: string;
  provisionedUserId?: string;
}

function throwDbError(context: string, err: { message?: string; code?: string }): never {
  throw new SupabaseServiceError(
    err.message ? `${context}: ${err.message}` : `${context} failed.`,
    err.code ?? 'ONBOARDING_DB_ERROR',
    err
  );
}

/**
 * Fetches all scoped employee records, account requests, and configurable
 * role creation/approval permissions strictly under the authenticated officer's RLS.
 */
export async function fetchOnboardingWorkspaceSnapshot(
  currentProfile: StaffProfile
): Promise<OnboardingWorkspaceSnapshot> {
  const client = getSupabaseClient();

  const isCorporation = currentProfile.databaseRole === DatabaseStaffRole.Corporation;

  const [
    rolesRes,
    divisionsRes,
    depotsRes,
    profilesRes,
    requestsRes,
    creationPermsRes,
    approvalPermsRes,
    notificationsRes,
  ] = await Promise.all([
    client.from('roles').select('*').order('code', { ascending: true }),
    client.from('divisions').select('*').order('name', { ascending: true }),
    client.from('depots').select('*').order('name', { ascending: true }),
    client.from('profiles').select('*').order('full_name', { ascending: true }),
    client
      .from('employee_account_requests')
      .select('*')
      .order('created_at', { ascending: false }),
    client.from('role_creation_permissions').select('*'),
    client
      .from('role_approval_permissions')
      .select('*')
      .order('priority', { ascending: true }),
    isCorporation
      ? client
          .from('staff_governance_notifications')
          .select('*')
          .eq('is_resolved', false)
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (rolesRes.error) throwDbError('Loading roles', rolesRes.error);
  if (divisionsRes.error) throwDbError('Loading divisions', divisionsRes.error);
  if (depotsRes.error) throwDbError('Loading depots', depotsRes.error);
  if (profilesRes.error) throwDbError('Loading scoped employees', profilesRes.error);
  if (requestsRes.error) throwDbError('Loading employee account requests', requestsRes.error);
  if (creationPermsRes.error)
    throwDbError('Loading role creation permissions', creationPermsRes.error);
  if (approvalPermsRes.error)
    throwDbError('Loading role approval permissions', approvalPermsRes.error);

  const roles = (rolesRes.data ?? []) as RoleRecord[];
  const divisions = (divisionsRes.data ?? []) as DivisionRecord[];
  const depots = (depotsRes.data ?? []) as DepotRecord[];
  const rawProfiles = (profilesRes.data ?? []) as ProfileRecord[];
  const rawRequests = (requestsRes.data ?? []) as EmployeeAccountRequestRecord[];
  const creationPermissions = (creationPermsRes.data ?? []) as RoleCreationPermissionRecord[];
  const approvalPermissions = (approvalPermsRes.data ?? []) as RoleApprovalPermissionRecord[];
  // Gracefully tolerate older DB before migration 008 creates staff_governance_notifications
  const governanceNotifications = (
    notificationsRes.error ? [] : (notificationsRes.data ?? [])
  ) as StaffGovernanceNotificationRecord[];

  const roleMap = new Map(roles.map((r) => [r.id, r]));
  const divisionMap = new Map(divisions.map((d) => [d.id, d]));
  const depotMap = new Map(depots.map((d) => [d.id, d]));
  const profileMap = new Map(rawProfiles.map((p) => [p.id, p]));

  const formatActor = (uid: string | null | undefined): string | null => {
    if (!uid) return null;
    const p = profileMap.get(uid);
    if (p) return `${p.full_name} (${p.employee_code})`;
    if (uid === currentProfile.id) {
      return `${currentProfile.fullName ?? 'Current Officer'} (${currentProfile.employeeCode ?? 'You'})`;
    }
    return `Officer ${uid.slice(0, 8)}`;
  };

  let serverPermMap: Record<string, string[] | null> = {};
  try {
    const { data: sessionData } = await client.auth.getSession();
    const token = sessionData.session?.access_token;
    if (token) {
      const resp = await fetch('/api/staff/employee-permissions-map', {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      if (resp.ok) {
        const parsed = (await resp.json()) as {
          permissionsByUserId?: Record<string, string[] | null>;
        };
        if (parsed.permissionsByUserId && typeof parsed.permissionsByUserId === 'object') {
          serverPermMap = parsed.permissionsByUserId;
        }
      }
    }
  } catch {
    // Non-blocking fallback
  }

  const employees: ScopedEmployeeView[] = rawProfiles.map((p) => {
    const role = roleMap.get(p.role_id);
    const division = p.division_id ? divisionMap.get(p.division_id) : undefined;
    const depot = p.depot_id ? depotMap.get(p.depot_id) : undefined;
    const resolvedApprovedModules = Array.isArray(p.approved_modules)
      ? p.approved_modules
      : Array.isArray(serverPermMap[p.id])
        ? serverPermMap[p.id]
        : null;
    return {
      id: p.id,
      fullName: p.full_name,
      employeeCode: p.employee_code,
      phone: p.phone,
      designation: p.designation ?? null,
      roleId: p.role_id,
      roleCode: role?.code ?? 'unknown',
      roleName: role?.name ?? 'Unknown Role',
      roleScope: role?.scope_level ?? 'unknown',
      divisionId: p.division_id,
      divisionName: division?.name ?? null,
      depotId: p.depot_id,
      depotName: depot?.name ?? null,
      createdBy: p.created_by ?? null,
      createdByLabel: formatActor(p.created_by),
      reportsTo: p.reports_to ?? null,
      reportsToLabel: formatActor(p.reports_to),
      approvedBy: p.approved_by ?? null,
      approvedByLabel: formatActor(p.approved_by),
      approvedAt: p.approved_at ?? null,
      activatedAt: p.activated_at ?? null,
      status: p.status,
      approvedModules: resolvedApprovedModules,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
    };
  });

  const requests: EmployeeAccountRequestView[] = rawRequests.map((req) => {
    const role = roleMap.get(req.requested_role_id);
    const division = req.division_id ? divisionMap.get(req.division_id) : undefined;
    const depot = req.depot_id ? depotMap.get(req.depot_id) : undefined;
    const requestSource = req.request_source ?? (req.created_by ? 'officer_initiated' : 'self_registration');
    const noApproverEscalated = Boolean(req.no_approver_escalated || !req.assigned_approver_id);
    return {
      ...req,
      requestedRoleCode: role?.code ?? 'unknown',
      requestedRoleName: role?.name ?? 'Unknown Role',
      requestedRoleScope: role?.scope_level ?? 'unknown',
      divisionName: division?.name ?? null,
      depotName: depot?.name ?? null,
      departmentLabel: req.department ?? '—',
      requestSource,
      noApproverEscalated,
      reportsToLabel:
        formatActor(req.reports_to) ?? req.reporting_officer_label ?? null,
      createdByLabel:
        requestSource === 'self_registration'
          ? 'Employee Self-Registration'
          : (formatActor(req.created_by) ??
            (req.created_by ? `Officer ${req.created_by.slice(0, 8)}` : 'System')),
      assignedApproverLabel: req.assigned_approver_id
        ? (formatActor(req.assigned_approver_id) ??
          `Officer ${req.assigned_approver_id.slice(0, 8)}`)
        : 'Unassigned (Escalated to Corp Admin)',
      approvedByLabel: formatActor(req.approved_by),
      rejectedByLabel: formatActor(req.rejected_by),
    };
  });

  const myRoleId = currentProfile.roleId;
  const canCreateAnyRole = Boolean(
    myRoleId &&
      creationPermissions.some((p) => p.creator_role_id === myRoleId && p.allowed)
  );
  const canApproveAnyRole = Boolean(
    myRoleId &&
      approvalPermissions.some((p) => p.approver_role_id === myRoleId && p.allowed)
  );
  const pendingAssignedToMeCount = requests.filter(
    (r) =>
      r.approval_status === 'pending_approval' &&
      r.assigned_approver_id === currentProfile.id &&
      r.created_by !== currentProfile.id
  ).length;
  const escalatedUnassignedCount = requests.filter(
    (r) => r.approval_status === 'pending_approval' && !r.assigned_approver_id
  ).length;

  return {
    roles,
    divisions,
    depots,
    employees,
    requests,
    creationPermissions,
    approvalPermissions,
    governanceNotifications,
    canCreateAnyRole,
    canApproveAnyRole,
    pendingAssignedToMeCount,
    escalatedUnassignedCount,
  };
}

/**
 * Resolves eligible active superior approvers strictly server-side via RPC
 * (automatically excludes the signed-in creator and cross-scope officers).
 */
export async function fetchEligibleApprovers(
  targetRoleId: string,
  divisionId: string | null,
  depotId: string | null
): Promise<EligibleApproverOption[]> {
  if (!targetRoleId) return [];
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('get_eligible_approvers_for_request', {
    p_target_role_id: targetRoleId,
    p_division_id: divisionId,
    p_depot_id: depotId,
  });

  if (error) {
    throwDbError('Resolving eligible approvers', error);
  }
  return (data ?? []) as EligibleApproverOption[];
}

/**
 * Submits a new employee account request through the server-side SECURITY DEFINER RPC.
 * Does NOT create an Auth user or active profile.
 */
export async function submitEmployeeAccountRequest(
  input: SubmitAccountRequestInput
): Promise<string> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('submit_employee_account_request', {
    p_employee_name: input.employeeName.trim(),
    p_employee_code: input.employeeCode.trim().toUpperCase(),
    p_email: input.email.trim().toLowerCase(),
    p_phone: input.phone.trim() || null,
    p_designation: input.designation.trim() || null,
    p_requested_role_id: input.requestedRoleId,
    p_division_id: input.divisionId || null,
    p_depot_id: input.depotId || null,
    p_reports_to: input.reportsTo || null,
    p_preferred_approver_id: input.preferredApproverId || null,
  });

  if (error) {
    throwDbError('Submitting employee account request', error);
  }
  const requestId = String(data);
  if (requestId) {
    void notifyRegistrationSubmittedServer(
      requestId,
      input.employeeCode.trim().toUpperCase()
    );
  }
  return requestId;
}

export interface ServerProvisioningStatus {
  configured: boolean;
  mode: 'automated_email_invite' | 'missing_service_role_key' | 'unavailable';
}

/**
 * Checks whether the server-side automated Option B email-invite provisioning
 * endpoint has SUPABASE_SERVICE_ROLE_KEY configured (non-sensitive boolean only).
 */
export async function fetchServerProvisioningStatus(): Promise<ServerProvisioningStatus> {
  try {
    const resp = await fetch('/api/staff/provisioning-status', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      return { configured: false, mode: 'unavailable' };
    }
    const payload = (await resp.json()) as Partial<ServerProvisioningStatus>;
    return {
      configured: Boolean(payload.configured),
      mode: payload.configured ? 'automated_email_invite' : 'missing_service_role_key',
    };
  } catch {
    return { configured: false, mode: 'unavailable' };
  }
}

async function callServerStaffApi(
  endpoint: string,
  body: Record<string, unknown>
): Promise<{
  ok: boolean;
  status: number;
  data: EdgeFunctionResponse | null;
  transientError?: string;
}> {
  const client = getSupabaseClient();
  const { data: sessionData } = await client.auth.getSession();
  const accessToken = sessionData.session?.access_token;

  if (!accessToken) {
    throw new SupabaseServiceError(
      'Your staff session has expired. Please sign in again.',
      'AUTH_REQUIRED'
    );
  }

  let lastError = 'Server did not return a JSON response.';

  // Retry once cleanly in case the full-stack server was momentarily restarting
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
      });

      const contentType = resp.headers.get('content-type') ?? '';
      if (contentType.includes('application/json')) {
        const parsed = (await resp.json()) as EdgeFunctionResponse;
        return { ok: resp.ok, status: resp.status, data: parsed };
      }

      lastError = `Server returned HTTP ${resp.status} while restarting or starting up.`;
      if (attempt === 0 && (resp.status === 502 || resp.status === 503 || resp.status === 504)) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        continue;
      }
      return { ok: false, status: resp.status, data: null, transientError: lastError };
    } catch (err) {
      lastError =
        err instanceof Error ? err.message : 'Temporary network error contacting app server.';
      if (attempt === 0) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        continue;
      }
      return { ok: false, status: 0, data: null, transientError: lastError };
    }
  }

  return { ok: false, status: 0, data: null, transientError: lastError };
}

/**
 * Approves a pending (or approved-awaiting-invite) employee registration request
 * and automatically provisions their Supabase Auth identity + `invited` profile
 * and emails their official password-setup activation link (Option B).
 *
 * Calls the same-origin Express backend `/api/staff/approve-and-provision` first,
 * falling back to the `staff-approve-and-provision` Supabase Edge Function ONLY
 * if the local server explicitly reports `SERVER_PROVISIONING_NOT_CONFIGURED`.
 */
export async function approveAndProvisionEmployeeRequest(
  requestId: string,
  initialPassword: string,
  approvalNote?: string,
  approvedModules?: string[] | null
): Promise<string> {
  const trimmedNote = approvalNote?.trim() || undefined;

  // 1. Primary path: same-origin Express backend (/api/staff/approve-and-provision)
  const serverResult = await callServerStaffApi('/api/staff/approve-and-provision', {
    requestId,
    initialPassword,
    approvalNote: trimmedNote,
    approvedModules: approvedModules ?? undefined,
  });

  if (serverResult.ok) {
    return (
      serverResult.data?.message ??
      'Approved employee registration and activated staff login credentials.'
    );
  }

  // If the server explicitly answered with a business/auth/SMTP error, surface it directly
  if (
    serverResult.data &&
    serverResult.status !== 503 &&
    serverResult.data.code !== 'SERVER_PROVISIONING_NOT_CONFIGURED'
  ) {
    throw new SupabaseServiceError(
      serverResult.data.error ?? `Approval failed (HTTP ${serverResult.status}).`,
      serverResult.data.code ?? 'APPROVAL_FAILED'
    );
  }

  // If the server had a transient startup/network blip (non-JSON response), report it honestly
  if (serverResult.transientError) {
    throw new SupabaseServiceError(
      `Temporary server connection issue (${serverResult.transientError}). Please wait 2 seconds and click Confirm Approval again.`,
      'SERVER_TEMPORARILY_UNAVAILABLE'
    );
  }

  // 2. Secondary path: Supabase Edge Function `staff-approve-and-provision`
  const client = getSupabaseClient();
  const { data, error } = await client.functions.invoke<EdgeFunctionResponse>(
    'staff-approve-and-provision',
    {
      body: {
        requestId,
        approvalNote: trimmedNote,
      },
    }
  );

  if (error) {
    const msg = error.message ?? 'Approval provisioning error.';
    const isEdgeUnavailable =
      error.name === 'FunctionsFetchError' ||
      /404|not found|failed to send|failed to fetch|networkerror/i.test(msg);

    if (isEdgeUnavailable) {
      throw new SupabaseServiceError(
        'Automated email-invite provisioning is waiting for SUPABASE_SERVICE_ROLE_KEY. Add SUPABASE_SERVICE_ROLE_KEY in Settings -> Secrets (from Supabase Dashboard -> Project Settings -> API -> service_role secret) and refresh.',
        'SERVER_PROVISIONING_NOT_CONFIGURED',
        error
      );
    }

    throw new SupabaseServiceError(
      data?.error ?? msg,
      data?.code ?? 'APPROVAL_FAILED',
      error
    );
  }

  if (data?.error) {
    throw new SupabaseServiceError(data.error, data.code ?? 'APPROVAL_FAILED');
  }

  return (
    data?.message ??
    'Employee account request approved and secure invitation dispatched.'
  );
}

/**
 * Rejects a pending employee account request with a mandatory rejection reason.
 * Uses `/api/staff/reject-request` first so the branded MSRTC rejection email,
 * email delivery log, and in-app notifications are recorded atomically, with
 * safe fallback to the `reject_employee_account_request` RPC.
 */
export async function rejectEmployeeAccountRequest(
  requestId: string,
  rejectionReason: string
): Promise<string> {
  const trimmedReason = rejectionReason.trim();
  const serverResult = await callServerStaffApi('/api/staff/reject-request', {
    requestId,
    rejectionReason: trimmedReason,
  });

  if (serverResult.ok) {
    return serverResult.data?.message ?? 'Employee registration request rejected.';
  }
  if (
    serverResult.data &&
    serverResult.status !== 503 &&
    serverResult.data.code !== 'SERVER_PROVISIONING_NOT_CONFIGURED'
  ) {
    throw new SupabaseServiceError(
      serverResult.data.error ?? `Rejection failed (HTTP ${serverResult.status}).`,
      serverResult.data.code ?? 'REJECTION_FAILED'
    );
  }

  const client = getSupabaseClient();
  const { error } = await client.rpc('reject_employee_account_request', {
    p_request_id: requestId,
    p_rejection_reason: trimmedReason,
  });

  if (error) {
    throwDbError('Rejecting employee account request', error);
  }

  return 'Employee registration request rejected.';
}

/**
 * Executes privileged post-provisioning lifecycle actions (resend invitation,
 * password reset, suspend, reactivate) via `/api/staff/account-lifecycle` first,
 * falling back to the `staff-account-lifecycle` Edge Function.
 */
export async function executeEmployeeLifecycleAction(
  action: StaffLifecycleAction,
  targetUserId: string,
  reason?: string,
  newPassword?: string,
  approvedModules?: string[] | null
): Promise<string> {
  const trimmedReason = reason?.trim() || undefined;

  const serverResult = await callServerStaffApi('/api/staff/account-lifecycle', {
    action,
    targetUserId,
    reason: trimmedReason,
    newPassword: newPassword || undefined,
    approvedModules: approvedModules ?? undefined,
  });

  if (serverResult.ok) {
    return serverResult.data?.message ?? 'Employee account lifecycle action completed.';
  }
  if (
    serverResult.data &&
    serverResult.status !== 503 &&
    serverResult.data.code !== 'SERVER_PROVISIONING_NOT_CONFIGURED'
  ) {
    throw new SupabaseServiceError(
      serverResult.data.error ?? `Account action failed (HTTP ${serverResult.status}).`,
      serverResult.data.code ?? 'LIFECYCLE_ACTION_FAILED'
    );
  }
  if (serverResult.transientError) {
    throw new SupabaseServiceError(
      `Temporary server connection issue (${serverResult.transientError}). Please wait 2 seconds and try again.`,
      'SERVER_TEMPORARILY_UNAVAILABLE'
    );
  }

  const client = getSupabaseClient();
  const { data, error } = await client.functions.invoke<EdgeFunctionResponse>(
    'staff-account-lifecycle',
    {
      body: {
        action,
        targetUserId,
        reason: trimmedReason,
      },
    }
  );

  if (error) {
    const msg = error.message ?? 'Lifecycle Edge Function error.';
    if (/404|not found|failed to send|failed to fetch/i.test(msg)) {
      throw new SupabaseServiceError(
        'This supervisor account action requires SUPABASE_SERVICE_ROLE_KEY in Settings -> Secrets (or the deployed staff-account-lifecycle Edge Function).',
        'EDGE_FUNCTION_UNAVAILABLE',
        error
      );
    }
    throw new SupabaseServiceError(
      data?.error ?? msg,
      data?.code ?? 'LIFECYCLE_ACTION_FAILED',
      error
    );
  }

  if (data?.error) {
    throw new SupabaseServiceError(data.error, data.code ?? 'LIFECYCLE_ACTION_FAILED');
  }

  return data?.message ?? 'Employee account lifecycle action completed.';
}

/**
 * Corporation-only configuration of `public.role_creation_permissions` (enforced by RLS).
 */
export async function upsertRoleCreationPermission(
  input: RoleCreationPermissionUpsertInput
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('role_creation_permissions')
    .upsert(input, { onConflict: 'creator_role_id,target_role_id' });

  if (error) {
    throwDbError('Saving role creation permission', error);
  }
}

/**
 * Corporation-only configuration of `public.role_approval_permissions` (enforced by RLS).
 */
export async function upsertRoleApprovalPermission(
  input: RoleApprovalPermissionUpsertInput
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from('role_approval_permissions')
    .upsert(input, { onConflict: 'approver_role_id,target_role_id' });

  if (error) {
    throwDbError('Saving role approval permission', error);
  }
}

/**
 * Corporation-only RPC: Re-runs automatic hierarchical approval routing on an escalated
 * unassigned registration request once an eligible approver is active or configured.
 */
export async function rerouteUnassignedRegistrationRequest(
  requestId: string
): Promise<string> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('reroute_unassigned_registration_request', {
    p_request_id: requestId,
  });

  if (error) {
    throwDbError('Re-routing unassigned registration request', error);
  }
  return String(data);
}
