import { FormEvent, useMemo, useState } from 'react';
import { AlertCircle, GitBranch, Loader2, Pencil, Plus } from 'lucide-react';
import {
  ApprovalHierarchyRuleInput,
  ApprovalHierarchyRuleRecord,
  OrganizationWorkspaceSnapshot,
  PositionScope,
} from '../../types/organization';
import { OrganizationStatus } from '../../types/database';
import {
  createApprovalHierarchyRule,
  updateApprovalHierarchyRule,
} from '../../services/organizationService';
import {
  EmptyStateBlock,
  humanizeCode,
  ModalShell,
  StatusText,
} from '../corporation/corporationUi';

interface ApprovalHierarchyPanelProps {
  snapshot: OrganizationWorkspaceSnapshot;
  onMutated: (notice: string) => Promise<void>;
}

export function ApprovalHierarchyPanel({ snapshot, onMutated }: ApprovalHierarchyPanelProps) {
  const canManage = snapshot.callerScope.canManageDivision && snapshot.schemaReady;
  const isDivisionOnly =
    !snapshot.callerScope.canManageCorporation && snapshot.callerScope.canManageDivision;

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ApprovalHierarchyRuleRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const roleMap = useMemo(() => new Map(snapshot.roles.map((r) => [r.id, r])), [snapshot.roles]);
  const divMap = useMemo(
    () => new Map(snapshot.divisions.map((d) => [d.id, d])),
    [snapshot.divisions]
  );
  const depMap = useMemo(() => new Map(snapshot.depots.map((d) => [d.id, d])), [snapshot.depots]);
  const profMap = useMemo(
    () => new Map(snapshot.staffProfiles.map((p) => [p.id, p])),
    [snapshot.staffProfiles]
  );

  const eligibleTargetRoles = useMemo(
    () =>
      snapshot.roles.filter((r) =>
        isDivisionOnly ? r.code !== 'corporation' && r.code !== 'division' : r.code !== 'corporation'
      ),
    [snapshot.roles, isDivisionOnly]
  );

  const eligibleApproverRoles = useMemo(
    () => snapshot.roles.filter((r) => r.code !== 'driver' && r.code !== 'conductor'),
    [snapshot.roles]
  );

  const [form, setForm] = useState<ApprovalHierarchyRuleInput>({
    rule_name: '',
    target_role_id: eligibleTargetRoles[0]?.id ?? '',
    approver_role_id: eligibleApproverRoles[0]?.id ?? '',
    organizational_scope: isDivisionOnly ? 'depot' : 'division',
    division_id: snapshot.callerScope.divisionId ?? null,
    depot_id: null,
    assigned_approver_profile_id: null,
    priority: 10,
    status: 'active',
  });

  function openCreate() {
    setEditing(null);
    setError(null);
    setForm({
      rule_name: '',
      target_role_id: eligibleTargetRoles[0]?.id ?? '',
      approver_role_id:
        eligibleApproverRoles.find((r) => r.code === (isDivisionOnly ? 'depot_manager' : 'division'))
          ?.id ??
        eligibleApproverRoles[0]?.id ??
        '',
      organizational_scope: isDivisionOnly ? 'depot' : 'division',
      division_id: snapshot.callerScope.divisionId ?? null,
      depot_id: null,
      assigned_approver_profile_id: null,
      priority: 10,
      status: 'active',
    });
    setModalOpen(true);
  }

  function openEdit(rule: ApprovalHierarchyRuleRecord) {
    setEditing(rule);
    setError(null);
    setForm({
      rule_name: rule.rule_name,
      target_role_id: rule.target_role_id,
      approver_role_id: rule.approver_role_id,
      organizational_scope: rule.organizational_scope,
      division_id: rule.division_id,
      depot_id: rule.depot_id,
      assigned_approver_profile_id: rule.assigned_approver_profile_id,
      priority: rule.priority,
      status: rule.status,
    });
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (editing) {
        await updateApprovalHierarchyRule(editing.id, {
          rule_name: form.rule_name,
          assigned_approver_profile_id: form.assigned_approver_profile_id,
          priority: form.priority,
          status: form.status,
        });
        setModalOpen(false);
        await onMutated(`Approval rule "${form.rule_name}" updated.`);
      } else {
        await createApprovalHierarchyRule(form);
        setModalOpen(false);
        await onMutated(`Approval rule "${form.rule_name}" created.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save approval hierarchy rule.');
    } finally {
      setSubmitting(false);
    }
  }

  const depotsForDivision = useMemo(() => {
    if (!form.division_id) return snapshot.depots;
    return snapshot.depots.filter((d) => d.division_id === form.division_id);
  }, [snapshot.depots, form.division_id]);

  const activeEligibleApprovers = useMemo(
    () =>
      snapshot.staffProfiles.filter((p) => {
        if (p.status !== 'active') return false;
        if (p.role_code === 'driver' || p.role_code === 'conductor') return false;
        if (form.depot_id && p.role_scope !== 'corporation' && p.role_scope !== 'division') {
          return p.depot_id === form.depot_id;
        }
        if (form.division_id && p.role_scope !== 'corporation') {
          return p.division_id === form.division_id;
        }
        return true;
      }),
    [snapshot.staffProfiles, form.division_id, form.depot_id]
  );

  return (
    <div className="space-y-6">
      {/* Routing Priority Overview */}
      <div className="rounded-xl border border-blue-200 bg-blue-50/50 px-5 py-4 text-xs text-navy-900">
        <div className="flex items-start gap-3">
          <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
          <div>
            <p className="font-semibold">Automatic Registration Routing Order</p>
            <p className="mt-1 text-slate-700 leading-relaxed">
              When an employee submits a registration request, Supabase resolves the designated approving officer automatically in strict precedence:
              <span className="font-semibold text-navy-900"> 1. Depot-specific rule</span> →
              <span className="font-semibold text-navy-900"> 2. Division-specific rule</span> →
              <span className="font-semibold text-navy-900"> 3. Corporation-wide rule</span> →
              <span className="font-semibold text-navy-900"> 4. Baseline RBAC approval matrix</span>.
              If no active officer holds the expected authority, the request is escalated to Corporation HQ and is never auto-approved.
            </p>
          </div>
        </div>
      </div>

      {/* Custom Approval Hierarchy Rules */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-base font-bold text-navy-900">
              Configured Approval Hierarchy Rules
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              {isDivisionOnly
                ? 'Configure depot-level approval overrides strictly within your assigned division.'
                : 'Define scope-specific approval rules or assign explicit verified approving officers.'}
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Approval Rule
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          {snapshot.approvalRules.length === 0 ? (
            <div className="p-6">
              <EmptyStateBlock
                title="No custom approval override rules configured"
                description="Incoming registrations currently route through the canonical MSRTC baseline approval matrix below. Add custom rules to assign a dedicated officer or scope-specific priority."
                action={
                  canManage ? (
                    <button
                      type="button"
                      onClick={openCreate}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Create Approval Rule
                    </button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-5 py-3 font-semibold">Rule Name</th>
                  <th className="px-4 py-3 font-semibold">Applicant Role</th>
                  <th className="px-4 py-3 font-semibold">Approver Role / Officer</th>
                  <th className="px-4 py-3 font-semibold">Scope</th>
                  <th className="px-4 py-3 font-semibold text-right">Priority</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  {canManage && <th className="px-5 py-3 font-semibold text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.approvalRules.map((rule) => {
                  const targetRole = roleMap.get(rule.target_role_id);
                  const approverRole = roleMap.get(rule.approver_role_id);
                  const assignedOfficer = rule.assigned_approver_profile_id
                    ? profMap.get(rule.assigned_approver_profile_id)
                    : null;
                  const div = rule.division_id ? divMap.get(rule.division_id) : null;
                  const dep = rule.depot_id ? depMap.get(rule.depot_id) : null;
                  const canEditRow =
                    snapshot.callerScope.canManageCorporation ||
                    (isDivisionOnly &&
                      rule.organizational_scope === 'depot' &&
                      rule.division_id === snapshot.callerScope.divisionId);

                  return (
                    <tr key={rule.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-semibold text-navy-900">{rule.rule_name}</td>
                      <td className="px-4 py-3 text-slate-800">{targetRole?.name ?? '—'}</td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{approverRole?.name ?? '—'}</p>
                        {assignedOfficer && (
                          <p className="text-[11px] text-slate-500">
                            Assigned: {assignedOfficer.full_name} ({assignedOfficer.employee_code})
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {humanizeCode(rule.organizational_scope)}
                        {div ? ` · ${div.name}` : ''}
                        {dep ? ` / ${dep.name}` : ''}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                        {rule.priority}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={rule.status} />
                      </td>
                      {canManage && (
                        <td className="px-5 py-3 text-right">
                          {canEditRow ? (
                            <button
                              type="button"
                              onClick={() => openEdit(rule)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-100 whitespace-nowrap"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit
                            </button>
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

      {/* Canonical Role Approval Matrix (Baseline) */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="font-display text-sm font-bold text-navy-900">
            Baseline RBAC Approval Matrix
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Active system-level approval permissions enforced in PostgreSQL RLS whenever no custom override applies.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-5 py-3 font-semibold">Approving Role</th>
                <th className="px-4 py-3 font-semibold">Target Applicant Role</th>
                <th className="px-4 py-3 font-semibold">Scope Boundary</th>
                <th className="px-4 py-3 font-semibold text-right">Priority</th>
                <th className="px-5 py-3 font-semibold">Policy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.roleApprovalPermissions
                .filter((p) => p.allowed)
                .map((perm) => (
                  <tr key={perm.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-2.5 font-semibold text-navy-900">
                      {roleMap.get(perm.approver_role_id)?.name ?? perm.approver_role_id}
                    </td>
                    <td className="px-4 py-2.5 text-slate-800">
                      {roleMap.get(perm.target_role_id)?.name ?? perm.target_role_id}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {humanizeCode(perm.organizational_scope)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {perm.priority}
                    </td>
                    <td className="px-5 py-2.5">
                      <StatusText status="active" label="Authorized" />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>

      {modalOpen && (
        <ModalShell
          title={editing ? 'Edit Approval Hierarchy Rule' : 'Add Approval Hierarchy Rule'}
          subtitle="Approver role authority must be strictly equal to or higher than the applicant role."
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
              <label className="block text-xs font-semibold text-slate-700">Rule Name</label>
              <input
                type="text"
                required
                value={form.rule_name}
                onChange={(e) => setForm((p) => ({ ...p, rule_name: e.target.value }))}
                placeholder="Vaijapur Depot — Conductor Approval Routing"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
              />
            </div>

            {!editing && (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Applicant Role
                    </label>
                    <select
                      required
                      value={form.target_role_id}
                      onChange={(e) => setForm((p) => ({ ...p, target_role_id: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                    >
                      {eligibleTargetRoles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Approver Role
                    </label>
                    <select
                      required
                      value={form.approver_role_id}
                      onChange={(e) => setForm((p) => ({ ...p, approver_role_id: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                    >
                      {eligibleApproverRoles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Scope</label>
                    <select
                      disabled={isDivisionOnly}
                      value={form.organizational_scope}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          organizational_scope: e.target.value as PositionScope,
                          division_id:
                            e.target.value === 'corporation'
                              ? null
                              : p.division_id ?? snapshot.callerScope.divisionId,
                          depot_id: e.target.value === 'depot' ? p.depot_id : null,
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none disabled:bg-slate-50"
                    >
                      {!isDivisionOnly && <option value="corporation">Corporation</option>}
                      {!isDivisionOnly && <option value="division">Division</option>}
                      <option value="depot">Depot</option>
                    </select>
                  </div>
                  {form.organizational_scope !== 'corporation' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Division</label>
                      <select
                        disabled={isDivisionOnly}
                        value={form.division_id ?? ''}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            division_id: e.target.value || null,
                            depot_id: null,
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none disabled:bg-slate-50"
                      >
                        <option value="">All Divisions</option>
                        {snapshot.divisions.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {form.organizational_scope === 'depot' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Depot</label>
                      <select
                        value={form.depot_id ?? ''}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, depot_id: e.target.value || null }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
                      >
                        <option value="">All Depots in Scope</option>
                        {depotsForDivision.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Explicit Approving Officer (Optional)
              </label>
              <select
                value={form.assigned_approver_profile_id ?? ''}
                onChange={(e) =>
                  setForm((p) => ({ ...p, assigned_approver_profile_id: e.target.value || null }))
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-700 focus:outline-none"
              >
                <option value="">Resolve automatically by active role holder</option>
                {activeEligibleApprovers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name} ({p.employee_code}) · {p.role_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Priority (1 = Highest, 100 = Lowest)
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  required
                  value={form.priority}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, priority: Number(e.target.value) || 10 }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-navy-700 focus:outline-none"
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
                {editing ? 'Save Rule' : 'Create Rule'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
