-- =============================================================================
-- WHERE IS MY LAL PARI — MSRTC
-- Migration: Phase 14 — Vaijapur Depot Pilot Deployment & Real-World Testing
-- =============================================================================
-- Adds configurable, non-hardcoded pilot deployment governance tables while
-- strictly preserving all Phase 1–13 tables, relationships, and RLS policies:
--   1. public.pilot_configurations       — Active pilot depot, environment & mode
--   2. public.pilot_feedback             — Passenger & staff pilot feedback reports
--   3. public.pilot_incidents            — Structured pilot incident & error log
--   4. public.pilot_acceptance_checklist — 11-item go-live readiness checklist
--   5. public.pilot_system_events        — Non-PII operational search/error/backup log
--
-- Non-negotiable pilot rules enforced at database level:
--   * MSRTC authorization status defaults to 'pending' (never auto-approved).
--   * Operational mode defaults to 'informational_pilot' (never claims official
--     MSRTC dispatch/ticketing replacement).
--   * External-approval checklist items default to 'pending'.
--   * Historical trip & booking retention policies NEVER auto-delete records.
--   * Strict Row Level Security enabled on every table; anon has ZERO direct
--     table access (public pilot feedback routes through rate-limited server API).
-- =============================================================================

-- Shared updated_at trigger with locked search_path
CREATE OR REPLACE FUNCTION public.touch_phase14_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. Configurable Pilot Depot Configuration (No hardcoded depot across app)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pilot_configurations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_key text NOT NULL UNIQUE,
  pilot_name text NOT NULL CHECK (length(trim(pilot_name)) BETWEEN 3 AND 160),
  depot_id uuid REFERENCES public.depots(id) ON DELETE SET NULL,
  depot_code text NOT NULL DEFAULT 'DEP-VJP' CHECK (length(trim(depot_code)) BETWEEN 2 AND 40),
  depot_name_fallback text NOT NULL DEFAULT 'Vaijapur Depot' CHECK (length(trim(depot_name_fallback)) BETWEEN 2 AND 120),
  depot_location text NOT NULL DEFAULT 'Vaijapur, Chhatrapati Sambhajinagar Division, Maharashtra'
    CHECK (length(trim(depot_location)) BETWEEN 3 AND 240),
  operational_mode text NOT NULL DEFAULT 'informational_pilot' CHECK (
    operational_mode IN ('informational_pilot', 'authorized_booking')
  ),
  msrtc_authorization_status text NOT NULL DEFAULT 'pending' CHECK (
    msrtc_authorization_status IN ('pending', 'in_review', 'approved', 'suspended')
  ),
  msrtc_authorization_reference text,
  passenger_notice_override text,
  support_contact_name text NOT NULL DEFAULT 'Pilot Support Desk (Unassigned — Set Before Go-Live)',
  support_contact_phone text,
  support_contact_email text,
  backup_schedule_description text NOT NULL DEFAULT 'Automated daily PostgreSQL snapshots via Supabase PITR / daily dump with manual pre-change verification backups.',
  recovery_rto_minutes integer NOT NULL DEFAULT 60 CHECK (recovery_rto_minutes BETWEEN 5 AND 1440),
  recovery_rpo_minutes integer NOT NULL DEFAULT 15 CHECK (recovery_rpo_minutes BETWEEN 1 AND 1440),
  retention_trips_days integer NOT NULL DEFAULT 1095 CHECK (retention_trips_days >= 365),
  retention_bookings_days integer NOT NULL DEFAULT 1825 CHECK (retention_bookings_days >= 365),
  retention_logs_days integer NOT NULL DEFAULT 365 CHECK (retention_logs_days >= 90),
  never_purge_historical_records boolean NOT NULL DEFAULT true CHECK (never_purge_historical_records = true),
  is_active boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_pilot_configurations_updated_at ON public.pilot_configurations;
CREATE TRIGGER trg_pilot_configurations_updated_at
  BEFORE UPDATE ON public.pilot_configurations
  FOR EACH ROW EXECUTE FUNCTION public.touch_phase14_updated_at();

