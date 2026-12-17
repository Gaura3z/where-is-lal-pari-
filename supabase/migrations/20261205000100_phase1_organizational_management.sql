-- =============================================================================
-- WHERE IS MY LAL PARI — PHASE 1: ORGANIZATIONAL MANAGEMENT SYSTEM
-- Migration: 20261205000100_phase1_organizational_management.sql
--
-- Non-Destructive & Idempotent Guarantees:
--   - Reuses existing `roles`, `divisions`, `depots`, `profiles`,
--     `role_creation_permissions`, `role_approval_permissions`,
--     `employee_account_requests`, `staff_governance_notifications`, `audit_logs`.
--   - Does NOT delete or overwrite existing records.
--   - Does NOT insert fake divisions, depots, or officers.
--   - Keeps RLS strictly enabled on ALL tables with zero `anon` write access.
--   - Enforces soft deactivation (no client DELETE policies on org tables).
--   - Prevents Corporation Admin from ever appearing in public self-registration.
--   - Integrates `approval_hierarchy_rules` directly into automatic registration
--     routing (`resolve_self_registration_routing`).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. ORGANIZATION SETTINGS & SETUP WIZARD STATE (`public.organization_settings`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.organization_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton_key text NOT NULL UNIQUE DEFAULT 'MSRTC_PRIMARY'
    CHECK (singleton_key = 'MSRTC_PRIMARY'),
  organization_name text NOT NULL
    CHECK (char_length(trim(organization_name)) >= 2),
  organization_short_name text,
  organization_description text,
  official_email text,
  official_phone text,
  official_website text,
  headquarters_address text,
  setup_completed boolean NOT NULL DEFAULT false,
  setup_current_step integer NOT NULL DEFAULT 1
    CHECK (setup_current_step >= 1 AND setup_current_step <= 8),
  setup_progress jsonb NOT NULL DEFAULT '{}'::jsonb,
  setup_completed_at timestamptz,
  setup_completed_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_organization_settings_updated_at ON public.organization_settings;
CREATE TRIGGER trg_organization_settings_updated_at
  BEFORE UPDATE ON public.organization_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. DEPARTMENTS (`public.departments`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE
    CHECK (char_length(trim(code)) >= 2),
  name text NOT NULL UNIQUE
    CHECK (char_length(trim(name)) >= 2),
  description text,
  organizational_scope text NOT NULL DEFAULT 'all'
    CHECK (organizational_scope IN ('corporation', 'division', 'depot', 'all')),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  created_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_departments_status
  ON public.departments (status);

CREATE INDEX IF NOT EXISTS idx_departments_scope
  ON public.departments (organizational_scope);

DROP TRIGGER IF EXISTS trg_departments_updated_at ON public.departments;
CREATE TRIGGER trg_departments_updated_at
  BEFORE UPDATE ON public.departments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. DESIGNATIONS (`public.designations`)
--    Maps official MSRTC designations to the 8 canonical RBAC `public.roles`.
--    Corporation Admin designations can NEVER allow public self-registration.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.designations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE
    CHECK (char_length(trim(code)) >= 2),
  name text NOT NULL UNIQUE
    CHECK (char_length(trim(name)) >= 2),
  role_id uuid NOT NULL
    REFERENCES public.roles(id) ON DELETE RESTRICT,
  department_id uuid
    REFERENCES public.departments(id) ON DELETE SET NULL,
  organizational_level text NOT NULL
    CHECK (organizational_level IN ('corporation', 'division', 'depot', 'crew')),
  description text,
  allow_public_registration boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  created_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_designations_role_id
  ON public.designations (role_id);

CREATE INDEX IF NOT EXISTS idx_designations_level_status
  ON public.designations (organizational_level, status);

DROP TRIGGER IF EXISTS trg_designations_updated_at ON public.designations;
CREATE TRIGGER trg_designations_updated_at
  BEFORE UPDATE ON public.designations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.enforce_designation_governance()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_role_code text;
  v_role_scope text;
BEGIN
  NEW.code := upper(trim(NEW.code));
  NEW.name := trim(NEW.name);

  SELECT r.code, r.scope_level
    INTO v_role_code, v_role_scope
  FROM public.roles r
  WHERE r.id = NEW.role_id;

  IF v_role_code IS NULL THEN
    RAISE EXCEPTION 'Designation must reference a valid canonical MSRTC role';
  END IF;

  -- Strictly keep Corporation Admin outside public staff registration
  IF v_role_code = 'corporation' THEN
    NEW.allow_public_registration := false;
    NEW.organizational_level := 'corporation';
  ELSIF NEW.organizational_level <> v_role_scope THEN
    RAISE EXCEPTION 'Designation organizational_level (%) must match mapped role scope_level (%)',
      NEW.organizational_level, v_role_scope;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_designations_governance ON public.designations;
CREATE TRIGGER trg_designations_governance
  BEFORE INSERT OR UPDATE ON public.designations
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_designation_governance();

-- Non-destructively link optional department_id and designation_id on existing profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS designation_id uuid REFERENCES public.designations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_department_id
  ON public.profiles (department_id);

CREATE INDEX IF NOT EXISTS idx_profiles_designation_id
  ON public.profiles (designation_id);

-- -----------------------------------------------------------------------------
-- 4. ORGANIZATIONAL POSITIONS (`public.organizational_positions`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.organizational_positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE
    CHECK (char_length(trim(code)) >= 2),
  title text NOT NULL
    CHECK (char_length(trim(title)) >= 2),
  role_id uuid NOT NULL
    REFERENCES public.roles(id) ON DELETE RESTRICT,
  department_id uuid
    REFERENCES public.departments(id) ON DELETE SET NULL,
  designation_id uuid
    REFERENCES public.designations(id) ON DELETE SET NULL,
  organizational_scope text NOT NULL
    CHECK (organizational_scope IN ('corporation', 'division', 'depot')),
  division_id uuid
    REFERENCES public.divisions(id) ON DELETE RESTRICT,
  depot_id uuid
    REFERENCES public.depots(id) ON DELETE RESTRICT,
  reports_to_position_id uuid
    REFERENCES public.organizational_positions(id) ON DELETE SET NULL,
  can_approve_registrations boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  created_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_position_not_self_reporting
    CHECK (reports_to_position_id IS NULL OR reports_to_position_id <> id)
);

CREATE INDEX IF NOT EXISTS idx_org_positions_scope
  ON public.organizational_positions (organizational_scope, status);

CREATE INDEX IF NOT EXISTS idx_org_positions_division
  ON public.organizational_positions (division_id);

CREATE INDEX IF NOT EXISTS idx_org_positions_depot
  ON public.organizational_positions (depot_id);

DROP TRIGGER IF EXISTS trg_org_positions_updated_at ON public.organizational_positions;
CREATE TRIGGER trg_org_positions_updated_at
  BEFORE UPDATE ON public.organizational_positions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.enforce_org_position_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_depot_division_id uuid;
BEGIN
  NEW.code := upper(trim(NEW.code));
  NEW.title := trim(NEW.title);

  IF NEW.organizational_scope = 'corporation' THEN
    NEW.division_id := NULL;
    NEW.depot_id := NULL;
  ELSIF NEW.organizational_scope = 'division' THEN
    IF NEW.division_id IS NULL THEN
      RAISE EXCEPTION 'Division-scoped position requires a division_id';
    END IF;
    NEW.depot_id := NULL;
  ELSE
    IF NEW.depot_id IS NULL THEN
      RAISE EXCEPTION 'Depot-scoped position requires a depot_id';
    END IF;

    SELECT d.division_id INTO v_depot_division_id
    FROM public.depots d
    WHERE d.id = NEW.depot_id;

    IF v_depot_division_id IS NULL THEN
      RAISE EXCEPTION 'Referenced depot_id does not exist';
    END IF;

    IF NEW.division_id IS NULL THEN
      NEW.division_id := v_depot_division_id;
    ELSIF NEW.division_id <> v_depot_division_id THEN
      RAISE EXCEPTION 'Position division_id does not match depot parent division';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_org_positions_scope ON public.organizational_positions;
CREATE TRIGGER trg_org_positions_scope
  BEFORE INSERT OR UPDATE ON public.organizational_positions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_org_position_scope();

-- -----------------------------------------------------------------------------
-- 5. OFFICER ASSIGNMENTS (`public.officer_assignments`)
--    Assigns verified existing active staff profiles to organizational positions.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.officer_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  position_id uuid NOT NULL
    REFERENCES public.organizational_positions(id) ON DELETE RESTRICT,
  profile_id uuid NOT NULL
    REFERENCES public.profiles(id) ON DELETE RESTRICT,
  division_id uuid
    REFERENCES public.divisions(id) ON DELETE RESTRICT,
  depot_id uuid
    REFERENCES public.depots(id) ON DELETE RESTRICT,
  reports_to_profile_id uuid
    REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_primary boolean NOT NULL DEFAULT true,
  assignment_status text NOT NULL DEFAULT 'active'
    CHECK (assignment_status IN ('active', 'inactive', 'replaced')),
  assigned_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  ended_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_officer_assignment_no_self_report
    CHECK (reports_to_profile_id IS NULL OR reports_to_profile_id <> profile_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_officer_assignments_active_primary_position
  ON public.officer_assignments (position_id)
  WHERE assignment_status = 'active' AND is_primary = true;

CREATE INDEX IF NOT EXISTS idx_officer_assignments_profile
  ON public.officer_assignments (profile_id, assignment_status);

CREATE INDEX IF NOT EXISTS idx_officer_assignments_division
  ON public.officer_assignments (division_id, assignment_status);

CREATE INDEX IF NOT EXISTS idx_officer_assignments_depot
  ON public.officer_assignments (depot_id, assignment_status);

DROP TRIGGER IF EXISTS trg_officer_assignments_updated_at ON public.officer_assignments;
CREATE TRIGGER trg_officer_assignments_updated_at
  BEFORE UPDATE ON public.officer_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.enforce_officer_assignment_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_pos public.organizational_positions%ROWTYPE;
  v_prof public.profiles%ROWTYPE;
BEGIN
  SELECT * INTO v_pos
  FROM public.organizational_positions
  WHERE id = NEW.position_id;

  IF v_pos.id IS NULL THEN
    RAISE EXCEPTION 'Referenced organizational position does not exist';
  END IF;

  SELECT * INTO v_prof
  FROM public.profiles
  WHERE id = NEW.profile_id;

  IF v_prof.id IS NULL THEN
    RAISE EXCEPTION 'Referenced staff profile does not exist';
  END IF;

  IF NEW.assignment_status = 'active' AND v_prof.status <> 'active' THEN
    RAISE EXCEPTION 'Only verified active staff accounts can hold an active officer assignment';
  END IF;

  -- Align assignment org scope strictly with parent position
  NEW.division_id := v_pos.division_id;
  NEW.depot_id := v_pos.depot_id;

  -- Enforce that active officers match the organizational scope of the position
  IF NEW.assignment_status = 'active' THEN
    IF v_pos.organizational_scope = 'division' AND v_prof.division_id IS DISTINCT FROM v_pos.division_id THEN
      RAISE EXCEPTION 'Assigned officer does not belong to the position division';
    END IF;
    IF v_pos.organizational_scope = 'depot' AND v_prof.depot_id IS DISTINCT FROM v_pos.depot_id THEN
      RAISE EXCEPTION 'Assigned officer does not belong to the position depot';
    END IF;
  END IF;

  IF NEW.assignment_status IN ('inactive', 'replaced') AND NEW.ended_at IS NULL THEN
    NEW.ended_at := now();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_officer_assignments_integrity ON public.officer_assignments;
CREATE TRIGGER trg_officer_assignments_integrity
  BEFORE INSERT OR UPDATE ON public.officer_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_officer_assignment_integrity();

-- -----------------------------------------------------------------------------
-- 6. APPROVAL HIERARCHY RULES (`public.approval_hierarchy_rules`)
--    Scope-aware approval routing with optional explicit approving officer.
--    Integrates directly with `resolve_self_registration_routing`.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.approval_hierarchy_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_name text NOT NULL
    CHECK (char_length(trim(rule_name)) >= 2),
  target_role_id uuid NOT NULL
    REFERENCES public.roles(id) ON DELETE RESTRICT,
  approver_role_id uuid NOT NULL
    REFERENCES public.roles(id) ON DELETE RESTRICT,
  organizational_scope text NOT NULL
    CHECK (organizational_scope IN ('corporation', 'division', 'depot')),
  division_id uuid
    REFERENCES public.divisions(id) ON DELETE RESTRICT,
  depot_id uuid
    REFERENCES public.depots(id) ON DELETE RESTRICT,
  assigned_approver_profile_id uuid
    REFERENCES public.profiles(id) ON DELETE SET NULL,
  priority integer NOT NULL DEFAULT 10
    CHECK (priority >= 1 AND priority <= 100),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  created_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_approval_hierarchy_rules_lookup
  ON public.approval_hierarchy_rules (target_role_id, status, priority);

CREATE INDEX IF NOT EXISTS idx_approval_hierarchy_rules_division
  ON public.approval_hierarchy_rules (division_id);

CREATE INDEX IF NOT EXISTS idx_approval_hierarchy_rules_depot
  ON public.approval_hierarchy_rules (depot_id);

DROP TRIGGER IF EXISTS trg_approval_hierarchy_rules_updated_at ON public.approval_hierarchy_rules;
CREATE TRIGGER trg_approval_hierarchy_rules_updated_at
  BEFORE UPDATE ON public.approval_hierarchy_rules
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.enforce_approval_rule_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_depot_div uuid;
  v_approver_prof public.profiles%ROWTYPE;
  v_approver_role public.roles%ROWTYPE;
BEGIN
  NEW.rule_name := trim(NEW.rule_name);

  IF NEW.organizational_scope = 'corporation' THEN
    NEW.division_id := NULL;
    NEW.depot_id := NULL;
  ELSIF NEW.organizational_scope = 'division' THEN
    NEW.depot_id := NULL;
  ELSE
    IF NEW.depot_id IS NOT NULL THEN
      SELECT d.division_id INTO v_depot_div
      FROM public.depots d
      WHERE d.id = NEW.depot_id;
      IF v_depot_div IS NULL THEN
        RAISE EXCEPTION 'Referenced depot does not exist';
      END IF;
      NEW.division_id := v_depot_div;
    END IF;
  END IF;

  -- Validate explicit assigned approver profile when provided
  IF NEW.assigned_approver_profile_id IS NOT NULL THEN
    SELECT * INTO v_approver_prof
    FROM public.profiles
    WHERE id = NEW.assigned_approver_profile_id;

    IF v_approver_prof.id IS NULL THEN
      RAISE EXCEPTION 'Assigned approving officer profile does not exist';
    END IF;

    SELECT * INTO v_approver_role
    FROM public.roles
    WHERE id = v_approver_prof.role_id;

    IF v_approver_role.code IN ('driver', 'conductor') THEN
      RAISE EXCEPTION 'Drivers and Conductors cannot be assigned as approving officers';
    END IF;

    IF NEW.status = 'active' AND v_approver_prof.status <> 'active' THEN
      RAISE EXCEPTION 'Assigned approving officer must have an active account';
    END IF;

    IF NEW.division_id IS NOT NULL
       AND v_approver_role.scope_level <> 'corporation'
       AND v_approver_prof.division_id IS DISTINCT FROM NEW.division_id
    THEN
      RAISE EXCEPTION 'Assigned approving officer is outside the rule division scope';
    END IF;

    IF NEW.depot_id IS NOT NULL
       AND v_approver_role.scope_level IN ('depot', 'crew')
       AND v_approver_prof.depot_id IS DISTINCT FROM NEW.depot_id
    THEN
      RAISE EXCEPTION 'Assigned approving officer is outside the rule depot scope';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_approval_hierarchy_rules_integrity ON public.approval_hierarchy_rules;
CREATE TRIGGER trg_approval_hierarchy_rules_integrity
  BEFORE INSERT OR UPDATE ON public.approval_hierarchy_rules
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_approval_rule_integrity();

-- -----------------------------------------------------------------------------
-- 7. IMPORT HISTORY (`public.organization_import_logs`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.organization_import_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  import_type text NOT NULL
    CHECK (import_type IN ('divisions', 'depots', 'departments', 'designations', 'positions')),
  file_name text NOT NULL,
  uploaded_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  division_id uuid
    REFERENCES public.divisions(id) ON DELETE SET NULL,
  depot_id uuid
    REFERENCES public.depots(id) ON DELETE SET NULL,
  total_rows integer NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  valid_rows integer NOT NULL DEFAULT 0 CHECK (valid_rows >= 0),
  inserted_rows integer NOT NULL DEFAULT 0 CHECK (inserted_rows >= 0),
  skipped_duplicates integer NOT NULL DEFAULT 0 CHECK (skipped_duplicates >= 0),
  failed_rows integer NOT NULL DEFAULT 0 CHECK (failed_rows >= 0),
  status text NOT NULL DEFAULT 'completed'
    CHECK (status IN ('completed', 'completed_with_errors', 'failed')),
  error_summary jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_org_import_logs_created
  ON public.organization_import_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_org_import_logs_uploaded_by
  ON public.organization_import_logs (uploaded_by);

-- -----------------------------------------------------------------------------
-- 8. SAFELY EXTEND `public.audit_logs` CONSTRAINTS & ADD ORG AUDIT TRIGGERS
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
        'invitation_resent',
        'password_reset_initiated',
        'permission_updated',
        'bus_created',
        'bus_updated',
        'trip_created',
        'trip_updated',
        'status_changed',
        'organization_updated',
        'setup_wizard_updated',
        'setup_wizard_completed',
        'division_created',
        'division_updated',
        'depot_created',
        'depot_updated',
        'department_created',
        'department_updated',
        'designation_created',
        'designation_updated',
        'position_created',
        'position_updated',
        'officer_assigned',
        'officer_replaced',
        'officer_deactivated',
        'approval_rule_updated',
        'csv_import_completed'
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
        'organization',
        'division',
        'depot',
        'department',
        'designation',
        'position',
        'officer_assignment',
        'approval_hierarchy',
        'import_job',
        'bus',
        'bus_stand',
        'route',
        'route_stop',
        'trip'
      )
    );

-- Automatic Audit Trigger for Divisions
CREATE OR REPLACE FUNCTION public.audit_divisions_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_audit_log(
      auth.uid(), NEW.id, NULL, 'division_created', 'division', NEW.id,
      jsonb_build_object('code', NEW.code, 'name', NEW.name, 'status', NEW.status)
    );
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM public.write_audit_log(
      auth.uid(), NEW.id, NULL,
      CASE WHEN OLD.status IS DISTINCT FROM NEW.status THEN 'status_changed' ELSE 'division_updated' END,
      'division', NEW.id,
      jsonb_build_object('code', NEW.code, 'name', NEW.name, 'previous_status', OLD.status, 'new_status', NEW.status)
    );
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_divisions_changes ON public.divisions;
CREATE TRIGGER trg_audit_divisions_changes
  AFTER INSERT OR UPDATE ON public.divisions
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_divisions_changes();

-- Automatic Audit Trigger for Depots
CREATE OR REPLACE FUNCTION public.audit_depots_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_audit_log(
      auth.uid(), NEW.division_id, NEW.id, 'depot_created', 'depot', NEW.id,
      jsonb_build_object('code', NEW.code, 'name', NEW.name, 'status', NEW.status)
    );
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM public.write_audit_log(
      auth.uid(), NEW.division_id, NEW.id,
      CASE WHEN OLD.status IS DISTINCT FROM NEW.status THEN 'status_changed' ELSE 'depot_updated' END,
      'depot', NEW.id,
      jsonb_build_object('code', NEW.code, 'name', NEW.name, 'previous_status', OLD.status, 'new_status', NEW.status)
    );
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_depots_changes ON public.depots;
CREATE TRIGGER trg_audit_depots_changes
  AFTER INSERT OR UPDATE ON public.depots
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_depots_changes();

-- Automatic Audit Trigger for Departments
CREATE OR REPLACE FUNCTION public.audit_departments_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_audit_log(
      COALESCE(auth.uid(), NEW.created_by), NULL, NULL, 'department_created', 'department', NEW.id,
      jsonb_build_object('code', NEW.code, 'name', NEW.name, 'scope', NEW.organizational_scope)
    );
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM public.write_audit_log(
      auth.uid(), NULL, NULL, 'department_updated', 'department', NEW.id,
      jsonb_build_object('code', NEW.code, 'name', NEW.name, 'previous_status', OLD.status, 'new_status', NEW.status)
    );
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_departments_changes ON public.departments;
CREATE TRIGGER trg_audit_departments_changes
  AFTER INSERT OR UPDATE ON public.departments
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_departments_changes();

-- -----------------------------------------------------------------------------
-- 9. ENHANCED AUTOMATIC APPROVAL ROUTING (`resolve_self_registration_routing`)
--    Checks explicit active `approval_hierarchy_rules` first (depot override ->
--    division override -> global rule), then falls back to `role_approval_permissions`.
--    NEVER auto-approves if an approver is missing or inactive!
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
  v_rule_approver_role_id uuid;
BEGIN
  SELECT * INTO v_target_role
  FROM public.roles
  WHERE id = p_target_role_id;

  IF v_target_role.id IS NULL OR v_target_role.code = 'corporation' THEN
    RETURN;
  END IF;

  -- Step A: Check explicit active approval_hierarchy_rules with assigned active officer
  SELECT
    ap.id,
    ar.name
  INTO v_approver_id, v_approver_role_name
  FROM public.approval_hierarchy_rules ahr
  JOIN public.profiles ap ON ap.id = ahr.assigned_approver_profile_id
  JOIN public.roles ar ON ar.id = ap.role_id
  LEFT JOIN public.divisions ad ON ad.id = ap.division_id
  LEFT JOIN public.depots adep ON adep.id = ap.depot_id
  WHERE ahr.status = 'active'
    AND ahr.target_role_id = p_target_role_id
    AND ahr.assigned_approver_profile_id IS NOT NULL
    AND ap.status = 'active'
    AND (
      ar.scope_level = 'corporation'
      OR (ar.scope_level = 'division' AND ad.status = 'active')
      OR (ar.scope_level IN ('depot', 'crew') AND ad.status = 'active' AND adep.status = 'active')
    )
    AND (
      (ahr.depot_id IS NOT NULL AND ahr.depot_id = p_depot_id)
      OR (ahr.depot_id IS NULL AND ahr.division_id IS NOT NULL AND ahr.division_id = p_division_id)
      OR (ahr.depot_id IS NULL AND ahr.division_id IS NULL AND ahr.organizational_scope = 'corporation' AND v_target_role.scope_level = 'division')
    )
  ORDER BY
    CASE
      WHEN ahr.depot_id IS NOT NULL THEN 1
      WHEN ahr.division_id IS NOT NULL THEN 2
      ELSE 3
    END ASC,
    ahr.priority ASC,
    ahr.created_at ASC
  LIMIT 1;

  -- Step B: Check explicit active approval_hierarchy_rules by approver_role_id in exact scope
  IF v_approver_id IS NULL THEN
    SELECT
      ap.id,
      ar.name
    INTO v_approver_id, v_approver_role_name
    FROM public.approval_hierarchy_rules ahr
    JOIN public.profiles ap ON ap.role_id = ahr.approver_role_id
    JOIN public.roles ar ON ar.id = ap.role_id
    LEFT JOIN public.divisions ad ON ad.id = ap.division_id
    LEFT JOIN public.depots adep ON adep.id = ap.depot_id
    WHERE ahr.status = 'active'
      AND ahr.target_role_id = p_target_role_id
      AND ahr.assigned_approver_profile_id IS NULL
      AND ap.status = 'active'
      AND (
        ar.scope_level = 'corporation'
        OR (ar.scope_level = 'division' AND ad.status = 'active')
        OR (ar.scope_level IN ('depot', 'crew') AND ad.status = 'active' AND adep.status = 'active')
      )
      AND (
        (
          ahr.organizational_scope = 'depot'
          AND p_depot_id IS NOT NULL
          AND (ahr.depot_id IS NULL OR ahr.depot_id = p_depot_id)
          AND (ahr.division_id IS NULL OR ahr.division_id = p_division_id)
          AND ap.depot_id = p_depot_id
          AND ap.division_id = p_division_id
        )
        OR (
          ahr.organizational_scope = 'division'
          AND p_division_id IS NOT NULL
          AND (ahr.division_id IS NULL OR ahr.division_id = p_division_id)
          AND ap.division_id = p_division_id
        )
        OR (
          ahr.organizational_scope = 'corporation'
          AND ar.scope_level = 'corporation'
          AND v_target_role.scope_level = 'division'
        )
      )
    ORDER BY
      CASE
        WHEN ahr.depot_id IS NOT NULL THEN 1
        WHEN ahr.division_id IS NOT NULL THEN 2
        ELSE 3
      END ASC,
      ahr.priority ASC,
      ap.created_at ASC
    LIMIT 1;
  END IF;

  -- Determine expected approver role name (from approval_hierarchy_rules first, then role_approval_permissions)
  SELECT ar.name, ahr.approver_role_id
    INTO v_expected_role_name, v_rule_approver_role_id
  FROM public.approval_hierarchy_rules ahr
  JOIN public.roles ar ON ar.id = ahr.approver_role_id
  WHERE ahr.status = 'active'
    AND ahr.target_role_id = p_target_role_id
    AND (
      (ahr.depot_id IS NOT NULL AND ahr.depot_id = p_depot_id)
      OR (ahr.depot_id IS NULL AND ahr.division_id IS NOT NULL AND ahr.division_id = p_division_id)
      OR (ahr.depot_id IS NULL AND ahr.division_id IS NULL)
    )
  ORDER BY
    CASE
      WHEN ahr.depot_id IS NOT NULL THEN 1
      WHEN ahr.division_id IS NOT NULL THEN 2
      ELSE 3
    END ASC,
    ahr.priority ASC
  LIMIT 1;

  IF v_expected_role_name IS NULL THEN
    SELECT ar.name
      INTO v_expected_role_name
    FROM public.role_approval_permissions rap
    JOIN public.roles ar ON ar.id = rap.approver_role_id
    WHERE rap.target_role_id = p_target_role_id
      AND rap.allowed = true
      AND (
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
  END IF;

  -- Step C: Fall back to canonical `role_approval_permissions` if no explicit rule matched an active approver
  IF v_approver_id IS NULL THEN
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
  END IF;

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

-- -----------------------------------------------------------------------------
-- 10. UPDATE `get_public_registration_directory()` TO USE CONFIGURED DEPARTMENTS
--     (while keeping backward-compatible defaults if departments table is empty)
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
  v_departments jsonb;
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

  SELECT COALESCE(
    jsonb_agg(dept.name ORDER BY dept.name ASC),
    '[]'::jsonb
  )
  INTO v_departments
  FROM public.departments dept
  WHERE dept.status = 'active';

  IF jsonb_array_length(v_departments) = 0 THEN
    v_departments := jsonb_build_array(
      'Operations & Scheduling',
      'Traffic Control & Dispatch',
      'Running Crew (Driver / Conductor)',
      'Depot Administration',
      'Division Administration',
      'Mechanical & Workshop',
      'Safety, Security & Vigilance',
      'Accounts & Audit'
    );
  END IF;

  RETURN jsonb_build_object(
    'roles', v_roles,
    'divisions', v_divisions,
    'depots', v_depots,
    'departments', v_departments
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 11. VALIDATED CORPORATION SETUP COMPLETION RPC
--     Never marks setup complete if required organizational records are missing.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_organization_setup()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org public.organization_settings%ROWTYPE;
  v_active_divisions integer;
  v_active_depots integer;
  v_active_departments integer;
  v_active_designations integer;
  v_active_approval_rules integer;
  v_active_role_approvals integer;
  v_missing text[] := ARRAY[]::text[];
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_staff() OR public.get_my_role_code() <> 'corporation' THEN
    RAISE EXCEPTION 'Only an active Corporation Administrator may complete organization setup';
  END IF;

  SELECT * INTO v_org
  FROM public.organization_settings
  WHERE singleton_key = 'MSRTC_PRIMARY';

  IF v_org.id IS NULL OR char_length(trim(COALESCE(v_org.organization_name, ''))) < 2 THEN
    v_missing := array_append(v_missing, 'Organization details (name)');
  END IF;

  SELECT count(*) INTO v_active_divisions
  FROM public.divisions WHERE status = 'active';
  IF v_active_divisions < 1 THEN
    v_missing := array_append(v_missing, 'At least 1 active division');
  END IF;

  SELECT count(*) INTO v_active_depots
  FROM public.depots dep
  JOIN public.divisions d ON d.id = dep.division_id
  WHERE dep.status = 'active' AND d.status = 'active';
  IF v_active_depots < 1 THEN
    v_missing := array_append(v_missing, 'At least 1 active depot under an active division');
  END IF;

  SELECT count(*) INTO v_active_departments
  FROM public.departments WHERE status = 'active';
  IF v_active_departments < 1 THEN
    v_missing := array_append(v_missing, 'At least 1 active department');
  END IF;

  SELECT count(*) INTO v_active_designations
  FROM public.designations des
  JOIN public.roles r ON r.id = des.role_id
  WHERE des.status = 'active' AND r.code <> 'corporation';
  IF v_active_designations < 1 THEN
    v_missing := array_append(v_missing, 'At least 1 active staff designation');
  END IF;

  SELECT count(*) INTO v_active_approval_rules
  FROM public.approval_hierarchy_rules WHERE status = 'active';
  SELECT count(*) INTO v_active_role_approvals
  FROM public.role_approval_permissions WHERE allowed = true;
  IF (v_active_approval_rules + v_active_role_approvals) < 1 THEN
    v_missing := array_append(v_missing, 'At least 1 active approval hierarchy rule');
  END IF;

  IF array_length(v_missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot mark organization setup complete. Missing: %', array_to_string(v_missing, '; ');
  END IF;

  UPDATE public.organization_settings
  SET
    setup_completed = true,
    setup_current_step = 8,
    setup_completed_at = now(),
    setup_completed_by = v_uid,
    updated_by = v_uid
  WHERE id = v_org.id;

  PERFORM public.write_audit_log(
    v_uid,
    NULL,
    NULL,
    'setup_wizard_completed',
    'organization',
    v_org.id,
    jsonb_build_object(
      'divisions', v_active_divisions,
      'depots', v_active_depots,
      'departments', v_active_departments,
      'designations', v_active_designations,
      'approval_rules', v_active_approval_rules
    )
  );

  RETURN jsonb_build_object(
    'setup_completed', true,
    'completed_at', now(),
    'counts', jsonb_build_object(
      'divisions', v_active_divisions,
      'depots', v_active_depots,
      'departments', v_active_departments,
      'designations', v_active_designations,
      'approval_rules', v_active_approval_rules
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.complete_organization_setup() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_organization_setup() TO authenticated;

-- -----------------------------------------------------------------------------
-- 12. STRICT ROW LEVEL SECURITY (RLS) & GRANTS ON ALL NEW ORG TABLES
-- -----------------------------------------------------------------------------
ALTER TABLE public.organization_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.designations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizational_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.officer_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_hierarchy_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_import_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON
  public.organization_settings,
  public.departments,
  public.designations,
  public.organizational_positions,
  public.officer_assignments,
  public.approval_hierarchy_rules,
  public.organization_import_logs
FROM anon;

GRANT SELECT, INSERT, UPDATE ON
  public.organization_settings,
  public.departments,
  public.designations,
  public.organizational_positions,
  public.officer_assignments,
  public.approval_hierarchy_rules
TO authenticated;

GRANT SELECT, INSERT ON public.organization_import_logs TO authenticated;

-- organization_settings policies
DROP POLICY IF EXISTS org_settings_select_active_staff ON public.organization_settings;
CREATE POLICY org_settings_select_active_staff
  ON public.organization_settings
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS org_settings_insert_corporation ON public.organization_settings;
CREATE POLICY org_settings_insert_corporation
  ON public.organization_settings
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_staff() AND public.get_my_role_code() = 'corporation');

DROP POLICY IF EXISTS org_settings_update_corporation ON public.organization_settings;
CREATE POLICY org_settings_update_corporation
  ON public.organization_settings
  FOR UPDATE TO authenticated
  USING (public.is_active_staff() AND public.get_my_role_code() = 'corporation')
  WITH CHECK (public.is_active_staff() AND public.get_my_role_code() = 'corporation');

-- departments policies
DROP POLICY IF EXISTS departments_select_active_staff ON public.departments;
CREATE POLICY departments_select_active_staff
  ON public.departments
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS departments_insert_corporation ON public.departments;
CREATE POLICY departments_insert_corporation
  ON public.departments
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_staff() AND public.get_my_role_code() = 'corporation');

DROP POLICY IF EXISTS departments_update_corporation ON public.departments;
CREATE POLICY departments_update_corporation
  ON public.departments
  FOR UPDATE TO authenticated
  USING (public.is_active_staff() AND public.get_my_role_code() = 'corporation')
  WITH CHECK (public.is_active_staff() AND public.get_my_role_code() = 'corporation');

-- designations policies
DROP POLICY IF EXISTS designations_select_active_staff ON public.designations;
CREATE POLICY designations_select_active_staff
  ON public.designations
  FOR SELECT TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS designations_insert_corporation ON public.designations;
CREATE POLICY designations_insert_corporation
  ON public.designations
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_staff() AND public.get_my_role_code() = 'corporation');

DROP POLICY IF EXISTS designations_update_corporation ON public.designations;
CREATE POLICY designations_update_corporation
  ON public.designations
  FOR UPDATE TO authenticated
  USING (public.is_active_staff() AND public.get_my_role_code() = 'corporation')
  WITH CHECK (public.is_active_staff() AND public.get_my_role_code() = 'corporation');

-- organizational_positions policies (corporation all; division own division depot positions; depot read own)
DROP POLICY IF EXISTS org_positions_select_scoped ON public.organizational_positions;
CREATE POLICY org_positions_select_scoped
  ON public.organizational_positions
  FOR SELECT TO authenticated
  USING (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR organizational_scope = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND division_id = public.get_my_division_id()
      )
      OR (
        public.get_my_role_code() IN ('depot_manager', 'depot_operations', 'traffic_operations', 'traffic_controller')
        AND (
          depot_id = public.get_my_depot_id()
          OR (organizational_scope = 'division' AND division_id = public.get_my_division_id())
        )
      )
    )
  );

DROP POLICY IF EXISTS org_positions_insert_scoped ON public.organizational_positions;
CREATE POLICY org_positions_insert_scoped
  ON public.organizational_positions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND organizational_scope = 'depot'
        AND division_id = public.get_my_division_id()
      )
    )
  );

