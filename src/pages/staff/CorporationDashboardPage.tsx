import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, X } from 'lucide-react';
import { useStaffAuth } from '../../context/StaffAuthContext';
import { fetchCorporationSnapshot } from '../../services/corporationService';
import { CorporationSection, CorporationSnapshot } from '../../types/corporation';
import { DatabaseStaffRole } from '../../types/staff';
import { CorporationSidebar } from '../../components/corporation/CorporationSidebar';
import { CorporationHeader } from '../../components/corporation/CorporationHeader';
import { OverviewSection } from '../../components/corporation/OverviewSection';
import { DivisionsSection } from '../../components/corporation/DivisionsSection';
import { DepotsSection } from '../../components/corporation/DepotsSection';
import { BusFleetSection } from '../../components/corporation/BusFleetSection';
import { EmployeesSection } from '../../components/corporation/EmployeesSection';
import { RoutesSection } from '../../components/corporation/RoutesSection';
import { BusStandsSection } from '../../components/corporation/BusStandsSection';
import { TripsServicesSection } from '../../components/corporation/TripsServicesSection';
import { DelaysIncidentsSection } from '../../components/corporation/DelaysIncidentsSection';
import { ReportsAnalyticsSection } from '../../components/corporation/ReportsAnalyticsSection';
import { AuditLogsSection } from '../../components/corporation/AuditLogsSection';
import { SettingsSection } from '../../components/corporation/SettingsSection';
import { OrganizationManagementWorkspace } from '../../components/organization/OrganizationManagementWorkspace';
import { NotificationDeliveryMonitor } from '../../components/notifications/NotificationDeliveryMonitor';
import { OfficialDataManagementSection } from '../../components/official-data/OfficialDataManagementSection';
import { StaffBookingsSection } from '../../components/booking/StaffBookingsSection';
import { StaffAiAnalyticsSection } from '../../components/staff/StaffAiAnalyticsSection';
import { PilotDeploymentWorkspace } from '../../components/pilot/PilotDeploymentWorkspace';
import { RestrictedAccessNotice } from '../../components/staff/RestrictedAccessNotice';
import {
  isModuleAllowed,
  resolveEffectiveApprovedModules,
} from '../../config/staffModulePermissions';
import type { OnboardingInitialTab } from '../../components/staff/StaffOnboardingWorkspace';

