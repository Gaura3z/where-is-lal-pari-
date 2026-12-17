import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Ban,
  Bus,
  CalendarClock,
  CheckCircle2,
  Info,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';
import type { ComponentType } from 'react';
import { DepotManagerSection, DepotManagerSnapshot } from '../../types/depotManager';
import {
  DataOriginTag,
  EmptyStateBlock,
  formatDateTime,
  formatIsoDate,
  formatTimeOnly,
  SectionHeader,
  StatusText,
} from '../corporation/corporationUi';

interface DepotManagerOverviewSectionProps {
  snapshot: DepotManagerSnapshot;
  onNavigateSection: (section: DepotManagerSection) => void;
}

interface StatCardItem {
  label: string;
  value: number;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  onClick: () => void;
  emphasis?: 'default' | 'alert' | 'positive';
  helper: string;
}

export function DepotManagerOverviewSection({
  snapshot,
  onNavigateSection,
}: DepotManagerOverviewSectionProps) {
  const { metrics, dataOrigin, todayIsoDate, depot, division } = snapshot;

  // All 12 required Phase 7 Depot Manager KPIs derived strictly from Supabase rows
  const fleetAndStaffCards: StatCardItem[] = [
    {
      label: 'Total Registered Buses',
      value: metrics.totalBuses,
      icon: Bus,
      onClick: () => onNavigateSection(DepotManagerSection.Buses),
      helper: 'Assigned to this depot',
    },
    {
      label: 'Active Buses',
      value: metrics.activeBuses,
      icon: CheckCircle2,
      onClick: () => onNavigateSection(DepotManagerSection.Buses),
      emphasis: 'positive',
      helper: 'Ready for daily service',
    },
    {
      label: 'Maintenance Buses',
      value: metrics.maintenanceBuses,
      icon: Wrench,
      onClick: () => onNavigateSection(DepotManagerSection.Maintenance),
      emphasis: metrics.maintenanceBuses > 0 ? 'alert' : 'default',
      helper: 'Workshop maintenance hold',
    },
    {
      label: 'Inactive Buses',
      value: metrics.inactiveBuses,
      icon: Ban,
      onClick: () => onNavigateSection(DepotManagerSection.Buses),
      helper: 'Out of service or retired',
    },
    {
      label: 'Total Drivers',
      value: metrics.totalDrivers,
      icon: Users,
      onClick: () => onNavigateSection(DepotManagerSection.CrewMonitoring),
      helper: 'Depot driver roster',
    },
    {
      label: 'Total Conductors',
      value: metrics.totalConductors,
      icon: UserCheck,
      onClick: () => onNavigateSection(DepotManagerSection.CrewMonitoring),
      helper: 'Depot conductor roster',
    },
    {
      label: 'Other Depot Employees',
      value: metrics.otherDepotEmployees,
      icon: Users,
      onClick: () => onNavigateSection(DepotManagerSection.Employees),
      helper: 'Operations, traffic & depot admin',
    },
  ];

  const serviceCards: StatCardItem[] = [
    {
      label: "Today's Scheduled Trips",
      value: metrics.todayScheduledTrips,
      icon: CalendarClock,
      onClick: () => onNavigateSection(DepotManagerSection.DailyService),
      helper: formatIsoDate(todayIsoDate),
    },
    {
      label: 'Active Trips',
      value: metrics.activeTrips,
      icon: Activity,
      onClick: () => onNavigateSection(DepotManagerSection.DailyService),
      emphasis: 'positive',
      helper: 'Boarding, departed & in transit',
    },
    {
      label: 'Completed Trips',
      value: metrics.completedTrips,
      icon: CheckCircle2,
      onClick: () => onNavigateSection(DepotManagerSection.DailyService),
      helper: 'Recorded depot completions',
    },
    {
      label: 'Delayed Trips',
      value: metrics.delayedTrips,
      icon: AlertTriangle,
      onClick: () => onNavigateSection(DepotManagerSection.DailyService),
      emphasis: metrics.delayedTrips > 0 ? 'alert' : 'default',
      helper: 'Requires supervisory review',
    },
    {
      label: 'Cancelled Trips',
      value: metrics.cancelledTrips,
      icon: Ban,
      onClick: () => onNavigateSection(DepotManagerSection.DailyService),
      emphasis: metrics.cancelledTrips > 0 ? 'alert' : 'default',
      helper: 'Recorded service cancellations',
    },
  ];

  const fleetDenominator = Math.max(metrics.totalBuses, 1);
  const activeBusPct = Math.round((metrics.activeBuses / fleetDenominator) * 100);
  const maintBusPct = Math.round((metrics.maintenanceBuses / fleetDenominator) * 100);
  const inactiveBusPct = Math.round((metrics.inactiveBuses / fleetDenominator) * 100);

  const totalRecordedTrips = snapshot.trips.length;
  const tripDenominator = Math.max(totalRecordedTrips, 1);
  const completedTripPct = Math.round((metrics.completedTrips / tripDenominator) * 100);
  const activeTripPct = Math.round((metrics.activeTrips / tripDenominator) * 100);
  const delayedTripPct = Math.round((metrics.delayedTrips / tripDenominator) * 100);
  const cancelledTripPct = Math.round((metrics.cancelledTrips / tripDenominator) * 100);

  const todayDepartures = snapshot.trips
    .filter((t) => t.journey_date === todayIsoDate)
    .slice(0, 6);

  return (
    <div className="space-y-6">
      <SectionHeader
        title={`${depot?.name ?? 'Depot'} — Supervisory Overview`}
        subtitle={`${depot?.code ? `${depot.code} · ` : ''}${
          division?.name ?? 'MSRTC Division'
        } · Live single-depot operational, fleet, employee, and service governance metrics.`}
        action={
          <button
            type="button"
            onClick={() => onNavigateSection(DepotManagerSection.Approvals)}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-navy-800 whitespace-nowrap"
          >
            <UserCheck className="h-4 w-4" aria-hidden="true" />
            Registration Approvals
            {metrics.pendingAssignedToManager > 0 && (
              <span className="font-mono text-amber-300 tabular-nums">
                ({metrics.pendingAssignedToManager})
              </span>
            )}
          </button>
        }
      />

      {/* Data Provenance Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        <span className="flex items-center gap-2">
          <Info className="h-4 w-4 shrink-0 text-navy-700" aria-hidden="true" />
          <span>
            Live Supabase Depot Scope ·{' '}
            <strong className="font-mono text-navy-900 tabular-nums">
              {dataOrigin.officialRecordsCount}
            </strong>{' '}
            official records
            {dataOrigin.hasAnySampleRecords && (
              <>
                {' '}
                ·{' '}
                <strong className="font-mono text-amber-800 tabular-nums">
                  {dataOrigin.sampleRecordsCount}
                </strong>{' '}
                sample/dev records
              </>
            )}
          </span>
        </span>
        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
          Service Date: {formatIsoDate(todayIsoDate)}
        </span>
      </div>

      {/* Section A: Fleet & Personnel KPIs (7 Metrics) */}
      <div>
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Fleet &amp; Depot Personnel
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {fleetAndStaffCards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.label}
                type="button"
                onClick={card.onClick}
                className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-navy-400"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 group-hover:text-navy-900">
                    {card.label}
                  </span>
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      card.emphasis === 'alert'
                        ? 'text-red-700'
                        : card.emphasis === 'positive'
                        ? 'text-emerald-700'
                        : 'text-navy-700'
                    }`}
                    aria-hidden={true}
                  />
                </div>
                <p
                  className={`mt-2.5 font-mono text-2xl font-bold tabular-nums ${
                    card.emphasis === 'alert'
                      ? 'text-red-700'
                      : card.emphasis === 'positive'
                      ? 'text-emerald-800'
                      : 'text-navy-900'
                  }`}
                >
                  {card.value}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">{card.helper}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Section B: Service Operations KPIs (5 Metrics) */}
      <div>
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Daily &amp; Recorded Service Performance
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {serviceCards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.label}
                type="button"
                onClick={card.onClick}
                className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-navy-400"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 group-hover:text-navy-900">
                    {card.label}
                  </span>
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      card.emphasis === 'alert'
                        ? 'text-red-700'
                        : card.emphasis === 'positive'
                        ? 'text-emerald-700'
                        : 'text-navy-700'
                    }`}
                    aria-hidden={true}
                  />
                </div>
                <p
                  className={`mt-2.5 font-mono text-2xl font-bold tabular-nums ${
                    card.emphasis === 'alert'
                      ? 'text-red-700'
                      : card.emphasis === 'positive'
                      ? 'text-emerald-800'
                      : 'text-navy-900'
                  }`}
                >
                  {card.value}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">{card.helper}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Database Distribution Charts (Strictly Real Counts) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-navy-900">Fleet Availability Distribution</h3>
              <p className="text-xs text-slate-500">
                Computed directly from {metrics.totalBuses} registered depot bus
                {metrics.totalBuses === 1 ? '' : 'es'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection(DepotManagerSection.Buses)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-navy-800 hover:text-red-700 whitespace-nowrap"
            >
              Fleet View <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {metrics.totalBuses === 0 ? (
            <div className="mt-4">
              <EmptyStateBlock
                title="No registered buses in this depot"
                description="Fleet availability distribution will populate automatically once buses are registered to this depot."
              />
            </div>
          ) : (
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium text-slate-700">Active / Ready for Service</span>
                  <span className="font-mono font-semibold text-emerald-800 tabular-nums">
                    {metrics.activeBuses} ({activeBusPct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full bg-emerald-700 transition-all"
                    style={{ width: `${activeBusPct}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium text-slate-700">Under Maintenance</span>
                  <span className="font-mono font-semibold text-amber-800 tabular-nums">
                    {metrics.maintenanceBuses} ({maintBusPct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full bg-amber-600 transition-all"
                    style={{ width: `${maintBusPct}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium text-slate-700">Out of Service / Retired</span>
                  <span className="font-mono font-semibold text-slate-700 tabular-nums">
                    {metrics.inactiveBuses} ({inactiveBusPct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full bg-slate-500 transition-all"
                    style={{ width: `${inactiveBusPct}%` }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-navy-900">Trip Outcome Distribution</h3>
              <p className="text-xs text-slate-500">
                Computed directly from {totalRecordedTrips} recorded depot trip
                {totalRecordedTrips === 1 ? '' : 's'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection(DepotManagerSection.Reports)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-navy-800 hover:text-red-700 whitespace-nowrap"
            >
              Reports <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {totalRecordedTrips === 0 ? (
            <div className="mt-4">
              <EmptyStateBlock
                title="No recorded depot trips yet"
                description="Trip performance bars will appear automatically when trips are scheduled for this depot."
              />
            </div>
          ) : (
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium text-slate-700">Completed Trips</span>
                  <span className="font-mono font-semibold text-emerald-800 tabular-nums">
                    {metrics.completedTrips} ({completedTripPct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full bg-emerald-700 transition-all"
                    style={{ width: `${completedTripPct}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium text-slate-700">Active (Boarding / En Route)</span>
                  <span className="font-mono font-semibold text-navy-900 tabular-nums">
                    {metrics.activeTrips} ({activeTripPct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full bg-navy-800 transition-all"
                    style={{ width: `${activeTripPct}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium text-slate-700">Delayed Services</span>
                  <span className="font-mono font-semibold text-amber-800 tabular-nums">
                    {metrics.delayedTrips} ({delayedTripPct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full bg-amber-600 transition-all"
                    style={{ width: `${delayedTripPct}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium text-slate-700">Cancelled Services</span>
                  <span className="font-mono font-semibold text-red-700 tabular-nums">
                    {metrics.cancelledTrips} ({cancelledTripPct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full bg-red-700 transition-all"
                    style={{ width: `${cancelledTripPct}%` }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Split: Pending Registration Approvals + Today's Departures */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
            <div>
              <h3 className="text-sm font-bold text-navy-900">
                Pending Registration Approvals ({metrics.pendingEmployeeApprovals})
              </h3>
              <p className="text-[11px] text-slate-500">
                {metrics.pendingAssignedToManager} request
                {metrics.pendingAssignedToManager === 1 ? '' : 's'} assigned directly to you
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection(DepotManagerSection.Approvals)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-navy-800 hover:text-red-700 whitespace-nowrap"
            >
              Review Queue <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          {snapshot.pendingApprovalPreviews.length === 0 ? (
            <div className="p-5">
              <EmptyStateBlock
                title="No pending employee registrations"
                description="All staff self-registration and onboarding requests in this depot have been processed."
              />
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {snapshot.pendingApprovalPreviews.map((req) => (
                <li key={req.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-navy-900 truncate">
                      {req.employeeName}{' '}
                      <span className="font-mono font-normal text-slate-500">
                        · {req.employeeCode}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-600 truncate">
                      {req.roleName}
                      {req.designation ? ` · ${req.designation}` : ''} ·{' '}
                      {formatDateTime(req.createdAt)}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] font-semibold whitespace-nowrap ${
                      req.assignedToMe ? 'text-red-700' : 'text-slate-500'
                    }`}
                  >
                    {req.assignedToMe ? 'Assigned to You' : 'Depot Queue'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
            <div>
              <h3 className="text-sm font-bold text-navy-900">
                Today&apos;s Depot Services ({metrics.todayScheduledTrips})
              </h3>
              <p className="text-[11px] text-slate-500">{formatIsoDate(todayIsoDate)}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection(DepotManagerSection.DailyService)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-navy-800 hover:text-red-700 whitespace-nowrap"
            >
              Monitor All <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          {todayDepartures.length === 0 ? (
            <div className="p-5">
              <EmptyStateBlock
                title="No services scheduled for today"
                description="Scheduled depot trips for today will appear here automatically once created by Depot Operations."
              />
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {todayDepartures.map((trip) => (
                <li key={trip.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-navy-900 truncate">
                      <span className="font-mono">{trip.trip_code}</span> · {trip.routeName}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-600 font-mono truncate">
                      Dep {formatTimeOnly(trip.scheduled_departure)} ·{' '}
                      {trip.busRegistrationNumber ?? 'Bus Unassigned'} ·{' '}
                      <DataOriginTag isSample={trip.isSampleRecord} />
                    </p>
                  </div>
                  <StatusText status={trip.trip_status} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
