// =============================================================================
// WHERE IS MY LAL PARI — ARCHITECTURE UPDATE
// Supabase Edge Function: staff-account-lifecycle
//
// Purpose:
//   Executes privileged supervisor account lifecycle actions strictly with
//   server-side JWT authentication, role authority checks, and org scope checks:
//     - resend_invitation     (only for profiles still in 'invited' status)
//     - initiate_password_reset (for active staff in supervisor's scope)
//     - suspend_employee      (updates profile -> 'suspended', revokes existing
//                              sessions via admin.signOut + Auth ban)
//     - reactivate_employee   (only for previously activated suspended/inactive
//                              profiles; lifts Auth ban & sets status='active')
// =============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type LifecycleAction =
  | 'resend_invitation'
  | 'initiate_password_reset'
  | 'suspend_employee'
  | 'reactivate_employee';

interface LifecyclePayload {
  action?: LifecycleAction;
  targetUserId?: string;
  reason?: string;
}

const ALLOWED_HEADERS = 'authorization, x-client-info, apikey, content-type';

const ROLE_RANK: Record<string, number> = {
  corporation: 1,
  division: 2,
  depot_operations: 3,
  depot_manager: 4,
  traffic_operations: 5,
  traffic_controller: 6,
  driver: 7,
  conductor: 7,
};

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
  const configured =
    Deno.env.get('APP_BASE_URL')?.trim() || Deno.env.get('ALLOWED_APP_ORIGIN')?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  const originHeader = req.headers.get('origin')?.trim();
  if (originHeader && /^https?:\/\//i.test(originHeader)) {
    return originHeader.replace(/\/+$/, '');
  }
  return null;
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  headers: Record<string, string>
) {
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
    return jsonResponse({ error: 'Server authentication service is not configured.' }, 500, headers);
  }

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
  const { data: callerAuth, error: callerAuthErr } =
    await userAuthClient.auth.getUser(bearerToken);

  if (callerAuthErr || !callerAuth.user) {
    return jsonResponse({ error: 'Invalid or expired staff session.' }, 401, headers);
  }

  const actorId = callerAuth.user.id;

  let payload: LifecyclePayload;
  try {
    payload = (await req.json()) as LifecyclePayload;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request payload.' }, 400, headers);
  }

  const action = payload.action;
  const targetUserId = (payload.targetUserId ?? '').trim();
  const reason = (payload.reason ?? '').trim() || null;

  if (
    !action ||
    ![
      'resend_invitation',
      'initiate_password_reset',
      'suspend_employee',
      'reactivate_employee',
    ].includes(action)
  ) {
    return jsonResponse({ error: 'Unsupported account lifecycle action.' }, 400, headers);
  }

  if (!/^[0-9a-f-]{36}$/i.test(targetUserId)) {
    return jsonResponse({ error: 'Valid target employee ID is required.' }, 400, headers);
  }

  if (targetUserId === actorId) {
    return jsonResponse(
      { error: 'Employees cannot perform lifecycle actions on their own account.' },
      403,
      headers
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Load actor and target profiles + roles
  const [{ data: actorProfile }, { data: targetProfile }] = await Promise.all([
    adminClient
      .from('profiles')
      .select('id, status, role_id, division_id, depot_id, roles(code, scope_level)')
      .eq('id', actorId)
      .maybeSingle(),
    adminClient
      .from('profiles')
      .select(
        'id, full_name, employee_code, status, role_id, division_id, depot_id, activated_at, account_request_id, roles(code, scope_level)'
      )
      .eq('id', targetUserId)
      .maybeSingle(),
  ]);

  if (!actorProfile || actorProfile.status !== 'active') {
    return jsonResponse(
      { error: 'Only active staff officers may manage subordinate accounts.' },
      403,
      headers
    );
  }

  if (!targetProfile) {
    return jsonResponse({ error: 'Target employee profile not found.' }, 404, headers);
  }

  const actorRoleRow = Array.isArray(actorProfile.roles)
    ? actorProfile.roles[0]
    : actorProfile.roles;
  const targetRoleRow = Array.isArray(targetProfile.roles)
    ? targetProfile.roles[0]
    : targetProfile.roles;

  const actorRoleCode = (actorRoleRow as { code?: string } | null)?.code ?? '';
  const targetRoleCode = (targetRoleRow as { code?: string } | null)?.code ?? '';

  // Enforce hierarchical authority and organizational boundary
  const actorRank = ROLE_RANK[actorRoleCode] ?? 99;
  const targetRank = ROLE_RANK[targetRoleCode] ?? 99;

  let inScope = false;
  if (actorRoleCode === 'corporation') {
    inScope = true;
  } else if (actorRoleCode === 'division') {
    inScope =
      actorRank < targetRank &&
      Boolean(actorProfile.division_id) &&
      targetProfile.division_id === actorProfile.division_id;
  } else if (actorRoleCode === 'depot_operations' || actorRoleCode === 'depot_manager') {
    inScope =
      actorRank < targetRank &&
      Boolean(actorProfile.depot_id) &&
      targetProfile.depot_id === actorProfile.depot_id &&
      targetProfile.division_id === actorProfile.division_id;
  }

  if (!inScope) {
    return jsonResponse(
      {
        error:
          'You do not have hierarchical authority or organizational scope to manage this employee account.',
      },
      403,
      headers
    );
  }

  const appOrigin = resolveAppOrigin(req);

  if (action === 'suspend_employee') {
    if (targetProfile.status === 'suspended') {
      return jsonResponse({ message: 'Account is already suspended.', status: 'suspended' }, 200, headers);
    }

    const { error: updateErr } = await adminClient
      .from('profiles')
      .update({ status: 'suspended' })
      .eq('id', targetUserId);

    if (updateErr) {
      return jsonResponse({ error: updateErr.message }, 500, headers);
    }

    // Revoke existing sessions and ban token refresh at Supabase Auth layer
    await adminClient.auth.admin.updateUserById(targetUserId, {
      ban_duration: '876000h',
    });
    await adminClient.auth.admin.signOut(targetUserId, 'global').catch(() => undefined);

    await adminClient.from('audit_logs').insert({
      user_id: actorId,
      division_id: targetProfile.division_id,
      depot_id: targetProfile.depot_id,
      action: 'employee_suspended',
      entity_type: 'profile',
      entity_id: targetUserId,
      metadata: {
        employee_code: targetProfile.employee_code,
        reason,
        sessions_revoked: true,
      },
    });

    return jsonResponse(
      {
        status: 'suspended',
        message: `Suspended ${targetProfile.full_name} (${targetProfile.employee_code}) and revoked active sessions.`,
      },
      200,
      headers
    );
  }

  if (action === 'reactivate_employee') {
    if (targetProfile.status === 'invited' || !targetProfile.activated_at) {
      return jsonResponse(
        {
          error:
            'Invited accounts cannot be manually activated by supervisors. The employee must complete password setup via their invitation link.',
        },
        409,
        headers
      );
    }

    await adminClient.auth.admin.updateUserById(targetUserId, {
      ban_duration: 'none',
    });

    const { error: updateErr } = await adminClient
      .from('profiles')
      .update({ status: 'active' })
      .eq('id', targetUserId);

    if (updateErr) {
      return jsonResponse({ error: updateErr.message }, 500, headers);
    }

    await adminClient.from('audit_logs').insert({
      user_id: actorId,
      division_id: targetProfile.division_id,
      depot_id: targetProfile.depot_id,
      action: 'employee_reactivated',
      entity_type: 'profile',
      entity_id: targetUserId,
      metadata: {
        employee_code: targetProfile.employee_code,
        reason,
      },
    });

    return jsonResponse(
      {
        status: 'active',
        message: `Reactivated ${targetProfile.full_name} (${targetProfile.employee_code}).`,
      },
      200,
      headers
    );
  }

  // Lookup target Auth email strictly server-side for email-based invitation/reset
  const { data: targetAuthData, error: targetAuthErr } =
    await adminClient.auth.admin.getUserById(targetUserId);

  if (targetAuthErr || !targetAuthData.user?.email) {
    return jsonResponse(
      { error: 'Unable to locate authenticated email for this employee.' },
      404,
      headers
    );
  }

  const targetEmail = targetAuthData.user.email;

  if (action === 'resend_invitation') {
    if (targetProfile.status !== 'invited') {
      return jsonResponse(
        { error: 'Invitations can only be resent to accounts currently in invited status.' },
        409,
        headers
      );
    }

    const redirectTo = appOrigin ? `${appOrigin}/staff/activate-account` : undefined;
    const { error: resendErr } = await adminClient.auth.admin.inviteUserByEmail(targetEmail, {
      redirectTo,
      data: {
        full_name: targetProfile.full_name,
        employee_code: targetProfile.employee_code,
      },
    });

    if (resendErr) {
      // If auth user already confirmed email, send a password setup recovery link to activate-account
      const { error: fallbackErr } = await userAuthClient.auth.resetPasswordForEmail(
        targetEmail,
        { redirectTo }
      );
      if (fallbackErr) {
        return jsonResponse(
          { error: `Unable to resend invitation: ${fallbackErr.message}` },
          502,
          headers
        );
      }
    }

    await adminClient.from('audit_logs').insert({
      user_id: actorId,
      division_id: targetProfile.division_id,
      depot_id: targetProfile.depot_id,
      action: 'invitation_sent',
      entity_type: 'profile',
      entity_id: targetUserId,
      metadata: {
        employee_code: targetProfile.employee_code,
        resent: true,
      },
    });

    return jsonResponse(
      {
        message: `Resent account setup invitation to ${targetProfile.full_name} (${targetProfile.employee_code}).`,
      },
      200,
      headers
    );
  }

  // initiate_password_reset
  if (targetProfile.status !== 'active') {
    return jsonResponse(
      { error: 'Password resets can only be initiated for active staff accounts.' },
      409,
      headers
    );
  }

  const resetRedirect = appOrigin ? `${appOrigin}/staff/reset-password` : undefined;
  const { error: resetErr } = await userAuthClient.auth.resetPasswordForEmail(targetEmail, {
    redirectTo: resetRedirect,
  });

  if (resetErr) {
    return jsonResponse(
      { error: `Unable to initiate password reset: ${resetErr.message}` },
      502,
      headers
    );
  }

  await adminClient.from('audit_logs').insert({
    user_id: actorId,
    division_id: targetProfile.division_id,
    depot_id: targetProfile.depot_id,
    action: 'employee_updated',
    entity_type: 'profile',
    entity_id: targetUserId,
    metadata: {
      employee_code: targetProfile.employee_code,
      operation: 'supervisor_initiated_password_reset',
    },
  });

  return jsonResponse(
    {
      message: `Password reset link sent to ${targetProfile.full_name} (${targetProfile.employee_code}).`,
    },
    200,
    headers
  );
});
