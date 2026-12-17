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

export type EmailNotificationEventType =
  | 'registration_submitted'
  | 'registration_approved'
  | 'registration_rejected'
  | 'account_activated'
  | 'password_reset'
  | 'invitation_resent';

export interface StaffNotificationRecord {
  id: string;
  recipient_user_id: string;
  title: string;
  message: string;
  notification_type: InAppNotificationType;
  channel: 'in_app' | 'email' | 'sms' | 'whatsapp';
  related_record_id: string | null;
  related_entity_type: string | null;
  action_path: string | null;
  metadata: Record<string, unknown>;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface EmailDeliveryLogRecord {
  id: string;
  recipient_email: string;
  recipient_user_id: string | null;
  notification_type: EmailNotificationEventType;
  channel: 'email' | 'sms' | 'whatsapp';
  provider_name: string;
  related_registration_id: string | null;
  delivery_status: EmailDeliveryStatus;
  provider_message_id: string | null;
  error_message: string | null;
  attempt_number: number;
  triggered_by: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  sent_at: string | null;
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

export interface StaffNotificationsResponse {
  notifications: StaffNotificationRecord[];
  unreadCount: number;
  migrationPending: boolean;
  providerStatus: EmailProviderStatusSummary | null;
}

export interface EmailDeliveryLogsResponse {
  logs: EmailDeliveryLogRecord[];
  summary: {
    total: number;
    sent: number;
    failed: number;
    providerNotConfigured: number;
  };
  providerStatus: EmailProviderStatusSummary;
  migrationPending: boolean;
}

export interface EmailTemplatePreviewItem {
  eventType: EmailNotificationEventType;
  label: string;
  subject: string;
  html: string;
}
