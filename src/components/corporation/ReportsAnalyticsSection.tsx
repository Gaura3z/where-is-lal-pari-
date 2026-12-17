import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { CorporationSnapshot } from '../../types/corporation';
import { BusOperationalStatus, ProfileStatus, TripStatus } from '../../types/database';
import {
  EmptyStateBlock,
  formatDateTime,
  formatIsoDate,
  humanizeCode,
  SectionHeader,
  StatusText,
} from './corporationUi';

interface ReportsAnalyticsSectionProps {
  snapshot: CorporationSnapshot;
}

type ReportTab = 'charts' | 'operations' | 'employees' | 'performance';

const TRIP_STATUS_COLORS: Record<TripStatus, string> = {
  scheduled: '#1E40AF',
  boarding: '#0284C7',
  departed: '#2563EB',
  in_transit: '#0B2545',
  delayed: '#D97706',
  completed: '#047857',
  cancelled: '#B91C1C',
};

const BUS_STATUS_META: Array<{
  status: BusOperationalStatus;
  label: string;
  color: string;
}> = [
  { status: 'active', label: 'Active', color: '#047857' },
  { status: 'maintenance', label: 'Under Maintenance', color: '#D97706' },
  { status: 'out_of_service', label: 'Out of Service', color: '#B91C1C' },
  { status: 'retired', label: 'Retired', color: '#64748B' },
];

const EMPLOYEE_STATUS_META: Array<{
  status: ProfileStatus;
  label: string;
  color: string;
}> = [
  { status: 'active', label: 'Active', color: '#047857' },
  { status: 'invited', label: 'Invited (Unactivated)', color: '#1E40AF' },
  { status: 'suspended', label: 'Suspended', color: '#D97706' },
  { status: 'inactive', label: 'Inactive / Disabled', color: '#64748B' },
];

