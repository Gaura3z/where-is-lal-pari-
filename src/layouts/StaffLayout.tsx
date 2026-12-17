import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, LogOut, Menu } from 'lucide-react';
import { StaffSidebar } from '../components/staff/StaffSidebar';
import { StaffDashboardPlaceholder } from '../components/staff/StaffDashboardPlaceholder';
import { StaffOnboardingWorkspace } from '../components/staff/StaffOnboardingWorkspace';
import { OrganizationManagementWorkspace } from '../components/organization/OrganizationManagementWorkspace';
import { StaffNotificationBell } from '../components/notifications/StaffNotificationBell';
import { DriverGpsTrackerPanel } from '../components/staff/DriverGpsTrackerPanel';
import { RestrictedAccessNotice } from '../components/staff/RestrictedAccessNotice';
import { resolveEffectiveApprovedModules } from '../config/staffModulePermissions';
import { DatabaseStaffRole, StaffPortalDefinition } from '../types/staff';
import { useStaffAuth } from '../context/StaffAuthContext';

interface StaffLayoutProps {
  portal: StaffPortalDefinition;
}

export function StaffLayout({ portal }: StaffLayoutProps) {
  const navigate = useNavigate();
  const { profile, isSubmitting, signOut } = useStaffAuth();
  const [activeSectionId, setActiveSectionId] = useState<string>('overview');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);

  const allowedSections = useMemo(() => {
    if (!profile?.approvedModules) return null;
    return resolveEffectiveApprovedModules(portal.databaseRole, profile.approvedModules);
  }, [portal.databaseRole, profile?.approvedModules]);

  const visibleSidebarItems = useMemo(() => {
    if (!allowedSections) return portal.sidebarItems;
    const set = new Set(allowedSections);
    const filtered = portal.sidebarItems.filter((item) => set.has(item.id));
    return filtered.length > 0 ? filtered : portal.sidebarItems.slice(0, 1);
  }, [portal.sidebarItems, allowedSections]);

  useEffect(() => {
    if (!visibleSidebarItems.some((item) => item.id === activeSectionId)) {
      setActiveSectionId(visibleSidebarItems[0]?.id ?? 'overview');
    }
  }, [visibleSidebarItems, activeSectionId]);

  const handleSelectSection = (nextSectionId: string) => {
    if (visibleSidebarItems.some((item) => item.id === nextSectionId)) {
      setActiveSectionId(nextSectionId);
    }
  };

  const activeSection =
    visibleSidebarItems.find((item) => item.id === activeSectionId) ??
    visibleSidebarItems[0];

  async function handleSignOut() {
    try {
      await signOut();
      navigate('/staff/login', { replace: true });
    } catch {
      // Error surfaced via StaffAuthContext
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="fixed inset-x-0 top-0 z-30 h-1 bg-red-700" aria-hidden="true" />
      <StaffSidebar
        portal={portal}
        profile={profile}
        activeSectionId={activeSection.id}
        onSelectSection={handleSelectSection}
        onSignOut={() => void handleSignOut()}
        isSigningOut={isSubmitting}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        allowedSections={allowedSections}
      />

      <div className="flex min-h-screen flex-col pt-1 lg:pl-64">
        {/* Staff Workspace Top Bar */}
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open staff sidebar navigation"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-slate-200 text-navy-900 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <nav
              aria-label="Staff breadcrumb"
              className="flex min-w-0 items-center gap-2 text-sm text-slate-500"
            >
              <span className="hidden sm:inline whitespace-nowrap">Staff Portal</span>
              <span className="hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-navy-900 whitespace-nowrap">
                {portal.title}
              </span>
              <span aria-hidden="true">/</span>
              <span className="truncate text-slate-700">{activeSection.label}</span>
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <StaffNotificationBell
              variant="light"
              onNavigateTarget={(item) => {
                const hasApprovals = visibleSidebarItems.some(
                  (s) => s.id === 'account-approvals'
                );
                const hasEmployees = visibleSidebarItems.some(
                  (s) => s.id === 'employee-management'
                );
                if (
                  hasApprovals &&
                  (item.notification_type === 'registration_assigned' ||
                    item.notification_type === 'registration_approved' ||
                    item.notification_type === 'registration_rejected' ||
                    item.notification_type === 'email_delivery_failed')
                ) {
                  handleSelectSection('account-approvals');
                } else if (hasEmployees && item.related_entity_type === 'account_request') {
                  handleSelectSection('employee-management');
                }
              }}
            />
            {profile?.email && (
              <span className="hidden max-w-[220px] truncate text-xs font-medium text-slate-600 md:inline">
                {profile.email}
              </span>
            )}
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => void handleSignOut()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isSubmitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Sign Out
            </button>
          </div>
        </header>

        {/* Staff Workspace Main Content */}
        <main className="flex-1 px-4 py-8 sm:px-6 lg:px-8">
          <div
            className={
              activeSection.id === 'employee-management' ||
              activeSection.id === 'account-approvals' ||
              activeSection.id === 'organization-management' ||
              activeSection.id === 'approval-hierarchy' ||
              activeSection.id === 'data-import'
                ? 'mx-auto max-w-7xl space-y-5'
                : 'mx-auto max-w-5xl space-y-5'
            }
          >
            <RestrictedAccessNotice
              roleCode={portal.databaseRole}
              approvedModules={profile?.approvedModules}
            />

            {profile &&
            (activeSection.id === 'employee-management' ||
              activeSection.id === 'account-approvals') ? (
              <StaffOnboardingWorkspace
                profile={profile}
                initialTab={
                  activeSection.id === 'account-approvals' ? 'approvals' : 'employees'
                }
              />
            ) : profile && activeSection.id === 'organization-management' ? (
              <OrganizationManagementWorkspace mode="full" />
            ) : profile && activeSection.id === 'approval-hierarchy' ? (
              <OrganizationManagementWorkspace mode="approvals" />
            ) : profile && activeSection.id === 'data-import' ? (
              <OrganizationManagementWorkspace mode="import" />
            ) : profile && portal.databaseRole === DatabaseStaffRole.Driver ? (
              <DriverGpsTrackerPanel profile={profile} />
            ) : (
              <StaffDashboardPlaceholder
                portal={portal}
                profile={profile}
                activeSectionId={activeSection.id}
                onResetToOverview={() => handleSelectSection(visibleSidebarItems[0]?.id ?? 'overview')}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
