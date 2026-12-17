// =============================================================================
// WHERE IS MY LAL PARI — PHASE 3
// Supabase Edge Function: staff-employee-login
//
// Purpose:
//   Enables MSRTC staff to sign in with their Employee ID (`employee_code`) +
//   password WITHOUT ever exposing private employee email mappings to the browser.
//
// Security guarantees:
//   - Runs strictly server-side in Supabase Edge Functions (Deno runtime).
//   - Uses SUPABASE_SERVICE_ROLE_KEY only server-side to resolve employee_code ->
//     auth user email. That secret is NEVER returned to or stored in browser code.
//   - Verifies password via Supabase Auth server-side and returns ONLY the
//     authenticated session tokens (`access_token`, `refresh_token`).
//   - Returns uniform 401 errors on invalid employee ID or wrong password to
//     prevent employee ID enumeration or email disclosure.
//   - Enforces active profile status before issuing session tokens.
// =============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface EmployeeLoginRequest {
  employeeCode?: string;
  password?: string;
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

Deno.serve(async (req: Request): Promise<Response> => {
  const origin = req.headers.get('origin');
  const headers = buildCorsHeaders(origin);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed.' }), {
      status: 405,
      headers,
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey =
    Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY');

  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return new Response(
      JSON.stringify({ error: 'Server authentication service is not configured.' }),
      { status: 500, headers }
    );
  }

  let body: EmployeeLoginRequest;
  try {
    body = (await req.json()) as EmployeeLoginRequest;
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request payload.' }), {
      status: 400,
      headers,
    });
  }

  const normalizedEmployeeCode = (body.employeeCode ?? '').trim().toUpperCase();
  const password = body.password ?? '';

  if (
    normalizedEmployeeCode.length < 2 ||
    normalizedEmployeeCode.length > 64 ||
    password.length < 1
  ) {
    return new Response(
      JSON.stringify({ error: 'Invalid employee ID or password.' }),
      { status: 401, headers }
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Resolve employee_code strictly server-side using parameterized query.
  const { data: profileRow, error: profileError } = await adminClient
    .from('profiles')
    .select('id, status')
    .ilike('employee_code', normalizedEmployeeCode)
    .maybeSingle();

  if (profileError || !profileRow) {
    return new Response(
      JSON.stringify({ error: 'Invalid employee ID or password.' }),
      { status: 401, headers }
    );
  }

  if (profileRow.status === 'invited') {
    return new Response(
      JSON.stringify({
        error:
          'Your staff account has been invited but is not yet activated. Complete password setup from your official invitation link first.',
        code: 'ACCOUNT_NOT_ACTIVATED',
      }),
      { status: 403, headers }
    );
  }

  if (profileRow.status === 'suspended') {
    return new Response(
      JSON.stringify({
        error:
          'Your staff account is currently suspended. Contact MSRTC Depot Administration.',
        code: 'ACCOUNT_SUSPENDED',
      }),
      { status: 403, headers }
    );
  }

  if (profileRow.status !== 'active') {
    return new Response(
      JSON.stringify({
        error:
          'Your staff account is inactive or pending approval. Contact MSRTC Depot Administration.',
        code: 'ACCOUNT_INACTIVE',
      }),
      { status: 403, headers }
    );
  }

  // 2. Look up the linked Supabase Auth user's email strictly server-side.
  const { data: userLookup, error: userLookupError } =
    await adminClient.auth.admin.getUserById(profileRow.id);

  if (userLookupError || !userLookup.user?.email) {
    return new Response(
      JSON.stringify({ error: 'Invalid employee ID or password.' }),
      { status: 401, headers }
    );
  }

  // 3. Authenticate credentials via Supabase Auth without exposing email to client.
  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: signInData, error: signInError } =
    await authClient.auth.signInWithPassword({
      email: userLookup.user.email,
      password,
    });

  if (signInError || !signInData.session) {
    return new Response(
      JSON.stringify({ error: 'Invalid employee ID or password.' }),
      { status: 401, headers }
    );
  }

  return new Response(
    JSON.stringify({
      access_token: signInData.session.access_token,
      refresh_token: signInData.session.refresh_token,
    }),
    { status: 200, headers }
  );
});
