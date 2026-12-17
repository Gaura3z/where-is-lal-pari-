import { useMemo, useState, type FormEvent } from 'react';
import {
  Bus,
  Edit3,
  Eye,
  Loader2,
  Lock,
  Plus,
  Search,
  Wrench,
} from 'lucide-react';
import { BusOperationalStatus, BusTypeRecord } from '../../types/database';
import { BusInput } from '../../types/corporation';
import { DivisionBusView, DivisionSnapshot } from '../../types/division';
import {
  createDivisionBus,
  setDivisionBusOperationalStatus,
  updateDivisionBus,
} from '../../services/divisionService';
import { ensureStandardBusTypes } from '../../services/depotOperationsService';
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

interface DivisionBusFleetSectionProps {
  snapshot: DivisionSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
}

const BUS_STATUS_OPTIONS: Array<{ value: BusOperationalStatus; label: string }> = [
  { value: 'active', label: 'Active' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'out_of_service', label: 'Out of Service' },
  { value: 'retired', label: 'Retired' },
];

export function DivisionBusFleetSection({
  snapshot,
  onDataChanged,
}: DivisionBusFleetSectionProps) {
  const [search, setSearch] = useState('');
  const [depotFilter, setDepotFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | BusOperationalStatus>('all');
  const [maintenanceOnly, setMaintenanceOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingBus, setEditingBus] = useState<DivisionBusView | null>(null);
  const [viewingBus, setViewingBus] = useState<DivisionBusView | null>(null);
  const [form, setForm] = useState<BusInput>({
    registration_number: '',
    bus_type_id: snapshot.busTypes[0]?.id ?? '',
    capacity: snapshot.busTypes[0]?.default_capacity ?? 44,
    depot_id: snapshot.depots[0]?.id ?? '',
    operational_status: 'active',
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isInitializingBusTypes, setIsInitializingBusTypes] = useState(false);
  const [localBusTypes, setLocalBusTypes] = useState<BusTypeRecord[]>([]);
  const [busyBusId, setBusyBusId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const availableBusTypes =
    localBusTypes.length > 0 ? localBusTypes : snapshot.busTypes;

  const canManageBuses = snapshot.permissions.canManageBuses;
  const divisionName = snapshot.division?.name ?? 'Assigned Division';
  const allowedDepotIds = useMemo(
    () => new Set(snapshot.depots.map((d) => d.id)),
    [snapshot.depots]
  );

  const filteredBuses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.buses.filter((bus) => {
      if (depotFilter !== 'all' && bus.depot_id !== depotFilter) return false;
      if (maintenanceOnly && bus.operational_status !== 'maintenance') return false;
      if (!maintenanceOnly && statusFilter !== 'all' && bus.operational_status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        bus.registration_number.toLowerCase().includes(q) ||
        bus.depotName.toLowerCase().includes(q) ||
        bus.busTypeName.toLowerCase().includes(q) ||
        (bus.currentTrip?.routeName.toLowerCase().includes(q) ?? false) ||
        (bus.currentTrip?.tripCode.toLowerCase().includes(q) ?? false)
      );
    });
  }, [snapshot.buses, search, depotFilter, statusFilter, maintenanceOnly]);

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
        'No MSRTC bus types are configured yet. Ask Corporation Admin to add a bus type in Settings.'
      );
      return;
    }

    const defaultType = typesToUse.find((t) => t.is_active) ?? typesToUse[0];
    const defaultDepot = snapshot.depots.find((d) => d.status === 'active') ?? snapshot.depots[0];
    setEditingBus(null);
    setForm({
      registration_number: '',
      bus_type_id: defaultType?.id ?? '',
      capacity: defaultType?.default_capacity ?? 44,
      depot_id: defaultDepot?.id ?? '',
      operational_status: 'active',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (bus: DivisionBusView) => {
    if (!canManageBuses) return;
    setEditingBus(bus);
    setForm({
      registration_number: bus.registration_number,
      bus_type_id: bus.bus_type_id,
      capacity: bus.capacity,
      depot_id: bus.depot_id,
      operational_status: bus.operational_status,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManageBuses) return;
    if (form.registration_number.trim().length < 4 || !form.depot_id || !form.bus_type_id) {
      setFormError('Registration number (min 4 chars), bus type, and depot are required.');
      return;
    }

    setIsSaving(true);
    setFormError(null);
    try {
      if (editingBus) {
        await updateDivisionBus(allowedDepotIds, editingBus.id, form);
        setModalOpen(false);
        await onDataChanged(`Updated vehicle ${form.registration_number.trim().toUpperCase()}.`);
      } else {
        await createDivisionBus(allowedDepotIds, form);
        setModalOpen(false);
        await onDataChanged(`Registered vehicle ${form.registration_number.trim().toUpperCase()}.`);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save bus record.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleInlineStatus = async (bus: DivisionBusView, nextStatus: BusOperationalStatus) => {
    if (!canManageBuses || bus.operational_status === nextStatus) return;
    setBusyBusId(bus.id);
    setInlineError(null);
    try {
      await setDivisionBusOperationalStatus(allowedDepotIds, bus.id, bus.depot_id, nextStatus);
      await onDataChanged(`Updated ${bus.registration_number} status to ${nextStatus.replace(/_/g, ' ')}.`);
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
        title="Division Bus Fleet Monitoring"
        subtitle={`Registered MSRTC vehicles across ${divisionName}'s depots with live operational status, maintenance tracking, and today's assigned trips.`}
        action={
          canManageBuses ? (
            <button
              type="button"
              onClick={() => void openCreate()}
              disabled={isInitializingBusTypes}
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
              Monitoring only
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

      {/* Fleet Filter Controls */}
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
            placeholder="Search registration no., depot, trip…"
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter buses by depot"
          value={depotFilter}
          onChange={(e) => setDepotFilter(e.target.value)}
          className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Division Depots</option>
          {snapshot.depots.map((depot) => (
            <option key={depot.id} value={depot.id}>
              {depot.name} ({depot.code})
            </option>
          ))}
        </select>

        <select
          aria-label="Filter buses by operational status"
          value={statusFilter}
          disabled={maintenanceOnly}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | BusOperationalStatus)}
          className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none disabled:opacity-60"
        >
          <option value="all">All Operational Statuses</option>
          {BUS_STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => setMaintenanceOnly((prev) => !prev)}
          className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
            maintenanceOnly
              ? 'border-amber-700 bg-amber-50 text-amber-900'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
          Maintenance Only ({snapshot.metrics.maintenanceBuses})
        </button>
      </div>

      {/* Bus Fleet Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filteredBuses.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                snapshot.buses.length === 0
                  ? 'No buses registered in this division'
                  : 'No buses match the selected filters'
              }
              description={
                snapshot.buses.length === 0
                  ? 'Vehicles registered under your division depots will appear here.'
                  : 'Reset search or depot/status filters to view all division vehicles.'
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Registration No.</th>
                  <th className="px-4 py-3">Depot</th>
                  <th className="px-4 py-3">Operational Status</th>
                  <th className="px-4 py-3">Maintenance Status</th>
                  <th className="px-4 py-3">Current Trip</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBuses.map((bus) => {
                  const maintenanceLabel =
                    bus.operational_status === 'maintenance'
                      ? 'In Workshop'
                      : bus.operational_status === 'out_of_service'
                        ? 'Out of Service'
                        : bus.operational_status === 'retired'
                          ? 'Decommissioned'
                          : 'Roadworthy';

                  return (
                    <tr key={bus.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <Bus className="h-4 w-4 shrink-0 text-navy-700" aria-hidden="true" />
                          <div>
                            <p className="font-mono font-bold text-navy-900">
                              {bus.registration_number}
                            </p>
                            <p className="text-xs text-slate-500">
                              {bus.busTypeName} · {bus.capacity} seats ·{' '}
                              <DataOriginTag isSample={bus.isSampleRecord} />
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <p className="font-semibold text-slate-900">{bus.depotName}</p>
                        <p className="font-mono text-slate-500">{bus.depotCode}</p>
                      </td>
                      <td className="px-4 py-3">
                        {canManageBuses ? (
                          <select
                            aria-label={`Change operational status for ${bus.registration_number}`}
                            value={bus.operational_status}
                            disabled={busyBusId === bus.id}
                            onChange={(e) =>
                              void handleInlineStatus(bus, e.target.value as BusOperationalStatus)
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
                        <span
                          className={`font-semibold ${
                            bus.operational_status === 'maintenance'
                              ? 'text-amber-800'
                              : bus.operational_status === 'out_of_service'
                                ? 'text-red-700'
                                : bus.operational_status === 'active'
                                  ? 'text-emerald-800'
                                  : 'text-slate-500'
                          }`}
                        >
                          {maintenanceLabel}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {bus.currentTrip ? (
                          <div>
                            <p className="font-semibold text-navy-900 truncate max-w-[200px]">
                              {bus.currentTrip.routeName}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500">
                              {bus.currentTrip.tripCode} ·{' '}
                              {formatTimeOnly(bus.currentTrip.scheduledDeparture)} ·{' '}
                              <span className="capitalize">
                                {bus.currentTrip.tripStatus.replace(/_/g, ' ')}
                              </span>
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">No active trip today</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingBus(bus)}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            Details
                          </button>
                          {canManageBuses && (
                            <button
                              type="button"
                              onClick={() => openEdit(bus)}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Register / Edit Bus Modal */}
      {modalOpen && (
        <ModalShell
          title={editingBus ? `Edit Vehicle — ${editingBus.registration_number}` : 'Register Division Bus'}
          subtitle={`Depots are restricted strictly to ${divisionName}.`}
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

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Registration Number *
                </label>
                <input
                  type="text"
                  required
                  value={form.registration_number}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, registration_number: e.target.value }))
                  }
                  placeholder="e.g. MH-20-BL-4512"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm uppercase focus:border-navy-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Home Depot *
                </label>
                <select
                  required
                  value={form.depot_id}
                  onChange={(e) => setForm((f) => ({ ...f, depot_id: e.target.value }))}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-navy-800 focus:outline-none"
                >
                  {snapshot.depots.map((depot) => (
                    <option key={depot.id} value={depot.id}>
                      {depot.name} ({depot.code})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Bus Type *
                </label>
                <select
                  required
                  value={form.bus_type_id}
                  onChange={(e) => {
                    const nextType = availableBusTypes.find((t) => t.id === e.target.value);
                    setForm((f) => ({
                      ...f,
                      bus_type_id: e.target.value,
                      capacity: nextType ? nextType.default_capacity : f.capacity,
                    }));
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
                <label className="block text-xs font-semibold text-navy-900">
                  Seating Capacity *
                </label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  required
                  value={form.capacity}
                  onChange={(e) => setForm((f) => ({ ...f, capacity: Number(e.target.value) }))}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm tabular-nums focus:border-navy-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Operational Status *
                </label>
                <select
                  value={form.operational_status}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      operational_status: e.target.value as BusOperationalStatus,
                    }))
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
                {editingBus ? 'Save Vehicle' : 'Register Vehicle'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Bus Details Modal */}
      {viewingBus && (
        <ModalShell
          title={`Vehicle ${viewingBus.registration_number}`}
          subtitle={`${viewingBus.busTypeName} · ${viewingBus.depotName} (${viewingBus.depotCode})`}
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
                <p className="font-semibold text-slate-500">Capacity</p>
                <p className="mt-1 font-mono text-sm font-bold text-navy-900 tabular-nums">
                  {viewingBus.capacity} seats
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Live GPS</p>
                <p className="mt-1 font-mono text-slate-600">Unavailable</p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Updated</p>
                <p className="mt-1 font-mono text-slate-700">
                  {formatDateTime(viewingBus.updated_at)}
                </p>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-navy-900">
                Date-Specific Trip Assignments ({viewingBusTrips.length})
              </h4>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Vehicles may operate different routes on different dates.
              </p>
              <div className="mt-3">
                {viewingBusTrips.length === 0 ? (
                  <EmptyStateBlock
                    title="No trips assigned to this bus"
                    description="Date-specific services assigned to this vehicle will appear here."
                  />
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2">Trip Code</th>
                          <th className="px-3 py-2">Route</th>
                          <th className="px-3 py-2">Window</th>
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
                              {formatTimeOnly(trip.scheduled_departure)} –{' '}
                              {formatTimeOnly(trip.scheduled_arrival)}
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
          </div>
        </ModalShell>
      )}
    </div>
  );
}
