import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { BrandMark } from '../../components/common/BrandMark';
import { useStaffAuth } from '../../context/StaffAuthContext';

export function StaffResetPasswordPage() {
  const navigate = useNavigate();
  const {
    session,
    isRecoverySession,
    isConfigured,
    isLoading,
    isSubmitting,
    error,
    clearError,
    completePasswordReset,
  } = useStaffAuth();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const canReset = Boolean(isConfigured && (isRecoverySession || session));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearError();

    if (newPassword.length < 8) {
      setValidationError('New password must be at least 8 characters long.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setValidationError('Passwords do not match.');
      return;
    }

    setValidationError(null);

    try {
      await completePasswordReset(newPassword);
      navigate('/staff/login', {
        replace: true,
        state: { passwordResetSuccess: true },
      });
    } catch {
      // Error surfaced via StaffAuthContext
    }
  }

  const activeError = validationError ?? error;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="h-1 w-full bg-red-700" aria-hidden="true" />

      <header className="border-b border-navy-800 bg-navy-900 text-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
          <BrandMark variant="light" />
          <span className="text-sm font-medium text-blue-100 whitespace-nowrap shrink-0">
            MSRTC Staff Portal
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-lg px-4 py-12 sm:px-6 sm:py-16">
        <Link
          to="/staff/login"
          className="inline-flex items-center gap-2 text-sm font-semibold text-navy-800 hover:text-navy-900 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Staff Sign In
        </Link>

        <section
          aria-labelledby="reset-password-heading"
          className="mt-5 rounded-xl border border-slate-200 bg-white p-6 sm:p-8"
        >
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-blue-50 text-navy-800">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h1
                id="reset-password-heading"
                className="text-xl font-bold text-navy-900"
              >
                Set New Staff Password
              </h1>
              <p className="text-xs text-slate-500">
                Supabase Auth Password Recovery
              </p>
            </div>
          </div>

          {isLoading ? (
            <div className="mt-6 flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              <Loader2 className="h-5 w-5 animate-spin text-navy-800" aria-hidden="true" />
              <span>Validating password recovery link…</span>
            </div>
          ) : !canReset ? (
            <div className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <p className="font-semibold">Recovery link missing or expired</p>
              <p className="mt-1 leading-relaxed">
                Open the password reset link directly from your official email or request a
                new recovery link.
              </p>
              <Link
                to="/staff/forgot-password"
                className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800"
              >
                Request New Recovery Link
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
              <div>
                <label
                  htmlFor="new-staff-password"
                  className="block text-sm font-semibold text-navy-900"
                >
                  New password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="new-staff-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    disabled={isSubmitting}
                    value={newPassword}
                    onChange={(event) => {
                      setNewPassword(event.target.value);
                      if (validationError) setValidationError(null);
                      if (error) clearError();
                    }}
                    placeholder="Minimum 8 characters"
                    className="min-h-12 w-full rounded-lg border border-slate-300 bg-white pl-4 pr-12 text-base text-slate-900 focus:border-navy-800"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide passwords' : 'Show passwords'}
                    className="absolute inset-y-0 right-1 my-auto inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-navy-900"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="confirm-staff-password"
                  className="block text-sm font-semibold text-navy-900"
                >
                  Confirm new password
                </label>
                <input
                  id="confirm-staff-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  disabled={isSubmitting}
                  value={confirmPassword}
                  onChange={(event) => {
                    setConfirmPassword(event.target.value);
                    if (validationError) setValidationError(null);
                    if (error) clearError();
                  }}
                  placeholder="Re-enter new password"
                  className="mt-1.5 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-4 text-base text-slate-900 focus:border-navy-800"
                />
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
                disabled={isSubmitting}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-navy-900 px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-navy-800 disabled:bg-slate-400"
              >
                {isSubmitting && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                {isSubmitting ? 'Updating Password…' : 'Update Staff Password'}
              </button>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
