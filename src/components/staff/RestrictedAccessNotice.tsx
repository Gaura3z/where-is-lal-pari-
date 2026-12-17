import { ShieldCheck } from 'lucide-react';
import {
  formatApprovedModulesSummary,
  hasRestrictedModuleAccess,
} from '../../config/staffModulePermissions';

interface RestrictedAccessNoticeProps {
  roleCode: string | null | undefined;
  approvedModules: string[] | null | undefined;
}

export function RestrictedAccessNotice({
  roleCode,
  approvedModules,
}: RestrictedAccessNoticeProps) {
  if (!hasRestrictedModuleAccess(roleCode, approvedModules)) {
    return null;
  }

  return (
    <div
      role="note"
      className="flex items-center gap-2.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-navy-900"
    >
      <ShieldCheck className="h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
      <span>
        <strong>Approved Access Scope:</strong>{' '}
        {formatApprovedModulesSummary(roleCode, approvedModules)}. Only the work options granted
        by your approving officer are displayed in this workspace.
      </span>
    </div>
  );
}
