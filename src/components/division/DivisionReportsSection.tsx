import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { DivisionSnapshot } from '../../types/division';
import {
  EmptyStateBlock,
  formatDateTime,
  formatIsoDate,
  formatTimeOnly,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DivisionReportsSectionProps {
  snapshot: DivisionSnapshot;
}

type ReportTab =
  | 'depot_performance'
  | 'bus_availability'
  | 'employees'
  | 'daily_trips'
  | 'delayed_trips'
  | 'maintenance';

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function DivisionReportsSection({ snapshot }: DivisionReportsSectionProps) {
  const [activeTab, setActiveTab] = useState<ReportTab>('depot_performance');
  const [depotFilter, setDepotFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  const divisionName = snapshot.division?.name ?? 'Division';
  const divisionSlug = (snapshot.division?.code ?? 'division').toLowerCase();

  // Filtered base datasets
  const scopedDepots = useMemo(
    () =>
      depotFilter === 'all'
        ? snapshot.depots
        : snapshot.depots.filter((d) => d.id === depotFilter),
    [snapshot.depots, depotFilter]
  );

  const scopedBuses = useMemo(
    () =>
      depotFilter === 'all'
        ? snapshot.buses
        : snapshot.buses.filter((b) => b.depot_id === depotFilter),
    [snapshot.buses, depotFilter]
  );

  const scopedEmployees = useMemo(
    () =>
      depotFilter === 'all'
        ? snapshot.employees
        : snapshot.employees.filter((e) => e.depotId === depotFilter),
    [snapshot.employees, depotFilter]
  );

  const scopedTrips = useMemo(
    () =>
      snapshot.trips.filter((t) => {
        if (depotFilter !== 'all' && t.depot_id !== depotFilter) return false;
        if (dateFrom && t.journey_date < dateFrom) return false;
        if (dateTo && t.journey_date > dateTo) return false;
        return true;
      }),
    [snapshot.trips, depotFilter, dateFrom, dateTo]
  );

  // 1. Depot Performance Rows
  const depotPerformanceRows = useMemo(
    () =>
      scopedDepots.map((depot) => {
        const buses = snapshot.buses.filter((b) => b.depot_id === depot.id);
        const activeBuses = buses.filter((b) => b.operational_status === 'active').length;
        const maintBuses = buses.filter((b) => b.operational_status === 'maintenance').length;
        const staff = snapshot.employees.filter((e) => e.depotId === depot.id);
        const activeStaff = staff.filter((e) => e.status === 'active').length;
        const trips = scopedTrips.filter((t) => t.depot_id === depot.id);
        const completed = trips.filter((t) => t.trip_status === 'completed').length;
        const delayed = trips.filter((t) => t.trip_status === 'delayed').length;
        const cancelled = trips.filter((t) => t.trip_status === 'cancelled').length;
        const fleetReadiness =
          buses.length > 0 ? Math.round((activeBuses / buses.length) * 100) : null;
        const nonDelayedPct =
          trips.length > 0 ? Math.round(((trips.length - delayed) / trips.length) * 100) : null;

        return {
          depot,
          busesTotal: buses.length,
          activeBuses,
          maintBuses,
          staffTotal: staff.length,
          activeStaff,
          tripsTotal: trips.length,
          completed,
          delayed,
          cancelled,
          fleetReadiness,
          nonDelayedPct,
        };
      }),
    [scopedDepots, snapshot.buses, snapshot.employees, scopedTrips]
  );

  // 2. Bus Availability Breakdown
  const busStatusCounts = useMemo(
    () => ({
      active: scopedBuses.filter((b) => b.operational_status === 'active').length,
      maintenance: scopedBuses.filter((b) => b.operational_status === 'maintenance').length,
      out_of_service: scopedBuses.filter((b) => b.operational_status === 'out_of_service').length,
      retired: scopedBuses.filter((b) => b.operational_status === 'retired').length,
    }),
    [scopedBuses]
  );

  const busTypeDistribution = useMemo(() => {
    const map = new Map<string, { name: string; total: number; active: number; maintenance: number }>();
    for (const bus of scopedBuses) {
      const current = map.get(bus.busTypeName) ?? {
        name: bus.busTypeName,
        total: 0,
        active: 0,
        maintenance: 0,
      };
      current.total += 1;
      if (bus.operational_status === 'active') current.active += 1;
      if (bus.operational_status === 'maintenance') current.maintenance += 1;
      map.set(bus.busTypeName, current);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [scopedBuses]);

  // 3. Employee Role & Status Breakdown
  const employeeRoleCounts = useMemo(() => {
    const map = new Map<string, { roleName: string; total: number; active: number; suspended: number }>();
    for (const emp of scopedEmployees) {
      const current = map.get(emp.roleName) ?? {
        roleName: emp.roleName,
        total: 0,
        active: 0,
        suspended: 0,
      };
      current.total += 1;
      if (emp.status === 'active') current.active += 1;
      if (emp.status === 'suspended') current.suspended += 1;
      map.set(emp.roleName, current);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [scopedEmployees]);

  // 4. Daily Trip Breakdown
  const dailyTripRows = useMemo(() => {
    const map = new Map<
      string,
      {
        date: string;
        total: number;
        scheduled: number;
        active: number;
        completed: number;
        delayed: number;
        cancelled: number;
      }
    >();
    for (const trip of scopedTrips) {
      const entry = map.get(trip.journey_date) ?? {
        date: trip.journey_date,
        total: 0,
        scheduled: 0,
        active: 0,
        completed: 0,
        delayed: 0,
        cancelled: 0,
      };
      entry.total += 1;
      if (trip.trip_status === 'scheduled') entry.scheduled += 1;
      else if (['boarding', 'departed', 'in_transit'].includes(trip.trip_status)) entry.active += 1;
      else if (trip.trip_status === 'completed') entry.completed += 1;
      else if (trip.trip_status === 'delayed') entry.delayed += 1;
      else if (trip.trip_status === 'cancelled') entry.cancelled += 1;
      map.set(trip.journey_date, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [scopedTrips]);

  // 5. Delayed Trips
  const delayedTrips = useMemo(
    () => scopedTrips.filter((t) => t.trip_status === 'delayed' || t.trip_status === 'cancelled'),
    [scopedTrips]
  );

  // 6. Maintenance & Out-of-Service Buses
  const maintenanceFleet = useMemo(
    () =>
      scopedBuses.filter(
        (b) => b.operational_status === 'maintenance' || b.operational_status === 'out_of_service'
      ),
    [scopedBuses]
  );

  const handleExportCurrentCsv = () => {
    const stamp = snapshot.todayIsoDate;
    if (activeTab === 'depot_performance') {
      downloadCsvFile(
        `${divisionSlug}-depot-performance-${stamp}.csv`,
        [
          'Depot Code',
          'Depot Name',
          'City',
          'Total Buses',
          'Active Buses',
          'Maintenance Buses',
          'Fleet Readiness %',
          'Total Staff',
          'Active Staff',
          'Total Trips',
          'Completed',
          'Delayed',
          'Cancelled',
        ],
        depotPerformanceRows.map((r) => [
          r.depot.code,
          r.depot.name,
          r.depot.city,
          r.busesTotal,
          r.activeBuses,
          r.maintBuses,
          r.fleetReadiness !== null ? `${r.fleetReadiness}%` : 'N/A',
          r.staffTotal,
          r.activeStaff,
          r.tripsTotal,
          r.completed,
          r.delayed,
          r.cancelled,
        ])
      );
      return;
    }
    if (activeTab === 'bus_availability') {
      downloadCsvFile(
        `${divisionSlug}-bus-availability-${stamp}.csv`,
        ['Registration No.', 'Bus Type', 'Capacity', 'Depot', 'Operational Status'],
        scopedBuses.map((b) => [
          b.registration_number,
          b.busTypeName,
          b.capacity,
          b.depotName,
          b.operational_status,
        ])
      );
      return;
    }
    if (activeTab === 'employees') {
      downloadCsvFile(
        `${divisionSlug}-employee-report-${stamp}.csv`,
        ['Employee ID', 'Name', 'Role', 'Designation', 'Depot', 'Email', 'Phone', 'Status'],
        scopedEmployees.map((e) => [
          e.employeeCode,
          e.fullName,
          e.roleName,
          e.designation ?? '',
          e.depotName ?? 'Division Office',
          e.email ?? '',
          e.phone ?? '',
          e.status,
        ])
      );
      return;
    }
    if (activeTab === 'daily_trips') {
      downloadCsvFile(
        `${divisionSlug}-daily-trips-${stamp}.csv`,
        ['Journey Date', 'Total Trips', 'Scheduled', 'Active', 'Completed', 'Delayed', 'Cancelled'],
        dailyTripRows.map((r) => [
          r.date,
          r.total,
          r.scheduled,
          r.active,
          r.completed,
          r.delayed,
          r.cancelled,
        ])
      );
      return;
    }
    if (activeTab === 'delayed_trips') {
      downloadCsvFile(
        `${divisionSlug}-delayed-trips-${stamp}.csv`,
        ['Journey Date', 'Trip Code', 'Route', 'Depot', 'Bus', 'Driver', 'Status', 'Notes'],
        delayedTrips.map((t) => [
          t.journey_date,
          t.trip_code,
          t.routeName,
          t.depotName,
          t.busRegistrationNumber ?? 'Unassigned',
          t.driverName ?? 'Unassigned',
          t.trip_status,
          t.notes ?? '',
        ])
      );
      return;
    }
    downloadCsvFile(
      `${divisionSlug}-maintenance-report-${stamp}.csv`,
      ['Registration No.', 'Bus Type', 'Capacity', 'Depot', 'Status', 'Last Updated'],
      maintenanceFleet.map((b) => [
        b.registration_number,
        b.busTypeName,
        b.capacity,
        b.depotName,
        b.operational_status,
        b.updated_at,
      ])
    );
  };

  const applyTodayShortcut = () => {
    setDateFrom(snapshot.todayIsoDate);
    setDateTo(snapshot.todayIsoDate);
  };

  const clearDateRange = () => {
    setDateFrom('');
    setDateTo('');
  };

  const tabs: Array<{ id: ReportTab; label: string }> = [
    { id: 'depot_performance', label: 'Depot Performance' },
    { id: 'bus_availability', label: 'Bus Availability' },
    { id: 'employees', label: 'Employee Reports' },
    { id: 'daily_trips', label: 'Daily Trips' },
    { id: 'delayed_trips', label: 'Delayed Trips' },
    { id: 'maintenance', label: 'Maintenance' },
  ];

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Division Operational Reports"
        subtitle={`Live PostgreSQL analytics for ${divisionName}. Filter by depot and journey date range, or export verified data to CSV.`}
        action={
          <button
            type="button"
            onClick={handleExportCurrentCsv}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-navy-800 bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export Current CSV
          </button>
        }
      />

      {/* Shared Date & Depot Filter Bar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="block text-[11px] font-semibold text-slate-600">Depot Filter</label>
          <select
            value={depotFilter}
            onChange={(e) => setDepotFilter(e.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800 focus:outline-none"
          >
            <option value="all">All Division Depots ({snapshot.depots.length})</option>
            {snapshot.depots.map((depot) => (
              <option key={depot.id} value={depot.id}>
                {depot.name} ({depot.code})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600">
            Trip Date From
          </label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-navy-800 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600">Trip Date To</label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-navy-800 focus:outline-none"
          />
        </div>

        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={applyTodayShortcut}
            className="h-10 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-navy-900 hover:bg-slate-100 whitespace-nowrap"
          >
            Today Only
          </button>
          <button
            type="button"
            onClick={clearDateRange}
            className="h-10 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            All Dates
          </button>
        </div>
      </div>

      {/* Report Category Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-white text-navy-900 shadow-sm'
                : 'text-slate-600 hover:text-navy-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 1. DEPOT PERFORMANCE REPORT */}
      {activeTab === 'depot_performance' && (
        <div className="space-y-4">
          {depotPerformanceRows.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <EmptyStateBlock
                title="No depot performance records available"
                description="Register depots under this division to monitor fleet readiness and trip punctuality."
              />
            </div>
          ) : (
            <>
              {/* Visual Readiness Comparison Chart */}
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h3 className="text-sm font-bold text-navy-900">
                  Fleet Readiness Comparison by Depot
                </h3>
                <p className="text-xs text-slate-500">
                  Percentage of registered buses currently active per depot
                </p>
                <div className="mt-4 space-y-3">
                  {depotPerformanceRows.map((row) => (
                    <div key={row.depot.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-navy-900">
                          {row.depot.name}{' '}
                          <span className="font-mono font-normal text-slate-500">
                            ({row.activeBuses}/{row.busesTotal} active)
                          </span>
                        </span>
                        <span className="font-mono font-semibold text-navy-900 tabular-nums">
                          {row.fleetReadiness !== null ? `${row.fleetReadiness}%` : '—'}
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full transition-all ${
                            (row.fleetReadiness ?? 0) >= 80
                              ? 'bg-emerald-600'
                              : (row.fleetReadiness ?? 0) >= 50
                                ? 'bg-amber-600'
                                : 'bg-red-700'
                          }`}
                          style={{ width: `${row.fleetReadiness ?? 0}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Depot</th>
                        <th className="px-4 py-3 text-right">Buses (Act/Tot)</th>
                        <th className="px-4 py-3 text-right">Readiness</th>
                        <th className="px-4 py-3 text-right">Staff (Act/Tot)</th>
                        <th className="px-4 py-3 text-right">Trips</th>
                        <th className="px-4 py-3 text-right">Completed</th>
                        <th className="px-4 py-3 text-right">Delayed</th>
                        <th className="px-4 py-3 text-right">Non-Delayed %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {depotPerformanceRows.map((r) => (
                        <tr key={r.depot.id} className="hover:bg-slate-50/80">
                          <td className="px-4 py-3 font-sans">
                            <p className="font-semibold text-navy-900">{r.depot.name}</p>
                            <p className="font-mono text-[11px] text-slate-500">{r.depot.code}</p>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {r.activeBuses}/{r.busesTotal}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-navy-900">
                            {r.fleetReadiness !== null ? `${r.fleetReadiness}%` : '—'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {r.activeStaff}/{r.staffTotal}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-navy-900">
                            {r.tripsTotal}
                          </td>
                          <td className="px-4 py-3 text-right text-emerald-700">{r.completed}</td>
                          <td className="px-4 py-3 text-right text-red-700">{r.delayed}</td>
                          <td className="px-4 py-3 text-right font-semibold text-navy-900">
                            {r.nonDelayedPct !== null ? `${r.nonDelayedPct}%` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* 2. BUS AVAILABILITY REPORT */}
      {activeTab === 'bus_availability' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              { label: 'Active & Ready', value: busStatusCounts.active, tone: 'text-emerald-700' },
              { label: 'Under Maintenance', value: busStatusCounts.maintenance, tone: 'text-amber-700' },
              { label: 'Out of Service', value: busStatusCounts.out_of_service, tone: 'text-red-700' },
              { label: 'Retired', value: busStatusCounts.retired, tone: 'text-slate-600' },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-semibold text-slate-600">{item.label}</p>
                <p className={`mt-2 font-display text-3xl font-bold tabular-nums ${item.tone}`}>
                  {item.value}
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                  {scopedBuses.length > 0
                    ? `${Math.round((item.value / scopedBuses.length) * 100)}% of fleet`
                    : '0% of fleet'}
                </p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-bold text-navy-900">Fleet Breakdown by Bus Type</h3>
            {busTypeDistribution.length === 0 ? (
              <div className="mt-4">
                <EmptyStateBlock
                  title="No buses in selected scope"
                  description="Register vehicles under division depots to view availability breakdowns."
                />
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5">Bus Category</th>
                      <th className="px-4 py-2.5 text-right">Total</th>
                      <th className="px-4 py-2.5 text-right">Active</th>
                      <th className="px-4 py-2.5 text-right">Maintenance</th>
                      <th className="px-4 py-2.5 text-right">Availability %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {busTypeDistribution.map((bt) => (
                      <tr key={bt.name}>
                        <td className="px-4 py-2.5 font-sans font-semibold text-navy-900">
                          {bt.name}
                        </td>
                        <td className="px-4 py-2.5 text-right">{bt.total}</td>
                        <td className="px-4 py-2.5 text-right text-emerald-700">{bt.active}</td>
                        <td className="px-4 py-2.5 text-right text-amber-700">{bt.maintenance}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-navy-900">
                          {bt.total > 0 ? `${Math.round((bt.active / bt.total) * 100)}%` : '—'}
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

      {/* 3. EMPLOYEE REPORTS */}
      {activeTab === 'employees' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold text-slate-600">Scoped Employees</p>
              <p className="mt-2 font-display text-3xl font-bold text-navy-900 tabular-nums">
                {scopedEmployees.length}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold text-slate-600">Active Accounts</p>
              <p className="mt-2 font-display text-3xl font-bold text-emerald-700 tabular-nums">
                {scopedEmployees.filter((e) => e.status === 'active').length}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold text-slate-600">Suspended / Inactive</p>
              <p className="mt-2 font-display text-3xl font-bold text-red-700 tabular-nums">
                {
                  scopedEmployees.filter(
                    (e) => e.status === 'suspended' || e.status === 'inactive'
                  ).length
                }
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold text-slate-600">Pending Approvals</p>
              <p className="mt-2 font-display text-3xl font-bold text-amber-700 tabular-nums">
                {snapshot.registrationSummary.pendingApproval}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-bold text-navy-900">Workforce Distribution by Role</h3>
            {employeeRoleCounts.length === 0 ? (
              <div className="mt-4">
                <EmptyStateBlock
                  title="No employees in selected scope"
                  description="Approved employees assigned to your division or selected depot will appear here."
                />
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5">Role</th>
                      <th className="px-4 py-2.5 text-right">Total</th>
                      <th className="px-4 py-2.5 text-right">Active</th>
                      <th className="px-4 py-2.5 text-right">Suspended</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {employeeRoleCounts.map((row) => (
                      <tr key={row.roleName}>
                        <td className="px-4 py-2.5 font-sans font-semibold text-navy-900">
                          {row.roleName}
                        </td>
                        <td className="px-4 py-2.5 text-right">{row.total}</td>
                        <td className="px-4 py-2.5 text-right text-emerald-700">{row.active}</td>
                        <td className="px-4 py-2.5 text-right text-red-700">{row.suspended}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. DAILY TRIP REPORTS */}
      {activeTab === 'daily_trips' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {dailyTripRows.length === 0 ? (
            <div className="p-6">
              <EmptyStateBlock
                title="No daily trip data for selected filters"
                description="Clear date filters or schedule trips under division depots to populate daily trip analytics."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Journey Date</th>
                    <th className="px-4 py-3 text-right">Total Trips</th>
                    <th className="px-4 py-3 text-right">Scheduled</th>
                    <th className="px-4 py-3 text-right">Active</th>
                    <th className="px-4 py-3 text-right">Completed</th>
                    <th className="px-4 py-3 text-right">Delayed</th>
                    <th className="px-4 py-3 text-right">Cancelled</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {dailyTripRows.map((row) => (
                    <tr key={row.date} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-semibold text-navy-900">
                        {formatIsoDate(row.date)}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-navy-900">{row.total}</td>
                      <td className="px-4 py-3 text-right text-slate-700">{row.scheduled}</td>
                      <td className="px-4 py-3 text-right text-navy-800">{row.active}</td>
                      <td className="px-4 py-3 text-right text-emerald-700">{row.completed}</td>
                      <td className="px-4 py-3 text-right text-amber-700">{row.delayed}</td>
                      <td className="px-4 py-3 text-right text-red-700">{row.cancelled}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 5. DELAYED TRIP REPORTS */}
      {activeTab === 'delayed_trips' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {delayedTrips.length === 0 ? (
            <div className="p-6">
              <EmptyStateBlock
                title="No delayed or cancelled trips found"
                description="No division trips match delayed or cancelled status within the selected depot and date range."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Date &amp; Trip</th>
                    <th className="px-4 py-3">Route &amp; Depot</th>
                    <th className="px-4 py-3">Bus &amp; Driver</th>
                    <th className="px-4 py-3">Scheduled Window</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Operational Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {delayedTrips.map((trip) => (
                    <tr key={trip.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-mono">
                        <p className="font-semibold text-navy-900">{trip.trip_code}</p>
                        <p className="text-slate-500">{formatIsoDate(trip.journey_date)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-navy-900">{trip.routeName}</p>
                        <p className="text-slate-500">{trip.depotName}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono font-semibold text-navy-900">
                          {trip.busRegistrationNumber ?? 'Unassigned'}
                        </p>
                        <p className="text-slate-500">{trip.driverName ?? 'Driver unassigned'}</p>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-700">
                        {formatTimeOnly(trip.scheduled_departure)} –{' '}
                        {formatTimeOnly(trip.scheduled_arrival)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={trip.trip_status} />
                      </td>
                      <td className="px-4 py-3 text-slate-600 max-w-xs truncate">
                        {trip.notes ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 6. MAINTENANCE REPORTS */}
      {activeTab === 'maintenance' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {maintenanceFleet.length === 0 ? (
            <div className="p-6">
              <EmptyStateBlock
                title="No buses currently under maintenance or out of service"
                description="Vehicles marked as maintenance or out of service within the selected depot filter appear here."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Registration No.</th>
                    <th className="px-4 py-3">Bus Type</th>
                    <th className="px-4 py-3">Depot</th>
                    <th className="px-4 py-3 text-right">Capacity</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Last Status Update</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {maintenanceFleet.map((bus) => (
                    <tr key={bus.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-mono font-bold text-navy-900">
                        {bus.registration_number}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{bus.busTypeName}</td>
                      <td className="px-4 py-3 text-slate-700">{bus.depotName}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {bus.capacity}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={bus.operational_status} />
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600">
                        {formatDateTime(bus.updated_at)}
                      </td>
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
