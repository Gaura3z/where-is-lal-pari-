import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  checkDriverGpsSourceConflict,
  DRIVER_INCIDENT_CATEGORIES,
  resolveDriverDisplayStatus,
  validateDriverGpsReading,
  validateDriverIncidentInput,
  validateDriverProfileUpdate,
  validateDriverTripComplete,
  validateDriverTripStart,
  validateVehicleInspectionInput,
} from '../server/driver/driverValidation.ts';

const ROOT_DIR = process.cwd();

test('Driver — Display status maps all 6 trip statuses accurately across dates', () => {
  const nowMs = Date.parse('2026-12-07T07:30:00+05:30');
  const todayIst = '2026-12-07';

  assert.equal(
    resolveDriverDisplayStatus({
      tripStatus: 'scheduled',
      journeyDate: '2026-12-09',
      scheduledDeparture: '2026-12-09T08:00:00+05:30',
      todayIst,
      nowMs,
    }),
    'upcoming'
  );

  assert.equal(
    resolveDriverDisplayStatus({
      tripStatus: 'scheduled',
      journeyDate: '2026-12-07',
      scheduledDeparture: '2026-12-07T08:15:00+05:30',
      todayIst,
      nowMs,
    }),
    'ready_to_start'
  );

  assert.equal(
    resolveDriverDisplayStatus({
      tripStatus: 'in_transit',
      journeyDate: '2026-12-07',
      scheduledDeparture: '2026-12-07T07:00:00+05:30',
      todayIst,
      nowMs,
    }),
    'in_progress'
  );

  assert.equal(
    resolveDriverDisplayStatus({
      tripStatus: 'delayed',
      journeyDate: '2026-12-07',
      scheduledDeparture: '2026-12-07T07:00:00+05:30',
      todayIst,
      nowMs,
    }),
    'delayed'
  );

  assert.equal(
    resolveDriverDisplayStatus({
      tripStatus: 'completed',
      journeyDate: '2026-12-07',
      scheduledDeparture: '2026-12-07T05:00:00+05:30',
      todayIst,
      nowMs,
    }),
    'completed'
  );

  assert.equal(
    resolveDriverDisplayStatus({
      tripStatus: 'cancelled',
      journeyDate: '2026-12-07',
      scheduledDeparture: '2026-12-07T09:00:00+05:30',
      todayIst,
      nowMs,
    }),
    'cancelled'
  );
});

test('Driver — Start Trip enforces date guard, assigned bus, safety readiness, and anti-duplicate start', () => {
  const todayIst = '2026-12-07';

  // Valid start when bus assigned and inspection passed
  const validStart = validateDriverTripStart({
    tripStatus: 'scheduled',
    journeyDate: '2026-12-07',
    actualDeparture: null,
    busId: 'bus-uuid-1',
    latestInspectionStatus: 'ready',
    todayIst,
  });
  assert.equal(validStart.ok, true);

  // Blocks start if latest vehicle inspection reported unresolved safety fault
  const safetyBlocked = validateDriverTripStart({
    tripStatus: 'scheduled',
    journeyDate: '2026-12-07',
    actualDeparture: null,
    busId: 'bus-uuid-1',
    latestInspectionStatus: 'problem_reported',
    todayIst,
  });
  assert.equal(safetyBlocked.ok, false);
  if (!safetyBlocked.ok) {
    assert.equal(safetyBlocked.code, 'UNRESOLVED_VEHICLE_SAFETY_ISSUE');
  }

  // Blocks future-date trip start
  const futureStart = validateDriverTripStart({
    tripStatus: 'scheduled',
    journeyDate: '2026-12-10',
    actualDeparture: null,
    busId: 'bus-uuid-1',
    todayIst,
  });
  assert.equal(futureStart.ok, false);
  if (!futureStart.ok) assert.equal(futureStart.code, 'TRIP_FUTURE_DATE');

  // Blocks duplicate start
  const duplicateStart = validateDriverTripStart({
    tripStatus: 'in_transit',
    journeyDate: '2026-12-07',
    actualDeparture: '2026-12-07T06:00:00Z',
    busId: 'bus-uuid-1',
    todayIst,
  });
  assert.equal(duplicateStart.ok, false);
  if (!duplicateStart.ok) assert.equal(duplicateStart.code, 'TRIP_ALREADY_STARTED');

  // Blocks missing bus allocation
  const missingBus = validateDriverTripStart({
    tripStatus: 'scheduled',
    journeyDate: '2026-12-07',
    actualDeparture: null,
    busId: null,
    todayIst,
  });
  assert.equal(missingBus.ok, false);
  if (!missingBus.ok) assert.equal(missingBus.code, 'BUS_NOT_ASSIGNED');
});

