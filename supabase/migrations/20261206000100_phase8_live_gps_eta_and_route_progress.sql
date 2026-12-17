-- =============================================================================
-- WHERE IS MY LAL PARI — MSRTC
-- Migration: Phase 8 — Live Bus ETA, Delay Detection & Route Progress
-- =============================================================================
-- Adds:
-- 1. Optional WGS-84 coordinates (latitude, longitude) on public.bus_stands.
-- 2. public.bus_live_locations: real-time driver mobile GPS telemetry per trip
--    with strict bus-to-trip integrity trigger and RLS.
-- 3. public.trip_stop_events: confirmed stop-arrival and departure events per
--    trip stop with route integrity trigger and RLS.
-- 4. Public passenger-safe SECURITY DEFINER RPCs (zero staff PII):
--    - public.get_public_bus_stands()
--    - public.search_passenger_live_trips(p_from_query, p_to_query, p_journey_date)
-- 5. Supabase Realtime publication registration for live telemetry tables.
-- =============================================================================

-- 1. Extend bus_stands with optional GPS coordinates (non-breaking)
ALTER TABLE public.bus_stands
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'bus_stands_latitude_range_chk'
  ) THEN
    ALTER TABLE public.bus_stands
      ADD CONSTRAINT bus_stands_latitude_range_chk
      CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'bus_stands_longitude_range_chk'
  ) THEN
    ALTER TABLE public.bus_stands
      ADD CONSTRAINT bus_stands_longitude_range_chk
      CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180));
  END IF;
END $$;

-- 2. Real-time driver mobile GPS telemetry table (one live row per trip)
-- Intentionally contains zero staff PII so passenger realtime subscriptions
-- cannot observe driver or conductor identities.
CREATE TABLE IF NOT EXISTS public.bus_live_locations (
  trip_id uuid PRIMARY KEY REFERENCES public.trips(id) ON DELETE CASCADE,
  bus_id uuid NOT NULL REFERENCES public.buses(id) ON DELETE RESTRICT,
  depot_id uuid NOT NULL REFERENCES public.depots(id) ON DELETE RESTRICT,
  latitude double precision,
  longitude double precision,
  accuracy_meters double precision CHECK (accuracy_meters IS NULL OR accuracy_meters >= 0),
  speed_kmph double precision CHECK (speed_kmph IS NULL OR (speed_kmph >= 0 AND speed_kmph <= 180)),
  heading_deg double precision CHECK (heading_deg IS NULL OR (heading_deg >= 0 AND heading_deg <= 360)),
  gps_recorded_at timestamptz NOT NULL,
  server_received_at timestamptz NOT NULL DEFAULT now(),
  tracking_state text NOT NULL DEFAULT 'active'
    CHECK (tracking_state IN ('active', 'paused', 'permission_denied', 'offline', 'stopped')),
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bus_live_locations_depot_id
  ON public.bus_live_locations (depot_id);

CREATE INDEX IF NOT EXISTS idx_bus_live_locations_bus_id
  ON public.bus_live_locations (bus_id);

CREATE INDEX IF NOT EXISTS idx_bus_live_locations_updated_at
  ON public.bus_live_locations (updated_at DESC);

-- Integrity trigger: ensures GPS telemetry matches assigned trip, bus, depot, and active status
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
  SELECT id, bus_id, depot_id, driver_id, trip_status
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

  -- Enforce that a driver can only publish GPS for a trip explicitly assigned to them
  IF auth.uid() IS NOT NULL THEN
    SELECT r.code
    INTO v_caller_role
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = auth.uid();

    IF v_caller_role = 'driver' AND v_trip.driver_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Drivers may only broadcast GPS for their own assigned trip.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  NEW.server_received_at := now();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_bus_live_location_integrity ON public.bus_live_locations;
CREATE TRIGGER trg_enforce_bus_live_location_integrity
  BEFORE INSERT OR UPDATE ON public.bus_live_locations
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_bus_live_location_integrity();

-- 3. Confirmed stop-arrival and departure events per trip
CREATE TABLE IF NOT EXISTS public.trip_stop_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  route_stop_id uuid NOT NULL REFERENCES public.route_stops(id) ON DELETE CASCADE,
  bus_stand_id uuid NOT NULL REFERENCES public.bus_stands(id) ON DELETE RESTRICT,
  depot_id uuid NOT NULL REFERENCES public.depots(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('arrived', 'departed', 'skipped')),
  confirmed_by text NOT NULL DEFAULT 'driver'
    CHECK (confirmed_by IN ('driver_gps_auto', 'driver', 'conductor', 'depot_staff')),
  arrived_at timestamptz,
  departed_at timestamptz,
  delay_minutes integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trip_id, route_stop_id)
);

CREATE INDEX IF NOT EXISTS idx_trip_stop_events_trip_id
  ON public.trip_stop_events (trip_id);

CREATE INDEX IF NOT EXISTS idx_trip_stop_events_depot_id
  ON public.trip_stop_events (depot_id);

