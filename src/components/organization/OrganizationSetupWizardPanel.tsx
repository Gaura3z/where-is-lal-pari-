import { FormEvent, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Circle,
  Loader2,
  Save,
  ShieldCheck,
} from 'lucide-react';
import {
  OrganizationDetailsInput,
  OrganizationWorkspaceSnapshot,
} from '../../types/organization';
import {
  completeOrganizationSetup,
  saveOrganizationSetupProgress,
} from '../../services/organizationService';
import { formatDateTime } from '../corporation/corporationUi';

export type OrgWorkspaceTab =
  | 'overview'
  | 'divisions'
  | 'depots'
  | 'departments'
  | 'designations'
  | 'positions'
  | 'approvals'
  | 'import';

interface OrganizationSetupWizardPanelProps {
  snapshot: OrganizationWorkspaceSnapshot;
  onSelectTab: (tab: OrgWorkspaceTab) => void;
  onMutated: (notice: string) => Promise<void>;
}

interface WizardStepMeta {
  step: number;
  title: string;
  summary: string;
  targetTab: OrgWorkspaceTab;
  completed: boolean;
}

export function OrganizationSetupWizardPanel({
  snapshot,
  onSelectTab,
  onMutated,
}: OrganizationSetupWizardPanelProps) {
  const { organizationSettings, readiness, callerScope, schemaReady } = snapshot;
  const canEditCorp = callerScope.canManageCorporation && schemaReady;

  const [form, setForm] = useState<OrganizationDetailsInput>({
    organization_name:
      organizationSettings?.organization_name ??
      'Maharashtra State Road Transport Corporation',
    organization_short_name:
      organizationSettings?.organization_short_name ?? 'MSRTC',
    organization_description:
      organizationSettings?.organization_description ??
      'State public road transport authority operating Lal Pari and intercity bus services across Maharashtra.',
    official_email: organizationSettings?.official_email ?? '',
    official_phone: organizationSettings?.official_phone ?? '',
    official_website: organizationSettings?.official_website ?? '',
    headquarters_address: organizationSettings?.headquarters_address ?? '',
    setup_current_step: organizationSettings?.setup_current_step ?? 1,
  });

  const [isSaving, setIsSaving] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (organizationSettings) {
      setForm({
        organization_name: organizationSettings.organization_name,
        organization_short_name: organizationSettings.organization_short_name ?? '',
        organization_description: organizationSettings.organization_description ?? '',
        official_email: organizationSettings.official_email ?? '',
        official_phone: organizationSettings.official_phone ?? '',
        official_website: organizationSettings.official_website ?? '',
        headquarters_address: organizationSettings.headquarters_address ?? '',
        setup_current_step: organizationSettings.setup_current_step,
      });
    }
  }, [organizationSettings]);

  const activeDivisionsCount = snapshot.divisions.filter((d) => d.status === 'active').length;
  const activeDepotsCount = snapshot.depots.filter((d) => d.status === 'active').length;
  const activeDeptsCount = snapshot.departments.filter((d) => d.status === 'active').length;
  const activeDesignationsCount = snapshot.designations.filter((d) => d.status === 'active').length;
  const activePositionsCount = snapshot.positions.filter((p) => p.status === 'active').length;
  const activeAssignmentsCount = snapshot.officerAssignments.filter(
    (a) => a.assignment_status === 'active'
  ).length;
  const activeRulesCount = snapshot.approvalRules.filter((r) => r.status === 'active').length;

  const wizardSteps: WizardStepMeta[] = [
    {
      step: 1,
      title: 'Organization Details',
      summary: readiness.hasOrganizationDetails
        ? organizationSettings?.organization_name || 'Saved'
        : 'Save official MSRTC organization profile',
      targetTab: 'overview',
      completed: readiness.hasOrganizationDetails,
    },
    {
      step: 2,
      title: 'Divisions',
      summary: `${activeDivisionsCount} active division(s)`,
      targetTab: 'divisions',
      completed: readiness.hasActiveDivision,
    },
    {
      step: 3,
      title: 'Depots',
      summary: `${activeDepotsCount} active depot(s)`,
      targetTab: 'depots',
      completed: readiness.hasActiveDepot,
    },
    {
      step: 4,
      title: 'Departments',
      summary: `${activeDeptsCount} active department(s)`,
      targetTab: 'departments',
      completed: readiness.hasActiveDepartment,
    },
    {
      step: 5,
      title: 'Designations',
      summary: `${activeDesignationsCount} active designation(s)`,
      targetTab: 'designations',
      completed: readiness.hasActiveDesignation,
    },
    {
      step: 6,
      title: 'Positions',
      summary: `${activePositionsCount} active position(s)`,
      targetTab: 'positions',
      completed: activePositionsCount > 0,
    },
    {
      step: 7,
      title: 'Officer Assignments',
      summary: `${activeAssignmentsCount} active officer(s) assigned`,
      targetTab: 'positions',
      completed: activeAssignmentsCount > 0,
    },
    {
      step: 8,
      title: 'Approval Hierarchy',
      summary:
        activeRulesCount > 0
          ? `${activeRulesCount} custom rule(s) active`
          : readiness.hasActiveApprovalRule
            ? 'Baseline role hierarchy active'
            : 'Configure approval routing rules',
      targetTab: 'approvals',
      completed: readiness.hasActiveApprovalRule,
    },
  ];

  const completedMandatoryCount = [
    readiness.hasOrganizationDetails,
    readiness.hasActiveDivision,
    readiness.hasActiveDepot,
    readiness.hasActiveDepartment,
    readiness.hasActiveDesignation,
    readiness.hasActiveApprovalRule,
  ].filter(Boolean).length;

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!canEditCorp) return;
    setFormError(null);
    setIsSaving(true);
    try {
      await saveOrganizationSetupProgress({
        ...form,
        setup_current_step: Math.max(form.setup_current_step ?? 1, completedMandatoryCount + 1 > 8 ? 8 : completedMandatoryCount + 1),
      });
      await onMutated('Organization profile and setup progress saved.');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to save organization details.'
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleCompleteSetup() {
    if (!canEditCorp) return;
    setFormError(null);
    setIsCompleting(true);
    try {
      const result = await completeOrganizationSetup();
      await onMutated(result.message);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to complete organization setup.'
      );
    } finally {
      setIsCompleting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Live Structure Summary Strip */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'Active Divisions', count: activeDivisionsCount, tab: 'divisions' as OrgWorkspaceTab },
          { label: 'Active Depots', count: activeDepotsCount, tab: 'depots' as OrgWorkspaceTab },
          { label: 'Departments', count: activeDeptsCount, tab: 'departments' as OrgWorkspaceTab },
          { label: 'Designations', count: activeDesignationsCount, tab: 'designations' as OrgWorkspaceTab },
          { label: 'Org Positions', count: activePositionsCount, tab: 'positions' as OrgWorkspaceTab },
          { label: 'Approval Rules', count: activeRulesCount, tab: 'approvals' as OrgWorkspaceTab },
        ].map((metric) => (
          <button
            key={metric.label}
            type="button"
            onClick={() => onSelectTab(metric.tab)}
            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-navy-700"
          >
            <span className="text-xs font-medium text-slate-600">{metric.label}</span>
            <span className="mt-2 font-mono text-2xl font-bold text-navy-900 tabular-nums">
              {metric.count}
            </span>
          </button>
        ))}
      </div>

      {/* 8-Step Guided Setup Readiness Checklist */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-base font-bold text-navy-900">
              Organizational Setup Checklist
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              {organizationSettings?.setup_completed
                ? `Verified and completed on ${formatDateTime(organizationSettings.setup_completed_at)}. You can continue updating organizational records at any time.`
                : `${completedMandatoryCount} of 6 mandatory foundation requirements satisfied. Complete all required items before finalizing setup.`}
            </p>
          </div>
          {callerScope.canManageCorporation && (
            <button
              type="button"
              disabled={!canEditCorp || !readiness.canComplete || isCompleting || Boolean(organizationSettings?.setup_completed)}
              onClick={() => void handleCompleteSetup()}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isCompleting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              )}
              {organizationSettings?.setup_completed
                ? 'Setup Verified & Complete'
                : 'Verify & Complete Setup'}
            </button>
          )}
        </div>

        {!readiness.canComplete && readiness.missingItems.length > 0 && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <p className="font-semibold">Required before setup can be marked complete:</p>
              <p className="mt-0.5 text-amber-900">{readiness.missingItems.join(' · ')}</p>
            </div>
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {wizardSteps.map((item) => (
            <button
              key={item.step}
              type="button"
              onClick={() => onSelectTab(item.targetTab)}
              className="group flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 text-left transition-colors hover:border-navy-700 hover:bg-white"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
                  0{item.step}.
                </span>
                {item.completed ? (
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-emerald-700"
                    aria-label="Completed"
                  />
                ) : (
                  <Circle
                    className="h-4 w-4 shrink-0 text-slate-300"
                    aria-label="Pending"
                  />
                )}
              </div>
              <div className="mt-2">
                <p className="text-sm font-semibold text-navy-900">{item.title}</p>
                <p className="mt-0.5 text-xs text-slate-600 line-clamp-2">{item.summary}</p>
              </div>
              <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-navy-800 group-hover:text-red-700">
                Open
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Organization Profile Details Form */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h3 className="font-display text-base font-bold text-navy-900">
              Corporation Identity & Headquarters Profile
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              {callerScope.canManageCorporation
                ? 'Official organization details persisted to Supabase and referenced across staff onboarding and audit trails.'
                : 'Read-only organization profile configured by MSRTC Corporation Headquarters.'}
            </p>
          </div>
          <Building2 className="h-5 w-5 shrink-0 text-navy-800" aria-hidden="true" />
        </div>

        {formError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
            <span>{formError}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSaveProfile(e)} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700">
                Official Organization Name
              </label>
              <input
                type="text"
                required
                disabled={!canEditCorp}
                value={form.organization_name}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, organization_name: e.target.value }))
                }
                placeholder="Maharashtra State Road Transport Corporation"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-navy-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Short Code / Abbreviation
              </label>
              <input
                type="text"
                disabled={!canEditCorp}
                value={form.organization_short_name}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, organization_short_name: e.target.value }))
                }
                placeholder="MSRTC"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-navy-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Official Email
              </label>
              <input
                type="email"
                disabled={!canEditCorp}
                value={form.official_email}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, official_email: e.target.value }))
                }
                placeholder="hq@msrtc.maharashtra.gov.in"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-navy-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Official Helpline / Phone
              </label>
              <input
                type="text"
                disabled={!canEditCorp}
                value={form.official_phone}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, official_phone: e.target.value }))
                }
                placeholder="1800-22-1250"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-navy-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Official Website
              </label>
              <input
                type="url"
                disabled={!canEditCorp}
                value={form.official_website}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, official_website: e.target.value }))
                }
                placeholder="https://msrtc.maharashtra.gov.in"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-navy-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Headquarters Address
              </label>
              <input
                type="text"
                disabled={!canEditCorp}
                value={form.headquarters_address}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, headquarters_address: e.target.value }))
                }
                placeholder="Maharashtra Vahatuk Bhavan, Dr. Anandrao Nair Marg, Mumbai"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-navy-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Organization Description
              </label>
              <input
                type="text"
                disabled={!canEditCorp}
                value={form.organization_description}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, organization_description: e.target.value }))
                }
                placeholder="Brief mandate or operational description"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-navy-700 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
              />
            </div>
          </div>

          {callerScope.canManageCorporation && (
            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
              <button
                type="submit"
                disabled={!canEditCorp || isSaving}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="h-4 w-4" aria-hidden="true" />
                )}
                Save Organization Details
              </button>
            </div>
          )}
        </form>
      </section>
    </div>
  );
}
