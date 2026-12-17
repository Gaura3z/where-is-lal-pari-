-- =============================================================================
-- WHERE IS MY LAL PARI — ARCHITECTURE UPDATE
-- Migration 007: Row Level Security & Server-Side RPCs for Hierarchical Onboarding
--
-- Security Invariants:
--   1. Never trusts browser-submitted creator_id, approver_id, role_id,
--      division_id, or depot_id without verifying against the authenticated
--      session (`auth.uid()`) and database permissions.
--   2. Direct `INSERT` into `public.profiles` from `authenticated` is revoked:
--      new employee profiles are created ONLY by server-side provisioning after
--      mandatory superior approval (or one-time corporation bootstrap).
--   3. Direct `INSERT`/`UPDATE`/`DELETE` on `public.employee_account_requests`
--      from `authenticated` is denied: all submissions, rejections, and
--      activations run through audited `SECURITY DEFINER` RPCs or Edge Functions.
--   4. Creator can NEVER approve or reject their own account request.
--   5. Pending, rejected, invited (unactivated), and suspended accounts are
--      blocked from `is_active_staff()` and all staff operational data.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Enable RLS & Revoke Anonymous Privileges on New Tables
-- -----------------------------------------------------------------------------
ALTER TABLE public.role_creation_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_approval_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_account_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON
  public.role_creation_permissions,
  public.role_approval_permissions,
  public.employee_account_requests
FROM anon;

-- -----------------------------------------------------------------------------
-- 2. Tighten `public.profiles` RLS (No direct client INSERT; no self-edit)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS profiles_insert_scoped ON public.profiles;

DROP POLICY IF EXISTS profiles_update_scoped ON public.profiles;
CREATE POLICY profiles_update_scoped
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (
    id <> auth.uid()
    AND public.can_manage_staff_profile(role_id, division_id, depot_id)
  )
  WITH CHECK (
    id <> auth.uid()
    AND public.can_manage_staff_profile(role_id, division_id, depot_id)
  );

-- -----------------------------------------------------------------------------
-- 3. RLS Policies: ROLE_CREATION_PERMISSIONS & ROLE_APPROVAL_PERMISSIONS
--    - Active staff may read permission matrices so UI shows only permitted roles.
--    - ONLY Corporation Administrators may insert, update, or delete rules.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS role_creation_permissions_select_active_staff ON public.role_creation_permissions;
CREATE POLICY role_creation_permissions_select_active_staff
  ON public.role_creation_permissions
  FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS role_creation_permissions_manage_corporation ON public.role_creation_permissions;
CREATE POLICY role_creation_permissions_manage_corporation
  ON public.role_creation_permissions
  FOR ALL
  TO authenticated
  USING (
    public.is_active_staff()
    AND public.get_my_role_code() = 'corporation'
  )
  WITH CHECK (
    public.is_active_staff()
    AND public.get_my_role_code() = 'corporation'
  );

DROP POLICY IF EXISTS role_approval_permissions_select_active_staff ON public.role_approval_permissions;
CREATE POLICY role_approval_permissions_select_active_staff
  ON public.role_approval_permissions
  FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS role_approval_permissions_manage_corporation ON public.role_approval_permissions;
CREATE POLICY role_approval_permissions_manage_corporation
  ON public.role_approval_permissions
  FOR ALL
  TO authenticated
  USING (
    public.is_active_staff()
    AND public.get_my_role_code() = 'corporation'
  )
  WITH CHECK (
    public.is_active_staff()
    AND public.get_my_role_code() = 'corporation'
  );

-- -----------------------------------------------------------------------------
-- 4. RLS Policies: EMPLOYEE_ACCOUNT_REQUESTS
--    - Scoped SELECT for creators, assigned approvers, and authorized supervisors.
--    - Zero direct INSERT/UPDATE/DELETE policies for `authenticated`
--      (mutations flow strictly through validated RPCs and Edge Functions).
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS employee_account_requests_select_scoped ON public.employee_account_requests;
CREATE POLICY employee_account_requests_select_scoped
  ON public.employee_account_requests
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_staff()
    AND (
      created_by = auth.uid()
      OR assigned_approver_id = auth.uid()
      OR public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND division_id = public.get_my_division_id()
      )
      OR (
        public.get_my_role_code() IN ('depot_operations', 'depot_manager', 'traffic_operations')
        AND depot_id = public.get_my_depot_id()
      )
    )
  );

