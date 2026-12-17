import crypto from 'node:crypto';
import express, { type Request, type Response, type Router } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildBusSeatConfiguration,
  DEFAULT_CONFIGURABLE_CANCELLATION_RULES,
  evaluateConfigurableCancellation,
  validatePassengerBookingDetails,
} from '../src/services/seatLayoutEngine.ts';
import type {
  BookingPaymentMode,
  BookingStatus,
  ConfigurableCancellationRule,
  PassengerBookingRecord,
  PassengerGender,
  PassengerSeatInput,
  StaffReservationsWorkspaceSnapshot,
  StaffTripReservationSummary,
} from '../src/types/booking.ts';
import {
  enforceRateLimit,
  SlidingWindowRateLimiter,
} from './security/rateLimiter.ts';

const bookingLookupLimiter = new SlidingWindowRateLimiter(30, 5 * 60_000);
const bookingCancelLimiter = new SlidingWindowRateLimiter(15, 5 * 60_000);
const ticketVerifyLimiter = new SlidingWindowRateLimiter(60, 5 * 60_000);
const tripTrackingLimiter = new SlidingWindowRateLimiter(45, 5 * 60_000);

interface BookingRouterDeps {
  getClients: () => {
    userAuthClient: SupabaseClient;
    adminClient: SupabaseClient;
  } | null;
  extractBearerToken: (req: Request) => string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MOBILE_REGEX = /^[6-9]\d{9}$/;
const PNR_REGEX = /^MSRTC-[A-Z0-9]{6,12}$/;
const SEAT_REGEX = /^[A-Z0-9]{1,6}$/;
const ALLOWED_STAFF_ROLES = new Set([
  'corporation',
  'division',
  'depot_manager',
  'depot_operations',
]);

// Ephemeral fallback signing key when TICKET_SIGNING_SECRET is not set in server process.env
const IN_MEMORY_SIGNING_FALLBACK = crypto.randomBytes(32).toString('hex');

function getTicketSigningSecret(): string {
  const fromEnv = (process.env.TICKET_SIGNING_SECRET ?? '').trim();
  return fromEnv.length >= 16 ? fromEnv : IN_MEMORY_SIGNING_FALLBACK;
}

function getRazorpayConfig(): {
  configured: boolean;
  keyId: string | null;
  keySecret: string | null;
} {
  const keyId = (process.env.RAZORPAY_KEY_ID ?? '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET ?? '').trim();
  if (keyId && keySecret) {
    return { configured: true, keyId, keySecret };
  }
  return { configured: false, keyId: null, keySecret: null };
}

function timingSafeHexEquals(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

/**
 * Cryptographic HMAC-SHA256 verification for Razorpay payments.
 * Never trusts client-claimed payment status without constant-time HMAC check.
 */
export function verifyRazorpayPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecret: string;
}): boolean {
  if (!params.orderId || !params.paymentId || !params.signature || !params.keySecret) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', params.keySecret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest('hex');
  return timingSafeHexEquals(expected, params.signature.trim());
}

/**
 * Generates an opaque, HMAC-signed ticket verification token for QR codes.
 * Strictly contains ZERO sensitive personal information (no phone, age, or name).
 */
export function createTicketVerificationPayload(pnrNumber: string, bookingId: string): {
  verificationCode: string;
  qrPayload: string;
} {
  const sig = crypto
    .createHmac('sha256', getTicketSigningSecret())
    .update(`msrtc-ticket-v1|${pnrNumber}|${bookingId}`)
    .digest('hex')
    .slice(0, 20)
    .toUpperCase();
  const verificationCode = `MSRTC-TKT-${pnrNumber.replace(/^MSRTC-/, '')}-${sig}`;
  return {
    verificationCode,
    qrPayload: `MSRTC:V1:${verificationCode}`,
  };
}

export function verifyTicketQrPayload(
  verificationCode: string,
  pnrNumber: string,
  bookingId: string
): boolean {
  const expected = createTicketVerificationPayload(pnrNumber, bookingId).verificationCode;
  return timingSafeHexEquals(expected, verificationCode.trim());
}

function signTestOrderToken(bookingId: string, orderId: string): string {
  return crypto
    .createHmac('sha256', getTicketSigningSecret())
    .update(`msrtc-dev-test-order|${bookingId}|${orderId}`)
    .digest('hex');
}

function generatePnrNumber(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let suffix = '';
  for (let i = 0; i < 8; i += 1) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `MSRTC-${suffix}`;
}

function maskMobileNumber(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');
  if (digits.length < 4) return '******';
  return `${'X'.repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}

function isMissingPhase10TableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  const msg = (error.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

/**
 * In-memory atomic seat-lock coordinator exported for concurrency & expiry testing
 * and server-side race protection alongside PostgreSQL pg_advisory_xact_lock.
 */
export class ServerSeatLockCoordinator {
  private readonly locks = new Map<
    string,
    { holderSessionId: string; lockToken: string; expiresAtMs: number }
  >();
  private readonly booked = new Set<string>();

  private key(tripId: string, seatNumber: string): string {
    return `${tripId}::${seatNumber}`;
  }

  purgeExpired(nowMs: number = Date.now()): number {
    let purged = 0;
    for (const [k, entry] of this.locks.entries()) {
      if (entry.expiresAtMs <= nowMs) {
        this.locks.delete(k);
        purged += 1;
      }
    }
    return purged;
  }

  acquireLocks(params: {
    tripId: string;
    seatNumbers: string[];
    holderSessionId: string;
    ttlSeconds?: number;
    nowMs?: number;
  }): {
    ok: boolean;
    lockToken?: string;
    expiresAtIso?: string;
    conflictSeats?: string[];
  } {
    const nowMs = params.nowMs ?? Date.now();
    this.purgeExpired(nowMs);

    const conflicts: string[] = [];
    for (const seat of params.seatNumbers) {
      const k = this.key(params.tripId, seat);
      if (this.booked.has(k)) {
        conflicts.push(seat);
        continue;
      }
      const existing = this.locks.get(k);
      if (existing && existing.holderSessionId !== params.holderSessionId && existing.expiresAtMs > nowMs) {
        conflicts.push(seat);
      }
    }

    if (conflicts.length > 0) {
      return { ok: false, conflictSeats: conflicts };
    }

    const ttlMs = Math.max(5_000, Math.min((params.ttlSeconds ?? 480) * 1000, 900_000));
    const expiresAtMs = nowMs + ttlMs;
    const lockToken = crypto.randomBytes(16).toString('hex');

    // Release prior seats held by same session on this trip that are no longer selected
    for (const [k, entry] of this.locks.entries()) {
      if (
        k.startsWith(`${params.tripId}::`) &&
        entry.holderSessionId === params.holderSessionId &&
        !params.seatNumbers.includes(k.split('::')[1])
      ) {
        this.locks.delete(k);
      }
    }

    for (const seat of params.seatNumbers) {
      this.locks.set(this.key(params.tripId, seat), {
        holderSessionId: params.holderSessionId,
        lockToken,
        expiresAtMs,
      });
    }

    return {
      ok: true,
      lockToken,
      expiresAtIso: new Date(expiresAtMs).toISOString(),
    };
  }

  confirmSeats(params: {
    tripId: string;
    seatNumbers: string[];
    holderSessionId: string;
    nowMs?: number;
  }): { ok: boolean; error?: string } {
    const nowMs = params.nowMs ?? Date.now();
    this.purgeExpired(nowMs);

    for (const seat of params.seatNumbers) {
      const k = this.key(params.tripId, seat);
      if (this.booked.has(k)) {
        return { ok: false, error: `Seat ${seat} is already booked.` };
      }
      const lock = this.locks.get(k);
      if (!lock || lock.holderSessionId !== params.holderSessionId || lock.expiresAtMs <= nowMs) {
        return { ok: false, error: `Reservation hold expired for seat ${seat}.` };
      }
    }

    for (const seat of params.seatNumbers) {
      const k = this.key(params.tripId, seat);
      this.locks.delete(k);
      this.booked.add(k);
    }
    return { ok: true };
  }

  releaseBookedSeats(tripId: string, seatNumbers: string[]): void {
    for (const seat of seatNumbers) {
      this.booked.delete(this.key(tripId, seat));
    }
  }
}

async function hydrateBookingRecord(
  adminClient: SupabaseClient,
  bookingRow: Record<string, unknown>
): Promise<PassengerBookingRecord> {
  const bookingId = String(bookingRow.id);
  const tripId = String(bookingRow.trip_id);
  const routeId = String(bookingRow.route_id);
  const depotId = String(bookingRow.depot_id);
  const busId = bookingRow.bus_id ? String(bookingRow.bus_id) : null;

  const [passengersRes, cancellationRes, tripRes, routeRes, depotRes, busRes] = await Promise.all([
    adminClient
      .from('booking_passengers')
      .select('id, seat_number, full_name, age, gender, passenger_status')
      .eq('booking_id', bookingId)
      .order('seat_number', { ascending: true }),
    adminClient
      .from('booking_cancellations')
      .select('*')
      .eq('booking_id', bookingId)
      .maybeSingle(),
    adminClient
      .from('trips')
      .select('trip_code, scheduled_departure, scheduled_arrival, trip_status')
      .eq('id', tripId)
      .maybeSingle(),
    adminClient
      .from('routes')
      .select('route_code, route_name')
      .eq('id', routeId)
      .maybeSingle(),
    adminClient.from('depots').select('name').eq('id', depotId).maybeSingle(),
    busId
      ? adminClient
          .from('buses')
          .select('registration_number, bus_types(name)')
          .eq('id', busId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const busData = busRes.data as
    | { registration_number?: string; bus_types?: { name?: string } | Array<{ name?: string }> | null }
    | null;
  const busTypeName = Array.isArray(busData?.bus_types)
    ? busData?.bus_types[0]?.name ?? null
    : busData?.bus_types?.name ?? null;

  const pnrNumber = String(bookingRow.pnr_number);
  const verificationCode = String(bookingRow.ticket_verification_code);

  const passengers = (passengersRes.data ?? []).map((p: Record<string, unknown>) => ({
    id: String(p.id),
    seatNumber: String(p.seat_number),
    fullName: String(p.full_name),
    age: Number(p.age),
    gender: p.gender as PassengerGender,
    passengerStatus: p.passenger_status as 'reserved' | 'confirmed' | 'cancelled',
  }));

  const cancelRow = cancellationRes.data as Record<string, unknown> | null;
  const cancellation = cancelRow
    ? {
        cancelledByRole: cancelRow.cancelled_by_role as 'passenger' | 'staff',
        cancellationReason: cancelRow.cancellation_reason
          ? String(cancelRow.cancellation_reason)
          : null,
        hoursBeforeDeparture:
          cancelRow.hours_before_departure !== null
            ? Number(cancelRow.hours_before_departure)
            : null,
        ruleLabel: String(cancelRow.rule_label),
        refundPercentage: Number(cancelRow.refund_percentage),
        refundAmountInr: Number(cancelRow.refund_amount_inr),
        cancellationFeeInr: Number(cancelRow.cancellation_fee_inr),
        refundStatus: cancelRow.refund_status as
          | 'not_applicable'
          | 'test_refund_simulated'
          | 'refund_pending'
          | 'refunded',
        isConfigurablePolicyPreview: Boolean(cancelRow.is_configurable_policy_preview),
        cancelledAt: String(cancelRow.cancelled_at),
      }
    : null;

  return {
    id: bookingId,
    pnrNumber,
    tripId,
    tripCode: tripRes.data?.trip_code ? String(tripRes.data.trip_code) : 'TRIP',
    depotId,
    depotName: depotRes.data?.name ? String(depotRes.data.name) : 'MSRTC Depot',
    routeId,
    routeCode: routeRes.data?.route_code ? String(routeRes.data.route_code) : '',
    routeName: routeRes.data?.route_name ? String(routeRes.data.route_name) : 'MSRTC Route',
    busId,
    busRegistrationNumber: busData?.registration_number ?? null,
    busTypeName,
    journeyDate: String(bookingRow.journey_date),
    scheduledDeparture: tripRes.data?.scheduled_departure
      ? String(tripRes.data.scheduled_departure)
      : '',
    scheduledArrival: tripRes.data?.scheduled_arrival
      ? String(tripRes.data.scheduled_arrival)
      : '',
    tripStatus: (tripRes.data?.trip_status ?? 'scheduled') as PassengerBookingRecord['tripStatus'],
    boardingStopId: bookingRow.boarding_stop_id ? String(bookingRow.boarding_stop_id) : null,
    droppingStopId: bookingRow.dropping_stop_id ? String(bookingRow.dropping_stop_id) : null,
    boardingStandName: String(bookingRow.boarding_stand_name),
    droppingStandName: String(bookingRow.dropping_stand_name),
    contactMobile: String(bookingRow.contact_mobile),
    seatCount: Number(bookingRow.seat_count),
    baseFareTotalInr:
      bookingRow.base_fare_total_inr !== null ? Number(bookingRow.base_fare_total_inr) : null,
    reservationFeeTotalInr: Number(bookingRow.reservation_fee_total_inr ?? 0),
    totalAmountInr:
      bookingRow.total_amount_inr !== null ? Number(bookingRow.total_amount_inr) : null,
    fareVerified: Boolean(bookingRow.fare_verified),
    bookingStatus: bookingRow.booking_status as BookingStatus,
    paymentStatus: bookingRow.payment_status as PassengerBookingRecord['paymentStatus'],
    paymentMode: bookingRow.payment_mode as BookingPaymentMode,
    ticketVerificationCode: verificationCode,
    qrPayload: `MSRTC:V1:${verificationCode}`,
    bookedAt: String(bookingRow.booked_at),
    confirmedAt: bookingRow.confirmed_at ? String(bookingRow.confirmed_at) : null,
    cancelledAt: bookingRow.cancelled_at ? String(bookingRow.cancelled_at) : null,
    passengers,
    cancellation,
  };
}

async function resolveValidSeatNumbersForTrip(
  adminClient: SupabaseClient,
  tripId: string
): Promise<Set<string> | null> {
  const { data: tripRow, error: tripErr } = await adminClient
    .from('trips')
    .select(
      'id, bus_id, buses(id, capacity, bus_type_id, bus_types(name, default_capacity)), service_timetables(bus_type_id, bus_types(name, default_capacity))'
    )
    .eq('id', tripId)
    .maybeSingle();

  if (tripErr || !tripRow) {
    return null;
  }

  const busObj = Array.isArray(tripRow.buses)
    ? (tripRow.buses[0] as {
        id?: string;
        capacity?: number | null;
        bus_type_id?: string | null;
        bus_types?: { name?: string; default_capacity?: number | null } | Array<{ name?: string; default_capacity?: number | null }> | null;
      } | undefined)
    : (tripRow.buses as {
        id?: string;
        capacity?: number | null;
        bus_type_id?: string | null;
        bus_types?: { name?: string; default_capacity?: number | null } | Array<{ name?: string; default_capacity?: number | null }> | null;
      } | null);

  const ttObj = Array.isArray(tripRow.service_timetables)
    ? (tripRow.service_timetables[0] as {
        bus_type_id?: string | null;
        bus_types?: { name?: string; default_capacity?: number | null } | Array<{ name?: string; default_capacity?: number | null }> | null;
      } | undefined)
    : (tripRow.service_timetables as {
        bus_type_id?: string | null;
        bus_types?: { name?: string; default_capacity?: number | null } | Array<{ name?: string; default_capacity?: number | null }> | null;
      } | null);

  const busTypeRaw = busObj?.bus_types ?? ttObj?.bus_types ?? null;
  const busTypeObj = Array.isArray(busTypeRaw) ? busTypeRaw[0] : busTypeRaw;
  const effectiveBusTypeId = busObj?.bus_type_id ?? ttObj?.bus_type_id ?? null;

  let customConfigRow: {
    layout_pattern?: string | null;
    total_seats?: number | null;
    left_columns?: number | null;
    right_columns?: number | null;
    rear_row_seats?: number | null;
    has_sleeper_berths?: boolean | null;
    seat_map?: unknown;
  } | null = null;
  if (busObj?.id) {
    const { data } = await adminClient
      .from('bus_seat_configurations')
      .select('layout_pattern, total_seats, left_columns, right_columns, rear_row_seats, has_sleeper_berths, seat_map')
      .eq('bus_id', busObj.id)
      .eq('is_active', true)
      .maybeSingle();
    if (data) customConfigRow = data;
  }
  if (!customConfigRow && effectiveBusTypeId) {
    const { data } = await adminClient
      .from('bus_seat_configurations')
      .select('layout_pattern, total_seats, left_columns, right_columns, rear_row_seats, has_sleeper_berths, seat_map')
      .eq('bus_type_id', effectiveBusTypeId)
      .is('bus_id', null)
      .eq('is_active', true)
      .maybeSingle();
    if (data) customConfigRow = data;
  }

  const layout = buildBusSeatConfiguration({
    rawConfig: customConfigRow
      ? {
          layout_pattern: customConfigRow.layout_pattern ?? undefined,
          total_seats: customConfigRow.total_seats ?? undefined,
          left_columns: customConfigRow.left_columns ?? undefined,
          right_columns: customConfigRow.right_columns ?? undefined,
          rear_row_seats: customConfigRow.rear_row_seats ?? undefined,
          has_sleeper_berths: customConfigRow.has_sleeper_berths ?? undefined,
          seat_map: Array.isArray(customConfigRow.seat_map) ? customConfigRow.seat_map : undefined,
        }
      : null,
    busTypeName: busTypeObj?.name ?? null,
    totalSeats: busObj?.capacity ?? busTypeObj?.default_capacity ?? 44,
  });

  return new Set(layout.seats.map((s) => s.seatNumber.toUpperCase()));
}

export function createBookingRouter(deps: BookingRouterDeps): Router {
  const router = express.Router();

  // ---------------------------------------------------------------------------
  // 1. Public Payment Mode Status (Non-sensitive — NEVER exposes Razorpay secret)
  // ---------------------------------------------------------------------------
  router.get('/payment-config', (_req: Request, res: Response) => {
    const rzp = getRazorpayConfig();
    if (rzp.configured) {
      res.status(200).json({
        mode: 'razorpay_live',
        razorpayConfigured: true,
        razorpayKeyId: rzp.keyId,
        notice:
          'Razorpay payment gateway is configured. All payments are verified server-side via HMAC-SHA256 before ticket confirmation.',
      });
      return;
    }

    res.status(200).json({
      mode: 'development_test',
      razorpayConfigured: false,
      razorpayKeyId: null,
      notice:
        'Live payment gateway credentials are not configured. Bookings operate in clearly labelled Development / Test Mode — no real monetary payment is processed.',
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Acquire Temporary Transactional Seat Locks
  //    POST /api/bookings/locks
  // ---------------------------------------------------------------------------
  router.post('/locks', async (req: Request, res: Response) => {
    const clients = deps.getClients();
    if (!clients) {
      res.status(503).json({
        ok: false,
        error: 'Booking backend service requires server-side Supabase configuration.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      tripId?: unknown;
      seatNumbers?: unknown;
      holderSessionId?: unknown;
    };
    const tripId = typeof body.tripId === 'string' ? body.tripId.trim() : '';
    const holderSessionId =
      typeof body.holderSessionId === 'string' ? body.holderSessionId.trim() : '';
    const seatNumbers = Array.isArray(body.seatNumbers)
      ? Array.from(
          new Set(
            body.seatNumbers
              .filter((s): s is string => typeof s === 'string')
              .map((s) => s.trim().toUpperCase())
              .filter((s) => SEAT_REGEX.test(s))
          )
        )
      : [];

    if (!UUID_REGEX.test(tripId)) {
      res.status(400).json({ ok: false, error: 'Valid trip ID is required.' });
      return;
    }
    if (holderSessionId.length < 8 || holderSessionId.length > 120) {
      res.status(400).json({ ok: false, error: 'Valid passenger session token is required.' });
      return;
    }
    if (seatNumbers.length === 0 || seatNumbers.length > 6) {
      res.status(400).json({
        ok: false,
        error: 'Select between 1 and 6 seats per reservation.',
      });
      return;
    }

    // Verify every requested seat number exists in this bus's configured seat layout
    const validSeatSet = await resolveValidSeatNumbersForTrip(clients.adminClient, tripId);
    if (validSeatSet) {
      const invalidSeats = seatNumbers.filter((s) => !validSeatSet.has(s));
      if (invalidSeats.length > 0) {
        res.status(400).json({
          ok: false,
          code: 'INVALID_SEAT_NUMBER',
          error: `Selected seat(s) do not exist in this bus layout: ${invalidSeats.join(', ')}.`,
        });
        return;
      }
    }

    const { data, error } = await clients.adminClient.rpc('acquire_trip_seat_locks', {
      p_trip_id: tripId,
      p_seat_numbers: seatNumbers,
      p_holder_session_id: holderSessionId,
      p_ttl_seconds: 480,
    });

    if (error) {
      if (isMissingPhase10TableError(error)) {
        res.status(503).json({
          ok: false,
          code: 'SCHEMA_PENDING',
          error:
            'Apply the Phase 10 Supabase migration (20261206000300_phase10_online_seat_booking_and_reservations.sql) to enable seat locking.',
        });
        return;
      }
      res.status(500).json({ ok: false, error: error.message });
      return;
    }

    const payload = (data ?? {}) as {
      ok?: boolean;
      code?: string;
      conflict_seats?: string[];
      lock_token?: string;
      expires_at?: string;
      seat_numbers?: string[];
      error?: string;
    };

    if (!payload.ok) {
      res.status(payload.code === 'SEAT_CONFLICT' ? 409 : 400).json({
        ok: false,
        conflictSeats: payload.conflict_seats ?? [],
        error: payload.error ?? 'Selected seats are no longer available.',
      });
      return;
    }

    res.status(200).json({
      ok: true,
      tripId,
      seatNumbers: payload.seat_numbers ?? seatNumbers,
      lockToken: payload.lock_token,
      expiresAt: payload.expires_at,
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Release Temporary Seat Locks
  //    DELETE /api/bookings/locks
  // ---------------------------------------------------------------------------
  router.delete('/locks', async (req: Request, res: Response) => {
    const clients = deps.getClients();
    if (!clients) {
      res.status(503).json({ ok: false, error: 'Booking backend service is unavailable.' });
      return;
    }

    const body = (req.body ?? {}) as {
      tripId?: unknown;
      holderSessionId?: unknown;
      seatNumbers?: unknown;
    };
    const tripId = typeof body.tripId === 'string' ? body.tripId.trim() : '';
    const holderSessionId =
      typeof body.holderSessionId === 'string' ? body.holderSessionId.trim() : '';
    const seatNumbers = Array.isArray(body.seatNumbers)
      ? body.seatNumbers
          .filter((s): s is string => typeof s === 'string')
          .map((s) => s.trim().toUpperCase())
          .filter((s) => SEAT_REGEX.test(s))
      : null;

    if (!UUID_REGEX.test(tripId) || holderSessionId.length < 8) {
      res.status(400).json({ ok: false, error: 'Valid trip ID and session token are required.' });
      return;
    }

    const { error } = await clients.adminClient.rpc('release_trip_seat_locks', {
      p_trip_id: tripId,
      p_holder_session_id: holderSessionId,
      p_seat_numbers: seatNumbers && seatNumbers.length > 0 ? seatNumbers : null,
    });

    if (error && !isMissingPhase10TableError(error)) {
      res.status(500).json({ ok: false, error: error.message });
      return;
    }

    res.status(200).json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // 4. Create Pending Booking + Server-Side Payment Order (Razorpay or Dev Test)
  //    POST /api/bookings/create
  // ---------------------------------------------------------------------------
  router.post('/create', async (req: Request, res: Response) => {
    const clients = deps.getClients();
    if (!clients) {
      res.status(503).json({
        error: 'Server-side Supabase configuration is required for online booking.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      tripId?: unknown;
      holderSessionId?: unknown;
      boardingStopId?: unknown;
      droppingStopId?: unknown;
      contactMobile?: unknown;
      contactEmail?: unknown;
      passengers?: unknown;
    };

    const tripId = typeof body.tripId === 'string' ? body.tripId.trim() : '';
    const holderSessionId =
      typeof body.holderSessionId === 'string' ? body.holderSessionId.trim() : '';
    const boardingStopId =
      typeof body.boardingStopId === 'string' ? body.boardingStopId.trim() : '';
    const droppingStopId =
      typeof body.droppingStopId === 'string' ? body.droppingStopId.trim() : '';
    const contactMobile =
      typeof body.contactMobile === 'string' ? body.contactMobile.replace(/\D/g, '') : '';
    const contactEmail =
      typeof body.contactEmail === 'string' && body.contactEmail.trim().length > 0
        ? body.contactEmail.trim().slice(0, 150)
        : null;

    const passengers: PassengerSeatInput[] = Array.isArray(body.passengers)
      ? body.passengers.map((p: unknown) => {
          const rec = (p ?? {}) as Record<string, unknown>;
          return {
            seatNumber: String(rec.seatNumber ?? '').trim().toUpperCase(),
            fullName: String(rec.fullName ?? '').trim(),
            age: Number(rec.age),
            gender: String(rec.gender ?? 'prefer_not_to_say') as PassengerGender,
          };
        })
      : [];

    if (!UUID_REGEX.test(tripId) || !UUID_REGEX.test(boardingStopId) || !UUID_REGEX.test(droppingStopId)) {
      res.status(400).json({ error: 'Valid trip, boarding stop, and dropping stop IDs are required.' });
      return;
    }
    if (holderSessionId.length < 8) {
      res.status(400).json({ error: 'Valid passenger session token is required.' });
      return;
    }

    const validation = validatePassengerBookingDetails({
      passengers,
      contactMobile,
      boardingStopId,
      droppingStopId,
    });
    if (!validation.valid) {
      res.status(400).json({
        error: Object.values(validation.errors)[0] ?? 'Passenger booking details are invalid.',
        fieldErrors: validation.errors,
      });
      return;
    }

    const { adminClient } = clients;
    await adminClient.rpc('release_expired_seat_locks');

    // Load trip + stops + active locks held by this passenger session
    const requestedSeats = passengers.map((p) => p.seatNumber);
    const [tripRes, locksRes, stopsRes] = await Promise.all([
      adminClient
        .from('trips')
        .select('id, depot_id, route_id, bus_id, journey_date, trip_status, scheduled_departure, timetable_id, buses(bus_type_id), service_timetables(bus_type_id)')
        .eq('id', tripId)
        .maybeSingle(),
      adminClient
        .from('booking_seat_locks')
        .select('id, seat_number, expires_at')
        .eq('trip_id', tripId)
        .eq('holder_session_id', holderSessionId)
        .eq('status', 'active')
        .in('seat_number', requestedSeats),
      adminClient
        .from('route_stops')
        .select('id, route_id, bus_stand_id, stop_sequence, bus_stands(name)')
        .in('id', [boardingStopId, droppingStopId]),
    ]);

    if (tripRes.error) {
      res.status(500).json({ error: tripRes.error.message });
      return;
    }
    if (!tripRes.data || !['scheduled', 'boarding'].includes(String(tripRes.data.trip_status))) {
      res.status(409).json({ error: 'This bus service is no longer open for online booking.' });
      return;
    }

    const validSeatSet = await resolveValidSeatNumbersForTrip(adminClient, tripId);
    if (validSeatSet) {
      const invalidSeats = requestedSeats.filter((s) => !validSeatSet.has(s));
      if (invalidSeats.length > 0) {
        res.status(400).json({
          code: 'INVALID_SEAT_NUMBER',
          error: `Requested seat(s) are not valid for this bus layout: ${invalidSeats.join(', ')}.`,
        });
        return;
      }
    }

    const nowMs = Date.now();
    const validLocks = (locksRes.data ?? []).filter((l) => Date.parse(String(l.expires_at)) > nowMs);
    if (validLocks.length !== requestedSeats.length) {
      res.status(409).json({
        code: 'LOCK_EXPIRED',
        error:
          'Your temporary seat hold expired or is no longer active. Please re-select available seats.',
      });
      return;
    }

    const boardingStop = (stopsRes.data ?? []).find((s) => s.id === boardingStopId);
    const droppingStop = (stopsRes.data ?? []).find((s) => s.id === droppingStopId);
    if (
      !boardingStop ||
      !droppingStop ||
      boardingStop.route_id !== tripRes.data.route_id ||
      droppingStop.route_id !== tripRes.data.route_id ||
      Number(boardingStop.stop_sequence) >= Number(droppingStop.stop_sequence)
    ) {
      res.status(400).json({
        error: 'Selected boarding and dropping points are not in valid route order.',
      });
      return;
    }

    const boardingStandName =
      (Array.isArray(boardingStop.bus_stands)
        ? boardingStop.bus_stands[0]?.name
        : (boardingStop.bus_stands as { name?: string } | null)?.name) ?? 'Boarding Stand';
    const droppingStandName =
      (Array.isArray(droppingStop.bus_stands)
        ? droppingStop.bus_stands[0]?.name
        : (droppingStop.bus_stands as { name?: string } | null)?.name) ?? 'Dropping Stand';

    // Look up verified fare strictly from database (NEVER accept fare from client)
    const busObj = Array.isArray(tripRes.data.buses)
      ? tripRes.data.buses[0]
      : (tripRes.data.buses as { bus_type_id?: string | null } | null);
    const ttObj = Array.isArray(tripRes.data.service_timetables)
      ? tripRes.data.service_timetables[0]
      : (tripRes.data.service_timetables as { bus_type_id?: string | null } | null);
    const effectiveBusTypeId = busObj?.bus_type_id ?? ttObj?.bus_type_id ?? null;

    const { data: fareRows } = await adminClient
      .from('route_fares')
      .select('base_fare_inr, reservation_fee_inr, bus_type_id, is_verified')
      .eq('route_id', tripRes.data.route_id)
      .eq('from_stand_id', boardingStop.bus_stand_id)
      .eq('to_stand_id', droppingStop.bus_stand_id)
      .eq('is_verified', true);

    const matchedFare =
      (fareRows ?? []).find((f) => effectiveBusTypeId && f.bus_type_id === effectiveBusTypeId) ??
      (fareRows ?? []).find((f) => !f.bus_type_id) ??
      null;

    const fareVerified = Boolean(matchedFare);
    const baseFareTotalInr = matchedFare
      ? Math.round(Number(matchedFare.base_fare_inr) * requestedSeats.length * 100) / 100
      : null;
    const reservationFeeTotalInr = matchedFare
      ? Math.round(Number(matchedFare.reservation_fee_inr ?? 0) * requestedSeats.length * 100) / 100
      : 0;
    const totalAmountInr =
      baseFareTotalInr !== null
        ? Math.round((baseFareTotalInr + reservationFeeTotalInr) * 100) / 100
        : null;

    const rzp = getRazorpayConfig();
    const paymentMode: BookingPaymentMode =
      rzp.configured && fareVerified && (totalAmountInr ?? 0) > 0
        ? 'razorpay_live'
        : 'development_test';

    const bookingId = crypto.randomUUID();
    const pnrNumber = generatePnrNumber();
    const { verificationCode } = createTicketVerificationPayload(pnrNumber, bookingId);
    const lockExpiresAt = validLocks
      .map((l) => String(l.expires_at))
      .sort()[0];

    const { data: createdBooking, error: bookingInsertErr } = await adminClient
      .from('bookings')
      .insert({
        id: bookingId,
        pnr_number: pnrNumber,
        trip_id: tripId,
        depot_id: tripRes.data.depot_id,
        route_id: tripRes.data.route_id,
        bus_id: tripRes.data.bus_id,
        journey_date: tripRes.data.journey_date,
        boarding_stop_id: boardingStopId,
        dropping_stop_id: droppingStopId,
        boarding_stand_name: boardingStandName,
        dropping_stand_name: droppingStandName,
        contact_mobile: contactMobile,
        contact_email: contactEmail,
        holder_session_id: holderSessionId,
        seat_count: requestedSeats.length,
        base_fare_total_inr: baseFareTotalInr,
        reservation_fee_total_inr: reservationFeeTotalInr,
        total_amount_inr: totalAmountInr,
        fare_verified: fareVerified,
        booking_status: 'pending_payment',
        payment_status: 'pending',
        payment_mode: paymentMode,
        ticket_verification_code: verificationCode,
        lock_expires_at: lockExpiresAt,
      })
      .select('*')
      .single();

    if (bookingInsertErr || !createdBooking) {
      res.status(500).json({
        error: bookingInsertErr?.message ?? 'Unable to create booking record.',
      });
      return;
    }

    const { error: passengerInsertErr } = await adminClient.from('booking_passengers').insert(
      passengers.map((p) => ({
        booking_id: bookingId,
        trip_id: tripId,
        seat_number: p.seatNumber,
        full_name: p.fullName,
        age: p.age,
        gender: p.gender,
        passenger_status: 'reserved',
      }))
    );

    if (passengerInsertErr) {
      await adminClient.from('bookings').delete().eq('id', bookingId);
      const isDoubleBook = passengerInsertErr.code === '23505';
      res.status(isDoubleBook ? 409 : 500).json({
        code: isDoubleBook ? 'SEAT_ALREADY_BOOKED' : 'PASSENGER_INSERT_FAILED',
        error: isDoubleBook
          ? 'One or more selected seats were already booked by another passenger.'
          : passengerInsertErr.message,
      });
      return;
    }

    // Create server-side Payment Order (Razorpay live order if configured, else signed Development Test order)
    let providerOrderId = `DEVORD-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    let testOrderToken: string | null = null;
    let razorpayOrderAmountPaise: number | null = null;

    if (paymentMode === 'razorpay_live' && rzp.keyId && rzp.keySecret && totalAmountInr) {
      const amountPaise = Math.round(totalAmountInr * 100);
      const authHeader = Buffer.from(`${rzp.keyId}:${rzp.keySecret}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: pnrNumber,
          notes: {
            pnr_number: pnrNumber,
            trip_id: tripId,
          },
        }),
      });

      if (!rzpRes.ok) {
        await adminClient.from('bookings').delete().eq('id', bookingId);
        res.status(502).json({
          error: 'Unable to initialize Razorpay payment order. Please try again.',
        });
        return;
      }

      const rzpOrder = (await rzpRes.json()) as { id?: string; amount?: number };
      if (!rzpOrder.id) {
        await adminClient.from('bookings').delete().eq('id', bookingId);
        res.status(502).json({ error: 'Razorpay returned an invalid order response.' });
        return;
      }

      providerOrderId = rzpOrder.id;
      razorpayOrderAmountPaise = rzpOrder.amount ?? amountPaise;
    } else {
      testOrderToken = signTestOrderToken(bookingId, providerOrderId);
    }

    await adminClient.from('booking_payments').insert({
      booking_id: bookingId,
      provider: paymentMode === 'razorpay_live' ? 'razorpay' : 'development_test',
      provider_order_id: providerOrderId,
      amount_inr: totalAmountInr ?? 0,
      currency: 'INR',
      payment_status: 'created',
      signature_verified: false,
      is_test_transaction: paymentMode !== 'razorpay_live',
    });

    const hydrated = await hydrateBookingRecord(adminClient, createdBooking);
    res.status(201).json({
      booking: hydrated,
      paymentOrder: {
        mode: paymentMode,
        providerOrderId,
        amountInr: totalAmountInr,
        amountPaise: razorpayOrderAmountPaise,
        currency: 'INR',
        razorpayKeyId: paymentMode === 'razorpay_live' ? rzp.keyId : null,
        testOrderToken,
        isTestMode: paymentMode !== 'razorpay_live',
      },
    });
  });

  // ---------------------------------------------------------------------------
  // 5. Server-Side Payment Verification & Final Booking Confirmation
  //    POST /api/bookings/payments/verify
  // ---------------------------------------------------------------------------
  router.post('/payments/verify', async (req: Request, res: Response) => {
    const clients = deps.getClients();
    if (!clients) {
      res.status(503).json({ error: 'Server-side booking service is unavailable.' });
      return;
    }

    const body = (req.body ?? {}) as {
      bookingId?: unknown;
      providerOrderId?: unknown;
      razorpayPaymentId?: unknown;
      razorpaySignature?: unknown;
      testOrderToken?: unknown;
      holderSessionId?: unknown;
    };

    const bookingId = typeof body.bookingId === 'string' ? body.bookingId.trim() : '';
    const providerOrderId =
      typeof body.providerOrderId === 'string' ? body.providerOrderId.trim() : '';
    const holderSessionId =
      typeof body.holderSessionId === 'string' ? body.holderSessionId.trim() : '';

    if (!UUID_REGEX.test(bookingId) || !providerOrderId || holderSessionId.length < 8) {
      res.status(400).json({ error: 'Valid booking ID, order reference, and session token are required.' });
      return;
    }

    const { adminClient } = clients;
    await adminClient.rpc('release_expired_seat_locks');

    const [{ data: bookingRow }, { data: paymentRow }] = await Promise.all([
      adminClient.from('bookings').select('*').eq('id', bookingId).maybeSingle(),
      adminClient
        .from('booking_payments')
        .select('*')
        .eq('booking_id', bookingId)
        .eq('provider_order_id', providerOrderId)
        .maybeSingle(),
    ]);

    if (!bookingRow || !paymentRow) {
      res.status(404).json({ error: 'Booking or payment order not found.' });
      return;
    }

    if (bookingRow.holder_session_id !== holderSessionId) {
      res.status(403).json({ error: 'Booking verification session mismatch.' });
      return;
    }

    if (bookingRow.booking_status === 'confirmed') {
      const hydrated = await hydrateBookingRecord(adminClient, bookingRow);
      res.status(200).json({ idempotent: true, booking: hydrated });
      return;
    }

    if (bookingRow.booking_status !== 'pending_payment') {
      res.status(409).json({
        error: `Booking cannot be confirmed from status "${bookingRow.booking_status}".`,
      });
      return;
    }

    if (
      bookingRow.lock_expires_at &&
      Number.isFinite(Date.parse(String(bookingRow.lock_expires_at))) &&
      Date.parse(String(bookingRow.lock_expires_at)) <= Date.now()
    ) {
      await adminClient
        .from('bookings')
        .update({ booking_status: 'expired' })
        .eq('id', bookingId)
        .eq('booking_status', 'pending_payment');
      res.status(409).json({
        code: 'LOCK_EXPIRED',
        error: 'Your temporary seat hold expired before payment verification completed. Please re-select seats.',
      });
      return;
    }

    const confirmedAt = new Date().toISOString();

    if (paymentRow.provider === 'razorpay') {
      const rzp = getRazorpayConfig();
      const razorpayPaymentId =
        typeof body.razorpayPaymentId === 'string' ? body.razorpayPaymentId.trim() : '';
      const razorpaySignature =
        typeof body.razorpaySignature === 'string' ? body.razorpaySignature.trim() : '';

      if (
        !rzp.configured ||
        !rzp.keySecret ||
        !verifyRazorpayPaymentSignature({
          orderId: providerOrderId,
          paymentId: razorpayPaymentId,
          signature: razorpaySignature,
          keySecret: rzp.keySecret,
        })
      ) {
        await adminClient
          .from('booking_payments')
          .update({
            payment_status: 'failed',
            failure_reason: 'HMAC-SHA256 Razorpay signature verification failed.',
          })
          .eq('id', paymentRow.id);

        res.status(400).json({
          code: 'PAYMENT_SIGNATURE_INVALID',
          error: 'Payment verification failed. Your booking was not confirmed.',
        });
        return;
      }

      // Atomic conditional transition: prevents concurrent duplicate confirmations
      const { data: transitionedBooking } = await adminClient
        .from('bookings')
        .update({
          booking_status: 'confirmed',
          payment_status: 'paid',
          confirmed_at: confirmedAt,
        })
        .eq('id', bookingId)
        .eq('booking_status', 'pending_payment')
        .select('*')
        .maybeSingle();

      if (!transitionedBooking) {
        const { data: latestBooking } = await adminClient
          .from('bookings')
          .select('*')
          .eq('id', bookingId)
          .maybeSingle();
        if (latestBooking?.booking_status === 'confirmed') {
          const hydrated = await hydrateBookingRecord(adminClient, latestBooking);
          res.status(200).json({ idempotent: true, booking: hydrated });
          return;
        }
        res.status(409).json({
          error: 'Booking status changed before payment could be finalized.',
        });
        return;
      }

      await adminClient
        .from('booking_payments')
        .update({
          provider_payment_id: razorpayPaymentId,
          payment_status: 'paid',
          signature_verified: true,
          is_test_transaction: false,
          verified_at: confirmedAt,
        })
        .eq('id', paymentRow.id);
    } else {
      // Development / Test Booking Mode: requires valid server-signed testOrderToken
      // and explicitly records payment_status = 'test_paid' & is_test_transaction = true
      const testOrderToken =
        typeof body.testOrderToken === 'string' ? body.testOrderToken.trim() : '';
      const expectedToken = signTestOrderToken(bookingId, providerOrderId);

      if (!timingSafeHexEquals(expectedToken, testOrderToken)) {
        res.status(400).json({
          code: 'INVALID_TEST_ORDER_TOKEN',
          error: 'Invalid server test order verification token.',
        });
        return;
      }

      // Atomic conditional transition: prevents concurrent duplicate confirmations
      const { data: transitionedBooking } = await adminClient
        .from('bookings')
        .update({
          booking_status: 'confirmed',
          payment_status: 'test_paid',
          payment_mode: 'development_test',
          confirmed_at: confirmedAt,
        })
        .eq('id', bookingId)
        .eq('booking_status', 'pending_payment')
        .select('*')
        .maybeSingle();

      if (!transitionedBooking) {
        const { data: latestBooking } = await adminClient
          .from('bookings')
          .select('*')
          .eq('id', bookingId)
          .maybeSingle();
        if (latestBooking?.booking_status === 'confirmed') {
          const hydrated = await hydrateBookingRecord(adminClient, latestBooking);
          res.status(200).json({ idempotent: true, booking: hydrated });
          return;
        }
        res.status(409).json({
          error: 'Booking status changed before payment could be finalized.',
        });
        return;
      }

      const testPaymentId = `DEVPAY-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      await adminClient
        .from('booking_payments')
        .update({
          provider_payment_id: testPaymentId,
          payment_status: 'test_paid',
          signature_verified: true,
          is_test_transaction: true,
          verified_at: confirmedAt,
        })
        .eq('id', paymentRow.id);
    }

    // Confirm passengers and mark seat locks converted
    await Promise.all([
      adminClient
        .from('booking_passengers')
        .update({ passenger_status: 'confirmed' })
        .eq('booking_id', bookingId)
        .eq('passenger_status', 'reserved'),
      adminClient
        .from('booking_seat_locks')
        .update({ status: 'converted' })
        .eq('trip_id', bookingRow.trip_id)
        .eq('holder_session_id', holderSessionId)
        .eq('status', 'active'),
    ]);

    const { data: refreshed } = await adminClient
      .from('bookings')
      .select('*')
      .eq('id', bookingId)
      .single();

    const hydrated = await hydrateBookingRecord(adminClient, refreshed ?? bookingRow);
    res.status(200).json({ booking: hydrated });
  });

