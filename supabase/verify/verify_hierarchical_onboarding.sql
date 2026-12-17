-- =============================================================================
-- Where Is My Lal Pari — Transactional Database Verification Suite
-- Hierarchical Staff Account Creation with Mandatory Approval
--
-- Usage:
--   Execute this entire script in the Supabase SQL Editor AFTER applying:
--     1. supabase/migrations/20261204000100_hierarchical_staff_onboarding_and_approval.sql
--     2. supabase/migrations/20261204000200_hierarchical_onboarding_rls_and_rpcs.sql
--
-- Safety:
--   Wrapped in BEGIN; ... ROLLBACK; so zero test rows remain in your database.
-- =============================================================================

BEGIN;

DO $$
DECLARE
  -- Role IDs
  r_corp uuid;
  r_div uuid;
  r_depot_ops uuid;
  r_depot_mgr uuid;
  r_traffic_ops uuid;
  r_traffic_ctrl uuid;
  r_driver uuid;
  r_conductor uuid;

  -- Synthetic organizational entities (rolled back at end)
  div_a uuid := gen_random_uuid();
  div_b uuid := gen_random_uuid();
  dep_a1 uuid := gen_random_uuid();
  dep_a2 uuid := gen_random_uuid();
  dep_b1 uuid := gen_random_uuid();

  -- Synthetic Auth + Profile UUIDs (rolled back at end)
  u_corp_1 uuid := gen_random_uuid();
  u_corp_2 uuid := gen_random_uuid();
  u_div_a uuid := gen_random_uuid();
  u_div_b uuid := gen_random_uuid();
  u_dm_a1 uuid := gen_random_uuid();
  u_do_a1 uuid := gen_random_uuid();
  u_tc_a1 uuid := gen_random_uuid();
  u_drv_a1 uuid := gen_random_uuid();
  u_invited uuid := gen_random_uuid();

  v_req_id uuid;
  v_req_reject_id uuid;
  v_count integer;
  v_blocked boolean;
