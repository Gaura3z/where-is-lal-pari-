-- =============================================================================
-- WHERE IS MY LAL PARI — MSRTC
-- Migration: Phase 13 — Security, RLS Scoping & Public Telemetry Hardening
-- =============================================================================
-- Preserves all existing tables, data, and workflows while tightening two
-- security findings identified during the Phase 13 audit:
--   1. Tighten `public.bus_seat_configurations` write RLS so:
--      - Only active Corporation admins can manage global bus_type_id layouts.
--      - Depot Managers & Depot Operations officers can only manage bus-level
--        seat configurations belonging to their own assigned depot via
--        `public.can_manage_depot_fleet(depot_id)`.
--      - Division officers can only manage bus-level seat configurations for
--        depots within their assigned division.
--   2. Remove internal staff UUID (`confirmed_by`) from public passenger RPC
--      `public.search_passenger_live_trips` output so no internal staff user IDs
--      are exposed to anonymous passenger queries.
-- =============================================================================

-- 1. Harden bus_seat_configurations write policy (replace overly broad FOR ALL policy)
DROP POLICY IF EXISTS "Authorized officers can manage seat configurations"
  ON public.bus_seat_configurations;

CREATE POLICY "Corporation admins can manage global seat configurations"
  ON public.bus_seat_configurations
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

CREATE POLICY "Depot officers can manage own depot bus seat overrides"
  ON public.bus_seat_configurations
  FOR ALL
  TO authenticated
  USING (
    bus_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.buses b
      WHERE b.id = bus_seat_configurations.bus_id
        AND public.can_manage_depot_fleet(b.depot_id)
    )
  )
  WITH CHECK (
    bus_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.buses b
      WHERE b.id = bus_seat_configurations.bus_id
        AND public.can_manage_depot_fleet(b.depot_id)
    )
  );

-- 2. Harden public passenger search RPC: keep identical contract while setting
--    confirmed_by to null for anonymous/passenger callers (zero internal staff UUID exposure)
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
              'confirmed_by', null,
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

GRANT EXECUTE ON FUNCTION public.search_passenger_live_trips(text, text, date) TO anon, authenticated, service_role;
