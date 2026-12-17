import { useMemo, useState, type FormEvent } from 'react';
import { Pencil, Plus, Power, Search } from 'lucide-react';
import { BusStandInput, CorporationSnapshot } from '../../types/corporation';
import { BusStandRecord, OrganizationStatus } from '../../types/database';
import {
  createBusStand,
  isSampleDevRecord,
  setBusStandStatus,
  updateBusStand,
} from '../../services/corporationService';
import {
  DataOriginTag,
  EmptyStateBlock,
  ModalShell,
  SectionHeader,
  StatusText,
} from './corporationUi';

interface BusStandsSectionProps {
  snapshot: CorporationSnapshot;
  onDataChanged: (notice: string) => Promise<void>;
}

export function BusStandsSection({ snapshot, onDataChanged }: BusStandsSectionProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrganizationStatus>('all');
  const [editingStand, setEditingStand] = useState<BusStandRecord | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<BusStandInput>({
    code: '',
    name: '',
    city: '',
    district: '',
    state: 'Maharashtra',
    depot_id: null,
    status: 'active',
  });
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const depotMap = useMemo(
    () => new Map(snapshot.depots.map((d) => [d.id, d])),
    [snapshot.depots]
  );

  const filteredStands = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.busStands.filter((stand) => {
      if (statusFilter !== 'all' && stand.status !== statusFilter) return false;
      if (!q) return true;
      const depotName = stand.depot_id ? (depotMap.get(stand.depot_id)?.name ?? '') : '';
      return (
        stand.name.toLowerCase().includes(q) ||
        stand.code.toLowerCase().includes(q) ||
        stand.city.toLowerCase().includes(q) ||
        (stand.district ?? '').toLowerCase().includes(q) ||
        depotName.toLowerCase().includes(q)
      );
    });
  }, [snapshot.busStands, search, statusFilter, depotMap]);

  const openCreateModal = () => {
    setEditingStand(null);
    setForm({
      code: '',
      name: '',
      city: '',
      district: '',
      state: 'Maharashtra',
      depot_id: snapshot.depots[0]?.id ?? null,
      status: 'active',
    });
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (stand: BusStandRecord) => {
    setEditingStand(stand);
    setForm({
      code: stand.code,
      name: stand.name,
      city: stand.city,
      district: stand.district ?? '',
      state: stand.state,
      depot_id: stand.depot_id,
      status: stand.status,
    });
    setFormError(null);
    setFormOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.code.trim() || !form.name.trim() || !form.city.trim()) {
      setFormError('Bus stand code, name, and city are required.');
      return;
    }
    setIsSaving(true);
    setFormError(null);
    try {
      if (editingStand) {
        await updateBusStand(editingStand.id, form);
        setFormOpen(false);
        await onDataChanged(`Updated bus stand "${form.name.trim()}".`);
      } else {
        await createBusStand(form);
        setFormOpen(false);
        await onDataChanged(`Added bus stand "${form.name.trim()}".`);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save bus stand.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleStatus = async (stand: BusStandRecord) => {
    const nextStatus: OrganizationStatus = stand.status === 'active' ? 'inactive' : 'active';
    setIsSaving(true);
    setFormError(null);
    try {
      await setBusStandStatus(stand.id, nextStatus);
      await onDataChanged(
        `${nextStatus === 'active' ? 'Activated' : 'Deactivated'} bus stand "${stand.name}".`
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to update bus stand status.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Bus Stands Directory"
        subtitle="Manage MSRTC bus stands, stops, and terminal references used by official routes."
        action={
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Bus Stand
          </button>
        }
      />

      {/* Search & Filter */}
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
            placeholder="Search stand name, code, city, or depot…"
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

      {/* Bus Stands Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filteredStands.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                snapshot.busStands.length === 0
                  ? 'No bus stands registered yet'
                  : 'No bus stands match your filter'
              }
              description="Add verified bus stands so routes and ordered route stops can reference them cleanly."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Bus Stand Name</th>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Linked Depot</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Origin</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStands.map((stand) => {
                  const linkedDepot = stand.depot_id ? depotMap.get(stand.depot_id) : undefined;
                  const isSample = isSampleDevRecord(stand.code, stand.name, linkedDepot?.code);
                  return (
                    <tr key={stand.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-semibold text-navy-900">{stand.name}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{stand.code}</td>
                      <td className="px-4 py-3 text-slate-700">
                        {stand.city}
                        {stand.district ? `, ${stand.district}` : ''} · {stand.state}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {linkedDepot ? linkedDepot.name : 'Shared / Unlinked'}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={stand.status} />
                      </td>
                      <td className="px-4 py-3">
                        <DataOriginTag isSample={isSample} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(stand)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-100 whitespace-nowrap"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleToggleStatus(stand)}
                            className={`inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                              stand.status === 'active'
                                ? 'border-red-200 text-red-700 hover:bg-red-50'
                                : 'border-emerald-200 text-emerald-800 hover:bg-emerald-50'
                            }`}
                          >
                            <Power className="h-3 w-3" aria-hidden="true" />
                            {stand.status === 'active' ? 'Deactivate' : 'Activate'}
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

      {/* Add / Edit Bus Stand Modal */}
      {formOpen && (
        <ModalShell
          title={editingStand ? `Edit Bus Stand ${editingStand.code}` : 'Add Bus Stand'}
          subtitle="Bus stands can be linked to an MSRTC depot or shared across routes."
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
                <label className="block text-xs font-semibold text-navy-900">Stand Code *</label>
                <input
                  type="text"
                  required
                  value={form.code}
                  onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                  placeholder="e.g. STD-VJP"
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
                Bus Stand Name *
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Vaijapur Bus Stand"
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
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-navy-900">District</label>
                <input
                  type="text"
                  value={form.district}
                  onChange={(e) => setForm((f) => ({ ...f, district: e.target.value }))}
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

            <div>
              <label className="block text-xs font-semibold text-navy-900">
                Linked Depot (Optional)
              </label>
              <select
                value={form.depot_id ?? ''}
                onChange={(e) =>
                  setForm((f) => ({ ...f, depot_id: e.target.value || null }))
                }
                className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
              >
                <option value="">None (Shared / Intermediate Stand)</option>
                {snapshot.depots.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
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
                {isSaving ? 'Saving…' : editingStand ? 'Save Changes' : 'Add Bus Stand'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
