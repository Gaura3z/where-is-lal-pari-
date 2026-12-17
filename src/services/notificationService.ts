import { getSupabaseClient } from './supabaseClient';
import type {
  EmailDeliveryLogsResponse,
  EmailTemplatePreviewItem,
  EmailProviderStatusSummary,
  StaffNotificationsResponse,
} from '../types/notifications';

async function getAccessToken(): Promise<string> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase client is not configured.');
  }
  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Active staff authentication session is required.');
  }
  return token;
}

export async function fetchMyNotifications(limit = 40): Promise<StaffNotificationsResponse> {
  const token = await getAccessToken();
  const response = await fetch(`/api/notifications?limit=${encodeURIComponent(String(limit))}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });

  const payload = (await response.json().catch(() => ({}))) as Partial<StaffNotificationsResponse> & {
    error?: string;
  };

  if (!response.ok) {
    throw new Error(payload.error || 'Unable to load notifications.');
  }

  return {
    notifications: payload.notifications ?? [],
    unreadCount: payload.unreadCount ?? 0,
    migrationPending: Boolean(payload.migrationPending),
    providerStatus: payload.providerStatus ?? null,
  };
}

export async function markNotificationAsRead(notificationId: string): Promise<void> {
  const token = await getAccessToken();
  const response = await fetch(
    `/api/notifications/${encodeURIComponent(notificationId)}/read`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    }
  );

  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error || 'Unable to mark notification as read.');
  }
}

export async function markAllNotificationsAsRead(): Promise<void> {
  const token = await getAccessToken();
  const response = await fetch('/api/notifications/mark-all-read', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error || 'Unable to mark all notifications as read.');
  }
}

export async function fetchEmailDeliveryLogs(limit = 100): Promise<EmailDeliveryLogsResponse> {
  const token = await getAccessToken();
  const response = await fetch(
    `/api/notifications/delivery-logs?limit=${encodeURIComponent(String(limit))}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    }
  );

  const payload = (await response.json().catch(() => ({}))) as Partial<EmailDeliveryLogsResponse> & {
    error?: string;
  };

  if (!response.ok) {
    throw new Error(payload.error || 'Unable to load email delivery logs.');
  }

  return {
    logs: payload.logs ?? [],
    summary: payload.summary ?? { total: 0, sent: 0, failed: 0, providerNotConfigured: 0 },
    providerStatus: payload.providerStatus as EmailProviderStatusSummary,
    migrationPending: Boolean(payload.migrationPending),
  };
}

export async function fetchEmailTemplatePreviews(): Promise<{
  templates: EmailTemplatePreviewItem[];
  providerStatus: EmailProviderStatusSummary;
}> {
  const token = await getAccessToken();
  const response = await fetch('/api/notifications/templates-preview', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });

  const payload = (await response.json().catch(() => ({}))) as {
    templates?: EmailTemplatePreviewItem[];
    providerStatus?: EmailProviderStatusSummary;
    error?: string;
  };

  if (!response.ok) {
    throw new Error(payload.error || 'Unable to load email template previews.');
  }

  return {
    templates: payload.templates ?? [],
    providerStatus: payload.providerStatus as EmailProviderStatusSummary,
  };
}

export async function resendRegistrationInvitation(requestId: string): Promise<{
  status: string;
  emailDeliveryStatus?: string;
  message: string;
}> {
  const token = await getAccessToken();
  const response = await fetch('/api/notifications/resend-invitation', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ requestId }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    status?: string;
    emailDeliveryStatus?: string;
    message?: string;
    error?: string;
  };

  if (!response.ok) {
    throw new Error(payload.error || 'Unable to resend activation invitation.');
  }

  return {
    status: payload.status ?? 'invited',
    emailDeliveryStatus: payload.emailDeliveryStatus,
    message: payload.message ?? 'Activation invitation resent.',
  };
}

export async function notifyRegistrationSubmittedServer(
  requestId: string,
  employeeCode: string
): Promise<void> {
  try {
    await fetch('/api/notifications/registration-submitted', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ requestId, employeeCode }),
    });
  } catch {
    // Non-blocking: registration record is already persisted in Supabase
  }
}

export async function notifyAccountActivatedServer(accessToken: string): Promise<void> {
  try {
    await fetch('/api/notifications/account-activated', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({}),
    });
  } catch {
    // Non-blocking: activation state is already persisted in PostgreSQL
  }
}
