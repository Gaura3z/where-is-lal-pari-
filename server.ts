// =============================================================================
// WHERE IS MY LAL PARI — FULL-STACK EXPRESS + VITE SERVER
//
// Provides secure, server-side Supabase Admin provisioning & staff lifecycle
// APIs so approving officers NEVER need to open the Supabase Dashboard manually:
//   - GET  /api/staff/provisioning-status   (non-sensitive readiness check)
//   - POST /api/staff/approve-and-provision (Option B: automated email invite)
//   - POST /api/staff/account-lifecycle     (resend invite, suspend, reactivate)
//   - POST /api/staff/employee-login        (MSRTC Employee ID + password login)
//
// Security guarantees:
//   - SUPABASE_SERVICE_ROLE_KEY is read ONLY from server-side process.env and
//     never exposed to browser bundles, logs, or API responses.
//   - Every protected route verifies the caller's Supabase JWT via Auth server
//     and re-checks active status, role hierarchy, and org scope in PostgreSQL.
//   - Same-origin API (no wildcard CORS on authenticated endpoints).
//   - Strict redirect URL validation (only validated http/https app origin).
// =============================================================================

import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createServer as createViteServer } from 'vite';
import { createOrgManagementRouter } from './server/orgRoutes.ts';
import { createNotificationRouter } from './server/notificationRoutes.ts';
import { createOfficialDataRouter } from './server/officialDataRoutes.ts';
import { createBookingRouter } from './server/bookingRoutes.ts';
import { createAiRecommendationRouter } from './server/aiRecommendationRoutes.ts';
import { createPilotRouter } from './server/pilotRoutes.ts';
import { createConductorRouter } from './server/conductorRoutes.ts';
import { createDriverRouter } from './server/driverRoutes.ts';
import {
  checkCooldownRateLimit,
  createInAppNotifications,
  dispatchBrandedActivationInvite,
  dispatchTransactionalEmail,
  getEmailProviderStatusSummary,
  recordEmailDeliveryLog,
} from './server/notifications/notificationService.ts';
import { buildRegistrationRejectedEmail } from './server/notifications/templates.ts';
import {
  enforceRateLimit,
  SlidingWindowRateLimiter,
} from './server/security/rateLimiter.ts';
import {
  formatApprovedModulesSummary,
  sanitizeApprovedModules,
} from './src/config/staffModulePermissions.ts';
import { MSRTC_31_DIVISIONS_CATALOG } from './src/data/msrtc31DivisionsAndDepots.ts';

function isMissingColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code ?? '';
  const msg = (err.message ?? '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('approved_modules') ||
    msg.includes('could not find the')
  );
}

const employeeLoginRateLimiter = new SlidingWindowRateLimiter(12, 5 * 60_000);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

interface SupabaseServerEnv {
  supabaseUrl: string;
  anonKey: string;
  serviceRoleKey: string;
}

function normalizeOriginUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function stripSurroundingQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function classifySupabaseKey(key: string): 'sb_secret' | 'sb_publishable' | 'jwt_service_role' | 'jwt_anon' | 'unknown' {
  if (key.startsWith('sb_secret_')) return 'sb_secret';
  if (key.startsWith('sb_publishable_')) return 'sb_publishable';
  if (key.split('.').length === 3) {
    try {
      const payloadJson = Buffer.from(key.split('.')[1], 'base64url').toString('utf8');
      const payload = JSON.parse(payloadJson) as { role?: string };
      if (payload.role === 'service_role') return 'jwt_service_role';
      if (payload.role === 'anon') return 'jwt_anon';
    } catch {
      return 'unknown';
    }
  }
  return 'unknown';
}

function getSupabaseServerEnv(): SupabaseServerEnv | null {
  const supabaseUrl = normalizeOriginUrl(
    process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
  );
  const anonKey = stripSurroundingQuotes(
    process.env.SUPABASE_ANON_KEY ??
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
      process.env.VITE_SUPABASE_ANON_KEY ??
      ''
  );
  const serviceRoleKey = stripSurroundingQuotes(
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
  );

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return null;
  }

  return { supabaseUrl, anonKey, serviceRoleKey };
}

function createServerClients(env: SupabaseServerEnv): {
  userAuthClient: SupabaseClient;
  adminClient: SupabaseClient;
} {
  const userAuthClient = createClient(env.supabaseUrl, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const adminClient = createClient(env.supabaseUrl, env.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { userAuthClient, adminClient };
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization ?? '';
  if (header.toLowerCase().startsWith('bearer ')) {
    return header.slice(7).trim();
  }
  return '';
}

/**
 * Resolves a validated app origin for Supabase email activation links.
 * Never trusts arbitrary client body URLs; allows only configured APP_URL
 * or the verified same-origin request host.
 */
function resolveSafeAppOrigin(req: Request): string | null {
  const configured = normalizeOriginUrl(
    process.env.APP_BASE_URL ?? process.env.APP_URL
  );
  if (configured) {
    return configured;
  }

  const originHeader = normalizeOriginUrl(req.headers.origin);
  const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)
    ?.split(',')[0]
    ?.trim();
  const hostHeader = (forwardedHost || req.headers.host || '').trim();
  const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)
    ?.split(',')[0]
    ?.trim();
  const proto = forwardedProto === 'https' || req.secure ? 'https' : 'http';

  if (hostHeader) {
    const requestOrigin = normalizeOriginUrl(`${proto}://${hostHeader}`);
    if (requestOrigin) {
      if (originHeader && originHeader === requestOrigin) {
        return originHeader;
      }
      return requestOrigin;
    }
  }

  return null;
}

