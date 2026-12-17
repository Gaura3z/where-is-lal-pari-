import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  CalendarClock,
  CheckCircle2,
  Loader2,
  Navigation,
  RefreshCw,
  Search,
} from 'lucide-react';
import { TripStatus } from '../../types/database';
import { DepotManagerSnapshot } from '../../types/depotManager';
import { updateManagedDepotTripStatus } from '../../services/depotManagerService';
import {
  EmptyStateBlock,
  formatIsoDate,
  formatTimeOnly,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DepotManagerDailyServiceSectionProps {
  snapshot: DepotManagerSnapshot;
  isRefreshing: boolean;
  onRefresh: () => void;
  onDataChanged: (notice: string) => Promise<void>;
}

type ServiceCategory =
  | 'all'
  | 'scheduled'
  | 'departed'
  | 'active'
  | 'completed'
  | 'delayed'
  | 'cancelled';

const TRIP_STATUS_OPTIONS: Array<{ value: TripStatus; label: string }> = [
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'boarding', label: 'Boarding' },
  { value: 'departed', label: 'Departed' },
  { value: 'in_transit', label: 'In Transit' },
  { value: 'delayed', label: 'Delayed' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

function matchesServiceCategory(status: TripStatus, category: ServiceCategory): boolean {
  if (category === 'all') return true;
  if (category === 'scheduled') return status === 'scheduled';
  if (category === 'departed') return status === 'departed';
  if (category === 'active') {
    return status === 'boarding' || status === 'departed' || status === 'in_transit';
  }
  if (category === 'completed') return status === 'completed';
  if (category === 'delayed') return status === 'delayed';
  if (category === 'cancelled') return status === 'cancelled';
  return true;
}

export function DepotManagerDailyServiceSection({
  snapshot,
  isRefreshing,
  onRefresh,
  onDataChanged,
}: DepotManagerDailyServiceSectionProps) {
  const [dateScope, setDateScope] = useState<'today' | 'all' | 'custom'>('today');
  const [customDate, setCustomDate] = useState(snapshot.todayIsoDate);
  const [routeFilter, setRouteFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | TripStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<ServiceCategory>('all');
  const [search, setSearch] = useState('');
  const [updatingTripId, setUpdatingTripId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const canManageTrips = snapshot.permissions.canManageTrips && Boolean(snapshot.depot?.id);

  const dateScopedTrips = useMemo(() => {
    return snapshot.trips.filter((trip) => {
      if (dateScope === 'today') return trip.journey_date === snapshot.todayIsoDate;
      if (dateScope === 'custom' && customDate) return trip.journey_date === customDate;
      return true;
    });
  }, [snapshot.trips, snapshot.todayIsoDate, dateScope, customDate]);

  const counts = useMemo(() => {
    let scheduled = 0;
    let departed = 0;
    let active = 0;
    let completed = 0;
    let delayed = 0;
    let cancelled = 0;

    for (const t of dateScopedTrips) {
      if (t.trip_status === 'scheduled') scheduled += 1;
      if (t.trip_status === 'departed') departed += 1;
      if (
        t.trip_status === 'boarding' ||
        t.trip_status === 'departed' ||
        t.trip_status === 'in_transit'
      ) {
        active += 1;
      }
      if (t.trip_status === 'completed') completed += 1;
      if (t.trip_status === 'delayed') delayed += 1;
      if (t.trip_status === 'cancelled') cancelled += 1;
    }

    return { scheduled, departed, active, completed, delayed, cancelled };
  }, [dateScopedTrips]);

  const filteredTrips = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dateScopedTrips.filter((trip) => {
      if (!matchesServiceCategory(trip.trip_status, categoryFilter)) return false;
      if (routeFilter !== 'all' && trip.route_id !== routeFilter) return false;
      if (statusFilter !== 'all' && trip.trip_status !== statusFilter) return false;
      if (!q) return true;
      return (
        trip.trip_code.toLowerCase().includes(q) ||
        trip.routeName.toLowerCase().includes(q) ||
        trip.routeCode.toLowerCase().includes(q) ||
        (trip.busRegistrationNumber ?? '').toLowerCase().includes(q) ||
        (trip.driverName ?? '').toLowerCase().includes(q) ||
        (trip.conductorName ?? '').toLowerCase().includes(q)
      );
    });
  }, [dateScopedTrips, categoryFilter, routeFilter, statusFilter, search]);

  const handleStatusChange = async (tripId: string, tripCode: string, nextStatus: TripStatus) => {
    if (!snapshot.depot?.id || !canManageTrips) return;
    setUpdatingTripId(tripId);
    setActionError(null);
    try {
      await updateManagedDepotTripStatus(snapshot.depot.id, tripId, nextStatus);
      await onDataChanged(`Updated trip ${tripCode} status to ${nextStatus.replace(/_/g, ' ')}.`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to update trip operational status.'
      );
    } finally {
      setUpdatingTripId(null);
    }
  };

  const categoryCards: Array<{
    key: ServiceCategory;
    label: string;
    value: number;
    icon: typeof Activity;
    tone: string;
  }> = [
    {
      key: 'scheduled',
      label: 'Scheduled Services',
      value: counts.scheduled,
      icon: CalendarClock,
      tone: 'text-navy-900',
    },
    {
      key: 'departed',
      label: 'Departed Buses',
      value: counts.departed,
      icon: Navigation,
      tone: 'text-blue-800',
    },
    {
      key: 'active',
      label: 'Active Trips',
      value: counts.active,
      icon: Activity,
      tone: 'text-navy-900',
    },
    {
      key: 'completed',
      label: 'Completed Trips',
      value: counts.completed,
      icon: CheckCircle2,
      tone: 'text-emerald-800',
    },
    {
      key: 'delayed',
      label: 'Delayed Trips',
      value: counts.delayed,
      icon: AlertTriangle,
      tone: counts.delayed > 0 ? 'text-red-700' : 'text-slate-700',
    },
    {
      key: 'cancelled',
      label: 'Cancelled Trips',
      value: counts.cancelled,
      icon: Ban,
      tone: counts.cancelled > 0 ? 'text-red-700' : 'text-slate-700',
    },
  ];

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Daily Service Monitoring"
        subtitle="Monitor scheduled services, departed buses, active trips, completions, delays, and cancellations across your depot."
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
            Refresh Services
          </button>
        }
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

      {/* 6 Service Category Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {categoryCards.map((card) => {
          const Icon = card.icon;
          const isSelected = categoryFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() =>
                setCategoryFilter((prev) => (prev === card.key ? 'all' : card.key))
              }
              className={`rounded-xl border p-3.5 text-left transition-colors ${
                isSelected
                  ? 'border-navy-900 bg-navy-900 text-white'
                  : 'border-slate-200 bg-white hover:border-navy-300'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span
                  className={`text-[11px] font-semibold leading-tight ${
                    isSelected ? 'text-blue-100' : 'text-slate-600'
                  }`}
                >
                  {card.label}
                </span>
                <Icon
                  className={`h-4 w-4 shrink-0 ${isSelected ? 'text-blue-200' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
              </div>
              <p
                className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
                  isSelected ? 'text-white' : card.tone
                }`}
              >
                {card.value}
              </p>
            </button>
          );
        })}
      </div>

      {/* Filters by Date, Route, and Trip Status */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 min-w-0">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search trip code, route, bus number, driver, or conductor…"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setDateScope('today')}
                className={`rounded-md px-3 py-1.5 transition-colors ${
                  dateScope === 'today'
                    ? 'bg-navy-900 text-white'
                    : 'text-slate-700 hover:text-navy-900'
                }`}
              >
                Today ({formatIsoDate(snapshot.todayIsoDate)})
              </button>
              <button
                type="button"
                onClick={() => setDateScope('all')}
                className={`rounded-md px-3 py-1.5 transition-colors ${
                  dateScope === 'all'
                    ? 'bg-navy-900 text-white'
                    : 'text-slate-700 hover:text-navy-900'
                }`}
              >
                All Dates
              </button>
              <button
                type="button"
                onClick={() => setDateScope('custom')}
                className={`rounded-md px-3 py-1.5 transition-colors ${
                  dateScope === 'custom'
                    ? 'bg-navy-900 text-white'
                    : 'text-slate-700 hover:text-navy-900'
                }`}
              >
                Pick Date
              </button>
            </div>

            {dateScope === 'custom' && (
              <input
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                aria-label="Filter services by date"
                className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800"
              />
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filter by route"
            value={routeFilter}
            onChange={(e) => setRouteFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-navy-800 focus:outline-none"
          >
            <option value="all">All Depot Routes ({snapshot.routes.length})</option>
            {snapshot.routes.map((route) => (
              <option key={route.id} value={route.id}>
                {route.route_code} — {route.route_name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by trip status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | TripStatus)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-navy-800 focus:outline-none"
          >
            <option value="all">All Trip Statuses</option>
            {TRIP_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {(categoryFilter !== 'all' ||
            routeFilter !== 'all' ||
            statusFilter !== 'all' ||
            search) && (
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('all');
                setRouteFilter('all');
                setStatusFilter('all');
                setSearch('');
              }}
              className="text-xs font-semibold text-navy-800 hover:text-red-700"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Daily Service Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <p className="text-xs font-semibold text-navy-900">
            Depot Daily Services ({filteredTrips.length})
          </p>
          <span className="text-[11px] text-slate-500">
            Actual database records from public.trips
          </span>
        </div>

        {filteredTrips.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title="No matching services found"
              description={
                dateScope === 'today'
                  ? 'No depot trips are recorded for today under the active filters. Switch to All Dates to inspect historical or upcoming schedules.'
                  : 'Adjust your date, route, status, or search filters to view recorded services.'
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Trip &amp; Date</th>
                  <th className="px-4 py-3">Route</th>
                  <th className="px-4 py-3">Scheduled Timings</th>
                  <th className="px-4 py-3">Bus &amp; Crew</th>
                  <th className="px-4 py-3">Trip Status</th>
                  <th className="px-4 py-3 text-right">Supervisory Override</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTrips.map((trip) => {
                  const isUpdating = updatingTripId === trip.id;
                  return (
                    <tr
                      key={trip.id}
                      className={`hover:bg-slate-50/80 ${
                        trip.trip_status === 'delayed' || trip.trip_status === 'cancelled'
                          ? 'bg-red-50/25'
                          : ''
                      }`}
                    >
                      <td className="px-4 py-3 align-top">
                        <p className="font-mono text-xs font-bold text-navy-900">
                          {trip.trip_code}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                          {formatIsoDate(trip.journey_date)}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-navy-900">{trip.routeName}</p>
                        <p className="text-xs text-slate-600">
                          {trip.originStandName} → {trip.destinationStandName}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-xs text-slate-800 whitespace-nowrap">
                        Dep {formatTimeOnly(trip.scheduled_departure)}
                        <span className="block text-[11px] text-slate-500">
                          Arr {formatTimeOnly(trip.scheduled_arrival)}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top text-xs">
                        <p className="font-mono font-semibold text-navy-900">
                          {trip.busRegistrationNumber ?? 'Bus Unassigned'}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          Driver: {trip.driverName ?? 'Unassigned'} · Cond:{' '}
                          {trip.conductorName ?? 'Unassigned'}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <StatusText status={trip.trip_status} />
                        {trip.notes && (
                          <p className="mt-1 max-w-[200px] truncate text-[11px] text-slate-500">
                            {trip.notes}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                        {canManageTrips ? (
                          <div className="inline-flex items-center gap-1.5">
                            {isUpdating && (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin text-navy-700"
                                aria-hidden="true"
                              />
                            )}
                            <select
                              aria-label={`Update status for trip ${trip.trip_code}`}
                              disabled={isUpdating}
                              value={trip.trip_status}
                              onChange={(e) =>
                                void handleStatusChange(
                                  trip.id,
                                  trip.trip_code,
                                  e.target.value as TripStatus
                                )
                              }
                              className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-navy-900 focus:border-navy-800 focus:outline-none disabled:opacity-50"
                            >
                              {TRIP_STATUS_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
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
