-- =============================================================================
-- WHERE IS MY LAL PARI — MSRTC
-- Migration: Phase 9 — Official MSRTC Data Integration & Service Timetables
-- =============================================================================
-- Reuses existing core tables (divisions, depots, bus_stands, bus_types, buses,
-- routes, route_stops, trips, bus_live_locations, trip_stop_events) and adds:
-- 1. public.official_data_sources: Tracks authorized official API / verified
--    dataset sources, sync timestamps, and honest connection status.
-- 2. public.official_data_import_batches: Tracks CSV/Excel imports and API sync
--    runs with depot scoping, validation errors, and rollback/overwrite audit.
-- 3. public.service_timetables: Verified recurring MSRTC bus timetables with
--    scheduled departure/arrival times, operating days (Mon..Sun), and status.
-- 4. Links public.trips.timetable_id -> public.service_timetables(id) so each
--    daily bus assignment remains independent per date (e.g., bus MH 20 EX 1644
--    can serve Vaijapur->Pune on one date and another route on another date).
-- 5. Upgrades public.search_passenger_live_trips(...) to combine live/scheduled
--    daily trips with verified recurring timetables while clearly distinguishing
--    tracked live buses from scheduled-only services (strictly zero staff PII).
-- =============================================================================

-- 1. Official Data Sources Registry
CREATE TABLE IF NOT EXISTS public.official_data_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_code text NOT NULL UNIQUE,
  source_name text NOT NULL,
  source_type text NOT NULL CHECK (source_type IN ('official_api', 'verified_csv_excel', 'open_dataset')),
  provider_name text NOT NULL,
  is_official_api_available boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'not_connected'
    CHECK (status IN ('connected', 'not_connected', 'sync_failed', 'manual_import_only')),
  sync_interval_minutes integer CHECK (sync_interval_minutes IS NULL OR sync_interval_minutes > 0),
  last_sync_started_at timestamptz,
  last_successful_sync_at timestamptz,
  last_sync_error text,
  records_synced_count integer NOT NULL DEFAULT 0,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Seed truthful baseline official source records (never claims an unavailable API is connected)
INSERT INTO public.official_data_sources (
  source_code,
  source_name,
  source_type,
  provider_name,
  is_official_api_available,
  status,
  notes
)
VALUES
  (
    'msrtc_official_api',
    'Official MSRTC Transit API',
    'official_api',
    'Maharashtra State Road Transport Corporation (MSRTC / MahaIT)',
    false,
    'not_connected',
    'MSRTC does not currently publish an open public developer API or GTFS feed. Configure server-side MSRTC_OFFICIAL_API_URL and MSRTC_OFFICIAL_API_KEY once formal institutional API access is granted.'
  ),
  (
    'msrtc_verified_file_import',
    'Authorized MSRTC Verified CSV / Excel Import',
    'verified_csv_excel',
    'MSRTC Authorized Depot & Corporation Officers',
    false,
    'manual_import_only',
    'Supports validated CSV and Excel (.xlsx) imports for depots, bus stands, buses, routes, timetables, operating days, and daily trip assignments.'
  )
ON CONFLICT (source_code) DO NOTHING;

