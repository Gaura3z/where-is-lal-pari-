import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildPassengerPilotNotice,
  computePilotAnalytics,
  DEFAULT_ACCEPTANCE_CHECKLIST_FALLBACK,
  resolvePilotEnvironment,
  validatePilotFeedbackPayload,
  validatePilotIncidentPayload,
} from '../server/pilot/pilotEnvironment.ts';

const ROOT_DIR = process.cwd();

test('Phase 14 — Pilot Environment Isolation hard-blocks simulated GPS in pilot_production', () => {
  const prodEnv = resolvePilotEnvironment({
    APP_ENV: 'pilot_production',
    ALLOW_SIMULATED_GPS: 'true',
    PILOT_DEPOT_CODE: 'DEP-VJP',
  });
  assert.equal(prodEnv.environmentMode, 'pilot_production');
  assert.equal(prodEnv.isPilotProduction, true);
  assert.equal(
    prodEnv.allowSimulatedGps,
    false,
    'Simulated GPS MUST be hard-locked to false in pilot_production even if ALLOW_SIMULATED_GPS=true'
  );
  assert.ok(prodEnv.simulatedGpsBlockReason);

  const testEnv = resolvePilotEnvironment({
    APP_ENV: 'testing',
    ALLOW_SIMULATED_GPS: 'true',
  });
  assert.equal(testEnv.environmentMode, 'testing');
  assert.equal(testEnv.isPilotProduction, false);
  assert.equal(testEnv.allowSimulatedGps, true);

  const devEnv = resolvePilotEnvironment({});
  assert.equal(devEnv.environmentMode, 'development');
  assert.equal(devEnv.isPilotProduction, false);
});

test('Phase 14 — Passenger pilot notice never claims official MSRTC approval while pending', () => {
  const pendingNotice = buildPassengerPilotNotice({
    depotName: 'Vaijapur Depot',
    operationalMode: 'informational_pilot',
    msrtcAuthorizationStatus: 'pending',
    noticeOverride: 'Official MSRTC Approved App',
  });
  assert.match(pendingNotice, /awaiting formal MSRTC institutional authorization/i);
  assert.doesNotMatch(pendingNotice, /Official MSRTC Approved App/i);

  const approvedNotice = buildPassengerPilotNotice({
    depotName: 'Vaijapur Depot',
    operationalMode: 'informational_pilot',
    msrtcAuthorizationStatus: 'approved',
  });
  assert.match(approvedNotice, /Vaijapur Depot Authorized Pilot/i);
});

test('Phase 14 — Pilot Analytics never fabricates metrics and flags Insufficient pilot data', () => {
  const emptyAnalytics = computePilotAnalytics({
    windowLabel: 'Last 7 Days',
    successfulBusSearches: 0,
    activeOrCompletedTripsForGps: 0,
    tripsWithLiveGpsReadings: 0,
    etaEvaluatedStopArrivals: 1,
    etaWithinToleranceArrivals: 1,
    timetableVerifiedCount: 0,
    timetableIncorrectReportsCount: 0,
    passengerFeedbackCount: 0,
    applicationErrorCount: 0,
    scheduledTripsInWindow: 0,
    completedTripsInWindow: 0,
    serverUptimeMinutes: 42,
    feedbackByCategory: [],
    incidentsByStatus: [],
  });

  const byKey = new Map(emptyAnalytics.metrics.map((m) => [m.key, m]));
  assert.equal(byKey.get('successful_bus_searches')?.insufficientData, true);
  assert.equal(byKey.get('successful_bus_searches')?.value, null);
  assert.equal(byKey.get('gps_availability_rate')?.insufficientData, true);
  assert.equal(byKey.get('gps_availability_rate')?.value, null);
  assert.equal(byKey.get('eta_accuracy_rate')?.insufficientData, true);
  assert.equal(byKey.get('eta_accuracy_rate')?.value, null);
  assert.equal(byKey.get('timetable_accuracy_rate')?.insufficientData, true);
  assert.equal(byKey.get('trip_completion_rate')?.insufficientData, true);
  assert.equal(byKey.get('system_uptime_minutes')?.value, 42);

  const populatedAnalytics = computePilotAnalytics({
    windowLabel: 'Last 7 Days',
    successfulBusSearches: 24,
    activeOrCompletedTripsForGps: 10,
    tripsWithLiveGpsReadings: 8,
    etaEvaluatedStopArrivals: 5,
    etaWithinToleranceArrivals: 4,
    timetableVerifiedCount: 18,
    timetableIncorrectReportsCount: 2,
    passengerFeedbackCount: 4,
    applicationErrorCount: 1,
    scheduledTripsInWindow: 10,
    completedTripsInWindow: 9,
    serverUptimeMinutes: 120,
    feedbackByCategory: [{ category: 'incorrect_timetable', count: 2 }],
    incidentsByStatus: [{ status: 'open', count: 1 }],
  });

  const popByKey = new Map(populatedAnalytics.metrics.map((m) => [m.key, m]));
  assert.equal(popByKey.get('gps_availability_rate')?.value, 80);
  assert.equal(popByKey.get('eta_accuracy_rate')?.value, 80);
  assert.equal(popByKey.get('timetable_accuracy_rate')?.value, 90);
  assert.equal(popByKey.get('trip_completion_rate')?.value, 90);
  assert.equal(popByKey.get('gps_availability_rate')?.insufficientData, false);
});

