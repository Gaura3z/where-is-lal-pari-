-- =============================================================================
-- WHERE IS MY LAL PARI — MSRTC
-- Migration: Phase 12 — AI-Powered Smart Bus Recommendation System & Analytics
-- =============================================================================
-- Reuses existing core tables (divisions, depots, bus_stands, routes,
-- route_stops, trips, service_timetables, bus_live_locations, trip_stop_events,
-- bookings, booking_passengers, booking_seat_locks, route_fares, profiles,
-- roles) and adds:
-- 1. public.ai_recommendation_config: Configurable recommendation scoring
--    weights, significant delay threshold, and connecting transfer windows.
-- 2. public.ai_recommendation_events: Privacy-preserving, anonymized analytics
--    for most searched routes, frequently requested journeys, unavailable
--    routes, alternative bus suggestions, and AI assistant usage.
--    STRICTLY ZERO PASSENGER PII (no name, mobile, email, or IP address).
-- 3. Strict Row Level Security respecting existing MSRTC hierarchy
--    (Corporation -> Division -> Depot Manager / Depot Operations).
-- =============================================================================

-- 1. Configurable Smart Recommendation Scoring Rules
CREATE TABLE IF NOT EXISTS public.ai_recommendation_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_code text NOT NULL UNIQUE,
  availability_weight integer NOT NULL DEFAULT 28 CHECK (availability_weight BETWEEN 0 AND 100),
  arrival_weight integer NOT NULL DEFAULT 22 CHECK (arrival_weight BETWEEN 0 AND 100),
  departure_preference_weight integer NOT NULL DEFAULT 18 CHECK (departure_preference_weight BETWEEN 0 AND 100),
  duration_weight integer NOT NULL DEFAULT 16 CHECK (duration_weight BETWEEN 0 AND 100),
  punctuality_weight integer NOT NULL DEFAULT 16 CHECK (punctuality_weight BETWEEN 0 AND 100),
  direct_route_bonus integer NOT NULL DEFAULT 10 CHECK (direct_route_bonus BETWEEN 0 AND 40),
  significant_delay_threshold_minutes integer NOT NULL DEFAULT 15 CHECK (significant_delay_threshold_minutes BETWEEN 5 AND 120),
  min_transfer_minutes integer NOT NULL DEFAULT 15 CHECK (min_transfer_minutes BETWEEN 5 AND 120),
  max_transfer_minutes integer NOT NULL DEFAULT 180 CHECK (max_transfer_minutes BETWEEN 30 AND 480),
  is_active boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_recommendation_transfer_window_chk CHECK (max_transfer_minutes > min_transfer_minutes)
);

INSERT INTO public.ai_recommendation_config (
  config_code,
  availability_weight,
  arrival_weight,
  departure_preference_weight,
  duration_weight,
  punctuality_weight,
  direct_route_bonus,
  significant_delay_threshold_minutes,
  min_transfer_minutes,
  max_transfer_minutes,
  is_active
)
VALUES (
  'default',
  28,
  22,
  18,
  16,
  16,
  10,
  15,
  15,
  180,
  true
)
ON CONFLICT (config_code) DO NOTHING;

