import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useStaffAuth } from '../../context/StaffAuthContext';
import { fetchDepotManagerSnapshot } from '../../services/depotManagerService';
import { DepotManagerSection, DepotManagerSnapshot } from '../../types/depotManager';
import { DatabaseStaffRole } from '../../types/staff';
import { DepotManagerSidebar } from '../../components/depot-manager/DepotManagerSidebar';
import { DepotManagerHeader } from '../../components/depot-manager/DepotManagerHeader';
import { DepotManagerOverviewSection } from '../../components/depot-manager/DepotManagerOverviewSection';
import { DepotManagerEmployeesSection } from '../../components/depot-manager/DepotManagerEmployeesSection';
import { DepotManagerApprovalsSection } from '../../components/depot-manager/DepotManagerApprovalsSection';
import { DepotManagerBusesSection } from '../../components/depot-manager/DepotManagerBusesSection';
import { DepotManagerDailyServiceSection } from '../../components/depot-manager/DepotManagerDailyServiceSection';
import { DepotManagerCrewMonitoringSection } from '../../components/depot-manager/DepotManagerCrewMonitoringSection';
import { DepotManagerMaintenanceSection } from '../../components/depot-manager/DepotManagerMaintenanceSection';
import { DepotManagerLiveBusSection } from '../../components/depot-manager/DepotManagerLiveBusSection';
import { DepotManagerReportsSection } from '../../components/depot-manager/DepotManagerReportsSection';
import { OfficialDataManagementSection } from '../../components/official-data/OfficialDataManagementSection';
import { StaffBookingsSection } from '../../components/booking/StaffBookingsSection';
import { StaffAiAnalyticsSection } from '../../components/staff/StaffAiAnalyticsSection';
import { PilotDeploymentWorkspace } from '../../components/pilot/PilotDeploymentWorkspace';
import { RestrictedAccessNotice } from '../../components/staff/RestrictedAccessNotice';
import {
  isModuleAllowed,
  resolveEffectiveApprovedModules,
} from '../../config/staffModulePermissions';

