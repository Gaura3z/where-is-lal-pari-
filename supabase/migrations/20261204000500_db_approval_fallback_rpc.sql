-- =============================================================================
-- WHERE IS MY LAL PARI — SECURE DATABASE APPROVAL & ACTIVATION FALLBACK RPC
-- Migration: 20261204000500_db_approval_fallback_rpc.sql
--
-- Purpose:
--   - Provides an RLS-preserving, server-side SECURITY DEFINER fallback RPC
--     `public.approve_employee_account_request_db(p_request_id, p_approval_note)`
--     used ONLY when the `staff-approve-and-provision` Edge Function is not yet
--     deployed.
--   - Enforces all hierarchical governance invariants:
--       * Caller must be an active staff officer (`is_active_staff()`).
--       * Caller must be the `assigned_approver_id` and pass
--         `is_authorized_approver_for_target(...)`.
--       * Strict anti-self-approval (`created_by <> auth.uid()` and caller
--         email <> applicant email).
--       * Never approves unassigned/escalated requests or Corporation Admin
--         self-registrations.
--       * Respects the exact status state machine
--         (`pending_approval -> approved -> invited -> activated`).
--   - Behavior:
--       * If an Auth user with `lower(email) = lower(req.email)` already exists
--         in `auth.users`, immediately links & activates their `public.profiles`
--         row and transitions the request to `activated`.
--       * Otherwise, marks the request `approved` so once the Auth user is
--         created in Supabase Authentication -> Users (or the Edge Function is
--         deployed), clicking "Complete Activation" finishes provisioning.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.approve_employee_account_request_db(
  p_request_id uuid,
  p_approval_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller_email text;
  v_req public.employee_account_requests%ROWTYPE;
  v_role public.roles%ROWTYPE;
  v_auth_user_id uuid;
  v_note text := NULLIF(trim(COALESCE(p_approval_note, '')), '');
  v_reports_to uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Only active authorized MSRTC officers may approve registration requests.';
  END IF;

  SELECT lower(trim(u.email))
    INTO v_caller_email
  FROM auth.users u
  WHERE u.id = v_uid;

  SELECT *
    INTO v_req
  FROM public.employee_account_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Registration request not found.';
  END IF;

  IF v_req.approval_status NOT IN ('pending_approval', 'approved') THEN
    RAISE EXCEPTION 'Only Pending Approval or Approved requests can be processed (current status: %).',
      v_req.approval_status;
  END IF;

  IF v_req.assigned_approver_id IS NULL THEN
    RAISE EXCEPTION 'Unassigned / escalated requests must be re-routed to an active authorized approver before approval.';
  END IF;

  IF v_req.assigned_approver_id <> v_uid THEN
    RAISE EXCEPTION 'Only the designated superior officer assigned to this request may approve it.';
  END IF;

  IF v_req.created_by IS NOT DISTINCT FROM v_uid
     OR (v_caller_email IS NOT NULL AND v_caller_email = lower(trim(v_req.email)))
  THEN
    RAISE EXCEPTION 'Self-approval is strictly prohibited by MSRTC governance policy.';
  END IF;

  SELECT * INTO v_role
  FROM public.roles
  WHERE id = v_req.requested_role_id;

  IF v_role.id IS NULL THEN
    RAISE EXCEPTION 'Requested staff role is invalid.';
  END IF;

  IF v_req.request_source = 'self_registration' AND v_role.code = 'corporation' THEN
    RAISE EXCEPTION 'Corporation Administrator accounts cannot be approved via public self-registration.';
  END IF;

  IF NOT public.is_authorized_approver_for_target(
    v_uid,
    v_req.created_by,
    v_req.requested_role_id,
    v_req.division_id,
    v_req.depot_id
  ) THEN
    RAISE EXCEPTION 'Your MSRTC role or organizational scope is not authorized to approve this employee request.';
  END IF;

  -- Check whether an auth.users identity already exists for this official email
  SELECT u.id
    INTO v_auth_user_id
  FROM auth.users u
  WHERE lower(trim(u.email)) = lower(trim(v_req.email))
  ORDER BY u.created_at ASC
  LIMIT 1;

  -- Resolve safe reports_to profile (must exist in public.profiles and not equal target user)
  v_reports_to := COALESCE(v_req.reports_to, v_uid);
  IF v_reports_to = v_auth_user_id THEN
    v_reports_to := NULL;
  END IF;

  -- Step 1: Record formal approval if still pending_approval
  IF v_req.approval_status = 'pending_approval' THEN
    UPDATE public.employee_account_requests
    SET
      approval_status = 'approved',
      approved_by = v_uid,
      approved_at = now(),
      approval_reason = COALESCE(v_note, approval_reason)
    WHERE id = v_req.id;

    PERFORM public.write_audit_log(
      v_uid,
      v_req.division_id,
      v_req.depot_id,
      'account_request_approved',
      'account_request',
      v_req.id,
      jsonb_build_object(
        'employee_code', v_req.employee_code,
        'requested_role', v_role.code,
        'request_source', v_req.request_source,
        'approval_note', v_note,
        'mode', 'database_rpc_fallback'
      )
    );
  END IF;

  -- Step 2A: If auth.users record does NOT exist yet, stop cleanly at 'approved'
  IF v_auth_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'approved',
      'employeeCode', v_req.employee_code,
      'email', v_req.email,
      'message', format(
        'Approved %s (%s). To activate login now, create %s in Supabase Authentication -> Users (check Auto Confirm) and click Complete Activation, or deploy the staff-approve-and-provision Edge Function for automatic email invites.',
        v_req.employee_name,
        v_req.employee_code,
        v_req.email
      )
    );
  END IF;

  -- Step 2B: auth.users identity exists -> link active staff profile & transition approved -> invited -> activated
  IF EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = v_auth_user_id
      AND upper(trim(p.employee_code)) <> upper(trim(v_req.employee_code))
  ) THEN
    RAISE EXCEPTION 'The email % is already linked to a different active MSRTC employee profile.', v_req.email;
  END IF;

  UPDATE public.employee_account_requests
  SET
    approval_status = 'invited',
    provisioned_user_id = v_auth_user_id,
    invited_at = COALESCE(invited_at, now())
  WHERE id = v_req.id;

  INSERT INTO public.profiles (
    id,
    full_name,
    employee_code,
    phone,
    role_id,
    division_id,
    depot_id,
    designation,
    created_by,
    reports_to,
    approved_by,
    approved_at,
    activated_at,
    account_request_id,
    status
  )
  VALUES (
    v_auth_user_id,
    v_req.employee_name,
    v_req.employee_code,
    v_req.phone,
    v_req.requested_role_id,
    v_req.division_id,
    v_req.depot_id,
    COALESCE(v_req.designation, v_role.name),
    COALESCE(v_req.created_by, v_uid),
    v_reports_to,
    v_uid,
    now(),
    now(),
    v_req.id,
    'active'
  )
  ON CONFLICT (id) DO UPDATE
  SET
    full_name = EXCLUDED.full_name,
    employee_code = EXCLUDED.employee_code,
    phone = EXCLUDED.phone,
    role_id = EXCLUDED.role_id,
    division_id = EXCLUDED.division_id,
    depot_id = EXCLUDED.depot_id,
    designation = EXCLUDED.designation,
    reports_to = EXCLUDED.reports_to,
    approved_by = EXCLUDED.approved_by,
    approved_at = EXCLUDED.approved_at,
    activated_at = EXCLUDED.activated_at,
    account_request_id = EXCLUDED.account_request_id,
    status = 'active';

  UPDATE public.employee_account_requests
  SET
    approval_status = 'activated',
    activated_at = now()
  WHERE id = v_req.id;

  PERFORM public.write_audit_log(
    v_uid,
    v_req.division_id,
    v_req.depot_id,
    'employee_activated',
    'profile',
    v_auth_user_id,
    jsonb_build_object(
      'employee_code', v_req.employee_code,
      'requested_role', v_role.code,
      'account_request_id', v_req.id,
      'mode', 'database_rpc_fallback'
    )
  );

  RETURN jsonb_build_object(
    'status', 'activated',
    'employeeCode', v_req.employee_code,
    'email', v_req.email,
    'message', format(
      'Approved and activated %s (%s)! They can now sign in at /staff/login using %s and their password.',
      v_req.employee_name,
      v_req.employee_code,
      v_req.email
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_employee_account_request_db(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_employee_account_request_db(uuid, text)
  TO authenticated;

NOTIFY pgrst, 'reload schema';
