import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  checkGpsSourceConflict,
  CONDUCTOR_INCIDENT_CATEGORIES,
  parseTicketLookupInput,
  resolveConductorDisplayStatus,
  validateConductorGpsReading,
  validateConductorIncidentInput,
  validateConductorProfileUpdate,
  validateConductorStopAction,
  validateConductorTripComplete,
  validateConductorTripStart,
} from '../server/conductor/conductorValidation.ts';
import {
  createTicketVerificationPayload,
  verifyTicketQrPayload,
} from '../server/bookingRoutes.ts';

const ROOT_DIR = process.cwd();

test('Conductor — Display status maps all trip lifecycle states accurately', () => {
  const nowMs = Date.parse('2026-12-07T07:30:00+05:30');
  const todayIst = '2026-12-07';

  assert.equal(
    resolveConductorDisplayStatus({
      tripStatus: 'scheduled',
      journeyDate: '2026-12-08',
      scheduledDeparture: '2026-12-08T08:00:00+05:30',
      todayIst,
      nowMs,
    }),
    'scheduled'
  );

  assert.equal(
    resolveConductorDisplayStatus({
      tripStatus: 'scheduled',
      journeyDate: '2026-12-07',
      scheduledDeparture: '2026-12-07T08:00:00+05:30',
      todayIst,
      nowMs,
    }),
    'ready_to_start'
  );

  assert.equal(
    resolveConductorDisplayStatus({
      tripStatus: 'in_transit',
      journeyDate: '2026-12-07',
      scheduledDeparture: '2026-12-07T07:00:00+05:30',
      todayIst,
      nowMs,
    }),
    'in_progress'
  );

  assert.equal(
    resolveConductorDisplayStatus({
      tripStatus: 'delayed',
      journeyDate: '2026-12-07',
      scheduledDeparture: '2026-12-07T07:00:00+05:30',
      todayIst,
      nowMs,
    }),
    'delayed'
  );

  assert.equal(
    resolveConductorDisplayStatus({
      tripStatus: 'completed',
      journeyDate: '2026-12-07',
      scheduledDeparture: '2026-12-07T05:00:00+05:30',
      todayIst,
      nowMs,
    }),
    'completed'
  );

  assert.equal(
    resolveConductorDisplayStatus({
      tripStatus: 'cancelled',
      journeyDate: '2026-12-07',
      scheduledDeparture: '2026-12-07T09:00:00+05:30',
      todayIst,
      nowMs,
    }),
    'cancelled'
  );
});

test('Conductor — Start Trip enforces date guard, assigned bus, and blocks duplicate starts', () => {
  const todayIst = '2026-12-07';

  // Valid start for today's scheduled trip with assigned bus
  const validStart = validateConductorTripStart({
    tripStatus: 'scheduled',
    journeyDate: '2026-12-07',
    actualDeparture: null,
    busId: 'bus-uuid-1',
    todayIst,
  });
  assert.equal(validStart.ok, true);

  // Blocks future-date trip start
  const futureStart = validateConductorTripStart({
    tripStatus: 'scheduled',
    journeyDate: '2026-12-09',
    actualDeparture: null,
    busId: 'bus-uuid-1',
    todayIst,
  });
  assert.equal(futureStart.ok, false);
  if (!futureStart.ok) assert.equal(futureStart.code, 'TRIP_FUTURE_DATE');

  // Blocks duplicate start when already departed / in_transit
  const duplicateStart = validateConductorTripStart({
    tripStatus: 'in_transit',
    journeyDate: '2026-12-07',
    actualDeparture: '2026-12-07T06:00:00Z',
    busId: 'bus-uuid-1',
    todayIst,
  });
  assert.equal(duplicateStart.ok, false);
  if (!duplicateStart.ok) assert.equal(duplicateStart.code, 'TRIP_ALREADY_STARTED');

  // Blocks starting trip without assigned bus
  const noBus = validateConductorTripStart({
    tripStatus: 'scheduled',
    journeyDate: '2026-12-07',
    actualDeparture: null,
    busId: null,
    todayIst,
  });
  assert.equal(noBus.ok, false);
  if (!noBus.ok) assert.equal(noBus.code, 'BUS_NOT_ASSIGNED');

  // Blocks starting cancelled or completed trip
  const cancelled = validateConductorTripStart({
    tripStatus: 'cancelled',
    journeyDate: '2026-12-07',
    actualDeparture: null,
    busId: 'bus-uuid-1',
    todayIst,
  });
  assert.equal(cancelled.ok, false);

  const completed = validateConductorTripStart({
    tripStatus: 'completed',
    journeyDate: '2026-12-07',
    actualDeparture: '2026-12-07T05:00:00Z',
    busId: 'bus-uuid-1',
    todayIst,
  });
  assert.equal(completed.ok, false);
});

