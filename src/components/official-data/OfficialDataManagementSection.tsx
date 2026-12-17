import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bus,
  CalendarClock,
  CheckCircle2,
  CloudOff,
  Database,
  Download,
  FileSpreadsheet,
  History,
  Info,
  Loader2,
  MapPin,
  RefreshCw,
  Route as RouteIcon,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { StaffProfile } from '../../types/auth';
import { DatabaseStaffRole } from '../../types/staff';
import {
  BusRecord,
  BusStandRecord,
  BusTypeRecord,
  DepotRecord,
  DivisionRecord,
  RouteRecord,
  TripRecord,
} from '../../types/database';
import {
  OfficialDatasetKind,
  OfficialDatasetValidationResult,
  OfficialDataWorkspaceSnapshot,
  OfficialImportBatchType,
  ParsedOfficialImportRow,
  ServiceTimetableView,
} from '../../types/officialData';
import {
  getOfficialCsvTemplate,
  OfficialValidationContext,
  parseExcelOrCsvFile,
  validateOfficialDatasetRows,
} from '../../services/officialDataValidator';
import {
  commitOfficialDatasetImport,
  createDailyTripFromTimetable,
  fetchOfficialDataWorkspaceSnapshot,
  triggerOfficialApiSync,
} from '../../services/officialDataService';
import { getLocalTodayIsoDate } from '../../services/corporationService';
import {
  EmptyStateBlock,
  formatDateTime,
  ModalShell,
  SectionHeader,
} from '../corporation/corporationUi';

interface OfficialDataManagementSectionProps {
  profile: StaffProfile;
  scopeTitle: string;
  divisions: DivisionRecord[];
  depots: DepotRecord[];
  busTypes: BusTypeRecord[];
  buses: BusRecord[];
  busStands: BusStandRecord[];
  routes: RouteRecord[];
  trips: TripRecord[];
  onParentDataChanged?: (notice: string) => Promise<void> | void;
}

const DATASET_LABELS: Record<OfficialDatasetKind, string> = {
  depots: 'MSRTC Depots (Corporation Only)',
  bus_stands: 'Bus Stands & GPS Coordinates',
  buses: 'Bus Fleet Registration Numbers',
  routes: 'Routes & Ordered Bus Stop Sequences',
  timetables: 'Verified Service Timetables & Operating Days',
  daily_trips: 'Daily Bus Trip Assignments',
};