-- 2. Official Data Import & Synchronization History Batches
CREATE TABLE IF NOT EXISTS public.official_data_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  data_source_id uuid REFERENCES public.official_data_sources(id) ON DELETE SET NULL,
  batch_type text NOT NULL CHECK (batch_type IN ('csv_import', 'excel_import', 'api_sync')),
  dataset_kind text NOT NULL CHECK (
    dataset_kind IN ('depots', 'bus_stands', 'buses', 'routes', 'timetables', 'daily_trips', 'full_sync')
  ),
  file_name text,
  depot_id uuid REFERENCES public.depots(id) ON DELETE SET NULL,
  uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  overwrite_confirmed boolean NOT NULL DEFAULT false,
  status text NOT NULL CHECK (status IN ('validated', 'completed', 'completed_with_errors', 'failed')),
  total_rows integer NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  inserted_count integer NOT NULL DEFAULT 0 CHECK (inserted_count >= 0),
  updated_count integer NOT NULL DEFAULT 0 CHECK (updated_count >= 0),
  skipped_count integer NOT NULL DEFAULT 0 CHECK (skipped_count >= 0),
  error_count integer NOT NULL DEFAULT 0 CHECK (error_count >= 0),
  validation_errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  summary text,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_official_import_batches_created_at
  ON public.official_data_import_batches (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_official_import_batches_depot_id
  ON public.official_data_import_batches (depot_id);

CREATE INDEX IF NOT EXISTS idx_official_import_batches_status
  ON public.official_data_import_batches (status);

-- 3. Verified Service Timetables (Recurring Route Schedules + Operating Days)
CREATE TABLE IF NOT EXISTS public.service_timetables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  timetable_code text NOT NULL UNIQUE,
  service_name text NOT NULL,
  route_id uuid NOT NULL REFERENCES public.routes(id) ON DELETE RESTRICT,
  depot_id uuid NOT NULL REFERENCES public.depots(id) ON DELETE RESTRICT,
  bus_type_id uuid REFERENCES public.bus_types(id) ON DELETE SET NULL,
  scheduled_departure_time time NOT NULL,
  scheduled_arrival_time time NOT NULL,
  arrival_day_offset smallint NOT NULL DEFAULT 0 CHECK (arrival_day_offset BETWEEN 0 AND 2),
  operating_days text[] NOT NULL DEFAULT ARRAY['Mon','Tue','Wed','Thu','Fri','Sat','Sun']::text[],
  service_status text NOT NULL DEFAULT 'active'
    CHECK (service_status IN ('active', 'suspended', 'seasonal', 'cancelled')),
  effective_from date,
  effective_to date,
  data_source_id uuid REFERENCES public.official_data_sources(id) ON DELETE SET NULL,
  import_batch_id uuid REFERENCES public.official_data_import_batches(id) ON DELETE SET NULL,
  is_verified boolean NOT NULL DEFAULT true,
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_timetables_operating_days_valid_chk CHECK (
    cardinality(operating_days) >= 1
    AND operating_days <@ ARRAY['Mon','Tue','Wed','Thu','Fri','Sat','Sun']::text[]
  ),
  CONSTRAINT service_timetables_times_valid_chk CHECK (
    arrival_day_offset > 0 OR scheduled_arrival_time > scheduled_departure_time
  ),
  CONSTRAINT service_timetables_effective_dates_chk CHECK (
    effective_from IS NULL OR effective_to IS NULL OR effective_to >= effective_from
  )
);

CREATE INDEX IF NOT EXISTS idx_service_timetables_route_id
  ON public.service_timetables (route_id);

CREATE INDEX IF NOT EXISTS idx_service_timetables_depot_id
  ON public.service_timetables (depot_id);

CREATE INDEX IF NOT EXISTS idx_service_timetables_status
  ON public.service_timetables (service_status);

-- 4. Non-breaking provenance & timetable linkage on existing core tables
ALTER TABLE public.trips
  ADD COLUMN IF NOT EXISTS timetable_id uuid REFERENCES public.service_timetables(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_trips_timetable_id
  ON public.trips (timetable_id);

ALTER TABLE public.routes
  ADD COLUMN IF NOT EXISTS data_source_id uuid REFERENCES public.official_data_sources(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_verified_at timestamptz;

ALTER TABLE public.buses
  ADD COLUMN IF NOT EXISTS data_source_id uuid REFERENCES public.official_data_sources(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_verified_at timestamptz;

ALTER TABLE public.bus_stands
  ADD COLUMN IF NOT EXISTS data_source_id uuid REFERENCES public.official_data_sources(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_verified_at timestamptz;

-- Ensure updated_at triggers stay fresh on new tables
CREATE OR REPLACE FUNCTION public.touch_phase9_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_official_data_sources_updated_at ON public.official_data_sources;
CREATE TRIGGER trg_official_data_sources_updated_at
  BEFORE UPDATE ON public.official_data_sources
  FOR EACH ROW EXECUTE FUNCTION public.touch_phase9_updated_at();

DROP TRIGGER IF EXISTS trg_service_timetables_updated_at ON public.service_timetables;
CREATE TRIGGER trg_service_timetables_updated_at
  BEFORE UPDATE ON public.service_timetables
  FOR EACH ROW EXECUTE FUNCTION public.touch_phase9_updated_at();

-- 5. Strict Row Level Security (Depot-wise & Role-scoped)
ALTER TABLE public.official_data_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.official_data_import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_timetables ENABLE ROW LEVEL SECURITY;

-- official_data_sources: only authorized staff can read; ONLY Corporation can mutate
DROP POLICY IF EXISTS "Authorized staff can view official data sources" ON public.official_data_sources;
CREATE POLICY "Authorized staff can view official data sources"
  ON public.official_data_sources
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND r.code IN ('corporation', 'division', 'depot_manager', 'depot_operations')
    )
  );

DROP POLICY IF EXISTS "Corporation admins can manage official data sources" ON public.official_data_sources;
CREATE POLICY "Corporation admins can manage official data sources"
  ON public.official_data_sources
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND r.code = 'corporation'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND r.code = 'corporation'
    )
  );