test('Conductor — Complete Trip blocks unstarted and duplicate completions', () => {
  const unstarted = validateConductorTripComplete({
    tripStatus: 'scheduled',
    actualDeparture: null,
    actualArrival: null,
  });
  assert.equal(unstarted.ok, false);
  if (!unstarted.ok) assert.equal(unstarted.code, 'TRIP_NOT_STARTED');

  const validComplete = validateConductorTripComplete({
    tripStatus: 'in_transit',
    actualDeparture: '2026-12-07T06:00:00Z',
    actualArrival: null,
  });
  assert.equal(validComplete.ok, true);

  const duplicateComplete = validateConductorTripComplete({
    tripStatus: 'completed',
    actualDeparture: '2026-12-07T06:00:00Z',
    actualArrival: '2026-12-07T09:10:00Z',
  });
  assert.equal(duplicateComplete.ok, false);
  if (!duplicateComplete.ok) assert.equal(duplicateComplete.code, 'TRIP_ALREADY_COMPLETED');
});

test('Conductor — Stop arrival/departure locks historical completed and cancelled trips', () => {
  assert.equal(
    validateConductorStopAction({ tripStatus: 'in_transit', eventType: 'arrived' }).ok,
    true
  );
  assert.equal(
    validateConductorStopAction({ tripStatus: 'in_transit', eventType: 'departed' }).ok,
    true
  );
  assert.equal(
    validateConductorStopAction({ tripStatus: 'in_transit', eventType: 'deleted' }).ok,
    false
  );
  assert.equal(
    validateConductorStopAction({ tripStatus: 'completed', eventType: 'arrived' }).ok,
    false
  );
  assert.equal(
    validateConductorStopAction({ tripStatus: 'cancelled', eventType: 'departed' }).ok,
    false
  );
});

test('Conductor — Live GPS validation rejects invalid / Null Island coordinates and prevents Driver-Conductor conflicts', () => {
  // Rejects (0, 0) Null Island
  const nullIsland = validateConductorGpsReading({
    trackingState: 'active',
    latitude: 0,
    longitude: 0,
    accuracyMeters: 12,
    speedKmph: 40,
    headingDeg: 180,
  });
  assert.equal(nullIsland.ok, false);

  // Rejects out-of-range coordinates
  const outOfRange = validateConductorGpsReading({
    trackingState: 'active',
    latitude: 95,
    longitude: 74.73,
    accuracyMeters: 10,
    speedKmph: 45,
    headingDeg: 90,
  });
  assert.equal(outOfRange.ok, false);

  // Accepts real Maharashtra GPS fix (Vaijapur Depot coordinates)
  const validFix = validateConductorGpsReading({
    trackingState: 'active',
    latitude: 19.9234,
    longitude: 74.7281,
    accuracyMeters: 14.2,
    speedKmph: 52.4,
    headingDeg: 215,
  });
  assert.equal(validFix.ok, true);

  // Driver vs Conductor active GPS handover check
  const nowMs = Date.parse('2026-12-07T08:00:00Z');
  const recentDriverPing = '2026-12-07T07:59:30Z';

  const conflict = checkGpsSourceConflict({
    existingLocation: {
      is_active: true,
      tracking_state: 'active',
      active_source_role: 'driver',
      active_source_user_id: 'driver-uuid-1',
      updated_at: recentDriverPing,
    },
    conductorUserId: 'conductor-uuid-1',
    takeOverSource: false,
    nowMs,
  });
  assert.equal(conflict.conflict, true);
  if (conflict.conflict) {
    assert.equal(conflict.activeSourceRole, 'driver');
  }

  // Explicit handover clears conflict
  const takeover = checkGpsSourceConflict({
    existingLocation: {
      is_active: true,
      tracking_state: 'active',
      active_source_role: 'driver',
      active_source_user_id: 'driver-uuid-1',
      updated_at: recentDriverPing,
    },
    conductorUserId: 'conductor-uuid-1',
    takeOverSource: true,
    nowMs,
  });
  assert.equal(takeover.conflict, false);

  // Same conductor continuing their own stream does not conflict
  const selfStream = checkGpsSourceConflict({
    existingLocation: {
      is_active: true,
      tracking_state: 'active',
      active_source_role: 'conductor',
      active_source_user_id: 'conductor-uuid-1',
      updated_at: recentDriverPing,
    },
    conductorUserId: 'conductor-uuid-1',
    takeOverSource: false,
    nowMs,
  });
  assert.equal(selfStream.conflict, false);

  // Stale driver ping (> 2 min old) allows conductor fallback automatically
  const staleDriver = checkGpsSourceConflict({
    existingLocation: {
      is_active: true,
      tracking_state: 'active',
      active_source_role: 'driver',
      active_source_user_id: 'driver-uuid-1',
      updated_at: '2026-12-07T07:50:00Z',
    },
    conductorUserId: 'conductor-uuid-1',
    takeOverSource: false,
    nowMs,
  });
  assert.equal(staleDriver.conflict, false);
});

