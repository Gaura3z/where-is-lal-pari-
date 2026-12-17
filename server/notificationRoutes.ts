// =============================================================================
// WHERE IS MY LAL PARI — PHASE 2 NOTIFICATION & DELIVERY API ROUTES
// Mounted at /api/notifications
//
// Security Guarantees:
//   - All private notification & delivery log endpoints require verified Supabase
//     Bearer JWT + strict user/role/scope enforcement.
//   - Public `registration-submitted` hook verifies an authentic DB registration
//     record (matching UUID + employee_code created within 15 minutes) and is
//     strictly idempotent + rate-limited (cannot be used as an open email relay).
//   - Never exposes SMTP/API secrets or activation tokens to clients.
// =============================================================================

import express, { type Request, type Response } from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  checkCooldownRateLimit,
  createInAppNotifications,
  dispatchBrandedActivationInvite,
  dispatchTransactionalEmail,
  getEmailProviderStatusSummary,
  notifyActiveCorporationAdmins,
  recordEmailDeliveryLog,
} from './notifications/notificationService.ts';
import {
  buildAccountActivatedEmail,
  buildRegistrationSubmittedEmail,
  getSampleTemplatePreviews,
} from './notifications/templates.ts';

interface ServerSupabaseEnv {
  supabaseUrl: string;
  anonKey: string;
  serviceRoleKey: string;
}

interface VerifiedCaller {
  userId: string;
  email: string | null;
  fullName: string;
  employeeCode: string;
  designation: string | null;
  roleCode: string;
  roleName: string;
  divisionId: string | null;
  depotId: string | null;
  status: string;
}

function getEnv(): ServerSupabaseEnv | null {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '').trim();
  const anonKey = (
    process.env.VITE_SUPABASE_ANON_KEY ??
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
    process.env.SUPABASE_ANON_KEY ??
    process.env.SUPABASE_PUBLISHABLE_KEY ??
    ''
  ).trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return null;
  }
  return { supabaseUrl, anonKey, serviceRoleKey };
}

function createServerClients(env: ServerSupabaseEnv) {
  const userAuthClient = createClient(env.supabaseUrl, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const adminClient = createClient(env.supabaseUrl, env.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { userAuthClient, adminClient };
}

export function resolveSafeAppOrigin(req: Request): string {
  const configured = (process.env.APP_BASE_URL ?? process.env.APP_URL ?? '').trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Fall through to verified request host
    }
  }

  const forwardedHost = (req.headers['x-forwarded-host'] ?? req.headers.host ?? '')
    .toString()
    .split(',')[0]
    .trim();
  const forwardedProto = (req.headers['x-forwarded-proto'] ?? req.protocol ?? 'https')
    .toString()
    .split(',')[0]
    .trim()
    .toLowerCase();
  const safeProto = forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : 'https';

  const requestOrigin = forwardedHost ? `${safeProto}://${forwardedHost}` : 'http://localhost:3000';

  const originHeader = (req.headers.origin ?? '').toString().trim();
  if (originHeader) {
    try {
      const parsedOrigin = new URL(originHeader);
      const parsedReq = new URL(requestOrigin);
      if (
        (parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:') &&
        parsedOrigin.host.toLowerCase() === parsedReq.host.toLowerCase()
      ) {
        return parsedOrigin.origin;
      }
    } catch {
      // Ignore malformed Origin header
    }
  }

  return requestOrigin.replace(/\/+$/, '');
}

const resolveAppOrigin = resolveSafeAppOrigin;

function extractBearerToken(req: Request): string {
  const authHeader = (req.headers.authorization ?? '').toString();
  return authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
}

async function authenticateStaffCaller(
  req: Request,
  userAuthClient: SupabaseClient,
  adminClient: SupabaseClient
): Promise<{ caller?: VerifiedCaller; error?: string; status?: number }> {
  const bearerToken = extractBearerToken(req);
  if (!bearerToken) {
    return { error: 'Authentication token is required.', status: 401 };
  }

  const { data: authData, error: authErr } = await userAuthClient.auth.getUser(bearerToken);
  if (authErr || !authData.user) {
    return { error: 'Invalid or expired staff authentication session.', status: 401 };
  }

  const { data: profile, error: profileErr } = await adminClient
    .from('profiles')
    .select('id, full_name, employee_code, designation, status, division_id, depot_id, roles(code, name)')
    .eq('id', authData.user.id)
    .maybeSingle();

  if (profileErr || !profile) {
    return { error: 'No staff profile found for this authenticated account.', status: 403 };
  }

  const roleObj = Array.isArray(profile.roles) ? profile.roles[0] : profile.roles;
  const roleCode = (roleObj as { code?: string } | null)?.code ?? '';
  const roleName = (roleObj as { name?: string } | null)?.name ?? roleCode;

  return {
    caller: {
      userId: profile.id,
      email: authData.user.email ?? null,
      fullName: profile.full_name,
      employeeCode: profile.employee_code,
      designation: profile.designation ?? null,
      roleCode,
      roleName,
      divisionId: profile.division_id ?? null,
      depotId: profile.depot_id ?? null,
      status: profile.status,
    },
  };
}

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /does not exist|could not find the table/i.test(error.message ?? '')
  );
}

