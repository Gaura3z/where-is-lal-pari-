import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bus,
  CalendarDays,
  Download,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';
import { DepotOpsSnapshot } from '../../types/depotOperations';
import {
  EmptyStateBlock,
  formatDateTime,
  formatIsoDate,
  formatTimeOnly,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DepotReportsSectionProps {
  snapshot: DepotOpsSnapshot;
}

type ReportTab =
  | 'daily_schedule'
  | 'bus_availability'
  | 'driver_assignments'
  | 'conductor_assignments'
  | 'delayed_trips'
  | 'maintenance';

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

export function DepotReportsSection({ snapshot }: DepotReportsSectionProps) {
  const [activeTab, setActiveTab] = useState<ReportTab>('daily_schedule');
  const [dateFrom, setDateFrom] = useState(snapshot.todayIsoDate);
  const [dateTo, setDateTo] = useState(snapshot.todayIsoDate);

  const rangedTrips = useMemo(() => {
    return snapshot.trips.filter((t) => {
      if (dateFrom && t.journey_date < dateFrom) return false;
      if (dateTo && t.journey_date > dateTo) return false;
      return true;
    });
  }, [snapshot.trips, dateFrom, dateTo]);

  const delayedOrCancelledTrips = useMemo(
    () =>
      rangedTrips.filter((t) => t.trip_status === 'delayed' || t.trip_status === 'cancelled'),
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

  const busTypeBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { typeName: string; total: number; active: number; maintenance: number; inactive: number }
    >();
    for (const bus of snapshot.buses) {
      const current = map.get(bus.busTypeName) ?? {
        typeName: bus.busTypeName,
        total: 0,
        active: 0,
        maintenance: 0,
        inactive: 0,
      };
      current.total += 1;
      if (bus.operational_status === 'active') current.active += 1;
      else if (bus.operational_status === 'maintenance') current.maintenance += 1;
      else current.inactive += 1;
      map.set(bus.busTypeName, current);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [snapshot.buses]);

  const driverReportRows = useMemo(() => {
    return snapshot.drivers.map((drv) => {
      const tripsForDrv = rangedTrips.filter((t) => t.driver_id === drv.id);
      const activeCount = tripsForDrv.filter((t) =>
        ['boarding', 'departed', 'in_transit'].includes(t.trip_status)
      ).length;
      const delayedCount = tripsForDrv.filter((t) => t.trip_status === 'delayed').length;
      const completedCount = tripsForDrv.filter((t) => t.trip_status === 'completed').length;
      const latestTrip = tripsForDrv[0] ?? null;
      return {
        member: drv,
        assignedCount: tripsForDrv.length,
        activeCount,
        delayedCount,
        completedCount,
        latestTrip,
      };
    });
  }, [snapshot.drivers, rangedTrips]);

  const conductorReportRows = useMemo(() => {
    return snapshot.conductors.map((cond) => {
      const tripsForCond = rangedTrips.filter((t) => t.conductor_id === cond.id);
      const activeCount = tripsForCond.filter((t) =>
        ['boarding', 'departed', 'in_transit'].includes(t.trip_status)
      ).length;
      const delayedCount = tripsForCond.filter((t) => t.trip_status === 'delayed').length;
      const completedCount = tripsForCond.filter((t) => t.trip_status === 'completed').length;
      const latestTrip = tripsForCond[0] ?? null;
      return {
        member: cond,
        assignedCount: tripsForCond.length,
        activeCount,
        delayedCount,
        completedCount,
        latestTrip,
      };
    });
  }, [snapshot.conductors, rangedTrips]);

  const handleExportCsv = () => {
    const depotSlug = (snapshot.depot?.code ?? 'depot').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const dateStamp = `${dateFrom || 'all'}_to_${dateTo || 'all'}`;

    if (activeTab === 'daily_schedule') {
      downloadCsvFile(
        `msrtc-${depotSlug}-daily-trip-schedule-${dateStamp}.csv`,
        [
          'Trip Code',
          'Service Date',
          'Route Code',
          'Route Name',
          'Bus Registration',
          'Driver',
          'Conductor',
          'Scheduled Departure',
          'Scheduled Arrival',
          'Trip Status',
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
          'Operational Status',
          'Today Trips',
          'Upcoming Trips',
          'Current Trip',
        ],
        snapshot.buses.map((b) => [
          b.registration_number,
          b.busTypeName,
          b.capacity,
          b.operational_status,
          b.todayTripsCount,
          b.upcomingTripsCount,
          b.currentTrip?.tripCode ?? 'None',
        ])
      );
      return;
    }

    if (activeTab === 'driver_assignments') {
      downloadCsvFile(
        `msrtc-${depotSlug}-driver-assignments-${dateStamp}.csv`,
        [
          'Employee Code',
          'Driver Name',
          'Account Status',
          'Trips In Range',
          'Active Trips',
          'Completed Trips',
          'Delayed Trips',
          'Latest Trip',
        ],
        driverReportRows.map((row) => [
          row.member.employeeCode,
          row.member.fullName,
          row.member.status,
          row.assignedCount,
          row.activeCount,
          row.completedCount,
          row.delayedCount,
          row.latestTrip ? `${row.latestTrip.trip_code} (${row.latestTrip.journey_date})` : 'None',
        ])
      );
      return;
    }

    if (activeTab === 'conductor_assignments') {
      downloadCsvFile(
        `msrtc-${depotSlug}-conductor-assignments-${dateStamp}.csv`,
        [
          'Employee Code',
          'Conductor Name',
          'Account Status',
          'Trips In Range',
          'Active Trips',
          'Completed Trips',
          'Delayed Trips',
          'Latest Trip',
        ],
        conductorReportRows.map((row) => [
          row.member.employeeCode,
          row.member.fullName,
          row.member.status,
          row.assignedCount,
          row.activeCount,
          row.completedCount,
          row.delayedCount,
          row.latestTrip ? `${row.latestTrip.trip_code} (${row.latestTrip.journey_date})` : 'None',
        ])
      );
      return;
    }

    if (activeTab === 'delayed_trips') {
      downloadCsvFile(
        `msrtc-${depotSlug}-delayed-trips-${dateStamp}.csv`,
        [
          'Trip Code',
          'Service Date',
          'Route',
          'Bus Registration',
          'Driver',
          'Scheduled Departure',
          'Status',
          'Notes',
        ],
        delayedOrCancelledTrips.map((t) => [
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

    downloadCsvFile(
      `msrtc-${depotSlug}-maintenance-report-${snapshot.todayIsoDate}.csv`,
      [
        'Registration Number',
        'Bus Type',
        'Capacity',
        'Operational Status',
        'Reported Issue',
        'Last Maintenance Update',
      ],
      maintenanceBuses.map((b) => [
        b.registration_number,
        b.busTypeName,
        b.capacity,
        b.operational_status,
        b.reportedIssue ?? 'Not recorded in bus schema',
        b.maintenanceDate ?? '',
      ])
    );
  };

  const tabs: Array<{ id: ReportTab; label: string; icon: typeof CalendarDays }> = [
    { id: 'daily_schedule', label: 'Daily Trip Schedule', icon: CalendarDays },
    { id: 'bus_availability', label: 'Bus Availability', icon: Bus },
    { id: 'driver_assignments', label: 'Driver Assignments', icon: Users },
    { id: 'conductor_assignments', label: 'Conductor Assignments', icon: UserCheck },
    { id: 'delayed_trips', label: 'Delayed & Cancelled', icon: AlertTriangle },
    { id: 'maintenance', label: 'Maintenance Report', icon: Wrench },
  ];

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Depot Operational Reports"
        subtitle="Generate strictly database-driven schedule, vehicle availability, crew allocation, delay, and maintenance summaries with CSV export."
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

      {/* Date Window Controls */}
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
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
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

      {/* Report 1: Daily Trip Schedule */}
      {activeTab === 'daily_schedule' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
            <p className="flex items-center gap-2 text-xs font-semibold text-navy-900">
              <BarChart3 className="h-4 w-4 text-navy-800" aria-hidden="true" />
              Daily Trip Schedule Report ({rangedTrips.length} trip
              {rangedTrips.length === 1 ? '' : 's'})
            </p>
          </div>
          {rangedTrips.length === 0 ? (
            <div className="p-6">
              <EmptyStateBlock
                title="No scheduled trips in selected date range"
                description="Switch to All Recorded Dates or expand the date window to include scheduled depot trips."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Trip Code</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Route</th>
                    <th className="px-4 py-3">Bus</th>
                    <th className="px-4 py-3">Driver</th>
                    <th className="px-4 py-3">Conductor</th>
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
                      <td className="px-4 py-3 text-xs">
                        <span className="font-semibold text-navy-900">{trip.routeName}</span>
                        <span className="block font-mono text-[11px] text-slate-500">
                          {trip.routeCode}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-800 whitespace-nowrap">
                        {trip.busRegistrationNumber ?? 'Unassigned'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {trip.driverName ?? 'Unassigned'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {trip.conductorName ?? 'Unassigned'}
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
      )}

      {/* Report 2: Bus Availability */}
      {activeTab === 'bus_availability' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold text-slate-600">Total Registered</p>
              <p className="mt-1 font-mono text-2xl font-bold text-navy-900 tabular-nums">
                {snapshot.metrics.totalBuses}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold text-emerald-800">Active / Roadworthy</p>
              <p className="mt-1 font-mono text-2xl font-bold text-emerald-800 tabular-nums">
                {snapshot.metrics.activeBuses}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold text-amber-800">Under Maintenance</p>
              <p className="mt-1 font-mono text-2xl font-bold text-amber-800 tabular-nums">
                {snapshot.metrics.maintenanceBuses}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold text-slate-600">Inactive / Retired</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-700 tabular-nums">
                {snapshot.metrics.inactiveBuses}
              </p>
            </div>
          </div>

          {busTypeBreakdown.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
                <p className="text-xs font-semibold text-navy-900">Availability by Bus Category</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Bus Type</th>
                      <th className="px-4 py-3">Total</th>
                      <th className="px-4 py-3">Active</th>
                      <th className="px-4 py-3">Maintenance</th>
                      <th className="px-4 py-3">Inactive / Retired</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono text-xs">
                    {busTypeBreakdown.map((row) => (
                      <tr key={row.typeName} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 font-sans font-semibold text-navy-900">
                          {row.typeName}
                        </td>
                        <td className="px-4 py-3 font-bold text-navy-900">{row.total}</td>
                        <td className="px-4 py-3 text-emerald-800">{row.active}</td>
                        <td className="px-4 py-3 text-amber-800">{row.maintenance}</td>
                        <td className="px-4 py-3 text-slate-600">{row.inactive}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
              <p className="text-xs font-semibold text-navy-900">
                Vehicle Readiness Roster ({snapshot.buses.length})
              </p>
            </div>
            {snapshot.buses.length === 0 ? (
              <div className="p-6">
                <EmptyStateBlock
                  title="No buses registered to this depot"
                  description="Register depot vehicles in Bus Management to generate bus availability reports."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Registration</th>
                      <th className="px-4 py-3">Type &amp; Seats</th>
                      <th className="px-4 py-3">Operational Status</th>
                      <th className="px-4 py-3">Today Trips</th>
                      <th className="px-4 py-3">Upcoming Trips</th>
                      <th className="px-4 py-3">Current Trip</th>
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
                          {bus.currentTrip ? bus.currentTrip.tripCode : '—'}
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

      {/* Report 3: Driver Assignments */}
      {activeTab === 'driver_assignments' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
            <p className="text-xs font-semibold text-navy-900">
              Driver Assignment Report ({driverReportRows.length} driver
              {driverReportRows.length === 1 ? '' : 's'})
            </p>
          </div>
          {driverReportRows.length === 0 ? (
            <div className="p-6">
              <EmptyStateBlock
                title="No depot drivers registered"
                description="Drivers assigned to this depot will appear here once activated."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Driver</th>
                    <th className="px-4 py-3">Account Status</th>
                    <th className="px-4 py-3">Trips in Range</th>
                    <th className="px-4 py-3">Active</th>
                    <th className="px-4 py-3">Completed</th>
                    <th className="px-4 py-3">Delayed</th>
                    <th className="px-4 py-3">Latest Trip in Range</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {driverReportRows.map((row) => (
                    <tr key={row.member.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3">
                        <p className="text-xs font-semibold text-navy-900">
                          {row.member.fullName}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {row.member.employeeCode}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={row.member.status} />
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-bold text-navy-900">
                        {row.assignedCount}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-blue-800">
                        {row.activeCount}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-emerald-800">
                        {row.completedCount}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-red-700">
                        {row.delayedCount}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {row.latestTrip ? (
                          <span>
                            <strong className="font-mono">{row.latestTrip.trip_code}</strong> ·{' '}
                            {row.latestTrip.routeName} ({formatIsoDate(row.latestTrip.journey_date)}
                            )
                          </span>
                        ) : (
                          'No assignment in selected range'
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

      {/* Report 4: Conductor Assignments */}
      {activeTab === 'conductor_assignments' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
            <p className="text-xs font-semibold text-navy-900">
              Conductor Assignment Report ({conductorReportRows.length} conductor
              {conductorReportRows.length === 1 ? '' : 's'})
            </p>
          </div>
          {conductorReportRows.length === 0 ? (
            <div className="p-6">
              <EmptyStateBlock
                title="No depot conductors registered"
                description="Conductors assigned to this depot will appear here once activated."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Conductor</th>
                    <th className="px-4 py-3">Account Status</th>
                    <th className="px-4 py-3">Trips in Range</th>
                    <th className="px-4 py-3">Active</th>
                    <th className="px-4 py-3">Completed</th>
                    <th className="px-4 py-3">Delayed</th>
                    <th className="px-4 py-3">Latest Trip in Range</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {conductorReportRows.map((row) => (
                    <tr key={row.member.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3">
                        <p className="text-xs font-semibold text-navy-900">
                          {row.member.fullName}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {row.member.employeeCode}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={row.member.status} />
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-bold text-navy-900">
                        {row.assignedCount}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-blue-800">
                        {row.activeCount}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-emerald-800">
                        {row.completedCount}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-red-700">
                        {row.delayedCount}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {row.latestTrip ? (
                          <span>
                            <strong className="font-mono">{row.latestTrip.trip_code}</strong> ·{' '}
                            {row.latestTrip.routeName} ({formatIsoDate(row.latestTrip.journey_date)}
                            )
                          </span>
                        ) : (
                          'No assignment in selected range'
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

      {/* Report 5: Delayed & Cancelled Trips */}
      {activeTab === 'delayed_trips' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
            <p className="text-xs font-semibold text-navy-900">
              Delayed &amp; Cancelled Trips Report ({delayedOrCancelledTrips.length})
            </p>
          </div>
          {delayedOrCancelledTrips.length === 0 ? (
            <div className="p-6">
              <EmptyStateBlock
                title="No delayed or cancelled trips in selected range"
                description="All depot trips recorded within this date window are operating without delay or cancellation."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[840px] text-left text-sm">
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
                  {delayedOrCancelledTrips.map((trip) => (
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

      {/* Report 6: Maintenance */}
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
                title="No vehicles under maintenance or out of service"
                description="All depot buses are currently active or retired with zero active maintenance holds."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Registration</th>
                    <th className="px-4 py-3">Bus Type &amp; Capacity</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Reported Issue</th>
                    <th className="px-4 py-3">Maintenance Date</th>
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
                        {bus.reportedIssue ?? 'Not recorded in bus schema'}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {bus.maintenanceDate ? formatDateTime(bus.maintenanceDate) : '—'}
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