DROP POLICY IF EXISTS org_positions_update_scoped ON public.organizational_positions;
CREATE POLICY org_positions_update_scoped
  ON public.organizational_positions
  FOR UPDATE TO authenticated
  USING (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND organizational_scope = 'depot'
        AND division_id = public.get_my_division_id()
      )
    )
  )
  WITH CHECK (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND organizational_scope = 'depot'
        AND division_id = public.get_my_division_id()
      )
    )
  );

-- officer_assignments policies (strict hierarchical scope & no self-assignment escalation)
DROP POLICY IF EXISTS officer_assignments_select_scoped ON public.officer_assignments;
CREATE POLICY officer_assignments_select_scoped
  ON public.officer_assignments
  FOR SELECT TO authenticated
  USING (
    public.is_active_staff()
    AND (
      profile_id = auth.uid()
      OR public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND division_id = public.get_my_division_id()
      )
      OR (
        public.get_my_role_code() IN ('depot_manager', 'depot_operations', 'traffic_operations', 'traffic_controller')
        AND depot_id = public.get_my_depot_id()
      )
    )
  );

DROP POLICY IF EXISTS officer_assignments_insert_scoped ON public.officer_assignments;
CREATE POLICY officer_assignments_insert_scoped
  ON public.officer_assignments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND profile_id <> auth.uid()
        AND division_id = public.get_my_division_id()
        AND depot_id IS NOT NULL
      )
    )
  );