export function createNotificationRouter() {
  const router = express.Router();
  router.use(express.json({ limit: '64kb' }));

  // ---------------------------------------------------------------------------
  // GET /api/notifications — Fetch authenticated user's in-app notifications
  // ---------------------------------------------------------------------------
  router.get('/', async (req: Request, res: Response) => {
    const env = getEnv();
    if (!env) {
      res.status(503).json({ error: 'Server notification service is not configured.' });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);
    const auth = await authenticateStaffCaller(req, userAuthClient, adminClient);
    if (!auth.caller) {
      res.status(auth.status ?? 401).json({ error: auth.error });
      return;
    }

    const limitParam = Math.min(Math.max(Number(req.query.limit ?? 40) || 40, 1), 100);

    const { data, error } = await adminClient
      .from('user_notifications')
      .select(
        'id, recipient_user_id, title, message, notification_type, channel, related_record_id, related_entity_type, action_path, metadata, is_read, read_at, created_at'
      )
      .eq('recipient_user_id', auth.caller.userId)
      .order('created_at', { ascending: false })
      .limit(limitParam);

    if (error) {
      if (isMissingTableError(error)) {
        res.json({
          notifications: [],
          unreadCount: 0,
          migrationPending: true,
          providerStatus:
            auth.caller.roleCode === 'corporation' ? getEmailProviderStatusSummary() : null,
        });
        return;
      }
      res.status(500).json({ error: 'Unable to load notifications.' });
      return;
    }

    const rows = data ?? [];
    const unreadCount = rows.filter((row) => !row.is_read).length;

    res.json({
      notifications: rows,
      unreadCount,
      migrationPending: false,
      providerStatus:
        auth.caller.roleCode === 'corporation' ? getEmailProviderStatusSummary() : null,
    });
  });

  // ---------------------------------------------------------------------------
  // PATCH /api/notifications/:id/read — Mark single notification read (own only)
  // ---------------------------------------------------------------------------
  router.patch('/:id/read', async (req: Request, res: Response) => {
    const env = getEnv();
    if (!env) {
      res.status(503).json({ error: 'Server notification service is not configured.' });
      return;
    }

    const notificationId = String(req.params.id ?? '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(notificationId)) {
      res.status(400).json({ error: 'Valid notification ID is required.' });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);
    const auth = await authenticateStaffCaller(req, userAuthClient, adminClient);
    if (!auth.caller) {
      res.status(auth.status ?? 401).json({ error: auth.error });
      return;
    }

    const now = new Date().toISOString();
    const { data, error } = await adminClient
      .from('user_notifications')
      .update({ is_read: true, read_at: now })
      .eq('id', notificationId)
      .eq('recipient_user_id', auth.caller.userId)
      .select('id, is_read, read_at')
      .maybeSingle();

    if (error) {
      res.status(500).json({ error: 'Unable to update notification status.' });
      return;
    }

    if (!data) {
      res.status(404).json({ error: 'Notification not found for your account.' });
      return;
    }

    res.json({ notification: data });
  });

  // ---------------------------------------------------------------------------
  // POST /api/notifications/mark-all-read — Mark all caller notifications read
  // ---------------------------------------------------------------------------
  router.post('/mark-all-read', async (req: Request, res: Response) => {
    const env = getEnv();
    if (!env) {
      res.status(503).json({ error: 'Server notification service is not configured.' });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);
    const auth = await authenticateStaffCaller(req, userAuthClient, adminClient);
    if (!auth.caller) {
      res.status(auth.status ?? 401).json({ error: auth.error });
      return;
    }

    const now = new Date().toISOString();
    const { error } = await adminClient
      .from('user_notifications')
      .update({ is_read: true, read_at: now })
      .eq('recipient_user_id', auth.caller.userId)
      .eq('is_read', false);

    if (error && !isMissingTableError(error)) {
      res.status(500).json({ error: 'Unable to mark notifications as read.' });
      return;
    }

    res.json({ success: true });
  });

  // ---------------------------------------------------------------------------
  // GET /api/notifications/delivery-logs — System & scoped email delivery logs
  // ---------------------------------------------------------------------------
  router.get('/delivery-logs', async (req: Request, res: Response) => {
    const env = getEnv();
    if (!env) {
      res.status(503).json({ error: 'Server notification service is not configured.' });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);
    const auth = await authenticateStaffCaller(req, userAuthClient, adminClient);
    if (!auth.caller || auth.caller.status !== 'active') {
      res.status(auth.status ?? 403).json({
        error: auth.error ?? 'Active staff profile is required to view notification logs.',
      });
      return;
    }

    const providerStatus = getEmailProviderStatusSummary();
    const limitParam = Math.min(Math.max(Number(req.query.limit ?? 100) || 100, 1), 200);
    const isCorpAdmin = auth.caller.roleCode === 'corporation';

    const selectCols =
      'id, recipient_email, recipient_user_id, notification_type, channel, provider_name, related_registration_id, delivery_status, provider_message_id, error_message, attempt_number, triggered_by, metadata, created_at, sent_at';

    let logs: Array<Record<string, unknown>> = [];
    let queryError: { code?: string; message?: string } | null = null;

    if (isCorpAdmin) {
      const { data, error } = await adminClient
        .from('email_delivery_logs')
        .select(selectCols)
        .order('created_at', { ascending: false })
        .limit(limitParam);
      logs = (data ?? []) as Array<Record<string, unknown>>;
      queryError = error;
    } else {
      const [assignedReqs, approvedReqs, createdReqs] = await Promise.all([
        adminClient
          .from('employee_account_requests')
          .select('id')
          .eq('assigned_approver_id', auth.caller.userId),
        adminClient
          .from('employee_account_requests')
          .select('id')
          .eq('approved_by', auth.caller.userId),
        adminClient
          .from('employee_account_requests')
          .select('id')
          .eq('created_by', auth.caller.userId),
      ]);

      const scopedIds = Array.from(
        new Set([
          ...(assignedReqs.data ?? []).map((r) => r.id),
          ...(approvedReqs.data ?? []).map((r) => r.id),
          ...(createdReqs.data ?? []).map((r) => r.id),
        ])
      ).filter((id) => /^[0-9a-f-]{36}$/i.test(String(id)));

      const [byRecipient, byTrigger, byReg] = await Promise.all([
        adminClient
          .from('email_delivery_logs')
          .select(selectCols)
          .eq('recipient_user_id', auth.caller.userId)
          .order('created_at', { ascending: false })
          .limit(limitParam),
        adminClient
          .from('email_delivery_logs')
          .select(selectCols)
          .eq('triggered_by', auth.caller.userId)
          .order('created_at', { ascending: false })
          .limit(limitParam),
        scopedIds.length > 0
          ? adminClient
              .from('email_delivery_logs')
              .select(selectCols)
              .in('related_registration_id', scopedIds)
              .order('created_at', { ascending: false })
              .limit(limitParam)
          : Promise.resolve({ data: [], error: null }),
      ]);

      queryError = byRecipient.error ?? byTrigger.error ?? byReg.error ?? null;
      const mergedMap = new Map<string, Record<string, unknown>>();
      for (const row of [
        ...(byRecipient.data ?? []),
        ...(byTrigger.data ?? []),
        ...(byReg.data ?? []),
      ] as Array<Record<string, unknown>>) {
        mergedMap.set(String(row.id), row);
      }
      logs = Array.from(mergedMap.values())
        .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))
        .slice(0, limitParam);
    }

    if (queryError) {
      if (isMissingTableError(queryError)) {
        res.json({
          logs: [],
          summary: { total: 0, sent: 0, failed: 0, providerNotConfigured: 0 },
          providerStatus,
          migrationPending: true,
        });
        return;
      }
      res.status(500).json({ error: 'Unable to load email delivery logs.' });
      return;
    }

    const summary = {
      total: logs.length,
      sent: logs.filter((l) => l.delivery_status === 'sent' || l.delivery_status === 'delivered')
        .length,
      failed: logs.filter((l) => l.delivery_status === 'failed').length,
      providerNotConfigured: logs.filter((l) => l.delivery_status === 'provider_not_configured')
        .length,
    };

    res.json({
      logs,
      summary,
      providerStatus,
      migrationPending: false,
    });
  });

  // ---------------------------------------------------------------------------
  // GET /api/notifications/templates-preview — Corporation Admin template review
  // ---------------------------------------------------------------------------
  router.get('/templates-preview', async (req: Request, res: Response) => {
    const env = getEnv();
    if (!env) {
      res.status(503).json({ error: 'Server notification service is not configured.' });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);
    const auth = await authenticateStaffCaller(req, userAuthClient, adminClient);
    if (!auth.caller || auth.caller.status !== 'active' || auth.caller.roleCode !== 'corporation') {
      res.status(auth.status ?? 403).json({
        error: 'Only active Corporation Administrators may preview official email templates.',
      });
      return;
    }

    const appOrigin = resolveAppOrigin(req);
    res.json({
      templates: getSampleTemplatePreviews(appOrigin),
      providerStatus: getEmailProviderStatusSummary(),
    });
  });

  // ---------------------------------------------------------------------------
  // POST /api/notifications/registration-submitted
  // Triggered after a staff registration is created; verifies authentic DB row
  // so it can NEVER be abused as an open email relay.
  // ---------------------------------------------------------------------------
  router.post('/registration-submitted', async (req: Request, res: Response) => {
    const env = getEnv();
    if (!env) {
      res.status(503).json({ error: 'Server notification service is not configured.' });
      return;
    }

    const requestId = String((req.body as { requestId?: string })?.requestId ?? '').trim();
    const employeeCode = String((req.body as { employeeCode?: string })?.employeeCode ?? '').trim();

    if (!/^[0-9a-f-]{36}$/i.test(requestId) || employeeCode.length < 3 || employeeCode.length > 40) {
      res.status(400).json({ error: 'Valid requestId and employeeCode are required.' });
      return;
    }

    const rateCheck = checkCooldownRateLimit(`reg-submitted:${requestId}`, 60_000);
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: `Notification already processed recently. Retry after ${rateCheck.retryAfterSeconds}s.`,
      });
      return;
    }

    const { adminClient } = createServerClients(env);

    // Confirm authentic registration row created within the last 20 minutes
    const { data: reqRow, error: fetchErr } = await adminClient
      .from('employee_account_requests')
      .select(
        'id, employee_name, employee_code, email, phone, designation, department, request_source, created_at, assigned_approver_id, roles(name), divisions(name), depots(name)'
      )
      .eq('id', requestId)
      .ilike('employee_code', employeeCode)
      .maybeSingle();

    if (fetchErr || !reqRow) {
      res.status(404).json({ error: 'Matching registration record not found.' });
      return;
    }

    const createdAtMs = new Date(reqRow.created_at).getTime();
    if (!Number.isFinite(createdAtMs) || Date.now() - createdAtMs > 20 * 60 * 1000) {
      res.status(409).json({
        error: 'Registration confirmation email window has elapsed for this record.',
      });
      return;
    }

    // Idempotency check: skip if already recorded for this registration
    const { data: existingLog } = await adminClient
      .from('email_delivery_logs')
      .select('id, delivery_status')
      .eq('related_registration_id', reqRow.id)
      .eq('notification_type', 'registration_submitted')
      .limit(1)
      .maybeSingle();

    if (existingLog) {
      res.json({
        idempotent: true,
        emailDeliveryStatus: existingLog.delivery_status,
      });
      return;
    }

    const roleName =
      (Array.isArray(reqRow.roles) ? reqRow.roles[0]?.name : (reqRow.roles as { name?: string } | null)?.name) ??
      'MSRTC Staff';
    const divisionName =
      (Array.isArray(reqRow.divisions)
        ? reqRow.divisions[0]?.name
        : (reqRow.divisions as { name?: string } | null)?.name) ?? null;
    const depotName =
      (Array.isArray(reqRow.depots)
        ? reqRow.depots[0]?.name
        : (reqRow.depots as { name?: string } | null)?.name) ?? null;

    let approverLabel: string | null = null;
    if (reqRow.assigned_approver_id) {
      const { data: approverProfile } = await adminClient
        .from('profiles')
        .select('full_name, designation')
        .eq('id', reqRow.assigned_approver_id)
        .maybeSingle();
      if (approverProfile) {
        approverLabel = approverProfile.designation
          ? `${approverProfile.full_name} (${approverProfile.designation})`
          : approverProfile.full_name;
      }
    }

    const appOrigin = resolveAppOrigin(req);
    const template = buildRegistrationSubmittedEmail({
      employeeName: reqRow.employee_name,
      employeeCode: reqRow.employee_code,
      email: reqRow.email,
      phone: reqRow.phone ?? null,
      designation: reqRow.designation ?? roleName,
      roleName,
      department: reqRow.department ?? null,
      divisionName,
      depotName,
      requestSource: reqRow.request_source ?? null,
      submittedAt: reqRow.created_at,
      approverLabel,
      statusPageUrl: `${appOrigin}/staff/registration-status`,
    });

    const delivery = await dispatchTransactionalEmail(adminClient, {
      to: reqRow.email,
      template,
      relatedRegistrationId: reqRow.id,
      metadata: {
        employee_code: reqRow.employee_code,
        division_name: divisionName,
        depot_name: depotName,
      },
    });

    res.json({
      emailDeliveryStatus: delivery.status,
      providerName: delivery.providerName,
      errorMessage: delivery.errorMessage,
    });
  });

  // ---------------------------------------------------------------------------
  // POST /api/notifications/account-activated
  // Triggered by the newly activated employee immediately after activation RPC
  // ---------------------------------------------------------------------------
  router.post('/account-activated', async (req: Request, res: Response) => {
    const env = getEnv();
    if (!env) {
      res.status(503).json({ error: 'Server notification service is not configured.' });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);
    const auth = await authenticateStaffCaller(req, userAuthClient, adminClient);
    if (!auth.caller || auth.caller.status !== 'active') {
      res.status(auth.status ?? 403).json({
        error: auth.error ?? 'Only active staff accounts may record activation confirmation.',
      });
      return;
    }

    if (!auth.caller.email) {
      res.status(400).json({ error: 'Authenticated account has no registered email address.' });
      return;
    }

    // Idempotent check so multiple refreshes never send duplicate activation emails
    const { data: existingLog } = await adminClient
      .from('email_delivery_logs')
      .select('id, delivery_status')
      .eq('recipient_user_id', auth.caller.userId)
      .eq('notification_type', 'account_activated')
      .limit(1)
      .maybeSingle();

    if (existingLog) {
      res.json({
        idempotent: true,
        emailDeliveryStatus: existingLog.delivery_status,
      });
      return;
    }

    const { data: profileExtra } = await adminClient
      .from('profiles')
      .select('account_request_id, divisions(name), depots(name)')
      .eq('id', auth.caller.userId)
      .maybeSingle();

    const rawDiv = profileExtra?.divisions as { name?: string } | Array<{ name?: string }> | null | undefined;
    const rawDep = profileExtra?.depots as { name?: string } | Array<{ name?: string }> | null | undefined;
    const divisionName = (Array.isArray(rawDiv) ? rawDiv[0]?.name : rawDiv?.name) ?? null;
    const depotName = (Array.isArray(rawDep) ? rawDep[0]?.name : rawDep?.name) ?? null;

    const appOrigin = resolveAppOrigin(req);
    const template = buildAccountActivatedEmail({
      employeeName: auth.caller.fullName,
      employeeCode: auth.caller.employeeCode,
      designation: auth.caller.designation ?? auth.caller.roleName,
      roleName: auth.caller.roleName,
      divisionName,
      depotName,
      staffLoginUrl: `${appOrigin}/staff/login`,
    });

    const delivery = await dispatchTransactionalEmail(adminClient, {
      to: auth.caller.email,
      template,
      recipientUserId: auth.caller.userId,
      relatedRegistrationId: profileExtra?.account_request_id ?? null,
      triggeredBy: auth.caller.userId,
      metadata: {
        employee_code: auth.caller.employeeCode,
      },
    });

    res.json({
      emailDeliveryStatus: delivery.status,
      providerName: delivery.providerName,
      errorMessage: delivery.errorMessage,
    });
  });

  // ---------------------------------------------------------------------------
  // POST /api/notifications/resend-invitation
  // Secure Resend Invitation for requests in 'approved' (failed delivery recovery)
  // OR 'invited' (Account Activation Pending). Rate-limited + logged.
  // ---------------------------------------------------------------------------
  router.post('/resend-invitation', async (req: Request, res: Response) => {
    const env = getEnv();
    if (!env) {
      res.status(503).json({ error: 'Server provisioning environment is not configured.' });
      return;
    }

    const requestId = String((req.body as { requestId?: string })?.requestId ?? '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(requestId)) {
      res.status(400).json({ error: 'Valid registration requestId is required.' });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);
    const auth = await authenticateStaffCaller(req, userAuthClient, adminClient);
    if (!auth.caller || auth.caller.status !== 'active') {
      res.status(auth.status ?? 403).json({
        error: auth.error ?? 'Active staff officer session is required.',
      });
      return;
    }

    // Cooldown prevents accidental rapid double-clicks from spamming invitation emails
    const cooldown = checkCooldownRateLimit(`resend-invite:${requestId}`, 45_000);
    if (!cooldown.allowed) {
      res.status(429).json({
        error: `An invitation was already sent moments ago. Please wait ${cooldown.retryAfterSeconds} seconds before resending.`,
        code: 'RESEND_COOLDOWN_ACTIVE',
      });
      return;
    }

    const { data: reqRow, error: reqErr } = await adminClient
      .from('employee_account_requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();

    if (reqErr || !reqRow) {
      res.status(404).json({ error: 'Registration request not found.' });
      return;
    }

    if (reqRow.approval_status === 'activated') {
      res.status(200).json({
        idempotent: true,
        status: 'activated',
        message: `${reqRow.employee_name} (${reqRow.employee_code}) has already activated their account.`,
      });
      return;
    }

    if (reqRow.approval_status !== 'approved' && reqRow.approval_status !== 'invited') {
      res.status(409).json({
        error: `Invitation can only be resent for approved or invited requests (current status: ${reqRow.approval_status}).`,
      });
      return;
    }

    const isCorpAdmin = auth.caller.roleCode === 'corporation';
    const isAuthorizedOfficer =
      isCorpAdmin ||
      reqRow.assigned_approver_id === auth.caller.userId ||
      reqRow.approved_by === auth.caller.userId;

    if (!isAuthorizedOfficer || (reqRow.created_by && reqRow.created_by === auth.caller.userId)) {
      res.status(403).json({
        error:
          'Only the designated approving officer or Corporation Administrator may resend activation invitations for this request.',
      });
      return;
    }

    const appOrigin = resolveAppOrigin(req);
    const redirectTo = `${appOrigin}/staff/activate-account`;
    const now = new Date().toISOString();

    const [roleRes, divRes, depRes] = await Promise.all([
      adminClient.from('roles').select('name').eq('id', reqRow.requested_role_id).maybeSingle(),
      reqRow.division_id
        ? adminClient.from('divisions').select('name').eq('id', reqRow.division_id).maybeSingle()
        : Promise.resolve({ data: null }),
      reqRow.depot_id
        ? adminClient.from('depots').select('name').eq('id', reqRow.depot_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const roleName = (roleRes.data as { name?: string } | null)?.name ?? 'MSRTC Staff';
    const divisionName = (divRes.data as { name?: string } | null)?.name ?? null;
    const depotName = (depRes.data as { name?: string } | null)?.name ?? null;
    const approvedByName = auth.caller.designation
      ? `${auth.caller.fullName} (${auth.caller.designation})`
      : auth.caller.fullName;

    let targetUserId: string | null = reqRow.provisioned_user_id ?? null;
    let usedProviderName = 'supabase_auth';
    let usedProviderMessageId: string | null = null;

    if (reqRow.approval_status === 'approved' && !targetUserId) {
      // Recovery flow: approval was preserved after previous email failure; run full branded invite now
      const inviteResult = await dispatchBrandedActivationInvite(adminClient, {
        mode: 'initial_invite',
        email: reqRow.email,
        redirectTo,
        employeeName: reqRow.employee_name,
        employeeCode: reqRow.employee_code,
        phone: reqRow.phone ?? null,
        designation: reqRow.designation ?? roleName,
        roleName,
        department: reqRow.department ?? null,
        divisionName,
        depotName,
        approvedByName,
        approvedAt: reqRow.approved_at ?? now,
        relatedRegistrationId: reqRow.id,
        triggeredBy: auth.caller.userId,
        notificationType: 'invitation_resent',
        userAuthClient,
      });

      if (!inviteResult.ok || !inviteResult.userId) {
        if (inviteResult.userId) {
          await adminClient.auth.admin.deleteUser(inviteResult.userId).catch(() => undefined);
        }
        const errMsg = inviteResult.errorMessage ?? 'Activation invitation dispatch failed.';
        await recordEmailDeliveryLog(adminClient, {
          recipientEmail: reqRow.email,
          notificationType: 'invitation_resent',
          providerName: inviteResult.providerName,
          relatedRegistrationId: reqRow.id,
          deliveryStatus: 'failed',
          errorMessage: errMsg,
          triggeredBy: auth.caller.userId,
          metadata: { employee_code: reqRow.employee_code, recovery_from: 'approved' },
        });

        await notifyActiveCorporationAdmins(adminClient, {
          title: 'Activation Email Retry Failed',
          message: `Retry invitation to ${reqRow.employee_name} (${reqRow.employee_code}) failed (${inviteResult.providerName}): ${errMsg}`,
          notificationType: 'email_delivery_failed',
          relatedRecordId: reqRow.id,
          relatedEntityType: 'account_request',
          actionPath: '/staff/corporation',
          metadata: { employee_code: reqRow.employee_code },
        });

        res.status(502).json({
          status: 'approved',
          emailDeliveryStatus: 'failed',
          canResend: true,
          error: `Resend failed (${inviteResult.providerName}): ${errMsg}. Approval remains preserved.`,
        });
        return;
      }

      targetUserId = inviteResult.userId;
      usedProviderName = inviteResult.providerName;
      usedProviderMessageId = inviteResult.providerMessageId;

      // Ensure invited profile exists (idempotent check)
      const { data: existingProfile } = await adminClient
        .from('profiles')
        .select('id')
        .eq('id', targetUserId)
        .maybeSingle();

      if (!existingProfile) {
        const { error: profileErr } = await adminClient.from('profiles').insert({
          id: targetUserId,
          full_name: reqRow.employee_name,
          employee_code: reqRow.employee_code,
          phone: reqRow.phone,
          designation: reqRow.designation,
          role_id: reqRow.requested_role_id,
          division_id: reqRow.division_id,
          depot_id: reqRow.depot_id,
          created_by: reqRow.created_by,
          reports_to: reqRow.reports_to,
          approved_by: reqRow.approved_by ?? auth.caller.userId,
          approved_at: reqRow.approved_at ?? now,
          account_request_id: reqRow.id,
          status: 'invited',
        });

        if (profileErr) {
          res.status(500).json({
            error: `Auth user invited, but profile creation failed: ${profileErr.message}`,
          });
          return;
        }
      }

      await adminClient
        .from('employee_account_requests')
        .update({
          approval_status: 'invited',
          provisioned_user_id: targetUserId,
          invited_at: now,
        })
        .eq('id', reqRow.id);
    } else {
      // Request is already 'invited' — resend official MSRTC activation email via Brevo/Resend (or Supabase fallback)
      const resendResult = await dispatchBrandedActivationInvite(adminClient, {
        mode: 'resend_existing',
        email: reqRow.email,
        redirectTo,
        employeeName: reqRow.employee_name,
        employeeCode: reqRow.employee_code,
        phone: reqRow.phone ?? null,
        designation: reqRow.designation ?? roleName,
        roleName,
        department: reqRow.department ?? null,
        divisionName,
        depotName,
        approvedByName,
        approvedAt: reqRow.approved_at ?? now,
        existingUserId: targetUserId,
        relatedRegistrationId: reqRow.id,
        triggeredBy: auth.caller.userId,
        notificationType: 'invitation_resent',
        userAuthClient,
      });

      if (!resendResult.ok) {
        const errMsg = resendResult.errorMessage ?? 'Unable to resend activation email.';
        await recordEmailDeliveryLog(adminClient, {
          recipientEmail: reqRow.email,
          recipientUserId: targetUserId,
          notificationType: 'invitation_resent',
          providerName: resendResult.providerName,
          relatedRegistrationId: reqRow.id,
          deliveryStatus: 'failed',
          errorMessage: errMsg,
          triggeredBy: auth.caller.userId,
          metadata: { employee_code: reqRow.employee_code },
        });

        res.status(502).json({
          status: 'invited',
          emailDeliveryStatus: 'failed',
          canResend: true,
          error: `Unable to resend activation email (${resendResult.providerName}): ${errMsg}`,
        });
        return;
      }

      usedProviderName = resendResult.providerName;
      usedProviderMessageId = resendResult.providerMessageId;

      await adminClient
        .from('employee_account_requests')
        .update({ invited_at: now })
        .eq('id', reqRow.id);
    }

    await Promise.all([
      recordEmailDeliveryLog(adminClient, {
        recipientEmail: reqRow.email,
        recipientUserId: targetUserId,
        notificationType: 'invitation_resent',
        providerName: usedProviderName,
        providerMessageId: usedProviderMessageId,
        relatedRegistrationId: reqRow.id,
        deliveryStatus: 'sent',
        triggeredBy: auth.caller.userId,
        sentAt: now,
        metadata: { employee_code: reqRow.employee_code },
      }),
      createInAppNotifications(adminClient, [
        ...(targetUserId
          ? [
              {
                recipientUserId: targetUserId,
                title: 'Activation Invitation Resent',
                message: `A fresh account activation link was sent to ${reqRow.email}. Open it to set your password and activate your account.`,
                notificationType: 'account_activation_pending' as const,
                relatedRecordId: reqRow.id,
                relatedEntityType: 'account_request' as const,
                metadata: { employee_code: reqRow.employee_code },
              },
            ]
          : []),
        {
          recipientUserId: auth.caller.userId,
          title: 'Activation Invitation Resent Successfully',
          message: `A new official MSRTC activation email was dispatched to ${reqRow.employee_name} (${reqRow.employee_code}) at ${reqRow.email}.`,
          notificationType: 'registration_approved',
          relatedRecordId: reqRow.id,
          relatedEntityType: 'account_request',
          actionPath: '/staff/approvals',
          metadata: { employee_code: reqRow.employee_code, provider: usedProviderName },
        },
      ]),
      adminClient.from('audit_logs').insert({
        user_id: auth.caller.userId,
        division_id: reqRow.division_id,
        depot_id: reqRow.depot_id,
        action: 'invitation_resent',
        entity_type: 'account_request',
        entity_id: reqRow.id,
        metadata: {
          employee_code: reqRow.employee_code,
          provisioned_user_id: targetUserId,
          provider: usedProviderName,
        },
      }),
    ]);

    res.json({
      status: 'invited',
      emailDeliveryStatus: 'sent',
      providerName: usedProviderName,
      requestId: reqRow.id,
      provisionedUserId: targetUserId,
      message: `Official MSRTC activation email resent to ${reqRow.employee_name} (${reqRow.employee_code}) at ${reqRow.email}.`,
    });
  });

  return router;
}
