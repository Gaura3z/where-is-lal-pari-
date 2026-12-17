// =============================================================================
// WHERE IS MY LAL PARI — SERVER NOTIFICATION ORCHESTRATION SERVICE
//
// Responsibilities:
//   - Records every email delivery attempt in `public.email_delivery_logs`
//     (strictly NEVER storing activation tokens, links, or passwords).
//   - Inserts scoped in-app notifications into `public.user_notifications`.
//   - Dispatches branded transactional emails via active NotificationChannelProvider.
//   - Enforces lightweight server-side cooldown rate limiting on resend/public
//     notification triggers to prevent abuse and duplicate email storms.
// =============================================================================

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getEmailProviderStatusSummary,
  resolveTransactionalEmailProvider,
} from './providers.ts';
import { buildRegistrationApprovedEmail } from './templates.ts';
import type {
  EmailDeliveryStatus,
  EmailNotificationEventType,
  EmailProviderSendResult,
  InAppNotificationInsert,
  RenderedEmailTemplate,
} from './types.ts';

// Lightweight in-memory cooldown cache to prevent rapid duplicate notification bursts
const rateLimitTimestamps = new Map<string, number>();

export function checkCooldownRateLimit(
  key: string,
  cooldownMs: number
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const last = rateLimitTimestamps.get(key) ?? 0;
  const elapsed = now - last;

  if (elapsed < cooldownMs) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((cooldownMs - elapsed) / 1000),
    };
  }

  rateLimitTimestamps.set(key, now);

  // Prune stale keys periodically
  if (rateLimitTimestamps.size > 2000) {
    for (const [entryKey, ts] of rateLimitTimestamps.entries()) {
      if (now - ts > 15 * 60 * 1000) {
        rateLimitTimestamps.delete(entryKey);
      }
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export async function getNextAttemptNumber(
  adminClient: SupabaseClient,
  relatedRegistrationId: string | null | undefined,
  notificationType: EmailNotificationEventType
): Promise<number> {
  if (!relatedRegistrationId) return 1;
  try {
    const { count } = await adminClient
      .from('email_delivery_logs')
      .select('id', { count: 'exact', head: true })
      .eq('related_registration_id', relatedRegistrationId)
      .eq('notification_type', notificationType);
    return (count ?? 0) + 1;
  } catch {
    return 1;
  }
}

export async function recordEmailDeliveryLog(
  adminClient: SupabaseClient,
  entry: {
    recipientEmail: string;
    recipientUserId?: string | null;
    notificationType: EmailNotificationEventType;
    providerName: string;
    relatedRegistrationId?: string | null;
    deliveryStatus: EmailDeliveryStatus;
    providerMessageId?: string | null;
    errorMessage?: string | null;
    attemptNumber?: number;
    triggeredBy?: string | null;
    metadata?: Record<string, unknown>;
    sentAt?: string | null;
  }
): Promise<{ id: string | null; persisted: boolean }> {
  try {
    const attemptNumber =
      entry.attemptNumber ??
      (await getNextAttemptNumber(
        adminClient,
        entry.relatedRegistrationId,
        entry.notificationType
      ));

    const { data, error } = await adminClient
      .from('email_delivery_logs')
      .insert({
        recipient_email: entry.recipientEmail.trim().toLowerCase(),
        recipient_user_id: entry.recipientUserId ?? null,
        notification_type: entry.notificationType,
        channel: 'email',
        provider_name: entry.providerName,
        related_registration_id: entry.relatedRegistrationId ?? null,
        delivery_status: entry.deliveryStatus,
        provider_message_id: entry.providerMessageId ?? null,
        error_message: entry.errorMessage ? entry.errorMessage.slice(0, 1000) : null,
        attempt_number: attemptNumber,
        triggered_by: entry.triggeredBy ?? null,
        metadata: entry.metadata ?? {},
        sent_at: entry.sentAt ?? (entry.deliveryStatus === 'sent' ? new Date().toISOString() : null),
      })
      .select('id')
      .maybeSingle();

    if (error) {
      // Gracefully ignore if Phase 2 migration hasn't been applied yet
      return { id: null, persisted: false };
    }

    return { id: (data as { id?: string } | null)?.id ?? null, persisted: true };
  } catch {
    return { id: null, persisted: false };
  }
}

export async function createInAppNotifications(
  adminClient: SupabaseClient,
  items: InAppNotificationInsert[]
): Promise<{ insertedCount: number }> {
  if (items.length === 0) return { insertedCount: 0 };

  try {
    const rows = items.map((item) => ({
      recipient_user_id: item.recipientUserId,
      title: item.title.trim(),
      message: item.message.trim(),
      notification_type: item.notificationType,
      channel: 'in_app',
      related_record_id: item.relatedRecordId ?? null,
      related_entity_type: item.relatedEntityType ?? null,
      action_path: item.actionPath ?? null,
      metadata: item.metadata ?? {},
    }));

    const { error } = await adminClient.from('user_notifications').insert(rows);
    if (error) {
      return { insertedCount: 0 };
    }
    return { insertedCount: rows.length };
  } catch {
    return { insertedCount: 0 };
  }
}

export async function notifyActiveCorporationAdmins(
  adminClient: SupabaseClient,
  notification: Omit<InAppNotificationInsert, 'recipientUserId'>
): Promise<void> {
  try {
    const { data: corpRole } = await adminClient
      .from('roles')
      .select('id')
      .eq('code', 'corporation')
      .maybeSingle();

    if (!corpRole?.id) return;

    const { data: admins } = await adminClient
      .from('profiles')
      .select('id')
      .eq('role_id', corpRole.id)
      .eq('status', 'active');

    if (!admins || admins.length === 0) return;

    await createInAppNotifications(
      adminClient,
      admins.map((admin) => ({
        ...notification,
        recipientUserId: admin.id,
      }))
    );
  } catch {
    // Non-fatal
  }
}

export async function dispatchTransactionalEmail(
  adminClient: SupabaseClient,
  params: {
    to: string;
    template: RenderedEmailTemplate;
    recipientUserId?: string | null;
    relatedRegistrationId?: string | null;
    triggeredBy?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<EmailProviderSendResult & { logId: string | null }> {
  const provider = resolveTransactionalEmailProvider();
  const result = await provider.send({
    channel: 'email',
    recipient: params.to.trim().toLowerCase(),
    subject: params.template.subject,
    bodyHtml: params.template.html,
    bodyText: params.template.text,
  });

  const { id: logId } = await recordEmailDeliveryLog(adminClient, {
    recipientEmail: params.to,
    recipientUserId: params.recipientUserId ?? null,
    notificationType: params.template.eventType,
    providerName: result.providerName,
    relatedRegistrationId: params.relatedRegistrationId ?? null,
    deliveryStatus: result.status,
    providerMessageId: result.providerMessageId,
    errorMessage: result.errorMessage,
    triggeredBy: params.triggeredBy ?? null,
    metadata: params.metadata ?? {},
    sentAt: result.sentAt,
  });

  return { ...result, logId };
}

export interface BrandedActivationDispatchInput {
  mode: 'initial_invite' | 'resend_existing';
  email: string;
  redirectTo?: string;
  employeeName: string;
  employeeCode: string;
  phone?: string | null;
  designation: string;
  roleName: string;
  department?: string | null;
  divisionName?: string | null;
  depotName?: string | null;
  approvedByName?: string | null;
  approvedAt?: string | null;
  existingUserId?: string | null;
  relatedRegistrationId?: string | null;
  triggeredBy?: string | null;
  notificationType?: 'registration_approved' | 'invitation_resent';
  userAuthClient?: SupabaseClient;
}

export interface BrandedActivationDispatchResult {
  ok: boolean;
  userId: string | null;
  providerName: string;
  providerMessageId: string | null;
  isDuplicateEmail: boolean;
  errorMessage: string | null;
}

/**
 * Dispatches an official MSRTC account activation invitation:
 *  - When Brevo or Resend is configured: generates a cryptographically signed
 *    single-use Supabase Auth link (`generateLink`) and sends our official
 *    Government-style MSRTC HTML dispatch via Brevo/Resend (no generic Supabase
 *    branding).
 *  - When no transactional email provider is configured: falls back cleanly to
 *    Supabase Auth's built-in `inviteUserByEmail` / `resetPasswordForEmail`.
 */
export async function dispatchBrandedActivationInvite(
  adminClient: SupabaseClient,
  input: BrandedActivationDispatchInput
): Promise<BrandedActivationDispatchResult> {
  const provider = resolveTransactionalEmailProvider();
  const normalizedEmail = input.email.trim().toLowerCase();
  const notificationType =
    input.notificationType ??
    (input.mode === 'resend_existing' ? 'invitation_resent' : 'registration_approved');

  // Path A: Official Branded Government Email via Brevo / Resend + Supabase generateLink
  if (provider.isConfigured()) {
    let generatedUserId: string | null = input.existingUserId ?? null;
    let actionLink: string | null = null;
    let hashedToken: string | null = null;
    let verificationType: 'invite' | 'recovery' = 'invite';

    if (input.mode === 'initial_invite') {
      const { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
        type: 'invite',
        email: normalizedEmail,
        options: {
          redirectTo: input.redirectTo,
          data: {
            full_name: input.employeeName,
            employee_code: input.employeeCode,
          },
        },
      });

      if (linkErr || !linkData?.user || !linkData.properties?.action_link) {
        const msg = linkErr?.message ?? 'Failed to generate secure Supabase Auth activation link.';
        const isDuplicateEmail = /already registered|already exists|duplicate/i.test(msg);
        return {
          ok: false,
          userId: null,
          providerName: provider.providerName,
          providerMessageId: null,
          isDuplicateEmail,
          errorMessage: msg,
        };
      }

      generatedUserId = linkData.user.id;
      actionLink = linkData.properties.action_link;
      hashedToken = linkData.properties.hashed_token ?? null;
      verificationType = 'invite';
    } else {
      // Resending for an already-created invited Auth user: try recovery link first (works for both confirmed & unconfirmed users)
      const { data: recoveryData, error: recoveryErr } = await adminClient.auth.admin.generateLink({
        type: 'recovery',
        email: normalizedEmail,
        options: {
          redirectTo: input.redirectTo,
        },
      });

      if (!recoveryErr && recoveryData?.properties?.action_link) {
        generatedUserId = generatedUserId ?? recoveryData.user?.id ?? null;
        actionLink = recoveryData.properties.action_link;
        hashedToken = recoveryData.properties.hashed_token ?? null;
        verificationType = 'recovery';
      } else {
        const { data: inviteData, error: inviteErr } = await adminClient.auth.admin.generateLink({
          type: 'invite',
          email: normalizedEmail,
          options: {
            redirectTo: input.redirectTo,
            data: {
              full_name: input.employeeName,
              employee_code: input.employeeCode,
            },
          },
        });

        if (inviteErr || !inviteData?.properties?.action_link) {
          const msg =
            inviteErr?.message ??
            recoveryErr?.message ??
            'Unable to generate fresh activation link.';
          return {
            ok: false,
            userId: generatedUserId,
            providerName: provider.providerName,
            providerMessageId: null,
            isDuplicateEmail: false,
            errorMessage: msg,
          };
        }

        generatedUserId = generatedUserId ?? inviteData.user?.id ?? null;
        actionLink = inviteData.properties.action_link;
        hashedToken = inviteData.properties.hashed_token ?? null;
        verificationType = 'invite';
      }
    }

    // Prefer direct app activation URL with `token_hash` so links never fail on
    // Supabase Site URL mismatches, PKCE flow, or email-scanner GET prefetching.
    let finalActivationUrl = actionLink;
    if (hashedToken && input.redirectTo) {
      try {
        const directUrl = new URL(input.redirectTo);
        directUrl.searchParams.set('token_hash', hashedToken);
        directUrl.searchParams.set('type', verificationType);
        finalActivationUrl = directUrl.toString();
      } catch {
        finalActivationUrl = actionLink;
      }
    }

    const template = buildRegistrationApprovedEmail({
      employeeName: input.employeeName,
      employeeCode: input.employeeCode,
      email: normalizedEmail,
      phone: input.phone ?? null,
      designation: input.designation,
      roleName: input.roleName,
      department: input.department ?? null,
      divisionName: input.divisionName ?? null,
      depotName: input.depotName ?? null,
      approvedByName: input.approvedByName ?? null,
      approvedAt: input.approvedAt ?? new Date().toISOString(),
      activationUrl: finalActivationUrl,
    });

    const sendResult = await provider.send({
      channel: 'email',
      recipient: normalizedEmail,
      subject:
        notificationType === 'invitation_resent'
          ? `MSRTC Official Reminder: Activate Your Staff Account — ${input.employeeName} (${input.employeeCode})`
          : template.subject,
      bodyHtml: template.html,
      bodyText: template.text,
    });

    if (sendResult.status !== 'sent') {
      return {
        ok: false,
        userId: generatedUserId,
        providerName: sendResult.providerName,
        providerMessageId: null,
        isDuplicateEmail: false,
        errorMessage:
          sendResult.errorMessage ??
          `Transactional email provider (${sendResult.providerName}) failed to send activation email.`,
      };
    }

    return {
      ok: true,
      userId: generatedUserId,
      providerName: sendResult.providerName,
      providerMessageId: sendResult.providerMessageId,
      isDuplicateEmail: false,
      errorMessage: null,
    };
  }

  // Path B: Fallback to Supabase Auth Built-in Mailer when Brevo/Resend is not configured
  if (input.mode === 'initial_invite') {
    const { data: inviteData, error: inviteErr } =
      await adminClient.auth.admin.inviteUserByEmail(normalizedEmail, {
        redirectTo: input.redirectTo,
        data: {
          full_name: input.employeeName,
          employee_code: input.employeeCode,
        },
      });

    if (inviteErr || !inviteData.user) {
      const msg = inviteErr?.message ?? 'Failed to send invitation email via Supabase Auth.';
      const isDuplicateEmail = /already registered|already exists|duplicate/i.test(msg);
      return {
        ok: false,
        userId: null,
        providerName: 'supabase_auth',
        providerMessageId: null,
        isDuplicateEmail,
        errorMessage: msg,
      };
    }

    return {
      ok: true,
      userId: inviteData.user.id,
      providerName: 'supabase_auth',
      providerMessageId: null,
      isDuplicateEmail: false,
      errorMessage: null,
    };
  }

  // Resend fallback via Supabase Auth
  const { error: inviteErr } = await adminClient.auth.admin.inviteUserByEmail(normalizedEmail, {
    redirectTo: input.redirectTo,
    data: {
      full_name: input.employeeName,
      employee_code: input.employeeCode,
    },
  });

  if (inviteErr && input.userAuthClient) {
    const { error: fallbackErr } = await input.userAuthClient.auth.resetPasswordForEmail(
      normalizedEmail,
      { redirectTo: input.redirectTo }
    );
    if (fallbackErr) {
      return {
        ok: false,
        userId: input.existingUserId ?? null,
        providerName: 'supabase_auth',
        providerMessageId: null,
        isDuplicateEmail: false,
        errorMessage: fallbackErr.message || inviteErr.message,
      };
    }
  } else if (inviteErr) {
    return {
      ok: false,
      userId: input.existingUserId ?? null,
      providerName: 'supabase_auth',
      providerMessageId: null,
      isDuplicateEmail: false,
      errorMessage: inviteErr.message,
    };
  }

  return {
    ok: true,
    userId: input.existingUserId ?? null,
    providerName: 'supabase_auth',
    providerMessageId: null,
    isDuplicateEmail: false,
    errorMessage: null,
  };
}

export { getEmailProviderStatusSummary };