test('Conductor — Passenger ticket QR & PNR parsing + HMAC signature verification', () => {
  const bookingId = 'booking-uuid-1234';
  const payload = createTicketVerificationPayload('MSRTC-8K9M2P', bookingId);
  const parsedQr = parseTicketLookupInput(payload.qrPayload);
  assert.equal(parsedQr.kind, 'qr_code');
  if (parsedQr.kind === 'qr_code') {
    assert.equal(parsedQr.verificationCode, payload.verificationCode);
    assert.equal(verifyTicketQrPayload(parsedQr.verificationCode, 'MSRTC-8K9M2P', bookingId), true);
    assert.equal(
      verifyTicketQrPayload(parsedQr.verificationCode, 'MSRTC-8K9M2P', 'other-booking-id'),
      false
    );
    assert.equal(
      verifyTicketQrPayload(parsedQr.verificationCode, 'MSRTC-FAKE99', bookingId),
      false
    );
  }

  const parsedPnr = parseTicketLookupInput('MSRTC-8K9M2P');
  assert.equal(parsedPnr.kind, 'pnr');
  if (parsedPnr.kind === 'pnr') {
    assert.equal(parsedPnr.pnrNumber, 'MSRTC-8K9M2P');
  }

  const parsedInvalid = parseTicketLookupInput('DROP TABLE bookings;--');
  assert.equal(parsedInvalid.kind, 'invalid');
});

test('Conductor — Delay & Incident Reporting validates all 7 official operational categories', () => {
  assert.equal(CONDUCTOR_INCIDENT_CATEGORIES.length, 7);
  for (const cat of [
    'traffic_congestion',
    'vehicle_breakdown',
    'gps_failure',
    'route_obstruction',
    'passenger_emergency',
    'unexpected_delay',
    'other',
  ]) {
    const res = validateConductorIncidentInput({
      category: cat,
      description: 'Heavy traffic congestion near Kopargaon highway toll plaza causing 25 min delay.',
      latitude: 19.882,
      longitude: 74.478,
      locationLabel: 'Kopargaon Toll Plaza',
    });
    assert.equal(res.ok, true, `Expected category ${cat} to validate`);
  }

  const invalidCategory = validateConductorIncidentInput({
    category: 'fake_category',
    description: 'Some valid length description text.',
  });
  assert.equal(invalidCategory.ok, false);

  const shortDesc = validateConductorIncidentInput({
    category: 'traffic_congestion',
    description: 'short',
  });
  assert.equal(shortDesc.ok, false);
});

test('Conductor — Profile update allowlist permits phone edit and blocks role/staff ID/depot escalation', () => {
  const validPhone = validateConductorProfileUpdate({ phone: '+91 98234 56789' });
  assert.equal(validPhone.ok, true);
  if (validPhone.ok) {
    assert.equal(validPhone.phone, '9823456789');
  }

  const invalidPhone = validateConductorProfileUpdate({ phone: '12345' });
  assert.equal(invalidPhone.ok, false);

  // Privilege escalation attempts MUST be blocked
  for (const attackBody of [
    { phone: '9823456789', role: 'depot_manager' },
    { phone: '9823456789', role_id: 'admin-role-id' },
    { phone: '9823456789', employee_code: 'MSRTC-ADMIN-01' },
    { phone: '9823456789', depot_id: 'other-depot-id' },
    { phone: '9823456789', status: 'active' },
  ]) {
    const res = validateConductorProfileUpdate(attackBody);
    assert.equal(res.ok, false, `Expected forbidden field update to be rejected: ${JSON.stringify(attackBody)}`);
  }
});

