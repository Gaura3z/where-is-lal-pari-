-- =============================================================================
-- WHERE IS MY LAL PARI — ARCHITECTURE UPDATE
-- Migration 006: Hierarchical Staff Account Creation & Mandatory Approval
--
-- Non-destructive migration:
--   - Preserves all existing Phase 2B / Phase 3 tables and rows.
--   - Extends `public.profiles` with reporting, provenance, and invited status.
--   - Adds configurable `public.role_creation_permissions`.
--   - Adds configurable `public.role_approval_permissions`.
--   - Adds `public.employee_account_requests` separated from active employees.
--   - Extends `public.audit_logs` constraints for onboarding & lifecycle events.
--   - Adds controlled one-time `public.bootstrap_first_corporation_admin()`.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Safely extend `public.profiles` without duplicating identity columns
--    (`profiles.id` already references `auth.users(id)` 1:1)
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS designation text,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reports_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS activated_at timestamptz,
  ADD COLUMN IF NOT EXISTS account_request_id uuid;

-- Allow 'invited' (provisioned after approval, awaiting password setup & activation)
-- while keeping 'active', 'inactive', and 'suspended'.
DO $$
DECLARE
  v_constraint_name text;
BEGIN
  SELECT c.conname
    INTO v_constraint_name
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public'
    AND t.relname = 'profiles'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ILIKE '%status%active%inactive%suspended%';

  IF v_constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', v_constraint_name);
  END IF;
END $$;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS chk_profiles_status_lifecycle;

ALTER TABLE public.profiles
  ADD CONSTRAINT chk_profiles_status_lifecycle
  CHECK (status IN ('invited', 'active', 'inactive', 'suspended'));

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS chk_profiles_no_self_reports_to;

ALTER TABLE public.profiles
  ADD CONSTRAINT chk_profiles_no_self_reports_to
  CHECK (reports_to IS NULL OR reports_to <> id);

-- Backfill activated_at for any pre-existing active profiles safely
UPDATE public.profiles
SET activated_at = COALESCE(activated_at, created_at)
WHERE status = 'active'
  AND activated_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_created_by
  ON public.profiles (created_by);

CREATE INDEX IF NOT EXISTS idx_profiles_reports_to
  ON public.profiles (reports_to);

CREATE INDEX IF NOT EXISTS idx_profiles_approved_by
  ON public.profiles (approved_by);

-- -----------------------------------------------------------------------------
-- 2. Configurable Role Creation Permissions (`public.role_creation_permissions`)
--    Controls which roles can submit account requests for which target roles,
--    under which organizational scope, and whether self-reporting or extra
--    approval policy applies.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.role_creation_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_role_id uuid NOT NULL
    REFERENCES public.roles(id) ON DELETE CASCADE,
  target_role_id uuid NOT NULL
    REFERENCES public.roles(id) ON DELETE CASCADE,
  organizational_scope text NOT NULL
    CHECK (organizational_scope IN ('corporation', 'division', 'depot')),
  allowed boolean NOT NULL DEFAULT true,
  allow_self_reporting_officer boolean NOT NULL DEFAULT false,
  requires_additional_approval boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_role_creation_permissions_pair UNIQUE (creator_role_id, target_role_id)
);

CREATE INDEX IF NOT EXISTS idx_role_creation_permissions_creator
  ON public.role_creation_permissions (creator_role_id, allowed);

CREATE INDEX IF NOT EXISTS idx_role_creation_permissions_target
  ON public.role_creation_permissions (target_role_id);

DROP TRIGGER IF EXISTS trg_role_creation_permissions_updated_at ON public.role_creation_permissions;
CREATE TRIGGER trg_role_creation_permissions_updated_at
  BEFORE UPDATE ON public.role_creation_permissions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Configurable Role Approval Permissions (`public.role_approval_permissions`)
--    Controls which superior roles can approve account requests for each target
--    role and under which organizational scope.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.role_approval_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  approver_role_id uuid NOT NULL
    REFERENCES public.roles(id) ON DELETE CASCADE,
  target_role_id uuid NOT NULL
    REFERENCES public.roles(id) ON DELETE CASCADE,
  organizational_scope text NOT NULL
    CHECK (organizational_scope IN ('corporation', 'division', 'depot')),
  allowed boolean NOT NULL DEFAULT true,
  priority integer NOT NULL DEFAULT 10
    CHECK (priority >= 1 AND priority <= 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_role_approval_permissions_pair UNIQUE (approver_role_id, target_role_id)
);

