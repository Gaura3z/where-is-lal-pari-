-- =============================================================================
-- WHERE IS MY LAL PARI — MSRTC
-- Migration: Phase 10 — Online Bus Seat Booking & Reservation System
-- =============================================================================
-- Reuses existing core tables (divisions, depots, bus_stands, bus_types, buses,
-- routes, route_stops, trips, service_timetables, bus_live_locations,
-- trip_stop_events, profiles, roles) and adds:
-- 1. public.bus_seat_configurations: Per-bus-type and optional per-bus seat
--    layouts (e.g., 2+3 Ordinary Lal Pari, 2+2 Shivshahi/Hirkani/Shivneri).
-- 2. public.route_fares: Verified fare table per route/bus_type/corridor.
--    Unverified corridors return NULL fare (never fabricated).
-- 3. public.booking_cancellation_rules: Configurable cancellation tiers
--    explicitly flagged is_official_msrtc_policy = false until official rules
--    are approved and uploaded by MSRTC Corporation.
-- 4. public.booking_seat_locks: Transactional temporary seat reservations with
--    expiry timestamps and unique active-seat protection.
-- 5. public.bookings: Passenger reservation headers (PNR, route, boarding &
--    dropping points, booking_status, payment_status, payment_mode, opaque
--    ticket_verification_code).
-- 6. public.booking_passengers: Individual passenger seat assignments with
--    UNIQUE PARTIAL INDEX on (trip_id, seat_number) preventing double booking.
-- 7. public.booking_payments: Payment gateway & test-mode verification ledger
--    (NEVER stores card numbers or UPI PINs).
-- 8. public.booking_cancellations: Immutable cancellation & refund records.
-- 9. Transactional PostgreSQL RPCs with pg_advisory_xact_lock preventing
--    concurrent double-booking under race conditions.
-- =============================================================================

-- 1. Bus Seat Configurations (per bus_type and optional per-bus override)
CREATE TABLE IF NOT EXISTS public.bus_seat_configurations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_code text NOT NULL UNIQUE,
  config_name text NOT NULL,
  bus_type_id uuid REFERENCES public.bus_types(id) ON DELETE SET NULL,
  bus_id uuid UNIQUE REFERENCES public.buses(id) ON DELETE CASCADE,
  layout_pattern text NOT NULL CHECK (layout_pattern IN ('2x3', '2x2', '2x1', 'sleeper_2x1', 'custom')),
  total_seats integer NOT NULL CHECK (total_seats BETWEEN 10 AND 80),
  left_columns smallint NOT NULL DEFAULT 2 CHECK (left_columns BETWEEN 1 AND 3),
  right_columns smallint NOT NULL DEFAULT 3 CHECK (right_columns BETWEEN 1 AND 3),
  rear_row_seats smallint NOT NULL DEFAULT 5 CHECK (rear_row_seats BETWEEN 0 AND 6),
  has_sleeper_berths boolean NOT NULL DEFAULT false,
  seat_map jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_verified boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bus_seat_configurations_target_chk CHECK (
    bus_type_id IS NOT NULL OR bus_id IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_bus_seat_configurations_bus_type
  ON public.bus_seat_configurations (bus_type_id)
  WHERE is_active = true;

-- 2. Verified Route Corridor Fares (only verified fares are shown to passengers)
CREATE TABLE IF NOT EXISTS public.route_fares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id uuid NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
  bus_type_id uuid REFERENCES public.bus_types(id) ON DELETE SET NULL,
  from_stand_id uuid NOT NULL REFERENCES public.bus_stands(id) ON DELETE RESTRICT,
  to_stand_id uuid NOT NULL REFERENCES public.bus_stands(id) ON DELETE RESTRICT,
  base_fare_inr numeric(10, 2) NOT NULL CHECK (base_fare_inr > 0),
  reservation_fee_inr numeric(10, 2) NOT NULL DEFAULT 0 CHECK (reservation_fee_inr >= 0),
  is_verified boolean NOT NULL DEFAULT false,
  effective_from date,
  effective_to date,
  source_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT route_fares_different_stands_chk CHECK (from_stand_id <> to_stand_id),
  CONSTRAINT route_fares_unique_corridor UNIQUE (route_id, bus_type_id, from_stand_id, to_stand_id)
);

CREATE INDEX IF NOT EXISTS idx_route_fares_lookup
  ON public.route_fares (route_id, from_stand_id, to_stand_id)
  WHERE is_verified = true;

