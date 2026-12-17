import {
  BookableBusServiceItem,
  BookingPaymentConfigStatus,
  BookingPaymentMode,
  ConfigurableCancellationRule,
  PassengerBookingRecord,
  PassengerSeatInput,
  SeatLockResponse,
  StaffReservationsWorkspaceSnapshot,
  TripSeatAvailabilitySnapshot,
} from '../types/booking';
import { LiveTripEvaluationInput } from '../types/liveEta';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';
import { buildBusSeatConfiguration } from './seatLayoutEngine';

// In-memory passenger session ID for seat locking during the active browser session
// (never persists sensitive credentials to localStorage)
let inMemoryBookingSessionId: string | null = null;

export function getPassengerBookingSessionId(): string {
  if (!inMemoryBookingSessionId) {
    const rand =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `pax-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    inMemoryBookingSessionId = `msrtc-pax-${rand}`;
  }
  return inMemoryBookingSessionId;
}

function isMissingPhase10Schema(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  const msg = (error.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    msg.includes('could not find the function') ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

export async function fetchBookingPaymentConfig(): Promise<BookingPaymentConfigStatus> {
  try {
    const res = await fetch('/api/bookings/payment-config');
    if (!res.ok) {
      throw new Error('Unable to check payment configuration.');
    }
    return (await res.json()) as BookingPaymentConfigStatus;
  } catch {
    return {
      mode: 'development_test',
      razorpayConfigured: false,
      razorpayKeyId: null,
      notice:
        'Live payment gateway is not configured. Bookings operate in clearly labelled Development / Test Mode.',
    };
  }
}

export async function searchBookableBusServices(
  fromStand: string,
  toStand: string,
  journeyDate: string
): Promise<{
  services: BookableBusServiceItem[];
  schemaPending: boolean;
}> {
  if (!isSupabaseConfigured) {
    return { services: [], schemaPending: false };
  }

  const client = getSupabaseClient();
  const { data, error } = await client.rpc('search_bookable_bus_services', {
    p_from_query: fromStand.trim(),
    p_to_query: toStand.trim(),
    p_journey_date: journeyDate,
  });

  if (error) {
    if (isMissingPhase10Schema(error)) {
      return { services: [], schemaPending: true };
    }
    throw new Error(error.message);
  }

  const list = Array.isArray(data) ? (data as BookableBusServiceItem[]) : [];
  return { services: list, schemaPending: false };
}

export async function fetchTripSeatAvailability(
  tripId: string
): Promise<TripSeatAvailabilitySnapshot> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured.');
  }

  const client = getSupabaseClient();
  const sessionId = getPassengerBookingSessionId();
  const { data, error } = await client.rpc('get_trip_seat_availability', {
    p_trip_id: tripId,
    p_holder_session_id: sessionId,
  });

  if (error) {
    throw new Error(error.message);
  }

  const payload = (data ?? {}) as Record<string, unknown>;
  if (!payload.ok) {
    throw new Error(String(payload.error ?? 'Unable to load seat availability for this trip.'));
  }

  const rawSeatConfig = (payload.seat_config ?? null) as Record<string, unknown> | null;
  const seatConfig = buildBusSeatConfiguration({
    rawConfig: rawSeatConfig ?? undefined,
    busTypeCode: payload.bus_type_code ? String(payload.bus_type_code) : null,
    busTypeName: payload.bus_type_name ? String(payload.bus_type_name) : null,
    totalSeats: typeof payload.total_seats === 'number' ? payload.total_seats : null,
  });

  return {
    tripId: String(payload.trip_id),
    tripCode: String(payload.trip_code),
    journeyDate: String(payload.journey_date),
    tripStatus: payload.trip_status as TripSeatAvailabilitySnapshot['tripStatus'],
    busRegistrationNumber: payload.bus_registration_number
      ? String(payload.bus_registration_number)
      : null,
    busTypeCode: payload.bus_type_code ? String(payload.bus_type_code) : null,
    busTypeName: payload.bus_type_name ? String(payload.bus_type_name) : null,
    depotName: String(payload.depot_name ?? 'MSRTC Depot'),
    routeName: String(payload.route_name ?? 'MSRTC Route'),
    totalSeats: seatConfig.totalSeats,
    seatConfig,
    bookedSeats: Array.isArray(payload.booked_seats)
      ? payload.booked_seats.map(String)
      : [],
    lockedByOtherSeats: Array.isArray(payload.locked_by_other_seats)
      ? payload.locked_by_other_seats.map(String)
      : [],
    lockedByMeSeats: Array.isArray(payload.locked_by_me_seats)
      ? payload.locked_by_me_seats.map(String)
      : [],
    myLockExpiresAt: payload.my_lock_expires_at
      ? String(payload.my_lock_expires_at)
      : null,
  };
}

export async function acquireTripSeatLocks(
  tripId: string,
  seatNumbers: string[]
): Promise<SeatLockResponse> {
  const res = await fetch('/api/bookings/locks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tripId,
      seatNumbers,
      holderSessionId: getPassengerBookingSessionId(),
    }),
  });
  const payload = (await res.json()) as SeatLockResponse;
  if (!res.ok) {
    return {
      ok: false,
      conflictSeats: payload.conflictSeats ?? [],
      error: payload.error ?? 'Unable to reserve selected seats.',
    };
  }
  return payload;
}

export async function releaseTripSeatLocks(
  tripId: string,
  seatNumbers?: string[]
): Promise<void> {
  await fetch('/api/bookings/locks', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tripId,
      holderSessionId: getPassengerBookingSessionId(),
      seatNumbers: seatNumbers ?? null,
    }),
  }).catch(() => undefined);
}

export interface CreatedPendingBookingResponse {
  booking: PassengerBookingRecord;
  paymentOrder: {
    mode: BookingPaymentMode;
    providerOrderId: string;
    amountInr: number | null;
    amountPaise: number | null;
    currency: string;
    razorpayKeyId: string | null;
    testOrderToken: string | null;
    isTestMode: boolean;
  };
}

export async function createPendingBooking(params: {
  tripId: string;
  boardingStopId: string;
  droppingStopId: string;
  contactMobile: string;
  contactEmail?: string;
  passengers: PassengerSeatInput[];
}): Promise<CreatedPendingBookingResponse> {
  const res = await fetch('/api/bookings/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...params,
      holderSessionId: getPassengerBookingSessionId(),
    }),
  });
  const payload = (await res.json()) as CreatedPendingBookingResponse & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error ?? 'Unable to create booking.');
  }
  return payload;
}

export async function verifyBookingPayment(params: {
  bookingId: string;
  providerOrderId: string;
  razorpayPaymentId?: string;
  razorpaySignature?: string;
  testOrderToken?: string;
}): Promise<PassengerBookingRecord> {
  const res = await fetch('/api/bookings/payments/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...params,
      holderSessionId: getPassengerBookingSessionId(),
    }),
  });
  const payload = (await res.json()) as { booking?: PassengerBookingRecord; error?: string };
  if (!res.ok || !payload.booking) {
    throw new Error(payload.error ?? 'Payment verification failed.');
  }
  return payload.booking;
}

export async function lookupPassengerBookings(params: {
  pnrNumber: string;
  contactMobile: string;
}): Promise<{
  schemaPending: boolean;
  bookings: PassengerBookingRecord[];
  cancellationRules: ConfigurableCancellationRule[];
}> {
  const res = await fetch('/api/bookings/lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = (await res.json()) as {
    schemaPending?: boolean;
    bookings?: PassengerBookingRecord[];
    cancellationRules?: ConfigurableCancellationRule[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(payload.error ?? 'Unable to find matching bookings.');
  }
  return {
    schemaPending: Boolean(payload.schemaPending),
    bookings: payload.bookings ?? [],
    cancellationRules: payload.cancellationRules ?? [],
  };
}

export async function cancelPassengerBooking(params: {
  pnrNumber: string;
  contactMobile: string;
  reason?: string;
}): Promise<PassengerBookingRecord> {
  const res = await fetch('/api/bookings/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = (await res.json()) as { booking?: PassengerBookingRecord; error?: string };
  if (!res.ok || !payload.booking) {
    throw new Error(payload.error ?? 'Unable to cancel booking.');
  }
  return payload.booking;
}

export async function fetchBookedTripLiveTracking(params: {
  pnrNumber: string;
  contactMobile: string;
}): Promise<LiveTripEvaluationInput> {
  const res = await fetch('/api/bookings/trip-tracking', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = (await res.json()) as {
    tripPayload?: LiveTripEvaluationInput;
    error?: string;
  };
  if (!res.ok || !payload.tripPayload) {
    throw new Error(payload.error ?? 'Unable to retrieve live tracking for this booking.');
  }
  return payload.tripPayload;
}

export async function fetchStaffReservationsSnapshot(): Promise<StaffReservationsWorkspaceSnapshot> {
  if (!isSupabaseConfigured) {
    return {
      fetchedAt: new Date().toISOString(),
      schemaPending: false,
      totalBookings: 0,
      confirmedBookings: 0,
      cancelledBookings: 0,
      totalBookedSeats: 0,
      trips: [],
      warnings: ['Supabase is not configured.'],
    };
  }

  const client = getSupabaseClient();
  const { data: sessionData } = await client.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) {
    throw new Error('Staff authentication session is required to view reservations.');
  }

  const res = await fetch('/api/bookings/staff/reservations', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const payload = (await res.json()) as StaffReservationsWorkspaceSnapshot & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error ?? 'Unable to load reservation manifests.');
  }
  return payload;
}

// In-memory recent bookings cache for seamless navigation from Ticket -> My Bookings
// during the current visit without writing sensitive passenger PII to localStorage.
const recentSessionBookings: PassengerBookingRecord[] = [];

export function rememberSessionBooking(booking: PassengerBookingRecord): void {
  const idx = recentSessionBookings.findIndex((b) => b.id === booking.id);
  if (idx >= 0) {
    recentSessionBookings[idx] = booking;
  } else {
    recentSessionBookings.unshift(booking);
  }
}

export function getSessionRememberedBookings(): PassengerBookingRecord[] {
  return [...recentSessionBookings];
}
