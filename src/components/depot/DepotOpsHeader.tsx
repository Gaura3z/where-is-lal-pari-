import { useState } from 'react';
import {
  AlertTriangle,
  Bus,
  ChevronRight,
  ClipboardCheck,
  Menu,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import { DepotOpsSection, DepotOpsSnapshot } from '../../types/depotOperations';
import { StaffProfile } from '../../types/auth';
import { DEPOT_OPS_NAV_ITEMS } from './DepotOpsSidebar';
import { formatDateTime } from '../corporation/corporationUi';
import { StaffNotificationBell } from '../notifications/StaffNotificationBell';

interface DepotOpsHeaderProps {
  activeSection: DepotOpsSection;
  profile: StaffProfile;
  snapshot: DepotOpsSnapshot | null;
  isRefreshing: boolean;
  onRefresh: () => void;
  onOpenMobileNav: () => void;
  onNavigateSection: (section: DepotOpsSection) => void;
}

export function DepotOpsHeader({
  activeSection,
  profile,
  snapshot,
  isRefreshing,
  onRefresh,
  onOpenMobileNav,
  onNavigateSection,
}: DepotOpsHeaderProps) {
  const [alertsOpen, setAlertsOpen] = useState(false);

  const activeLabel =
    DEPOT_OPS_NAV_ITEMS.find((item) => item.id === activeSection)?.label ?? 'Depot Overview';

  const depotTitle = snapshot?.depot?.name ?? profile.depotName ?? 'Depot Operations';

  const delayedTrips = snapshot?.trips.filter((t) => t.trip_status === 'delayed') ?? [];
  const maintenanceBuses =
    snapshot?.buses.filter((b) => b.operational_status === 'maintenance') ?? [];
  const unassignedTrips =
    snapshot?.trips.filter(
      (t) =>
        t.journey_date >= (snapshot?.todayIsoDate ?? '') &&
        (t.trip_status === 'scheduled' || t.trip_status === 'boarding') &&
        (!t.bus_id || !t.driver_id || !t.conductor_id)
    ) ?? [];

  const totalAlerts = delayedTrips.length + maintenanceBuses.length + unassignedTrips.length;

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
      <div className="flex min-h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        {/* Left: Mobile drawer + Breadcrumb */}
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label="Open depot navigation menu"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-navy-900 hover:bg-slate-50 lg:hidden"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <span className="font-medium text-navy-800 truncate max-w-[140px] sm:max-w-[220px]">
                {depotTitle}
              </span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span className="truncate font-semibold text-navy-900">{activeLabel}</span>
            </div>
            {snapshot && (
              <p className="mt-0.5 hidden text-[11px] text-slate-500 sm:block font-mono tabular-nums">
                Synced {formatDateTime(snapshot.fetchedAt)}
              </p>
            )}
          </div>
        </div>

        {/* Right: Refresh + Notifications + Depot Alerts + Officer Profile */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <button
            type="button"
            disabled={isRefreshing}
            onClick={onRefresh}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-navy-900 transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <StaffNotificationBell
            variant="light"
            onNavigateTarget={() => {
              onNavigateSection(DepotOpsSection.Approvals);
            }}
          />

          {/* Real DB-backed Depot Alerts Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setAlertsOpen((prev) => !prev)}
              aria-expanded={alertsOpen}
              aria-label={`Depot operational alerts (${totalAlerts})`}
              title="Depot Operational Alerts"
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-navy-900 transition-colors hover:bg-slate-50"
            >
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              {totalAlerts > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-700 px-1 font-mono text-[10px] font-bold text-white tabular-nums">
                  {totalAlerts > 99 ? '99+' : totalAlerts}
                </span>
              )}
            </button>

            {alertsOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setAlertsOpen(false)}
                  aria-hidden="true"
                />
                <div className="absolute right-0 z-40 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 bg-white shadow-lg">
                  <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                    <p className="text-xs font-semibold text-navy-900">
                      Depot Operational Alerts
                    </p>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">
                      {totalAlerts} item{totalAlerts === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {totalAlerts === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-slate-600">
                        No pending trip assignments, delayed trips, or maintenance alerts in this depot.
                      </div>
                    ) : (
                      <>
                        {unassignedTrips.slice(0, 3).map((trip) => (
                          <button
                            key={`unassigned-${trip.id}`}
                            type="button"
                            onClick={() => {
                              setAlertsOpen(false);
                              onNavigateSection(DepotOpsSection.TripAssignments);
                            }}
                            className="flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors hover:bg-slate-50"
                          >
                            <ClipboardCheck
                              className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                              aria-hidden="true"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-navy-900 truncate">
                                Assignment Incomplete: {trip.trip_code}
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-600 truncate">
                                {trip.routeName} · {trip.journey_date}
                              </p>
                            </div>
                          </button>
                        ))}
                        {delayedTrips.slice(0, 3).map((trip) => (
                          <button
                            key={`delayed-${trip.id}`}
                            type="button"
                            onClick={() => {
                              setAlertsOpen(false);
                              onNavigateSection(DepotOpsSection.DailyOperations);
                            }}
                            className="flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors hover:bg-slate-50"
                          >
                            <AlertTriangle
                              className="mt-0.5 h-4 w-4 shrink-0 text-red-700"
                              aria-hidden="true"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-navy-900 truncate">
                                Delayed: {trip.routeName}
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-600 font-mono">
                                {trip.trip_code} · {trip.busRegistrationNumber ?? 'Unassigned'}
                              </p>
                            </div>
                          </button>
                        ))}
                        {maintenanceBuses.slice(0, 3).map((bus) => (
                          <button
                            key={`maint-${bus.id}`}
                            type="button"
                            onClick={() => {
                              setAlertsOpen(false);
                              onNavigateSection(DepotOpsSection.Maintenance);
                            }}
                            className="flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors hover:bg-slate-50"
                          >
                            <Wrench
                              className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                              aria-hidden="true"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-navy-900 truncate">
                                Maintenance: {bus.registration_number}
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-600">
                                {bus.busTypeName} · {bus.capacity} seats
                              </p>
                            </div>
                          </button>
                        ))}
                      </>
                    )}
                  </div>

                  <div className="border-t border-slate-200 px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAlertsOpen(false);
                        onNavigateSection(DepotOpsSection.DailyOperations);
                      }}
                      className="text-xs font-semibold text-navy-800 hover:text-red-700"
                    >
                      Open Daily Operations Monitor →
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Authenticated Depot Operations Officer Summary */}
          <div className="flex items-center gap-2.5 border-l border-slate-200 pl-3">
            <div className="hidden text-right sm:block">
              <p className="text-xs font-bold text-navy-900 leading-tight">
                {profile.fullName ?? 'Depot Operations Officer'}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-slate-500 leading-tight">
                {profile.employeeCode ?? 'MSRTC-DOPS'} · Depot Operations
              </p>
            </div>
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-navy-900 text-white"
              title={`${profile.fullName ?? 'Depot Operations Officer'} (${depotTitle})`}
            >
              <Bus className="h-4 w-4 text-blue-200" aria-hidden="true" />
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
