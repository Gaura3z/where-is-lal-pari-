import {
  AlertTriangle,
  ArrowRight,
  Bus,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  MapPin,
  Phone,
  Play,
  Radio,
  ShieldAlert,
} from 'lucide-react';
import {
  DriverAssignedTrip,
  DriverDashboardPayload,
  DriverGpsDisplayState,
  DriverNavSection,
} from '../../types/driver';
import {
  DriverGpsStatusTag,
  DriverTripStatusTag,
  formatDriverDateLabel,
  formatDriverTime,
} from './driverUi';

interface DriverHomeSectionProps {
  data: DriverDashboardPayload;
  activeTrip: DriverAssignedTrip | null;
  upcomingTrip: DriverAssignedTrip | null;
  gpsDisplayState: DriverGpsDisplayState;
  isBroadcasting: boolean;
  isTripActionBusy: boolean;
  onSelectTripAndNavigate: (tripId: string, section: DriverNavSection) => void;
  onStartTrip: (tripId: string) => void;
  onNavigate: (section: DriverNavSection) => void;
}

export function DriverHomeSection({
  data,
  activeTrip,
  upcomingTrip,
  gpsDisplayState,
  isBroadcasting,
  isTripActionBusy,
  onSelectTripAndNavigate,
  onStartTrip,
  onNavigate,
}: DriverHomeSectionProps) {
  const { profile, summary, trips } = data;
  const todaysTrips = trips.filter((t) => t.journeyDate === summary.todayDateIst);
  const focusTrip = activeTrip ?? upcomingTrip;

  const hasSafetyBlocker =
    focusTrip?.latestInspection?.overallStatus === 'problem_reported';

  const canStartFocusTrip =
    Boolean(focusTrip) &&
    focusTrip !== null &&
    !focusTrip.actualDeparture &&
    focusTrip.journeyDate <= summary.todayDateIst &&
    Boolean(focusTrip.busId) &&
    !hasSafetyBlocker &&
    (focusTrip.tripStatus === 'scheduled' || focusTrip.tripStatus === 'boarding');

  const isFocusTripInProgress =
    Boolean(focusTrip) &&
    focusTrip !== null &&
    ['departed', 'in_transit', 'delayed'].includes(focusTrip.tripStatus);

  return (
    <div className="space-y-6">
      {/* Official MSRTC Welcome Identity Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-semibold text-navy-800">
              Maharashtra State Road Transport Corporation · Driver Operations Desk
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-navy-900">
              Welcome, {profile.fullName}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span>
                Driver ID:{' '}
                <strong className="font-mono font-semibold text-navy-900">
                  {profile.employeeCode}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Depot: <strong className="font-semibold text-slate-900">{profile.depotName}</strong>
              </span>
              {profile.divisionName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{profile.divisionName} Division</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatDriverDateLabel(summary.todayDateIst)}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <DriverGpsStatusTag state={gpsDisplayState} />
            <button
              type="button"
              onClick={() => onNavigate(DriverNavSection.ReportProblem)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ShieldAlert className="h-4 w-4 text-red-700" />
              Report Vehicle Problem
            </button>
          </div>
        </div>

        {/* Clear GPS Warning if Trip Is In Progress But Driver Device Is Not Sharing */}
        {isFocusTripInProgress && !isBroadcasting && (
          <div className="mt-4 flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5 text-sm text-amber-950">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              <div>
                <p className="font-semibold">Live GPS sharing is currently inactive</p>
                <p className="mt-0.5 text-xs text-amber-900">
                  Your trip is in progress, but your mobile GPS is not sharing live bus location
                  to passengers.
                </p>
              </div>
            </div>
            {focusTrip && (
              <button
                type="button"
                onClick={() =>
                  onSelectTripAndNavigate(focusTrip.id, DriverNavSection.LiveGps)
                }
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 whitespace-nowrap shrink-0"
              >
                <Radio className="h-4 w-4" />
                Open Live GPS
              </button>
            )}
          </div>
        )}
      </section>

      {/* 4 Required Real-Data Summary Cards */}
      <section aria-label="Driver Duty Summary">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-semibold text-slate-600">Today&apos;s Assigned Trips</p>
            <p className="mt-2 font-mono text-3xl font-bold tabular-nums text-navy-900">
              {summary.todaysAssignedTrips}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Official trips scheduled for {summary.todayDateIst}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-semibold text-slate-600">Upcoming Trip</p>
            {upcomingTrip ? (
              <>
                <p className="mt-2 truncate text-base font-bold text-navy-900">
                  {upcomingTrip.routeName}
                </p>
                <p className="mt-1 font-mono text-xs tabular-nums text-slate-600">
                  {formatDriverDateLabel(upcomingTrip.journeyDate)} ·{' '}
                  {formatDriverTime(upcomingTrip.scheduledDeparture)}
                </p>
              </>
            ) : (
              <>
                <p className="mt-2 text-lg font-bold text-slate-700">None Scheduled</p>
                <p className="mt-1 text-xs text-slate-500">No upcoming duties assigned</p>
              </>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-semibold text-slate-600">Completed Trips</p>
            <p className="mt-2 font-mono text-3xl font-bold tabular-nums text-navy-900">
              {summary.completedTrips}
            </p>
            <p className="mt-1 text-xs text-slate-500">Completed in current duty window</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-semibold text-slate-600">Current Trip Status</p>
            <p className="mt-2 text-xl font-bold text-navy-900">
              {summary.currentTripStatusLabel}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {summary.activeTrips > 0
                ? `${summary.activeTrips} active trip on duty`
                : 'Live status from depot records'}
            </p>
          </div>
        </div>
      </section>

      {/* Active / Next Assigned Duty Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-lg font-bold text-navy-900">
              {activeTrip ? 'Active Assigned Trip' : 'Next Assigned Duty'}
            </h2>
            <p className="text-xs text-slate-600">
              Daily bus and route assignments are loaded directly from Depot Operations.
            </p>
          </div>
          {focusTrip && <DriverTripStatusTag status={focusTrip.displayStatus} />}
        </div>

        {!focusTrip ? (
          <div className="py-8 text-center">
            <Bus className="mx-auto h-9 w-9 text-slate-400" />
            <p className="mt-3 text-sm font-semibold text-navy-900">
              No active or upcoming trips assigned to your account
            </p>
            <p className="mt-1 text-xs text-slate-600">
              When Depot Operations assigns a daily trip to Driver ID{' '}
              <span className="font-mono font-semibold">{profile.employeeCode}</span>, it will
              appear here automatically.
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-xs text-slate-500">Route</p>
                <p className="mt-0.5 text-sm font-bold text-navy-900">{focusTrip.routeName}</p>
                <p className="text-xs text-slate-600">
                  {focusTrip.startingStandName} → {focusTrip.destinationStandName}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Assigned Bus</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-navy-900">
                  {focusTrip.busRegistrationNumber ?? 'Pending Allocation'}
                </p>
                <p className="text-xs text-slate-600">
                  {focusTrip.busTypeName ?? 'Standard MSRTC'} · Trip{' '}
                  <span className="font-mono">{focusTrip.tripCode}</span>
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Scheduled Timing</p>
                <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-navy-900">
                  {formatDriverTime(focusTrip.scheduledDeparture)} →{' '}
                  {formatDriverTime(focusTrip.scheduledArrival)}
                </p>
                <p className="text-xs text-slate-600">
                  {formatDriverDateLabel(focusTrip.journeyDate)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Assigned Conductor</p>
                <p className="mt-0.5 text-sm font-bold text-navy-900">
                  {focusTrip.conductorName ?? 'Not Assigned Yet'}
                </p>
                {focusTrip.conductorPhone ? (
                  <a
                    href={`tel:${focusTrip.conductorPhone}`}
                    className="mt-0.5 inline-flex items-center gap-1 font-mono text-xs font-semibold text-navy-800 hover:underline"
                  >
                    <Phone className="h-3 w-3" />
                    {focusTrip.conductorPhone}
                  </a>
                ) : (
                  <p className="text-xs text-slate-500">
                    {focusTrip.conductorEmployeeCode ?? 'Contact via Depot'}
                  </p>
                )}
              </div>
            </div>

            {/* Pre-Trip Vehicle Inspection Readiness Status */}
            <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2.5 text-xs">
                {focusTrip.latestInspection?.overallStatus === 'ready' ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                    <span className="font-semibold text-emerald-900">
                      Vehicle Inspection Passed — Bus Marked Ready
                    </span>
                  </>
                ) : focusTrip.latestInspection?.overallStatus === 'problem_reported' ? (
                  <>
                    <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" />
                    <span className="font-semibold text-red-900">
                      Vehicle Safety Issue Reported — Resolve before starting trip
                    </span>
                  </>
                ) : (
                  <>
                    <ClipboardCheck className="h-4 w-4 shrink-0 text-navy-800" />
                    <span className="font-medium text-slate-700">
                      Before-Trip Vehicle Inspection not completed yet for this trip.
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  onSelectTripAndNavigate(focusTrip.id, DriverNavSection.VehicleInspection)
                }
                className="text-xs font-semibold text-navy-900 hover:underline whitespace-nowrap shrink-0 text-left sm:text-right"
              >
                Open Vehicle Check →
              </button>
            </div>

            {/* Primary Touch-Friendly Driver Action Buttons */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {canStartFocusTrip && (
                <button
                  type="button"
                  disabled={isTripActionBusy}
                  onClick={() => onStartTrip(focusTrip.id)}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
                >
                  <Play className="h-4 w-4" />
                  Start Trip &amp; Enable GPS
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  onSelectTripAndNavigate(focusTrip.id, DriverNavSection.TripDetails)
                }
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-navy-900 bg-white px-4 py-2.5 text-sm font-semibold text-navy-900 hover:bg-blue-50"
              >
                Open Trip Details
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  onSelectTripAndNavigate(focusTrip.id, DriverNavSection.LiveGps)
                }
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Radio className="h-4 w-4 text-navy-800" />
                Live GPS Sharing
              </button>
              <button
                type="button"
                onClick={() =>
                  onSelectTripAndNavigate(focusTrip.id, DriverNavSection.RouteInfo)
                }
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <MapPin className="h-4 w-4 text-navy-800" />
                Route Stops ({focusTrip.stops.length})
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Today's Duty Schedule List */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <h2 className="text-base font-bold text-navy-900">
            Today&apos;s Duty Schedule ({todaysTrips.length})
          </h2>
          <button
            type="button"
            onClick={() => onNavigate(DriverNavSection.MyTrips)}
            className="text-xs font-semibold text-navy-900 hover:underline whitespace-nowrap shrink-0"
          >
            View All Trips →
          </button>
        </div>

        {todaysTrips.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-600">
            No trips assigned for today ({formatDriverDateLabel(summary.todayDateIst)}).
          </p>
        ) : (
          <div className="divide-y divide-slate-200">
            {todaysTrips.map((trip) => (
              <div
                key={trip.id}
                className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold text-navy-900">{trip.routeName}</p>
                    <DriverTripStatusTag status={trip.displayStatus} />
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                    <span className="font-mono font-semibold text-slate-900">
                      {trip.busRegistrationNumber ?? 'Bus Pending'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      {formatDriverTime(trip.scheduledDeparture)} –{' '}
                      {formatDriverTime(trip.scheduledArrival)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {trip.startingStandName} → {trip.destinationStandName}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onSelectTripAndNavigate(trip.id, DriverNavSection.TripDetails)
                  }
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Open Trip
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