function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (value: string | number) => {
    const str = String(value ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join(
    '\n'
  );
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function ReportsAnalyticsSection({ snapshot }: ReportsAnalyticsSectionProps) {
  const [activeTab, setActiveTab] = useState<ReportTab>('charts');

  // 1. Division-wise bus count
  const divisionBusCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const div of snapshot.divisions) {
      counts.set(div.id, 0);
    }
    for (const bus of snapshot.buses) {
      counts.set(bus.divisionId, (counts.get(bus.divisionId) ?? 0) + 1);
    }
    return snapshot.divisions
      .map((div) => ({
        id: div.id,
        label: div.name,
        code: div.code,
        count: counts.get(div.id) ?? 0,
      }))
      .sort((a, b) => b.count - a.count);
  }, [snapshot.divisions, snapshot.buses]);

  // 2. Depot-wise fleet count
  const depotBusCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const dep of snapshot.depots) {
      counts.set(dep.id, 0);
    }
    for (const bus of snapshot.buses) {
      counts.set(bus.depot_id, (counts.get(bus.depot_id) ?? 0) + 1);
    }
    return snapshot.depots
      .map((dep) => ({
        id: dep.id,
        label: dep.name,
        code: dep.code,
        count: counts.get(dep.id) ?? 0,
      }))
      .sort((a, b) => b.count - a.count);
  }, [snapshot.depots, snapshot.buses]);

  // 3. Trip status distribution
  const tripStatusDist = useMemo(() => {
    const counts = new Map<TripStatus, number>();
    for (const trip of snapshot.trips) {
      counts.set(trip.trip_status, (counts.get(trip.trip_status) ?? 0) + 1);
    }
    const order: TripStatus[] = [
      'scheduled',
      'boarding',
      'departed',
      'in_transit',
      'delayed',
      'completed',
      'cancelled',
    ];
    return order
      .map((status) => ({
        status,
        label: humanizeCode(status),
        count: counts.get(status) ?? 0,
        color: TRIP_STATUS_COLORS[status],
      }))
      .filter((item) => item.count > 0);
  }, [snapshot.trips]);

  // 4. Daily service totals grouped by journey_date (up to latest 10 dates)
  const dailyServiceTotals = useMemo(() => {
    const counts = new Map<string, number>();
    for (const trip of snapshot.trips) {
      counts.set(trip.journey_date, (counts.get(trip.journey_date) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-10);
  }, [snapshot.trips]);

  // 5. Delayed trips & maintenance buses lists
  const delayedTrips = useMemo(
    () => snapshot.trips.filter((t) => t.trip_status === 'delayed'),
    [snapshot.trips]
  );

  const delayedByDepot = useMemo(() => {
    const counts = new Map<string, { depotName: string; count: number }>();
    for (const trip of delayedTrips) {
      const existing = counts.get(trip.depot_id);
      if (existing) existing.count += 1;
      else counts.set(trip.depot_id, { depotName: trip.depotName, count: 1 });
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [delayedTrips]);

  const maintenanceBuses = useMemo(
    () =>
      snapshot.buses.filter(
        (b) => b.operational_status === 'maintenance' || b.operational_status === 'out_of_service'
      ),
    [snapshot.buses]
  );

  // 6. Bus maintenance / operational status breakdown
  const busStatusBreakdown = useMemo(() => {
    const counts = new Map<BusOperationalStatus, number>();
    for (const bus of snapshot.buses) {
      counts.set(bus.operational_status, (counts.get(bus.operational_status) ?? 0) + 1);
    }
    return BUS_STATUS_META.map((item) => ({
      ...item,
      count: counts.get(item.status) ?? 0,
    }));
  }, [snapshot.buses]);

  // 7. Employee Reports — by role, by status, by division
  const employeeRoleBreakdown = useMemo(() => {
    const map = new Map<string, { roleCode: string; roleName: string; total: number; active: number }>();
    for (const emp of snapshot.employees) {
      const existing = map.get(emp.roleCode);
      if (existing) {
        existing.total += 1;
        if (emp.status === 'active') existing.active += 1;
      } else {
        map.set(emp.roleCode, {
          roleCode: emp.roleCode,
          roleName: emp.roleName,
          total: 1,
          active: emp.status === 'active' ? 1 : 0,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [snapshot.employees]);

  const employeeStatusBreakdown = useMemo(() => {
    const counts = new Map<ProfileStatus, number>();
    for (const emp of snapshot.employees) {
      counts.set(emp.status, (counts.get(emp.status) ?? 0) + 1);
    }
    return EMPLOYEE_STATUS_META.map((item) => ({
      ...item,
      count: counts.get(item.status) ?? 0,
    }));
  }, [snapshot.employees]);

  // 8. Division Performance Summary
  const divisionPerformanceRows = useMemo(() => {
    return snapshot.divisions.map((div) => {
      const depots = snapshot.depots.filter((d) => d.division_id === div.id);
      const buses = snapshot.buses.filter((b) => b.divisionId === div.id);
      const activeBuses = buses.filter((b) => b.operational_status === 'active').length;
      const maintBuses = buses.filter((b) => b.operational_status === 'maintenance').length;
      const staff = snapshot.employees.filter((e) => e.divisionId === div.id);
      const activeStaff = staff.filter((e) => e.status === 'active').length;
      const trips = snapshot.trips.filter((t) => t.divisionId === div.id);
      const completedTrips = trips.filter((t) => t.trip_status === 'completed').length;
      const delayed = trips.filter((t) => t.trip_status === 'delayed').length;
      const fleetReadinessPct =
        buses.length > 0 ? Math.round((activeBuses / buses.length) * 100) : null;
      const nonDelayedPct =
        trips.length > 0 ? Math.round(((trips.length - delayed) / trips.length) * 100) : null;

      return {
        id: div.id,
        name: div.name,
        code: div.code,
        depotsCount: depots.length,
        totalBuses: buses.length,
        activeBuses,
        maintBuses,
        fleetReadinessPct,
        totalStaff: staff.length,
        activeStaff,
        totalTrips: trips.length,
        completedTrips,
        delayedTrips: delayed,
        nonDelayedPct,
      };
    });
  }, [snapshot.divisions, snapshot.depots, snapshot.buses, snapshot.employees, snapshot.trips]);

  // 9. Depot Performance Summary
  const depotPerformanceRows = useMemo(() => {
    const divMap = new Map(snapshot.divisions.map((d) => [d.id, d.name]));
    return snapshot.depots.map((dep) => {
      const buses = snapshot.buses.filter((b) => b.depot_id === dep.id);
      const activeBuses = buses.filter((b) => b.operational_status === 'active').length;
      const maintBuses = buses.filter((b) => b.operational_status === 'maintenance').length;
      const staff = snapshot.employees.filter((e) => e.depotId === dep.id);
      const routesCount = snapshot.routes.filter((r) => r.depot_id === dep.id).length;
      const trips = snapshot.trips.filter((t) => t.depot_id === dep.id);
      const completedTrips = trips.filter((t) => t.trip_status === 'completed').length;
      const delayed = trips.filter((t) => t.trip_status === 'delayed').length;
      const fleetReadinessPct =
        buses.length > 0 ? Math.round((activeBuses / buses.length) * 100) : null;

      return {
        id: dep.id,
        name: dep.name,
        code: dep.code,
        divisionName: divMap.get(dep.division_id) ?? 'Unknown Division',
        totalBuses: buses.length,
        activeBuses,
        maintBuses,
        fleetReadinessPct,
        staffCount: staff.length,
        routesCount,
        totalTrips: trips.length,
        completedTrips,
        delayedTrips: delayed,
      };
    });
  }, [
    snapshot.depots,
    snapshot.divisions,
    snapshot.buses,
    snapshot.employees,
    snapshot.routes,
    snapshot.trips,
  ]);

  const maxDivBus = Math.max(1, ...divisionBusCounts.map((d) => d.count));
  const maxDepotBus = Math.max(1, ...depotBusCounts.map((d) => d.count));
  const maxDailyTrips = Math.max(1, ...dailyServiceTotals.map((d) => d.count));
  const totalTrips = snapshot.trips.length;
  const totalDelayed = snapshot.metrics.delayedTrips;
  const delayedPct = totalTrips > 0 ? Math.round((totalDelayed / totalTrips) * 100) : 0;
  const totalBuses = snapshot.buses.length;
  const totalEmployees = snapshot.employees.length;

  const handleExportPerformanceCsv = () => {
    downloadCsvFile(
      `msrtc-division-performance-${snapshot.todayIsoDate}.csv`,
      [
        'Division Code',
        'Division Name',
        'Depots',
        'Total Buses',
        'Active Buses',
        'Maintenance Buses',
        'Fleet Readiness %',
        'Total Staff',
        'Active Staff',
        'Recorded Trips',
        'Completed Trips',
        'Delayed Trips',
      ],
      divisionPerformanceRows.map((row) => [
        row.code,
        row.name,
        row.depotsCount,
        row.totalBuses,
        row.activeBuses,
        row.maintBuses,
        row.fleetReadinessPct !== null ? `${row.fleetReadinessPct}%` : 'N/A',
        row.totalStaff,
        row.activeStaff,
        row.totalTrips,
        row.completedTrips,
        row.delayedTrips,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Reports and Monitoring"
        subtitle="Operational charts, delayed-trip and maintenance reports, employee reports, and division/depot performance summaries computed strictly from live PostgreSQL records."
        action={
          <button
            type="button"
            disabled={divisionPerformanceRows.length === 0}
            onClick={handleExportPerformanceCsv}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export Division Summary CSV
          </button>
        }
      />

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 w-fit">
        {(
          [
            { id: 'charts', label: 'Operational Summary Charts' },
            {
              id: 'operations',
              label: `Delays & Maintenance (${delayedTrips.length + maintenanceBuses.length})`,
            },
            { id: 'employees', label: `Employee Reports (${totalEmployees})` },
            { id: 'performance', label: 'Division & Depot Performance' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-8 rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-white text-navy-900 shadow-xs'
                : 'text-slate-600 hover:text-navy-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OPERATIONAL SUMMARY CHARTS */}
      {activeTab === 'charts' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          {/* 1. Division-wise bus count */}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-navy-900">Division-Wise Bus Count</h3>
              <p className="text-xs text-slate-500">
                Registered fleet vehicles grouped by parent MSRTC division
              </p>
            </div>
            <div className="mt-4">
              {divisionBusCounts.length === 0 ? (
                <EmptyStateBlock
                  title="No division fleet data available"
                  description="Register divisions and assign buses to depots to view division-wise fleet distribution."
                />
              ) : (
                <div className="space-y-3">
                  {divisionBusCounts.map((item) => {
                    const pct = Math.round((item.count / maxDivBus) * 100);
                    return (
                      <div key={item.id} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-navy-900 truncate pr-2">
                            {item.label}{' '}
                            <span className="font-mono font-normal text-slate-500">
                              ({item.code})
                            </span>
                          </span>
                          <span className="font-mono font-bold text-navy-900 tabular-nums shrink-0">
                            {item.count}
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-navy-800 transition-all"
                            style={{ width: `${item.count > 0 ? Math.max(4, pct) : 0}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* 2. Depot-wise fleet count */}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-navy-900">Depot-Wise Fleet Count</h3>
              <p className="text-xs text-slate-500">
                Total vehicles registered to each operational depot
              </p>
            </div>
            <div className="mt-4">
              {depotBusCounts.length === 0 ? (
                <EmptyStateBlock
                  title="No depot fleet data available"
                  description="Add depots and register vehicles to compare fleet allocation across depots."
                />
              ) : (
                <div className="space-y-3">
                  {depotBusCounts.slice(0, 8).map((item) => {
                    const pct = Math.round((item.count / maxDepotBus) * 100);
                    return (
                      <div key={item.id} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-navy-900 truncate pr-2">
                            {item.label}{' '}
                            <span className="font-mono font-normal text-slate-500">
                              ({item.code})
                            </span>
                          </span>
                          <span className="font-mono font-bold text-navy-900 tabular-nums shrink-0">
                            {item.count}
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-blue-700 transition-all"
                            style={{ width: `${item.count > 0 ? Math.max(4, pct) : 0}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* 3. Trip status distribution */}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-navy-900">Trip Status Distribution</h3>
              <p className="text-xs text-slate-500">
                Breakdown of all {totalTrips} recorded trips by operational status
              </p>
            </div>
            <div className="mt-4">
              {totalTrips === 0 ? (
                <EmptyStateBlock
                  title="No trip status records available"
                  description="Schedule date-specific trips to visualize status distribution."
                />
              ) : (
                <div className="space-y-4">
                  <div
                    className="flex h-4 w-full overflow-hidden rounded-full bg-slate-100"
                    role="img"
                    aria-label="Trip status distribution bar"
                  >
                    {tripStatusDist.map((seg) => (
                      <div
                        key={seg.status}
                        title={`${seg.label}: ${seg.count}`}
                        style={{
                          width: `${(seg.count / totalTrips) * 100}%`,
                          backgroundColor: seg.color,
                        }}
                      />
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {tripStatusDist.map((seg) => {
                      const share = Math.round((seg.count / totalTrips) * 100);
                      return (
                        <div
                          key={seg.status}
                          className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 text-xs"
                        >
                          <span className="flex items-center gap-2 font-medium text-navy-900">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-xs"
                              style={{ backgroundColor: seg.color }}
                              aria-hidden="true"
                            />
                            {seg.label}
                          </span>
                          <span className="font-mono font-semibold text-navy-900 tabular-nums">
                            {seg.count}{' '}
                            <span className="font-normal text-slate-500">({share}%)</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 4. Daily service totals (Responsive SVG Bar Chart) */}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-navy-900">Daily Service Totals</h3>
              <p className="text-xs text-slate-500">
                Date-specific trips grouped by journey date (up to latest 10 active dates)
              </p>
            </div>
            <div className="mt-4">
              {dailyServiceTotals.length === 0 ? (
                <EmptyStateBlock
                  title="No daily service history available"
                  description="Once date-specific trips are scheduled in public.trips, daily totals appear here."
                />
              ) : (
                <div className="overflow-x-auto">
                  <svg
                    viewBox={`0 0 ${Math.max(360, dailyServiceTotals.length * 64)} 180`}
                    className="h-44 w-full min-w-[320px]"
                    role="img"
                    aria-label="Daily service totals bar chart"
                  >
                    <line
                      x1="12"
                      y1="140"
                      x2={Math.max(348, dailyServiceTotals.length * 64 - 12)}
                      y2="140"
                      stroke="#CBD5E1"
                      strokeWidth="1"
                    />
                    {dailyServiceTotals.map((day, index) => {
                      const barHeight = Math.max(8, Math.round((day.count / maxDailyTrips) * 108));
                      const x = 24 + index * 64;
                      const y = 140 - barHeight;
                      return (
                        <g key={day.date}>
                          <rect
                            x={x}
                            y={y}
                            width="36"
                            height={barHeight}
                            rx="4"
                            fill="#0B2545"
                          />
                          <text
                            x={x + 18}
                            y={y - 6}
                            textAnchor="middle"
                            fontSize="11"
                            fontFamily="monospace"
                            fontWeight="700"
                            fill="#0B2545"
                          >
                            {day.count}
                          </text>
                          <text
                            x={x + 18}
                            y="158"
                            textAnchor="middle"
                            fontSize="10"
                            fontFamily="monospace"
                            fill="#475569"
                          >
                            {day.date.slice(5)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Latest recorded service date:{' '}
                    <strong className="font-mono text-navy-900">
                      {formatIsoDate(dailyServiceTotals[dailyServiceTotals.length - 1]?.date)}
                    </strong>
                  </p>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: DELAYED-TRIP & BUS MAINTENANCE REPORTS */}
      {activeTab === 'operations' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            {/* Delayed Services Summary */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="border-b border-slate-200 pb-3">
                <h3 className="text-sm font-bold text-navy-900">Delayed-Trip Report</h3>
                <p className="text-xs text-slate-500">
                  Proportion and depot-level count of trips currently marked delayed
                </p>
              </div>
              <div className="mt-4">
                <div className="mb-4 flex items-baseline justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-600">Delayed Trips Logged</p>
                    <p className="mt-0.5 font-display text-2xl font-bold text-navy-900 tabular-nums">
                      {totalDelayed}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        of {totalTrips} total trips
                      </span>
                    </p>
                  </div>
                  <span
                    className={`font-mono text-lg font-bold tabular-nums ${
                      totalDelayed > 0 ? 'text-red-700' : 'text-emerald-800'
                    }`}
                  >
                    {delayedPct}%
                  </span>
                </div>

                {delayedByDepot.length === 0 ? (
                  <EmptyStateBlock
                    title="No delayed services recorded"
                    description="Zero trips are currently flagged with delayed status across depots."
                  />
                ) : (
                  <div className="space-y-2.5">
                    {delayedByDepot.map((row) => (
                      <div
                        key={row.depotName}
                        className="flex items-center justify-between rounded-lg border border-amber-200/80 bg-amber-50/40 px-3 py-2 text-xs"
                      >
                        <span className="font-semibold text-navy-900">{row.depotName}</span>
                        <span className="font-mono font-bold text-amber-800 tabular-nums">
                          {row.count} delayed
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Bus Maintenance & Readiness Status */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="border-b border-slate-200 pb-3">
                <h3 className="text-sm font-bold text-navy-900">Bus Maintenance Report</h3>
                <p className="text-xs text-slate-500">
                  Operational readiness across {totalBuses} registered fleet vehicles
                </p>
              </div>
              <div className="mt-4">
                {totalBuses === 0 ? (
                  <EmptyStateBlock
                    title="No fleet readiness data available"
                    description="Register buses in Bus Fleet Management to track active vs maintenance ratios."
                  />
                ) : (
                  <div className="space-y-4">
                    <div
                      className="flex h-4 w-full overflow-hidden rounded-full bg-slate-100"
                      role="img"
                      aria-label="Bus maintenance status distribution bar"
                    >
                      {busStatusBreakdown
                        .filter((item) => item.count > 0)
                        .map((item) => (
                          <div
                            key={item.status}
                            title={`${item.label}: ${item.count}`}
                            style={{
                              width: `${(item.count / totalBuses) * 100}%`,
                              backgroundColor: item.color,
                            }}
                          />
                        ))}
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {busStatusBreakdown.map((item) => {
                        const share =
                          totalBuses > 0 ? Math.round((item.count / totalBuses) * 100) : 0;
                        return (
                          <div
                            key={item.status}
                            className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 text-xs"
                          >
                            <span className="flex items-center gap-2 font-medium text-navy-900">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-xs"
                                style={{ backgroundColor: item.color }}
                                aria-hidden="true"
                              />
                              {item.label}
                            </span>
                            <span className="font-mono font-semibold text-navy-900 tabular-nums">
                              {item.count}{' '}
                              <span className="font-normal text-slate-500">({share}%)</span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Vehicles Currently in Maintenance / Out of Service Table */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <h3 className="text-sm font-bold text-navy-900">
                Vehicles Under Maintenance or Out of Service ({maintenanceBuses.length})
              </h3>
              <p className="text-xs text-slate-500">
                Fleet assets requiring workshop clearance before trip dispatch
              </p>
            </div>
            {maintenanceBuses.length === 0 ? (
              <div className="p-6">
                <EmptyStateBlock
                  title="No vehicles under maintenance or out of service"
                  description="All registered buses are currently active or no maintenance vehicles are recorded."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-white text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Bus / Registration No.</th>
                      <th className="px-4 py-3">Bus Type</th>
                      <th className="px-4 py-3">Depot &amp; Division</th>
                      <th className="px-4 py-3 text-right">Capacity</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Last Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {maintenanceBuses.map((bus) => (
                      <tr key={bus.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 font-mono font-bold text-navy-900">
                          {bus.registration_number}
                        </td>
                        <td className="px-4 py-3 text-slate-700">{bus.busTypeName}</td>
                        <td className="px-4 py-3 text-xs">
                          <p className="font-semibold text-navy-900">{bus.depotName}</p>
                          <p className="text-slate-500">{bus.divisionName}</p>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-navy-900">
                          {bus.capacity}
                        </td>
                        <td className="px-4 py-3">
                          <StatusText status={bus.operational_status} />
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {formatDateTime(bus.updated_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: EMPLOYEE & REGISTRATION APPROVAL REPORTS */}
      {activeTab === 'employees' && (
        <div className="space-y-6">
          {/* Registration Pipeline Summary Strip */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: 'Total Staff Profiles', value: totalEmployees, tone: 'text-navy-900' },
              {
                label: 'Pending Approvals',
                value: snapshot.registrationSummary.pendingApproval,
                tone:
                  snapshot.registrationSummary.pendingApproval > 0
                    ? 'text-red-700'
                    : 'text-navy-900',
              },
              {
                label: 'Activated Requests',
                value: snapshot.registrationSummary.activated,
                tone: 'text-emerald-800',
              },
              {
                label: 'Invited / Pending Setup',
                value:
                  snapshot.registrationSummary.approved + snapshot.registrationSummary.invited,
                tone: 'text-blue-800',
              },
              {
                label: 'Rejected Requests',
                value: snapshot.registrationSummary.rejected,
                tone: 'text-red-700',
              },
              {
                label: 'Total Requests Logged',
                value: snapshot.registrationSummary.total,
                tone: 'text-navy-900',
              },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-slate-200 bg-white p-4"
              >
                <p className="text-xs font-semibold text-slate-600">{item.label}</p>
                <p
                  className={`mt-2 font-display text-2xl font-bold tabular-nums ${item.tone}`}
                >
                  {item.value}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            {/* Employee Account Status Breakdown */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="border-b border-slate-200 pb-3">
                <h3 className="text-sm font-bold text-navy-900">Employee Account Status</h3>
                <p className="text-xs text-slate-500">
                  Distribution of all {totalEmployees} staff profiles in public.profiles
                </p>
              </div>
              <div className="mt-4">
                {totalEmployees === 0 ? (
                  <EmptyStateBlock
                    title="No staff profiles available"
                    description="Approved staff accounts appear in this workforce breakdown."
                  />
                ) : (
                  <div className="space-y-4">
                    <div
                      className="flex h-4 w-full overflow-hidden rounded-full bg-slate-100"
                      role="img"
                      aria-label="Employee status distribution bar"
                    >
                      {employeeStatusBreakdown
                        .filter((item) => item.count > 0)
                        .map((item) => (
                          <div
                            key={item.status}
                            title={`${item.label}: ${item.count}`}
                            style={{
                              width: `${(item.count / totalEmployees) * 100}%`,
                              backgroundColor: item.color,
                            }}
                          />
                        ))}
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {employeeStatusBreakdown.map((item) => {
                        const share = Math.round((item.count / totalEmployees) * 100);
                        return (
                          <div
                            key={item.status}
                            className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 text-xs"
                          >
                            <span className="flex items-center gap-2 font-medium text-navy-900">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-xs"
                                style={{ backgroundColor: item.color }}
                                aria-hidden="true"
                              />
                              {item.label}
                            </span>
                            <span className="font-mono font-semibold text-navy-900 tabular-nums">
                              {item.count}{' '}
                              <span className="font-normal text-slate-500">({share}%)</span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Employees by Role Breakdown */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="border-b border-slate-200 pb-3">
                <h3 className="text-sm font-bold text-navy-900">Workforce by Role</h3>
                <p className="text-xs text-slate-500">
                  Total and active staff count per official MSRTC role
                </p>
              </div>
              <div className="mt-4">
                {employeeRoleBreakdown.length === 0 ? (
                  <EmptyStateBlock
                    title="No role breakdown available"
                    description="Role distribution populates automatically from verified staff profiles."
                  />
                ) : (
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {employeeRoleBreakdown.map((item) => (
                      <div
                        key={item.roleCode}
                        className="flex items-center justify-between px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-navy-900">{item.roleName}</span>
                          <span className="ml-2 font-mono text-[11px] text-slate-500">
                            {item.roleCode}
                          </span>
                        </div>
                        <span className="font-mono font-semibold text-navy-900 tabular-nums">
                          {item.total} total{' '}
                          <span className="font-normal text-emerald-800">
                            ({item.active} active)
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 4: DIVISION & DEPOT PERFORMANCE SUMMARIES */}
      {activeTab === 'performance' && (
        <div className="space-y-6">
          {/* Division Performance Table */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <h3 className="text-sm font-bold text-navy-900">
                Division Performance Summary ({divisionPerformanceRows.length})
              </h3>
              <p className="text-xs text-slate-500">
                Live fleet readiness, staffing, and trip punctuality ratios across MSRTC divisions
              </p>
            </div>
            {divisionPerformanceRows.length === 0 ? (
              <div className="p-6">
                <EmptyStateBlock
                  title="No divisions available"
                  description="Add divisions in Division Management to generate division-level summaries."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-white text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Division</th>
                      <th className="px-4 py-3 text-right">Depots</th>
                      <th className="px-4 py-3 text-right">Active / Total Fleet</th>
                      <th className="px-4 py-3 text-right">Fleet Readiness</th>
                      <th className="px-4 py-3 text-right">Active / Total Staff</th>
                      <th className="px-4 py-3 text-right">Trips (Comp / Del)</th>
                      <th className="px-4 py-3 text-right">Non-Delayed Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {divisionPerformanceRows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-navy-900">{row.name}</p>
                          <p className="font-mono text-xs text-slate-500">{row.code}</p>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-navy-900">
                          {row.depotsCount}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          <span className="font-semibold text-emerald-800">{row.activeBuses}</span>
                          <span className="text-slate-400"> / </span>
                          <span className="text-navy-900">{row.totalBuses}</span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-bold tabular-nums text-navy-900">
                          {row.fleetReadinessPct !== null ? `${row.fleetReadinessPct}%` : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-navy-900">
                          {row.activeStaff} / {row.totalStaff}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          <span className="text-navy-900">{row.totalTrips}</span>
                          <span className="text-slate-400"> (</span>
                          <span className="text-emerald-800">{row.completedTrips}</span>
                          <span className="text-slate-400">/</span>
                          <span
                            className={
                              row.delayedTrips > 0 ? 'font-bold text-red-700' : 'text-slate-500'
                            }
                          >
                            {row.delayedTrips}
                          </span>
                          <span className="text-slate-400">)</span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-bold tabular-nums text-navy-900">
                          {row.nonDelayedPct !== null ? `${row.nonDelayedPct}%` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Depot Performance Table */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <h3 className="text-sm font-bold text-navy-900">
                Depot Performance Summary ({depotPerformanceRows.length})
              </h3>
              <p className="text-xs text-slate-500">
                Depot-by-depot fleet readiness, official routes, staffing, and trip operations
              </p>
            </div>
            {depotPerformanceRows.length === 0 ? (
              <div className="p-6">
                <EmptyStateBlock
                  title="No depots available"
                  description="Add depots under registered divisions to inspect depot-level metrics."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-white text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Depot</th>
                      <th className="px-4 py-3">Division</th>
                      <th className="px-4 py-3 text-right">Buses (Act / Mnt)</th>
                      <th className="px-4 py-3 text-right">Readiness</th>
                      <th className="px-4 py-3 text-right">Staff</th>
                      <th className="px-4 py-3 text-right">Routes</th>
                      <th className="px-4 py-3 text-right">Trips / Delayed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {depotPerformanceRows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-navy-900">{row.name}</p>
                          <p className="font-mono text-xs text-slate-500">{row.code}</p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">{row.divisionName}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          <span className="font-semibold text-navy-900">{row.totalBuses}</span>
                          <span className="text-slate-400"> (</span>
                          <span className="text-emerald-800">{row.activeBuses}</span>
                          <span className="text-slate-400">/</span>
                          <span
                            className={
                              row.maintBuses > 0 ? 'text-amber-800' : 'text-slate-500'
                            }
                          >
                            {row.maintBuses}
                          </span>
                          <span className="text-slate-400">)</span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-bold tabular-nums text-navy-900">
                          {row.fleetReadinessPct !== null ? `${row.fleetReadinessPct}%` : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-navy-900">
                          {row.staffCount}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-navy-900">
                          {row.routesCount}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          <span className="text-navy-900">{row.totalTrips}</span>
                          <span className="text-slate-400"> / </span>
                          <span
                            className={
                              row.delayedTrips > 0 ? 'font-bold text-red-700' : 'text-slate-500'
                            }
                          >
                            {row.delayedTrips}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
