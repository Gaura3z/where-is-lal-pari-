import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Eye, Info, Search, XCircle } from 'lucide-react';
import { ProfileStatus } from '../../types/database';
import {
  CrewAvailabilityStatus,
  DepotOpsCrewMemberView,
  DepotOpsSnapshot,
} from '../../types/depotOperations';
import {
  EmptyStateBlock,
  formatIsoDate,
  formatTimeOnly,
  ModalShell,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DepotCrewManagementSectionProps {
  snapshot: DepotOpsSnapshot;
}

function AvailabilityLabel({ status }: { status: CrewAvailabilityStatus }) {
  if (status === 'available') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
        Available Today
      </span>
    );
  }
  if (status === 'on_trip') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-navy-800 whitespace-nowrap">
        <Clock className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
        On Active Trip
      </span>
    );
  }
  if (status === 'assigned_today') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 whitespace-nowrap">
        <Clock className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
        Assigned Today
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 whitespace-nowrap">
      <XCircle className="h-3.5 w-3.5 text-red-700" aria-hidden="true" />
      Not Eligible
    </span>
  );
}

export function DepotCrewManagementSection({ snapshot }: DepotCrewManagementSectionProps) {
  const [roleTab, setRoleTab] = useState<'all' | 'driver' | 'conductor' | 'other'>('all');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ProfileStatus>('all');
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | CrewAvailabilityStatus>(
    'all'
  );
  const [selectedCrew, setSelectedCrew] = useState<DepotOpsCrewMemberView | null>(null);

  const depotName = snapshot.depot?.name ?? 'Assigned Depot';

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.employees.filter((emp) => {
      if (roleTab === 'driver' && emp.roleCode !== 'driver') return false;
      if (roleTab === 'conductor' && emp.roleCode !== 'conductor') return false;
      if (roleTab === 'other' && (emp.roleCode === 'driver' || emp.roleCode === 'conductor')) {
        return false;
      }
      if (statusFilter !== 'all' && emp.status !== statusFilter) return false;
      if (availabilityFilter !== 'all' && emp.availability !== availabilityFilter) return false;
      if (!q) return true;
      return (
        emp.fullName.toLowerCase().includes(q) ||
        emp.employeeCode.toLowerCase().includes(q) ||
        emp.roleName.toLowerCase().includes(q) ||
        (emp.designation ?? '').toLowerCase().includes(q) ||
        (emp.email ?? '').toLowerCase().includes(q) ||
        (emp.phone ?? '').toLowerCase().includes(q)
      );
    });
  }, [snapshot.employees, roleTab, search, statusFilter, availabilityFilter]);

  const selectedCrewTrips = useMemo(() => {
    if (!selectedCrew) return [];
    return snapshot.trips
      .filter((t) => t.driver_id === selectedCrew.id || t.conductor_id === selectedCrew.id)
      .slice(0, 20);
  }, [selectedCrew, snapshot.trips]);

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Drivers, Conductors & Depot Staff"
        subtitle={`Verified personnel assigned to ${depotName}. Only active drivers and conductors are eligible for date-specific trip assignments.`}
      />

      <div className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/60 px-4 py-3 text-xs text-navy-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
        <p>
          <strong>Dispatch Eligibility Rule:</strong> Inactive, invited, or suspended employees are
          automatically excluded from trip scheduling dropdowns and blocked by database integrity
          checks.
        </p>
      </div>

      {/* Role Segment Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
        {[
          { id: 'all' as const, label: `All Depot Staff (${snapshot.employees.length})` },
          { id: 'driver' as const, label: `Drivers (${snapshot.drivers.length})` },
          { id: 'conductor' as const, label: `Conductors (${snapshot.conductors.length})` },
          {
            id: 'other' as const,
            label: `Operations & Admin (${
              snapshot.employees.length -
              snapshot.drivers.length -
              snapshot.conductors.length
            })`,
          },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setRoleTab(tab.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              roleTab === tab.id
                ? 'bg-white text-navy-900 shadow-sm'
                : 'text-slate-600 hover:text-navy-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Search & Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-3">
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
          aria-label="Filter by account status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | ProfileStatus)}
          className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Account Statuses</option>
          <option value="active">Active</option>
          <option value="invited">Invited</option>
          <option value="suspended">Suspended</option>
          <option value="inactive">Inactive</option>
        </select>

        <select
          aria-label="Filter by daily availability"
          value={availabilityFilter}
          onChange={(e) =>
            setAvailabilityFilter(e.target.value as 'all' | CrewAvailabilityStatus)
          }
          className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Availability States</option>
          <option value="available">Available Today</option>
          <option value="assigned_today">Assigned Today</option>
          <option value="on_trip">On Active Trip</option>
          <option value="unavailable">Not Eligible</option>
        </select>
      </div>

      {/* Crew Directory Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filteredEmployees.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                snapshot.employees.length === 0
                  ? 'No personnel assigned to this depot'
                  : 'No depot employees match your filters'
              }
              description="Approved drivers, conductors, and depot staff belonging to your depot will appear here."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Employee &amp; ID</th>
                  <th className="px-4 py-3">Designation &amp; Role</th>
                  <th className="px-4 py-3">Contact Info</th>
                  <th className="px-4 py-3">Account Status</th>
                  <th className="px-4 py-3">Current Assignment</th>
                  <th className="px-4 py-3">Availability</th>
                  <th className="px-4 py-3 text-right">History</th>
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
                    <td className="px-4 py-3 text-xs">
                      <p className="font-mono text-slate-700">
                        {emp.email ?? <span className="font-sans text-slate-400">No email</span>}
                      </p>
                      <p className="font-mono text-slate-500">
                        {emp.phone ?? <span className="font-sans text-slate-400">No mobile</span>}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={emp.status} />
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {emp.currentAssignment ? (
                        <div>
                          <p className="font-semibold text-navy-900 truncate max-w-[180px]">
                            {emp.currentAssignment.routeName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {emp.currentAssignment.tripCode} ·{' '}
                            {formatTimeOnly(emp.currentAssignment.scheduledDeparture)}
                          </p>
                        </div>
                      ) : (
                        <span className="text-slate-400">No assignment today</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <AvailabilityLabel status={emp.availability} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedCrew(emp)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        Trips ({emp.totalAssignedTrips})
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Crew Assignment History Modal */}
      {selectedCrew && (
        <ModalShell
          title={`${selectedCrew.fullName} (${selectedCrew.employeeCode})`}
          subtitle={`${selectedCrew.designation || selectedCrew.roleName} · ${depotName}`}
          onClose={() => setSelectedCrew(null)}
          maxWidthClass="max-w-2xl"
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 border-b border-slate-200 pb-4">
              <div>
                <p className="font-semibold text-slate-500">Account Status</p>
                <div className="mt-1">
                  <StatusText status={selectedCrew.status} />
                </div>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Availability</p>
                <div className="mt-1">
                  <AvailabilityLabel status={selectedCrew.availability} />
                </div>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Trip Eligibility</p>
                <p className="mt-1 font-semibold text-navy-900">
                  {selectedCrew.canAssignToTrips ? 'Eligible for Dispatch' : 'Not Eligible'}
                </p>
              </div>
              <div>
                <p className="font-semibold text-slate-500">Mobile</p>
                <p className="mt-1 font-mono text-slate-800">{selectedCrew.phone ?? '—'}</p>
              </div>
            </div>

            <div>
              <h4 className="font-bold text-navy-900">
                Assigned Date-Specific Trips ({selectedCrewTrips.length})
              </h4>
              {selectedCrewTrips.length === 0 ? (
                <div className="mt-3">
                  <EmptyStateBlock
                    title="No trips assigned to this employee"
                    description="Trips where this employee is assigned as driver or conductor will appear here."
                  />
                </div>
              ) : (
                <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Service Date</th>
                        <th className="px-3 py-2">Trip ID</th>
                        <th className="px-3 py-2">Route</th>
                        <th className="px-3 py-2">Bus</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedCrewTrips.map((trip) => (
                        <tr key={trip.id}>
                          <td className="px-3 py-2 font-mono">
                            {formatIsoDate(trip.journey_date)}
                          </td>
                          <td className="px-3 py-2 font-mono font-semibold text-navy-900">
                            {trip.trip_code}
                          </td>
                          <td className="px-3 py-2 text-slate-700">{trip.routeName}</td>
                          <td className="px-3 py-2 font-mono text-slate-700">
                            {trip.busRegistrationNumber ?? 'Unassigned'}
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
    </div>
  );
}

interface DepotOpsSnapshotProps {
  snapshot: DepotOpsSnapshot;
}
