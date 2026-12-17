import { getSupabaseClient } from './supabaseClient';
import type { BusLiveLocationRecord, TripStopEventRecord } from '../types/database';
import type {
  ConductorDashboardPayload,
  ConductorGpsConflictError,
  ConductorGpsPublishInput,
  ConductorIncidentCategory,
  ConductorIncidentRecord,
  ConductorTicketVerificationResult,
  ConductorTripBoardingPayload,
  PassengerBoardingState,
} from '../types/conductor';

async function getConductorAccessToken(): Promise<string> {
  const client = getSupabaseClient();
  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Active conductor session is required. Please sign in again.');
  }
  return token;
}

async function conductorFetchJson<T>(
  url: string,
  init: RequestInit = {}
): Promise<T> {
  const token = await getConductorAccessToken();
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });

  const payload = (await response.json().catch(() => ({}))) as T & {
    error?: string;
    code?: string;
  };

  if (!response.ok) {
    const err = new Error(payload.error || 'Conductor API request failed.') as Error & {
      status?: number;
      code?: string;
      payload?: unknown;
    };
    err.status = response.status;
    err.code = payload.code;
    err.payload = payload;
    throw err;
  }

  return payload;
}

export function fetchConductorDashboard(): Promise<ConductorDashboardPayload> {
  return conductorFetchJson<ConductorDashboardPayload>('/api/conductor/dashboard');
}

export function startConductorTrip(tripId: string): Promise<{
  tripId: string;
  tripStatus: string;
  actualDeparture: string;
  message: string;
}> {
  return conductorFetchJson(`/api/conductor/trips/${encodeURIComponent(tripId)}/start`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function completeConductorTrip(tripId: string): Promise<{
  tripId: string;
  tripStatus: string;
  actualArrival: string;
  message: string;
}> {
  return conductorFetchJson(`/api/conductor/trips/${encodeURIComponent(tripId)}/complete`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function markConductorBusStandEvent(
  tripId: string,
  routeStopId: string,
  eventType: 'arrived' | 'departed'
): Promise<{ event: TripStopEventRecord; message: string }> {
  return conductorFetchJson(
    `/api/conductor/trips/${encodeURIComponent(tripId)}/stops/${encodeURIComponent(routeStopId)}`,
    {
      method: 'POST',
      body: JSON.stringify({ eventType }),
    }
  );
}

export async function publishConductorGpsPing(
  input: ConductorGpsPublishInput
): Promise<
  | { ok: true; liveLocation: BusLiveLocationRecord }
  | { ok: false; conflict: ConductorGpsConflictError }
> {
  try {
    const res = await conductorFetchJson<{ liveLocation: BusLiveLocationRecord }>(
      `/api/conductor/trips/${encodeURIComponent(input.tripId)}/gps`,
      {
        method: 'POST',
        body: JSON.stringify({
          latitude: input.latitude,
          longitude: input.longitude,
          accuracyMeters: input.accuracyMeters,
          speedKmph: input.speedKmph,
          headingDeg: input.headingDeg,
          gpsRecordedAt: input.gpsRecordedAt,
          trackingState: input.trackingState,
          takeOverSource: Boolean(input.takeOverSource),
        }),
      }
    );
    return { ok: true, liveLocation: res.liveLocation };
  } catch (err) {
    const typed = err as Error & { status?: number; code?: string; payload?: unknown };
    if (typed.status === 409 && typed.code === 'GPS_SOURCE_ACTIVE_ON_DRIVER') {
      return {
        ok: false,
        conflict: typed.payload as ConductorGpsConflictError,
      };
    }
    throw err;
  }
}

export function fetchConductorTripBoarding(
  tripId: string
): Promise<ConductorTripBoardingPayload> {
  return conductorFetchJson<ConductorTripBoardingPayload>(
    `/api/conductor/trips/${encodeURIComponent(tripId)}/boarding`
  );
}

export function verifyConductorPassengerTicket(
  tripId: string,
  code: string
): Promise<ConductorTicketVerificationResult> {
  return conductorFetchJson<ConductorTicketVerificationResult>(
    `/api/conductor/trips/${encodeURIComponent(tripId)}/boarding/verify`,
    {
      method: 'POST',
      body: JSON.stringify({ code }),
    }
  );
}

export function updateConductorPassengerBoarding(
  tripId: string,
  passengerId: string,
  boardingStatus: PassengerBoardingState
): Promise<{
  passengerId: string;
  boardingStatus: PassengerBoardingState;
  boardedAt: string | null;
}> {
  return conductorFetchJson(
    `/api/conductor/trips/${encodeURIComponent(tripId)}/boarding/${encodeURIComponent(passengerId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ boardingStatus }),
    }
  );
}

export function fetchConductorIncidents(): Promise<{
  incidents: ConductorIncidentRecord[];
  schemaPending: boolean;
}> {
  return conductorFetchJson('/api/conductor/incidents');
}

export function submitConductorIncident(payload: {
  category: ConductorIncidentCategory;
  description: string;
  tripId?: string | null;
  severity?: 'low' | 'medium' | 'high' | 'critical';
  latitude?: number | null;
  longitude?: number | null;
  locationLabel?: string | null;
}): Promise<{ incident: ConductorIncidentRecord; message: string }> {
  return conductorFetchJson('/api/conductor/incidents', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateConductorProfilePhone(phone: string | null): Promise<{
  phone: string | null;
  message: string;
}> {
  return conductorFetchJson('/api/conductor/profile', {
    method: 'PATCH',
    body: JSON.stringify({ phone }),
  });
}
