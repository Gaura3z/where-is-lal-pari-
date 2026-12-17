import { FormEvent, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Loader2,
  MailCheck,
  Search,
  XCircle,
} from 'lucide-react';
import { BrandMark } from '../../components/common/BrandMark';
import { APP_CONFIG } from '../../config/appConfig';
import { checkStaffRegistrationStatus, isSupabaseConfigured } from '../../services';
import { StaffRegistrationStatusResult } from '../../types/onboarding';
import { formatDateTime } from '../../components/corporation/corporationUi';

const STATUS_TIMELINE_STEPS = [
  { key: 'pending_approval', label: 'Pending Approval' },
  { key: 'approved', label: 'Approved' },
  { key: 'invited', label: 'Account Activation Pending' },
  { key: 'activated', label: 'Active' },
] as const;

function getStepIndex(status: string): number {
  switch (status) {
    case 'pending_approval':
      return 0;
    case 'approved':
      return 1;
    case 'invited':
      return 2;
    case 'activated':
      return 3;
    default:
      return -1;
  }
}

export function StaffRegistrationStatusPage() {
  const [searchParams] = useSearchParams();
  const [employeeCode, setEmployeeCode] = useState(
    () => searchParams.get('employeeCode')?.toUpperCase() ?? ''
  );
  const [email, setEmail] = useState(() => searchParams.get('email') ?? '');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusData, setStatusData] = useState<StaffRegistrationStatusResult | null>(null);

  async function runLookup(code: string, addr: string) {
    const cleanCode = code.trim().toUpperCase();
    const cleanEmail = addr.trim().toLowerCase();
    if (!cleanCode || !cleanEmail) {
      setError('Enter both your MSRTC Employee ID and registered Email Address.');
      return;
    }

    setError(null);
    setIsLoading(true);
    try {
      const result = await checkStaffRegistrationStatus(cleanCode, cleanEmail);
      setStatusData(result);
    } catch (err) {
      setStatusData(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to retrieve your registration status.'
      );
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    const initialCode = searchParams.get('employeeCode');
    const initialEmail = searchParams.get('email');
    if (isSupabaseConfigured && initialCode && initialEmail) {
      void runLookup(initialCode, initialEmail);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runLookup(employeeCode, email);
  }

  const activeIndex = statusData ? getStepIndex(statusData.approvalStatus) : -1;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="h-1 w-full bg-red-700" aria-hidden="true" />

      <header className="border-b border-navy-800 bg-navy-900 text-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
          <BrandMark variant="light" />
          <nav aria-label="Staff status navigation" className="flex items-center gap-5 text-sm">
            <Link
              to="/staff/register"
              className="font-medium text-blue-100 hover:text-white hover:underline whitespace-nowrap shrink-0"
            >
              Register Staff
            </Link>
            <Link
              to="/staff/login"
              className="font-semibold text-white hover:text-blue-100 hover:underline whitespace-nowrap shrink-0"
            >
              Staff Sign In
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
        <div className="mb-8 flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-red-700">{APP_CONFIG.organization}</p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">
              Staff Registration Status
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              Verify the current approval and activation status of your own MSRTC Staff Portal
              registration request.
            </p>
          </div>
          <Link
            to="/staff/login"
            className="inline-flex min-h-10 items-center gap-1.5 self-start text-xs font-semibold text-navy-900 hover:underline whitespace-nowrap shrink-0 sm:self-auto"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Staff Sign In
          </Link>
        </div>

        {/* Lookup Form */}
        <section
          aria-labelledby="status-lookup-heading"
          className="rounded-xl border border-slate-200 bg-white p-6"
        >
          <div className="flex items-center gap-2.5">
            <ClipboardCheck className="h-5 w-5 text-navy-900" aria-hidden="true" />
            <h2 id="status-lookup-heading" className="text-base font-bold text-navy-900">
              Look Up Your Registration Request
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Both your MSRTC Employee ID and registered Email Address are required to protect
            employee privacy.
          </p>

          <form onSubmit={handleSubmit} noValidate className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label
                htmlFor="status-emp-code"
                className="block text-xs font-semibold text-navy-900"
              >
                MSRTC Employee ID *
              </label>
              <input
                id="status-emp-code"
                type="text"
                required
                disabled={!isSupabaseConfigured || isLoading}
                value={employeeCode}
                onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
                placeholder="e.g. EMP-VJP-0412"
                className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm uppercase text-navy-900 focus:border-navy-800 focus:outline-none disabled:bg-slate-100"
              />
            </div>

            <div className="sm:col-span-5">
              <label
                htmlFor="status-email"
                className="block text-xs font-semibold text-navy-900"
              >
                Registered Email Address *
              </label>
              <input
                id="status-email"
                type="email"
                required
                disabled={!isSupabaseConfigured || isLoading}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="employee@msrtc.gov.in"
                className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-navy-900 focus:border-navy-800 focus:outline-none disabled:bg-slate-100"
              />
            </div>

            <div className="flex items-end sm:col-span-3">
              <button
                type="submit"
                disabled={!isSupabaseConfigured || isLoading}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-navy-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:bg-slate-400 whitespace-nowrap"
              >
                {isLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="h-4 w-4" aria-hidden="true" />
                )}
                {isLoading ? 'Checking…' : 'Check Status'}
              </button>
            </div>
          </form>

          {error && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
        </section>

        {/* Status Result Display */}
        {statusData && (
          <section
            aria-labelledby="status-result-heading"
            className="mt-6 rounded-xl border border-slate-200 bg-white p-6 sm:p-8"
          >
            <div className="flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="font-mono text-xs font-semibold text-slate-500">
                  {statusData.employeeCode} · {statusData.roleName}
                </p>
                <h2
                  id="status-result-heading"
                  className="mt-1 text-xl font-bold text-navy-900"
                >
                  {statusData.employeeName}
                </h2>
              </div>

              <div className="flex items-center gap-2 text-sm font-bold">
                {statusData.approvalStatus === 'activated' && (
                  <span className="inline-flex items-center gap-1.5 text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                    {statusData.statusLabel}
                  </span>
                )}
                {statusData.approvalStatus === 'rejected' && (
                  <span className="inline-flex items-center gap-1.5 text-red-700">
                    <XCircle className="h-4 w-4 text-red-700" aria-hidden="true" />
                    {statusData.statusLabel}
                  </span>
                )}
                {statusData.approvalStatus === 'invited' && (
                  <span className="inline-flex items-center gap-1.5 text-navy-800">
                    <MailCheck className="h-4 w-4 text-blue-700" aria-hidden="true" />
                    {statusData.statusLabel}
                  </span>
                )}
                {(statusData.approvalStatus === 'pending_approval' ||
                  statusData.approvalStatus === 'approved') && (
                  <span className="inline-flex items-center gap-1.5 text-amber-800">
                    <Clock className="h-4 w-4 text-amber-700" aria-hidden="true" />
                    {statusData.statusLabel}
                  </span>
                )}
              </div>
            </div>

            {/* Progress Timeline (for non-rejected requests) */}
            {statusData.approvalStatus !== 'rejected' && (
              <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {STATUS_TIMELINE_STEPS.map((step, idx) => {
                  const isCompleted = activeIndex >= idx;
                  const isCurrent = activeIndex === idx;
                  return (
                    <div
                      key={step.key}
                      className={`rounded-lg border p-3 ${
                        isCurrent
                          ? 'border-navy-900 bg-blue-50/70'
                          : isCompleted
                            ? 'border-emerald-200 bg-emerald-50/60'
                            : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      <p className="font-mono text-[11px] font-semibold text-slate-500">
                        Step 0{idx + 1}
                      </p>
                      <p
                        className={`mt-1 text-xs font-bold ${
                          isCurrent
                            ? 'text-navy-900'
                            : isCompleted
                              ? 'text-emerald-900'
                              : 'text-slate-500'
                        }`}
                      >
                        {step.label}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Status-Specific Guidance */}
            {statusData.approvalStatus === 'rejected' && (
              <div
                role="alert"
                className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900"
              >
                <p className="font-bold">Registration Request Rejected</p>
                <p className="mt-1 text-xs font-medium text-red-800">
                  Reason provided by approving authority:{' '}
                  <strong>
                    {statusData.rejectionReason ?? 'No additional reason provided.'}
                  </strong>
                </p>
                <p className="mt-2 text-xs text-red-800">
                  Staff Portal access has not been granted. Please resolve the issue with your
                  depot or division office before submitting a corrected registration request.
                </p>
              </div>
            )}

            {statusData.approvalStatus === 'pending_approval' && (
              <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
                <p className="font-semibold">Awaiting Superior Verification &amp; Approval</p>
                <p className="mt-1">
                  {statusData.escalatedToCorporationAdmin
                    ? 'Your request is currently Pending Approval and has been escalated to MSRTC Corporation Administration because no active local approving officer was assigned yet.'
                    : 'Your registration request is currently Pending Approval by your designated superior officer. Portal access remains restricted until approval and password activation are completed.'}
                </p>
              </div>
            )}

            {statusData.approvalStatus === 'invited' && (
              <div className="mt-6 rounded-lg border border-blue-200 bg-blue-50 p-4 text-xs leading-relaxed text-navy-900">
                <p className="font-semibold">Approved — Account Activation Pending</p>
                <p className="mt-1">
                  Your request has been approved and an official activation invitation has been
                  sent to your registered email address. Open the link in your email to set your
                  password and activate your Staff Portal account.
                </p>
              </div>
            )}

            {statusData.approvalStatus === 'activated' && (
              <div className="mt-6 flex flex-col gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-semibold">Account Active</p>
                  <p className="mt-0.5">
                    Your MSRTC Staff Portal account is active. Sign in with your Employee ID or
                    email to access your authorized dashboard.
                  </p>
                </div>
                <Link
                  to="/staff/login"
                  className="inline-flex min-h-9 items-center justify-center rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap shrink-0"
                >
                  Go to Staff Sign In
                </Link>
              </div>
            )}

            {/* Metadata Details */}
            <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-slate-200 pt-5 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="text-slate-500">Designation</dt>
                <dd className="mt-1 font-semibold text-navy-900">{statusData.designation}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Department</dt>
                <dd className="mt-1 font-semibold text-navy-900">
                  {statusData.department ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Division / Depot</dt>
                <dd className="mt-1 font-semibold text-navy-900">
                  {statusData.divisionName ?? '—'}
                  {statusData.depotName ? ` · ${statusData.depotName}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Reporting Officer</dt>
                <dd className="mt-1 font-semibold text-navy-900">
                  {statusData.reportingOfficerTitle}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Submitted On</dt>
                <dd className="mt-1 font-mono tabular-nums text-slate-700">
                  {formatDateTime(statusData.submittedAt)}
                </dd>
              </div>
              {statusData.approvedAt && (
                <div>
                  <dt className="text-slate-500">Approved On</dt>
                  <dd className="mt-1 font-mono tabular-nums text-slate-700">
                    {formatDateTime(statusData.approvedAt)}
                  </dd>
                </div>
              )}
              {statusData.rejectedAt && (
                <div>
                  <dt className="text-slate-500">Rejected On</dt>
                  <dd className="mt-1 font-mono tabular-nums text-slate-700">
                    {formatDateTime(statusData.rejectedAt)}
                  </dd>
                </div>
              )}
              {statusData.activatedAt && (
                <div>
                  <dt className="text-slate-500">Activated On</dt>
                  <dd className="mt-1 font-mono tabular-nums text-slate-700">
                    {formatDateTime(statusData.activatedAt)}
                  </dd>
                </div>
              )}
            </dl>
          </section>
        )}
      </main>
    </div>
  );
}
