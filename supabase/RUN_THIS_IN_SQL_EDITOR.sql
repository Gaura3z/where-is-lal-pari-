-- =============================================================================
-- WHERE IS MY LAL PARI — FULL IDEMPOTENT SQL SETUP (Safe to re-run anytime)
-- Paste the ENTIRE contents of this file into Supabase SQL Editor and click Run.
-- Includes ALL 9 migrations (001–009) with idempotent triggers/policies.
-- =============================================================================

-- >>> BEGIN supabase/migrations/20261203000100_core_hierarchy_and_roles.sql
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

DROP TRIGGER IF EXISTS trg_roles_updated_at ON public.roles;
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

DROP TRIGGER IF EXISTS trg_divisions_updated_at ON public.divisions;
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

DROP TRIGGER IF EXISTS trg_depots_updated_at ON public.depots;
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

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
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

DROP TRIGGER IF EXISTS trg_profiles_enforce_hierarchy ON public.profiles;
CREATE TRIGGER trg_profiles_enforce_hierarchy
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_profile_hierarchy_scope();
-- <<< END supabase/migrations/20261203000100_core_hierarchy_and_roles.sql

-- >>> BEGIN supabase/migrations/20261203000200_fleet_routes_and_trips.sql
-- =============================================================================
-- WHERE IS MY LAL PARI — PHASE 2B
-- Migration 002: Configurable Bus Types, Buses, Bus Stands, Routes,
--                Route Stops, and Date-Specific Trips
--
-- Rules enforced:
--   - Bus types are stored as configurable database records, not hardcoded.
--   - Routes connect source and destination bus stands with ordered stops.
--   - Trips are DATE-SPECIFIC scheduled services with immutable UUID identity.
--   - Bus registration number is NEVER used as trip identity.
--   - A single bus can be assigned to different trips across different dates.
--   - Cross-depot bus/route/crew mismatches are blocked at the DB level.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. BUS_TYPES (Configurable bus categories)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bus_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE
    CHECK (char_length(trim(code)) >= 2),
  name text NOT NULL UNIQUE
    CHECK (char_length(trim(name)) >= 2),
  description text,
  default_capacity integer NOT NULL
    CHECK (default_capacity > 0 AND default_capacity <= 120),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bus_types_is_active
  ON public.bus_types (is_active);

DROP TRIGGER IF EXISTS trg_bus_types_updated_at ON public.bus_types;
CREATE TRIGGER trg_bus_types_updated_at
  BEFORE UPDATE ON public.bus_types
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. BUSES (Fleet belonging to a specific depot)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.buses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_number text NOT NULL UNIQUE
    CHECK (
      char_length(trim(registration_number)) >= 4
      AND registration_number = upper(trim(registration_number))
    ),
  bus_type_id uuid NOT NULL
    REFERENCES public.bus_types(id) ON DELETE RESTRICT,
  capacity integer NOT NULL
    CHECK (capacity > 0 AND capacity <= 120),
  depot_id uuid NOT NULL
    REFERENCES public.depots(id) ON DELETE RESTRICT,
  operational_status text NOT NULL DEFAULT 'active'
    CHECK (operational_status IN ('active', 'maintenance', 'out_of_service', 'retired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_buses_depot_id
  ON public.buses (depot_id);

CREATE INDEX IF NOT EXISTS idx_buses_bus_type_id
  ON public.buses (bus_type_id);

CREATE INDEX IF NOT EXISTS idx_buses_operational_status
  ON public.buses (operational_status);

CREATE INDEX IF NOT EXISTS idx_buses_depot_status
  ON public.buses (depot_id, operational_status);

DROP TRIGGER IF EXISTS trg_buses_updated_at ON public.buses;
CREATE TRIGGER trg_buses_updated_at
  BEFORE UPDATE ON public.buses
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. BUS_STANDS (Physical boarding, intermediate, and destination stands)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bus_stands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE
    CHECK (char_length(trim(code)) >= 2),
  name text NOT NULL
    CHECK (char_length(trim(name)) >= 2),
  city text NOT NULL,
  district text,
  state text NOT NULL DEFAULT 'Maharashtra',
  depot_id uuid
    REFERENCES public.depots(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bus_stands_depot_id
  ON public.bus_stands (depot_id);

CREATE INDEX IF NOT EXISTS idx_bus_stands_city
  ON public.bus_stands (city);

CREATE INDEX IF NOT EXISTS idx_bus_stands_status
  ON public.bus_stands (status);

DROP TRIGGER IF EXISTS trg_bus_stands_updated_at ON public.bus_stands;
CREATE TRIGGER trg_bus_stands_updated_at
  BEFORE UPDATE ON public.bus_stands
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. ROUTES (Source stand -> Destination stand, operated by a depot)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_code text NOT NULL UNIQUE
    CHECK (char_length(trim(route_code)) >= 2),
  route_name text NOT NULL
    CHECK (char_length(trim(route_name)) >= 2),
  source_stand_id uuid NOT NULL
    REFERENCES public.bus_stands(id) ON DELETE RESTRICT,
  destination_stand_id uuid NOT NULL
    REFERENCES public.bus_stands(id) ON DELETE RESTRICT,
  depot_id uuid NOT NULL
    REFERENCES public.depots(id) ON DELETE RESTRICT,
  distance_km numeric(7, 2)
    CHECK (distance_km IS NULL OR distance_km > 0),
  estimated_duration_minutes integer
    CHECK (estimated_duration_minutes IS NULL OR estimated_duration_minutes > 0),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'draft')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_routes_distinct_endpoints
    CHECK (source_stand_id <> destination_stand_id)
);

CREATE INDEX IF NOT EXISTS idx_routes_depot_id
  ON public.routes (depot_id);

CREATE INDEX IF NOT EXISTS idx_routes_source_stand_id
  ON public.routes (source_stand_id);

CREATE INDEX IF NOT EXISTS idx_routes_destination_stand_id
  ON public.routes (destination_stand_id);

CREATE INDEX IF NOT EXISTS idx_routes_source_destination
  ON public.routes (source_stand_id, destination_stand_id);

CREATE INDEX IF NOT EXISTS idx_routes_status
  ON public.routes (status);

DROP TRIGGER IF EXISTS trg_routes_updated_at ON public.routes;
CREATE TRIGGER trg_routes_updated_at
  BEFORE UPDATE ON public.routes
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. ROUTE_STOPS (Ordered intermediate and endpoint stops for each route)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.route_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id uuid NOT NULL
    REFERENCES public.routes(id) ON DELETE CASCADE,
  bus_stand_id uuid NOT NULL
    REFERENCES public.bus_stands(id) ON DELETE RESTRICT,
  stop_sequence integer NOT NULL
    CHECK (stop_sequence > 0),
  distance_from_origin_km numeric(7, 2)
    CHECK (distance_from_origin_km IS NULL OR distance_from_origin_km >= 0),
  scheduled_offset_minutes integer
    CHECK (scheduled_offset_minutes IS NULL OR scheduled_offset_minutes >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_route_stops_route_sequence UNIQUE (route_id, stop_sequence),
  CONSTRAINT uq_route_stops_route_stand UNIQUE (route_id, bus_stand_id)
);

CREATE INDEX IF NOT EXISTS idx_route_stops_route_id
  ON public.route_stops (route_id);

CREATE INDEX IF NOT EXISTS idx_route_stops_bus_stand_id
  ON public.route_stops (bus_stand_id);

DROP TRIGGER IF EXISTS trg_route_stops_updated_at ON public.route_stops;
CREATE TRIGGER trg_route_stops_updated_at
  BEFORE UPDATE ON public.route_stops
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. TRIPS (Date-specific scheduled service)
--    - Primary key `id` (UUID) is the immutable trip identity.
--    - Never uses bus registration number as trip identity.
--    - A single bus can be assigned to different trips on different dates.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_code text NOT NULL
    CHECK (char_length(trim(trip_code)) >= 2),
  route_id uuid NOT NULL
    REFERENCES public.routes(id) ON DELETE RESTRICT,
  depot_id uuid NOT NULL
    REFERENCES public.depots(id) ON DELETE RESTRICT,
  journey_date date NOT NULL,
  bus_id uuid
    REFERENCES public.buses(id) ON DELETE RESTRICT,
  driver_id uuid
    REFERENCES public.profiles(id) ON DELETE RESTRICT,
  conductor_id uuid
    REFERENCES public.profiles(id) ON DELETE RESTRICT,
  scheduled_departure timestamptz NOT NULL,
  scheduled_arrival timestamptz NOT NULL,
  actual_departure timestamptz,
  actual_arrival timestamptz,
  trip_status text NOT NULL DEFAULT 'scheduled'
    CHECK (
      trip_status IN (
        'scheduled',
        'boarding',
        'departed',
        'in_transit',
        'delayed',
        'completed',
        'cancelled'
      )
    ),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_trips_code_per_date UNIQUE (trip_code, journey_date),
  CONSTRAINT chk_trips_scheduled_window
    CHECK (scheduled_arrival > scheduled_departure),
  CONSTRAINT chk_trips_actual_window
    CHECK (
      actual_departure IS NULL
      OR actual_arrival IS NULL
      OR actual_arrival >= actual_departure
    ),
  CONSTRAINT chk_trips_distinct_crew
    CHECK (
      driver_id IS NULL
      OR conductor_id IS NULL
      OR driver_id <> conductor_id
    )
);

