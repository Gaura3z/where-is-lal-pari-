export type SupabaseRequiredEnvVar =
  | 'VITE_SUPABASE_URL'
  | 'VITE_SUPABASE_PUBLISHABLE_KEY';

export interface SupabaseEnvConfig {
  url: string | null;
  publishableKey: string | null;
  keySource: 'VITE_SUPABASE_PUBLISHABLE_KEY' | 'VITE_SUPABASE_ANON_KEY' | null;
  isConfigured: boolean;
  isUnsafeKeyDetected: boolean;
  missingVariables: SupabaseRequiredEnvVar[];
  validationMessage: string | null;
}

function normalizeEnvValue(value: string | undefined): string | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  if (
    trimmed.length === 0 ||
    trimmed.toLowerCase().includes('your_supabase') ||
    trimmed.toLowerCase().includes('your-project') ||
    trimmed === 'MY_SUPABASE_URL' ||
    trimmed === 'MY_SUPABASE_PUBLISHABLE_KEY' ||
    trimmed === 'MY_SUPABASE_ANON_KEY'
  ) {
    return null;
  }
  return trimmed;
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Guards against accidentally exposing a privileged Supabase secret / service_role key
 * in client-side environment variables.
 */
export function isRestrictedServiceRoleKey(key: string): boolean {
  const trimmed = key.trim();
  if (trimmed.startsWith('sb_secret_')) {
    return true;
  }

  // Check JWT payload role claim for legacy service_role keys without logging the key.
  const segments = trimmed.split('.');
  if (segments.length === 3) {
    try {
      const base64 = segments[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
      const decoded = atob(padded);
      const payload = JSON.parse(decoded) as { role?: unknown };
      if (payload.role === 'service_role') {
        return true;
      }
    } catch {
      // Non-JWT publishable key format (e.g. sb_publishable_...)
    }
  }

  return false;
}

export function resolveSupabaseEnvConfig(rawEnv: {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
}): SupabaseEnvConfig {
  const rawUrl = normalizeEnvValue(rawEnv.VITE_SUPABASE_URL);
  const primaryKey = normalizeEnvValue(rawEnv.VITE_SUPABASE_PUBLISHABLE_KEY);
  const legacyKey = normalizeEnvValue(rawEnv.VITE_SUPABASE_ANON_KEY);

  const publishableKey = primaryKey ?? legacyKey;
  const keySource = primaryKey
    ? 'VITE_SUPABASE_PUBLISHABLE_KEY'
    : legacyKey
      ? 'VITE_SUPABASE_ANON_KEY'
      : null;

  const missingVariables: SupabaseRequiredEnvVar[] = [];
  if (!rawUrl) {
    missingVariables.push('VITE_SUPABASE_URL');
  }
  if (!publishableKey) {
    missingVariables.push('VITE_SUPABASE_PUBLISHABLE_KEY');
  }

  if (missingVariables.length > 0) {
    return {
      url: null,
      publishableKey: null,
      keySource: null,
      isConfigured: false,
      isUnsafeKeyDetected: false,
      missingVariables,
      validationMessage: `Missing environment variable(s): ${missingVariables.join(', ')}.`,
    };
  }

  if (rawUrl && !isValidHttpUrl(rawUrl)) {
    return {
      url: null,
      publishableKey: null,
      keySource: null,
      isConfigured: false,
      isUnsafeKeyDetected: false,
      missingVariables: [],
      validationMessage: 'VITE_SUPABASE_URL must be a valid https:// or http:// project URL.',
    };
  }

  if (publishableKey && isRestrictedServiceRoleKey(publishableKey)) {
    return {
      url: null,
      publishableKey: null,
      keySource: null,
      isConfigured: false,
      isUnsafeKeyDetected: true,
      missingVariables: [],
      validationMessage:
        'Security block: A Supabase secret or service_role key was detected in a browser environment variable. Replace it immediately with your public publishable key.',
    };
  }

  const normalizedOrigin = rawUrl ? new URL(rawUrl).origin : null;

  return {
    url: normalizedOrigin,
    publishableKey,
    keySource,
    isConfigured: Boolean(normalizedOrigin),
    isUnsafeKeyDetected: false,
    missingVariables: [],
    validationMessage: null,
  };
}

export function getSupabaseEnvConfig(): SupabaseEnvConfig {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
  return resolveSupabaseEnvConfig({
    VITE_SUPABASE_URL: env.VITE_SUPABASE_URL,
    VITE_SUPABASE_PUBLISHABLE_KEY: env.VITE_SUPABASE_PUBLISHABLE_KEY,
    VITE_SUPABASE_ANON_KEY: env.VITE_SUPABASE_ANON_KEY,
  });
}
