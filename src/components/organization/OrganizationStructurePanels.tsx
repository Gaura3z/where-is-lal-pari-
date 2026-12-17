import { FormEvent, useMemo, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Pencil,
  Plus,
  Search,
  UserCheck,
  UserMinus,
} from 'lucide-react';
import {
  DepartmentInput,
  DepartmentRecord,
  DepartmentScope,
  DesignationInput,
  DesignationRecord,
  OfficerAssignmentRecord,
  OrganizationalPositionInput,
  OrganizationalPositionRecord,
  OrganizationWorkspaceSnapshot,
  PositionScope,
} from '../../types/organization';
import { DepotInput, DivisionInput } from '../../types/corporation';
import { DepotRecord, DivisionRecord, OrganizationStatus } from '../../types/database';
import {
  assignOfficerToPosition,
  createOrgDepartment,
  createOrgDepot,
  createOrgDesignation,
  createOrgDivision,
  createOrgPosition,
  updateOfficerAssignment,
  updateOrgDepartment,
  updateOrgDepot,
  updateOrgDesignation,
  updateOrgDivision,
  updateOrgPosition,
} from '../../services/organizationService';
import {
  EmptyStateBlock,
  formatDateTime,
  humanizeCode,
  ModalShell,
  StatusText,
} from '../corporation/corporationUi';

interface PanelCommonProps {
  snapshot: OrganizationWorkspaceSnapshot;
  onMutated: (notice: string) => Promise<void>;
}