-- 3. Configurable Booking Cancellation Rules (explicitly marked non-official until MSRTC approves)
CREATE TABLE IF NOT EXISTS public.booking_cancellation_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_code text NOT NULL UNIQUE,
  rule_label text NOT NULL,
  min_hours_before_departure integer NOT NULL CHECK (min_hours_before_departure >= 0),
  max_hours_before_departure integer CHECK (
    max_hours_before_departure IS NULL OR max_hours_before_departure > min_hours_before_departure
  ),
  refund_percentage numeric(5, 2) NOT NULL CHECK (refund_percentage BETWEEN 0 AND 100),
  flat_fee_inr numeric(10, 2) NOT NULL DEFAULT 0 CHECK (flat_fee_inr >= 0),
  is_official_msrtc_policy boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  sort_order smallint NOT NULL DEFAULT 1,
  disclaimer text NOT NULL DEFAULT 'Configurable development rule preview. Official MSRTC cancellation and refund policy applies once configured by MSRTC Corporation.',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.booking_cancellation_rules (
  rule_code,
  rule_label,
  min_hours_before_departure,
  max_hours_before_departure,
  refund_percentage,
  flat_fee_inr,
  is_official_msrtc_policy,
  sort_order
)
VALUES
  ('CFG_GT_24H', 'More than 24 hours before departure (Configurable Rule)', 24, NULL, 90.00, 0, false, 1),
  ('CFG_12_TO_24H', '12 to 24 hours before departure (Configurable Rule)', 12, 24, 75.00, 0, false, 2),
  ('CFG_4_TO_12H', '4 to 12 hours before departure (Configurable Rule)', 4, 12, 50.00, 0, false, 3),
  ('CFG_LT_4H', 'Less than 4 hours before departure (Configurable Rule)', 0, 4, 0.00, 0, false, 4)
ON CONFLICT (rule_code) DO NOTHING;

-- 4. Temporary Seat Locks (Server-Enforced Reservation Hold)
CREATE TABLE IF NOT EXISTS public.booking_seat_locks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  seat_number text NOT NULL,
  holder_session_id text NOT NULL,
  lock_token text NOT NULL,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'converted', 'released', 'expired')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Guarantees only ONE active temporary lock per (trip_id, seat_number)
CREATE UNIQUE INDEX IF NOT EXISTS idx_booking_seat_locks_active_unique
  ON public.booking_seat_locks (trip_id, seat_number)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_booking_seat_locks_trip_expires
  ON public.booking_seat_locks (trip_id, expires_at)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_booking_seat_locks_holder
  ON public.booking_seat_locks (holder_session_id, trip_id)
  WHERE status = 'active';

-- 5. Passenger Bookings (Reservation Header)
CREATE TABLE IF NOT EXISTS public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pnr_number text NOT NULL UNIQUE,
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE RESTRICT,
  depot_id uuid NOT NULL REFERENCES public.depots(id) ON DELETE RESTRICT,
  route_id uuid NOT NULL REFERENCES public.routes(id) ON DELETE RESTRICT,
  bus_id uuid REFERENCES public.buses(id) ON DELETE SET NULL,
  journey_date date NOT NULL,
  boarding_stop_id uuid REFERENCES public.route_stops(id) ON DELETE SET NULL,
  dropping_stop_id uuid REFERENCES public.route_stops(id) ON DELETE SET NULL,
  boarding_stand_name text NOT NULL,
  dropping_stand_name text NOT NULL,
  contact_mobile text NOT NULL CHECK (contact_mobile ~ '^[6-9][0-9]{9}$'),
  contact_email text,
  holder_session_id text NOT NULL,
  seat_count integer NOT NULL CHECK (seat_count BETWEEN 1 AND 6),
  base_fare_total_inr numeric(10, 2) CHECK (base_fare_total_inr IS NULL OR base_fare_total_inr >= 0),
  reservation_fee_total_inr numeric(10, 2) NOT NULL DEFAULT 0 CHECK (reservation_fee_total_inr >= 0),
  total_amount_inr numeric(10, 2) CHECK (total_amount_inr IS NULL OR total_amount_inr >= 0),
  fare_verified boolean NOT NULL DEFAULT false,
  booking_status text NOT NULL DEFAULT 'pending_payment'
    CHECK (booking_status IN ('pending_payment', 'confirmed', 'cancelled', 'completed', 'expired')),
  payment_status text NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending', 'paid', 'test_paid', 'failed', 'refund_pending', 'refunded')),
  payment_mode text NOT NULL DEFAULT 'development_test'
    CHECK (payment_mode IN ('razorpay_live', 'development_test')),
  ticket_verification_code text NOT NULL UNIQUE,
  lock_expires_at timestamptz,
  booked_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bookings_trip_id
  ON public.bookings (trip_id);

CREATE INDEX IF NOT EXISTS idx_bookings_depot_journey
  ON public.bookings (depot_id, journey_date DESC);

