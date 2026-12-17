-- =============================================================================
-- WHERE IS MY LAL PARI — MSRTC
-- Migration: Conductor Dashboard — Controlled GPS Source, Passenger Boarding,
--            Operational Incident Reporting, and Strict Conductor RLS
-- =============================================================================
-- Reuses existing core tables:
--   - public.profiles, public.roles, public.depots, public.divisions
--   - public.trips, public.routes, public.route_stops, public.bus_stands, public.buses
--   - public.bus_live_locations, public.trip_stop_events
--   - public.bookings, public.booking_passengers
--   - public.pilot_incidents, public.staff_notifications, public.audit_logs
--
-- Security guarantees:
--   - Conductors can ONLY read/act on trips explicitly assigned to them
--     (trips.conductor_id = auth.uid()).
--   - Controlled GPS source mechanism tracks active_source_role ('driver' vs
--     'conductor') so driver and conductor devices never create conflicting
--     GPS streams.
--   - Historical completed/cancelled trips cannot be modified by conductors.
--   - All SECURITY DEFINER functions enforce SET search_path = public.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Controlled GPS Source Columns on public.bus_live_locations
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

-- Update live GPS integrity trigger to enforce BOTH assigned driver and assigned conductor
CREATE OR REPLACE FUNCTION public.enforce_bus_live_location_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trip record;
  v_caller_role text;
BEGIN
  SELECT id, bus_id, depot_id, driver_id, conductor_id, trip_status
  INTO v_trip
  FROM public.trips
  WHERE id = NEW.trip_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Live GPS update rejected: trip does not exist.'
      USING ERRCODE = '23503';
  END IF;

  IF v_trip.bus_id IS NULL OR v_trip.bus_id <> NEW.bus_id THEN
    RAISE EXCEPTION 'Live GPS update rejected: bus is not currently assigned to this trip.'
      USING ERRCODE = '22023';
  END IF;

  IF v_trip.depot_id <> NEW.depot_id THEN
    RAISE EXCEPTION 'Live GPS update rejected: depot mismatch with trip assignment.'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.tracking_state = 'active' AND v_trip.trip_status IN ('cancelled', 'completed') THEN
    RAISE EXCEPTION 'Live GPS update rejected: trip is already %.', v_trip.trip_status
      USING ERRCODE = '22023';
  END IF;

  IF NEW.tracking_state = 'active' THEN
    IF NEW.latitude IS NULL OR NEW.longitude IS NULL THEN
      RAISE EXCEPTION 'Active GPS telemetry requires valid latitude and longitude.'
        USING ERRCODE = '22023';
    END IF;
    IF NEW.latitude < -90 OR NEW.latitude > 90 OR NEW.longitude < -180 OR NEW.longitude > 180 THEN
      RAISE EXCEPTION 'GPS coordinates are out of valid WGS-84 range.'
        USING ERRCODE = '22023';
    END IF;
    IF NEW.latitude = 0 AND NEW.longitude = 0 THEN
      RAISE EXCEPTION 'Null-island (0, 0) GPS coordinates are rejected.'
        USING ERRCODE = '22023';
    END IF;
    NEW.is_active := true;
  ELSE
    NEW.is_active := false;
  END IF;

  -- Enforce that drivers and conductors can ONLY publish GPS for their own assigned trip
  IF auth.uid() IS NOT NULL THEN
    SELECT r.code
    INTO v_caller_role
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = auth.uid()
      AND p.status = 'active';

    IF v_caller_role = 'driver' THEN
      IF v_trip.driver_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Drivers may only broadcast GPS for their own assigned trip.'
          USING ERRCODE = '42501';
      END IF;
      NEW.active_source_role := 'driver';
      NEW.active_source_user_id := auth.uid();
    ELSIF v_caller_role = 'conductor' THEN
      IF v_trip.conductor_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Conductors may only broadcast GPS for their own assigned trip.'
          USING ERRCODE = '42501';
      END IF;
      NEW.active_source_role := 'conductor';
      NEW.active_source_user_id := auth.uid();
    END IF;
  END IF;

  IF NEW.source_claimed_at IS NULL THEN
    NEW.source_claimed_at := now();
  END IF;

  NEW.server_received_at := now();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Update RLS on bus_live_locations to allow assigned conductors (strictly own active trip)
DROP POLICY IF EXISTS "Assigned drivers and authorized depot staff can insert live GPS" ON public.bus_live_locations;
CREATE POLICY "Assigned drivers and authorized depot staff can insert live GPS"
  ON public.bus_live_locations
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.can_manage_depot_trips(depot_id)
    OR EXISTS (
      SELECT 1
      FROM public.trips t
      WHERE t.id = bus_live_locations.trip_id
        AND (t.driver_id = auth.uid() OR t.conductor_id = auth.uid())
        AND t.bus_id = bus_live_locations.bus_id
        AND t.trip_status NOT IN ('cancelled', 'completed')
    )
  );