CREATE INDEX IF NOT EXISTS idx_role_approval_permissions_approver
  ON public.role_approval_permissions (approver_role_id, allowed);

CREATE INDEX IF NOT EXISTS idx_role_approval_permissions_target
  ON public.role_approval_permissions (target_role_id, allowed, priority);

DROP TRIGGER IF EXISTS trg_role_approval_permissions_updated_at ON public.role_approval_permissions;
CREATE TRIGGER trg_role_approval_permissions_updated_at
  BEFORE UPDATE ON public.role_approval_permissions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. Seed Initial Configurable MSRTC Hierarchy Permissions (Idempotent)
--    Hierarchy:
--      MSRTC Main Corporation
--        -> Division Office
--          -> Depot Operations / Authorized Depot Head
--            -> Depot Manager
--              -> Traffic Operations Supervisors
--                -> Traffic Controller
--                  -> Driver and Conductor
--    Note: Drivers and Conductors have NO creation or approval permissions by
--    default unless explicitly configured by a Corporation Administrator.
-- -----------------------------------------------------------------------------
WITH seed_creation(creator_code, target_code, org_scope, allowed, allow_self_reports, req_extra) AS (
  VALUES
    -- Corporation can request all roles across corporation scope
    ('corporation', 'corporation',        'corporation', true, false, true),
    ('corporation', 'division',           'corporation', true, false, false),
    ('corporation', 'depot_operations',   'corporation', true, false, false),
    ('corporation', 'depot_manager',      'corporation', true, false, false),
    ('corporation', 'traffic_operations', 'corporation', true, false, false),
    ('corporation', 'traffic_controller', 'corporation', true, false, false),
    ('corporation', 'driver',             'corporation', true, false, false),
    ('corporation', 'conductor',          'corporation', true, false, false),

    -- Division Office can request depot-tier and crew roles strictly within own division
    ('division', 'depot_operations',      'division', true, false, false),
    ('division', 'depot_manager',         'division', true, false, false),
    ('division', 'traffic_operations',    'division', true, false, false),
    ('division', 'traffic_controller',    'division', true, false, false),
    ('division', 'driver',                'division', true, false, false),
    ('division', 'conductor',             'division', true, false, false),

    -- Depot Operations / Authorized Depot Head can request Depot Manager and subordinate roles in own depot
    ('depot_operations', 'depot_manager',      'depot', true, false, false),
    ('depot_operations', 'traffic_operations', 'depot', true, false, false),
    ('depot_operations', 'traffic_controller', 'depot', true, false, false),
    ('depot_operations', 'driver',             'depot', true, false, false),
    ('depot_operations', 'conductor',          'depot', true, false, false),

    -- Depot Manager can request Traffic Operations, Traffic Controller, Driver, Conductor in own depot
    ('depot_manager', 'traffic_operations', 'depot', true, false, false),
    ('depot_manager', 'traffic_controller', 'depot', true, false, false),
    ('depot_manager', 'driver',             'depot', true, false, false),
    ('depot_manager', 'conductor',          'depot', true, false, false),

    -- Traffic Operations Supervisor can request Traffic Controller, Driver, Conductor in own depot
    ('traffic_operations', 'traffic_controller', 'depot', true, false, false),
    ('traffic_operations', 'driver',             'depot', true, false, false),
    ('traffic_operations', 'conductor',          'depot', true, false, false),

    -- Traffic Controller can request Driver and Conductor in own depot (approved by superior)
    ('traffic_controller', 'driver',    'depot', true, false, false),
    ('traffic_controller', 'conductor', 'depot', true, false, false)
)
INSERT INTO public.role_creation_permissions (
  creator_role_id,
  target_role_id,
  organizational_scope,
  allowed,
  allow_self_reporting_officer,
  requires_additional_approval
)
SELECT
  cr.id,
  tr.id,
  sc.org_scope,
  sc.allowed,
  sc.allow_self_reports,
  sc.req_extra
FROM seed_creation sc
JOIN public.roles cr ON cr.code = sc.creator_code
JOIN public.roles tr ON tr.code = sc.target_code
ON CONFLICT (creator_role_id, target_role_id) DO NOTHING;

