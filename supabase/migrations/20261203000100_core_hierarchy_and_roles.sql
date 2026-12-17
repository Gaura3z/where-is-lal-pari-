-- =============================================================================
-- WHERE IS MY LAL PARI — PHASE 2B
-- Migration 001: Core Organizational Hierarchy, Staff Roles, and Profiles
--
-- Hierarchy:
--   MSRTC Corporation -> Divisions -> Depots -> Employees (profiles)
--
-- Security:
--   - Profiles connect 1:1 to auth.users(id).
--   - Passwords are NEVER stored in public.profiles (managed by Supabase Auth).
--   - Roles are strictly database-controlled; users cannot self-select roles.
--   - Division and depot organizational integrity is enforced at the DB level.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- Shared timestamp maintenance trigger
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. ROLES (Canonical 8 MSRTC Staff Roles)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE
    CHECK (
      code IN (
        'corporation',
        'division',
        'depot_operations',
        'depot_manager',
        'traffic_operations',
        'traffic_controller',
        'driver',
        'conductor'
      )
    ),
  name text NOT NULL UNIQUE,
  scope_level text NOT NULL
    CHECK (scope_level IN ('corporation', 'division', 'depot', 'crew')),
  portal_group text NOT NULL
    CHECK (portal_group IN ('admin', 'operations', 'crew')),
  description text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_roles_updated_at
  BEFORE UPDATE ON public.roles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Seed the 8 canonical system roles (idempotent)
INSERT INTO public.roles (code, name, scope_level, portal_group, description)
VALUES
  (
    'corporation',
    'Corporation Administrator',
    'corporation',
    'admin',
    'MSRTC corporation-level authorized access across divisions and depots.'
  ),
  (
    'division',
    'Division Officer',
    'division',
    'admin',
    'Division-level authorized access limited to the assigned division and its depots.'
  ),
  (
    'depot_manager',
    'Depot Manager',
    'depot',
    'admin',
    'Depot leadership access limited to the assigned depot, staff, buses, and trips.'
  ),
  (
    'depot_operations',
    'Depot Operations',
    'depot',
    'operations',
    'Operational management of depot buses, routes, and daily scheduled trips.'
  ),
  (
    'traffic_operations',
    'Traffic Operations',
    'depot',
    'operations',
    'Route, stop sequence, and daily schedule coordination within the assigned depot.'
  ),
  (
    'traffic_controller',
    'Traffic Controller',
    'depot',
    'operations',
    'Stand departure/arrival dispatch control for scheduled trips at the assigned depot.'
  ),
  (
    'driver',
    'Driver',
    'crew',
    'crew',
    'Field crew access limited to own profile and assigned date-specific trips.'
  ),
  (
    'conductor',
    'Conductor',
    'crew',
    'crew',
    'Field crew access limited to own profile and assigned date-specific trips.'
  )
ON CONFLICT (code) DO UPDATE
SET
  name = EXCLUDED.name,
  scope_level = EXCLUDED.scope_level,
  portal_group = EXCLUDED.portal_group,
  description = EXCLUDED.description;

-- -----------------------------------------------------------------------------
-- 2. DIVISIONS (Directly under MSRTC Corporation)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.divisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE
    CHECK (char_length(trim(code)) >= 2),
  name text NOT NULL UNIQUE
    CHECK (char_length(trim(name)) >= 2),
  region text,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_divisions_status
  ON public.divisions (status);

CREATE TRIGGER trg_divisions_updated_at
  BEFORE UPDATE ON public.divisions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. DEPOTS (Each depot belongs strictly to one division)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.depots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  division_id uuid NOT NULL
    REFERENCES public.divisions(id) ON DELETE RESTRICT,
  code text NOT NULL UNIQUE
    CHECK (char_length(trim(code)) >= 2),
  name text NOT NULL
    CHECK (char_length(trim(name)) >= 2),
  city text NOT NULL,
  district text,
  state text NOT NULL DEFAULT 'Maharashtra',
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_depots_division_name UNIQUE (division_id, name)
);

CREATE INDEX IF NOT EXISTS idx_depots_division_id
  ON public.depots (division_id);

CREATE INDEX IF NOT EXISTS idx_depots_status
  ON public.depots (status);

CREATE TRIGGER trg_depots_updated_at
  BEFORE UPDATE ON public.depots
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. PROFILES (Authorized MSRTC Employees linked 1:1 to auth.users)
--    Passwords are NEVER stored here; Supabase Auth manages credentials.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY
    REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL
    CHECK (char_length(trim(full_name)) >= 2),
  employee_code text NOT NULL UNIQUE
    CHECK (char_length(trim(employee_code)) >= 2),
  phone text,
  role_id uuid NOT NULL
    REFERENCES public.roles(id) ON DELETE RESTRICT,
  division_id uuid
    REFERENCES public.divisions(id) ON DELETE RESTRICT,
  depot_id uuid
    REFERENCES public.depots(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role_id
  ON public.profiles (role_id);

CREATE INDEX IF NOT EXISTS idx_profiles_division_id
  ON public.profiles (division_id);

CREATE INDEX IF NOT EXISTS idx_profiles_depot_id
  ON public.profiles (depot_id);

CREATE INDEX IF NOT EXISTS idx_profiles_status
  ON public.profiles (status);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Enforce strict organizational scope integrity on profiles
--   - corporation role: division_id IS NULL and depot_id IS NULL
--   - division role:    division_id IS NOT NULL and depot_id IS NULL
--   - depot/crew roles: division_id IS NOT NULL, depot_id IS NOT NULL,
--                       and depot.division_id MUST equal profile.division_id
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_profile_hierarchy_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_role_scope text;
  v_role_code text;
  v_depot_division_id uuid;
BEGIN
  SELECT r.scope_level, r.code
    INTO v_role_scope, v_role_code
  FROM public.roles r
  WHERE r.id = NEW.role_id;

  IF v_role_scope IS NULL THEN
    RAISE EXCEPTION 'Invalid role_id supplied for profile %', NEW.id;
  END IF;

  IF v_role_scope = 'corporation' THEN
    IF NEW.division_id IS NOT NULL OR NEW.depot_id IS NOT NULL THEN
      RAISE EXCEPTION 'Corporation role (%) must not be scoped to a single division or depot', v_role_code;
    END IF;
  ELSIF v_role_scope = 'division' THEN
    IF NEW.division_id IS NULL THEN
      RAISE EXCEPTION 'Division role (%) requires a division_id', v_role_code;
    END IF;
    IF NEW.depot_id IS NOT NULL THEN
      RAISE EXCEPTION 'Division role (%) must not be scoped to a single depot_id', v_role_code;
    END IF;
  ELSE
    -- depot or crew scope
    IF NEW.depot_id IS NULL THEN
      RAISE EXCEPTION 'Role (%) requires a depot_id', v_role_code;
    END IF;

    SELECT d.division_id
      INTO v_depot_division_id
    FROM public.depots d
    WHERE d.id = NEW.depot_id;

    IF v_depot_division_id IS NULL THEN
      RAISE EXCEPTION 'Referenced depot_id % does not exist', NEW.depot_id;
    END IF;

    IF NEW.division_id IS NULL THEN
      NEW.division_id := v_depot_division_id;
    ELSIF NEW.division_id <> v_depot_division_id THEN
      RAISE EXCEPTION 'Profile division_id (%) does not match depot division_id (%)',
        NEW.division_id, v_depot_division_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_profiles_enforce_hierarchy
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_profile_hierarchy_scope();
