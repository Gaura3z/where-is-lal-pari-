-- =============================================================================
-- WHERE IS MY LAL PARI — INCREMENTAL MIGRATION
-- Staff Self-Registration with Automatic Hierarchical Approval Routing
--
-- Non-Destructive Guarantees:
--   - Preserves all existing tables, rows, users, profiles, roles, and policies.
--   - Extends `public.employee_account_requests` for both officer-initiated
--     and employee self-registration workflows.
--   - Never allows `corporation` (Corporation Admin) via public self-registration.
--   - Never auto-approves requests when no authorized approver exists; instead
--     marks `no_approver_escalated = true` and inserts a Corporation Admin alert.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Safely extend `public.employee_account_requests`
-- -----------------------------------------------------------------------------
ALTER TABLE public.employee_account_requests
  ADD COLUMN IF NOT EXISTS department text,
  ADD COLUMN IF NOT EXISTS request_source text NOT NULL DEFAULT 'officer_initiated',
  ADD COLUMN IF NOT EXISTS no_approver_escalated boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reporting_officer_label text;

-- Allow NULL `created_by` ONLY for self-registration requests and NULL
-- `assigned_approver_id` ONLY when escalated due to no active approver.
ALTER TABLE public.employee_account_requests
  ALTER COLUMN created_by DROP NOT NULL,
  ALTER COLUMN assigned_approver_id DROP NOT NULL;

ALTER TABLE public.employee_account_requests
  DROP CONSTRAINT IF EXISTS chk_account_req_source,
  DROP CONSTRAINT IF EXISTS chk_account_req_source_creator,
  DROP CONSTRAINT IF EXISTS chk_account_req_approver_or_escalated,
  DROP CONSTRAINT IF EXISTS chk_account_req_no_self_assigned_approver,
  DROP CONSTRAINT IF EXISTS chk_account_req_no_self_approval,
  DROP CONSTRAINT IF EXISTS chk_account_req_no_self_rejection;

ALTER TABLE public.employee_account_requests
  ADD CONSTRAINT chk_account_req_source
    CHECK (request_source IN ('officer_initiated', 'self_registration')),
  ADD CONSTRAINT chk_account_req_source_creator
    CHECK (
      (request_source = 'officer_initiated' AND created_by IS NOT NULL)
      OR (request_source = 'self_registration' AND created_by IS NULL)
    ),
  ADD CONSTRAINT chk_account_req_approver_or_escalated
    CHECK (
      assigned_approver_id IS NOT NULL
      OR (
        no_approver_escalated = true
        AND approval_status IN ('pending_approval', 'rejected', 'cancelled')
      )
    ),
  ADD CONSTRAINT chk_account_req_no_self_assigned_approver
    CHECK (
      created_by IS NULL
      OR assigned_approver_id IS NULL
      OR assigned_approver_id <> created_by
    ),
  ADD CONSTRAINT chk_account_req_no_self_approval
    CHECK (
      created_by IS NULL
      OR approved_by IS NULL
      OR approved_by <> created_by
    ),
  ADD CONSTRAINT chk_account_req_no_self_rejection
    CHECK (
      created_by IS NULL
      OR rejected_by IS NULL
      OR rejected_by <> created_by
    );

CREATE INDEX IF NOT EXISTS idx_account_requests_source
  ON public.employee_account_requests (request_source, approval_status);

CREATE INDEX IF NOT EXISTS idx_account_requests_escalated
  ON public.employee_account_requests (no_approver_escalated)
  WHERE no_approver_escalated = true AND approval_status = 'pending_approval';

-- -----------------------------------------------------------------------------
-- 2. Corporation Admin Governance Notifications (`public.staff_governance_notifications`)
--    Receives real notifications when a self-registration has no active approver.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_governance_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_type text NOT NULL
    CHECK (notification_type IN ('no_approver_found', 'registration_escalated')),
  target_role_scope text NOT NULL DEFAULT 'corporation'
    CHECK (target_role_scope = 'corporation'),
  account_request_id uuid
    REFERENCES public.employee_account_requests(id) ON DELETE CASCADE,
  division_id uuid
    REFERENCES public.divisions(id) ON DELETE SET NULL,
  depot_id uuid
    REFERENCES public.depots(id) ON DELETE SET NULL,
  title text NOT NULL,
  message text NOT NULL,
  is_resolved boolean NOT NULL DEFAULT false,
  resolved_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_governance_notifications_unresolved
  ON public.staff_governance_notifications (is_resolved, created_at DESC);

