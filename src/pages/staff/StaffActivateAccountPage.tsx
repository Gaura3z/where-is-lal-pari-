import { FormEvent, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { BrandMark } from '../../components/common/BrandMark';
import { useStaffAuth } from '../../context/StaffAuthContext';

function generateUniqueStrongPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$%&*!?';
  const all = upper + lower + digits + symbols;

  const pickChar = (charset: string): string => {
    const buf = new Uint32Array(1);
    window.crypto.getRandomValues(buf);
    return charset[buf[0] % charset.length];
  };

  // Guarantee every MSRTC security requirement is met
  const chars: string[] = [
    pickChar(upper),
    pickChar(upper),
    pickChar(lower),
    pickChar(lower),
    pickChar(digits),
    pickChar(digits),
    pickChar(symbols),
    pickChar(symbols),
  ];

  while (chars.length < length) {
    chars.push(pickChar(all));
  }

  // Fisher-Yates shuffle using Web Crypto API
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const buf = new Uint32Array(1);
    window.crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

interface LinkErrorInfo {
  code: string;
  description: string;
  isExpired: boolean;
}

function parseAuthLinkError(search: string, hash: string): LinkErrorInfo | null {
  const searchParams = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);

  const errorCode =
    hashParams.get('error_code') ??
    searchParams.get('error_code') ??
    hashParams.get('error') ??
    searchParams.get('error');

  if (!errorCode) return null;

  const rawDescription =
    hashParams.get('error_description') ??
    searchParams.get('error_description') ??
    'This activation link is invalid or has expired.';

  const description = rawDescription.replace(/\+/g, ' ');
  const isExpired = /expired|otp_expired/i.test(`${errorCode} ${description}`);

  return {
    code: errorCode,
    description,
    isExpired,
  };
}

interface PasswordRuleCheck {
  id: string;
  label: string;
  passed: boolean;
}

function evaluatePasswordStrength(password: string): {
  checks: PasswordRuleCheck[];
  score: number;
  strengthLabel: 'Empty' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  isValid: boolean;
} {
  const checks: PasswordRuleCheck[] = [
    { id: 'length', label: 'At least 8 characters', passed: password.length >= 8 },
    { id: 'upper', label: 'One uppercase letter (A–Z)', passed: /[A-Z]/.test(password) },
    { id: 'lower', label: 'One lowercase letter (a–z)', passed: /[a-z]/.test(password) },
    { id: 'number', label: 'One number (0–9)', passed: /[0-9]/.test(password) },
    {
      id: 'special',
      label: 'One special character (!@#$%^&*…)',
      passed: /[^A-Za-z0-9]/.test(password),
    },
  ];

  const score = checks.filter((c) => c.passed).length;
  const strengthLabel =
    password.length === 0
      ? 'Empty'
      : score <= 2
        ? 'Weak'
        : score === 3
          ? 'Fair'
          : score === 4
            ? 'Good'
            : 'Strong';

  return {
    checks,
    score,
    strengthLabel,
    isValid: score === checks.length,
  };
}

/**
 * Official MSRTC Staff Account Activation Page (`/staff/activate-account`).
 *
 * Newly approved employees land here directly from their secure Supabase Auth
 * invitation email. Validates the invitation session, detects expired/invalid
 * links, enforces strong password creation, saves the password via Supabase Auth
 * (never plaintext in PostgreSQL), activates the staff profile & registration
 * record, dispatches the Account Activated notification, and redirects cleanly.
 */