CREATE INDEX IF NOT EXISTS idx_trips_route_id
  ON public.trips (route_id);

CREATE INDEX IF NOT EXISTS idx_trips_depot_id
  ON public.trips (depot_id);

CREATE INDEX IF NOT EXISTS idx_trips_journey_date
  ON public.trips (journey_date);

CREATE INDEX IF NOT EXISTS idx_trips_depot_journey_date
  ON public.trips (depot_id, journey_date);

CREATE INDEX IF NOT EXISTS idx_trips_bus_journey_date
  ON public.trips (bus_id, journey_date);

CREATE INDEX IF NOT EXISTS idx_trips_driver_journey_date
  ON public.trips (driver_id, journey_date);

CREATE INDEX IF NOT EXISTS idx_trips_conductor_journey_date
  ON public.trips (conductor_id, journey_date);

CREATE INDEX IF NOT EXISTS idx_trips_status
  ON public.trips (trip_status);

DROP TRIGGER IF EXISTS trg_trips_updated_at ON public.trips;
CREATE TRIGGER trg_trips_updated_at
  BEFORE UPDATE ON public.trips
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Enforce depot & role alignment on trips
--   - Route must belong to the trip's depot.
--   - Assigned bus (if present) must belong to the trip's depot.
--   - Assigned driver (if present) must hold role 'driver' in the trip's depot.
--   - Assigned conductor (if present) must hold role 'conductor' in the trip's depot.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_trip_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_route_depot_id uuid;
  v_bus_depot_id uuid;
  v_driver_role text;
  v_driver_depot_id uuid;
  v_conductor_role text;
  v_conductor_depot_id uuid;
BEGIN
  SELECT r.depot_id
    INTO v_route_depot_id
  FROM public.routes r
  WHERE r.id = NEW.route_id;

  IF v_route_depot_id IS NULL THEN
    RAISE EXCEPTION 'Referenced route_id % does not exist', NEW.route_id;
  END IF;

  IF NEW.depot_id <> v_route_depot_id THEN
    RAISE EXCEPTION 'Trip depot_id (%) must match route depot_id (%)',
      NEW.depot_id, v_route_depot_id;
  END IF;

  IF NEW.bus_id IS NOT NULL THEN
    SELECT b.depot_id
      INTO v_bus_depot_id
    FROM public.buses b
    WHERE b.id = NEW.bus_id;

    IF v_bus_depot_id IS NULL THEN
      RAISE EXCEPTION 'Referenced bus_id % does not exist', NEW.bus_id;
    END IF;

    IF v_bus_depot_id <> NEW.depot_id THEN
      RAISE EXCEPTION 'Assigned bus (%) belongs to depot %, not trip depot %',
        NEW.bus_id, v_bus_depot_id, NEW.depot_id;
    END IF;
  END IF;

  IF NEW.driver_id IS NOT NULL THEN
    SELECT r.code, p.depot_id
      INTO v_driver_role, v_driver_depot_id
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = NEW.driver_id;

    IF v_driver_role IS DISTINCT FROM 'driver' THEN
      RAISE EXCEPTION 'Assigned driver_id (%) must have the driver role', NEW.driver_id;
    END IF;

    IF v_driver_depot_id IS DISTINCT FROM NEW.depot_id THEN
      RAISE EXCEPTION 'Assigned driver (%) does not belong to trip depot %',
        NEW.driver_id, NEW.depot_id;
    END IF;
  END IF;

  IF NEW.conductor_id IS NOT NULL THEN
    SELECT r.code, p.depot_id
      INTO v_conductor_role, v_conductor_depot_id
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = NEW.conductor_id;

    IF v_conductor_role IS DISTINCT FROM 'conductor' THEN
      RAISE EXCEPTION 'Assigned conductor_id (%) must have the conductor role', NEW.conductor_id;
    END IF;

    IF v_conductor_depot_id IS DISTINCT FROM NEW.depot_id THEN
      RAISE EXCEPTION 'Assigned conductor (%) does not belong to trip depot %',
        NEW.conductor_id, NEW.depot_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_trips_enforce_integrity ON public.trips;
