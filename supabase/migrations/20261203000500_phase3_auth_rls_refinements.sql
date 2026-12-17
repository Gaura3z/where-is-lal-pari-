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
