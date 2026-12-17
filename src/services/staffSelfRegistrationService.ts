import { getSupabaseClient, SupabaseServiceError } from './supabaseClient';
import { notifyRegistrationSubmittedServer } from './notificationService';
import {
  HierarchyPreviewResult,
  SelfRegistrationCatalog,
  StaffRegistrationStatusResult,
  StaffSelfRegistrationInput,
  StaffSelfRegistrationResult,
} from '../types/onboarding';

interface SelfRegisterEdgeError {
  error?: string;
  code?: string;
}

export const REGISTRATION_STATUS_LABELS: Record<string, string> = {
  pending_approval: 'Pending Approval',
  approved: 'Approved',
  rejected: 'Rejected',
  invited: 'Account Activation Pending',
  activated: 'Active',
  cancelled: 'Cancelled',
};

export function getRegistrationStatusLabel(status: string): string {
  return REGISTRATION_STATUS_LABELS[status] ?? status;
}

/**
 * Client-side pre-validation helper (always re-validated server-side by
 * `staff-self-register` Edge Function and PostgreSQL triggers).
 */
export function validateSelfRegistrationInput(
  input: StaffSelfRegistrationInput,
  selectedRoleScope: string | null
): string | null {
  const fullName = input.fullName.trim();
  const employeeCode = input.employeeCode.trim().toUpperCase();
  const email = input.email.trim().toLowerCase();
  const rawMobile = input.mobileNumber.trim();
  const roleCode = input.roleCode.trim().toLowerCase();
  const department = input.department.trim();

  if (fullName.length < 2 || fullName.length > 120) {
    return 'Enter your full official name (2 to 120 characters).';
  }
  if (!/^[A-Z0-9][A-Z0-9_-]{2,39}$/.test(employeeCode)) {
    return 'Enter a valid MSRTC Employee ID (3–40 characters: letters, numbers, hyphens, or underscores).';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return 'Enter a valid email address.';
  }
  const strippedMobile = rawMobile.replace(/[\s()-]/g, '').replace(/^(\+91|91|0)/, '');
  if (!/^[6-9]\d{9}$/.test(strippedMobile)) {
    return 'Enter a valid 10-digit Indian mobile number (e.g. 98XXXXXXXX or +91 98XXXXXXXX).';
  }
  if (!roleCode || roleCode === 'corporation' || roleCode.includes('admin')) {
    return 'Select an eligible non-administrator MSRTC employee designation. Corporation Admin registration is restricted.';
  }
  if (!input.divisionId) {
    return 'Select your assigned MSRTC Division.';
  }
  if ((selectedRoleScope === 'depot' || selectedRoleScope === 'crew') && !input.depotId) {
    return 'Select your assigned MSRTC Depot.';
  }
  if (department.length < 2) {
    return 'Select your MSRTC Department.';
  }
  return null;
}

interface EdgeInvokeDiagnostic {
  httpStatus: number | null;
  code: string;
  message: string;
  isFunctionUnavailable: boolean;
}