-- Seed default Vaijapur Depot pilot configuration (linked dynamically to depots table if present)
INSERT INTO public.pilot_configurations (
  config_key,
  pilot_name,
  depot_id,
  depot_code,
  depot_name_fallback,
  depot_location,
  operational_mode,
  msrtc_authorization_status,
  is_active
)
SELECT
  'active_pilot',
  'Vaijapur MSRTC Depot Controlled Pilot',
  (
    SELECT d.id
    FROM public.depots d
    WHERE lower(d.name) LIKE '%vaijapur%'
       OR upper(d.code) IN ('DEP-VJP', 'VJP', 'VAIJAPUR')
    ORDER BY d.created_at ASC
    LIMIT 1
  ),
  COALESCE(
    (
      SELECT d.code
      FROM public.depots d
      WHERE lower(d.name) LIKE '%vaijapur%'
         OR upper(d.code) IN ('DEP-VJP', 'VJP', 'VAIJAPUR')
      ORDER BY d.created_at ASC
      LIMIT 1
    ),
    'DEP-VJP'
  ),
  'Vaijapur Depot',
  'Vaijapur, Chhatrapati Sambhajinagar Division, Maharashtra',
  'informational_pilot',
  'pending',
  true
ON CONFLICT (config_key) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. Pilot Feedback System (Passenger & Staff Issue Reports)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pilot_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  feedback_code text NOT NULL UNIQUE,
  depot_id uuid REFERENCES public.depots(id) ON DELETE SET NULL,
  submitted_by_role text NOT NULL CHECK (submitted_by_role IN ('passenger', 'staff')),
  submitted_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  category text NOT NULL CHECK (
    category IN (
      'incorrect_timetable',
      'incorrect_bus_location',
      'incorrect_eta',
      'gps_problem',
      'booking_problem',
      'application_error',
      'general_suggestion'
    )
  ),
  description text NOT NULL CHECK (length(trim(description)) BETWEEN 5 AND 2000),
  related_bus_number text CHECK (related_bus_number IS NULL OR length(trim(related_bus_number)) <= 32),
  related_trip_id uuid REFERENCES public.trips(id) ON DELETE SET NULL,
  route_label text CHECK (route_label IS NULL OR length(trim(route_label)) <= 160),
  reporter_contact text CHECK (reporter_contact IS NULL OR length(trim(reporter_contact)) <= 120),
  language_code text NOT NULL DEFAULT 'en' CHECK (language_code IN ('en', 'mr', 'hi', 'gu', 'kn', 'te')),
  triage_status text NOT NULL DEFAULT 'new' CHECK (
    triage_status IN ('new', 'reviewing', 'categorized', 'converted_to_incident', 'resolved', 'dismissed')
  ),
  admin_notes text CHECK (admin_notes IS NULL OR length(trim(admin_notes)) <= 2000),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  environment_mode text NOT NULL DEFAULT 'development' CHECK (
    environment_mode IN ('development', 'testing', 'pilot_production')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pilot_feedback_depot_created
  ON public.pilot_feedback (depot_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pilot_feedback_status_created
  ON public.pilot_feedback (triage_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pilot_feedback_category
  ON public.pilot_feedback (category, created_at DESC);

DROP TRIGGER IF EXISTS trg_pilot_feedback_updated_at ON public.pilot_feedback;
CREATE TRIGGER trg_pilot_feedback_updated_at
  BEFORE UPDATE ON public.pilot_feedback
  FOR EACH ROW EXECUTE FUNCTION public.touch_phase14_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Pilot Incident & Error Management
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pilot_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_code text NOT NULL UNIQUE,
  depot_id uuid REFERENCES public.depots(id) ON DELETE SET NULL,
  category text NOT NULL CHECK (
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
      'other'
    )
  ),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 4 AND 200),
  description text NOT NULL CHECK (length(trim(description)) BETWEEN 5 AND 3000),
  related_bus_id uuid REFERENCES public.buses(id) ON DELETE SET NULL,
  related_bus_number text CHECK (related_bus_number IS NULL OR length(trim(related_bus_number)) <= 32),
  related_trip_id uuid REFERENCES public.trips(id) ON DELETE SET NULL,
  severity text NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved', 'closed')),
  reported_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reported_by_label text NOT NULL DEFAULT 'Pilot Operations',
  assigned_officer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolution_notes text CHECK (resolution_notes IS NULL OR length(trim(resolution_notes)) <= 3000),
  source_feedback_id uuid REFERENCES public.pilot_feedback(id) ON DELETE SET NULL,
  environment_mode text NOT NULL DEFAULT 'development' CHECK (
    environment_mode IN ('development', 'testing', 'pilot_production')
  ),
  reported_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pilot_incidents_depot_status
  ON public.pilot_incidents (depot_id, status, reported_at DESC);
CREATE INDEX IF NOT EXISTS idx_pilot_incidents_severity
  ON public.pilot_incidents (severity, status);

DROP TRIGGER IF EXISTS trg_pilot_incidents_updated_at ON public.pilot_incidents;
CREATE TRIGGER trg_pilot_incidents_updated_at
  BEFORE UPDATE ON public.pilot_incidents
  FOR EACH ROW EXECUTE FUNCTION public.touch_phase14_updated_at();

-- -----------------------------------------------------------------------------
-- 4. Pilot Acceptance Checklist (All 11 Mandatory Vaijapur Go-Live Gates)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pilot_acceptance_checklist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_key text NOT NULL UNIQUE,
  display_order integer NOT NULL CHECK (display_order >= 1),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 3 AND 160),
  category text NOT NULL CHECK (
    category IN ('authorization', 'configuration', 'operations', 'testing', 'governance')
  ),
  description text NOT NULL,
  requires_external_approval boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'in_progress', 'completed', 'blocked')
  ),
  owner_role text NOT NULL DEFAULT 'depot_manager',
  notes text,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_pilot_acceptance_checklist_updated_at ON public.pilot_acceptance_checklist;