export function OfficialDataManagementSection({
  profile,
  scopeTitle,
  divisions,
  depots,
  busTypes,
  buses,
  busStands,
  routes,
  trips,
  onParentDataChanged,
}: OfficialDataManagementSectionProps) {
  const isCorporation = profile.databaseRole === DatabaseStaffRole.Corporation;
  const isDepotOfficer =
    profile.databaseRole === DatabaseStaffRole.DepotManager ||
    profile.databaseRole === DatabaseStaffRole.DepotOperations;

  const assignedDepot = useMemo(
    () => (profile.depotId ? depots.find((d) => d.id === profile.depotId) ?? null : null),
    [depots, profile.depotId]
  );

  const [workspace, setWorkspace] = useState<OfficialDataWorkspaceSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  // Sync state
  const [isSyncingApi, setIsSyncingApi] = useState<boolean>(false);

  // Import state
  const [datasetKind, setDatasetKind] = useState<OfficialDatasetKind>('timetables');
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [selectedBatchType, setSelectedBatchType] =
    useState<OfficialImportBatchType>('csv_import');
  const [validationResult, setValidationResult] =
    useState<OfficialDatasetValidationResult<ParsedOfficialImportRow> | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState<boolean>(false);
  const [isCommitting, setIsCommitting] = useState<boolean>(false);

  // Daily trip assignment modal state
  const [assignTimetable, setAssignTimetable] = useState<ServiceTimetableView | null>(
    null
  );
  const [assignDate, setAssignDate] = useState<string>(getLocalTodayIsoDate);
  const [assignBusId, setAssignBusId] = useState<string>('');
  const [assignTripCode, setAssignTripCode] = useState<string>('');
  const [assignNotes, setAssignNotes] = useState<string>('');
  const [isAssigningTrip, setIsAssigningTrip] = useState<boolean>(false);
  const [assignError, setAssignError] = useState<string | null>(null);

  // Batch detail modal
  const [inspectBatchId, setInspectBatchId] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const next = await fetchOfficialDataWorkspaceSnapshot(profile);
      setWorkspace(next);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to load Official MSRTC Data workspace.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const validationContext = useMemo<OfficialValidationContext>(() => {
    return {
      allowedDepotCode: isDepotOfficer ? assignedDepot?.code ?? null : null,
      existingDivisionCodes: new Set(divisions.map((d) => d.code.toUpperCase())),
      existingDepotCodes: new Set(depots.map((d) => d.code.toUpperCase())),
      existingBusTypeCodes: new Set(busTypes.map((bt) => bt.code.toUpperCase())),
      existingBusRegistrations: new Set(
        buses.map((b) => b.registration_number.toUpperCase())
      ),
      existingBusStandCodes: new Set(busStands.map((s) => s.code.toUpperCase())),
      existingRouteCodes: new Set(routes.map((r) => r.route_code.toUpperCase())),
      existingTimetableCodes: new Set(
        (workspace?.timetables ?? []).map((t) => t.timetable_code.toUpperCase())
      ),
      existingTripCodes: new Set(trips.map((t) => t.trip_code.toUpperCase())),
    };
  }, [
    isDepotOfficer,
    assignedDepot,
    divisions,
    depots,
    busTypes,
    buses,
    busStands,
    routes,
    trips,
    workspace?.timetables,
  ]);

  const availableDatasets: OfficialDatasetKind[] = isCorporation
    ? ['depots', 'bus_stands', 'buses', 'routes', 'timetables', 'daily_trips']
    : ['bus_stands', 'buses', 'routes', 'timetables', 'daily_trips'];

  function handleDownloadTemplate() {
    const tpl = getOfficialCsvTemplate(datasetKind);
    const blob = new Blob([tpl.content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = tpl.fileName;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setParseError(null);
    setActionBanner(null);
    setConfirmOverwrite(false);
    setSelectedFileName(file.name);

    try {
      const parsed = await parseExcelOrCsvFile(file);
      setSelectedBatchType(parsed.batchType);
      const validation = validateOfficialDatasetRows(
        datasetKind,
        parsed.rows,
        validationContext
      );
      setValidationResult(validation);
    } catch (err) {
      setValidationResult(null);
      setParseError(
        err instanceof Error
          ? err.message
          : 'Unable to read the selected CSV or Excel workbook.'
      );
    }
  }

  async function handleCommitImport() {
    if (!validationResult || validationResult.validRows.length === 0) {
      return;
    }
    setIsCommitting(true);
    setActionBanner(null);
    try {
      const result = await commitOfficialDatasetImport({
        profile,
        datasetKind,
        batchType: selectedBatchType,
        fileName: selectedFileName || `${datasetKind}_import.csv`,
        validRows: validationResult.validRows,
        validationErrors: validationResult.errors,
        totalRowsInFile: validationResult.totalRows,
        allowOverwrite: confirmOverwrite,
      });

      setActionBanner({
        tone: result.errorCount > 0 ? 'error' : 'success',
        text: result.summary,
      });
      setValidationResult(null);
      setSelectedFileName('');
      setConfirmOverwrite(false);
      await loadWorkspace();
      await onParentDataChanged?.(result.summary);
    } catch (err) {
      setActionBanner({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Import failed. Existing verified records were preserved.',
      });
    } finally {
      setIsCommitting(false);
    }
  }

  async function handleTriggerOfficialApiSync() {
    setIsSyncingApi(true);
    setActionBanner(null);
    try {
      const result = await triggerOfficialApiSync();
      setActionBanner({
        tone: result.ok ? 'success' : 'error',
        text: result.message,
      });
      await loadWorkspace();
    } catch (err) {
      setActionBanner({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to check official MSRTC API synchronization.',
      });
    } finally {
      setIsSyncingApi(false);
    }
  }

  function openAssignTripModal(tt: ServiceTimetableView) {
    const today = getLocalTodayIsoDate();
    const compactDate = today.replace(/-/g, '');
    setAssignTimetable(tt);
    setAssignDate(today);
    setAssignBusId('');
    setAssignTripCode(`${tt.timetable_code}-${compactDate}`);
    setAssignNotes('');
    setAssignError(null);
  }

  async function handleAssignDailyTripSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!assignTimetable) return;
    if (!assignTripCode.trim()) {
      setAssignError('Enter a unique Trip ID for this daily assignment.');
      return;
    }
    setIsAssigningTrip(true);
    setAssignError(null);
    try {
      await createDailyTripFromTimetable({
        timetable: assignTimetable,
        journeyDate: assignDate,
        busId: assignBusId || null,
        tripCode: assignTripCode,
        notes: assignNotes,
      });
      const msg = `Created daily trip ${assignTripCode.trim().toUpperCase()} for ${assignDate} from verified timetable ${assignTimetable.timetable_code}.`;
      setAssignTimetable(null);
      setActionBanner({ tone: 'success', text: msg });
      await onParentDataChanged?.(msg);
    } catch (err) {
      setAssignError(
        err instanceof Error
          ? err.message
          : 'Unable to save daily trip assignment.'
      );
    } finally {
      setIsAssigningTrip(false);
    }
  }

  const inspectBatch = useMemo(
    () =>
      inspectBatchId
        ? workspace?.importBatches.find((b) => b.id === inspectBatchId) ?? null
        : null,
    [inspectBatchId, workspace?.importBatches]
  );

  const eligibleBusesForAssign = useMemo(() => {
    if (!assignTimetable) return [];
    return buses.filter(
      (b) =>
        b.depot_id === assignTimetable.depot_id &&
        b.operational_status === 'active'
    );
  }, [assignTimetable, buses]);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Official MSRTC Data Management"
        subtitle={`${scopeTitle} — Manage authorized MSRTC data sources, verified CSV/Excel imports, service timetables, operating days, and daily bus trip assignments.`}
        action={
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            disabled={isLoading}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh Official Data
          </button>
        }
      />

      {/* Depot Scope Notice */}
      {isDepotOfficer && (
        <div className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-navy-900">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
          <p>
            <strong>Depot-Wise Data Scope Active:</strong> Your account is authorized strictly for{' '}
            <strong className="font-mono">
              {assignedDepot?.name ?? profile.depotName ?? 'Assigned Depot'} (
              {assignedDepot?.code ?? 'Scoped Depot'})
            </strong>
            . Any upload row referencing another MSRTC depot is automatically blocked by both
            validation and PostgreSQL Row Level Security.
          </p>
        </div>
      )}

      {workspace?.schemaPending && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-xs text-amber-950">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <p className="font-bold">Phase 9 Supabase Migration Required</p>
            <p className="mt-1">
              Apply{' '}
              <code className="font-mono">
                supabase/migrations/20261206000200_phase9_official_msrtc_data_and_timetables.sql
              </code>{' '}
              in Supabase to enable <code className="font-mono">official_data_sources</code>,{' '}
              <code className="font-mono">official_data_import_batches</code>, and{' '}
              <code className="font-mono">service_timetables</code>.
            </p>
          </div>
        </div>
      )}

      {actionBanner && (
        <div
          role={actionBanner.tone === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium ${
            actionBanner.tone === 'error'
              ? 'border-red-200 bg-red-50 text-red-900'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          {actionBanner.tone === 'error' ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
          ) : (
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
              aria-hidden="true"
            />
          )}
          <span>{actionBanner.text}</span>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800"
        >
          {loadError}
        </div>
      )}

      {/* Summary KPI Grid */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>API Source Status</span>
            <CloudOff className="h-4 w-4 text-slate-500" aria-hidden="true" />
          </p>
          <p className="mt-2 text-sm font-bold text-navy-900">
            {workspace?.apiServerStatus?.officialApiConfigured
              ? 'API Connected'
              : 'CSV / Excel Mode'}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {workspace?.apiServerStatus?.officialApiConfigured
              ? workspace.apiServerStatus.endpointHost
              : 'No public MSRTC API'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Last Sync / Import</span>
            <CalendarClock className="h-4 w-4 text-navy-800" aria-hidden="true" />
          </p>
          <p className="mt-2 font-mono text-xs font-bold text-navy-900 tabular-nums">
            {workspace?.totals.lastSuccessfulSyncAt
              ? formatDateTime(workspace.totals.lastSuccessfulSyncAt)
              : 'Not synced yet'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Total Buses</span>
            <Bus className="h-4 w-4 text-navy-800" aria-hidden="true" />
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-navy-900 tabular-nums">
            {workspace?.totals.totalBuses ?? buses.length}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Total Routes</span>
            <RouteIcon className="h-4 w-4 text-navy-800" aria-hidden="true" />
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-navy-900 tabular-nums">
            {workspace?.totals.totalRoutes ?? routes.length}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Bus Stands</span>
            <MapPin className="h-4 w-4 text-navy-800" aria-hidden="true" />
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-navy-900 tabular-nums">
            {workspace?.totals.totalBusStands ?? busStands.length}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Timetables</span>
            <Database className="h-4 w-4 text-navy-800" aria-hidden="true" />
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-navy-900 tabular-nums">
            {workspace?.totals.totalTimetables ?? 0}
          </p>
          {(workspace?.totals.totalFailedBatches ?? 0) > 0 && (
            <p className="mt-0.5 text-[11px] font-semibold text-red-700 tabular-nums">
              {workspace?.totals.totalFailedBatches} batch error(s)
            </p>
          )}
        </div>
      </div>

      {/* Official Data Source Registry Panel */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-navy-900">
              Authorized Official Data Sources &amp; Synchronization
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              MSRTC does not currently expose an open public transit API or GTFS dataset.
              External API credentials remain strictly server-side; verified CSV/Excel imports
              are active for authorized officers.
            </p>
          </div>
          {isCorporation && (
            <button
              type="button"
              disabled={isSyncingApi || workspace?.schemaPending}
              onClick={() => void handleTriggerOfficialApiSync()}
              className="inline-flex min-h-9 items-center gap-1.5 self-start rounded-lg bg-navy-900 px-3.5 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-60 sm:self-auto"
            >
              {isSyncingApi ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Check / Sync Official API
            </button>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {(workspace?.sources ?? []).length === 0 ? (
            <div className="col-span-full rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
              {workspace?.apiServerStatus?.statusMessage ??
                'Official MSRTC public API is not available. Apply Phase 9 migration to view registered data sources.'}
            </div>
          ) : (
            workspace?.sources.map((src) => (
              <div
                key={src.id}
                className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-navy-900">{src.source_name}</p>
                    <p className="text-[11px] text-slate-500">{src.provider_name}</p>
                  </div>
                  <span
                    className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                      src.status === 'connected'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : src.status === 'sync_failed'
                          ? 'border-red-200 bg-red-50 text-red-800'
                          : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {src.status.replace(/_/g, ' ')}
                  </span>
                </div>
                {src.notes && (
                  <p className="mt-2 leading-relaxed text-slate-600">{src.notes}</p>
                )}
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200 pt-2 text-[11px] text-slate-600 tabular-nums">
                  <span>
                    Last success:{' '}
                    <strong className="text-navy-900">
                      {src.last_successful_sync_at
                        ? formatDateTime(src.last_successful_sync_at)
                        : 'Never'}
                    </strong>
                  </span>
                  <span>
                    Records:{' '}
                    <strong className="text-navy-900">{src.records_synced_count}</strong>
                  </span>
                </div>
                {src.last_sync_error && (
                  <p className="mt-1.5 text-[11px] text-red-700">
                    Last sync note: {src.last_sync_error}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      {/* Verified CSV / Excel (.xlsx) Data Import & Validation Panel */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="border-b border-slate-200 pb-4">
          <h3 className="flex items-center gap-2 text-sm font-bold text-navy-900">
            <FileSpreadsheet className="h-4 w-4 text-navy-800" aria-hidden="true" />
            Verified CSV &amp; Excel (.xlsx) Import with Pre-Commit Validation
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Upload verified MSRTC schedules, routes, bus stands, buses, or daily trip
            assignments. Every row is validated for duplicates, depot scope, route sequence,
            and timetable timing before any database write occurs.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end">
          <div className="md:col-span-5">
            <label
              htmlFor="official-dataset-kind"
              className="block text-xs font-semibold text-navy-900"
            >
              Dataset Type
            </label>
            <select
              id="official-dataset-kind"
              value={datasetKind}
              onChange={(e) => {
                setDatasetKind(e.target.value as OfficialDatasetKind);
                setValidationResult(null);
                setParseError(null);
                setSelectedFileName('');
                setConfirmOverwrite(false);
              }}
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-navy-800"
            >
              {availableDatasets.map((kind) => (
                <option key={kind} value={kind}>
                  {DATASET_LABELS[kind]}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-navy-900 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download CSV Template
            </button>
          </div>

          <div className="md:col-span-4">
            <label className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-navy-800">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Select CSV or Excel (.xlsx)</span>
              <input
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => void handleFileSelect(e)}
                disabled={workspace?.schemaPending}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {parseError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
          >
            {parseError}
          </div>
        )}

        {validationResult && (
          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <p className="text-xs font-bold text-navy-900">
                  Pre-Import Validation Report — {selectedFileName}
                </p>
                <p className="text-[11px] text-slate-600 tabular-nums">
                  {validationResult.totalRows} row(s) inspected ·{' '}
                  <strong className="text-emerald-800">
                    {validationResult.validRows.length} valid
                  </strong>{' '}
                  ·{' '}
                  <strong className="text-red-700">
                    {validationResult.errors.length} error(s)
                  </strong>{' '}
                  ·{' '}
                  <strong className="text-amber-800">
                    {validationResult.existingConflictCount} existing record conflict(s)
                  </strong>
                </p>
              </div>
            </div>

            {/* Validation Errors List */}
            {validationResult.errors.length > 0 && (
              <div className="overflow-hidden rounded-lg border border-red-200 bg-white">
                <div className="border-b border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-900">
                  Validation Errors ({validationResult.errors.length}) — Invalid rows are
                  excluded and must be corrected in your spreadsheet
                </div>
                <div className="max-h-56 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Row</th>
                        <th className="px-3 py-2">Field</th>
                        <th className="px-3 py-2">Error Code</th>
                        <th className="px-3 py-2">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {validationResult.errors.slice(0, 50).map((issue, idx) => (
                        <tr key={`${issue.rowNumber}-${issue.field}-${idx}`}>
                          <td className="px-3 py-2 font-mono font-semibold text-red-700 tabular-nums">
                            {issue.rowNumber}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-700">
                            {issue.field}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-red-800">
                            {issue.code}
                          </td>
                          <td className="px-3 py-2 text-slate-700">{issue.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Existing Record Overwrite Confirmation Guard */}
            {validationResult.existingConflictCount > 0 && (
              <label className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                <input
                  type="checkbox"
                  checked={confirmOverwrite}
                  onChange={(e) => setConfirmOverwrite(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-400 text-navy-900"
                />
                <span>
                  <strong>Explicit Overwrite Confirmation Required:</strong>{' '}
                  {validationResult.existingConflictCount} row(s) match existing valid database
                  records. Leave unchecked to preserve and skip existing records, or check this
                  box to confirm overwriting them.
                </span>
              </label>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setValidationResult(null);
                  setSelectedFileName('');
                  setConfirmOverwrite(false);
                }}
                className="min-h-9 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  isCommitting ||
                  validationResult.validRows.length === 0 ||
                  workspace?.schemaPending
                }
                onClick={() => void handleCommitImport()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
              >
                {isCommitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Commit {validationResult.validRows.length} Valid Row(s)
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Verified Service Timetables & Daily Bus Assignment Section */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <h3 className="text-sm font-bold text-navy-900">
            Verified Service Timetables ({workspace?.timetables.length ?? 0})
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Recurring official timetables define route, departure/arrival times, and operating
            days. Assign a specific bus per operating date so each bus can serve different
            routes on different days while preserving historical trips.
          </p>
        </div>

        {(workspace?.timetables ?? []).length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title="No verified service timetables imported yet"
              description="Upload a validated Timetables CSV or Excel workbook above to publish verified MSRTC schedules and operating days to the Passenger Portal."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-white text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Timetable &amp; Service</th>
                  <th className="px-4 py-3">Route &amp; Depot</th>
                  <th className="px-4 py-3">Departure / Arrival</th>
                  <th className="px-4 py-3">Operating Days</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Daily Assignment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(workspace?.timetables ?? []).map((tt) => (
                  <tr key={tt.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3">
                      <p className="font-mono font-bold text-navy-900">
                        {tt.timetable_code}
                      </p>
                      <p className="text-slate-700">{tt.service_name}</p>
                      {tt.busTypeName && (
                        <p className="text-[11px] text-slate-500">{tt.busTypeName}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-navy-900">{tt.routeName}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {tt.routeCode} · {tt.depotName}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-800">
                      {tt.scheduled_departure_time.slice(0, 5)} →{' '}
                      {tt.scheduled_arrival_time.slice(0, 5)}
                      {tt.arrival_day_offset > 0 ? ` (+${tt.arrival_day_offset}d)` : ''}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-700">
                      {tt.operating_days.length === 7
                        ? 'Daily (Mon–Sun)'
                        : tt.operating_days.join(', ')}
                    </td>
                    <td className="px-4 py-3 capitalize font-semibold text-navy-900">
                      {tt.service_status}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openAssignTripModal(tt)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-navy-800 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-blue-50"
                      >
                        <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                        Assign Bus for Date
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Import History & Failed Synchronization Records */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-navy-900">
            <History className="h-4 w-4 text-navy-800" aria-hidden="true" />
            Import &amp; Synchronization History ({workspace?.importBatches.length ?? 0})
          </h3>
        </div>

        {(workspace?.importBatches ?? []).length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title="No import or synchronization runs recorded"
              description="Every validated CSV/Excel import and official API sync attempt will be audited here with full counts and validation error diagnostics."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-white text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Type &amp; Dataset</th>
                  <th className="px-4 py-3">File / Source</th>
                  <th className="px-4 py-3">Counts (Ins / Upd / Skip / Err)</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Errors</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(workspace?.importBatches ?? []).map((batch) => (
                  <tr key={batch.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 whitespace-nowrap tabular-nums">
                      {formatDateTime(batch.created_at)}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-navy-900 capitalize">
                        {batch.dataset_kind.replace(/_/g, ' ')}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {batch.batch_type.replace(/_/g, ' ')}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-700">
                      {batch.file_name ?? 'Server API Sync'}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-slate-700">
                      <span className="text-emerald-700">{batch.inserted_count}</span> /{' '}
                      <span className="text-navy-800">{batch.updated_count}</span> /{' '}
                      <span className="text-slate-500">{batch.skipped_count}</span> /{' '}
                      <span className={batch.error_count > 0 ? 'font-bold text-red-700' : ''}>
                        {batch.error_count}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          batch.status === 'completed'
                            ? 'text-emerald-700'
                            : batch.status === 'failed'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {batch.status === 'failed' && (
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {batch.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {batch.validation_errors.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setInspectBatchId(batch.id)}
                          className="rounded border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-100"
                        >
                          View {batch.validation_errors.length} Error(s)
                        </button>
                      ) : (
                        <span className="text-slate-400">None</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Daily Bus Assignment Modal */}
      {assignTimetable && (
        <ModalShell
          title={`Daily Bus Assignment — ${assignTimetable.timetable_code}`}
          subtitle={`${assignTimetable.routeName} · ${assignTimetable.depotName}`}
          onClose={() => setAssignTimetable(null)}
          maxWidthClass="max-w-lg"
        >
          <form onSubmit={(e) => void handleAssignDailyTripSubmit(e)} className="space-y-4">
            <p className="text-xs text-slate-600">
              Assign a bus for a specific operating date. The same bus registration number can
              be assigned to different routes on different dates without altering past trip
              history.
            </p>

            {assignError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                {assignError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Operating Date
                </label>
                <input
                  type="date"
                  required
                  value={assignDate}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    setAssignDate(nextDate);
                    setAssignTripCode(
                      `${assignTimetable.timetable_code}-${nextDate.replace(/-/g, '')}`
                    );
                  }}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-xs tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Unique Trip ID
                </label>
                <input
                  type="text"
                  required
                  value={assignTripCode}
                  onChange={(e) => setAssignTripCode(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">
                Assigned Bus Registration (Active Depot Fleet)
              </label>
              <select
                value={assignBusId}
                onChange={(e) => setAssignBusId(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="">Unassigned (assign vehicle later)</option>
                {eligibleBusesForAssign.map((bus) => (
                  <option key={bus.id} value={bus.id}>
                    {bus.registration_number} ({bus.capacity} seats)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">
                Operational Note (Optional)
              </label>
              <input
                type="text"
                value={assignNotes}
                onChange={(e) => setAssignNotes(e.target.value)}
                placeholder="e.g. Regular morning express assignment"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={() => setAssignTimetable(null)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isAssigningTrip}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
              >
                {isAssigningTrip && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save Daily Trip Assignment
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Batch Errors Modal */}
      {inspectBatch && (
        <ModalShell
          title={`Batch Diagnostics — ${inspectBatch.file_name ?? 'API Sync'}`}
          subtitle={`${inspectBatch.dataset_kind} · ${formatDateTime(inspectBatch.created_at)}`}
          onClose={() => setInspectBatchId(null)}
          maxWidthClass="max-w-2xl"
        >
          <div className="space-y-3 text-xs">
            {inspectBatch.summary && (
              <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-700">
                {inspectBatch.summary}
              </p>
            )}
            <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200">
              <table className="w-full text-left">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Row</th>
                    <th className="px-3 py-2">Field</th>
                    <th className="px-3 py-2">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inspectBatch.validation_errors.map((err, idx) => (
                    <tr key={`${err.rowNumber}-${idx}`}>
                      <td className="px-3 py-2 font-mono text-red-700">
                        {err.rowNumber}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-700">{err.field}</td>
                      <td className="px-3 py-2 text-slate-700">{err.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
}
