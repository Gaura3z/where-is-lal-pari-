import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bus,
  Download,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';
import { DepotManagerSnapshot } from '../../types/depotManager';
import {
  EmptyStateBlock,
  formatDateTime,
  formatIsoDate,
  formatTimeOnly,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DepotManagerReportsSectionProps {
  snapshot: DepotManagerSnapshot;
}

type ManagerReportTab =
  | 'daily_performance'
  | 'bus_availability'
  | 'crew_assignments'
  | 'delayed_services'
  | 'maintenance'
  | 'employee_summary';

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function DepotManagerReportsSection({ snapshot }: DepotManagerReportsSectionProps) {
  const [activeTab, setActiveTab] = useState<ManagerReportTab>('daily_performance');
  const [dateFrom, setDateFrom] = useState(snapshot.todayIsoDate);
  const [dateTo, setDateTo] = useState(snapshot.todayIsoDate);

  const rangedTrips = useMemo(() => {
    return snapshot.trips.filter((t) => {
      if (dateFrom && t.journey_date < dateFrom) return false;
      if (dateTo && t.journey_date > dateTo) return false;
      return true;
    });
  }, [snapshot.trips, dateFrom, dateTo]);

  const performanceStats = useMemo(() => {
    const total = rangedTrips.length;
    const completed = rangedTrips.filter((t) => t.trip_status === 'completed').length;
    const active = rangedTrips.filter((t) =>
      ['boarding', 'departed', 'in_transit'].includes(t.trip_status)
    ).length;
    const delayed = rangedTrips.filter((t) => t.trip_status === 'delayed').length;
    const cancelled = rangedTrips.filter((t) => t.trip_status === 'cancelled').length;
    const scheduled = rangedTrips.filter((t) => t.trip_status === 'scheduled').length;
    const completionRate = total > 0 ? `${Math.round((completed / total) * 100)}%` : '—';
    return { total, completed, active, delayed, cancelled, scheduled, completionRate };
  }, [rangedTrips]);

  const delayedServices = useMemo(
    () => rangedTrips.filter((t) => t.trip_status === 'delayed' || t.trip_status === 'cancelled'),
    [rangedTrips]
  );

  const maintenanceBuses = useMemo(
    () =>
      snapshot.buses.filter(
        (b) =>
          b.operational_status === 'maintenance' || b.operational_status === 'out_of_service'
      ),
    [snapshot.buses]
  );

  const crewAssignmentRows = useMemo(() => {
    const crew = [...snapshot.drivers, ...snapshot.conductors];
    return crew.map((member) => {
      const assigned = rangedTrips.filter(
        (t) => t.driver_id === member.id || t.conductor_id === member.id
      );
      const completed = assigned.filter((t) => t.trip_status === 'completed').length;
      const delayed = assigned.filter((t) => t.trip_status === 'delayed').length;
      const latest = assigned[0] ?? null;
      return {
        member,
        assignedCount: assigned.length,
        completedCount: completed,
        delayedCount: delayed,
        latest,
      };
    });
  }, [snapshot.drivers, snapshot.conductors, rangedTrips]);

  const employeeRoleSummary = useMemo(() => {
    const map = new Map<
      string,
      { roleName: string; total: number; active: number; invited: number; suspended: number; inactive: number }
    >();
    for (const emp of snapshot.employees) {
      const current = map.get(emp.roleName) ?? {
        roleName: emp.roleName,
        total: 0,
        active: 0,
        invited: 0,
        suspended: 0,
        inactive: 0,
      };
      current.total += 1;
      if (emp.status === 'active') current.active += 1;
      else if (emp.status === 'invited') current.invited += 1;
      else if (emp.status === 'suspended') current.suspended += 1;
      else current.inactive += 1;
      map.set(emp.roleName, current);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [snapshot.employees]);

  const handleExportCsv = () => {
    const depotSlug = (snapshot.depot?.code ?? 'depot').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const rangeTag = `${dateFrom || 'all'}_to_${dateTo || 'all'}`;

    if (activeTab === 'daily_performance') {
      downloadCsvFile(
        `msrtc-${depotSlug}-daily-trip-performance-${rangeTag}.csv`,
        [
          'Trip Code',
          'Date',
          'Route Code',
          'Route Name',
          'Bus',
          'Driver',
          'Conductor',
          'Scheduled Departure',
          'Scheduled Arrival',
          'Status',
        ],
        rangedTrips.map((t) => [
          t.trip_code,
          t.journey_date,
          t.routeCode,
          t.routeName,
          t.busRegistrationNumber ?? 'Unassigned',
          t.driverName ?? 'Unassigned',
          t.conductorName ?? 'Unassigned',
          t.scheduled_departure,
          t.scheduled_arrival,
          t.trip_status,
        ])
      );
      return;
    }

    if (activeTab === 'bus_availability') {
      downloadCsvFile(
        `msrtc-${depotSlug}-bus-availability-${snapshot.todayIsoDate}.csv`,
        [
          'Registration Number',
          'Bus Type',
          'Capacity',
          'Status',
          'Today Trips',
          'Upcoming Trips',
          'Current Trip',
          'Last Updated',
        ],
        snapshot.buses.map((b) => [
          b.registration_number,
          b.busTypeName,
          b.capacity,
          b.operational_status,
          b.todayTripsCount,
          b.upcomingTripsCount,
          b.currentTrip?.tripCode ?? 'None',
          b.lastUpdatedAt,
        ])
      );
      return;
    }

    if (activeTab === 'crew_assignments') {
      downloadCsvFile(
        `msrtc-${depotSlug}-crew-assignments-${rangeTag}.csv`,
        [
          'Employee ID',
          'Name',
          'Role',
          'Account Status',
          'Trips in Range',
          'Completed',
          'Delayed',
          'Latest Trip',
        ],
        crewAssignmentRows.map((row) => [
          row.member.employeeCode,
          row.member.fullName,
          row.member.roleName,
          row.member.status,
          row.assignedCount,
          row.completedCount,
          row.delayedCount,
          row.latest ? `${row.latest.trip_code} (${row.latest.journey_date})` : 'None',
        ])
      );
      return;
    }

    if (activeTab === 'delayed_services') {
      downloadCsvFile(
        `msrtc-${depotSlug}-delayed-services-${rangeTag}.csv`,
        ['Trip Code', 'Date', 'Route', 'Bus', 'Driver', 'Scheduled Departure', 'Status', 'Notes'],
        delayedServices.map((t) => [
          t.trip_code,
          t.journey_date,
          t.routeName,
          t.busRegistrationNumber ?? 'Unassigned',
          t.driverName ?? 'Unassigned',
          t.scheduled_departure,
          t.trip_status,
          t.notes ?? '',
        ])
      );
      return;
    }

    if (activeTab === 'maintenance') {
      downloadCsvFile(
        `msrtc-${depotSlug}-maintenance-report-${snapshot.todayIsoDate}.csv`,
        ['Registration', 'Bus Type', 'Capacity', 'Status', 'Reported Problem', 'Last Updated'],
        maintenanceBuses.map((b) => [
          b.registration_number,
          b.busTypeName,
          b.capacity,
          b.operational_status,
          b.reportedIssue ?? 'Not recorded in bus schema',
          b.lastUpdatedAt,
        ])
      );
      return;
    }

    downloadCsvFile(
      `msrtc-${depotSlug}-employee-summary-${snapshot.todayIsoDate}.csv`,
      ['Role', 'Total', 'Active', 'Invited', 'Suspended', 'Inactive'],
      employeeRoleSummary.map((r) => [
        r.roleName,
        r.total,
        r.active,
        r.invited,
        r.suspended,
        r.inactive,
      ])
    );
  };

  const tabs: Array<{ id: ManagerReportTab; label: string; icon: typeof BarChart3 }> = [
    { id: 'daily_performance', label: 'Daily Trip Performance', icon: BarChart3 },
    { id: 'bus_availability', label: 'Bus Availability', icon: Bus },
    { id: 'crew_assignments', label: 'Driver & Conductor Assignments', icon: UserCheck },
    { id: 'delayed_services', label: 'Delayed Services', icon: AlertTriangle },
    { id: 'maintenance', label: 'Maintenance Report', icon: Wrench },
    { id: 'employee_summary', label: 'Employee Summary', icon: Users },
  ];

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Depot Performance Reports"
        subtitle="Generate strictly database-driven trip performance, fleet readiness, crew allocation, delay, maintenance, and workforce summary reports with CSV export."
        action={
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export Current CSV
          </button>
        }
      />

      {/* Date Range Controls */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-navy-900">
              <span>From</span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="h-9 rounded-lg border border-slate-300 px-2.5 text-xs font-medium text-slate-900"
              />
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-navy-900">
              <span>To</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="h-9 rounded-lg border border-slate-300 px-2.5 text-xs font-medium text-slate-900"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDateFrom(snapshot.todayIsoDate);
                setDateTo(snapshot.todayIsoDate);
              }}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-navy-900 hover:bg-slate-50"
            >
              Today Only
            </button>
            <button
              type="button"
              onClick={() => {
                setDateFrom('');
                setDateTo('');
              }}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-navy-900 hover:bg-slate-50"
            >
              All Recorded Dates
            </button>
          </div>
        </div>
      </div>

      {/* Report Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                isActive
                  ? 'border-navy-900 bg-navy-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-navy-300 hover:text-navy-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 1. Daily Trip Performance */}
      {activeTab === 'daily_performance' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">Total Trips</p>
              <p className="mt-1 font-mono text-xl font-bold text-navy-900 tabular-nums">
                {performanceStats.total}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] font-semibold text-emerald-800">Completed</p>
              <p className="mt-1 font-mono text-xl font-bold text-emerald-800 tabular-nums">
                {performanceStats.completed}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] font-semibold text-blue-800">Active</p>
              <p className="mt-1 font-mono text-xl font-bold text-blue-800 tabular-nums">
                {performanceStats.active}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] font-semibold text-amber-800">Delayed</p>
              <p className="mt-1 font-mono text-xl font-bold text-amber-800 tabular-nums">
                {performanceStats.delayed}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] font-semibold text-red-700">Cancelled</p>
              <p className="mt-1 font-mono text-xl font-bold text-red-700 tabular-nums">
                {performanceStats.cancelled}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <p className="text-[11px] font-semibold text-slate-600">Completion Rate</p>
              <p className="mt-1 font-mono text-xl font-bold text-navy-900 tabular-nums">
                {performanceStats.completionRate}
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
              <p className="text-xs font-semibold text-navy-900">
                Trip Performance Ledger ({rangedTrips.length})
              </p>
            </div>
            {rangedTrips.length === 0 ? (
              <div className="p-6">
                <EmptyStateBlock
                  title="No trips recorded in selected date range"
                  description="Switch to All Recorded Dates or expand your date filter to inspect depot trip performance."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Trip</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Route</th>
                      <th className="px-4 py-3">Bus</th>
                      <th className="px-4 py-3">Driver / Conductor</th>
                      <th className="px-4 py-3">Timings</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rangedTrips.map((trip) => (
                      <tr key={trip.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 font-mono text-xs font-bold text-navy-900">
                          {trip.trip_code}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                          {formatIsoDate(trip.journey_date)}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold text-navy-900">
                          {trip.routeName}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-800 whitespace-nowrap">
                          {trip.busRegistrationNumber ?? 'Unassigned'}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {trip.driverName ?? 'Unassigned'} / {trip.conductorName ?? 'Unassigned'}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                          {formatTimeOnly(trip.scheduled_departure)} –{' '}
                          {formatTimeOnly(trip.scheduled_arrival)}
                        </td>
                        <td className="px-4 py-3">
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
      )}

      {/* 2. Bus Availability */}
      {activeTab === 'bus_availability' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
            <p className="text-xs font-semibold text-navy-900">
              Depot Bus Availability Report ({snapshot.buses.length})
            </p>
          </div>
          {snapshot.buses.length === 0 ? (
            <div className="p-6">
              <EmptyStateBlock
                title="No registered buses in this depot"
                description="Fleet availability rows will populate automatically once buses are registered."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Registration</th>
                    <th className="px-4 py-3">Category &amp; Capacity</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Today Trips</th>
                    <th className="px-4 py-3">Upcoming Trips</th>
                    <th className="px-4 py-3">Current Trip</th>
                    <th className="px-4 py-3">Last Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshot.buses.map((bus) => (
                    <tr key={bus.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-mono text-xs font-bold text-navy-900">
                        {bus.registration_number}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {bus.busTypeName} · {bus.capacity} seats
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={bus.operational_status} />
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-800">
                        {bus.todayTripsCount}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-800">
                        {bus.upcomingTripsCount}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {bus.currentTrip?.tripCode ?? '—'}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {formatDateTime(bus.lastUpdatedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 3. Driver & Conductor Assignment Report */}
      {activeTab === 'crew_assignments' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
            <p className="text-xs font-semibold text-navy-900">
              Driver &amp; Conductor Assignment Report ({crewAssignmentRows.length})
            </p>
          </div>
          {crewAssignmentRows.length === 0 ? (
            <div className="p-6">
              <EmptyStateBlock
                title="No drivers or conductors registered in this depot"
                description="Crew assignment summaries will appear automatically once drivers and conductors are onboarded."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Crew Member</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Account Status</th>
                    <th className="px-4 py-3">Trips in Range</th>
                    <th className="px-4 py-3">Completed</th>
                    <th className="px-4 py-3">Delayed</th>
                    <th className="px-4 py-3">Latest Trip in Range</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {crewAssignmentRows.map((row) => (
                    <tr key={row.member.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3">
                        <p className="text-xs font-semibold text-navy-900">
                          {row.member.fullName}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {row.member.employeeCode}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">{row.member.roleName}</td>
                      <td className="px-4 py-3">
                        <StatusText status={row.member.status} />
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-bold text-navy-900">
                        {row.assignedCount}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-emerald-800">
                        {row.completedCount}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-amber-800">
                        {row.delayedCount}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {row.latest ? (
                          <span>
                            <strong className="font-mono">{row.latest.trip_code}</strong> ·{' '}
                            {row.latest.routeName} ({formatIsoDate(row.latest.journey_date)})
                          </span>
                        ) : (
                          'None in range'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 4. Delayed Services */}
      {activeTab === 'delayed_services' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
            <p className="text-xs font-semibold text-navy-900">
              Delayed &amp; Cancelled Services Report ({delayedServices.length})
            </p>
          </div>
          {delayedServices.length === 0 ? (
            <div className="p-6">
              <EmptyStateBlock
                title="No delayed or cancelled services in selected range"
                description="All depot trips recorded in this date window operated without delay or cancellation."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Trip Code</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Route</th>
                    <th className="px-4 py-3">Bus &amp; Driver</th>
                    <th className="px-4 py-3">Scheduled Dep</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {delayedServices.map((trip) => (
                    <tr key={trip.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-mono text-xs font-bold text-navy-900">
                        {trip.trip_code}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {formatIsoDate(trip.journey_date)}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-navy-900">
                        {trip.routeName}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <span className="font-mono font-semibold">
                          {trip.busRegistrationNumber ?? 'Unassigned'}
                        </span>
                        <span className="block text-[11px] text-slate-500">
                          {trip.driverName ?? 'Driver Unassigned'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {formatTimeOnly(trip.scheduled_departure)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={trip.trip_status} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{trip.notes ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 5. Maintenance Report */}
      {activeTab === 'maintenance' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
            <p className="text-xs font-semibold text-navy-900">
              Depot Maintenance &amp; Hold Report ({maintenanceBuses.length})
            </p>
          </div>
          {maintenanceBuses.length === 0 ? (
            <div className="p-6">
              <EmptyStateBlock
                title="No vehicles currently under maintenance or out of service"
                description="All depot vehicles are currently active or retired with zero active maintenance holds."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Registration</th>
                    <th className="px-4 py-3">Category &amp; Capacity</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Reported Problem</th>
                    <th className="px-4 py-3">Last Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {maintenanceBuses.map((bus) => (
                    <tr key={bus.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-mono text-xs font-bold text-navy-900">
                        {bus.registration_number}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {bus.busTypeName} · {bus.capacity} seats
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={bus.operational_status} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {bus.reportedIssue ?? 'Not recorded in current bus schema'}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {formatDateTime(bus.lastUpdatedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 6. Employee Summary */}
      {activeTab === 'employee_summary' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
            <p className="text-xs font-semibold text-navy-900">
              Depot Employee Summary by Role ({snapshot.employees.length} total staff)
            </p>
          </div>
          {employeeRoleSummary.length === 0 ? (
            <div className="p-6">
              <EmptyStateBlock
                title="No employees registered in this depot"
                description="Workforce summary rows will appear once staff accounts are assigned to this depot."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Official Role</th>
                    <th className="px-4 py-3">Total</th>
                    <th className="px-4 py-3">Active</th>
                    <th className="px-4 py-3">Invited</th>
                    <th className="px-4 py-3">Suspended</th>
                    <th className="px-4 py-3">Inactive</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-xs tabular-nums">
                  {employeeRoleSummary.map((row) => (
                    <tr key={row.roleName} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-sans font-semibold text-navy-900">
                        {row.roleName}
                      </td>
                      <td className="px-4 py-3 font-bold text-navy-900">{row.total}</td>
                      <td className="px-4 py-3 text-emerald-800">{row.active}</td>
                      <td className="px-4 py-3 text-amber-800">{row.invited}</td>
                      <td className="px-4 py-3 text-red-700">{row.suspended}</td>
                      <td className="px-4 py-3 text-slate-600">{row.inactive}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
