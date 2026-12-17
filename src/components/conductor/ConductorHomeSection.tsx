import {
  ArrowRight,
  Bus,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  MapPin,
  Phone,
  Play,
  Radio,
  Users,
} from 'lucide-react';
import {
  ConductorAssignedTrip,
  ConductorDashboardPayload,
  ConductorNavSection,
} from '../../types/conductor';
import {
  formatConductorDateLabel,
  formatConductorTime,
  TripStatusTag,
} from './conductorUi';

interface ConductorHomeSectionProps {
  data: ConductorDashboardPayload;
  activeTrip: ConductorAssignedTrip | null;
  isTripActionBusy: boolean;
  onSelectTripAndNavigate: (tripId: string, section: ConductorNavSection) => void;
  onStartTrip: (tripId: string) => void;
  onNavigate: (section: ConductorNavSection) => void;
}

export function ConductorHomeSection({
  data,
  activeTrip,
  isTripActionBusy,
  onSelectTripAndNavigate,
  onStartTrip,
  onNavigate,
}: ConductorHomeSectionProps) {
  const { profile, summary, trips, bookingIntegrationAvailable } = data;
  const todaysTrips = trips.filter((t) => t.journeyDate === summary.todayDateIst);

  const canStartActiveTrip =
    Boolean(activeTrip) &&
    activeTrip !== null &&
    !activeTrip.actualDeparture &&
    activeTrip.journeyDate <= summary.todayDateIst &&
    Boolean(activeTrip.busId) &&
    (activeTrip.tripStatus === 'scheduled' || activeTrip.tripStatus === 'boarding');

  return (
    <div className="space-y-6">
      {/* Welcome Identity Header */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-semibold text-navy-800">
              Maharashtra State Road Transport Corporation · Conductor Duty Desk
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-navy-900">
              Welcome, {profile.fullName}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span>
                Staff ID:{' '}
                <strong className="font-mono font-semibold text-navy-900">
                  {profile.employeeCode}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Assigned Depot:{' '}
                <strong className="font-semibold text-navy-900">
                  {profile.depotName}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                Today: <strong className="font-semibold text-navy-900">{formatConductorDateLabel(summary.todayDateIst)}</strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate(ConductorNavSection.ReportIssue)}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-navy-900 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              Report Issue
            </button>
            <button
              type="button"
              onClick={() => onNavigate(ConductorNavSection.LiveLocation)}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-navy-800 whitespace-nowrap"
            >
              <Radio className="h-4 w-4" aria-hidden="true" />
              Live GPS
            </button>
          </div>
        </div>
      </section>

      {/* 4 Real-Data Summary Cards */}
      <section aria-label="Today's duty summary">
        <dl className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <dt className="text-xs font-medium text-slate-600">
              Today&apos;s Assigned Trips
            </dt>
            <dd className="mt-2 font-mono text-3xl font-bold text-navy-900 tabular-nums">
              {summary.todaysAssignedTrips}
            </dd>
            <p className="mt-1 text-xs text-slate-500">
              Scheduled for {summary.todayDateIst}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <dt className="text-xs font-medium text-slate-600">
              Completed Trips
            </dt>
            <dd className="mt-2 font-mono text-3xl font-bold text-emerald-800 tabular-nums">
              {summary.completedTrips}
            </dd>
            <p className="mt-1 text-xs text-slate-500">
              Finished today
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <dt className="text-xs font-medium text-slate-600">
              Active Trip
            </dt>
            <dd className="mt-2 font-mono text-3xl font-bold text-navy-900 tabular-nums">
              {summary.activeTrips}
            </dd>
            <p className="mt-1 text-xs text-slate-500">
              {summary.activeTrips > 0 ? 'Currently operating' : 'No trip in progress'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <dt className="text-xs font-medium text-slate-600">
              Pending Boarding Activities
            </dt>
            <dd className="mt-2 font-mono text-3xl font-bold text-amber-800 tabular-nums">
              {bookingIntegrationAvailable ? summary.pendingBoardingActivities : '—'}
            </dd>
            <p className="mt-1 text-xs text-slate-500">
              {bookingIntegrationAvailable
                ? 'Reserved passengers awaiting boarding'
                : 'Booking system not connected'}
            </p>
          </div>
        </dl>
      </section>

      {/* Current / Primary Assigned Trip Focus Panel */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-lg font-bold text-navy-900">
              Current Assigned Trip
            </h2>
            <p className="text-xs text-slate-600">
              Primary active or upcoming duty assigned to your staff ID
            </p>
          </div>
          {activeTrip && <TripStatusTag status={activeTrip.displayStatus} />}
        </div>

        {!activeTrip ? (
          <div className="py-8 text-center">
            <p className="text-base font-semibold text-navy-900">
              No active or upcoming trips assigned yet
            </p>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
              Once Depot Operations assigns a bus and route to your employee ID (
              <span className="font-mono font-semibold text-navy-900">
                {profile.employeeCode}
              </span>
              ), your full duty schedule will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-xs font-medium text-slate-500">Assigned Bus</p>
                <p className="mt-1 flex items-center gap-1.5 font-mono text-base font-bold text-navy-900 tabular-nums">
                  <Bus className="h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
                  {activeTrip.busRegistrationNumber ?? 'Not assigned'}
                </p>
                {activeTrip.busTypeName && (
                  <p className="text-xs text-slate-500">{activeTrip.busTypeName}</p>
                )}
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500">Assigned Route</p>
                <p className="mt-1 text-sm font-bold text-navy-900">
                  {activeTrip.routeName}
                </p>
                <p className="text-xs text-slate-600">
                  {activeTrip.startingStandName} → {activeTrip.destinationStandName}
                </p>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500">Schedule &amp; Trip ID</p>
                <p className="mt-1 font-mono text-sm font-semibold text-navy-900 tabular-nums">
                  {formatConductorTime(activeTrip.scheduledDeparture)} →{' '}
                  {formatConductorTime(activeTrip.scheduledArrival)}
                </p>
                <p className="font-mono text-xs text-slate-500 tabular-nums">
                  {activeTrip.tripCode} · {activeTrip.journeyDate}
                </p>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500">Assigned Driver</p>
                <p className="mt-1 text-sm font-semibold text-navy-900">
                  {activeTrip.driverName ?? 'Not assigned yet'}
                </p>
                {activeTrip.driverPhone ? (
                  <a
                    href={`tel:${activeTrip.driverPhone.replace(/[^\d+]/g, '')}`}
                    className="mt-0.5 inline-flex items-center gap-1 font-mono text-xs font-semibold text-navy-800 tabular-nums hover:underline"
                  >
                    <Phone className="h-3 w-3" aria-hidden="true" />
                    {activeTrip.driverPhone}
                  </a>
                ) : activeTrip.driverEmployeeCode ? (
                  <p className="font-mono text-xs text-slate-500">
                    ID: {activeTrip.driverEmployeeCode}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Large Touch-Friendly Primary Bus Stand Actions */}
            <div className="grid grid-cols-1 gap-3 border-t border-slate-200 pt-5 sm:grid-cols-2 lg:grid-cols-4">
              {canStartActiveTrip && (
                <button
                  type="button"
                  disabled={isTripActionBusy}
                  onClick={() => onStartTrip(activeTrip.id)}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  Start Trip
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  onSelectTripAndNavigate(activeTrip.id, ConductorNavSection.TripDetails)
                }
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-navy-900 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-navy-800 whitespace-nowrap"
              >
                <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                Open Trip Details
              </button>

              <button
                type="button"
                onClick={() =>
                  onSelectTripAndNavigate(activeTrip.id, ConductorNavSection.BusStands)
                }
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-navy-900 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                <MapPin className="h-4 w-4" aria-hidden="true" />
                Bus Stand Actions
              </button>

              <button
                type="button"
                onClick={() =>
                  onSelectTripAndNavigate(
                    activeTrip.id,
                    ConductorNavSection.PassengerBoarding
                  )
                }
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-navy-900 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                <Users className="h-4 w-4" aria-hidden="true" />
                Passenger Boarding
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Today's Assigned Trips Quick List */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-lg font-bold text-navy-900">
              Today&apos;s Assigned Schedule
            </h2>
            <p className="text-xs text-slate-600">
              All duties assigned to you for {formatConductorDateLabel(summary.todayDateIst)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate(ConductorNavSection.MyTrips)}
            className="inline-flex min-h-10 items-center gap-1 text-xs font-semibold text-navy-800 hover:underline whitespace-nowrap shrink-0"
          >
            View All My Trips
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {todaysTrips.length === 0 ? (
          <p className="py-6 text-sm text-slate-600">
            No trips are scheduled for today. Open &ldquo;My Trips&rdquo; to inspect
            upcoming or recent assignments.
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
                    <span className="font-mono text-sm font-bold text-navy-900 tabular-nums">
                      {trip.busRegistrationNumber ?? 'Bus Unassigned'}
                    </span>
                    <span className="text-xs text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-xs text-slate-600">
                      {trip.tripCode}
                    </span>
                    <TripStatusTag status={trip.displayStatus} />
                  </div>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {trip.routeName}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-600 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      {formatConductorTime(trip.scheduledDeparture)} →{' '}
                      {formatConductorTime(trip.scheduledArrival)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Driver: {trip.driverName ?? 'Unassigned'}</span>
                    {bookingIntegrationAvailable && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                          {trip.boardedPassengerCount}/{trip.confirmedPassengerCount} boarded
                        </span>
                      </>
                    )}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onSelectTripAndNavigate(trip.id, ConductorNavSection.TripDetails)
                  }
                  className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
                >
                  Open Trip
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
