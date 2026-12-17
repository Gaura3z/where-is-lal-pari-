import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Loader2,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { BrandMark } from '../../components/common/BrandMark';
import { APP_CONFIG } from '../../config/appConfig';
import {
  fetchSelfRegistrationCatalog,
  isSupabaseConfigured,
  previewRegistrationHierarchy,
  submitStaffSelfRegistration,
  validateSelfRegistrationInput,
} from '../../services';
import {
  HierarchyPreviewResult,
  SelfRegistrationCatalog,
  StaffSelfRegistrationResult,
} from '../../types/onboarding';
import { formatDateTime } from '../../components/corporation/corporationUi';

export function StaffRegisterPage() {
  const [catalog, setCatalog] = useState<SelfRegistrationCatalog | null>(null);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogRetryNonce, setCatalogRetryNonce] = useState(0);

  // 9 Required Registration Fields (Reporting Officer is strictly derived, never chosen freely)
  const [fullName, setFullName] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [email, setEmail] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [roleCode, setRoleCode] = useState('');
  const [divisionId, setDivisionId] = useState('');
  const [depotId, setDepotId] = useState('');
  const [department, setDepartment] = useState('');

  // Derived Read-Only Reporting Officer & Routing Preview
  const [hierarchyPreview, setHierarchyPreview] = useState<HierarchyPreviewResult | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);

  // Submission & Confirmation State
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<StaffSelfRegistrationResult | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setIsLoadingCatalog(false);
      setCatalogError(
        'Supabase client credentials are not configured yet. Configure VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to enable staff registration.'
      );
      return;
    }

    let cancelled = false;
    setIsLoadingCatalog(true);
    setCatalogError(null);

    fetchSelfRegistrationCatalog()
      .then((data) => {
        if (!cancelled) {
          setCatalog(data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setCatalogError(
            err instanceof Error
              ? err.message
              : 'Unable to load MSRTC divisions, depots, and designations.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingCatalog(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [catalogRetryNonce]);

  const selectedRole = useMemo(
    () => catalog?.roles.find((r) => r.code === roleCode) ?? null,
    [catalog, roleCode]
  );

  const requiresDepot =
    selectedRole?.scope_level === 'depot' || selectedRole?.scope_level === 'crew';

  const filteredDepots = useMemo(() => {
    if (!catalog || !divisionId) return [];
    return catalog.depots.filter((d) => d.division_id === divisionId);
  }, [catalog, divisionId]);

  // Automatically clear depot if role switches to division scope or division changes
  useEffect(() => {
    if (!requiresDepot) {
      setDepotId('');
    } else if (depotId && !filteredDepots.some((d) => d.id === depotId)) {
      setDepotId('');
    }
  }, [requiresDepot, filteredDepots, depotId]);

  // Automatically derive read-only Reporting Officer & approval authority from backend hierarchy
  useEffect(() => {
    if (!roleCode || !divisionId || (requiresDepot && !depotId)) {
      setHierarchyPreview(null);
      return;
    }

    let cancelled = false;
    setIsPreviewLoading(true);

    previewRegistrationHierarchy(roleCode, divisionId, requiresDepot ? depotId : null)
      .then((res) => {
        if (!cancelled) {
          setHierarchyPreview(res);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHierarchyPreview(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsPreviewLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [roleCode, divisionId, depotId, requiresDepot]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const payload = {
      fullName,
      employeeCode,
      email,
      mobileNumber,
      roleCode,
      designationTitle: selectedRole?.name ?? '',
      divisionId,
      depotId: requiresDepot ? depotId : null,
      department,
    };

    const validationMessage = validateSelfRegistrationInput(
      payload,
      selectedRole?.scope_level ?? null
    );
    if (validationMessage) {
      setFormError(validationMessage);
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await submitStaffSelfRegistration(payload);
      setSubmittedResult(result);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Unable to submit your staff registration request.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Restrained MSRTC Crimson Civic Rule */}
      <div className="h-1 w-full bg-red-700" aria-hidden="true" />

      {/* Government-Style MSRTC Staff Header */}
      <header className="border-b border-navy-800 bg-navy-900 text-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
          <BrandMark variant="light" />
          <nav aria-label="Staff registration navigation" className="flex items-center gap-5 text-sm">
            <Link
              to="/staff/registration-status"
              className="font-medium text-blue-100 hover:text-white hover:underline whitespace-nowrap shrink-0"
            >
              Check Status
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

      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
        <div className="mb-8 flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-red-700">{APP_CONFIG.organization}</p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">
              MSRTC Employee Staff Portal Registration
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
              Submit your official employee details to request Staff Portal access. Every
              registration is automatically routed to your authorized superior officer for
              approval before account activation.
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

        {/* ================================================================== */}
        {/* PENDING APPROVAL CONFIRMATION SCREEN (POST-SUBMISSION)             */}
        {/* ================================================================== */}
        {submittedResult ? (
          <section
            aria-labelledby="registration-submitted-heading"
            className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8"
          >
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-navy-900">
                <Clock className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-amber-800">
                  Status: {submittedResult.statusLabel}
                </p>
                <h2
                  id="registration-submitted-heading"
                  className="mt-1 text-xl font-bold text-navy-900"
                >
                  Registration Request Submitted for Approval
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  {submittedResult.message}
                </p>
              </div>
            </div>

            {submittedResult.escalatedToCorporationAdmin && (
              <div
                role="status"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Corporation Administration Notified</p>
                  <p className="mt-0.5 text-xs leading-relaxed">
                    No active local approving officer was found for your office right now. Your
                    request remains safely in <strong>Pending Approval</strong> and Corporation
                    Administration has been notified to route it to an authorized officer.
                  </p>
                </div>
              </div>
            )}

            <dl className="mt-6 grid grid-cols-1 gap-4 border-y border-slate-200 py-5 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="text-xs font-medium text-slate-500">MSRTC Employee ID</dt>
                <dd className="mt-1 font-mono font-bold text-navy-900">
                  {submittedResult.employeeCode}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Designation / Role</dt>
                <dd className="mt-1 font-semibold text-navy-900">{submittedResult.roleName}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Department</dt>
                <dd className="mt-1 font-semibold text-navy-900">{submittedResult.department}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Division / Depot</dt>
                <dd className="mt-1 font-semibold text-navy-900">
                  {submittedResult.divisionName}
                  {submittedResult.depotName ? ` · ${submittedResult.depotName}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Reporting Officer (Hierarchy)</dt>
                <dd className="mt-1 font-semibold text-navy-900">
                  {submittedResult.reportingOfficerTitle}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Submitted On</dt>
                <dd className="mt-1 font-mono text-xs tabular-nums text-slate-700">
                  {formatDateTime(submittedResult.submittedAt)}
                </dd>
              </div>
            </dl>

            <div className="mt-6 space-y-2 text-xs leading-relaxed text-slate-600">
              <p className="font-semibold text-navy-900">What happens next?</p>
              <ol className="space-y-1.5 pl-4 list-decimal">
                <li>
                  Your designated approving authority ({submittedResult.routedApproverRole}) reviews
                  your Employee ID and office assignment.
                </li>
                <li>
                  Once approved, an official activation link will be sent to your registered email
                  address (status changes to <strong>Account Activation Pending</strong>).
                </li>
                <li>
                  Set your own password through the activation link to activate your Staff Portal
                  account (status changes to <strong>Active</strong>). Portal access remains blocked
                  until activation is complete.
                </li>
              </ol>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-5">
              <Link
                to={`/staff/registration-status?employeeCode=${encodeURIComponent(
                  submittedResult.employeeCode
                )}&email=${encodeURIComponent(email.trim().toLowerCase())}`}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800 whitespace-nowrap"
              >
                <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                Track Registration Status
              </Link>
              <Link
                to="/staff/login"
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-navy-900 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                Return to Staff Sign In
              </Link>
            </div>
          </section>
        ) : (
          /* ================================================================ */
          /* PUBLIC STAFF SELF-REGISTRATION FORM                              */
          /* ================================================================ */
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
            <section
              aria-labelledby="self-register-form-heading"
              className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 lg:col-span-8"
            >
              <div className="flex items-center gap-2.5 border-b border-slate-200 pb-4">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-blue-50 text-navy-900">
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2
                    id="self-register-form-heading"
                    className="text-lg font-bold text-navy-900"
                  >
                    Employee Registration Form
                  </h2>
                  <p className="text-xs text-slate-500">
                    All fields marked with * are mandatory for verification
                  </p>
                </div>
              </div>

              {isLoadingCatalog ? (
                <div className="mt-6 flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                  <Loader2 className="h-5 w-5 animate-spin text-navy-800" aria-hidden="true" />
                  <span>Loading official MSRTC divisions, depots, and designations…</span>
                </div>
              ) : catalogError ? (
                <div
                  role="alert"
                  className="mt-6 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
                >
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">Registration Directory Unavailable</p>
                    <p className="mt-1 text-xs leading-relaxed">{catalogError}</p>
                    <button
                      type="button"
                      onClick={() => setCatalogRetryNonce((n) => n + 1)}
                      className="mt-3 inline-flex min-h-9 items-center rounded-md border border-red-300 bg-white px-3 text-xs font-semibold text-red-800 hover:bg-red-100"
                    >
                      Retry Loading Directory
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={(e) => void handleSubmit(e)} noValidate className="mt-6 space-y-5">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {/* 1. Full Name */}
                    <div>
                      <label
                        htmlFor="reg-full-name"
                        className="block text-xs font-semibold text-navy-900"
                      >
                        1. Full Name *
                      </label>
                      <input
                        id="reg-full-name"
                        type="text"
                        required
                        autoComplete="name"
                        disabled={isSubmitting}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Rajesh Shankar Deshmukh"
                        className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-navy-900 placeholder:text-slate-400 focus:border-navy-800 focus:outline-none disabled:bg-slate-100"
                      />
                    </div>

                    {/* 2. MSRTC Employee ID */}
                    <div>
                      <label
                        htmlFor="reg-employee-code"
                        className="block text-xs font-semibold text-navy-900"
                      >
                        2. MSRTC Employee ID *
                      </label>
                      <input
                        id="reg-employee-code"
                        type="text"
                        required
                        disabled={isSubmitting}
                        value={employeeCode}
                        onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
                        placeholder="e.g. EMP-VJP-0412"
                        className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm uppercase text-navy-900 placeholder:text-slate-400 focus:border-navy-800 focus:outline-none disabled:bg-slate-100"
                      />
                    </div>

                    {/* 3. Email Address */}
                    <div>
                      <label
                        htmlFor="reg-email"
                        className="block text-xs font-semibold text-navy-900"
                      >
                        3. Email Address *
                      </label>
                      <input
                        id="reg-email"
                        type="email"
                        required
                        autoComplete="email"
                        disabled={isSubmitting}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="employee@msrtc.gov.in"
                        className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-navy-900 placeholder:text-slate-400 focus:border-navy-800 focus:outline-none disabled:bg-slate-100"
                      />
                    </div>

                    {/* 4. Mobile Number */}
                    <div>
                      <label
                        htmlFor="reg-mobile"
                        className="block text-xs font-semibold text-navy-900"
                      >
                        4. Mobile Number *
                      </label>
                      <input
                        id="reg-mobile"
                        type="tel"
                        required
                        autoComplete="tel"
                        disabled={isSubmitting}
                        value={mobileNumber}
                        onChange={(e) => setMobileNumber(e.target.value)}
                        placeholder="+91 98XXXXXXXX"
                        className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 font-mono text-sm text-navy-900 placeholder:text-slate-400 focus:border-navy-800 focus:outline-none disabled:bg-slate-100"
                      />
                    </div>

                    {/* 5. Designation (Non-Administrator Roles Only) */}
                    <div>
                      <label
                        htmlFor="reg-designation"
                        className="block text-xs font-semibold text-navy-900"
                      >
                        5. Designation (Staff Role) *
                      </label>
                      <select
                        id="reg-designation"
                        required
                        disabled={isSubmitting}
                        value={roleCode}
                        onChange={(e) => setRoleCode(e.target.value)}
                        className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none disabled:bg-slate-100"
                      >
                        <option value="">Select your MSRTC designation…</option>
                        {(catalog?.roles ?? []).map((role) => (
                          <option key={role.id} value={role.code}>
                            {role.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* 8. Department */}
                    <div>
                      <label
                        htmlFor="reg-department"
                        className="block text-xs font-semibold text-navy-900"
                      >
                        6. Department *
                      </label>
                      <select
                        id="reg-department"
                        required
                        disabled={isSubmitting}
                        value={department}
                        onChange={(e) => setDepartment(e.target.value)}
                        className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none disabled:bg-slate-100"
                      >
                        <option value="">Select department…</option>
                        {(catalog?.departments ?? []).map((dept) => (
                          <option key={dept} value={dept}>
                            {dept}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* 6. Division */}
                    <div>
                      <label
                        htmlFor="reg-division"
                        className="block text-xs font-semibold text-navy-900"
                      >
                        7. Division *
                      </label>
                      <select
                        id="reg-division"
                        required
                        disabled={isSubmitting}
                        value={divisionId}
                        onChange={(e) => setDivisionId(e.target.value)}
                        className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none disabled:bg-slate-100"
                      >
                        <option value="">Select MSRTC Division…</option>
                        {(catalog?.divisions ?? []).map((div) => (
                          <option key={div.id} value={div.id}>
                            {div.name} ({div.code})
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* 7. Depot */}
                    <div>
                      <label
                        htmlFor="reg-depot"
                        className="block text-xs font-semibold text-navy-900"
                      >
                        8. Depot {requiresDepot ? '*' : '(Not applicable for Division role)'}
                      </label>
                      <select
                        id="reg-depot"
                        required={requiresDepot}
                        disabled={isSubmitting || !requiresDepot || !divisionId}
                        value={depotId}
                        onChange={(e) => setDepotId(e.target.value)}
                        className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                      >
                        <option value="">
                          {!requiresDepot
                            ? 'Division-level office (no depot required)'
                            : !divisionId
                              ? 'Select a Division first…'
                              : filteredDepots.length === 0
                                ? 'No active depots available in this division'
                                : 'Select MSRTC Depot…'}
                        </option>
                        {filteredDepots.map((dep) => (
                          <option key={dep.id} value={dep.id}>
                            {dep.name} ({dep.code}) — {dep.city}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* 9. Reporting Officer (Read-Only Derived from Organizational Hierarchy) */}
                  <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <label className="block text-xs font-semibold text-navy-900">
                        9. Reporting Officer &amp; Approval Authority (Assigned Automatically)
                      </label>
                      <span className="text-[11px] font-medium text-navy-800 whitespace-nowrap">
                        Read-only
                      </span>
                    </div>
                    <div className="mt-2 min-h-10 rounded-md border border-blue-200 bg-white px-3.5 py-2.5 text-sm font-medium text-navy-900">
                      {isPreviewLoading ? (
                        <span className="inline-flex items-center gap-2 text-slate-600">
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          Resolving configured MSRTC hierarchy…
                        </span>
                      ) : hierarchyPreview ? (
                        <div>
                          <p>{hierarchyPreview.reportingOfficerTitle}</p>
                          <p className="mt-0.5 text-xs font-normal text-slate-600">
                            Approval Authority: <strong>{hierarchyPreview.expectedApproverRoleName}</strong>
                            {!hierarchyPreview.hasActiveApprover &&
                              ' · No active officer assigned yet — request will remain Pending Approval and notify Corporation Administration.'}
                          </p>
                        </div>
                      ) : (
                        <span className="text-slate-500 font-normal">
                          Select Designation, Division{requiresDepot ? ', and Depot' : ''} to view
                          your configured Reporting Officer.
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-600">
                      Applicants cannot choose their own approver or permissions. Routing is
                      enforced strictly on the server from MSRTC&apos;s organizational hierarchy.
                    </p>
                  </div>

                  {formError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <div className="flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-slate-500">
                      Your account will start in <strong>Pending Approval</strong> status.
                    </p>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-navy-900 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:cursor-not-allowed disabled:bg-slate-400 whitespace-nowrap"
                    >
                      {isSubmitting && (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      )}
                      {isSubmitting ? 'Submitting Request…' : 'Submit Registration Request'}
                    </button>
                  </div>
                </form>
              )}
            </section>

            {/* Right Column: Registration Rules & Approval Workflow */}
            <aside className="space-y-5 lg:col-span-4">
              <section className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck
                    className="mt-0.5 h-5 w-5 shrink-0 text-navy-900"
                    aria-hidden="true"
                  />
                  <div>
                    <h2 className="text-sm font-bold text-navy-900">
                      Mandatory Hierarchical Approval
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Submitting a registration request does not activate Staff Portal access.
                      Access is granted only after your superior verifies and approves your request.
                    </p>
                  </div>
                </div>

                <ol className="mt-4 space-y-2.5 border-t border-slate-200 pt-4 text-xs text-slate-700">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy-800" aria-hidden="true" />
                    <span>
                      <strong>Division Staff</strong> → Routed to Authorized Division Head
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy-800" aria-hidden="true" />
                    <span>
                      <strong>Depot Staff</strong> → Routed to Authorized Depot Head
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy-800" aria-hidden="true" />
                    <span>
                      <strong>Traffic Staff</strong> → Routed to Authorized Traffic Head
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy-800" aria-hidden="true" />
                    <span>
                      <strong>Driver &amp; Conductor</strong> → Routed to Authorized Depot / Operations Head
                    </span>
                  </li>
                </ol>

                <p className="mt-4 border-t border-slate-200 pt-3 text-[11px] leading-relaxed text-slate-600">
                  <strong>Corporation Administrator accounts</strong> are never available through
                  public registration and can only be provisioned via restricted headquarters setup.
                </p>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-6">
                <h3 className="text-sm font-bold text-navy-900">Already Submitted a Request?</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Check whether your request is Pending Approval, Approved, Rejected, Account
                  Activation Pending, or Active using your Employee ID and registered email.
                </p>
                <Link
                  to="/staff/registration-status"
                  className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-navy-900 px-4 py-2 text-xs font-semibold text-navy-900 transition-colors hover:bg-blue-50 whitespace-nowrap"
                >
                  <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                  Check Registration Status
                </Link>
              </section>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
