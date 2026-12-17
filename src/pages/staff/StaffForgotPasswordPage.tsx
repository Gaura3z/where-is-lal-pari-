import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
} from 'lucide-react';
import { BrandMark } from '../../components/common/BrandMark';
import { APP_CONFIG } from '../../config/appConfig';
import { useStaffAuth } from '../../context/StaffAuthContext';

export function StaffForgotPasswordPage() {
  const { isConfigured, isSubmitting, error, clearError, requestPasswordReset } =
    useStaffAuth();

  const [email, setEmail] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [requestSent, setRequestSent] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearError();

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setValidationError('Enter your registered official MSRTC email address.');
      return;
    }

    setValidationError(null);

    try {
      await requestPasswordReset(trimmedEmail);
      setRequestSent(true);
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
          aria-labelledby="forgot-password-heading"
          className="mt-5 rounded-xl border border-slate-200 bg-white p-6 sm:p-8"
        >
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-red-50 text-red-700">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h1
                id="forgot-password-heading"
                className="text-xl font-bold text-navy-900"
              >
                Staff Password Recovery
              </h1>
              <p className="text-xs text-slate-500">{APP_CONFIG.pilotLocation}</p>
            </div>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            Enter your registered official MSRTC email address. If an active staff account
            matches, Supabase Auth will deliver a one-time password recovery link.
          </p>

          {requestSent ? (
            <div
              role="status"
              className="mt-6 rounded-lg border border-blue-200 bg-blue-50 p-4"
            >
              <div className="flex items-start gap-2.5">
                <CheckCircle2
                  className="mt-0.5 h-5 w-5 shrink-0 text-navy-800"
                  aria-hidden="true"
                />
                <div className="text-sm text-slate-700">
                  <p className="font-semibold text-navy-900">
                    Recovery instructions submitted
                  </p>
                  <p className="mt-1 leading-relaxed">
                    Check the inbox for{' '}
                    <strong className="font-semibold text-navy-900">
                      {email.trim()}
                    </strong>{' '}
                    and follow the secure recovery link to set a new staff password.
                  </p>
                </div>
              </div>
              <div className="mt-4">
                <Link
                  to="/staff/login"
                  className="inline-flex min-h-10 items-center rounded-lg bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800"
                >
                  Return to Sign In
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
              <div>
                <label
                  htmlFor="recovery-email"
                  className="block text-sm font-semibold text-navy-900"
                >
                  Registered official email
                </label>
                <input
                  id="recovery-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  disabled={!isConfigured || isSubmitting}
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (validationError) setValidationError(null);
                    if (error) clearError();
                  }}
                  placeholder="e.g. officer.vaijapur@msrtc.gov.in"
                  className="mt-1.5 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-4 text-base text-slate-900 placeholder:text-slate-400 focus:border-navy-800 disabled:cursor-not-allowed disabled:bg-slate-100"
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
                disabled={!isConfigured || isSubmitting}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-navy-900 px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-navy-800 disabled:cursor-not-allowed disabled:bg-slate-400"
              >
                {isSubmitting && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                {isSubmitting ? 'Sending Recovery Link…' : 'Send Password Recovery Link'}
              </button>
            </form>
          )}

          <p className="mt-6 border-t border-slate-200 pt-4 text-xs leading-relaxed text-slate-500">
            Forgot your registered email or Employee ID? Contact your Depot Manager or
            Division Administration directly.
          </p>
        </section>
      </main>
    </div>
  );
}