CREATE TRIGGER trg_trips_enforce_integrity
  BEFORE INSERT OR UPDATE ON public.trips
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_trip_integrity();
-- <<< END supabase/migrations/20261203000200_fleet_routes_and_trips.sql

-- >>> BEGIN supabase/migrations/20261203000300_audit_logs.sql
-- =============================================================================
-- WHERE IS MY LAL PARI — PHASE 2B
-- Migration 003: Immutable Audit Logs & Automatic Mutation Triggers
--
-- Actions supported:
--   - login
--   - logout
--   - employee_created
--   - employee_updated
--   - employee_deactivated
--   - bus_created
--   - bus_updated
--   - trip_created
--   - trip_updated
--   - status_changed
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  division_id uuid
    REFERENCES public.divisions(id) ON DELETE SET NULL,
  depot_id uuid
    REFERENCES public.depots(id) ON DELETE SET NULL,
  action text NOT NULL
    CHECK (
      action IN (
        'login',
        'logout',
        'employee_created',
        'employee_updated',
        'employee_deactivated',
        'bus_created',
        'bus_updated',
        'trip_created',
        'trip_updated',
        'status_changed'
      )
    ),
  entity_type text NOT NULL
    CHECK (
      entity_type IN (
        'auth',
        'profile',
        'division',
        'depot',
        'bus',
        'bus_stand',
        'route',
        'route_stop',
        'trip'
      )
    ),
  entity_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id
  ON public.audit_logs (user_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_action
  ON public.audit_logs (action);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity
  ON public.audit_logs (entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_division_id
  ON public.audit_logs (division_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_depot_id
  ON public.audit_logs (depot_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
  ON public.audit_logs (created_at DESC);

-- -----------------------------------------------------------------------------
-- Internal helper to insert scoped audit records safely from DB triggers
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.write_audit_log(
  p_user_id uuid,
  p_division_id uuid,
  p_depot_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.audit_logs (
    user_id,
    division_id,
    depot_id,
    action,
    entity_type,
    entity_id,
    metadata
  )
  VALUES (
    p_user_id,
    p_division_id,
    p_depot_id,
    p_action,
    p_entity_type,
    p_entity_id,
    COALESCE(p_metadata, '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.write_audit_log(uuid, uuid, uuid, text, text, uuid, jsonb)
  FROM PUBLIC;

-- -----------------------------------------------------------------------------
-- Safe RPC callable by authenticated staff ONLY for login / logout events
-- Resolves caller user_id, division_id, and depot_id server-side.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_auth_audit_event(
  p_action text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_division_id uuid;
  v_depot_id uuid;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to record audit events';
  END IF;

  IF p_action NOT IN ('login', 'logout') THEN
    RAISE EXCEPTION 'Only login and logout actions are permitted via record_auth_audit_event';
  END IF;

  SELECT p.division_id, p.depot_id
    INTO v_division_id, v_depot_id
  FROM public.profiles p
  WHERE p.id = v_uid;

  PERFORM public.write_audit_log(
    v_uid,
    v_division_id,
    v_depot_id,
    p_action,
    'auth',
    v_uid,
    COALESCE(p_metadata, '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_auth_audit_event(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_auth_audit_event(text, jsonb) TO authenticated;

-- -----------------------------------------------------------------------------
-- Automatic Audit Trigger: PROFILES (employee_created / updated / deactivated)
-- -----------------------------------------------------------------------------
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
      auth.uid(),
      NEW.division_id,
      NEW.depot_id,
      'employee_created',
      'profile',
      NEW.id,
      jsonb_build_object(
        'employee_code', NEW.employee_code,
        'role_id', NEW.role_id,
        'status', NEW.status
      )
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'active' AND NEW.status IN ('inactive', 'suspended') THEN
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
        'new_status', NEW.status,
        'previous_role_id', OLD.role_id,
        'new_role_id', NEW.role_id
      )
    );
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_profiles_changes ON public.profiles;
CREATE TRIGGER trg_audit_profiles_changes
  AFTER INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_profiles_changes();

-- -----------------------------------------------------------------------------
-- Automatic Audit Trigger: BUSES (bus_created / bus_updated / status_changed)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_buses_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_division_id uuid;
  v_action text;
BEGIN
  SELECT d.division_id
    INTO v_division_id
  FROM public.depots d
  WHERE d.id = NEW.depot_id;

  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_audit_log(
      auth.uid(),
      v_division_id,
      NEW.depot_id,
      'bus_created',
      'bus',
      NEW.id,
      jsonb_build_object(
        'registration_number', NEW.registration_number,
        'operational_status', NEW.operational_status
      )
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_action := CASE
      WHEN OLD.operational_status IS DISTINCT FROM NEW.operational_status THEN 'status_changed'
      ELSE 'bus_updated'
    END;

    PERFORM public.write_audit_log(
      auth.uid(),
      v_division_id,
      NEW.depot_id,
      v_action,
      'bus',
      NEW.id,
      jsonb_build_object(
        'registration_number', NEW.registration_number,
        'previous_status', OLD.operational_status,
        'new_status', NEW.operational_status
      )
    );
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_buses_changes ON public.buses;
CREATE TRIGGER trg_audit_buses_changes
  AFTER INSERT OR UPDATE ON public.buses
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_buses_changes();

-- -----------------------------------------------------------------------------
-- Automatic Audit Trigger: TRIPS (trip_created / trip_updated / status_changed)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_trips_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_division_id uuid;
  v_action text;
BEGIN
  SELECT d.division_id
    INTO v_division_id
  FROM public.depots d
  WHERE d.id = NEW.depot_id;

  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_audit_log(
      auth.uid(),
      v_division_id,
      NEW.depot_id,
      'trip_created',
      'trip',
      NEW.id,
      jsonb_build_object(
        'trip_code', NEW.trip_code,
        'journey_date', NEW.journey_date,
        'route_id', NEW.route_id,
        'bus_id', NEW.bus_id,
        'trip_status', NEW.trip_status
      )
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_action := CASE
      WHEN OLD.trip_status IS DISTINCT FROM NEW.trip_status THEN 'status_changed'
      ELSE 'trip_updated'
    END;

    PERFORM public.write_audit_log(
      auth.uid(),
      v_division_id,
      NEW.depot_id,
      v_action,
      'trip',
      NEW.id,
      jsonb_build_object(
        'trip_code', NEW.trip_code,
        'journey_date', NEW.journey_date,
        'previous_status', OLD.trip_status,
        'new_status', NEW.trip_status,
        'previous_bus_id', OLD.bus_id,
        'new_bus_id', NEW.bus_id
      )
    );
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_trips_changes ON public.trips;
CREATE TRIGGER trg_audit_trips_changes
  AFTER INSERT OR UPDATE ON public.trips
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_trips_changes();
-- <<< END supabase/migrations/20261203000300_audit_logs.sql

-- >>> BEGIN supabase/migrations/20261203000400_row_level_security.sql
-- =============================================================================
-- WHERE IS MY LAL PARI — PHASE 2B
-- Migration 004: Row Level Security (RLS) & Organizational Scope Enforcement
--
-- Scope Hierarchy:
--   - corporation        : Corporation-wide authorized access
--   - division           : Strictly scoped to assigned division and its depots
--   - depot_manager      : Strictly scoped to assigned depot (staff, fleet, routes, trips)
--   - depot_operations   : Strictly scoped to assigned depot (fleet, routes, trips)
--   - traffic_operations : Strictly scoped to assigned depot (routes, stops, trips)
--   - traffic_controller : Strictly scoped to assigned depot (trips dispatch/status)
--   - driver             : Strictly scoped to own profile and assigned trips
--   - conductor          : Strictly scoped to own profile and assigned trips
--
-- Security rules:
--   - RLS enabled on ALL staff and operational tables.
--   - No public / anon write or staff-read policies.
--   - No client-side role self-selection or privilege escalation.
--   - Helper functions use SECURITY DEFINER with fixed search_path = public
--     to prevent RLS recursion and search_path hijacking.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Enable RLS on all tables
-- -----------------------------------------------------------------------------
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.divisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.depots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bus_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bus_stands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.route_stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Explicitly revoke any direct write privileges from anon on all operational tables
REVOKE INSERT, UPDATE, DELETE ON
  public.roles,
  public.divisions,
  public.depots,
  public.profiles,
  public.bus_types,
  public.buses,
  public.bus_stands,
  public.routes,
  public.route_stops,
  public.trips,
  public.audit_logs
FROM anon;

-- -----------------------------------------------------------------------------
-- 2. SECURITY DEFINER Organizational Scope Helpers (Zero RLS Recursion)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.get_my_role_code()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.code
  FROM public.profiles p
  JOIN public.roles r ON r.id = p.role_id
  WHERE p.id = auth.uid()
    AND p.status = 'active';
$$;

CREATE OR REPLACE FUNCTION public.get_my_division_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.division_id
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND p.status = 'active';
$$;

CREATE OR REPLACE FUNCTION public.get_my_depot_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.depot_id
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND p.status = 'active';
$$;

CREATE OR REPLACE FUNCTION public.can_access_division(target_division_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        target_division_id IS NOT NULL
        AND public.get_my_division_id() = target_division_id
      )
    );
$$;

-- Depot-level operational visibility (excludes crew, who only see assigned trips)
CREATE OR REPLACE FUNCTION public.can_access_depot(target_depot_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_active_staff()
    AND target_depot_id IS NOT NULL
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND EXISTS (
          SELECT 1
          FROM public.depots d
          WHERE d.id = target_depot_id
            AND d.division_id = public.get_my_division_id()
        )
      )
      OR (
        public.get_my_role_code() IN (
          'depot_manager',
          'depot_operations',
          'traffic_operations',
          'traffic_controller'
        )
        AND public.get_my_depot_id() = target_depot_id
      )
    );
$$;

-- Fleet management write scope (corporation, division in scope, depot_manager, depot_operations)
CREATE OR REPLACE FUNCTION public.can_manage_depot_fleet(target_depot_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_active_staff()
    AND target_depot_id IS NOT NULL
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND EXISTS (
          SELECT 1
          FROM public.depots d
          WHERE d.id = target_depot_id
            AND d.division_id = public.get_my_division_id()
        )
      )
      OR (
        public.get_my_role_code() IN ('depot_manager', 'depot_operations')
        AND public.get_my_depot_id() = target_depot_id
      )
    );
$$;

-- Route & stop management write scope
CREATE OR REPLACE FUNCTION public.can_manage_depot_routes(target_depot_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_active_staff()
    AND target_depot_id IS NOT NULL
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND EXISTS (
          SELECT 1
          FROM public.depots d
          WHERE d.id = target_depot_id
            AND d.division_id = public.get_my_division_id()
        )
      )
      OR (
        public.get_my_role_code() IN (
          'depot_manager',
          'depot_operations',
          'traffic_operations'
        )
        AND public.get_my_depot_id() = target_depot_id
      )
    );
$$;

-- Trip scheduling & dispatch management write scope
CREATE OR REPLACE FUNCTION public.can_manage_depot_trips(target_depot_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_active_staff()
    AND target_depot_id IS NOT NULL
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND EXISTS (
          SELECT 1
          FROM public.depots d
          WHERE d.id = target_depot_id
            AND d.division_id = public.get_my_division_id()
        )
      )
      OR (
        public.get_my_role_code() IN (
          'depot_manager',
          'depot_operations',
          'traffic_operations',
          'traffic_controller'
        )
        AND public.get_my_depot_id() = target_depot_id
      )
    );
$$;

-- Staff profile write scope (prevents privilege escalation & cross-scope edits)
CREATE OR REPLACE FUNCTION public.can_manage_staff_profile(
  target_role_id uuid,
  target_division_id uuid,
  target_depot_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_active_staff()
    AND EXISTS (
      SELECT 1
      FROM public.roles target_role
      WHERE target_role.id = target_role_id
        AND (
          public.get_my_role_code() = 'corporation'
          OR (
            public.get_my_role_code() = 'division'
            AND target_role.code IN (
              'depot_manager',
              'depot_operations',
              'traffic_operations',
              'traffic_controller',
              'driver',
              'conductor'
            )
            AND target_division_id = public.get_my_division_id()
            AND EXISTS (
              SELECT 1
              FROM public.depots d
              WHERE d.id = target_depot_id
                AND d.division_id = public.get_my_division_id()
            )
          )
          OR (
            public.get_my_role_code() = 'depot_manager'
            AND target_role.code IN (
              'depot_operations',
              'traffic_operations',
              'traffic_controller',
              'driver',
              'conductor'
            )
            AND target_depot_id = public.get_my_depot_id()
            AND target_division_id = public.get_my_division_id()
          )
        )
    );
$$;

-- Crew lookup helpers (drivers & conductors can view only buses/routes tied to their trips)
CREATE OR REPLACE FUNCTION public.is_crew_assigned_to_bus(target_bus_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_active_staff()
    AND public.get_my_role_code() IN ('driver', 'conductor')
    AND EXISTS (
      SELECT 1
      FROM public.trips t
      WHERE t.bus_id = target_bus_id
        AND (t.driver_id = auth.uid() OR t.conductor_id = auth.uid())
    );
$$;

CREATE OR REPLACE FUNCTION public.is_crew_assigned_to_route(target_route_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_active_staff()
    AND public.get_my_role_code() IN ('driver', 'conductor')
    AND EXISTS (
      SELECT 1
      FROM public.trips t
      WHERE t.route_id = target_route_id
        AND (t.driver_id = auth.uid() OR t.conductor_id = auth.uid())
    );
$$;

-- Prevent crew (driver/conductor) from altering trip schedule, bus, route, or assignments
CREATE OR REPLACE FUNCTION public.enforce_crew_trip_update_restrictions()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_role text;
BEGIN
  v_role := public.get_my_role_code();

  IF v_role IN ('driver', 'conductor') THEN
    IF NEW.trip_code IS DISTINCT FROM OLD.trip_code
      OR NEW.route_id IS DISTINCT FROM OLD.route_id
      OR NEW.depot_id IS DISTINCT FROM OLD.depot_id
      OR NEW.journey_date IS DISTINCT FROM OLD.journey_date
      OR NEW.bus_id IS DISTINCT FROM OLD.bus_id
      OR NEW.driver_id IS DISTINCT FROM OLD.driver_id
      OR NEW.conductor_id IS DISTINCT FROM OLD.conductor_id
      OR NEW.scheduled_departure IS DISTINCT FROM OLD.scheduled_departure
      OR NEW.scheduled_arrival IS DISTINCT FROM OLD.scheduled_arrival
    THEN
      RAISE EXCEPTION 'Crew role (%) may only update actual timings, trip_status, and notes on assigned trips', v_role;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_trips_enforce_crew_update ON public.trips;
CREATE TRIGGER trg_trips_enforce_crew_update
  BEFORE UPDATE ON public.trips
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_crew_trip_update_restrictions();

-- -----------------------------------------------------------------------------
-- 3. RLS Policies: ROLES
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS roles_select_authenticated_staff ON public.roles;
CREATE POLICY roles_select_authenticated_staff
  ON public.roles
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
    )
  );

-- -----------------------------------------------------------------------------
-- 4. RLS Policies: DIVISIONS
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS divisions_select_scoped ON public.divisions;
CREATE POLICY divisions_select_scoped
  ON public.divisions
  FOR SELECT
  TO authenticated
  USING (public.can_access_division(id));

DROP POLICY IF EXISTS divisions_insert_corporation ON public.divisions;
CREATE POLICY divisions_insert_corporation
  ON public.divisions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_staff()
    AND public.get_my_role_code() = 'corporation'
  );

DROP POLICY IF EXISTS divisions_update_corporation ON public.divisions;
CREATE POLICY divisions_update_corporation
  ON public.divisions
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

DROP POLICY IF EXISTS divisions_delete_corporation ON public.divisions;
CREATE POLICY divisions_delete_corporation
  ON public.divisions
  FOR DELETE
  TO authenticated
  USING (
    public.is_active_staff()
    AND public.get_my_role_code() = 'corporation'
  );

-- -----------------------------------------------------------------------------
-- 5. RLS Policies: DEPOTS
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS depots_select_scoped ON public.depots;
CREATE POLICY depots_select_scoped
  ON public.depots
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND division_id = public.get_my_division_id()
      )
      OR (
        public.get_my_depot_id() = id
      )
    )
  );

DROP POLICY IF EXISTS depots_insert_scoped ON public.depots;
CREATE POLICY depots_insert_scoped
  ON public.depots
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND division_id = public.get_my_division_id()
      )
    )
  );

