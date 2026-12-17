// =============================================================================
// WHERE IS MY LAL PARI — PROVIDER-INDEPENDENT NOTIFICATION PROVIDERS
//
// Supports:
//   - Resend HTTPS API (server secret RESEND_API_KEY)
//   - Brevo Transactional SMTP/API (server secret BREVO_API_KEY)
//   - Supabase Auth Mailer (for inviteUserByEmail & resetPasswordForEmail)
//   - Channel-agnostic stubs for future SMS & WhatsApp adapters (not active yet)
//
// Security:
//   - NEVER reads credentials from frontend or hardcodes API keys.
//   - NEVER claims an email was sent if provider is unconfigured or returns error.
// =============================================================================

import type {
  ChannelDispatchPayload,
  EmailProviderSendResult,
  EmailProviderStatusSummary,
  NotificationChannelProvider,
} from './types.ts';

function readEnv(key: string): string {
  return (process.env[key] ?? '').trim();
}

function getSenderConfig() {
  const fromAddress = readEnv('EMAIL_FROM_ADDRESS');
  const fromName = readEnv('EMAIL_FROM_NAME') || 'MSRTC — Where Is My Lal Pari';
  return { fromAddress, fromName };
}

function maskEmailAddress(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible = local.slice(0, Math.min(3, local.length));
  return `${visible}***@${domain}`;
}

export class ResendEmailProvider implements NotificationChannelProvider {
  readonly channel = 'email' as const;
  readonly providerName = 'resend';

  isConfigured(): boolean {
    return Boolean(readEnv('RESEND_API_KEY') && getSenderConfig().fromAddress);
  }

  async send(payload: ChannelDispatchPayload): Promise<EmailProviderSendResult> {
    const apiKey = readEnv('RESEND_API_KEY');
    const { fromAddress, fromName } = getSenderConfig();

    if (!apiKey || !fromAddress) {
      return {
        status: 'provider_not_configured',
        providerName: this.providerName,
        providerMessageId: null,
        errorMessage:
          'Resend email provider is not fully configured (RESEND_API_KEY and EMAIL_FROM_ADDRESS are required).',
        sentAt: null,
      };
    }

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: `${fromName} <${fromAddress}>`,
          to: [payload.recipient],
          subject: payload.subject ?? 'MSRTC Notification',
          html: payload.bodyHtml ?? payload.bodyText,
          text: payload.bodyText,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        id?: string;
        message?: string;
        error?: { message?: string };
      };

      if (!response.ok) {
        return {
          status: 'failed',
          providerName: this.providerName,
          providerMessageId: null,
          errorMessage:
            data.message || data.error?.message || `Resend returned HTTP ${response.status}.`,
          sentAt: null,
        };
      }

      return {
        status: 'sent',
        providerName: this.providerName,
        providerMessageId: data.id ?? null,
        errorMessage: null,
        sentAt: new Date().toISOString(),
      };
    } catch (err) {
      return {
        status: 'failed',
        providerName: this.providerName,
        providerMessageId: null,
        errorMessage:
          err instanceof Error ? err.message : 'Network error communicating with Resend API.',
        sentAt: null,
      };
    }
  }
}

export class BrevoEmailProvider implements NotificationChannelProvider {
  readonly channel = 'email' as const;
  readonly providerName = 'brevo';

  isConfigured(): boolean {
    return Boolean(readEnv('BREVO_API_KEY') && getSenderConfig().fromAddress);
  }

  async send(payload: ChannelDispatchPayload): Promise<EmailProviderSendResult> {
    const apiKey = readEnv('BREVO_API_KEY');
    const { fromAddress, fromName } = getSenderConfig();

    if (!apiKey || !fromAddress) {
      return {
        status: 'provider_not_configured',
        providerName: this.providerName,
        providerMessageId: null,
        errorMessage:
          'Brevo email provider is not fully configured (BREVO_API_KEY and EMAIL_FROM_ADDRESS are required).',
        sentAt: null,
      };
    }

    try {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { name: fromName, email: fromAddress },
          to: [{ email: payload.recipient }],
          subject: payload.subject ?? 'MSRTC Notification',
          htmlContent: payload.bodyHtml ?? payload.bodyText,
          textContent: payload.bodyText,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        messageId?: string;
        message?: string;
      };

      if (!response.ok) {
        return {
          status: 'failed',
          providerName: this.providerName,
          providerMessageId: null,
          errorMessage: data.message || `Brevo returned HTTP ${response.status}.`,
          sentAt: null,
        };
      }

      return {
        status: 'sent',
        providerName: this.providerName,
        providerMessageId: data.messageId ?? null,
        errorMessage: null,
        sentAt: new Date().toISOString(),
      };
    } catch (err) {
      return {
        status: 'failed',
        providerName: this.providerName,
        providerMessageId: null,
        errorMessage:
          err instanceof Error ? err.message : 'Network error communicating with Brevo API.',
        sentAt: null,
      };
    }
  }
}

