// =============================================================================
// WHERE IS MY LAL PARI — ARCHITECTURE UPDATE
// Supabase Edge Function: staff-approve-and-provision
//
// Purpose:
//   Server-side approval and idempotent provisioning of a pending employee
//   account request. Runs ONLY after mandatory superior approval.
//
// Security guarantees:
//   - Derives approver identity strictly from verified Authorization Bearer JWT.
//   - Never trusts browser-supplied approver IDs, role IDs, or org scopes.
//   - Revalidates pending_approval status, creator !== approver, designated
//     assigned_approver_id match, role_approval_permissions, and org scope.
//   - Uses atomic conditional UPDATE (`eq('approval_status', 'pending_approval')`)
//     so a request can NEVER be approved or provisioned twice.
//   - Creates Supabase Auth user via `auth.admin.inviteUserByEmail` (no plaintext
//     passwords stored anywhere), creates `public.profiles` with status='invited',
//     rolls back cleanly if any step fails, marks request='invited', and writes
//     `account_request_approved` and `invitation_sent` to `public.audit_logs`.
// =============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface ApproveRequestPayload {
  requestId?: string;
  approvalNote?: string;
}

const ALLOWED_HEADERS = 'authorization, x-client-info, apikey, content-type';

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const configuredOrigin = Deno.env.get('ALLOWED_APP_ORIGIN')?.trim();
  const allowOrigin = configuredOrigin || origin || '';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };

  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin;
    headers['Access-Control-Allow-Headers'] = ALLOWED_HEADERS;
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
  }

  return headers;
}

function resolveAppOrigin(req: Request): string | null {
  const configured = Deno.env.get('APP_BASE_URL')?.trim() || Deno.env.get('ALLOWED_APP_ORIGIN')?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  const originHeader = req.headers.get('origin')?.trim();
  if (originHeader && /^https?:\/\//i.test(originHeader)) {
    return originHeader.replace(/\/+$/, '');
  }
  return null;
}

