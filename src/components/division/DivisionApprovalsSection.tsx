import { ShieldCheck } from 'lucide-react';
import { StaffProfile } from '../../types/auth';
import { DivisionSnapshot } from '../../types/division';
import { StaffOnboardingWorkspace } from '../staff/StaffOnboardingWorkspace';

interface DivisionApprovalsSectionProps {
  profile: StaffProfile;
  snapshot: DivisionSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
}

/**
 * Integrates the existing hierarchical Staff Onboarding & Self-Registration
 * Approval Workspace directly into the Division Office Dashboard.
 *
 * Security guarantees preserved without duplication:
 * - Uses existing `role_approval_permissions` & `role_creation_permissions` tables
 * - Uses existing secure Edge Functions / server routes (`staff-approve-and-provision`,
 *   `staff-account-lifecycle`) and `reject_employee_account_request` RPC
 * - Blocks unauthorized approval, cross-division visibility, and self-approval
 */
export function DivisionApprovalsSection({
  profile,
  snapshot,
  onDataChanged,
}: DivisionApprovalsSectionProps) {
  const { registrationSummary, metrics, division } = snapshot;

  return (
    <div className="space-y-5">
      {/* Division Approval Pipeline Summary Strip */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-navy-800" aria-hidden="true" />
            <div>
              <p className="text-sm font-bold text-navy-900">
                {division?.name ?? 'Division'} — Staff Registration &amp; Approval Governance
              </p>
              <p className="text-xs text-slate-600">
                Connected directly to MSRTC self-registration routing, server-verified approval provisioning, mandatory rejection reasons, and approval history. Self-approval is disabled at database and backend levels.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums shrink-0">
            <span className="text-slate-600">
              Assigned to You:{' '}
              <strong className="text-red-700">{metrics.pendingAssignedToOfficer}</strong>
            </span>
            <span className="text-slate-600">
              Pending:{' '}
              <strong className="text-navy-900">{registrationSummary.pendingApproval}</strong>
            </span>
            <span className="text-slate-600">
              Activated:{' '}
              <strong className="text-emerald-700">{registrationSummary.activated}</strong>
            </span>
            <span className="text-slate-600">
              Rejected:{' '}
              <strong className="text-slate-900">{registrationSummary.rejected}</strong>
            </span>
          </div>
        </div>
      </div>

      <StaffOnboardingWorkspace
        profile={profile}
        initialTab="approvals"
        onExternalRefresh={() =>
          onDataChanged('Synchronized division employee accounts and registration approvals.')
        }
      />
    </div>
  );
}