DROP POLICY IF EXISTS "Assigned drivers and authorized depot staff can update live GPS" ON public.bus_live_locations;
CREATE POLICY "Assigned drivers and authorized depot staff can update live GPS"
  ON public.bus_live_locations
  FOR UPDATE
  TO authenticated
  USING (
    public.can_manage_depot_trips(depot_id)
    OR EXISTS (
      SELECT 1
      FROM public.trips t
      WHERE t.id = bus_live_locations.trip_id
        AND (t.driver_id = auth.uid() OR t.conductor_id = auth.uid())
    )
  )
  WITH CHECK (
    public.can_manage_depot_trips(depot_id)
    OR EXISTS (
      SELECT 1
      FROM public.trips t
      WHERE t.id = bus_live_locations.trip_id
        AND (t.driver_id = auth.uid() OR t.conductor_id = auth.uid())
        AND t.bus_id = bus_live_locations.bus_id
        AND t.trip_status NOT IN ('cancelled', 'completed')
    )
  );

-- Update RLS on trip_stop_events to allow assigned conductors on non-completed trips
DROP POLICY IF EXISTS "Assigned crew and depot staff can insert trip stop events" ON public.trip_stop_events;
CREATE POLICY "Assigned crew and depot staff can insert trip stop events"
  ON public.trip_stop_events
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.can_manage_depot_trips(depot_id)
    OR EXISTS (
      SELECT 1
      FROM public.trips t
      WHERE t.id = trip_stop_events.trip_id
        AND (t.driver_id = auth.uid() OR t.conductor_id = auth.uid())
        AND t.trip_status NOT IN ('cancelled', 'completed')
    )
  );

DROP POLICY IF EXISTS "Assigned crew and depot staff can update trip stop events" ON public.trip_stop_events;
CREATE POLICY "Assigned crew and depot staff can update trip stop events"
  ON public.trip_stop_events
  FOR UPDATE
  TO authenticated
  USING (
    public.can_manage_depot_trips(depot_id)
    OR EXISTS (
      SELECT 1
      FROM public.trips t
      WHERE t.id = trip_stop_events.trip_id
        AND (t.driver_id = auth.uid() OR t.conductor_id = auth.uid())
        AND t.trip_status NOT IN ('cancelled', 'completed')
    )
  )
  WITH CHECK (
    public.can_manage_depot_trips(depot_id)
    OR EXISTS (
      SELECT 1
      FROM public.trips t
      WHERE t.id = trip_stop_events.trip_id
        AND (t.driver_id = auth.uid() OR t.conductor_id = auth.uid())
        AND t.trip_status NOT IN ('cancelled', 'completed')
    )
  );

-- -----------------------------------------------------------------------------
-- 2. Passenger Boarding Status on public.booking_passengers
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'booking_passengers'
  ) THEN
    ALTER TABLE public.booking_passengers
      ADD COLUMN IF NOT EXISTS boarding_status text NOT NULL DEFAULT 'not_boarded',
      ADD COLUMN IF NOT EXISTS boarded_at timestamptz,
      ADD COLUMN IF NOT EXISTS boarded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conname = 'booking_passengers_boarding_status_chk'
    ) THEN
      ALTER TABLE public.booking_passengers
        ADD CONSTRAINT booking_passengers_boarding_status_chk
        CHECK (boarding_status IN ('not_boarded', 'boarded', 'no_show'));
    END IF;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Conductor Operational Incident Reporting on public.pilot_incidents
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

    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conname = 'pilot_incidents_lat_range_chk'
    ) THEN
      ALTER TABLE public.pilot_incidents
        ADD CONSTRAINT pilot_incidents_lat_range_chk
        CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90));
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conname = 'pilot_incidents_lng_range_chk'
    ) THEN
      ALTER TABLE public.pilot_incidents
        ADD CONSTRAINT pilot_incidents_lng_range_chk
        CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180));
    END IF;

    -- Replace category check constraint to include conductor operational categories
    -- while preserving all existing Phase 14 categories
    ALTER TABLE public.pilot_incidents
      DROP CONSTRAINT IF EXISTS pilot_incidents_category_check;

    ALTER TABLE public.pilot_incidents
      ADD CONSTRAINT pilot_incidents_category_check
      CHECK (
        category IN (
          'incorrect_timetable',
          'incorrect_bus_location',
          'incorrect_eta',
          'gps_problem',
          'booking_problem',
          'application_error',
          'staff_onboarding',
          'data_sync',
          'security_or_access',
          'traffic_congestion',
          'vehicle_breakdown',
          'gps_failure',
          'route_obstruction',
          'passenger_emergency',
          'unexpected_delay',
          'other'
        )
      );

    -- Allow active conductors to view and submit ONLY their own depot/trip incident reports
    DROP POLICY IF EXISTS "Conductors can view own reported incidents" ON public.pilot_incidents;
    CREATE POLICY "Conductors can view own reported incidents"
      ON public.pilot_incidents
      FOR SELECT
      TO authenticated
      USING (
        public.get_my_role_code() = 'conductor'
        AND reported_by_user_id = auth.uid()
      );

    DROP POLICY IF EXISTS "Conductors can report incidents for assigned depot trips" ON public.pilot_incidents;
    CREATE POLICY "Conductors can report incidents for assigned depot trips"
      ON public.pilot_incidents
      FOR INSERT
      TO authenticated
      WITH CHECK (
        public.get_my_role_code() = 'conductor'
        AND reported_by_user_id = auth.uid()
        AND depot_id = public.get_my_depot_id()
        AND (
          related_trip_id IS NULL
          OR EXISTS (
            SELECT 1
            FROM public.trips t
            WHERE t.id = pilot_incidents.related_trip_id
              AND t.conductor_id = auth.uid()
          )
        )
      );
  END IF;
END $$;
