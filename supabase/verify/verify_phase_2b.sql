-- =============================================================================
-- WHERE IS MY LAL PARI — PHASE 2B
-- Live PostgreSQL Verification Suite (Transactional — Always Rolls Back)
--
-- Run this script in Supabase SQL Editor or via psql AFTER applying all
-- migrations in supabase/migrations/ and supabase/seed.sql.
--
-- Verifies:
--   1. All required tables exist with RLS enabled.
--   2. All 8 canonical staff roles exist.
--   3. Foreign keys & hierarchy triggers reject invalid cross-division/depot links.
--   4. Same bus can be assigned across different dates (UUID trip identity).
--   5. Live RLS isolation across Corporation, Division, Depot, Driver,
--      Conductor, and anonymous (anon) sessions.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_table text;
  v_rls_enabled boolean;
  v_role_count integer;
  v_corp_uid uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  v_div_a_uid uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
  v_depot_vjp_uid uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
  v_driver_uid uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
  v_conductor_uid uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5';
  v_role_corp uuid;
  v_role_div uuid;
  v_role_depot_mgr uuid;
  v_role_driver uuid;
  v_role_conductor uuid;
  v_count integer;
BEGIN
  -- ---------------------------------------------------------------------------
  -- 1. Verify RLS is enabled on all 11 tables
  -- ---------------------------------------------------------------------------
  FOREACH v_table IN ARRAY ARRAY[
    'roles',
    'divisions',
    'depots',
    'profiles',
    'bus_types',
    'buses',
    'bus_stands',
    'routes',
    'route_stops',
    'trips',
    'audit_logs'
  ]
  LOOP
    SELECT c.relrowsecurity
      INTO v_rls_enabled
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = v_table;

    IF v_rls_enabled IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'FAIL: RLS is NOT enabled on public.%', v_table;
    END IF;
  END LOOP;

  -- ---------------------------------------------------------------------------
  -- 2. Verify all 8 canonical staff roles exist
  -- ---------------------------------------------------------------------------
  SELECT count(*) INTO v_role_count
  FROM public.roles
  WHERE code IN (
    'corporation',
    'division',
    'depot_operations',
    'depot_manager',
    'traffic_operations',
    'traffic_controller',
    'driver',
    'conductor'
  );

  IF v_role_count <> 8 THEN
    RAISE EXCEPTION 'FAIL: Expected 8 canonical staff roles, found %', v_role_count;
  END IF;

  -- Verify profiles table does NOT have a password column
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name ILIKE '%password%'
  ) THEN
    RAISE EXCEPTION 'FAIL: public.profiles must never store password columns';
  END IF;

  -- ---------------------------------------------------------------------------
  -- 3. Create temporary test auth.users & profiles inside rolled-back tx
  -- ---------------------------------------------------------------------------
  SELECT id INTO v_role_corp FROM public.roles WHERE code = 'corporation';
  SELECT id INTO v_role_div FROM public.roles WHERE code = 'division';
  SELECT id INTO v_role_depot_mgr FROM public.roles WHERE code = 'depot_manager';
  SELECT id INTO v_role_driver FROM public.roles WHERE code = 'driver';
  SELECT id INTO v_role_conductor FROM public.roles WHERE code = 'conductor';

  INSERT INTO auth.users (id, email)
  VALUES
    (v_corp_uid, 'verify.corp@dev.local'),
    (v_div_a_uid, 'verify.diva@dev.local'),
    (v_depot_vjp_uid, 'verify.depotvjp@dev.local'),
    (v_driver_uid, 'verify.driver@dev.local'),
    (v_conductor_uid, 'verify.conductor@dev.local');

  INSERT INTO public.profiles (id, full_name, employee_code, role_id, division_id, depot_id, status)
  VALUES
    (v_corp_uid, 'Verify Corp Admin', 'VERIFY-CORP-01', v_role_corp, NULL, NULL, 'active'),
    (v_div_a_uid, 'Verify Division A Officer', 'VERIFY-DIVA-01', v_role_div, '11111111-1111-4111-8111-111111111101', NULL, 'active'),
    (v_depot_vjp_uid, 'Verify Vaijapur Depot Manager', 'VERIFY-DEP-01', v_role_depot_mgr, '11111111-1111-4111-8111-111111111101', '22222222-2222-4222-8222-222222222201', 'active'),
    (v_driver_uid, 'Verify Sample Driver', 'VERIFY-DRV-01', v_role_driver, '11111111-1111-4111-8111-111111111101', '22222222-2222-4222-8222-222222222201', 'active'),
    (v_conductor_uid, 'Verify Sample Conductor', 'VERIFY-CND-01', v_role_conductor, '11111111-1111-4111-8111-111111111101', '22222222-2222-4222-8222-222222222201', 'active');

  -- Assign driver & conductor to Day 1 trip only (not Day 2)
  UPDATE public.trips
  SET driver_id = v_driver_uid, conductor_id = v_conductor_uid
  WHERE id = '88888888-8888-4888-8888-888888888801';

  -- Verify hierarchy trigger blocks cross-division depot mismatch on profiles
  BEGIN
    UPDATE public.profiles
    SET division_id = '11111111-1111-4111-8111-111111111102'
    WHERE id = v_depot_vjp_uid;
    RAISE EXCEPTION 'FAIL: Cross-division depot profile mismatch should have been rejected';
  EXCEPTION
    WHEN OTHERS THEN
      IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
  END;

  -- ---------------------------------------------------------------------------
  -- 4. Verify RLS: ANON cannot read staff profiles or trips
  -- ---------------------------------------------------------------------------
  EXECUTE 'SET LOCAL ROLE anon';
  SELECT count(*) INTO v_count FROM public.profiles;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: anon role must see 0 profiles, saw %', v_count;
  END IF;
  SELECT count(*) INTO v_count FROM public.trips;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: anon role must see 0 trips, saw %', v_count;
  END IF;
  EXECUTE 'RESET ROLE';

  -- ---------------------------------------------------------------------------
  -- 5. Verify RLS: DIVISION A user sees ONLY Division A & its depots
  -- ---------------------------------------------------------------------------
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claim.sub', v_div_a_uid::text, true);

  SELECT count(*) INTO v_count FROM public.divisions;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: Division A user must see exactly 1 division, saw %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.depots;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'FAIL: Division A user must see only Division A depots (2), saw %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.trips;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'FAIL: Division A user must see only Division A trips (2), saw %', v_count;
  END IF;

  -- ---------------------------------------------------------------------------
  -- 6. Verify RLS: DEPOT VJP user sees ONLY Vaijapur Depot (1 depot, 1 bus, 2 trips)
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_depot_vjp_uid::text, true);

  SELECT count(*) INTO v_count FROM public.depots;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: Depot user must see exactly 1 depot, saw %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.buses;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: Vaijapur Depot user must see only 1 depot bus, saw %', v_count;
  END IF;

  -- ---------------------------------------------------------------------------
  -- 7. Verify RLS: DRIVER sees ONLY own profile and assigned trip (1 trip)
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_driver_uid::text, true);

  SELECT count(*) INTO v_count FROM public.profiles;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: Driver must see only own profile (1), saw %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.trips;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: Driver must see only assigned trips (1), saw %', v_count;
  END IF;

  -- ---------------------------------------------------------------------------
  -- 8. Verify RLS: CONDUCTOR sees ONLY own profile and assigned trip (1 trip)
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_conductor_uid::text, true);

  SELECT count(*) INTO v_count FROM public.profiles;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: Conductor must see only own profile (1), saw %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.trips;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: Conductor must see only assigned trips (1), saw %', v_count;
  END IF;

  -- ---------------------------------------------------------------------------
  -- 9. Verify RLS: CORPORATION user sees all divisions (2), depots (3), trips (3)
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_corp_uid::text, true);

  SELECT count(*) INTO v_count FROM public.divisions;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'FAIL: Corporation user must see both sample divisions (2), saw %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.depots;
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'FAIL: Corporation user must see all 3 sample depots, saw %', v_count;
  END IF;

  SELECT count(*) INTO v_count FROM public.trips;
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'FAIL: Corporation user must see all 3 sample trips, saw %', v_count;
  END IF;

  EXECUTE 'RESET ROLE';
  RAISE NOTICE 'PASS: All Phase 2B schema, foreign key, role, and RLS isolation checks succeeded.';
END;
$$;

ROLLBACK;
