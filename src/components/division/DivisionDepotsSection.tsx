import { useMemo, useState, type FormEvent } from 'react';
import {
  Building2,
  Edit3,
  Eye,
  Loader2,
  Lock,
  Plus,
  Search,
} from 'lucide-react';
import { DepotRecord, OrganizationStatus } from '../../types/database';
import { DivisionDepotInput, DivisionSnapshot } from '../../types/division';
import {
  createDivisionDepot,
  setDivisionDepotStatus,
  updateDivisionDepot,
} from '../../services/divisionService';
import { isSampleDevRecord } from '../../services/corporationService';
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

interface DivisionDepotsSectionProps {
  snapshot: DivisionSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
}

const EMPTY_FORM: DivisionDepotInput = {
  code: '',
  name: '',
  city: '',
  district: '',
  state: 'Maharashtra',
  status: 'active',
};

type DepotDetailTab = 'buses' | 'employees' | 'trips';

export function DivisionDepotsSection({
  snapshot,
  onDataChanged,
}: DivisionDepotsSectionProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrganizationStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDepot, setEditingDepot] = useState<DepotRecord | null>(null);
  const [viewingDepot, setViewingDepot] = useState<DepotRecord | null>(null);
  const [detailTab, setDetailTab] = useState<DepotDetailTab>('buses');
  const [form, setForm] = useState<DivisionDepotInput>(EMPTY_FORM);
  const [isSaving, setIsSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const canManageDepots = snapshot.permissions.canManageDepots;
  const divisionId = snapshot.division?.id ?? '';
  const divisionName = snapshot.division?.name ?? 'Assigned Division';

  const depotStatsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        busesTotal: number;
        busesActive: number;
        busesMaintenance: number;
        staffTotal: number;
        staffActive: number;
        routesCount: number;
        todayTrips: number;
        delayedTrips: number;
        readinessPct: number | null;
      }
    >();

    for (const dep of snapshot.depots) {
      const depBuses = snapshot.buses.filter((b) => b.depot_id === dep.id);
      const busesActive = depBuses.filter((b) => b.operational_status === 'active').length;
      const busesMaintenance = depBuses.filter(
        (b) => b.operational_status === 'maintenance'
      ).length;
      const depStaff = snapshot.employees.filter((e) => e.depotId === dep.id);
      const staffActive = depStaff.filter((e) => e.status === 'active').length;
      const routesCount = snapshot.routes.filter((r) => r.depot_id === dep.id).length;
      const todayTrips = snapshot.trips.filter(
        (t) => t.depot_id === dep.id && t.journey_date === snapshot.todayIsoDate
      );
      const delayedTrips = todayTrips.filter((t) => t.trip_status === 'delayed').length;
      const readinessPct =
        depBuses.length > 0 ? Math.round((busesActive / depBuses.length) * 100) : null;

      map.set(dep.id, {
        busesTotal: depBuses.length,
        busesActive,
        busesMaintenance,
        staffTotal: depStaff.length,
        staffActive,
        routesCount,
        todayTrips: todayTrips.length,
        delayedTrips,
        readinessPct,
      });
    }
    return map;
  }, [snapshot]);

  const filteredDepots = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.depots.filter((dep) => {
      if (statusFilter !== 'all' && dep.status !== statusFilter) return false;
      if (!q) return true;
      return (
        dep.name.toLowerCase().includes(q) ||
        dep.code.toLowerCase().includes(q) ||
        dep.city.toLowerCase().includes(q) ||
        (dep.district ?? '').toLowerCase().includes(q)
      );
    });
  }, [snapshot.depots, search, statusFilter]);

  const openCreate = () => {
    if (!canManageDepots) return;
    setEditingDepot(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (depot: DepotRecord) => {
    if (!canManageDepots) return;
    setEditingDepot(depot);
    setForm({
      code: depot.code,
      name: depot.name,
      city: depot.city,
      district: depot.district ?? '',
      state: depot.state,
      status: depot.status,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openDetails = (depot: DepotRecord) => {
    setDetailTab('buses');
    setViewingDepot(depot);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManageDepots || !divisionId) {
      setFormError('You do not have active division authority to modify depots.');
      return;
    }
    if (form.code.trim().length < 2 || form.name.trim().length < 2 || !form.city.trim()) {
      setFormError('Depot code, name, and city are required.');
      return;
    }

    setIsSaving(true);
    setFormError(null);
    try {
      if (editingDepot) {
        await updateDivisionDepot(divisionId, editingDepot.id, form);
        setModalOpen(false);
        await onDataChanged(`Updated depot ${form.name.trim()} (${form.code.trim().toUpperCase()}).`);
      } else {
        await createDivisionDepot(divisionId, form);
        setModalOpen(false);
        await onDataChanged(`Added depot ${form.name.trim()} to ${divisionName}.`);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save depot record.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleStatus = async (depot: DepotRecord) => {
    if (!canManageDepots || !divisionId) return;
    const nextStatus: OrganizationStatus = depot.status === 'active' ? 'inactive' : 'active';
    setBusyId(depot.id);
    setInlineError(null);
    try {
      await setDivisionDepotStatus(divisionId, depot.id, nextStatus);
      await onDataChanged(`Depot ${depot.name} marked as ${nextStatus}.`);
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Unable to update depot status.');
    } finally {
      setBusyId(null);
    }
  };

  const viewingBuses = useMemo(
    () => (viewingDepot ? snapshot.buses.filter((b) => b.depot_id === viewingDepot.id) : []),
    [viewingDepot, snapshot.buses]
  );
  const viewingEmployees = useMemo(
    () => (viewingDepot ? snapshot.employees.filter((e) => e.depotId === viewingDepot.id) : []),
    [viewingDepot, snapshot.employees]
  );
  const viewingTrips = useMemo(
    () =>
      viewingDepot
        ? snapshot.trips.filter((t) => t.depot_id === viewingDepot.id).slice(0, 30)
        : [],
    [viewingDepot, snapshot.trips]
  );

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Division Depots"
        subtitle={`Monitor depot performance, assigned fleet, staff, and scheduled services within ${divisionName}.`}
        action={
          canManageDepots ? (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Depot
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Read-only scope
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

      {/* Search & Status Filters */}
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
            placeholder="Search depot name, code, city, or district…"
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start sm:self-auto">
          {(['all', 'active', 'inactive'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                statusFilter === status
                  ? 'bg-white text-navy-900 shadow-sm'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              {status === 'all' ? 'All' : status === 'active' ? 'Active' : 'Inactive'}
            </button>
          ))}
        </div>
      </div>

      {/* Depots Performance Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filteredDepots.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                snapshot.depots.length === 0
                  ? 'No depots registered in this division'
                  : 'No depots match your filters'
              }
              description={
                snapshot.depots.length === 0
                  ? `No MSRTC depots are currently assigned to ${divisionName}.`
                  : 'Clear or adjust the search term or status filter.'
              }
              action={
                snapshot.depots.length === 0 && canManageDepots ? (
                  <button
                    type="button"
                    onClick={openCreate}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 text-xs font-semibold text-white hover:bg-navy-800"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Register First Depot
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
                  <th className="px-4 py-3">Depot</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3 text-right">Buses (Active/Total)</th>
                  <th className="px-4 py-3 text-right">Fleet Readiness</th>
                  <th className="px-4 py-3 text-right">Staff</th>
                  <th className="px-4 py-3 text-right">Today&apos;s Trips</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDepots.map((depot) => {
                  const stats = depotStatsMap.get(depot.id);
                  const isSample = isSampleDevRecord(depot.code, depot.name);
                  return (
                    <tr key={depot.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <Building2 className="h-4 w-4 shrink-0 text-navy-700" aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="font-semibold text-navy-900">{depot.name}</p>
                            <p className="font-mono text-xs text-slate-500">
                              {depot.code} · <DataOriginTag isSample={isSample} />
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <p className="font-medium text-slate-900">{depot.city}</p>
                        <p className="text-slate-500">
                          {depot.district ? `${depot.district}, ` : ''}
                          {depot.state}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        <span className="font-semibold text-navy-900">
                          {stats?.busesActive ?? 0}/{stats?.busesTotal ?? 0}
                        </span>
                        {(stats?.busesMaintenance ?? 0) > 0 && (
                          <p className="text-[11px] text-amber-700">
                            {stats?.busesMaintenance} maint.
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {stats?.readinessPct === null || stats?.readinessPct === undefined ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span
                            className={`font-semibold ${
                              stats.readinessPct >= 80
                                ? 'text-emerald-700'
                                : stats.readinessPct >= 50
                                  ? 'text-amber-700'
                                  : 'text-red-700'
                            }`}
                          >
                            {stats.readinessPct}%
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        <span className="font-semibold text-navy-900">
                          {stats?.staffActive ?? 0}/{stats?.staffTotal ?? 0}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        <span className="font-semibold text-navy-900">
                          {stats?.todayTrips ?? 0}
                        </span>
                        {(stats?.delayedTrips ?? 0) > 0 && (
                          <p className="text-[11px] font-semibold text-red-700">
                            {stats?.delayedTrips} delayed
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={depot.status} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openDetails(depot)}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            Details
                          </button>
                          {canManageDepots && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(depot)}
                                className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                              >
                                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={busyId === depot.id}
                                onClick={() => void handleToggleStatus(depot)}
                                className="inline-flex h-8 items-center rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                              >
                                {busyId === depot.id
                                  ? 'Updating…'
                                  : depot.status === 'active'
                                    ? 'Deactivate'
                                    : 'Activate'}
                              </button>
                            </>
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

      {/* Add / Edit Depot Modal */}
      {modalOpen && (
        <ModalShell
          title={editingDepot ? `Edit Depot — ${editingDepot.name}` : 'Add New Division Depot'}
          subtitle={`Parent division is locked to ${divisionName} under PostgreSQL RLS.`}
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
              <span className="font-semibold text-navy-900">Assigned Division:</span>{' '}
              {divisionName}
              {snapshot.division?.code ? ` (${snapshot.division.code})` : ''}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Depot Code *
                </label>
                <input
                  type="text"
                  required
                  value={form.code}
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                  placeholder="e.g. CIDCO-01"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm uppercase focus:border-navy-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-navy-900">
                  Status *
                </label>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, status: e.target.value as OrganizationStatus }))
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-navy-800 focus:outline-none"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">
                Depot Name *
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. CIDCO Bus Depot"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-800 focus:outline-none"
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
                  placeholder="City"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">District</label>
                <input
                  type="text"
                  value={form.district}
                  onChange={(e) => setForm((f) => ({ ...f, district: e.target.value }))}
                  placeholder="District"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">State *</label>
                <input
                  type="text"
                  required
                  value={form.state}
                  onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-navy-800 focus:outline-none"
                />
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
                {editingDepot ? 'Save Changes' : 'Create Depot'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Depot Operational Details Modal */}
      {viewingDepot && (
        <ModalShell
          title={`${viewingDepot.name} (${viewingDepot.code})`}
          subtitle={`${viewingDepot.city}${viewingDepot.district ? `, ${viewingDepot.district}` : ''} · ${divisionName}`}
          onClose={() => setViewingDepot(null)}
          maxWidthClass="max-w-3xl"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 border-b border-slate-200 pb-4">
              <div>
                <p className="text-[11px] font-semibold text-slate-500">Registered Buses</p>
                <p className="mt-1 font-mono text-lg font-bold text-navy-900 tabular-nums">
                  {viewingBuses.length}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-slate-500">Active Fleet</p>
                <p className="mt-1 font-mono text-lg font-bold text-emerald-700 tabular-nums">
                  {viewingBuses.filter((b) => b.operational_status === 'active').length}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-slate-500">Depot Staff</p>
                <p className="mt-1 font-mono text-lg font-bold text-navy-900 tabular-nums">
                  {viewingEmployees.length}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-slate-500">Logged Trips</p>
                <p className="mt-1 font-mono text-lg font-bold text-navy-900 tabular-nums">
                  {viewingTrips.length}
                </p>
              </div>
            </div>

            {/* Interactive Detail Tabs */}
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
              <button
                type="button"
                onClick={() => setDetailTab('buses')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  detailTab === 'buses'
                    ? 'bg-white text-navy-900 shadow-sm'
                    : 'text-slate-600 hover:text-navy-900'
                }`}
              >
                Assigned Buses ({viewingBuses.length})
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('employees')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  detailTab === 'employees'
                    ? 'bg-white text-navy-900 shadow-sm'
                    : 'text-slate-600 hover:text-navy-900'
                }`}
              >
                Depot Employees ({viewingEmployees.length})
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('trips')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  detailTab === 'trips'
                    ? 'bg-white text-navy-900 shadow-sm'
                    : 'text-slate-600 hover:text-navy-900'
                }`}
              >
                Recent Trips ({viewingTrips.length})
              </button>
            </div>

            {detailTab === 'buses' && (
              <div>
                {viewingBuses.length === 0 ? (
                  <EmptyStateBlock
                    title="No buses assigned to this depot"
                    description="Register vehicles under Bus Fleet to assign them to this depot."
                  />
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Registration No.</th>
                          <th className="px-3 py-2">Bus Type</th>
                          <th className="px-3 py-2 text-right">Capacity</th>
                          <th className="px-3 py-2">Current Trip</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {viewingBuses.map((bus) => (
                          <tr key={bus.id}>
                            <td className="px-3 py-2 font-mono font-semibold text-navy-900">
                              {bus.registration_number}
                            </td>
                            <td className="px-3 py-2 text-slate-700">{bus.busTypeName}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {bus.capacity}
                            </td>
                            <td className="px-3 py-2 text-slate-700">
                              {bus.currentTrip ? (
                                <span className="font-mono">
                                  {bus.currentTrip.tripCode} · {bus.currentTrip.routeCode}
                                </span>
                              ) : (
                                <span className="text-slate-400">No active trip</span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <StatusText status={bus.operational_status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {detailTab === 'employees' && (
              <div>
                {viewingEmployees.length === 0 ? (
                  <EmptyStateBlock
                    title="No employees assigned to this depot"
                    description="Approved staff assigned to this depot will appear here."
                  />
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Employee</th>
                          <th className="px-3 py-2">Role &amp; Designation</th>
                          <th className="px-3 py-2">Contact</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {viewingEmployees.map((emp) => (
                          <tr key={emp.id}>
                            <td className="px-3 py-2">
                              <p className="font-semibold text-navy-900">{emp.fullName}</p>
                              <p className="font-mono text-[11px] text-slate-500">
                                {emp.employeeCode}
                              </p>
                            </td>
                            <td className="px-3 py-2 text-slate-700">
                              <p className="font-medium">{emp.roleName}</p>
                              {emp.designation && (
                                <p className="text-[11px] text-slate-500">{emp.designation}</p>
                              )}
                            </td>
                            <td className="px-3 py-2 text-slate-600">
                              <p>{emp.email ?? '—'}</p>
                              <p className="font-mono text-[11px]">{emp.phone ?? '—'}</p>
                            </td>
                            <td className="px-3 py-2">
                              <StatusText status={emp.status} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {detailTab === 'trips' && (
              <div>
                {viewingTrips.length === 0 ? (
                  <EmptyStateBlock
                    title="No scheduled trips for this depot"
                    description="Date-specific services scheduled under this depot will appear here."
                  />
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Trip &amp; Date</th>
                          <th className="px-3 py-2">Route</th>
                          <th className="px-3 py-2">Bus</th>
                          <th className="px-3 py-2">Schedule</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {viewingTrips.map((trip) => (
                          <tr key={trip.id}>
                            <td className="px-3 py-2 font-mono">
                              <p className="font-semibold text-navy-900">{trip.trip_code}</p>
                              <p className="text-[11px] text-slate-500">
                                {formatIsoDate(trip.journey_date)}
                              </p>
                            </td>
                            <td className="px-3 py-2 text-slate-700">
                              <p className="font-medium text-navy-900">{trip.routeName}</p>
                              <p className="text-[11px] text-slate-500">{trip.routeCode}</p>
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-700">
                              {trip.busRegistrationNumber ?? 'Unassigned'}
                            </td>
                            <td className="px-3 py-2 font-mono tabular-nums text-slate-700">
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
            )}

            <div className="flex items-center justify-between border-t border-slate-200 pt-3 text-[11px] text-slate-500">
              <span>Created {formatDateTime(viewingDepot.created_at)}</span>
              <span>Last updated {formatDateTime(viewingDepot.updated_at)}</span>
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
}