test('Driver — End Trip blocks unstarted and duplicate completions', () => {
  const unstarted = validateDriverTripComplete({
    tripStatus: 'scheduled',
    actualDeparture: null,
    actualArrival: null,
  });
  assert.equal(unstarted.ok, false);
  if (!unstarted.ok) assert.equal(unstarted.code, 'TRIP_NOT_STARTED');

  const validComplete = validateDriverTripComplete({
    tripStatus: 'in_transit',
    actualDeparture: '2026-12-07T06:00:00Z',
    actualArrival: null,
  });
  assert.equal(validComplete.ok, true);

  const duplicateComplete = validateDriverTripComplete({
    tripStatus: 'completed',
    actualDeparture: '2026-12-07T06:00:00Z',
    actualArrival: '2026-12-07T09:15:00Z',
  });
  assert.equal(duplicateComplete.ok, false);
  if (!duplicateComplete.ok) assert.equal(duplicateComplete.code, 'TRIP_ALREADY_COMPLETED');
});

test('Driver — Live GPS validation rejects invalid coordinates and coordinates Conductor-Driver GPS handover', () => {
  // Rejects (0, 0) Null Island
  const nullIsland = validateDriverGpsReading({
    trackingState: 'active',
    latitude: 0,
    longitude: 0,
    accuracyMeters: 15,
    speedKmph: 42,
    headingDeg: 180,
  });
  assert.equal(nullIsland.ok, false);

  // Rejects out-of-range coordinates
  const outOfRange = validateDriverGpsReading({
    trackingState: 'active',
    latitude: -102,
    longitude: 74.73,
    accuracyMeters: 10,
    speedKmph: 45,
    headingDeg: 90,
  });
  assert.equal(outOfRange.ok, false);

  // Accepts valid Maharashtra coordinates
  const validFix = validateDriverGpsReading({
    trackingState: 'active',
    latitude: 19.9234,
    longitude: 74.7281,
    accuracyMeters: 12.5,
    speedKmph: 48.2,
    headingDeg: 210,
  });
  assert.equal(validFix.ok, true);

  // Detects active Conductor GPS stream to prevent competing devices
  const nowMs = Date.parse('2026-12-07T08:00:00Z');
  const recentConductorPing = '2026-12-07T07:59:20Z';

  const conflict = checkDriverGpsSourceConflict({
    existingLocation: {
      is_active: true,
      tracking_state: 'active',
      active_source_role: 'conductor',
      active_source_user_id: 'conductor-uuid-1',
      updated_at: recentConductorPing,
    },
    driverUserId: 'driver-uuid-1',
    takeOverSource: false,
    nowMs,
  });
  assert.equal(conflict.conflict, true);
  if (conflict.conflict) {
    assert.equal(conflict.activeSourceRole, 'conductor');
  }

  // Authorized source takeover succeeds
  const takeover = checkDriverGpsSourceConflict({
    existingLocation: {
      is_active: true,
      tracking_state: 'active',
      active_source_role: 'conductor',
      active_source_user_id: 'conductor-uuid-1',
      updated_at: recentConductorPing,
    },
    driverUserId: 'driver-uuid-1',
    takeOverSource: true,
    nowMs,
  });
  assert.equal(takeover.conflict, false);

  // Same driver continuing own GPS stream does not conflict
  const selfStream = checkDriverGpsSourceConflict({
    existingLocation: {
      is_active: true,
      tracking_state: 'active',
      active_source_role: 'driver',
      active_source_user_id: 'driver-uuid-1',
      updated_at: recentConductorPing,
    },
    driverUserId: 'driver-uuid-1',
    takeOverSource: false,
    nowMs,
  });
  assert.equal(selfStream.conflict, false);
});

test('Driver — 10-point Vehicle Inspection enforces safety honesty rule', () => {
  const allPass = {
    brakesOk: true,
    tyresOk: true,
    headlightsOk: true,
    indicatorsOk: true,
    mirrorsOk: true,
    hornOk: true,
    doorsOk: true,
    emergencyEquipmentOk: true,
    fuelLevelOk: true,
    generalConditionOk: true,
  };

  // All 10 items passed -> Vehicle Ready succeeds
  const readyOk = validateVehicleInspectionInput({
    ...allPass,
    overallStatus: 'ready',
    notes: 'All safety systems checked at Vaijapur Depot.',
  });
  assert.equal(readyOk.ok, true);

  // Failing Brakes MUST block marking Vehicle Ready
  const fakeReadyBlocked = validateVehicleInspectionInput({
    ...allPass,
    brakesOk: false,
    overallStatus: 'ready',
  });
  assert.equal(fakeReadyBlocked.ok, false);

  // Failing Brakes with Report Vehicle Problem succeeds and records failed items
  const reportFaultOk = validateVehicleInspectionInput({
    ...allPass,
    brakesOk: false,
    tyresOk: false,
    overallStatus: 'problem_reported',
    notes: 'Rear brake pressure drops slowly and rear left tyre tread worn.',
  });
  assert.equal(reportFaultOk.ok, true);
  if (reportFaultOk.ok) {
    assert.deepEqual(reportFaultOk.failedItems, ['Brakes', 'Tyres']);
  }

  // Missing required item is rejected
  const incomplete = validateVehicleInspectionInput({
    brakesOk: true,
    overallStatus: 'ready',
  });
  assert.equal(incomplete.ok, false);
});