ALTER TABLE public.staff_governance_notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.staff_governance_notifications FROM anon;

DROP POLICY IF EXISTS governance_notifications_select_corp ON public.staff_governance_notifications;
CREATE POLICY governance_notifications_select_corp
  ON public.staff_governance_notifications
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_staff()
    AND public.get_my_role_code() = 'corporation'
  );

DROP POLICY IF EXISTS governance_notifications_update_corp ON public.staff_governance_notifications;
CREATE POLICY governance_notifications_update_corp
  ON public.staff_governance_notifications
  FOR UPDATE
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
-- 3. Safely extend `public.audit_logs` CHECK constraints for self-registration
-- -----------------------------------------------------------------------------
ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS chk_audit_logs_action_v2,
  DROP CONSTRAINT IF EXISTS chk_audit_logs_entity_type_v2;

ALTER TABLE public.audit_logs
  ADD CONSTRAINT chk_audit_logs_action_v2
    CHECK (
      action IN (
        'login',
        'logout',
        'employee_created',
        'employee_updated',
        'employee_deactivated',
        'employee_activated',
        'employee_suspended',
        'employee_reactivated',
        'account_request_created',
        'account_request_approved',
        'account_request_rejected',
        'self_registration_submitted',
        'registration_no_approver_escalated',
        'approver_reassigned',
        'invitation_sent',
        'permission_updated',
        'bus_created',
        'bus_updated',
        'trip_created',
        'trip_updated',
        'status_changed'
      )
    ),
  ADD CONSTRAINT chk_audit_logs_entity_type_v2
    CHECK (
      entity_type IN (
        'auth',
        'profile',
        'account_request',
        'role_permission',
        'notification',
        'division',
        'depot',
        'bus',
        'bus_stand',
        'route',
        'route_stop',
        'trip'
      )
    );

-- -----------------------------------------------------------------------------
-- 4. Update Integrity Trigger on `public.employee_account_requests`
--    Hard-blocks `corporation` role on any `self_registration` row at DB level!
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_account_request_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_role_code text;
  v_role_scope text;
  v_depot_division_id uuid;
BEGIN
  NEW.employee_name := trim(NEW.employee_name);
  NEW.employee_code := upper(trim(NEW.employee_code));
  NEW.email := lower(trim(NEW.email));
  IF NEW.phone IS NOT NULL THEN
    NEW.phone := NULLIF(trim(NEW.phone), '');
  END IF;
  IF NEW.designation IS NOT NULL THEN
    NEW.designation := NULLIF(trim(NEW.designation), '');
  END IF;
  IF NEW.department IS NOT NULL THEN
    NEW.department := NULLIF(trim(NEW.department), '');
  END IF;

  SELECT r.code, r.scope_level
    INTO v_role_code, v_role_scope
  FROM public.roles r
  WHERE r.id = NEW.requested_role_id;

  IF v_role_code IS NULL THEN
    RAISE EXCEPTION 'Invalid requested_role_id';
  END IF;

  -- CRITICAL: Never allow Corporation Admin via public self-registration
  IF NEW.request_source = 'self_registration' AND v_role_code = 'corporation' THEN
    RAISE EXCEPTION 'Corporation Administrator accounts cannot be requested via public self-registration';
  END IF;

  -- Validate organizational scope alignment with requested role
  IF v_role_scope = 'corporation' THEN
    NEW.division_id := NULL;
    NEW.depot_id := NULL;
  ELSIF v_role_scope = 'division' THEN
    IF NEW.division_id IS NULL THEN
      RAISE EXCEPTION 'Division role requires a division_id';
    END IF;
    NEW.depot_id := NULL;
  ELSE
    -- Depot / Crew roles require depot_id and matching division_id
    IF NEW.depot_id IS NULL THEN
      RAISE EXCEPTION 'Role (%) requires a depot_id', v_role_code;
    END IF;
    SELECT d.division_id
      INTO v_depot_division_id
    FROM public.depots d
    WHERE d.id = NEW.depot_id;

    IF v_depot_division_id IS NULL THEN
      RAISE EXCEPTION 'Referenced depot does not exist';
    END IF;

    IF NEW.division_id IS NULL THEN
      NEW.division_id := v_depot_division_id;
    ELSIF NEW.division_id <> v_depot_division_id THEN
      RAISE EXCEPTION 'Requested division_id does not match depot parent division';
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.approval_status <> 'pending_approval' THEN
      RAISE EXCEPTION 'New employee account requests must start in pending_approval status';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE upper(trim(p.employee_code)) = NEW.employee_code
    ) THEN
      RAISE EXCEPTION 'Employee code % is already registered to an existing staff account', NEW.employee_code;
    END IF;
    RETURN NEW;
  END IF;

  -- Prevent approving an unassigned / escalated request without an assigned approver
  IF TG_OP = 'UPDATE' THEN
    IF NEW.approval_status IN ('approved', 'invited', 'activated')
       AND NEW.assigned_approver_id IS NULL
    THEN
      RAISE EXCEPTION 'An account request without an assigned authorized approver cannot be approved';
    END IF;

    IF OLD.approval_status = 'rejected' AND NEW.approval_status <> 'rejected' THEN
      RAISE EXCEPTION 'A rejected account request cannot be approved or activated';
    END IF;

    IF OLD.approval_status = 'cancelled' AND NEW.approval_status <> 'cancelled' THEN
      RAISE EXCEPTION 'A cancelled account request cannot be reactivated';
    END IF;

    IF OLD.approval_status = 'activated' AND NEW.approval_status <> 'activated' THEN
      RAISE EXCEPTION 'An activated account request is terminal and cannot change status';
    END IF;

    IF OLD.approval_status = 'approved'
       AND NEW.approval_status NOT IN ('approved', 'invited', 'pending_approval')
    THEN
      RAISE EXCEPTION 'Invalid status transition from approved to %', NEW.approval_status;
    END IF;

    IF OLD.approval_status = 'invited'
       AND NEW.approval_status NOT IN ('invited', 'activated')
    THEN
      RAISE EXCEPTION 'An invited request can only transition to activated';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Update `is_authorized_approver_for_target` to support self-registration