CREATE INDEX IF NOT EXISTS idx_bookings_mobile_lookup
  ON public.bookings (contact_mobile, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bookings_status
  ON public.bookings (booking_status);

-- 6. Booking Passengers (Individual Seats — Hard Double-Booking Prevention)
CREATE TABLE IF NOT EXISTS public.booking_passengers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE RESTRICT,
  seat_number text NOT NULL,
  full_name text NOT NULL CHECK (length(trim(full_name)) >= 2),
  age smallint NOT NULL CHECK (age BETWEEN 1 AND 120),
  gender text NOT NULL CHECK (gender IN ('male', 'female', 'other', 'prefer_not_to_say')),
  passenger_status text NOT NULL DEFAULT 'reserved'
    CHECK (passenger_status IN ('reserved', 'confirmed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Physically prevents two active/confirmed passengers from ever holding the same seat on a trip
CREATE UNIQUE INDEX IF NOT EXISTS idx_booking_passengers_active_seat_unique
  ON public.booking_passengers (trip_id, seat_number)
  WHERE passenger_status IN ('reserved', 'confirmed');

CREATE INDEX IF NOT EXISTS idx_booking_passengers_booking_id
  ON public.booking_passengers (booking_id);

-- 7. Booking Payments Ledger (NEVER stores card numbers, CVV, or UPI PINs)
CREATE TABLE IF NOT EXISTS public.booking_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('razorpay', 'development_test')),
  provider_order_id text NOT NULL UNIQUE,
  provider_payment_id text UNIQUE,
  amount_inr numeric(10, 2) NOT NULL DEFAULT 0 CHECK (amount_inr >= 0),
  currency text NOT NULL DEFAULT 'INR',
  payment_status text NOT NULL DEFAULT 'created'
    CHECK (payment_status IN ('created', 'authorized', 'paid', 'test_paid', 'failed', 'refunded')),
  signature_verified boolean NOT NULL DEFAULT false,
  is_test_transaction boolean NOT NULL DEFAULT true,
  verified_at timestamptz,
  failure_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_booking_payments_booking_id
  ON public.booking_payments (booking_id);

-- 8. Booking Cancellation & Refund Records
CREATE TABLE IF NOT EXISTS public.booking_cancellations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  cancelled_by_role text NOT NULL CHECK (cancelled_by_role IN ('passenger', 'staff')),
  cancelled_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  cancellation_reason text,
  hours_before_departure numeric(10, 2),
  rule_code text,
  rule_label text NOT NULL,
  refund_percentage numeric(5, 2) NOT NULL DEFAULT 0 CHECK (refund_percentage BETWEEN 0 AND 100),
  refund_amount_inr numeric(10, 2) NOT NULL DEFAULT 0 CHECK (refund_amount_inr >= 0),
  cancellation_fee_inr numeric(10, 2) NOT NULL DEFAULT 0 CHECK (cancellation_fee_inr >= 0),
  refund_status text NOT NULL DEFAULT 'not_applicable'
    CHECK (refund_status IN ('not_applicable', 'test_refund_simulated', 'refund_pending', 'refunded')),
  is_configurable_policy_preview boolean NOT NULL DEFAULT true,
  cancelled_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Keep updated_at triggers fresh
CREATE OR REPLACE FUNCTION public.touch_phase10_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bus_seat_configurations_updated_at ON public.bus_seat_configurations;
CREATE TRIGGER trg_bus_seat_configurations_updated_at
  BEFORE UPDATE ON public.bus_seat_configurations
  FOR EACH ROW EXECUTE FUNCTION public.touch_phase10_updated_at();

DROP TRIGGER IF EXISTS trg_route_fares_updated_at ON public.route_fares;
CREATE TRIGGER trg_route_fares_updated_at
  BEFORE UPDATE ON public.route_fares
  FOR EACH ROW EXECUTE FUNCTION public.touch_phase10_updated_at();

DROP TRIGGER IF EXISTS trg_booking_seat_locks_updated_at ON public.booking_seat_locks;
CREATE TRIGGER trg_booking_seat_locks_updated_at
  BEFORE UPDATE ON public.booking_seat_locks
  FOR EACH ROW EXECUTE FUNCTION public.touch_phase10_updated_at();

DROP TRIGGER IF EXISTS trg_bookings_updated_at ON public.bookings;
CREATE TRIGGER trg_bookings_updated_at
  BEFORE UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.touch_phase10_updated_at();

DROP TRIGGER IF EXISTS trg_booking_passengers_updated_at ON public.booking_passengers;
CREATE TRIGGER trg_booking_passengers_updated_at
  BEFORE UPDATE ON public.booking_passengers
  FOR EACH ROW EXECUTE FUNCTION public.touch_phase10_updated_at();

DROP TRIGGER IF EXISTS trg_booking_payments_updated_at ON public.booking_payments;
CREATE TRIGGER trg_booking_payments_updated_at
  BEFORE UPDATE ON public.booking_payments
  FOR EACH ROW EXECUTE FUNCTION public.touch_phase10_updated_at();

-- =============================================================================
-- 9. Strict Row Level Security (Protect Passenger PII + Depot Hierarchy)
-- =============================================================================
ALTER TABLE public.bus_seat_configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.route_fares ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_cancellation_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_seat_locks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_passengers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_cancellations ENABLE ROW LEVEL SECURITY;

-- Revoke ALL direct anon table privileges (passengers interact ONLY via validated RPCs & server APIs)
REVOKE ALL ON public.bus_seat_configurations FROM anon;
REVOKE ALL ON public.route_fares FROM anon;
REVOKE ALL ON public.booking_cancellation_rules FROM anon;
REVOKE ALL ON public.booking_seat_locks FROM anon;
REVOKE ALL ON public.bookings FROM anon;
REVOKE ALL ON public.booking_passengers FROM anon;
REVOKE ALL ON public.booking_payments FROM anon;
REVOKE ALL ON public.booking_cancellations FROM anon;

-- Staff policies: Corporation (all), Division (division depots), Depot Manager/Operations (assigned depot only)
DROP POLICY IF EXISTS "Authorized staff can view seat configurations" ON public.bus_seat_configurations;
CREATE POLICY "Authorized staff can view seat configurations"
  ON public.bus_seat_configurations FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.status = 'active'
    )
  );