const inFlightProvisionRequests = new Set<string>();

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  // Allow larger validated JSON payloads strictly on the authenticated bulk import endpoint
  app.use('/api/org/import', express.json({ limit: '2mb' }));
  app.use(express.json({ limit: '64kb' }));

  // Prevent caching of sensitive API responses
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Mount Phase 1 Organizational Management API (/api/org/*)
  app.use(
    '/api/org',
    createOrgManagementRouter({
      getClients: () => {
        const env = getSupabaseServerEnv();
        return env ? createServerClients(env) : null;
      },
      extractBearerToken,
    })
  );

  // Mount Phase 2 Notifications & Email Delivery API (/api/notifications/*)
  app.use('/api/notifications', createNotificationRouter());

  // Mount Phase 9 Official MSRTC Data Source & Sync API (/api/official-data/*)
  app.use(
    '/api/official-data',
    createOfficialDataRouter({
      getClients: () => {
        const env = getSupabaseServerEnv();
        return env ? createServerClients(env) : null;
      },
      extractBearerToken,
    })
  );

  // Mount Phase 10 Online Seat Booking, Locking & Payment Verification API (/api/bookings/*)
  app.use(
    '/api/bookings',
    createBookingRouter({
      getClients: () => {
        const env = getSupabaseServerEnv();
        return env ? createServerClients(env) : null;
      },
      extractBearerToken,
    })
  );

  // Mount Phase 12 AI-Powered Smart Bus Recommendation & Travel Assistant API (/api/ai/*)
  app.use(
    '/api/ai',
    createAiRecommendationRouter({
      getClients: () => {
        const env = getSupabaseServerEnv();
        return env ? createServerClients(env) : null;
      },
      extractBearerToken,
    })
  );

  // Mount Conductor Dashboard API (/api/conductor/*)
  app.use(
    '/api/conductor',
    createConductorRouter({
      getClients: () => {
        const env = getSupabaseServerEnv();
        return env ? createServerClients(env) : null;
      },
      extractBearerToken,
    })
  );

  // Mount Driver Dashboard API (/api/driver/*)
  app.use(
    '/api/driver',
    createDriverRouter({
      getClients: () => {
        const env = getSupabaseServerEnv();
        return env ? createServerClients(env) : null;
      },
      extractBearerToken,
    })
  );

  // Mount Phase 14 Vaijapur Depot Pilot Deployment & Testing API (/api/pilot/*)
  app.use(
    '/api/pilot',
    createPilotRouter({
      getClients: () => {
        const env = getSupabaseServerEnv();
        return env ? createServerClients(env) : null;
      },
      extractBearerToken,
    })
  );

  // ---------------------------------------------------------------------------
  // 1. Non-sensitive Provisioning Readiness Check
  // ---------------------------------------------------------------------------
  app.get('/api/staff/provisioning-status', async (_req: Request, res: Response) => {
    const env = getSupabaseServerEnv();
    if (!env) {
      res.status(200).json({
        configured: false,
        mode: 'missing_service_role_key',
      });
      return;
    }

    const keyType = classifySupabaseKey(env.serviceRoleKey);
    const sameAsAnonKey =
      env.serviceRoleKey === env.anonKey ||
      keyType === 'sb_publishable' ||
      keyType === 'jwt_anon';
    const { adminClient } = createServerClients(env);
    const { error: adminAuthErr } = await adminClient.auth.admin.listUsers({
      page: 1,
      perPage: 1,
    });
    const { error: reqCountErr } = await adminClient
      .from('employee_account_requests')
      .select('id')
      .limit(1);

    const adminVerified = !adminAuthErr && !reqCountErr && !sameAsAnonKey;
    const missingServiceRoleGrant =
      reqCountErr?.code === '42501' ||
      /permission denied/i.test(reqCountErr?.message ?? '');

    const emailSummary = getEmailProviderStatusSummary();
    res.status(200).json({
      configured: adminVerified,
      mode: adminVerified
        ? 'automated_email_invite'
        : missingServiceRoleGrant
          ? 'missing_service_role_db_grants'
          : 'invalid_service_role_key',
      emailProvider: emailSummary.activeProvider,
      transactionalEmailConfigured: emailSummary.transactionalEmailConfigured,
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Option B: Automated Approval & Email Activation Invite Provisioning
  //    POST /api/staff/approve-and-provision
  // ---------------------------------------------------------------------------
  app.post('/api/staff/approve-and-provision', async (req: Request, res: Response) => {
    try {
    const env = getSupabaseServerEnv();
    if (!env) {
      res.status(503).json({
        code: 'SERVER_PROVISIONING_NOT_CONFIGURED',
        error:
          'Automated account provisioning requires SUPABASE_SERVICE_ROLE_KEY to be set in server environment secrets.',
      });
      return;
    }

    const keyType = classifySupabaseKey(env.serviceRoleKey);
    if (
      env.serviceRoleKey === env.anonKey ||
      keyType === 'sb_publishable' ||
      keyType === 'jwt_anon'
    ) {
      res.status(500).json({
        code: 'INVALID_SERVICE_ROLE_KEY',
        error:
          'SUPABASE_SERVICE_ROLE_KEY is currently set to a public/anon key instead of the Supabase Secret / service_role key. Replace it in Settings -> Secrets using the secret key from Supabase Dashboard -> Project Settings -> API Keys.',
      });
      return;
    }

    const bearerToken = extractBearerToken(req);
    if (!bearerToken) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        error: 'Staff authentication token is required.',
      });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);
    const { data: callerData, error: callerErr } =
      await userAuthClient.auth.getUser(bearerToken);

    if (callerErr || !callerData.user) {
      res.status(401).json({
        code: 'INVALID_SESSION',
        error: 'Invalid or expired staff authentication session. Please sign in again.',
      });
      return;
    }

    const approverId = callerData.user.id;
    const approverEmail = (callerData.user.email ?? '').trim().toLowerCase();

    const body = (req.body ?? {}) as {
      requestId?: unknown;
      approvalNote?: unknown;
      initialPassword?: unknown;
      approvedModules?: unknown;
    };
    const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
    const approvalNote =
      typeof body.approvalNote === 'string' && body.approvalNote.trim().length > 0
        ? body.approvalNote.trim().slice(0, 500)
        : null;
    const initialPassword =
      typeof body.initialPassword === 'string' ? body.initialPassword : '';

    if (!UUID_REGEX.test(requestId)) {
      res.status(400).json({
        code: 'INVALID_REQUEST_ID',
        error: 'A valid employee registration request ID is required.',
      });
      return;
    }

    if (initialPassword.length < 8 || initialPassword.length > 128) {
      res.status(400).json({
        code: 'INVALID_INITIAL_PASSWORD',
        error: 'Please enter a staff login password (minimum 8 characters) before approving.',
      });
      return;
    }

    if (inFlightProvisionRequests.has(requestId)) {
      res.status(409).json({
        code: 'CONCURRENT_APPROVAL_CONFLICT',
        error: 'This registration request is already being processed. Please wait a moment.',
      });
      return;
    }

    inFlightProvisionRequests.add(requestId);
    try {

    // Load target employee registration request
    const { data: reqRow, error: reqFetchErr } = await adminClient
      .from('employee_account_requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();

    if (reqFetchErr) {
      res.status(500).json({
        code: 'ADMIN_DB_READ_FAILED',
        error: `Server could not read registration request (${reqFetchErr.message}). Verify SUPABASE_SERVICE_ROLE_KEY belongs to this Supabase project.`,
      });
      return;
    }

    if (!reqRow) {
      // Check if adminClient actually has service_role privilege (an invalid/anon key returns 0 rows under RLS!)
      const { error: adminVerifyErr } = await adminClient.auth.admin.listUsers({
        page: 1,
        perPage: 1,
      });
      if (adminVerifyErr) {
        res.status(500).json({
          code: 'INVALID_SERVICE_ROLE_KEY',
          error: `SUPABASE_SERVICE_ROLE_KEY failed admin verification (${adminVerifyErr.message}). Update SUPABASE_SERVICE_ROLE_KEY in Settings -> Secrets with your project's Secret / service_role key.`,
        });
        return;
      }

      res.status(404).json({
        code: 'REQUEST_NOT_FOUND',
        error: 'Employee registration request not found. Refresh the list and try again.',
      });
      return;
    }

    if (reqRow.approval_status === 'rejected') {
      res.status(409).json({
        code: 'REQUEST_REJECTED',
        error: 'A rejected registration request cannot be approved or provisioned.',
      });
      return;
    }

    if (reqRow.approval_status === 'invited' || reqRow.approval_status === 'activated') {
      res.status(200).json({
        idempotent: true,
        status: reqRow.approval_status,
        requestId: reqRow.id,
        provisionedUserId: reqRow.provisioned_user_id ?? null,
        emailDeliveryStatus: 'skipped_duplicate',
        message:
          reqRow.approval_status === 'activated'
            ? `${reqRow.employee_name} (${reqRow.employee_code}) is already activated. No duplicate account or invitation was created.`
            : `${reqRow.employee_name} (${reqRow.employee_code}) is already approved with Account Activation Pending. Use Resend Invitation if a new email link is needed.`,
      });
      return;
    }

    if (reqRow.approval_status !== 'pending_approval' && reqRow.approval_status !== 'approved') {
      res.status(409).json({
        code: 'INVALID_REQUEST_STATE',
        error: `Registration request cannot be provisioned from status "${reqRow.approval_status}".`,
      });
      return;
    }

    // Enforce strict anti-self-approval and designated approver match
    if (
      (reqRow.created_by && reqRow.created_by === approverId) ||
      (approverEmail && approverEmail === String(reqRow.email ?? '').trim().toLowerCase())
    ) {
      res.status(403).json({
        code: 'SELF_APPROVAL_BLOCKED',
        error: 'Self-approval is strictly prohibited by MSRTC governance policy.',
      });
      return;
    }

    if (!reqRow.assigned_approver_id) {
      res.status(409).json({
        code: 'NO_ASSIGNED_APPROVER',
        error:
          'No authorized approver is currently assigned to this request. Re-route it to an active superior officer first.',
      });
      return;
    }

    if (reqRow.assigned_approver_id !== approverId) {
      res.status(403).json({
        code: 'NOT_DESIGNATED_APPROVER',
        error: 'Only the designated superior officer assigned to this request may approve it.',
      });
      return;
    }

    // Revalidate approver authorization, active status, role hierarchy, and org scope server-side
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
      res.status(403).json({
        code: 'APPROVER_UNAUTHORIZED',
        error:
          'Approver authorization check failed. Verify your active status, role permissions, and division/depot scope.',
      });
      return;
    }

    // Verify requested role is not Corporation Admin on self-registration
    const { data: targetRole } = await adminClient
      .from('roles')
      .select('id, code, name')
      .eq('id', reqRow.requested_role_id)
      .maybeSingle();

    if (!targetRole) {
      res.status(400).json({
        code: 'INVALID_ROLE',
        error: 'Requested MSRTC staff role is invalid.',
      });
      return;
    }

    if (reqRow.request_source === 'self_registration' && targetRole.code === 'corporation') {
      res.status(403).json({
        code: 'CORPORATION_ROLE_FORBIDDEN',
        error: 'Corporation Administrator accounts cannot be approved via public self-registration.',
      });
      return;
    }

    // Validate granular approved work options strictly against the target role's allowlist
    const moduleValidation = sanitizeApprovedModules(targetRole.code, body.approvedModules);
    if (!moduleValidation.valid) {
      res.status(400).json({
        code: 'INVALID_APPROVED_MODULES',
        error:
          moduleValidation.error ??
          'Selected work options are invalid for the requested staff role.',
      });
      return;
    }
    const sanitizedApprovedModules = moduleValidation.modules;

    // Check duplicate employee_code in profiles before provisioning
    const { data: existingCodeProfile } = await adminClient
      .from('profiles')
      .select('id')
      .ilike('employee_code', reqRow.employee_code)
      .maybeSingle();

    if (existingCodeProfile) {
      res.status(409).json({
        code: 'DUPLICATE_EMPLOYEE_CODE',
        error: `Employee ID ${reqRow.employee_code} is already assigned to an existing staff profile.`,
      });
      return;
    }

    // Atomic transition pending_approval -> approved (or continue safely if already approved)
    const previousStatus: 'pending_approval' | 'approved' = reqRow.approval_status;
    const approvedAt = reqRow.approved_at ?? new Date().toISOString();

    if (previousStatus === 'pending_approval') {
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
        res.status(409).json({
          code: 'CONCURRENT_APPROVAL_CONFLICT',
          error: 'This request is already being processed or has already been decided.',
        });
        return;
      }
    }

    let createdAuthUserId: string | null = null;

    try {
      // Direct Senior Officer Provisioning (no email sent):
      // Create confirmed Supabase Auth user with the officer-entered password so staff can sign in immediately.
      const { data: createdUserData, error: createUserErr } =
        await adminClient.auth.admin.createUser({
          email: String(reqRow.email ?? '').trim().toLowerCase(),
          password: initialPassword,
          email_confirm: true,
          app_metadata: {
            approved_modules: sanitizedApprovedModules,
          },
          user_metadata: {
            full_name: reqRow.employee_name,
            employee_code: reqRow.employee_code,
          },
        });

      if (createUserErr || !createdUserData?.user) {
        const msg = createUserErr?.message ?? 'Unable to create staff login account.';
        const isDuplicateEmail = /already registered|already exists|duplicate|been registered/i.test(
          msg
        );

        if (previousStatus === 'pending_approval') {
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
        }

        res.status(isDuplicateEmail ? 409 : 500).json({
          status: previousStatus,
          code: isDuplicateEmail ? 'DUPLICATE_EMAIL' : 'AUTH_CREATE_FAILED',
          error: isDuplicateEmail
            ? `Email ${reqRow.email} is already registered. Remove the old account from the Employees list or use a different email.`
            : `Unable to create staff login account: ${msg}`,
        });
        return;
      }

      createdAuthUserId = createdUserData.user.id;
      const activatedAt = new Date().toISOString();

      // Create active staff profile immediately (ready for staff sign-in with Employee ID or Email + Password)
      const safeReportsTo =
        reqRow.reports_to && reqRow.reports_to !== createdAuthUserId
          ? reqRow.reports_to
          : approverId !== createdAuthUserId
            ? approverId
            : null;

      const baseProfilePayload = {
        id: createdAuthUserId,
        full_name: reqRow.employee_name,
        employee_code: reqRow.employee_code,
        phone: reqRow.phone,
        designation: reqRow.designation ?? targetRole.name,
        role_id: reqRow.requested_role_id,
        division_id: reqRow.division_id,
        depot_id: reqRow.depot_id,
        created_by: reqRow.created_by ?? approverId,
        reports_to: safeReportsTo,
        approved_by: approverId,
        approved_at: approvedAt,
        activated_at: activatedAt,
        account_request_id: reqRow.id,
        status: 'active',
      };

      let { error: profileInsertErr } = await adminClient.from('profiles').insert({
        ...baseProfilePayload,
        approved_modules: sanitizedApprovedModules,
      });

      // Graceful compatibility if migration 20261208000100 hasn't been applied yet (app_metadata still enforces permissions)
      if (profileInsertErr && isMissingColumnError(profileInsertErr)) {
        const fallbackRes = await adminClient.from('profiles').insert(baseProfilePayload);
        profileInsertErr = fallbackRes.error;
      }

      if (profileInsertErr) {
        await adminClient.auth.admin.deleteUser(createdAuthUserId);
        if (previousStatus === 'pending_approval') {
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
        }

        res.status(500).json({
          code: 'PROFILE_PROVISION_FAILED',
          error: `Unable to create active staff profile: ${profileInsertErr.message}`,
        });
        return;
      }

      // Transition request -> 'activated' immediately & resolve escalation alerts
      let { error: reqUpdateErr } = await adminClient
        .from('employee_account_requests')
        .update({
          approval_status: 'activated',
          provisioned_user_id: createdAuthUserId,
          activated_at: activatedAt,
          approved_modules: sanitizedApprovedModules,
        })
        .eq('id', requestId);

      if (reqUpdateErr && isMissingColumnError(reqUpdateErr)) {
        const fallbackReqRes = await adminClient
          .from('employee_account_requests')
          .update({
            approval_status: 'activated',
            provisioned_user_id: createdAuthUserId,
            activated_at: activatedAt,
          })
          .eq('id', requestId);
        reqUpdateErr = fallbackReqRes.error;
      }

      if (reqUpdateErr) {
        console.error('Failed to mark account request as activated:', reqUpdateErr.message);
      }

      await adminClient
        .from('staff_governance_notifications')
        .update({
          is_resolved: true,
          resolved_by: approverId,
          resolved_at: activatedAt,
        })
        .eq('account_request_id', requestId)
        .eq('is_resolved', false);

      // Write immutable audit trail (strictly NEVER logging any password)
      await Promise.all([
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
              approved_modules: sanitizedApprovedModules,
              provisioning_mode: 'direct_officer_password',
            },
          },
          {
            user_id: approverId,
            division_id: reqRow.division_id,
            depot_id: reqRow.depot_id,
            action: 'employee_activated_by_officer',
            entity_type: 'profile',
            entity_id: createdAuthUserId,
            metadata: {
              employee_code: reqRow.employee_code,
              role_code: targetRole.code,
              approved_modules: sanitizedApprovedModules,
            },
          },
        ]),
        createInAppNotifications(adminClient, [
          {
            recipientUserId: createdAuthUserId,
            title: 'MSRTC Staff Account Activated',
            message: `Your MSRTC staff account (${reqRow.employee_code}) was approved and activated for ${reqRow.designation ?? targetRole.name} (${formatApprovedModulesSummary(targetRole.code, sanitizedApprovedModules)}).`,
            notificationType: 'account_activated',
            relatedRecordId: reqRow.id,
            relatedEntityType: 'account_request',
            metadata: {
              employee_code: reqRow.employee_code,
              approved_modules: sanitizedApprovedModules,
            },
          },
          {
            recipientUserId: approverId,
            title: 'Staff Account Approved & Activated',
            message: `Approved ${reqRow.employee_name} (${reqRow.employee_code}) with ${formatApprovedModulesSummary(targetRole.code, sanitizedApprovedModules)}. Share the Employee ID and password directly with the staff member.`,
            notificationType: 'registration_approved',
            relatedRecordId: reqRow.id,
            relatedEntityType: 'account_request',
            actionPath: '/staff/approvals',
            metadata: {
              employee_code: reqRow.employee_code,
              approved_modules: sanitizedApprovedModules,
            },
          },
        ]),
      ]);

      res.status(200).json({
        status: 'activated',
        emailDeliveryStatus: 'skipped_manual_password',
        requestId: reqRow.id,
        provisionedUserId: createdAuthUserId,
        approvedModules: sanitizedApprovedModules,
        message: `Approved & activated ${reqRow.employee_name} (${reqRow.employee_code}) with ${formatApprovedModulesSummary(targetRole.code, sanitizedApprovedModules)}. Share their Employee ID (${reqRow.employee_code}) or email (${reqRow.email}) and the password you set so they can sign in immediately.`,
      });
    } catch (err) {
      if (createdAuthUserId) {
        await adminClient.auth.admin.deleteUser(createdAuthUserId).catch(() => undefined);
      }
      if (previousStatus === 'pending_approval') {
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
      }

      res.status(500).json({
        code: 'PROVISION_UNEXPECTED_ERROR',
        error:
          err instanceof Error
            ? `Provisioning failed safely: ${err.message}`
            : 'Unexpected provisioning error.',
      });
    }
    } finally {
      inFlightProvisionRequests.delete(requestId);
    }
    } catch (outerErr) {
      console.error(
        'Unexpected error in /api/staff/approve-and-provision:',
        outerErr instanceof Error ? outerErr.message : 'unknown'
      );
      if (!res.headersSent) {
        res.status(500).json({
          code: 'PROVISION_SERVER_ERROR',
          error:
            outerErr instanceof Error
              ? outerErr.message
              : 'Unexpected server error while sending activation invite.',
        });
      }
    }
  });

  // ---------------------------------------------------------------------------
  // 2B. Reject Employee Account Request + Send Rejection Email Notification
  //     POST /api/staff/reject-request
  // ---------------------------------------------------------------------------
  app.post('/api/staff/reject-request', async (req: Request, res: Response) => {
    const env = getSupabaseServerEnv();
    if (!env) {
      res.status(503).json({
        code: 'SERVER_PROVISIONING_NOT_CONFIGURED',
        error: 'Server environment is not configured for staff request rejection.',
      });
      return;
    }

    const bearerToken = extractBearerToken(req);
    if (!bearerToken) {
      res.status(401).json({ error: 'Authentication token is required.' });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);
    const { data: userData, error: userErr } = await userAuthClient.auth.getUser(bearerToken);
    if (userErr || !userData.user) {
      res.status(401).json({ error: 'Invalid or expired staff authentication session.' });
      return;
    }

    const actorId = userData.user.id;
    const body = (req.body ?? {}) as { requestId?: unknown; rejectionReason?: unknown };
    const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
    const rejectionReason =
      typeof body.rejectionReason === 'string' ? body.rejectionReason.trim().slice(0, 600) : '';

    if (!UUID_REGEX.test(requestId)) {
      res.status(400).json({ error: 'A valid registration request ID is required.' });
      return;
    }

    if (rejectionReason.length < 8) {
      res.status(400).json({
        error: 'Please provide an official rejection reason (at least 8 characters).',
      });
      return;
    }

    const [{ data: actorProfile }, { data: reqRow }] = await Promise.all([
      adminClient
        .from('profiles')
        .select('id, status, roles(code)')
        .eq('id', actorId)
        .maybeSingle(),
      adminClient
        .from('employee_account_requests')
        .select('*, roles(name), divisions(name), depots(name)')
        .eq('id', requestId)
        .maybeSingle(),
    ]);

    if (!actorProfile || actorProfile.status !== 'active') {
      res.status(403).json({ error: 'Only active authorized officers may reject requests.' });
      return;
    }

    if (!reqRow) {
      res.status(404).json({ error: 'Employee registration request not found.' });
      return;
    }

    if (reqRow.approval_status === 'rejected') {
      res.status(200).json({
        idempotent: true,
        status: 'rejected',
        message: 'This registration request has already been rejected.',
      });
      return;
    }

    if (reqRow.approval_status !== 'pending_approval') {
      res.status(409).json({
        error: `Registration request cannot be rejected from status "${reqRow.approval_status}".`,
      });
      return;
    }

    if (reqRow.created_by && reqRow.created_by === actorId) {
      res.status(403).json({ error: 'Officers cannot reject their own submitted requests.' });
      return;
    }

    const actorRoleObj = Array.isArray(actorProfile.roles)
      ? actorProfile.roles[0]
      : actorProfile.roles;
    const isCorpAdmin = (actorRoleObj as { code?: string } | null)?.code === 'corporation';

    if (reqRow.assigned_approver_id !== actorId && !isCorpAdmin) {
      res.status(403).json({
        error: 'Only the designated assigned superior officer may reject this registration request.',
      });
      return;
    }

    const rejectedAt = new Date().toISOString();
    const { data: updatedRow, error: updateErr } = await adminClient
      .from('employee_account_requests')
      .update({
        approval_status: 'rejected',
        rejected_by: actorId,
        rejected_at: rejectedAt,
        rejection_reason: rejectionReason,
      })
      .eq('id', requestId)
      .eq('approval_status', 'pending_approval')
      .select('id')
      .maybeSingle();

    if (updateErr || !updatedRow) {
      res.status(409).json({
        error: 'This request was already processed by another action.',
      });
      return;
    }

    await adminClient
      .from('staff_governance_notifications')
      .update({
        is_resolved: true,
        resolved_by: actorId,
        resolved_at: rejectedAt,
      })
      .eq('account_request_id', requestId)
      .eq('is_resolved', false);

    const roleName =
      (Array.isArray(reqRow.roles)
        ? reqRow.roles[0]?.name
        : (reqRow.roles as { name?: string } | null)?.name) ?? 'MSRTC Staff';
    const divisionName =
      (Array.isArray(reqRow.divisions)
        ? reqRow.divisions[0]?.name
        : (reqRow.divisions as { name?: string } | null)?.name) ?? null;
    const depotName =
      (Array.isArray(reqRow.depots)
        ? reqRow.depots[0]?.name
        : (reqRow.depots as { name?: string } | null)?.name) ?? null;

    const rejectionTemplate = buildRegistrationRejectedEmail({
      employeeName: reqRow.employee_name,
      employeeCode: reqRow.employee_code,
      designation: reqRow.designation ?? roleName,
      roleName,
      rejectionReason,
      divisionName,
      depotName,
    });

    const [delivery] = await Promise.all([
      dispatchTransactionalEmail(adminClient, {
        to: reqRow.email,
        template: rejectionTemplate,
        relatedRegistrationId: reqRow.id,
        triggeredBy: actorId,
        metadata: { employee_code: reqRow.employee_code },
      }),
      adminClient.from('audit_logs').insert({
        user_id: actorId,
        division_id: reqRow.division_id,
        depot_id: reqRow.depot_id,
        action: 'account_request_rejected',
        entity_type: 'account_request',
        entity_id: reqRow.id,
        metadata: {
          employee_code: reqRow.employee_code,
          rejection_reason: rejectionReason,
        },
      }),
      createInAppNotifications(adminClient, [
        ...(reqRow.created_by && reqRow.created_by !== actorId
          ? [
              {
                recipientUserId: reqRow.created_by,
                title: 'Onboarding Request Rejected',
                message: `The onboarding request for ${reqRow.employee_name} (${reqRow.employee_code}) was rejected. Reason: ${rejectionReason}`,
                notificationType: 'registration_rejected' as const,
                relatedRecordId: reqRow.id,
                relatedEntityType: 'account_request' as const,
                actionPath: '/staff/approvals',
                metadata: { employee_code: reqRow.employee_code },
              },
            ]
          : []),
        {
          recipientUserId: actorId,
          title: 'Registration Request Rejected',
          message: `Recorded rejection for ${reqRow.employee_name} (${reqRow.employee_code}). Email notification status: tracked in delivery logs.`,
          notificationType: 'registration_rejected',
          relatedRecordId: reqRow.id,
          relatedEntityType: 'account_request',
          actionPath: '/staff/approvals',
          metadata: { employee_code: reqRow.employee_code },
        },
      ]),
    ]);

    res.status(200).json({
      status: 'rejected',
      emailDeliveryStatus: delivery.status,
      emailProvider: delivery.providerName,
      emailError: delivery.errorMessage,
      message:
        delivery.status === 'sent'
          ? `Rejected ${reqRow.employee_name} (${reqRow.employee_code}) and sent official rejection notice email.`
          : `Rejected ${reqRow.employee_name} (${reqRow.employee_code}). Rejection recorded (email status: ${delivery.status}).`,
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Privileged Supervisor Account Lifecycle Actions
  //    POST /api/staff/account-lifecycle
  // ---------------------------------------------------------------------------
  app.post('/api/staff/account-lifecycle', async (req: Request, res: Response) => {
    const env = getSupabaseServerEnv();
    if (!env) {
      res.status(503).json({
        code: 'SERVER_PROVISIONING_NOT_CONFIGURED',
        error:
          'Account lifecycle actions require SUPABASE_SERVICE_ROLE_KEY in server environment secrets.',
      });
      return;
    }

    const bearerToken = extractBearerToken(req);
    if (!bearerToken) {
      res.status(401).json({ error: 'Authentication token is required.' });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);
    const { data: callerAuth, error: callerAuthErr } =
      await userAuthClient.auth.getUser(bearerToken);

    if (callerAuthErr || !callerAuth.user) {
      res.status(401).json({ error: 'Invalid or expired staff session.' });
      return;
    }

    const actorId = callerAuth.user.id;
    const body = (req.body ?? {}) as {
      action?: unknown;
      targetUserId?: unknown;
      reason?: unknown;
      newPassword?: unknown;
      approvedModules?: unknown;
    };

    const action = typeof body.action === 'string' ? body.action : '';
    const targetUserId = typeof body.targetUserId === 'string' ? body.targetUserId.trim() : '';
    const reason =
      typeof body.reason === 'string' && body.reason.trim().length > 0
        ? body.reason.trim().slice(0, 500)
        : null;
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (
      ![
        'resend_invitation',
        'initiate_password_reset',
        'set_employee_password',
        'update_module_permissions',
        'suspend_employee',
        'reactivate_employee',
        'permanently_disable_employee',
        'remove_employee',
      ].includes(action)
    ) {
      res.status(400).json({ error: 'Unsupported account lifecycle action.' });
      return;
    }

    if (!UUID_REGEX.test(targetUserId)) {
      res.status(400).json({ error: 'Valid target employee ID is required.' });
      return;
    }

    if (targetUserId === actorId) {
      res.status(403).json({
        error: 'Employees cannot perform lifecycle actions on their own account.',
      });
      return;
    }

    const [actorRes, targetRes] = await Promise.all([
      adminClient
        .from('profiles')
        .select('id, status, division_id, depot_id, role_id')
        .eq('id', actorId)
        .maybeSingle(),
      adminClient
        .from('profiles')
        .select('id, full_name, employee_code, status, division_id, depot_id, role_id, activated_at')
        .eq('id', targetUserId)
        .maybeSingle(),
    ]);

    if (actorRes.error || !actorRes.data || actorRes.data.status !== 'active') {
      res.status(403).json({ error: 'Only active authorized staff officers may manage accounts.' });
      return;
    }

    if (targetRes.error || !targetRes.data) {
      res.status(404).json({ error: 'Target employee profile not found.' });
      return;
    }

    const actor = actorRes.data;
    const target = targetRes.data;

    const { data: roleRows } = await adminClient
      .from('roles')
      .select('id, code')
      .in('id', [actor.role_id, target.role_id]);

    const actorRoleCode = roleRows?.find((r) => r.id === actor.role_id)?.code ?? '';
    const targetRoleCode = roleRows?.find((r) => r.id === target.role_id)?.code ?? '';

    const actorRank = ROLE_RANK[actorRoleCode] ?? 99;
    const targetRank = ROLE_RANK[targetRoleCode] ?? 99;

    const inScope =
      actorRoleCode === 'corporation' ||
      (actorRoleCode === 'division' &&
        actorRank < targetRank &&
        target.division_id === actor.division_id) ||
      (actorRoleCode === 'depot_manager' &&
        actorRank < targetRank &&
        target.depot_id === actor.depot_id &&
        target.division_id === actor.division_id);

    if (!inScope) {
      res.status(403).json({
        error: 'You are not authorized to manage accounts outside your organizational scope or rank.',
      });
      return;
    }

    const { data: targetAuthUser, error: authLookupErr } =
      await adminClient.auth.admin.getUserById(targetUserId);

    if (authLookupErr || !targetAuthUser.user) {
      res.status(404).json({ error: 'Target Supabase Auth account not found.' });
      return;
    }

    const targetEmail = targetAuthUser.user.email ?? '';
    const appOrigin = resolveSafeAppOrigin(req);

    if (action === 'resend_invitation') {
      if (target.status !== 'invited') {
        res.status(409).json({
          error: 'Invitations can only be resent for accounts still awaiting initial activation.',
        });
        return;
      }
      if (!targetEmail) {
        res.status(400).json({ error: 'Target account has no registered email address.' });
        return;
      }

      const cooldown = checkCooldownRateLimit(`lifecycle-resend:${targetUserId}`, 45_000);
      if (!cooldown.allowed) {
        res.status(429).json({
          error: `An invitation was already resent recently. Please wait ${cooldown.retryAfterSeconds} seconds.`,
        });
        return;
      }

      const redirectTo = appOrigin ? `${appOrigin}/staff/activate-account` : undefined;

      // Load full staff particulars for official MSRTC Government-style resend email
      const [targetDetailRes, actorNameRes] = await Promise.all([
        adminClient
          .from('profiles')
          .select('full_name, phone, designation, account_request_id, roles(name), divisions(name), depots(name)')
          .eq('id', targetUserId)
          .maybeSingle(),
        adminClient
          .from('profiles')
          .select('full_name, designation')
          .eq('id', actorId)
          .maybeSingle(),
      ]);

      const td = targetDetailRes.data as {
        full_name?: string;
        phone?: string | null;
        designation?: string | null;
        account_request_id?: string | null;
        roles?: { name?: string } | Array<{ name?: string }> | null;
        divisions?: { name?: string } | Array<{ name?: string }> | null;
        depots?: { name?: string } | Array<{ name?: string }> | null;
      } | null;

      const roleName =
        (Array.isArray(td?.roles) ? td?.roles[0]?.name : td?.roles?.name) ?? 'MSRTC Staff';
      const divisionName =
        (Array.isArray(td?.divisions) ? td?.divisions[0]?.name : td?.divisions?.name) ?? null;
      const depotName =
        (Array.isArray(td?.depots) ? td?.depots[0]?.name : td?.depots?.name) ?? null;
      const actorProf = actorNameRes.data as { full_name?: string; designation?: string | null } | null;
      const approvedByName = actorProf?.full_name
        ? actorProf.designation
          ? `${actorProf.full_name} (${actorProf.designation})`
          : actorProf.full_name
        : null;

      const resendResult = await dispatchBrandedActivationInvite(adminClient, {
        mode: 'resend_existing',
        email: targetEmail,
        redirectTo,
        employeeName: td?.full_name ?? target.employee_code ?? 'MSRTC Staff',
        employeeCode: target.employee_code ?? 'MSRTC-STAFF',
        phone: td?.phone ?? null,
        designation: td?.designation ?? roleName,
        roleName,
        divisionName,
        depotName,
        approvedByName,
        existingUserId: targetUserId,
        relatedRegistrationId: td?.account_request_id ?? null,
        triggeredBy: actorId,
        notificationType: 'invitation_resent',
        userAuthClient,
      });

      if (!resendResult.ok) {
        const errMsg = resendResult.errorMessage ?? 'Unable to resend activation email.';
        await recordEmailDeliveryLog(adminClient, {
          recipientEmail: targetEmail,
          recipientUserId: targetUserId,
          notificationType: 'invitation_resent',
          providerName: resendResult.providerName,
          relatedRegistrationId: td?.account_request_id ?? null,
          deliveryStatus: 'failed',
          errorMessage: errMsg,
          triggeredBy: actorId,
          metadata: { employee_code: target.employee_code },
        });
        res.status(502).json({
          error: `Unable to resend invitation email (${resendResult.providerName}): ${errMsg}`,
        });
        return;
      }

      await Promise.all([
        recordEmailDeliveryLog(adminClient, {
          recipientEmail: targetEmail,
          recipientUserId: targetUserId,
          notificationType: 'invitation_resent',
          providerName: resendResult.providerName,
          providerMessageId: resendResult.providerMessageId,
          relatedRegistrationId: td?.account_request_id ?? null,
          deliveryStatus: 'sent',
          triggeredBy: actorId,
          metadata: { employee_code: target.employee_code },
        }),
        adminClient.from('audit_logs').insert({
          user_id: actorId,
          division_id: target.division_id,
          depot_id: target.depot_id,
          action: 'invitation_resent',
          entity_type: 'profile',
          entity_id: targetUserId,
          metadata: {
            employee_code: target.employee_code,
            provider: resendResult.providerName,
          },
        }),
      ]);

      res.status(200).json({
        emailDeliveryStatus: 'sent',
        providerName: resendResult.providerName,
        message: `Official MSRTC activation email resent to ${targetEmail}.`,
      });
      return;
    }

    if (action === 'initiate_password_reset') {
      if (!targetEmail) {
        res.status(400).json({ error: 'Target account has no registered email address.' });
        return;
      }

      const cooldown = checkCooldownRateLimit(`lifecycle-reset:${targetUserId}`, 45_000);
      if (!cooldown.allowed) {
        res.status(429).json({
          error: `A password reset email was already sent recently. Wait ${cooldown.retryAfterSeconds} seconds.`,
        });
        return;
      }

      const redirectTo = appOrigin ? `${appOrigin}/staff/reset-password` : undefined;
      const { error: resetErr } = await userAuthClient.auth.resetPasswordForEmail(targetEmail, {
        redirectTo,
      });

      if (resetErr) {
        await recordEmailDeliveryLog(adminClient, {
          recipientEmail: targetEmail,
          recipientUserId: targetUserId,
          notificationType: 'password_reset',
          providerName: 'supabase_auth',
          deliveryStatus: 'failed',
          errorMessage: resetErr.message,
          triggeredBy: actorId,
          metadata: { employee_code: target.employee_code },
        });
        res.status(502).json({ error: `Unable to send password reset email: ${resetErr.message}` });
        return;
      }

      await Promise.all([
        recordEmailDeliveryLog(adminClient, {
          recipientEmail: targetEmail,
          recipientUserId: targetUserId,
          notificationType: 'password_reset',
          providerName: 'supabase_auth',
          deliveryStatus: 'sent',
          triggeredBy: actorId,
          metadata: { employee_code: target.employee_code },
        }),
        createInAppNotifications(adminClient, [
          {
            recipientUserId: targetUserId,
            title: 'Password Reset Email Dispatched',
            message:
              'A supervisor initiated a secure password reset email for your MSRTC staff account. Check your inbox for the reset link.',
            notificationType: 'password_reset_initiated',
            relatedRecordId: targetUserId,
            relatedEntityType: 'profile',
            metadata: { employee_code: target.employee_code },
          },
        ]),
        adminClient.from('audit_logs').insert({
          user_id: actorId,
          division_id: target.division_id,
          depot_id: target.depot_id,
          action: 'password_reset_initiated',
          entity_type: 'profile',
          entity_id: targetUserId,
          metadata: { employee_code: target.employee_code, reason },
        }),
      ]);

      res.status(200).json({
        emailDeliveryStatus: 'sent',
        message: `Password reset email dispatched to ${targetEmail}.`,
      });
      return;
    }

    if (action === 'suspend_employee') {
      if (target.status === 'suspended') {
        res.status(409).json({ error: 'Employee account is already suspended.' });
        return;
      }

      const { error: banErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        ban_duration: '876000h',
      });
      if (banErr) {
        res.status(500).json({ error: `Unable to revoke Auth access: ${banErr.message}` });
        return;
      }

      await adminClient
        .from('profiles')
        .update({ status: 'suspended' })
        .eq('id', targetUserId);

      await adminClient.from('audit_logs').insert({
        user_id: actorId,
        division_id: target.division_id,
        depot_id: target.depot_id,
        action: 'employee_suspended',
        entity_type: 'profile',
        entity_id: targetUserId,
        metadata: { employee_code: target.employee_code, reason },
      });

      res.status(200).json({
        message: `Suspended ${target.full_name} (${target.employee_code}) and revoked portal access.`,
      });
      return;
    }

    if (action === 'reactivate_employee') {
      if (target.status === 'invited' || !target.activated_at) {
        res.status(409).json({
          error: 'Unactivated invited accounts must complete email activation before becoming active.',
        });
        return;
      }

      const { error: unbanErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        ban_duration: 'none',
      });
      if (unbanErr) {
        res.status(500).json({ error: `Unable to restore Auth access: ${unbanErr.message}` });
        return;
      }

      await adminClient
        .from('profiles')
        .update({ status: 'active' })
        .eq('id', targetUserId);

      await adminClient.from('audit_logs').insert({
        user_id: actorId,
        division_id: target.division_id,
        depot_id: target.depot_id,
        action: 'employee_reactivated',
        entity_type: 'profile',
        entity_id: targetUserId,
        metadata: { employee_code: target.employee_code, reason },
      });

      res.status(200).json({
        message: `Reactivated ${target.full_name} (${target.employee_code}).`,
      });
      return;
    }

    if (action === 'set_employee_password') {
      if (targetRoleCode === 'corporation') {
        res.status(403).json({
          error: 'Corporation Administrator passwords cannot be overwritten from this control.',
        });
        return;
      }

      if (newPassword.length < 8 || newPassword.length > 128) {
        res.status(400).json({
          error: 'Enter a valid new password (minimum 8 characters).',
        });
        return;
      }

      const { error: pwUpdateErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        password: newPassword,
        email_confirm: true,
        ban_duration: 'none',
      });

      if (pwUpdateErr) {
        res.status(500).json({
          error: `Unable to set staff password: ${pwUpdateErr.message}`,
        });
        return;
      }

      const now = new Date().toISOString();
      const wasInvited = target.status === 'invited' || !target.activated_at;

      if (wasInvited) {
        await Promise.all([
          adminClient
            .from('profiles')
            .update({ status: 'active', activated_at: now })
            .eq('id', targetUserId),
          adminClient
            .from('employee_account_requests')
            .update({ approval_status: 'activated', activated_at: now })
            .eq('provisioned_user_id', targetUserId),
        ]);
      }

      await adminClient.from('audit_logs').insert({
        user_id: actorId,
        division_id: target.division_id,
        depot_id: target.depot_id,
        action: wasInvited ? 'employee_activated_by_officer' : 'employee_password_set_by_officer',
        entity_type: 'profile',
        entity_id: targetUserId,
        metadata: {
          employee_code: target.employee_code,
          reason: reason ?? 'Password set directly by senior officer',
        },
      });

      res.status(200).json({
        message: wasInvited
          ? `Password set and account activated for ${target.full_name} (${target.employee_code}). Share their Employee ID or email (${targetEmail}) and the new password so they can sign in immediately.`
          : `New password saved for ${target.full_name} (${target.employee_code}). Share the new password directly with the staff member.`,
      });
      return;
    }

    if (action === 'update_module_permissions') {
      if (targetRoleCode === 'corporation') {
        res.status(403).json({
          error: 'Corporation Administrator module permissions cannot be restricted from this control.',
        });
        return;
      }

      const moduleValidation = sanitizeApprovedModules(targetRoleCode, body.approvedModules);
      if (!moduleValidation.valid) {
        res.status(400).json({
          code: 'INVALID_APPROVED_MODULES',
          error:
            moduleValidation.error ??
            'Select at least one valid work option for this employee role.',
        });
        return;
      }
      const nextApprovedModules = moduleValidation.modules;

      // Update tamper-proof server-side app_metadata first
      const existingAppMeta =
        (targetAuthUser.user.app_metadata as Record<string, unknown> | undefined) ?? {};
      const { error: metaErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        app_metadata: {
          ...existingAppMeta,
          approved_modules: nextApprovedModules,
        },
      });

      if (metaErr) {
        res.status(500).json({
          error: `Unable to update staff access permissions: ${metaErr.message}`,
        });
        return;
      }

      // Persist on profiles.approved_modules as well (tolerating unmigrated schema safely)
      const { error: profPermErr } = await adminClient
        .from('profiles')
        .update({ approved_modules: nextApprovedModules })
        .eq('id', targetUserId);

      if (profPermErr && !isMissingColumnError(profPermErr)) {
        res.status(500).json({
          error: `Unable to persist approved work options on profile: ${profPermErr.message}`,
        });
        return;
      }

      await Promise.all([
        adminClient.from('audit_logs').insert({
          user_id: actorId,
          division_id: target.division_id,
          depot_id: target.depot_id,
          action: 'permission_updated',
          entity_type: 'profile',
          entity_id: targetUserId,
          metadata: {
            employee_code: target.employee_code,
            target_role_code: targetRoleCode,
            approved_modules: nextApprovedModules,
            reason: reason ?? 'Approved work options updated by superior officer',
          },
        }),
        createInAppNotifications(adminClient, [
          {
            recipientUserId: targetUserId,
            title: 'Approved Portal Options Updated',
            message: `Your approving officer updated your authorized portal work options (${formatApprovedModulesSummary(targetRoleCode, nextApprovedModules)}).`,
            notificationType: 'account_update',
            relatedRecordId: targetUserId,
            relatedEntityType: 'profile',
            metadata: {
              employee_code: target.employee_code,
              approved_modules: nextApprovedModules,
            },
          },
        ]),
      ]);

      res.status(200).json({
        approvedModules: nextApprovedModules,
        message: `Updated approved work options for ${target.full_name} (${target.employee_code}): ${formatApprovedModulesSummary(targetRoleCode, nextApprovedModules)}.`,
      });
      return;
    }

    if (action === 'permanently_disable_employee') {
      if (targetRoleCode === 'corporation') {
        res.status(403).json({
          error: 'Corporation Administrator accounts cannot be permanently disabled from this control.',
        });
        return;
      }

      if (target.status === 'inactive') {
        res.status(409).json({ error: 'This staff account is already permanently disabled.' });
        return;
      }

      const { error: banErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        ban_duration: '876000h',
      });
      if (banErr) {
        res.status(500).json({
          error: `Unable to permanently revoke Auth access: ${banErr.message}`,
        });
        return;
      }

      const { error: statusErr } = await adminClient
        .from('profiles')
        .update({ status: 'inactive' })
        .eq('id', targetUserId);

      if (statusErr) {
        res.status(500).json({
          error: `Auth access was revoked, but profile update failed: ${statusErr.message}`,
        });
        return;
      }

      await adminClient.from('audit_logs').insert({
        user_id: actorId,
        division_id: target.division_id,
        depot_id: target.depot_id,
        action: 'employee_permanently_disabled',
        entity_type: 'profile',
        entity_id: targetUserId,
        metadata: {
          employee_code: target.employee_code,
          full_name: target.full_name,
          reason: reason ?? 'Permanently disabled by senior officer',
        },
      });

      res.status(200).json({
        message: `Permanently disabled ${target.full_name} (${target.employee_code}). Portal login is permanently revoked while historical audit records remain intact.`,
      });
      return;
    }

    if (action === 'remove_employee') {
      if (targetRoleCode === 'corporation') {
        res.status(403).json({
          error: 'Corporation Administrator accounts cannot be removed.',
        });
        return;
      }

      // Check immutable historical trip records (ON DELETE RESTRICT)
      const [driverTrips, conductorTrips] = await Promise.all([
        adminClient
          .from('trips')
          .select('id', { count: 'exact', head: true })
          .eq('driver_id', targetUserId),
        adminClient
          .from('trips')
          .select('id', { count: 'exact', head: true })
          .eq('conductor_id', targetUserId),
      ]);

      const linkedTripCount = (driverTrips.count ?? 0) + (conductorTrips.count ?? 0);
      if (linkedTripCount > 0) {
        res.status(409).json({
          error: `${target.full_name} (${target.employee_code}) is linked to ${linkedTripCount} recorded MSRTC trip(s) and cannot be hard-deleted to preserve transit records. Use "Permanently Disable" instead.`,
        });
        return;
      }

      // Check if this officer created or is still assigned to pending registration requests
      const { count: createdReqCount } = await adminClient
        .from('employee_account_requests')
        .select('id', { count: 'exact', head: true })
        .eq('created_by', targetUserId)
        .neq('provisioned_user_id', targetUserId);

      if ((createdReqCount ?? 0) > 0) {
        res.status(409).json({
          error: `${target.full_name} (${target.employee_code}) has submitted onboarding records for other employees. Use "Permanently Disable" instead to preserve the approval audit trail.`,
        });
        return;
      }

      // Safely detach non-critical foreign references and clean up employee's own onboarding request
      await Promise.all([
        adminClient
          .from('profiles')
          .update({ reports_to: null })
          .eq('reports_to', targetUserId),
        adminClient
          .from('employee_account_requests')
          .update({ reports_to: null })
          .eq('reports_to', targetUserId),
        adminClient
          .from('employee_account_requests')
          .update({ assigned_approver_id: null })
          .eq('assigned_approver_id', targetUserId),
        adminClient
          .from('employee_account_requests')
          .update({ approved_by: null })
          .eq('approved_by', targetUserId),
        adminClient
          .from('employee_account_requests')
          .update({ rejected_by: null })
          .eq('rejected_by', targetUserId),
        adminClient
          .from('employee_account_requests')
          .delete()
          .eq('provisioned_user_id', targetUserId),
        adminClient
          .from('user_notifications')
          .delete()
          .eq('recipient_user_id', targetUserId),
        adminClient
          .from('officer_assignments')
          .delete()
          .eq('officer_user_id', targetUserId),
      ]);

      // Write immutable audit record BEFORE removing the account
      await adminClient.from('audit_logs').insert({
        user_id: actorId,
        division_id: target.division_id,
        depot_id: target.depot_id,
        action: 'employee_account_removed',
        entity_type: 'profile',
        entity_id: targetUserId,
        metadata: {
          removed_employee_code: target.employee_code,
          removed_full_name: target.full_name,
          removed_email: targetEmail || null,
          removed_role: targetRoleCode,
          reason: reason ?? 'Removed by senior officer',
        },
      });

      // Remove profile row then delete Supabase Auth user permanently
      const { error: profileDelErr } = await adminClient
        .from('profiles')
        .delete()
        .eq('id', targetUserId);

      if (profileDelErr) {
        res.status(409).json({
          error: `Could not remove employee profile due to linked records (${profileDelErr.message}). Use "Permanently Disable" instead.`,
        });
        return;
      }

      const { error: authDelErr } = await adminClient.auth.admin.deleteUser(targetUserId);
      if (authDelErr) {
        res.status(500).json({
          error: `Profile removed, but Supabase Auth deletion failed: ${authDelErr.message}`,
        });
        return;
      }

      res.status(200).json({
        message: `Permanently removed ${target.full_name} (${target.employee_code}) from MSRTC staff accounts and authentication.`,
      });
      return;
    }
  });

  // ---------------------------------------------------------------------------
  // 3b. Scoped Staff Module Permissions Lookup
  //     GET /api/staff/employee-permissions-map
  // ---------------------------------------------------------------------------
  app.get('/api/staff/employee-permissions-map', async (req: Request, res: Response) => {
    const env = getSupabaseServerEnv();
    if (!env) {
      res.status(200).json({ permissionsByUserId: {} });
      return;
    }

    const bearerToken = extractBearerToken(req);
    if (!bearerToken) {
      res.status(401).json({ error: 'Authentication token is required.' });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);
    const { data: callerAuth, error: callerAuthErr } =
      await userAuthClient.auth.getUser(bearerToken);

    if (callerAuthErr || !callerAuth.user) {
      res.status(401).json({ error: 'Invalid or expired staff session.' });
      return;
    }

    const actorId = callerAuth.user.id;
    const { data: actor } = await adminClient
      .from('profiles')
      .select('id, status, division_id, depot_id, role_id')
      .eq('id', actorId)
      .maybeSingle();

    if (!actor || actor.status !== 'active') {
      res.status(403).json({ error: 'Only active staff officers may read scoped permissions.' });
      return;
    }

    const { data: actorRole } = await adminClient
      .from('roles')
      .select('code')
      .eq('id', actor.role_id)
      .maybeSingle();

    const actorRoleCode = actorRole?.code ?? '';
    let scopedQuery = adminClient.from('profiles').select('id');
    if (actorRoleCode === 'division' && actor.division_id) {
      scopedQuery = scopedQuery.eq('division_id', actor.division_id);
    } else if (
      ['depot_manager', 'depot_operations', 'traffic_operations', 'traffic_controller'].includes(
        actorRoleCode
      ) &&
      actor.depot_id
    ) {
      scopedQuery = scopedQuery.eq('depot_id', actor.depot_id);
    } else if (actorRoleCode !== 'corporation') {
      scopedQuery = scopedQuery.eq('id', actorId);
    }

    const { data: scopedProfiles } = await scopedQuery;
    const scopedIds = new Set((scopedProfiles ?? []).map((p) => String(p.id)));
    const permissionsByUserId: Record<string, string[] | null> = {};

    // Read tamper-proof app_metadata.approved_modules for scoped users
    try {
      const { data: usersList } = await adminClient.auth.admin.listUsers({
        page: 1,
        perPage: 1000,
      });
      for (const u of usersList?.users ?? []) {
        if (!scopedIds.has(u.id)) continue;
        const raw = (u.app_metadata as { approved_modules?: unknown } | undefined)
          ?.approved_modules;
        if (Array.isArray(raw)) {
          permissionsByUserId[u.id] = raw.filter((m): m is string => typeof m === 'string');
        }
      }
    } catch {
      // Non-blocking fallback
    }

    res.status(200).json({ permissionsByUserId });
  });

  // ---------------------------------------------------------------------------
  // 3c. Ensure Standard MSRTC Bus Types Exist (for Fleet-Authorized Staff)
  //     POST /api/staff/ensure-bus-types
  // ---------------------------------------------------------------------------
  app.post('/api/staff/ensure-bus-types', async (req: Request, res: Response) => {
    const env = getSupabaseServerEnv();
    if (!env) {
      res.status(503).json({
        error:
          'Server database service key is not configured. Ask Corporation Admin to add a Bus Type under Settings.',
      });
      return;
    }

    const bearerToken = extractBearerToken(req);
    if (!bearerToken) {
      res.status(401).json({ error: 'Authentication token is required.' });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);
    const { data: callerAuth, error: callerAuthErr } =
      await userAuthClient.auth.getUser(bearerToken);

    if (callerAuthErr || !callerAuth.user) {
      res.status(401).json({ error: 'Invalid or expired staff session.' });
      return;
    }

    const { data: actor } = await adminClient
      .from('profiles')
      .select('id, status, role_id')
      .eq('id', callerAuth.user.id)
      .maybeSingle();

    if (!actor || actor.status !== 'active') {
      res.status(403).json({ error: 'Only active staff accounts may initialize bus types.' });
      return;
    }

    const { data: actorRole } = await adminClient
      .from('roles')
      .select('code')
      .eq('id', actor.role_id)
      .maybeSingle();

    const allowedFleetRoles = ['corporation', 'division', 'depot_manager', 'depot_operations'];
    if (!actorRole?.code || !allowedFleetRoles.includes(actorRole.code)) {
      res.status(403).json({
        error: 'Only fleet-authorized officers (Corporation, Division, Depot Manager, or Depot Operations) can initialize bus types.',
      });
      return;
    }

    const { data: existing, error: existingErr } = await adminClient
      .from('bus_types')
      .select('*')
      .order('name', { ascending: true });

    if (existingErr) {
      res.status(500).json({ error: `Unable to read bus types: ${existingErr.message}` });
      return;
    }

    if (existing && existing.length > 0) {
      res.status(200).json({ busTypes: existing, seeded: false });
      return;
    }

    const standardBusTypes = [
      {
        code: 'ORD',
        name: 'Ordinary (Lal Pari)',
        description: 'Standard MSRTC non-AC red/white state transport service.',
        default_capacity: 44,
        is_active: true,
      },
      {
        code: 'HIR',
        name: 'Hirkani (Semi-Luxury)',
        description: 'MSRTC 2x2 semi-luxury express bus service.',
        default_capacity: 44,
        is_active: true,
      },
      {
        code: 'SHV-AC',
        name: 'Shivneri AC',
        description: 'MSRTC Volvo / Scania air-conditioned intercity express service.',
        default_capacity: 45,
        is_active: true,
      },
      {
        code: 'SHV-E',
        name: 'E-Shivai AC',
        description: 'MSRTC electric air-conditioned intercity bus service.',
        default_capacity: 45,
        is_active: true,
      },
      {
        code: 'SHS',
        name: 'Shivshahi AC',
        description: 'MSRTC air-conditioned seater/sleeper intercity service.',
        default_capacity: 45,
        is_active: true,
      },
      {
        code: 'SLP',
        name: 'Sleeper Coach',
        description: 'MSRTC overnight sleeper coach service.',
        default_capacity: 30,
        is_active: true,
      },
    ];

    const { error: upsertErr } = await adminClient
      .from('bus_types')
      .upsert(standardBusTypes, { onConflict: 'code', ignoreDuplicates: true });

    if (upsertErr) {
      res.status(500).json({ error: `Unable to initialize MSRTC bus types: ${upsertErr.message}` });
      return;
    }

    const { data: seededRows, error: reloadErr } = await adminClient
      .from('bus_types')
      .select('*')
      .order('name', { ascending: true });

    if (reloadErr) {
      res.status(500).json({ error: `Bus types seeded but reload failed: ${reloadErr.message}` });
      return;
    }

    res.status(200).json({ busTypes: seededRows ?? [], seeded: true });
  });

  // ---------------------------------------------------------------------------
  // 3c-ii. Ensure Essential MSRTC Bus Stands Exist & Quick-Create Bus Stand
  //        POST /api/staff/ensure-bus-stands
  //        POST /api/staff/create-bus-stand
  // ---------------------------------------------------------------------------
  const ROUTE_OPS_ROLES = [
    'corporation',
    'division',
    'depot_manager',
    'depot_operations',
    'traffic_operations',
  ];

  app.post('/api/staff/ensure-bus-stands', async (req: Request, res: Response) => {
    const env = getSupabaseServerEnv();
    if (!env) {
      res.status(503).json({
        error: 'Server database service key is not configured.',
      });
      return;
    }

    const bearerToken = extractBearerToken(req);
    if (!bearerToken) {
      res.status(401).json({ error: 'Authentication token is required.' });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);
    const { data: callerAuth, error: callerAuthErr } =
      await userAuthClient.auth.getUser(bearerToken);

    if (callerAuthErr || !callerAuth.user) {
      res.status(401).json({ error: 'Invalid or expired staff session.' });
      return;
    }

    const { data: actor } = await adminClient
      .from('profiles')
      .select('id, status, role_id, depot_id')
      .eq('id', callerAuth.user.id)
      .maybeSingle();

    if (!actor || actor.status !== 'active') {
      res.status(403).json({ error: 'Only active staff accounts may initialize bus stands.' });
      return;
    }

    const { data: actorRole } = await adminClient
      .from('roles')
      .select('code')
      .eq('id', actor.role_id)
      .maybeSingle();

    if (!actorRole?.code || !ROUTE_OPS_ROLES.includes(actorRole.code)) {
      res.status(403).json({
        error: 'Only route-authorized MSRTC officers may initialize bus stands.',
      });
      return;
    }

    const [{ data: existingStands, error: standsErr }, { data: actorDepot }] = await Promise.all([
      adminClient.from('bus_stands').select('*').order('name', { ascending: true }),
      actor.depot_id
        ? adminClient
            .from('depots')
            .select('id, code, name, city, district, state')
            .eq('id', actor.depot_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    if (standsErr) {
      res.status(500).json({ error: `Unable to read bus stands: ${standsErr.message}` });
      return;
    }

    const existingList = existingStands ?? [];
    const existingCodes = new Set(existingList.map((s) => String(s.code).trim().toUpperCase()));
    const existingNames = new Set(existingList.map((s) => String(s.name).trim().toLowerCase()));

    const candidateStands: Array<{
      code: string;
      name: string;
      city: string;
      district: string | null;
      state: string;
      depot_id: string | null;
      status: string;
    }> = [];

    // Always ensure the officer's own depot has a corresponding Bus Stand entry
    if (actorDepot) {
      const standBaseName = String(actorDepot.name).replace(/\s+depot$/i, '').trim();
      const depotStandName = `${standBaseName} Bus Stand`;
      const depotStandCode = `BS-${String(actorDepot.code)
        .replace(/^DEP-/i, '')
        .replace(/[^A-Z0-9-]/gi, '')
        .toUpperCase()}`;

      if (
        !existingCodes.has(depotStandCode) &&
        !existingNames.has(depotStandName.toLowerCase())
      ) {
        existingCodes.add(depotStandCode);
        existingNames.add(depotStandName.toLowerCase());
        candidateStands.push({
          code: depotStandCode,
          name: depotStandName,
          city: actorDepot.city || standBaseName,
          district: actorDepot.district || null,
          state: actorDepot.state || 'Maharashtra',
          depot_id: actorDepot.id,
          status: 'active',
        });
      }
    }

    // Seed core Maharashtra MSRTC intercity stands when fewer than 5 stands exist
    const coreMaharashtraStands = [
      { code: 'BS-CSN-CBS', name: 'Chhatrapati Sambhajinagar CBS', city: 'Chhatrapati Sambhajinagar', district: 'Chhatrapati Sambhajinagar' },
      { code: 'BS-CSN-CID', name: 'CIDCO Bus Stand', city: 'Chhatrapati Sambhajinagar', district: 'Chhatrapati Sambhajinagar' },
      { code: 'BS-CSN-VJP', name: 'Vaijapur Bus Stand', city: 'Vaijapur', district: 'Chhatrapati Sambhajinagar' },
      { code: 'BS-PUN-SWG', name: 'Pune Swargate Bus Stand', city: 'Pune', district: 'Pune' },
      { code: 'BS-PUN-SHV', name: 'Pune Shivajinagar Bus Stand', city: 'Pune', district: 'Pune' },
      { code: 'BS-MUM-MCT', name: 'Mumbai Central Bus Stand', city: 'Mumbai', district: 'Mumbai City' },
      { code: 'BS-THN-VND', name: 'Thane Vandana Bus Stand', city: 'Thane', district: 'Thane' },
      { code: 'BS-NSK-CBS', name: 'Nashik CBS', city: 'Nashik', district: 'Nashik' },
      { code: 'BS-AHN-TRK', name: 'Ahilyanagar Tarakpur Bus Stand', city: 'Ahilyanagar', district: 'Ahilyanagar' },
      { code: 'BS-AHN-SRD', name: 'Shirdi Bus Stand', city: 'Shirdi', district: 'Ahilyanagar' },
      { code: 'BS-JLN-CBS', name: 'Jalna Bus Stand', city: 'Jalna', district: 'Jalna' },
      { code: 'BS-BED-CBS', name: 'Beed Bus Stand', city: 'Beed', district: 'Beed' },
      { code: 'BS-LTR-CBS', name: 'Latur CBS', city: 'Latur', district: 'Latur' },
      { code: 'BS-NED-CBS', name: 'Nanded CBS', city: 'Nanded', district: 'Nanded' },
      { code: 'BS-SUR-CBS', name: 'Solapur CBS', city: 'Solapur', district: 'Solapur' },
      { code: 'BS-KOP-CBS', name: 'Kolhapur CBS', city: 'Kolhapur', district: 'Kolhapur' },
      { code: 'BS-STR-CBS', name: 'Satara CBS', city: 'Satara', district: 'Satara' },
      { code: 'BS-JLG-CBS', name: 'Jalgaon CBS', city: 'Jalgaon', district: 'Jalgaon' },
      { code: 'BS-DHL-CBS', name: 'Dhule CBS', city: 'Dhule', district: 'Dhule' },
      { code: 'BS-AMR-CBS', name: 'Amravati CBS', city: 'Amravati', district: 'Amravati' },
      { code: 'BS-NGP-GNP', name: 'Nagpur Ganeshpeth CBS', city: 'Nagpur', district: 'Nagpur' },
    ];

    if (existingList.length + candidateStands.length < 5) {
      for (const st of coreMaharashtraStands) {
        if (existingCodes.has(st.code) || existingNames.has(st.name.toLowerCase())) continue;
        existingCodes.add(st.code);
        existingNames.add(st.name.toLowerCase());
        candidateStands.push({
          ...st,
          state: 'Maharashtra',
          depot_id: null,
          status: 'active',
        });
      }
    }

    if (candidateStands.length > 0) {
      const { error: upsertErr } = await adminClient
        .from('bus_stands')
        .upsert(candidateStands, { onConflict: 'code', ignoreDuplicates: true });

      if (upsertErr) {
        res.status(500).json({ error: `Unable to initialize bus stands: ${upsertErr.message}` });
        return;
      }
    }

    const { data: updatedStands, error: reloadErr } = await adminClient
      .from('bus_stands')
      .select('*')
      .order('name', { ascending: true });

    if (reloadErr) {
      res.status(500).json({ error: `Unable to reload bus stands: ${reloadErr.message}` });
      return;
    }

    res.status(200).json({
      busStands: updatedStands ?? [],
      addedCount: candidateStands.length,
    });
  });

  app.post('/api/staff/create-bus-stand', async (req: Request, res: Response) => {
    const env = getSupabaseServerEnv();
    if (!env) {
      res.status(503).json({ error: 'Server database service key is not configured.' });
      return;
    }

    const bearerToken = extractBearerToken(req);
    if (!bearerToken) {
      res.status(401).json({ error: 'Authentication token is required.' });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);
    const { data: callerAuth, error: callerAuthErr } =
      await userAuthClient.auth.getUser(bearerToken);

    if (callerAuthErr || !callerAuth.user) {
      res.status(401).json({ error: 'Invalid or expired staff session.' });
      return;
    }

    const { data: actor } = await adminClient
      .from('profiles')
      .select('id, status, role_id, depot_id')
      .eq('id', callerAuth.user.id)
      .maybeSingle();

    if (!actor || actor.status !== 'active') {
      res.status(403).json({ error: 'Only active staff accounts may register bus stands.' });
      return;
    }

    const { data: actorRole } = await adminClient
      .from('roles')
      .select('code')
      .eq('id', actor.role_id)
      .maybeSingle();

    if (!actorRole?.code || !ROUTE_OPS_ROLES.includes(actorRole.code)) {
      res.status(403).json({
        error: 'Only route-authorized MSRTC officers may register bus stands.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      name?: unknown;
      city?: unknown;
      district?: unknown;
    };
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
    const city = typeof body.city === 'string' ? body.city.trim().slice(0, 80) : '';
    const district =
      typeof body.district === 'string' && body.district.trim().length > 0
        ? body.district.trim().slice(0, 80)
        : city || null;

    if (name.length < 2 || city.length < 2) {
      res.status(400).json({ error: 'Bus stand name and city must each be at least 2 characters.' });
      return;
    }

    const slug = `${city}-${name}`
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 18);
    const suffix = Math.random().toString(36).slice(2, 5).toUpperCase();
    const code = `BS-${slug || 'STAND'}-${suffix}`;

    const { data: created, error: insertErr } = await adminClient
      .from('bus_stands')
      .insert({
        code,
        name,
        city,
        district,
        state: 'Maharashtra',
        depot_id: null,
        status: 'active',
      })
      .select('*')
      .single();

    if (insertErr || !created) {
      res.status(500).json({
        error: `Unable to create bus stand: ${insertErr?.message ?? 'unknown error'}`,
      });
      return;
    }

    res.status(201).json({ busStand: created });
  });

  // ---------------------------------------------------------------------------
  // 3d. Sync All 31 Official MSRTC Divisions & Their Depots (Corporation Admin)
  //     POST /api/staff/sync-msrtc-divisions-depots
  // ---------------------------------------------------------------------------
  app.post('/api/staff/sync-msrtc-divisions-depots', async (req: Request, res: Response) => {
    const env = getSupabaseServerEnv();
    if (!env) {
      res.status(503).json({
        error:
          'Server database service key is not configured. Run the SQL migration in Supabase to seed all 31 MSRTC divisions and depots.',
      });
      return;
    }

    const bearerToken = extractBearerToken(req);
    if (!bearerToken) {
      res.status(401).json({ error: 'Authentication token is required.' });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);
    const { data: callerAuth, error: callerAuthErr } =
      await userAuthClient.auth.getUser(bearerToken);

    if (callerAuthErr || !callerAuth.user) {
      res.status(401).json({ error: 'Invalid or expired staff session.' });
      return;
    }

    const { data: actor } = await adminClient
      .from('profiles')
      .select('id, status, role_id')
      .eq('id', callerAuth.user.id)
      .maybeSingle();

    if (!actor || actor.status !== 'active') {
      res.status(403).json({ error: 'Only active staff accounts may sync MSRTC divisions and depots.' });
      return;
    }

    const { data: actorRole } = await adminClient
      .from('roles')
      .select('code')
      .eq('id', actor.role_id)
      .maybeSingle();

    if (actorRole?.code !== 'corporation') {
      res.status(403).json({
        error: 'Only Corporation Administrators can synchronize the state-wide 31 MSRTC divisions and depots catalog.',
      });
      return;
    }

    const normalizeName = (value: string): string =>
      value.trim().toLowerCase().replace(/\s+/g, ' ');
    const normalizeDepotBase = (value: string): string =>
      normalizeName(value).replace(/\s+depot$/, '');

    const { data: existingDivisions, error: divReadErr } = await adminClient
      .from('divisions')
      .select('id, code, name, region, status');

    if (divReadErr) {
      res.status(500).json({ error: `Unable to read existing divisions: ${divReadErr.message}` });
      return;
    }

    const divByCode = new Map<string, { id: string; code: string; name: string }>();
    const divByName = new Map<string, { id: string; code: string; name: string }>();
    for (const row of existingDivisions ?? []) {
      divByCode.set(String(row.code).trim().toUpperCase(), row);
      divByName.set(normalizeName(String(row.name)), row);
    }

    const resolvedDivisionIdByCode = new Map<string, string>();
    let divisionsAdded = 0;

    for (const divSeed of MSRTC_31_DIVISIONS_CATALOG) {
      const codeKey = divSeed.code.toUpperCase();
      let matched =
        divByCode.get(codeKey) ??
        divByName.get(normalizeName(divSeed.name)) ??
        (divSeed.legacyNames ?? [])
          .map((legacy) => divByName.get(normalizeName(legacy)))
          .find((hit) => Boolean(hit));

      if (!matched) {
        const { data: insertedDiv, error: insertDivErr } = await adminClient
          .from('divisions')
          .insert({
            code: divSeed.code,
            name: divSeed.name,
            region: divSeed.region,
            status: 'active',
          })
          .select('id, code, name')
          .single();

        if (insertDivErr || !insertedDiv) {
          res.status(500).json({
            error: `Failed to insert division ${divSeed.name} (${divSeed.code}): ${insertDivErr?.message ?? 'unknown error'}`,
          });
          return;
        }

        matched = insertedDiv;
        divByCode.set(codeKey, insertedDiv);
        divByName.set(normalizeName(insertedDiv.name), insertedDiv);
        divisionsAdded += 1;
      }

      resolvedDivisionIdByCode.set(codeKey, matched.id);
    }

    const { data: existingDepots, error: depReadErr } = await adminClient
      .from('depots')
      .select('id, division_id, code, name');

    if (depReadErr) {
      res.status(500).json({ error: `Unable to read existing depots: ${depReadErr.message}` });
      return;
    }

    const existingDepotCodes = new Set<string>();
    const existingDepotNameKeys = new Set<string>();
    for (const dep of existingDepots ?? []) {
      existingDepotCodes.add(String(dep.code).trim().toUpperCase());
      existingDepotNameKeys.add(`${dep.division_id}::${normalizeDepotBase(String(dep.name))}`);
    }

    const depotsToInsert: Array<{
      division_id: string;
      code: string;
      name: string;
      city: string;
      district: string;
      state: string;
      status: string;
    }> = [];

    for (const divSeed of MSRTC_31_DIVISIONS_CATALOG) {
      const divisionId = resolvedDivisionIdByCode.get(divSeed.code.toUpperCase());
      if (!divisionId) continue;

      for (const depotSeed of divSeed.depots) {
        const codeKey = depotSeed.code.toUpperCase();
        const nameKey = `${divisionId}::${normalizeDepotBase(depotSeed.name)}`;
        if (existingDepotCodes.has(codeKey) || existingDepotNameKeys.has(nameKey)) {
          continue;
        }
        existingDepotCodes.add(codeKey);
        existingDepotNameKeys.add(nameKey);
        depotsToInsert.push({
          division_id: divisionId,
          code: depotSeed.code,
          name: depotSeed.name,
          city: depotSeed.city,
          district: depotSeed.district,
          state: 'Maharashtra',
          status: 'active',
        });
      }
    }

    let depotsAdded = 0;
    const batchSize = 100;
    for (let i = 0; i < depotsToInsert.length; i += batchSize) {
      const batch = depotsToInsert.slice(i, i + batchSize);
      const { error: insertDepErr } = await adminClient
        .from('depots')
        .upsert(batch, { onConflict: 'code', ignoreDuplicates: true });

      if (insertDepErr) {
        res.status(500).json({
          error: `Failed to sync MSRTC depots batch: ${insertDepErr.message}`,
        });
        return;
      }
      depotsAdded += batch.length;
    }

    const [{ count: totalDivisions }, { count: totalDepots }] = await Promise.all([
      adminClient.from('divisions').select('id', { count: 'exact', head: true }),
      adminClient.from('depots').select('id', { count: 'exact', head: true }),
    ]);

    try {
      await adminClient.from('audit_logs').insert({
        user_id: actor.id,
        action: 'msrtc_31_divisions_depots_synced',
        entity_type: 'division',
        metadata: {
          divisions_added: divisionsAdded,
          depots_added: depotsAdded,
          total_divisions: totalDivisions ?? 0,
          total_depots: totalDepots ?? 0,
        },
      });
    } catch {
      // Non-blocking audit log write
    }

    const catalogDepotCount = MSRTC_31_DIVISIONS_CATALOG.reduce(
      (sum, d) => sum + d.depots.length,
      0
    );

    const message =
      divisionsAdded === 0 && depotsAdded === 0
        ? `All ${MSRTC_31_DIVISIONS_CATALOG.length} MSRTC divisions and ${catalogDepotCount} official depots are already synchronized in Supabase.`
        : `Synchronized ${divisionsAdded} new division${divisionsAdded === 1 ? '' : 's'} and ${depotsAdded} new depot${depotsAdded === 1 ? '' : 's'} (${totalDivisions ?? MSRTC_31_DIVISIONS_CATALOG.length} divisions, ${totalDepots ?? catalogDepotCount} depots total).`;

    res.status(200).json({
      divisionsAdded,
      depotsAdded,
      totalDivisions: totalDivisions ?? MSRTC_31_DIVISIONS_CATALOG.length,
      totalDepots: totalDepots ?? catalogDepotCount,
      catalogDivisions: MSRTC_31_DIVISIONS_CATALOG.length,
      catalogDepots: catalogDepotCount,
      message,
    });
  });

  // ---------------------------------------------------------------------------
  // 4. MSRTC Employee ID + Password Login
  //    POST /api/staff/employee-login
  // ---------------------------------------------------------------------------
  app.post('/api/staff/employee-login', async (req: Request, res: Response) => {
    if (
      !enforceRateLimit(
        employeeLoginRateLimiter,
        req,
        res,
        'staff-employee-login',
        'Too many sign-in attempts. Please wait a few minutes before trying again.'
      )
    ) {
      return;
    }

    const env = getSupabaseServerEnv();
    if (!env) {
      res.status(503).json({
        code: 'SERVER_PROVISIONING_NOT_CONFIGURED',
        error:
          'Employee ID sign-in requires SUPABASE_SERVICE_ROLE_KEY on the server, or sign in using your registered official email.',
      });
      return;
    }

    const body = (req.body ?? {}) as { employeeCode?: unknown; password?: unknown };
    const normalizedCode =
      typeof body.employeeCode === 'string' ? body.employeeCode.trim().toUpperCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (normalizedCode.length < 2 || normalizedCode.length > 64 || password.length < 1) {
      res.status(401).json({ error: 'Invalid employee ID or password.' });
      return;
    }

    const { userAuthClient, adminClient } = createServerClients(env);

    const { data: profileRow, error: profileErr } = await adminClient
      .from('profiles')
      .select('id, status')
      .ilike('employee_code', normalizedCode)
      .maybeSingle();

    if (profileErr || !profileRow) {
      res.status(401).json({ error: 'Invalid employee ID or password.' });
      return;
    }

    const { data: authUserRes, error: authUserErr } =
      await adminClient.auth.admin.getUserById(profileRow.id);

    if (authUserErr || !authUserRes.user?.email) {
      res.status(401).json({ error: 'Invalid employee ID or password.' });
      return;
    }

    // Verify password BEFORE exposing any account lifecycle status to prevent employee-ID enumeration
    const { data: signInData, error: signInErr } =
      await userAuthClient.auth.signInWithPassword({
        email: authUserRes.user.email,
        password,
      });

    if (signInErr || !signInData.session) {
      res.status(401).json({ error: 'Invalid employee ID or password.' });
      return;
    }

    if (profileRow.status === 'invited') {
      res.status(403).json({
        code: 'ACCOUNT_NOT_ACTIVATED',
        error:
          'Your staff account has been invited but is not yet activated. Complete password setup from your official invitation email first.',
      });
      return;
    }

    if (profileRow.status !== 'active') {
      res.status(403).json({
        code: 'ACCOUNT_INACTIVE',
        error: 'Your MSRTC staff account is inactive or suspended. Contact your superior officer.',
      });
      return;
    }

    res.status(200).json({
      access_token: signInData.session.access_token,
      refresh_token: signInData.session.refresh_token,
    });
  });

  // ---------------------------------------------------------------------------
  // Frontend Serving (Vite dev middleware in dev, static dist/ in production)
  // ---------------------------------------------------------------------------
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Where Is My Lal Pari server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