// ============================================================================
// 1. DIVISIONS PANEL
// ============================================================================
export function OrgDivisionsPanel({ snapshot, onMutated }: PanelCommonProps) {
  const canManage = snapshot.callerScope.canManageCorporation;
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrganizationStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DivisionRecord | null>(null);
  const [form, setForm] = useState<DivisionInput>({
    code: '',
    name: '',
    region: '',
    status: 'active',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.divisions.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.code.toLowerCase().includes(q) ||
        d.name.toLowerCase().includes(q) ||
        (d.region ?? '').toLowerCase().includes(q)
      );
    });
  }, [snapshot.divisions, search, statusFilter]);

  function openCreate() {
    setEditing(null);
    setForm({ code: '', name: '', region: '', status: 'active' });
    setError(null);
    setModalOpen(true);
  }

  function openEdit(item: DivisionRecord) {
    setEditing(item);
    setForm({
      code: item.code,
      name: item.name,
      region: item.region ?? '',
      status: item.status,
    });
    setError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (editing) {
        await updateOrgDivision(editing.id, form);
        setModalOpen(false);
        await onMutated(`Division ${form.name} updated.`);
      } else {
        await createOrgDivision(form);
        setModalOpen(false);
        await onMutated(`Division ${form.name} (${form.code.toUpperCase()}) created.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save division.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-display text-base font-bold text-navy-900">
            MSRTC Divisions
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            {canManage
              ? 'Manage state transport divisions. Deactivated divisions are retained for historical audit integrity.'
              : 'Read-only view of your assigned MSRTC division.'}
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Division
          </button>
        )}
      </div>

      <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search division code, name, or region…"
            className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-navy-700 focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start sm:self-auto">
          {(['all', 'active', 'inactive'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-white text-navy-900 shadow-sm'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              {st === 'all' ? 'All' : humanizeCode(st)}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title="No divisions match your filter"
              description={
                canManage
                  ? 'Add an official MSRTC division to start assigning depots and division officers.'
                  : 'No division records are currently assigned to your scope.'
              }
              action={
                canManage ? (
                  <button
                    type="button"
                    onClick={openCreate}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add First Division
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-5 py-3 font-semibold">Code</th>
                <th className="px-4 py-3 font-semibold">Division Name</th>
                <th className="px-4 py-3 font-semibold">Region</th>
                <th className="px-4 py-3 font-semibold text-right">Depots</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                {canManage && <th className="px-5 py-3 font-semibold text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((div) => {
                const depotCount = snapshot.depots.filter((dep) => dep.division_id === div.id).length;
                return (
                  <tr key={div.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono font-semibold text-navy-900">{div.code}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{div.name}</td>
                    <td className="px-4 py-3 text-slate-600">{div.region || '—'}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                      {depotCount}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={div.status} />
                    </td>
                    {canManage && (
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openEdit(div)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-100 whitespace-nowrap"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {modalOpen && (
        <ModalShell
          title={editing ? 'Edit Division' : 'Add MSRTC Division'}
          subtitle="Division records use soft deactivation only to preserve fleet and staff audit logs."
          onClose={() => setModalOpen(false)}
        >
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Division Code</label>
                <input
                  type="text"
                  required
                  value={form.code}
                  onChange={(e) => setForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                  placeholder="CSN"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:border-navy-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Status</label>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, status: e.target.value as OrganizationStatus }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Division Name</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Chhatrapati Sambhajinagar Division"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Region (Optional)</label>
              <input
                type="text"
                value={form.region}
                onChange={(e) => setForm((p) => ({ ...p, region: e.target.value }))}
                placeholder="Marathwada"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-10 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {editing ? 'Save Changes' : 'Create Division'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </section>
  );
}

// ============================================================================
// 2. DEPOTS PANEL (Corporation globally; Division Officer strictly own division)
// ============================================================================
export function OrgDepotsPanel({ snapshot, onMutated }: PanelCommonProps) {
  const canManage = snapshot.callerScope.canManageDivision;
  const isDivisionOnly =
    !snapshot.callerScope.canManageCorporation && snapshot.callerScope.canManageDivision;

  const [search, setSearch] = useState('');
  const [divisionFilter, setDivisionFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DepotRecord | null>(null);
  const [form, setForm] = useState<DepotInput>({
    division_id: snapshot.callerScope.divisionId ?? snapshot.divisions[0]?.id ?? '',
    code: '',
    name: '',
    city: '',
    district: '',
    state: 'Maharashtra',
    status: 'active',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const divMap = useMemo(
    () => new Map(snapshot.divisions.map((d) => [d.id, d])),
    [snapshot.divisions]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.depots.filter((dep) => {
      if (divisionFilter !== 'all' && dep.division_id !== divisionFilter) return false;
      if (!q) return true;
      const divName = divMap.get(dep.division_id)?.name ?? '';
      return (
        dep.code.toLowerCase().includes(q) ||
        dep.name.toLowerCase().includes(q) ||
        dep.city.toLowerCase().includes(q) ||
        divName.toLowerCase().includes(q)
      );
    });
  }, [snapshot.depots, divisionFilter, search, divMap]);

  function openCreate() {
    setEditing(null);
    setForm({
      division_id: snapshot.callerScope.divisionId ?? snapshot.divisions[0]?.id ?? '',
      code: '',
      name: '',
      city: '',
      district: '',
      state: 'Maharashtra',
      status: 'active',
    });
    setError(null);
    setModalOpen(true);
  }

  function openEdit(dep: DepotRecord) {
    setEditing(dep);
    setForm({
      division_id: dep.division_id,
      code: dep.code,
      name: dep.name,
      city: dep.city,
      district: dep.district ?? '',
      state: dep.state || 'Maharashtra',
      status: dep.status,
    });
    setError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (editing) {
        await updateOrgDepot(editing.id, form);
        setModalOpen(false);
        await onMutated(`Depot ${form.name} updated.`);
      } else {
        await createOrgDepot(form);
        setModalOpen(false);
        await onMutated(`Depot ${form.name} (${form.code.toUpperCase()}) created.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save depot.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-display text-base font-bold text-navy-900">
            MSRTC Depots
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            {isDivisionOnly
              ? 'Manage depots strictly within your assigned MSRTC division.'
              : canManage
                ? 'Manage operating depots linked to active divisions across Maharashtra.'
                : 'Read-only depot structure for your assigned scope.'}
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            disabled={snapshot.divisions.length === 0}
            onClick={openCreate}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Depot
          </button>
        )}
      </div>

      <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search depot code, name, or city…"
            className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-navy-700 focus:outline-none"
          />
        </div>
        {snapshot.divisions.length > 1 && (
          <select
            value={divisionFilter}
            onChange={(e) => setDivisionFilter(e.target.value)}
            aria-label="Filter by division"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 focus:border-navy-700 focus:outline-none"
          >
            <option value="all">All Divisions</option>
            {snapshot.divisions.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.code})
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title="No depots found"
              description="Create depots under an active division so employees, buses, and routes can be assigned accurately."
              action={
                canManage && snapshot.divisions.length > 0 ? (
                  <button
                    type="button"
                    onClick={openCreate}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add Depot
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-5 py-3 font-semibold">Code</th>
                <th className="px-4 py-3 font-semibold">Depot Name</th>
                <th className="px-4 py-3 font-semibold">Division</th>
                <th className="px-4 py-3 font-semibold">City / District</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                {canManage && <th className="px-5 py-3 font-semibold text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((dep) => {
                const parent = divMap.get(dep.division_id);
                return (
                  <tr key={dep.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono font-semibold text-navy-900">{dep.code}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{dep.name}</td>
                    <td className="px-4 py-3 text-slate-700">{parent?.name ?? '—'}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {dep.city}
                      {dep.district ? ` · ${dep.district}` : ''}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={dep.status} />
                    </td>
                    {canManage && (
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openEdit(dep)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-100 whitespace-nowrap"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {modalOpen && (
        <ModalShell
          title={editing ? 'Edit Depot' : 'Add MSRTC Depot'}
          subtitle="Depots must belong to an authorized parent division."
          onClose={() => setModalOpen(false)}
        >
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700">Parent Division</label>
              <select
                required
                disabled={isDivisionOnly}
                value={form.division_id}
                onChange={(e) => setForm((p) => ({ ...p, division_id: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none disabled:bg-slate-50"
              >
                {snapshot.divisions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Depot Code</label>
                <input
                  type="text"
                  required
                  value={form.code}
                  onChange={(e) => setForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                  placeholder="VJP"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:border-navy-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Status</label>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, status: e.target.value as OrganizationStatus }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Depot Name</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Vaijapur Depot"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">City / Town</label>
                <input
                  type="text"
                  required
                  value={form.city}
                  onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                  placeholder="Vaijapur"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">District</label>
                <input
                  type="text"
                  value={form.district}
                  onChange={(e) => setForm((p) => ({ ...p, district: e.target.value }))}
                  placeholder="Chhatrapati Sambhajinagar"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-10 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {editing ? 'Save Changes' : 'Create Depot'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </section>
  );
}

// ============================================================================
// 3. DEPARTMENTS PANEL (Corporation Admin manages; others read-only)
// ============================================================================
export function OrgDepartmentsPanel({ snapshot, onMutated }: PanelCommonProps) {
  const canManage = snapshot.callerScope.canManageCorporation && snapshot.schemaReady;
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DepartmentRecord | null>(null);
  const [form, setForm] = useState<DepartmentInput>({
    code: '',
    name: '',
    description: '',
    organizational_scope: 'all',
    status: 'active',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.departments.filter((d) => {
      if (!q) return true;
      return d.code.toLowerCase().includes(q) || d.name.toLowerCase().includes(q);
    });
  }, [snapshot.departments, search]);

  function openCreate() {
    setEditing(null);
    setForm({
      code: '',
      name: '',
      description: '',
      organizational_scope: 'all',
      status: 'active',
    });
    setError(null);
    setModalOpen(true);
  }

  function openEdit(dept: DepartmentRecord) {
    setEditing(dept);
    setForm({
      code: dept.code,
      name: dept.name,
      description: dept.description ?? '',
      organizational_scope: dept.organizational_scope,
      status: dept.status,
    });
    setError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (editing) {
        await updateOrgDepartment(editing.id, form);
        setModalOpen(false);
        await onMutated(`Department ${form.name} updated.`);
      } else {
        await createOrgDepartment(form);
        setModalOpen(false);
        await onMutated(`Department ${form.name} created.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save department.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-display text-base font-bold text-navy-900">
            Functional Departments
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Active departments automatically populate the public staff registration directory.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Department
          </button>
        )}
      </div>

      <div className="border-b border-slate-100 px-5 py-3">
        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search department code or name…"
            className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-navy-700 focus:outline-none"
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title="No departments configured yet"
              description="Add MSRTC departments such as Operations & Scheduling, Traffic Control, Running Crew, or Mechanical & Workshop."
              action={
                canManage ? (
                  <button
                    type="button"
                    onClick={openCreate}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add Department
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-5 py-3 font-semibold">Code</th>
                <th className="px-4 py-3 font-semibold">Department Name</th>
                <th className="px-4 py-3 font-semibold">Scope</th>
                <th className="px-4 py-3 font-semibold">Description</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                {canManage && <th className="px-5 py-3 font-semibold text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((dept) => (
                <tr key={dept.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3 font-mono font-semibold text-navy-900">{dept.code}</td>
                  <td className="px-4 py-3 font-semibold text-slate-900">{dept.name}</td>
                  <td className="px-4 py-3 text-slate-700">
                    {humanizeCode(dept.organizational_scope)}
                  </td>
                  <td className="px-4 py-3 text-slate-600 max-w-xs truncate">
                    {dept.description || '—'}
                  </td>
                  <td className="px-4 py-3">
                    <StatusText status={dept.status} />
                  </td>
                  {canManage && (
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openEdit(dept)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-100 whitespace-nowrap"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {modalOpen && (
        <ModalShell
          title={editing ? 'Edit Department' : 'Add MSRTC Department'}
          subtitle="Departments classify designations, positions, and incoming staff registrations."
          onClose={() => setModalOpen(false)}
        >
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Department Code</label>
                <input
                  type="text"
                  required
                  value={form.code}
                  onChange={(e) => setForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                  placeholder="TRAFFIC_OPS"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:border-navy-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Scope</label>
                <select
                  value={form.organizational_scope}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      organizational_scope: e.target.value as DepartmentScope,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                >
                  <option value="all">All Levels</option>
                  <option value="corporation">Corporation HQ</option>
                  <option value="division">Division Office</option>
                  <option value="depot">Depot Operations</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Department Name</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Traffic Control & Dispatch"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Status</label>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, status: e.target.value as OrganizationStatus }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Description</label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Optional scope summary"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-10 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {editing ? 'Save Changes' : 'Create Department'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </section>
  );
}

// ============================================================================
// 4. DESIGNATIONS PANEL (Maps official titles to canonical 8 RBAC roles)
// ============================================================================
export function OrgDesignationsPanel({ snapshot, onMutated }: PanelCommonProps) {
  const canManage = snapshot.callerScope.canManageCorporation && snapshot.schemaReady;
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DesignationRecord | null>(null);
  const defaultRole = snapshot.roles.find((r) => r.code !== 'corporation') ?? snapshot.roles[0];
  const [form, setForm] = useState<DesignationInput>({
    code: '',
    name: '',
    role_id: defaultRole?.id ?? '',
    department_id: null,
    organizational_level: defaultRole?.scope_level ?? 'depot',
    description: '',
    allow_public_registration: true,
    status: 'active',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const roleMap = useMemo(() => new Map(snapshot.roles.map((r) => [r.id, r])), [snapshot.roles]);
  const deptMap = useMemo(
    () => new Map(snapshot.departments.map((d) => [d.id, d])),
    [snapshot.departments]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.designations.filter((des) => {
      if (!q) return true;
      const roleName = roleMap.get(des.role_id)?.name ?? '';
      return (
        des.code.toLowerCase().includes(q) ||
        des.name.toLowerCase().includes(q) ||
        roleName.toLowerCase().includes(q)
      );
    });
  }, [snapshot.designations, search, roleMap]);

  function openCreate() {
    const r = snapshot.roles.find((x) => x.code !== 'corporation') ?? snapshot.roles[0];
    setEditing(null);
    setForm({
      code: '',
      name: '',
      role_id: r?.id ?? '',
      department_id: null,
      organizational_level: r?.scope_level ?? 'depot',
      description: '',
      allow_public_registration: r?.code !== 'corporation',
      status: 'active',
    });
    setError(null);
    setModalOpen(true);
  }

  function openEdit(des: DesignationRecord) {
    setEditing(des);
    setForm({
      code: des.code,
      name: des.name,
      role_id: des.role_id,
      department_id: des.department_id,
      organizational_level: des.organizational_level,
      description: des.description ?? '',
      allow_public_registration: des.allow_public_registration,
      status: des.status,
    });
    setError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (editing) {
        await updateOrgDesignation(editing.id, form);
        setModalOpen(false);
        await onMutated(`Designation ${form.name} updated.`);
      } else {
        await createOrgDesignation(form);
        setModalOpen(false);
        await onMutated(`Designation ${form.name} created.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save designation.');
    } finally {
      setSubmitting(false);
    }
  }

  const selectedRole = roleMap.get(form.role_id);

  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-display text-base font-bold text-navy-900">
            Staff Designations & Role Mapping
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Map official MSRTC designations to canonical RBAC roles. Corporation Admin designations are strictly excluded from public registration.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Designation
          </button>
        )}
      </div>

      <div className="border-b border-slate-100 px-5 py-3">
        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search designation code, title, or role…"
            className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-navy-700 focus:outline-none"
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title="No designations configured yet"
              description="Define MSRTC staff designations (e.g. Divisional Controller, Depot Manager, Traffic Controller, Driver, Conductor) mapped to canonical roles."
              action={
                canManage ? (
                  <button
                    type="button"
                    onClick={openCreate}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add Designation
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-5 py-3 font-semibold">Code</th>
                <th className="px-4 py-3 font-semibold">Designation Title</th>
                <th className="px-4 py-3 font-semibold">Mapped RBAC Role</th>
                <th className="px-4 py-3 font-semibold">Department</th>
                <th className="px-4 py-3 font-semibold">Self-Registration</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                {canManage && <th className="px-5 py-3 font-semibold text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((des) => {
                const role = roleMap.get(des.role_id);
                const dept = des.department_id ? deptMap.get(des.department_id) : null;
                return (
                  <tr key={des.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono font-semibold text-navy-900">{des.code}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{des.name}</td>
                    <td className="px-4 py-3 text-slate-700">
                      {role?.name ?? '—'} · {humanizeCode(des.organizational_level)}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{dept?.name ?? '—'}</td>
                    <td className="px-4 py-3 text-slate-700">
                      {des.allow_public_registration ? 'Allowed' : 'Internal Only'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={des.status} />
                    </td>
                    {canManage && (
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openEdit(des)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-100 whitespace-nowrap"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {modalOpen && (
        <ModalShell
          title={editing ? 'Edit Designation' : 'Add Staff Designation'}
          subtitle="Every designation maps strictly to one of the 8 canonical MSRTC staff roles."
          onClose={() => setModalOpen(false)}
        >
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Designation Code</label>
                <input
                  type="text"
                  required
                  value={form.code}
                  onChange={(e) => setForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                  placeholder="DEPOT_MGR"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:border-navy-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Canonical RBAC Role</label>
                <select
                  required
                  value={form.role_id}
                  onChange={(e) => {
                    const nextRole = roleMap.get(e.target.value);
                    setForm((p) => ({
                      ...p,
                      role_id: e.target.value,
                      organizational_level: nextRole?.scope_level ?? p.organizational_level,
                      allow_public_registration:
                        nextRole?.code === 'corporation' ? false : p.allow_public_registration,
                    }));
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                >
                  {snapshot.roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.scope_level})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Designation Name</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Depot Manager (Class II)"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Department (Optional)</label>
                <select
                  value={form.department_id ?? ''}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, department_id: e.target.value || null }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                >
                  <option value="">None / General</option>
                  {snapshot.departments
                    .filter((d) => d.status === 'active')
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Status</label>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, status: e.target.value as OrganizationStatus }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2.5 text-xs text-slate-700">
              <input
                type="checkbox"
                disabled={selectedRole?.code === 'corporation'}
                checked={selectedRole?.code === 'corporation' ? false : form.allow_public_registration}
                onChange={(e) =>
                  setForm((p) => ({ ...p, allow_public_registration: e.target.checked }))
                }
                className="h-4 w-4 rounded border-slate-300 text-navy-900"
              />
              <span>
                Allow in public staff registration
                {selectedRole?.code === 'corporation'
                  ? ' (permanently disabled for Corporation Administrator)'
                  : ''}
              </span>
            </label>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-10 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {editing ? 'Save Changes' : 'Create Designation'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </section>
  );
}

// ============================================================================
// 5. POSITIONS & OFFICER ASSIGNMENTS PANEL
// ============================================================================
export function OrgPositionsAndOfficersPanel({ snapshot, onMutated }: PanelCommonProps) {
  const canManage = snapshot.callerScope.canManageDivision && snapshot.schemaReady;
  const isDivisionOnly =
    !snapshot.callerScope.canManageCorporation && snapshot.callerScope.canManageDivision;

  const [posModalOpen, setPosModalOpen] = useState(false);
  const [editingPos, setEditingPos] = useState<OrganizationalPositionRecord | null>(null);
  const [assignModalPos, setAssignModalPos] = useState<OrganizationalPositionRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const defaultRole = snapshot.roles.find((r) => r.code === 'depot_manager') ?? snapshot.roles[0];
  const [posForm, setPosForm] = useState<OrganizationalPositionInput>({
    code: '',
    title: '',
    role_id: defaultRole?.id ?? '',
    department_id: null,
    designation_id: null,
    organizational_scope: isDivisionOnly ? 'depot' : 'division',
    division_id: snapshot.callerScope.divisionId ?? snapshot.divisions[0]?.id ?? null,
    depot_id: snapshot.depots[0]?.id ?? null,
    reports_to_position_id: null,
    can_approve_registrations: true,
    status: 'active',
  });

  const [assignForm, setAssignForm] = useState({
    profile_id: '',
    reports_to_profile_id: '',
    replace_existing_active: true,
    notes: '',
  });

  const roleMap = useMemo(() => new Map(snapshot.roles.map((r) => [r.id, r])), [snapshot.roles]);
  const divMap = useMemo(() => new Map(snapshot.divisions.map((d) => [d.id, d])), [snapshot.divisions]);
  const depMap = useMemo(() => new Map(snapshot.depots.map((d) => [d.id, d])), [snapshot.depots]);
  const profMap = useMemo(
    () => new Map(snapshot.staffProfiles.map((p) => [p.id, p])),
    [snapshot.staffProfiles]
  );

  const activeAssignmentByPos = useMemo(() => {
    const map = new Map<string, OfficerAssignmentRecord>();
    for (const a of snapshot.officerAssignments) {
      if (a.assignment_status === 'active' && a.is_primary) {
        map.set(a.position_id, a);
      }
    }
    return map;
  }, [snapshot.officerAssignments]);

  const activeStaffProfiles = useMemo(
    () => snapshot.staffProfiles.filter((p) => p.status === 'active'),
    [snapshot.staffProfiles]
  );

  function openCreatePosition() {
    setEditingPos(null);
    setError(null);
    setPosForm({
      code: '',
      title: '',
      role_id: defaultRole?.id ?? '',
      department_id: null,
      designation_id: null,
      organizational_scope: isDivisionOnly ? 'depot' : 'division',
      division_id: snapshot.callerScope.divisionId ?? snapshot.divisions[0]?.id ?? null,
      depot_id: snapshot.depots[0]?.id ?? null,
      reports_to_position_id: null,
      can_approve_registrations: true,
      status: 'active',
    });
    setPosModalOpen(true);
  }

  function openEditPosition(pos: OrganizationalPositionRecord) {
    setEditingPos(pos);
    setError(null);
    setPosForm({
      code: pos.code,
      title: pos.title,
      role_id: pos.role_id,
      department_id: pos.department_id,
      designation_id: pos.designation_id,
      organizational_scope: pos.organizational_scope,
      division_id: pos.division_id,
      depot_id: pos.depot_id,
      reports_to_position_id: pos.reports_to_position_id,
      can_approve_registrations: pos.can_approve_registrations,
      status: pos.status,
    });
    setPosModalOpen(true);
  }

  function openAssignModal(pos: OrganizationalPositionRecord) {
    const current = activeAssignmentByPos.get(pos.id);
    setAssignModalPos(pos);
    setError(null);
    setAssignForm({
      profile_id: current?.profile_id ?? '',
      reports_to_profile_id: current?.reports_to_profile_id ?? '',
      replace_existing_active: Boolean(current),
      notes: '',
    });
  }

  async function handleSavePosition(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (editingPos) {
        await updateOrgPosition(editingPos.id, posForm);
        setPosModalOpen(false);
        await onMutated(`Position ${posForm.title} updated.`);
      } else {
        await createOrgPosition(posForm);
        setPosModalOpen(false);
        await onMutated(`Position ${posForm.title} (${posForm.code.toUpperCase()}) created.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save position.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAssignOfficer(e: FormEvent) {
    e.preventDefault();
    if (!assignModalPos) return;
    setSubmitting(true);
    setError(null);
    try {
      await assignOfficerToPosition({
        position_id: assignModalPos.id,
        profile_id: assignForm.profile_id,
        reports_to_profile_id: assignForm.reports_to_profile_id || null,
        is_primary: true,
        replace_existing_active: assignForm.replace_existing_active,
        notes: assignForm.notes,
      });
      setAssignModalPos(null);
      await onMutated(`Officer assigned to ${assignModalPos.title}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to assign officer.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeactivateAssignment(assignment: OfficerAssignmentRecord) {
    setSubmitting(true);
    setError(null);
    try {
      await updateOfficerAssignment(assignment.id, { assignment_status: 'inactive' });
      await onMutated('Officer assignment marked inactive.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to deactivate assignment.');
    } finally {
      setSubmitting(false);
    }
  }

  const eligibleOfficersForModal = useMemo(() => {
    if (!assignModalPos) return [];
    return activeStaffProfiles.filter((p) => {
      if (isDivisionOnly && p.id === snapshot.callerScope.userId) return false;
      if (assignModalPos.organizational_scope === 'division') {
        return p.division_id === assignModalPos.division_id;
      }
      if (assignModalPos.organizational_scope === 'depot') {
        return p.depot_id === assignModalPos.depot_id;
      }
      return true;
    });
  }, [assignModalPos, activeStaffProfiles, isDivisionOnly, snapshot.callerScope.userId]);

  const depotsForSelectedDivision = useMemo(() => {
    if (!posForm.division_id) return snapshot.depots;
    return snapshot.depots.filter((d) => d.division_id === posForm.division_id);
  }, [snapshot.depots, posForm.division_id]);

  return (
    <div className="space-y-6">
      {/* Positions Table */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-base font-bold text-navy-900">
              Organizational Positions & Assigned Officers
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Define official posts and assign verified active MSRTC officers. Only active staff within the matching division or depot scope can be assigned.
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={openCreatePosition}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Position
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          {snapshot.positions.length === 0 ? (
            <div className="p-6">
              <EmptyStateBlock
                title="No organizational positions defined yet"
                description="Create official posts (such as Divisional Controller or Depot Manager) and link verified active MSRTC officers to establish clear reporting lines."
                action={
                  canManage ? (
                    <button
                      type="button"
                      onClick={openCreatePosition}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Create First Position
                    </button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-5 py-3 font-semibold">Code</th>
                  <th className="px-4 py-3 font-semibold">Position Title</th>
                  <th className="px-4 py-3 font-semibold">Scope / Unit</th>
                  <th className="px-4 py-3 font-semibold">Current Active Officer</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  {canManage && <th className="px-5 py-3 font-semibold text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.positions.map((pos) => {
                  const role = roleMap.get(pos.role_id);
                  const div = pos.division_id ? divMap.get(pos.division_id) : null;
                  const dep = pos.depot_id ? depMap.get(pos.depot_id) : null;
                  const activeAssign = activeAssignmentByPos.get(pos.id);
                  const officer = activeAssign ? profMap.get(activeAssign.profile_id) : null;
                  const canEditRow =
                    snapshot.callerScope.canManageCorporation ||
                    (isDivisionOnly &&
                      pos.organizational_scope === 'depot' &&
                      pos.division_id === snapshot.callerScope.divisionId);

                  return (
                    <tr key={pos.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-mono font-semibold text-navy-900">{pos.code}</td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{pos.title}</p>
                        <p className="text-[11px] text-slate-500">{role?.name ?? '—'}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {pos.organizational_scope === 'corporation'
                          ? 'Corporation HQ'
                          : pos.organizational_scope === 'division'
                            ? `Division · ${div?.name ?? '—'}`
                            : `Depot · ${dep?.name ?? '—'}`}
                      </td>
                      <td className="px-4 py-3">
                        {officer ? (
                          <div>
                            <p className="font-semibold text-slate-900">{officer.full_name}</p>
                            <p className="font-mono text-[11px] text-slate-500">
                              {officer.employee_code}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-500">Vacant</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={pos.status} />
                      </td>
                      {canManage && (
                        <td className="px-5 py-3 text-right">
                          {canEditRow ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={pos.status !== 'active'}
                                onClick={() => openAssignModal(pos)}
                                className="inline-flex items-center gap-1 rounded-md border border-navy-200 bg-navy-50/50 px-2.5 py-1.5 text-xs font-semibold text-navy-900 hover:bg-navy-100 disabled:opacity-40 whitespace-nowrap"
                              >
                                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                {officer ? 'Replace' : 'Assign'}
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditPosition(pos)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                Edit
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">Read-only</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Assignment History Table */}
      {snapshot.officerAssignments.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h3 className="font-display text-sm font-bold text-navy-900">
              Officer Assignment Ledger
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Historical record of active, replaced, and deactivated officer postings.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-5 py-3 font-semibold">Officer</th>
                  <th className="px-4 py-3 font-semibold">Position</th>
                  <th className="px-4 py-3 font-semibold">Reports To</th>
                  <th className="px-4 py-3 font-semibold">Assigned</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  {canManage && <th className="px-5 py-3 font-semibold text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.officerAssignments.map((a) => {
                  const prof = profMap.get(a.profile_id);
                  const pos = snapshot.positions.find((p) => p.id === a.position_id);
                  const rep = a.reports_to_profile_id ? profMap.get(a.reports_to_profile_id) : null;
                  const canDeactivate =
                    a.assignment_status === 'active' &&
                    (snapshot.callerScope.canManageCorporation ||
                      (isDivisionOnly &&
                        a.depot_id !== null &&
                        a.division_id === snapshot.callerScope.divisionId &&
                        a.profile_id !== snapshot.callerScope.userId));

                  return (
                    <tr key={a.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <p className="font-semibold text-slate-900">{prof?.full_name ?? '—'}</p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {prof?.employee_code ?? '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{pos?.title ?? '—'}</td>
                      <td className="px-4 py-3 text-slate-600">{rep?.full_name ?? '—'}</td>
                      <td className="px-4 py-3 font-mono text-slate-600 tabular-nums">
                        {formatDateTime(a.assigned_at)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={a.assignment_status} />
                      </td>
                      {canManage && (
                        <td className="px-5 py-3 text-right">
                          {canDeactivate ? (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => void handleDeactivateAssignment(a)}
                              className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                            >
                              <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                              End Posting
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Position Modal */}
      {posModalOpen && (
        <ModalShell
          title={editingPos ? 'Edit Organizational Position' : 'Create Organizational Position'}
          subtitle="Positions establish official organizational seats at Corporation, Division, or Depot level."
          onClose={() => setPosModalOpen(false)}
        >
          <form onSubmit={(e) => void handleSavePosition(e)} className="space-y-4">
            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Position Code</label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingPos)}
                  value={posForm.code}
                  onChange={(e) =>
                    setPosForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))
                  }
                  placeholder="POS-VJP-DM"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:border-navy-700 focus:outline-none disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Scope</label>
                <select
                  disabled={Boolean(editingPos) || isDivisionOnly}
                  value={posForm.organizational_scope}
                  onChange={(e) =>
                    setPosForm((p) => ({
                      ...p,
                      organizational_scope: e.target.value as PositionScope,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none disabled:bg-slate-50"
                >
                  {!isDivisionOnly && <option value="corporation">Corporation HQ</option>}
                  {!isDivisionOnly && <option value="division">Division</option>}
                  <option value="depot">Depot</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Position Title</label>
              <input
                type="text"
                required
                value={posForm.title}
                onChange={(e) => setPosForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="Depot Manager — Vaijapur Depot"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Mapped Role</label>
                <select
                  disabled={Boolean(editingPos)}
                  value={posForm.role_id}
                  onChange={(e) => setPosForm((p) => ({ ...p, role_id: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none disabled:bg-slate-50"
                >
                  {snapshot.roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Status</label>
                <select
                  value={posForm.status}
                  onChange={(e) =>
                    setPosForm((p) => ({ ...p, status: e.target.value as OrganizationStatus }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
            {posForm.organizational_scope !== 'corporation' && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Division</label>
                  <select
                    disabled={Boolean(editingPos) || isDivisionOnly}
                    value={posForm.division_id ?? ''}
                    onChange={(e) =>
                      setPosForm((p) => ({
                        ...p,
                        division_id: e.target.value || null,
                        depot_id: null,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none disabled:bg-slate-50"
                  >
                    <option value="">Select division</option>
                    {snapshot.divisions.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                {posForm.organizational_scope === 'depot' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Depot</label>
                    <select
                      required
                      disabled={Boolean(editingPos)}
                      value={posForm.depot_id ?? ''}
                      onChange={(e) =>
                        setPosForm((p) => ({ ...p, depot_id: e.target.value || null }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none disabled:bg-slate-50"
                    >
                      <option value="">Select depot</option>
                      {depotsForSelectedDivision.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setPosModalOpen(false)}
                className="min-h-10 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                {editingPos ? 'Save Changes' : 'Create Position'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Assign Officer Modal */}
      {assignModalPos && (
        <ModalShell
          title={`Assign Officer — ${assignModalPos.title}`}
          subtitle="Only verified active MSRTC staff accounts belonging to the position's scope are eligible."
          onClose={() => setAssignModalPos(null)}
        >
          <form onSubmit={(e) => void handleAssignOfficer(e)} className="space-y-4">
            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {eligibleOfficersForModal.length === 0 ? (
              <EmptyStateBlock
                title="No eligible active staff accounts in this scope"
                description="Approve and activate a staff account assigned to this division/depot before assigning them to this position."
              />
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Verified Active Staff Officer
                  </label>
                  <select
                    required
                    value={assignForm.profile_id}
                    onChange={(e) =>
                      setAssignForm((p) => ({ ...p, profile_id: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                  >
                    <option value="">Select staff officer…</option>
                    {eligibleOfficersForModal.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name} ({p.employee_code}) · {p.role_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Reporting Officer (Optional)
                  </label>
                  <select
                    value={assignForm.reports_to_profile_id}
                    onChange={(e) =>
                      setAssignForm((p) => ({ ...p, reports_to_profile_id: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                  >
                    <option value="">Default hierarchy</option>
                    {activeStaffProfiles
                      .filter((p) => p.id !== assignForm.profile_id)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.full_name} ({p.employee_code}) · {p.role_name}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Posting Notes (Optional)
                  </label>
                  <input
                    type="text"
                    value={assignForm.notes}
                    onChange={(e) => setAssignForm((p) => ({ ...p, notes: e.target.value }))}
                    placeholder="Order number or effective remarks"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                  />
                </div>

                <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    onClick={() => setAssignModalPos(null)}
                    className="min-h-10 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
                  >
                    {submitting && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    )}
                    Confirm Officer Assignment
                  </button>
                </div>
              </>
            )}
          </form>
        </ModalShell>
      )}
    </div>
  );
}