DROP POLICY IF EXISTS officer_assignments_update_scoped ON public.officer_assignments;
CREATE POLICY officer_assignments_update_scoped
  ON public.officer_assignments
  FOR UPDATE TO authenticated
  USING (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND profile_id <> auth.uid()
        AND division_id = public.get_my_division_id()
        AND depot_id IS NOT NULL
      )
    )
  )
  WITH CHECK (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND profile_id <> auth.uid()
        AND division_id = public.get_my_division_id()
        AND depot_id IS NOT NULL
      )
    )
  );

-- approval_hierarchy_rules policies
DROP POLICY IF EXISTS approval_rules_select_scoped ON public.approval_hierarchy_rules;
CREATE POLICY approval_rules_select_scoped
  ON public.approval_hierarchy_rules
  FOR SELECT TO authenticated
  USING (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (division_id IS NULL AND depot_id IS NULL)
      OR (
        public.get_my_role_code() = 'division'
        AND division_id = public.get_my_division_id()
      )
      OR (
        public.get_my_role_code() IN ('depot_manager', 'depot_operations', 'traffic_operations')
        AND (
          depot_id = public.get_my_depot_id()
          OR (depot_id IS NULL AND division_id = public.get_my_division_id())
        )
      )
    )
  );

DROP POLICY IF EXISTS approval_rules_insert_scoped ON public.approval_hierarchy_rules;
CREATE POLICY approval_rules_insert_scoped
  ON public.approval_hierarchy_rules
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND organizational_scope = 'depot'
        AND division_id = public.get_my_division_id()
      )
    )
  );