DROP POLICY IF EXISTS "Authorized officers can manage seat configurations" ON public.bus_seat_configurations;
CREATE POLICY "Authorized officers can manage seat configurations"
  ON public.bus_seat_configurations FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND r.code IN ('corporation', 'depot_manager', 'depot_operations')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND r.code IN ('corporation', 'depot_manager', 'depot_operations')
    )
  );

DROP POLICY IF EXISTS "Authorized staff can view route fares" ON public.route_fares;
CREATE POLICY "Authorized staff can view route fares"
  ON public.route_fares FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.status = 'active'
    )
  );

DROP POLICY IF EXISTS "Authorized staff can view cancellation rules" ON public.booking_cancellation_rules;
CREATE POLICY "Authorized staff can view cancellation rules"
  ON public.booking_cancellation_rules FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authorized staff can view scoped bookings" ON public.bookings;
CREATE POLICY "Authorized staff can view scoped bookings"
  ON public.bookings FOR SELECT TO authenticated
  USING (public.can_access_depot(depot_id));

DROP POLICY IF EXISTS "Authorized staff can view scoped booking passengers" ON public.booking_passengers;
CREATE POLICY "Authorized staff can view scoped booking passengers"
  ON public.booking_passengers FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_passengers.booking_id
        AND public.can_access_depot(b.depot_id)
    )
  );

DROP POLICY IF EXISTS "Authorized staff can view scoped booking payments" ON public.booking_payments;
CREATE POLICY "Authorized staff can view scoped booking payments"
  ON public.booking_payments FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_payments.booking_id
        AND public.can_access_depot(b.depot_id)
    )
  );

DROP POLICY IF EXISTS "Authorized staff can view scoped booking cancellations" ON public.booking_cancellations;
CREATE POLICY "Authorized staff can view scoped booking cancellations"
  ON public.booking_cancellations FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_cancellations.booking_id
        AND public.can_access_depot(b.depot_id)
    )
  );

GRANT SELECT ON public.bus_seat_configurations, public.route_fares, public.booking_cancellation_rules,
  public.bookings, public.booking_passengers, public.booking_payments, public.booking_cancellations
  TO authenticated;
GRANT ALL ON public.bus_seat_configurations, public.route_fares, public.booking_cancellation_rules,
  public.booking_seat_locks, public.bookings, public.booking_passengers, public.booking_payments,
  public.booking_cancellations TO service_role;

-- =============================================================================
-- 10. Transactional Seat-Locking, Search, Booking & Cancellation RPCs
-- =============================================================================

-- 10A. Expire stale temporary seat locks & stale pending_payment bookings atomically
CREATE OR REPLACE FUNCTION public.release_expired_seat_locks()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_released integer := 0;
BEGIN
  UPDATE public.booking_seat_locks
  SET status = 'expired', updated_at = now()
  WHERE status = 'active'
    AND expires_at <= now();
  GET DIAGNOSTICS v_released = ROW_COUNT;

  -- Also expire unpaid pending_payment bookings whose lock window elapsed
  WITH expired_bookings AS (
    UPDATE public.bookings
    SET booking_status = 'expired', updated_at = now()
    WHERE booking_status = 'pending_payment'
      AND lock_expires_at IS NOT NULL
      AND lock_expires_at <= now()
    RETURNING id
  )
  UPDATE public.booking_passengers bp
  SET passenger_status = 'cancelled', updated_at = now()
  FROM expired_bookings eb
  WHERE bp.booking_id = eb.id
    AND bp.passenger_status = 'reserved';

  RETURN v_released;
