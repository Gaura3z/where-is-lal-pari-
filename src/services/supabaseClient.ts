import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseEnvConfig, type SupabaseEnvConfig } from '../config/env';

const envConfig: SupabaseEnvConfig = getSupabaseEnvConfig();

const REMEMBER_PREF_KEY = 'wiml-staff-remember-session';
const AUTH_STORAGE_KEY = 'wiml-staff-auth';

export class SupabaseServiceError extends Error {
  public readonly code: string;
  public readonly cause?: unknown;

  constructor(message: string, code = 'SUPABASE_SERVICE_ERROR', cause?: unknown) {
    super(message);
    this.name = 'SupabaseServiceError';
    this.code = code;
    this.cause = cause;
  }
}

function canUseBrowserStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export function getRememberStaffSession(): boolean {
  if (!canUseBrowserStorage()) {
    return false;
  }
  try {
    return window.localStorage.getItem(REMEMBER_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setRememberStaffSession(remember: boolean): void {
  if (!canUseBrowserStorage()) {
    return;
  }
  try {
    window.localStorage.setItem(REMEMBER_PREF_KEY, remember ? 'true' : 'false');
    // Remove stale session from the alternate storage medium so sessions do not linger unexpectedly.
    if (remember) {
      window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
    } else {
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access issues in restricted browser contexts.
  }
}

/**
 * Dual-mode browser storage adapter for Supabase Auth:
 * - Remember session ON  -> persisted in localStorage across browser restarts.
 * - Remember session OFF -> stored in sessionStorage and cleared on browser close.
 */
const staffSessionStorageAdapter = {
  getItem(key: string): string | null {
    if (!canUseBrowserStorage()) {
      return null;
    }
    try {
      const fromSession = window.sessionStorage.getItem(key);
      if (fromSession !== null) {
        return fromSession;
      }
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    if (!canUseBrowserStorage()) {
      return;
    }
    try {
      if (getRememberStaffSession()) {
        window.localStorage.setItem(key, value);
        window.sessionStorage.removeItem(key);
      } else {
        window.sessionStorage.setItem(key, value);
        window.localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage quota or private-mode errors safely.
    }
  },
  removeItem(key: string): void {
    if (!canUseBrowserStorage()) {
      return;
    }
    try {
      window.sessionStorage.removeItem(key);
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage cleanup errors.
    }
  },
};

/**
 * Centralized browser-safe Supabase client.
 *
 * Security rules:
 * - Uses ONLY VITE_SUPABASE_URL and the public VITE_SUPABASE_PUBLISHABLE_KEY
 *   (with legacy fallback to VITE_SUPABASE_ANON_KEY).
 * - Never exposes or accepts a Supabase secret / service_role key in browser code.
 * - Uses PKCE flow with dual-mode Remember Session storage and supports
 *   Supabase Auth password recovery links on /staff/reset-password.
 */
export const supabase: SupabaseClient | null =
  envConfig.isConfigured && envConfig.url && envConfig.publishableKey
    ? createClient(envConfig.url, envConfig.publishableKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          flowType: 'pkce',
          storageKey: AUTH_STORAGE_KEY,
          storage: staffSessionStorageAdapter,
        },
      })
    : null;

export const isSupabaseConfigured: boolean = envConfig.isConfigured && supabase !== null;

export const supabaseConfigStatus: SupabaseEnvConfig = envConfig;

export const SUPABASE_SETUP_STEPS: string[] = [
  'Open your project in the Supabase Dashboard and go to Project Settings → API Keys.',
  'Copy your Project URL and Publishable Key (never copy the Secret / service_role key).',
  'Create a local .env file from .env.example and set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.',
  'Restart the Vite development server so the frontend picks up the environment variables.',
  'Use the Verify Connection control below to confirm frontend communication with Supabase.',
];

export function getSupabaseClient(): SupabaseClient {
  if (!supabase) {
    throw new SupabaseServiceError(
      envConfig.validationMessage ??
        'Supabase client is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in your .env file.',
      envConfig.isUnsafeKeyDetected ? 'UNSAFE_KEY_BLOCKED' : 'SUPABASE_NOT_CONFIGURED'
    );
  }
  return supabase;
}

export function getSupabaseProjectHost(): string | null {
  if (!envConfig.url) {
    return null;
  }
  try {
    return new URL(envConfig.url).host;
  } catch {
    return null;
  }
}
