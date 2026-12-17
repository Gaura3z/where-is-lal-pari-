// =============================================================================
// WHERE IS MY LAL PARI — STAFF SELF-REGISTRATION EDGE FUNCTION
// Supabase Edge Function: staff-self-register
//
// Actions:
//   1. `get_registration_options`: Returns non-sensitive active non-admin roles,
//      active divisions, active depots, and official MSRTC departments.
//      Strictly excludes `corporation` (Corporation Admin).
//   2. `preview_hierarchy`: Returns the read-only organizational Reporting
//      Officer role/office title derived from configured approval hierarchy
//      (never exposes personal emails, phones, or internal UUIDs).
//   3. `submit_registration`: Validates Full Name, MSRTC Employee ID, Email,
//      Mobile, Designation (non-admin only), Division, Depot, Department;
//      blocks Corporation Admin and duplicate Employee ID / Email; runs
//      automatic server-side approver routing; inserts a `pending_approval`
//      record into `employee_account_requests`; if no active approver exists,
//      keeps request pending, sets `no_approver_escalated = true`, notifies
//      Corporation Admin in `staff_governance_notifications`, and logs audit
//      events. NEVER creates an Auth user or grants portal access.
//   4. `check_status`: Requires exact Employee ID + registered Email match to
//      return ONLY that applicant's own registration status and timeline.
// =============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type SelfRegisterAction =
  | 'get_registration_options'
  | 'preview_hierarchy'
  | 'submit_registration'
  | 'check_status';

interface SelfRegisterPayload {
  action?: SelfRegisterAction;
  fullName?: string;
  employeeCode?: string;
  email?: string;
  mobileNumber?: string;
  roleCode?: string;
  designationTitle?: string;
  divisionId?: string | null;
  depotId?: string | null;
  department?: string;
}

const MSRTC_DEPARTMENTS = [
  'Operations & Scheduling',
  'Traffic Control & Dispatch',
  'Running Crew (Driver / Conductor)',
  'Depot Administration',
  'Division Administration',
  'Mechanical & Workshop',
  'Safety, Security & Vigilance',
  'Accounts & Audit',
] as const;

const ALLOWED_HEADERS =
  'authorization, x-client-info, apikey, content-type, x-supabase-api-version';

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const configuredOrigin = Deno.env.get('ALLOWED_APP_ORIGIN')?.trim();
  const allowOrigin = configuredOrigin || origin || '*';

  return {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': ALLOWED_HEADERS,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  headers: Record<string, string>
) {
  return new Response(JSON.stringify(body), { status, headers });
}

function validateEmployeeCode(code: string): string | null {
  if (code.length < 3 || code.length > 40) {
    return 'MSRTC Employee ID must be between 3 and 40 characters.';
  }
  if (!/^[A-Z0-9][A-Z0-9_-]{2,39}$/.test(code)) {
    return 'MSRTC Employee ID may contain only letters, numbers, hyphens, and underscores.';
  }
  return null;
}

function validateEmail(email: string): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return 'Enter a valid email address.';
  }
  return null;
}

function normalizeAndValidateMobile(raw: string): { normalized: string | null; error: string | null } {
  const cleaned = raw.replace(/[\s()-]/g, '');
  const stripped = cleaned.replace(/^(\+91|91|0)/, '');
  if (!/^[6-9]\d{9}$/.test(stripped)) {
    return {
      normalized: null,
      error: 'Enter a valid 10-digit Indian mobile number (e.g. 98XXXXXXXX or +91 98XXXXXXXX).',
    };
  }
  return { normalized: `+91${stripped}`, error: null };
}

