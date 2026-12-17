// =============================================================================
// WHERE IS MY LAL PARI — PHASE 2 NOTIFICATION ARCHITECTURE
// Provider-independent notification contracts (Email, In-App, future SMS/WhatsApp)
// =============================================================================

export type NotificationChannel = 'email' | 'in_app' | 'sms' | 'whatsapp';

export type EmailNotificationEventType =
  | 'registration_submitted'
  | 'registration_approved'
  | 'registration_rejected'
  | 'account_activated'
  | 'password_reset'
  | 'invitation_resent';

export type InAppNotificationType =
  | 'registration_submitted'
  | 'registration_assigned'
  | 'registration_escalated'
  | 'registration_approved'
  | 'registration_rejected'
  | 'account_activation_pending'
  | 'account_activated'
  | 'email_delivery_failed'
  | 'password_reset_initiated'
  | 'account_update';

export type EmailDeliveryStatus =
  | 'queued'
  | 'sent'
  | 'delivered'
  | 'failed'
  | 'provider_not_configured'
  | 'skipped_duplicate';

export interface RenderedEmailTemplate {
  eventType: EmailNotificationEventType;
  subject: string;
  html: string;
  text: string;
}

export interface EmailDispatchRequest {
  to: string;
  subject: string;
  html: string;
  text: string;
  eventType: EmailNotificationEventType;
  tags?: Record<string, string>;
}

export interface EmailProviderSendResult {
  status: EmailDeliveryStatus;
  providerName: string;
  providerMessageId: string | null;
  errorMessage: string | null;
  sentAt: string | null;
}

export interface ChannelDispatchPayload {
  channel: NotificationChannel;
  recipient: string;
  subject?: string;
  bodyText: string;
  bodyHtml?: string;
  metadata?: Record<string, string>;
}

export interface NotificationChannelProvider {
  readonly channel: NotificationChannel;
  readonly providerName: string;
  isConfigured(): boolean;
  send(payload: ChannelDispatchPayload): Promise<EmailProviderSendResult>;
}

export interface EmailProviderStatusSummary {
  activeProvider: 'resend' | 'brevo' | 'supabase_only';
  transactionalEmailConfigured: boolean;
  supabaseCustomSmtpConfirmed: boolean;
  fromAddressConfigured: boolean;
  fromAddressMasked: string | null;
  supportedFutureChannels: Array<{
    channel: 'sms' | 'whatsapp';
    status: 'architecture_ready_not_enabled';
  }>;
  warnings: string[];
}

export interface InAppNotificationInsert {
  recipientUserId: string;
  title: string;
  message: string;
  notificationType: InAppNotificationType;
  relatedRecordId?: string | null;
  relatedEntityType?: 'account_request' | 'profile' | 'email_delivery' | 'system' | null;
  actionPath?: string | null;
  metadata?: Record<string, unknown>;
}