test('Phase 14 — Feedback & Incident input validators reject invalid enums and short descriptions', () => {
  const invalidCat = validatePilotFeedbackPayload({
    category: 'fake_category',
    description: 'Valid length description here',
  });
  assert.equal(invalidCat.ok, false);

  const shortDesc = validatePilotFeedbackPayload({
    category: 'gps_problem',
    description: 'hi',
  });
  assert.equal(shortDesc.ok, false);

  const validFb = validatePilotFeedbackPayload({
    category: 'incorrect_eta',
    description: 'Bus MH-20-BL-1024 arrived 12 minutes early at Lasur stand.',
    relatedBusNumber: 'mh-20-bl-1024',
    languageCode: 'mr',
  });
  assert.equal(validFb.ok, true);
  if (validFb.ok) {
    assert.equal(validFb.data.relatedBusNumber, 'MH-20-BL-1024');
    assert.equal(validFb.data.languageCode, 'mr');
  }

  const invalidInc = validatePilotIncidentPayload({
    category: 'gps_problem',
    title: 'Bad',
    description: 'More than five chars',
    severity: 'extreme',
  });
  assert.equal(invalidInc.ok, false);

  const validInc = validatePilotIncidentPayload({
    category: 'gps_problem',
    title: 'Driver mobile GPS permission denied on Vaijapur–Pune trip',
    description: 'Device lost location lock after departing Lasur Station.',
    severity: 'high',
  });
  assert.equal(validInc.ok, true);
});

test('Phase 14 — SQL Migration audit: RLS on all 5 pilot tables, 11 checklist items, pending external approvals & non-deletion retention', () => {
  const sqlPath = path.join(
    ROOT_DIR,
    'supabase/migrations/20261207000100_phase14_vaijapur_pilot_deployment.sql'
  );
  const sql = fs.readFileSync(sqlPath, 'utf8');

  const expectedTables = [
    'pilot_configurations',
    'pilot_feedback',
    'pilot_incidents',
    'pilot_acceptance_checklist',
    'pilot_system_events',
  ];

  for (const tbl of expectedTables) {
    assert.match(
      sql,
      new RegExp(`ALTER TABLE public\\.${tbl} ENABLE ROW LEVEL SECURITY`, 'i'),
      `Missing RLS on public.${tbl}`
    );
    assert.match(
      sql,
      new RegExp(`REVOKE ALL ON public\\.${tbl} FROM anon`, 'i'),
      `anon privileges must be revoked on public.${tbl}`
    );
  }

  assert.match(sql, /SET search_path = public/i, 'Phase 14 trigger must lock search_path');
  assert.match(
    sql,
    /never_purge_historical_records boolean NOT NULL DEFAULT true CHECK \(never_purge_historical_records = true\)/i,
    'Historical record non-deletion constraint must exist'
  );

  // Verify all 11 required checklist items are present and external approvals default to pending
  assert.equal(DEFAULT_ACCEPTANCE_CHECKLIST_FALLBACK.length, 11);
  for (const item of DEFAULT_ACCEPTANCE_CHECKLIST_FALLBACK) {
    assert.ok(sql.includes(`'${item.itemKey}'`), `Checklist item ${item.itemKey} missing in SQL`);
    if (item.requiresExternalApproval) {
      assert.equal(
        item.status,
        'pending',
        `External approval item ${item.itemKey} must default to pending`
      );
    }
  }
});

test('Phase 14 — Live HTTP Endpoint Security & Status Verification (when RUN_LIVE_HTTP_TESTS=1)', async (t) => {
  if (process.env.RUN_LIVE_HTTP_TESTS !== '1') {
    t.skip('Set RUN_LIVE_HTTP_TESTS=1 against running port 3000 server to execute live HTTP checks');
    return;
  }

  const base = 'http://127.0.0.1:3000';

  const pubRes = await fetch(`${base}/api/pilot/public-status`);
  assert.equal(pubRes.status, 200);
  const pubJson = (await pubRes.json()) as {
    depotName: string;
    msrtcAuthorizationStatus: string;
    isOfficiallyAuthorizedByMsrtc: boolean;
    passengerNotice: string;
  };
  assert.ok(pubJson.depotName.length > 0);
  assert.equal(pubJson.isOfficiallyAuthorizedByMsrtc, false);
  assert.match(pubJson.passengerNotice, /pilot/i);

  const wsUnauth = await fetch(`${base}/api/pilot/workspace`);
  assert.equal(wsUnauth.status, 401);

  const cfgUnauth = await fetch(`${base}/api/pilot/config`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pilotName: 'Unauthorized Attempt' }),
  });
  assert.equal(cfgUnauth.status, 401);

  const incUnauth = await fetch(`${base}/api/pilot/incidents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      category: 'gps_problem',
      title: 'Unauth test',
      description: 'Should fail 401',
      severity: 'low',
    }),
  });
  assert.equal(incUnauth.status, 401);

  const badFeedback = await fetch(`${base}/api/pilot/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category: 'invalid_category', description: 'abc' }),
  });
  assert.equal(badFeedback.status, 400);
});
