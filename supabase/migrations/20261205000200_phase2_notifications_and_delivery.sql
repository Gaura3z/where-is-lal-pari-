-- =============================================================================
-- WHERE IS MY LAL PARI — PHASE 2: AUTOMATIC EMAIL NOTIFICATIONS & ACTIVATION
-- Migration: 20261205000200_phase2_notifications_and_delivery.sql
--
-- Non-Destructive & Idempotent Guarantees:
--   - Reuses existing Supabase Auth, `public.profiles`,
--     `public.employee_account_requests`, `public.staff_governance_notifications`,
--     and `public.audit_logs`.
--   - Does NOT delete or alter existing staff accounts or passenger tables.
--   - Adds `public.user_notifications` (per-user in-app notifications with strict
--     owner-only RLS and column-lock update trigger).
--   - Adds `public.email_delivery_logs` (auditable email delivery tracking with
--     zero plaintext passwords or activation tokens).
--   - Adds automatic DB notification triggers for registration submission and
--     account activation so in-app alerts stay consistent across all code paths.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. IN-APP USER NOTIFICATIONS (`public.user_notifications`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid NOT NULL
    REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL
    CHECK (char_length(trim(title)) >= 2),
  message text NOT NULL
    CHECK (char_length(trim(message)) >= 2),
  notification_type text NOT NULL
    CHECK (
      notification_type IN (
        'registration_submitted',
        'registration_assigned',
        'registration_escalated',
        'registration_approved',
        'registration_rejected',
        'account_activation_pending',
        'account_activated',
        'email_delivery_failed',
        'password_reset_initiated',
        'account_update'
      )
    ),
  channel text NOT NULL DEFAULT 'in_app'
    CHECK (channel IN ('in_app', 'email', 'sms', 'whatsapp')),
  related_record_id uuid,
  related_entity_type text
    CHECK (
      related_entity_type IS NULL
      OR related_entity_type IN ('account_request', 'profile', 'email_delivery', 'system')
    ),
  action_path text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_recipient_unread
  ON public.user_notifications (recipient_user_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_notifications_recipient_created
  ON public.user_notifications (recipient_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_notifications_related_record
  ON public.user_notifications (related_record_id)
  WHERE related_record_id IS NOT NULL;

-- Prevent authenticated users from modifying notification contents when marking read
CREATE OR REPLACE FUNCTION public.enforce_user_notification_read_only_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.role() = 'authenticated' THEN
    IF NEW.recipient_user_id IS DISTINCT FROM OLD.recipient_user_id
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.message IS DISTINCT FROM OLD.message
       OR NEW.notification_type IS DISTINCT FROM OLD.notification_type
       OR NEW.channel IS DISTINCT FROM OLD.channel
       OR NEW.related_record_id IS DISTINCT FROM OLD.related_record_id
       OR NEW.related_entity_type IS DISTINCT FROM OLD.related_entity_type
       OR NEW.action_path IS DISTINCT FROM OLD.action_path
       OR NEW.metadata IS DISTINCT FROM OLD.metadata
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Users may only update read status on their own notifications';
    END IF;

    IF NEW.is_read = true AND NEW.read_at IS NULL THEN
      NEW.read_at := now();
    ELSIF NEW.is_read = false THEN
      NEW.read_at := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_notifications_read_only_update ON public.user_notifications;
CREATE TRIGGER trg_user_notifications_read_only_update
  BEFORE UPDATE ON public.user_notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_user_notification_read_only_update();

-- Strict RLS on public.user_notifications
ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.user_notifications FROM anon;
GRANT SELECT, UPDATE ON public.user_notifications TO authenticated;

DROP POLICY IF EXISTS "user_notifications_select_own" ON public.user_notifications;
CREATE POLICY "user_notifications_select_own"
  ON public.user_notifications
  FOR SELECT
  TO authenticated
  USING (recipient_user_id = auth.uid());

DROP POLICY IF EXISTS "user_notifications_update_own_read" ON public.user_notifications;
CREATE POLICY "user_notifications_update_own_read"
  ON public.user_notifications
  FOR UPDATE
  TO authenticated
  USING (recipient_user_id = auth.uid())
  WITH CHECK (recipient_user_id = auth.uid());

-- -----------------------------------------------------------------------------
-- 2. EMAIL & NOTIFICATION DELIVERY LOGS (`public.email_delivery_logs`)
--    Security rule: NEVER store activation links, tokens, or passwords here.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.email_delivery_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_email text NOT NULL
    CHECK (char_length(trim(recipient_email)) >= 5),
  recipient_user_id uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  notification_type text NOT NULL
    CHECK (
      notification_type IN (
        'registration_submitted',
        'registration_approved',
        'registration_rejected',
        'account_activated',
        'password_reset',
        'invitation_resent'
      )
    ),
  channel text NOT NULL DEFAULT 'email'
    CHECK (channel IN ('email', 'sms', 'whatsapp')),
  provider_name text NOT NULL DEFAULT 'supabase_auth',
  related_registration_id uuid
    REFERENCES public.employee_account_requests(id) ON DELETE SET NULL,
  delivery_status text NOT NULL
    CHECK (
      delivery_status IN (
        'queued',
        'sent',
        'delivered',
        'failed',
        'provider_not_configured',
        'skipped_duplicate'
      )
    ),
  provider_message_id text,
  error_message text,
  attempt_number integer NOT NULL DEFAULT 1
    CHECK (attempt_number >= 1),
  triggered_by uuid
    REFERENCES auth.users(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_registration
  ON public.email_delivery_logs (related_registration_id, created_at DESC)
  WHERE related_registration_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_status_created
  ON public.email_delivery_logs (delivery_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_recipient
  ON public.email_delivery_logs (lower(recipient_email), created_at DESC);

-- Strict RLS on public.email_delivery_logs
ALTER TABLE public.email_delivery_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.email_delivery_logs FROM anon;
GRANT SELECT ON public.email_delivery_logs TO authenticated;

DROP POLICY IF EXISTS "email_delivery_logs_select_corp_admin" ON public.email_delivery_logs;
CREATE POLICY "email_delivery_logs_select_corp_admin"
  ON public.email_delivery_logs
  FOR SELECT
  TO authenticated
  USING (public.get_my_role_code() = 'corporation');

DROP POLICY IF EXISTS "email_delivery_logs_select_scoped_officers" ON public.email_delivery_logs;
CREATE POLICY "email_delivery_logs_select_scoped_officers"
  ON public.email_delivery_logs
  FOR SELECT
  TO authenticated
  USING (
    public.is_active_staff()
    AND (
      recipient_user_id = auth.uid()
      OR triggered_by = auth.uid()
      OR (
        related_registration_id IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.employee_account_requests ear
          WHERE ear.id = email_delivery_logs.related_registration_id
            AND (
              ear.assigned_approver_id = auth.uid()
              OR ear.approved_by = auth.uid()
              OR ear.created_by = auth.uid()
            )
        )
      )
    )
  );

-- -----------------------------------------------------------------------------
-- 3. NON-DESTRUCTIVELY EXTEND `public.audit_logs` CHECK CONSTRAINTS
-- -----------------------------------------------------------------------------
ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS chk_audit_logs_action_v2,
  DROP CONSTRAINT IF EXISTS chk_audit_logs_entity_type_v2;

ALTER TABLE public.audit_logs
  ADD CONSTRAINT chk_audit_logs_action_v2
    CHECK (
      action IN (
        'login',
        'logout',
        'employee_created',
        'employee_updated',
        'employee_deactivated',
        'employee_activated',
        'employee_suspended',
        'employee_reactivated',
        'account_request_created',
        'account_request_approved',
        'account_request_rejected',
        'self_registration_submitted',
        'registration_no_approver_escalated',
        'approver_reassigned',
        'invitation_sent',
        'invitation_resent',
        'password_reset_initiated',
        'permission_updated',
        'bus_created',
        'bus_updated',
        'trip_created',
        'trip_updated',
        'status_changed',
        'organization_updated',
        'setup_wizard_updated',
        'setup_wizard_completed',
        'division_created',
        'division_updated',
        'depot_created',
        'depot_updated',
        'department_created',
        'department_updated',
        'designation_created',
        'designation_updated',
        'position_created',
        'position_updated',
        'officer_assigned',
        'officer_replaced',
        'officer_deactivated',
        'approval_rule_updated',
        'csv_import_completed',
        'email_delivery_logged',
        'email_delivery_failed',
        'notification_created'
      )
    ),
  ADD CONSTRAINT chk_audit_logs_entity_type_v2
    CHECK (
      entity_type IN (
        'auth',
        'profile',
        'account_request',
        'role_permission',
        'notification',
        'email_delivery',
        'organization',
        'division',
        'depot',
        'department',
        'designation',
        'position',
        'officer_assignment',
        'approval_hierarchy',
        'import_job',
        'bus',
        'bus_stand',
        'route',
        'route_stop',
        'trip'
      )
    );

-- -----------------------------------------------------------------------------
-- 4. AUTOMATIC IN-APP NOTIFICATION TRIGGER ON REGISTRATION REQUEST CREATION
--    Ensures senior officers (or Corporation Admin if escalated) always receive
--    an in-app notification immediately whenever a registration is submitted.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_on_employee_request_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role_name text;
  v_corp_admin RECORD;
BEGIN
  SELECT r.name INTO v_role_name
  FROM public.roles r
  WHERE r.id = NEW.requested_role_id;

  IF NEW.assigned_approver_id IS NOT NULL THEN
    INSERT INTO public.user_notifications (
      recipient_user_id,
      title,
      message,
      notification_type,
      channel,
      related_record_id,
      related_entity_type,
      action_path,
      metadata
    ) VALUES (
      NEW.assigned_approver_id,
      'New Staff Registration Pending Approval',
      format(
        '%s (%s) applied for %s (%s). Review and approve or reject this request.',
        NEW.employee_name,
        NEW.employee_code,
        COALESCE(NEW.designation, v_role_name, 'Staff Role'),
        COALESCE(v_role_name, 'MSRTC Staff')
      ),
      'registration_assigned',
      'in_app',
      NEW.id,
      'account_request',
      '/staff/approvals',
      jsonb_build_object(
        'employee_code', NEW.employee_code,
        'employee_name', NEW.employee_name,
        'request_source', NEW.request_source
      )
    );
  ELSE
    -- Escalate to all active Corporation Admins when no designated approver was found
    FOR v_corp_admin IN
      SELECT p.id
      FROM public.profiles p
      JOIN public.roles r ON r.id = p.role_id
      WHERE r.code = 'corporation'
        AND p.status = 'active'
    LOOP
      INSERT INTO public.user_notifications (
        recipient_user_id,
        title,
        message,
        notification_type,
        channel,
        related_record_id,
        related_entity_type,
        action_path,
        metadata
      ) VALUES (
        v_corp_admin.id,
        'Escalated Registration Requires Approver Assignment',
        format(
          '%s (%s) submitted a registration for %s, but no active superior approver was found. Assign an approver from the Staff Requests queue.',
          NEW.employee_name,
          NEW.employee_code,
          COALESCE(NEW.designation, v_role_name, 'Staff Role')
        ),
        'registration_escalated',
        'in_app',
        NEW.id,
        'account_request',
        '/staff/corporation',
        jsonb_build_object(
          'employee_code', NEW.employee_code,
          'employee_name', NEW.employee_name,
          'escalated', true
        )
      );
    END LOOP;
  END IF;

  -- If created by an officer on behalf of an employee, confirm submission to creator
  IF NEW.created_by IS NOT NULL THEN
    INSERT INTO public.user_notifications (
      recipient_user_id,
      title,
      message,
      notification_type,
      channel,
      related_record_id,
      related_entity_type,
      action_path,
      metadata
    ) VALUES (
      NEW.created_by,
      'Staff Onboarding Request Submitted',
      format(
        'Your onboarding request for %s (%s) has been recorded and routed for superior approval.',
        NEW.employee_name,
        NEW.employee_code
      ),
      'registration_submitted',
      'in_app',
      NEW.id,
      'account_request',
      '/staff/approvals',
      jsonb_build_object('employee_code', NEW.employee_code)
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_on_employee_request_insert ON public.employee_account_requests;
CREATE TRIGGER trg_notify_on_employee_request_insert
  AFTER INSERT ON public.employee_account_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_employee_request_insert();

-- -----------------------------------------------------------------------------
-- 5. UPGRADE `activate_invited_staff_account()` TO EMIT IN-APP NOTIFICATIONS
--    Preserves 100% of existing activation checks, status transitions, and audit logs.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.activate_invited_staff_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication session is required to activate your staff account';
  END IF;

  SELECT *
    INTO v_profile
  FROM public.profiles
  WHERE id = v_uid
  FOR UPDATE;

  IF v_profile.id IS NULL THEN
    RAISE EXCEPTION 'No provisioned staff profile exists for this account';
  END IF;

  IF v_profile.status = 'active' THEN
    RETURN;
  END IF;

  IF v_profile.status <> 'invited' THEN
    RAISE EXCEPTION 'This staff account cannot be activated (current status: %)', v_profile.status;
  END IF;

  IF v_profile.account_request_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.employee_account_requests ear
      WHERE ear.id = v_profile.account_request_id
        AND ear.approval_status = 'invited'
        AND ear.provisioned_user_id = v_uid
    ) THEN
      RAISE EXCEPTION 'Linked employee approval record is not in invited state';
    END IF;
  END IF;

  -- Perform privileged transition bypassing client self-edit restriction inside SECURITY DEFINER
  PERFORM set_config('app.internal_activation', 'on', true);

  UPDATE public.profiles
  SET
    status = 'active',
    activated_at = now()
  WHERE id = v_uid;

  IF v_profile.account_request_id IS NOT NULL THEN
    UPDATE public.employee_account_requests
    SET
      approval_status = 'activated',
      activated_at = now()
    WHERE id = v_profile.account_request_id;
  END IF;

  -- Notify the newly activated employee
  INSERT INTO public.user_notifications (
    recipient_user_id,
    title,
    message,
    notification_type,
    channel,
    related_record_id,
    related_entity_type,
    metadata
  ) VALUES (
    v_uid,
    'MSRTC Staff Account Activated',
    format(
      'Welcome, %s (%s). Your MSRTC staff account is now active and ready for official operations.',
      v_profile.full_name,
      v_profile.employee_code
    ),
    'account_activated',
    'in_app',
    COALESCE(v_profile.account_request_id, v_uid),
    CASE WHEN v_profile.account_request_id IS NOT NULL THEN 'account_request' ELSE 'profile' END,
    jsonb_build_object('employee_code', v_profile.employee_code)
  );

  -- Notify the approving senior officer that the employee completed activation
  IF v_profile.approved_by IS NOT NULL AND v_profile.approved_by <> v_uid THEN
    INSERT INTO public.user_notifications (
      recipient_user_id,
      title,
      message,
      notification_type,
      channel,
      related_record_id,
      related_entity_type,
      action_path,
      metadata
    ) VALUES (
      v_profile.approved_by,
      'Approved Staff Member Activated Account',
      format(
        '%s (%s) completed password setup and activated their MSRTC staff account.',
        v_profile.full_name,
        v_profile.employee_code
      ),
      'account_activated',
      'in_app',
      COALESCE(v_profile.account_request_id, v_uid),
      CASE WHEN v_profile.account_request_id IS NOT NULL THEN 'account_request' ELSE 'profile' END,
      '/staff/approvals',
      jsonb_build_object('employee_code', v_profile.employee_code)
    );
  END IF;

  PERFORM public.write_audit_log(
    v_uid,
    v_profile.division_id,
    v_profile.depot_id,
    'employee_activated',
    'profile',
    v_uid,
    jsonb_build_object(
      'employee_code', v_profile.employee_code,
      'account_request_id', v_profile.account_request_id
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.activate_invited_staff_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_invited_staff_account() TO authenticated;
