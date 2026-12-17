import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  History,
  Info,
  Loader2,
  Search,
  Wrench,
} from 'lucide-react';
import { BusOperationalStatus } from '../../types/database';
import { DepotManagerSnapshot } from '../../types/depotManager';
import { updateManagedDepotBusStatus } from '../../services/depotManagerService';
import {
  EmptyStateBlock,
  formatDateTime,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DepotManagerMaintenanceSectionProps {
  snapshot: DepotManagerSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
}

export function DepotManagerMaintenanceSection({
  snapshot,
  onDataChanged,
}: DepotManagerMaintenanceSectionProps) {
  const [viewMode, setViewMode] = useState<'maintenance' | 'ready' | 'all'>('maintenance');
  const [search, setSearch] = useState('');
  const [updatingBusId, setUpdatingBusId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const canManageBuses = snapshot.permissions.canManageBuses && Boolean(snapshot.depot?.id);

  const maintenanceBuses = useMemo(
    () =>
      snapshot.buses.filter(
        (b) =>
          b.operational_status === 'maintenance' || b.operational_status === 'out_of_service'
      ),
    [snapshot.buses]
  );

  const readyBuses = useMemo(
    () => snapshot.buses.filter((b) => b.operational_status === 'active'),
    [snapshot.buses]
  );

  const displayedBuses = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base =
      viewMode === 'maintenance'
        ? maintenanceBuses
        : viewMode === 'ready'
        ? readyBuses
        : snapshot.buses;
    if (!q) return base;
    return base.filter(
      (b) =>
        b.registration_number.toLowerCase().includes(q) ||
        b.busTypeName.toLowerCase().includes(q) ||
        b.busTypeCode.toLowerCase().includes(q)
    );
  }, [viewMode, maintenanceBuses, readyBuses, snapshot.buses, search]);

  const handleStatusChange = async (
    busId: string,
    regNumber: string,
    nextStatus: BusOperationalStatus
  ) => {
    if (!snapshot.depot?.id || !canManageBuses) return;
    setUpdatingBusId(busId);
    setActionError(null);
    try {
      await updateManagedDepotBusStatus(snapshot.depot.id, busId, nextStatus);
      await onDataChanged(
        `Updated bus ${regNumber} maintenance status to ${nextStatus.replace(/_/g, ' ')}.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to update vehicle maintenance status.'
      );
    } finally {
      setUpdatingBusId(null);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Maintenance Monitoring"
        subtitle="Review buses under workshop maintenance, inspect depot maintenance audit history, and verify vehicles ready for passenger service."
      />

      {actionError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Maintenance Overview Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
            Under Maintenance
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-amber-800 tabular-nums">
            {snapshot.metrics.maintenanceBuses}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-red-700">
            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
            Inactive / Out of Service
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-red-700 tabular-nums">
            {snapshot.metrics.inactiveBuses}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Buses Ready for Service
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-emerald-800 tabular-nums">
            {snapshot.metrics.activeBuses}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-navy-900">
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            Audit History Entries
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-navy-900 tabular-nums">
            {snapshot.maintenanceHistory.length}
          </p>
        </div>
      </div>

      {/* Schema Transparency Note */}
      <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" aria-hidden="true" />
        <p>
          Operational status and update timestamps are sourced directly from{' '}
          <code className="font-mono text-[11px]">public.buses</code> and depot audit trails from{' '}
          <code className="font-mono text-[11px]">public.audit_logs</code>. Detailed free-text
          workshop defect reports are not stored in the current bus schema and are never fabricated.
        </p>
      </div>

      {/* Filter Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 min-w-0">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search registration number or bus category…"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
            />
          </div>

          <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setViewMode('maintenance')}
              className={`rounded-md px-3 py-1.5 transition-colors ${
                viewMode === 'maintenance'
                  ? 'bg-navy-900 text-white'
                  : 'text-slate-700 hover:text-navy-900'
              }`}
            >
              Under Maintenance ({maintenanceBuses.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('ready')}
              className={`rounded-md px-3 py-1.5 transition-colors ${
                viewMode === 'ready'
                  ? 'bg-navy-900 text-white'
                  : 'text-slate-700 hover:text-navy-900'
              }`}
            >
              Ready for Service ({readyBuses.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`rounded-md px-3 py-1.5 transition-colors ${
                viewMode === 'all'
                  ? 'bg-navy-900 text-white'
                  : 'text-slate-700 hover:text-navy-900'
              }`}
            >
              All Depot Buses ({snapshot.buses.length})
            </button>
          </div>
        </div>
      </div>

      {/* Buses Maintenance Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
          <p className="text-xs font-semibold text-navy-900">
            Vehicle Maintenance &amp; Service Readiness ({displayedBuses.length})
          </p>
        </div>

        {displayedBuses.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                viewMode === 'maintenance'
                  ? 'No buses currently under maintenance or out of service'
                  : 'No matching depot buses'
              }
              description={
                viewMode === 'maintenance'
                  ? 'Switch to "Ready for Service" or "All Depot Buses" to inspect roadworthy vehicles or place a vehicle into maintenance.'
                  : 'Clear your search filter to see all vehicles in this category.'
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Bus Registration</th>
                  <th className="px-4 py-3">Maintenance Status</th>
                  <th className="px-4 py-3">Reported Problem</th>
                  <th className="px-4 py-3">Last Updated</th>
                  <th className="px-4 py-3">Current Status</th>
                  <th className="px-4 py-3 text-right">Supervisory Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedBuses.map((bus) => {
                  const isUpdating = updatingBusId === bus.id;
                  const maintLabel =
                    bus.operational_status === 'maintenance'
                      ? 'Under Workshop Maintenance'
                      : bus.operational_status === 'out_of_service'
                      ? 'Out of Service (Hold)'
                      : bus.operational_status === 'retired'
                      ? 'Retired'
                      : 'Ready for Service';

                  return (
                    <tr key={bus.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 align-top">
                        <p className="font-mono text-xs font-bold text-navy-900">
                          {bus.registration_number}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {bus.busTypeName} · {bus.capacity} seats
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top text-xs font-medium text-slate-800">
                        {maintLabel}
                      </td>
                      <td className="px-4 py-3 align-top text-xs text-slate-500">
                        {bus.reportedIssue ?? 'Not recorded in current bus schema'}
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-xs text-slate-700 whitespace-nowrap">
                        {formatDateTime(bus.lastUpdatedAt)}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <StatusText status={bus.operational_status} />
                      </td>
                      <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                        {canManageBuses ? (
                          <div className="inline-flex items-center gap-1.5">
                            {isUpdating && (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin text-navy-700"
                                aria-hidden="true"
                              />
                            )}
                            {bus.operational_status !== 'maintenance' && (
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() =>
                                  void handleStatusChange(
                                    bus.id,
                                    bus.registration_number,
                                    'maintenance'
                                  )
                                }
                                className="inline-flex min-h-8 items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                              >
                                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                                Mark Maintenance
                              </button>
                            )}
                            {bus.operational_status !== 'active' && (
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() =>
                                  void handleStatusChange(
                                    bus.id,
                                    bus.registration_number,
                                    'active'
                                  )
                                }
                                className="inline-flex min-h-8 items-center gap-1 rounded-md bg-emerald-700 px-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Release to Service
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-500">Read-only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Maintenance History from Real Depot Audit Logs */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <p className="flex items-center gap-2 text-xs font-semibold text-navy-900">
            <History className="h-4 w-4 text-navy-800" aria-hidden="true" />
            Maintenance &amp; Fleet Audit History ({snapshot.maintenanceHistory.length})
          </p>
          <span className="text-[11px] text-slate-500">Source: public.audit_logs</span>
        </div>

        {snapshot.maintenanceHistory.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title="No maintenance history recorded in depot audit logs yet"
              description="Database audit log entries for depot bus maintenance events will appear here automatically when recorded."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Timestamp</th>
                  <th className="px-4 py-2.5">Event Action</th>
                  <th className="px-4 py-2.5">Recorded By</th>
                  <th className="px-4 py-2.5">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.maintenanceHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                      {formatDateTime(item.createdAt)}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-navy-900">
                      {item.action.replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">
                      {item.actorName ?? 'System / Officer'}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                      {Object.keys(item.details).length > 0
                        ? JSON.stringify(item.details)
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
