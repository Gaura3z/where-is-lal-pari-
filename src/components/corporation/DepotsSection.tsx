import { useMemo, useState, type FormEvent } from 'react';
import { Database, Eye, Pencil, Plus, Power, Search } from 'lucide-react';
import { CorporationSnapshot, DepotInput } from '../../types/corporation';
import { DepotRecord, OrganizationStatus } from '../../types/database';
import {
  createDepot,
  isSampleDevRecord,
  setDepotStatus,
  syncAll31MsrtcDivisionsAndDepots,
  updateDepot,
} from '../../services/corporationService';
import {
  DataOriginTag,
  EmptyStateBlock,
  formatDateTime,
  formatIsoDate,
  ModalShell,
  SectionHeader,
  StatusText,
} from './corporationUi';

interface DepotsSectionProps {
  snapshot: CorporationSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
}

interface DepotMetrics {
  totalBuses: number;
  activeBuses: number;
  maintenanceBuses: number;
  employees: number;
  routes: number;
  todayTrips: number;
  delayedTrips: number;
}

const EMPTY_DEPOT_METRICS: DepotMetrics = {
  totalBuses: 0,
  activeBuses: 0,
  maintenanceBuses: 0,
  employees: 0,
  routes: 0,
  todayTrips: 0,
  delayedTrips: 0,
};

