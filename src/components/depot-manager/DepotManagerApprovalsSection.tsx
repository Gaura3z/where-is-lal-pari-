import { ShieldCheck } from 'lucide-react';
import { StaffProfile } from '../../types/auth';
import { DepotManagerSnapshot } from '../../types/depotManager';
import { StaffOnboardingWorkspace } from '../staff/StaffOnboardingWorkspace';

interface DepotManagerApprovalsSectionProps {
  profile: StaffProfile;
  snapshot: DepotManagerSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
}

/**
 * Integrates the existing hierarchical Staff Self-Registration & Approval
 * Workspace directly into the Depot Manager Dashboard.
 *
 * Security guarantees preserved:
 * - Uses existing `role_approval_permissions` & `role_creation_permissions` tables
 * - Uses existing secure backend functions (`staff-approve-and-provision`,
 *   `staff-account-lifecycle`) and `reject_employee_account_request` RPC
 * - Requires a mandatory rejection reason and displays full approval history
 * - Never bypasses approval hierarchy or permits self-approval
 */
export function DepotManagerApprovalsSection({
  profile,
  snapshot,
  onDataChanged,
}: DepotManagerApprovalsSectionProps) {
  const { registrationSummary, metrics, depot } = snapshot;

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-navy-800" aria-hidden="true" />
            <div>
              <p className="text-sm font-bold text-navy-900">
                {depot?.name ?? 'Depot'} — Employee Registration Approvals
              </p>
              <p className="text-xs text-slate-600">
                Review employee registration requests assigned to the Depot Manager, approve or
                reject with a mandatory reason, and inspect previous approval history through
                MSRTC&apos;s verified approval hierarchy.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums shrink-0">
            <span className="text-slate-600">
              Assigned to You:{' '}
              <strong className="text-red-700">{metrics.pendingAssignedToManager}</strong>
            </span>
            <span className="text-slate-600">
              Pending in Depot:{' '}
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
          onDataChanged('Synchronized depot registration approvals and employee records.')
        }
      />
    </div>
  );
}