-- 2. Anonymized AI Recommendation & Travel Assistant Analytics Events (ZERO PII)
CREATE TABLE IF NOT EXISTS public.ai_recommendation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL CHECK (
    event_type IN (
      'recommendation_search',
      'alternative_suggestion',
      'unavailable_route',
      'delay_alert',
      'connecting_journey',
      'assistant_chat'
    )
  ),
  division_id uuid REFERENCES public.divisions(id) ON DELETE SET NULL,
  depot_id uuid REFERENCES public.depots(id) ON DELETE SET NULL,
  route_id uuid REFERENCES public.routes(id) ON DELETE SET NULL,
  from_stand text NOT NULL CHECK (length(trim(from_stand)) BETWEEN 1 AND 160),
  to_stand text NOT NULL CHECK (length(trim(to_stand)) BETWEEN 1 AND 160),
  journey_date date,
  language_code text NOT NULL DEFAULT 'en' CHECK (language_code IN ('en', 'mr', 'hi', 'gu', 'kn', 'te')),
  preference_mode text NOT NULL DEFAULT 'balanced' CHECK (
    preference_mode IN (
      'balanced',
      'earliest_arrival',
      'earliest_departure',
      'shortest_duration',
      'direct_preferred'
    )
  ),
  direct_services_count integer NOT NULL DEFAULT 0 CHECK (direct_services_count >= 0),
  available_services_count integer NOT NULL DEFAULT 0 CHECK (available_services_count >= 0),
  alternatives_count integer NOT NULL DEFAULT 0 CHECK (alternatives_count >= 0),
  connecting_count integer NOT NULL DEFAULT 0 CHECK (connecting_count >= 0),
  had_delayed_alert boolean NOT NULL DEFAULT false,
  ai_provider_status text NOT NULL DEFAULT 'deterministic_only' CHECK (
    ai_provider_status IN ('gemini_live', 'unavailable_fallback', 'deterministic_only')
  ),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_rec_events_created_at
  ON public.ai_recommendation_events (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_rec_events_depot_created
  ON public.ai_recommendation_events (depot_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_rec_events_division_created
  ON public.ai_recommendation_events (division_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_rec_events_corridor
  ON public.ai_recommendation_events (lower(from_stand), lower(to_stand));

CREATE INDEX IF NOT EXISTS idx_ai_rec_events_type
  ON public.ai_recommendation_events (event_type, created_at DESC);

-- Updated-at trigger for config table
CREATE OR REPLACE FUNCTION public.touch_phase12_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ai_recommendation_config_updated_at ON public.ai_recommendation_config;
CREATE TRIGGER trg_ai_recommendation_config_updated_at
  BEFORE UPDATE ON public.ai_recommendation_config
  FOR EACH ROW EXECUTE FUNCTION public.touch_phase12_updated_at();

-- =============================================================================
-- 3. Strict Row Level Security (Corporation / Division / Depot Hierarchy)
-- =============================================================================
ALTER TABLE public.ai_recommendation_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_recommendation_events ENABLE ROW LEVEL SECURITY;

-- Passengers NEVER access raw analytics or config tables directly via anon key
REVOKE ALL ON public.ai_recommendation_config FROM anon;
REVOKE ALL ON public.ai_recommendation_events FROM anon;

DROP POLICY IF EXISTS "Authorized staff can view recommendation config" ON public.ai_recommendation_config;
CREATE POLICY "Authorized staff can view recommendation config"
  ON public.ai_recommendation_config FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND r.code IN ('corporation', 'division', 'depot_manager', 'depot_operations')
    )
  );

DROP POLICY IF EXISTS "Corporation admins can manage recommendation config" ON public.ai_recommendation_config;
CREATE POLICY "Corporation admins can manage recommendation config"
  ON public.ai_recommendation_config FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND r.code = 'corporation'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND r.code = 'corporation'
    )
  );

DROP POLICY IF EXISTS "Authorized staff can view scoped AI recommendation analytics" ON public.ai_recommendation_events;
CREATE POLICY "Authorized staff can view scoped AI recommendation analytics"
  ON public.ai_recommendation_events FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND (
          r.code = 'corporation'
          OR (
            r.code = 'division'
            AND (
              ai_recommendation_events.division_id = p.division_id
              OR (
                ai_recommendation_events.depot_id IS NOT NULL
                AND public.can_access_depot(ai_recommendation_events.depot_id)
              )
            )
          )
          OR (
            r.code IN ('depot_manager', 'depot_operations')
            AND ai_recommendation_events.depot_id IS NOT NULL
            AND public.can_access_depot(ai_recommendation_events.depot_id)
          )
        )
    )
  );

-- Only server-side service_role writes anonymized analytics events via /api/ai/*
REVOKE INSERT, UPDATE, DELETE ON public.ai_recommendation_events FROM authenticated;
GRANT SELECT ON public.ai_recommendation_events TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_recommendation_config TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_recommendation_events TO service_role;