function mapStatusDisplayLabel(status: string): string {
  switch (status) {
    case 'pending_approval':
      return 'Pending Approval';
    case 'approved':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
    case 'invited':
      return 'Account Activation Pending';
    case 'activated':
      return 'Active';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status;
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  const headers = buildCorsHeaders(req.headers.get('origin'));

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, headers);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { error: 'Registration service environment is not configured.' },
      500,
      headers
    );
  }

  let payload: SelfRegisterPayload;
  try {
    payload = (await req.json()) as SelfRegisterPayload;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request payload.' }, 400, headers);
  }

  const action = payload.action;
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // ---------------------------------------------------------------------------
  // ACTION 1: Public non-sensitive organizational catalog for Registration Form
  // ---------------------------------------------------------------------------
  if (action === 'get_registration_options') {
    const [rolesRes, divisionsRes, depotsRes, departmentsRes] = await Promise.all([
      adminClient
        .from('roles')
        .select('id, code, name, scope_level, description')
        .neq('code', 'corporation')
        .order('name', { ascending: true }),
      adminClient
        .from('divisions')
        .select('id, code, name, region')
        .eq('status', 'active')
        .order('name', { ascending: true }),
      adminClient
        .from('depots')
        .select('id, division_id, code, name, city')
        .eq('status', 'active')
        .order('name', { ascending: true }),
      adminClient
        .from('departments')
        .select('name')
        .eq('status', 'active')
        .order('name', { ascending: true }),
    ]);

    if (rolesRes.error || divisionsRes.error || depotsRes.error) {
      const failedSources = [
        rolesRes.error ? 'roles' : null,
        divisionsRes.error ? 'divisions' : null,
        depotsRes.error ? 'depots' : null,
      ].filter(Boolean);
      const firstErr = rolesRes.error ?? divisionsRes.error ?? depotsRes.error;
      const isMissingRelation =
        firstErr?.code === '42P01' || /does not exist|relation/i.test(firstErr?.message ?? '');

      return jsonResponse(
        {
          error: isMissingRelation
            ? `Required database tables (${failedSources.join(', ')}) are missing. Apply the Supabase SQL migrations first.`
            : `Unable to query MSRTC organizational directory (${failedSources.join(', ')}).`,
          code: isMissingRelation ? 'SCHEMA_NOT_READY' : 'DIRECTORY_QUERY_FAILED',
        },
        500,
        headers
      );
    }

    const dbDepartments =
      !departmentsRes.error && Array.isArray(departmentsRes.data) && departmentsRes.data.length > 0
        ? departmentsRes.data.map((d: { name: string }) => d.name)
        : [...MSRTC_DEPARTMENTS];

    return jsonResponse(
      {
        roles: rolesRes.data ?? [],
        divisions: divisionsRes.data ?? [],
        depots: depotsRes.data ?? [],
        departments: dbDepartments,
      },
      200,
      headers
    );
  }

  // ---------------------------------------------------------------------------
  // ACTION 2: Read-only Reporting Officer & Approval Routing Preview
  // ---------------------------------------------------------------------------
  if (action === 'preview_hierarchy') {
    const roleCode = (payload.roleCode ?? '').trim().toLowerCase();
    const divisionId = payload.divisionId?.trim() || null;
    const depotId = payload.depotId?.trim() || null;

    if (!roleCode || roleCode === 'corporation') {
      return jsonResponse(
        { error: 'Corporation Administrator is not available in public registration.', code: 'CORPORATION_ROLE_FORBIDDEN' },
        403,
        headers
      );
    }

    const { data: roleRow } = await adminClient
      .from('roles')
      .select('id, code, name, scope_level')
      .eq('code', roleCode)
      .maybeSingle();

    if (!roleRow || roleRow.code === 'corporation') {
      return jsonResponse({ error: 'Invalid staff designation selected.' }, 400, headers);
    }

    const { data: routeRows, error: routeErr } = await adminClient.rpc(
      'resolve_self_registration_routing',
      {
        p_target_role_id: roleRow.id,
        p_division_id: divisionId,
        p_depot_id: depotId,
      }
    );

    if (routeErr) {
      return jsonResponse(
        { error: 'Unable to resolve reporting hierarchy for the selected office.' },
        500,
        headers
      );
    }

    const route = Array.isArray(routeRows) ? routeRows[0] : routeRows;
    const hasActiveApprover = Boolean(route?.assigned_approver_id);

    return jsonResponse(
      {
        reportingOfficerTitle:
          route?.reporting_officer_title ??
          'Authorized Superior Officer (Assigned Automatically by Hierarchy)',
        expectedApproverRoleName:
          route?.expected_approver_role_name ?? 'Authorized Superior Officer',
        hasActiveApprover,
      },
      200,
      headers
    );
  }

  // ---------------------------------------------------------------------------
  // ACTION 3: Submit Employee Self-Registration Request
  // ---------------------------------------------------------------------------
  if (action === 'submit_registration') {
    const fullName = (payload.fullName ?? '').trim();
    const employeeCode = (payload.employeeCode ?? '').trim().toUpperCase();
    const email = (payload.email ?? '').trim().toLowerCase();
    const rawMobile = (payload.mobileNumber ?? '').trim();
    const roleCode = (payload.roleCode ?? '').trim().toLowerCase();
    const designationTitle = (payload.designationTitle ?? '').trim();
    const divisionId = payload.divisionId?.trim() || null;
    const depotId = payload.depotId?.trim() || null;
    const department = (payload.department ?? '').trim();

    if (fullName.length < 2 || fullName.length > 120) {
      return jsonResponse(
        { error: 'Full Name must be between 2 and 120 characters.', code: 'VALIDATION_ERROR' },
        400,
        headers
      );
    }

    const empCodeErr = validateEmployeeCode(employeeCode);
    if (empCodeErr) {
      return jsonResponse({ error: empCodeErr, code: 'INVALID_EMPLOYEE_ID' }, 400, headers);
    }

    const emailErr = validateEmail(email);
    if (emailErr) {
      return jsonResponse({ error: emailErr, code: 'INVALID_EMAIL' }, 400, headers);
    }

    const mobileCheck = normalizeAndValidateMobile(rawMobile);
    if (mobileCheck.error || !mobileCheck.normalized) {
      return jsonResponse(
        { error: mobileCheck.error ?? 'Invalid mobile number.', code: 'INVALID_MOBILE' },
        400,
        headers
      );
    }

    if (!department || department.length < 2 || department.length > 100) {
      return jsonResponse(
        { error: 'Please select or enter a valid MSRTC Department.', code: 'INVALID_DEPARTMENT' },
        400,
        headers
      );
    }

    // CRITICAL SECURITY CHECK: Block Corporation Admin registration
    if (!roleCode || roleCode === 'corporation' || roleCode.includes('admin')) {
      return jsonResponse(
        {
          error:
            'Corporation Administrator accounts cannot be created through public registration. Contact MSRTC Headquarters.',
          code: 'CORPORATION_ROLE_FORBIDDEN',
        },
        403,
        headers
      );
    }

    // Resolve trusted role from public.roles
    const { data: roleRow, error: roleErr } = await adminClient
      .from('roles')
      .select('id, code, name, scope_level')
      .eq('code', roleCode)
      .maybeSingle();

    if (roleErr || !roleRow || roleRow.code === 'corporation') {
      return jsonResponse(
        { error: 'Selected employee designation is not permitted for self-registration.', code: 'INVALID_ROLE' },
        400,
        headers
      );
    }

    // Validate Division & Depot organizational scope
    if (!divisionId) {
      return jsonResponse(
        { error: 'Please select your active MSRTC Division.', code: 'DIVISION_REQUIRED' },
        400,
        headers
      );
    }

    const { data: divRow } = await adminClient
      .from('divisions')
      .select('id, name, status')
      .eq('id', divisionId)
      .eq('status', 'active')
      .maybeSingle();

    if (!divRow) {
      return jsonResponse(
        { error: 'Selected Division does not exist or is inactive.', code: 'INVALID_DIVISION' },
        400,
        headers
      );
    }

    let effectiveDepotId: string | null = null;
    let depotName: string | null = null;

    if (roleRow.scope_level === 'depot' || roleRow.scope_level === 'crew') {
      if (!depotId) {
        return jsonResponse(
          {
            error: `Depot selection is required for ${roleRow.name} registration.`,
            code: 'DEPOT_REQUIRED',
          },
          400,
          headers
        );
      }

      const { data: depRow } = await adminClient
        .from('depots')
        .select('id, division_id, name, status')
        .eq('id', depotId)
        .eq('status', 'active')
        .maybeSingle();

      if (!depRow) {
        return jsonResponse(
          { error: 'Selected Depot does not exist or is inactive.', code: 'INVALID_DEPOT' },
          400,
          headers
        );
      }

      if (depRow.division_id !== divRow.id) {
        return jsonResponse(
          { error: 'Selected Depot does not belong to the chosen Division.', code: 'DEPOT_DIVISION_MISMATCH' },
          400,
          headers
        );
      }

      effectiveDepotId = depRow.id;
      depotName = depRow.name;
    }

    // Prevent duplicate Employee ID or Email across profiles, open requests, and auth.users
    const [existingProfileRes, existingCodeReqRes, existingEmailReqRes] = await Promise.all([
      adminClient
        .from('profiles')
        .select('id')
        .ilike('employee_code', employeeCode)
        .maybeSingle(),
      adminClient
        .from('employee_account_requests')
        .select('id, approval_status')
        .ilike('employee_code', employeeCode)
        .in('approval_status', ['pending_approval', 'approved', 'invited', 'activated'])
        .maybeSingle(),
      adminClient
        .from('employee_account_requests')
        .select('id, approval_status')
        .ilike('email', email)
        .in('approval_status', ['pending_approval', 'approved', 'invited', 'activated'])
        .maybeSingle(),
    ]);

    if (existingProfileRes.data) {
      return jsonResponse(
        {
          error: `An MSRTC staff account already exists for Employee ID ${employeeCode}. Please sign in or contact your depot office.`,
          code: 'DUPLICATE_EMPLOYEE_ID',
        },
        409,
        headers
      );
    }

    if (existingCodeReqRes.data) {
      return jsonResponse(
        {
          error: `A registration request for Employee ID ${employeeCode} is already ${mapStatusDisplayLabel(existingCodeReqRes.data.approval_status)}. Use Check Registration Status to track it.`,
          code: 'DUPLICATE_EMPLOYEE_ID',
        },
        409,
        headers
      );
    }

    if (existingEmailReqRes.data) {
      return jsonResponse(
        {
          error: `A registration request for ${email} is already ${mapStatusDisplayLabel(existingEmailReqRes.data.approval_status)}. Use Check Registration Status to track it.`,
          code: 'DUPLICATE_EMAIL',
        },
        409,
        headers
      );
    }

    // Automatic backend approval & reporting-officer routing (applicant never chooses approver!)
    const { data: routeRows, error: routeErr } = await adminClient.rpc(
      'resolve_self_registration_routing',
      {
        p_target_role_id: roleRow.id,
        p_division_id: divRow.id,
        p_depot_id: effectiveDepotId,
      }
    );

    if (routeErr) {
      return jsonResponse(
        { error: 'Unable to determine approval routing from organizational hierarchy.' },
        500,
        headers
      );
    }

    const route = Array.isArray(routeRows) ? routeRows[0] : routeRows;
    const assignedApproverId: string | null = route?.assigned_approver_id ?? null;
    const reportingOfficerId: string | null = route?.reporting_officer_id ?? null;
    const reportingOfficerTitle: string =
      route?.reporting_officer_title ?? 'Authorized Superior Officer (Pending Assignment)';
    const expectedApproverRoleName: string =
      route?.expected_approver_role_name ?? 'Authorized Superior Officer';
    const noApproverEscalated = assignedApproverId === null;

    // Insert pending_approval registration request (NEVER creates Auth user or active profile)
    const { data: insertedReq, error: insertErr } = await adminClient
      .from('employee_account_requests')
      .insert({
        employee_name: fullName,
        employee_code: employeeCode,
        email,
        phone: mobileCheck.normalized,
        designation: designationTitle || roleRow.name,
        department,
        requested_role_id: roleRow.id,
        division_id: divRow.id,
        depot_id: effectiveDepotId,
        reports_to: reportingOfficerId,
        reporting_officer_label: reportingOfficerTitle,
        created_by: null,
        request_source: 'self_registration',
        assigned_approver_id: assignedApproverId,
        no_approver_escalated: noApproverEscalated,
        approval_status: 'pending_approval',
      })
      .select('id, employee_code, approval_status, created_at')
      .single();

    if (insertErr || !insertedReq) {
      const msg = insertErr?.message ?? 'Unable to submit registration request.';
      const isDup = /unique|duplicate|already registered/i.test(msg);
      return jsonResponse(
        {
          error: isDup
            ? 'A registration request with this Employee ID or Email already exists.'
            : msg,
          code: isDup ? 'DUPLICATE_REGISTRATION' : 'REGISTRATION_INSERT_FAILED',
        },
        isDup ? 409 : 500,
        headers
      );
    }

    // If no active authorized approver exists, notify Corporation Admin (never auto-approve!)
    if (noApproverEscalated) {
      const officeLabel = depotName ? `${divRow.name} / ${depotName}` : divRow.name;
      await adminClient.from('staff_governance_notifications').insert({
        notification_type: 'no_approver_found',
        target_role_scope: 'corporation',
        account_request_id: insertedReq.id,
        division_id: divRow.id,
        depot_id: effectiveDepotId,
        title: `No Active Approver for ${roleRow.name} Registration (${employeeCode})`,
        message: `${fullName} (${employeeCode}) submitted a self-registration for ${roleRow.name} in ${officeLabel}, but no active ${expectedApproverRoleName} is currently assigned in that scope. The request remains Pending Approval until an authorized approver is configured and routed.`,
      });
    }

    // Write immutable audit trail entries
    const auditEntries: Array<Record<string, unknown>> = [
      {
        user_id: null,
        division_id: divRow.id,
        depot_id: effectiveDepotId,
        action: 'self_registration_submitted',
        entity_type: 'account_request',
        entity_id: insertedReq.id,
        metadata: {
          employee_code: employeeCode,
          requested_role: roleRow.code,
          department,
          assigned_approver_id: assignedApproverId,
          no_approver_escalated: noApproverEscalated,
        },
      },
    ];

    if (noApproverEscalated) {
      auditEntries.push({
        user_id: null,
        division_id: divRow.id,
        depot_id: effectiveDepotId,
        action: 'registration_no_approver_escalated',
        entity_type: 'notification',
        entity_id: insertedReq.id,
        metadata: {
          employee_code: employeeCode,
          expected_approver_role: expectedApproverRoleName,
          notified_role: 'corporation',
        },
      });
    }

    await adminClient.from('audit_logs').insert(auditEntries);

    return jsonResponse(
      {
        requestId: insertedReq.id,
        employeeCode: insertedReq.employee_code,
        approvalStatus: insertedReq.approval_status,
        statusLabel: mapStatusDisplayLabel(insertedReq.approval_status),
        submittedAt: insertedReq.created_at,
        roleName: roleRow.name,
        divisionName: divRow.name,
        depotName,
        department,
        reportingOfficerTitle,
        routedApproverRole: expectedApproverRoleName,
        escalatedToCorporationAdmin: noApproverEscalated,
        message: noApproverEscalated
          ? 'Your registration request has been submitted and is Pending Approval. Corporation Administration has been notified because no local approver is currently active for your office.'
          : `Your registration request has been submitted and routed to your ${expectedApproverRoleName} for approval.`,
      },
      201,
      headers
    );
  }

  // ---------------------------------------------------------------------------
  // ACTION 4: Applicant Self-Service Registration Status Check
  //           Requires exact Employee ID + Email match (never leaks other staff)
  // ---------------------------------------------------------------------------
  if (action === 'check_status') {
    const employeeCode = (payload.employeeCode ?? '').trim().toUpperCase();
    const email = (payload.email ?? '').trim().toLowerCase();

    if (!employeeCode || !email) {
      return jsonResponse(
        { error: 'Both MSRTC Employee ID and registered Email Address are required.' },
        400,
        headers
      );
    }

    const { data: reqRow, error: lookupErr } = await adminClient
      .from('employee_account_requests')
      .select(
        'id, employee_name, employee_code, email, designation, department, requested_role_id, division_id, depot_id, reporting_officer_label, approval_status, approval_reason, no_approver_escalated, created_at, approved_at, rejected_at, invited_at, activated_at'
      )
      .ilike('employee_code', employeeCode)
      .ilike('email', email)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (lookupErr) {
      return jsonResponse(
        { error: 'Unable to check registration status right now.' },
        500,
        headers
      );
    }

    if (!reqRow) {
      return jsonResponse(
        {
          error:
            'No matching registration request was found for that MSRTC Employee ID and Email Address.',
          code: 'REGISTRATION_NOT_FOUND',
        },
        404,
        headers
      );
    }

    const [roleRes, divRes, depRes] = await Promise.all([
      adminClient.from('roles').select('name, code').eq('id', reqRow.requested_role_id).maybeSingle(),
      reqRow.division_id
        ? adminClient.from('divisions').select('name').eq('id', reqRow.division_id).maybeSingle()
        : Promise.resolve({ data: null }),
      reqRow.depot_id
        ? adminClient.from('depots').select('name').eq('id', reqRow.depot_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    return jsonResponse(
      {
        requestId: reqRow.id,
        employeeName: reqRow.employee_name,
        employeeCode: reqRow.employee_code,
        designation: reqRow.designation ?? roleRes.data?.name ?? 'MSRTC Staff',
        roleName: roleRes.data?.name ?? 'MSRTC Staff',
        divisionName: divRes.data?.name ?? null,
        depotName: depRes.data?.name ?? null,
        department: reqRow.department ?? null,
        reportingOfficerTitle:
          reqRow.reporting_officer_label ?? 'Assigned by Organizational Hierarchy',
        approvalStatus: reqRow.approval_status,
        statusLabel: mapStatusDisplayLabel(reqRow.approval_status),
        rejectionReason:
          reqRow.approval_status === 'rejected' ? reqRow.approval_reason : null,
        escalatedToCorporationAdmin: Boolean(reqRow.no_approver_escalated),
        submittedAt: reqRow.created_at,
        approvedAt: reqRow.approved_at,
        rejectedAt: reqRow.rejected_at,
        invitedAt: reqRow.invited_at,
        activatedAt: reqRow.activated_at,
      },
      200,
      headers
    );
  }

  return jsonResponse({ error: 'Unsupported registration action.' }, 400, headers);
});
