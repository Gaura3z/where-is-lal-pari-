import { useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Eye,
  Lock,
  Search,
  UserCheck,
} from 'lucide-react';
import { ProfileStatus } from '../../types/database';
import { DivisionEmployeeView, DivisionSnapshot } from '../../types/division';
import { executeEmployeeLifecycleAction } from '../../services/staffOnboardingService';
import {
  EmptyStateBlock,
  formatDateTime,
  ModalShell,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DivisionEmployeesSectionProps {
  snapshot: DivisionSnapshot;
  onOpenApprovals: () => void;
  onDataChanged: (notice: string) => Promise<void>;
}

export function DivisionEmployeesSection({
  snapshot,
  onOpenApprovals,
  onDataChanged,
}: DivisionEmployeesSectionProps) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [depotFilter, setDepotFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ProfileStatus>('all');
  const [selectedEmployee, setSelectedEmployee] = useState<DivisionEmployeeView | null>(null);
  const [busyEmpId, setBusyEmpId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const divisionName = snapshot.division?.name ?? 'Assigned Division';

  // Unique roles present in this division (plus standard roles)
  const roleOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const emp of snapshot.employees) {
      map.set(emp.roleCode, emp.roleName);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [snapshot.employees]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.employees.filter((emp) => {
      if (roleFilter !== 'all' && emp.roleCode !== roleFilter) return false;
      if (depotFilter === 'division_hq' && emp.depotId !== null) return false;
      if (depotFilter !== 'all' && depotFilter !== 'division_hq' && emp.depotId !== depotFilter) {
        return false;
      }
      if (statusFilter !== 'all' && emp.status !== statusFilter) return false;
      if (!q) return true;
      return (
        emp.fullName.toLowerCase().includes(q) ||
        emp.employeeCode.toLowerCase().includes(q) ||
        emp.roleName.toLowerCase().includes(q) ||
        (emp.designation ?? '').toLowerCase().includes(q) ||
        (emp.depotName ?? '').toLowerCase().includes(q) ||
        (emp.email ?? '').toLowerCase().includes(q) ||
        (emp.phone ?? '').toLowerCase().includes(q)
      );
    });
  }, [snapshot.employees, search, roleFilter, depotFilter, statusFilter]);

  const handleStatusLifecycle = async (
    emp: DivisionEmployeeView,
    action: 'suspend_employee' | 'reactivate_employee'
  ) => {
    if (!emp.canManageLifecycle || emp.isSelf) return;
    setBusyEmpId(emp.id);
    setActionError(null);
    try {
      const msg = await executeEmployeeLifecycleAction(action, emp.id);
      if (selectedEmployee?.id === emp.id) {
        setSelectedEmployee(null);
      }
      await onDataChanged(msg);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to update employee account status.'
      );
    } finally {
      setBusyEmpId(null);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Division Employee Directory"
        subtitle={`Verified personnel assigned to ${divisionName} and its depots. Direct profile creation and role edits are restricted to the authorized approval workflow.`}
        action={
          <button
            type="button"
            onClick={onOpenApprovals}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 whitespace-nowrap"
          >
            <UserCheck className="h-4 w-4" aria-hidden="true" />
            Registration Approvals
            {snapshot.metrics.pendingEmployeeApprovals > 0 && (
              <span className="font-mono text-amber-300 tabular-nums">
                ({snapshot.metrics.pendingEmployeeApprovals})
              </span>
            )}
          </button>
        }
      />

      {actionError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800"
        >
          {actionError}
        </div>
      )}

      {/* Search & Multi-Axis Filters (Role, Depot, Account Status) */}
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
            placeholder="Search name, ID, email, mobile…"
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter by role"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Roles</option>
          {roleOptions.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by depot"
          value={depotFilter}
          onChange={(e) => setDepotFilter(e.target.value)}
          className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Depots &amp; Division Office</option>
          <option value="division_hq">Division Office (No Depot)</option>
          {snapshot.depots.map((depot) => (
            <option key={depot.id} value={depot.id}>
              {depot.name} ({depot.code})
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by account status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | ProfileStatus)}
          className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Account Statuses</option>
          <option value="active">Active</option>
          <option value="invited">Invited (Unactivated)</option>
          <option value="suspended">Suspended</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      {/* Results Count */}
      <div className="flex items-center justify-between text-xs text-slate-600">
        <span>
          Showing <strong className="font-mono text-navy-900 tabular-nums">{filteredEmployees.length}</strong> of{' '}
          <strong className="font-mono text-navy-900 tabular-nums">{snapshot.employees.length}</strong> division employee(s)
        </span>
        {(search || roleFilter !== 'all' || depotFilter !== 'all' || statusFilter !== 'all') && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setRoleFilter('all');
              setDepotFilter('all');
              setStatusFilter('all');
            }}
            className="font-semibold text-navy-800 hover:text-red-700"
          >
            Reset Filters
          </button>
        )}
      </div>

      {/* Employee Directory Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filteredEmployees.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                snapshot.employees.length === 0
                  ? 'No employees registered in this division yet'
                  : 'No employees match the current filters'
              }
              description={
                snapshot.employees.length === 0
                  ? 'Approved staff profiles belonging to your division will appear here automatically.'
                  : 'Adjust your search keyword or role, depot, and status filters.'
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Employee &amp; ID</th>
                  <th className="px-4 py-3">Designation &amp; Role</th>
                  <th className="px-4 py-3">Depot Assignment</th>
                  <th className="px-4 py-3">Email &amp; Mobile</th>
                  <th className="px-4 py-3">Account Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-navy-900">
                        {emp.fullName}{' '}
                        {emp.isSelf && (
                          <span className="text-xs font-normal text-slate-500">(You)</span>
                        )}
                      </p>
                      <p className="font-mono text-xs text-slate-500">{emp.employeeCode}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="font-semibold text-slate-900">
                        {emp.designation || emp.roleName}
                      </p>
                      <p className="text-slate-500">{emp.roleName}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {emp.depotName ?? 'Division Office'}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="text-slate-800">
                        {emp.email ? (
                          <span className="font-mono">{emp.email}</span>
                        ) : (
                          <span className="text-slate-400">Email not available</span>
                        )}
                      </p>
                      <p className="mt-0.5 font-mono text-slate-500">
                        {emp.phone ?? 'Mobile not available'}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={emp.status} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedEmployee(emp)}
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          View
                        </button>
                        {emp.canManageLifecycle ? (
                          emp.status === 'active' ? (
                            <button
                              type="button"
                              disabled={busyEmpId === emp.id}
                              onClick={() => void handleStatusLifecycle(emp, 'suspend_employee')}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                            >
                              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                              {busyEmpId === emp.id ? 'Updating…' : 'Suspend'}
                            </button>
                          ) : emp.status === 'suspended' ? (
                            <button
                              type="button"
                              disabled={busyEmpId === emp.id}
                              onClick={() => void handleStatusLifecycle(emp, 'reactivate_employee')}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-emerald-200 bg-white px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 whitespace-nowrap"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              {busyEmpId === emp.id ? 'Updating…' : 'Reactivate'}
                            </button>
                          ) : null
                        ) : (
                          <span
                            title="Protected account or outside subordinate scope"
                            className="inline-flex h-8 items-center gap-1 px-2 text-[11px] font-medium text-slate-400"
                          >
                            <Lock className="h-3 w-3" aria-hidden="true" />
                            Protected
                          </span>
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

      {/* Employee Profile Details Modal */}
      {selectedEmployee && (
        <ModalShell
          title={selectedEmployee.fullName}
          subtitle={`${selectedEmployee.employeeCode} · ${selectedEmployee.roleName}`}
          onClose={() => setSelectedEmployee(null)}
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <p className="font-semibold text-slate-500">Employee ID</p>
                <p className="mt-0.5 font-mono text-sm font-semibold text-navy-900">
                  {selectedEmployee.employeeCode}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Account Status</p>
                <div className="mt-1">
                  <StatusText status={selectedEmployee.status} />
                </div>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Role</p>
                <p className="mt-0.5 text-sm font-medium text-navy-900">
                  {selectedEmployee.roleName}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Designation</p>
                <p className="mt-0.5 text-sm text-slate-800">
                  {selectedEmployee.designation ?? '—'}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Division</p>
                <p className="mt-0.5 text-sm text-slate-800">
                  {selectedEmployee.divisionName ?? divisionName}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Depot Assignment</p>
                <p className="mt-0.5 text-sm text-slate-800">
                  {selectedEmployee.depotName ?? 'Division Office'}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Official Email</p>
                <p className="mt-0.5 font-mono text-slate-800">
                  {selectedEmployee.email ?? 'Not available'}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Mobile Number</p>
                <p className="mt-0.5 font-mono text-slate-800">
                  {selectedEmployee.phone ?? 'Not available'}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Approved At</p>
                <p className="mt-0.5 font-mono text-slate-700">
                  {formatDateTime(selectedEmployee.approvedAt)}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Activated At</p>
                <p className="mt-0.5 font-mono text-slate-700">
                  {formatDateTime(selectedEmployee.activatedAt)}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              For password resets, permanent disablement, or full onboarding audit history, use{' '}
              <button
                type="button"
                onClick={() => {
                  setSelectedEmployee(null);
                  onOpenApprovals();
                }}
                className="font-semibold text-navy-800 underline hover:text-red-700"
              >
                Registration Approvals &amp; Account Governance
              </button>
              .
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
}
