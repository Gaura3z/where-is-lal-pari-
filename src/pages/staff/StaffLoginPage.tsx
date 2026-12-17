import { FormEvent, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { BrandMark } from '../../components/common/BrandMark';
import { SupabaseSetupNotice } from '../../components/common/SupabaseSetupNotice';
import { APP_CONFIG } from '../../config/appConfig';
import { useStaffAuth } from '../../context/StaffAuthContext';
import {
  getRememberStaffSession,
  getStaffRouteForDatabaseRole,
} from '../../services';

interface StaffLoginLocationState {
  passwordResetSuccess?: boolean;
  accountActivatedSuccess?: boolean;
  from?: string;
}

export function StaffLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = (location.state as StaffLoginLocationState | null) ?? null;

  const {
    session,
    databaseRole,
    accessDenial,
    isConfigured,
    isLoading,
    isSubmitting,
    error,
    clearError,
    signIn,
  } = useStaffAuth();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberSession, setRememberSession] = useState<boolean>(
    getRememberStaffSession
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  // Automatic role-based redirect once authenticated and validated against public.profiles.
  if (!isLoading && session && databaseRole) {
    return <Navigate to={getStaffRouteForDatabaseRole(databaseRole)} replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearError();

    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier || !password) {
      setValidationError(
        'Enter both your Employee ID (or registered email) and password.'
      );
      return;
    }

    setValidationError(null);

    try {
      const result = await signIn({
        identifier: trimmedIdentifier,
        password,
        rememberSession,
      });

      if (result.databaseRole) {
        navigate(getStaffRouteForDatabaseRole(result.databaseRole), {
          replace: true,
        });
      }
    } catch {
      // Error surfaced cleanly via StaffAuthContext
    }
  }

  const activeError = validationError ?? error;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Restrained MSRTC Crimson Civic Rule */}
      <div className="h-1 w-full bg-red-700" aria-hidden="true" />

      {/* Government-Style MSRTC Staff Header */}
      <header className="border-b border-navy-800 bg-navy-900 text-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
          <BrandMark variant="light" />
          <span className="text-sm font-medium text-blue-100 whitespace-nowrap shrink-0">
            MSRTC Staff Portal
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        {/* Civic Context Strip */}
        <div className="mb-8 border-b border-slate-200 pb-5">
          <p className="text-sm font-medium text-red-700">
            {APP_CONFIG.organization}
          </p>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">
            Official Staff Authentication
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
            {APP_CONFIG.pilotLocation} · Sign in using your Employee ID or registered
            official email. Your authorized role and organizational scope are verified
            automatically from the database.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          {/* Primary Staff Sign-In Card */}
          <section
            aria-labelledby="staff-login-card-heading"
            className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 lg:col-span-6"
          >
            <div className="flex items-center gap-2.5 text-navy-900">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-red-50 text-red-700">
                <Lock className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2
                  id="staff-login-card-heading"
                  className="text-lg font-bold text-navy-900"
                >
                  Staff Sign In
                </h2>
                <p className="text-xs text-slate-500">
                  Authorized MSRTC Personnel Only
                </p>
              </div>
            </div>

            {locationState?.accountActivatedSuccess && (
              <div
                role="status"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900"
              >
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                  aria-hidden="true"
                />
                <span>
                  Your MSRTC staff account is now activated. Sign in below using your
                  registered email (or Employee ID) and newly created password.
                </span>
              </div>
            )}

            {locationState?.passwordResetSuccess && (
              <div
                role="status"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50 p-3.5 text-sm text-navy-900"
              >
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-navy-800"
                  aria-hidden="true"
                />
                <span>
                  Your staff password has been updated. Sign in below using your new
                  password.
                </span>
              </div>
            )}

            {accessDenial && !activeError && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{accessDenial.title}</p>
                  <p className="mt-0.5">{accessDenial.message}</p>
                </div>
              </div>
            )}

            {isLoading ? (
              <div className="mt-8 flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                <Loader2
                  className="h-5 w-5 shrink-0 animate-spin text-navy-800"
                  aria-hidden="true"
                />
                <span>Restoring and validating existing staff session…</span>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
                {/* Employee ID or Registered Email */}
                <div>
                  <label
                    htmlFor="staff-identifier"
                    className="block text-sm font-semibold text-navy-900"
                  >
                    Employee ID or registered email
                  </label>
                  <input
                    id="staff-identifier"
                    name="identifier"
                    type="text"
                    autoComplete="username"
                    disabled={!isConfigured || isSubmitting}
                    value={identifier}
                    onChange={(event) => {
                      setIdentifier(event.target.value);
                      if (validationError) setValidationError(null);
                      if (error) clearError();
                    }}
                    placeholder="e.g. EMP-VJP-0102 or officer@msrtc.gov.in"
                    className="mt-1.5 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-4 text-base text-slate-900 placeholder:text-slate-400 focus:border-navy-800 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                  />
                </div>

                {/* Password with Show / Hide Toggle */}
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="staff-password"
                      className="block text-sm font-semibold text-navy-900"
                    >
                      Password
                    </label>
                    <Link
                      to="/staff/forgot-password"
                      className="text-xs font-semibold text-red-700 hover:text-red-800 hover:underline whitespace-nowrap"
                    >
                      Forgot password?
                    </Link>
                  </div>
                  <div className="relative mt-1.5">
                    <input
                      id="staff-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      disabled={!isConfigured || isSubmitting}
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        if (validationError) setValidationError(null);
                        if (error) clearError();
                      }}
                      placeholder="Enter your password"
                      className="min-h-12 w-full rounded-lg border border-slate-300 bg-white pl-4 pr-12 text-base text-slate-900 placeholder:text-slate-400 focus:border-navy-800 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                    />
                    <button
                      type="button"
                      disabled={!isConfigured || isSubmitting}
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                      className="absolute inset-y-0 right-1 my-auto inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-navy-900 disabled:opacity-50"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Remember Session */}
                <div className="flex items-start gap-2.5">
                  <input
                    id="staff-remember-session"
                    name="rememberSession"
                    type="checkbox"
                    disabled={!isConfigured || isSubmitting}
                    checked={rememberSession}
                    onChange={(event) => setRememberSession(event.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-navy-900 focus:ring-navy-800"
                  />
                  <label
                    htmlFor="staff-remember-session"
                    className="text-sm text-slate-700 select-none"
                  >
                    Remember session on this official device
                    <span className="block text-xs text-slate-500">
                      Leave unchecked on shared depot terminals to sign out automatically
                      when the browser closes.
                    </span>
                  </label>
                </div>

                {activeError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{activeError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={!isConfigured || isSubmitting}
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-navy-900 px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-navy-800 disabled:cursor-not-allowed disabled:bg-slate-400"
                >
                  {isSubmitting && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  {isSubmitting ? 'Verifying Credentials…' : 'Sign In'}
                </button>
              </form>
            )}

            <div className="mt-6 space-y-3 border-t border-slate-200 pt-5">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <Link
                  to="/staff/register"
                  className="inline-flex min-h-10 items-center justify-center rounded-lg border border-navy-900 bg-white px-4 py-2 text-xs font-semibold text-navy-900 transition-colors hover:bg-blue-50 whitespace-nowrap"
                >
                  New MSRTC Employee? Register
                </Link>
                <Link
                  to="/staff/registration-status"
                  className="inline-flex min-h-10 items-center justify-center text-xs font-semibold text-navy-800 hover:text-navy-900 hover:underline whitespace-nowrap"
                >
                  Check Registration Status
                </Link>
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Self-registered staff accounts remain in <strong>Pending Approval</strong> until
                verified by your designated superior officer and activated via email invitation.
                Corporation Admin accounts cannot be created through public registration.
              </p>
            </div>
          </section>

          {/* Right Column: Supabase Verification & Security Policy */}
          <div className="space-y-6 lg:col-span-6">
            <SupabaseSetupNotice />

            <section
              aria-labelledby="auth-policy-heading"
              className="rounded-xl border border-slate-200 bg-white p-6"
            >
              <div className="flex items-start gap-3">
                <ShieldCheck
                  className="mt-0.5 h-5 w-5 shrink-0 text-navy-800"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <h2 id="auth-policy-heading" className="text-base font-bold text-navy-900">
                    Automatic Database Role & Scope Verification
                  </h2>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">
                    After Supabase Auth sign-in, your account is validated directly against{' '}
                    <code className="font-mono text-xs text-navy-900">public.profiles</code>{' '}
                    and PostgreSQL Row Level Security before granting workspace access.
                  </p>
                  <ul className="mt-3 space-y-1.5 text-sm text-slate-700">
                    <li>01. Active profile status and assigned role are verified server-side.</li>
                    <li>02. Division and depot assignments are enforced at the database level.</li>
                    <li>03. Manual URL access to another role&apos;s workspace is automatically denied.</li>
                  </ul>
                </div>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
