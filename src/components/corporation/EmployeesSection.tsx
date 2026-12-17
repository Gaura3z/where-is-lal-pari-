import { StaffProfile } from '../../types/auth';
import {
  StaffOnboardingWorkspace,
  type OnboardingInitialTab,
} from '../staff/StaffOnboardingWorkspace';

interface EmployeesSectionProps {
  profile: StaffProfile;
  initialTab?: OnboardingInitialTab;
  onDataChanged: (notice: string) => Promise<void>;
}

/**
 * Corporation Employee Management, Hierarchical Onboarding Requests,
 * Mandatory Account Approvals, and Configurable Role Hierarchy Policies.
 */
export function EmployeesSection({
  profile,
  initialTab = 'employees',
  onDataChanged,
}: EmployeesSectionProps) {
  return (
    <StaffOnboardingWorkspace
      profile={profile}
      initialTab={initialTab}
      onExternalRefresh={async () => {
        await onDataChanged('Employee governance records synchronized.');
      }}
    />
  );
}