export function CorporationDashboardPage() {
  const navigate = useNavigate();
  const { profile, signOut, isSubmitting } = useStaffAuth();

  const [activeSection, setActiveSection] = useState<CorporationSection>(
    CorporationSection.Overview
  );
  const [employeeTab, setEmployeeTab] = useState<OnboardingInitialTab>('employees');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<CorporationSnapshot | null>(null);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const isAuthorizedCorporation =
    Boolean(profile) &&
    profile?.isActive === true &&
    profile?.databaseRole === DatabaseStaffRole.Corporation;

  const loadSnapshot = useCallback(async (isInitial: boolean) => {
    if (isInitial) {
      setIsLoadingData(true);
    } else {
      setIsRefreshing(true);
    }
    setLoadError(null);
    try {
      const next = await fetchCorporationSnapshot();
      setSnapshot(next);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to load MSRTC Corporation records from Supabase.'
      );
    } finally {
      setIsLoadingData(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthorizedCorporation) {
      void loadSnapshot(true);
    }
  }, [isAuthorizedCorporation, loadSnapshot]);

  const allowedSections = useMemo(() => {
    if (!profile?.approvedModules) return null;
    return resolveEffectiveApprovedModules(
      DatabaseStaffRole.Corporation,
      profile.approvedModules
    );
  }, [profile?.approvedModules]);

  useEffect(() => {
    if (
      allowedSections &&
      allowedSections.length > 0 &&
      !allowedSections.includes(activeSection)
    ) {
      setActiveSection(allowedSections[0] as CorporationSection);
    }
  }, [allowedSections, activeSection]);

  const handleSelectSection = useCallback(
    (section: CorporationSection) => {
      if (
        !isModuleAllowed(DatabaseStaffRole.Corporation, profile?.approvedModules, section)
      ) {
        return;
      }
      if (section === CorporationSection.Employees) {
        setEmployeeTab('employees');
      } else if (section === CorporationSection.RolePermissions) {
        setEmployeeTab('permissions');
      }
      setActiveSection(section);
    },
    [profile?.approvedModules]
  );

  const handleOpenPendingApprovals = useCallback(() => {
    if (
      !isModuleAllowed(
        DatabaseStaffRole.Corporation,
        profile?.approvedModules,
        CorporationSection.Employees
      )
    ) {
      return;
    }
    setEmployeeTab('approvals');
    setActiveSection(CorporationSection.Employees);
  }, [profile?.approvedModules]);

  const handleDataChanged = useCallback(
    async (notice: string) => {
      setActionNotice(notice);
      await loadSnapshot(false);
    },
    [loadSnapshot]
  );

  const handleLogout = useCallback(async () => {
    try {
      await signOut();
      navigate('/staff/login', { replace: true });
    } catch {
      // StaffAuthContext exposes sign-out errors if sign-out fails
    }
  }, [signOut, navigate]);

  if (!isAuthorizedCorporation || !profile) {
    return null;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <CorporationSidebar
        activeSection={activeSection}
        onSelectSection={handleSelectSection}
        onLogout={() => void handleLogout()}
        isSigningOut={isSubmitting}
        delayedCount={snapshot?.metrics.delayedTrips ?? 0}
        pendingApprovalsCount={snapshot?.metrics.pendingEmployeeApprovals ?? 0}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        allowedSections={allowedSections}
      />

      <div className="flex min-h-screen flex-col lg:pl-64">
        <CorporationHeader
          activeSection={activeSection}
          profile={profile}
          snapshot={snapshot}
          isRefreshing={isRefreshing}
          onRefresh={() => void loadSnapshot(false)}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onNavigateSection={handleSelectSection}
        />

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl space-y-5">
            <RestrictedAccessNotice
              roleCode={DatabaseStaffRole.Corporation}
              approvedModules={profile.approvedModules}
            />
            {actionNotice && (
              <div
                role="status"
                className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900"
              >
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  {actionNotice}
                </span>
                <button
                  type="button"
                  onClick={() => setActionNotice(null)}
                  aria-label="Dismiss notification"
                  className="text-emerald-800 hover:text-emerald-950"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {loadError && (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Unable to fetch Corporation data</p>
                    <p className="mt-0.5 text-xs text-red-800">{loadError}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void loadSnapshot(false)}
                  className="inline-flex min-h-9 items-center gap-1.5 self-start rounded-lg border border-red-300 bg-white px-3 text-xs font-semibold text-red-800 hover:bg-red-100 whitespace-nowrap sm:self-auto"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Retry
                </button>
              </div>
            )}

            {snapshot && snapshot.warnings.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
                <p className="font-semibold">Partial database lookup notices:</p>
                <ul className="mt-1 list-disc pl-4 space-y-0.5">
                  {snapshot.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {isLoadingData && !snapshot ? (
              <div className="flex min-h-[50vh] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center">
                <Loader2
                  className="h-7 w-7 animate-spin text-navy-800"
                  aria-hidden="true"
                />
                <p className="mt-3 text-sm font-semibold text-navy-900">
                  Loading MSRTC Corporation data…
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Querying authorized PostgreSQL tables via Supabase Row Level Security.
                </p>
              </div>
            ) : snapshot ? (
              <>
                {activeSection === CorporationSection.Overview && (
                  <OverviewSection
                    snapshot={snapshot}
                    onNavigateSection={handleSelectSection}
                    onOpenPendingApprovals={handleOpenPendingApprovals}
                  />
                )}
                {activeSection === CorporationSection.OrganizationManagement && (
                  <OrganizationManagementWorkspace
                    mode="full"
                    onParentDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === CorporationSection.ApprovalHierarchy && (
                  <OrganizationManagementWorkspace
                    mode="approvals"
                    onParentDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === CorporationSection.OfficialData && (
                  <OfficialDataManagementSection
                    profile={profile}
                    scopeTitle="MSRTC Corporation HQ"
                    divisions={snapshot.divisions}
                    depots={snapshot.depots}
                    busTypes={snapshot.busTypes}
                    buses={snapshot.buses}
                    busStands={snapshot.busStands}
                    routes={snapshot.routes}
                    trips={snapshot.trips}
                    onParentDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === CorporationSection.DataImport && (
                  <OrganizationManagementWorkspace
                    mode="import"
                    onParentDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === CorporationSection.Divisions && (
                  <DivisionsSection
                    snapshot={snapshot}
                    canModify={isAuthorizedCorporation}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === CorporationSection.Depots && (
                  <DepotsSection
                    snapshot={snapshot}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === CorporationSection.BusFleet && (
                  <BusFleetSection
                    snapshot={snapshot}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === CorporationSection.Employees && (
                  <EmployeesSection
                    profile={profile}
                    initialTab={employeeTab}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === CorporationSection.RolePermissions && (
                  <EmployeesSection
                    profile={profile}
                    initialTab="permissions"
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === CorporationSection.Routes && (
                  <RoutesSection
                    snapshot={snapshot}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === CorporationSection.BusStands && (
                  <BusStandsSection
                    snapshot={snapshot}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === CorporationSection.TripsAndServices && (
                  <TripsServicesSection
                    snapshot={snapshot}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === CorporationSection.Reservations && (
                  <StaffBookingsSection scopeLabel="Corporation-Wide Authorized Scope" />
                )}
                {activeSection === CorporationSection.DelaysAndIncidents && (
                  <DelaysIncidentsSection snapshot={snapshot} />
                )}
                {activeSection === CorporationSection.ReportsAndAnalytics && (
                  <ReportsAnalyticsSection snapshot={snapshot} />
                )}
                {activeSection === CorporationSection.AiAnalytics && (
                  <StaffAiAnalyticsSection scopeLabel="Corporation-Wide Authorized Scope" />
                )}
                {activeSection === CorporationSection.Notifications && (
                  <NotificationDeliveryMonitor />
                )}
                {activeSection === CorporationSection.AuditLogs && (
                  <AuditLogsSection snapshot={snapshot} />
                )}
                {activeSection === CorporationSection.PilotDeployment && (
                  <PilotDeploymentWorkspace scopeLabel="MSRTC Corporation HQ" />
                )}
                {activeSection === CorporationSection.Settings && (
                  <SettingsSection
                    snapshot={snapshot}
                    profile={profile}
                    onDataChanged={handleDataChanged}
                  />
                )}
              </>
            ) : null}
          </div>
        </main>
      </div>
    </div>
  );
}
