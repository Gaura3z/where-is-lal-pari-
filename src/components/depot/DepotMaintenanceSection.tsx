import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Info,
  Loader2,
  Search,
  Wrench,
} from 'lucide-react';
import { BusOperationalStatus } from '../../types/database';
import { DepotOpsSnapshot } from '../../types/depotOperations';
import { setDepotBusStatus } from '../../services/depotOperationsService';
import {
  EmptyStateBlock,
  formatDateTime,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DepotMaintenanceSectionProps {
  snapshot: DepotOpsSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
}

export function DepotMaintenanceSection({
  snapshot,
  onDataChanged,
}: DepotMaintenanceSectionProps) {
  const [viewFilter, setViewFilter] = useState<'maintenance_queue' | 'all' | 'active'>(
    'maintenance_queue'
  );
  const [search, setSearch] = useState('');
  const [updatingBusId, setUpdatingBusId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const canManageBuses = snapshot.permissions.canManageBuses && Boolean(snapshot.depot?.id);

  const counts = useMemo(() => {
    let maintenance = 0;
    let outOfService = 0;
    let active = 0;
    let retired = 0;
    for (const bus of snapshot.buses) {
      if (bus.operational_status === 'maintenance') maintenance += 1;
      else if (bus.operational_status === 'out_of_service') outOfService += 1;
      else if (bus.operational_status === 'active') active += 1;
      else if (bus.operational_status === 'retired') retired += 1;
    }
    return { maintenance, outOfService, active, retired };
  }, [snapshot.buses]);

  const filteredBuses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.buses.filter((bus) => {
      if (
        viewFilter === 'maintenance_queue' &&
        bus.operational_status !== 'maintenance' &&
        bus.operational_status !== 'out_of_service'
      ) {
        return false;
      }
      if (viewFilter === 'active' && bus.operational_status !== 'active') return false;
      if (!q) return true;
      return (
        bus.registration_number.toLowerCase().includes(q) ||
        bus.busTypeName.toLowerCase().includes(q) ||
        bus.busTypeCode.toLowerCase().includes(q)
      );
    });
  }, [snapshot.buses, viewFilter, search]);

  const handleStatusChange = async (
    busId: string,
    regNumber: string,
    nextStatus: BusOperationalStatus
  ) => {
    if (!snapshot.depot?.id) return;
    setUpdatingBusId(busId);
    setActionError(null);
    try {
      await setDepotBusStatus(snapshot.depot.id, busId, nextStatus);
      await onDataChanged(
        `Updated vehicle ${regNumber} maintenance status to ${nextStatus.replace(/_/g, ' ')}.`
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
        title="Maintenance Management"
        subtitle="Track depot vehicles under workshop maintenance or out of service, and transition roadworthy buses back to active duty."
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

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
            Under Maintenance
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-amber-800 tabular-nums">
            {counts.maintenance}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-red-700">
            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
            Out of Service
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-red-700 tabular-nums">
            {counts.outOfService}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Active / Roadworthy
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-emerald-800 tabular-nums">
            {counts.active}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-600">Retired Fleet</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-700 tabular-nums">
            {counts.retired}
          </p>
        </div>
      </div>

      {/* Schema Transparency Note */}
      <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" aria-hidden="true" />
        <p>
          Maintenance status and last status-change timestamps are persisted in{' '}
          <code className="font-mono text-[11px]">public.buses</code>. Detailed workshop job-card
          notes are not stored in the current bus schema and are shown as{' '}
          <strong>Not recorded in bus schema</strong> rather than simulated.
        </p>
      </div>

      {/* Filters */}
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
              placeholder="Search registration number or bus type…"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-navy-700 focus:outline-none"
            />
          </div>

          <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setViewFilter('maintenance_queue')}
              className={`rounded-md px-3 py-1.5 transition-colors ${
                viewFilter === 'maintenance_queue'
                  ? 'bg-navy-900 text-white'
                  : 'text-slate-700 hover:text-navy-900'
              }`}
            >
              Maintenance &amp; Out of Service ({counts.maintenance + counts.outOfService})
            </button>
            <button
              type="button"
              onClick={() => setViewFilter('active')}
              className={`rounded-md px-3 py-1.5 transition-colors ${
                viewFilter === 'active'
                  ? 'bg-navy-900 text-white'
                  : 'text-slate-700 hover:text-navy-900'
              }`}
            >
              Active ({counts.active})
            </button>
            <button
              type="button"
              onClick={() => setViewFilter('all')}
              className={`rounded-md px-3 py-1.5 transition-colors ${
                viewFilter === 'all'
                  ? 'bg-navy-900 text-white'
                  : 'text-slate-700 hover:text-navy-900'
              }`}
            >
              All Depot Buses ({snapshot.buses.length})
            </button>
          </div>
        </div>
      </div>

      {/* Maintenance Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <p className="text-xs font-semibold text-navy-900">
            Depot Workshop &amp; Fleet Readiness ({filteredBuses.length})
          </p>
        </div>

        {filteredBuses.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                viewFilter === 'maintenance_queue'
                  ? 'No buses currently under maintenance or out of service'
                  : 'No depot vehicles match your search'
              }
              description={
                viewFilter === 'maintenance_queue'
                  ? 'All active vehicles are available for trip scheduling. Switch to "All Depot Buses" to log a vehicle into maintenance.'
                  : 'Clear your search filter to view all vehicles registered to this depot.'
              }
              action={
                viewFilter === 'maintenance_queue' ? (
                  <button
                    type="button"
                    onClick={() => setViewFilter('all')}
                    className="inline-flex min-h-9 items-center rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
                  >
                    View All Depot Buses
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Bus Registration Number</th>
                  <th className="px-4 py-3">Maintenance Status</th>
                  <th className="px-4 py-3">Reported Issue</th>
                  <th className="px-4 py-3">Maintenance Date</th>
                  <th className="px-4 py-3">Current Status</th>
                  <th className="px-4 py-3 text-right">Maintenance Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBuses.map((bus) => {
                  const isUpdating = updatingBusId === bus.id;
                  const maintLabel =
                    bus.operational_status === 'maintenance'
                      ? 'In Workshop Maintenance'
                      : bus.operational_status === 'out_of_service'
                      ? 'Out of Service (Hold)'
                      : bus.operational_status === 'retired'
                      ? 'Decommissioned / Retired'
                      : 'Roadworthy (No Active Hold)';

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
                        {bus.reportedIssue ?? 'Not recorded in bus schema'}
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-xs text-slate-700 whitespace-nowrap">
                        {bus.maintenanceDate ? formatDateTime(bus.maintenanceDate) : '—'}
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
                                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                              >
                                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                                Mark Maintenance
                              </button>
                            )}
                            {bus.operational_status !== 'out_of_service' && (
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() =>
                                  void handleStatusChange(
                                    bus.id,
                                    bus.registration_number,
                                    'out_of_service'
                                  )
                                }
                                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50"
                              >
                                Out of Service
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
                                className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-emerald-700 px-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Return to Active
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
    </div>
  );
}
