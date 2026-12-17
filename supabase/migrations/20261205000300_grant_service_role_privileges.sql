-- =============================================================================
-- WHERE IS MY LAL PARI — GRANT SERVICE_ROLE PRIVILEGES ON PUBLIC SCHEMA
-- Migration: 20261205000300_grant_service_role_privileges.sql
--
-- Purpose:
--   Ensures Supabase's trusted server-side `service_role` (used by server.ts
--   and Edge Functions for automated staff approval, provisioning, and
--   notification logging) has PostgreSQL privileges on all `public` tables,
--   sequences, and functions. Does NOT weaken `anon` or `authenticated` RLS.
-- =============================================================================

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON FUNCTIONS TO service_role;
