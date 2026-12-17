import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request } from 'express';

import { evaluateTripLiveEta } from '../src/services/liveEtaEngine.ts';
import {
  buildBusSeatConfiguration,
  DEFAULT_CONFIGURABLE_CANCELLATION_RULES,
  evaluateConfigurableCancellation,
  validatePassengerBookingDetails,
} from '../src/services/seatLayoutEngine.ts';
import {
  parseCsvRecords,
  parseOperatingDays,
  validateOfficialDatasetRows,
} from '../src/services/officialDataValidator.ts';
import {
  buildAlternativeSuggestions,
  buildDelayAlert,
  buildDeterministicLocalizedSummary,
  DEFAULT_RECOMMENDATION_SCORING_CONFIG,
  findVerifiedConnectingJourneys,
  normalizePreferences,
  rankDirectBusServices,
} from '../src/services/recommendationEngine.ts';
import { validateStaffProfile } from '../src/services/staffAuthService.ts';
import {
  enDictionary,
  getRegisteredPassengerLanguages,
  PASSENGER_LANGUAGES,
  translatePassenger,
  type PassengerTranslationKey,
} from '../src/i18n/index.ts';
import { mrDictionary } from '../src/i18n/dictionaries/mr.ts';
import { hiDictionary } from '../src/i18n/dictionaries/hi.ts';
import { guDictionary } from '../src/i18n/dictionaries/gu.ts';
import { knDictionary } from '../src/i18n/dictionaries/kn.ts';
import { teDictionary } from '../src/i18n/dictionaries/te.ts';
import { SupportedLanguage } from '../src/types/navigation.ts';
import { DatabaseStaffRole, StaffRole } from '../src/types/staff.ts';
import type { OrderedRouteStopInput } from '../src/types/liveEta.ts';
import type { CandidateBusService } from '../src/types/aiRecommendation.ts';
import { StaffRoleSource, type StaffProfile } from '../src/types/auth.ts';

import {
  createTicketVerificationPayload,
  ServerSeatLockCoordinator,
  verifyRazorpayPaymentSignature,
  verifyTicketQrPayload,
} from '../server/bookingRoutes.ts';
import { resolveSafeAppOrigin } from '../server/notificationRoutes.ts';
import { isBlockedPrivateOrLoopbackHost } from '../server/officialDataRoutes.ts';
import { sanitizePostgrestFilterValue } from '../server/aiRecommendationRoutes.ts';
import { SlidingWindowRateLimiter } from '../server/security/rateLimiter.ts';

const ROOT_DIR = process.cwd();

// -----------------------------------------------------------------------------
// Shared Fixtures (Vaijapur Depot -> Pune Route — strictly test-only in memory)
// -----------------------------------------------------------------------------
const SAMPLE_STOPS: OrderedRouteStopInput[] = [
  {
    route_stop_id: 'stop-1',
    bus_stand_id: 'stand-vjp',
    stand_code: 'VJP',
    stand_name: 'Vaijapur Bus Stand',
    city: 'Vaijapur',
    stop_sequence: 1,
    distance_from_origin_km: 0,
    scheduled_offset_minutes: 0,
    latitude: 19.9209,
    longitude: 74.7311,
  },
  {
    route_stop_id: 'stop-2',
    bus_stand_id: 'stand-lsr',
    stand_code: 'LSR',
    stand_name: 'Lasur Station',
    city: 'Lasur',
    stop_sequence: 2,
    distance_from_origin_km: 30,
    scheduled_offset_minutes: 40,
    latitude: 19.8511,
    longitude: 75.0044,
  },
  {
    route_stop_id: 'stop-3',
    bus_stand_id: 'stand-csn',
    stand_code: 'CSN',
    stand_name: 'Chhatrapati Sambhajinagar CBS',
    city: 'Chhatrapati Sambhajinagar',
    stop_sequence: 3,
    distance_from_origin_km: 75,
    scheduled_offset_minutes: 105,
    latitude: 19.8762,
    longitude: 75.3433,
  },
  {
    route_stop_id: 'stop-4',
    bus_stand_id: 'stand-pne',
    stand_code: 'PNE',
    stand_name: 'Pune Shivajinagar Stand',
    city: 'Pune',
    stop_sequence: 4,
    distance_from_origin_km: 305,
    scheduled_offset_minutes: 420,
    latitude: 18.5308,
    longitude: 73.8475,
  },
];

function makeBaseEtaInput(overrides: Partial<Parameters<typeof evaluateTripLiveEta>[0]> = {}) {
  const baseDep = '2026-12-06T06:00:00.000Z';
  const baseArr = '2026-12-06T13:00:00.000Z';
  return {
    tripId: 'trip-vjp-pne-001',
    tripCode: 'VJP-PNE-0600',
    journeyDate: '2026-12-06',
    tripStatus: 'in_transit' as const,
    scheduledDeparture: baseDep,
    scheduledArrival: baseArr,
    actualDeparture: baseDep,
    actualArrival: null,
    busId: 'bus-1644',
    busRegistrationNumber: 'MH-20-EX-1644',
    busTypeName: 'Hirkani Semi-Luxury',
    depotName: 'Vaijapur Depot',
    routeId: 'route-vjp-pne',
    routeCode: 'RT-VJP-PNE',
    routeName: 'Vaijapur to Pune Express',
    routeDistanceKm: 305,
    routeEstimatedDurationMinutes: 420,
    stops: SAMPLE_STOPS,
    liveLocation: null,
    stopEvents: [],
    selectedBoardingStopId: 'stop-3',
    selectedDestinationStopId: 'stop-4',
    ...overrides,
  };
}