CREATE TRIGGER trg_pilot_acceptance_checklist_updated_at
  BEFORE UPDATE ON public.pilot_acceptance_checklist
  FOR EACH ROW EXECUTE FUNCTION public.touch_phase14_updated_at();

-- Seed all 11 required checklist items.
-- CRITICAL: Authorization & external integration items MUST default to 'pending'.
INSERT INTO public.pilot_acceptance_checklist (
  item_key,
  display_order,
  title,
  category,
  description,
  requires_external_approval,
  status,
  owner_role,
  notes
)
VALUES
  (
    'msrtc_authorization_obtained',
    1,
    'MSRTC authorization obtained',
    'authorization',
    'Written formal pilot deployment approval received from authorized MSRTC Corporation / Division / Vaijapur Depot leadership.',
    true,
    'pending',
    'corporation',
    'Awaiting formal MSRTC institutional authorization. Do not mark completed without signed approval reference.'
  ),
  (
    'authorized_data_access_confirmed',
    2,
    'Authorized data access confirmed',
    'authorization',
    'Official MSRTC timetable, fleet, and depot dataset access confirmed via authorized CSV/Excel import or institutional API credentials.',
    true,
    'pending',
    'corporation',
    'Awaiting authorized official MSRTC dataset handover or institutional API credentials.'
  ),
  (
    'pilot_depot_configuration_verified',
    3,
    'Pilot depot configuration verified',
    'configuration',
    'Vaijapur Depot ID, name, location, operational mode (informational_pilot), and environment isolation verified in pilot_configurations.',
    false,
    'in_progress',
    'depot_manager',
    'Database-backed configuration module implemented; verify assigned Vaijapur Depot record in live Supabase project.'
  ),
  (
    'staff_accounts_approved',
    4,
    'Staff accounts approved',
    'operations',
    'Vaijapur Depot Manager, Depot Operations Officer, Traffic Controller, Drivers, and Conductors onboarded via controlled approval flow with password change completed.',
    false,
    'pending',
    'depot_manager',
    'Controlled hierarchical approval workflow is active; confirm real pilot staff accounts before launch.'
  ),
  (
    'bus_assignments_verified',
    5,
    'Bus assignments verified',
    'operations',
    'Assigned depot buses, seating configurations, drivers, conductors, and daily trip assignments verified without assuming fixed daily bus/crew pairings.',
    false,
    'pending',
    'depot_operations',
    'Verify day-of-operation bus and crew assignments in Depot Operations dashboard.'
  ),
  (
    'timetable_data_verified',
    6,
    'Timetable data verified',
    'operations',
    'Verified Vaijapur Depot routes, bus stands, scheduled departures, and arrival offsets validated against official depot timetable.',
    false,
    'pending',
    'depot_operations',
    'Verify all Vaijapur pilot routes and departure times via Official MSRTC Data workspace.'
  ),
  (
    'gps_permissions_tested',
    7,
    'GPS permissions tested',
    'testing',
    'Driver mobile GPS permission grant, denial handling, low-signal fallback, offline recovery, and live ETA updates verified on physical pilot mobile devices.',
    false,
    'pending',
    'depot_operations',
    'Live GPS engine and Simulated GPS Test Mode implemented; physical Android/iOS field test at Vaijapur Depot pending.'
  ),
  (
    'passenger_portal_tested',
    8,
    'Passenger portal tested',
    'testing',
    'Passenger bus search, verified schedule display, route progress, live ETA, 6-language switching, informational pilot notice, and feedback form verified.',
    false,
    'in_progress',
    'depot_manager',
    'Automated regression checks passing; conduct real-device field verification with pilot passengers.'
  ),
  (
    'security_testing_passed',
    9,
    'Security testing passed',
    'testing',
    'Role isolation, RLS policies, unauthenticated route rejection, rate limiting, environment isolation, and zero frontend secret exposure verified.',
    false,
    'in_progress',
    'corporation',
    'Automated Phase 13 and Phase 14 security tests implemented; confirm production Supabase RLS after migration deployment.'
  ),
  (
    'backup_and_recovery_tested',
    10,
    'Backup and recovery tested',
    'governance',
    'Supabase automated backup snapshot, point-in-time recovery drill, and historical trip/booking non-deletion safeguard tested and logged.',
    false,
    'pending',
    'corporation',
    'Backup & retention policy configured; execute and log a live Supabase recovery drill prior to pilot go-live.'
  ),
  (
    'support_contact_established',
    11,
    'Support contact established',
    'governance',
    'Designated Vaijapur Depot pilot support officer name, phone number, and escalation email configured and tested.',
    false,
    'pending',
    'depot_manager',
    'Update pilot support desk contact details in Pilot Configuration before inviting pilot participants.'
  )