WITH seed_approval(approver_code, target_code, org_scope, allowed, prio) AS (
  VALUES
    -- Corporation peer/superior approval for all roles (creator != approver always enforced)
    ('corporation', 'corporation',        'corporation', true, 10),
    ('corporation', 'division',           'corporation', true, 10),
    ('corporation', 'depot_operations',   'corporation', true, 20),
    ('corporation', 'depot_manager',      'corporation', true, 30),
    ('corporation', 'traffic_operations', 'corporation', true, 40),
    ('corporation', 'traffic_controller', 'corporation', true, 50),
    ('corporation', 'driver',             'corporation', true, 60),
    ('corporation', 'conductor',          'corporation', true, 60),

    -- Division Officer approves depot-level & crew requests in own division
    ('division', 'depot_operations',      'division', true, 10),
    ('division', 'depot_manager',         'division', true, 10),
    ('division', 'traffic_operations',    'division', true, 20),
    ('division', 'traffic_controller',    'division', true, 30),
    ('division', 'driver',                'division', true, 40),
    ('division', 'conductor',             'division', true, 40),

    -- Depot Operations approves Depot Manager, Traffic Ops, Traffic Controller, Crew in own depot
    ('depot_operations', 'depot_manager',      'depot', true, 20),
    ('depot_operations', 'traffic_operations', 'depot', true, 10),
    ('depot_operations', 'traffic_controller', 'depot', true, 20),
    ('depot_operations', 'driver',             'depot', true, 20),
    ('depot_operations', 'conductor',          'depot', true, 20),

    -- Depot Manager approves Traffic Ops, Traffic Controller, Driver, Conductor in own depot
    ('depot_manager', 'traffic_operations', 'depot', true, 15),
    ('depot_manager', 'traffic_controller', 'depot', true, 10),
    ('depot_manager', 'driver',             'depot', true, 10),
    ('depot_manager', 'conductor',          'depot', true, 10),

    -- Traffic Operations approves Traffic Controller, Driver, Conductor in own depot
    ('traffic_operations', 'traffic_controller', 'depot', true, 15),
    ('traffic_operations', 'driver',             'depot', true, 15),
    ('traffic_operations', 'conductor',          'depot', true, 15)
)
INSERT INTO public.role_approval_permissions (
  approver_role_id,
  target_role_id,
  organizational_scope,
  allowed,
  priority
)
SELECT
  ar.id,
  tr.id,
  sa.org_scope,
  sa.allowed,
  sa.prio
FROM seed_approval sa
JOIN public.roles ar ON ar.code = sa.approver_code
JOIN public.roles tr ON tr.code = sa.target_code
ON CONFLICT (approver_role_id, target_role_id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 5. Employee Account Requests (`public.employee_account_requests`)
--    Strictly separated from active `public.profiles` and `auth.users`.
--    Pending / rejected requests NEVER create Auth accounts or dashboard access.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_account_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_name text NOT NULL
    CHECK (char_length(trim(employee_name)) >= 2),
  employee_code text NOT NULL
    CHECK (char_length(trim(employee_code)) >= 2),
  email text NOT NULL
    CHECK (position('@' IN trim(email)) > 1),
  phone text,
  designation text,
  requested_role_id uuid NOT NULL
    REFERENCES public.roles(id) ON DELETE RESTRICT,
  division_id uuid
    REFERENCES public.divisions(id) ON DELETE RESTRICT,
  depot_id uuid
    REFERENCES public.depots(id) ON DELETE RESTRICT,
  reports_to uuid
    REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL
    REFERENCES auth.users(id) ON DELETE RESTRICT,
  assigned_approver_id uuid NOT NULL
    REFERENCES auth.users(id) ON DELETE RESTRICT,
  approval_status text NOT NULL DEFAULT 'pending_approval'
    CHECK (
      approval_status IN (
        'pending_approval',
        'approved',
        'rejected',
        'invited',
        'activated',
        'cancelled'
      )
    ),
  approval_reason text,
  approved_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  rejected_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  rejected_at timestamptz,
  provisioned_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  invited_at timestamptz,
  activated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  -- Hard DB-level anti-self-approval invariants
  CONSTRAINT chk_account_req_no_self_assigned_approver
    CHECK (assigned_approver_id <> created_by),
  CONSTRAINT chk_account_req_no_self_approval
    CHECK (approved_by IS NULL OR approved_by <> created_by),
  CONSTRAINT chk_account_req_no_self_rejection
    CHECK (rejected_by IS NULL OR rejected_by <> created_by)
);