function makeCandidateService(overrides: Partial<CandidateBusService> = {}): CandidateBusService {
  return {
    tripId: '11111111-1111-4111-8111-111111111111',
    tripCode: 'VJP-PNE-0600',
    journeyDate: '2026-12-08',
    tripStatus: 'scheduled',
    serviceMode: 'daily_trip',
    isBookable: true,
    busId: 'bus-1',
    busRegistrationNumber: 'MH-20-EX-1644',
    busTypeName: 'Hirkani',
    depotId: 'depot-vjp',
    depotName: 'Vaijapur Depot',
    divisionId: 'div-csn',
    routeId: 'route-1',
    routeCode: 'RT-VJP-PNE',
    routeName: 'Vaijapur to Pune Express',
    serviceName: 'Morning Express',
    boardingStopId: 'stop-1',
    boardingStandId: 'stand-vjp',
    boardingStandName: 'Vaijapur Bus Stand',
    droppingStopId: 'stop-4',
    droppingStandId: 'stand-pne',
    droppingStandName: 'Pune Shivajinagar Stand',
    scheduledDeparture: '2026-12-08T06:00:00.000Z',
    scheduledArrival: '2026-12-08T12:30:00.000Z',
    expectedDeparture: '2026-12-08T06:00:00.000Z',
    expectedArrival: '2026-12-08T12:30:00.000Z',
    durationMinutes: 390,
    totalSeats: 44,
    bookedSeatsCount: 14,
    lockedSeatsCount: 2,
    availableSeats: 28,
    baseFareInr: 420,
    reservationFeeInr: 15,
    fareVerified: true,
    delayStatus: 'ON_TIME',
    estimatedDelayMinutes: 0,
    isLiveGpsActive: true,
    currentLocationLabel: 'Approaching Lasur Station',
    lastGpsUpdateTime: '2026-12-08T06:35:00.000Z',
    ...overrides,
  };
}

// =============================================================================
// 1. GPS, LIVE ETA, DELAY DETECTION & ROUTE PROGRESS
// =============================================================================
test('GPS & ETA: valid live coordinates compute ETA, remaining distance, and route progress', () => {
  const nowMs = Date.parse('2026-12-06T06:50:00.000Z');
  const res = evaluateTripLiveEta(
    makeBaseEtaInput({
      liveLocation: {
        trip_id: 'trip-vjp-pne-001',
        bus_id: 'bus-1644',
        depot_id: 'depot-vjp',
        latitude: 19.8511,
        longitude: 75.0044,
        accuracy_meters: 12,
        speed_kmph: 48,
        heading_deg: 110,
        gps_recorded_at: new Date(nowMs - 20_000).toISOString(),
        server_received_at: new Date(nowMs - 15_000).toISOString(),
        tracking_state: 'active',
        is_active: true,
        updated_at: new Date(nowMs - 15_000).toISOString(),
      },
    }),
    nowMs
  );

  assert.equal(res.gpsValidation.isValidLive, true);
  assert.equal(res.gpsValidation.state, 'valid');
  assert.ok(res.expectedBoardingArrivalTime !== null);
  assert.ok(res.remainingDistanceToBoardingKm !== null && res.remainingDistanceToBoardingKm > 0);
  assert.equal(res.routeProgress.length, 4);
  assert.ok(res.lastGpsUpdateTime !== null);
});

test('GPS & ETA: invalid coordinates (Null Island / out-of-range) & future drift rejected safely', () => {
  const nowMs = Date.parse('2026-12-06T07:00:00.000Z');
  const nullIsland = evaluateTripLiveEta(
    makeBaseEtaInput({
      liveLocation: {
        trip_id: 'trip-vjp-pne-001',
        bus_id: 'bus-1644',
        depot_id: 'depot-vjp',
        latitude: 0,
        longitude: 0,
        accuracy_meters: 10,
        speed_kmph: 45,
        heading_deg: 0,
        gps_recorded_at: new Date(nowMs - 10_000).toISOString(),
        server_received_at: new Date(nowMs - 8_000).toISOString(),
        tracking_state: 'active',
        is_active: true,
        updated_at: new Date(nowMs - 8_000).toISOString(),
      },
    }),
    nowMs
  );
  assert.equal(nullIsland.gpsValidation.isValidLive, false);
  assert.equal(nullIsland.gpsValidation.state, 'invalid_coordinates');
  assert.equal(nullIsland.delayStatus, 'LOCATION_UNAVAILABLE');
  assert.equal(nullIsland.lastGpsUpdateTime, null);

  const futureSkew = evaluateTripLiveEta(
    makeBaseEtaInput({
      liveLocation: {
        trip_id: 'trip-vjp-pne-001',
        bus_id: 'bus-1644',
        depot_id: 'depot-vjp',
        latitude: 19.8511,
        longitude: 75.0044,
        accuracy_meters: 10,
        speed_kmph: 45,
        heading_deg: 0,
        gps_recorded_at: new Date(nowMs + 10 * 60_000).toISOString(),
        server_received_at: new Date(nowMs).toISOString(),
        tracking_state: 'active',
        is_active: true,
        updated_at: new Date(nowMs).toISOString(),
      },
    }),
    nowMs
  );
  assert.equal(futureSkew.gpsValidation.isValidLive, false);
  assert.equal(futureSkew.gpsValidation.state, 'invalid_coordinates');
  assert.equal(futureSkew.lastGpsUpdateTime, null);
});