-- official_data_import_batches: scoped strictly by role & depot (Vaijapur Depot cannot see/edit another depot)
DROP POLICY IF EXISTS "Authorized staff can view scoped import batches" ON public.official_data_import_batches;
CREATE POLICY "Authorized staff can view scoped import batches"
  ON public.official_data_import_batches
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND (
          r.code = 'corporation'
          OR (
            r.code = 'division'
            AND official_data_import_batches.depot_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.depots d
              WHERE d.id = official_data_import_batches.depot_id
                AND d.division_id = p.division_id
            )
          )
          OR (
            r.code IN ('depot_manager', 'depot_operations')
            AND official_data_import_batches.depot_id = p.depot_id
          )
        )
    )
  );

DROP POLICY IF EXISTS "Authorized officers can create scoped import batches" ON public.official_data_import_batches;
CREATE POLICY "Authorized officers can create scoped import batches"
  ON public.official_data_import_batches
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND (
          r.code = 'corporation'
          OR (
            r.code IN ('depot_manager', 'depot_operations')
            AND official_data_import_batches.depot_id = p.depot_id
          )
        )
    )
  );

DROP POLICY IF EXISTS "Authorized officers can update own scoped import batches" ON public.official_data_import_batches;
CREATE POLICY "Authorized officers can update own scoped import batches"
  ON public.official_data_import_batches
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND (
          r.code = 'corporation'
          OR (
            r.code IN ('depot_manager', 'depot_operations')
            AND official_data_import_batches.depot_id = p.depot_id
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND (
          r.code = 'corporation'
          OR (
            r.code IN ('depot_manager', 'depot_operations')
            AND official_data_import_batches.depot_id = p.depot_id
          )
        )
    )
  );

-- service_timetables: depot-wise isolation (Vaijapur Depot users cannot modify another depot)
DROP POLICY IF EXISTS "Authorized staff can view scoped service timetables" ON public.service_timetables;
CREATE POLICY "Authorized staff can view scoped service timetables"
  ON public.service_timetables
  FOR SELECT
  TO authenticated
  USING (public.can_access_depot(depot_id));

DROP POLICY IF EXISTS "Authorized officers can insert scoped service timetables" ON public.service_timetables;
CREATE POLICY "Authorized officers can insert scoped service timetables"
  ON public.service_timetables
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_manage_depot_trips(depot_id));

DROP POLICY IF EXISTS "Authorized officers can update scoped service timetables" ON public.service_timetables;
CREATE POLICY "Authorized officers can update scoped service timetables"
  ON public.service_timetables
  FOR UPDATE
  TO authenticated
  USING (public.can_manage_depot_trips(depot_id))
  WITH CHECK (public.can_manage_depot_trips(depot_id));

DROP POLICY IF EXISTS "Authorized officers can delete scoped service timetables" ON public.service_timetables;
CREATE POLICY "Authorized officers can delete scoped service timetables"
  ON public.service_timetables
  FOR DELETE
  TO authenticated
  USING (public.can_manage_depot_trips(depot_id));

-- 6. Upgrade passenger-safe RPC to unify daily trips AND verified service timetables
--    Clearly distinguishes tracked buses vs scheduled trips vs verified recurring timetables.
--    Strictly zero staff PII is ever exposed to anon or passenger callers.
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
  v_day_label text;
  v_results jsonb;
