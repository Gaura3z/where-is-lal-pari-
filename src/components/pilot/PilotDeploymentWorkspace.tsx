import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart3,
  CheckSquare,
  Database,
  HardDrive,
  Loader2,
  MessageSquareWarning,
  Radio,
  RefreshCw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type {
  MsrtcAuthorizationStatus,
  PilotChecklistStatus,
  PilotOperationalMode,
  PilotWorkspaceResponse,
} from '../../types/pilot';
import {
  fetchPilotWorkspace,
  recordPilotBackupVerification,
  updatePilotChecklistItem,
  updatePilotConfig,
} from '../../services/pilotService';
import { formatDateTime, formatTimeOnly } from '../corporation/corporationUi';
import { PilotFeedbackIncidentsTab } from './PilotFeedbackIncidentsTab';

interface PilotDeploymentWorkspaceProps {
  scopeLabel: string;
}

type PilotTabKey =
  | 'monitoring'
  | 'configuration'
  | 'feedback_incidents'
  | 'analytics'
  | 'checklist'
  | 'backup_retention';

const TABS: Array<{
  key: PilotTabKey;
  label: string;
  icon: typeof Activity;
}> = [
  { key: 'monitoring', label: 'Pilot Monitoring', icon: Activity },
  { key: 'configuration', label: 'Depot Config & Env', icon: Settings2 },
  { key: 'feedback_incidents', label: 'Feedback & Incidents', icon: MessageSquareWarning },
  { key: 'analytics', label: 'Pilot Analytics', icon: BarChart3 },
  { key: 'checklist', label: 'Acceptance Checklist', icon: CheckSquare },
  { key: 'backup_retention', label: 'Backup & Retention', icon: HardDrive },
];