test('GPS & ETA: permission denied, offline, stale (>3m), and unavailable (>10m) fail safely', () => {
  const nowMs = Date.parse('2026-12-06T07:00:00.000Z');

  for (const state of ['permission_denied', 'offline'] as const) {
    const res = evaluateTripLiveEta(
      makeBaseEtaInput({
        liveLocation: {
          trip_id: 'trip-vjp-pne-001',
          bus_id: 'bus-1644',
          depot_id: 'depot-vjp',
          latitude: 19.8511,
          longitude: 75.0044,
          accuracy_meters: 10,
          speed_kmph: 0,
          heading_deg: 0,
          gps_recorded_at: new Date(nowMs - 30_000).toISOString(),
          server_received_at: new Date(nowMs - 25_000).toISOString(),
          tracking_state: state,
          is_active: false,
          updated_at: new Date(nowMs - 25_000).toISOString(),
        },
      }),
      nowMs
    );
    assert.equal(res.gpsValidation.isValidLive, false);
    assert.equal(res.delayStatus, 'LOCATION_UNAVAILABLE');
    assert.equal(res.expectedBoardingArrivalTime, null);
  }

  const stale = evaluateTripLiveEta(
    makeBaseEtaInput({
      liveLocation: {
        trip_id: 'trip-vjp-pne-001',
        bus_id: 'bus-1644',
        depot_id: 'depot-vjp',
        latitude: 19.8511,
        longitude: 75.0044,
        accuracy_meters: 10,
        speed_kmph: 40,
        heading_deg: 0,
        gps_recorded_at: new Date(nowMs - 5 * 60_000).toISOString(),
        server_received_at: new Date(nowMs - 5 * 60_000).toISOString(),
        tracking_state: 'active',
        is_active: true,
        updated_at: new Date(nowMs - 5 * 60_000).toISOString(),
      },
    }),
    nowMs
  );
  assert.equal(stale.gpsValidation.state, 'stale');
  assert.equal(stale.gpsValidation.isValidLive, false);
  assert.equal(stale.delayStatus, 'LOCATION_UNAVAILABLE');

  const unavailable = evaluateTripLiveEta(
    makeBaseEtaInput({
      liveLocation: {
        trip_id: 'trip-vjp-pne-001',
        bus_id: 'bus-1644',
        depot_id: 'depot-vjp',
        latitude: 19.8511,
        longitude: 75.0044,
        accuracy_meters: 10,
        speed_kmph: 40,
        heading_deg: 0,
        gps_recorded_at: new Date(nowMs - 15 * 60_000).toISOString(),
        server_received_at: new Date(nowMs - 15 * 60_000).toISOString(),
        tracking_state: 'active',
        is_active: true,
        updated_at: new Date(nowMs - 15 * 60_000).toISOString(),
      },
    }),
    nowMs
  );
  assert.equal(unavailable.gpsValidation.state, 'unavailable');
  assert.equal(unavailable.gpsValidation.isValidLive, false);
});

test('GPS & ETA: route deviation (>5 km), cancelled trip, and bus reassignment discard stale telemetry & timestamp', () => {
  const nowMs = Date.parse('2026-12-06T07:00:00.000Z');

  // Route deviation: bus is in Mumbai (far off Vaijapur-Pune corridor)
  const deviated = evaluateTripLiveEta(
    makeBaseEtaInput({
      liveLocation: {
        trip_id: 'trip-vjp-pne-001',
        bus_id: 'bus-1644',
        depot_id: 'depot-vjp',
        latitude: 19.076,
        longitude: 72.8777,
        accuracy_meters: 15,
        speed_kmph: 50,
        heading_deg: 180,
        gps_recorded_at: new Date(nowMs - 20_000).toISOString(),
        server_received_at: new Date(nowMs - 15_000).toISOString(),
        tracking_state: 'active',
        is_active: true,
        updated_at: new Date(nowMs - 15_000).toISOString(),
      },
    }),
    nowMs
  );
  assert.equal(deviated.gpsValidation.isRouteDeviated, true);

  // Bus reassignment: liveLocation belongs to old bus-9999, trip now has bus-1644
  const reassigned = evaluateTripLiveEta(
    makeBaseEtaInput({
      busId: 'bus-1644',
      liveLocation: {
        trip_id: 'trip-vjp-pne-001',
        bus_id: 'bus-9999-old',
        depot_id: 'depot-vjp',
        latitude: 19.8511,
        longitude: 75.0044,
        accuracy_meters: 10,
        speed_kmph: 45,
        heading_deg: 90,
        gps_recorded_at: new Date(nowMs - 10_000).toISOString(),
        server_received_at: new Date(nowMs - 8_000).toISOString(),
        tracking_state: 'active',
        is_active: true,
        updated_at: new Date(nowMs - 8_000).toISOString(),
      },
    }),
    nowMs
  );
  assert.equal(reassigned.gpsValidation.state, 'bus_reassigned');
  assert.equal(reassigned.gpsValidation.isValidLive, false);
  assert.equal(reassigned.lastGpsUpdateTime, null);

  // Cancelled trip
  const cancelled = evaluateTripLiveEta(
    makeBaseEtaInput({
      tripStatus: 'cancelled',
      liveLocation: {
        trip_id: 'trip-vjp-pne-001',
        bus_id: 'bus-1644',
        depot_id: 'depot-vjp',
        latitude: 19.8511,
        longitude: 75.0044,
        accuracy_meters: 10,
        speed_kmph: 45,
        heading_deg: 90,
        gps_recorded_at: new Date(nowMs - 10_000).toISOString(),
        server_received_at: new Date(nowMs - 8_000).toISOString(),
        tracking_state: 'active',
        is_active: true,
        updated_at: new Date(nowMs - 8_000).toISOString(),
      },
    }),
    nowMs
  );
  assert.equal(cancelled.delayStatus, 'CANCELLED');
  assert.equal(cancelled.lastGpsUpdateTime, null);
});

