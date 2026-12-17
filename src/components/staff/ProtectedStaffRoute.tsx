import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { useStaffAuth } from '../../context/StaffAuthContext';
import {
  getStaffRouteForDatabaseRole,
  validateStaffProfile,
} from '../../services';
import { DatabaseStaffRole } from '../../types/staff';
import { BrandMark } from '../common/BrandMark';

interface ProtectedStaffRouteProps {
  allowedRole: DatabaseStaffRole;
  children: ReactNode;
}

/**
 * Guards every role-specific staff dashboard route.
 *
 * Security guarantees:
 * - Requires an active, verified Supabase Auth session.
 * - Requires a valid, active `public.profiles` record with valid division/depot scope.
 * - If an employee manually changes the browser URL to another role's dashboard,
 *   access is explicitly DENIED (403 Access Denied) rather than rendering any data.
 * - Database-level authorization is simultaneously enforced by PostgreSQL RLS.
 */
export function ProtectedStaffRoute({
  allowedRole,
  children,
}: ProtectedStaffRouteProps) {
  const location = useLocation();
  const {
    session,
    profile,
    databaseRole,
    accessDenial,
    isConfigured,
    isLoading,
    isSubmitting,
    error,
    signOut,
    refreshProfile,
  } = useStaffAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-center">
        <Loader2
          className="h-8 w-8 animate-spin text-navy-900"
          aria-hidden="true"
        />
        <p className="mt-4 text-sm font-semibold text-navy-900">
          Verifying staff session and authorization…
        </p>
        <p className="mt-1 text-xs text-slate-600">
          Validating your database profile, role, and organizational scope.
        </p>
      </div>
    );
  }

  if (!isConfigured || !session) {
    return (
      <Navigate
        to="/staff/login"
        replace
        state={{ from: location.pathname }}
      />
    );
  }

  const profileValidation = validateStaffProfile(profile);

  // Deny access if profile does not exist, is inactive/suspended, lacks role, or has invalid org scope.
  if (!profileValidation.valid || !databaseRole) {
    const denial = profileValidation.denial ?? accessDenial;

    return (
      <div className="min-h-screen bg-slate-50 text-slate-900">
        <div className="h-1 w-full bg-red-700" aria-hidden="true" />
        <header className="border-b border-navy-800 bg-navy-900 text-white">
          <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6 lg:px-8">
            <BrandMark variant="light" />
            <span className="text-sm font-medium text-blue-100 whitespace-nowrap">
              MSRTC Staff Portal
            </span>
          </div>
        </header>

        <main className="mx-auto max-w-xl px-4 py-14 sm:px-6">
          <section
            role="alert"
            className="rounded-xl border border-red-200 bg-white p-6 sm:p-8"
          >
            <div className="flex items-start gap-3">
              <ShieldAlert
                className="mt-0.5 h-6 w-6 shrink-0 text-red-700"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-red-700">
                  Access Denied
                </p>
                <h1 className="mt-1 text-xl font-bold text-navy-900">
                  {denial?.title ?? 'Staff Portal Access Denied'}
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-700">
                  {denial?.message ??
                    'Your account does not meet active MSRTC staff authorization requirements.'}
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  Signed-in account: {profile?.email || session.user.email}
                </p>
                {error && (
                  <p className="mt-3 text-sm font-medium text-red-700">{error}</p>
                )}

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void refreshProfile()}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-navy-900 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    Re-verify Profile
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void signOut()}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-60 whitespace-nowrap"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Sign Out
                  </button>
                </div>
              </div>
            </div>
          </section>
        </main>
      </div>
    );
  }

  // Explicitly DENY access when an employee navigates to another role's URL.
  if (databaseRole !== allowedRole) {
    const authorizedPath = getStaffRouteForDatabaseRole(databaseRole);

    return (
      <div className="min-h-screen bg-slate-50 text-slate-900">
        <div className="h-1 w-full bg-red-700" aria-hidden="true" />
        <header className="border-b border-navy-800 bg-navy-900 text-white">
          <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6 lg:px-8">
            <BrandMark variant="light" />
            <span className="text-sm font-medium text-blue-100 whitespace-nowrap">
              MSRTC Staff Portal
            </span>
          </div>
        </header>

        <main className="mx-auto max-w-xl px-4 py-14 sm:px-6">
          <section
            role="alert"
            className="rounded-xl border border-red-200 bg-white p-6 sm:p-8"
          >
            <div className="flex items-start gap-3">
              <ShieldAlert
                className="mt-0.5 h-6 w-6 shrink-0 text-red-700"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="font-mono text-xs font-semibold text-red-700">
                  403 · Unauthorized Role Route
                </p>
                <h1 className="mt-1 text-xl font-bold text-navy-900">
                  Access Denied
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-700">
                  You are not authorized to open{' '}
                  <code className="font-mono text-xs text-navy-900">
                    {location.pathname}
                  </code>
                  . Your database profile is assigned to role{' '}
                  <code className="font-mono text-xs font-semibold text-navy-900">
                    {databaseRole}
                  </code>
                  , and access is restricted to your authorized workspace and organizational
                  scope.
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <Link
                    to={authorizedPath}
                    replace
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-navy-800 whitespace-nowrap"
                  >
                    Go to My Authorized Workspace
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void signOut()}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-navy-900 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Sign Out
                  </button>
                </div>
              </div>
            </div>
          </section>
        </main>
      </div>
    );
  }

  return <>{children}</>;
}