-- -----------------------------------------------------------------------------
-- 5. Helper: Check whether a given profile is authorized to approve a request
--    Used both by RPCs and mirrored in the provisioning Edge Function.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_authorized_approver_for_target(
  p_approver_user_id uuid,
  p_creator_user_id uuid,
  p_target_role_id uuid,
  p_target_division_id uuid,
  p_target_depot_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p_approver_user_id IS NOT NULL
    AND p_creator_user_id IS NOT NULL
    AND p_approver_user_id <> p_creator_user_id
    AND EXISTS (
      SELECT 1
      FROM public.profiles ap
      JOIN public.roles ar ON ar.id = ap.role_id
      JOIN public.role_approval_permissions rap
        ON rap.approver_role_id = ap.role_id
       AND rap.target_role_id = p_target_role_id
       AND rap.allowed = true
      LEFT JOIN public.divisions ad ON ad.id = ap.division_id
      LEFT JOIN public.depots adep ON adep.id = ap.depot_id
      WHERE ap.id = p_approver_user_id
        AND ap.status = 'active'
        -- Approver's own org must be active
        AND (
          ar.scope_level = 'corporation'
          OR (ar.scope_level = 'division' AND ad.status = 'active')
          OR (ar.scope_level IN ('depot', 'crew') AND ad.status = 'active' AND adep.status = 'active')
        )
        -- Approver's scope must cover target scope
        AND (
          (rap.organizational_scope = 'corporation' AND ar.scope_level = 'corporation')
          OR (
            rap.organizational_scope = 'division'
            AND p_target_division_id IS NOT NULL
            AND ap.division_id = p_target_division_id
          )
          OR (
            rap.organizational_scope = 'depot'
            AND p_target_depot_id IS NOT NULL
            AND ap.depot_id = p_target_depot_id
            AND ap.division_id = p_target_division_id
          )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.is_authorized_approver_for_target(uuid, uuid, uuid, uuid, uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_authorized_approver_for_target(uuid, uuid, uuid, uuid, uuid)
  TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. Server-Side RPC: Submit Employee Account Request
--    - Derives creator strictly from auth.uid()
--    - Validates creator status, creation permission, org scope, reporting officer
--    - Resolves designated approver strictly from role_approval_permissions
--    - Inserts ONLY into employee_account_requests (NO auth user, NO profile!)
--    - Writes audit log
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_employee_account_request(
  p_employee_name text,
  p_employee_code text,
  p_email text,
  p_phone text,
  p_designation text,
  p_requested_role_id uuid,
  p_division_id uuid DEFAULT NULL,
  p_depot_id uuid DEFAULT NULL,
  p_reports_to uuid DEFAULT NULL,
  p_preferred_approver_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_creator_id uuid := auth.uid();
  v_creator public.profiles%ROWTYPE;
  v_creator_role public.roles%ROWTYPE;
  v_target_role public.roles%ROWTYPE;
  v_perm public.role_creation_permissions%ROWTYPE;
  v_eff_division_id uuid;
  v_eff_depot_id uuid;
  v_depot_division_id uuid;
  v_approver_id uuid;
  v_request_id uuid;
  v_clean_code text;
  v_clean_email text;
  v_clean_name text;
BEGIN
  IF v_creator_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Only active, authenticated MSRTC staff can submit employee account requests';
  END IF;

  v_clean_name := trim(COALESCE(p_employee_name, ''));
  v_clean_code := upper(trim(COALESCE(p_employee_code, '')));
  v_clean_email := lower(trim(COALESCE(p_email, '')));

  IF char_length(v_clean_name) < 2 THEN
    RAISE EXCEPTION 'Employee full name must be at least 2 characters';
  END IF;
  IF char_length(v_clean_code) < 2 OR char_length(v_clean_code) > 64 THEN
    RAISE EXCEPTION 'Employee ID must be between 2 and 64 characters';
  END IF;
  IF position('@' IN v_clean_email) <= 1 OR position('.' IN split_part(v_clean_email, '@', 2)) <= 1 THEN
    RAISE EXCEPTION 'Enter a valid official email address';
  END IF;

  -- Load trusted creator profile and role
  SELECT * INTO v_creator FROM public.profiles WHERE id = v_creator_id;
  SELECT * INTO v_creator_role FROM public.roles WHERE id = v_creator.role_id;
  SELECT * INTO v_target_role FROM public.roles WHERE id = p_requested_role_id;

  IF v_target_role.id IS NULL THEN
    RAISE EXCEPTION 'Requested staff role does not exist';
  END IF;

  -- Verify configurable creation permission
  SELECT *
    INTO v_perm
  FROM public.role_creation_permissions rcp
  WHERE rcp.creator_role_id = v_creator.role_id
    AND rcp.target_role_id = v_target_role.id
    AND rcp.allowed = true;

  IF v_perm.id IS NULL THEN
    RAISE EXCEPTION 'Your role (%) is not authorized to request accounts for role (%)',
      v_creator_role.name, v_target_role.name;
  END IF;

  -- Enforce organizational scope strictly from trusted creator profile
  IF v_target_role.scope_level = 'corporation' THEN
    IF v_perm.organizational_scope <> 'corporation' OR v_creator_role.scope_level <> 'corporation' THEN
      RAISE EXCEPTION 'Only corporation-scoped officers may request corporation accounts';
    END IF;
    v_eff_division_id := NULL;
    v_eff_depot_id := NULL;

  ELSIF v_target_role.scope_level = 'division' THEN
    v_eff_depot_id := NULL;
    IF v_perm.organizational_scope = 'corporation' THEN
      v_eff_division_id := p_division_id;
    ELSIF v_perm.organizational_scope = 'division' THEN
      v_eff_division_id := v_creator.division_id;
      IF p_division_id IS NOT NULL AND p_division_id <> v_creator.division_id THEN
        RAISE EXCEPTION 'Cross-division account creation is forbidden';
      END IF;
    ELSE
      RAISE EXCEPTION 'Depot-scoped officers cannot create division-level accounts';
    END IF;

    IF v_eff_division_id IS NULL THEN
      RAISE EXCEPTION 'A valid active division is required for role (%)', v_target_role.name;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.divisions d WHERE d.id = v_eff_division_id AND d.status = 'active'
    ) THEN
      RAISE EXCEPTION 'Selected division does not exist or is inactive';
    END IF;

  ELSE
    -- Depot or Crew target role requires active depot & matching active division
    IF v_perm.organizational_scope = 'depot' THEN
      v_eff_depot_id := v_creator.depot_id;
      v_eff_division_id := v_creator.division_id;
      IF p_depot_id IS NOT NULL AND p_depot_id <> v_creator.depot_id THEN
        RAISE EXCEPTION 'Cross-depot account creation is forbidden';
      END IF;
      IF p_division_id IS NOT NULL AND p_division_id <> v_creator.division_id THEN
        RAISE EXCEPTION 'Cross-division account creation is forbidden';
      END IF;
    ELSIF v_perm.organizational_scope = 'division' THEN
      v_eff_division_id := v_creator.division_id;
      v_eff_depot_id := p_depot_id;
      IF p_division_id IS NOT NULL AND p_division_id <> v_creator.division_id THEN
        RAISE EXCEPTION 'Cross-division account creation is forbidden';
      END IF;
    ELSE
      v_eff_depot_id := p_depot_id;
      v_eff_division_id := p_division_id;
    END IF;

    IF v_eff_depot_id IS NULL THEN
      RAISE EXCEPTION 'A valid active depot is required for role (%)', v_target_role.name;
    END IF;

    SELECT d.division_id
      INTO v_depot_division_id
    FROM public.depots d
    JOIN public.divisions dv ON dv.id = d.division_id
    WHERE d.id = v_eff_depot_id
      AND d.status = 'active'
      AND dv.status = 'active';

    IF v_depot_division_id IS NULL THEN
      RAISE EXCEPTION 'Selected depot does not exist or its depot/division is inactive';
    END IF;

    IF v_eff_division_id IS NULL THEN
      v_eff_division_id := v_depot_division_id;
    ELSIF v_eff_division_id <> v_depot_division_id THEN
      RAISE EXCEPTION 'Selected depot does not belong to the authorized division';
    END IF;
  END IF;

  -- Validate reporting officer rule (no self-reporting unless explicitly allowed by policy)
  IF p_reports_to IS NOT NULL THEN
    IF p_reports_to = v_creator_id AND NOT v_perm.allow_self_reporting_officer THEN
      RAISE EXCEPTION 'You cannot assign yourself as the employee reporting officer under current policy';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.profiles rp
      WHERE rp.id = p_reports_to
        AND rp.status = 'active'
        AND (
          rp.division_id IS NULL
          OR rp.division_id = v_eff_division_id
        )
        AND (
          rp.depot_id IS NULL
          OR rp.depot_id = v_eff_depot_id
        )
    ) THEN
      RAISE EXCEPTION 'Selected immediate reporting officer must be an active staff member within the organizational hierarchy';
    END IF;
  END IF;

  -- Prevent duplicate employee codes and emails across profiles, auth.users, and open requests
  IF EXISTS (
    SELECT 1 FROM public.profiles p WHERE upper(trim(p.employee_code)) = v_clean_code
  ) THEN
    RAISE EXCEPTION 'Employee ID % is already registered to an existing staff account', v_clean_code;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.employee_account_requests ear
    WHERE upper(trim(ear.employee_code)) = v_clean_code
      AND ear.approval_status IN ('pending_approval', 'approved', 'invited', 'activated')
  ) THEN
    RAISE EXCEPTION 'An active or pending account request already exists for Employee ID %', v_clean_code;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.employee_account_requests ear
    WHERE lower(trim(ear.email)) = v_clean_email
      AND ear.approval_status IN ('pending_approval', 'approved', 'invited', 'activated')
  ) THEN
    RAISE EXCEPTION 'An active or pending account request already exists for email %', v_clean_email;
  END IF;

  IF EXISTS (
    SELECT 1 FROM auth.users u WHERE lower(trim(COALESCE(u.email, ''))) = v_clean_email
  ) THEN
    RAISE EXCEPTION 'Email address % is already associated with an existing authenticated user', v_clean_email;
  END IF;

  -- Determine designated approver strictly via trusted role_approval_permissions
  IF p_preferred_approver_id IS NOT NULL THEN
    IF NOT public.is_authorized_approver_for_target(
      p_preferred_approver_id,
      v_creator_id,
      v_target_role.id,
      v_eff_division_id,
      v_eff_depot_id
    ) THEN
      RAISE EXCEPTION 'Selected approver is not authorized to approve this role within this organizational scope';
    END IF;
    v_approver_id := p_preferred_approver_id;
  ELSE
    SELECT ap.id
      INTO v_approver_id
    FROM public.profiles ap
    JOIN public.roles ar ON ar.id = ap.role_id
    JOIN public.role_approval_permissions rap
      ON rap.approver_role_id = ap.role_id
     AND rap.target_role_id = v_target_role.id
     AND rap.allowed = true
    LEFT JOIN public.divisions ad ON ad.id = ap.division_id
    LEFT JOIN public.depots adep ON adep.id = ap.depot_id
    WHERE ap.id <> v_creator_id
      AND ap.status = 'active'
      AND (
        ar.scope_level = 'corporation'
        OR (ar.scope_level = 'division' AND ad.status = 'active')
        OR (ar.scope_level IN ('depot', 'crew') AND ad.status = 'active' AND adep.status = 'active')
      )
      AND (
        (rap.organizational_scope = 'corporation' AND ar.scope_level = 'corporation')
        OR (
          rap.organizational_scope = 'division'
          AND v_eff_division_id IS NOT NULL
          AND ap.division_id = v_eff_division_id
        )
        OR (
          rap.organizational_scope = 'depot'
          AND v_eff_depot_id IS NOT NULL
          AND ap.depot_id = v_eff_depot_id
          AND ap.division_id = v_eff_division_id
        )
      )
    ORDER BY rap.priority ASC, ap.created_at ASC
    LIMIT 1;
  END IF;

  IF v_approver_id IS NULL THEN
    RAISE EXCEPTION 'No active superior officer is currently available to approve a % request in this scope. Provision an authorized approver or ask Corporation Administration to review approval permissions.', v_target_role.name;
  END IF;

  INSERT INTO public.employee_account_requests (
    employee_name,
    employee_code,
    email,
    phone,
    designation,
    requested_role_id,
    division_id,
    depot_id,
    reports_to,
    created_by,
    assigned_approver_id,
    approval_status
  )
  VALUES (
    v_clean_name,
    v_clean_code,
    v_clean_email,
    NULLIF(trim(COALESCE(p_phone, '')), ''),
    NULLIF(trim(COALESCE(p_designation, '')), ''),
    v_target_role.id,
    v_eff_division_id,
    v_eff_depot_id,
    p_reports_to,
    v_creator_id,
    v_approver_id,
    'pending_approval'
  )
  RETURNING id INTO v_request_id;

  PERFORM public.write_audit_log(
    v_creator_id,
    v_eff_division_id,
    v_eff_depot_id,
    'account_request_created',
    'account_request',
    v_request_id,
    jsonb_build_object(
      'employee_code', v_clean_code,
      'requested_role', v_target_role.code,
      'assigned_approver_id', v_approver_id,
      'requires_additional_approval', v_perm.requires_additional_approval
    )
  );

  RETURN v_request_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_employee_account_request(text, text, text, text, text, uuid, uuid, uuid, uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_employee_account_request(text, text, text, text, text, uuid, uuid, uuid, uuid, uuid)
  TO authenticated;

-- -----------------------------------------------------------------------------
-- 7. Server-Side RPC: Reject Employee Account Request
--    - Enforces designated approver identity, active status, role permission,
--      organizational scope, non-self rejection, and required reason.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reject_employee_account_request(
  p_request_id uuid,
  p_rejection_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_approver_id uuid := auth.uid();
  v_req public.employee_account_requests%ROWTYPE;
  v_reason text := trim(COALESCE(p_rejection_reason, ''));
BEGIN
  IF v_approver_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Only active, authenticated approvers may reject account requests';
  END IF;

  IF char_length(v_reason) < 5 THEN
    RAISE EXCEPTION 'A clear rejection reason (at least 5 characters) is required';
  END IF;

  SELECT *
    INTO v_req
  FROM public.employee_account_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Account request not found';
  END IF;

  IF v_req.approval_status <> 'pending_approval' THEN
    RAISE EXCEPTION 'Only pending_approval requests can be rejected (current status: %)', v_req.approval_status;
  END IF;

  IF v_req.created_by = v_approver_id THEN
    RAISE EXCEPTION 'Creators cannot reject or approve their own account requests';
  END IF;

  IF v_req.assigned_approver_id <> v_approver_id THEN
    RAISE EXCEPTION 'Only the designated assigned approver can act on this account request';
  END IF;

  IF NOT public.is_authorized_approver_for_target(
    v_approver_id,
    v_req.created_by,
    v_req.requested_role_id,
    v_req.division_id,
    v_req.depot_id
  ) THEN
    RAISE EXCEPTION 'You are not authorized to decide requests for this role or organizational scope';
  END IF;

  UPDATE public.employee_account_requests
  SET
    approval_status = 'rejected',
    approval_reason = v_reason,
    rejected_by = v_approver_id,
    rejected_at = now()
  WHERE id = v_req.id;

  PERFORM public.write_audit_log(
    v_approver_id,
    v_req.division_id,
    v_req.depot_id,
    'account_request_rejected',
    'account_request',
    v_req.id,
    jsonb_build_object(
      'employee_code', v_req.employee_code,
      'reason', v_reason
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reject_employee_account_request(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_employee_account_request(uuid, text)
  TO authenticated;

-- -----------------------------------------------------------------------------
-- 8. Server-Side RPC: Activate Invited Staff Account After Password Setup
--    - Runs ONLY for the authenticated invited user (`auth.uid()`)
--    - Requires profile.status = 'invited' AND linked approved/invited request
--    - Atomically transitions profile -> 'active' and request -> 'activated'
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.activate_invited_staff_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication session is required to activate your staff account';
  END IF;

  SELECT *
    INTO v_profile
  FROM public.profiles
  WHERE id = v_uid
  FOR UPDATE;

  IF v_profile.id IS NULL THEN
    RAISE EXCEPTION 'No provisioned staff profile exists for this account';
  END IF;

  IF v_profile.status = 'active' THEN
    RETURN;
  END IF;

  IF v_profile.status <> 'invited' THEN
    RAISE EXCEPTION 'This staff account cannot be activated (current status: %)', v_profile.status;
  END IF;

  IF v_profile.account_request_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.employee_account_requests ear
      WHERE ear.id = v_profile.account_request_id
        AND ear.approval_status = 'invited'
        AND ear.provisioned_user_id = v_uid
    ) THEN
      RAISE EXCEPTION 'Linked employee approval record is not in invited state';
    END IF;
  END IF;

  -- Perform privileged transition bypassing client self-edit restriction inside SECURITY DEFINER
  PERFORM set_config('app.internal_activation', 'on', true);

  UPDATE public.profiles
  SET
    status = 'active',
    activated_at = now()
  WHERE id = v_uid;

  IF v_profile.account_request_id IS NOT NULL THEN
    UPDATE public.employee_account_requests
    SET
      approval_status = 'activated',
      activated_at = now()
    WHERE id = v_profile.account_request_id;
  END IF;

  PERFORM public.write_audit_log(
    v_uid,
    v_profile.division_id,
    v_profile.depot_id,
    'employee_activated',
    'profile',
    v_uid,
    jsonb_build_object(
      'employee_code', v_profile.employee_code,
      'account_request_id', v_profile.account_request_id
    )
  );
END;
$$;

-- Update self-protection trigger to recognize the internal activation flag safely
CREATE OR REPLACE FUNCTION public.enforce_profile_self_protection()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_internal_activation text := current_setting('app.internal_activation', true);
BEGIN
  -- Allow the SECURITY DEFINER activation RPC to transition invited -> active
  IF v_internal_activation = 'on'
     AND OLD.status = 'invited'
     AND NEW.status = 'active'
     AND NEW.role_id = OLD.role_id
     AND NEW.division_id IS NOT DISTINCT FROM OLD.division_id
     AND NEW.depot_id IS NOT DISTINCT FROM OLD.depot_id
     AND NEW.reports_to IS NOT DISTINCT FROM OLD.reports_to
     AND NEW.approved_by IS NOT DISTINCT FROM OLD.approved_by
     AND NEW.created_by IS NOT DISTINCT FROM OLD.created_by
     AND NEW.employee_code = OLD.employee_code
  THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL AND OLD.id = auth.uid() THEN
    IF NEW.role_id IS DISTINCT FROM OLD.role_id
      OR NEW.division_id IS DISTINCT FROM OLD.division_id
      OR NEW.depot_id IS DISTINCT FROM OLD.depot_id
      OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.reports_to IS DISTINCT FROM OLD.reports_to
      OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
      OR NEW.created_by IS DISTINCT FROM OLD.created_by
      OR NEW.employee_code IS DISTINCT FROM OLD.employee_code
    THEN
      RAISE EXCEPTION 'Employees are prohibited from modifying their own role, division, depot, reporting officer, or account status';
    END IF;
  END IF;

  IF auth.uid() IS NOT NULL
     AND OLD.status = 'invited'
     AND NEW.status = 'active'
  THEN
    RAISE EXCEPTION 'Invited accounts can only be activated when the employee completes password setup';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.activate_invited_staff_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_invited_staff_account() TO authenticated;

-- -----------------------------------------------------------------------------
-- 9. Safe RPC: List Eligible Approvers for a Creator's Target Selection
--    Returns only active superior officer display metadata (never emails/secrets)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_eligible_approvers_for_request(
  p_target_role_id uuid,
  p_division_id uuid DEFAULT NULL,
  p_depot_id uuid DEFAULT NULL
)
RETURNS TABLE (
  approver_id uuid,
  full_name text,
  employee_code text,
  role_code text,
  role_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    ap.id AS approver_id,
    ap.full_name,
    ap.employee_code,
    ar.code AS role_code,
    ar.name AS role_name
  FROM public.profiles ap
  JOIN public.roles ar ON ar.id = ap.role_id
  JOIN public.role_approval_permissions rap
    ON rap.approver_role_id = ap.role_id
   AND rap.target_role_id = p_target_role_id
   AND rap.allowed = true
  WHERE public.is_active_staff()
    AND public.is_authorized_approver_for_target(
      ap.id,
      auth.uid(),
      p_target_role_id,
      p_division_id,
      p_depot_id
    )
  ORDER BY rap.priority ASC, ap.full_name ASC;
$$;

REVOKE ALL ON FUNCTION public.get_eligible_approvers_for_request(uuid, uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_eligible_approvers_for_request(uuid, uuid, uuid)
  TO authenticated;
