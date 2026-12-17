// =============================================================================
// WHERE IS MY LAL PARI — ORGANIZATIONAL MANAGEMENT EDGE FUNCTION
// Supabase Edge Function: org-management
//
// Provides privileged Supabase Edge Function parity for sensitive Phase 1
// administrative operations (completing organization setup, assigning/replacing
// authorized officers, and validating approval hierarchy rules) alongside the
// Express `/api/org/*` server routes.
//
// Security guarantees:
//   - Requires a valid Supabase Auth Bearer JWT verified server-side.
//   - Always loads caller role, status, division_id, and depot_id from DB.
//   - Never exposes SUPABASE_SERVICE_ROLE_KEY.
//   - Enforces Corporation / Division hierarchical boundaries strictly.
// =============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type OrgEdgeAction =
  | 'complete_setup'
  | 'assign_officer'
  | 'validate_approval_routing';

interface OrgEdgePayload {
  action?: OrgEdgeAction;
  positionId?: string;
  profileId?: string;
  reportsToProfileId?: string | null;
  replaceExistingActive?: boolean;
  notes?: string | null;
  targetRoleId?: string;
  divisionId?: string | null;
  depotId?: string | null;
}

const ALLOWED_HEADERS =
  'authorization, x-client-info, apikey, content-type, x-supabase-api-version';

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const configuredOrigin = Deno.env.get('ALLOWED_APP_ORIGIN')?.trim();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    'Access-Control-Allow-Headers': ALLOWED_HEADERS,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
  if (configuredOrigin) {
    headers['Access-Control-Allow-Origin'] = configuredOrigin;
  } else if (origin && /^https?:\/\//i.test(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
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
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse(
      { error: 'Organizational management Edge Function environment is not configured.' },
      500,
      headers
    );
  }

  const authHeader = req.headers.get('authorization') ?? '';
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';

  if (!bearerToken) {
    return jsonResponse({ error: 'Authentication token is required.' }, 401, headers);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${bearerToken}` } },
  });
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: callerAuth, error: callerErr } = await userClient.auth.getUser(bearerToken);
  if (callerErr || !callerAuth.user) {
    return jsonResponse({ error: 'Invalid or expired staff session.' }, 401, headers);
  }

  const { data: callerProfile, error: profErr } = await adminClient
    .from('profiles')
    .select('id, status, role_id, division_id, depot_id, employee_code')
    .eq('id', callerAuth.user.id)
    .maybeSingle();

  if (profErr || !callerProfile || callerProfile.status !== 'active') {
    return jsonResponse(
      { error: 'Only active authenticated MSRTC staff officers may call this endpoint.' },
      403,
      headers
    );
  }

  const { data: callerRole } = await adminClient
    .from('roles')
    .select('code')
    .eq('id', callerProfile.role_id)
    .maybeSingle();

  const roleCode = callerRole?.code ?? '';

  let payload: OrgEdgePayload;
  try {
    payload = (await req.json()) as OrgEdgePayload;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request payload.' }, 400, headers);
  }

  if (payload.action === 'complete_setup') {
    if (roleCode !== 'corporation') {
      return jsonResponse(
        { error: 'Only an active Corporation Administrator can complete organizational setup.' },
        403,
        headers
      );
    }

    const { data, error } = await userClient.rpc('complete_organization_setup');
    if (error) {
      return jsonResponse({ error: error.message }, 400, headers);
    }
    return jsonResponse({ ok: true, settings: data }, 200, headers);
  }

  if (payload.action === 'validate_approval_routing') {
    if (!['corporation', 'division', 'depot_manager'].includes(roleCode)) {
      return jsonResponse({ error: 'Not authorized to inspect approval routing.' }, 403, headers);
    }

    if (!payload.targetRoleId) {
      return jsonResponse({ error: 'targetRoleId is required.' }, 400, headers);
    }

    const scopedDivisionId =
      roleCode === 'corporation' ? payload.divisionId ?? null : callerProfile.division_id;
    const scopedDepotId =
      roleCode === 'depot_manager' ? callerProfile.depot_id : payload.depotId ?? null;

    const { data, error } = await adminClient.rpc('resolve_self_registration_routing', {
      p_target_role_id: payload.targetRoleId,
      p_division_id: scopedDivisionId,
      p_depot_id: scopedDepotId,
    });

    if (error) {
      return jsonResponse({ error: error.message }, 500, headers);
    }

    const row = Array.isArray(data) ? data[0] : data;
    return jsonResponse({ routing: row ?? null }, 200, headers);
  }

  if (payload.action === 'assign_officer') {
    if (!['corporation', 'division'].includes(roleCode)) {
      return jsonResponse(
        { error: 'Only Corporation Admin or Division Officers can assign officers.' },
        403,
        headers
      );
    }

    if (!payload.positionId || !payload.profileId) {
      return jsonResponse({ error: 'positionId and profileId are required.' }, 400, headers);
    }

    const { data: pos } = await adminClient
      .from('organizational_positions')
      .select('id, organizational_scope, division_id, depot_id, status')
      .eq('id', payload.positionId)
      .maybeSingle();

    if (!pos || pos.status !== 'active') {
      return jsonResponse({ error: 'Target organizational position is not active.' }, 404, headers);
    }

    if (
      roleCode === 'division' &&
      (pos.organizational_scope !== 'depot' || pos.division_id !== callerProfile.division_id)
    ) {
      return jsonResponse(
        { error: 'Division Officers may only assign depot-level positions inside their own division.' },
        403,
        headers
      );
    }

    if (payload.replaceExistingActive) {
      await adminClient
        .from('officer_assignments')
        .update({
          assignment_status: 'replaced',
          ended_at: new Date().toISOString(),
          ended_by: callerProfile.id,
        })
        .eq('position_id', pos.id)
        .eq('assignment_status', 'active')
        .eq('is_primary', true);
    }

    const { data: created, error: insErr } = await adminClient
      .from('officer_assignments')
      .insert({
        position_id: pos.id,
        profile_id: payload.profileId,
        division_id: pos.division_id,
        depot_id: pos.depot_id,
        reports_to_profile_id: payload.reportsToProfileId ?? null,
        is_primary: true,
        assignment_status: 'active',
        assigned_by: callerProfile.id,
        notes: payload.notes ?? null,
      })
      .select('id')
      .single();

    if (insErr) {
      return jsonResponse({ error: insErr.message }, 400, headers);
    }

    return jsonResponse({ ok: true, assignmentId: created.id }, 201, headers);
  }

  return jsonResponse({ error: 'Unsupported organizational management action.' }, 400, headers);
});
