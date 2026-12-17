import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Loader2,
  Plus,
  Search,
  Wrench,
} from 'lucide-react';
import { BusOperationalStatus, BusTypeRecord } from '../../types/database';
import { DepotManagerBusView, DepotManagerSnapshot } from '../../types/depotManager';
import {
  createManagedDepotBus,
  updateManagedDepotBusStatus,
} from '../../services/depotManagerService';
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

interface DepotManagerBusesSectionProps {
  snapshot: DepotManagerSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
}

const BUS_STATUS_OPTIONS: Array<{ value: BusOperationalStatus; label: string }> = [
  { value: 'active', label: 'Active' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'out_of_service', label: 'Out of Service' },
  { value: 'retired', label: 'Retired' },
];

export function DepotManagerBusesSection({
  snapshot,
  onDataChanged,
}: DepotManagerBusesSectionProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | BusOperationalStatus>('all');
  const [reviewBus, setReviewBus] = useState<DepotManagerBusView | null>(null);
  const [updatingBusId, setUpdatingBusId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [busTypeId, setBusTypeId] = useState('');
  const [capacity, setCapacity] = useState(44);
  const [operationalStatus, setOperationalStatus] = useState<BusOperationalStatus>('active');
  const [isSavingBus, setIsSavingBus] = useState(false);
  const [isInitializingBusTypes, setIsInitializingBusTypes] = useState(false);
  const [localBusTypes, setLocalBusTypes] = useState<BusTypeRecord[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  const availableBusTypes =
    localBusTypes.length > 0 ? localBusTypes : snapshot.busTypes;
  const canManageBuses = snapshot.permissions.canManageBuses && Boolean(snapshot.depot?.id);

  const filteredBuses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.buses.filter((bus) => {
      if (statusFilter !== 'all' && bus.operational_status !== statusFilter) return false;
      if (!q) return true;
      return (
        bus.registration_number.toLowerCase().includes(q) ||
        bus.busTypeName.toLowerCase().includes(q) ||
        (bus.currentTrip?.tripCode ?? '').toLowerCase().includes(q) ||
        (bus.currentTrip?.routeName ?? '').toLowerCase().includes(q) ||
        (bus.assignedDriverName ?? '').toLowerCase().includes(q) ||
        (bus.assignedConductorName ?? '').toLowerCase().includes(q)
      );
    });
  }, [snapshot.buses, search, statusFilter]);

  const handleStatusChange = async (
    busId: string,
    regNumber: string,
    nextStatus: BusOperationalStatus
  ) => {
    if (!snapshot.depot?.id || !canManageBuses) return;
    setUpdatingBusId(busId);
    setActionError(null);
    try {
      await updateManagedDepotBusStatus(snapshot.depot.id, busId, nextStatus);
      if (reviewBus?.id === busId) {
        setReviewBus(null);
      }
      await onDataChanged(
        `Updated bus ${regNumber} operational status to ${nextStatus.replace(/_/g, ' ')}.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update bus status.');
    } finally {
      setUpdatingBusId(null);
    }
  };

  const reviewBusTrips = useMemo(() => {
    if (!reviewBus) return [];
    return snapshot.trips.filter((t) => t.bus_id === reviewBus.id).slice(0, 10);
  }, [reviewBus, snapshot.trips]);

  const openCreateBus = async () => {
    if (!canManageBuses) return;
    setActionError(null);
    let typesToUse = availableBusTypes;

    if (typesToUse.length === 0) {
      setIsInitializingBusTypes(true);
      try {
        typesToUse = await ensureStandardBusTypes();
        if (typesToUse.length > 0) {
          setLocalBusTypes(typesToUse);
        }
      } catch (err) {
        setActionError(
          err instanceof Error
            ? err.message
            : 'No bus types configured yet. Ask Corporation Admin to add a bus type in Settings.'
        );
        return;
      } finally {
        setIsInitializingBusTypes(false);
      }
    }

    if (typesToUse.length === 0) {
      setActionError(
        'No MSRTC bus types are configured yet. Ask Corporation Admin to add a bus type in Settings.'
      );
      return;
    }

    const defaultType = typesToUse.find((t) => t.is_active) ?? typesToUse[0];
    setRegistrationNumber('');
    setBusTypeId(defaultType?.id ?? '');
    setCapacity(defaultType?.default_capacity ?? 44);
    setOperationalStatus('active');
    setFormError(null);
    setCreateOpen(true);
  };

  const handleRegisterBus = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManageBuses || !snapshot.depot?.id) return;

    const cleanReg = registrationNumber.trim().toUpperCase();
    if (cleanReg.length < 4 || !busTypeId) {
      setFormError('Enter a valid bus registration number (min 4 characters) and select a bus type.');
      return;
    }

    setIsSavingBus(true);
    setFormError(null);
    try {
      await createManagedDepotBus(snapshot.depot.id, {
        registration_number: cleanReg,
        bus_type_id: busTypeId,
        capacity: Number(capacity),
        operational_status: operationalStatus,
      });
      setCreateOpen(false);
      await onDataChanged(`Registered bus ${cleanReg} to ${snapshot.depot.name}.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to register bus.');
    } finally {
      setIsSavingBus(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Bus Supervision"
        subtitle={`Oversee every bus assigned to ${
          snapshot.depot?.name ?? 'your depot'
        }, inspect active trip and crew allocation, and register or manage depot vehicles.`}
        action={
          canManageBuses ? (
            <button
              type="button"
              disabled={isInitializingBusTypes}
              onClick={() => void openCreateBus()}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50 whitespace-nowrap"
            >
              {isInitializingBusTypes ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="h-4 w-4" aria-hidden="true" />
              )}
              {isInitializingBusTypes ? 'Loading Bus Types…' : 'Register Bus'}
            </button>
          ) : undefined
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

      {/* Filters */}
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
              placeholder="Search registration number, bus type, trip, route, or crew…"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter buses by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | BusOperationalStatus)}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-navy-800 focus:outline-none"
          >
            <option value="all">All Bus Statuses</option>
            {BUS_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Bus Supervision Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <p className="text-xs font-semibold text-navy-900">
            Depot Bus Roster ({filteredBuses.length})
          </p>
          <p className="text-[11px] text-slate-500">
            Strictly scoped to {snapshot.depot?.name ?? 'assigned depot'} under PostgreSQL RLS
          </p>
        </div>

        {filteredBuses.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                snapshot.buses.length === 0
                  ? 'No buses registered to this depot'
                  : 'No buses match your search or status filter'
              }
              description="Buses registered to your depot will appear here for operational supervision and maintenance review."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Registration Number</th>
                  <th className="px-4 py-3">Bus Status</th>
                  <th className="px-4 py-3">Current Trip</th>
                  <th className="px-4 py-3">Assigned Driver &amp; Conductor</th>
                  <th className="px-4 py-3">Maintenance Status</th>
                  <th className="px-4 py-3">Last Updated</th>
                  <th className="px-4 py-3 text-right">Supervisory Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBuses.map((bus) => {
                  const isUpdating = updatingBusId === bus.id;
                  const maintLabel =
                    bus.operational_status === 'maintenance'
                      ? 'Under Workshop Maintenance'
                      : bus.operational_status === 'out_of_service'
                      ? 'Out of Service (Hold)'
                      : bus.operational_status === 'retired'
                      ? 'Retired'
                      : 'Ready for Service';

                  return (
                    <tr key={bus.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 align-top">
                        <p className="font-mono text-xs font-bold text-navy-900">
                          {bus.registration_number}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {bus.busTypeName} · {bus.capacity} seats ·{' '}
                          <DataOriginTag isSample={bus.isSampleRecord} />
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <StatusText status={bus.operational_status} />
                      </td>
                      <td className="px-4 py-3 align-top text-xs">
                        {bus.currentTrip ? (
                          <div>
                            <p className="font-mono font-semibold text-navy-900">
                              {bus.currentTrip.tripCode}
                            </p>
                            <p className="text-[11px] text-slate-600 truncate max-w-[190px]">
                              {bus.currentTrip.routeName}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500">
                              {formatIsoDate(bus.currentTrip.journeyDate)} ·{' '}
                              {formatTimeOnly(bus.currentTrip.scheduledDeparture)}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-500">No active trip</span>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top text-xs">
                        <p className="text-slate-800">
                          Driver:{' '}
                          <span className="font-medium">
                            {bus.assignedDriverName ?? 'Unassigned'}
                          </span>
                        </p>
                        <p className="mt-0.5 text-slate-600">
                          Conductor:{' '}
                          <span className="font-medium">
                            {bus.assignedConductorName ?? 'Unassigned'}
                          </span>
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top text-xs font-medium text-slate-700">
                        {maintLabel}
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-xs text-slate-600 whitespace-nowrap">
                        {formatDateTime(bus.lastUpdatedAt)}
                      </td>
                      <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setReviewBus(bus)}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            Review
                          </button>
                          {canManageBuses && (
                            <div className="inline-flex items-center gap-1">
                              {isUpdating && (
                                <Loader2
                                  className="h-3.5 w-3.5 animate-spin text-navy-700"
                                  aria-hidden="true"
                                />
                              )}
                              <select
                                aria-label={`Update status for bus ${bus.registration_number}`}
                                disabled={isUpdating}
                                value={bus.operational_status}
                                onChange={(e) =>
                                  void handleStatusChange(
                                    bus.id,
                                    bus.registration_number,
                                    e.target.value as BusOperationalStatus
                                  )
                                }
                                className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-navy-900 focus:border-navy-800 focus:outline-none disabled:opacity-50"
                              >
                                {BUS_STATUS_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>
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

      {/* Maintenance & Bus Supervision Review Modal */}
      {reviewBus && (
        <ModalShell
          title={`Bus Supervision Review — ${reviewBus.registration_number}`}
          subtitle={`${reviewBus.busTypeName} · ${reviewBus.capacity} seats · Last updated ${formatDateTime(
            reviewBus.lastUpdatedAt
          )}`}
          onClose={() => setReviewBus(null)}
          maxWidthClass="max-w-2xl"
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-4">
              <div>
                <p className="text-[11px] font-semibold text-slate-500">Status</p>
                <div className="mt-1">
                  <StatusText status={reviewBus.operational_status} />
                </div>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-slate-500">Today Trips</p>
                <p className="mt-1 font-mono text-sm font-bold text-navy-900 tabular-nums">
                  {reviewBus.todayTripsCount}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-slate-500">Upcoming Trips</p>
                <p className="mt-1 font-mono text-sm font-bold text-navy-900 tabular-nums">
                  {reviewBus.upcomingTripsCount}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-slate-500">Maintenance Date</p>
                <p className="mt-1 font-mono text-xs text-slate-800">
                  {reviewBus.maintenanceDate ? formatDateTime(reviewBus.maintenanceDate) : '—'}
                </p>
              </div>
            </div>

            {canManageBuses && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-3">
                <span className="text-xs font-semibold text-navy-900 mr-auto">
                  Quick Maintenance Review Decision:
                </span>
                {reviewBus.operational_status !== 'maintenance' && (
                  <button
                    type="button"
                    disabled={updatingBusId === reviewBus.id}
                    onClick={() =>
                      void handleStatusChange(
                        reviewBus.id,
                        reviewBus.registration_number,
                        'maintenance'
                      )
                    }
                    className="inline-flex min-h-8 items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                    Place Under Maintenance
                  </button>
                )}
                {reviewBus.operational_status !== 'active' && (
                  <button
                    type="button"
                    disabled={updatingBusId === reviewBus.id}
                    onClick={() =>
                      void handleStatusChange(reviewBus.id, reviewBus.registration_number, 'active')
                    }
                    className="inline-flex min-h-8 items-center gap-1 rounded-md bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Approve Ready for Service
                  </button>
                )}
              </div>
            )}

            <div>
              <p className="mb-2 font-semibold text-navy-900">
                Recent &amp; Scheduled Trips ({reviewBusTrips.length})
              </p>
              {reviewBusTrips.length === 0 ? (
                <EmptyStateBlock
                  title="No trips assigned to this bus"
                  description="Date-specific trip allocations for this bus will appear here once scheduled."
                />
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Trip</th>
                        <th className="px-3 py-2">Date &amp; Time</th>
                        <th className="px-3 py-2">Route</th>
                        <th className="px-3 py-2">Crew</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reviewBusTrips.map((trip) => (
                        <tr key={trip.id}>
                          <td className="px-3 py-2 font-mono font-semibold text-navy-900">
                            {trip.trip_code}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-700 whitespace-nowrap">
                            {formatIsoDate(trip.journey_date)} ·{' '}
                            {formatTimeOnly(trip.scheduled_departure)}
                          </td>
                          <td className="px-3 py-2 text-slate-800">{trip.routeName}</td>
                          <td className="px-3 py-2 text-slate-600">
                            {trip.driverName ?? '—'} / {trip.conductorName ?? '—'}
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

      {/* Register Depot Bus Modal */}
      {createOpen && (
        <ModalShell
          title="Register Depot Bus"
          subtitle={`Home depot is locked to ${snapshot.depot?.name ?? 'your depot'}.`}
          onClose={() => !isSavingBus && setCreateOpen(false)}
        >
          <form onSubmit={(e) => void handleRegisterBus(e)} className="space-y-4">
            {formError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
              >
                {formError}
              </div>
            )}

            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <span className="font-semibold text-navy-900">Home Depot:</span>{' '}
              {snapshot.depot?.name ?? 'Assigned Depot'}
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
                disabled={isSavingBus}
                onClick={() => setCreateOpen(false)}
                className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingBus}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
              >
                {isSavingBus && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                Register Bus
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
