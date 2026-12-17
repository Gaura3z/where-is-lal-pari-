import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';
import type {
  MsrtcAuthorizationStatus,
  PilotChecklistStatus,
  PilotFeedbackCategory,
  PilotFeedbackTriageStatus,
  PilotIncidentCategory,
  PilotIncidentSeverity,
  PilotIncidentStatus,
  PilotOperationalMode,
  PilotPublicStatus,
  PilotWorkspaceResponse,
} from '../types/pilot';

async function getOptionalAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (isSupabaseConfigured) {
    const supabase = getSupabaseClient();
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) {
      headers.Authorization = `Bearer ${data.session.access_token}`;
    }
  }
  return headers;
}

async function getRequiredAuthHeaders(): Promise<Record<string, string>> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase client is not configured.');
  }
  const supabase = getSupabaseClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Active MSRTC staff session is required.');
  }
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function fetchPilotPublicStatus(): Promise<PilotPublicStatus> {
  const res = await fetch('/api/pilot/public-status', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error('Unable to load pilot status.');
  }
  return (await res.json()) as PilotPublicStatus;
}

export async function submitPilotFeedback(payload: {
  category: PilotFeedbackCategory;
  description: string;
  relatedBusNumber?: string;
  relatedTripId?: string;
  routeLabel?: string;
  reporterContact?: string;
  languageCode?: string;
}): Promise<{ id: string; feedbackCode: string; message: string }> {
  const headers = await getOptionalAuthHeaders();
  const res = await fetch('/api/pilot/feedback', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    id?: string;
    feedbackCode?: string;
    message?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error ?? 'Failed to submit pilot feedback.');
  }
  return {
    id: data.id ?? '',
    feedbackCode: data.feedbackCode ?? '',
    message: data.message ?? 'Feedback submitted.',
  };
}

export async function logPilotClientEvent(payload: {
  eventType: 'bus_search' | 'app_error' | 'gps_failure';
  sourceModule: string;
  message: string;
  resultCount?: number;
}): Promise<void> {
  try {
    await fetch('/api/pilot/client-event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-blocking analytics call
  }
}

export async function fetchPilotWorkspace(): Promise<PilotWorkspaceResponse> {
  const headers = await getRequiredAuthHeaders();
  const res = await fetch('/api/pilot/workspace', {
    method: 'GET',
    headers,
  });
  const data = (await res.json()) as PilotWorkspaceResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? 'Unable to load Pilot Deployment workspace.');
  }
  return data;
}

export async function updatePilotConfig(payload: {
  pilotName?: string;
  depotId?: string;
  depotLocation?: string;
  operationalMode?: PilotOperationalMode;
  msrtcAuthorizationStatus?: MsrtcAuthorizationStatus;
  msrtcAuthorizationReference?: string;
  supportContactName?: string;
  supportContactPhone?: string;
  supportContactEmail?: string;
  backupScheduleDescription?: string;
  recoveryRtoMinutes?: number;
  recoveryRpoMinutes?: number;
  retentionTripsDays?: number;
  retentionBookingsDays?: number;
  retentionLogsDays?: number;
}): Promise<void> {
  const headers = await getRequiredAuthHeaders();
  const res = await fetch('/api/pilot/config', {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? 'Unable to update pilot configuration.');
  }
}

export async function triagePilotFeedback(
  feedbackId: string,
  payload: {
    triageStatus: PilotFeedbackTriageStatus;
    category?: PilotFeedbackCategory;
    adminNotes?: string;
    convertToIncident?: boolean;
  }
): Promise<{ createdIncidentCode?: string | null }> {
  const headers = await getRequiredAuthHeaders();
  const res = await fetch(`/api/pilot/feedback/${encodeURIComponent(feedbackId)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    createdIncidentCode?: string | null;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error ?? 'Unable to update feedback record.');
  }
  return data;
}

export async function createPilotIncident(payload: {
  category: PilotIncidentCategory;
  title: string;
  description: string;
  relatedBusNumber?: string;
  severity: PilotIncidentSeverity;
  assignedOfficerId?: string;
}): Promise<{ id: string; incidentCode: string }> {
  const headers = await getRequiredAuthHeaders();
  const res = await fetch('/api/pilot/incidents', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    id?: string;
    incidentCode?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error ?? 'Unable to create pilot incident.');
  }
  return { id: data.id ?? '', incidentCode: data.incidentCode ?? '' };
}

export async function updatePilotIncident(
  incidentId: string,
  payload: {
    status: PilotIncidentStatus;
    severity?: PilotIncidentSeverity;
    assignedOfficerId?: string | null;
    resolutionNotes?: string;
  }
): Promise<void> {
  const headers = await getRequiredAuthHeaders();
  const res = await fetch(`/api/pilot/incidents/${encodeURIComponent(incidentId)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? 'Unable to update pilot incident.');
  }
}

export async function updatePilotChecklistItem(
  itemKey: string,
  payload: {
    status: PilotChecklistStatus;
    notes?: string;
  }
): Promise<void> {
  const headers = await getRequiredAuthHeaders();
  const res = await fetch(`/api/pilot/checklist/${encodeURIComponent(itemKey)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? 'Unable to update pilot checklist item.');
  }
}

export async function recordPilotBackupVerification(note?: string): Promise<void> {
  const headers = await getRequiredAuthHeaders();
  const res = await fetch('/api/pilot/backup-check', {
    method: 'POST',
    headers,
    body: JSON.stringify({ note }),
  });
  const data = (await res.json()) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? 'Unable to record backup verification check.');
  }
}
