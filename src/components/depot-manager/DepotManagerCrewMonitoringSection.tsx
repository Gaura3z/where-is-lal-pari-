import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  Info,
  Search,
  XCircle,
} from 'lucide-react';
import { CrewAvailabilityStatus } from '../../types/depotOperations';
import {
  DepotManagerEmployeeView,
  DepotManagerSnapshot,
} from '../../types/depotManager';
import {
  EmptyStateBlock,
  formatIsoDate,
  formatTimeOnly,
  ModalShell,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DepotManagerCrewMonitoringSectionProps {
  snapshot: DepotManagerSnapshot;
}

function AvailabilityIndicator({ status }: { status: CrewAvailabilityStatus }) {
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

/**
 * Driver & Conductor operational monitoring view.
 * Intentionally minimizes personal data (omits email/phone contact fields)
 * while showing assigned trips, availability, current assignment, completion
 * metrics, and recorded trip operational issues.
 */
export function DepotManagerCrewMonitoringSection({
  snapshot,
}: DepotManagerCrewMonitoringSectionProps) {
  const [roleTab, setRoleTab] = useState<'all' | 'driver' | 'conductor'>('all');
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | CrewAvailabilityStatus>(
    'all'
  );
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedCrew, setSelectedCrew] = useState<DepotManagerEmployeeView | null>(null);

  const runningCrew = useMemo(
    () => [...snapshot.drivers, ...snapshot.conductors],
    [snapshot.drivers, snapshot.conductors]
  );

  const filteredCrew = useMemo(() => {
    const q = search.trim().toLowerCase();
    return runningCrew.filter((member) => {
      if (roleTab !== 'all' && member.roleCode !== roleTab) return false;
      if (availabilityFilter !== 'all' && member.availability !== availabilityFilter) return false;
      if (issuesOnly && member.reportedIssues.length === 0) return false;
      if (!q) return true;
      return (
        member.fullName.toLowerCase().includes(q) ||
        member.employeeCode.toLowerCase().includes(q) ||
        (member.currentAssignment?.tripCode ?? '').toLowerCase().includes(q) ||
        (member.currentAssignment?.routeName ?? '').toLowerCase().includes(q)
      );
    });
  }, [runningCrew, roleTab, availabilityFilter, issuesOnly, search]);

  const selectedCrewTrips = useMemo(() => {
    if (!selectedCrew) return [];
    return snapshot.trips
      .filter((t) => t.driver_id === selectedCrew.id || t.conductor_id === selectedCrew.id)
      .slice(0, 15);
  }, [selectedCrew, snapshot.trips]);

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Driver & Conductor Monitoring"
        subtitle="Track running crew availability, current trip allocations, completion performance, and recorded operational issues without exposing unnecessary personal contact data."
      />

      {/* Privacy & Data Source Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" aria-hidden="true" />
        <p>
          Personal contact fields are intentionally omitted from this operational monitoring roster.
          Reported operational issues are derived strictly from recorded delayed trips, cancelled
          trips, and trip dispatch notes in <code className="font-mono text-[11px]">public.trips</code>.
        </p>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 min-w-0">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search crew name, employee ID, or current trip…"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setRoleTab('all')}
                className={`rounded-md px-3 py-1.5 transition-colors ${
                  roleTab === 'all' ? 'bg-navy-900 text-white' : 'text-slate-700 hover:text-navy-900'
                }`}
              >
                All Crew ({runningCrew.length})
              </button>
              <button
                type="button"
                onClick={() => setRoleTab('driver')}
                className={`rounded-md px-3 py-1.5 transition-colors ${
                  roleTab === 'driver'
                    ? 'bg-navy-900 text-white'
                    : 'text-slate-700 hover:text-navy-900'
                }`}
              >
                Drivers ({snapshot.drivers.length})
              </button>
              <button
                type="button"
                onClick={() => setRoleTab('conductor')}
                className={`rounded-md px-3 py-1.5 transition-colors ${
                  roleTab === 'conductor'
                    ? 'bg-navy-900 text-white'
                    : 'text-slate-700 hover:text-navy-900'
                }`}
              >
                Conductors ({snapshot.conductors.length})
              </button>
            </div>

            <select
              aria-label="Filter by availability"
              value={availabilityFilter}
              onChange={(e) =>
                setAvailabilityFilter(e.target.value as 'all' | CrewAvailabilityStatus)
              }
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-navy-800 focus:outline-none"
            >
              <option value="all">All Availability</option>
              <option value="available">Available Today</option>
              <option value="assigned_today">Assigned Today</option>
              <option value="on_trip">On Active Trip</option>
              <option value="unavailable">Not Eligible</option>
            </select>

            <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={issuesOnly}
                onChange={(e) => setIssuesOnly(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-navy-900 focus:ring-navy-700"
              />
              With Recorded Issues Only
            </label>
          </div>
        </div>
      </div>

      {/* Crew Monitoring Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <p className="text-xs font-semibold text-navy-900">
            Running Crew Operational Monitor ({filteredCrew.length})
          </p>
        </div>

        {filteredCrew.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                runningCrew.length === 0
                  ? 'No drivers or conductors registered in this depot'
                  : 'No crew members match the selected filters'
              }
              description="Drivers and conductors belonging to your depot will appear here once activated."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Crew Member &amp; Role</th>
                  <th className="px-4 py-3">Availability</th>
                  <th className="px-4 py-3">Current Assignment</th>
                  <th className="px-4 py-3">Assigned / Completed</th>
                  <th className="px-4 py-3">Reported Operational Issues</th>
                  <th className="px-4 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCrew.map((member) => (
                  <tr key={member.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 align-top">
                      <p className="font-semibold text-navy-900">{member.fullName}</p>
                      <p className="font-mono text-xs text-slate-500">
                        {member.employeeCode} · {member.roleName}
                      </p>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <AvailabilityIndicator status={member.availability} />
                      <div className="mt-1">
                        <StatusText status={member.status} />
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top text-xs">
                      {member.currentAssignment ? (
                        <div>
                          <p className="font-mono font-semibold text-navy-900">
                            {member.currentAssignment.tripCode}
                          </p>
                          <p className="text-[11px] text-slate-600 truncate max-w-[200px]">
                            {member.currentAssignment.routeName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            Dep {formatTimeOnly(member.currentAssignment.scheduledDeparture)}
                          </p>
                        </div>
                      ) : (
                        <span className="text-slate-500">No assignment today</span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-xs tabular-nums">
                      <p className="text-navy-900 font-semibold">
                        {member.completedTripsCount} / {member.totalAssignedTrips} completed
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Today: {member.todayTripsCount} · Active: {member.activeTripsCount}
                      </p>
                    </td>
                    <td className="px-4 py-3 align-top text-xs">
                      {member.reportedIssues.length === 0 ? (
                        <span className="text-slate-500">None recorded</span>
                      ) : (
                        <div className="space-y-0.5">
                          <p className="inline-flex items-center gap-1 font-semibold text-amber-800">
                            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                            {member.reportedIssues.length} recorded item
                            {member.reportedIssues.length === 1 ? '' : 's'}
                          </p>
                          <p className="text-[11px] text-slate-600 truncate max-w-[230px]">
                            Latest: {member.reportedIssues[0].tripCode} (
                            {member.reportedIssues[0].note ||
                              member.reportedIssues[0].tripStatus.replace(/_/g, ' ')}
                            )
                          </p>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedCrew(member)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Crew Assignment & Issues Modal */}
      {selectedCrew && (
        <ModalShell
          title={`${selectedCrew.fullName} (${selectedCrew.employeeCode})`}
          subtitle={`${selectedCrew.roleName} · Trip Completion & Operational Issues`}
          onClose={() => setSelectedCrew(null)}
          maxWidthClass="max-w-2xl"
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-4 font-mono tabular-nums">
              <div>
                <p className="font-sans text-[11px] font-semibold text-slate-500">Total Assigned</p>
                <p className="mt-1 text-base font-bold text-navy-900">
                  {selectedCrew.totalAssignedTrips}
                </p>
              </div>
              <div>
                <p className="font-sans text-[11px] font-semibold text-slate-500">Completed</p>
                <p className="mt-1 text-base font-bold text-emerald-800">
                  {selectedCrew.completedTripsCount}
                </p>
              </div>
              <div>
                <p className="font-sans text-[11px] font-semibold text-slate-500">Delayed</p>
                <p className="mt-1 text-base font-bold text-amber-800">
                  {selectedCrew.delayedTripsCount}
                </p>
              </div>
              <div>
                <p className="font-sans text-[11px] font-semibold text-slate-500">Cancelled</p>
                <p className="mt-1 text-base font-bold text-red-700">
                  {selectedCrew.cancelledTripsCount}
                </p>
              </div>
            </div>

            {selectedCrew.reportedIssues.length > 0 && (
              <div>
                <p className="mb-2 font-semibold text-navy-900">
                  Recorded Operational Issues &amp; Dispatch Notes ({selectedCrew.reportedIssues.length})
                </p>
                <ul className="divide-y divide-slate-100 rounded-lg border border-amber-200 bg-amber-50/40">
                  {selectedCrew.reportedIssues.map((issue) => (
                    <li key={issue.tripId} className="px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-navy-900">
                          {issue.tripCode} · {formatIsoDate(issue.journeyDate)}
                        </span>
                        <StatusText status={issue.tripStatus} />
                      </div>
                      <p className="mt-0.5 text-slate-700">{issue.routeName}</p>
                      {issue.note && (
                        <p className="mt-0.5 text-[11px] text-amber-950">Note: {issue.note}</p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <p className="mb-2 font-semibold text-navy-900">
                Assigned Trips History ({selectedCrewTrips.length})
              </p>
              {selectedCrewTrips.length === 0 ? (
                <EmptyStateBlock
                  title="No assigned trips found"
                  description="Trip assignments for this crew member will appear here once scheduled."
                />
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Trip</th>
                        <th className="px-3 py-2">Date &amp; Dep</th>
                        <th className="px-3 py-2">Route</th>
                        <th className="px-3 py-2">Bus</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedCrewTrips.map((trip) => (
                        <tr key={trip.id}>
                          <td className="px-3 py-2 font-mono font-semibold text-navy-900">
                            {trip.trip_code}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-700 whitespace-nowrap">
                            {formatIsoDate(trip.journey_date)} ·{' '}
                            {formatTimeOnly(trip.scheduled_departure)}
                          </td>
                          <td className="px-3 py-2 text-slate-800">{trip.routeName}</td>
                          <td className="px-3 py-2 font-mono text-slate-700">
                            {trip.busRegistrationNumber ?? '—'}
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