END;
$$;

-- 10B. Search bookable MSRTC bus services using verified Phase 9 trips + timetables
CREATE OR REPLACE FUNCTION public.search_bookable_bus_services(
  p_from_query text,
  p_to_query text,
  p_journey_date date
)
RETURNS jsonb
LANGUAGE plpgsql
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

  PERFORM public.release_expired_seat_locks();

  v_day_label := (ARRAY['Mon','Tue','Wed','Thu','Fri','Sat','Sun'])[extract(isodow FROM p_journey_date)::int];

  WITH daily_bookable AS (
    SELECT jsonb_build_object(
      'trip_id', t.id,
      'trip_code', t.trip_code,
      'journey_date', t.journey_date,
      'trip_status', t.trip_status,
      'is_bookable', (t.trip_status IN ('scheduled', 'boarding') AND t.bus_id IS NOT NULL),
      'service_mode', 'daily_trip',
      'bus_id', t.bus_id,
      'bus_registration_number', b.registration_number,
      'bus_type_id', coalesce(b.bus_type_id, st.bus_type_id),
      'bus_type_code', coalesce(bt.code, tt_bt.code),
      'bus_type_name', coalesce(bt.name, tt_bt.name),
      'depot_id', d.id,
      'depot_name', d.name,
      'route_id', r.id,
      'route_code', r.route_code,
      'route_name', r.route_name,
      'service_name', st.service_name,
      'timetable_code', st.timetable_code,
      'operating_days', coalesce(to_jsonb(st.operating_days), '[]'::jsonb),
      'scheduled_departure', t.scheduled_departure,
      'scheduled_arrival', t.scheduled_arrival,
      'duration_minutes', coalesce(
        CASE
          WHEN to_rs.scheduled_offset_minutes IS NOT NULL AND from_rs.scheduled_offset_minutes IS NOT NULL
          THEN (to_rs.scheduled_offset_minutes - from_rs.scheduled_offset_minutes)
          ELSE NULL
        END,
        extract(epoch FROM (t.scheduled_arrival - t.scheduled_departure))::int / 60,
        r.estimated_duration_minutes
      ),
      'boarding_stop_id', from_rs.id,
      'boarding_stand_id', from_bs.id,
      'boarding_stand_name', from_bs.name,
      'dropping_stop_id', to_rs.id,
      'dropping_stand_id', to_bs.id,
      'dropping_stand_name', to_bs.name,
      'total_seats', coalesce(bsc.total_seats, b.capacity, bt.default_capacity, tt_bt.default_capacity),
      'booked_seats_count', (
        SELECT count(*)::int FROM public.booking_passengers bp
        WHERE bp.trip_id = t.id AND bp.passenger_status IN ('reserved', 'confirmed')
      ),
      'locked_seats_count', (
        SELECT count(*)::int FROM public.booking_seat_locks sl
        WHERE sl.trip_id = t.id AND sl.status = 'active' AND sl.expires_at > now()
      ),
      'seat_layout_pattern', bsc.layout_pattern,
      'has_verified_seat_config', (bsc.id IS NOT NULL AND bsc.is_verified),
      'base_fare_inr', rf.base_fare_inr,
      'reservation_fee_inr', rf.reservation_fee_inr,
      'fare_verified', (rf.id IS NOT NULL AND rf.is_verified),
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
              'scheduled_offset_minutes', rs.scheduled_offset_minutes
            ) ORDER BY rs.stop_sequence ASC
          ), '[]'::jsonb
        )
        FROM public.route_stops rs
        JOIN public.bus_stands bs ON bs.id = rs.bus_stand_id
        WHERE rs.route_id = r.id
      )
    ) AS item
    FROM public.trips t
    JOIN public.routes r ON r.id = t.route_id AND r.status = 'active'
    JOIN public.depots d ON d.id = t.depot_id
    LEFT JOIN public.buses b ON b.id = t.bus_id
    LEFT JOIN public.bus_types bt ON bt.id = b.bus_type_id
    LEFT JOIN public.service_timetables st ON st.id = t.timetable_id
    LEFT JOIN public.bus_types tt_bt ON tt_bt.id = st.bus_type_id
    LEFT JOIN LATERAL (
      SELECT * FROM public.bus_seat_configurations cfg
      WHERE cfg.is_active = true
        AND (cfg.bus_id = b.id OR cfg.bus_type_id = coalesce(b.bus_type_id, st.bus_type_id))
      ORDER BY (cfg.bus_id IS NOT NULL) DESC, cfg.is_verified DESC
      LIMIT 1
    ) bsc ON true
    JOIN public.route_stops from_rs ON from_rs.route_id = r.id
    JOIN public.bus_stands from_bs ON from_bs.id = from_rs.bus_stand_id
    JOIN public.route_stops to_rs ON to_rs.route_id = r.id
    JOIN public.bus_stands to_bs ON to_bs.id = to_rs.bus_stand_id
    LEFT JOIN LATERAL (
      SELECT * FROM public.route_fares f
      WHERE f.route_id = r.id
        AND f.from_stand_id = from_bs.id
        AND f.to_stand_id = to_bs.id
        AND f.is_verified = true
        AND (f.bus_type_id IS NULL OR f.bus_type_id = coalesce(b.bus_type_id, st.bus_type_id))
      ORDER BY (f.bus_type_id IS NOT NULL) DESC
      LIMIT 1
    ) rf ON true
    WHERE t.journey_date = p_journey_date
      AND t.trip_status NOT IN ('cancelled', 'completed')
      AND from_rs.stop_sequence < to_rs.stop_sequence
      AND (from_bs.name ILIKE '%' || v_from || '%' OR from_bs.city ILIKE '%' || v_from || '%' OR from_bs.code ILIKE '%' || v_from || '%')
      AND (to_bs.name ILIKE '%' || v_to || '%' OR to_bs.city ILIKE '%' || v_to || '%' OR to_bs.code ILIKE '%' || v_to || '%')
  ),
  timetable_only AS (
    SELECT jsonb_build_object(
      'trip_id', 'tt-' || st.id::text || '-' || p_journey_date::text,
      'trip_code', st.timetable_code,
      'journey_date', p_journey_date,
      'trip_status', 'scheduled',
      'is_bookable', false,
      'service_mode', 'verified_timetable',
      'bus_id', null,
      'bus_registration_number', null,
      'bus_type_id', st.bus_type_id,
      'bus_type_code', bt.code,
      'bus_type_name', bt.name,
      'depot_id', d.id,
      'depot_name', d.name,
      'route_id', r.id,
      'route_code', r.route_code,
      'route_name', r.route_name,
      'service_name', st.service_name,
      'timetable_code', st.timetable_code,
      'operating_days', to_jsonb(st.operating_days),
      'scheduled_departure', ((p_journey_date + st.scheduled_departure_time) AT TIME ZONE 'Asia/Kolkata'),
      'scheduled_arrival', (((p_journey_date + st.arrival_day_offset) + st.scheduled_arrival_time) AT TIME ZONE 'Asia/Kolkata'),
      'duration_minutes', coalesce(r.estimated_duration_minutes, 0),
      'boarding_stop_id', from_rs.id,
      'boarding_stand_id', from_bs.id,
      'boarding_stand_name', from_bs.name,
      'dropping_stop_id', to_rs.id,
      'dropping_stand_id', to_bs.id,
      'dropping_stand_name', to_bs.name,
      'total_seats', null,
      'booked_seats_count', 0,
      'locked_seats_count', 0,
      'seat_layout_pattern', null,
      'has_verified_seat_config', false,
      'base_fare_inr', rf.base_fare_inr,
      'reservation_fee_inr', rf.reservation_fee_inr,
      'fare_verified', (rf.id IS NOT NULL AND rf.is_verified),
      'stops', '[]'::jsonb
    ) AS item
    FROM public.service_timetables st
    JOIN public.routes r ON r.id = st.route_id AND r.status = 'active'
    JOIN public.depots d ON d.id = st.depot_id
    LEFT JOIN public.bus_types bt ON bt.id = st.bus_type_id
    JOIN public.route_stops from_rs ON from_rs.route_id = r.id
    JOIN public.bus_stands from_bs ON from_bs.id = from_rs.bus_stand_id
    JOIN public.route_stops to_rs ON to_rs.route_id = r.id
    JOIN public.bus_stands to_bs ON to_bs.id = to_rs.bus_stand_id
    LEFT JOIN LATERAL (
      SELECT * FROM public.route_fares f
      WHERE f.route_id = r.id
        AND f.from_stand_id = from_bs.id
        AND f.to_stand_id = to_bs.id
        AND f.is_verified = true
        AND (f.bus_type_id IS NULL OR f.bus_type_id = st.bus_type_id)
      ORDER BY (f.bus_type_id IS NOT NULL) DESC
      LIMIT 1
    ) rf ON true
    WHERE st.service_status = 'active'
      AND v_day_label = ANY(st.operating_days)
      AND (st.effective_from IS NULL OR p_journey_date >= st.effective_from)
      AND (st.effective_to IS NULL OR p_journey_date <= st.effective_to)
      AND from_rs.stop_sequence < to_rs.stop_sequence
      AND (from_bs.name ILIKE '%' || v_from || '%' OR from_bs.city ILIKE '%' || v_from || '%' OR from_bs.code ILIKE '%' || v_from || '%')
      AND (to_bs.name ILIKE '%' || v_to || '%' OR to_bs.city ILIKE '%' || v_to || '%' OR to_bs.code ILIKE '%' || v_to || '%')
      AND NOT EXISTS (
        SELECT 1 FROM public.trips existing_t
        WHERE existing_t.timetable_id = st.id
          AND existing_t.journey_date = p_journey_date
      )
  ),
  combined AS (
    SELECT item FROM daily_bookable
    UNION ALL
    SELECT item FROM timetable_only
  )
  SELECT coalesce(jsonb_agg(item ORDER BY item->>'scheduled_departure' ASC), '[]'::jsonb)
  INTO v_results
  FROM combined;

  RETURN coalesce(v_results, '[]'::jsonb);