export class UnconfiguredTransactionalEmailProvider implements NotificationChannelProvider {
  readonly channel = 'email' as const;
  readonly providerName = 'supabase_only';

  isConfigured(): boolean {
    return false;
  }

  async send(): Promise<EmailProviderSendResult> {
    return {
      status: 'provider_not_configured',
      providerName: this.providerName,
      providerMessageId: null,
      errorMessage:
        'Custom transactional email provider (Resend or Brevo) is not configured yet. Configure RESEND_API_KEY or BREVO_API_KEY + EMAIL_FROM_ADDRESS to dispatch non-Auth lifecycle emails.',
      sentAt: null,
    };
  }
}

/**
 * Future channel placeholder adapters (architecture-ready, NOT active in Phase 2).
 */
export class FutureSmsProviderStub implements NotificationChannelProvider {
  readonly channel = 'sms' as const;
  readonly providerName = 'sms_not_enabled';

  isConfigured(): boolean {
    return false;
  }

  async send(): Promise<EmailProviderSendResult> {
    return {
      status: 'provider_not_configured',
      providerName: this.providerName,
      providerMessageId: null,
      errorMessage: 'SMS notification channel is planned for a future phase and is not enabled yet.',
      sentAt: null,
    };
  }
}

export class FutureWhatsAppProviderStub implements NotificationChannelProvider {
  readonly channel = 'whatsapp' as const;
  readonly providerName = 'whatsapp_not_enabled';

  isConfigured(): boolean {
    return false;
  }

  async send(): Promise<EmailProviderSendResult> {
    return {
      status: 'provider_not_configured',
      providerName: this.providerName,
      providerMessageId: null,
      errorMessage:
        'WhatsApp notification channel is planned for a future phase and is not enabled yet.',
      sentAt: null,
    };
  }
}

export function resolveTransactionalEmailProvider(): NotificationChannelProvider {
  const configured = readEnv('EMAIL_PROVIDER').toLowerCase();
  const resend = new ResendEmailProvider();
  const brevo = new BrevoEmailProvider();

  if (configured === 'resend') {
    return resend;
  }
  if (configured === 'brevo') {
    return brevo;
  }
  // Auto-detect if a provider key is set even when EMAIL_PROVIDER wasn't explicitly changed
  if (resend.isConfigured()) {
    return resend;
  }
  if (brevo.isConfigured()) {
    return brevo;
  }

  return new UnconfiguredTransactionalEmailProvider();
}

export function getEmailProviderStatusSummary(): EmailProviderStatusSummary {
  const provider = resolveTransactionalEmailProvider();
  const { fromAddress } = getSenderConfig();
  const supabaseCustomSmtpConfirmed =
    readEnv('SMTP_CONFIGURED_IN_SUPABASE').toLowerCase() === 'true';

  const activeProvider =
    provider.providerName === 'resend'
      ? 'resend'
      : provider.providerName === 'brevo'
        ? 'brevo'
        : 'supabase_only';

  const transactionalEmailConfigured = provider.isConfigured();
  const warnings: string[] = [];

  if (!supabaseCustomSmtpConfirmed) {
    warnings.push(
      'Supabase Auth Custom SMTP is not marked as configured (SMTP_CONFIGURED_IN_SUPABASE=true). Supabase built-in email delivery has strict hourly rate limits and is intended for testing only — configure Resend or Brevo SMTP in Supabase Authentication settings before full staff rollout.'
    );
  }

  if (!transactionalEmailConfigured) {
    warnings.push(
      'Transactional lifecycle email provider (Resend or Brevo) is not configured. Account activation invitations and password resets use Supabase Auth, while Registration Submitted, Registration Rejected, and Account Activated emails are recorded as "provider_not_configured" until RESEND_API_KEY or BREVO_API_KEY and EMAIL_FROM_ADDRESS are set.'
    );
  }

  return {
    activeProvider,
    transactionalEmailConfigured,
    supabaseCustomSmtpConfirmed,
    fromAddressConfigured: Boolean(fromAddress),
    fromAddressMasked: fromAddress ? maskEmailAddress(fromAddress) : null,
    supportedFutureChannels: [
      { channel: 'sms', status: 'architecture_ready_not_enabled' },
      { channel: 'whatsapp', status: 'architecture_ready_not_enabled' },
    ],
    warnings,
  };
}