test('Driver — Vehicle Problem Reporting validates all 9 required operational categories', () => {
  assert.equal(DRIVER_INCIDENT_CATEGORIES.length, 9);
  for (const cat of [
    'engine_problem',
    'brake_problem',
    'tyre_problem',
    'electrical_problem',
    'accident_road_incident',
    'traffic_problem',
    'route_obstruction',
    'gps_problem',
    'other',
  ]) {
    const res = validateDriverIncidentInput({
      category: cat,
      description: 'Engine temperature warning light illuminated near Shrirampur highway junction.',
      latitude: 19.621,
      longitude: 74.656,
      locationLabel: 'Shrirampur Highway Junction',
    });
    assert.equal(res.ok, true, `Expected driver category ${cat} to validate`);
  }

  assert.equal(
    validateDriverIncidentInput({
      category: 'invalid_issue_type',
      description: 'Valid description length for test.',
    }).ok,
    false
  );
});

test('Driver — Profile update allowlist permits phone edit and rejects role/ID/depot tampering', () => {
  const validPhone = validateDriverProfileUpdate({ phone: '+91 98765 43210' });
  assert.equal(validPhone.ok, true);
  if (validPhone.ok) {
    assert.equal(validPhone.phone, '9876543210');
  }

  for (const attackBody of [
    { phone: '9876543210', role: 'depot_manager' },
    { phone: '9876543210', role_id: 'admin-role' },
    { phone: '9876543210', employee_code: 'MSRTC-SUPER' },
    { phone: '9876543210', depot_id: 'other-depot' },
    { phone: '9876543210', status: 'active' },
  ]) {
    assert.equal(
      validateDriverProfileUpdate(attackBody).ok,
      false,
      `Expected forbidden driver profile edit to fail: ${JSON.stringify(attackBody)}`
    );
  }
});

test('Driver — SQL migration enables RLS, safety CHECK constraint, and driver-scoped policies', () => {
  const migrationPath = path.join(
    ROOT_DIR,
    'supabase',
    'migrations',
    '20261207000400_driver_dashboard_and_vehicle_inspections.sql'
  );
  assert.ok(fs.existsSync(migrationPath), 'Driver SQL migration file must exist');
  const sql = fs.readFileSync(migrationPath, 'utf8');

  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.vehicle_inspections/i);
  assert.match(sql, /ALTER TABLE public\.vehicle_inspections ENABLE ROW LEVEL SECURITY/i);
  assert.match(sql, /vehicle_inspections_ready_requires_all_pass_chk/i);
  assert.match(sql, /Drivers can view own vehicle inspections/i);
  assert.match(sql, /Drivers can submit inspections for assigned trips/i);
  assert.match(sql, /Drivers can view own reported incidents/i);
  assert.match(sql, /Drivers can report incidents for assigned depot trips/i);
});

test('Driver — App routing mounts DriverDashboardPage at /staff/driver and preserves Passenger & Conductor portals', () => {
  const appSource = fs.readFileSync(path.join(ROOT_DIR, 'src', 'App.tsx'), 'utf8');
  assert.match(appSource, /import \{ DriverDashboardPage \} from '\.\/pages\/staff\/DriverDashboardPage';/);
  assert.match(
    appSource,
    /allowedRole=\{DatabaseStaffRole\.Driver\}>\s*<DriverDashboardPage \/>/
  );
  // Preserve Passenger, Conductor, and other Staff portals
  assert.match(appSource, /<ConductorDashboardPage \/>/);
  assert.match(appSource, /<PassengerHomePage \/>/);
  assert.match(appSource, /<DepotOperationsDashboardPage \/>/);
  assert.match(appSource, /<DepotManagerDashboardPage \/>/);
});

test('Driver — Live HTTP endpoints enforce authentication and reject unauthorized calls', async (t) => {
  if (process.env.RUN_LIVE_HTTP_TESTS !== '1') {
    t.skip('Set RUN_LIVE_HTTP_TESTS=1 to run live HTTP assertions against localhost:3000');
    return;
  }

  const baseUrl = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

  const protectedEndpoints: Array<{ method: string; path: string; body?: unknown }> = [
    { method: 'GET', path: '/api/driver/dashboard' },
    { method: 'POST', path: '/api/driver/trips/00000000-0000-0000-0000-000000000001/start', body: {} },
    { method: 'POST', path: '/api/driver/trips/00000000-0000-0000-0000-000000000001/complete', body: {} },
    {
      method: 'POST',
      path: '/api/driver/trips/00000000-0000-0000-0000-000000000001/gps',
      body: { trackingState: 'active', latitude: 19.92, longitude: 74.72 },
    },
    {
      method: 'POST',
      path: '/api/driver/trips/00000000-0000-0000-0000-000000000001/inspection',
      body: { overallStatus: 'ready' },
    },
    { method: 'GET', path: '/api/driver/incidents' },
    {
      method: 'POST',
      path: '/api/driver/incidents',
      body: { category: 'engine_problem', description: 'Unauthenticated attempt' },
    },
    { method: 'PATCH', path: '/api/driver/profile', body: { phone: '9876543210' } },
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
