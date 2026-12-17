import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Eye,
  MapPinOff,
  Radio,
  RefreshCw,
  Satellite,
  Search,
} from 'lucide-react';
import {
  DivisionGpsState,
  DivisionLiveTripMonitorView,
  DivisionSnapshot,
} from '../../types/division';
import {
  EmptyStateBlock,
  formatDateTime,
  formatIsoDate,
  formatTimeOnly,
  ModalShell,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';
import { StaffLiveEtaPanel } from '../live/StaffLiveEtaPanel';

interface DivisionLiveOperationsSectionProps {
  snapshot: DivisionSnapshot;
  isRefreshing: boolean;
  onRefresh: () => void;
}

function GpsStateLabel({
  state,
  lat,
  lng,
  lastPingAt,
}: {
  state: DivisionGpsState;
  lat: number | null;
  lng: number | null;
  lastPingAt: string | null;
}) {
  if (state === 'live' && lat !== null && lng !== null) {
    return (
      <div className="text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
          <Satellite className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
          Live GPS
        </span>
        <p className="mt-0.5 font-mono text-[11px] text-slate-600 tabular-nums">
          {lat.toFixed(5)}, {lng.toFixed(5)}
        </p>
        {lastPingAt && (
          <p className="font-mono text-[10px] text-slate-500">{formatTimeOnly(lastPingAt)}</p>
        )}
      </div>
    );
  }

  if (state === 'stale' && lat !== null && lng !== null) {
    return (
      <div className="text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800">
          <Clock className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
          Stale GPS
        </span>
        <p className="mt-0.5 font-mono text-[11px] text-slate-600 tabular-nums">
          Last: {lat.toFixed(5)}, {lng.toFixed(5)}
        </p>
        {lastPingAt && (
          <p className="font-mono text-[10px] text-amber-700">
            Updated {formatDateTime(lastPingAt)}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="text-xs">
      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600">
        <MapPinOff className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
        GPS Unavailable
      </span>
      <p className="mt-0.5 text-[11px] text-slate-500">No telemetry feed connected</p>
    </div>
  );
}

export function DivisionLiveOperationsSection({
  snapshot,
  isRefreshing,
  onRefresh,
}: DivisionLiveOperationsSectionProps) {
  const [search, setSearch] = useState('');
  const [depotFilter, setDepotFilter] = useState('all');
  const [gpsFilter, setGpsFilter] = useState<'all' | DivisionGpsState>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active_only' | 'delayed_only'>('all');
  const [inspectItem, setInspectItem] = useState<DivisionLiveTripMonitorView | null>(null);

  const divisionName = snapshot.division?.name ?? 'Assigned Division';
  const monitors = snapshot.liveTripMonitors;

  const liveCount = monitors.filter((m) => m.gpsState === 'live').length;
  const staleCount = monitors.filter((m) => m.gpsState === 'stale').length;
  const unavailableCount = monitors.filter((m) => m.gpsState === 'unavailable').length;
  const delayedActiveCount = monitors.filter((m) => m.trip.trip_status === 'delayed').length;

  const filteredMonitors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return monitors.filter((item) => {
      if (depotFilter !== 'all' && item.trip.depot_id !== depotFilter) return false;
      if (gpsFilter !== 'all' && item.gpsState !== gpsFilter) return false;
      if (statusFilter === 'delayed_only' && item.trip.trip_status !== 'delayed') return false;
      if (
        statusFilter === 'active_only' &&
        !['boarding', 'departed', 'in_transit'].includes(item.trip.trip_status)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.trip.trip_code.toLowerCase().includes(q) ||
        item.trip.routeName.toLowerCase().includes(q) ||
        item.trip.depotName.toLowerCase().includes(q) ||
        (item.trip.busRegistrationNumber ?? '').toLowerCase().includes(q) ||
        (item.trip.driverName ?? '').toLowerCase().includes(q)
      );
    });
  }, [monitors, search, depotFilter, gpsFilter, statusFilter]);

  const inspectRoute = useMemo(
    () =>
      inspectItem
        ? snapshot.routes.find((r) => r.id === inspectItem.trip.route_id) ?? null
        : null,
    [inspectItem, snapshot.routes]
  );

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Division Live Operations"
        subtitle={`Real-time monitoring of active trips and bus telemetry across ${divisionName}. GPS coordinates are shown strictly when a real vehicle feed is connected.`}
        action={
          <button
            type="button"
            disabled={isRefreshing}
            onClick={onRefresh}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Sync Live Trips
          </button>
        }
      />

      {/* Phase 8 Live ETA, Delay Detection & Route Progress */}
      <StaffLiveEtaPanel
        scopeLabel={divisionName}
        depotId={depotFilter === 'all' ? null : depotFilter}
        trips={
          depotFilter === 'all'
            ? snapshot.trips
            : snapshot.trips.filter((t) => t.depot_id === depotFilter)
        }
        routes={snapshot.routes}
        busStands={snapshot.busStands}
        todayIsoDate={snapshot.todayIsoDate}
        canConfirmStopEvents={snapshot.permissions.canManageTrips}
      />

      {/* Explicit GPS Telemetry Classification Legend */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs font-bold text-navy-900">
              GPS Telemetry Integrity Standards
            </p>
            <p className="mt-0.5 text-xs text-slate-600">
              This console never generates simulated or synthetic coordinates. Each active vehicle is strictly classified into one of three real-data states:
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs shrink-0">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
              <Satellite className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              Live (&lt; 5 min)
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800">
              <Clock className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
              Stale (&ge; 5 min)
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600">
              <MapPinOff className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              Unavailable (No Feed)
            </span>
          </div>
        </div>
      </div>

      {/* Live Telemetry Summary Counters */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Active &amp; Delayed Trips</span>
            <Radio className="h-4 w-4 text-navy-800" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-navy-900 tabular-nums">
            {monitors.length}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Monitored in division</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Live GPS Signals</span>
            <Satellite className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-emerald-700 tabular-nums">
            {liveCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Fresh verified coordinates</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Stale GPS Signals</span>
            <Clock className="h-4 w-4 text-amber-700" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-amber-700 tabular-nums">
            {staleCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Delayed hardware ping</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>GPS Unavailable</span>
            <MapPinOff className="h-4 w-4 text-slate-500" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-navy-900 tabular-nums">
            {unavailableCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Awaiting GPS hardware</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Delayed Active Trips</span>
            <AlertTriangle className="h-4 w-4 text-red-700" aria-hidden="true" />
          </div>
          <p
            className={`mt-2 font-display text-2xl font-bold tabular-nums ${
              delayedActiveCount > 0 ? 'text-red-700' : 'text-navy-900'
            }`}
          >
            {delayedActiveCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Flagged for attention</p>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search trip, bus, route, driver…"
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter live operations by depot"
          value={depotFilter}
          onChange={(e) => setDepotFilter(e.target.value)}
          className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Division Depots</option>
          {snapshot.depots.map((depot) => (
            <option key={depot.id} value={depot.id}>
              {depot.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by trip operational state"
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'all' | 'active_only' | 'delayed_only')
          }
          className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Active &amp; Delayed</option>
          <option value="active_only">Active On-Road Only</option>
          <option value="delayed_only">Delayed Trips Only</option>
        </select>

        <select
          aria-label="Filter by GPS telemetry state"
          value={gpsFilter}
          onChange={(e) => setGpsFilter(e.target.value as 'all' | DivisionGpsState)}
          className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All GPS States</option>
          <option value="live">Live GPS Only</option>
          <option value="stale">Stale GPS Only</option>
          <option value="unavailable">GPS Unavailable Only</option>
        </select>
      </div>

      {/* Live Operations Monitoring Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filteredMonitors.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                monitors.length === 0
                  ? 'No active or delayed trips currently running in this division'
                  : 'No active trips match the current filters'
              }
              description={
                monitors.length === 0
                  ? 'When trips transition to boarding, departed, in transit, or delayed status in the database, they will appear here with real GPS status.'
                  : 'Adjust depot, trip status, or GPS state filters to see active operations.'
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Trip &amp; Date</th>
                  <th className="px-4 py-3">Route &amp; Depot</th>
                  <th className="px-4 py-3">Bus &amp; Crew</th>
                  <th className="px-4 py-3">Schedule</th>
                  <th className="px-4 py-3">Trip Status</th>
                  <th className="px-4 py-3">GPS Location Status</th>
                  <th className="px-4 py-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMonitors.map((item) => (
                  <tr key={item.trip.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-mono text-xs">
                      <p className="font-bold text-navy-900">{item.trip.trip_code}</p>
                      <p className="text-slate-500">{formatIsoDate(item.trip.journey_date)}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="font-semibold text-navy-900">{item.trip.routeName}</p>
                      <p className="text-slate-500">
                        {item.trip.originStandName} → {item.trip.destinationStandName} ·{' '}
                        {item.trip.depotName}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="font-mono font-semibold text-navy-900">
                        {item.trip.busRegistrationNumber ?? 'Bus unassigned'}
                      </p>
                      <p className="text-slate-500">
                        {item.trip.driverName ?? 'Driver unassigned'} /{' '}
                        {item.trip.conductorName ?? 'Conductor unassigned'}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700">
                      {formatTimeOnly(item.trip.scheduled_departure)} –{' '}
                      {formatTimeOnly(item.trip.scheduled_arrival)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={item.trip.trip_status} />
                    </td>
                    <td className="px-4 py-3">
                      <GpsStateLabel
                        state={item.gpsState}
                        lat={item.gpsLatitude}
                        lng={item.gpsLongitude}
                        lastPingAt={item.gpsLastPingAt}
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setInspectItem(item)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        Telemetry
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Live Operation & Telemetry Detail Modal */}
      {inspectItem && (
        <ModalShell
          title={`Live Monitor — ${inspectItem.trip.trip_code}`}
          subtitle={`${inspectItem.trip.routeName} · ${inspectItem.trip.depotName}`}
          onClose={() => setInspectItem(null)}
          maxWidthClass="max-w-2xl"
        >
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-navy-900">Vehicle GPS Telemetry Diagnostic</p>
                  <p className="mt-1 text-slate-600">{inspectItem.gpsReason}</p>
                </div>
                <GpsStateLabel
                  state={inspectItem.gpsState}
                  lat={inspectItem.gpsLatitude}
                  lng={inspectItem.gpsLongitude}
                  lastPingAt={inspectItem.gpsLastPingAt}
                />
              </div>
              <div className="mt-3 grid grid-cols-3 gap-3 border-t border-slate-200 pt-3 font-mono text-[11px]">
                <div>
                  <span className="text-slate-500">Latitude:</span>{' '}
                  <strong className="text-navy-900">
                    {inspectItem.gpsLatitude !== null ? inspectItem.gpsLatitude.toFixed(6) : '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">Longitude:</span>{' '}
                  <strong className="text-navy-900">
                    {inspectItem.gpsLongitude !== null ? inspectItem.gpsLongitude.toFixed(6) : '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">Last Ping:</span>{' '}
                  <strong className="text-navy-900">
                    {inspectItem.gpsLastPingAt ? formatDateTime(inspectItem.gpsLastPingAt) : '—'}
                  </strong>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <p className="font-semibold text-slate-500">Trip Status</p>
                <div className="mt-1">
                  <StatusText status={inspectItem.trip.trip_status} />
                </div>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Assigned Vehicle</p>
                <p className="mt-1 font-mono font-semibold text-navy-900">
                  {inspectItem.trip.busRegistrationNumber ?? 'Unassigned'}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Journey Date</p>
                <p className="mt-1 font-mono text-navy-900">
                  {formatIsoDate(inspectItem.trip.journey_date)}
                </p>
              </div>
            </div>

            {inspectRoute && inspectRoute.stops.length > 0 && (
              <div>
                <h4 className="font-bold text-navy-900">
                  Official Route Stops ({inspectRoute.stops.length})
                </h4>
                <ol className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {inspectRoute.stops.map((stop) => (
                    <li
                      key={stop.id}
                      className="flex items-center justify-between px-3 py-2 text-[11px]"
                    >
                      <span>
                        <strong className="font-mono text-navy-900">{stop.stop_sequence}.</strong>{' '}
                        {stop.standName} ({stop.standCity})
                      </span>
                      <span className="font-mono text-slate-500 tabular-nums">
                        {stop.distance_from_origin_km !== null
                          ? `${stop.distance_from_origin_km} km`
                          : '—'}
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
