-- =============================================================================
-- WHERE IS MY LAL PARI — STAFF SELF-REGISTRATION & AUTO-ROUTING VERIFICATION
-- Transactional test script (wrapped in BEGIN ... ROLLBACK — zero side effects)
-- Run in Supabase SQL Editor after applying:
--   20261204000300_staff_self_registration_and_auto_routing.sql
-- =============================================================================

BEGIN;

DO $$
DECLARE
  v_corp_role_id uuid;
  v_div_role_id uuid;
  v_depot_ops_role_id uuid;
  v_driver_role_id uuid;
  v_division_id uuid;
  v_depot_id uuid;
  v_route_rec record;
  v_req_id uuid;
  v_blocked boolean := false;
BEGIN
  -- 1. Verify schema columns and governance notifications table exist
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'employee_account_requests'
      AND column_name IN ('department', 'request_source', 'no_approver_escalated', 'reporting_officer_label')
    GROUP BY table_name
    HAVING count(*) = 4
  ) THEN
    RAISE EXCEPTION 'TEST FAILED: Missing self-registration columns on employee_account_requests';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'staff_governance_notifications'
  ) THEN
    RAISE EXCEPTION 'TEST FAILED: Missing staff_governance_notifications table';
  END IF;

  -- 2. Verify RLS is enabled on staff_governance_notifications and anon has no SELECT privilege
  IF NOT EXISTS (
    SELECT 1 FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename = 'staff_governance_notifications'
      AND rowsecurity = true
  ) THEN
    RAISE EXCEPTION 'TEST FAILED: RLS is not enabled on staff_governance_notifications';
  END IF;

  IF has_table_privilege('anon', 'public.staff_governance_notifications', 'SELECT') THEN
    RAISE EXCEPTION 'TEST FAILED: anon role must NOT have SELECT on staff_governance_notifications';
  END IF;

  -- 3. Lookup canonical roles
  SELECT id INTO v_corp_role_id FROM public.roles WHERE code = 'corporation' LIMIT 1;
  SELECT id INTO v_div_role_id FROM public.roles WHERE code = 'division' LIMIT 1;
  SELECT id INTO v_depot_ops_role_id FROM public.roles WHERE code = 'depot_operations' LIMIT 1;
  SELECT id INTO v_driver_role_id FROM public.roles WHERE code = 'driver' LIMIT 1;

  SELECT id INTO v_division_id FROM public.divisions WHERE status = 'active' LIMIT 1;
  SELECT id INTO v_depot_id FROM public.depots WHERE status = 'active' AND division_id = v_division_id LIMIT 1;

  IF v_corp_role_id IS NULL OR v_driver_role_id IS NULL THEN
    RAISE EXCEPTION 'TEST FAILED: Canonical roles missing';
  END IF;

  -- 4. TEST: Corporation Admin self-registration MUST be hard-blocked by DB trigger
  BEGIN
    INSERT INTO public.employee_account_requests (
      employee_name,
      employee_code,
      email,
      phone,
      designation,
      department,
      requested_role_id,
      request_source,
      no_approver_escalated,
      approval_status
    ) VALUES (
      'Blocked Admin Attempt',
      'EMP-BLK-9991',
      'blocked.admin.test@msrtc.gov.in',
      '+919876543210',
      'Corporation Administrator',
      'HQ',
      v_corp_role_id,
      'self_registration',
      true,
      'pending_approval'
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST FAILED: Corporation role self-registration was NOT blocked by trigger';
  END IF;

  -- 5. TEST: resolve_self_registration_routing executes cleanly for driver role
  IF v_division_id IS NOT NULL AND v_depot_id IS NOT NULL THEN
    SELECT * INTO v_route_rec
    FROM public.resolve_self_registration_routing(v_driver_role_id, v_division_id, v_depot_id);

    IF v_route_rec.reporting_officer_label IS NULL THEN
      RAISE EXCEPTION 'TEST FAILED: resolve_self_registration_routing returned NULL reporting_officer_label';
    END IF;

    -- 6. TEST: Self-registration insert works cleanly in pending_approval status
    INSERT INTO public.employee_account_requests (
      employee_name,
      employee_code,
      email,
      phone,
      designation,
      department,
      requested_role_id,
      division_id,
      depot_id,
      assigned_approver_id,
      reporting_officer_label,
      request_source,
      no_approver_escalated,
      approval_status
    ) VALUES (
      'Test Driver Candidate',
      'EMP-VFY-7701',
      'verify.driver.7701@msrtc.gov.in',
      '+919811223344',
      'Driver',
      'Operating Crew',
      v_driver_role_id,
      v_division_id,
      v_depot_id,
      v_route_rec.assigned_approver_id,
      v_route_rec.reporting_officer_label,
      'self_registration',
      v_route_rec.no_approver_escalated,
      'pending_approval'
    )
    RETURNING id INTO v_req_id;

    -- 7. TEST: Unassigned escalated request CANNOT be marked approved/invited directly
    IF v_route_rec.assigned_approver_id IS NULL THEN
      v_blocked := false;
      BEGIN
        UPDATE public.employee_account_requests
        SET approval_status = 'approved'
        WHERE id = v_req_id;
      EXCEPTION WHEN OTHERS THEN
        v_blocked := true;
      END;

      IF NOT v_blocked THEN
        RAISE EXCEPTION 'TEST FAILED: Unassigned escalated request was allowed to transition to approved';
      END IF;
    END IF;
  END IF;

  RAISE NOTICE 'ALL STAFF SELF-REGISTRATION & AUTO-ROUTING SQL CHECKS PASSED.';
END $$;

ROLLBACK;