--    (`p_creator_user_id IS NULL`) while strictly preventing self-approval when
--    an officer submits a request.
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
    AND (p_creator_user_id IS NULL OR p_approver_user_id <> p_creator_user_id)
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
        AND (
          ar.scope_level = 'corporation'
          OR (ar.scope_level = 'division' AND ad.status = 'active')
          OR (ar.scope_level IN ('depot', 'crew') AND ad.status = 'active' AND adep.status = 'active')
        )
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

-- -----------------------------------------------------------------------------
-- 6. Seed Division-to-Division approval rule (if not present) so Division-level
--    staff can be approved by an active Division Head within the division (or
--    Corporation Admin per configurable priority). Uses ON CONFLICT DO NOTHING.
-- -----------------------------------------------------------------------------
WITH extra_approval(approver_code, target_code, org_scope, allowed, prio) AS (
  VALUES
    ('division',           'division',           'division', true, 5),
    ('depot_operations',   'depot_manager',      'depot',    true, 5),
    ('traffic_operations', 'traffic_controller', 'depot',    true, 5),
    ('depot_operations',   'driver',             'depot',    true, 5),
    ('depot_operations',   'conductor',          'depot',    true, 5)
)
INSERT INTO public.role_approval_permissions (
  approver_role_id,
  target_role_id,
  organizational_scope,
  allowed,
  priority
)
SELECT ar.id, tr.id, ea.org_scope, ea.allowed, ea.prio
FROM extra_approval ea
JOIN public.roles ar ON ar.code = ea.approver_code
JOIN public.roles tr ON tr.code = ea.target_code
ON CONFLICT (approver_role_id, target_role_id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 7. Automatic Hierarchical Approval & Reporting Officer Resolver
--    Used exclusively server-side by `staff-self-register` Edge Function and
--    Corporation Admin re-routing RPC.
--    Note: Does NOT auto-fallback to Corporation Admin unless configured in
--    `role_approval_permissions` at the matching scope! Specifically, for
--    non-corporation self-registrations, prefers the highest-priority local
--    division/depot approver configured in `role_approval_permissions`, and if
--    none is active, returns NULL so the request stays pending and notifies
--    Corporation Admin (never auto-approved).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_self_registration_routing(
  p_target_role_id uuid,
  p_division_id uuid DEFAULT NULL,
  p_depot_id uuid DEFAULT NULL
)
RETURNS TABLE (
  assigned_approver_id uuid,
  assigned_approver_role_name text,
  reporting_officer_id uuid,
  reporting_officer_title text,
  expected_approver_role_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_role public.roles%ROWTYPE;
  v_approver_id uuid;
  v_approver_role_name text;
  v_reporting_id uuid;
  v_reporting_title text;
  v_expected_role_name text;
BEGIN
  SELECT * INTO v_target_role
  FROM public.roles
  WHERE id = p_target_role_id;

  IF v_target_role.id IS NULL OR v_target_role.code = 'corporation' THEN
    RETURN;
  END IF;

  -- Determine the primary configured approver role name for UI display
  SELECT ar.name
    INTO v_expected_role_name
  FROM public.role_approval_permissions rap
  JOIN public.roles ar ON ar.id = rap.approver_role_id
  WHERE rap.target_role_id = p_target_role_id
    AND rap.allowed = true
    AND (
      -- For division/depot/crew self-registrations, prefer division/depot-tier configured approvers first
      (v_target_role.scope_level = 'division' AND rap.organizational_scope IN ('division', 'corporation'))
      OR (v_target_role.scope_level IN ('depot', 'crew') AND rap.organizational_scope IN ('depot', 'division'))
    )
  ORDER BY
    CASE
      WHEN rap.organizational_scope = 'depot' THEN 1
      WHEN rap.organizational_scope = 'division' THEN 2
      ELSE 3
    END ASC,
    rap.priority ASC
  LIMIT 1;

  -- Resolve the active authorized approver in the applicant's exact org scope
  SELECT
    ap.id,
    ar.name
  INTO v_approver_id, v_approver_role_name
  FROM public.profiles ap
  JOIN public.roles ar ON ar.id = ap.role_id
  JOIN public.role_approval_permissions rap
    ON rap.approver_role_id = ap.role_id
   AND rap.target_role_id = p_target_role_id
   AND rap.allowed = true
  LEFT JOIN public.divisions ad ON ad.id = ap.division_id
  LEFT JOIN public.depots adep ON adep.id = ap.depot_id
  WHERE ap.status = 'active'
    AND (
      ar.scope_level = 'corporation'
      OR (ar.scope_level = 'division' AND ad.status = 'active')
      OR (ar.scope_level IN ('depot', 'crew') AND ad.status = 'active' AND adep.status = 'active')
    )
    AND (
      -- Strict scope match based on configured approval permission
      (
        rap.organizational_scope = 'depot'
        AND p_depot_id IS NOT NULL
        AND ap.depot_id = p_depot_id
        AND ap.division_id = p_division_id
      )
      OR (
        rap.organizational_scope = 'division'
        AND p_division_id IS NOT NULL
        AND ap.division_id = p_division_id
      )
      OR (
        -- Only allow corporation-level auto-assignment for division-tier targets
        -- (depot/crew requests with no local approver stay unassigned & escalate to Corp Admin)
        rap.organizational_scope = 'corporation'
        AND ar.scope_level = 'corporation'
        AND v_target_role.scope_level = 'division'
      )
    )
  ORDER BY
    CASE
      WHEN rap.organizational_scope = 'depot' THEN 1
      WHEN rap.organizational_scope = 'division' THEN 2
      ELSE 3
    END ASC,
    rap.priority ASC,
    ap.created_at ASC
  LIMIT 1;

  -- Reporting officer follows the same hierarchy (derived automatically, never applicant-chosen)
  v_reporting_id := v_approver_id;
  IF v_approver_id IS NOT NULL THEN
    SELECT
      ar.name || COALESCE(' (' || NULLIF(ap.designation, '') || ')', '')
    INTO v_reporting_title
    FROM public.profiles ap
    JOIN public.roles ar ON ar.id = ap.role_id
    WHERE ap.id = v_approver_id;
  ELSE
    v_reporting_title := COALESCE(
      v_expected_role_name || ' (Pending Assignment — Corporation Admin Notified)',
      'Authorized Superior Officer (Pending Assignment)'
    );
  END IF;

  RETURN QUERY SELECT
    v_approver_id,
    v_approver_role_name,
    v_reporting_id,
    v_reporting_title,
    COALESCE(v_expected_role_name, 'Authorized Superior Officer');
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_self_registration_routing(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_self_registration_routing(uuid, uuid, uuid)
  TO service_role;

-- -----------------------------------------------------------------------------
-- 8. Update `reject_employee_account_request` to handle self-registration rows
--    (including allowing Corporation Admin to reject escalated unassigned rows
--    with a mandatory rejection reason).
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
  v_is_corp boolean := false;
BEGIN
  IF v_approver_id IS NULL OR NOT public.is_active_staff() THEN
    RAISE EXCEPTION 'Authentication as an active staff officer is required';
  END IF;

  IF char_length(v_reason) < 5 THEN
    RAISE EXCEPTION 'A clear rejection reason (minimum 5 characters) is mandatory';
  END IF;

  SELECT *
    INTO v_req
  FROM public.employee_account_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Employee account request not found';
  END IF;

  IF v_req.approval_status <> 'pending_approval' THEN
    RAISE EXCEPTION 'Only pending requests can be rejected (current status: %)', v_req.approval_status;
  END IF;

  IF v_req.created_by IS NOT NULL AND v_req.created_by = v_approver_id THEN
    RAISE EXCEPTION 'Creators cannot reject or approve their own account requests';
  END IF;

  v_is_corp := (public.get_my_role_code() = 'corporation');

  IF v_req.assigned_approver_id IS NULL THEN
    -- Escalated unassigned request: only an active Corporation Admin may reject it
    IF NOT v_is_corp THEN
      RAISE EXCEPTION 'Only Corporation Administration can reject an escalated unassigned request';
    END IF;
  ELSE
    IF v_req.assigned_approver_id <> v_approver_id THEN
      RAISE EXCEPTION 'Only the designated assigned superior officer may reject this request';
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
  END IF;

  UPDATE public.employee_account_requests
  SET
    approval_status = 'rejected',
    approval_reason = v_reason,
    rejected_by = v_approver_id,
    rejected_at = now()
  WHERE id = v_req.id;

  -- Mark any related escalation notification resolved
  UPDATE public.staff_governance_notifications
  SET
    is_resolved = true,
    resolved_by = v_approver_id,
    resolved_at = now()
  WHERE account_request_id = v_req.id
    AND is_resolved = false;

  PERFORM public.write_audit_log(
    v_approver_id,
    v_req.division_id,
    v_req.depot_id,
    'account_request_rejected',
    'account_request',
    v_req.id,
    jsonb_build_object(
      'employee_code', v_req.employee_code,
      'request_source', v_req.request_source,
      'reason', v_reason
    )
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 9. Corporation Admin RPC: Re-run Automatic Approver Routing on an Escalated
--    Pending Request (after an approver is provisioned or rules are updated)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reroute_unassigned_registration_request(
  p_request_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_req public.employee_account_requests%ROWTYPE;
  v_route record;
BEGIN
  IF v_admin_id IS NULL OR NOT public.is_active_staff() OR public.get_my_role_code() <> 'corporation' THEN
    RAISE EXCEPTION 'Only active Corporation Administrators can re-route unassigned registration requests';
  END IF;

  SELECT * INTO v_req
  FROM public.employee_account_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Registration request not found';
  END IF;

  IF v_req.approval_status <> 'pending_approval' THEN
    RAISE EXCEPTION 'Only pending requests can be re-routed';
  END IF;

  SELECT *
    INTO v_route
  FROM public.resolve_self_registration_routing(
    v_req.requested_role_id,
    v_req.division_id,
    v_req.depot_id
  );

  IF v_route.assigned_approver_id IS NULL THEN
    RAISE EXCEPTION 'Still no active authorized approver exists for this role and organizational scope. Provision an approver or update Role Approval Permissions first.';
  END IF;

  UPDATE public.employee_account_requests
  SET
    assigned_approver_id = v_route.assigned_approver_id,
    reports_to = COALESCE(reports_to, v_route.reporting_officer_id),
    reporting_officer_label = v_route.reporting_officer_title,
    no_approver_escalated = false
  WHERE id = v_req.id;

  UPDATE public.staff_governance_notifications
  SET
    is_resolved = true,
    resolved_by = v_admin_id,
    resolved_at = now()
  WHERE account_request_id = v_req.id
    AND is_resolved = false;

  PERFORM public.write_audit_log(
    v_admin_id,
    v_req.division_id,
    v_req.depot_id,
    'approver_reassigned',
    'account_request',
    v_req.id,
    jsonb_build_object(
      'employee_code', v_req.employee_code,
      'assigned_approver_id', v_route.assigned_approver_id
    )
  );

  RETURN v_route.assigned_approver_id;
END;
$$;

REVOKE ALL ON FUNCTION public.reroute_unassigned_registration_request(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reroute_unassigned_registration_request(uuid)
  TO authenticated;
