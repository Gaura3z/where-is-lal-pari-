-- =============================================================================
-- WHERE IS MY LAL PARI — PHASE 2B
-- Minimal Development Seed Data
--
-- IMPORTANT NOTICE:
--   All rows in this file are clearly identifiable SAMPLE / DEVELOPMENT DATA
--   intended strictly for testing database foreign keys, organizational
--   hierarchy, and division/depot RLS scoping.
--   They do NOT represent real MSRTC timetables, bus numbers, or schedules.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Sample Divisions (Two divisions to validate strict division isolation)
-- -----------------------------------------------------------------------------
INSERT INTO public.divisions (id, code, name, region, status)
VALUES
  (
    '11111111-1111-4111-8111-111111111101',
    'DEV-DIV-01',
    'Sample Pilot Division A (Dev Only)',
    'Sample Region A',
    'active'
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    'DEV-DIV-02',
    'Sample Isolation Division B (Dev Only)',
    'Sample Region B',
    'active'
  )
ON CONFLICT (code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. Sample Depots (Two depots in Division A, one in Division B)
-- -----------------------------------------------------------------------------
INSERT INTO public.depots (id, division_id, code, name, city, district, state, status)
VALUES
  (
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    'DEV-DEP-VJP',
    'Sample Vaijapur Pilot Depot (Dev Only)',
    'Vaijapur',
    'Chhatrapati Sambhajinagar',
    'Maharashtra',
    'active'
  ),
  (
    '22222222-2222-4222-8222-222222222202',
    '11111111-1111-4111-8111-111111111101',
    'DEV-DEP-A2',
    'Sample Secondary Depot A2 (Dev Only)',
    'Sample Town A2',
    'Sample District A',
    'Maharashtra',
    'active'
  ),
  (
    '22222222-2222-4222-8222-222222222203',
    '11111111-1111-4111-8111-111111111102',
    'DEV-DEP-B1',
    'Sample Isolation Depot B1 (Dev Only)',
    'Sample Town B1',
    'Sample District B',
    'Maharashtra',
    'active'
  )
ON CONFLICT (code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 3. Sample Configurable Bus Types (Data-driven, not hardcoded in frontend)
-- -----------------------------------------------------------------------------
INSERT INTO public.bus_types (id, code, name, description, default_capacity, is_active)
VALUES
  (
    '33333333-3333-4333-8333-333333333301',
    'DEV_ORDINARY',
    'Sample Ordinary Service (Dev)',
    'Configurable sample bus type for standard regional seating layout.',
    44,
    true
  ),
  (
    '33333333-3333-4333-8333-333333333302',
    'DEV_SEMI_LUXURY',
    'Sample Semi-Luxury Service (Dev)',
    'Configurable sample bus type for inter-city pushback seating layout.',
    40,
    true
  )
ON CONFLICT (code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 4. Sample Buses (Clearly identifiable MH-00-DEV-* registration numbers)
-- -----------------------------------------------------------------------------
INSERT INTO public.buses (
  id,
  registration_number,
  bus_type_id,
  capacity,
  depot_id,
  operational_status
)
VALUES
  (
    '44444444-4444-4444-8444-444444444401',
    'MH-00-DEV-0001',
    '33333333-3333-4333-8333-333333333301',
    44,
    '22222222-2222-4222-8222-222222222201',
    'active'
  ),
  (
    '44444444-4444-4444-8444-444444444402',
    'MH-00-DEV-0002',
    '33333333-3333-4333-8333-333333333302',
    40,
    '22222222-2222-4222-8222-222222222202',
    'maintenance'
  ),
  (
    '44444444-4444-4444-8444-444444444403',
    'MH-00-DEV-0099',
    '33333333-3333-4333-8333-333333333301',
    44,
    '22222222-2222-4222-8222-222222222203',
    'active'
  )
ON CONFLICT (registration_number) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 5. Sample Bus Stands
-- -----------------------------------------------------------------------------
INSERT INTO public.bus_stands (id, code, name, city, district, state, depot_id, status)
VALUES
  (
    '55555555-5555-4555-8555-555555555501',
    'DEV-STD-01',
    'Sample Stand Alpha (Vaijapur Pilot Dev)',
    'Vaijapur',
    'Chhatrapati Sambhajinagar',
    'Maharashtra',
    '22222222-2222-4222-8222-222222222201',
    'active'
  ),
  (
    '55555555-5555-4555-8555-555555555502',
    'DEV-STD-02',
    'Sample Intermediate Stand Midpoint (Dev)',
    'Sample Midpoint',
    'Sample District A',
    'Maharashtra',
    NULL,
    'active'
  ),
  (
    '55555555-5555-4555-8555-555555555503',
    'DEV-STD-03',
    'Sample Stand Beta (Dev)',
    'Sample City Beta',
    'Sample District A',
    'Maharashtra',
    '22222222-2222-4222-8222-222222222202',
    'active'
  ),
  (
    '55555555-5555-4555-8555-555555555504',
    'DEV-STD-04',
    'Sample Stand Gamma (Division B Dev)',
    'Sample City Gamma',
    'Sample District B',
    'Maharashtra',
    '22222222-2222-4222-8222-222222222203',
    'active'
  )
ON CONFLICT (code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 6. Sample Routes & Intermediate Route Stops
-- -----------------------------------------------------------------------------
INSERT INTO public.routes (
  id,
  route_code,
  route_name,
  source_stand_id,
  destination_stand_id,
  depot_id,
  distance_km,
  estimated_duration_minutes,
  status
)
VALUES
  (
    '66666666-6666-4666-8666-666666666601',
    'DEV-RT-01',
    'Sample Route Alpha to Beta (Dev Only)',
    '55555555-5555-4555-8555-555555555501',
    '55555555-5555-4555-8555-555555555503',
    '22222222-2222-4222-8222-222222222201',
    60.00,
    90,
    'active'
  ),
  (
    '66666666-6666-4666-8666-666666666602',
    'DEV-RT-B1',
    'Sample Division B Route Gamma to Beta (Dev Only)',
    '55555555-5555-4555-8555-555555555504',
    '55555555-5555-4555-8555-555555555503',
    '22222222-2222-4222-8222-222222222203',
    45.00,
    70,
    'active'
  )
ON CONFLICT (route_code) DO NOTHING;

INSERT INTO public.route_stops (
  id,
  route_id,
  bus_stand_id,
  stop_sequence,
  distance_from_origin_km,
  scheduled_offset_minutes
)
VALUES
  (
    '77777777-7777-4777-8777-777777777701',
    '66666666-6666-4666-8666-666666666601',
    '55555555-5555-4555-8555-555555555501',
    1,
    0.00,
    0
  ),
  (
    '77777777-7777-4777-8777-777777777702',
    '66666666-6666-4666-8666-666666666601',
    '55555555-5555-4555-8555-555555555502',
    2,
    28.50,
    45
  ),
  (
    '77777777-7777-4777-8777-777777777703',
    '66666666-6666-4666-8666-666666666601',
    '55555555-5555-4555-8555-555555555503',
    3,
    60.00,
    90
  ),
  (
    '77777777-7777-4777-8777-777777777704',
    '66666666-6666-4666-8666-666666666602',
    '55555555-5555-4555-8555-555555555504',
    1,
    0.00,
    0
  ),
  (
    '77777777-7777-4777-8777-777777777705',
    '66666666-6666-4666-8666-666666666602',
    '55555555-5555-4555-8555-555555555503',
    2,
    45.00,
    70
  )
ON CONFLICT (route_id, stop_sequence) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 7. Sample Date-Specific Trips
--    Demonstrates the same sample bus (MH-00-DEV-0001) assigned across
--    multiple dates using distinct UUID trip IDs.
--    Does NOT represent real MSRTC operational timings.
-- -----------------------------------------------------------------------------
INSERT INTO public.trips (
  id,
  trip_code,
  route_id,
  depot_id,
  journey_date,
  bus_id,
  scheduled_departure,
  scheduled_arrival,
  trip_status,
  notes
)
VALUES
  (
    '88888888-8888-4888-8888-888888888801',
    'DEV-SVC-01',
    '66666666-6666-4666-8666-666666666601',
    '22222222-2222-4222-8222-222222222201',
    DATE '2026-12-10',
    '44444444-4444-4444-8444-444444444401',
    TIMESTAMPTZ '2026-12-10 08:00:00+05:30',
    TIMESTAMPTZ '2026-12-10 09:30:00+05:30',
    'scheduled',
    'Sample development trip (Day 1) — not a real MSRTC schedule.'
  ),
  (
    '88888888-8888-4888-8888-888888888802',
    'DEV-SVC-01',
    '66666666-6666-4666-8666-666666666601',
    '22222222-2222-4222-8222-222222222201',
    DATE '2026-12-11',
    '44444444-4444-4444-8444-444444444401',
    TIMESTAMPTZ '2026-12-11 08:00:00+05:30',
    TIMESTAMPTZ '2026-12-11 09:30:00+05:30',
    'scheduled',
    'Sample development trip (Day 2) — same bus reassigned on a different date.'
  ),
  (
    '88888888-8888-4888-8888-888888888803',
    'DEV-SVC-B1',
    '66666666-6666-4666-8666-666666666602',
    '22222222-2222-4222-8222-222222222203',
    DATE '2026-12-10',
    '44444444-4444-4444-8444-444444444403',
    TIMESTAMPTZ '2026-12-10 10:00:00+05:30',
    TIMESTAMPTZ '2026-12-10 11:10:00+05:30',
    'scheduled',
    'Sample Division B development trip for cross-division RLS isolation verification.'
  )
ON CONFLICT (trip_code, journey_date) DO NOTHING;