// =============================================================================
// 2. BOOKING CONCURRENCY, PAYMENT VERIFICATION, QR, VALIDATION & CANCELLATION
// =============================================================================
test('Booking Concurrency: simultaneous 2-passenger race on same seat & lock expiry recovery', () => {
  const coord = new ServerSeatLockCoordinator();
  const t0 = Date.parse('2026-12-06T08:00:00.000Z');

  const p1 = coord.acquireLocks({
    tripId: 'trip-1',
    seatNumbers: ['S1', 'S2'],
    holderSessionId: 'passenger-session-alpha',
    ttlSeconds: 300,
    nowMs: t0,
  });
  assert.equal(p1.ok, true);

  // Passenger 2 races for S2 immediately -> conflict
  const p2Race = coord.acquireLocks({
    tripId: 'trip-1',
    seatNumbers: ['S2', 'S3'],
    holderSessionId: 'passenger-session-beta',
    ttlSeconds: 300,
    nowMs: t0 + 5_000,
  });
  assert.equal(p2Race.ok, false);
  assert.deepEqual(p2Race.conflictSeats, ['S2']);

  // After lock TTL expires (301s later), Passenger 2 acquires S2 cleanly
  const p2AfterExpiry = coord.acquireLocks({
    tripId: 'trip-1',
    seatNumbers: ['S2', 'S3'],
    holderSessionId: 'passenger-session-beta',
    ttlSeconds: 300,
    nowMs: t0 + 301_000,
  });
  assert.equal(p2AfterExpiry.ok, true);
});

test('Payment & QR Security: Razorpay HMAC-SHA256 verification and zero-PII ticket QR verification', () => {
  const secret = 'rzp_test_secret_1234567890';
  const orderId = 'order_MSRTC001';
  const paymentId = 'pay_MSRTC001';
  const validSig = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  assert.equal(
    verifyRazorpayPaymentSignature({ orderId, paymentId, signature: validSig, keySecret: secret }),
    true
  );
  assert.equal(
    verifyRazorpayPaymentSignature({
      orderId,
      paymentId,
      signature: validSig.replace(/.$/, validSig.endsWith('0') ? '1' : '0'),
      keySecret: secret,
    }),
    false
  );
  assert.equal(
    verifyRazorpayPaymentSignature({
      orderId,
      paymentId: 'pay_TAMPERED',
      signature: validSig,
      keySecret: secret,
    }),
    false
  );

  const qr = createTicketVerificationPayload('MSRTC-AB12CD34', 'booking-uuid-001');
  assert.equal(verifyTicketQrPayload(qr.verificationCode, 'MSRTC-AB12CD34', 'booking-uuid-001'), true);
  assert.equal(verifyTicketQrPayload(qr.verificationCode, 'MSRTC-AB12CD34', 'booking-uuid-002'), false);
  assert.ok(!qr.qrPayload.includes('9876543210'));
});

test('Booking Validation: accepts all 6 Indian scripts + English names while rejecting XSS/digits/bad mobiles', () => {
  const multilingualNames = [
    'Rohit Ingle',
    'रोहित इंगळे',
    'प्रिया शर्मा',
    'કેતન પટેલ',
    'ರವಿ ಕುಮಾರ್',
    'రమేష్ రావు',
  ];

  const validCheck = validatePassengerBookingDetails({
    passengers: multilingualNames.map((fullName, i) => ({
      seatNumber: `S${i + 1}`,
      fullName,
      age: 28,
      gender: 'male',
    })),
    contactMobile: '9876543210',
    boardingStopId: 'stop-1',
    droppingStopId: 'stop-4',
  });
  assert.equal(validCheck.valid, true, `Unexpected validation errors: ${JSON.stringify(validCheck.errors)}`);

  const badCheck = validatePassengerBookingDetails({
    passengers: [
      { seatNumber: 'S1', fullName: '<script>alert(1)</script>', age: 25, gender: 'male' },
    ],
    contactMobile: '1234567890',
    boardingStopId: 'stop-1',
    droppingStopId: 'stop-1',
  });
  assert.equal(badCheck.valid, false);
  assert.ok(badCheck.errors.passenger_0_fullName);
  assert.ok(badCheck.errors.contactMobile);
  assert.ok(badCheck.errors.droppingStopId);
});

test('Seat Layout & Cancellation Rules: seat counts and configurable refund tiers', () => {
  const seater = buildBusSeatConfiguration({ busTypeName: 'Hirkani 2+2', totalSeats: 44 });
  assert.equal(seater.seats.length, 44);
  const sleeper = buildBusSeatConfiguration({ busTypeName: 'Shivshahi Sleeper', totalSeats: 30 });
  assert.equal(sleeper.hasSleeperBerths, true);
  assert.equal(sleeper.seats.length, 30);

  const depIso = '2026-12-10T10:00:00.000Z';
  const earlyCancel = evaluateConfigurableCancellation({
    scheduledDepartureIso: depIso,
    totalPaidInr: 500,
    rules: DEFAULT_CONFIGURABLE_CANCELLATION_RULES,
    nowMs: Date.parse('2026-12-08T10:00:00.000Z'), // 48h before
  });
  assert.equal(earlyCancel.canCancel, true);
  assert.ok(earlyCancel.refundPercentage >= 75);

  const postDeparture = evaluateConfigurableCancellation({
    scheduledDepartureIso: depIso,
    totalPaidInr: 500,
    rules: DEFAULT_CONFIGURABLE_CANCELLATION_RULES,
    nowMs: Date.parse('2026-12-10T11:00:00.000Z'), // 1h after
  });
  assert.equal(postDeparture.canCancel, false);
});