ON CONFLICT (item_key) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 5. Pilot System Events (Real Non-PII Telemetry for Pilot Analytics & Health)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pilot_system_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL CHECK (
    event_type IN (
      'bus_search',
      'app_error',
      'gps_failure',
      'backup_verified',
      'health_check'
    )
  ),
  depot_id uuid REFERENCES public.depots(id) ON DELETE SET NULL,
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'error')),
  source_module text NOT NULL DEFAULT 'system' CHECK (length(trim(source_module)) BETWEEN 2 AND 80),
  message text NOT NULL CHECK (length(trim(message)) BETWEEN 2 AND 500),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  environment_mode text NOT NULL DEFAULT 'development' CHECK (
    environment_mode IN ('development', 'testing', 'pilot_production')
  ),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pilot_system_events_type_created
  ON public.pilot_system_events (event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pilot_system_events_depot_created
  ON public.pilot_system_events (depot_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 6. Strict Row Level Security & Least-Privilege Grants
-- -----------------------------------------------------------------------------
ALTER TABLE public.pilot_configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pilot_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pilot_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pilot_acceptance_checklist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pilot_system_events ENABLE ROW LEVEL SECURITY;

-- Public anon role NEVER reads or mutates pilot governance/incident tables directly
REVOKE ALL ON public.pilot_configurations FROM anon;
REVOKE ALL ON public.pilot_feedback FROM anon;
REVOKE ALL ON public.pilot_incidents FROM anon;
REVOKE ALL ON public.pilot_acceptance_checklist FROM anon;
REVOKE ALL ON public.pilot_system_events FROM anon;

-- pilot_configurations policies
DROP POLICY IF EXISTS "Authorized officers can view pilot configuration" ON public.pilot_configurations;
CREATE POLICY "Authorized officers can view pilot configuration"
  ON public.pilot_configurations FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND r.code IN ('corporation', 'division', 'depot_manager', 'depot_operations')
    )
  );

DROP POLICY IF EXISTS "Corporation and assigned depot manager can update pilot configuration" ON public.pilot_configurations;
CREATE POLICY "Corporation and assigned depot manager can update pilot configuration"
  ON public.pilot_configurations FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND (
          r.code = 'corporation'
          OR (
            r.code = 'depot_manager'
            AND pilot_configurations.depot_id IS NOT NULL
            AND p.depot_id = pilot_configurations.depot_id
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND (
          r.code = 'corporation'
          OR (
            r.code = 'depot_manager'
            AND pilot_configurations.depot_id IS NOT NULL
            AND p.depot_id = pilot_configurations.depot_id
          )
        )
    )
  );