DROP POLICY IF EXISTS depots_update_scoped ON public.depots;
CREATE POLICY depots_update_scoped
  ON public.depots
  FOR UPDATE
  TO authenticated
  USING (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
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
        AND division_id = public.get_my_division_id()
      )
    )
  );

DROP POLICY IF EXISTS depots_delete_corporation ON public.depots;
CREATE POLICY depots_delete_corporation
  ON public.depots
  FOR DELETE
  TO authenticated
  USING (
    public.is_active_staff()
    AND public.get_my_role_code() = 'corporation'
  );

-- -----------------------------------------------------------------------------
-- 6. RLS Policies: PROFILES
--    - Every authenticated user can read ONLY their own profile record.
--    - Corporation reads/manages all profiles.
--    - Division reads profiles strictly in own division; manages depot/crew roles in own division.
--    - Depot staff read profiles strictly in own depot; depot_manager manages subordinate roles in own depot.
--    - Driver & Conductor read ONLY their own profile (id = auth.uid()).
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS profiles_select_scoped ON public.profiles;
CREATE POLICY profiles_select_scoped
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR (
      public.is_active_staff()
      AND (
        public.get_my_role_code() = 'corporation'
        OR (
          public.get_my_role_code() = 'division'
          AND division_id = public.get_my_division_id()
        )
        OR (
          public.get_my_role_code() IN (
            'depot_manager',
            'depot_operations',
            'traffic_operations',
            'traffic_controller'
          )
          AND depot_id = public.get_my_depot_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS profiles_insert_scoped ON public.profiles;
CREATE POLICY profiles_insert_scoped
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.can_manage_staff_profile(role_id, division_id, depot_id)
  );

DROP POLICY IF EXISTS profiles_update_scoped ON public.profiles;
CREATE POLICY profiles_update_scoped
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (
    public.can_manage_staff_profile(role_id, division_id, depot_id)
  )
  WITH CHECK (
    public.can_manage_staff_profile(role_id, division_id, depot_id)
  );

DROP POLICY IF EXISTS profiles_delete_corporation ON public.profiles;
CREATE POLICY profiles_delete_corporation
  ON public.profiles
  FOR DELETE
  TO authenticated
  USING (
    public.is_active_staff()
    AND public.get_my_role_code() = 'corporation'
  );

-- -----------------------------------------------------------------------------
-- 7. RLS Policies: BUS_TYPES
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS bus_types_select_active_staff ON public.bus_types;
CREATE POLICY bus_types_select_active_staff
  ON public.bus_types
  FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS bus_types_insert_corporation ON public.bus_types;
CREATE POLICY bus_types_insert_corporation
  ON public.bus_types
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_staff()
    AND public.get_my_role_code() = 'corporation'
  );

DROP POLICY IF EXISTS bus_types_update_corporation ON public.bus_types;
CREATE POLICY bus_types_update_corporation
  ON public.bus_types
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

DROP POLICY IF EXISTS bus_types_delete_corporation ON public.bus_types;
CREATE POLICY bus_types_delete_corporation
  ON public.bus_types
  FOR DELETE
  TO authenticated
  USING (
    public.is_active_staff()
    AND public.get_my_role_code() = 'corporation'
  );

-- -----------------------------------------------------------------------------
-- 8. RLS Policies: BUSES
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS buses_select_scoped ON public.buses;
CREATE POLICY buses_select_scoped
  ON public.buses
  FOR SELECT
  TO authenticated
  USING (
    public.can_access_depot(depot_id)
    OR public.is_crew_assigned_to_bus(id)
  );

DROP POLICY IF EXISTS buses_insert_scoped ON public.buses;
CREATE POLICY buses_insert_scoped
  ON public.buses
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_manage_depot_fleet(depot_id));

