-- =============================================================================
-- WHERE IS MY LAL PARI — MSRTC
-- Migration: Driver Dashboard — Vehicle Inspections, Driver Operational
--            Incident Categories, and Strict Driver RLS Policies
-- =============================================================================
-- Reuses existing core tables without creating duplicates:
--   - public.profiles, public.roles, public.depots, public.divisions
--   - public.trips, public.routes, public.route_stops, public.bus_stands, public.buses
--   - public.bus_live_locations, public.trip_stop_events (Phase 8 GPS tracking)
--   - public.pilot_incidents (Phase 14 operational incidents)
--   - public.user_notifications, public.audit_logs
--
-- Security guarantees:
--   - Drivers can ONLY read/act on trips explicitly assigned to them
--     (trips.driver_id = auth.uid()).
--   - Vehicle inspections enforce a database-level CHECK constraint preventing
--     a record from being marked 'ready' if any required safety item failed.
--   - Drivers cannot modify official bus, route, timetable, or other drivers' records.
--   - All new tables have Row Level Security (RLS) enabled.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Ensure Controlled GPS Source Columns Exist on public.bus_live_locations
--    (Idempotent with Conductor Dashboard migration — no duplicate GPS table)
-- -----------------------------------------------------------------------------
ALTER TABLE public.bus_live_locations
  ADD COLUMN IF NOT EXISTS active_source_role text NOT NULL DEFAULT 'driver',
  ADD COLUMN IF NOT EXISTS active_source_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_claimed_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'bus_live_locations_active_source_role_chk'
  ) THEN
    ALTER TABLE public.bus_live_locations
      ADD CONSTRAINT bus_live_locations_active_source_role_chk
      CHECK (active_source_role IN ('driver', 'conductor', 'depot_staff'));
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. Vehicle Inspection Checklist Table (Before-Trip Safety Verification)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vehicle_inspections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  bus_id uuid NOT NULL REFERENCES public.buses(id) ON DELETE RESTRICT,
  depot_id uuid NOT NULL REFERENCES public.depots(id) ON DELETE RESTRICT,
  driver_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  brakes_ok boolean NOT NULL,
  tyres_ok boolean NOT NULL,
  headlights_ok boolean NOT NULL,
  indicators_ok boolean NOT NULL,
  mirrors_ok boolean NOT NULL,
  horn_ok boolean NOT NULL,
  doors_ok boolean NOT NULL,
  emergency_equipment_ok boolean NOT NULL,
  fuel_level_ok boolean NOT NULL,
  general_condition_ok boolean NOT NULL,
  overall_status text NOT NULL CHECK (overall_status IN ('ready', 'problem_reported')),
  notes text,
  linked_incident_id uuid REFERENCES public.pilot_incidents(id) ON DELETE SET NULL,
  inspected_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Hard safety integrity rule: cannot mark vehicle as 'ready' if ANY required safety item failed
  CONSTRAINT vehicle_inspections_ready_requires_all_pass_chk CHECK (
    overall_status <> 'ready'
    OR (
      brakes_ok = true
      AND tyres_ok = true
      AND headlights_ok = true
      AND indicators_ok = true
      AND mirrors_ok = true
      AND horn_ok = true
      AND doors_ok = true
      AND emergency_equipment_ok = true
      AND fuel_level_ok = true
      AND general_condition_ok = true
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_vehicle_inspections_trip_id
  ON public.vehicle_inspections (trip_id, inspected_at DESC);

CREATE INDEX IF NOT EXISTS idx_vehicle_inspections_driver_id
  ON public.vehicle_inspections (driver_id, inspected_at DESC);

CREATE INDEX IF NOT EXISTS idx_vehicle_inspections_depot_id
  ON public.vehicle_inspections (depot_id, inspected_at DESC);

ALTER TABLE public.vehicle_inspections ENABLE ROW LEVEL SECURITY;

-- Drivers can read ONLY their own vehicle inspections
DROP POLICY IF EXISTS "Drivers can view own vehicle inspections" ON public.vehicle_inspections;
CREATE POLICY "Drivers can view own vehicle inspections"
  ON public.vehicle_inspections
  FOR SELECT
  TO authenticated
  USING (
    driver_id = auth.uid()
    AND public.get_my_role_code() = 'driver'
  );

-- Authorized depot/division/corporation staff can inspect vehicle checks within their scope
DROP POLICY IF EXISTS "Authorized depot staff can view vehicle inspections" ON public.vehicle_inspections;
CREATE POLICY "Authorized depot staff can view vehicle inspections"
  ON public.vehicle_inspections
  FOR SELECT
  TO authenticated
  USING (
    public.can_manage_depot_trips(depot_id)
  );

-- Drivers can insert inspections ONLY for their own assigned, non-completed trips and matching bus
DROP POLICY IF EXISTS "Drivers can submit inspections for assigned trips" ON public.vehicle_inspections;
CREATE POLICY "Drivers can submit inspections for assigned trips"
  ON public.vehicle_inspections
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.get_my_role_code() = 'driver'
    AND driver_id = auth.uid()
    AND depot_id = public.get_my_depot_id()
    AND EXISTS (
      SELECT 1
      FROM public.trips t
      WHERE t.id = vehicle_inspections.trip_id
        AND t.driver_id = auth.uid()
        AND t.bus_id = vehicle_inspections.bus_id
        AND t.depot_id = vehicle_inspections.depot_id
        AND t.trip_status NOT IN ('completed', 'cancelled')
    )
  );

-- Grant service_role full access for Express backend server operations
GRANT ALL ON TABLE public.vehicle_inspections TO service_role;
GRANT SELECT, INSERT ON TABLE public.vehicle_inspections TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. Driver Vehicle & Road Problem Reporting on public.pilot_incidents
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'pilot_incidents'
  ) THEN
    ALTER TABLE public.pilot_incidents
      ADD COLUMN IF NOT EXISTS latitude double precision,
      ADD COLUMN IF NOT EXISTS longitude double precision,
      ADD COLUMN IF NOT EXISTS location_label text;

    -- Replace category check constraint to include Phase 14 + Conductor + Driver categories
    ALTER TABLE public.pilot_incidents
      DROP CONSTRAINT IF EXISTS pilot_incidents_category_check;

    ALTER TABLE public.pilot_incidents
      ADD CONSTRAINT pilot_incidents_category_check
      CHECK (
        category IN (
          -- Phase 14 pilot categories
          'incorrect_timetable',
          'incorrect_bus_location',
          'incorrect_eta',
          'gps_problem',
          'booking_problem',
          'application_error',
          'staff_onboarding',
          'data_sync',
          'security_or_access',
          -- Conductor operational categories
          'traffic_congestion',
          'vehicle_breakdown',
          'gps_failure',
          'route_obstruction',
          'passenger_emergency',
          'unexpected_delay',
          -- Driver vehicle & road problem categories
          'engine_problem',
          'brake_problem',
          'tyre_problem',
          'electrical_problem',
          'accident_road_incident',
          'traffic_problem',
          -- Shared fallback
          'other'
        )
      );

    -- Allow active drivers to view and submit ONLY their own depot/trip incident reports
    DROP POLICY IF EXISTS "Drivers can view own reported incidents" ON public.pilot_incidents;
    CREATE POLICY "Drivers can view own reported incidents"
      ON public.pilot_incidents
      FOR SELECT
      TO authenticated
      USING (
        public.get_my_role_code() = 'driver'
        AND reported_by_user_id = auth.uid()
      );

    DROP POLICY IF EXISTS "Drivers can report incidents for assigned depot trips" ON public.pilot_incidents;
    CREATE POLICY "Drivers can report incidents for assigned depot trips"
      ON public.pilot_incidents
      FOR INSERT
      TO authenticated
      WITH CHECK (
        public.get_my_role_code() = 'driver'
        AND reported_by_user_id = auth.uid()
        AND depot_id = public.get_my_depot_id()
        AND (
          related_trip_id IS NULL
          OR EXISTS (
            SELECT 1
            FROM public.trips t
            WHERE t.id = pilot_incidents.related_trip_id
              AND t.driver_id = auth.uid()
          )
        )
      );
  END IF;
END $$;
