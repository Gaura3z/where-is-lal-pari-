import { useMemo, useState, type FormEvent } from 'react';
import { Database, Eye, Pencil, Plus, Power, Search } from 'lucide-react';
import { CorporationSnapshot, DivisionInput } from '../../types/corporation';
import { DivisionRecord, OrganizationStatus } from '../../types/database';
import {
  createDivision,
  isSampleDevRecord,
  setDivisionStatus,
  syncAll31MsrtcDivisionsAndDepots,
  updateDivision,
} from '../../services/corporationService';
import {
  DataOriginTag,
  EmptyStateBlock,
  formatDateTime,
  ModalShell,
  SectionHeader,
  StatusText,
} from './corporationUi';

interface DivisionsSectionProps {
  snapshot: CorporationSnapshot;
  canModify?: boolean;
  onDataChanged: (notice: string) => Promise<void>;
}

interface DivisionOperationalMetrics {
  depots: number;
  activeDepots: number;
  buses: number;
  activeBuses: number;
  maintenanceBuses: number;
  employees: number;
  routes: number;
  todayTrips: number;
  delayedTrips: number;
}

const EMPTY_METRICS: DivisionOperationalMetrics = {
  depots: 0,
  activeDepots: 0,
  buses: 0,
  activeBuses: 0,
  maintenanceBuses: 0,
  employees: 0,
  routes: 0,
  todayTrips: 0,
  delayedTrips: 0,
};

const EMPTY_FORM: DivisionInput = {
  code: '',
  name: '',
  region: '',
  status: 'active',
};

