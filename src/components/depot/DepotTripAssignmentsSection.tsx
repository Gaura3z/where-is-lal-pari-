import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Edit3,
  Loader2,
  Lock,
  Search,
} from 'lucide-react';
import { TripStatus } from '../../types/database';
import { CorporationTripView } from '../../types/corporation';
import { DepotOpsSection, DepotOpsSnapshot } from '../../types/depotOperations';
import {
  checkTripAssignmentConflicts,
  updateDepotTripAssignment,
} from '../../services/depotOperationsService';
import {
  DataOriginTag,
  EmptyStateBlock,
  formatIsoDate,
  formatTimeOnly,
  ModalShell,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DepotTripAssignmentsSectionProps {
  snapshot: DepotOpsSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
  onNavigateSection: (section: DepotOpsSection) => void;
}

const EDITABLE_TRIP_STATUSES: TripStatus[] = ['scheduled', 'boarding'];

const STATUS_FILTER_OPTIONS: Array<{ value: 'all' | TripStatus; label: string }> = [
  { value: 'all', label: 'All Statuses' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'boarding', label: 'Ready for Departure (Boarding)' },
  { value: 'departed', label: 'Departed' },
  { value: 'in_transit', label: 'In Transit' },
  { value: 'delayed', label: 'Delayed' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

function isoToLocalDateTimeInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(
    parsed.getHours()
  )}:${pad(parsed.getMinutes())}`;
}

export function DepotTripAssignmentsSection({
  snapshot,
  onDataChanged,
  onNavigateSection,
}: DepotTripAssignmentsSectionProps) {
  const [search, setSearch] = useState('');
  const [dateScope, setDateScope] = useState<'all' | 'today' | 'custom'>('all');
  const [customDate, setCustomDate] = useState(snapshot.todayIsoDate);
  const [statusFilter, setStatusFilter] = useState<'all' | TripStatus>('all');
  const [pendingOnly, setPendingOnly] = useState(false);

  const [editingTrip, setEditingTrip] = useState<CorporationTripView | null>(null);
  const [editBusId, setEditBusId] = useState('');
  const [editDriverId, setEditDriverId] = useState('');
  const [editConductorId, setEditConductorId] = useState('');
  const [editDeparture, setEditDeparture] = useState('');
  const [editArrival, setEditArrival] = useState('');
  const [editStatus, setEditStatus] = useState<TripStatus>('scheduled');
  const [editNotes, setEditNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const canManageTrips = snapshot.permissions.canManageTrips && Boolean(snapshot.depot?.id);

  const activeBuses = useMemo(
    () => snapshot.buses.filter((b) => b.operational_status === 'active'),
    [snapshot.buses]
  );
  const activeDrivers = useMemo(
    () => snapshot.drivers.filter((d) => d.status === 'active'),
    [snapshot.drivers]
  );
  const activeConductors = useMemo(
    () => snapshot.conductors.filter((c) => c.status === 'active'),
    [snapshot.conductors]
  );

  const filteredTrips = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.trips.filter((trip) => {
      if (dateScope === 'today' && trip.journey_date !== snapshot.todayIsoDate) return false;
      if (dateScope === 'custom' && customDate && trip.journey_date !== customDate) return false;
      if (statusFilter !== 'all' && trip.trip_status !== statusFilter) return false;
      if (pendingOnly) {
        const isIncomplete = !trip.bus_id || !trip.driver_id || !trip.conductor_id;
        const isEditable = EDITABLE_TRIP_STATUSES.includes(trip.trip_status);
        if (!isIncomplete || !isEditable) return false;
      }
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
  }, [snapshot.trips, snapshot.todayIsoDate, search, dateScope, customDate, statusFilter, pendingOnly]);

  const openEditModal = (trip: CorporationTripView) => {
    setEditingTrip(trip);
    setEditBusId(trip.bus_id ?? '');
    setEditDriverId(trip.driver_id ?? '');
    setEditConductorId(trip.conductor_id ?? '');
    setEditDeparture(isoToLocalDateTimeInput(trip.scheduled_departure));
    setEditArrival(isoToLocalDateTimeInput(trip.scheduled_arrival));
    setEditStatus(trip.trip_status);
    setEditNotes(trip.notes ?? '');
    setFormError(null);
  };

  const editConflictCheck = useMemo(() => {
    if (!editingTrip || !editDeparture || !editArrival) {
      return { hasConflict: false, messages: [] as string[] };
    }
    const depIso = new Date(editDeparture).toISOString();
    const arrIso = new Date(editArrival).toISOString();
    return checkTripAssignmentConflicts(
      snapshot.trips,
      snapshot.buses,
      snapshot.employees,
      {
        journey_date: editingTrip.journey_date,
        scheduled_departure: depIso,
        scheduled_arrival: arrIso,
        bus_id: editBusId || null,
        driver_id: editDriverId || null,
        conductor_id: editConductorId || null,
      },
      editingTrip.id
    );
  }, [
    editingTrip,
    editDeparture,
    editArrival,
    editBusId,
    editDriverId,
    editConductorId,
    snapshot.trips,
    snapshot.buses,
    snapshot.employees,
  ]);

  const handleSaveAssignment = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingTrip || !snapshot.depot?.id) return;

    if (!EDITABLE_TRIP_STATUSES.includes(editingTrip.trip_status)) {
      setFormError('Assignments cannot be edited once a trip has departed, completed, or been cancelled.');
      return;
    }

    if (!editDeparture || !editArrival) {
      setFormError('Scheduled departure and arrival timestamps are required.');
      return;
    }

    const depIso = new Date(editDeparture).toISOString();
    const arrIso = new Date(editArrival).toISOString();

    const check = checkTripAssignmentConflicts(
      snapshot.trips,
      snapshot.buses,
      snapshot.employees,
      {
        journey_date: editingTrip.journey_date,
        scheduled_departure: depIso,
        scheduled_arrival: arrIso,
        bus_id: editBusId || null,
        driver_id: editDriverId || null,
        conductor_id: editConductorId || null,
      },
      editingTrip.id
    );

    if (check.hasConflict) {
      setFormError(check.messages[0]);
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await updateDepotTripAssignment(snapshot.depot.id, editingTrip.id, {
        bus_id: editBusId || null,
        driver_id: editDriverId || null,
        conductor_id: editConductorId || null,
        scheduled_departure: depIso,
        scheduled_arrival: arrIso,
        trip_status: editStatus,
        notes: editNotes,
      });
      const code = editingTrip.trip_code;
      setEditingTrip(null);
      await onDataChanged(`Updated bus and crew assignment for trip ${code}.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to update trip assignment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Trip Assignment Management"
        subtitle="Manage date-specific bus, driver, and conductor allocations before departure with automatic double-booking prevention."
        action={
          canManageTrips ? (
            <button
              type="button"
              onClick={() => onNavigateSection(DepotOpsSection.TripScheduling)}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 whitespace-nowrap"
            >
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              Schedule New Trip
            </button>
          ) : undefined
        }
      />

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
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
              placeholder="Search trip ID, route, bus registration, driver, or conductor…"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-navy-700 focus:outline-none focus:ring-2 focus:ring-navy-700/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5 text-xs font-semibold">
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
                onClick={() => setDateScope('today')}
                className={`rounded-md px-3 py-1.5 transition-colors ${
                  dateScope === 'today'
                    ? 'bg-navy-900 text-white'
                    : 'text-slate-700 hover:text-navy-900'
                }`}
              >
                Today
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
                By Date
              </button>
            </div>

            {dateScope === 'custom' && (
              <input
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                aria-label="Filter by service date"
                className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-navy-700 focus:outline-none"
              />
            )}

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | TripStatus)}
              aria-label="Filter by trip status"
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-navy-700 focus:outline-none"
            >
              {STATUS_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={pendingOnly}
                onChange={(e) => setPendingOnly(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-navy-900 focus:ring-navy-700"
              />
              Pending Assignments Only
            </label>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <p className="text-xs font-semibold text-navy-900">
            Depot Trip Assignments ({filteredTrips.length})
          </p>
          <p className="text-[11px] text-slate-500">
            Edits are permitted only while a trip is Scheduled or Ready for Departure
          </p>
        </div>

        {filteredTrips.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title="No matching trip assignments found"
              description="Adjust your search, date, or status filter, or schedule a new date-specific trip for your depot."
              action={
                canManageTrips ? (
                  <button
                    type="button"
                    onClick={() => onNavigateSection(DepotOpsSection.TripScheduling)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 text-xs font-semibold text-white hover:bg-navy-800"
                  >
                    <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    Schedule Trip
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Trip ID</th>
                  <th className="px-4 py-3">Service Date</th>
                  <th className="px-4 py-3">Route</th>
                  <th className="px-4 py-3">Bus Registration</th>
                  <th className="px-4 py-3">Driver</th>
                  <th className="px-4 py-3">Conductor</th>
                  <th className="px-4 py-3">Departure</th>
                  <th className="px-4 py-3">Trip Status</th>
                  <th className="px-4 py-3 text-right">Assignment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTrips.map((trip) => {
                  const isEditable =
                    canManageTrips && EDITABLE_TRIP_STATUSES.includes(trip.trip_status);
                  const isIncomplete = !trip.bus_id || !trip.driver_id || !trip.conductor_id;

                  return (
                    <tr
                      key={trip.id}
                      className={`hover:bg-slate-50/80 ${
                        isIncomplete && EDITABLE_TRIP_STATUSES.includes(trip.trip_status)
                          ? 'bg-amber-50/30'
                          : ''
                      }`}
                    >
                      <td className="px-4 py-3 align-top">
                        <p className="font-mono text-xs font-bold text-navy-900">
                          {trip.trip_code}
                        </p>
                        <div className="mt-0.5">
                          <DataOriginTag isSample={trip.isSampleRecord} />
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-xs text-slate-700 whitespace-nowrap">
                        {formatIsoDate(trip.journey_date)}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-navy-900">{trip.routeName}</p>
                        <p className="font-mono text-[11px] text-slate-500">{trip.routeCode}</p>
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-xs whitespace-nowrap">
                        {trip.busRegistrationNumber ? (
                          <span className="font-semibold text-navy-900">
                            {trip.busRegistrationNumber}
                          </span>
                        ) : (
                          <span className="font-semibold text-amber-800">Unassigned</span>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top text-xs">
                        {trip.driverName ? (
                          <span className="font-medium text-slate-800">{trip.driverName}</span>
                        ) : (
                          <span className="font-semibold text-amber-800">Unassigned</span>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top text-xs">
                        {trip.conductorName ? (
                          <span className="font-medium text-slate-800">{trip.conductorName}</span>
                        ) : (
                          <span className="font-semibold text-amber-800">Unassigned</span>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-xs text-slate-700 whitespace-nowrap">
                        {formatTimeOnly(trip.scheduled_departure)}
                        <span className="block text-[11px] text-slate-500">
                          Arr {formatTimeOnly(trip.scheduled_arrival)}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <StatusText
                          status={trip.trip_status}
                          label={
                            trip.trip_status === 'boarding' ? 'Ready for Departure' : undefined
                          }
                        />
                      </td>
                      <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                        {isEditable ? (
                          <button
                            type="button"
                            onClick={() => openEditModal(trip)}
                            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                            Locked
                          </span>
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

      {/* Edit Assignment Modal */}
      {editingTrip && (
        <ModalShell
          title={`Edit Assignment — ${editingTrip.trip_code}`}
          subtitle={`${editingTrip.routeName} · Service Date ${formatIsoDate(editingTrip.journey_date)}`}
          onClose={() => setEditingTrip(null)}
          maxWidthClass="max-w-xl"
        >
          <form onSubmit={(e) => void handleSaveAssignment(e)} className="space-y-4">
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-900"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            {editConflictCheck.hasConflict ? (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />
                  Scheduling Conflict Detected
                </p>
                <ul className="mt-1 list-disc pl-5 space-y-0.5">
                  {editConflictCheck.messages.map((msg) => (
                    <li key={msg}>{msg}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                <span>No bus, driver, or conductor overlap detected for this service window.</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Scheduled Departure
                </label>
                <input
                  type="datetime-local"
                  required
                  value={editDeparture}
                  onChange={(e) => setEditDeparture(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-navy-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Scheduled Arrival
                </label>
                <input
                  type="datetime-local"
                  required
                  value={editArrival}
                  onChange={(e) => setEditArrival(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-navy-700 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">
                Assigned Bus (Active Depot Vehicles)
              </label>
              <select
                value={editBusId}
                onChange={(e) => setEditBusId(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-navy-700 focus:outline-none"
              >
                <option value="">Unassigned (Pending Vehicle)</option>
                {activeBuses.map((bus) => (
                  <option key={bus.id} value={bus.id}>
                    {bus.registration_number} · {bus.busTypeName} ({bus.capacity} seats)
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Assigned Driver (Active)
                </label>
                <select
                  value={editDriverId}
                  onChange={(e) => setEditDriverId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-navy-700 focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {activeDrivers.map((drv) => (
                    <option key={drv.id} value={drv.id}>
                      {drv.fullName} ({drv.employeeCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Assigned Conductor (Active)
                </label>
                <select
                  value={editConductorId}
                  onChange={(e) => setEditConductorId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-navy-700 focus:outline-none"
                >
                  <option value="">Unassigned</option>
                  {activeConductors.map((cond) => (
                    <option key={cond.id} value={cond.id}>
                      {cond.fullName} ({cond.employeeCode})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">Pre-Trip Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as TripStatus)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-navy-700 focus:outline-none"
                >
                  <option value="scheduled">Scheduled</option>
                  <option value="boarding">Ready for Departure (Boarding)</option>
                  <option value="delayed">Delayed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Operational Notes (Optional)
                </label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Platform bay, relief crew remark…"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-navy-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setEditingTrip(null)}
                className="min-h-10 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || editConflictCheck.hasConflict}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                Save Assignment
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