test('Conductor — SQL migration enforces RLS, search_path hardening, and conductor-scoped permissions', () => {
  const migrationPath = path.join(
    ROOT_DIR,
    'supabase',
    'migrations',
    '20261207000300_conductor_dashboard_and_permissions.sql'
  );
  assert.ok(fs.existsSync(migrationPath), 'Conductor SQL migration file must exist');
  const sql = fs.readFileSync(migrationPath, 'utf8');

  assert.match(sql, /active_source_role/i, 'bus_live_locations must track active_source_role');
  assert.match(sql, /boarding_status/i, 'booking_passengers must track boarding_status');
  assert.match(sql, /SET search_path = public/i, 'SECURITY DEFINER trigger must pin search_path');
  assert.match(sql, /t\.conductor_id = auth\.uid\(\)/i, 'RLS policies must scope conductor writes to assigned trips');
  assert.match(
    sql,
    /Conductors can report incidents for assigned depot trips/i,
    'Conductor incident insert RLS policy must exist'
  );
  assert.match(
    sql,
    /Conductors can view own reported incidents/i,
    'Conductor incident select RLS policy must exist'
  );
});

test('Conductor — App routing isolates ConductorDashboardPage to /staff/conductor without touching other roles', () => {
  const appSource = fs.readFileSync(path.join(ROOT_DIR, 'src', 'App.tsx'), 'utf8');
  assert.match(appSource, /import \{ ConductorDashboardPage \} from '\.\/pages\/staff\/ConductorDashboardPage';/);
  assert.match(
    appSource,
    /allowedRole=\{DatabaseStaffRole\.Conductor\}>\s*<ConductorDashboardPage \/>/
  );
  // Ensure other staff dashboards remain intact
  assert.match(appSource, /<CorporationDashboardPage \/>/);
  assert.match(appSource, /<DivisionDashboardPage \/>/);
  assert.match(appSource, /<DepotOperationsDashboardPage \/>/);
  assert.match(appSource, /<DepotManagerDashboardPage \/>/);
  assert.match(appSource, /<PassengerHomePage \/>/);
});

test('Conductor — Live HTTP endpoints enforce authentication and reject unauthorized calls', async (t) => {
  if (process.env.RUN_LIVE_HTTP_TESTS !== '1') {
    t.skip('Set RUN_LIVE_HTTP_TESTS=1 to run live HTTP assertions against localhost:3000');
    return;
  }

  const baseUrl = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

  const protectedEndpoints: Array<{ method: string; path: string; body?: unknown }> = [
    { method: 'GET', path: '/api/conductor/dashboard' },
    { method: 'POST', path: '/api/conductor/trips/00000000-0000-0000-0000-000000000001/start', body: {} },
    { method: 'POST', path: '/api/conductor/trips/00000000-0000-0000-0000-000000000001/complete', body: {} },
    { method: 'POST', path: '/api/conductor/trips/00000000-0000-0000-0000-000000000001/gps', body: { trackingState: 'active', latitude: 19.92, longitude: 74.72 } },
    { method: 'GET', path: '/api/conductor/trips/00000000-0000-0000-0000-000000000001/boarding' },
    { method: 'POST', path: '/api/conductor/trips/00000000-0000-0000-0000-000000000001/boarding/verify', body: { code: 'MSRTC-TEST1' } },
    { method: 'GET', path: '/api/conductor/incidents' },
    { method: 'POST', path: '/api/conductor/incidents', body: { category: 'traffic_congestion', description: 'Unauthenticated attempt' } },
    { method: 'PATCH', path: '/api/conductor/profile', body: { phone: '9823456789' } },
  ];

  for (const ep of protectedEndpoints) {
    const res = await fetch(`${baseUrl}${ep.path}`, {
      method: ep.method,
      headers: ep.body ? { 'Content-Type': 'application/json' } : undefined,
      body: ep.body ? JSON.stringify(ep.body) : undefined,
    });
    assert.equal(
      res.status,
      401,
      `Expected 401 Unauthorized for unauthenticated ${ep.method} ${ep.path}, got ${res.status}`
    );
  }
});
