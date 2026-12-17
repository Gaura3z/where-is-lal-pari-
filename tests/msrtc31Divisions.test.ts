import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getMsrtc31CatalogStats,
  MSRTC_31_DIVISIONS_CATALOG,
  MSRTC_REGIONS_ORDER,
} from '../src/data/msrtc31DivisionsAndDepots.ts';
import { MSRTC_REFERENCE_DIVISIONS } from '../src/services/referenceTimetableService.ts';

const ROOT = process.cwd();
const LIVE_BASE_URL = process.env.TEST_BASE_URL ?? 'http://127.0.0.1:3000';
const RUN_LIVE_HTTP_TESTS = process.env.RUN_LIVE_HTTP_TESTS === '1';

test('MSRTC catalog contains all 31 official Maharashtra divisions across all 6 regions', () => {
  assert.equal(MSRTC_31_DIVISIONS_CATALOG.length, 31);
  assert.equal(MSRTC_REGIONS_ORDER.length, 6);

  const regionSet = new Set(MSRTC_31_DIVISIONS_CATALOG.map((d) => d.region));
  for (const region of MSRTC_REGIONS_ORDER) {
    assert.ok(regionSet.has(region), `Missing MSRTC administrative region: ${region}`);
  }

  const stats = getMsrtc31CatalogStats();
  assert.equal(stats.divisionCount, 31);
  assert.equal(stats.regionCount, 6);
  assert.ok(stats.depotCount >= 245, `Expected >= 245 depots, got ${stats.depotCount}`);
});

test('All 31 division codes, division names, and depot codes are strictly unique', () => {
  const divCodes = new Set<string>();
  const divNames = new Set<string>();
  const depotCodes = new Set<string>();

  for (const div of MSRTC_31_DIVISIONS_CATALOG) {
    assert.ok(!divCodes.has(div.code), `Duplicate division code: ${div.code}`);
    divCodes.add(div.code);

    const normalizedName = div.name.trim().toLowerCase();
    assert.ok(!divNames.has(normalizedName), `Duplicate division name: ${div.name}`);
    divNames.add(normalizedName);

    assert.ok(
      div.depots.length >= 2,
      `Division ${div.name} must have at least 2 depots, found ${div.depots.length}`
    );

    const divisionDepotNames = new Set<string>();
    for (const depot of div.depots) {
      assert.ok(!depotCodes.has(depot.code), `Duplicate depot code: ${depot.code}`);
      depotCodes.add(depot.code);

      const depKey = depot.name.trim().toLowerCase();
      assert.ok(
        !divisionDepotNames.has(depKey),
        `Duplicate depot name "${depot.name}" inside ${div.name}`
      );
      divisionDepotNames.add(depKey);
    }
  }
});

test('Key Maharashtra divisions and depots are mapped accurately and reference links match', () => {
  const byCode = new Map(MSRTC_31_DIVISIONS_CATALOG.map((d) => [d.code, d]));

  const csn = byCode.get('DIV-CSN');
  assert.ok(csn, 'Chhatrapati Sambhajinagar Division missing');
  assert.ok(csn.depots.some((d) => d.code === 'DEP-CSN-CID' && d.name === 'CIDCO Depot'));
  assert.ok(csn.depots.some((d) => d.code === 'DEP-CSN-VJP' && d.name === 'Vaijapur Depot'));

  const pune = byCode.get('DIV-PUN');
  assert.ok(pune, 'Pune Division missing');
  assert.ok(pune.depots.some((d) => d.code === 'DEP-PUN-SWG' && d.name === 'Swargate Depot'));

  const mumbai = byCode.get('DIV-MUM');
  assert.ok(mumbai, 'Mumbai Division missing');
  assert.ok(mumbai.depots.some((d) => d.code === 'DEP-MUM-MCT'));

  const nagpur = byCode.get('DIV-NGP');
  assert.ok(nagpur, 'Nagpur Division missing');
  assert.ok(nagpur.depots.some((d) => d.code === 'DEP-NGP-GNP'));

  const refIds = new Set(MSRTC_REFERENCE_DIVISIONS.map((r) => r.id));
  const linkedRefIds = MSRTC_31_DIVISIONS_CATALOG.filter((d) => d.referenceDivisionId).map(
    (d) => d.referenceDivisionId!
  );
  assert.equal(linkedRefIds.length, 15);
  for (const refId of linkedRefIds) {
    assert.ok(refIds.has(refId), `Unknown referenceDivisionId: ${refId}`);
  }
});

test('SQL migration 20261208000200 covers all 31 divisions and all 260 depots idempotently', () => {
  const migrationPath = path.join(
    ROOT,
    'supabase',
    'migrations',
    '20261208000200_seed_all_31_msrtc_divisions_and_depots.sql'
  );
  assert.ok(fs.existsSync(migrationPath), '31-divisions SQL migration file is missing');

  const sql = fs.readFileSync(migrationPath, 'utf8');
  assert.match(sql, /ON CONFLICT DO NOTHING/i);

  for (const div of MSRTC_31_DIVISIONS_CATALOG) {
    assert.ok(sql.includes(`'${div.code}'`), `Migration missing division code ${div.code}`);
    for (const depot of div.depots) {
      assert.ok(sql.includes(`'${depot.code}'`), `Migration missing depot code ${depot.code}`);
    }
  }
});

test(
  'Live HTTP: POST /api/staff/sync-msrtc-divisions-depots rejects unauthenticated callers with 401',
  { skip: !RUN_LIVE_HTTP_TESTS },
  async () => {
    const res = await fetch(`${LIVE_BASE_URL}/api/staff/sync-msrtc-divisions-depots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(res.status, 401);
  }
);
