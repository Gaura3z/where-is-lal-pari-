-- =============================================================================
-- WHERE IS MY LAL PARI — GRANULAR STAFF MODULE PERMISSION APPROVAL
-- Migration: 20261208000100_granular_staff_module_permissions.sql
--
-- Purpose:
--   Allows approving officers to select the exact work options / dashboard
--   modules an approved staff member is permitted to access for their role.
--
-- Backward Compatibility & Security Invariants:
--   1. `approved_modules IS NULL` preserves full default role access for
--      existing accounts approved prior to granular permission selection.
--   2. When non-null, `approved_modules` must contain at least 1 module key.
--   3. Staff members can NEVER self-modify `approved_modules` (enforced by
--      BOTH existing RLS `id <> auth.uid()` and a BEFORE UPDATE trigger).
-- =============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS approved_modules text[] DEFAULT NULL;

ALTER TABLE public.employee_account_requests
  ADD COLUMN IF NOT EXISTS approved_modules text[] DEFAULT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_approved_modules_non_empty_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_approved_modules_non_empty_check
      CHECK (approved_modules IS NULL OR cardinality(approved_modules) >= 1);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'employee_account_requests_approved_modules_non_empty_check'
  ) THEN
    ALTER TABLE public.employee_account_requests
      ADD CONSTRAINT employee_account_requests_approved_modules_non_empty_check
      CHECK (approved_modules IS NULL OR cardinality(approved_modules) >= 1);
  END IF;
END
$$;

-- Guard trigger: prevent any authenticated user from self-modifying `approved_modules`
CREATE OR REPLACE FUNCTION public.guard_profile_approved_modules_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.approved_modules IS DISTINCT FROM OLD.approved_modules THEN
    -- Allow service_role / SQL migrations (where auth.uid() is NULL)
    IF auth.uid() IS NOT NULL THEN
      IF auth.uid() = OLD.id THEN
        RAISE EXCEPTION 'Staff members cannot modify their own approved module permissions.';
      END IF;
      IF NOT public.can_manage_staff_profile(OLD.role_id, OLD.division_id, OLD.depot_id) THEN
        RAISE EXCEPTION 'Only an authorized superior officer within scope may modify approved module permissions.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_approved_modules ON public.profiles;
CREATE TRIGGER trg_guard_profile_approved_modules
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profile_approved_modules_update();

COMMENT ON COLUMN public.profiles.approved_modules IS
  'Allowlisted dashboard work module IDs granted by the approving officer. NULL means unrestricted default role access.';

COMMENT ON COLUMN public.employee_account_requests.approved_modules IS
  'Allowlisted dashboard work module IDs selected by the approving officer during request approval.';