export function PilotDeploymentWorkspace({ scopeLabel }: PilotDeploymentWorkspaceProps) {
  const [workspace, setWorkspace] = useState<PilotWorkspaceResponse | null>(null);
  const [activeTab, setActiveTab] = useState<PilotTabKey>('monitoring');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Config form state
  const [pilotName, setPilotName] = useState('');
  const [depotId, setDepotId] = useState('');
  const [depotLocation, setDepotLocation] = useState('');
  const [operationalMode, setOperationalMode] =
    useState<PilotOperationalMode>('informational_pilot');
  const [msrtcAuthStatus, setMsrtcAuthStatus] =
    useState<MsrtcAuthorizationStatus>('pending');
  const [msrtcAuthRef, setMsrtcAuthRef] = useState('');
  const [supportName, setSupportName] = useState('');
  const [supportPhone, setSupportPhone] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [backupDesc, setBackupDesc] = useState('');
  const [rtoMinutes, setRtoMinutes] = useState(60);
  const [rpoMinutes, setRpoMinutes] = useState(15);
  const [retentionTrips, setRetentionTrips] = useState(1095);
  const [retentionBookings, setRetentionBookings] = useState(1825);
  const [retentionLogs, setRetentionLogs] = useState(365);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  // Checklist & Backup state
  const [checklistNotesDraft, setChecklistNotesDraft] = useState<Record<string, string>>({});
  const [savingChecklistKey, setSavingChecklistKey] = useState<string | null>(null);
  const [checklistError, setChecklistError] = useState<string | null>(null);
  const [backupNote, setBackupNote] = useState('');
  const [isVerifyingBackup, setIsVerifyingBackup] = useState(false);

  const hydrateForms = useCallback((data: PilotWorkspaceResponse) => {
    setPilotName(data.config.pilotName);
    setDepotId(data.config.depotId ?? '');
    setDepotLocation(data.config.depotLocation);
    setOperationalMode(data.config.operationalMode);
    setMsrtcAuthStatus(data.config.msrtcAuthorizationStatus);
    setMsrtcAuthRef(data.config.msrtcAuthorizationReference ?? '');
    setSupportName(data.config.supportContactName);
    setSupportPhone(data.config.supportContactPhone ?? '');
    setSupportEmail(data.config.supportContactEmail ?? '');
    setBackupDesc(data.config.backupScheduleDescription);
    setRtoMinutes(data.config.recoveryRtoMinutes);
    setRpoMinutes(data.config.recoveryRpoMinutes);
    setRetentionTrips(data.config.retentionTripsDays);
    setRetentionBookings(data.config.retentionBookingsDays);
    setRetentionLogs(data.config.retentionLogsDays);
    const notesMap: Record<string, string> = {};
    for (const item of data.checklist) {
      notesMap[item.itemKey] = item.notes ?? '';
    }
    setChecklistNotesDraft(notesMap);
  }, []);

  const loadWorkspace = useCallback(
    async (showFullLoader: boolean) => {
      if (showFullLoader) setIsLoading(true);
      else setIsRefreshing(true);
      setLoadError(null);
      try {
        const data = await fetchPilotWorkspace();
        setWorkspace(data);
        hydrateForms(data);
      } catch (err) {
        setLoadError(
          err instanceof Error ? err.message : 'Unable to load Pilot Deployment workspace.'
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [hydrateForms]
  );

  useEffect(() => {
    void loadWorkspace(true);
  }, [loadWorkspace]);

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setIsSavingConfig(true);
    setConfigError(null);
    setNotice(null);
    try {
      await updatePilotConfig({
        pilotName,
        depotId: depotId || undefined,
        depotLocation,
        operationalMode,
        msrtcAuthorizationStatus: msrtcAuthStatus,
        msrtcAuthorizationReference: msrtcAuthRef || undefined,
        supportContactName: supportName,
        supportContactPhone: supportPhone,
        supportContactEmail: supportEmail,
        backupScheduleDescription: backupDesc,
        recoveryRtoMinutes: rtoMinutes,
        recoveryRpoMinutes: rpoMinutes,
        retentionTripsDays: retentionTrips,
        retentionBookingsDays: retentionBookings,
        retentionLogsDays: retentionLogs,
      });
      setNotice('Pilot configuration saved and logged to the MSRTC audit trail.');
      await loadWorkspace(false);
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : 'Unable to update pilot configuration.');
    } finally {
      setIsSavingConfig(false);
    }
  }

  async function handleUpdateChecklist(itemKey: string, nextStatus: PilotChecklistStatus) {
    setSavingChecklistKey(itemKey);
    setChecklistError(null);
    setNotice(null);
    try {
      await updatePilotChecklistItem(itemKey, {
        status: nextStatus,
        notes: checklistNotesDraft[itemKey] ?? '',
      });
      setNotice(`Checklist item updated to "${nextStatus.replace(/_/g, ' ')}" and logged.`);
      await loadWorkspace(false);
    } catch (err) {
      setChecklistError(
        err instanceof Error ? err.message : 'Unable to update acceptance checklist item.'
      );
    } finally {
      setSavingChecklistKey(null);
    }
  }

  async function handleRecordBackupCheck() {
    setIsVerifyingBackup(true);
    setNotice(null);
    setConfigError(null);
    try {
      await recordPilotBackupVerification(backupNote || undefined);
      setBackupNote('');
      setNotice(
        'Backup & recovery verification logged. Historical trips and passenger bookings remain strictly preserved.'
      );
      await loadWorkspace(false);
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : 'Unable to log backup check.');
    } finally {
      setIsVerifyingBackup(false);
    }
  }

  if (isLoading && !workspace) {
    return (
      <div className="flex min-h-[45vh] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-navy-800" aria-hidden="true" />
        <p className="mt-3 text-sm font-semibold text-navy-900">
          Loading Vaijapur Depot Pilot Deployment workspace…
        </p>
        <p className="mt-1 text-xs text-slate-600">
          Fetching verified depot fleet, GPS telemetry, feedback, incidents, and checklist records.
        </p>
      </div>
    );
  }

  if (loadError || !workspace) {
    return (
      <div
        role="alert"
        className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-900 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
          <div>
            <p className="font-semibold">Unable to load Pilot Deployment workspace</p>
            <p className="mt-0.5 text-xs text-red-800">{loadError}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadWorkspace(true)}
          className="inline-flex min-h-9 items-center gap-1.5 self-start rounded-lg border border-red-300 bg-white px-3 text-xs font-semibold text-red-800 hover:bg-red-100 sm:self-auto"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Retry
        </button>
      </div>
    );
  }

  const { monitoring, environment, config, analytics, checklist } = workspace;
  const completedChecklistCount = checklist.filter((c) => c.status === 'completed').length;

  return (
    <div className="space-y-6">
      {/* Workspace Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-red-700">
            Phase 14 · Controlled Depot Pilot Deployment · {scopeLabel}
          </p>
          <h2 className="mt-1 text-xl font-bold text-navy-900">{config.pilotName}</h2>
          <p className="mt-1 text-xs text-slate-600">
            Configured Depot: <span className="font-semibold text-navy-900">{config.depotName}</span>{' '}
            (<span className="font-mono">{config.depotCode}</span>) · Environment:{' '}
            <span className="font-mono font-semibold text-navy-900">
              {environment.environmentMode}
            </span>{' '}
            · Mode:{' '}
            <span className="font-mono font-semibold text-navy-900">
              {config.operationalMode}
            </span>
          </p>
        </div>

        <button
          type="button"
          disabled={isRefreshing}
          onClick={() => void loadWorkspace(false)}
          className="inline-flex min-h-9 items-center gap-1.5 self-start rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap sm:self-auto"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          Refresh Pilot Data
        </button>
      </div>

      {/* Formal Authorization Honesty Banner */}
      <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5 text-xs">
          {config.msrtcAuthorizationStatus === 'approved' ? (
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
          ) : (
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          )}
          <div>
            <p className="font-semibold text-navy-900">
              MSRTC Formal Authorization Status:{' '}
              <span className="font-mono uppercase">
                {config.msrtcAuthorizationStatus.replace(/_/g, ' ')}
              </span>
            </p>
            <p className="mt-0.5 text-slate-600">
              {config.msrtcAuthorizationStatus === 'approved'
                ? `Authorization Ref: ${config.msrtcAuthorizationReference ?? 'Recorded'}. Informational and operational governance rules remain active.`
                : 'Awaiting formal MSRTC institutional authorization. Passenger portal strictly displays an informational pilot notice and never claims official MSRTC approval.'}
            </p>
          </div>
        </div>
        <div className="shrink-0 font-mono text-xs text-slate-600 tabular-nums">
          Checklist: {completedChecklistCount}/{checklist.length} completed
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}

      {workspace.warnings.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          {workspace.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </div>
      )}

      {/* Horizontal Tab Bar */}
      <nav
        aria-label="Pilot deployment sections"
        className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-navy-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-navy-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* TAB 1: PILOT MONITORING & HEALTH */}
      {activeTab === 'monitoring' && (
        <div className="space-y-6">
          {/* Verified Operational KPI Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-slate-500">Configured Buses</p>
              <p className="mt-1 font-mono text-2xl font-bold text-navy-900 tabular-nums">
                {monitoring.totalConfiguredBuses}
              </p>
              <p className="mt-1 text-[11px] text-slate-600 tabular-nums">
                {monitoring.activeBuses} active · {monitoring.maintenanceBuses} maint.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-slate-500">Active Trips Today</p>
              <p className="mt-1 font-mono text-2xl font-bold text-navy-900 tabular-nums">
                {monitoring.activeTrips}
              </p>
              <p className="mt-1 text-[11px] text-slate-600 tabular-nums">
                {monitoring.todayScheduledTrips} scheduled ({monitoring.todayIsoDate})
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-slate-500">Completed Trips</p>
              <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                {monitoring.completedTrips}
              </p>
              <p className="mt-1 text-[11px] text-slate-600 tabular-nums">
                {monitoring.cancelledTrips} cancelled
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-slate-500">Delayed Trips</p>
              <p className="mt-1 font-mono text-2xl font-bold text-red-700 tabular-nums">
                {monitoring.delayedTrips}
              </p>
              <p className="mt-1 text-[11px] text-slate-600 tabular-nums">
                {monitoring.tripsMissingCrewOrBusCount} missing bus/crew
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-slate-500">GPS Unavailable Buses</p>
              <p className="mt-1 font-mono text-2xl font-bold text-amber-700 tabular-nums">
                {monitoring.busesWithUnavailableGpsCount}
              </p>
              <p className="mt-1 text-[11px] text-slate-600 tabular-nums">
                {monitoring.busesWithLiveGpsCount} reporting live GPS
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-slate-500">Authorized Staff</p>
              <p className="mt-1 font-mono text-2xl font-bold text-navy-900 tabular-nums">
                {monitoring.authorizedStaffCount}
              </p>
              <p className="mt-1 text-[11px] text-slate-600 tabular-nums">
                {monitoring.activeDriversCount} drivers · {monitoring.activeConductorsCount} cond.
              </p>
            </div>
          </div>

          {/* Live GPS, Data Sync & System Health Strip */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-navy-900">
                <Radio className="h-4 w-4 text-navy-700" aria-hidden="true" />
                GPS Telemetry Status
              </div>
              <p className="mt-2 text-xs text-slate-700">{monitoring.gpsStatusSummary}</p>
              <p className="mt-2 font-mono text-[11px] text-slate-500 tabular-nums">
                Last GPS Update:{' '}
                {monitoring.lastGpsUpdateAt
                  ? formatDateTime(monitoring.lastGpsUpdateAt)
                  : 'No live pings yet'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-navy-900">
                <Database className="h-4 w-4 text-navy-700" aria-hidden="true" />
                Official Data Sync Status
              </div>
              <p className="mt-2 text-xs text-slate-700">
                {monitoring.verifiedRoutesCount} active route(s) ·{' '}
                {monitoring.verifiedTimetableEntriesCount} timetable record(s) ·{' '}
                {monitoring.dataSyncStatus.activeSourcesCount} active source(s)
              </p>
              <p className="mt-2 font-mono text-[11px] text-slate-500 tabular-nums">
                Sync: {monitoring.dataSyncStatus.lastSyncStatus}
                {monitoring.dataSyncStatus.lastSyncAt
                  ? ` (${formatDateTime(monitoring.dataSyncStatus.lastSyncAt)})`
                  : ''}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-navy-900">
                <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                System Health &amp; Onboarding Guard
              </div>
              <p className="mt-2 text-xs text-slate-700">
                DB: <span className="font-mono font-semibold">{monitoring.systemHealth.databaseStatus}</span> · API:{' '}
                <span className="font-mono font-semibold">{monitoring.systemHealth.apiStatus}</span> · Errors (24h):{' '}
                <span className="font-mono font-semibold tabular-nums">
                  {monitoring.systemHealth.recentAppErrors24h}
                </span>
              </p>
              <p className="mt-2 text-[11px] text-slate-600 tabular-nums">
                Pending staff approvals: {monitoring.pendingStaffApprovalsCount} · Suspended/Inactive locked out:{' '}
                {monitoring.suspendedOrInactiveStaffCount}
              </p>
            </div>
          </div>

          {/* Upcoming Departures */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-4 py-3">
              <h3 className="text-sm font-bold text-navy-900">
                Upcoming Pilot Departures ({monitoring.todayIsoDate})
              </h3>
              <p className="text-xs text-slate-600">
                Daily trip assignments for {config.depotName}. Drivers, conductors, and buses are tracked per daily trip without fixed assumptions.
              </p>
            </div>
            {monitoring.upcomingDepartures.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-600">
                No upcoming departures scheduled today for {config.depotName}. Create daily trips in Daily Trip Scheduling to monitor live pilot departures.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5">Trip</th>
                      <th className="px-4 py-2.5">Route</th>
                      <th className="px-4 py-2.5">Departure</th>
                      <th className="px-4 py-2.5">Bus</th>
                      <th className="px-4 py-2.5">Driver / Conductor</th>
                      <th className="px-4 py-2.5">GPS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {monitoring.upcomingDepartures.map((dep) => (
                      <tr key={dep.tripId} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono font-semibold text-navy-900 tabular-nums">
                          {dep.tripCode}
                        </td>
                        <td className="px-4 py-2.5 text-slate-800">
                          {dep.routeCode ? `${dep.routeCode} · ` : ''}
                          {dep.routeName}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-700 tabular-nums">
                          {formatTimeOnly(dep.scheduledDeparture)}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-navy-900">
                          {dep.busRegistrationNumber ?? 'Unassigned'}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">
                          {dep.driverName ?? 'Driver pending'} /{' '}
                          {dep.conductorName ?? 'Conductor pending'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">
                          {dep.gpsAvailable ? (
                            <span className="font-semibold text-emerald-700">Live</span>
                          ) : (
                            <span className="text-amber-700">Unavailable</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Bus & Driver Daily Readiness Table */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-4 py-3">
              <h3 className="text-sm font-bold text-navy-900">
                Bus &amp; Crew Onboarding Readiness ({monitoring.busReadiness.length} buses)
              </h3>
              <p className="text-xs text-slate-600">
                Verifies registered buses, seating capacity, daily driver/conductor assignment, and live GPS status.
              </p>
            </div>
            {monitoring.busReadiness.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-600">
                No buses registered under {config.depotName} yet. Register buses in Bus Management to begin pilot tracking.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5">Registration</th>
                      <th className="px-4 py-2.5">Type &amp; Seats</th>
                      <th className="px-4 py-2.5">Bus Status</th>
                      <th className="px-4 py-2.5">Today&apos;s Assignment</th>
                      <th className="px-4 py-2.5">GPS State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {monitoring.busReadiness.map((bus) => (
                      <tr key={bus.busId} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono font-semibold text-navy-900">
                          {bus.registrationNumber}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700 tabular-nums">
                          {bus.busTypeName} · {bus.capacity} seats
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] uppercase text-navy-900">
                          {bus.operationalStatus}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">
                          {bus.todayTripCode ? (
                            <span>
                              <span className="font-mono font-semibold text-navy-900">
                                {bus.todayTripCode}
                              </span>{' '}
                              ({bus.todayDriverName ?? 'No driver'} /{' '}
                              {bus.todayConductorName ?? 'No conductor'})
                            </span>
                          ) : (
                            <span className="text-slate-500">No trip assigned today</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-700">
                          {bus.gpsTrackingState ?? 'No telemetry'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CONFIGURATION & ENVIRONMENT ISOLATION */}
      {activeTab === 'configuration' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form
            onSubmit={(e) => void handleSaveConfig(e)}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2"
          >
            <div className="border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-navy-900">
                Configurable Pilot Depot Settings
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                Database-backed configuration (never hardcoded). Authorized officers can update pilot depot, operational mode, and support contacts.
              </p>
            </div>

            {configError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
              >
                {configError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-navy-900">Pilot Program Name</label>
                <input
                  type="text"
                  required
                  disabled={!workspace.permissions.canEditConfig || workspace.schemaPending}
                  value={pilotName}
                  onChange={(e) => setPilotName(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="block font-semibold text-navy-900">Active Pilot Depot</label>
                <select
                  disabled={
                    !workspace.permissions.canEditConfig ||
                    workspace.schemaPending ||
                    workspace.permissions.viewerRoleCode === 'depot_manager'
                  }
                  value={depotId}
                  onChange={(e) => setDepotId(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 disabled:bg-slate-50"
                >
                  <option value="">Default ({config.depotName})</option>
                  {workspace.availableDepots.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                      {d.divisionName ? ` — ${d.divisionName}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-navy-900">Operational Mode</label>
                <select
                  disabled={!workspace.permissions.canEditConfig || workspace.schemaPending}
                  value={operationalMode}
                  onChange={(e) => setOperationalMode(e.target.value as PilotOperationalMode)}
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 disabled:bg-slate-50"
                >
                  <option value="informational_pilot">
                    Informational Pilot (Default — Recommended)
                  </option>
                  <option value="authorized_booking">
                    Authorized Booking Pilot (Requires Formal Approval)
                  </option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-navy-900">Depot Location</label>
                <input
                  type="text"
                  required
                  disabled={!workspace.permissions.canEditConfig || workspace.schemaPending}
                  value={depotLocation}
                  onChange={(e) => setDepotLocation(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="block font-semibold text-navy-900">
                  MSRTC Formal Authorization Status
                </label>
                <select
                  disabled={
                    workspace.permissions.viewerRoleCode !== 'corporation' ||
                    workspace.schemaPending
                  }
                  value={msrtcAuthStatus}
                  onChange={(e) => setMsrtcAuthStatus(e.target.value as MsrtcAuthorizationStatus)}
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 disabled:bg-slate-50"
                >
                  <option value="pending">Pending Formal MSRTC Approval</option>
                  <option value="in_review">In Review by MSRTC</option>
                  <option value="approved">Approved (Requires Circular Reference)</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-navy-900">
                  Official Approval Circular Ref
                </label>
                <input
                  type="text"
                  disabled={
                    workspace.permissions.viewerRoleCode !== 'corporation' ||
                    workspace.schemaPending
                  }
                  value={msrtcAuthRef}
                  onChange={(e) => setMsrtcAuthRef(e.target.value)}
                  placeholder="Leave blank until written approval received"
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="block font-semibold text-navy-900">Support Desk Officer</label>
                <input
                  type="text"
                  disabled={!workspace.permissions.canEditConfig || workspace.schemaPending}
                  value={supportName}
                  onChange={(e) => setSupportName(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="block font-semibold text-navy-900">Support Contact Phone</label>
                <input
                  type="text"
                  disabled={!workspace.permissions.canEditConfig || workspace.schemaPending}
                  value={supportPhone}
                  onChange={(e) => setSupportPhone(e.target.value)}
                  placeholder="+91 ..."
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono disabled:bg-slate-50"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-navy-900">Support Contact Email</label>
                <input
                  type="email"
                  disabled={!workspace.permissions.canEditConfig || workspace.schemaPending}
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                  placeholder="vaijapur.pilot@example.gov.in"
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 disabled:bg-slate-50"
                />
              </div>
            </div>

            {workspace.permissions.canEditConfig && (
              <div className="flex justify-end border-t border-slate-200 pt-4">
                <button
                  type="submit"
                  disabled={isSavingConfig || workspace.schemaPending}
                  className="min-h-10 rounded-lg bg-navy-900 px-5 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
                >
                  {isSavingConfig ? 'Saving Configuration…' : 'Save Pilot Configuration'}
                </button>
              </div>
            )}
          </form>

          {/* Environment Isolation & Safety Rules Sidebar */}
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs">
              <h3 className="text-sm font-bold text-navy-900">Environment Isolation</h3>
              <dl className="mt-3 space-y-2">
                <div className="flex justify-between gap-2 border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">APP_ENV</dt>
                  <dd className="font-mono font-bold text-navy-900">
                    {environment.environmentMode}
                  </dd>
                </div>
                <div className="flex justify-between gap-2 border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">Simulated GPS Test Mode</dt>
                  <dd
                    className={`font-mono font-semibold ${
                      environment.allowSimulatedGps ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {environment.allowSimulatedGps ? 'Test-Only Local Mode' : 'Hard-Locked OFF'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Server Uptime</dt>
                  <dd className="font-mono text-navy-900 tabular-nums">
                    {environment.serverUptimeMinutes} min
                  </dd>
                </div>
              </dl>
              <p className="mt-3 text-[11px] text-slate-600">
                {environment.simulatedGpsBlockReason ??
                  'Non-production mode: Simulated GPS runs strictly in browser test preview memory and never writes simulated coordinates to production telemetry.'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs">
              <h3 className="text-sm font-bold text-navy-900">Mandatory Pilot Safety Rules</h3>
              <ul className="mt-3 space-y-2 text-slate-700 list-disc pl-4">
                {workspace.safetyRules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: FEEDBACK & INCIDENTS */}
      {activeTab === 'feedback_incidents' && (
        <PilotFeedbackIncidentsTab
          feedback={workspace.feedback}
          incidents={workspace.incidents}
          officers={workspace.assignableOfficers}
          schemaPending={workspace.schemaPending}
          onDataChanged={(msg) => {
            setNotice(msg);
            void loadWorkspace(false);
          }}
        />
      )}

      {/* TAB 4: PILOT ANALYTICS (NEVER FABRICATED) */}
      {activeTab === 'analytics' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-700">
            <span className="font-semibold text-navy-900">{analytics.windowLabel}:</span> All
            metrics are computed strictly from verified PostgreSQL records. Whenever sample counts
            are zero or below statistical threshold, the metric explicitly displays{' '}
            <span className="font-mono font-semibold text-amber-800">Insufficient pilot data</span>.
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {analytics.metrics.map((m) => (
              <div key={m.key} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-semibold text-slate-600">{m.label}</p>
                {m.insufficientData || m.value === null ? (
                  <p className="mt-2 font-mono text-sm font-semibold text-amber-800">
                    Insufficient pilot data
                  </p>
                ) : (
                  <p className="mt-1.5 font-mono text-2xl font-bold text-navy-900 tabular-nums">
                    {m.value}
                    {m.unit === 'percent' ? '%' : m.unit === 'minutes' ? ' min' : ''}
                  </p>
                )}
                <p className="mt-2 text-[11px] text-slate-600">{m.statusNote}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-navy-900">
                Feedback Breakdown by Category
              </h3>
              <dl className="mt-3 divide-y divide-slate-100 text-xs">
                {analytics.feedbackByCategory.map((row) => (
                  <div key={row.category} className="flex justify-between py-2">
                    <dt className="text-slate-700">{row.category.replace(/_/g, ' ')}</dt>
                    <dd className="font-mono font-semibold text-navy-900 tabular-nums">
                      {row.count}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-navy-900">
                Incidents by Status
              </h3>
              <dl className="mt-3 divide-y divide-slate-100 text-xs">
                {analytics.incidentsByStatus.map((row) => (
                  <div key={row.status} className="flex justify-between py-2">
                    <dt className="capitalize text-slate-700">{row.status}</dt>
                    <dd className="font-mono font-semibold text-navy-900 tabular-nums">
                      {row.count}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: PILOT ACCEPTANCE CHECKLIST */}
      {activeTab === 'checklist' && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
            <div>
              <h3 className="text-sm font-bold text-navy-900">
                Vaijapur Depot Pilot Go-Live Acceptance Checklist
              </h3>
              <p className="text-xs text-slate-600">
                External authorization items cannot be marked completed without formal MSRTC approval notes by Corporation HQ.
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-navy-900 tabular-nums">
              {completedChecklistCount} / {checklist.length} Completed
            </span>
          </div>

          {checklistError && (
            <div
              role="alert"
              className="m-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              {checklistError}
            </div>
          )}

          <div className="divide-y divide-slate-200">
            {checklist.map((item) => (
              <div
                key={item.itemKey}
                className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-start lg:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-400 tabular-nums">
                      {String(item.displayOrder).padStart(2, '0')}
                    </span>
                    <p className="text-sm font-semibold text-navy-900">{item.title}</p>
                    {item.requiresExternalApproval && (
                      <span className="rounded bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
                        External MSRTC Approval Required
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-600">{item.description}</p>
                  <div className="mt-2">
                    <input
                      type="text"
                      disabled={
                        !workspace.permissions.canManageChecklist || workspace.schemaPending
                      }
                      value={checklistNotesDraft[item.itemKey] ?? ''}
                      onChange={(e) =>
                        setChecklistNotesDraft((prev) => ({
                          ...prev,
                          [item.itemKey]: e.target.value,
                        }))
                      }
                      placeholder="Verification evidence or approval circular reference…"
                      className="min-h-9 w-full rounded-lg border border-slate-300 px-3 text-xs disabled:bg-slate-50"
                    />
                  </div>
                  {item.updatedAt && (
                    <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                      Updated {formatDateTime(item.updatedAt)}
                      {item.updatedByName ? ` by ${item.updatedByName}` : ''}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <select
                    aria-label={`Status for ${item.title}`}
                    disabled={
                      !workspace.permissions.canManageChecklist ||
                      workspace.schemaPending ||
                      savingChecklistKey === item.itemKey
                    }
                    value={item.status}
                    onChange={(e) =>
                      void handleUpdateChecklist(
                        item.itemKey,
                        e.target.value as PilotChecklistStatus
                      )
                    }
                    className={`min-h-9 rounded-lg border px-3 font-mono text-xs font-semibold ${
                      item.status === 'completed'
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : item.status === 'blocked'
                          ? 'border-red-300 bg-red-50 text-red-900'
                          : item.status === 'in_progress'
                            ? 'border-blue-300 bg-blue-50 text-navy-900'
                            : 'border-slate-300 bg-white text-slate-800'
                    }`}
                  >
                    <option value="pending">pending</option>
                    <option value="in_progress">in_progress</option>
                    <option value="completed">completed</option>
                    <option value="blocked">blocked</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 6: BACKUP, RECOVERY & DATA RETENTION */}
      {activeTab === 'backup_retention' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-xs">
            <h3 className="text-sm font-bold text-navy-900">
              Backup, Recovery &amp; Non-Deletion Governance Policy
            </h3>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 font-medium text-emerald-900">
              Hard Retention Safeguard Active: Historical trip records and passenger booking
              records are NEVER deleted during routine maintenance (`never_purge_historical_records = true`).
            </div>
            <dl className="divide-y divide-slate-100">
              <div className="py-2.5">
                <dt className="font-semibold text-navy-900">Database Backup Schedule</dt>
                <dd className="mt-1 text-slate-700">{config.backupScheduleDescription}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-slate-600">Recovery Time Objective (RTO)</dt>
                <dd className="font-mono font-semibold text-navy-900 tabular-nums">
                  {config.recoveryRtoMinutes} minutes
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-slate-600">Recovery Point Objective (RPO)</dt>
                <dd className="font-mono font-semibold text-navy-900 tabular-nums">
                  {config.recoveryRpoMinutes} minutes
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-slate-600">Historical Trips Retention (Archive Floor)</dt>
                <dd className="font-mono font-semibold text-navy-900 tabular-nums">
                  {config.retentionTripsDays} days (Never auto-deleted)
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-slate-600">Passenger Bookings Retention (Archive Floor)</dt>
                <dd className="font-mono font-semibold text-navy-900 tabular-nums">
                  {config.retentionBookingsDays} days (Never auto-deleted)
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-slate-600">Operational &amp; Error Logs Retention</dt>
                <dd className="font-mono font-semibold text-navy-900 tabular-nums">
                  {config.retentionLogsDays} days
                </dd>
              </div>
            </dl>

            {workspace.permissions.canVerifyBackup && (
              <div className="space-y-2 border-t border-slate-200 pt-4">
                <label className="block font-semibold text-navy-900">
                  Log Verified Backup / Recovery Drill
                </label>
                <input
                  type="text"
                  maxLength={300}
                  disabled={workspace.schemaPending}
                  value={backupNote}
                  onChange={(e) => setBackupNote(e.target.value)}
                  placeholder="e.g., Verified Supabase daily snapshot & staging restore drill"
                  className="min-h-10 w-full rounded-lg border border-slate-300 px-3"
                />
                <button
                  type="button"
                  disabled={isVerifyingBackup || workspace.schemaPending}
                  onClick={() => void handleRecordBackupCheck()}
                  className="min-h-9 rounded-lg bg-navy-900 px-4 font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
                >
                  {isVerifyingBackup ? 'Recording…' : 'Record Backup Verification'}
                </button>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs">
            <h3 className="text-sm font-bold text-navy-900">Recent Backup Verification History</h3>
            <p className="mt-1 text-slate-600">
              Audit-logged verification events confirming snapshot integrity before and during the Vaijapur Depot pilot.
            </p>
            {workspace.recentBackupEvents.length === 0 ? (
              <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-center text-slate-600">
                No backup verification drill has been logged yet. Run a Supabase snapshot check and log it before pilot go-live.
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100">
                {workspace.recentBackupEvents.map((ev) => (
                  <li key={ev.id} className="py-3">
                    <p className="font-medium text-navy-900">{ev.message}</p>
                    <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatDateTime(ev.createdAt)} · {ev.environmentMode}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