BEGIN
  IF length(v_from) = 0 OR length(v_to) = 0 OR p_journey_date IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  -- Map ISO day-of-week (1=Mon .. 7=Sun) to canonical operating_days token
  v_day_label := (ARRAY['Mon','Tue','Wed','Thu','Fri','Sat','Sun'])[extract(isodow FROM p_journey_date)::int];

  WITH daily_trip_items AS (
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
      'bus_type_name', coalesce(bt.name, tt_bt.name),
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
      'service_name', st.service_name,
      'timetable_code', st.timetable_code,
      'operating_days', coalesce(to_jsonb(st.operating_days), '[]'::jsonb),
      'is_verified_timetable', (st.id IS NOT NULL AND st.is_verified),
      'service_mode', CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.bus_live_locations bll_check
          WHERE bll_check.trip_id = t.id
            AND bll_check.is_active = true
            AND bll_check.tracking_state = 'active'
            AND bll_check.bus_id = t.bus_id
        ) THEN 'live_tracked'
        ELSE 'scheduled_trip'
      END,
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
    LEFT JOIN public.service_timetables st ON st.id = t.timetable_id
    LEFT JOIN public.bus_types tt_bt ON tt_bt.id = st.bus_type_id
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
  ),
  verified_timetable_items AS (
    SELECT jsonb_build_object(
      'trip_id', 'tt-' || st.id::text || '-' || p_journey_date::text,
      'trip_code', st.timetable_code,
      'journey_date', p_journey_date,
      'trip_status', CASE WHEN st.service_status = 'cancelled' THEN 'cancelled' ELSE 'scheduled' END,
      'scheduled_departure', ((p_journey_date + st.scheduled_departure_time) AT TIME ZONE 'Asia/Kolkata'),
      'scheduled_arrival', (((p_journey_date + st.arrival_day_offset) + st.scheduled_arrival_time) AT TIME ZONE 'Asia/Kolkata'),
      'actual_departure', null,
      'actual_arrival', null,
      'bus_id', null,
      'bus_registration_number', null,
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
      'service_name', st.service_name,
      'timetable_code', st.timetable_code,
      'operating_days', to_jsonb(st.operating_days),
      'is_verified_timetable', st.is_verified,
      'service_mode', 'verified_timetable',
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
      'live_location', null,
      'stop_events', '[]'::jsonb
    ) AS item
    FROM public.service_timetables st
    JOIN public.routes r ON r.id = st.route_id AND r.status = 'active'
    JOIN public.depots d ON d.id = st.depot_id
    LEFT JOIN public.bus_types bt ON bt.id = st.bus_type_id
    JOIN public.route_stops from_rs ON from_rs.route_id = r.id
    JOIN public.bus_stands from_bs ON from_bs.id = from_rs.bus_stand_id
    JOIN public.route_stops to_rs ON to_rs.route_id = r.id
    JOIN public.bus_stands to_bs ON to_bs.id = to_rs.bus_stand_id
    WHERE st.service_status = 'active'
      AND v_day_label = ANY(st.operating_days)
      AND (st.effective_from IS NULL OR p_journey_date >= st.effective_from)
      AND (st.effective_to IS NULL OR p_journey_date <= st.effective_to)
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
      -- Do not duplicate if a daily trip already exists for this timetable on p_journey_date
      AND NOT EXISTS (
        SELECT 1
        FROM public.trips existing_t
        WHERE existing_t.timetable_id = st.id
          AND existing_t.journey_date = p_journey_date
      )
  ),
  combined AS (
    SELECT item FROM daily_trip_items
    UNION ALL
    SELECT item FROM verified_timetable_items
  )
  SELECT coalesce(jsonb_agg(item ORDER BY item->>'scheduled_departure' ASC), '[]'::jsonb)
  INTO v_results
  FROM combined;

  RETURN coalesce(v_results, '[]'::jsonb);
END;
$$;

-- 7. Grants (strict separation: anon CANNOT read admin source/import tables)
REVOKE ALL ON public.official_data_sources FROM anon;
REVOKE ALL ON public.official_data_import_batches FROM anon;
REVOKE ALL ON public.service_timetables FROM anon;

GRANT SELECT, INSERT, UPDATE ON public.official_data_sources TO authenticated;
GRANT ALL ON public.official_data_sources TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.official_data_import_batches TO authenticated;
GRANT ALL ON public.official_data_import_batches TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.service_timetables TO authenticated;
GRANT ALL ON public.service_timetables TO service_role;

GRANT EXECUTE ON FUNCTION public.search_passenger_live_trips(text, text, date) TO anon, authenticated, service_role;