-- Link optional FK from profiles.account_request_id -> employee_account_requests(id)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_profiles_account_request_id'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT fk_profiles_account_request_id
      FOREIGN KEY (account_request_id)
      REFERENCES public.employee_account_requests(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- Prevent duplicate active/pending requests for the same Employee ID or Email
CREATE UNIQUE INDEX IF NOT EXISTS uq_account_requests_open_employee_code
  ON public.employee_account_requests (upper(trim(employee_code)))
  WHERE approval_status IN ('pending_approval', 'approved', 'invited', 'activated');

CREATE UNIQUE INDEX IF NOT EXISTS uq_account_requests_open_email
  ON public.employee_account_requests (lower(trim(email)))
  WHERE approval_status IN ('pending_approval', 'approved', 'invited', 'activated');

CREATE INDEX IF NOT EXISTS idx_account_requests_status
  ON public.employee_account_requests (approval_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_account_requests_created_by
  ON public.employee_account_requests (created_by);

CREATE INDEX IF NOT EXISTS idx_account_requests_assigned_approver
  ON public.employee_account_requests (assigned_approver_id, approval_status);

CREATE INDEX IF NOT EXISTS idx_account_requests_division_id
  ON public.employee_account_requests (division_id);

CREATE INDEX IF NOT EXISTS idx_account_requests_depot_id
  ON public.employee_account_requests (depot_id);

DROP TRIGGER IF EXISTS trg_employee_account_requests_updated_at ON public.employee_account_requests;
CREATE TRIGGER trg_employee_account_requests_updated_at
  BEFORE UPDATE ON public.employee_account_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Enforce normalization, org hierarchy integrity, and strict state transitions
CREATE OR REPLACE FUNCTION public.enforce_account_request_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_role_scope text;
  v_role_code text;
  v_depot_division_id uuid;
BEGIN
  NEW.employee_code := upper(trim(NEW.employee_code));
  NEW.email := lower(trim(NEW.email));
  NEW.employee_name := trim(NEW.employee_name);

  SELECT r.scope_level, r.code
    INTO v_role_scope, v_role_code
  FROM public.roles r
  WHERE r.id = NEW.requested_role_id;

  IF v_role_scope IS NULL THEN
    RAISE EXCEPTION 'Invalid requested_role_id';
  END IF;

  IF v_role_scope = 'corporation' THEN
    IF NEW.division_id IS NOT NULL OR NEW.depot_id IS NOT NULL THEN
      RAISE EXCEPTION 'Corporation role (%) must not specify a single division or depot', v_role_code;
    END IF;
  ELSIF v_role_scope = 'division' THEN
    IF NEW.division_id IS NULL OR NEW.depot_id IS NOT NULL THEN
      RAISE EXCEPTION 'Division role (%) requires a division_id and no depot_id', v_role_code;
    END IF;
  ELSE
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

  -- State transition guard on UPDATE
  IF TG_OP = 'UPDATE' THEN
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

DROP TRIGGER IF EXISTS trg_employee_account_requests_integrity ON public.employee_account_requests;
CREATE TRIGGER trg_employee_account_requests_integrity
  BEFORE INSERT OR UPDATE ON public.employee_account_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_account_request_integrity();

-- -----------------------------------------------------------------------------
-- 6. Safely extend `public.audit_logs` constraints for onboarding & lifecycle
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_action_con text;
  v_entity_con text;
BEGIN
  SELECT c.conname INTO v_action_con
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public'
    AND t.relname = 'audit_logs'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ILIKE '%employee_created%';

  IF v_action_con IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.audit_logs DROP CONSTRAINT %I', v_action_con);
  END IF;

  SELECT c.conname INTO v_entity_con
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public'
    AND t.relname = 'audit_logs'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ILIKE '%route_stop%';

  IF v_entity_con IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.audit_logs DROP CONSTRAINT %I', v_entity_con);
  END IF;
END $$;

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
      'division',
      'depot',
      'bus',
      'bus_stand',
      'route',
      'route_stop',
      'trip'
    )
  );

