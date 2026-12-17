import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  Map as MapIcon,
  MapPinOff,
  Radio,
  RefreshCw,
  Search,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { DivisionGpsState } from '../../types/division';
import { DepotManagerGpsView, DepotManagerSnapshot } from '../../types/depotManager';
import {
  EmptyStateBlock,
  formatDateTime,
  formatIsoDate,
  ModalShell,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';
import { StaffLiveEtaPanel } from '../live/StaffLiveEtaPanel';

interface DepotManagerLiveBusSectionProps {
  snapshot: DepotManagerSnapshot;
  isRefreshing: boolean;
  onRefresh: () => void;
}

function GpsStatusIndicator({ state }: { state: DivisionGpsState }) {
  if (state === 'live') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 whitespace-nowrap">
        <Wifi className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
        Live
      </span>
    );
  }
  if (state === 'stale') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
        Stale
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 whitespace-nowrap">
      <WifiOff className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
      Unavailable
    </span>
  );
}

export function DepotManagerLiveBusSection({
  snapshot,
  isRefreshing,
  onRefresh,
}: DepotManagerLiveBusSectionProps) {
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | DivisionGpsState>('all');
  const [selectedBus, setSelectedBus] = useState<DepotManagerGpsView | null>(null);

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

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Live Bus Monitoring"
        subtitle="Real-time map and telemetry supervision for active depot buses. Live map pins render strictly when verified GPS coordinates exist; stale data is never shown as live."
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
            Refresh Telemetry
          </button>
        }
      />

      {/* Phase 8 Live ETA, Delay Detection & Route Progress */}
      <StaffLiveEtaPanel
        scopeLabel={snapshot.depot?.name ?? 'Assigned Depot'}
        depotId={snapshot.depot?.id ?? null}
        trips={snapshot.trips}
        routes={snapshot.routes}
        busStands={snapshot.busStands}
        todayIsoDate={snapshot.todayIsoDate}
        canConfirmStopEvents={snapshot.permissions.canManageTrips}
      />

      {/* Telemetry State Counters */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-600">Monitored Depot Buses</p>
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

      {/* Live Map Panel (Honest Empty Telemetry Canvas when no real GPS coordinates exist) */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <p className="flex items-center gap-2 text-xs font-semibold text-navy-900">
            <MapIcon className="h-4 w-4 text-navy-800" aria-hidden="true" />
            Depot Live Fleet Map — {snapshot.depot?.name ?? 'Assigned Depot'}
          </p>
          <span className="font-mono text-[11px] text-slate-500">
            {liveCount} live GPS signal{liveCount === 1 ? '' : 's'}
          </span>
        </div>

        <div className="flex flex-col items-center justify-center bg-slate-50/70 px-6 py-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500">
            <MapPinOff className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-bold text-navy-900">
            Live GPS Map Inactive — No Hardware Telemetry Stream Connected
          </p>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-600">
            Active depot buses will be plotted on this map automatically once real vehicle GPS
            coordinates are ingested into Supabase. To preserve operational accuracy, simulated pins
            and stale coordinates are never displayed as live vehicle positions.
          </p>
        </div>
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
              placeholder="Search bus registration number, current trip, or route…"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by GPS telemetry state"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value as 'all' | DivisionGpsState)}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-navy-800 focus:outline-none"
          >
            <option value="all">All GPS Statuses</option>
            <option value="live">Live Only</option>
            <option value="stale">Stale Only</option>
            <option value="unavailable">Unavailable Only</option>
          </select>
        </div>
      </div>

      {/* Live Telemetry Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <p className="flex items-center gap-2 text-xs font-semibold text-navy-900">
            <Radio className="h-4 w-4 text-navy-800" aria-hidden="true" />
            Active Depot Buses Telemetry Roster ({filteredMonitors.length})
          </p>
        </div>

        {filteredMonitors.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title="No active depot buses to display"
              description="Active depot buses and live services will appear here once vehicles are marked active or dispatched."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Bus Registration Number</th>
                  <th className="px-4 py-3">Current Trip</th>
                  <th className="px-4 py-3">Route</th>
                  <th className="px-4 py-3">Last Known Location</th>
                  <th className="px-4 py-3">Last GPS Update</th>
                  <th className="px-4 py-3">GPS Status</th>
                  <th className="px-4 py-3 text-right">Inspect</th>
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
                        <span className="text-xs text-slate-500">No active trip</span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top text-xs">
                      {item.routeName ? (
                        <div>
                          <p className="font-semibold text-navy-900">{item.routeName}</p>
                          <p className="font-mono text-[11px] text-slate-500">{item.routeCode}</p>
                        </div>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-slate-600">
                      {item.lastKnownLocation ?? 'Location unavailable'}
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-xs text-slate-600 whitespace-nowrap">
                      {item.lastGpsUpdate ? formatDateTime(item.lastGpsUpdate) : '—'}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <GpsStatusIndicator state={item.gpsState} />
                    </td>
                    <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedBus(item)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Telemetry Diagnostic Modal */}
      {selectedBus && (
        <ModalShell
          title={`GPS Telemetry — ${selectedBus.busRegistrationNumber}`}
          subtitle={
            selectedBus.tripCode
              ? `Trip ${selectedBus.tripCode} · ${selectedBus.routeName ?? 'Route'}`
              : 'Active depot vehicle'
          }
          onClose={() => setSelectedBus(null)}
          maxWidthClass="max-w-lg"
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div>
                <p className="text-[11px] font-semibold uppercase text-slate-500">GPS Status</p>
                <div className="mt-1">
                  <GpsStatusIndicator state={selectedBus.gpsState} />
                </div>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase text-slate-500">Service Date</p>
                <p className="mt-1 font-mono font-semibold text-navy-900">
                  {selectedBus.journeyDate ? formatIsoDate(selectedBus.journeyDate) : '—'}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-[11px] font-semibold uppercase text-slate-500">
                  Telemetry Diagnostics
                </p>
                <p className="mt-1 text-slate-700">{selectedBus.gpsReason}</p>
              </div>
            </div>

            {selectedBus.routeStops.length > 0 && (
              <div>
                <p className="mb-2 font-semibold text-navy-900">
                  Scheduled Route Stops ({selectedBus.routeStops.length})
                </p>
                <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {selectedBus.routeStops.map((stop) => (
                    <li
                      key={stop.id}
                      className="flex items-center justify-between gap-2 px-3 py-2"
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
          </div>
        </ModalShell>
      )}
    </div>
  );
}