DROP POLICY IF EXISTS buses_update_scoped ON public.buses;
CREATE POLICY buses_update_scoped
  ON public.buses
  FOR UPDATE
  TO authenticated
  USING (public.can_manage_depot_fleet(depot_id))
  WITH CHECK (public.can_manage_depot_fleet(depot_id));

DROP POLICY IF EXISTS buses_delete_scoped ON public.buses;
CREATE POLICY buses_delete_scoped
  ON public.buses
  FOR DELETE
  TO authenticated
  USING (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'depot_manager'
        AND depot_id = public.get_my_depot_id()
      )
    )
  );

-- -----------------------------------------------------------------------------
-- 9. RLS Policies: BUS_STANDS
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS bus_stands_select_active_staff ON public.bus_stands;
CREATE POLICY bus_stands_select_active_staff
  ON public.bus_stands
  FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

DROP POLICY IF EXISTS bus_stands_insert_scoped ON public.bus_stands;
CREATE POLICY bus_stands_insert_scoped
  ON public.bus_stands
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (depot_id IS NOT NULL AND public.can_manage_depot_routes(depot_id))
    )
  );

DROP POLICY IF EXISTS bus_stands_update_scoped ON public.bus_stands;
CREATE POLICY bus_stands_update_scoped
  ON public.bus_stands
  FOR UPDATE
  TO authenticated
  USING (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (depot_id IS NOT NULL AND public.can_manage_depot_routes(depot_id))
    )
  )
  WITH CHECK (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (depot_id IS NOT NULL AND public.can_manage_depot_routes(depot_id))
    )
  );

