import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  isSupabaseConfigured,
  SUPABASE_SETUP_STEPS,
  supabaseConfigStatus,
  verifySupabaseConnection,
} from '../../services';
import {
  SupabaseConnectionCheckResult,
  SupabaseConnectionState,
} from '../../types/auth';

interface SupabaseSetupNoticeProps {
  compact?: boolean;
}

export function SupabaseSetupNotice({ compact = false }: SupabaseSetupNoticeProps) {
  const [checkResult, setCheckResult] = useState<SupabaseConnectionCheckResult | null>(
    null
  );
  const [isChecking, setIsChecking] = useState<boolean>(false);

  const handleVerifyConnection = useCallback(async () => {
    setIsChecking(true);
    try {
      const result = await verifySupabaseConnection();
      setCheckResult(result);
    } finally {
      setIsChecking(false);
    }
  }, []);

  useEffect(() => {
    if (isSupabaseConfigured) {
      void handleVerifyConnection();
    }
  }, [handleVerifyConnection]);

  if (isSupabaseConfigured) {
    const isConnected = checkResult?.state === SupabaseConnectionState.Connected;
    const isError = checkResult?.state === SupabaseConnectionState.Error;

    return (
      <section
        aria-label="Supabase connection verification"
        className={`rounded-xl border p-5 sm:p-6 ${
          isError
            ? 'border-red-200 bg-red-50/70'
            : 'border-blue-200 bg-blue-50/80'
        }`}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3 min-w-0">
            {isChecking ? (
              <Loader2
                className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-navy-800"
                aria-hidden="true"
              />
            ) : isError ? (
              <AlertCircle
                className="mt-0.5 h-5 w-5 shrink-0 text-red-700"
                aria-hidden="true"
              />
            ) : (
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0 text-navy-800"
                aria-hidden="true"
              />
            )}

            <div className="min-w-0">
              <h2 className="text-base font-semibold text-navy-900">
                {isChecking
                  ? 'Verifying Supabase connection…'
                  : isConnected
                    ? 'Supabase connection verified'
                    : isError
                      ? 'Supabase connection failed'
                      : 'Supabase client configured'}
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-700">
                {checkResult?.message ??
                  `Loaded VITE_SUPABASE_URL and ${supabaseConfigStatus.keySource ?? 'VITE_SUPABASE_PUBLISHABLE_KEY'}.`}
              </p>

              {checkResult && !compact && (
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                  {checkResult.projectHost && (
                    <span>
                      Host:{' '}
                      <code className="font-mono text-navy-900">
                        {checkResult.projectHost}
                      </code>
                    </span>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>
                    Auth client:{' '}
                    <strong className="font-semibold text-navy-900">
                      {checkResult.authClientReady ? 'Ready' : 'Unavailable'}
                    </strong>
                  </span>
                  {checkResult.latencyMs !== null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {checkResult.latencyMs} ms
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={isChecking}
            onClick={() => void handleVerifyConnection()}
            className="inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isChecking ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Verify Connection
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Supabase setup instructions"
      className={`rounded-xl border p-5 sm:p-6 ${
        supabaseConfigStatus.isUnsafeKeyDetected
          ? 'border-red-300 bg-red-50'
          : 'border-blue-200 bg-blue-50/80'
      }`}
    >
      <div className="flex items-start gap-3">
        {supabaseConfigStatus.isUnsafeKeyDetected ? (
          <ShieldAlert
            className="mt-0.5 h-5 w-5 shrink-0 text-red-700"
            aria-hidden="true"
          />
        ) : (
          <AlertCircle
            className="mt-0.5 h-5 w-5 shrink-0 text-navy-800"
            aria-hidden="true"
          />
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-navy-900">
            {supabaseConfigStatus.isUnsafeKeyDetected
              ? 'Restricted Supabase Key Blocked'
              : 'Supabase Client Configuration Required'}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-700">
            {supabaseConfigStatus.validationMessage ??
              'Supabase environment credentials have not been supplied yet.'}{' '}
            Staff authentication remains disabled until valid client credentials are configured.
          </p>

          {!compact && (
            <>
              <div className="mt-4 rounded-md border border-slate-200 bg-white p-4">
                <p className="text-xs font-semibold text-slate-700">
                  Required variables in your <code className="font-mono">.env</code> file:
                </p>
                <pre className="mt-2 overflow-x-auto font-mono text-xs leading-relaxed text-navy-900">
{`VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=`}
                </pre>
              </div>

              <ol className="mt-4 space-y-1.5 text-sm text-slate-700">
                {SUPABASE_SETUP_STEPS.map((step, index) => (
                  <li key={step} className="flex items-start gap-2.5">
                    <span className="mt-0.5 font-mono text-xs font-semibold text-navy-800 tabular-nums">
                      0{index + 1}.
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>

              <div className="mt-4 flex items-center gap-2 border-t border-blue-200 pt-3 text-xs text-slate-700">
                <ShieldAlert className="h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
                <span>
                  Security rule: Use only your public publishable key (
                  <code className="font-mono">VITE_SUPABASE_PUBLISHABLE_KEY</code>). Never expose a{' '}
                  <code className="font-mono">service_role</code> or secret key in frontend code.
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
