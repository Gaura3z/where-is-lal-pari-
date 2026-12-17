import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Ban,
  Bus,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  Info,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';
import type { ComponentType } from 'react';
import { DepotOpsSection, DepotOpsSnapshot } from '../../types/depotOperations';
import {
  DataOriginTag,
  EmptyStateBlock,
  formatIsoDate,
  formatTimeOnly,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DepotOpsOverviewSectionProps {
  snapshot: DepotOpsSnapshot;
  onNavigateSection: (section: DepotOpsSection) => void;
}

interface StatCardItem {
  label: string;
  value: number;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  onClick: () => void;
  emphasis?: 'default' | 'alert' | 'positive';
  helper: string;
}

export function DepotOpsOverviewSection({
  snapshot,
  onNavigateSection,
}: DepotOpsOverviewSectionProps) {
  const { metrics, dataOrigin, todayIsoDate, depot, division } = snapshot;

  const statCards: StatCardItem[] = [
    {
      label: 'Total Depot Buses',
      value: metrics.totalBuses,
      icon: Bus,
      onClick: () => onNavigateSection(DepotOpsSection.BusManagement),
      helper: 'Assigned to this depot',
    },
    {
      label: 'Active Buses',
      value: metrics.activeBuses,
      icon: CheckCircle2,
      onClick: () => onNavigateSection(DepotOpsSection.BusManagement),
      emphasis: 'positive',
      helper: 'Roadworthy & ready',
    },
    {
      label: 'Maintenance Buses',
      value: metrics.maintenanceBuses,
      icon: Wrench,
      onClick: () => onNavigateSection(DepotOpsSection.Maintenance),
      emphasis: metrics.maintenanceBuses > 0 ? 'alert' : 'default',
      helper: 'Under workshop service',
    },
    {
      label: 'Inactive Buses',
      value: metrics.inactiveBuses,
      icon: Ban,
      onClick: () => onNavigateSection(DepotOpsSection.BusManagement),
      helper: 'Out of service / retired',
    },
    {
      label: 'Total Drivers',
      value: metrics.totalDrivers,
      icon: Users,
      onClick: () => onNavigateSection(DepotOpsSection.CrewManagement),
      helper: `${snapshot.drivers.filter((d) => d.status === 'active').length} active`,
    },
    {
      label: 'Total Conductors',
      value: metrics.totalConductors,
      icon: UserCheck,
      onClick: () => onNavigateSection(DepotOpsSection.CrewManagement),
      helper: `${snapshot.conductors.filter((c) => c.status === 'active').length} active`,
    },
    {
      label: "Today's Scheduled Trips",
      value: metrics.todayScheduledTrips,
      icon: CalendarClock,
      onClick: () => onNavigateSection(DepotOpsSection.DailyOperations),
      helper: `Date ${formatIsoDate(todayIsoDate)}`,
    },
    {
      label: 'Active Trips',
      value: metrics.activeTrips,
      icon: Activity,
      onClick: () => onNavigateSection(DepotOpsSection.DailyOperations),
      helper: 'Boarding, departed, in transit',
    },
    {
      label: 'Completed Trips',
      value: metrics.completedTrips,
      icon: CheckCircle2,
      onClick: () => onNavigateSection(DepotOpsSection.DailyOperations),
      emphasis: 'positive',
      helper: 'Logged completed runs',
    },
    {
      label: 'Delayed Trips',
      value: metrics.delayedTrips,
      icon: AlertTriangle,
      onClick: () => onNavigateSection(DepotOpsSection.DailyOperations),
      emphasis: metrics.delayedTrips > 0 ? 'alert' : 'default',
      helper: 'Requires dispatch review',
    },
    {
      label: 'Pending Assignments',
      value: metrics.pendingOperationalAssignments,
      icon: ClipboardCheck,
      onClick: () => onNavigateSection(DepotOpsSection.TripAssignments),
      emphasis: metrics.pendingOperationalAssignments > 0 ? 'alert' : 'default',
      helper: 'Missing bus, driver, or conductor',
    },
  ];

  const totalCoreRecords = dataOrigin.officialRecordsCount + dataOrigin.sampleRecordsCount;

  const incompleteUpcomingTrips = snapshot.trips
    .filter(
      (t) =>
        t.journey_date >= todayIsoDate &&
        (t.trip_status === 'scheduled' || t.trip_status === 'boarding') &&
        (!t.bus_id || !t.driver_id || !t.conductor_id)
    )
    .slice(0, 5);

  const todaysSchedule = snapshot.trips
    .filter((t) => t.journey_date === todayIsoDate)
    .slice(0, 6);

  return (
    <div className="space-y-6">
      <SectionHeader
        title={`${depot?.name ?? 'Depot Operations'} — Overview`}
        subtitle={`Live depot operational console strictly scoped to ${depot?.name ?? 'your assigned depot'}${depot?.code ? ` (${depot.code})` : ''}${division?.name ? ` · ${division.name} Division` : ''}.`}
        action={
          snapshot.permissions.canManageTrips ? (
            <button
              type="button"
              onClick={() => onNavigateSection(DepotOpsSection.TripScheduling)}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 whitespace-nowrap"
            >
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              Schedule Daily Trip
            </button>
          ) : undefined
        }
      />

      {/* Data Provenance & Isolation Bar */}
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
                <strong className="font-semibold">No depot operational records yet.</strong> All
                counters below show live database totals (0) strictly isolated to your depot.
              </p>
            ) : dataOrigin.hasAnySampleRecords ? (
              <p>
                <strong className="font-semibold">Depot-scoped live data:</strong>{' '}
                <span className="font-mono font-semibold tabular-nums">
                  {dataOrigin.officialRecordsCount}
                </span>{' '}
                official record(s) and{' '}
                <span className="font-mono font-semibold tabular-nums">
                  {dataOrigin.sampleRecordsCount}
                </span>{' '}
                sample/dev record(s) retrieved under Supabase RLS.
              </p>
            ) : (
              <p>
                <strong className="font-semibold">Verified single-depot data:</strong> Showing{' '}
                <span className="font-mono font-semibold tabular-nums">
                  {dataOrigin.officialRecordsCount}
                </span>{' '}
                official records scoped strictly to {depot?.name ?? 'your depot'}.
              </p>
            )}
          </div>
        </div>
        <span className="font-mono text-[11px] text-slate-600 whitespace-nowrap shrink-0">
          GPS Feed: Unavailable
        </span>
      </div>

      {/* 11 Live Database KPI Cards */}
      <section aria-label="Depot operational summary statistics">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-4">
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

      {/* Actionable Operational Panels */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Pending Operational Assignments */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-bold text-navy-900">
                Pending Operational Assignments ({metrics.pendingOperationalAssignments})
              </h3>
              <p className="text-xs text-slate-500">
                Scheduled or boarding trips missing a bus, driver, or conductor
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection(DepotOpsSection.TripAssignments)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-navy-800 hover:text-red-700 whitespace-nowrap"
            >
              Assign Now
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4">
            {incompleteUpcomingTrips.length === 0 ? (
              <EmptyStateBlock
                title="All upcoming trips are fully assigned"
                description="Every scheduled or boarding trip from today onward has a bus, driver, and conductor assigned."
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {incompleteUpcomingTrips.map((trip) => {
                  const missing: string[] = [];
                  if (!trip.bus_id) missing.push('Bus');
                  if (!trip.driver_id) missing.push('Driver');
                  if (!trip.conductor_id) missing.push('Conductor');
                  return (
                    <div
                      key={trip.id}
                      className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-navy-900 truncate">
                          {trip.routeName}{' '}
                          <span className="font-mono text-xs font-normal text-slate-500">
                            · {trip.trip_code}
                          </span>
                        </p>
                        <p className="font-mono text-xs text-slate-500">
                          {formatIsoDate(trip.journey_date)} ·{' '}
                          {formatTimeOnly(trip.scheduled_departure)}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-red-700 whitespace-nowrap shrink-0">
                        Missing: {missing.join(', ')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Today's Dispatch Schedule */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-bold text-navy-900">
                Today&apos;s Scheduled Departures ({metrics.todayScheduledTrips})
              </h3>
              <p className="text-xs text-slate-500">
                Date-specific services for {formatIsoDate(todayIsoDate)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection(DepotOpsSection.DailyOperations)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-navy-800 hover:text-red-700 whitespace-nowrap"
            >
              Daily Operations
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4">
            {todaysSchedule.length === 0 ? (
              <EmptyStateBlock
                title="No trips scheduled for today"
                description="Use Daily Trip Scheduling to prepare date-specific services with available buses and crew."
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {todaysSchedule.map((trip) => (
                  <div
                    key={trip.id}
                    className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-navy-900 truncate">
                        {trip.routeName}
                      </p>
                      <p className="font-mono text-xs text-slate-600">
                        {formatTimeOnly(trip.scheduled_departure)} · {trip.trip_code} ·{' '}
                        {trip.busRegistrationNumber ?? 'Bus unassigned'}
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