DROP POLICY IF EXISTS bus_stands_delete_corporation ON public.bus_stands;
CREATE POLICY bus_stands_delete_corporation
  ON public.bus_stands
  FOR DELETE
  TO authenticated
  USING (
    public.is_active_staff()
    AND public.get_my_role_code() = 'corporation'
  );

-- -----------------------------------------------------------------------------
-- 10. RLS Policies: ROUTES
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS routes_select_scoped ON public.routes;
CREATE POLICY routes_select_scoped
  ON public.routes
  FOR SELECT
  TO authenticated
  USING (
    public.can_access_depot(depot_id)
    OR public.is_crew_assigned_to_route(id)
  );

DROP POLICY IF EXISTS routes_insert_scoped ON public.routes;
CREATE POLICY routes_insert_scoped
  ON public.routes
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_manage_depot_routes(depot_id));

DROP POLICY IF EXISTS routes_update_scoped ON public.routes;
CREATE POLICY routes_update_scoped
  ON public.routes
  FOR UPDATE
  TO authenticated
  USING (public.can_manage_depot_routes(depot_id))
  WITH CHECK (public.can_manage_depot_routes(depot_id));

DROP POLICY IF EXISTS routes_delete_scoped ON public.routes;
CREATE POLICY routes_delete_scoped
  ON public.routes
  FOR DELETE
  TO authenticated
  USING (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND EXISTS (
          SELECT 1
          FROM public.depots d
          WHERE d.id = depot_id
            AND d.division_id = public.get_my_division_id()
        )
      )
      OR (
        public.get_my_role_code() = 'depot_manager'
        AND depot_id = public.get_my_depot_id()
      )
    )
  );

