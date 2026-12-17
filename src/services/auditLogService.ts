import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';

export type ClientAuthAuditAction = 'login' | 'logout';

/**
 * Records an authentication audit event (`login` or `logout`) via the
 * server-scoped `record_auth_audit_event` PostgreSQL RPC.
 *
 * Non-blocking: if the Phase 2B migrations have not been applied to the remote
 * Supabase project yet, login/logout continues without breaking the session flow.
 */
export async function recordAuthAuditEvent(
  action: ClientAuthAuditAction,
  metadata: Record<string, unknown> = {}
): Promise<boolean> {
  if (!isSupabaseConfigured) {
    return false;
  }

  try {
    const client = getSupabaseClient();
    const { error } = await client.rpc('record_auth_audit_event', {
      p_action: action,
      p_metadata: metadata,
    });

    if (error) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}