CREATE OR REPLACE FUNCTION public.enforce_trip_stop_event_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trip record;
  v_stop record;
BEGIN
  SELECT id, route_id, depot_id, trip_status
  INTO v_trip
  FROM public.trips
  WHERE id = NEW.trip_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stop event rejected: trip does not exist.'
      USING ERRCODE = '23503';
  END IF;

  IF v_trip.trip_status = 'cancelled' THEN
    RAISE EXCEPTION 'Stop event rejected: cannot confirm stops on a cancelled trip.'
      USING ERRCODE = '22023';
  END IF;

  SELECT id, route_id, bus_stand_id
  INTO v_stop
  FROM public.route_stops
  WHERE id = NEW.route_stop_id;

  IF NOT FOUND OR v_stop.route_id <> v_trip.route_id THEN
    RAISE EXCEPTION 'Stop event rejected: route stop does not belong to this trip route.'
      USING ERRCODE = '22023';
  END IF;

  NEW.bus_stand_id := v_stop.bus_stand_id;
  NEW.depot_id := v_trip.depot_id;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_trip_stop_event_integrity ON public.trip_stop_events;
CREATE TRIGGER trg_enforce_trip_stop_event_integrity
  BEFORE INSERT OR UPDATE ON public.trip_stop_events
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_trip_stop_event_integrity();

-- 4. Row Level Security for bus_live_locations and trip_stop_events
ALTER TABLE public.bus_live_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_stop_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public and staff can view live bus locations" ON public.bus_live_locations;
CREATE POLICY "Public and staff can view live bus locations"
  ON public.bus_live_locations
  FOR SELECT
  TO anon, authenticated
  USING (true);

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
        AND t.driver_id = auth.uid()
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
        AND t.driver_id = auth.uid()
    )
  )
  WITH CHECK (
    public.can_manage_depot_trips(depot_id)
    OR EXISTS (
      SELECT 1
      FROM public.trips t
      WHERE t.id = bus_live_locations.trip_id
        AND t.driver_id = auth.uid()
        AND t.bus_id = bus_live_locations.bus_id
    )
  );

DROP POLICY IF EXISTS "Public and staff can view trip stop events" ON public.trip_stop_events;
CREATE POLICY "Public and staff can view trip stop events"
  ON public.trip_stop_events
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Assigned crew and authorized depot staff can insert stop events" ON public.trip_stop_events;
CREATE POLICY "Assigned crew and authorized depot staff can insert stop events"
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
        AND t.trip_status <> 'cancelled'
    )
  );

DROP POLICY IF EXISTS "Assigned crew and authorized depot staff can update stop events" ON public.trip_stop_events;
CREATE POLICY "Assigned crew and authorized depot staff can update stop events"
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
    )
  )
  WITH CHECK (
    public.can_manage_depot_trips(depot_id)
    OR EXISTS (
      SELECT 1
      FROM public.trips t
      WHERE t.id = trip_stop_events.trip_id
        AND (t.driver_id = auth.uid() OR t.conductor_id = auth.uid())
        AND t.trip_status <> 'cancelled'
    )
  );

-- 5. Public passenger-safe SECURITY DEFINER RPCs (strictly zero staff PII)