DROP POLICY IF EXISTS approval_rules_update_scoped ON public.approval_hierarchy_rules;
CREATE POLICY approval_rules_update_scoped
  ON public.approval_hierarchy_rules
  FOR UPDATE TO authenticated
  USING (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND organizational_scope = 'depot'
        AND division_id = public.get_my_division_id()
      )
    )
  )
  WITH CHECK (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND organizational_scope = 'depot'
        AND division_id = public.get_my_division_id()
      )
    )
  );

-- organization_import_logs policies (append-only)
DROP POLICY IF EXISTS org_import_logs_select_scoped ON public.organization_import_logs;
CREATE POLICY org_import_logs_select_scoped
  ON public.organization_import_logs
  FOR SELECT TO authenticated
  USING (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR uploaded_by = auth.uid()
      OR (
        public.get_my_role_code() = 'division'
        AND division_id = public.get_my_division_id()
      )
    )
  );

DROP POLICY IF EXISTS org_import_logs_insert_scoped ON public.organization_import_logs;
CREATE POLICY org_import_logs_insert_scoped
  ON public.organization_import_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_staff()
    AND uploaded_by = auth.uid()
    AND public.get_my_role_code() IN ('corporation', 'division')
  );

-- Refresh Supabase PostgREST schema cache
NOTIFY pgrst, 'reload schema';