async function extractEdgeInvokeDiagnostic(
  error: unknown,
  data: SelfRegisterEdgeError | null | undefined,
  fallbackError: string
): Promise<EdgeInvokeDiagnostic> {
  let httpStatus: number | null = null;
  let parsedCode: string | null = data?.code ?? null;
  let parsedMessage: string | null = data?.error ?? null;

  const ctx = (error as { context?: unknown } | null)?.context;
  if (ctx && typeof ctx === 'object' && 'status' in ctx) {
    const resp = ctx as Response;
    if (typeof resp.status === 'number') {
      httpStatus = resp.status;
    }
    try {
      const cloned = typeof resp.clone === 'function' ? resp.clone() : resp;
      const text = await cloned.text();
      if (text) {
        try {
          const parsed = JSON.parse(text) as {
            error?: string;
            message?: string;
            code?: string;
          };
          parsedCode = parsed.code ?? parsedCode;
          parsedMessage = parsed.error ?? parsed.message ?? parsedMessage;
        } catch {
          parsedMessage = text.slice(0, 240);
        }
      }
    } catch {
      // Response body already consumed or unreadable; preserve HTTP status.
    }
  }

  const errName = error instanceof Error ? error.name : '';
  const rawErrMsg =
    error instanceof Error ? error.message : typeof error === 'string' ? error : fallbackError;

  const isFunctionNotFound =
    httpStatus === 404 ||
    parsedCode === 'NOT_FOUND' ||
    /requested function was not found|404/i.test(parsedMessage ?? rawErrMsg);

  if (isFunctionNotFound) {
    return {
      httpStatus: httpStatus ?? 404,
      code: 'EDGE_FUNCTION_NOT_FOUND',
      message:
        'HTTP 404 (NOT_FOUND): The staff-self-register Edge Function is not deployed on your Supabase project yet. Deploy staff-self-register (with JWT verification disabled) or run supabase/RUN_THIS_IN_SQL_EDITOR.sql in Supabase SQL Editor.',
      isFunctionUnavailable: true,
    };
  }

  // Browsers fail CORS preflight (OPTIONS -> 404 without CORS headers) when an Edge Function
  // is not deployed yet, which @supabase/supabase-js surfaces as FunctionsFetchError with no status.
  const isEdgeFetchBlocked =
    httpStatus === null &&
    (errName === 'FunctionsFetchError' ||
      /failed to send a request to the edge function|failed to fetch|networkerror/i.test(
        rawErrMsg
      ));

  if (isEdgeFetchBlocked) {
    return {
      httpStatus: null,
      code: 'EDGE_FUNCTION_UNAVAILABLE',
      message:
        'The staff-self-register Edge Function could not be reached (likely not deployed yet or blocked on CORS preflight).',
      isFunctionUnavailable: true,
    };
  }

  if (httpStatus === 401) {
    return {
      httpStatus: 401,
      code: parsedCode ?? 'EDGE_FUNCTION_UNAUTHORIZED',
      message:
        parsedMessage ??
        'HTTP 401 (Unauthorized): staff-self-register rejected the request. Disable JWT verification on the staff-self-register Edge Function (--no-verify-jwt) and verify VITE_SUPABASE_PUBLISHABLE_KEY.',
      isFunctionUnavailable: false,
    };
  }

  const statusPrefix = httpStatus ? `HTTP ${httpStatus}: ` : '';
  return {
    httpStatus,
    code: parsedCode ?? 'SELF_REGISTRATION_ERROR',
    message: parsedMessage ?? `${statusPrefix}${rawErrMsg}`,
    isFunctionUnavailable: false,
  };
}

async function invokeSelfRegisterEdge<T>(
  body: Record<string, unknown>,
  fallbackError: string
): Promise<T> {
  const client = getSupabaseClient();
  const { data, error } = await client.functions.invoke<T & SelfRegisterEdgeError>(
    'staff-self-register',
    { body }
  );

  if (error) {
    const diag = await extractEdgeInvokeDiagnostic(error, data, fallbackError);
    throw new SupabaseServiceError(diag.message, diag.code, error);
  }

  if (!data || data.error) {
    throw new SupabaseServiceError(
      data?.error ?? fallbackError,
      data?.code ?? 'SELF_REGISTRATION_ERROR'
    );
  }

  return data;
}

function isEdgeNotDeployedError(error: unknown): error is SupabaseServiceError {
  return (
    error instanceof SupabaseServiceError &&
    (error.code === 'EDGE_FUNCTION_NOT_FOUND' || error.code === 'EDGE_FUNCTION_UNAVAILABLE')
  );
}

/**
 * Fetches non-sensitive active non-admin MSRTC roles, divisions, depots, and departments.
 * Calls the `staff-self-register` Edge Function first; if that function returns 404 NOT_FOUND
 * (not deployed yet), falls back to the RLS-preserving `get_public_registration_directory` RPC.
 */
export async function fetchSelfRegistrationCatalog(): Promise<SelfRegistrationCatalog> {
  try {
    const catalog = await invokeSelfRegisterEdge<SelfRegistrationCatalog>(
      { action: 'get_registration_options' },
      'Unable to load MSRTC registration options.'
    );
    return {
      ...catalog,
      roles: (catalog.roles ?? []).filter((r) => r.code !== 'corporation'),
    };
  } catch (edgeErr) {
    if (!isEdgeNotDeployedError(edgeErr)) {
      throw edgeErr;
    }

    const client = getSupabaseClient();
    const { data, error: rpcErr } = await client.rpc('get_public_registration_directory');

    if (rpcErr || !data) {
      const rpcDetail = rpcErr
        ? ` Fallback RPC (get_public_registration_directory) failed with [${rpcErr.code ?? 'RPC_ERROR'}]: ${rpcErr.message}`
        : ' Fallback RPC returned empty data.';
      throw new SupabaseServiceError(
        `${edgeErr.message}${rpcDetail}`,
        rpcErr?.code ?? edgeErr.code,
        rpcErr ?? edgeErr
      );
    }

    const catalog = data as SelfRegistrationCatalog;
    return {
      ...catalog,
      roles: (catalog.roles ?? []).filter((r) => r.code !== 'corporation'),
    };
  }
}

/**
 * Queries the backend organizational hierarchy to display the read-only Reporting Officer
 * and approval routing office for the applicant's chosen designation/division/depot.
 */