export function StaffActivateAccountPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    session,
    user,
    isInvitedSession,
    isConfigured,
    isLoading,
    isSubmitting,
    error,
    clearError,
    completeAccountActivation,
  } = useStaffAuth();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [copiedGenerated, setCopiedGenerated] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  function handleGenerateUniquePassword() {
    const generated = generateUniqueStrongPassword(14);
    setPassword(generated);
    setConfirmPassword(generated);
    setShowPassword(true);
    setCopiedGenerated(false);
    setValidationError(null);
    if (error) clearError();
  }

  async function handleCopyPassword() {
    if (!password || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(password);
      setCopiedGenerated(true);
      window.setTimeout(() => setCopiedGenerated(false), 2500);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  const linkError = useMemo(
    () => parseAuthLinkError(location.search, location.hash),
    [location.search, location.hash]
  );

  const passwordAssessment = useMemo(() => evaluatePasswordStrength(password), [password]);
  const passwordsMatch = confirmPassword.length > 0 && password === confirmPassword;
  const canActivate = Boolean(isConfigured && !linkError && (isInvitedSession || session));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearError();

    if (!passwordAssessment.isValid) {
      setValidationError(
        'Your password must meet all 5 MSRTC security requirements listed below.'
      );
      return;
    }

    if (password !== confirmPassword) {
      setValidationError('Confirmation password does not match.');
      return;
    }

    setValidationError(null);
    try {
      await completeAccountActivation(password);
      navigate('/staff/login', {
        replace: true,
        state: { accountActivatedSuccess: true },
      });
    } catch {
      // Error surfaced cleanly via StaffAuthContext
    }
  }

  const activeError = validationError ?? error;

  const strengthBarColor =
    passwordAssessment.score <= 2
      ? 'bg-red-600'
      : passwordAssessment.score === 3
        ? 'bg-amber-500'
        : passwordAssessment.score === 4
          ? 'bg-blue-700'
          : 'bg-emerald-600';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="h-1 w-full bg-red-700" aria-hidden="true" />

      <header className="border-b border-navy-800 bg-navy-900 text-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
          <BrandMark variant="light" />
          <span className="text-sm font-medium text-blue-100 whitespace-nowrap shrink-0">
            MSRTC Staff Onboarding
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-lg px-4 py-10 sm:px-6 sm:py-14">
        <Link
          to="/staff/login"
          className="inline-flex items-center gap-2 text-sm font-semibold text-navy-800 hover:text-navy-900 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Staff Sign In
        </Link>

        <section
          aria-labelledby="activate-account-heading"
          className="mt-5 rounded-xl border border-slate-200 bg-white p-6 sm:p-8"
        >
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-navy-800">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h1
                id="activate-account-heading"
                className="text-xl font-bold tracking-tight text-navy-900"
              >
                Activate MSRTC Staff Account
              </h1>
              <p className="text-xs text-slate-500">
                Create your personal password to activate your approved staff profile
              </p>
            </div>
          </div>

          {user?.email && canActivate && (
            <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
              <span className="text-slate-500">Verified invitation email:</span>{' '}
              <strong className="font-mono text-navy-900">{user.email}</strong>
            </div>
          )}

          {isLoading ? (
            <div className="mt-6 flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
              <Loader2 className="h-5 w-5 animate-spin text-navy-800" aria-hidden="true" />
              <span>Verifying official Supabase invitation session…</span>
            </div>
          ) : !canActivate ? (
            <div className="mt-6 space-y-4">
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900"
              >
                <div className="flex items-start gap-2.5">
                  <ShieldAlert
                    className="mt-0.5 h-5 w-5 shrink-0 text-red-700"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-bold">
                      {linkError?.isExpired
                        ? 'Invitation Link Has Expired'
                        : 'Invitation Link Missing or Invalid'}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-red-800">
                      {linkError?.description ??
                        'This page must be opened directly from your official MSRTC activation invitation email. Invitation links are single-use and expire automatically for security.'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700">
                <p className="font-semibold text-navy-900">How to obtain a fresh activation link:</p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  <li>
                    Contact your approving superior officer (Division Controller, Depot Manager, or
                    Corporation Administrator).
                  </li>
                  <li>
                    Ask them to click <strong>Resend Activation Invite</strong> on your approved
                    registration record.
                  </li>
                  <li>
                    Open the newest email link in the same browser to set your password.
                  </li>
                </ol>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  to="/staff/registration-status"
                  className="inline-flex min-h-10 items-center justify-center rounded-lg border border-navy-900 bg-white px-4 py-2 text-xs font-semibold text-navy-900 hover:bg-blue-50 whitespace-nowrap"
                >
                  Check Registration Status
                </Link>
                <Link
                  to="/staff/login"
                  className="inline-flex min-h-10 items-center justify-center rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap"
                >
                  Go to Staff Sign In
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
              {/* New Password */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="activate-staff-password"
                    className="block text-sm font-semibold text-navy-900"
                  >
                    Create or generate your unique password
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={handleGenerateUniquePassword}
                      className="inline-flex items-center gap-1.5 rounded-md border border-navy-900/20 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-navy-900 hover:bg-blue-100 disabled:opacity-50"
                    >
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      Generate Unique Password
                    </button>
                    {password.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleCopyPassword()}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {copiedGenerated ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            Copy
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
                <div className="relative mt-1.5">
                  <input
                    id="activate-staff-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    disabled={isSubmitting}
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      if (validationError) setValidationError(null);
                      if (error) clearError();
                    }}
                    placeholder="Minimum 8 chars with A–Z, a–z, 0–9, symbol"
                    className="min-h-12 w-full rounded-lg border border-slate-300 bg-white pl-4 pr-12 text-base text-slate-900 focus:border-navy-800"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-1 my-auto inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-navy-900"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>

                {/* Live Password Strength Meter & Checklist */}
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">Password Strength</span>
                    <span className="font-mono font-bold text-navy-900">
                      {passwordAssessment.strengthLabel} ({passwordAssessment.score}/5)
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full transition-all duration-200 ${strengthBarColor}`}
                      style={{ width: `${(passwordAssessment.score / 5) * 100}%` }}
                    />
                  </div>
                  <ul className="mt-2.5 grid grid-cols-1 gap-1.5 text-xs sm:grid-cols-2">
                    {passwordAssessment.checks.map((rule) => (
                      <li
                        key={rule.id}
                        className={`flex items-center gap-1.5 ${
                          rule.passed ? 'font-medium text-emerald-800' : 'text-slate-500'
                        }`}
                      >
                        {rule.passed ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
                        ) : (
                          <X className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                        )}
                        <span>{rule.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Confirm Password */}
              <div>
                <label
                  htmlFor="confirm-activate-password"
                  className="block text-sm font-semibold text-navy-900"
                >
                  Confirm staff password
                </label>
                <input
                  id="confirm-activate-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  disabled={isSubmitting}
                  value={confirmPassword}
                  onChange={(event) => {
                    setConfirmPassword(event.target.value);
                    if (validationError) setValidationError(null);
                    if (error) clearError();
                  }}
                  placeholder="Re-enter your password"
                  className="mt-1.5 min-h-12 w-full rounded-lg border border-slate-300 bg-white px-4 text-base text-slate-900 focus:border-navy-800"
                />
                {confirmPassword.length > 0 && (
                  <p
                    className={`mt-1.5 text-xs font-medium ${
                      passwordsMatch ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {passwordsMatch ? 'Passwords match.' : 'Passwords do not match yet.'}
                  </p>
                )}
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
                disabled={isSubmitting || !passwordAssessment.isValid || !passwordsMatch}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-navy-900 px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-navy-800 disabled:cursor-not-allowed disabled:bg-slate-400"
              >
                {isSubmitting && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                {isSubmitting ? 'Activating Account…' : 'Set Password & Activate Account'}
              </button>

              <p className="text-center text-xs text-slate-500">
                Your password is encrypted directly by Supabase Auth and is never stored in
                plaintext or sent via email.
              </p>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