-- Update profiles audit trigger so activation/suspension/reactivation map cleanly
CREATE OR REPLACE FUNCTION public.audit_profiles_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_action text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_audit_log(
      COALESCE(auth.uid(), NEW.approved_by, NEW.created_by),
      NEW.division_id,
      NEW.depot_id,
      'employee_created',
      'profile',
      NEW.id,
      jsonb_build_object(
        'employee_code', NEW.employee_code,
        'role_id', NEW.role_id,
        'status', NEW.status,
        'account_request_id', NEW.account_request_id
      )
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'invited' AND NEW.status = 'active' THEN
      v_action := 'employee_activated';
    ELSIF OLD.status <> 'suspended' AND NEW.status = 'suspended' THEN
      v_action := 'employee_suspended';
    ELSIF OLD.status IN ('suspended', 'inactive') AND NEW.status = 'active' THEN
      v_action := 'employee_reactivated';
    ELSIF OLD.status = 'active' AND NEW.status = 'inactive' THEN
      v_action := 'employee_deactivated';
    ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
      v_action := 'status_changed';
    ELSE
      v_action := 'employee_updated';
    END IF;

    PERFORM public.write_audit_log(
      auth.uid(),
      NEW.division_id,
      NEW.depot_id,
      v_action,
      'profile',
      NEW.id,
      jsonb_build_object(
        'employee_code', NEW.employee_code,
        'previous_status', OLD.status,
        'new_status', NEW.status
      )
    );
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. Prevent self-modification of privileged fields on `public.profiles`
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_profile_self_protection()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Service role / postgres superuser operations have auth.uid() IS NULL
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

  -- Never allow direct activation of an unactivated 'invited' profile by a supervisor
  IF auth.uid() IS NOT NULL
     AND OLD.status = 'invited'
     AND NEW.status = 'active'
  THEN
    RAISE EXCEPTION 'Invited accounts can only be activated when the employee completes password setup';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_self_protection ON public.profiles;
CREATE TRIGGER trg_profiles_self_protection
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_profile_self_protection();

-- -----------------------------------------------------------------------------
-- 8. Controlled One-Time Bootstrap Function for First Corporation Administrator
--    Callable ONLY by database owner / service_role (never anon/authenticated).
--    Automatically locks once the first corporation profile exists.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bootstrap_first_corporation_admin(
  p_auth_user_id uuid,
  p_full_name text,
  p_employee_code text,
  p_phone text DEFAULT NULL,
  p_designation text DEFAULT 'Chief Corporation Administrator'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_corp_role_id uuid;
  v_existing_count integer;
  v_auth_exists boolean;
BEGIN
  SELECT id INTO v_corp_role_id
  FROM public.roles
  WHERE code = 'corporation';

  IF v_corp_role_id IS NULL THEN
    RAISE EXCEPTION 'Canonical corporation role not found. Apply Phase 2B migrations first.';
  END IF;

  -- Serialize concurrent bootstrap attempts using transaction advisory lock
  PERFORM pg_advisory_xact_lock(hashtext('msrtc_first_corporation_bootstrap'));

  SELECT count(*) INTO v_existing_count
  FROM public.profiles
  WHERE role_id = v_corp_role_id;

  IF v_existing_count > 0 THEN
    RAISE EXCEPTION 'First Corporation Administrator bootstrap is already locked (% existing corporation admin). All further accounts must follow the hierarchical request and approval workflow.', v_existing_count;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM auth.users WHERE id = p_auth_user_id
  ) INTO v_auth_exists;

  IF NOT v_auth_exists THEN
    RAISE EXCEPTION 'Auth user % does not exist in auth.users. Create the Supabase Auth user first.', p_auth_user_id;
  END IF;

  INSERT INTO public.profiles (
    id,
    full_name,
    employee_code,
    phone,
    designation,
    role_id,
    division_id,
    depot_id,
    status,
    activated_at
  )
  VALUES (
    p_auth_user_id,
    trim(p_full_name),
    upper(trim(p_employee_code)),
    NULLIF(trim(COALESCE(p_phone, '')), ''),
    NULLIF(trim(COALESCE(p_designation, '')), ''),
    v_corp_role_id,
    NULL,
    NULL,
    'active',
    now()
  );

  PERFORM public.write_audit_log(
    p_auth_user_id,
    NULL,
    NULL,
    'employee_activated',
    'profile',
    p_auth_user_id,
    jsonb_build_object(
      'bootstrap', true,
      'employee_code', upper(trim(p_employee_code)),
      'role', 'corporation'
    )
  );

  RETURN p_auth_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_first_corporation_admin(uuid, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bootstrap_first_corporation_admin(uuid, text, text, text, text)
  TO service_role;