  // ---------------------------------------------------------------------------
  // 6. Secure Passenger Booking Lookup (Requires Registered Mobile + PNR)
  //    POST /api/bookings/lookup
  // ---------------------------------------------------------------------------
  router.post('/lookup', async (req: Request, res: Response) => {
    if (
      !enforceRateLimit(
        bookingLookupLimiter,
        req,
        res,
        'booking-lookup',
        'Too many booking lookup attempts. Please wait a few minutes before retrying.'
      )
    ) {
      return;
    }

    const clients = deps.getClients();
    if (!clients) {
      res.status(503).json({ error: 'Booking lookup requires server-side Supabase configuration.' });
      return;
    }

    const body = (req.body ?? {}) as {
      contactMobile?: unknown;
      pnrNumber?: unknown;
    };
    const contactMobile =
      typeof body.contactMobile === 'string' ? body.contactMobile.replace(/\D/g, '') : '';
    const pnrNumber =
      typeof body.pnrNumber === 'string' ? body.pnrNumber.trim().toUpperCase() : '';

    if (!MOBILE_REGEX.test(contactMobile)) {
      res.status(400).json({
        error: 'Enter the 10-digit registered mobile number used during booking.',
      });
      return;
    }
    if (!PNR_REGEX.test(pnrNumber)) {
      res.status(400).json({
        error: 'Enter a valid PNR / Reservation Reference (e.g., MSRTC-AB12CD34) along with your registered mobile number.',
      });
      return;
    }

    const { adminClient } = clients;
    await adminClient.rpc('release_expired_seat_locks');

    const { data: matchedRows, error } = await adminClient
      .from('bookings')
      .select('*')
      .eq('contact_mobile', contactMobile)
      .eq('pnr_number', pnrNumber)
      .limit(1);

    if (error) {
      if (isMissingPhase10TableError(error)) {
        res.status(200).json({ schemaPending: true, bookings: [], cancellationRules: DEFAULT_CONFIGURABLE_CANCELLATION_RULES });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    if (!matchedRows || matchedRows.length === 0) {
      res.status(404).json({
        error: 'No booking found matching that PNR and registered mobile number.',
      });
      return;
    }

    // Once verified with PNR + mobile, return all bookings for that verified mobile holder
    const [{ data: holderBookings }, { data: ruleRows }] = await Promise.all([
      adminClient
        .from('bookings')
        .select('*')
        .eq('contact_mobile', contactMobile)
        .in('booking_status', ['confirmed', 'completed', 'cancelled'])
        .order('booked_at', { ascending: false })
        .limit(25),
      adminClient
        .from('booking_cancellation_rules')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
    ]);

    const mergedRowsById = new Map<string, Record<string, unknown>>();
    for (const row of matchedRows as Array<Record<string, unknown>>) {
      mergedRowsById.set(String(row.id), row);
    }
    for (const row of (holderBookings ?? []) as Array<Record<string, unknown>>) {
      mergedRowsById.set(String(row.id), row);
    }

    const bookings = await Promise.all(
      Array.from(mergedRowsById.values()).map((row) => hydrateBookingRecord(adminClient, row))
    );

    const cancellationRules: ConfigurableCancellationRule[] =
      ruleRows && ruleRows.length > 0
        ? ruleRows.map((r: Record<string, unknown>) => ({
            ruleCode: String(r.rule_code),
            ruleLabel: String(r.rule_label),
            minHoursBeforeDeparture: Number(r.min_hours_before_departure),
            maxHoursBeforeDeparture:
              r.max_hours_before_departure !== null
                ? Number(r.max_hours_before_departure)
                : null,
            refundPercentage: Number(r.refund_percentage),
            flatFeeInr: Number(r.flat_fee_inr ?? 0),
            isOfficialMsrtcPolicy: Boolean(r.is_official_msrtc_policy),
            disclaimer: String(r.disclaimer),
          }))
        : DEFAULT_CONFIGURABLE_CANCELLATION_RULES;

    res.status(200).json({
      schemaPending: false,
      bookings,
      cancellationRules,
    });
  });

  // ---------------------------------------------------------------------------
  // 7. Passenger Booking Cancellation (Configurable Rules + Seat Release)
  //    POST /api/bookings/cancel
  // ---------------------------------------------------------------------------
  router.post('/cancel', async (req: Request, res: Response) => {
    if (
      !enforceRateLimit(
        bookingCancelLimiter,
        req,
        res,
        'booking-cancel',
        'Too many cancellation requests. Please wait a few minutes before retrying.'
      )
    ) {
      return;
    }

    const clients = deps.getClients();
    if (!clients) {
      res.status(503).json({ error: 'Cancellation service is unavailable.' });
      return;
    }

    const body = (req.body ?? {}) as {
      pnrNumber?: unknown;
      contactMobile?: unknown;
      reason?: unknown;
    };
    const pnrNumber =
      typeof body.pnrNumber === 'string' ? body.pnrNumber.trim().toUpperCase() : '';
    const contactMobile =
      typeof body.contactMobile === 'string' ? body.contactMobile.replace(/\D/g, '') : '';
    const reason =
      typeof body.reason === 'string' && body.reason.trim().length > 0
        ? body.reason.trim().slice(0, 300)
        : 'Passenger requested cancellation';

    if (!PNR_REGEX.test(pnrNumber) || !MOBILE_REGEX.test(contactMobile)) {
      res.status(400).json({
        error: 'Valid PNR reference and registered 10-digit mobile number are required.',
      });
      return;
    }

    const { adminClient } = clients;
    const { data: bookingRow } = await adminClient
      .from('bookings')
      .select('*')
      .eq('pnr_number', pnrNumber)
      .eq('contact_mobile', contactMobile)
      .maybeSingle();

    if (!bookingRow) {
      res.status(404).json({ error: 'Booking not found for that PNR and mobile number.' });
      return;
    }

    if (bookingRow.booking_status === 'cancelled') {
      const hydrated = await hydrateBookingRecord(adminClient, bookingRow);
      res.status(200).json({ idempotent: true, booking: hydrated });
      return;
    }

    if (bookingRow.booking_status !== 'confirmed') {
      res.status(409).json({
        error: `Only confirmed bookings can be cancelled (current status: ${bookingRow.booking_status}).`,
      });
      return;
    }

    const [{ data: tripRow }, { data: ruleRows }] = await Promise.all([
      adminClient
        .from('trips')
        .select('scheduled_departure, trip_status')
        .eq('id', bookingRow.trip_id)
        .maybeSingle(),
      adminClient
        .from('booking_cancellation_rules')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
    ]);

    const rules: ConfigurableCancellationRule[] =
      ruleRows && ruleRows.length > 0
        ? ruleRows.map((r: Record<string, unknown>) => ({
            ruleCode: String(r.rule_code),
            ruleLabel: String(r.rule_label),
            minHoursBeforeDeparture: Number(r.min_hours_before_departure),
            maxHoursBeforeDeparture:
              r.max_hours_before_departure !== null
                ? Number(r.max_hours_before_departure)
                : null,
            refundPercentage: Number(r.refund_percentage),
            flatFeeInr: Number(r.flat_fee_inr ?? 0),
            isOfficialMsrtcPolicy: Boolean(r.is_official_msrtc_policy),
            disclaimer: String(r.disclaimer),
          }))
        : DEFAULT_CONFIGURABLE_CANCELLATION_RULES;

    const preview = evaluateConfigurableCancellation({
      scheduledDepartureIso: String(tripRow?.scheduled_departure ?? ''),
      totalPaidInr:
        bookingRow.total_amount_inr !== null ? Number(bookingRow.total_amount_inr) : 0,
      rules,
    });

    if (!preview.canCancel) {
      res.status(409).json({
        error: preview.reasonIfBlocked ?? 'Cancellation window has closed for this journey.',
      });
      return;
    }

    const cancelledAt = new Date().toISOString();
    const isTestMode = bookingRow.payment_mode !== 'razorpay_live';
    const nextPaymentStatus =
      bookingRow.payment_status === 'paid' && preview.refundAmountInr > 0
        ? 'refund_pending'
        : bookingRow.payment_status;
    const refundStatus =
      preview.refundAmountInr <= 0
        ? 'not_applicable'
        : isTestMode
          ? 'test_refund_simulated'
          : 'refund_pending';

    // Atomic conditional transition: prevents duplicate cancellation records on concurrent requests
    const { data: cancelledBookingRow } = await adminClient
      .from('bookings')
      .update({
        booking_status: 'cancelled',
        payment_status: nextPaymentStatus,
        cancelled_at: cancelledAt,
      })
      .eq('id', bookingRow.id)
      .eq('booking_status', 'confirmed')
      .select('*')
      .maybeSingle();

    if (!cancelledBookingRow) {
      const { data: latestBooking } = await adminClient
        .from('bookings')
        .select('*')
        .eq('id', bookingRow.id)
        .maybeSingle();
      if (latestBooking?.booking_status === 'cancelled') {
        const hydrated = await hydrateBookingRecord(adminClient, latestBooking);
        res.status(200).json({ idempotent: true, booking: hydrated });
        return;
      }
      res.status(409).json({
        error: 'Booking status changed before cancellation could be completed.',
      });
      return;
    }

    await Promise.all([
      // Immediately release seats so other passengers can reserve them
      adminClient
        .from('booking_passengers')
        .update({ passenger_status: 'cancelled' })
        .eq('booking_id', bookingRow.id),
      adminClient.from('booking_cancellations').insert({
        booking_id: bookingRow.id,
        cancelled_by_role: 'passenger',
        cancellation_reason: reason,
        hours_before_departure: preview.hoursBeforeDeparture,
        rule_code: preview.rule.ruleCode,
        rule_label: preview.rule.ruleLabel,
        refund_percentage: preview.refundPercentage,
        refund_amount_inr: preview.refundAmountInr,
        cancellation_fee_inr: preview.cancellationFeeInr,
        refund_status: refundStatus,
        is_configurable_policy_preview: !preview.rule.isOfficialMsrtcPolicy,
        cancelled_at: cancelledAt,
      }),
    ]);

    const { data: updated } = await adminClient
      .from('bookings')
      .select('*')
      .eq('id', bookingRow.id)
      .single();

    const hydrated = await hydrateBookingRecord(adminClient, updated ?? bookingRow);
    res.status(200).json({ booking: hydrated });
  });

  // ---------------------------------------------------------------------------
  // 8. QR Ticket Verification Endpoint (Non-PII verification only)
  //    GET /api/bookings/verify-ticket/:code
  // ---------------------------------------------------------------------------
  router.get('/verify-ticket/:code', async (req: Request, res: Response) => {
    if (
      !enforceRateLimit(
        ticketVerifyLimiter,
        req,
        res,
        'ticket-verify',
        'Too many ticket verification requests. Please try again shortly.'
      )
    ) {
      return;
    }

    const clients = deps.getClients();
    if (!clients) {
      res.status(503).json({ valid: false, error: 'Verification service unavailable.' });
      return;
    }

    const code = String(req.params.code ?? '').trim();
    if (!code || code.length > 80) {
      res.status(400).json({ valid: false, error: 'Invalid ticket verification reference.' });
      return;
    }

    const { data: bookingRow } = await clients.adminClient
      .from('bookings')
      .select('id, pnr_number, journey_date, boarding_stand_name, dropping_stand_name, seat_count, booking_status, payment_status, payment_mode, ticket_verification_code')
      .eq('ticket_verification_code', code)
      .maybeSingle();

    if (!bookingRow) {
      res.status(404).json({ valid: false, error: 'Ticket reference not found.' });
      return;
    }

    const sigOk = verifyTicketQrPayload(
      String(bookingRow.ticket_verification_code),
      String(bookingRow.pnr_number),
      String(bookingRow.id)
    );

    const { data: seatRows } = await clients.adminClient
      .from('booking_passengers')
      .select('seat_number, passenger_status')
      .eq('booking_id', bookingRow.id)
      .order('seat_number', { ascending: true });

    res.status(200).json({
      valid: sigOk && bookingRow.booking_status === 'confirmed',
      signatureValid: sigOk,
      pnrNumber: bookingRow.pnr_number,
      journeyDate: bookingRow.journey_date,
      boardingStandName: bookingRow.boarding_stand_name,
      droppingStandName: bookingRow.dropping_stand_name,
      seatNumbers: (seatRows ?? []).map((s) => s.seat_number),
      bookingStatus: bookingRow.booking_status,
      paymentStatus: bookingRow.payment_status,
      paymentMode: bookingRow.payment_mode,
    });
  });

  // ---------------------------------------------------------------------------
  // 9. Booking-Scoped Phase 8 Live GPS & ETA Tracking (Strictly booked trip only)
  //    POST /api/bookings/trip-tracking
  // ---------------------------------------------------------------------------
  router.post('/trip-tracking', async (req: Request, res: Response) => {
    if (
      !enforceRateLimit(
        tripTrackingLimiter,
        req,
        res,
        'booking-trip-tracking',
        'Too many live tracking requests. Please wait a moment before refreshing.'
      )
    ) {
      return;
    }

    const clients = deps.getClients();
    if (!clients) {
      res.status(503).json({ error: 'Live tracking service is unavailable.' });
      return;
    }

    const body = (req.body ?? {}) as { pnrNumber?: unknown; contactMobile?: unknown };
    const pnrNumber =
      typeof body.pnrNumber === 'string' ? body.pnrNumber.trim().toUpperCase() : '';
    const contactMobile =
      typeof body.contactMobile === 'string' ? body.contactMobile.replace(/\D/g, '') : '';

    if (!PNR_REGEX.test(pnrNumber) || !MOBILE_REGEX.test(contactMobile)) {
      res.status(400).json({ error: 'Valid PNR and registered mobile number are required.' });
      return;
    }

    const { adminClient } = clients;
    const { data: bookingRow } = await adminClient
      .from('bookings')
      .select('id, trip_id, booking_status, boarding_stop_id, dropping_stop_id')
      .eq('pnr_number', pnrNumber)
      .eq('contact_mobile', contactMobile)
      .maybeSingle();

    if (!bookingRow) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    if (bookingRow.booking_status !== 'confirmed') {
      res.status(409).json({
        error: 'Live bus tracking is available only for confirmed bookings.',
      });
      return;
    }

    const tripId = String(bookingRow.trip_id);
    const [tripRes, liveRes, stopEventsRes] = await Promise.all([
      adminClient
        .from('trips')
        .select(
          'id, trip_code, journey_date, trip_status, scheduled_departure, scheduled_arrival, actual_departure, actual_arrival, bus_id, route_id, depot_id, buses(registration_number, bus_types(name)), routes(route_code, route_name, distance_km, estimated_duration_minutes), depots(name)'
        )
        .eq('id', tripId)
        .maybeSingle(),
      adminClient.from('bus_live_locations').select('*').eq('trip_id', tripId).maybeSingle(),
      adminClient
        .from('trip_stop_events')
        .select('*')
        .eq('trip_id', tripId)
        .order('created_at', { ascending: true }),
    ]);

    if (!tripRes.data) {
      res.status(404).json({ error: 'Booked trip record not found.' });
      return;
    }

    const { data: stopsData } = await adminClient
      .from('route_stops')
      .select('id, bus_stand_id, stop_sequence, distance_from_origin_km, scheduled_offset_minutes, bus_stands(code, name, city, latitude, longitude)')
      .eq('route_id', tripRes.data.route_id)
      .order('stop_sequence', { ascending: true });

    const busObj = Array.isArray(tripRes.data.buses)
      ? tripRes.data.buses[0]
      : (tripRes.data.buses as {
          registration_number?: string;
          bus_types?: { name?: string } | Array<{ name?: string }> | null;
        } | null);
    const routeObj = Array.isArray(tripRes.data.routes)
      ? tripRes.data.routes[0]
      : (tripRes.data.routes as {
          route_code?: string;
          route_name?: string;
          distance_km?: number | null;
          estimated_duration_minutes?: number | null;
        } | null);
    const depotObj = Array.isArray(tripRes.data.depots)
      ? tripRes.data.depots[0]
      : (tripRes.data.depots as { name?: string } | null);
    const busTypeName = Array.isArray(busObj?.bus_types)
      ? busObj?.bus_types[0]?.name ?? null
      : busObj?.bus_types?.name ?? null;

    const stops = (stopsData ?? []).map((rs: Record<string, unknown>) => {
      const stand = Array.isArray(rs.bus_stands)
        ? (rs.bus_stands[0] as Record<string, unknown> | undefined)
        : (rs.bus_stands as Record<string, unknown> | null);
      return {
        route_stop_id: String(rs.id),
        bus_stand_id: String(rs.bus_stand_id),
        stand_code: String(stand?.code ?? ''),
        stand_name: String(stand?.name ?? ''),
        city: String(stand?.city ?? ''),
        stop_sequence: Number(rs.stop_sequence),
        distance_from_origin_km:
          rs.distance_from_origin_km !== null ? Number(rs.distance_from_origin_km) : null,
        scheduled_offset_minutes:
          rs.scheduled_offset_minutes !== null ? Number(rs.scheduled_offset_minutes) : null,
        latitude: stand?.latitude !== null && stand?.latitude !== undefined ? Number(stand.latitude) : null,
        longitude: stand?.longitude !== null && stand?.longitude !== undefined ? Number(stand.longitude) : null,
      };
    });

    res.status(200).json({
      tripPayload: {
        tripId: String(tripRes.data.id),
        tripCode: String(tripRes.data.trip_code),
        journeyDate: String(tripRes.data.journey_date),
        tripStatus: tripRes.data.trip_status,
        scheduledDeparture: tripRes.data.scheduled_departure,
        scheduledArrival: tripRes.data.scheduled_arrival,
        actualDeparture: tripRes.data.actual_departure,
        actualArrival: tripRes.data.actual_arrival,
        busId: tripRes.data.bus_id,
        busRegistrationNumber: busObj?.registration_number ?? null,
        busTypeName,
        depotName: depotObj?.name ?? null,
        routeId: String(tripRes.data.route_id),
        routeCode: routeObj?.route_code ?? '',
        routeName: routeObj?.route_name ?? '',
        routeDistanceKm: routeObj?.distance_km ?? null,
        routeEstimatedDurationMinutes: routeObj?.estimated_duration_minutes ?? null,
        stops,
        liveLocation: liveRes.data ?? null,
        stopEvents: stopEventsRes.data ?? [],
        selectedBoardingStopId: bookingRow.boarding_stop_id,
        selectedDestinationStopId: bookingRow.dropping_stop_id,
      },
    });
  });

  // ---------------------------------------------------------------------------
  // 10. Staff Portal Scoped Reservations & Boarding Lists
  //     GET /api/bookings/staff/reservations
  //     Strict Bearer JWT + active role + Corporation/Division/Depot scope check
  // ---------------------------------------------------------------------------
  router.get('/staff/reservations', async (req: Request, res: Response) => {
    const clients = deps.getClients();
    if (!clients) {
      res.status(503).json({ error: 'Server-side Supabase configuration is required.' });
      return;
    }

    const token = deps.extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Staff authentication token is required.' });
      return;
    }

    const { userAuthClient, adminClient } = clients;
    const { data: authData, error: authErr } = await userAuthClient.auth.getUser(token);
    if (authErr || !authData.user) {
      res.status(401).json({ error: 'Invalid or expired staff authentication session.' });
      return;
    }

    const { data: profileRow } = await adminClient
      .from('profiles')
      .select('id, status, division_id, depot_id, roles(code)')
      .eq('id', authData.user.id)
      .maybeSingle();

    const rawRoles = profileRow?.roles as { code?: string } | Array<{ code?: string }> | null | undefined;
    const roleObj = Array.isArray(rawRoles) ? rawRoles[0] : rawRoles;
    const roleCode = roleObj?.code ?? '';

    if (!profileRow || profileRow.status !== 'active' || !ALLOWED_STAFF_ROLES.has(roleCode)) {
      res.status(403).json({
        error: 'Only authorized Corporation, Division, Depot Manager, or Depot Operations staff may view reservation manifests.',
      });
      return;
    }

    // Determine exact allowed depot IDs per MSRTC hierarchy (Depot users NEVER access other depots)
    let allowedDepotIds: string[] | null = null;
    if (roleCode === 'depot_manager' || roleCode === 'depot_operations') {
      if (!profileRow.depot_id) {
        res.status(403).json({ error: 'Depot staff account is missing an assigned depot.' });
        return;
      }
      allowedDepotIds = [String(profileRow.depot_id)];
    } else if (roleCode === 'division') {
      if (!profileRow.division_id) {
        res.status(403).json({ error: 'Division staff account is missing an assigned division.' });
        return;
      }
      const { data: divDepots } = await adminClient
        .from('depots')
        .select('id')
        .eq('division_id', profileRow.division_id);
      allowedDepotIds = (divDepots ?? []).map((d) => String(d.id));
    }

    const fetchedAt = new Date().toISOString();
    if (allowedDepotIds !== null && allowedDepotIds.length === 0) {
      const emptySnapshot: StaffReservationsWorkspaceSnapshot = {
        fetchedAt,
        schemaPending: false,
        totalBookings: 0,
        confirmedBookings: 0,
        cancelledBookings: 0,
        totalBookedSeats: 0,
        trips: [],
        warnings: [],
      };
      res.status(200).json(emptySnapshot);
      return;
    }

    let bookingsQuery = adminClient
      .from('bookings')
      .select('*')
      .order('journey_date', { ascending: false })
      .order('booked_at', { ascending: false })
      .limit(200);

    if (allowedDepotIds !== null) {
      bookingsQuery = bookingsQuery.in('depot_id', allowedDepotIds);
    }

    const { data: bookingRows, error: bookingsErr } = await bookingsQuery;
    if (bookingsErr) {
      if (isMissingPhase10TableError(bookingsErr)) {
        res.status(200).json({
          fetchedAt,
          schemaPending: true,
          totalBookings: 0,
          confirmedBookings: 0,
          cancelledBookings: 0,
          totalBookedSeats: 0,
          trips: [],
          warnings: [
            'Apply migration 20261206000300_phase10_online_seat_booking_and_reservations.sql to enable reservation monitoring.',
          ],
        } satisfies StaffReservationsWorkspaceSnapshot);
        return;
      }
      res.status(500).json({ error: bookingsErr.message });
      return;
    }

    const rows = bookingRows ?? [];
    const bookingIds = rows.map((r) => String(r.id));
    const tripIds = Array.from(new Set(rows.map((r) => String(r.trip_id))));

    const [passengersRes, tripsRes] = await Promise.all([
      bookingIds.length > 0
        ? adminClient
            .from('booking_passengers')
            .select('id, booking_id, seat_number, full_name, age, gender, passenger_status')
            .in('booking_id', bookingIds)
            .order('seat_number', { ascending: true })
        : Promise.resolve({ data: [] }),
      tripIds.length > 0
        ? adminClient
            .from('trips')
            .select(
              'id, trip_code, journey_date, scheduled_departure, scheduled_arrival, trip_status, depot_id, depots(name), routes(route_code, route_name), buses(registration_number, capacity, bus_types(name, default_capacity))'
            )
            .in('id', tripIds)
        : Promise.resolve({ data: [] }),
    ]);

    const passengersByBooking = new Map<string, PassengerBookingRecord['passengers']>();
    for (const p of passengersRes.data ?? []) {
      const bId = String(p.booking_id);
      const list = passengersByBooking.get(bId) ?? [];
      list.push({
        id: String(p.id),
        seatNumber: String(p.seat_number),
        fullName: String(p.full_name),
        age: Number(p.age),
        gender: p.gender as PassengerGender,
        passengerStatus: p.passenger_status as 'reserved' | 'confirmed' | 'cancelled',
      });
      passengersByBooking.set(bId, list);
    }

    const tripMap = new Map<string, Record<string, unknown>>();
    for (const t of tripsRes.data ?? []) {
      tripMap.set(String(t.id), t as Record<string, unknown>);
    }

    const groupedByTrip = new Map<string, StaffTripReservationSummary>();
    let confirmedBookings = 0;
    let cancelledBookings = 0;
    let totalBookedSeats = 0;

    for (const b of rows) {
      const tripId = String(b.trip_id);
      const t = tripMap.get(tripId);
      const depotObj = t
        ? Array.isArray(t.depots)
          ? (t.depots[0] as { name?: string } | undefined)
          : (t.depots as { name?: string } | null)
        : null;
      const routeObj = t
        ? Array.isArray(t.routes)
          ? (t.routes[0] as { route_code?: string; route_name?: string } | undefined)
          : (t.routes as { route_code?: string; route_name?: string } | null)
        : null;
      const busObj = t
        ? Array.isArray(t.buses)
          ? (t.buses[0] as {
              registration_number?: string;
              capacity?: number | null;
              bus_types?: { name?: string; default_capacity?: number | null } | Array<{ name?: string; default_capacity?: number | null }> | null;
            } | undefined)
          : (t.buses as {
              registration_number?: string;
              capacity?: number | null;
              bus_types?: { name?: string; default_capacity?: number | null } | Array<{ name?: string; default_capacity?: number | null }> | null;
            } | null)
        : null;
      const btObj = busObj?.bus_types
        ? Array.isArray(busObj.bus_types)
          ? busObj.bus_types[0]
          : busObj.bus_types
        : null;

      const seatSpec = buildBusSeatConfiguration({
        busTypeName: btObj?.name ?? null,
        totalSeats: busObj?.capacity ?? btObj?.default_capacity ?? 44,
      });

      if (!groupedByTrip.has(tripId)) {
        groupedByTrip.set(tripId, {
          tripId,
          tripCode: t?.trip_code ? String(t.trip_code) : 'TRIP',
          journeyDate: String(b.journey_date),
          scheduledDeparture: t?.scheduled_departure ? String(t.scheduled_departure) : '',
          scheduledArrival: t?.scheduled_arrival ? String(t.scheduled_arrival) : '',
          tripStatus: (t?.trip_status ?? 'scheduled') as StaffTripReservationSummary['tripStatus'],
          depotId: String(b.depot_id),
          depotName: depotObj?.name ?? 'MSRTC Depot',
          routeCode: routeObj?.route_code ?? '',
          routeName: routeObj?.route_name ?? 'MSRTC Route',
          busRegistrationNumber: busObj?.registration_number ?? null,
          busTypeName: btObj?.name ?? null,
          totalSeats: seatSpec.totalSeats,
          bookedSeats: 0,
          availableSeats: seatSpec.totalSeats,
          confirmedBookingsCount: 0,
          cancelledBookingsCount: 0,
          bookings: [],
        });
      }

      const summary = groupedByTrip.get(tripId)!;
      const bStatus = b.booking_status as BookingStatus;
      const pax = passengersByBooking.get(String(b.id)) ?? [];

      if (bStatus === 'confirmed' || bStatus === 'completed') {
        confirmedBookings += 1;
        summary.confirmedBookingsCount += 1;
        summary.bookedSeats += Number(b.seat_count);
        totalBookedSeats += Number(b.seat_count);
      } else if (bStatus === 'cancelled') {
        cancelledBookings += 1;
        summary.cancelledBookingsCount += 1;
      }

      summary.availableSeats = Math.max(0, summary.totalSeats - summary.bookedSeats);
      summary.bookings.push({
        bookingId: String(b.id),
        pnrNumber: String(b.pnr_number),
        bookingStatus: bStatus,
        paymentStatus: b.payment_status as PassengerBookingRecord['paymentStatus'],
        paymentMode: b.payment_mode as BookingPaymentMode,
        boardingStandName: String(b.boarding_stand_name),
        droppingStandName: String(b.dropping_stand_name),
        contactMobileMasked: maskMobileNumber(String(b.contact_mobile)),
        seatCount: Number(b.seat_count),
        totalAmountInr: b.total_amount_inr !== null ? Number(b.total_amount_inr) : null,
        bookedAt: String(b.booked_at),
        passengers: pax,
      });
    }

    const snapshot: StaffReservationsWorkspaceSnapshot = {
      fetchedAt,
      schemaPending: false,
      totalBookings: rows.length,
      confirmedBookings,
      cancelledBookings,
      totalBookedSeats,
      trips: Array.from(groupedByTrip.values()),
      warnings: [],
    };

    res.status(200).json(snapshot);
  });

  return router;
}
