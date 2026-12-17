-- =============================================================================
-- WHERE IS MY LAL PARI — SECURE PUBLIC REGISTRATION DIRECTORY & SUBMISSION RPCs
-- Migration: 20261204000400_public_registration_rpcs.sql
--
-- Non-destructive & RLS-preserving:
--   - Keeps RLS strictly enabled on ALL tables (roles, divisions, depots,
--     profiles, employee_account_requests, staff_governance_notifications,
--     audit_logs). Zero direct `anon` table SELECT/INSERT/UPDATE/DELETE grants.
--   - Provides four minimal SECURITY DEFINER RPCs callable by `anon` and
--     `authenticated` as a verified server-side fallback if the
--     `staff-self-register` Edge Function has not been deployed yet:
--       1. public.get_public_registration_directory()
--       2. public.preview_public_registration_hierarchy(...)
--       3. public.submit_public_staff_registration(...)
--       4. public.check_public_registration_status(...)
--   - Enforces the exact same security invariants:
--       * Corporation Admin (`corporation`) strictly excluded & forbidden.
--       * Active organizational records only (`status = 'active'`).
--       * Zero PII or officer UUIDs returned in directory or hierarchy preview.
--       * Duplicate Employee ID / Email blocked.
--       * Every new registration starts in `pending_approval` status.
--       * Missing active approver escalates to Corporation Admin (never auto-approves).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Public Registration Directory (Non-Admin Roles, Active Divisions/Depots)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_registration_directory()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_roles jsonb;
  v_divisions jsonb;
  v_depots jsonb;