-- pilot_feedback policies
DROP POLICY IF EXISTS "Authorized officers can view scoped pilot feedback" ON public.pilot_feedback;
CREATE POLICY "Authorized officers can view scoped pilot feedback"
  ON public.pilot_feedback FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND (
          r.code = 'corporation'
          OR (
            r.code IN ('division', 'depot_manager', 'depot_operations')
            AND (
              pilot_feedback.depot_id IS NULL
              OR public.can_access_depot(pilot_feedback.depot_id)
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS "Authorized officers can review scoped pilot feedback" ON public.pilot_feedback;
CREATE POLICY "Authorized officers can review scoped pilot feedback"
  ON public.pilot_feedback FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND (
          r.code = 'corporation'
          OR (
            r.code IN ('division', 'depot_manager', 'depot_operations')
            AND (
              pilot_feedback.depot_id IS NULL
              OR public.can_access_depot(pilot_feedback.depot_id)
            )
          )
        )
    )
  );

-- pilot_incidents policies
DROP POLICY IF EXISTS "Authorized officers can view scoped pilot incidents" ON public.pilot_incidents;
CREATE POLICY "Authorized officers can view scoped pilot incidents"
  ON public.pilot_incidents FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND (
          r.code = 'corporation'
          OR (
            r.code IN ('division', 'depot_manager', 'depot_operations')
            AND (
              pilot_incidents.depot_id IS NULL
              OR public.can_access_depot(pilot_incidents.depot_id)
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS "Authorized officers can manage scoped pilot incidents" ON public.pilot_incidents;
CREATE POLICY "Authorized officers can manage scoped pilot incidents"
  ON public.pilot_incidents FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND (
          r.code = 'corporation'
          OR (
            r.code IN ('division', 'depot_manager', 'depot_operations')
            AND (
              pilot_incidents.depot_id IS NULL
              OR public.can_access_depot(pilot_incidents.depot_id)
            )
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND (
          r.code = 'corporation'
          OR (
            r.code IN ('division', 'depot_manager', 'depot_operations')
            AND (
              pilot_incidents.depot_id IS NULL
              OR public.can_access_depot(pilot_incidents.depot_id)
            )
          )
        )
    )
  );

-- pilot_acceptance_checklist policies
DROP POLICY IF EXISTS "Authorized officers can view pilot checklist" ON public.pilot_acceptance_checklist;
CREATE POLICY "Authorized officers can view pilot checklist"
  ON public.pilot_acceptance_checklist FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND r.code IN ('corporation', 'division', 'depot_manager', 'depot_operations')
    )
  );

DROP POLICY IF EXISTS "Corporation and depot manager can update pilot checklist" ON public.pilot_acceptance_checklist;
CREATE POLICY "Corporation and depot manager can update pilot checklist"
  ON public.pilot_acceptance_checklist FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND r.code IN ('corporation', 'depot_manager')
    )
  );

-- pilot_system_events policies (read-only for authorized staff; server writes via service_role)
DROP POLICY IF EXISTS "Authorized officers can view pilot system events" ON public.pilot_system_events;
CREATE POLICY "Authorized officers can view pilot system events"
  ON public.pilot_system_events FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE p.id = auth.uid()
        AND p.status = 'active'
        AND (
          r.code = 'corporation'
          OR (
            r.code IN ('division', 'depot_manager', 'depot_operations')
            AND (
              pilot_system_events.depot_id IS NULL
              OR public.can_access_depot(pilot_system_events.depot_id)
            )
          )
        )
    )
  );

-- Explicit grants (authenticated read/update per RLS; service_role full server control)
GRANT SELECT, UPDATE ON public.pilot_configurations TO authenticated;
GRANT SELECT, UPDATE ON public.pilot_feedback TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.pilot_incidents TO authenticated;
GRANT SELECT, UPDATE ON public.pilot_acceptance_checklist TO authenticated;
GRANT SELECT ON public.pilot_system_events TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.pilot_configurations TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pilot_feedback TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pilot_incidents TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pilot_acceptance_checklist TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pilot_system_events TO service_role;
