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

CREATE TRIGGER trg_trips_enforce_integrity
  BEFORE INSERT OR UPDATE ON public.trips
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_trip_integrity();
