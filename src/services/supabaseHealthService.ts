import {
  getSupabaseClient,
  getSupabaseProjectHost,
  isSupabaseConfigured,
  supabaseConfigStatus,
} from './supabaseClient';
import {
  SupabaseConnectionCheckResult,
  SupabaseConnectionState,
} from '../types/auth';

const CONNECTION_TIMEOUT_MS = 8000;

/**
 * Verifies that the frontend can communicate with the configured Supabase project
 * and that the official Auth client initializes cleanly, without querying any
 * business tables (none exist in Phase 2A).
 */
export async function verifySupabaseConnection(): Promise<SupabaseConnectionCheckResult> {
  const checkedAt = new Date().toISOString();
  const projectHost = getSupabaseProjectHost();

  if (!isSupabaseConfigured || !supabaseConfigStatus.url || !supabaseConfigStatus.publishableKey) {
    return {
      state: SupabaseConnectionState.NotConfigured,
      checkedAt,
      latencyMs: null,
      authClientReady: false,
      hasActiveSession: false,
      projectHost: null,
      message:
        supabaseConfigStatus.validationMessage ??
        'Supabase environment variables (VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY) are not configured.',
    };
  }

  const startedAt = performance.now();
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), CONNECTION_TIMEOUT_MS);

  try {
    const client = getSupabaseClient();

    // 1. Exercise the official Supabase Auth client session interface.
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError) {
      return {
        state: SupabaseConnectionState.Error,
        checkedAt,
        latencyMs: Math.round(performance.now() - startedAt),
        authClientReady: false,
        hasActiveSession: false,
        projectHost,
        message: `Supabase Auth client returned an error: ${sessionError.message}`,
      };
    }

    // 2. Verify live HTTP reachability against Supabase's public Auth settings endpoint
    //    using the public publishable key (no business tables required).
    const projectOrigin = new URL(supabaseConfigStatus.url).origin;
    const healthEndpoint = `${projectOrigin}/auth/v1/settings`;
    const response = await fetch(healthEndpoint, {
      method: 'GET',
      headers: {
        apikey: supabaseConfigStatus.publishableKey,
      },
      signal: controller.signal,
    });

    const latencyMs = Math.round(performance.now() - startedAt);

    if (!response.ok) {
      return {
        state: SupabaseConnectionState.Error,
        checkedAt,
        latencyMs,
        authClientReady: true,
        hasActiveSession: Boolean(sessionData.session),
        projectHost,
        message: `Supabase project responded with HTTP ${response.status}. Verify VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.`,
      };
    }

    return {
      state: SupabaseConnectionState.Connected,
      checkedAt,
      latencyMs,
      authClientReady: true,
      hasActiveSession: Boolean(sessionData.session),
      projectHost,
      message: `Connected to Supabase (${projectHost ?? 'configured project'}). Auth client is ready.`,
    };
  } catch (error) {
    const latencyMs = Math.round(performance.now() - startedAt);
    const isAbortError = error instanceof DOMException && error.name === 'AbortError';

    return {
      state: SupabaseConnectionState.Error,
      checkedAt,
      latencyMs,
      authClientReady: false,
      hasActiveSession: false,
      projectHost,
      message: isAbortError
        ? 'Connection check timed out while contacting Supabase. Verify network access and project URL.'
        : error instanceof Error
          ? `Unable to reach Supabase: ${error.message}`
          : 'Unable to reach Supabase due to an unexpected network error.',
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}
