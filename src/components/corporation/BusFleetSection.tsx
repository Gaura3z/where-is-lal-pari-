import { useMemo, useState, type FormEvent } from 'react';
import { Eye, Info, Loader2, Pencil, Plus, Search } from 'lucide-react';
import { BusInput, CorporationBusView, CorporationSnapshot } from '../../types/corporation';
import { BusOperationalStatus, BusTypeRecord } from '../../types/database';
import {
  createBus,
  setBusOperationalStatus,
  updateBus,
} from '../../services/corporationService';
import { ensureStandardBusTypes } from '../../services/depotOperationsService';
import {
  DataOriginTag,
  EmptyStateBlock,
  formatDateTime,
  formatIsoDate,
  ModalShell,
  SectionHeader,
  StatusText,
} from './corporationUi';

interface BusFleetSectionProps {
  snapshot: CorporationSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
}

type FleetFilterTab = 'all' | 'active' | 'maintenance' | 'inactive';

export function BusFleetSection({ snapshot, onDataChanged }: BusFleetSectionProps) {
  const [search, setSearch] = useState('');
  const [statusTab, setStatusTab] = useState<FleetFilterTab>('all');
  const [depotFilter, setDepotFilter] = useState<string>('all');
  const [viewingBus, setViewingBus] = useState<CorporationBusView | null>(null);
  const [editingBus, setEditingBus] = useState<CorporationBusView | null>(null);
  const [busyBusId, setBusyBusId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<BusInput>({
    registration_number: '',
    bus_type_id: '',
    capacity: 45,
    depot_id: '',
    operational_status: 'active',
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isInitializingBusTypes, setIsInitializingBusTypes] = useState(false);
  const [localBusTypes, setLocalBusTypes] = useState<BusTypeRecord[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const availableBusTypes =
    localBusTypes.length > 0 ? localBusTypes : snapshot.busTypes;

  const filteredBuses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.buses.filter((bus) => {
      if (depotFilter !== 'all' && bus.depot_id !== depotFilter) return false;
      if (statusTab === 'active' && bus.operational_status !== 'active') return false;
      if (statusTab === 'maintenance' && bus.operational_status !== 'maintenance') return false;
      if (
        statusTab === 'inactive' &&
        bus.operational_status !== 'out_of_service' &&
        bus.operational_status !== 'retired'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        bus.registration_number.toLowerCase().includes(q) ||
        bus.depotName.toLowerCase().includes(q) ||
        bus.divisionName.toLowerCase().includes(q) ||
        bus.busTypeName.toLowerCase().includes(q)
      );
    });
  }, [snapshot.buses, search, statusTab, depotFilter]);

  const viewingBusTrips = useMemo(
    () =>
      viewingBus ? snapshot.trips.filter((t) => t.bus_id === viewingBus.id).slice(0, 12) : [],
    [viewingBus, snapshot.trips]
  );

  const canRegisterBus = snapshot.depots.length > 0;

  const openCreateModal = async () => {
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
            : 'No bus types configured yet. Open Settings to create a bus type first.'
        );
        return;
      } finally {
        setIsInitializingBusTypes(false);
      }
    }

    if (typesToUse.length === 0) {
      setInlineError('No bus types configured yet. Open Settings to add at least one bus type.');
      return;
    }

    const defaultType = typesToUse.find((t) => t.is_active) ?? typesToUse[0];
    setEditingBus(null);
    setForm({
      registration_number: '',
      bus_type_id: defaultType?.id ?? '',
      capacity: defaultType?.default_capacity ?? 44,
      depot_id: snapshot.depots[0]?.id ?? '',
      operational_status: 'active',
    });
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (bus: CorporationBusView) => {
    setEditingBus(bus);
    setForm({
      registration_number: bus.registration_number,
      bus_type_id: bus.bus_type_id,
      capacity: bus.capacity,
      depot_id: bus.depot_id,
      operational_status: bus.operational_status,
    });
    setFormError(null);
    setFormOpen(true);
  };

  const handleQuickStatusChange = async (
    bus: CorporationBusView,
    nextStatus: BusOperationalStatus
  ) => {
    setBusyBusId(bus.id);
    setInlineError(null);
    try {
      await setBusOperationalStatus(bus.id, nextStatus);
      await onDataChanged(
        `Updated bus ${bus.registration_number} status to ${nextStatus.replace(/_/g, ' ')}.`
      );
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Unable to update bus status.');
    } finally {
      setBusyBusId(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.registration_number.trim() || !form.depot_id || !form.bus_type_id) {
      setFormError('Bus / registration number, depot, and bus type are required.');
      return;
    }
    if (!Number.isFinite(Number(form.capacity)) || Number(form.capacity) <= 0) {
      setFormError('Capacity must be a positive number.');
      return;
    }
    setIsSaving(true);
    setFormError(null);
    try {
      if (editingBus) {
        await updateBus(editingBus.id, form);
        setFormOpen(false);
        await onDataChanged(`Updated vehicle "${form.registration_number.trim().toUpperCase()}".`);
      } else {
        await createBus(form);
        setFormOpen(false);
        await onDataChanged(
          `Registered vehicle "${form.registration_number.trim().toUpperCase()}".`
        );
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save bus record.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Bus Fleet Management"
        subtitle="Permanent MSRTC vehicle registry across all depots. Daily route assignments are tracked separately on date-specific trips."
        action={
          <button
            type="button"
            disabled={!canRegisterBus || isInitializingBusTypes}
            onClick={() => void openCreateModal()}
            title={
              canRegisterBus
                ? 'Register a vehicle'
                : 'At least one depot must exist first'
            }
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50 whitespace-nowrap"
          >
            {isInitializingBusTypes ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="h-4 w-4" aria-hidden="true" />
            )}
            {isInitializingBusTypes ? 'Loading Bus Types…' : 'Register Bus'}
          </button>
        }
      />

      {/* Architecture Rule Notice */}
      <div className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-2.5 text-xs text-navy-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
        <p>
          <strong>Vehicle Registry Principle:</strong> A bus is a permanent physical asset tied to its home depot. Buses are never locked to a single route—daily service assignments are scheduled in <strong>Trips &amp; Services</strong>. Live GPS hardware telemetry is not yet integrated.
        </p>
      </div>

      {inlineError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800"
        >
          {inlineError}
        </div>
      )}

      {/* Filters Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1 max-w-md">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search bus / registration number, depot, or bus type…"
              className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-navy-900 placeholder:text-slate-400 focus:border-navy-800 focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by depot"
            value={depotFilter}
            onChange={(e) => setDepotFilter(e.target.value)}
            className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
          >
            <option value="all">All Depots</option>
            {snapshot.depots.map((dep) => (
              <option key={dep.id} value={dep.id}>
                {dep.name} ({dep.code})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 self-start lg:self-auto">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'active', label: 'Active' },
              { id: 'maintenance', label: 'Maintenance' },
              { id: 'inactive', label: 'Inactive' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusTab(tab.id)}
              className={`min-h-8 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                statusTab === tab.id
                  ? 'bg-white text-navy-900 shadow-xs'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Fleet Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filteredBuses.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                snapshot.buses.length === 0
                  ? 'No buses registered in the fleet yet'
                  : 'No buses match the selected filter'
              }
              description={
                snapshot.buses.length === 0
                  ? 'Register permanent bus records under an active MSRTC depot.'
                  : 'Clear the search box or switch the operational status tab.'
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Bus / Registration No.</th>
                  <th className="px-4 py-3">Depot</th>
                  <th className="px-4 py-3">Bus Type</th>
                  <th className="px-4 py-3 text-right">Capacity</th>
                  <th className="px-4 py-3">Operational Status</th>
                  <th className="px-4 py-3">Last Updated</th>
                  <th className="px-4 py-3">Origin</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBuses.map((bus) => (
                  <tr key={bus.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-mono text-sm font-bold text-navy-900">
                      {bus.registration_number}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-navy-900">{bus.depotName}</p>
                      <p className="text-xs text-slate-500">{bus.divisionName}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-800">{bus.busTypeName}</p>
                      <p className="font-mono text-[11px] text-slate-500">{bus.busTypeCode}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-navy-900">
                      {bus.capacity}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1">
                        <StatusText
                          status={bus.operational_status}
                          label={
                            bus.operational_status === 'maintenance'
                              ? 'Under Maintenance'
                              : bus.operational_status === 'out_of_service'
                                ? 'Out of Service (Inactive)'
                                : bus.operational_status === 'retired'
                                  ? 'Retired (Inactive)'
                                  : 'Active'
                          }
                        />
                        <select
                          aria-label={`Change operational status for ${bus.registration_number}`}
                          disabled={busyBusId === bus.id}
                          value={bus.operational_status}
                          onChange={(e) =>
                            void handleQuickStatusChange(
                              bus,
                              e.target.value as BusOperationalStatus
                            )
                          }
                          className="h-7 w-40 rounded border border-slate-200 bg-white px-1.5 text-[11px] text-slate-700 focus:border-navy-800 focus:outline-none disabled:opacity-50"
                        >
                          <option value="active">Active</option>
                          <option value="maintenance">Maintenance</option>
                          <option value="out_of_service">Inactive (Out of Service)</option>
                          <option value="retired">Inactive (Retired)</option>
                        </select>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateTime(bus.updated_at)}
                    </td>
                    <td className="px-4 py-3">
                      <DataOriginTag isSample={bus.isSampleRecord} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewingBus(bus)}
                          title="View vehicle details & trip history"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-navy-900"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(bus)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-100 whitespace-nowrap"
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

      {/* Bus Details & Date-Specific Trip History Modal */}
      {viewingBus && (
        <ModalShell
          title={viewingBus.registration_number}
          subtitle={`${viewingBus.busTypeName} · Home Depot: ${viewingBus.depotName} (${viewingBus.divisionName})`}
          onClose={() => setViewingBus(null)}
          maxWidthClass="max-w-2xl"
        >
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-4">
              <div>
                <dt className="text-slate-500">Status</dt>
                <dd className="mt-1">
                  <StatusText status={viewingBus.operational_status} />
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Seating Capacity</dt>
                <dd className="mt-1 font-mono font-bold text-navy-900 tabular-nums">
                  {viewingBus.capacity} seats
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Live GPS</dt>
                <dd className="mt-1 font-mono text-slate-600">Not connected</dd>
              </div>
              <div>
                <dt className="text-slate-500">Record Updated</dt>
                <dd className="mt-1 font-mono text-slate-700 tabular-nums">
                  {formatDateTime(viewingBus.updated_at)}
                </dd>
              </div>
            </dl>

            <div>
              <h4 className="text-xs font-bold text-navy-900">
                Date-Specific Trip Assignments ({viewingBusTrips.length})
              </h4>
              <p className="text-[11px] text-slate-500">
                The same bus can operate different routes on different dates.
              </p>
              {viewingBusTrips.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  No date-specific trips are currently assigned to this bus.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 max-h-60 overflow-y-auto">
                  {viewingBusTrips.map((trip) => (
                    <li
                      key={trip.id}
                      className="flex flex-col gap-1 px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <span className="font-mono font-bold text-navy-900">
                          {formatIsoDate(trip.journey_date)}
                        </span>
                        <span className="ml-2 font-semibold text-navy-900">{trip.routeName}</span>
                        <span className="ml-2 font-mono text-slate-500">({trip.trip_code})</span>
                      </div>
                      <StatusText status={trip.trip_status} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </ModalShell>
      )}

      {/* Add / Edit Bus Modal */}
      {formOpen && (
        <ModalShell
          title={editingBus ? `Edit Bus ${editingBus.registration_number}` : 'Register Bus Vehicle'}
          subtitle="Stores permanent vehicle metadata only. Assign daily trips in Trips & Services."
          onClose={() => setFormOpen(false)}
        >
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {formError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Bus / Registration Number *
                </label>
                <input
                  type="text"
                  required
                  value={form.registration_number}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, registration_number: e.target.value }))
                  }
                  placeholder="e.g. MH-20-BL-1234"
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm uppercase text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Seating Capacity *
                </label>
                <input
                  type="number"
                  min={10}
                  max={120}
                  required
                  value={form.capacity}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, capacity: Number(e.target.value) }))
                  }
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">Home Depot *</label>
                <select
                  required
                  value={form.depot_id}
                  onChange={(e) => setForm((f) => ({ ...f, depot_id: e.target.value }))}
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Select depot…</option>
                  {snapshot.depots.map((dep) => (
                    <option key={dep.id} value={dep.id}>
                      {dep.name} ({dep.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">Bus Type *</label>
                <select
                  required
                  value={form.bus_type_id}
                  onChange={(e) => {
                    const nextTypeId = e.target.value;
                    const matchedType = availableBusTypes.find((t) => t.id === nextTypeId);
                    setForm((f) => ({
                      ...f,
                      bus_type_id: nextTypeId,
                      capacity: editingBus ? f.capacity : (matchedType?.default_capacity ?? f.capacity),
                    }));
                  }}
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                >
                  <option value="">Select bus type…</option>
                  {availableBusTypes.map((bt) => (
                    <option key={bt.id} value={bt.id}>
                      {bt.name} ({bt.default_capacity} seats)
                    </option>
                  ))}
                </select>
              </div>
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
                className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              >
                <option value="active">Active</option>
                <option value="maintenance">Under Maintenance</option>
                <option value="out_of_service">Out of Service (Inactive)</option>
                <option value="retired">Retired (Inactive)</option>
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="min-h-10 rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="min-h-10 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
              >
                {isSaving ? 'Saving…' : editingBus ? 'Save Vehicle' : 'Register Bus'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
