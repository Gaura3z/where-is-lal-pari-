import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  Bus,
  CalendarClock,
  CheckCircle2,
  Info,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';
import type { ComponentType } from 'react';
import { DivisionSection, DivisionSnapshot } from '../../types/division';
import {
  DataOriginTag,
  EmptyStateBlock,
  formatDateTime,
  formatIsoDate,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DivisionOverviewSectionProps {
  snapshot: DivisionSnapshot;
  onNavigateSection: (section: DivisionSection) => void;
}

interface StatCardItem {
  label: string;
  value: number;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  onClick: () => void;
  emphasis?: 'default' | 'alert' | 'positive';
  helper: string;
}

export function DivisionOverviewSection({
  snapshot,
  onNavigateSection,
}: DivisionOverviewSectionProps) {
  const { metrics, dataOrigin, todayIsoDate, division } = snapshot;

  const statCards: StatCardItem[] = [
    {
      label: 'Total Depots',
      value: metrics.totalDepots,
      icon: Building2,
      onClick: () => onNavigateSection(DivisionSection.Depots),
      helper: 'Depots in this division',
    },
    {
      label: 'Total Registered Buses',
      value: metrics.totalRegisteredBuses,
      icon: Bus,
      onClick: () => onNavigateSection(DivisionSection.BusFleet),
      helper: 'Assigned to division depots',
    },
    {
      label: 'Active Buses',
      value: metrics.activeBuses,
      icon: CheckCircle2,
      onClick: () => onNavigateSection(DivisionSection.BusFleet),
      emphasis: 'positive',
      helper: 'Operational fleet ready',
    },
    {
      label: 'Maintenance Buses',
      value: metrics.maintenanceBuses,
      icon: Wrench,
      onClick: () => onNavigateSection(DivisionSection.BusFleet),
      emphasis: metrics.maintenanceBuses > 0 ? 'alert' : 'default',
      helper: 'Under workshop inspection',
    },
    {
      label: 'Total Employees',
      value: metrics.totalEmployees,
      icon: Users,
      onClick: () => onNavigateSection(DivisionSection.Employees),
      helper: 'Division staff profiles',
    },
    {
      label: 'Active Employees',
      value: metrics.activeEmployees,
      icon: CheckCircle2,
      onClick: () => onNavigateSection(DivisionSection.Employees),
      emphasis: 'positive',
      helper: 'Verified active accounts',
    },
    {
      label: "Today's Scheduled Trips",
      value: metrics.todayScheduledTrips,
      icon: CalendarClock,
      onClick: () => onNavigateSection(DivisionSection.RoutesAndTrips),
      helper: `Journey date ${formatIsoDate(todayIsoDate)}`,
    },
    {
      label: 'Active Trips',
      value: metrics.activeTrips,
      icon: Activity,
      onClick: () => onNavigateSection(DivisionSection.LiveOperations),
      helper: 'Boarding, departed, in transit',
    },
    {
      label: 'Delayed Trips',
      value: metrics.delayedTrips,
      icon: AlertTriangle,
      onClick: () => onNavigateSection(DivisionSection.LiveOperations),
      emphasis: metrics.delayedTrips > 0 ? 'alert' : 'default',
      helper: 'Needs operational attention',
    },
    {
      label: 'Pending Employee Approvals',
      value: metrics.pendingEmployeeApprovals,
      icon: UserCheck,
      onClick: () => onNavigateSection(DivisionSection.Approvals),
      emphasis: metrics.pendingEmployeeApprovals > 0 ? 'alert' : 'default',
      helper:
        metrics.pendingAssignedToOfficer > 0
          ? `${metrics.pendingAssignedToOfficer} assigned to you`
          : 'Division registration queue',
    },
  ];

  const totalCoreRecords = dataOrigin.officialRecordsCount + dataOrigin.sampleRecordsCount;
  const pendingApprovals = snapshot.pendingApprovalPreviews.slice(0, 5);
  const delayedTrips = snapshot.trips.filter((t) => t.trip_status === 'delayed').slice(0, 5);

  // Per-depot live summary for the bottom-right operational snapshot
  const depotSummaries = snapshot.depots.slice(0, 6).map((depot) => {
    const depBuses = snapshot.buses.filter((b) => b.depot_id === depot.id);
    const activeDepBuses = depBuses.filter((b) => b.operational_status === 'active').length;
    const depTodayTrips = snapshot.trips.filter(
      (t) => t.depot_id === depot.id && t.journey_date === todayIsoDate
    );
    const depDelayed = depTodayTrips.filter((t) => t.trip_status === 'delayed').length;
    return {
      depot,
      totalBuses: depBuses.length,
      activeBuses: activeDepBuses,
      todayTrips: depTodayTrips.length,
      delayedTrips: depDelayed,
    };
  });

  return (
    <div className="space-y-6">
      <SectionHeader
        title={`${division?.name ?? 'Division Office'} — Overview`}
        subtitle={`Live PostgreSQL operational metrics scoped strictly to ${division?.name ?? 'your authorized division'}${division?.code ? ` (${division.code})` : ''}${division?.region ? ` · ${division.region} Region` : ''}.`}
      />

      {/* Data Provenance & Scope Notice */}
      <div
        className={`flex flex-col gap-2 rounded-lg border px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between ${
          totalCoreRecords === 0
            ? 'border-slate-200 bg-slate-50 text-slate-700'
            : dataOrigin.hasAnySampleRecords
              ? 'border-amber-200 bg-amber-50/70 text-amber-950'
              : 'border-blue-200 bg-blue-50/60 text-navy-900'
        }`}
      >
        <div className="flex items-start gap-2.5">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            {totalCoreRecords === 0 ? (
              <p>
                <strong className="font-semibold">No division operational records yet.</strong>{' '}
                All counts below reflect live database values (0) under Row Level Security.
              </p>
            ) : dataOrigin.hasAnySampleRecords ? (
              <p>
                <strong className="font-semibold">Division-scoped live data:</strong>{' '}
                <span className="font-mono font-semibold tabular-nums">
                  {dataOrigin.officialRecordsCount}
                </span>{' '}
                official record(s) and{' '}
                <span className="font-mono font-semibold tabular-nums">
                  {dataOrigin.sampleRecordsCount}
                </span>{' '}
                sample/dev record(s) within your assigned division.
              </p>
            ) : (
              <p>
                <strong className="font-semibold">Verified division-scoped data:</strong> Showing{' '}
                <span className="font-mono font-semibold tabular-nums">
                  {dataOrigin.officialRecordsCount}
                </span>{' '}
                official records strictly isolated to your division via PostgreSQL RLS.
              </p>
            )}
          </div>
        </div>
        <span className="font-mono text-[11px] text-slate-600 whitespace-nowrap shrink-0">
          GPS Telemetry: Unavailable
        </span>
      </div>

      {/* 10 Live Database KPI Cards */}
      <section aria-label="Division summary statistics">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {statCards.map((card) => {
            const Icon = card.icon;
            const iconColor =
              card.emphasis === 'alert'
                ? 'text-red-700'
                : card.emphasis === 'positive'
                  ? 'text-emerald-700'
                  : 'text-navy-800';
            const valueColor = card.emphasis === 'alert' ? 'text-red-700' : 'text-navy-900';

            return (
              <button
                key={card.label}
                type="button"
                onClick={card.onClick}
                className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-navy-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-800"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 leading-snug">
                    {card.label}
                  </span>
                  <Icon className={`h-4 w-4 shrink-0 ${iconColor}`} aria-hidden={true} />
                </div>

                <div className="mt-3">
                  <p
                    className={`font-display text-3xl font-bold tracking-tight tabular-nums ${valueColor}`}
                  >
                    {card.value}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">{card.helper}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Pending Employee Registration Approvals Queue Preview */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-2 border-b border-slate-200 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-navy-900">
              Pending Employee Approvals ({metrics.pendingEmployeeApprovals})
            </h3>
            <p className="text-xs text-slate-500">
              Division-scoped staff registration requests awaiting authorized officer review
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateSection(DivisionSection.Approvals)}
            className="inline-flex items-center gap-1 self-start text-xs font-semibold text-navy-800 hover:text-red-700 whitespace-nowrap sm:self-auto"
          >
            Open Approval Queue
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4">
          {pendingApprovals.length === 0 ? (
            <EmptyStateBlock
              title="No pending registration approvals"
              description="All staff registration requests in your division have been processed."
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {pendingApprovals.map((req) => (
                <div
                  key={req.id}
                  className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-navy-900 truncate">
                      {req.employeeName}{' '}
                      <span className="font-mono text-xs font-normal text-slate-500">
                        · {req.employeeCode}
                      </span>
                    </p>
                    <p className="text-xs text-slate-600">
                      {req.designation || req.roleName} · {req.depotName ?? 'Division Office'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {req.assignedToMe && (
                      <span className="text-xs font-semibold text-navy-800 whitespace-nowrap">
                        Assigned to you
                      </span>
                    )}
                    <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTime(req.createdAt)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigateSection(DivisionSection.Approvals)}
                      className="inline-flex h-8 items-center rounded-md bg-navy-900 px-3 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap"
                    >
                      Review
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Secondary Operational Snapshots */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Depot Readiness Snapshot */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-bold text-navy-900">Depot Operational Snapshot</h3>
              <p className="text-xs text-slate-500">
                Live fleet readiness and today&apos;s scheduled services per depot
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection(DivisionSection.Depots)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-navy-800 hover:text-red-700 whitespace-nowrap"
            >
              All Depots
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4">
            {depotSummaries.length === 0 ? (
              <EmptyStateBlock
                title="No depots registered in this division"
                description="Add depots assigned to your division in the Depots section."
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {depotSummaries.map(({ depot, totalBuses, activeBuses, todayTrips, delayedTrips: depDelayed }) => (
                  <div
                    key={depot.id}
                    className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-navy-900 truncate">
                        {depot.name}{' '}
                        <span className="font-mono text-xs font-normal text-slate-500">
                          · {depot.code}
                        </span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {depot.city}
                        {depot.district ? `, ${depot.district}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-4 text-xs font-mono tabular-nums shrink-0">
                      <span className="text-slate-700">
                        Buses: <strong className="text-navy-900">{activeBuses}/{totalBuses}</strong>
                      </span>
                      <span className="text-slate-700">
                        Today: <strong className="text-navy-900">{todayTrips}</strong>
                      </span>
                      {depDelayed > 0 && (
                        <span className="font-semibold text-red-700">
                          {depDelayed} delayed
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Delayed Services Monitor */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-bold text-navy-900">Delayed Services in Division</h3>
              <p className="text-xs text-slate-500">
                Active date-specific trips currently flagged as delayed
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection(DivisionSection.LiveOperations)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-navy-800 hover:text-red-700 whitespace-nowrap"
            >
              Live Operations
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4">
            {delayedTrips.length === 0 ? (
              <EmptyStateBlock
                title="No delayed trips recorded"
                description="When any trip in your division is updated to delayed status, it appears here immediately."
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {delayedTrips.map((trip) => (
                  <div
                    key={trip.id}
                    className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-navy-900 truncate">
                        {trip.routeName}
                      </p>
                      <p className="text-xs text-slate-600 font-mono">
                        {trip.trip_code} · {trip.depotName} · {formatIsoDate(trip.journey_date)}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <DataOriginTag isSample={trip.isSampleRecord} />
                      <StatusText status={trip.trip_status} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