-- -----------------------------------------------------------------------------
-- 11. RLS Policies: ROUTE_STOPS (Inherits organizational scope from parent route)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS route_stops_select_scoped ON public.route_stops;
CREATE POLICY route_stops_select_scoped
  ON public.route_stops
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.routes r
      WHERE r.id = route_stops.route_id
        AND (
          public.can_access_depot(r.depot_id)
          OR public.is_crew_assigned_to_route(r.id)
        )
    )
  );

DROP POLICY IF EXISTS route_stops_insert_scoped ON public.route_stops;
CREATE POLICY route_stops_insert_scoped
  ON public.route_stops
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.routes r
      WHERE r.id = route_stops.route_id
        AND public.can_manage_depot_routes(r.depot_id)
    )
  );

DROP POLICY IF EXISTS route_stops_update_scoped ON public.route_stops;
CREATE POLICY route_stops_update_scoped
  ON public.route_stops
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.routes r
      WHERE r.id = route_stops.route_id
        AND public.can_manage_depot_routes(r.depot_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.routes r
      WHERE r.id = route_stops.route_id
        AND public.can_manage_depot_routes(r.depot_id)
    )
  );

DROP POLICY IF EXISTS route_stops_delete_scoped ON public.route_stops;
CREATE POLICY route_stops_delete_scoped
  ON public.route_stops
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.routes r
      WHERE r.id = route_stops.route_id
        AND public.can_manage_depot_routes(r.depot_id)
    )
  );

-- -----------------------------------------------------------------------------
-- 12. RLS Policies: TRIPS
--     - Corporation / Division (own division) / Depot ops (own depot): full depot scope
--     - Driver: ONLY trips where driver_id = auth.uid()
--     - Conductor: ONLY trips where conductor_id = auth.uid()
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS trips_select_scoped ON public.trips;
CREATE POLICY trips_select_scoped
  ON public.trips
  FOR SELECT
  TO authenticated
  USING (
    public.can_access_depot(depot_id)
    OR (
      public.is_active_staff()
      AND public.get_my_role_code() = 'driver'
      AND driver_id = auth.uid()
    )
    OR (
      public.is_active_staff()
      AND public.get_my_role_code() = 'conductor'
      AND conductor_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS trips_insert_scoped ON public.trips;
CREATE POLICY trips_insert_scoped
  ON public.trips
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_manage_depot_trips(depot_id));

DROP POLICY IF EXISTS trips_update_scoped ON public.trips;
CREATE POLICY trips_update_scoped
  ON public.trips
  FOR UPDATE
  TO authenticated
  USING (
    public.can_manage_depot_trips(depot_id)
    OR (
      public.is_active_staff()
      AND public.get_my_role_code() = 'driver'
      AND driver_id = auth.uid()
    )
    OR (
      public.is_active_staff()
      AND public.get_my_role_code() = 'conductor'
      AND conductor_id = auth.uid()
    )
  )
  WITH CHECK (
    public.can_manage_depot_trips(depot_id)
    OR (
      public.is_active_staff()
      AND public.get_my_role_code() = 'driver'
      AND driver_id = auth.uid()
    )
    OR (
      public.is_active_staff()
      AND public.get_my_role_code() = 'conductor'
      AND conductor_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS trips_delete_scoped ON public.trips;
CREATE POLICY trips_delete_scoped
  ON public.trips
  FOR DELETE
  TO authenticated
  USING (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND EXISTS (
          SELECT 1
          FROM public.depots d
          WHERE d.id = depot_id
            AND d.division_id = public.get_my_division_id()
        )
      )
      OR (
        public.get_my_role_code() = 'depot_manager'
        AND depot_id = public.get_my_depot_id()
      )
    )
  );

-- -----------------------------------------------------------------------------
-- 13. RLS Policies: AUDIT_LOGS (Immutable Append-Only)
--     - No UPDATE or DELETE policies for any client role.
--     - Scoped reads by corporation, division, depot_manager, or own user_id.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS audit_logs_select_scoped ON public.audit_logs;
CREATE POLICY audit_logs_select_scoped
  ON public.audit_logs
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (
        public.get_my_role_code() = 'division'
        AND division_id = public.get_my_division_id()
      )
      OR (
        public.get_my_role_code() = 'depot_manager'
        AND depot_id = public.get_my_depot_id()
      )
      OR user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS audit_logs_insert_own_auth_events ON public.audit_logs;
CREATE POLICY audit_logs_insert_own_auth_events
  ON public.audit_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_staff()
    AND user_id = auth.uid()
    AND action IN ('login', 'logout')
    AND entity_type = 'auth'
    AND (division_id IS NOT DISTINCT FROM public.get_my_division_id())
    AND (depot_id IS NOT DISTINCT FROM public.get_my_depot_id())
  );
-- <<< END supabase/migrations/20261203000400_row_level_security.sql

-- >>> BEGIN supabase/migrations/20261203000500_phase3_auth_rls_refinements.sql
-- =============================================================================
-- WHERE IS MY LAL PARI — PHASE 3
-- Migration 005: Organizational Status Hardening & Traffic Controller Scope
--
-- Refinements:
--   1. `is_active_staff()` verifies not only active profile status, but also
--      that any required assigned division and depot are currently active.
--   2. Tightens `bus_stands` SELECT scope by organizational hierarchy while
--      granting traffic_controller scoped access to authorized depot stands.
--   3. Ensures deactivated or suspended staff immediately lose RLS data access.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    LEFT JOIN public.divisions div ON div.id = p.division_id
    LEFT JOIN public.depots dep ON dep.id = p.depot_id
    WHERE p.id = auth.uid()
      AND p.status = 'active'
      AND (
        r.scope_level = 'corporation'
        OR (
          r.scope_level = 'division'
          AND div.id IS NOT NULL
          AND div.status = 'active'
        )
        OR (
          r.scope_level IN ('depot', 'crew')
          AND div.id IS NOT NULL
          AND div.status = 'active'
          AND dep.id IS NOT NULL
          AND dep.status = 'active'
          AND dep.division_id = div.id
        )
      )
  );
