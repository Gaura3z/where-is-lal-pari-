-- =============================================================================
-- WHERE IS MY LAL PARI — PHASE 2B
-- Migration 003: Immutable Audit Logs & Automatic Mutation Triggers
--
-- Actions supported:
--   - login
--   - logout
--   - employee_created
--   - employee_updated
--   - employee_deactivated
--   - bus_created
--   - bus_updated
--   - trip_created
--   - trip_updated
--   - status_changed
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  division_id uuid
    REFERENCES public.divisions(id) ON DELETE SET NULL,
  depot_id uuid
    REFERENCES public.depots(id) ON DELETE SET NULL,
  action text NOT NULL
    CHECK (
      action IN (
        'login',
        'logout',
        'employee_created',
        'employee_updated',
        'employee_deactivated',
        'bus_created',
        'bus_updated',
        'trip_created',
        'trip_updated',
        'status_changed'
      )
    ),
  entity_type text NOT NULL
    CHECK (
      entity_type IN (
        'auth',
        'profile',
        'division',
        'depot',
        'bus',
        'bus_stand',
        'route',
        'route_stop',
        'trip'
      )
    ),
  entity_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id
  ON public.audit_logs (user_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_action
  ON public.audit_logs (action);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity
  ON public.audit_logs (entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_division_id
  ON public.audit_logs (division_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_depot_id
  ON public.audit_logs (depot_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
  ON public.audit_logs (created_at DESC);

-- -----------------------------------------------------------------------------
-- Internal helper to insert scoped audit records safely from DB triggers
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.write_audit_log(
  p_user_id uuid,
  p_division_id uuid,
  p_depot_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.audit_logs (
    user_id,
    division_id,
    depot_id,
    action,
    entity_type,
    entity_id,
    metadata
  )
  VALUES (
    p_user_id,
    p_division_id,
    p_depot_id,
    p_action,
    p_entity_type,
    p_entity_id,
    COALESCE(p_metadata, '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.write_audit_log(uuid, uuid, uuid, text, text, uuid, jsonb)
  FROM PUBLIC;

-- -----------------------------------------------------------------------------
-- Safe RPC callable by authenticated staff ONLY for login / logout events
-- Resolves caller user_id, division_id, and depot_id server-side.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_auth_audit_event(
  p_action text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid;
  v_division_id uuid;
  v_depot_id uuid;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to record audit events';
  END IF;

  IF p_action NOT IN ('login', 'logout') THEN
    RAISE EXCEPTION 'Only login and logout actions are permitted via record_auth_audit_event';
  END IF;

  SELECT p.division_id, p.depot_id
    INTO v_division_id, v_depot_id
  FROM public.profiles p
  WHERE p.id = v_uid;

  PERFORM public.write_audit_log(
    v_uid,
    v_division_id,
    v_depot_id,
    p_action,
    'auth',
    v_uid,
    COALESCE(p_metadata, '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_auth_audit_event(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_auth_audit_event(text, jsonb) TO authenticated;

-- -----------------------------------------------------------------------------
-- Automatic Audit Trigger: PROFILES (employee_created / updated / deactivated)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_profiles_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_action text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_audit_log(
      auth.uid(),
      NEW.division_id,
      NEW.depot_id,
      'employee_created',
      'profile',
      NEW.id,
      jsonb_build_object(
        'employee_code', NEW.employee_code,
        'role_id', NEW.role_id,
        'status', NEW.status
      )
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'active' AND NEW.status IN ('inactive', 'suspended') THEN
      v_action := 'employee_deactivated';
    ELSIF OLD.status IS DISTINCT FROM NEW.status THEN
      v_action := 'status_changed';
    ELSE
      v_action := 'employee_updated';
    END IF;

    PERFORM public.write_audit_log(
      auth.uid(),
      NEW.division_id,
      NEW.depot_id,
      v_action,
      'profile',
      NEW.id,
      jsonb_build_object(
        'employee_code', NEW.employee_code,
        'previous_status', OLD.status,
        'new_status', NEW.status,
        'previous_role_id', OLD.role_id,
        'new_role_id', NEW.role_id
      )
    );
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_audit_profiles_changes
  AFTER INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_profiles_changes();

-- -----------------------------------------------------------------------------
-- Automatic Audit Trigger: BUSES (bus_created / bus_updated / status_changed)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_buses_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_division_id uuid;
  v_action text;
BEGIN
  SELECT d.division_id
    INTO v_division_id
  FROM public.depots d
  WHERE d.id = NEW.depot_id;

  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_audit_log(
      auth.uid(),
      v_division_id,
      NEW.depot_id,
      'bus_created',
      'bus',
      NEW.id,
      jsonb_build_object(
        'registration_number', NEW.registration_number,
        'operational_status', NEW.operational_status
      )
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_action := CASE
      WHEN OLD.operational_status IS DISTINCT FROM NEW.operational_status THEN 'status_changed'
      ELSE 'bus_updated'
    END;

    PERFORM public.write_audit_log(
      auth.uid(),
      v_division_id,
      NEW.depot_id,
      v_action,
      'bus',
      NEW.id,
      jsonb_build_object(
        'registration_number', NEW.registration_number,
        'previous_status', OLD.operational_status,
        'new_status', NEW.operational_status
      )
    );
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_audit_buses_changes
  AFTER INSERT OR UPDATE ON public.buses
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_buses_changes();

-- -----------------------------------------------------------------------------
-- Automatic Audit Trigger: TRIPS (trip_created / trip_updated / status_changed)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_trips_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_division_id uuid;
  v_action text;
BEGIN
  SELECT d.division_id
    INTO v_division_id
  FROM public.depots d
  WHERE d.id = NEW.depot_id;

  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_audit_log(
      auth.uid(),
      v_division_id,
      NEW.depot_id,
      'trip_created',
      'trip',
      NEW.id,
      jsonb_build_object(
        'trip_code', NEW.trip_code,
        'journey_date', NEW.journey_date,
        'route_id', NEW.route_id,
        'bus_id', NEW.bus_id,
        'trip_status', NEW.trip_status
      )
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_action := CASE
      WHEN OLD.trip_status IS DISTINCT FROM NEW.trip_status THEN 'status_changed'
      ELSE 'trip_updated'
    END;

    PERFORM public.write_audit_log(
      auth.uid(),
      v_division_id,
      NEW.depot_id,
      v_action,
      'trip',
      NEW.id,
      jsonb_build_object(
        'trip_code', NEW.trip_code,
        'journey_date', NEW.journey_date,
        'previous_status', OLD.trip_status,
        'new_status', NEW.trip_status,
        'previous_bus_id', OLD.bus_id,
        'new_bus_id', NEW.bus_id
      )
    );
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_audit_trips_changes
  AFTER INSERT OR UPDATE ON public.trips
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_trips_changes();
