import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROLE_MODULE_CATALOG,
  formatApprovedModulesSummary,
  getRecommendedBasicModules,
  getRoleModuleCatalog,
  getRoleModuleIds,
  hasRestrictedModuleAccess,
  isModuleAllowed,
  resolveEffectiveApprovedModules,
  sanitizeApprovedModules,
} from '../src/config/staffModulePermissions';

const ALL_EIGHT_ROLES = [
  'corporation',
  'division',
  'depot_manager',
  'depot_operations',
  'traffic_operations',
  'traffic_controller',
  'driver',
  'conductor',
] as const;

test('ROLE_MODULE_CATALOG defines non-empty unique options for all 8 MSRTC staff roles', () => {
  for (const role of ALL_EIGHT_ROLES) {
    const catalog = getRoleModuleCatalog(role);
    assert.ok(catalog.length > 0, `Expected non-empty module catalog for role "${role}"`);

    const ids = getRoleModuleIds(role);
    const unique = new Set(ids);
    assert.equal(unique.size, ids.length, `Duplicate module IDs detected in role "${role}"`);

    const basic = getRecommendedBasicModules(role);
    assert.ok(basic.length > 0, `Expected recommended basic modules for role "${role}"`);
    for (const id of basic) {
      assert.ok(unique.has(id), `Recommended basic module "${id}" missing from "${role}" catalog`);
    }
  }
  assert.equal(Object.keys(ROLE_MODULE_CATALOG).length, ALL_EIGHT_ROLES.length);
});

test('sanitizeApprovedModules enforces strict per-role allowlists and legacy compatibility', () => {
  // Legacy full access when null or undefined
  assert.deepEqual(sanitizeApprovedModules('driver', null), {
    valid: true,
    modules: null,
    invalidKeys: [],
  });
  assert.deepEqual(sanitizeApprovedModules('conductor', undefined), {
    valid: true,
    modules: null,
    invalidKeys: [],
  });

  // Deduplicates and orders canonically according to ROLE_MODULE_CATALOG
  const validSubset = sanitizeApprovedModules('driver', [
    'profile',
    'dashboard',
    'live-gps',
    'dashboard',
  ]);
  assert.equal(validSubset.valid, true);
  assert.deepEqual(validSubset.modules, ['dashboard', 'live-gps', 'profile']);
  assert.deepEqual(validSubset.invalidKeys, []);

  // Rejects empty list so no approved staff member is locked out with 0 screens
  const emptyResult = sanitizeApprovedModules('driver', []);
  assert.equal(emptyResult.valid, false);
  assert.match(emptyResult.error ?? '', /Select at least one/i);

  // Rejects cross-role privilege escalation keys
  const crossRole = sanitizeApprovedModules('driver', ['dashboard', 'bus_fleet', 'role_permissions']);
  assert.equal(crossRole.valid, false);
  assert.deepEqual(crossRole.invalidKeys, ['bus_fleet', 'role_permissions']);

  const conductorEscalation = sanitizeApprovedModules('conductor', ['dashboard', 'approvals']);
  assert.equal(conductorEscalation.valid, false);
  assert.deepEqual(conductorEscalation.invalidKeys, ['approvals']);

  // Rejects non-array input
  const invalidType = sanitizeApprovedModules('depot_manager', 'overview');
  assert.equal(invalidType.valid, false);
});

test('isModuleAllowed, resolveEffectiveApprovedModules, and summaries enforce restrictions', () => {
  // Legacy null => unrestricted full role access
  assert.equal(isModuleAllowed('driver', null, 'live-gps'), true);
  assert.equal(isModuleAllowed('driver', null, 'vehicle-inspection'), true);
  assert.equal(isModuleAllowed('driver', null, 'nonexistent_module'), false);
  assert.equal(hasRestrictedModuleAccess('driver', null), false);
  assert.equal(
    formatApprovedModulesSummary('driver', null),
    `All ${getRoleModuleCatalog('driver').length} Role Options`
  );

  // Restricted subset => only explicitly approved options allowed
  const restrictedDriver = ['dashboard', 'my-trips'];
  assert.equal(isModuleAllowed('driver', restrictedDriver, 'dashboard'), true);
  assert.equal(isModuleAllowed('driver', restrictedDriver, 'my-trips'), true);
  assert.equal(isModuleAllowed('driver', restrictedDriver, 'live-gps'), false);
  assert.equal(isModuleAllowed('driver', restrictedDriver, 'vehicle-inspection'), false);
  assert.equal(hasRestrictedModuleAccess('driver', restrictedDriver), true);
  assert.deepEqual(resolveEffectiveApprovedModules('driver', restrictedDriver), [
    'dashboard',
    'my-trips',
  ]);
  assert.equal(
    formatApprovedModulesSummary('driver', restrictedDriver),
    `2 of ${getRoleModuleCatalog('driver').length} Options Approved`
  );

  // Cross-role keys ignored even if manually injected in array
  assert.deepEqual(
    resolveEffectiveApprovedModules('conductor', ['dashboard', 'role_permissions']),
    ['dashboard']
  );
  assert.equal(isModuleAllowed('conductor', ['dashboard', 'role_permissions'], 'role_permissions'), false);

  // Full list selected => not considered restricted
  const allDepotManager = getRoleModuleIds('depot_manager');
  assert.equal(hasRestrictedModuleAccess('depot_manager', allDepotManager), false);
  assert.equal(
    formatApprovedModulesSummary('depot_manager', allDepotManager),
    `All ${allDepotManager.length} Role Options`
  );
});

test('SQL migration 20261208000100 hardens approved_modules with constraints and search_path guard', () => {
  const migrationPath = path.resolve(
    process.cwd(),
    'supabase/migrations/20261208000100_granular_staff_module_permissions.sql'
  );
  assert.ok(fs.existsSync(migrationPath), 'Granular permissions migration file must exist');
  const sql = fs.readFileSync(migrationPath, 'utf8');

  assert.match(sql, /ALTER TABLE public\.profiles\s+ADD COLUMN IF NOT EXISTS approved_modules text\[\]/i);
  assert.match(
    sql,
    /ALTER TABLE public\.employee_account_requests\s+ADD COLUMN IF NOT EXISTS approved_modules text\[\]/i
  );
  assert.match(sql, /cardinality\(approved_modules\)\s*>=\s*1/i);
  assert.match(sql, /trg_guard_profile_approved_modules/i);
  assert.match(sql, /SECURITY DEFINER[\s\S]*SET search_path\s*=\s*public/i);
});

const RUN_LIVE = process.env.RUN_LIVE_HTTP_TESTS === '1';
const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';

test(
  'Staff permission & approval endpoints require authentication (401 without Bearer token)',
  { skip: !RUN_LIVE },
  async () => {
    const mapRes = await fetch(`${BASE_URL}/api/staff/employee-permissions-map`);
    assert.equal(mapRes.status, 401);

    const approveRes = await fetch(`${BASE_URL}/api/staff/approve-and-provision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: '00000000-0000-0000-0000-000000000000',
        approvedModules: ['dashboard'],
      }),
    });
    assert.equal(approveRes.status, 401);

    const lifecycleRes = await fetch(`${BASE_URL}/api/staff/account-lifecycle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetUserId: '00000000-0000-0000-0000-000000000000',
        action: 'update_module_permissions',
        approvedModules: ['dashboard'],
      }),
    });
    assert.equal(lifecycleRes.status, 401);
  }
);
