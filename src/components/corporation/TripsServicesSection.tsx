import { useMemo, useState, type FormEvent } from 'react';
import { Eye, Info, Pencil, Plus, Search } from 'lucide-react';
import {
  CorporationSnapshot,
  CorporationTripView,
  TripInput,
} from '../../types/corporation';
import { TripStatus } from '../../types/database';
import {
  createScheduledTrip,
  updateScheduledTrip,
  updateTripStatus,
} from '../../services/corporationService';
import {
  DataOriginTag,
  EmptyStateBlock,
  formatIsoDate,
  formatTimeOnly,
  ModalShell,
  SectionHeader,
  StatusText,
} from './corporationUi';

interface TripsServicesSectionProps {
  snapshot: CorporationSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
}

const TRIP_STATUSES: TripStatus[] = [
  'scheduled',
  'boarding',
  'departed',
  'in_transit',
  'delayed',
  'completed',
  'cancelled',
];

function toTimeInputValue(iso: string | null | undefined, fallback: string): string {
  if (!iso) return fallback;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function TripsServicesSection({
  snapshot,
  onDataChanged,
}: TripsServicesSectionProps) {
  const [search, setSearch] = useState('');
  const [journeyDateFilter, setJourneyDateFilter] = useState('');
  const [divisionFilter, setDivisionFilter] = useState('all');
  const [depotFilter, setDepotFilter] = useState('all');
  const [routeFilter, setRouteFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | TripStatus>('all');
  const [busyTripId, setBusyTripId] = useState<string | null>(null);
  const [viewingTrip, setViewingTrip] = useState<CorporationTripView | null>(null);
  const [editingTrip, setEditingTrip] = useState<CorporationTripView | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const [form, setForm] = useState<TripInput>({
    trip_code: '',
    route_id: '',
    depot_id: '',
    journey_date: snapshot.todayIsoDate,
    bus_id: null,
    driver_id: null,
    conductor_id: null,
    scheduled_departure: '',
    scheduled_arrival: '',
    trip_status: 'scheduled',
    notes: '',
  });
  const [departureTime, setDepartureTime] = useState('08:00');
  const [arrivalTime, setArrivalTime] = useState('10:00');

  const filteredTrips = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.trips.filter((trip) => {
      if (journeyDateFilter && trip.journey_date !== journeyDateFilter) return false;
      if (divisionFilter !== 'all' && trip.divisionId !== divisionFilter) return false;
      if (depotFilter !== 'all' && trip.depot_id !== depotFilter) return false;
      if (routeFilter !== 'all' && trip.route_id !== routeFilter) return false;
      if (statusFilter !== 'all' && trip.trip_status !== statusFilter) return false;
      if (!q) return true;
      return (
        trip.id.toLowerCase().includes(q) ||
        trip.trip_code.toLowerCase().includes(q) ||
        trip.routeName.toLowerCase().includes(q) ||
        (trip.busRegistrationNumber ?? '').toLowerCase().includes(q) ||
        trip.depotName.toLowerCase().includes(q) ||
        trip.originStandName.toLowerCase().includes(q) ||
        trip.destinationStandName.toLowerCase().includes(q)
      );
    });
  }, [
    snapshot.trips,
    search,
    journeyDateFilter,
    divisionFilter,
    depotFilter,
    routeFilter,
    statusFilter,
  ]);

  const activeDepotId = editingTrip ? editingTrip.depot_id : form.depot_id;
  const selectedRoute = snapshot.routes.find((r) => r.id === form.route_id);

  const eligibleBuses = useMemo(
    () =>
      snapshot.buses.filter(
        (b) => (!activeDepotId || b.depot_id === activeDepotId) && b.operational_status !== 'retired'
      ),
    [snapshot.buses, activeDepotId]
  );

  const eligibleDrivers = useMemo(
    () =>
      snapshot.employees.filter(
        (e) =>
          e.roleCode === 'driver' &&
          e.status === 'active' &&
          (!activeDepotId || e.depotId === activeDepotId)
      ),
    [snapshot.employees, activeDepotId]
  );

  const eligibleConductors = useMemo(
    () =>
      snapshot.employees.filter(
        (e) =>
          e.roleCode === 'conductor' &&
          e.status === 'active' &&
          (!activeDepotId || e.depotId === activeDepotId)
      ),
    [snapshot.employees, activeDepotId]
  );

  const viewingRoute = useMemo(
    () => (viewingTrip ? snapshot.routes.find((r) => r.id === viewingTrip.route_id) ?? null : null),
    [viewingTrip, snapshot.routes]
  );

  const otherTripsForSameBus = useMemo(() => {
    if (!viewingTrip || !viewingTrip.bus_id) return [];
    return snapshot.trips
      .filter((t) => t.bus_id === viewingTrip.bus_id && t.id !== viewingTrip.id)
      .slice(0, 6);
  }, [viewingTrip, snapshot.trips]);

  const openCreateModal = () => {
    const firstRoute = snapshot.routes[0];
    setEditingTrip(null);
    setForm({
      trip_code: '',
      route_id: firstRoute?.id ?? '',
      depot_id: firstRoute?.depot_id ?? snapshot.depots[0]?.id ?? '',
      journey_date: snapshot.todayIsoDate,
      bus_id: null,
      driver_id: null,
      conductor_id: null,
      scheduled_departure: '',
      scheduled_arrival: '',
      trip_status: 'scheduled',
      notes: '',
    });
    setDepartureTime('08:00');
    setArrivalTime('10:00');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (trip: CorporationTripView) => {
    setEditingTrip(trip);
    setForm({
      trip_code: trip.trip_code,
      route_id: trip.route_id,
      depot_id: trip.depot_id,
      journey_date: trip.journey_date,
      bus_id: trip.bus_id,
      driver_id: trip.driver_id,
      conductor_id: trip.conductor_id,
      scheduled_departure: trip.scheduled_departure,
      scheduled_arrival: trip.scheduled_arrival,
      trip_status: trip.trip_status,
      notes: trip.notes ?? '',
    });
    setDepartureTime(toTimeInputValue(trip.scheduled_departure, '08:00'));
    setArrivalTime(toTimeInputValue(trip.scheduled_arrival, '10:00'));
    setFormError(null);
    setFormOpen(true);
  };

  const handleStatusUpdate = async (tripId: string, nextStatus: TripStatus) => {
    setBusyTripId(tripId);
    setInlineError(null);
    try {
      await updateTripStatus(tripId, nextStatus);
      await onDataChanged(`Updated trip status to ${nextStatus.replace(/_/g, ' ')}.`);
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Unable to update trip status.');
    } finally {
      setBusyTripId(null);
    }
  };

  const handleSaveTrip = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.trip_code.trim() || !form.route_id || !form.depot_id || !form.journey_date) {
      setFormError('Trip code, route, depot, and journey date are required.');
      return;
    }

    const depIso = new Date(`${form.journey_date}T${departureTime}:00`).toISOString();
    const arrIso = new Date(`${form.journey_date}T${arrivalTime}:00`).toISOString();

    if (new Date(arrIso).getTime() <= new Date(depIso).getTime()) {
      setFormError('Scheduled arrival time must be later than scheduled departure time.');
      return;
    }

    setIsSaving(true);
    setFormError(null);
    try {
      if (editingTrip) {
        await updateScheduledTrip(editingTrip.id, {
          bus_id: form.bus_id,
          driver_id: form.driver_id,
          conductor_id: form.conductor_id,
          scheduled_departure: depIso,
          scheduled_arrival: arrIso,
          trip_status: form.trip_status,
          notes: form.notes,
        });
        setFormOpen(false);
        setEditingTrip(null);
        await onDataChanged(`Updated trip "${editingTrip.trip_code}" assignments and status.`);
      } else {
        await createScheduledTrip({
          ...form,
          scheduled_departure: depIso,
          scheduled_arrival: arrIso,
        });
        setFormOpen(false);
        await onDataChanged(
          `Scheduled trip "${form.trip_code.trim().toUpperCase()}" for ${form.journey_date}.`
        );
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save trip.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Trips and Services Monitoring"
        subtitle="Corporation-wide monitoring of date-specific scheduled services. Each trip has its own UUID and trip code—never identified solely by bus registration number."
        action={
          <button
            type="button"
            disabled={snapshot.routes.length === 0}
            onClick={openCreateModal}
            title={
              snapshot.routes.length === 0
                ? 'Create an active route before scheduling a trip'
                : 'Schedule a date-specific trip'
            }
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Schedule Trip
          </button>
        }
      />

      <div className="flex flex-col gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-2.5 text-xs text-navy-900 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
          <p>
            <strong>Date-Specific Service Identity:</strong> Each scheduled service is uniquely identified by its Trip UUID and Trip Code for a specific journey date. A bus vehicle can operate different routes on different dates.
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setJourneyDateFilter('')}
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
              journeyDateFilter === ''
                ? 'bg-navy-900 text-white'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            All Dates
          </button>
          <button
            type="button"
            onClick={() => setJourneyDateFilter(snapshot.todayIsoDate)}
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
              journeyDateFilter === snapshot.todayIsoDate
                ? 'bg-navy-900 text-white'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Today ({formatIsoDate(snapshot.todayIsoDate)})
          </button>
        </div>
      </div>

      {inlineError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800"
        >
          {inlineError}
        </div>
      )}

      {/* Filters Grid */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search trip ID, code, bus…"
            className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-navy-900 placeholder:text-slate-400 focus:border-navy-800 focus:outline-none"
          />
        </div>

        <input
          type="date"
          aria-label="Filter by journey date"
          value={journeyDateFilter}
          onChange={(e) => setJourneyDateFilter(e.target.value)}
          className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
        />

        <select
          aria-label="Filter by division"
          value={divisionFilter}
          onChange={(e) => setDivisionFilter(e.target.value)}
          className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Divisions</option>
          {snapshot.divisions.map((div) => (
            <option key={div.id} value={div.id}>
              {div.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by depot"
          value={depotFilter}
          onChange={(e) => setDepotFilter(e.target.value)}
          className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Depots</option>
          {snapshot.depots.map((dep) => (
            <option key={dep.id} value={dep.id}>
              {dep.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by route"
          value={routeFilter}
          onChange={(e) => setRouteFilter(e.target.value)}
          className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Routes</option>
          {snapshot.routes.map((r) => (
            <option key={r.id} value={r.id}>
              {r.route_name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by trip status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | TripStatus)}
          className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Statuses</option>
          {TRIP_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
            </option>
          ))}
        </select>
      </div>

      {/* Trips Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filteredTrips.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                snapshot.trips.length === 0
                  ? 'No scheduled trips recorded in the database'
                  : 'No trips match the active filters'
              }
              description="Schedule date-specific trips on verified routes or clear the journey date / status filters."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Trip ID / Code</th>
                  <th className="px-4 py-3">Assigned Bus &amp; Crew</th>
                  <th className="px-4 py-3">Route</th>
                  <th className="px-4 py-3">Date &amp; Time</th>
                  <th className="px-4 py-3">Depot</th>
                  <th className="px-4 py-3">Trip Status</th>
                  <th className="px-4 py-3">Origin</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTrips.map((trip) => (
                  <tr key={trip.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-bold text-navy-900">
                        {trip.trip_code}
                      </p>
                      <p
                        className="font-mono text-[11px] text-slate-500"
                        title={`Trip UUID: ${trip.id}`}
                      >
                        UUID: {trip.id.slice(0, 8)}…
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-semibold text-navy-900">
                        {trip.busRegistrationNumber ?? (
                          <span className="font-sans font-normal text-slate-500">Unassigned bus</span>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {trip.driverName ? `Drv: ${trip.driverName}` : 'No driver'}
                        {trip.conductorName ? ` · Cond: ${trip.conductorName}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-navy-900">
                        {trip.originStandName} → {trip.destinationStandName}
                      </p>
                      <p className="text-xs text-slate-500">{trip.routeName}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                      <p className="font-semibold text-navy-900">
                        {formatIsoDate(trip.journey_date)}
                      </p>
                      <p className="text-slate-600">
                        {formatTimeOnly(trip.scheduled_departure)} –{' '}
                        {formatTimeOnly(trip.scheduled_arrival)}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-navy-900">{trip.depotName}</p>
                      <p className="text-xs text-slate-500">{trip.divisionName}</p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1">
                        <StatusText status={trip.trip_status} />
                        <select
                          aria-label={`Update status for trip ${trip.trip_code}`}
                          disabled={busyTripId === trip.id}
                          value={trip.trip_status}
                          onChange={(e) =>
                            void handleStatusUpdate(trip.id, e.target.value as TripStatus)
                          }
                          className="h-7 rounded border border-slate-200 bg-white px-1.5 text-[11px] text-slate-700 focus:border-navy-800 focus:outline-none disabled:opacity-50"
                        >
                          {TRIP_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st.replace(/_/g, ' ')}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <DataOriginTag isSample={trip.isSampleRecord} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewingTrip(trip)}
                          title="Inspect trip details"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-navy-900"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(trip)}
                          title="Edit trip assignments & times"
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-100 whitespace-nowrap"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Trip Details Modal */}
      {viewingTrip && (
        <ModalShell
          title={`Trip ${viewingTrip.trip_code}`}
          subtitle={`${viewingTrip.routeName} · ${formatIsoDate(viewingTrip.journey_date)}`}
          onClose={() => setViewingTrip(null)}
          maxWidthClass="max-w-2xl"
        >
          <div className="space-y-4">
            <dl className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Immutable Trip UUID</dt>
                <dd className="mt-0.5 font-mono text-[11px] text-navy-900 break-all">
                  {viewingTrip.id}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Operational Status</dt>
                <dd className="mt-0.5">
                  <StatusText status={viewingTrip.trip_status} />
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Assigned Bus</dt>
                <dd className="mt-0.5 font-mono font-bold text-navy-900">
                  {viewingTrip.busRegistrationNumber ?? 'Unassigned'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Operating Depot / Division</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {viewingTrip.depotName} · {viewingTrip.divisionName}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Assigned Driver</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {viewingTrip.driverName ?? 'Unassigned'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Assigned Conductor</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {viewingTrip.conductorName ?? 'Unassigned'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Scheduled Window</dt>
                <dd className="mt-0.5 font-mono text-navy-900 tabular-nums">
                  {formatTimeOnly(viewingTrip.scheduled_departure)} –{' '}
                  {formatTimeOnly(viewingTrip.scheduled_arrival)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Live GPS Location</dt>
                <dd className="mt-0.5 font-mono text-slate-600">Location unavailable</dd>
              </div>
              {viewingTrip.notes && (
                <div className="sm:col-span-2">
                  <dt className="text-slate-500">Operational / Delay Notes</dt>
                  <dd className="mt-0.5 text-slate-800">{viewingTrip.notes}</dd>
                </div>
              )}
            </dl>

            {viewingRoute && viewingRoute.stops.length > 0 && (
              <div>
                <h4 className="text-xs font-bold text-navy-900">
                  Official Route Stops ({viewingRoute.stops.length})
                </h4>
                <ol className="mt-1.5 divide-y divide-slate-100 rounded-lg border border-slate-200 max-h-44 overflow-y-auto">
                  {viewingRoute.stops.map((stop) => (
                    <li
                      key={stop.id}
                      className="flex items-center justify-between px-3 py-2 text-xs"
                    >
                      <span>
                        <span className="font-mono font-bold text-navy-800 mr-2">
                          {String(stop.stop_sequence).padStart(2, '0')}
                        </span>
                        <span className="font-semibold text-navy-900">{stop.standName}</span>
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {stop.scheduled_offset_minutes !== null
                          ? `+${stop.scheduled_offset_minutes} min`
                          : '—'}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {viewingTrip.busRegistrationNumber && (
              <div>
                <h4 className="text-xs font-bold text-navy-900">
                  Other Date-Specific Trips for {viewingTrip.busRegistrationNumber} ({otherTripsForSameBus.length})
                </h4>
                {otherTripsForSameBus.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-500">
                    No other trips currently assigned to this bus in the loaded window.
                  </p>
                ) : (
                  <ul className="mt-1.5 divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {otherTripsForSameBus.map((other) => (
                      <li
                        key={other.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-mono font-semibold text-navy-900">
                            {formatIsoDate(other.journey_date)}
                          </span>
                          <span className="ml-2 text-slate-700">{other.routeName}</span>
                          <span className="ml-2 font-mono text-slate-500">({other.trip_code})</span>
                        </div>
                        <StatusText status={other.trip_status} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </ModalShell>
      )}

      {/* Schedule / Edit Date-Specific Trip Modal */}
      {formOpen && (
        <ModalShell
          title={
            editingTrip
              ? `Edit Trip ${editingTrip.trip_code}`
              : 'Schedule Date-Specific Trip'
          }
          subtitle={
            editingTrip
              ? `Journey Date: ${formatIsoDate(editingTrip.journey_date)} · ${editingTrip.routeName} (${editingTrip.depotName})`
              : 'Creates a unique trip record for a specific journey date on an existing route.'
          }
          onClose={() => {
            setFormOpen(false);
            setEditingTrip(null);
          }}
        >
          <form onSubmit={(e) => void handleSaveTrip(e)} className="space-y-4">
            {formError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {formError}
              </div>
            )}

            {!editingTrip && (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-navy-900">Trip Code *</label>
                    <input
                      type="text"
                      required
                      value={form.trip_code}
                      onChange={(e) => setForm((f) => ({ ...f, trip_code: e.target.value }))}
                      placeholder="e.g. TRP-VJP-20261206-01"
                      className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm uppercase text-navy-900 focus:border-navy-800 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-navy-900">
                      Journey Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={form.journey_date}
                      onChange={(e) => setForm((f) => ({ ...f, journey_date: e.target.value }))}
                      className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-navy-900">Route *</label>
                  <select
                    required
                    value={form.route_id}
                    onChange={(e) => {
                      const nextRoute = snapshot.routes.find((r) => r.id === e.target.value);
                      setForm((f) => ({
                        ...f,
                        route_id: e.target.value,
                        depot_id: nextRoute?.depot_id ?? f.depot_id,
                        bus_id: null,
                        driver_id: null,
                        conductor_id: null,
                      }));
                    }}
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                  >
                    <option value="">Select route…</option>
                    {snapshot.routes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.route_name} ({r.route_code}) — {r.depotName}
                      </option>
                    ))}
                  </select>
                  {selectedRoute && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Operating Depot: <strong>{selectedRoute.depotName}</strong> ({selectedRoute.sourceStandName} → {selectedRoute.destinationStandName})
                    </p>
                  )}
                </div>
              </>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Scheduled Departure *
                </label>
                <input
                  type="time"
                  required
                  value={departureTime}
                  onChange={(e) => setDepartureTime(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Scheduled Arrival *
                </label>
                <input
                  type="time"
                  required
                  value={arrivalTime}
                  onChange={(e) => setArrivalTime(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">
                Assigned Bus (Optional — Same Depot Only)
              </label>
              <select
                value={form.bus_id ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, bus_id: e.target.value || null }))}
                className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              >
                <option value="">Unassigned (assign later)</option>
                {eligibleBuses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.registration_number} — {b.busTypeName} ({b.operational_status})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Assigned Driver (Same Depot)
                </label>
                <select
                  value={form.driver_id ?? ''}
                  onChange={(e) => setForm((f) => ({ ...f, driver_id: e.target.value || null }))}
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {eligibleDrivers.map((drv) => (
                    <option key={drv.id} value={drv.id}>
                      {drv.fullName} ({drv.employeeCode})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Assigned Conductor (Same Depot)
                </label>
                <select
                  value={form.conductor_id ?? ''}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, conductor_id: e.target.value || null }))
                  }
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {eligibleConductors.map((cond) => (
                    <option key={cond.id} value={cond.id}>
                      {cond.fullName} ({cond.employeeCode})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {editingTrip && (
              <div>
                <label className="block text-xs font-semibold text-navy-900">Trip Status</label>
                <select
                  value={form.trip_status}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, trip_status: e.target.value as TripStatus }))
                  }
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                >
                  {TRIP_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-navy-900">
                Operational / Incident Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="Any verified scheduling or service remarks…"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  setEditingTrip(null);
                }}
                className="min-h-10 rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="min-h-10 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
              >
                {isSaving ? 'Saving…' : editingTrip ? 'Save Trip Changes' : 'Schedule Trip'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
