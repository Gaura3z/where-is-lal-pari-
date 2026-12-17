import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  Bus,
  CalendarClock,
  CheckCircle2,
  Info,
  Network,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';
import type { ComponentType } from 'react';
import { CorporationSection, CorporationSnapshot } from '../../types/corporation';
import {
  DataOriginTag,
  EmptyStateBlock,
  formatDateTime,
  formatIsoDate,
  humanizeCode,
  SectionHeader,
  StatusText,
} from './corporationUi';

interface OverviewSectionProps {
  snapshot: CorporationSnapshot;
  onNavigateSection: (section: CorporationSection) => void;
  onOpenPendingApprovals: () => void;
}

interface StatCardItem {
  label: string;
  value: number;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  onClick: () => void;
  emphasis?: 'default' | 'alert' | 'positive';
  helper: string;
}

export function OverviewSection({
  snapshot,
  onNavigateSection,
  onOpenPendingApprovals,
}: OverviewSectionProps) {
  const { metrics, dataOrigin, todayIsoDate } = snapshot;

  const statCards: StatCardItem[] = [
    {
      label: 'Total Divisions',
      value: metrics.totalDivisions,
      icon: Network,
      onClick: () => onNavigateSection(CorporationSection.Divisions),
      helper: 'Registered MSRTC divisions',
    },
    {
      label: 'Total Depots',
      value: metrics.totalDepots,
      icon: Building2,
      onClick: () => onNavigateSection(CorporationSection.Depots),
      helper: 'Across all divisions',
    },
    {
      label: 'Total Registered Buses',
      value: metrics.totalRegisteredBuses,
      icon: Bus,
      onClick: () => onNavigateSection(CorporationSection.BusFleet),
      helper: 'Permanent vehicle registry',
    },
    {
      label: 'Active Buses',
      value: metrics.activeBuses,
      icon: CheckCircle2,
      onClick: () => onNavigateSection(CorporationSection.BusFleet),
      emphasis: 'positive',
      helper: 'Operational fleet ready',
    },
    {
      label: 'Buses Under Maintenance',
      value: metrics.maintenanceBuses,
      icon: Wrench,
      onClick: () => onNavigateSection(CorporationSection.BusFleet),
      emphasis: metrics.maintenanceBuses > 0 ? 'alert' : 'default',
      helper: 'Workshop / inspection',
    },
    {
      label: "Today's Scheduled Trips",
      value: metrics.todayScheduledTrips,
      icon: CalendarClock,
      onClick: () => onNavigateSection(CorporationSection.TripsAndServices),
      helper: `Journey date ${formatIsoDate(todayIsoDate)}`,
    },
    {
      label: 'Active Trips',
      value: metrics.runningTrips,
      icon: Activity,
      onClick: () => onNavigateSection(CorporationSection.TripsAndServices),
      helper: 'Boarding, departed, in transit',
    },
    {
      label: 'Delayed Trips',
      value: metrics.delayedTrips,
      icon: AlertTriangle,
      onClick: () => onNavigateSection(CorporationSection.DelaysAndIncidents),
      emphasis: metrics.delayedTrips > 0 ? 'alert' : 'default',
      helper: 'Requires operations review',
    },
    {
      label: 'Pending Employee Approvals',
      value: metrics.pendingEmployeeApprovals,
      icon: UserCheck,
      onClick: onOpenPendingApprovals,
      emphasis: metrics.pendingEmployeeApprovals > 0 ? 'alert' : 'default',
      helper: 'Awaiting senior officer review',
    },
    {
      label: 'Total Employees',
      value: metrics.totalEmployees,
      icon: Users,
      onClick: () => onNavigateSection(CorporationSection.Employees),
      helper: 'Authorized staff profiles',
    },
  ];

  const totalCoreRecords =
    dataOrigin.officialRecordsCount + dataOrigin.sampleRecordsCount;

  const delayedOrCancelled = snapshot.trips
    .filter((t) => t.trip_status === 'delayed' || t.trip_status === 'cancelled')
    .slice(0, 5);

  const pendingApprovals = snapshot.pendingApprovalPreviews.slice(0, 5);
  const recentAudit = snapshot.auditLogs.slice(0, 5);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Corporation Executive Overview"
        subtitle="Live PostgreSQL operational metrics across MSRTC divisions, depots, bus fleet, personnel approvals, and date-specific trips."
      />

      {/* Transparent Data Provenance Notice */}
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
                <strong className="font-semibold">No operational records available yet.</strong>{' '}
                All statistics below reflect live database counts (0). Use the sidebar sections to add official MSRTC divisions, depots, buses, routes, and trips.
              </p>
            ) : dataOrigin.hasAnySampleRecords ? (
              <p>
                <strong className="font-semibold">Data provenance notice:</strong> Database currently contains{' '}
                <span className="font-mono font-semibold tabular-nums">
                  {dataOrigin.officialRecordsCount}
                </span>{' '}
                official record(s) and{' '}
                <span className="font-mono font-semibold tabular-nums">
                  {dataOrigin.sampleRecordsCount}
                </span>{' '}
                sample/development seed record(s) (<code className="font-mono">DEV-*</code> / <code className="font-mono">MH-00-DEV-*</code>). Sample items are labeled clearly across tables.
              </p>
            ) : (
              <p>
                <strong className="font-semibold">Verified official database records:</strong> Showing{' '}
                <span className="font-mono font-semibold tabular-nums">
                  {dataOrigin.officialRecordsCount}
                </span>{' '}
                official records retrieved under Supabase Row Level Security.
              </p>
            )}
          </div>
        </div>
        <span className="font-mono text-[11px] text-slate-600 whitespace-nowrap shrink-0">
          Live GPS: Unavailable
        </span>
      </div>

      {/* Live Database KPI Grid */}
      <section aria-label="Corporation summary statistics">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {statCards.map((card) => {
            const Icon = card.icon;
            const iconColor =
              card.emphasis === 'alert'
                ? 'text-red-700'
                : card.emphasis === 'positive'
                  ? 'text-emerald-700'
                  : 'text-navy-800';
            const valueColor =
              card.emphasis === 'alert' ? 'text-red-700' : 'text-navy-900';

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
                  <p className={`font-display text-3xl font-bold tracking-tight tabular-nums ${valueColor}`}>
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
              Pending Employee Registration Approvals ({metrics.pendingEmployeeApprovals})
            </h3>
            <p className="text-xs text-slate-500">
              Live requests awaiting senior officer verification and direct account activation
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPendingApprovals}
            className="inline-flex items-center gap-1 self-start text-xs font-semibold text-navy-800 hover:text-red-700 whitespace-nowrap sm:self-auto"
          >
            Open Approval Queue
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4">
          {pendingApprovals.length === 0 ? (
            <EmptyStateBlock
              title="No pending employee approvals"
              description="All staff registration requests have been reviewed. New self-registrations or officer requests will appear here automatically."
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
                      {req.designation || req.roleName}
                      {' · '}
                      {req.depotName
                        ? `${req.depotName} (${req.divisionName ?? 'Division'})`
                        : req.divisionName ?? 'Corporation HQ'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {req.escalated && (
                      <span className="text-xs font-semibold text-red-700 whitespace-nowrap">
                        Escalated to HQ
                      </span>
                    )}
                    <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTime(req.createdAt)}
                    </span>
                    <button
                      type="button"
                      onClick={onOpenPendingApprovals}
                      className="inline-flex h-8 items-center rounded-md border border-navy-800 bg-navy-900 px-3 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap"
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

      {/* Secondary Operations Snapshot Row */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Active Delays & Cancellations */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-bold text-navy-900">
                Delayed &amp; Cancelled Services
              </h3>
              <p className="text-xs text-slate-500">
                Directly from the date-specific trips table
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection(CorporationSection.DelaysAndIncidents)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-navy-800 hover:text-red-700 whitespace-nowrap"
            >
              View All
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4">
            {delayedOrCancelled.length === 0 ? (
              <EmptyStateBlock
                title="No delayed or cancelled trips logged"
                description="When depot or traffic operations update a scheduled trip to delayed or cancelled, it will appear here automatically."
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {delayedOrCancelled.map((trip) => (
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

        {/* Recent Audit Trail */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-bold text-navy-900">Recent Audit Activity</h3>
              <p className="text-xs text-slate-500">
                Latest corporation-wide authentication and record mutations
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection(CorporationSection.AuditLogs)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-navy-800 hover:text-red-700 whitespace-nowrap"
            >
              Audit Logs
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4">
            {recentAudit.length === 0 ? (
              <EmptyStateBlock
                title="No audit events recorded yet"
                description="Staff logins, fleet updates, employee status changes, and trip updates are recorded in public.audit_logs."
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {recentAudit.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-navy-900">
                        {humanizeCode(log.action)}{' '}
                        <span className="font-normal text-slate-500">
                          ({humanizeCode(log.entity_type)})
                        </span>
                      </p>
                      <p className="text-xs text-slate-600 truncate">{log.actorLabel}</p>
                    </div>
                    <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                      {formatDateTime(log.created_at)}
                    </span>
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