END;
$$;

-- 10C. Atomic Temporary Seat Locking with PostgreSQL Transaction Advisory Lock
CREATE OR REPLACE FUNCTION public.acquire_trip_seat_locks(
  p_trip_id uuid,
  p_seat_numbers text[],
  p_holder_session_id text,
  p_ttl_seconds integer DEFAULT 480
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trip record;
  v_seat text;
  v_conflict_seats text[] := ARRAY[]::text[];
  v_lock_token text := encode(gen_random_bytes(16), 'hex');
  v_expires_at timestamptz := now() + make_interval(secs => greatest(60, least(coalesce(p_ttl_seconds, 480), 900)));
BEGIN
  IF p_trip_id IS NULL OR p_holder_session_id IS NULL OR length(trim(p_holder_session_id)) < 8 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Invalid trip or passenger session identifier.');
  END IF;

  IF p_seat_numbers IS NULL OR cardinality(p_seat_numbers) = 0 OR cardinality(p_seat_numbers) > 6 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Select between 1 and 6 seats per booking.');
  END IF;

  -- Serialize concurrent lock attempts on the exact same trip within this transaction
  PERFORM pg_advisory_xact_lock(hashtext('msrtc_trip_seat_lock_' || p_trip_id::text));

  PERFORM public.release_expired_seat_locks();

  SELECT id, trip_status, bus_id INTO v_trip
  FROM public.trips
  WHERE id = p_trip_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Trip not found.');
  END IF;

  IF v_trip.trip_status NOT IN ('scheduled', 'boarding') OR v_trip.bus_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'This trip is not currently open for online seat reservation.');
  END IF;

  -- Release this session's previous active locks on this trip not in the new selection
  UPDATE public.booking_seat_locks
  SET status = 'released', updated_at = now()
  WHERE trip_id = p_trip_id
    AND holder_session_id = p_holder_session_id
    AND status = 'active'
    AND NOT (seat_number = ANY(p_seat_numbers));

  -- Check conflicts against already booked/reserved seats and other passengers' active locks
  FOREACH v_seat IN ARRAY p_seat_numbers LOOP
    IF EXISTS (
      SELECT 1 FROM public.booking_passengers bp
      WHERE bp.trip_id = p_trip_id
        AND bp.seat_number = v_seat
        AND bp.passenger_status IN ('reserved', 'confirmed')
    ) OR EXISTS (
      SELECT 1 FROM public.booking_seat_locks sl
      WHERE sl.trip_id = p_trip_id
        AND sl.seat_number = v_seat
        AND sl.status = 'active'
        AND sl.expires_at > now()
        AND sl.holder_session_id <> p_holder_session_id
    ) THEN
      v_conflict_seats := array_append(v_conflict_seats, v_seat);
    END IF;
  END LOOP;

  IF cardinality(v_conflict_seats) > 0 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'SEAT_CONFLICT',
      'conflict_seats', to_jsonb(v_conflict_seats),
      'error', 'One or more selected seats were just reserved or booked by another passenger.'
    );
  END IF;

  -- Acquire or refresh active locks for this session
  FOREACH v_seat IN ARRAY p_seat_numbers LOOP
    IF EXISTS (
      SELECT 1 FROM public.booking_seat_locks
      WHERE trip_id = p_trip_id
        AND seat_number = v_seat
        AND holder_session_id = p_holder_session_id
        AND status = 'active'
    ) THEN
      UPDATE public.booking_seat_locks
      SET expires_at = v_expires_at, lock_token = v_lock_token, updated_at = now()
      WHERE trip_id = p_trip_id
        AND seat_number = v_seat
        AND holder_session_id = p_holder_session_id
        AND status = 'active';
    ELSE
      INSERT INTO public.booking_seat_locks (
        trip_id, seat_number, holder_session_id, lock_token, status, expires_at
      ) VALUES (
        p_trip_id, v_seat, p_holder_session_id, v_lock_token, 'active', v_expires_at
      );
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'trip_id', p_trip_id,
    'seat_numbers', to_jsonb(p_seat_numbers),
    'lock_token', v_lock_token,
    'expires_at', v_expires_at
  );
