import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  Info,
  MapPinOff,
  Radio,
  RefreshCw,
  Search,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { DivisionGpsState } from '../../types/division';
import { DepotOpsGpsMonitorView, DepotOpsSnapshot } from '../../types/depotOperations';
import {
  EmptyStateBlock,
  formatDateTime,
  formatIsoDate,
  ModalShell,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';
import { StaffLiveEtaPanel } from '../live/StaffLiveEtaPanel';

interface DepotGpsMonitoringSectionProps {
  snapshot: DepotOpsSnapshot;
  isRefreshing: boolean;
  onRefresh: () => void;
}

function GpsStateLabel({ state }: { state: DivisionGpsState }) {
  if (state === 'live') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 whitespace-nowrap">
        <Wifi className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
        Live GPS
      </span>
    );
  }
  if (state === 'stale') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
        Stale GPS
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 whitespace-nowrap">
      <WifiOff className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
      GPS Unavailable
    </span>
  );
}

export function DepotGpsMonitoringSection({
  snapshot,
  isRefreshing,
  onRefresh,
}: DepotGpsMonitoringSectionProps) {
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | DivisionGpsState>('all');
  const [selectedMonitor, setSelectedMonitor] = useState<DepotOpsGpsMonitorView | null>(null);

  const liveCount = snapshot.gpsMonitors.filter((m) => m.gpsState === 'live').length;
  const staleCount = snapshot.gpsMonitors.filter((m) => m.gpsState === 'stale').length;
  const unavailableCount = snapshot.gpsMonitors.filter((m) => m.gpsState === 'unavailable').length;

  const filteredMonitors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.gpsMonitors.filter((item) => {
      if (stateFilter !== 'all' && item.gpsState !== stateFilter) return false;
      if (!q) return true;
      return (
        item.busRegistrationNumber.toLowerCase().includes(q) ||
        (item.tripCode ?? '').toLowerCase().includes(q) ||
        (item.routeName ?? '').toLowerCase().includes(q) ||
        (item.routeCode ?? '').toLowerCase().includes(q)
      );
    });
  }, [snapshot.gpsMonitors, search, stateFilter]);

  const selectedRouteStops = useMemo(() => {
    if (!selectedMonitor?.routeCode) return [];
    const route = snapshot.routes.find((r) => r.route_code === selectedMonitor.routeCode);
    return route?.stops ?? [];
  }, [selectedMonitor, snapshot.routes]);

  return (
    <div className="space-y-5">
      <SectionHeader
        title="GPS Monitoring"
        subtitle="Monitor real vehicle location telemetry for active depot buses and trips. Coordinates are never simulated when GPS feeds are offline."
        action={
          <button
            type="button"
            disabled={isRefreshing}
            onClick={onRefresh}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Check Telemetry
          </button>
        }
      />

      {/* Phase 8 Live ETA, Delay Detection & Route Progress */}
      <StaffLiveEtaPanel
        scopeLabel={snapshot.depot?.name ?? 'Depot Operations'}
        depotId={snapshot.depot?.id ?? null}
        trips={snapshot.trips}
        routes={snapshot.routes}
        busStands={snapshot.busStands}
        todayIsoDate={snapshot.todayIsoDate}
        canConfirmStopEvents={snapshot.permissions.canManageTrips}
      />

      {/* Explicit Telemetry Honesty Banner */}
      <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-navy-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" aria-hidden="true" />
        <div>
          <p className="font-semibold">Live Telemetry Integrity Notice</p>
          <p className="mt-0.5 text-slate-700">
            This depot monitor distinguishes between <strong>Live GPS</strong> (verified recent
            driver mobile GPS), <strong>Stale GPS</strong> (outdated reading), and{' '}
            <strong>GPS Unavailable</strong> (no active feed). Stale or missing vehicle GPS is
            never simulated or displayed as live coordinates.
          </p>
        </div>
      </div>

      {/* Telemetry State Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-600">Monitored Depot Vehicles</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-navy-900 tabular-nums">
            {snapshot.gpsMonitors.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
            <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
            Live GPS
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-emerald-800 tabular-nums">
            {liveCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            Stale GPS
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-amber-800 tabular-nums">
            {staleCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            GPS Unavailable
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-700 tabular-nums">
            {unavailableCount}
          </p>
        </div>
      </div>

      {/* Search & Filter */}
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
              placeholder="Search bus number, trip ID, or route…"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-navy-700 focus:outline-none"
            />
          </div>

          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value as 'all' | DivisionGpsState)}
            aria-label="Filter by GPS telemetry status"
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-navy-700 focus:outline-none"
          >
            <option value="all">All GPS States</option>
            <option value="live">Live GPS Only</option>
            <option value="stale">Stale GPS Only</option>
            <option value="unavailable">GPS Unavailable Only</option>
          </select>
        </div>
      </div>

      {/* GPS Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <p className="flex items-center gap-2 text-xs font-semibold text-navy-900">
            <Radio className="h-4 w-4 text-navy-800" aria-hidden="true" />
            Active Depot Buses &amp; Trips Telemetry ({filteredMonitors.length})
          </p>
        </div>

        {filteredMonitors.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title="No active buses or trips to monitor"
              description="Active depot buses and live trips will appear here automatically once registered and scheduled."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Bus Number</th>
                  <th className="px-4 py-3">Trip ID</th>
                  <th className="px-4 py-3">Route</th>
                  <th className="px-4 py-3">Last Known Location</th>
                  <th className="px-4 py-3">Last Update Time</th>
                  <th className="px-4 py-3">GPS Status</th>
                  <th className="px-4 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMonitors.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 align-top font-mono text-xs font-bold text-navy-900 whitespace-nowrap">
                      {item.busRegistrationNumber}
                    </td>
                    <td className="px-4 py-3 align-top">
                      {item.tripCode ? (
                        <div>
                          <p className="font-mono text-xs font-semibold text-navy-900">
                            {item.tripCode}
                          </p>
                          {item.tripStatus && (
                            <div className="mt-0.5">
                              <StatusText status={item.tripStatus} />
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-500">No Active Trip</span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top">
                      {item.routeName ? (
                        <div>
                          <p className="text-xs font-semibold text-navy-900">{item.routeName}</p>
                          <p className="font-mono text-[11px] text-slate-500">{item.routeCode}</p>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-500">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-slate-600">
                      {item.lastKnownLocation ? (
                        <span className="font-medium text-slate-800">{item.lastKnownLocation}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <MapPinOff className="h-3.5 w-3.5" aria-hidden="true" />
                          Location unavailable
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-xs text-slate-600 whitespace-nowrap">
                      {item.lastUpdateTime ? formatDateTime(item.lastUpdateTime) : '—'}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <GpsStateLabel state={item.gpsState} />
                    </td>
                    <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedMonitor(item)}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Telemetry Inspection Modal */}
      {selectedMonitor && (
        <ModalShell
          title={`Telemetry Diagnostics — ${selectedMonitor.busRegistrationNumber}`}
          subtitle={
            selectedMonitor.tripCode
              ? `Trip ${selectedMonitor.tripCode} · ${selectedMonitor.routeName ?? 'Route'}`
              : 'Active depot vehicle (not currently on an en-route trip)'
          }
          onClose={() => setSelectedMonitor(null)}
          maxWidthClass="max-w-lg"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  GPS Status
                </p>
                <div className="mt-1">
                  <GpsStateLabel state={selectedMonitor.gpsState} />
                </div>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Service Date
                </p>
                <p className="mt-1 font-mono font-semibold text-navy-900">
                  {selectedMonitor.journeyDate ? formatIsoDate(selectedMonitor.journeyDate) : '—'}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Diagnostic Status
                </p>
                <p className="mt-1 text-slate-700">{selectedMonitor.gpsReason}</p>
              </div>
            </div>

            {selectedRouteStops.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-navy-900 mb-2">
                  Official Scheduled Route Stops ({selectedRouteStops.length})
                </p>
                <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {selectedRouteStops.map((stop) => (
                    <li
                      key={stop.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-navy-900">
                        <span className="mr-2 font-mono text-slate-500">
                          {stop.stop_sequence}.
                        </span>
                        {stop.standName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        +{stop.scheduled_offset_minutes} min · {stop.distance_from_origin_km} km
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            <div className="flex justify-end border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={() => setSelectedMonitor(null)}
                className="min-h-9 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-navy-900 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
}
