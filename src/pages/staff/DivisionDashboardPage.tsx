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
import { fetchDivisionSnapshot } from '../../services/divisionService';
import { DivisionSection, DivisionSnapshot } from '../../types/division';
import { DatabaseStaffRole } from '../../types/staff';
import { DivisionSidebar } from '../../components/division/DivisionSidebar';
import { DivisionHeader } from '../../components/division/DivisionHeader';
import { DivisionOverviewSection } from '../../components/division/DivisionOverviewSection';
import { DivisionDepotsSection } from '../../components/division/DivisionDepotsSection';
import { DivisionEmployeesSection } from '../../components/division/DivisionEmployeesSection';
import { DivisionApprovalsSection } from '../../components/division/DivisionApprovalsSection';
import { DivisionBusFleetSection } from '../../components/division/DivisionBusFleetSection';
import { DivisionRoutesTripsSection } from '../../components/division/DivisionRoutesTripsSection';
import { DivisionLiveOperationsSection } from '../../components/division/DivisionLiveOperationsSection';
import { DivisionReportsSection } from '../../components/division/DivisionReportsSection';
import { StaffBookingsSection } from '../../components/booking/StaffBookingsSection';
import { StaffAiAnalyticsSection } from '../../components/staff/StaffAiAnalyticsSection';
import { PilotDeploymentWorkspace } from '../../components/pilot/PilotDeploymentWorkspace';
import { RestrictedAccessNotice } from '../../components/staff/RestrictedAccessNotice';
import {
  isModuleAllowed,
  resolveEffectiveApprovedModules,
} from '../../config/staffModulePermissions';

export function DivisionDashboardPage() {
  const navigate = useNavigate();
  const { profile, signOut, isSubmitting } = useStaffAuth();

  const [activeSection, setActiveSection] = useState<DivisionSection>(
    DivisionSection.Overview
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<DivisionSnapshot | null>(null);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const isAuthorizedDivision =
    Boolean(profile) &&
    profile?.isActive === true &&
    profile?.databaseRole === DatabaseStaffRole.Division &&
    Boolean(profile?.divisionId);

  const loadSnapshot = useCallback(
    async (isInitial: boolean) => {
      if (!profile || !isAuthorizedDivision) return;
      if (isInitial) {
        setIsLoadingData(true);
      } else {
        setIsRefreshing(true);
      }
      setLoadError(null);
      try {
        const next = await fetchDivisionSnapshot(profile);
        setSnapshot(next);
      } catch (err) {
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Unable to load MSRTC Division Office records from Supabase.'
        );
      } finally {
        setIsLoadingData(false);
        setIsRefreshing(false);
      }
    },
    [profile, isAuthorizedDivision]
  );

  useEffect(() => {
    if (isAuthorizedDivision) {
      void loadSnapshot(true);
    }
  }, [isAuthorizedDivision, loadSnapshot]);

  const allowedSections = useMemo(() => {
    if (!profile?.approvedModules) return null;
    return resolveEffectiveApprovedModules(
      DatabaseStaffRole.Division,
      profile.approvedModules
    );
  }, [profile?.approvedModules]);

  useEffect(() => {
    if (
      allowedSections &&
      allowedSections.length > 0 &&
      !allowedSections.includes(activeSection)
    ) {
      setActiveSection(allowedSections[0] as DivisionSection);
    }
  }, [allowedSections, activeSection]);

  const handleSelectSection = useCallback(
    (section: DivisionSection) => {
      if (!isModuleAllowed(DatabaseStaffRole.Division, profile?.approvedModules, section)) {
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

  // Defense-in-depth scope validation (paired with ProtectedStaffRoute + PostgreSQL RLS)
  if (!isAuthorizedDivision || !profile) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div
          role="alert"
          className="max-w-md rounded-xl border border-red-200 bg-white p-6 text-center"
        >
          <ShieldAlert className="mx-auto h-8 w-8 text-red-700" aria-hidden="true" />
          <h1 className="mt-3 font-display text-lg font-bold text-navy-900">
            Division Authorization Scope Required
          </h1>
          <p className="mt-1.5 text-xs text-slate-600">
            Your staff account must be an active Division Officer linked to an official MSRTC division.
          </p>
        </div>
      </div>
    );
  }

  const divisionName = snapshot?.division?.name ?? profile.divisionName ?? 'Division Office';
  const divisionCode = snapshot?.division?.code ?? null;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <DivisionSidebar
        activeSection={activeSection}
        divisionName={divisionName}
        divisionCode={divisionCode}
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
        <DivisionHeader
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
              roleCode={DatabaseStaffRole.Division}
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
                    <p className="font-semibold">Unable to fetch Division Office data</p>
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
                  Loading MSRTC Division Office data…
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Querying authorized division tables strictly under Supabase Row Level Security.
                </p>
              </div>
            ) : snapshot ? (
              <>
                {activeSection === DivisionSection.Overview && (
                  <DivisionOverviewSection
                    snapshot={snapshot}
                    onNavigateSection={handleSelectSection}
                  />
                )}
                {activeSection === DivisionSection.Depots && (
                  <DivisionDepotsSection
                    snapshot={snapshot}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === DivisionSection.Employees && (
                  <DivisionEmployeesSection
                    snapshot={snapshot}
                    onOpenApprovals={() => handleSelectSection(DivisionSection.Approvals)}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === DivisionSection.Approvals && (
                  <DivisionApprovalsSection
                    profile={profile}
                    snapshot={snapshot}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === DivisionSection.BusFleet && (
                  <DivisionBusFleetSection
                    snapshot={snapshot}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === DivisionSection.RoutesAndTrips && (
                  <DivisionRoutesTripsSection
                    snapshot={snapshot}
                    onDataChanged={handleDataChanged}
                  />
                )}
                {activeSection === DivisionSection.Reservations && (
                  <StaffBookingsSection scopeLabel={`Division Scope · ${divisionName}`} />
                )}
                {activeSection === DivisionSection.LiveOperations && (
                  <DivisionLiveOperationsSection
                    snapshot={snapshot}
                    isRefreshing={isRefreshing}
                    onRefresh={() => void loadSnapshot(false)}
                  />
                )}
                {activeSection === DivisionSection.Reports && (
                  <DivisionReportsSection snapshot={snapshot} />
                )}
                {activeSection === DivisionSection.AiAnalytics && (
                  <StaffAiAnalyticsSection scopeLabel={`Division Scope · ${divisionName}`} />
                )}
                {activeSection === DivisionSection.PilotDeployment && (
                  <PilotDeploymentWorkspace scopeLabel={`Division Scope · ${divisionName}`} />
                )}
              </>
            ) : null}
          </div>
        </main>
      </div>
    </div>
  );
}
