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

CREATE TRIGGER trg_trips_enforce_crew_update
  BEFORE UPDATE ON public.trips
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_crew_trip_update_restrictions();

-- -----------------------------------------------------------------------------
-- 3. RLS Policies: ROLES
-- -----------------------------------------------------------------------------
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
CREATE POLICY divisions_select_scoped
  ON public.divisions
  FOR SELECT
  TO authenticated
  USING (public.can_access_division(id));

CREATE POLICY divisions_insert_corporation
  ON public.divisions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_staff()
    AND public.get_my_role_code() = 'corporation'
  );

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

CREATE POLICY profiles_insert_scoped
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.can_manage_staff_profile(role_id, division_id, depot_id)
  );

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
CREATE POLICY bus_types_select_active_staff
  ON public.bus_types
  FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

CREATE POLICY bus_types_insert_corporation
  ON public.bus_types
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_staff()
    AND public.get_my_role_code() = 'corporation'
  );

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
CREATE POLICY buses_select_scoped
  ON public.buses
  FOR SELECT
  TO authenticated
  USING (
    public.can_access_depot(depot_id)
    OR public.is_crew_assigned_to_bus(id)
  );

CREATE POLICY buses_insert_scoped
  ON public.buses
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_manage_depot_fleet(depot_id));

CREATE POLICY buses_update_scoped
  ON public.buses
  FOR UPDATE
  TO authenticated
  USING (public.can_manage_depot_fleet(depot_id))
  WITH CHECK (public.can_manage_depot_fleet(depot_id));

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
CREATE POLICY bus_stands_select_active_staff
  ON public.bus_stands
  FOR SELECT
  TO authenticated
  USING (public.is_active_staff());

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
CREATE POLICY routes_select_scoped
  ON public.routes
  FOR SELECT
  TO authenticated
  USING (
    public.can_access_depot(depot_id)
    OR public.is_crew_assigned_to_route(id)
  );

CREATE POLICY routes_insert_scoped
  ON public.routes
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_manage_depot_routes(depot_id));

CREATE POLICY routes_update_scoped
  ON public.routes
  FOR UPDATE
  TO authenticated
  USING (public.can_manage_depot_routes(depot_id))
  WITH CHECK (public.can_manage_depot_routes(depot_id));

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

CREATE POLICY trips_insert_scoped
  ON public.trips
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_manage_depot_trips(depot_id));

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