$$;

-- Tighten bus_stands read visibility to organizational scope
DROP POLICY IF EXISTS bus_stands_select_active_staff ON public.bus_stands;

DROP POLICY IF EXISTS bus_stands_select_scoped ON public.bus_stands;
CREATE POLICY bus_stands_select_scoped
  ON public.bus_stands
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (depot_id IS NOT NULL AND public.can_access_depot(depot_id))
      OR EXISTS (
        SELECT 1
        FROM public.route_stops rs
        JOIN public.routes r ON r.id = rs.route_id
        WHERE rs.bus_stand_id = bus_stands.id
          AND (
            public.can_access_depot(r.depot_id)
            OR public.is_crew_assigned_to_route(r.id)
          )
      )
      OR EXISTS (
        SELECT 1
        FROM public.routes r
        WHERE (r.source_stand_id = bus_stands.id OR r.destination_stand_id = bus_stands.id)
          AND (
            public.can_access_depot(r.depot_id)
            OR public.is_crew_assigned_to_route(r.id)
          )
      )
    )
  );

-- Allow traffic_controller to view and coordinate bus stand updates strictly within their depot
DROP POLICY IF EXISTS bus_stands_update_scoped ON public.bus_stands;

CREATE POLICY bus_stands_update_scoped
  ON public.bus_stands
  FOR UPDATE
  TO authenticated
  USING (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (depot_id IS NOT NULL AND public.can_manage_depot_trips(depot_id))
    )
  )
  WITH CHECK (
    public.is_active_staff()
    AND (
      public.get_my_role_code() = 'corporation'
      OR (depot_id IS NOT NULL AND public.can_manage_depot_trips(depot_id))
    )
  );
-- <<< END supabase/migrations/20261203000500_phase3_auth_rls_refinements.sql

-- >>> BEGIN supabase/migrations/20261204000100_hierarchical_staff_onboarding_and_approval.sql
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
-- <<< END supabase/migrations/20261204000100_hierarchical_staff_onboarding_and_approval.sql

-- >>> BEGIN supabase/migrations/20261204000200_hierarchical_onboarding_rls_and_rpcs.sql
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
-- <<< END supabase/migrations/20261204000200_hierarchical_onboarding_rls_and_rpcs.sql

-- >>> BEGIN supabase/migrations/20261204000300_staff_self_registration_and_auto_routing.sql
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
-- <<< END supabase/migrations/20261204000300_staff_self_registration_and_auto_routing.sql

-- >>> BEGIN supabase/migrations/20261204000400_public_registration_rpcs.sql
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
-- <<< END supabase/migrations/20261204000400_public_registration_rpcs.sql

-- =============================================================================
-- Ensure at least starter active MSRTC Divisions & Depots exist for Registration
-- (Runs ONLY if public.divisions currently has zero active rows — never overwrites
--  existing organizational data.)
-- =============================================================================
DO $$
DECLARE
  v_div_csn uuid;
  v_div_pune uuid;
  v_div_nashik uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.divisions WHERE status = 'active') THEN
    INSERT INTO public.divisions (code, name, region, status)
    VALUES ('MSRTC-CSN', 'Chhatrapati Sambhajinagar Division', 'Marathwada', 'active')
    ON CONFLICT (code) DO UPDATE SET status = 'active'
    RETURNING id INTO v_div_csn;

    INSERT INTO public.divisions (code, name, region, status)
    VALUES ('MSRTC-PUNE', 'Pune Division', 'Western Maharashtra', 'active')
    ON CONFLICT (code) DO UPDATE SET status = 'active'
    RETURNING id INTO v_div_pune;

    INSERT INTO public.divisions (code, name, region, status)
    VALUES ('MSRTC-NSK', 'Nashik Division', 'North Maharashtra', 'active')
    ON CONFLICT (code) DO UPDATE SET status = 'active'
    RETURNING id INTO v_div_nashik;

    INSERT INTO public.depots (division_id, code, name, city, district, state, status)
    VALUES
      (v_div_csn, 'DEP-CSN-VJP', 'Vaijapur Depot', 'Vaijapur', 'Chhatrapati Sambhajinagar', 'Maharashtra', 'active'),
      (v_div_csn, 'DEP-CSN-CID', 'CIDCO Depot', 'Chhatrapati Sambhajinagar', 'Chhatrapati Sambhajinagar', 'Maharashtra', 'active'),
      (v_div_pune, 'DEP-PNQ-SWG', 'Swargate Depot', 'Pune', 'Pune', 'Maharashtra', 'active'),
      (v_div_pune, 'DEP-PNQ-SHV', 'Shivajinagar Depot', 'Pune', 'Pune', 'Maharashtra', 'active'),
      (v_div_nashik, 'DEP-NSK-CBS', 'Nashik CBS Depot', 'Nashik', 'Nashik', 'Maharashtra', 'active')
    ON CONFLICT (code) DO NOTHING;
  END IF;
END;
$$;

-- =============================================================================
-- Explicit table-level privileges for `authenticated` role (RLS strictly enforces
-- row-level access and role permissions; `anon` remains strictly revoked).
-- =============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated;

GRANT SELECT ON public.roles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.divisions,
  public.depots,
  public.profiles,
  public.bus_types,
  public.buses,
  public.bus_stands,
  public.routes,
  public.route_stops,
  public.trips,
  public.role_creation_permissions,
  public.role_approval_permissions
TO authenticated;

GRANT SELECT, INSERT ON public.audit_logs TO authenticated;
GRANT SELECT ON public.employee_account_requests TO authenticated;
GRANT SELECT, UPDATE ON public.staff_governance_notifications TO authenticated;

NOTIFY pgrst, 'reload schema';

-- >>> BEGIN supabase/migrations/20261204000500_db_approval_fallback_rpc.sql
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
-- <<< END supabase/migrations/20261204000500_db_approval_fallback_rpc.sql