export function DepotsSection({ snapshot, onDataChanged }: DepotsSectionProps) {
  const [search, setSearch] = useState('');
  const [divisionFilter, setDivisionFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | OrganizationStatus>('all');
  const [selectedDepot, setSelectedDepot] = useState<DepotRecord | null>(null);
  const [detailTab, setDetailTab] = useState<'buses' | 'staff' | 'operations'>('buses');
  const [editingDepot, setEditingDepot] = useState<DepotRecord | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<DepotInput>({
    division_id: '',
    code: '',
    name: '',
    city: '',
    district: '',
    state: 'Maharashtra',
    status: 'active',
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncingCatalog, setIsSyncingCatalog] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const divisionMap = useMemo(
    () => new Map(snapshot.divisions.map((d) => [d.id, d])),
    [snapshot.divisions]
  );

  const metricsByDepotId = useMemo(() => {
    const map = new Map<string, DepotMetrics>();
    for (const dep of snapshot.depots) {
      map.set(dep.id, { ...EMPTY_DEPOT_METRICS });
    }
    for (const bus of snapshot.buses) {
      const entry = map.get(bus.depot_id);
      if (entry) {
        entry.totalBuses += 1;
        if (bus.operational_status === 'active') entry.activeBuses += 1;
        if (bus.operational_status === 'maintenance') entry.maintenanceBuses += 1;
      }
    }
    for (const emp of snapshot.employees) {
      if (emp.depotId) {
        const entry = map.get(emp.depotId);
        if (entry) entry.employees += 1;
      }
    }
    for (const route of snapshot.routes) {
      const entry = map.get(route.depot_id);
      if (entry) entry.routes += 1;
    }
    for (const trip of snapshot.trips) {
      const entry = map.get(trip.depot_id);
      if (entry) {
        if (trip.journey_date === snapshot.todayIsoDate) entry.todayTrips += 1;
        if (trip.trip_status === 'delayed') entry.delayedTrips += 1;
      }
    }
    return map;
  }, [
    snapshot.depots,
    snapshot.buses,
    snapshot.employees,
    snapshot.routes,
    snapshot.trips,
    snapshot.todayIsoDate,
  ]);

  const filteredDepots = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.depots.filter((dep) => {
      if (divisionFilter !== 'all' && dep.division_id !== divisionFilter) return false;
      if (statusFilter !== 'all' && dep.status !== statusFilter) return false;
      if (!q) return true;
      const divName = divisionMap.get(dep.division_id)?.name ?? '';
      return (
        dep.name.toLowerCase().includes(q) ||
        dep.code.toLowerCase().includes(q) ||
        dep.city.toLowerCase().includes(q) ||
        (dep.district ?? '').toLowerCase().includes(q) ||
        divName.toLowerCase().includes(q)
      );
    });
  }, [snapshot.depots, search, divisionFilter, statusFilter, divisionMap]);

  const openCreateModal = () => {
    setEditingDepot(null);
    setForm({
      division_id: snapshot.divisions[0]?.id ?? '',
      code: '',
      name: '',
      city: '',
      district: '',
      state: 'Maharashtra',
      status: 'active',
    });
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (depot: DepotRecord) => {
    setEditingDepot(depot);
    setForm({
      division_id: depot.division_id,
      code: depot.code,
      name: depot.name,
      city: depot.city,
      district: depot.district ?? '',
      state: depot.state,
      status: depot.status,
    });
    setFormError(null);
    setFormOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.division_id || !divisionMap.has(form.division_id)) {
      setFormError('Select a valid parent division before saving this depot.');
      return;
    }
    if (!form.code.trim() || !form.name.trim() || !form.city.trim()) {
      setFormError('Depot code, depot name, and city are required.');
      return;
    }

    setIsSaving(true);
    setFormError(null);
    try {
      if (editingDepot) {
        await updateDepot(editingDepot.id, form);
        setFormOpen(false);
        await onDataChanged(`Updated depot "${form.name.trim()}".`);
      } else {
        await createDepot(form);
        setFormOpen(false);
        await onDataChanged(`Added depot "${form.name.trim()}".`);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save depot.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleStatus = async (depot: DepotRecord) => {
    const nextStatus: OrganizationStatus = depot.status === 'active' ? 'inactive' : 'active';
    setIsSaving(true);
    try {
      await setDepotStatus(depot.id, nextStatus);
      await onDataChanged(
        `${nextStatus === 'active' ? 'Activated' : 'Deactivated'} depot "${depot.name}".`
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to update depot status.');
    } finally {
      setIsSaving(false);
    }
  };

  const selectedMetrics = selectedDepot
    ? metricsByDepotId.get(selectedDepot.id) ?? EMPTY_DEPOT_METRICS
    : null;

  const selectedDepotBuses = useMemo(
    () => (selectedDepot ? snapshot.buses.filter((b) => b.depot_id === selectedDepot.id) : []),
    [selectedDepot, snapshot.buses]
  );

  const selectedDepotStaff = useMemo(
    () => (selectedDepot ? snapshot.employees.filter((e) => e.depotId === selectedDepot.id) : []),
    [selectedDepot, snapshot.employees]
  );

  const selectedDepotRoutes = useMemo(
    () => (selectedDepot ? snapshot.routes.filter((r) => r.depot_id === selectedDepot.id) : []),
    [selectedDepot, snapshot.routes]
  );

  const selectedDepotTrips = useMemo(
    () =>
      selectedDepot
        ? snapshot.trips.filter((t) => t.depot_id === selectedDepot.id).slice(0, 10)
        : [],
    [selectedDepot, snapshot.trips]
  );

  const handleSyncAll31Catalog = async () => {
    if (isSyncingCatalog) return;
    setIsSyncingCatalog(true);
    setSyncError(null);
    try {
      const result = await syncAll31MsrtcDivisionsAndDepots();
      await onDataChanged(result.message);
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'Unable to synchronize 31 MSRTC divisions and depots.'
      );
    } finally {
      setIsSyncingCatalog(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Depot Management"
        subtitle="Manage MSRTC depots across all 31 Maharashtra divisions and inspect depot buses, staff, routes, and trip operations."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isSyncingCatalog}
              onClick={() => void handleSyncAll31Catalog()}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-navy-900 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 transition-colors hover:bg-blue-50 disabled:opacity-60 whitespace-nowrap"
            >
              <Database className="h-4 w-4" aria-hidden="true" />
              {isSyncingCatalog ? 'Syncing Depots…' : 'Sync 31 Divisions & 260 Depots'}
            </button>
            <button
              type="button"
              disabled={snapshot.divisions.length === 0}
              onClick={openCreateModal}
              title={
                snapshot.divisions.length === 0
                  ? 'Create a division first before adding a depot'
                  : 'Add depot'
              }
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Depot
            </button>
          </div>
        }
      />

      {syncError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
          {syncError}
        </div>
      )}

      {/* Search & Filters */}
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
              placeholder="Search depot name, code, city, or division…"
              className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-navy-900 placeholder:text-slate-400 focus:border-navy-800 focus:outline-none"
            />
          </div>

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
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 self-start lg:self-auto">
          {(['all', 'active', 'inactive'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`min-h-8 rounded-md px-3 text-xs font-semibold capitalize transition-colors whitespace-nowrap ${
                statusFilter === status
                  ? 'bg-white text-navy-900 shadow-xs'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {/* Depots Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filteredDepots.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                snapshot.depots.length === 0
                  ? 'No depots registered yet'
                  : 'No depots match your criteria'
              }
              description={
                snapshot.depots.length === 0
                  ? 'Add a depot assigned to an existing division to manage buses, routes, and staff.'
                  : 'Try adjusting your division filter or search text.'
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Depot Name</th>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Assigned Division</th>
                  <th className="px-4 py-3 text-right">Buses (Act/Mnt)</th>
                  <th className="px-4 py-3 text-right">Staff</th>
                  <th className="px-4 py-3 text-right">Routes / Today</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Origin</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDepots.map((depot) => {
                  const counts = metricsByDepotId.get(depot.id) ?? EMPTY_DEPOT_METRICS;
                  const division = divisionMap.get(depot.division_id);
                  const isSample = isSampleDevRecord(depot.code, depot.name, division?.code);

                  return (
                    <tr key={depot.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-navy-900">{depot.name}</p>
                        <p className="text-xs text-slate-500">
                          {depot.city}
                          {depot.district ? `, ${depot.district}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{depot.code}</td>
                      <td className="px-4 py-3 text-slate-700">
                        {division?.name ?? 'Unassigned Division'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        <span className="font-semibold text-navy-900">{counts.totalBuses}</span>
                        <span className="text-slate-400"> (</span>
                        <span className="text-emerald-800">{counts.activeBuses}</span>
                        <span className="text-slate-400">/</span>
                        <span
                          className={
                            counts.maintenanceBuses > 0 ? 'text-amber-800' : 'text-slate-500'
                          }
                        >
                          {counts.maintenanceBuses}
                        </span>
                        <span className="text-slate-400">)</span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-navy-900">
                        {counts.employees}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                        {counts.routes} / {counts.todayTrips}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={depot.status} />
                      </td>
                      <td className="px-4 py-3">
                        <DataOriginTag isSample={isSample} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDepot(depot);
                              setDetailTab('buses');
                            }}
                            title="View depot buses, staff, and operations"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-navy-900"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(depot)}
                            title="Edit depot"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-navy-900"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleToggleStatus(depot)}
                            className={`inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                              depot.status === 'active'
                                ? 'border-red-200 text-red-700 hover:bg-red-50'
                                : 'border-emerald-200 text-emerald-800 hover:bg-emerald-50'
                            }`}
                          >
                            <Power className="h-3 w-3" aria-hidden="true" />
                            {depot.status === 'active' ? 'Deactivate' : 'Activate'}
                          </button>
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

      {/* Depot Details Modal — Buses, Staff & Operations */}
      {selectedDepot && selectedMetrics && (
        <ModalShell
          title={selectedDepot.name}
          subtitle={`Depot Code: ${selectedDepot.code} · ${divisionMap.get(selectedDepot.division_id)?.name ?? 'Division'}`}
          onClose={() => setSelectedDepot(null)}
          maxWidthClass="max-w-3xl"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-semibold text-slate-500">Total Buses</p>
                <p className="mt-1 font-display text-2xl font-bold text-navy-900 tabular-nums">
                  {selectedMetrics.totalBuses}
                </p>
                <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {selectedMetrics.activeBuses} active · {selectedMetrics.maintenanceBuses} maint
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-semibold text-slate-500">Assigned Staff</p>
                <p className="mt-1 font-display text-2xl font-bold text-navy-900 tabular-nums">
                  {selectedMetrics.employees}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-semibold text-slate-500">Official Routes</p>
                <p className="mt-1 font-display text-2xl font-bold text-navy-900 tabular-nums">
                  {selectedMetrics.routes}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-semibold text-slate-500">Today&apos;s Trips</p>
                <p className="mt-1 font-display text-2xl font-bold text-navy-900 tabular-nums">
                  {selectedMetrics.todayTrips}
                </p>
                <p
                  className={`text-[11px] font-mono tabular-nums ${
                    selectedMetrics.delayedTrips > 0 ? 'font-semibold text-red-700' : 'text-slate-500'
                  }`}
                >
                  {selectedMetrics.delayedTrips} delayed
                </p>
              </div>
            </div>

            <dl className="grid grid-cols-1 gap-2 border-y border-slate-200 py-3 text-xs sm:grid-cols-4">
              <div>
                <dt className="text-slate-500">City / District</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {selectedDepot.city}
                  {selectedDepot.district ? `, ${selectedDepot.district}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">State</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">{selectedDepot.state}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Status</dt>
                <dd className="mt-0.5">
                  <StatusText status={selectedDepot.status} />
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Last Updated</dt>
                <dd className="mt-0.5 font-mono text-slate-700 tabular-nums">
                  {formatDateTime(selectedDepot.updated_at)}
                </dd>
              </div>
            </dl>

            {/* Detail Sub-tabs */}
            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 w-fit">
              {(
                [
                  { id: 'buses', label: `Buses (${selectedDepotBuses.length})` },
                  { id: 'staff', label: `Staff (${selectedDepotStaff.length})` },
                  {
                    id: 'operations',
                    label: `Routes & Trips (${selectedDepotRoutes.length}/${selectedDepotTrips.length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDetailTab(tab.id)}
                  className={`min-h-8 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    detailTab === tab.id
                      ? 'bg-white text-navy-900 shadow-xs'
                      : 'text-slate-600 hover:text-navy-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {detailTab === 'buses' && (
              <div>
                {selectedDepotBuses.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No buses are currently assigned to this depot.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 max-h-60 overflow-y-auto">
                    {selectedDepotBuses.map((bus) => (
                      <li
                        key={bus.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-mono font-bold text-navy-900">
                            {bus.registration_number}
                          </span>
                          <span className="ml-2 text-slate-600">
                            {bus.busTypeName} · {bus.capacity} seats
                          </span>
                        </div>
                        <StatusText status={bus.operational_status} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {detailTab === 'staff' && (
              <div>
                {selectedDepotStaff.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No staff profiles are currently assigned to this depot.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 max-h-60 overflow-y-auto">
                    {selectedDepotStaff.map((emp) => (
                      <li
                        key={emp.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-navy-900">{emp.fullName}</span>
                          <span className="ml-2 font-mono text-slate-500">{emp.employeeCode}</span>
                          <span className="ml-2 text-slate-600">
                            · {emp.designation || emp.roleName}
                          </span>
                        </div>
                        <StatusText status={emp.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {detailTab === 'operations' && (
              <div className="space-y-3">
                <div>
                  <h5 className="text-xs font-bold text-navy-900">
                    Depot Routes ({selectedDepotRoutes.length})
                  </h5>
                  {selectedDepotRoutes.length === 0 ? (
                    <p className="mt-1 text-xs text-slate-500">
                      No routes configured for this depot yet.
                    </p>
                  ) : (
                    <ul className="mt-1.5 divide-y divide-slate-100 rounded-lg border border-slate-200 max-h-40 overflow-y-auto">
                      {selectedDepotRoutes.map((route) => (
                        <li
                          key={route.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-navy-900">{route.route_name}</span>
                            <span className="ml-2 font-mono text-slate-500">{route.route_code}</span>
                          </div>
                          <StatusText status={route.status} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <h5 className="text-xs font-bold text-navy-900">
                    Recent Date-Specific Trips ({selectedDepotTrips.length})
                  </h5>
                  {selectedDepotTrips.length === 0 ? (
                    <p className="mt-1 text-xs text-slate-500">
                      No trips scheduled for this depot yet.
                    </p>
                  ) : (
                    <ul className="mt-1.5 divide-y divide-slate-100 rounded-lg border border-slate-200 max-h-40 overflow-y-auto">
                      {selectedDepotTrips.map((trip) => (
                        <li
                          key={trip.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-mono font-bold text-navy-900">
                              {trip.trip_code}
                            </span>
                            <span className="ml-2 text-slate-700">{trip.routeName}</span>
                            <span className="ml-2 font-mono text-slate-500">
                              · {formatIsoDate(trip.journey_date)}
                            </span>
                          </div>
                          <StatusText status={trip.trip_status} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
        </ModalShell>
      )}

      {/* Add / Edit Depot Modal */}
      {formOpen && (
        <ModalShell
          title={editingDepot ? 'Edit Depot' : 'Add MSRTC Depot'}
          subtitle="Division reference is validated against registered divisions and PostgreSQL foreign keys."
          onClose={() => setFormOpen(false)}
        >
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {formError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {formError}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-navy-900">
                Assigned Division *
              </label>
              <select
                required
                value={form.division_id}
                onChange={(e) => setForm((f) => ({ ...f, division_id: e.target.value }))}
                className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              >
                <option value="">Select division…</option>
                {snapshot.divisions.map((div) => (
                  <option key={div.id} value={div.id}>
                    {div.name} ({div.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">Depot Code *</label>
                <input
                  type="text"
                  required
                  value={form.code}
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                  placeholder="e.g. VJP-DEP"
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm uppercase text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">Status</label>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, status: e.target.value as OrganizationStatus }))
                  }
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">Depot Name *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Vaijapur Depot"
                className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-navy-900">City *</label>
                <input
                  type="text"
                  required
                  value={form.city}
                  onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                  placeholder="Vaijapur"
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">District</label>
                <input
                  type="text"
                  value={form.district}
                  onChange={(e) => setForm((f) => ({ ...f, district: e.target.value }))}
                  placeholder="Chhatrapati Sambhajinagar"
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">State</label>
                <input
                  type="text"
                  value={form.state}
                  onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))}
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>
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
                {isSaving ? 'Saving…' : editingDepot ? 'Save Changes' : 'Create Depot'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
