import { getSupabaseClient } from './supabaseClient';
import type { BusLiveLocationRecord } from '../types/database';
import type {
  DriverDashboardPayload,
  DriverGpsConflictError,
  DriverGpsPublishInput,
  DriverIncidentCategory,
  DriverIncidentRecord,
  DriverVehicleInspectionRecord,
  VehicleInspectionChecklistInput,
  VehicleInspectionOverallStatus,
} from '../types/driver';

async function getDriverAccessToken(): Promise<string> {
  const client = getSupabaseClient();
  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Active driver session is required. Please sign in again.');
  }
  return token;
}

async function driverFetchJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = await getDriverAccessToken();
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
    const err = new Error(payload.error || 'Driver API request failed.') as Error & {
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

export function fetchDriverDashboard(): Promise<DriverDashboardPayload> {
  return driverFetchJson<DriverDashboardPayload>('/api/driver/dashboard');
}

export function startDriverTrip(tripId: string): Promise<{
  tripId: string;
  tripStatus: string;
  actualDeparture: string;
  message: string;
}> {
  return driverFetchJson(`/api/driver/trips/${encodeURIComponent(tripId)}/start`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function completeDriverTrip(tripId: string): Promise<{
  tripId: string;
  tripStatus: string;
  actualArrival: string;
  message: string;
}> {
  return driverFetchJson(`/api/driver/trips/${encodeURIComponent(tripId)}/complete`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function publishDriverLiveGpsPing(
  input: DriverGpsPublishInput
): Promise<
  | { ok: true; liveLocation: BusLiveLocationRecord }
  | { ok: false; conflict: DriverGpsConflictError }
> {
  try {
    const res = await driverFetchJson<{ liveLocation: BusLiveLocationRecord }>(
      `/api/driver/trips/${encodeURIComponent(input.tripId)}/gps`,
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
    if (typed.status === 409 && typed.code === 'GPS_SOURCE_ACTIVE_ON_CONDUCTOR') {
      return {
        ok: false,
        conflict: typed.payload as DriverGpsConflictError,
      };
    }
    throw err;
  }
}

export function submitDriverVehicleInspection(
  tripId: string,
  payload: VehicleInspectionChecklistInput & {
    overallStatus: VehicleInspectionOverallStatus;
    notes?: string | null;
  }
): Promise<{
  inspection: DriverVehicleInspectionRecord;
  message: string;
}> {
  return driverFetchJson(`/api/driver/trips/${encodeURIComponent(tripId)}/inspection`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchDriverIncidents(): Promise<{
  incidents: DriverIncidentRecord[];
  schemaPending: boolean;
}> {
  return driverFetchJson('/api/driver/incidents');
}

export function submitDriverIncident(payload: {
  category: DriverIncidentCategory;
  description: string;
  tripId?: string | null;
  severity?: 'low' | 'medium' | 'high' | 'critical';
  latitude?: number | null;
  longitude?: number | null;
  locationLabel?: string | null;
}): Promise<{ incident: DriverIncidentRecord; message: string }> {
  return driverFetchJson('/api/driver/incidents', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateDriverProfilePhone(phone: string | null): Promise<{
  phone: string | null;
  message: string;
}> {
  return driverFetchJson('/api/driver/profile', {
    method: 'PATCH',
    body: JSON.stringify({ phone }),
  });
}