BEGIN
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'code', r.code,
        'name', r.name,
        'scope_level', r.scope_level,
        'description', r.description
      )
      ORDER BY r.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_roles
  FROM public.roles r
  WHERE r.code <> 'corporation';

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', d.id,
        'code', d.code,
        'name', d.name,
        'region', d.region
      )
      ORDER BY d.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_divisions
  FROM public.divisions d
  WHERE d.status = 'active';

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', dep.id,
        'division_id', dep.division_id,
        'code', dep.code,
        'name', dep.name,
        'city', dep.city
      )
      ORDER BY dep.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_depots
  FROM public.depots dep
  JOIN public.divisions d ON d.id = dep.division_id
  WHERE dep.status = 'active'
    AND d.status = 'active';

  RETURN jsonb_build_object(
    'roles', v_roles,
    'divisions', v_divisions,
    'depots', v_depots,
    'departments', jsonb_build_array(
      'Operations & Scheduling',
      'Traffic Control & Dispatch',
      'Running Crew (Driver / Conductor)',
      'Depot Administration',
      'Division Administration',
      'Mechanical & Workshop',
      'Safety, Security & Vigilance',
      'Accounts & Audit'
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_registration_directory() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_registration_directory() TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Read-Only Reporting Officer & Approval Hierarchy Preview (Zero PII)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.preview_public_registration_hierarchy(
  p_role_code text,
  p_division_id uuid DEFAULT NULL,
  p_depot_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code text := lower(trim(COALESCE(p_role_code, '')));
  v_role public.roles%ROWTYPE;
  v_route record;
BEGIN
  IF v_code = '' OR v_code = 'corporation' OR position('admin' IN v_code) > 0 THEN
    RAISE EXCEPTION 'Corporation Administrator is not available in public registration.';
  END IF;

  SELECT * INTO v_role
  FROM public.roles
  WHERE code = v_code;

  IF v_role.id IS NULL OR v_role.code = 'corporation' THEN
    RAISE EXCEPTION 'Invalid staff designation selected.';
  END IF;

  SELECT * INTO v_route
  FROM public.resolve_self_registration_routing(v_role.id, p_division_id, p_depot_id);

  RETURN jsonb_build_object(
    'reportingOfficerTitle',
      COALESCE(v_route.reporting_officer_title, 'Authorized Superior Officer (Assigned Automatically by Hierarchy)'),
    'expectedApproverRoleName',
      COALESCE(v_route.expected_approver_role_name, 'Authorized Superior Officer'),
    'hasActiveApprover',
      (v_route.assigned_approver_id IS NOT NULL)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.preview_public_registration_hierarchy(text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.preview_public_registration_hierarchy(text, uuid, uuid) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Public Staff Self-Registration Submission (Always `pending_approval`)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_public_staff_registration(
  p_full_name text,
  p_employee_code text,
  p_email text,
  p_mobile_number text,
  p_role_code text,
  p_designation_title text,
  p_division_id uuid,
  p_depot_id uuid,
  p_department text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name text := trim(COALESCE(p_full_name, ''));
  v_emp_code text := upper(trim(COALESCE(p_employee_code, '')));
  v_email text := lower(trim(COALESCE(p_email, '')));
  v_cleaned_mobile text;
  v_mobile text;
  v_role_code text := lower(trim(COALESCE(p_role_code, '')));
  v_designation text := trim(COALESCE(p_designation_title, ''));
  v_department text := trim(COALESCE(p_department, ''));
  v_role public.roles%ROWTYPE;
  v_div public.divisions%ROWTYPE;
  v_dep public.depots%ROWTYPE;
  v_effective_depot_id uuid := NULL;
  v_depot_name text := NULL;
  v_existing_status text;
  v_route record;
  v_no_approver boolean;
  v_req_id uuid;
  v_created_at timestamptz;
  v_office_label text;
BEGIN
  IF char_length(v_full_name) < 2 OR char_length(v_full_name) > 120 THEN
    RAISE EXCEPTION 'Full Name must be between 2 and 120 characters.';
  END IF;

  IF v_emp_code !~ '^[A-Z0-9][A-Z0-9_-]{2,39}$' THEN
    RAISE EXCEPTION 'Enter a valid MSRTC Employee ID (3–40 characters: letters, numbers, hyphens, or underscores).';
  END IF;

  IF v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' THEN
    RAISE EXCEPTION 'Enter a valid email address.';
  END IF;

  v_cleaned_mobile := regexp_replace(trim(COALESCE(p_mobile_number, '')), '[\s()-]', '', 'g');
  v_cleaned_mobile := regexp_replace(v_cleaned_mobile, '^(\+91|91|0)', '');
  IF v_cleaned_mobile !~ '^[6-9][0-9]{9}$' THEN
    RAISE EXCEPTION 'Enter a valid 10-digit Indian mobile number (e.g. 98XXXXXXXX or +91 98XXXXXXXX).';
  END IF;
  v_mobile := '+91' || v_cleaned_mobile;

  IF char_length(v_department) < 2 OR char_length(v_department) > 100 THEN
    RAISE EXCEPTION 'Please select a valid MSRTC Department.';
  END IF;

  -- Strictly block Corporation Admin self-registration
  IF v_role_code = '' OR v_role_code = 'corporation' OR position('admin' IN v_role_code) > 0 THEN
    RAISE EXCEPTION 'Corporation Administrator accounts cannot be requested through public registration.';
  END IF;

  SELECT * INTO v_role
  FROM public.roles
  WHERE code = v_role_code;

  IF v_role.id IS NULL OR v_role.code = 'corporation' THEN
    RAISE EXCEPTION 'Selected employee designation is not permitted for self-registration.';
  END IF;

  IF p_division_id IS NULL THEN
    RAISE EXCEPTION 'Please select your active MSRTC Division.';
  END IF;

  SELECT * INTO v_div
  FROM public.divisions
  WHERE id = p_division_id
    AND status = 'active';

  IF v_div.id IS NULL THEN
    RAISE EXCEPTION 'Selected Division does not exist or is inactive.';
  END IF;

  IF v_role.scope_level IN ('depot', 'crew') THEN
    IF p_depot_id IS NULL THEN
      RAISE EXCEPTION 'Depot selection is required for % registration.', v_role.name;
    END IF;

    SELECT * INTO v_dep
    FROM public.depots
    WHERE id = p_depot_id
      AND status = 'active';

    IF v_dep.id IS NULL THEN
      RAISE EXCEPTION 'Selected Depot does not exist or is inactive.';
    END IF;

    IF v_dep.division_id <> v_div.id THEN
      RAISE EXCEPTION 'Selected Depot does not belong to the chosen Division.';
    END IF;

    v_effective_depot_id := v_dep.id;
    v_depot_name := v_dep.name;
  END IF;

  -- Prevent duplicate Employee ID or Email across profiles and active/pending requests
  IF EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE upper(trim(p.employee_code)) = v_emp_code
  ) THEN
    RAISE EXCEPTION 'An MSRTC staff account already exists for Employee ID %.', v_emp_code;
  END IF;

  SELECT ear.approval_status INTO v_existing_status
  FROM public.employee_account_requests ear
  WHERE upper(trim(ear.employee_code)) = v_emp_code
    AND ear.approval_status IN ('pending_approval', 'approved', 'invited', 'activated')
  LIMIT 1;

  IF v_existing_status IS NOT NULL THEN
    RAISE EXCEPTION 'A registration request for Employee ID % already exists (%). Use Check Registration Status to track it.', v_emp_code, v_existing_status;
  END IF;

  SELECT ear.approval_status INTO v_existing_status
  FROM public.employee_account_requests ear
  WHERE lower(trim(ear.email)) = v_email
    AND ear.approval_status IN ('pending_approval', 'approved', 'invited', 'activated')
  LIMIT 1;

  IF v_existing_status IS NOT NULL THEN
    RAISE EXCEPTION 'A registration request for % already exists (%). Use Check Registration Status to track it.', v_email, v_existing_status;
  END IF;

  -- Automatic backend hierarchical routing
  SELECT * INTO v_route
  FROM public.resolve_self_registration_routing(v_role.id, v_div.id, v_effective_depot_id);

  v_no_approver := (v_route.assigned_approver_id IS NULL);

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
    reports_to,
    reporting_officer_label,
    created_by,
    request_source,
    assigned_approver_id,
    no_approver_escalated,
    approval_status
  )
  VALUES (
    v_full_name,
    v_emp_code,
    v_email,
    v_mobile,
    COALESCE(NULLIF(v_designation, ''), v_role.name),
    v_department,
    v_role.id,
    v_div.id,
    v_effective_depot_id,
    v_route.reporting_officer_id,
    COALESCE(v_route.reporting_officer_title, 'Authorized Superior Officer (Pending Assignment)'),
    NULL,
    'self_registration',
    v_route.assigned_approver_id,
    v_no_approver,
    'pending_approval'
  )
  RETURNING id, created_at INTO v_req_id, v_created_at;

  IF v_no_approver THEN
    v_office_label := CASE
      WHEN v_depot_name IS NOT NULL THEN v_div.name || ' / ' || v_depot_name
      ELSE v_div.name
    END;

    INSERT INTO public.staff_governance_notifications (
      notification_type,
      target_role_scope,
      account_request_id,
      division_id,
      depot_id,
      title,
      message
    )
    VALUES (
      'no_approver_found',
      'corporation',
      v_req_id,
      v_div.id,
      v_effective_depot_id,
      format('No Active Approver for %s Registration (%s)', v_role.name, v_emp_code),
      format(
        '%s (%s) submitted a self-registration for %s in %s, but no active %s is currently assigned in that scope. The request remains Pending Approval until an authorized approver is configured and routed.',
        v_full_name,
        v_emp_code,
        v_role.name,
        v_office_label,
        COALESCE(v_route.expected_approver_role_name, 'Authorized Superior Officer')
      )
    );
  END IF;

  PERFORM public.write_audit_log(
    NULL,
    v_div.id,
    v_effective_depot_id,
    'self_registration_submitted',
    'account_request',
    v_req_id,
    jsonb_build_object(
      'employee_code', v_emp_code,
      'requested_role', v_role.code,
      'department', v_department,
      'assigned_approver_id', v_route.assigned_approver_id,
      'no_approver_escalated', v_no_approver
    )
  );

  IF v_no_approver THEN
    PERFORM public.write_audit_log(
      NULL,
      v_div.id,
      v_effective_depot_id,
      'registration_no_approver_escalated',
      'notification',
      v_req_id,
      jsonb_build_object(
        'employee_code', v_emp_code,
        'expected_approver_role', COALESCE(v_route.expected_approver_role_name, 'Authorized Superior Officer'),
        'notified_role', 'corporation'
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'requestId', v_req_id,
    'employeeCode', v_emp_code,
    'approvalStatus', 'pending_approval',
    'statusLabel', 'Pending Approval',
    'submittedAt', v_created_at,
    'roleName', v_role.name,
    'divisionName', v_div.name,
    'depotName', v_depot_name,
    'department', v_department,
    'reportingOfficerTitle', COALESCE(v_route.reporting_officer_title, 'Authorized Superior Officer (Pending Assignment)'),
    'routedApproverRole', COALESCE(v_route.expected_approver_role_name, 'Authorized Superior Officer'),
    'escalatedToCorporationAdmin', v_no_approver,
    'message', CASE
      WHEN v_no_approver THEN
        'Your registration request has been submitted and is Pending Approval. Corporation Administration has been notified because no local approver is currently active for your office.'
      ELSE
        format('Your registration request has been submitted and routed to your %s for approval.', COALESCE(v_route.expected_approver_role_name, 'Authorized Superior Officer'))
    END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_public_staff_registration(text, text, text, text, text, text, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_public_staff_registration(text, text, text, text, text, text, uuid, uuid, text) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Applicant Self-Service Status Check (Exact Employee ID + Email Match)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_public_registration_status(
  p_employee_code text,
  p_email text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_emp_code text := upper(trim(COALESCE(p_employee_code, '')));
  v_email text := lower(trim(COALESCE(p_email, '')));
  v_req public.employee_account_requests%ROWTYPE;
  v_role_name text;
  v_div_name text;
  v_dep_name text;
  v_status_label text;
BEGIN
  IF v_emp_code = '' OR v_email = '' THEN
    RAISE EXCEPTION 'Both MSRTC Employee ID and registered Email Address are required.';
  END IF;

  SELECT * INTO v_req
  FROM public.employee_account_requests ear
  WHERE upper(trim(ear.employee_code)) = v_emp_code
    AND lower(trim(ear.email)) = v_email
  ORDER BY ear.created_at DESC
  LIMIT 1;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'No matching registration request was found for that MSRTC Employee ID and Email Address.';
  END IF;

  SELECT name INTO v_role_name FROM public.roles WHERE id = v_req.requested_role_id;
  IF v_req.division_id IS NOT NULL THEN
    SELECT name INTO v_div_name FROM public.divisions WHERE id = v_req.division_id;
  END IF;
  IF v_req.depot_id IS NOT NULL THEN
    SELECT name INTO v_dep_name FROM public.depots WHERE id = v_req.depot_id;
  END IF;

  v_status_label := CASE v_req.approval_status
    WHEN 'pending_approval' THEN 'Pending Approval'
    WHEN 'approved' THEN 'Approved'
    WHEN 'rejected' THEN 'Rejected'
    WHEN 'invited' THEN 'Account Activation Pending'
    WHEN 'activated' THEN 'Active'
    WHEN 'cancelled' THEN 'Cancelled'
    ELSE v_req.approval_status
  END;

  RETURN jsonb_build_object(
    'requestId', v_req.id,
    'employeeName', v_req.employee_name,
    'employeeCode', v_req.employee_code,
    'designation', COALESCE(v_req.designation, v_role_name, 'MSRTC Staff'),
    'roleName', COALESCE(v_role_name, 'MSRTC Staff'),
    'divisionName', v_div_name,
    'depotName', v_dep_name,
    'department', v_req.department,
    'reportingOfficerTitle', COALESCE(v_req.reporting_officer_label, 'Assigned by Organizational Hierarchy'),
    'approvalStatus', v_req.approval_status,
    'statusLabel', v_status_label,
    'rejectionReason', CASE WHEN v_req.approval_status = 'rejected' THEN v_req.approval_reason ELSE NULL END,
    'escalatedToCorporationAdmin', COALESCE(v_req.no_approver_escalated, false),
    'submittedAt', v_req.created_at,
    'approvedAt', v_req.approved_at,
    'rejectedAt', v_req.rejected_at,
    'invitedAt', v_req.invited_at,
    'activatedAt', v_req.activated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_public_registration_status(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_public_registration_status(text, text) TO anon, authenticated;

-- Immediately refresh Supabase PostgREST schema cache so the new RPCs are callable right away
NOTIFY pgrst, 'reload schema';
