import { StaffLayout } from '../../layouts/StaffLayout';
import { STAFF_ROLE_WORKSPACES } from '../../config/appConfig';
import { DatabaseStaffRole } from '../../types/staff';

interface StaffRoleWorkspacePageProps {
  role: DatabaseStaffRole;
}

export function StaffRoleWorkspacePage({ role }: StaffRoleWorkspacePageProps) {
  return <StaffLayout portal={STAFF_ROLE_WORKSPACES[role]} />;
}
