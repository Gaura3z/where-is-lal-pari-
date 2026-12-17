import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALL_REFERENCE_STAND_NAMES,
  getDivisionById,
  getReferenceDatasetStats,
  MSRTC_REFERENCE_DIVISIONS,
  searchReferenceTimetables,
} from '../src/services/referenceTimetableService';

test('Reference Dataset: loads all 15 Maharashtra MSRTC divisions with honest verification notices', () => {
  assert.equal(MSRTC_REFERENCE_DIVISIONS.length, 15);

  const expectedIds = [
    'pune',
    'kolhapur',
    'satara',
    'sangli',
    'solapur',
    'nashik',
    'dhule',
    'jalgaon',
    'chhatrapati-sambhajinagar',
    'nanded',
    'parbhani',
    'beed',
    'dharashiv',
    'latur',
    'amravati',
  ];

  assert.deepEqual(
    MSRTC_REFERENCE_DIVISIONS.map((d) => d.id),
    expectedIds
  );

  for (const division of MSRTC_REFERENCE_DIVISIONS) {
    assert.ok(division.verificationNotice.length > 20, `${division.id} needs verificationNotice`);
    assert.ok(division.listedBusStands.length > 0, `${division.id} needs listedBusStands`);
    assert.ok(division.helplines.length > 0, `${division.id} needs helplines`);
  }

  const stats = getReferenceDatasetStats();
  assert.equal(stats.divisionCount, 15);
  assert.ok(stats.listedBusStandCount >= 100);
  assert.ok(stats.depotContactCount >= 120);
  assert.ok(stats.timetableRouteEntries >= 100);
  assert.ok(ALL_REFERENCE_STAND_NAMES.length >= 120);
});

test('Reference Search: direct routes match cleanly across West, North, Marathwada & Vidarbha divisions', () => {
  const swargateKolhapur = searchReferenceTimetables('Swargate', 'Kolhapur');
  assert.ok(swargateKolhapur.length >= 1, 'Swargate -> Kolhapur should return matches');
  assert.equal(swargateKolhapur[0].divisionId, 'pune');
  assert.equal(swargateKolhapur[0].matchType, 'direct');

  const solapurPandharpur = searchReferenceTimetables('Solapur', 'Pandharpur');
  assert.ok(solapurPandharpur.length >= 1, 'Solapur -> Pandharpur should return matches');

  const nandedHyderabad = searchReferenceTimetables('Nanded', 'Hyderabad');
  assert.ok(nandedHyderabad.length >= 1, 'Nanded -> Hyderabad should return matches');

  const amravatiNagpur = searchReferenceTimetables('Amravati', 'Nagpur');
  assert.ok(amravatiNagpur.length >= 1, 'Amravati -> Nagpur should return matches');

  const dhuleNandurbar = searchReferenceTimetables('Dhule', 'Nandurbar');
  assert.ok(dhuleNandurbar.length >= 1, 'Dhule -> Nandurbar should return matches');
});

test('Reference Search: supports Maharashtra city umbrellas, district rename aliases, and via-stop matches', () => {
  // Pune umbrella -> matches Swargate / Wakdewadi / Pune Station
  const puneToCsn = searchReferenceTimetables('Pune', 'Chhatrapati Sambhajinagar');
  assert.ok(puneToCsn.length >= 1, 'Pune -> Chhatrapati Sambhajinagar should match');

  // Legacy name Aurangabad <-> Chhatrapati Sambhajinagar
  const aurangabadToPune = searchReferenceTimetables('Aurangabad', 'Pune');
  assert.ok(aurangabadToPune.length >= 1, 'Aurangabad -> Pune alias should match');

  // Legacy name Osmanabad <-> Dharashiv
  const osmanabadToPune = searchReferenceTimetables('Osmanabad', 'Pune');
  assert.ok(osmanabadToPune.length >= 1, 'Osmanabad -> Pune alias should match Dharashiv');

  // Via-stop matching: Parbhani -> Vaijapur (via Parbhani -> Nashik route)
  const parbhaniToVaijapur = searchReferenceTimetables('Parbhani', 'Vaijapur');
  assert.ok(
    parbhaniToVaijapur.some((m) => m.matchType === 'via_destination'),
    'Parbhani -> Vaijapur should match via intermediate stop'
  );
});

test('Data Truthfulness: Sangli Division has zero invented departure timings while retaining official contacts', () => {
  const sangli = getDivisionById('sangli');
  assert.ok(sangli, 'Sangli division should exist');
  assert.equal(sangli.depots.length, 10, 'Sangli should have 10 official depot manager contacts');
  assert.ok(
    (sangli.busStandContacts?.length ?? 0) >= 13,
    'Sangli should retain all 13 bus stand enquiry contacts'
  );
  for (const stand of sangli.stands) {
    assert.equal(
      stand.collectionStatus,
      'route_list_only',
      'Sangli stand should be marked route_list_only'
    );
    assert.equal(
      stand.departures.length,
      0,
      'Sangli must not contain invented departure timings'
    );
  }
});

test('Supabase Seed Migration: 15-division seed SQL exists, is idempotent, and preserves RLS safety', () => {
  const migrationPath = path.resolve(
    process.cwd(),
    'supabase/migrations/20261207000200_seed_maharashtra_reference_timetables.sql'
  );
  assert.ok(fs.existsSync(migrationPath), 'Seed migration file must exist');
  const sql = fs.readFileSync(migrationPath, 'utf8');

  assert.match(sql, /ON CONFLICT\s*(\([^)]+\))?\s*DO NOTHING/i);
  assert.match(sql, /msrtc_maharashtra_15div_reference/);
  assert.match(sql, /manual_import_only/);
  assert.match(sql, /DIV-PUN/);
  assert.match(sql, /DIV-AMR/);
  assert.ok(
    !/CREATE\s+TABLE/i.test(sql),
    'Seed migration should reuse existing RLS-protected tables without creating unprotected tables'
  );
});