export function DepotManagerDashboardPage() {
  const navigate = useNavigate();
  const { profile, signOut, isSubmitting } = useStaffAuth();

  const [activeSection, setActiveSection] = useState<DepotManagerSection>(
    DepotManagerSection.Overview
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<DepotManagerSnapshot | null>(null);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const isAuthorizedDepotManager =
    Boolean(profile) &&
    profile?.isActive === true &&
    profile?.databaseRole === DatabaseStaffRole.DepotManager &&
    Boolean(profile?.depotId) &&
    Boolean(profile?.divisionId);

  const loadSnapshot = useCallback(
    async (isInitial: boolean) => {
      if (!profile || !isAuthorizedDepotManager) return;
      if (isInitial) {
        setIsLoadingData(true);
      } else {
        setIsRefreshing(true);
      }
      setLoadError(null);
      try {
        const next = await fetchDepotManagerSnapshot(profile);
        setSnapshot(next);
      } catch (err) {
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Unable to load MSRTC Depot Manager records from Supabase.'
        );
      } finally {
        setIsLoadingData(false);
        setIsRefreshing(false);
      }
    },
    [profile, isAuthorizedDepotManager]
  );

  useEffect(() => {
    if (isAuthorizedDepotManager) {
      void loadSnapshot(true);
    }
  }, [isAuthorizedDepotManager, loadSnapshot]);

  const allowedSections = useMemo(() => {
    if (!profile?.approvedModules) return null;
    return resolveEffectiveApprovedModules(
      DatabaseStaffRole.DepotManager,
      profile.approvedModules
    );
  }, [profile?.approvedModules]);

  useEffect(() => {
    if (
      allowedSections &&
      allowedSections.length > 0 &&
      !allowedSections.includes(activeSection)
    ) {
      setActiveSection(allowedSections[0] as DepotManagerSection);
    }
  }, [allowedSections, activeSection]);

  const handleSelectSection = useCallback(
    (section: DepotManagerSection) => {
      if (
        !isModuleAllowed(DatabaseStaffRole.DepotManager, profile?.approvedModules, section)
      ) {
        return;
      }
      setActiveSection(section);
    },
    [profile?.approvedModules]
  );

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
      // StaffAuthContext exposes sign-out error state if needed
    }
  }, [signOut, navigate]);

  // Defense-in-depth single-depot authorization guard (paired with ProtectedStaffRoute + PostgreSQL RLS)
  if (!isAuthorizedDepotManager || !profile) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div
          role="alert"
          className="max-w-md rounded-xl border border-red-200 bg-white p-6 text-center"
        >
          <ShieldAlert className="mx-auto h-8 w-8 text-red-700" aria-hidden="true" />
          <h1 className="mt-3 font-display text-lg font-bold text-navy-900">
            Depot Manager Scope Required
          </h1>
          <p className="mt-1.5 text-xs text-slate-600">
            Your staff account must be an active Depot Manager linked to an official MSRTC depot
            and division.
          </p>
        </div>
      </div>
    );
  }

  const depotName = snapshot?.depot?.name ?? profile.depotName ?? 'Depot Manager';
  const depotCode = snapshot?.depot?.code ?? null;
  const divisionName = snapshot?.division?.name ?? profile.divisionName ?? 'Assigned Division';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <DepotManagerSidebar
        activeSection={activeSection}
        depotName={depotName}
        depotCode={depotCode}
        divisionName={divisionName}
        onSelectSection={handleSelectSection}
        onLogout={() => void handleLogout()}
        isSigningOut={isSubmitting}
        pendingApprovalsCount={snapshot?.metrics.pendingEmployeeApprovals ?? 0}
        delayedCount={snapshot?.metrics.delayedTrips ?? 0}
        maintenanceCount={snapshot?.metrics.maintenanceBuses ?? 0}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        allowedSections={allowedSections}
      />

      <div className="flex min-h-screen flex-col lg:pl-64">
        <DepotManagerHeader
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
              roleCode={DatabaseStaffRole.DepotManager}
              approvedModules={profile.approvedModules}
            />
            {actionNotice && (
              <div
                role="status"
                className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900"
              >
                <span className="flex items-center gap-2">
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-emerald-700"
                    aria-hidden="true"
                  />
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
                  <AlertCircle
                    className="mt-0.5 h-5 w-5 shrink-0 text-red-700"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold">Unable to fetch Depot Manager data</p>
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
                <Loader2 className="h-7 w-7 animate-spin text-navy-800" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-navy-900">
                  Loading MSRTC Depot Manager workspace…
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Querying authorized depot staff, fleet, service, maintenance, and audit tables
                  strictly under Supabase Row Level Security.
                </p>
              </div>
            ) : snapshot ? (
              <>
                {activeSection === DepotManagerSection.Overview && (
                  <DepotManagerOverviewSection
                    snapshot={snapshot}
                    onNavigateSection={handleSelectSection}
                  />
                )}
                {activeSection === DepotManagerSection.Employees && (
                  <DepotManagerEmployeesSection
                    snapshot={snapshot}
                    onOpenApprovals={() => handleSelectSection(DepotManagerSection.Approvals)}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === DepotManagerSection.Approvals && (
                  <DepotManagerApprovalsSection
                    profile={profile}
                    snapshot={snapshot}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === DepotManagerSection.Buses && (
                  <DepotManagerBusesSection
                    snapshot={snapshot}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === DepotManagerSection.DailyService && (
                  <DepotManagerDailyServiceSection
                    snapshot={snapshot}
                    isRefreshing={isRefreshing}
                    onRefresh={() => void loadSnapshot(false)}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === DepotManagerSection.Reservations && (
                  <StaffBookingsSection scopeLabel={`Managed Depot · ${depotName}`} />
                )}
                {activeSection === DepotManagerSection.CrewMonitoring && (
                  <DepotManagerCrewMonitoringSection snapshot={snapshot} />
                )}
                {activeSection === DepotManagerSection.Maintenance && (
                  <DepotManagerMaintenanceSection
                    snapshot={snapshot}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === DepotManagerSection.LiveMonitoring && (
                  <DepotManagerLiveBusSection
                    snapshot={snapshot}
                    isRefreshing={isRefreshing}
                    onRefresh={() => void loadSnapshot(false)}
                  />
                )}
                {activeSection === DepotManagerSection.OfficialData && (
                  <OfficialDataManagementSection
                    profile={profile}
                    scopeTitle={depotName}
                    divisions={snapshot.division ? [snapshot.division] : []}
                    depots={snapshot.depot ? [snapshot.depot] : []}
                    busTypes={snapshot.busTypes}
                    buses={snapshot.buses}
                    busStands={snapshot.busStands}
                    routes={snapshot.routes}
                    trips={snapshot.trips}
                    onParentDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === DepotManagerSection.Reports && (
                  <DepotManagerReportsSection snapshot={snapshot} />
                )}
                {activeSection === DepotManagerSection.AiAnalytics && (
                  <StaffAiAnalyticsSection scopeLabel={`Managed Depot · ${depotName}`} />
                )}
                {activeSection === DepotManagerSection.PilotDeployment && (
                  <PilotDeploymentWorkspace scopeLabel={`Depot Manager · ${depotName}`} />
                )}
              </>
            ) : null}
          </div>
        </main>
      </div>
    </div>
  );
}