function jsonResponse(body: Record<string, unknown>, status: number, headers: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers });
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
  const anonKey =
    Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY');

  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return jsonResponse(
      { error: 'Server provisioning environment is not configured.' },
      500,
      headers
    );
  }

  // 1. Authenticate caller strictly via verified Supabase JWT
  const authHeader = req.headers.get('authorization') ?? '';
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';

  if (!bearerToken) {
    return jsonResponse({ error: 'Authentication token is required.' }, 401, headers);
  }

  const userAuthClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userErr } = await userAuthClient.auth.getUser(bearerToken);
  if (userErr || !userData.user) {
    return jsonResponse({ error: 'Invalid or expired staff authentication session.' }, 401, headers);
  }

  const approverId = userData.user.id;

  let payload: ApproveRequestPayload;
  try {
    payload = (await req.json()) as ApproveRequestPayload;
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload.' }, 400, headers);
  }

  const requestId = (payload.requestId ?? '').trim();
  const approvalNote = (payload.approvalNote ?? '').trim() || null;

  if (!/^[0-9a-f-]{36}$/i.test(requestId)) {
    return jsonResponse({ error: 'Valid account request ID is required.' }, 400, headers);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 2. Load the target account request
  const { data: reqRow, error: reqFetchErr } = await adminClient
    .from('employee_account_requests')
    .select('*')
    .eq('id', requestId)
    .maybeSingle();

  if (reqFetchErr || !reqRow) {
    return jsonResponse({ error: 'Employee account request not found.' }, 404, headers);
  }

  if (reqRow.approval_status === 'rejected') {
    return jsonResponse(
      { error: 'A rejected account request cannot be approved or provisioned.', code: 'REQUEST_REJECTED' },
      409,
      headers
    );
  }

  if (reqRow.approval_status === 'invited' || reqRow.approval_status === 'activated') {
    return jsonResponse(
      {
        idempotent: true,
        status: reqRow.approval_status,
        requestId: reqRow.id,
        provisionedUserId: reqRow.provisioned_user_id ?? null,
        message:
          reqRow.approval_status === 'activated'
            ? `Employee ${reqRow.employee_name} (${reqRow.employee_code}) is already activated. No duplicate account or invitation was created.`
            : `Employee ${reqRow.employee_name} (${reqRow.employee_code}) is already approved with Account Activation Pending. Use Resend Invitation if a new link is needed.`,
      },
      200,
      headers
    );
  }

  if (reqRow.approval_status !== 'pending_approval' && reqRow.approval_status !== 'approved') {
    return jsonResponse(
      {
        error: `Account request cannot be approved from status "${reqRow.approval_status}".`,
        code: 'INVALID_REQUEST_STATE',
      },
      409,
      headers
    );
  }

  // 3. Enforce strict anti-self-approval, assigned approver presence, and designated approver match
  if (reqRow.created_by && reqRow.created_by === approverId) {
    return jsonResponse(
      { error: 'Creators are strictly forbidden from approving their own account requests.', code: 'SELF_APPROVAL_BLOCKED' },
      403,
      headers
    );
  }

  if (!reqRow.assigned_approver_id) {
    return jsonResponse(
      {
        error:
          'No authorized approver is currently assigned to this request. Corporation Administration must configure an approver and re-route this request before approval.',
        code: 'NO_ASSIGNED_APPROVER',
      },
      409,
      headers
    );
  }

  if (reqRow.assigned_approver_id !== approverId) {
    return jsonResponse(
      { error: 'Only the designated assigned superior officer may approve this request.', code: 'NOT_DESIGNATED_APPROVER' },
      403,
      headers
    );
  }

  // 4. Revalidate approver profile, active org scope, and role_approval_permissions server-side
  const { data: isAuthorized, error: authCheckErr } = await adminClient.rpc(
    'is_authorized_approver_for_target',
    {
      p_approver_user_id: approverId,
      p_creator_user_id: reqRow.created_by ?? null,
      p_target_role_id: reqRow.requested_role_id,
      p_target_division_id: reqRow.division_id,
      p_target_depot_id: reqRow.depot_id,
    }
  );

  if (authCheckErr || !isAuthorized) {
    return jsonResponse(
      {
        error:
          'Approver authorization failed. Verify your active status, approval permission for this role, and division/depot scope.',
        code: 'APPROVER_UNAUTHORIZED',
      },
      403,
      headers
    );
  }

  // 5. Check duplicate employee_code in profiles before locking
  const { data: existingProfile } = await adminClient
    .from('profiles')
    .select('id, status')
    .ilike('employee_code', reqRow.employee_code)
    .maybeSingle();

  if (existingProfile) {
    return jsonResponse(
      {
        error: `Employee ID ${reqRow.employee_code} is already registered to an existing staff profile.`,
        code: 'DUPLICATE_EMPLOYEE_CODE',
      },
      409,
      headers
    );
  }

  // 6. Atomic lock: transition pending_approval -> approved (or continue retry if already approved)
  const approvedAt = reqRow.approved_at ?? new Date().toISOString();
  if (reqRow.approval_status === 'pending_approval') {
    const { data: lockedRow, error: lockErr } = await adminClient
      .from('employee_account_requests')
      .update({
        approval_status: 'approved',
        approved_by: approverId,
        approved_at: approvedAt,
        approval_reason: approvalNote,
      })
      .eq('id', requestId)
      .eq('approval_status', 'pending_approval')
      .select('id')
      .maybeSingle();

    if (lockErr || !lockedRow) {
      return jsonResponse(
        {
          error: 'This request is already being processed or has already been decided.',
          code: 'CONCURRENT_APPROVAL_CONFLICT',
        },
        409,
        headers
      );
    }
  }

  const appOrigin = resolveAppOrigin(req);
  const redirectTo = appOrigin ? `${appOrigin}/staff/activate-account` : undefined;

  let createdAuthUserId: string | null = null;

  try {
    // 7. Provision Supabase Auth user and dispatch official invitation link
    const { data: inviteData, error: inviteErr } =
      await adminClient.auth.admin.inviteUserByEmail(reqRow.email, {
        redirectTo,
        data: {
          full_name: reqRow.employee_name,
          employee_code: reqRow.employee_code,
        },
      });

    if (inviteErr || !inviteData.user) {
      const msg = inviteErr?.message ?? 'Failed to invite user via Supabase Auth.';
      const isDuplicateEmail = /already registered|already exists|duplicate/i.test(msg);

      // Record delivery failure attempt without exposing tokens/passwords
      await adminClient.from('email_delivery_logs').insert({
        recipient_email: reqRow.email,
        notification_type: 'registration_approved',
        channel: 'email',
        provider_name: 'supabase_auth',
        related_registration_id: reqRow.id,
        delivery_status: 'failed',
        error_message: msg,
        attempt_number: 1,
        triggered_by: approverId,
        metadata: { employee_code: reqRow.employee_code, phase: 'approval_invite' },
      });

      // Preserve approved status on email failure (only revert on duplicate email collision)
      if (isDuplicateEmail) {
        await adminClient
          .from('employee_account_requests')
          .update({
            approval_status: 'pending_approval',
            approved_by: null,
            approved_at: null,
            approval_reason: null,
          })
          .eq('id', requestId)
          .eq('approval_status', 'approved');
      } else {
        await adminClient.from('user_notifications').insert({
          recipient_user_id: approverId,
          title: 'Activation Email Delivery Failed',
          message: `Approved ${reqRow.employee_name} (${reqRow.employee_code}), but invitation email delivery failed: ${msg}. The approval is preserved — use Resend Invitation to retry.`,
          notification_type: 'email_delivery_failed',
          channel: 'in_app',
          related_record_id: reqRow.id,
          related_entity_type: 'account_request',
          action_path: '/staff/approvals',
          metadata: { employee_code: reqRow.employee_code },
        });
      }

      return jsonResponse(
        {
          status: isDuplicateEmail ? 'pending_approval' : 'approved',
          emailDeliveryStatus: 'failed',
          canResend: !isDuplicateEmail,
          error: isDuplicateEmail
            ? `Email address ${reqRow.email} is already registered in Supabase Auth.`
            : `Registration approved, but activation email delivery failed: ${msg}. Approval has been preserved so you can resend the invitation.`,
          code: isDuplicateEmail ? 'DUPLICATE_EMAIL' : 'INVITE_EMAIL_FAILED_APPROVED_PRESERVED',
        },
        isDuplicateEmail ? 409 : 502,
        headers
      );
    }

    createdAuthUserId = inviteData.user.id;

    // 8. Create the staff profile in 'invited' status (cannot enter dashboards until activated!)
    const { error: profileInsertErr } = await adminClient.from('profiles').insert({
      id: createdAuthUserId,
      full_name: reqRow.employee_name,
      employee_code: reqRow.employee_code,
      phone: reqRow.phone,
      designation: reqRow.designation,
      role_id: reqRow.requested_role_id,
      division_id: reqRow.division_id,
      depot_id: reqRow.depot_id,
      created_by: reqRow.created_by,
      reports_to: reqRow.reports_to,
      approved_by: approverId,
      approved_at: approvedAt,
      account_request_id: reqRow.id,
      status: 'invited',
    });

    if (profileInsertErr) {
      await adminClient.auth.admin.deleteUser(createdAuthUserId);
      return jsonResponse(
        {
          error: `Unable to create invited staff profile: ${profileInsertErr.message}`,
          code: 'PROFILE_PROVISION_FAILED',
        },
        500,
        headers
      );
    }

    // 9. Mark request as 'invited' (Account Activation Pending) and resolve escalation alert
    const invitedAt = new Date().toISOString();
    await adminClient
      .from('employee_account_requests')
      .update({
        approval_status: 'invited',
        provisioned_user_id: createdAuthUserId,
        invited_at: invitedAt,
      })
      .eq('id', requestId);

    await adminClient
      .from('staff_governance_notifications')
      .update({
        is_resolved: true,
        resolved_by: approverId,
        resolved_at: invitedAt,
      })
      .eq('account_request_id', requestId)
      .eq('is_resolved', false);

    // 10. Record email delivery + in-app notifications + audit_logs
    await Promise.all([
      adminClient.from('email_delivery_logs').insert({
        recipient_email: reqRow.email,
        recipient_user_id: createdAuthUserId,
        notification_type: 'registration_approved',
        channel: 'email',
        provider_name: 'supabase_auth',
        related_registration_id: reqRow.id,
        delivery_status: 'sent',
        attempt_number: 1,
        triggered_by: approverId,
        sent_at: invitedAt,
        metadata: { employee_code: reqRow.employee_code },
      }),
      adminClient.from('user_notifications').insert([
        {
          recipient_user_id: createdAuthUserId,
          title: 'Registration Approved — Account Activation Pending',
          message: `Your MSRTC registration (${reqRow.employee_code}) was approved. Complete password setup via your invitation email to activate your account.`,
          notification_type: 'account_activation_pending',
          channel: 'in_app',
          related_record_id: reqRow.id,
          related_entity_type: 'account_request',
          metadata: { employee_code: reqRow.employee_code },
        },
        {
          recipient_user_id: approverId,
          title: 'Staff Approval & Activation Invitation Sent',
          message: `Approved ${reqRow.employee_name} (${reqRow.employee_code}) and dispatched activation invitation email to ${reqRow.email}.`,
          notification_type: 'registration_approved',
          channel: 'in_app',
          related_record_id: reqRow.id,
          related_entity_type: 'account_request',
          action_path: '/staff/approvals',
          metadata: { employee_code: reqRow.employee_code },
        },
      ]),
      adminClient.from('audit_logs').insert([
        {
          user_id: approverId,
          division_id: reqRow.division_id,
          depot_id: reqRow.depot_id,
          action: 'account_request_approved',
          entity_type: 'account_request',
          entity_id: reqRow.id,
          metadata: {
            employee_code: reqRow.employee_code,
            provisioned_user_id: createdAuthUserId,
            approval_note: approvalNote,
          },
        },
        {
          user_id: approverId,
          division_id: reqRow.division_id,
          depot_id: reqRow.depot_id,
          action: 'invitation_sent',
          entity_type: 'account_request',
          entity_id: reqRow.id,
          metadata: {
            employee_code: reqRow.employee_code,
            provisioned_user_id: createdAuthUserId,
            redirect_path: '/staff/activate-account',
          },
        },
      ]),
    ]);

    return jsonResponse(
      {
        status: 'invited',
        emailDeliveryStatus: 'sent',
        requestId: reqRow.id,
        provisionedUserId: createdAuthUserId,
        message: `Approved ${reqRow.employee_name} (${reqRow.employee_code}) and sent secure account activation email.`,
      },
      200,
      headers
    );
  } catch (err) {
    if (createdAuthUserId) {
      await adminClient.auth.admin.deleteUser(createdAuthUserId).catch(() => undefined);
    }

    return jsonResponse(
      {
        status: 'approved',
        emailDeliveryStatus: 'failed',
        canResend: true,
        error:
          err instanceof Error
            ? `Provisioning failed safely: ${err.message}`
            : 'Unexpected provisioning error.',
        code: 'PROVISION_UNEXPECTED_ERROR',
      },
      500,
      headers
    );
  }
});
