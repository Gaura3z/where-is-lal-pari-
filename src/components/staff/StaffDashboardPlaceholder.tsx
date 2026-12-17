import { ArrowLeft, FolderClock, ShieldCheck } from 'lucide-react';
import { StaffPortalDefinition } from '../../types/staff';
import { StaffProfile } from '../../types/auth';
import { SupabaseSetupNotice } from '../common/SupabaseSetupNotice';

interface StaffDashboardPlaceholderProps {
  portal: StaffPortalDefinition;
  profile: StaffProfile | null;
  activeSectionId: string;
  onResetToOverview: () => void;
}

export function StaffDashboardPlaceholder({
  portal,
  profile,
  activeSectionId,
  onResetToOverview,
}: StaffDashboardPlaceholderProps) {
  const activeSidebarItem =
    portal.sidebarItems.find((item) => item.id === activeSectionId) ??
    portal.sidebarItems[0];

  const isOverview = activeSidebarItem.id === 'overview';

  if (!isOverview) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm text-slate-600">{portal.department}</p>
            <h1 className="mt-1 text-2xl font-bold text-navy-900">
              {activeSidebarItem.label}
            </h1>
          </div>
          <button
            type="button"
            onClick={onResetToOverview}
            className="inline-flex min-h-11 items-center gap-2 self-start rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-navy-900 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 sm:self-auto"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Overview
          </button>
        </div>

        <section className="rounded-xl border border-slate-200 bg-white p-8 text-center sm:p-12">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-blue-50 text-navy-800">
            <FolderClock className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-navy-900">
            {activeSidebarItem.label} placeholder
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-slate-600">
            {activeSidebarItem.description} Full staff dashboard modules will be implemented after
            business tables are introduced in subsequent phases.
          </p>
          <p className="mt-4 text-xs font-medium text-slate-500">
            Target implementation · {activeSidebarItem.plannedPhase}
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Workspace Header */}
      <div className="border-b border-slate-200 pb-6">
        <p className="text-sm text-slate-600">
          {portal.department} <span aria-hidden="true">·</span> Authenticated Workspace Placeholder
        </p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">
          {portal.title} Dashboard
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-700 sm:text-base">
          {portal.summary}
        </p>
      </div>

      {/* Verified Session & Profile Retrieval Summary */}
      <section
        aria-label="Authenticated staff session summary"
        className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
      >
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-navy-800" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-navy-900">
              Verified Staff Session & Role Profile
            </h2>
            <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-xs text-slate-500">Staff Email</dt>
                <dd className="mt-0.5 truncate font-medium text-navy-900">
                  {profile?.email || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Employee Code</dt>
                <dd className="mt-0.5 truncate font-mono text-xs font-medium text-navy-900">
                  {profile?.employeeCode || 'Not set'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Assigned Role</dt>
                <dd className="mt-0.5 font-mono text-xs font-semibold text-navy-900">
                  {profile?.databaseRole || profile?.role || portal.role}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Organizational Scope</dt>
                <dd className="mt-0.5 truncate text-xs font-medium text-slate-700">
                  {profile?.depotName || profile?.divisionName || 'Corporation'}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* Supabase Connection Verification */}
      <SupabaseSetupNotice />

      {/* Reserved Modules Placeholder (Full Staff Dashboard Deferred to Later Phase) */}
      <section
        aria-labelledby="planned-modules-heading"
        className="rounded-xl border border-slate-200 bg-white"
      >
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 id="planned-modules-heading" className="text-base font-semibold text-navy-900">
            Reserved Modules for {portal.title}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Structural placeholders prepared for upcoming implementation phases. No business tables
            or mock records are loaded in Phase 2A.
          </p>
        </div>

        <div className="divide-y divide-slate-200">
          {portal.plannedModules.map((mod, index) => (
            <div
              key={mod.id}
              className="flex flex-col gap-2 px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
            >
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-navy-900">
                  <span className="mr-2 font-mono text-xs text-navy-700 tabular-nums">
                    0{index + 1}.
                  </span>
                  {mod.title}
                </h3>
                <p className="mt-1 text-sm text-slate-600">{mod.summary}</p>
              </div>
              <span className="shrink-0 whitespace-nowrap text-xs font-medium text-slate-500">
                {mod.phaseLabel}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