END;
$$;

-- 10D. Release Seat Locks for a Passenger Session
CREATE OR REPLACE FUNCTION public.release_trip_seat_locks(
  p_trip_id uuid,
  p_holder_session_id text,
  p_seat_numbers text[] DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer := 0;
BEGIN
  UPDATE public.booking_seat_locks
  SET status = 'released', updated_at = now()
  WHERE trip_id = p_trip_id
    AND holder_session_id = p_holder_session_id
    AND status = 'active'
    AND (p_seat_numbers IS NULL OR seat_number = ANY(p_seat_numbers));

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- 10E. Read Live Trip Seat Availability Snapshot
CREATE OR REPLACE FUNCTION public.get_trip_seat_availability(
  p_trip_id uuid,
  p_holder_session_id text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trip record;
  v_config record;
  v_booked text[];
  v_locked_other text[];
  v_locked_me text[];
  v_my_expires timestamptz;
BEGIN
  PERFORM public.release_expired_seat_locks();

  SELECT t.id, t.trip_code, t.journey_date, t.trip_status, t.scheduled_departure, t.scheduled_arrival,
         t.bus_id, b.registration_number, b.capacity AS bus_capacity,
         coalesce(b.bus_type_id, st.bus_type_id) AS bus_type_id,
         coalesce(bt.code, tt_bt.code) AS bus_type_code,
         coalesce(bt.name, tt_bt.name) AS bus_type_name,
         coalesce(bt.default_capacity, tt_bt.default_capacity) AS type_default_capacity,
         r.id AS route_id, r.route_code, r.route_name, d.id AS depot_id, d.name AS depot_name
  INTO v_trip
  FROM public.trips t
  JOIN public.routes r ON r.id = t.route_id
  JOIN public.depots d ON d.id = t.depot_id
  LEFT JOIN public.buses b ON b.id = t.bus_id
  LEFT JOIN public.bus_types bt ON bt.id = b.bus_type_id
  LEFT JOIN public.service_timetables st ON st.id = t.timetable_id
  LEFT JOIN public.bus_types tt_bt ON tt_bt.id = st.bus_type_id
  WHERE t.id = p_trip_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Trip not found.');
  END IF;

  SELECT * INTO v_config
  FROM public.bus_seat_configurations cfg
  WHERE cfg.is_active = true
    AND (cfg.bus_id = v_trip.bus_id OR cfg.bus_type_id = v_trip.bus_type_id)
  ORDER BY (cfg.bus_id IS NOT NULL) DESC, cfg.is_verified DESC
  LIMIT 1;

  SELECT coalesce(array_agg(bp.seat_number), ARRAY[]::text[]) INTO v_booked
  FROM public.booking_passengers bp
  WHERE bp.trip_id = p_trip_id AND bp.passenger_status IN ('reserved', 'confirmed');

  SELECT coalesce(array_agg(sl.seat_number), ARRAY[]::text[]) INTO v_locked_other
  FROM public.booking_seat_locks sl
  WHERE sl.trip_id = p_trip_id
    AND sl.status = 'active'
    AND sl.expires_at > now()
    AND sl.holder_session_id <> coalesce(p_holder_session_id, '');

  SELECT coalesce(array_agg(sl.seat_number), ARRAY[]::text[]), min(sl.expires_at)
  INTO v_locked_me, v_my_expires
  FROM public.booking_seat_locks sl
  WHERE sl.trip_id = p_trip_id
    AND sl.status = 'active'
    AND sl.expires_at > now()
    AND sl.holder_session_id = coalesce(p_holder_session_id, '');

  RETURN jsonb_build_object(
    'ok', true,
    'trip_id', v_trip.id,
    'trip_code', v_trip.trip_code,
    'journey_date', v_trip.journey_date,
    'trip_status', v_trip.trip_status,
    'bus_registration_number', v_trip.registration_number,
    'bus_type_code', v_trip.bus_type_code,
    'bus_type_name', v_trip.bus_type_name,
    'depot_name', v_trip.depot_name,
    'route_name', v_trip.route_name,
    'total_seats', coalesce(v_config.total_seats, v_trip.bus_capacity, v_trip.type_default_capacity, 44),
    'seat_config', CASE WHEN v_config.id IS NOT NULL THEN to_jsonb(v_config) ELSE NULL END,
    'booked_seats', to_jsonb(v_booked),
    'locked_by_other_seats', to_jsonb(v_locked_other),
    'locked_by_me_seats', to_jsonb(v_locked_me),
    'my_lock_expires_at', v_my_expires
  );
END;
$$;

-- Grants on RPCs (public search & availability; server-only mutations remain service_role protected)
GRANT EXECUTE ON FUNCTION public.release_expired_seat_locks() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.search_bookable_bus_services(text, text, date) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_trip_seat_availability(uuid, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.acquire_trip_seat_locks(uuid, text[], text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_trip_seat_locks(uuid, text, text[]) TO service_role;
