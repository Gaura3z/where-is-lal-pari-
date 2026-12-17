import { useMemo, useState, type FormEvent } from 'react';
import {
  CalendarClock,
  Edit3,
  Eye,
  Loader2,
  MapPin,
  Plus,
  Route as RouteIcon,
  Search,
} from 'lucide-react';
import { TripStatus } from '../../types/database';
import {
  CorporationRouteView,
  CorporationTripView,
  TripInput,
  TripUpdateInput,
} from '../../types/corporation';
import { DivisionSnapshot } from '../../types/division';
import {
  createDivisionTrip,
  updateDivisionTrip,
  updateDivisionTripStatus,
} from '../../services/divisionService';
import {
  DataOriginTag,
  EmptyStateBlock,
  formatDateTime,
  formatIsoDate,
  formatTimeOnly,
  ModalShell,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DivisionRoutesTripsSectionProps {
  snapshot: DivisionSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
}

const TRIP_STATUS_OPTIONS: Array<{ value: TripStatus; label: string }> = [
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'boarding', label: 'Boarding' },
  { value: 'departed', label: 'Departed' },
  { value: 'in_transit', label: 'In Transit' },
  { value: 'delayed', label: 'Delayed' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

function toDatetimeLocalValue(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(
    parsed.getHours()
  )}:${pad(parsed.getMinutes())}`;
}

export function DivisionRoutesTripsSection({
  snapshot,
  onDataChanged,
}: DivisionRoutesTripsSectionProps) {
  const [activeTab, setActiveTab] = useState<'trips' | 'routes'>('trips');

  // Trips filters (defaults to Today)
  const [tripSearch, setTripSearch] = useState('');
  const [tripDate, setTripDate] = useState<string>(snapshot.todayIsoDate);
  const [tripDepotFilter, setTripDepotFilter] = useState<string>('all');
  const [tripStatusFilter, setTripStatusFilter] = useState<'all' | TripStatus>('all');
  const [busyTripId, setBusyTripId] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  // Trip modals
  const [viewingTrip, setViewingTrip] = useState<CorporationTripView | null>(null);
  const [createTripOpen, setCreateTripOpen] = useState(false);
  const [editingTrip, setEditingTrip] = useState<CorporationTripView | null>(null);
  const [isSavingTrip, setIsSavingTrip] = useState(false);
  const [tripFormError, setTripFormError] = useState<string | null>(null);

  const [createForm, setCreateForm] = useState<{
    trip_code: string;
    route_id: string;
    journey_date: string;
    bus_id: string;
    driver_id: string;
    conductor_id: string;
    scheduled_departure: string;
    scheduled_arrival: string;
    trip_status: TripStatus;
    notes: string;
  }>({
    trip_code: '',
    route_id: '',
    journey_date: snapshot.todayIsoDate,
    bus_id: '',
    driver_id: '',
    conductor_id: '',
    scheduled_departure: `${snapshot.todayIsoDate}T08:00`,
    scheduled_arrival: `${snapshot.todayIsoDate}T11:30`,
    trip_status: 'scheduled',
    notes: '',
  });

  const [editForm, setEditForm] = useState<{
    bus_id: string;
    driver_id: string;
    conductor_id: string;
    scheduled_departure: string;
    scheduled_arrival: string;
    trip_status: TripStatus;
    notes: string;
  }>({
    bus_id: '',
    driver_id: '',
    conductor_id: '',
    scheduled_departure: '',
    scheduled_arrival: '',
    trip_status: 'scheduled',
    notes: '',
  });

  // Routes filters & modal
  const [routeSearch, setRouteSearch] = useState('');
  const [routeDepotFilter, setRouteDepotFilter] = useState('all');
  const [viewingRoute, setViewingRoute] = useState<CorporationRouteView | null>(null);

  const canManageTrips = snapshot.permissions.canManageTrips;
  const divisionName = snapshot.division?.name ?? 'Assigned Division';
  const allowedDepotIds = useMemo(
    () => new Set(snapshot.depots.map((d) => d.id)),
    [snapshot.depots]
  );

  const filteredTrips = useMemo(() => {
    const q = tripSearch.trim().toLowerCase();
    return snapshot.trips.filter((trip) => {
      if (tripDate && trip.journey_date !== tripDate) return false;
      if (tripDepotFilter !== 'all' && trip.depot_id !== tripDepotFilter) return false;
      if (tripStatusFilter !== 'all' && trip.trip_status !== tripStatusFilter) return false;
      if (!q) return true;
      return (
        trip.trip_code.toLowerCase().includes(q) ||
        trip.routeName.toLowerCase().includes(q) ||
        trip.routeCode.toLowerCase().includes(q) ||
        trip.depotName.toLowerCase().includes(q) ||
        (trip.busRegistrationNumber ?? '').toLowerCase().includes(q) ||
        (trip.driverName ?? '').toLowerCase().includes(q) ||
        (trip.conductorName ?? '').toLowerCase().includes(q)
      );
    });
  }, [snapshot.trips, tripSearch, tripDate, tripDepotFilter, tripStatusFilter]);

  const filteredRoutes = useMemo(() => {
    const q = routeSearch.trim().toLowerCase();
    return snapshot.routes.filter((route) => {
      if (routeDepotFilter !== 'all' && route.depot_id !== routeDepotFilter) return false;
      if (!q) return true;
      return (
        route.route_code.toLowerCase().includes(q) ||
        route.route_name.toLowerCase().includes(q) ||
        route.sourceStandName.toLowerCase().includes(q) ||
        route.destinationStandName.toLowerCase().includes(q) ||
        route.depotName.toLowerCase().includes(q)
      );
    });
  }, [snapshot.routes, routeSearch, routeDepotFilter]);

  const tripCountByRoute = useMemo(() => {
    const counts = new Map<string, number>();
    for (const trip of snapshot.trips) {
      counts.set(trip.route_id, (counts.get(trip.route_id) ?? 0) + 1);
    }
    return counts;
  }, [snapshot.trips]);

  const selectedCreateRoute = useMemo(
    () => snapshot.routes.find((r) => r.id === createForm.route_id) ?? null,
    [snapshot.routes, createForm.route_id]
  );

  const createDepotId = selectedCreateRoute?.depot_id ?? '';
  const createDepotBuses = useMemo(
    () =>
      snapshot.buses.filter(
        (b) => b.depot_id === createDepotId && b.operational_status !== 'retired'
      ),
    [snapshot.buses, createDepotId]
  );
  const createDepotDrivers = useMemo(
    () =>
      snapshot.employees.filter(
        (e) =>
          e.depotId === createDepotId && e.roleCode === 'driver' && e.status === 'active'
      ),
    [snapshot.employees, createDepotId]
  );
  const createDepotConductors = useMemo(
    () =>
      snapshot.employees.filter(
        (e) =>
          e.depotId === createDepotId && e.roleCode === 'conductor' && e.status === 'active'
      ),
    [snapshot.employees, createDepotId]
  );

  const editDepotBuses = useMemo(
    () =>
      editingTrip
        ? snapshot.buses.filter(
            (b) => b.depot_id === editingTrip.depot_id && b.operational_status !== 'retired'
          )
        : [],
    [editingTrip, snapshot.buses]
  );
  const editDepotDrivers = useMemo(
    () =>
      editingTrip
        ? snapshot.employees.filter(
            (e) =>
              e.depotId === editingTrip.depot_id &&
              e.roleCode === 'driver' &&
              e.status === 'active'
          )
        : [],
    [editingTrip, snapshot.employees]
  );
  const editDepotConductors = useMemo(
    () =>
      editingTrip
        ? snapshot.employees.filter(
            (e) =>
              e.depotId === editingTrip.depot_id &&
              e.roleCode === 'conductor' &&
              e.status === 'active'
          )
        : [],
    [editingTrip, snapshot.employees]
  );

  const handleStatusChange = async (trip: CorporationTripView, nextStatus: TripStatus) => {
    if (!canManageTrips || trip.trip_status === nextStatus) return;
    setBusyTripId(trip.id);
    setInlineError(null);
    try {
      await updateDivisionTripStatus(allowedDepotIds, trip.id, trip.depot_id, nextStatus);
      await onDataChanged(`Updated trip ${trip.trip_code} status to ${nextStatus.replace(/_/g, ' ')}.`);
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Unable to update trip status.');
    } finally {
      setBusyTripId(null);
    }
  };

  const openCreateTrip = () => {
    if (!canManageTrips) return;
    const firstRoute = snapshot.routes.find((r) => r.status === 'active') ?? snapshot.routes[0];
    setCreateForm({
      trip_code: '',
      route_id: firstRoute?.id ?? '',
      journey_date: snapshot.todayIsoDate,
      bus_id: '',
      driver_id: '',
      conductor_id: '',
      scheduled_departure: `${snapshot.todayIsoDate}T08:00`,
      scheduled_arrival: `${snapshot.todayIsoDate}T11:30`,
      trip_status: 'scheduled',
      notes: '',
    });
    setTripFormError(null);
    setCreateTripOpen(true);
  };

  const handleCreateTripSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCreateRoute) {
      setTripFormError('Select a division route before scheduling a trip.');
      return;
    }
    const depDate = new Date(createForm.scheduled_departure);
    const arrDate = new Date(createForm.scheduled_arrival);
    if (
      Number.isNaN(depDate.getTime()) ||
      Number.isNaN(arrDate.getTime()) ||
      arrDate <= depDate
    ) {
      setTripFormError('Scheduled arrival must be later than scheduled departure.');
      return;
    }

    setIsSavingTrip(true);
    setTripFormError(null);
    try {
      const payload: TripInput = {
        trip_code: createForm.trip_code,
        route_id: selectedCreateRoute.id,
        depot_id: selectedCreateRoute.depot_id,
        journey_date: createForm.journey_date,
        bus_id: createForm.bus_id || null,
        driver_id: createForm.driver_id || null,
        conductor_id: createForm.conductor_id || null,
        scheduled_departure: depDate.toISOString(),
        scheduled_arrival: arrDate.toISOString(),
        trip_status: createForm.trip_status,
        notes: createForm.notes,
      };
      await createDivisionTrip(allowedDepotIds, payload);
      setCreateTripOpen(false);
      await onDataChanged(
        `Scheduled trip ${payload.trip_code.trim().toUpperCase()} for ${payload.journey_date}.`
      );
    } catch (err) {
      setTripFormError(err instanceof Error ? err.message : 'Unable to schedule trip.');
    } finally {
      setIsSavingTrip(false);
    }
  };

  const openEditTrip = (trip: CorporationTripView) => {
    if (!canManageTrips) return;
    setEditingTrip(trip);
    setEditForm({
      bus_id: trip.bus_id ?? '',
      driver_id: trip.driver_id ?? '',
      conductor_id: trip.conductor_id ?? '',
      scheduled_departure: toDatetimeLocalValue(trip.scheduled_departure),
      scheduled_arrival: toDatetimeLocalValue(trip.scheduled_arrival),
      trip_status: trip.trip_status,
      notes: trip.notes ?? '',
    });
    setTripFormError(null);
  };

  const handleEditTripSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingTrip) return;
    const depDate = new Date(editForm.scheduled_departure);
    const arrDate = new Date(editForm.scheduled_arrival);
    if (
      Number.isNaN(depDate.getTime()) ||
      Number.isNaN(arrDate.getTime()) ||
      arrDate <= depDate
    ) {
      setTripFormError('Scheduled arrival must be later than scheduled departure.');
      return;
    }

    setIsSavingTrip(true);
    setTripFormError(null);
    try {
      const payload: TripUpdateInput = {
        bus_id: editForm.bus_id || null,
        driver_id: editForm.driver_id || null,
        conductor_id: editForm.conductor_id || null,
        scheduled_departure: depDate.toISOString(),
        scheduled_arrival: arrDate.toISOString(),
        trip_status: editForm.trip_status,
        notes: editForm.notes,
      };
      await updateDivisionTrip(allowedDepotIds, editingTrip.id, editingTrip.depot_id, payload);
      setEditingTrip(null);
      await onDataChanged(`Updated trip ${editingTrip.trip_code}.`);
    } catch (err) {
      setTripFormError(err instanceof Error ? err.message : 'Unable to update trip.');
    } finally {
      setIsSavingTrip(false);
    }
  };

  const viewingTripRoute = useMemo(
    () => (viewingTrip ? snapshot.routes.find((r) => r.id === viewingTrip.route_id) ?? null : null),
    [viewingTrip, snapshot.routes]
  );

  const otherTripsForBus = useMemo(() => {
    if (!viewingTrip?.bus_id) return [];
    return snapshot.trips
      .filter((t) => t.bus_id === viewingTrip.bus_id && t.id !== viewingTrip.id)
      .slice(0, 8);
  }, [viewingTrip, snapshot.trips]);

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Routes & Date-Specific Trip Monitoring"
        subtitle={`Monitor official routes, ordered stops, and date-specific bus and crew schedules across ${divisionName}.`}
        action={
          canManageTrips && activeTab === 'trips' ? (
            <button
              type="button"
              disabled={snapshot.routes.length === 0}
              onClick={openCreateTrip}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Schedule Trip
            </button>
          ) : undefined
        }
      />

      {/* Primary Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('trips')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'trips'
                ? 'bg-white text-navy-900 shadow-sm'
                : 'text-slate-600 hover:text-navy-900'
            }`}
          >
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            Date-Specific Trips ({snapshot.trips.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('routes')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'routes'
                ? 'bg-white text-navy-900 shadow-sm'
                : 'text-slate-600 hover:text-navy-900'
            }`}
          >
            <RouteIcon className="h-3.5 w-3.5" aria-hidden="true" />
            Division Routes &amp; Stops ({snapshot.routes.length})
          </button>
        </div>

        <p className="text-xs text-slate-500">
          Trips are date-specific: the same bus can operate different routes on different dates.
        </p>
      </div>

      {inlineError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800"
        >
          {inlineError}
        </div>
      )}

      {/* TAB 1: DATE-SPECIFIC TRIPS */}
      {activeTab === 'trips' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-2 lg:grid-cols-5">
            <div className="relative lg:col-span-2">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={tripSearch}
                onChange={(e) => setTripSearch(e.target.value)}
                placeholder="Search trip code, route, bus, driver, conductor…"
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="Filter by journey date"
                value={tripDate}
                onChange={(e) => setTripDate(e.target.value)}
                className="h-10 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-navy-800 focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  setTripDate(tripDate === snapshot.todayIsoDate ? '' : snapshot.todayIsoDate)
                }
                className="h-10 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-100 whitespace-nowrap"
              >
                {tripDate === snapshot.todayIsoDate ? 'All Dates' : 'Today'}
              </button>
            </div>

            <select
              aria-label="Filter trips by depot"
              value={tripDepotFilter}
              onChange={(e) => setTripDepotFilter(e.target.value)}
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
              aria-label="Filter trips by status"
              value={tripStatusFilter}
              onChange={(e) => setTripStatusFilter(e.target.value as 'all' | TripStatus)}
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
            >
              <option value="all">All Trip Statuses</option>
              {TRIP_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            {filteredTrips.length === 0 ? (
              <div className="p-6">
                <EmptyStateBlock
                  title={
                    tripDate === snapshot.todayIsoDate
                      ? "No trips scheduled for today's date"
                      : 'No trips match the selected filters'
                  }
                  description={
                    tripDate
                      ? `No division trips found for ${formatIsoDate(tripDate)}. Click "All Dates" to inspect historical or upcoming schedules.`
                      : 'Schedule trips under your division routes to monitor services here.'
                  }
                  action={
                    tripDate ? (
                      <button
                        type="button"
                        onClick={() => setTripDate('')}
                        className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
                      >
                        Show All Dates
                      </button>
                    ) : undefined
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
                      <th className="px-4 py-3">Assigned Bus</th>
                      <th className="px-4 py-3">Driver &amp; Conductor</th>
                      <th className="px-4 py-3">Scheduled Window</th>
                      <th className="px-4 py-3">Trip Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTrips.map((trip) => (
                      <tr key={trip.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3">
                          <p className="font-mono font-bold text-navy-900">{trip.trip_code}</p>
                          <p className="font-mono text-xs text-slate-500">
                            {formatIsoDate(trip.journey_date)} ·{' '}
                            <DataOriginTag isSample={trip.isSampleRecord} />
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <p className="font-semibold text-navy-900">{trip.routeName}</p>
                          <p className="text-slate-500">
                            <span className="font-mono">{trip.routeCode}</span> · {trip.depotName}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">
                          {trip.busRegistrationNumber ? (
                            <span className="font-semibold text-navy-900">
                              {trip.busRegistrationNumber}
                            </span>
                          ) : (
                            <span className="text-slate-400">Unassigned</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          <p>
                            Driver:{' '}
                            <span className="font-medium text-navy-900">
                              {trip.driverName ?? 'Unassigned'}
                            </span>
                          </p>
                          <p className="text-slate-500">
                            Conductor: {trip.conductorName ?? 'Unassigned'}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700">
                          <p className="font-semibold text-navy-900">
                            {formatTimeOnly(trip.scheduled_departure)} –{' '}
                            {formatTimeOnly(trip.scheduled_arrival)}
                          </p>
                          {(trip.actual_departure || trip.actual_arrival) && (
                            <p className="text-[11px] text-slate-500">
                              Actual: {formatTimeOnly(trip.actual_departure)} –{' '}
                              {formatTimeOnly(trip.actual_arrival)}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {canManageTrips ? (
                            <select
                              aria-label={`Change status for trip ${trip.trip_code}`}
                              value={trip.trip_status}
                              disabled={busyTripId === trip.id}
                              onChange={(e) =>
                                void handleStatusChange(trip, e.target.value as TripStatus)
                              }
                              className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-navy-900 focus:border-navy-800 focus:outline-none disabled:opacity-50"
                            >
                              {TRIP_STATUS_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <StatusText status={trip.trip_status} />
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewingTrip(trip)}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              Details
                            </button>
                            {canManageTrips && (
                              <button
                                type="button"
                                onClick={() => openEditTrip(trip)}
                                className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                              >
                                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                Edit
                              </button>
                            )}
                          </div>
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

      {/* TAB 2: DIVISION ROUTES & ORDERED STOPS */}
      {activeTab === 'routes' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={routeSearch}
                onChange={(e) => setRouteSearch(e.target.value)}
                placeholder="Search route code, name, origin, or destination…"
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter routes by depot"
              value={routeDepotFilter}
              onChange={(e) => setRouteDepotFilter(e.target.value)}
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
            >
              <option value="all">All Division Depots</option>
              {snapshot.depots.map((depot) => (
                <option key={depot.id} value={depot.id}>
                  {depot.name} ({depot.code})
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            {filteredRoutes.length === 0 ? (
              <div className="p-6">
                <EmptyStateBlock
                  title={
                    snapshot.routes.length === 0
                      ? 'No routes registered in this division'
                      : 'No routes match your search'
                  }
                  description="Official MSRTC routes operated by depots in your division will appear here with their ordered bus stops."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Route</th>
                      <th className="px-4 py-3">Origin → Destination</th>
                      <th className="px-4 py-3">Operating Depot</th>
                      <th className="px-4 py-3 text-right">Ordered Stops</th>
                      <th className="px-4 py-3 text-right">Distance / Duration</th>
                      <th className="px-4 py-3 text-right">Trips</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRoutes.map((route) => (
                      <tr key={route.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-navy-900">{route.route_name}</p>
                          <p className="font-mono text-xs text-slate-500">
                            {route.route_code} · <DataOriginTag isSample={route.isSampleRecord} />
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          <p className="font-medium text-navy-900">
                            {route.sourceStandName} → {route.destinationStandName}
                          </p>
                          <p className="text-slate-500">
                            {route.sourceStandCity} → {route.destinationStandCity}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">{route.depotName}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          {route.stops.length}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                          {route.distance_km ? `${route.distance_km} km` : '—'}
                          {' · '}
                          {route.estimated_duration_minutes
                            ? `${route.estimated_duration_minutes} min`
                            : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums font-semibold text-navy-900">
                          {tripCountByRoute.get(route.id) ?? 0}
                        </td>
                        <td className="px-4 py-3">
                          <StatusText status={route.status} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setViewingRoute(route)}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                          >
                            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                            Ordered Stops
                          </button>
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

      {/* Route Ordered Stops Modal */}
      {viewingRoute && (
        <ModalShell
          title={`${viewingRoute.route_name} (${viewingRoute.route_code})`}
          subtitle={`${viewingRoute.sourceStandName} → ${viewingRoute.destinationStandName} · Depot: ${viewingRoute.depotName}`}
          onClose={() => setViewingRoute(null)}
          maxWidthClass="max-w-2xl"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 border-b border-slate-200 pb-3 text-xs">
              <div>
                <p className="font-semibold text-slate-500">Distance</p>
                <p className="mt-0.5 font-mono font-semibold text-navy-900">
                  {viewingRoute.distance_km ? `${viewingRoute.distance_km} km` : '—'}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Est. Duration</p>
                <p className="mt-0.5 font-mono font-semibold text-navy-900">
                  {viewingRoute.estimated_duration_minutes
                    ? `${viewingRoute.estimated_duration_minutes} min`
                    : '—'}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Status</p>
                <div className="mt-0.5">
                  <StatusText status={viewingRoute.status} />
                </div>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-navy-900">
                Ordered Bus Stops ({viewingRoute.stops.length})
              </h4>
              {viewingRoute.stops.length === 0 ? (
                <div className="mt-3">
                  <EmptyStateBlock
                    title="No intermediate stops configured"
                    description="Only origin and destination endpoints are currently stored for this route."
                  />
                </div>
              ) : (
                <ol className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {viewingRoute.stops.map((stop) => (
                    <li
                      key={stop.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-navy-900 font-mono text-[11px] font-bold text-white tabular-nums">
                          {stop.stop_sequence}
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-navy-900 truncate">{stop.standName}</p>
                          <p className="text-slate-500 font-mono">
                            {stop.standCode} · {stop.standCity}
                          </p>
                        </div>
                      </div>
                      <div className="text-right font-mono text-[11px] text-slate-600 tabular-nums shrink-0">
                        <span>
                          {stop.distance_from_origin_km !== null
                            ? `${stop.distance_from_origin_km} km`
                            : '—'}
                        </span>
                        {' · '}
                        <span>
                          {stop.scheduled_offset_minutes !== null
                            ? `+${stop.scheduled_offset_minutes} min`
                            : '—'}
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </ModalShell>
      )}

      {/* Trip Details Modal */}
      {viewingTrip && (
        <ModalShell
          title={`Trip ${viewingTrip.trip_code}`}
          subtitle={`${viewingTrip.routeName} (${viewingTrip.routeCode}) · ${formatIsoDate(viewingTrip.journey_date)}`}
          onClose={() => setViewingTrip(null)}
          maxWidthClass="max-w-2xl"
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 border-b border-slate-200 pb-4">
              <div>
                <p className="font-semibold text-slate-500">Trip Status</p>
                <div className="mt-1">
                  <StatusText status={viewingTrip.trip_status} />
                </div>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Operating Depot</p>
                <p className="mt-1 font-semibold text-navy-900">{viewingTrip.depotName}</p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Assigned Bus</p>
                <p className="mt-1 font-mono font-semibold text-navy-900">
                  {viewingTrip.busRegistrationNumber ?? 'Unassigned'}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Driver</p>
                <p className="mt-1 text-slate-800">{viewingTrip.driverName ?? 'Unassigned'}</p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Conductor</p>
                <p className="mt-1 text-slate-800">{viewingTrip.conductorName ?? 'Unassigned'}</p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Live GPS</p>
                <p className="mt-1 font-mono text-slate-600">Location unavailable</p>
              </div>
              <div className="sm:col-span-2">
                <p className="font-semibold text-slate-500">Scheduled Window</p>
                <p className="mt-1 font-mono text-slate-800">
                  {formatDateTime(viewingTrip.scheduled_departure)} →{' '}
                  {formatDateTime(viewingTrip.scheduled_arrival)}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Trip UUID</p>
                <p className="mt-1 font-mono text-[11px] text-slate-500 truncate">
                  {viewingTrip.id}
                </p>
              </div>
            </div>

            {viewingTrip.notes && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="font-semibold text-navy-900">Operational Notes</p>
                <p className="mt-0.5 text-slate-700">{viewingTrip.notes}</p>
              </div>
            )}

            {viewingTripRoute && viewingTripRoute.stops.length > 0 && (
              <div>
                <h4 className="font-bold text-navy-900">
                  Ordered Route Stops ({viewingTripRoute.stops.length})
                </h4>
                <ol className="mt-2 flex flex-wrap gap-2">
                  {viewingTripRoute.stops.map((s) => (
                    <li
                      key={s.id}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700"
                    >
                      <span className="font-mono font-bold text-navy-900">{s.stop_sequence}.</span>{' '}
                      {s.standName}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {otherTripsForBus.length > 0 && (
              <div>
                <h4 className="font-bold text-navy-900">
                  Other Date-Specific Trips Assigned to {viewingTrip.busRegistrationNumber}
                </h4>
                <div className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {otherTripsForBus.map((other) => (
                    <div
                      key={other.id}
                      className="flex items-center justify-between px-3 py-2 text-[11px]"
                    >
                      <span className="font-mono text-navy-900">
                        {formatIsoDate(other.journey_date)} · {other.trip_code}
                      </span>
                      <span className="text-slate-700 truncate max-w-[200px]">
                        {other.routeName}
                      </span>
                      <StatusText status={other.trip_status} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </ModalShell>
      )}

      {/* Schedule New Trip Modal */}
      {createTripOpen && (
        <ModalShell
          title="Schedule Division Trip"
          subtitle="Bus and crew options are filtered strictly to the selected route's depot."
          onClose={() => !isSavingTrip && setCreateTripOpen(false)}
        >
          <form onSubmit={handleCreateTripSubmit} className="space-y-4">
            {tripFormError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
              >
                {tripFormError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">Trip Code *</label>
                <input
                  type="text"
                  required
                  value={createForm.trip_code}
                  onChange={(e) => setCreateForm((f) => ({ ...f, trip_code: e.target.value }))}
                  placeholder="e.g. TRP-CSN-0800"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm uppercase focus:border-navy-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Journey Date *
                </label>
                <input
                  type="date"
                  required
                  value={createForm.journey_date}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, journey_date: e.target.value }))
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm focus:border-navy-800 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">Division Route *</label>
              <select
                required
                value={createForm.route_id}
                onChange={(e) =>
                  setCreateForm((f) => ({
                    ...f,
                    route_id: e.target.value,
                    bus_id: '',
                    driver_id: '',
                    conductor_id: '',
                  }))
                }
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-navy-800 focus:outline-none"
              >
                {snapshot.routes.map((route) => (
                  <option key={route.id} value={route.id}>
                    {route.route_code} — {route.route_name} ({route.depotName})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Scheduled Departure *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={createForm.scheduled_departure}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, scheduled_departure: e.target.value }))
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs focus:border-navy-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Scheduled Arrival *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={createForm.scheduled_arrival}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, scheduled_arrival: e.target.value }))
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs focus:border-navy-800 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-navy-900">Assigned Bus</label>
                <select
                  value={createForm.bus_id}
                  onChange={(e) => setCreateForm((f) => ({ ...f, bus_id: e.target.value }))}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {createDepotBuses.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.registration_number} ({b.operational_status})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">Driver</label>
                <select
                  value={createForm.driver_id}
                  onChange={(e) => setCreateForm((f) => ({ ...f, driver_id: e.target.value }))}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {createDepotDrivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">Conductor</label>
                <select
                  value={createForm.conductor_id}
                  onChange={(e) => setCreateForm((f) => ({ ...f, conductor_id: e.target.value }))}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {createDepotConductors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">Notes (Optional)</label>
              <textarea
                rows={2}
                value={createForm.notes}
                onChange={(e) => setCreateForm((f) => ({ ...f, notes: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-navy-800 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={isSavingTrip}
                onClick={() => setCreateTripOpen(false)}
                className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingTrip}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
              >
                {isSavingTrip && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                Schedule Trip
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Edit Trip Modal */}
      {editingTrip && (
        <ModalShell
          title={`Edit Trip — ${editingTrip.trip_code}`}
          subtitle={`${editingTrip.routeName} · ${editingTrip.depotName} · ${formatIsoDate(editingTrip.journey_date)}`}
          onClose={() => !isSavingTrip && setEditingTrip(null)}
        >
          <form onSubmit={handleEditTripSubmit} className="space-y-4">
            {tripFormError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
              >
                {tripFormError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Scheduled Departure *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={editForm.scheduled_departure}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, scheduled_departure: e.target.value }))
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs focus:border-navy-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Scheduled Arrival *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={editForm.scheduled_arrival}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, scheduled_arrival: e.target.value }))
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs focus:border-navy-800 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-navy-900">Assigned Bus</label>
                <select
                  value={editForm.bus_id}
                  onChange={(e) => setEditForm((f) => ({ ...f, bus_id: e.target.value }))}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {editDepotBuses.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.registration_number}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">Driver</label>
                <select
                  value={editForm.driver_id}
                  onChange={(e) => setEditForm((f) => ({ ...f, driver_id: e.target.value }))}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {editDepotDrivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">Conductor</label>
                <select
                  value={editForm.conductor_id}
                  onChange={(e) => setEditForm((f) => ({ ...f, conductor_id: e.target.value }))}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {editDepotConductors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">Trip Status</label>
              <select
                value={editForm.trip_status}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, trip_status: e.target.value as TripStatus }))
                }
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-navy-800 focus:outline-none"
              >
                {TRIP_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">Notes</label>
              <textarea
                rows={2}
                value={editForm.notes}
                onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-navy-800 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={isSavingTrip}
                onClick={() => setEditingTrip(null)}
                className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingTrip}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
              >
                {isSavingTrip && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                Save Trip
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
