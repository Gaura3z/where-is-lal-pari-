import { getSupabaseClient, SupabaseServiceError } from './supabaseClient';
import {
  ApprovalHierarchyRuleInput,
  CsvImportExecutionResult,
  DepartmentInput,
  DesignationInput,
  OfficerAssignmentInput,
  OrganizationDetailsInput,
  OrganizationalPositionInput,
  OrganizationWorkspaceSnapshot,
  OrgImportEntityType,
} from '../types/organization';
import { DepotInput, DivisionInput } from '../types/corporation';

async function callOrgApi<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH'; body?: Record<string, unknown> } = {}
): Promise<T> {
  const client = getSupabaseClient();
  const { data: sessionData } = await client.auth.getSession();
  const accessToken = sessionData.session?.access_token;

  if (!accessToken) {
    throw new SupabaseServiceError(
      'Your staff session has expired. Please sign in again.',
      'AUTH_REQUIRED'
    );
  }

  const resp = await fetch(`/api/org${path}`, {
    method: options.method ?? 'GET',
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${accessToken}`,
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });

  const contentType = resp.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new SupabaseServiceError(
      `Organizational management API returned unexpected response (HTTP ${resp.status}).`,
      'ORG_API_UNAVAILABLE'
    );
  }

  const payload = (await resp.json()) as T & { error?: string; code?: string };
  if (!resp.ok) {
    throw new SupabaseServiceError(
      payload.error ?? `Request failed (HTTP ${resp.status}).`,
      payload.code ?? 'ORG_API_ERROR'
    );
  }
  return payload;
}

export async function fetchOrganizationWorkspaceSnapshot(): Promise<OrganizationWorkspaceSnapshot> {
  return callOrgApi<OrganizationWorkspaceSnapshot>('/bootstrap', { method: 'GET' });
}

export async function saveOrganizationSetupProgress(
  input: OrganizationDetailsInput
): Promise<void> {
  await callOrgApi('/setup-progress', {
    method: 'POST',
    body: input as unknown as Record<string, unknown>,
  });
}

export async function completeOrganizationSetup(): Promise<{ message: string }> {
  return callOrgApi<{ message: string }>('/complete-setup', {
    method: 'POST',
    body: {},
  });
}

export async function createOrgDivision(input: DivisionInput): Promise<void> {
  await callOrgApi('/divisions', {
    method: 'POST',
    body: input as unknown as Record<string, unknown>,
  });
}

export async function updateOrgDivision(
  id: string,
  updates: Partial<DivisionInput>
): Promise<void> {
  await callOrgApi(`/divisions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: updates as unknown as Record<string, unknown>,
  });
}

export async function createOrgDepot(input: DepotInput): Promise<void> {
  await callOrgApi('/depots', {
    method: 'POST',
    body: input as unknown as Record<string, unknown>,
  });
}

export async function updateOrgDepot(
  id: string,
  updates: Partial<DepotInput>
): Promise<void> {
  await callOrgApi(`/depots/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: updates as unknown as Record<string, unknown>,
  });
}

export async function createOrgDepartment(input: DepartmentInput): Promise<void> {
  await callOrgApi('/departments', {
    method: 'POST',
    body: input as unknown as Record<string, unknown>,
  });
}

export async function updateOrgDepartment(
  id: string,
  updates: Partial<DepartmentInput>
): Promise<void> {
  await callOrgApi(`/departments/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: updates as unknown as Record<string, unknown>,
  });
}

export async function createOrgDesignation(input: DesignationInput): Promise<void> {
  await callOrgApi('/designations', {
    method: 'POST',
    body: input as unknown as Record<string, unknown>,
  });
}

export async function updateOrgDesignation(
  id: string,
  updates: Partial<DesignationInput>
): Promise<void> {
  await callOrgApi(`/designations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: updates as unknown as Record<string, unknown>,
  });
}

export async function createOrgPosition(input: OrganizationalPositionInput): Promise<void> {
  await callOrgApi('/positions', {
    method: 'POST',
    body: input as unknown as Record<string, unknown>,
  });
}

export async function updateOrgPosition(
  id: string,
  updates: Partial<OrganizationalPositionInput>
): Promise<void> {
  await callOrgApi(`/positions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: updates as unknown as Record<string, unknown>,
  });
}

export async function assignOfficerToPosition(input: OfficerAssignmentInput): Promise<void> {
  await callOrgApi('/officer-assignments', {
    method: 'POST',
    body: input as unknown as Record<string, unknown>,
  });
}

export async function updateOfficerAssignment(
  id: string,
  updates: {
    reports_to_profile_id?: string | null;
    assignment_status?: 'active' | 'inactive' | 'replaced';
    notes?: string;
  }
): Promise<void> {
  await callOrgApi(`/officer-assignments/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: updates as unknown as Record<string, unknown>,
  });
}

export async function createApprovalHierarchyRule(
  input: ApprovalHierarchyRuleInput
): Promise<void> {
  await callOrgApi('/approval-rules', {
    method: 'POST',
    body: input as unknown as Record<string, unknown>,
  });
}

export async function updateApprovalHierarchyRule(
  id: string,
  updates: Partial<ApprovalHierarchyRuleInput>
): Promise<void> {
  await callOrgApi(`/approval-rules/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: updates as unknown as Record<string, unknown>,
  });
}

export async function executeOrganizationImport(params: {
  importType: OrgImportEntityType;
  fileName: string;
  rows: Array<Record<string, string>>;
}): Promise<CsvImportExecutionResult> {
  return callOrgApi<CsvImportExecutionResult>('/import', {
    method: 'POST',
    body: params as unknown as Record<string, unknown>,
  });
}