// =============================================================================
// 3. OFFICIAL MSRTC DATA VALIDATOR
// =============================================================================
test('Official Data Validator: CSV parsing, depot-scope enforcement, and multi-date bus reassignment', () => {
  const csv = [
    'trip_code,route_code,depot_code,bus_registration_number,journey_date,scheduled_departure_time,scheduled_arrival_time,arrival_day_offset,trip_status',
    'TRP-001,RT-VJP-PNE,DEP-VJP,MH-20-EX-1644,2026-12-08,06:00,13:00,0,scheduled',
    'TRP-002,RT-VJP-NSK,DEP-VJP,MH-20-EX-1644,2026-12-09,07:00,11:00,0,scheduled',
  ].join('\n');

  const parsedRows = parseCsvRecords(csv);
  assert.equal(parsedRows.length, 2);

  const validation = validateOfficialDatasetRows('daily_trips', parsedRows, {
    allowedDepotCode: 'DEP-VJP',
    existingDivisionCodes: new Set(['DIV-CSN']),
    existingDepotCodes: new Set(['DEP-VJP', 'DEP-PNE']),
    existingBusTypeCodes: new Set(['HIRKANI']),
    existingBusRegistrations: new Set(['MH-20-EX-1644']),
    existingBusStandCodes: new Set(['VJP', 'PNE', 'NSK']),
    existingRouteCodes: new Set(['RT-VJP-PNE', 'RT-VJP-NSK']),
    existingTimetableCodes: new Set(),
    existingTripCodes: new Set(),
  });
  assert.equal(validation.errors.length, 0);
  assert.equal(validation.validRows.length, 2);

  // Depot scope violation: Vaijapur officer cannot upload DEP-PNE rows
  const crossDepot = validateOfficialDatasetRows(
    'buses',
    [
      {
        registration_number: 'MH-12-PQ-1111',
        bus_type_code: 'HIRKANI',
        capacity: '45',
        depot_code: 'DEP-PNE',
        operational_status: 'active',
      },
    ],
    {
      allowedDepotCode: 'DEP-VJP',
      existingDivisionCodes: new Set(['DIV-CSN']),
      existingDepotCodes: new Set(['DEP-VJP', 'DEP-PNE']),
      existingBusTypeCodes: new Set(['HIRKANI']),
      existingBusRegistrations: new Set(),
      existingBusStandCodes: new Set(),
      existingRouteCodes: new Set(),
      existingTimetableCodes: new Set(),
      existingTripCodes: new Set(),
    }
  );
  assert.ok(crossDepot.errors.some((e) => e.code === 'DEPOT_SCOPE_VIOLATION'));
  assert.deepEqual(parseOperatingDays('Weekdays'), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
});

// =============================================================================
// 4. MULTILINGUAL 6-LANGUAGE PARITY & PLACEHOLDER INTEGRITY
// =============================================================================
test('Multilingual i18n: all 6 languages have 100% key parity, non-empty strings, and matching {{placeholders}}', () => {
  assert.equal(PASSENGER_LANGUAGES.length, 6);
  const registered = getRegisteredPassengerLanguages();
  for (const lang of [
    SupportedLanguage.English,
    SupportedLanguage.Marathi,
    SupportedLanguage.Hindi,
    SupportedLanguage.Gujarati,
    SupportedLanguage.Kannada,
    SupportedLanguage.Telugu,
  ]) {
    assert.ok(registered.includes(lang), `Missing registered language: ${lang}`);
  }

  const dicts: Array<[string, Record<string, string>]> = [
    ['mr', mrDictionary],
    ['hi', hiDictionary],
    ['gu', guDictionary],
    ['kn', knDictionary],
    ['te', teDictionary],
  ];

  const enKeys = Object.keys(enDictionary) as PassengerTranslationKey[];
  assert.ok(enKeys.length >= 400, `Expected >=400 translation keys, got ${enKeys.length}`);

  const extractPlaceholders = (text: string) =>
    Array.from(text.matchAll(/\{\{(\w+)\}\}/g))
      .map((m) => m[1])
      .sort();

  for (const [code, dict] of dicts) {
    for (const key of enKeys) {
      const translated = dict[key];
      assert.ok(
        typeof translated === 'string' && translated.trim().length > 0,
        `Language "${code}" missing or empty key "${key}"`
      );
      const enVars = extractPlaceholders(enDictionary[key]);
      const trVars = extractPlaceholders(translated);
      assert.deepEqual(
        trVars,
        enVars,
        `Placeholder mismatch for "${code}.${key}": expected ${JSON.stringify(enVars)}, got ${JSON.stringify(trVars)}`
      );
    }
  }

  // Fallback check on unsupported language
  assert.equal(
    translatePassenger('xx-unknown', 'nav.home'),
    enDictionary['nav.home']
  );
});

// =============================================================================
// 5. AI SMART BUS RECOMMENDATION ENGINE
// =============================================================================
test('AI Recommendations: ranking, exclusion of full/cancelled buses, delay alert non-mutation, connecting journeys & multilingual summary', () => {
  const fastBus = makeCandidateService({
    tripId: 'trip-fast',
    busRegistrationNumber: 'MH-20-EX-1644',
    scheduledDeparture: '2026-12-08T06:00:00.000Z',
    expectedArrival: '2026-12-08T11:30:00.000Z',
    durationMinutes: 330,
    availableSeats: 24,
  });
  const delayedBus = makeCandidateService({
    tripId: 'trip-delayed',
    busRegistrationNumber: 'MH-20-EX-2200',
    scheduledDeparture: '2026-12-08T05:30:00.000Z',
    scheduledArrival: '2026-12-08T11:45:00.000Z',
    expectedArrival: '2026-12-08T12:30:00.000Z',
    durationMinutes: 420,
    availableSeats: 10,
    delayStatus: 'DELAYED',
    estimatedDelayMinutes: 45,
  });
  const fullBus = makeCandidateService({
    tripId: 'trip-full',
    busRegistrationNumber: 'MH-20-EX-3300',
    availableSeats: 0,
    isBookable: false,
  });
  const cancelledBus = makeCandidateService({
    tripId: 'trip-cancelled',
    busRegistrationNumber: 'MH-20-EX-4400',
    tripStatus: 'cancelled',
    delayStatus: 'CANCELLED',
    isBookable: false,
  });

  const ranked = rankDirectBusServices({
    candidates: [fastBus, delayedBus, fullBus, cancelledBus],
    preferences: normalizePreferences({ mode: 'earliest_arrival', minSeatsRequired: 2 }),
    config: DEFAULT_RECOMMENDATION_SCORING_CONFIG,
  });

  assert.equal(ranked.recommendedBuses.length, 2);
  assert.equal(ranked.recommendedBuses[0].service.tripId, 'trip-fast');
  assert.equal(ranked.unavailableDirectServices.length, 2);

  const alternatives = buildAlternativeSuggestions({
    referenceService: delayedBus,
    recommendedBuses: ranked.recommendedBuses,
    config: DEFAULT_RECOMMENDATION_SCORING_CONFIG,
  });
  assert.ok(alternatives.length >= 1);

  const delayAlert = buildDelayAlert({
    affectedService: delayedBus,
    alternatives,
    config: DEFAULT_RECOMMENDATION_SCORING_CONFIG,
  });
  assert.ok(delayAlert !== null);
  assert.equal(delayAlert.estimatedDelayMinutes, 45);
  assert.match(delayAlert.bookingUntouchedNotice, /never automatically cancelled or modified/i);

  // Connecting journey validation (valid transfer 45 min vs tight transfer 5 min)
  const leg1 = makeCandidateService({
    tripId: 'leg-1',
    boardingStandId: 'stand-a',
    boardingStandName: 'Vaijapur',
    droppingStandId: 'stand-mid',
    droppingStandName: 'Chhatrapati Sambhajinagar',
    scheduledDeparture: '2026-12-08T06:00:00.000Z',
    expectedArrival: '2026-12-08T08:00:00.000Z',
    scheduledArrival: '2026-12-08T08:00:00.000Z',
    availableSeats: 12,
  });
  const leg2Valid = makeCandidateService({
    tripId: 'leg-2-ok',
    boardingStandId: 'stand-mid',
    boardingStandName: 'Chhatrapati Sambhajinagar',
    droppingStandId: 'stand-b',
    droppingStandName: 'Kolhapur',
    scheduledDeparture: '2026-12-08T08:45:00.000Z',
    expectedDeparture: '2026-12-08T08:45:00.000Z',
    scheduledArrival: '2026-12-08T14:00:00.000Z',
    expectedArrival: '2026-12-08T14:00:00.000Z',
    availableSeats: 15,
  });
  const leg2TooTight = makeCandidateService({
    tripId: 'leg-2-tight',
    boardingStandId: 'stand-mid',
    boardingStandName: 'Chhatrapati Sambhajinagar',
    droppingStandId: 'stand-b',
    droppingStandName: 'Kolhapur',
    scheduledDeparture: '2026-12-08T08:05:00.000Z',
    expectedDeparture: '2026-12-08T08:05:00.000Z',
    scheduledArrival: '2026-12-08T13:00:00.000Z',
    expectedArrival: '2026-12-08T13:00:00.000Z',
    availableSeats: 15,
  });
  const connections = findVerifiedConnectingJourneys({
    firstLegCandidates: [leg1],
    secondLegCandidates: [leg2Valid, leg2TooTight],
    minSeatsRequired: 2,
    config: DEFAULT_RECOMMENDATION_SCORING_CONFIG,
  });
  assert.equal(connections.length, 1);
  assert.equal(connections[0].secondLeg.service.tripId, 'leg-2-ok');

  // Multilingual deterministic summary preserves bus registration verbatim across all 6 languages
  for (const lang of Object.values(SupportedLanguage)) {
    const summary = buildDeterministicLocalizedSummary({
      language: lang,
      fromStand: 'Vaijapur',
      toStand: 'Pune',
      journeyDate: '2026-12-08',
      recommendedBuses: ranked.recommendedBuses,
      unavailableDirectServices: ranked.unavailableDirectServices,
      alternatives,
      connectingJourneys: [],
      delayAlert,
    });
    assert.ok(summary.includes('MH-20-EX-1644'), `Bus number missing in ${lang} summary`);
  }
});

// =============================================================================
// 6. SECURITY HARDENING & STATIC AUDIT REGRESSION TESTS
// =============================================================================
test('Security: Origin header injection blocked in notification email links', () => {
  const prevAppBase = process.env.APP_BASE_URL;
  const prevAppUrl = process.env.APP_URL;
  delete process.env.APP_BASE_URL;
  delete process.env.APP_URL;

  try {
    const spoofedReq = {
      headers: {
        host: 'msrtc-portal.example.gov.in',
        'x-forwarded-proto': 'https',
        origin: 'https://evil-phishing.example',
      },
      protocol: 'https',
    } as unknown as Request;
    assert.equal(resolveSafeAppOrigin(spoofedReq), 'https://msrtc-portal.example.gov.in');

    const matchingReq = {
      headers: {
        host: 'msrtc-portal.example.gov.in',
        'x-forwarded-proto': 'https',
        origin: 'https://msrtc-portal.example.gov.in',
      },
      protocol: 'https',
    } as unknown as Request;
    assert.equal(resolveSafeAppOrigin(matchingReq), 'https://msrtc-portal.example.gov.in');
  } finally {
    if (prevAppBase !== undefined) process.env.APP_BASE_URL = prevAppBase;
    if (prevAppUrl !== undefined) process.env.APP_URL = prevAppUrl;
  }
});

test('Security: SSRF host blocklist blocks all loopback, private, metadata, IPv6, mapped, and numeric IP bypasses', () => {
  const blockedHosts = [
    'localhost',
    'sub.localhost',
    '127.0.0.1',
    '127.12.34.56',
    '0.0.0.0',
    '0.1.2.3',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.10',
    '169.254.169.254',
    '100.64.0.1',
    '224.0.0.1',
    '::1',
    '[::1]',
    '::',
    '[::]',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    '::ffff:7f00:1',
    '2130706433',
    '0x7f000001',
    '0177.0.0.1',
    'internal-db.local',
    'metadata.google.internal',
  ];
  for (const host of blockedHosts) {
    assert.equal(isBlockedPrivateOrLoopbackHost(host), true, `Expected host "${host}" to be blocked`);
  }

  assert.equal(isBlockedPrivateOrLoopbackHost('api.msrtc.maharashtra.gov.in'), false);
  assert.equal(isBlockedPrivateOrLoopbackHost('172.32.0.1'), false);
});

test('Security: PostgREST filter sanitizer strips injection characters and rate limiter enforces window', () => {
  const sanitized = sanitizePostgrestFilterValue('Pune),id.neq.0,name.ilike.%*');
  assert.ok(!sanitized.includes(','));
  assert.ok(!sanitized.includes('('));
  assert.ok(!sanitized.includes(')'));
  assert.ok(!sanitized.includes('%'));
  assert.ok(!sanitized.includes('*'));

  const limiter = new SlidingWindowRateLimiter(3, 60_000);
  const t0 = 1_000_000;
  assert.equal(limiter.consume('ip:1', t0).allowed, true);
  assert.equal(limiter.consume('ip:1', t0 + 1000).allowed, true);
  assert.equal(limiter.consume('ip:1', t0 + 2000).allowed, true);
  const blocked = limiter.consume('ip:1', t0 + 3000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);
  // After window elapses, allowed again
  assert.equal(limiter.consume('ip:1', t0 + 61_000).allowed, true);
});

test('Security: Staff profile validation enforces active status and org scope', () => {
  const baseProfile: StaffProfile = {
    id: 'user-1',
    email: 'officer@msrtc.gov.in',
    fullName: 'Depot Manager',
    employeeCode: 'MSRTC-DM-01',
    phone: '9876543210',
    role: StaffRole.Operations,
    databaseRole: DatabaseStaffRole.DepotManager,
    roleId: 'role-dm',
    roleLabel: 'Depot Manager',
    roleSource: StaffRoleSource.ProfilesTable,
    divisionId: 'div-csn',
    divisionName: 'Chhatrapati Sambhajinagar',
    divisionStatus: 'active',
    depotId: 'depot-vjp',
    depotName: 'Vaijapur Depot',
    depotDivisionId: 'div-csn',
    depotStatus: 'active',
    status: 'active',
    isActive: true,
    profileExists: true,
    approvedModules: null,
  };

  assert.equal(validateStaffProfile(baseProfile).valid, true);
  assert.equal(validateStaffProfile({ ...baseProfile, status: 'invited', isActive: false }).valid, false);
  assert.equal(validateStaffProfile({ ...baseProfile, status: 'suspended', isActive: false }).valid, false);
  assert.equal(validateStaffProfile({ ...baseProfile, status: 'inactive', isActive: false }).valid, false);
  assert.equal(validateStaffProfile({ ...baseProfile, depotId: null }).valid, false);
  assert.equal(
    validateStaffProfile({ ...baseProfile, depotDivisionId: 'div-other' }).valid,
    false
  );
});

test('Security Static Audit: RLS enabled on all SQL tables, search_path on all SECURITY DEFINER functions, zero secret leaks in src/', () => {
  const migDir = path.join(ROOT_DIR, 'supabase', 'migrations');
  const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(files.length >= 18, `Expected >=18 SQL migrations, found ${files.length}`);

  const tables = new Set<string>();
  const rlsEnabled = new Set<string>();
  const missingSearchPath: string[] = [];

  for (const file of files) {
    const sql = fs.readFileSync(path.join(migDir, file), 'utf8');
    for (const m of sql.matchAll(/CREATE TABLE(?:\s+IF NOT EXISTS)?\s+public\.([a-zA-Z0-9_]+)/gi)) {
      tables.add(m[1]);
    }
    for (const m of sql.matchAll(/ALTER TABLE\s+public\.([a-zA-Z0-9_]+)\s+ENABLE ROW LEVEL SECURITY/gi)) {
      rlsEnabled.add(m[1]);
    }
    const fnBlocks = sql.split(/CREATE(?:\s+OR\s+REPLACE)?\s+FUNCTION/gi).slice(1);
    for (const block of fnBlocks) {
      const header = block.slice(0, 600);
      if (/SECURITY\s+DEFINER/i.test(header) && !/SET\s+search_path\s*=/i.test(header)) {
        missingSearchPath.push(`${file}: ${header.slice(0, 80)}`);
      }
    }
  }

  const missingRls = [...tables].filter((t) => !rlsEnabled.has(t));
  assert.deepEqual(missingRls, [], `Tables missing RLS: ${missingRls.join(', ')}`);
  assert.deepEqual(missingSearchPath, [], `SECURITY DEFINER missing search_path: ${missingSearchPath.join('; ')}`);

  // Verify Phase 13 hardening migration tightens bus_seat_configurations
  const phase13Sql = fs.readFileSync(
    path.join(migDir, '20261206000500_phase13_security_and_booking_hardening.sql'),
    'utf8'
  );
  assert.match(phase13Sql, /DROP POLICY IF EXISTS "Authorized officers can manage seat configurations"/);
  assert.match(phase13Sql, /can_manage_depot_fleet/);

  // Scan src/ for forbidden patterns (dangerouslySetInnerHTML, window.alert, window.open, server secret reads)
  const srcDir = path.join(ROOT_DIR, 'src');
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : full.endsWith('.ts') || full.endsWith('.tsx') ? [full] : [];
    });

  for (const filePath of walk(srcDir)) {
    const content = fs.readFileSync(filePath, 'utf8');
    assert.ok(!content.includes('dangerouslySetInnerHTML'), `Found dangerouslySetInnerHTML in ${filePath}`);
    assert.ok(!/\bwindow\.alert\s*\(/.test(content), `Found window.alert in ${filePath}`);
    assert.ok(!/\bwindow\.open\s*\(/.test(content), `Found window.open in ${filePath}`);
    assert.ok(!/process\.env\.(SUPABASE_SERVICE_ROLE_KEY|GEMINI_API_KEY|RAZORPAY_KEY_SECRET)/.test(content), `Server secret read in frontend ${filePath}`);
  }
});

// =============================================================================
// 7. LIVE HTTP SERVER & RBAC INTEGRATION TESTS (Port 3000)
// =============================================================================
const RUN_LIVE = process.env.RUN_LIVE_HTTP_TESTS === '1';
const BASE_URL = process.env.TEST_BASE_URL ?? 'http://127.0.0.1:3000';

test('Live HTTP RBAC & API Validation', { skip: !RUN_LIVE }, async () => {
  // 1. Protected staff APIs must strictly reject unauthenticated requests (401)
  const protectedEndpoints: Array<{ method: 'GET' | 'POST'; path: string }> = [
    { method: 'GET', path: '/api/org/bootstrap' },
    { method: 'GET', path: '/api/notifications' },
    { method: 'GET', path: '/api/official-data/api-status' },
    { method: 'GET', path: '/api/bookings/staff/reservations' },
    { method: 'GET', path: '/api/ai/staff/analytics' },
    { method: 'POST', path: '/api/staff/approve-and-provision' },
    { method: 'POST', path: '/api/staff/account-lifecycle' },
  ];

  for (const ep of protectedEndpoints) {
    const res = await fetch(`${BASE_URL}${ep.path}`, {
      method: ep.method,
      headers: { 'Content-Type': 'application/json' },
      body: ep.method === 'POST' ? JSON.stringify({}) : undefined,
    });
    assert.ok(
      res.status === 401 || res.status === 503,
      `Expected 401/503 for unauthenticated ${ep.method} ${ep.path}, got ${res.status}`
    );
  }

  // 2. Public non-sensitive endpoints must return 200 without leaking secrets
  for (const pubPath of [
    '/api/bookings/payment-config',
    '/api/ai/status',
    '/api/staff/provisioning-status',
  ]) {
    const res = await fetch(`${BASE_URL}${pubPath}`);
    assert.equal(res.status, 200, `Expected 200 for ${pubPath}, got ${res.status}`);
    const text = await res.text();
    assert.ok(!text.includes('eyJhbGciOi'), `Potential JWT/secret leaked in ${pubPath}`);
    assert.ok(!text.includes('AIza'), `Potential API key leaked in ${pubPath}`);
  }

  // 3. Input validation errors return 400 cleanly
  const badChecks: Array<{ path: string; body: Record<string, unknown> }> = [
    { path: '/api/bookings/locks', body: { tripId: 'invalid', seatNumbers: [], holderSessionId: 'x' } },
    { path: '/api/bookings/create', body: { tripId: 'invalid' } },
    { path: '/api/bookings/lookup', body: { pnrNumber: 'BAD', contactMobile: '123' } },
    { path: '/api/bookings/cancel', body: { pnrNumber: 'BAD', contactMobile: '123' } },
    { path: '/api/ai/recommend', body: { fromStand: 'Pune', toStand: 'Pune', journeyDate: '2026-12-08' } },
    { path: '/api/ai/chat', body: { message: '' } },
  ];

  for (const check of badChecks) {
    const res = await fetch(`${BASE_URL}${check.path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(check.body),
    });
    assert.ok(
      res.status === 400 || res.status === 503,
      `Expected 400/503 for invalid ${check.path}, got ${res.status}`
    );
  }

  // 4. SPA routes serve HTML 200 cleanly
  for (const route of ['/', '/book-tickets', '/my-bookings', '/smart-assistant', '/staff/login']) {
    const res = await fetch(`${BASE_URL}${route}`);
    assert.equal(res.status, 200, `Expected 200 for SPA route ${route}, got ${res.status}`);
  }
});
