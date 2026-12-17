import { useMemo, useState, type FormEvent } from 'react';
import {
  Bus,
  CheckCircle2,
  Edit3,
  Eye,
  Loader2,
  Lock,
  Plus,
  Search,
  Wrench,
} from 'lucide-react';
import { BusOperationalStatus, BusTypeRecord } from '../../types/database';
import { DepotOpsBusView, DepotOpsSnapshot } from '../../types/depotOperations';
import {
  createDepotBus,
  ensureStandardBusTypes,
  setDepotBusStatus,
  updateDepotBus,
} from '../../services/depotOperationsService';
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

interface DepotBusManagementSectionProps {
  snapshot: DepotOpsSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
}

const BUS_STATUS_OPTIONS: Array<{ value: BusOperationalStatus; label: string }> = [
  { value: 'active', label: 'Active' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'out_of_service', label: 'Out of Service' },
  { value: 'retired', label: 'Retired' },
];

export function DepotBusManagementSection({
  snapshot,
  onDataChanged,
}: DepotBusManagementSectionProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | BusOperationalStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBus, setEditingBus] = useState<DepotOpsBusView | null>(null);
  const [viewingBus, setViewingBus] = useState<DepotOpsBusView | null>(null);

  const [registrationNumber, setRegistrationNumber] = useState('');
  const [busTypeId, setBusTypeId] = useState(snapshot.busTypes[0]?.id ?? '');
  const [capacity, setCapacity] = useState(snapshot.busTypes[0]?.default_capacity ?? 44);
  const [operationalStatus, setOperationalStatus] = useState<BusOperationalStatus>('active');

  const [isSaving, setIsSaving] = useState(false);
  const [isInitializingBusTypes, setIsInitializingBusTypes] = useState(false);
  const [localBusTypes, setLocalBusTypes] = useState<BusTypeRecord[]>([]);
  const [busyBusId, setBusyBusId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const availableBusTypes =
    localBusTypes.length > 0 ? localBusTypes : snapshot.busTypes;

  const canManageBuses = snapshot.permissions.canManageBuses;
  const depotId = snapshot.depot?.id ?? '';
  const depotName = snapshot.depot?.name ?? 'Assigned Depot';

  const filteredBuses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.buses.filter((bus) => {
      if (statusFilter !== 'all' && bus.operational_status !== statusFilter) return false;
      if (!q) return true;
      return (
        bus.registration_number.toLowerCase().includes(q) ||
        bus.busTypeName.toLowerCase().includes(q) ||
        (bus.currentTrip?.tripCode.toLowerCase().includes(q) ?? false) ||
        (bus.currentTrip?.routeName.toLowerCase().includes(q) ?? false)
      );
    });
  }, [snapshot.buses, search, statusFilter]);

  const openCreate = async () => {
    if (!canManageBuses) return;
    setInlineError(null);
    let typesToUse = availableBusTypes;

    if (typesToUse.length === 0) {
      setIsInitializingBusTypes(true);
      try {
        typesToUse = await ensureStandardBusTypes();
        if (typesToUse.length > 0) {
          setLocalBusTypes(typesToUse);
        }
      } catch (err) {
        setInlineError(
          err instanceof Error
            ? err.message
            : 'No bus types are configured yet. Ask Corporation Admin to add a bus type in Settings.'
        );
        return;
      } finally {
        setIsInitializingBusTypes(false);
      }
    }

    if (typesToUse.length === 0) {
      setInlineError(
        'No MSRTC bus types are configured yet. Please ask Corporation Admin to add a bus type in Settings.'
      );
      return;
    }

    const defaultType = typesToUse.find((t) => t.is_active) ?? typesToUse[0];
    setEditingBus(null);
    setRegistrationNumber('');
    setBusTypeId(defaultType?.id ?? '');
    setCapacity(defaultType?.default_capacity ?? 44);
    setOperationalStatus('active');
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (bus: DepotOpsBusView) => {
    if (!canManageBuses) return;
    setEditingBus(bus);
    setRegistrationNumber(bus.registration_number);
    setBusTypeId(bus.bus_type_id);
    setCapacity(bus.capacity);
    setOperationalStatus(bus.operational_status);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManageBuses || !depotId) return;

    const cleanReg = registrationNumber.trim().toUpperCase();
    if (cleanReg.length < 4 || !busTypeId) {
      setFormError('Enter a valid registration number (min 4 characters) and bus type.');
      return;
    }

    // Immediate client-side duplicate registration check (also enforced globally by DB UNIQUE index)
    const duplicateInDepot = snapshot.buses.find(
      (b) => b.registration_number.toUpperCase() === cleanReg && b.id !== editingBus?.id
    );
    if (duplicateInDepot) {
      setFormError(
        `Registration number ${cleanReg} already exists in this depot. Duplicate registration numbers are not permitted.`
      );
      return;
    }

    setIsSaving(true);
    setFormError(null);
    try {
      const payload = {
        registration_number: cleanReg,
        bus_type_id: busTypeId,
        capacity: Number(capacity),
        operational_status: operationalStatus,
      };
      if (editingBus) {
        await updateDepotBus(depotId, editingBus.id, payload);
        setModalOpen(false);
        await onDataChanged(`Updated vehicle ${cleanReg}.`);
      } else {
        await createDepotBus(depotId, payload);
        setModalOpen(false);
        await onDataChanged(`Registered bus ${cleanReg} to ${depotName}.`);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save bus record.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleStatusUpdate = async (bus: DepotOpsBusView, nextStatus: BusOperationalStatus) => {
    if (!canManageBuses || !depotId || bus.operational_status === nextStatus) return;
    setBusyBusId(bus.id);
    setInlineError(null);
    try {
      await setDepotBusStatus(depotId, bus.id, nextStatus);
      await onDataChanged(
        `Updated ${bus.registration_number} status to ${nextStatus.replace(/_/g, ' ')}.`
      );
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Unable to update bus status.');
    } finally {
      setBusyBusId(null);
    }
  };

  const viewingBusTrips = useMemo(() => {
    if (!viewingBus) return [];
    return snapshot.trips.filter((t) => t.bus_id === viewingBus.id).slice(0, 25);
  }, [viewingBus, snapshot.trips]);

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Depot Bus Management"
        subtitle={`Manage vehicles assigned strictly to ${depotName}. Buses are permanent physical assets assigned to different date-specific trips without permanent route lock-in.`}
        action={
          canManageBuses ? (
            <button
              type="button"
              disabled={isInitializingBusTypes}
              onClick={() => void openCreate()}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50 whitespace-nowrap"
            >
              {isInitializingBusTypes ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="h-4 w-4" aria-hidden="true" />
              )}
              {isInitializingBusTypes ? 'Loading Bus Types…' : 'Register Bus'}
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Read-only access
            </span>
          )
        }
      />

      {inlineError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800"
        >
          {inlineError}
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search registration no., bus type, or current trip…"
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter depot buses by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | BusOperationalStatus)}
          className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Statuses ({snapshot.buses.length})</option>
          {BUS_STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {/* Buses Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filteredBuses.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                snapshot.buses.length === 0
                  ? 'No buses registered at this depot'
                  : 'No buses match your filters'
              }
              description={
                snapshot.buses.length === 0
                  ? 'Register your depot vehicles to begin assigning them to daily date-specific trips.'
                  : 'Adjust the search term or status filter.'
              }
              action={
                snapshot.buses.length === 0 && canManageBuses ? (
                  <button
                    type="button"
                    disabled={isInitializingBusTypes}
                    onClick={() => void openCreate()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
                  >
                    {isInitializingBusTypes ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {isInitializingBusTypes ? 'Loading Bus Types…' : 'Register First Bus'}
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
                  <th className="px-4 py-3">Registration No.</th>
                  <th className="px-4 py-3">Bus Type &amp; Capacity</th>
                  <th className="px-4 py-3">Operational Status</th>
                  <th className="px-4 py-3">Current Assignment</th>
                  <th className="px-4 py-3 text-right">Upcoming Trips</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBuses.map((bus) => (
                  <tr key={bus.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Bus className="h-4 w-4 shrink-0 text-navy-700" aria-hidden="true" />
                        <div>
                          <p className="font-mono font-bold text-navy-900">
                            {bus.registration_number}
                          </p>
                          <DataOriginTag isSample={bus.isSampleRecord} />
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="font-semibold text-slate-900">{bus.busTypeName}</p>
                      <p className="font-mono text-slate-500 tabular-nums">
                        {bus.capacity} seats
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      {canManageBuses ? (
                        <select
                          aria-label={`Operational status for ${bus.registration_number}`}
                          value={bus.operational_status}
                          disabled={busyBusId === bus.id}
                          onChange={(e) =>
                            void handleStatusUpdate(bus, e.target.value as BusOperationalStatus)
                          }
                          className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-navy-900 focus:border-navy-800 focus:outline-none disabled:opacity-50"
                        >
                          {BUS_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <StatusText status={bus.operational_status} />
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {bus.currentTrip ? (
                        <div>
                          <p className="font-semibold text-navy-900 truncate max-w-[200px]">
                            {bus.currentTrip.routeName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {bus.currentTrip.tripCode} ·{' '}
                            {formatTimeOnly(bus.currentTrip.scheduledDeparture)}
                          </p>
                        </div>
                      ) : (
                        <span className="text-slate-400">No trip today</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-navy-900 tabular-nums">
                      {bus.upcomingTripsCount}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewingBus(bus)}
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          Assignments
                        </button>
                        {canManageBuses && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEdit(bus)}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit
                            </button>
                            {bus.operational_status === 'active' ? (
                              <button
                                type="button"
                                disabled={busyBusId === bus.id}
                                onClick={() => void handleStatusUpdate(bus, 'maintenance')}
                                className="inline-flex h-8 items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap"
                              >
                                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                                Maintenance
                              </button>
                            ) : bus.operational_status === 'maintenance' ? (
                              <button
                                type="button"
                                disabled={busyBusId === bus.id}
                                onClick={() => void handleStatusUpdate(bus, 'active')}
                                className="inline-flex h-8 items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Mark Active
                              </button>
                            ) : null}
                          </>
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

      {/* Register / Edit Bus Modal */}
      {modalOpen && (
        <ModalShell
          title={
            editingBus
              ? `Edit Bus — ${editingBus.registration_number}`
              : 'Register Depot Bus'
          }
          subtitle={`Home depot is locked to ${depotName}. Duplicate registration numbers are blocked.`}
          onClose={() => !isSaving && setModalOpen(false)}
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            {formError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
              >
                {formError}
              </div>
            )}

            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <span className="font-semibold text-navy-900">Home Depot:</span> {depotName}
              {snapshot.depot?.code ? ` (${snapshot.depot.code})` : ''}
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">
                Registration Number *
              </label>
              <input
                type="text"
                required
                value={registrationNumber}
                onChange={(e) => setRegistrationNumber(e.target.value)}
                placeholder="e.g. MH-20-BL-4512"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm uppercase focus:border-navy-800 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-navy-900">Bus Type *</label>
                <select
                  required
                  value={busTypeId}
                  onChange={(e) => {
                    const nextType = availableBusTypes.find((t) => t.id === e.target.value);
                    setBusTypeId(e.target.value);
                    if (nextType) setCapacity(nextType.default_capacity);
                  }}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-navy-800 focus:outline-none"
                >
                  {availableBusTypes.map((bt) => (
                    <option key={bt.id} value={bt.id}>
                      {bt.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">Capacity *</label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  required
                  value={capacity}
                  onChange={(e) => setCapacity(Number(e.target.value))}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm tabular-nums focus:border-navy-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">Status *</label>
                <select
                  value={operationalStatus}
                  onChange={(e) =>
                    setOperationalStatus(e.target.value as BusOperationalStatus)
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-navy-800 focus:outline-none"
                >
                  {BUS_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setModalOpen(false)}
                className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
              >
                {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {editingBus ? 'Save Changes' : 'Register Bus'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Bus Assignment Details Modal */}
      {viewingBus && (
        <ModalShell
          title={`Bus ${viewingBus.registration_number}`}
          subtitle={`${viewingBus.busTypeName} · ${viewingBus.capacity} seats · ${depotName}`}
          onClose={() => setViewingBus(null)}
          maxWidthClass="max-w-2xl"
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 border-b border-slate-200 pb-4">
              <div>
                <p className="font-semibold text-slate-500">Operational Status</p>
                <div className="mt-1">
                  <StatusText status={viewingBus.operational_status} />
                </div>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Today&apos;s Trips</p>
                <p className="mt-1 font-mono text-sm font-bold text-navy-900 tabular-nums">
                  {viewingBus.todayTripsCount}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">GPS Telemetry</p>
                <p className="mt-1 font-mono text-slate-600">Unavailable</p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Last Updated</p>
                <p className="mt-1 font-mono text-slate-700">
                  {formatDateTime(viewingBus.updated_at)}
                </p>
              </div>
            </div>

            <div>
              <h4 className="font-bold text-navy-900">
                Date-Specific Trip Assignments ({viewingBusTrips.length})
              </h4>
              {viewingBusTrips.length === 0 ? (
                <div className="mt-3">
                  <EmptyStateBlock
                    title="No trips assigned to this bus yet"
                    description="Assign this vehicle to date-specific routes under Daily Trip Scheduling."
                  />
                </div>
              ) : (
                <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Service Date</th>
                        <th className="px-3 py-2">Trip ID</th>
                        <th className="px-3 py-2">Route</th>
                        <th className="px-3 py-2">Departure</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {viewingBusTrips.map((trip) => (
                        <tr key={trip.id}>
                          <td className="px-3 py-2 font-mono">
                            {formatIsoDate(trip.journey_date)}
                          </td>
                          <td className="px-3 py-2 font-mono font-semibold text-navy-900">
                            {trip.trip_code}
                          </td>
                          <td className="px-3 py-2 text-slate-700">{trip.routeName}</td>
                          <td className="px-3 py-2 font-mono tabular-nums text-slate-600">
                            {formatTimeOnly(trip.scheduled_departure)}
                          </td>
                          <td className="px-3 py-2">
                            <StatusText status={trip.trip_status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
}