export async function previewRegistrationHierarchy(
  roleCode: string,
  divisionId: string | null,
  depotId: string | null
): Promise<HierarchyPreviewResult> {
  try {
    return await invokeSelfRegisterEdge<HierarchyPreviewResult>(
      {
        action: 'preview_hierarchy',
        roleCode,
        divisionId,
        depotId,
      },
      'Unable to resolve reporting hierarchy.'
    );
  } catch (edgeErr) {
    if (!isEdgeNotDeployedError(edgeErr)) {
      throw edgeErr;
    }

    const client = getSupabaseClient();
    const { data, error: rpcErr } = await client.rpc(
      'preview_public_registration_hierarchy',
      {
        p_role_code: roleCode,
        p_division_id: divisionId,
        p_depot_id: depotId,
      }
    );

    if (rpcErr || !data) {
      throw new SupabaseServiceError(
        rpcErr?.message ?? 'Unable to resolve reporting hierarchy.',
        'HIERARCHY_PREVIEW_ERROR',
        rpcErr
      );
    }

    return data as HierarchyPreviewResult;
  }
}

/**
 * Submits a public employee self-registration request via the `staff-self-register` Edge Function
 * (falling back to `submit_public_staff_registration` RPC only if the Edge Function returns 404).
 * Always creates a `pending_approval` request and never grants direct portal access.
 */
export async function submitStaffSelfRegistration(
  input: StaffSelfRegistrationInput
): Promise<StaffSelfRegistrationResult> {
  if (input.roleCode.trim().toLowerCase() === 'corporation') {
    throw new SupabaseServiceError(
      'Corporation Administrator accounts cannot be requested through public registration.',
      'CORPORATION_ROLE_FORBIDDEN'
    );
  }

  try {
    const result = await invokeSelfRegisterEdge<StaffSelfRegistrationResult>(
      {
        action: 'submit_registration',
        fullName: input.fullName.trim(),
        employeeCode: input.employeeCode.trim().toUpperCase(),
        email: input.email.trim().toLowerCase(),
        mobileNumber: input.mobileNumber.trim(),
        roleCode: input.roleCode.trim().toLowerCase(),
        designationTitle: input.designationTitle.trim(),
        divisionId: input.divisionId,
        depotId: input.depotId,
        department: input.department.trim(),
      },
      'Unable to submit staff registration request.'
    );
    if (result.requestId) {
      void notifyRegistrationSubmittedServer(
        result.requestId,
        input.employeeCode.trim().toUpperCase()
      );
    }
    return result;
  } catch (edgeErr) {
    if (!isEdgeNotDeployedError(edgeErr)) {
      throw edgeErr;
    }

    const client = getSupabaseClient();
    const { data, error: rpcErr } = await client.rpc('submit_public_staff_registration', {
      p_full_name: input.fullName.trim(),
      p_employee_code: input.employeeCode.trim().toUpperCase(),
      p_email: input.email.trim().toLowerCase(),
      p_mobile_number: input.mobileNumber.trim(),
      p_role_code: input.roleCode.trim().toLowerCase(),
      p_designation_title: input.designationTitle.trim(),
      p_division_id: input.divisionId,
      p_depot_id: input.depotId,
      p_department: input.department.trim(),
    });

    if (rpcErr || !data) {
      throw new SupabaseServiceError(
        rpcErr?.message ?? edgeErr.message,
        'SELF_REGISTRATION_ERROR',
        rpcErr
      );
    }

    const result = data as StaffSelfRegistrationResult;
    if (result.requestId) {
      void notifyRegistrationSubmittedServer(
        result.requestId,
        input.employeeCode.trim().toUpperCase()
      );
    }
    return result;
  }
}

/**
 * Checks an applicant's own registration status using exact MSRTC Employee ID + Email match.
 */
export async function checkStaffRegistrationStatus(
  employeeCode: string,
  email: string
): Promise<StaffRegistrationStatusResult> {
  try {
    return await invokeSelfRegisterEdge<StaffRegistrationStatusResult>(
      {
        action: 'check_status',
        employeeCode: employeeCode.trim().toUpperCase(),
        email: email.trim().toLowerCase(),
      },
      'Unable to look up registration status.'
    );
  } catch (edgeErr) {
    if (!isEdgeNotDeployedError(edgeErr)) {
      throw edgeErr;
    }

    const client = getSupabaseClient();
    const { data, error: rpcErr } = await client.rpc('check_public_registration_status', {
      p_employee_code: employeeCode.trim().toUpperCase(),
      p_email: email.trim().toLowerCase(),
    });

    if (rpcErr || !data) {
      throw new SupabaseServiceError(
        rpcErr?.message ?? edgeErr.message,
        'REGISTRATION_STATUS_ERROR',
        rpcErr
      );
    }

    return data as StaffRegistrationStatusResult;
  }
}