CREATE OR REPLACE FUNCTION public.get_public_bus_stands()
RETURNS TABLE (
  id uuid,
  code text,
  name text,
  city text,
  district text,
  state text,
  latitude double precision,
  longitude double precision
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    bs.id,
    bs.code,
    bs.name,
    bs.city,
    bs.district,
    bs.state,
    bs.latitude,
    bs.longitude
  FROM public.bus_stands bs
  WHERE bs.status = 'active'
  ORDER BY bs.name ASC;
$$;

CREATE OR REPLACE FUNCTION public.search_passenger_live_trips(
  p_from_query text,
  p_to_query text,
  p_journey_date date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from text := trim(coalesce(p_from_query, ''));
  v_to text := trim(coalesce(p_to_query, ''));
  v_results jsonb;
BEGIN
  IF length(v_from) = 0 OR length(v_to) = 0 OR p_journey_date IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT coalesce(jsonb_agg(item ORDER BY item->>'scheduled_departure' ASC), '[]'::jsonb)
  INTO v_results
  FROM (
    SELECT jsonb_build_object(
      'trip_id', t.id,
      'trip_code', t.trip_code,
      'journey_date', t.journey_date,
      'trip_status', t.trip_status,
      'scheduled_departure', t.scheduled_departure,
      'scheduled_arrival', t.scheduled_arrival,
      'actual_departure', t.actual_departure,
      'actual_arrival', t.actual_arrival,
      'bus_id', t.bus_id,
      'bus_registration_number', b.registration_number,
      'bus_type_name', bt.name,
      'depot_name', d.name,
      'route_id', r.id,
      'route_code', r.route_code,
      'route_name', r.route_name,
      'route_distance_km', r.distance_km,
      'route_estimated_duration_minutes', r.estimated_duration_minutes,
      'boarding_stop_id', from_rs.id,
      'boarding_stand_id', from_bs.id,
      'boarding_stand_name', from_bs.name,
      'boarding_stop_sequence', from_rs.stop_sequence,
      'destination_stop_id', to_rs.id,
      'destination_stand_id', to_bs.id,
      'destination_stand_name', to_bs.name,
      'destination_stop_sequence', to_rs.stop_sequence,
      'stops', (
        SELECT coalesce(
          jsonb_agg(
            jsonb_build_object(
              'route_stop_id', rs.id,
              'bus_stand_id', bs.id,
              'stand_code', bs.code,
              'stand_name', bs.name,
              'city', bs.city,
              'stop_sequence', rs.stop_sequence,
              'distance_from_origin_km', rs.distance_from_origin_km,
              'scheduled_offset_minutes', rs.scheduled_offset_minutes,
              'latitude', bs.latitude,
              'longitude', bs.longitude
            )
            ORDER BY rs.stop_sequence ASC
          ),
          '[]'::jsonb
        )
        FROM public.route_stops rs
        JOIN public.bus_stands bs ON bs.id = rs.bus_stand_id
        WHERE rs.route_id = r.id
      ),
      'live_location', (
        SELECT jsonb_build_object(
          'trip_id', bll.trip_id,
          'bus_id', bll.bus_id,
          'depot_id', bll.depot_id,
          'latitude', bll.latitude,
          'longitude', bll.longitude,
          'accuracy_meters', bll.accuracy_meters,
          'speed_kmph', bll.speed_kmph,
          'heading_deg', bll.heading_deg,
          'gps_recorded_at', bll.gps_recorded_at,
          'server_received_at', bll.server_received_at,
          'tracking_state', bll.tracking_state,
          'is_active', bll.is_active,
          'updated_at', bll.updated_at
        )
        FROM public.bus_live_locations bll
        WHERE bll.trip_id = t.id
        LIMIT 1
      ),
      'stop_events', (
        SELECT coalesce(
          jsonb_agg(
            jsonb_build_object(
              'id', tse.id,
              'trip_id', tse.trip_id,
              'route_stop_id', tse.route_stop_id,
              'bus_stand_id', tse.bus_stand_id,
              'depot_id', tse.depot_id,
              'event_type', tse.event_type,
              'confirmed_by', tse.confirmed_by,
              'arrived_at', tse.arrived_at,
              'departed_at', tse.departed_at,
              'delay_minutes', tse.delay_minutes,
              'created_at', tse.created_at,
              'updated_at', tse.updated_at
            )
            ORDER BY tse.created_at ASC
          ),
          '[]'::jsonb
        )
        FROM public.trip_stop_events tse
        WHERE tse.trip_id = t.id
      )
    ) AS item
    FROM public.trips t
    JOIN public.routes r ON r.id = t.route_id AND r.status = 'active'
    JOIN public.depots d ON d.id = t.depot_id
    LEFT JOIN public.buses b ON b.id = t.bus_id
    LEFT JOIN public.bus_types bt ON bt.id = b.bus_type_id
    JOIN public.route_stops from_rs ON from_rs.route_id = r.id
    JOIN public.bus_stands from_bs ON from_bs.id = from_rs.bus_stand_id
    JOIN public.route_stops to_rs ON to_rs.route_id = r.id
    JOIN public.bus_stands to_bs ON to_bs.id = to_rs.bus_stand_id
    WHERE t.journey_date = p_journey_date
      AND from_rs.stop_sequence < to_rs.stop_sequence
      AND (
        from_bs.name ILIKE '%' || v_from || '%'
        OR from_bs.city ILIKE '%' || v_from || '%'
        OR from_bs.code ILIKE '%' || v_from || '%'
      )
      AND (
        to_bs.name ILIKE '%' || v_to || '%'
        OR to_bs.city ILIKE '%' || v_to || '%'
        OR to_bs.code ILIKE '%' || v_to || '%'
      )
  ) matched_trips;

  RETURN coalesce(v_results, '[]'::jsonb);
END;
$$;

-- 6. Grants
GRANT SELECT ON public.bus_live_locations TO anon, authenticated;
GRANT INSERT, UPDATE ON public.bus_live_locations TO authenticated;
GRANT ALL ON public.bus_live_locations TO service_role;

GRANT SELECT ON public.trip_stop_events TO anon, authenticated;
GRANT INSERT, UPDATE ON public.trip_stop_events TO authenticated;
GRANT ALL ON public.trip_stop_events TO service_role;

GRANT EXECUTE ON FUNCTION public.get_public_bus_stands() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.search_passenger_live_trips(text, text, date) TO anon, authenticated, service_role;

-- 7. Register live tracking tables in Supabase Realtime publication
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.bus_live_locations;
    EXCEPTION WHEN duplicate_object THEN
      NULL;
    END;

    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.trip_stop_events;
    EXCEPTION WHEN duplicate_object THEN
      NULL;
    END;
  END IF;
END $$;