BEGIN
  -- ---------------------------------------------------------------------------
  -- 0. Seed isolated synthetic test fixtures inside this transaction
  -- ---------------------------------------------------------------------------
  SELECT id INTO r_corp FROM public.roles WHERE code = 'corporation';
  SELECT id INTO r_div FROM public.roles WHERE code = 'division';
  SELECT id INTO r_depot_ops FROM public.roles WHERE code = 'depot_operations';
  SELECT id INTO r_depot_mgr FROM public.roles WHERE code = 'depot_manager';
  SELECT id INTO r_traffic_ops FROM public.roles WHERE code = 'traffic_operations';
  SELECT id INTO r_traffic_ctrl FROM public.roles WHERE code = 'traffic_controller';
  SELECT id INTO r_driver FROM public.roles WHERE code = 'driver';
  SELECT id INTO r_conductor FROM public.roles WHERE code = 'conductor';

  ASSERT r_corp IS NOT NULL AND r_driver IS NOT NULL AND r_conductor IS NOT NULL,
    'TEST SETUP FAILED: Canonical 8 MSRTC roles must exist';

  -- Verify Drivers & Conductors have zero default creation/approval permissions
  SELECT count(*) INTO v_count
  FROM public.role_creation_permissions
  WHERE creator_role_id IN (r_driver, r_conductor) AND allowed = true;
  ASSERT v_count = 0, 'SCENARIO 15 FAILED: Drivers/Conductors must not have default creation permissions';

  SELECT count(*) INTO v_count
  FROM public.role_approval_permissions
  WHERE approver_role_id IN (r_driver, r_conductor) AND allowed = true;
  ASSERT v_count = 0, 'SCENARIO 15 FAILED: Drivers/Conductors must not have default approval permissions';

  INSERT INTO public.divisions (id, code, name, region, status)
  VALUES
    (div_a, 'VERIFY-DIV-A', 'Verify Division A', 'Marathwada', 'active'),
    (div_b, 'VERIFY-DIV-B', 'Verify Division B', 'Vidarbha', 'active');

  INSERT INTO public.depots (id, division_id, code, name, city, state, status)
  VALUES
    (dep_a1, div_a, 'VERIFY-DEP-A1', 'Verify Depot A1', 'Vaijapur', 'Maharashtra', 'active'),
    (dep_a2, div_a, 'VERIFY-DEP-A2', 'Verify Depot A2', 'Gangapur', 'Maharashtra', 'active'),
    (dep_b1, div_b, 'VERIFY-DEP-B1', 'Verify Depot B1', 'Nagpur', 'Maharashtra', 'active');

  -- Insert synthetic auth.users rows for FK compliance
  INSERT INTO auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES
    (u_corp_1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'verify-corp1@msrtc.test', '{}', '{}', now(), now()),
    (u_corp_2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'verify-corp2@msrtc.test', '{}', '{}', now(), now()),
    (u_div_a,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'verify-diva@msrtc.test',  '{}', '{}', now(), now()),
    (u_div_b,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'verify-divb@msrtc.test',  '{}', '{}', now(), now()),
    (u_dm_a1,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'verify-dma1@msrtc.test',  '{}', '{}', now(), now()),
    (u_do_a1,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'verify-doa1@msrtc.test',  '{}', '{}', now(), now()),
    (u_tc_a1,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'verify-tca1@msrtc.test',  '{}', '{}', now(), now()),
    (u_drv_a1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'verify-drva1@msrtc.test', '{}', '{}', now(), now()),
    (u_invited,'00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'verify-inv@msrtc.test',   '{}', '{}', now(), now());

  INSERT INTO public.profiles (id, full_name, employee_code, role_id, division_id, depot_id, status, activated_at)
  VALUES
    (u_corp_1, 'Verify Corp Admin 1', 'VRF-CORP-01', r_corp, NULL, NULL, 'active', now()),
    (u_corp_2, 'Verify Corp Admin 2', 'VRF-CORP-02', r_corp, NULL, NULL, 'active', now()),
    (u_div_a,  'Verify Div Officer A','VRF-DIV-A1',  r_div,  div_a, NULL, 'active', now()),
    (u_div_b,  'Verify Div Officer B','VRF-DIV-B1',  r_div,  div_b, NULL, 'active', now()),
    (u_dm_a1,  'Verify Depot Mgr A1', 'VRF-DM-A1',   r_depot_mgr, div_a, dep_a1, 'active', now()),
    (u_do_a1,  'Verify Depot Ops A1', 'VRF-DO-A1',   r_depot_ops, div_a, dep_a1, 'active', now()),
    (u_tc_a1,  'Verify Traffic Ctrl', 'VRF-TC-A1',   r_traffic_ctrl, div_a, dep_a1, 'active', now()),
    (u_drv_a1, 'Verify Driver A1',    'VRF-DRV-A1',  r_driver, div_a, dep_a1, 'active', now()),
    (u_invited,'Verify Invited Staff','VRF-INV-A1',  r_conductor, div_a, dep_a1, 'invited', NULL);

  -- ---------------------------------------------------------------------------
  -- TEST A: One-time Bootstrap Lock refuses second bootstrap when Corp Admin exists
  -- ---------------------------------------------------------------------------
  v_blocked := false;
  BEGIN
    PERFORM public.bootstrap_first_corporation_admin(u_corp_2, 'Duplicate Corp', 'VRF-CORP-99');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'BOOTSTRAP LOCK FAILED: Must refuse bootstrap once a corporation admin exists';

  -- ---------------------------------------------------------------------------
  -- Switch into authenticated session as Traffic Controller A1 (Depot A1)
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', u_tc_a1::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;

  -- TEST B: Direct client INSERT into public.profiles is DENIED by RLS
  v_blocked := false;
  BEGIN
    INSERT INTO public.profiles (id, full_name, employee_code, role_id, division_id, depot_id, status)
    VALUES (gen_random_uuid(), 'Bypass User', 'VRF-BYPASS-01', r_driver, div_a, dep_a1, 'active');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'SECURITY FAILED: Direct client INSERT into public.profiles must be blocked';

  -- TEST C (Scenario 1): Authorized officer submits request -> pending_approval only
  v_req_id := public.submit_employee_account_request(
    'Verify New Driver',
    'VRF-NEW-DRV-01',
    'verify-new-drv01@msrtc.test',
    '+919900112233',
    'Ordinary Bus Driver',
    r_driver,
    div_a,
    dep_a1,
    u_dm_a1,
    NULL
  );
  ASSERT v_req_id IS NOT NULL, 'SCENARIO 1 FAILED: Authorized driver request should succeed';

  -- Verify NO profile was created yet
  SELECT count(*) INTO v_count FROM public.profiles WHERE employee_code = 'VRF-NEW-DRV-01';
  ASSERT v_count = 0, 'SCENARIO 1 FAILED: Pending request must NOT create an active profile';

  -- TEST D (Scenario 12): Duplicate Employee ID request blocked
  v_blocked := false;
  BEGIN
    PERFORM public.submit_employee_account_request(
      'Duplicate Code Driver',
      'VRF-NEW-DRV-01',
      'verify-new-drv02@msrtc.test',
      NULL,
      NULL,
      r_driver,
      div_a,
      dep_a1,
      u_dm_a1,
      NULL
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'SCENARIO 12 FAILED: Duplicate Employee ID must be blocked';

  -- TEST E (Scenario 13): Duplicate Email request blocked
  v_blocked := false;
  BEGIN
    PERFORM public.submit_employee_account_request(
      'Duplicate Email Driver',
      'VRF-NEW-DRV-02',
      'verify-new-drv01@msrtc.test',
      NULL,
      NULL,
      r_driver,
      div_a,
      dep_a1,
      u_dm_a1,
      NULL
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'SCENARIO 13 FAILED: Duplicate Email must be blocked';

  -- TEST F (Scenario 11): Cross-depot creation by Depot A1 officer for Depot A2 blocked
  v_blocked := false;
  BEGIN
    PERFORM public.submit_employee_account_request(
      'Cross Depot Driver',
      'VRF-CROSS-DEP-01',
      'verify-cross-dep@msrtc.test',
      NULL,
      NULL,
      r_driver,
      div_a,
      dep_a2,
      NULL,
      NULL
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'SCENARIO 11 FAILED: Cross-depot request creation must be blocked';

  -- TEST G (Scenario 6): Creator attempting self-approval / self-rejection blocked
  v_blocked := false;
  BEGIN
    PERFORM public.reject_employee_account_request(v_req_id, 'Attempting self rejection');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'SCENARIO 6 FAILED: Creator must not approve or reject their own request';

  -- ---------------------------------------------------------------------------
  -- Switch to Driver A1: Scenario 15 (Driver/Conductor cannot create accounts)
  -- ---------------------------------------------------------------------------
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', u_drv_a1::text, true);
  SET LOCAL ROLE authenticated;

  v_blocked := false;
  BEGIN
    PERFORM public.submit_employee_account_request(
      'Unauthorized Driver Creation',
      'VRF-UNAUTH-01',
      'verify-unauth01@msrtc.test',
      NULL,
      NULL,
      r_conductor,
      div_a,
      dep_a1,
      NULL,
      NULL
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'SCENARIO 15 FAILED: Driver must not be allowed to create employee accounts';

  -- ---------------------------------------------------------------------------
  -- Switch to Division B Officer: Scenario 10 & 17 (Cross-division isolation)
  -- ---------------------------------------------------------------------------
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', u_div_b::text, true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_count FROM public.employee_account_requests WHERE id = v_req_id;
  ASSERT v_count = 0, 'SCENARIO 17 FAILED: Division B must NOT see Division A requests under RLS';

  v_blocked := false;
  BEGIN
    PERFORM public.submit_employee_account_request(
      'Cross Division Attempt',
      'VRF-CROSS-DIV-01',
      'verify-cross-div@msrtc.test',
      NULL,
      NULL,
      r_depot_mgr,
      div_a,
      dep_a1,
      NULL,
      NULL
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'SCENARIO 10 FAILED: Division B officer must not create accounts for Division A';

  -- ---------------------------------------------------------------------------
  -- Switch to Depot Manager A1: Scenario 4 (Reject with reason) & Scenario 16
  -- ---------------------------------------------------------------------------
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', u_dm_a1::text, true);
  SET LOCAL ROLE authenticated;

  -- Direct activation of invited profile by supervisor must be blocked!
  v_blocked := false;
  BEGIN
    UPDATE public.profiles SET status = 'active' WHERE id = u_invited;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'SCENARIO 3 FAILED: Supervisor must not directly activate an invited profile';

  -- Self-modification of own profile role/status must be blocked!
  v_blocked := false;
  BEGIN
    UPDATE public.profiles SET role_id = r_corp WHERE id = u_dm_a1;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'SELF-PROTECTION FAILED: User must not escalate their own role';

  -- Reject the pending driver request with a mandatory reason
  PERFORM public.reject_employee_account_request(v_req_id, 'Incomplete badge verification documentation.');

  -- Verify rejected request cannot be re-approved even at DB trigger level
  RESET ROLE;
  v_blocked := false;
  BEGIN
    UPDATE public.employee_account_requests
       SET approval_status = 'approved',
           approved_by = u_dm_a1,
           approved_at = now()
     WHERE id = v_req_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'SCENARIO 16 FAILED: Rejected request must not be allowed to transition to approved';

  -- ---------------------------------------------------------------------------
  -- Switch to Invited User: Scenario 8 (Activate own invited account after setting password)
  -- ---------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', u_invited::text, true);
  SET LOCAL ROLE authenticated;

  PERFORM public.activate_invited_staff_account();

  RESET ROLE;
  SELECT count(*) INTO v_count
  FROM public.profiles
  WHERE id = u_invited AND status = 'active' AND activated_at IS NOT NULL;
  ASSERT v_count = 1, 'SCENARIO 8 FAILED: Invited user activation RPC should transition invited -> active';

  -- Verify audit logs captured onboarding & lifecycle events
  SELECT count(*) INTO v_count
  FROM public.audit_logs
  WHERE action IN ('account_request_created', 'account_request_rejected', 'employee_activated');
  ASSERT v_count >= 3, 'AUDIT LOG FAILED: Expected account_request_created, account_request_rejected, employee_activated';

  RAISE NOTICE 'ALL DATABASE HIERARCHICAL ONBOARDING & RLS VERIFICATION CHECKS PASSED.';
END;
$$;

ROLLBACK;