export function DivisionsSection({
  snapshot,
  canModify = true,
  onDataChanged,
}: DivisionsSectionProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrganizationStatus>('all');
  const [selectedDivision, setSelectedDivision] = useState<DivisionRecord | null>(null);
  const [editingDivision, setEditingDivision] = useState<DivisionRecord | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<DivisionInput>(EMPTY_FORM);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncingCatalog, setIsSyncingCatalog] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const metricsByDivisionId = useMemo(() => {
    const map = new Map<string, DivisionOperationalMetrics>();
    for (const div of snapshot.divisions) {
      map.set(div.id, { ...EMPTY_METRICS });
    }
    for (const depot of snapshot.depots) {
      const entry = map.get(depot.division_id);
      if (entry) {
        entry.depots += 1;
        if (depot.status === 'active') entry.activeDepots += 1;
      }
    }
    for (const bus of snapshot.buses) {
      const entry = map.get(bus.divisionId);
      if (entry) {
        entry.buses += 1;
        if (bus.operational_status === 'active') entry.activeBuses += 1;
        if (bus.operational_status === 'maintenance') entry.maintenanceBuses += 1;
      }
    }
    for (const emp of snapshot.employees) {
      if (emp.divisionId) {
        const entry = map.get(emp.divisionId);
        if (entry) entry.employees += 1;
      }
    }
    for (const route of snapshot.routes) {
      const entry = map.get(route.divisionId);
      if (entry) entry.routes += 1;
    }
    for (const trip of snapshot.trips) {
      const entry = map.get(trip.divisionId);
      if (entry) {
        if (trip.journey_date === snapshot.todayIsoDate) entry.todayTrips += 1;
        if (trip.trip_status === 'delayed') entry.delayedTrips += 1;
      }
    }
    return map;
  }, [
    snapshot.divisions,
    snapshot.depots,
    snapshot.buses,
    snapshot.employees,
    snapshot.routes,
    snapshot.trips,
    snapshot.todayIsoDate,
  ]);

  const depotBusCounts = useMemo(() => {
    const map = new Map<string, { buses: number; staff: number }>();
    for (const dep of snapshot.depots) {
      map.set(dep.id, { buses: 0, staff: 0 });
    }
    for (const bus of snapshot.buses) {
      const entry = map.get(bus.depot_id);
      if (entry) entry.buses += 1;
    }
    for (const emp of snapshot.employees) {
      if (emp.depotId) {
        const entry = map.get(emp.depotId);
        if (entry) entry.staff += 1;
      }
    }
    return map;
  }, [snapshot.depots, snapshot.buses, snapshot.employees]);

  const filteredDivisions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.divisions.filter((div) => {
      if (statusFilter !== 'all' && div.status !== statusFilter) return false;
      if (!q) return true;
      return (
        div.name.toLowerCase().includes(q) ||
        div.code.toLowerCase().includes(q) ||
        (div.region ?? '').toLowerCase().includes(q)
      );
    });
  }, [snapshot.divisions, search, statusFilter]);

  const openCreateModal = () => {
    if (!canModify) return;
    setEditingDivision(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (division: DivisionRecord) => {
    if (!canModify) return;
    setEditingDivision(division);
    setForm({
      code: division.code,
      name: division.name,
      region: division.region ?? '',
      status: division.status,
    });
    setFormError(null);
    setFormOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canModify) return;
    if (!form.code.trim() || !form.name.trim()) {
      setFormError('Division code and division name are required.');
      return;
    }
    setIsSaving(true);
    setFormError(null);
    try {
      if (editingDivision) {
        await updateDivision(editingDivision.id, form);
        setFormOpen(false);
        await onDataChanged(`Updated division "${form.name.trim()}".`);
      } else {
        await createDivision(form);
        setFormOpen(false);
        await onDataChanged(`Added division "${form.name.trim()}".`);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save division.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleStatus = async (division: DivisionRecord) => {
    if (!canModify) return;
    const nextStatus: OrganizationStatus = division.status === 'active' ? 'inactive' : 'active';
    setIsSaving(true);
    try {
      await setDivisionStatus(division.id, nextStatus);
      await onDataChanged(
        `${nextStatus === 'active' ? 'Activated' : 'Deactivated'} division "${division.name}".`
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to update division status.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSyncAll31Catalog = async () => {
    if (!canModify || isSyncingCatalog) return;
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

  const selectedMetrics = selectedDivision
    ? metricsByDivisionId.get(selectedDivision.id) ?? EMPTY_METRICS
    : null;
  const selectedDepots = selectedDivision
    ? snapshot.depots.filter((d) => d.division_id === selectedDivision.id)
    : [];

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Division Management"
        subtitle="Manage all 31 official Maharashtra MSRTC regional divisions, associated depots, and division-level fleet, workforce, and service summaries."
        action={
          canModify ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isSyncingCatalog}
                onClick={() => void handleSyncAll31Catalog()}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-navy-900 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 transition-colors hover:bg-blue-50 disabled:opacity-60 whitespace-nowrap"
              >
                <Database className="h-4 w-4" aria-hidden="true" />
                {isSyncingCatalog ? 'Syncing 31 Divisions…' : 'Sync All 31 Divisions & Depots'}
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Division
              </button>
            </div>
          ) : undefined
        }
      />

      {syncError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
          {syncError}
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by division name, code, or region…"
            className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-navy-900 placeholder:text-slate-400 focus:border-navy-800 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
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

      {/* Divisions Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filteredDivisions.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                snapshot.divisions.length === 0
                  ? 'No divisions registered yet'
                  : 'No divisions match your filter'
              }
              description={
                snapshot.divisions.length === 0
                  ? 'Create an official MSRTC division to begin onboarding depots and fleet inventory.'
                  : 'Try clearing the search query or switching the status filter.'
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Division</th>
                  <th className="px-4 py-3">Region</th>
                  <th className="px-4 py-3 text-right">Depots</th>
                  <th className="px-4 py-3 text-right">Fleet (Act / Mnt)</th>
                  <th className="px-4 py-3 text-right">Employees</th>
                  <th className="px-4 py-3 text-right">Today / Delayed</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Origin</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDivisions.map((division) => {
                  const counts = metricsByDivisionId.get(division.id) ?? EMPTY_METRICS;
                  const isSample = isSampleDevRecord(division.code, division.name);

                  return (
                    <tr key={division.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-navy-900">{division.name}</p>
                        <p className="font-mono text-xs text-slate-500">{division.code}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{division.region ?? '—'}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-navy-900">
                        {counts.depots}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        <span className="font-semibold text-navy-900">{counts.buses}</span>
                        <span className="text-slate-400"> (</span>
                        <span className="text-emerald-800">{counts.activeBuses}</span>
                        <span className="text-slate-400">/</span>
                        <span className={counts.maintenanceBuses > 0 ? 'text-amber-800' : 'text-slate-500'}>
                          {counts.maintenanceBuses}
                        </span>
                        <span className="text-slate-400">)</span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-navy-900">
                        {counts.employees}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        <span className="text-navy-900">{counts.todayTrips}</span>
                        <span className="text-slate-400"> / </span>
                        <span className={counts.delayedTrips > 0 ? 'font-bold text-red-700' : 'text-slate-500'}>
                          {counts.delayedTrips}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={division.status} />
                      </td>
                      <td className="px-4 py-3">
                        <DataOriginTag isSample={isSample} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedDivision(division)}
                            title="View division details & operational summary"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-navy-900"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          {canModify && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(division)}
                                title="Edit division"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-navy-900"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => void handleToggleStatus(division)}
                                title={
                                  division.status === 'active'
                                    ? 'Deactivate division'
                                    : 'Activate division'
                                }
                                className={`inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                                  division.status === 'active'
                                    ? 'border-red-200 text-red-700 hover:bg-red-50'
                                    : 'border-emerald-200 text-emerald-800 hover:bg-emerald-50'
                                }`}
                              >
                                <Power className="h-3 w-3" aria-hidden="true" />
                                {division.status === 'active' ? 'Deactivate' : 'Activate'}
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

      {/* Division Details & Operational Summary Modal */}
      {selectedDivision && selectedMetrics && (
        <ModalShell
          title={selectedDivision.name}
          subtitle={`Division Code: ${selectedDivision.code} · Operational Summary`}
          onClose={() => setSelectedDivision(null)}
          maxWidthClass="max-w-2xl"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-semibold text-slate-500">Depots</p>
                <p className="mt-1 font-display text-2xl font-bold text-navy-900 tabular-nums">
                  {selectedMetrics.depots}
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {selectedMetrics.activeDepots} active
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-semibold text-slate-500">Registered Buses</p>
                <p className="mt-1 font-display text-2xl font-bold text-navy-900 tabular-nums">
                  {selectedMetrics.buses}
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {selectedMetrics.activeBuses} active · {selectedMetrics.maintenanceBuses} maint
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-semibold text-slate-500">Staff &amp; Routes</p>
                <p className="mt-1 font-display text-2xl font-bold text-navy-900 tabular-nums">
                  {selectedMetrics.employees}
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {selectedMetrics.routes} official routes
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

            <dl className="grid grid-cols-1 gap-2 border-y border-slate-200 py-3 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Region</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {selectedDivision.region ?? 'Not specified'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Status</dt>
                <dd className="mt-0.5">
                  <StatusText status={selectedDivision.status} />
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Created</dt>
                <dd className="mt-0.5 font-mono text-slate-700 tabular-nums">
                  {formatDateTime(selectedDivision.created_at)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Last Updated</dt>
                <dd className="mt-0.5 font-mono text-slate-700 tabular-nums">
                  {formatDateTime(selectedDivision.updated_at)}
                </dd>
              </div>
            </dl>

            <div>
              <h4 className="text-xs font-bold tracking-wide text-slate-700">
                Associated Depots ({selectedDepots.length})
              </h4>
              {selectedDepots.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  No depots are currently assigned to this division.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {selectedDepots.map((dep) => {
                    const stats = depotBusCounts.get(dep.id) ?? { buses: 0, staff: 0 };
                    return (
                      <li
                        key={dep.id}
                        className="flex flex-col gap-1 px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <span className="font-semibold text-navy-900">{dep.name}</span>
                          <span className="ml-2 font-mono text-slate-500">{dep.code}</span>
                          <span className="ml-2 text-slate-500">· {dep.city}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                            {stats.buses} buses · {stats.staff} staff
                          </span>
                          <StatusText status={dep.status} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </ModalShell>
      )}

      {/* Add / Edit Division Modal */}
      {formOpen && canModify && (
        <ModalShell
          title={editingDivision ? 'Edit Division' : 'Add MSRTC Division'}
          subtitle="Authorized Corporation operation enforced by Supabase RLS."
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
                  Division Code *
                </label>
                <input
                  type="text"
                  required
                  value={form.code}
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                  placeholder="e.g. CSN-DIV"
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
              <label className="block text-xs font-semibold text-navy-900">
                Division Name *
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Chhatrapati Sambhajinagar Division"
                className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-navy-900">Region</label>
              <input
                type="text"
                value={form.region}
                onChange={(e) => setForm((f) => ({ ...f, region: e.target.value }))}
                placeholder="e.g. Marathwada"
                className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              />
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
                {isSaving
                  ? 'Saving…'
                  : editingDivision
                    ? 'Save Changes'
                    : 'Create Division'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
