import { CheckCircle2, Clock, Lock, MapPin, Navigation } from 'lucide-react';
import type { DriverAssignedTrip } from '../../types/driver';
import { DriverTripStatusTag, formatDriverTime } from './driverUi';

interface DriverRouteInfoSectionProps {
  trips: DriverAssignedTrip[];
  selectedTrip: DriverAssignedTrip | null;
  onSelectTrip: (tripId: string) => void;
}

export function DriverRouteInfoSection({
  trips,
  selectedTrip,
  onSelectTrip,
}: DriverRouteInfoSectionProps) {
  if (!selectedTrip) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <h1 className="text-lg font-bold text-navy-900">Route Information</h1>
        <p className="mt-1 text-sm text-slate-600">
          No assigned trip selected. Official route stops and timetables will display here once a
          trip is assigned to your account.
        </p>
      </div>
    );
  }

  const nextStop =
    selectedTrip.stops.find((s) => s.stopStatus === 'current') ??
    selectedTrip.stops.find((s) => s.stopStatus === 'upcoming') ??
    null;
  const completedCount = selectedTrip.stops.filter((s) => s.stopStatus === 'completed').length;
  const remainingCount = Math.max(0, selectedTrip.stops.length - completedCount);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-navy-900">Route Information</h1>
            <DriverTripStatusTag status={selectedTrip.displayStatus} />
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {selectedTrip.routeName} · Official MSRTC stopping schedule (read-only)
          </p>
        </div>

        {trips.length > 1 && (
          <div className="w-full sm:w-72">
            <label
              htmlFor="driver-route-trip-select"
              className="block text-xs font-semibold text-navy-900"
            >
              Assigned Trip
            </label>
            <select
              id="driver-route-trip-select"
              value={selectedTrip.id}
              onChange={(e) => onSelectTrip(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-900 focus:border-navy-900 focus:outline-none"
            >
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.journeyDate} · {t.routeName} ({t.busRegistrationNumber ?? 'TBD'})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Route Summary Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Starting Bus Stand</p>
          <p className="mt-1 text-sm font-bold text-navy-900">{selectedTrip.startingStandName}</p>
          <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-600">
            Dep: {formatDriverTime(selectedTrip.scheduledDeparture)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Destination Bus Stand</p>
          <p className="mt-1 text-sm font-bold text-navy-900">
            {selectedTrip.destinationStandName}
          </p>
          <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-600">
            Arr: {formatDriverTime(selectedTrip.scheduledArrival)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Next Bus Stand</p>
          <p className="mt-1 text-sm font-bold text-navy-900">
            {nextStop ? nextStop.standName : 'Destination Reached'}
          </p>
          <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-600">
            {nextStop?.scheduledArrivalTime
              ? `Scheduled: ${formatDriverTime(nextStop.scheduledArrivalTime)}`
              : 'All stops completed'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Remaining Route Stops</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-navy-900">
            {remainingCount}{' '}
            <span className="text-xs font-normal text-slate-500">
              / {selectedTrip.stops.length} stops
            </span>
          </p>
          <p className="mt-0.5 text-xs text-slate-600">
            {selectedTrip.routeDistanceKm !== null
              ? `${selectedTrip.routeDistanceKm} km total route`
              : `Route ${selectedTrip.routeCode}`}
          </p>
        </div>
      </section>

      {/* Official Ordered Stopping Points */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-base font-bold text-navy-900">
              Official Bus Stands &amp; Scheduled Stopping Times
            </h2>
            <p className="text-xs text-slate-600">
              Route Code <span className="font-mono font-semibold">{selectedTrip.routeCode}</span> ·{' '}
              {selectedTrip.depotName}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Lock className="h-3.5 w-3.5" />
            Official timetable is locked against driver edits
          </span>
        </div>

        {selectedTrip.stops.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-600">
            No intermediate route stops are configured yet for this route.
          </p>
        ) : (
          <ol className="mt-4 divide-y divide-slate-200">
            {selectedTrip.stops.map((stop, idx) => {
              const isFirst = idx === 0;
              const isLast = idx === selectedTrip.stops.length - 1;
              return (
                <li
                  key={stop.routeStopId}
                  className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border font-mono text-xs font-bold ${
                        stop.stopStatus === 'completed'
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : stop.stopStatus === 'current'
                          ? 'border-navy-900 bg-navy-900 text-white'
                          : 'border-slate-300 bg-white text-slate-600'
                      }`}
                    >
                      {stop.stopStatus === 'completed' ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : (
                        stop.stopSequence
                      )}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-navy-900">{stop.standName}</p>
                        {isFirst && (
                          <span className="text-xs font-semibold text-navy-800">· Origin</span>
                        )}
                        {isLast && (
                          <span className="text-xs font-semibold text-navy-800">· Destination</span>
                        )}
                        {stop.stopStatus === 'current' && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-navy-900">
                            <Navigation className="h-3 w-3" />
                            Next / Current Stand
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-slate-400" />
                          {stop.city || stop.standCode}
                        </span>
                        {stop.distanceFromOriginKm !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {stop.distanceFromOriginKm} km from origin
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 pl-10 text-xs sm:pl-0">
                    <div>
                      <span className="text-slate-500">Scheduled: </span>
                      <span className="inline-flex items-center gap-1 font-mono font-semibold tabular-nums text-navy-900">
                        <Clock className="h-3 w-3 text-slate-400" />
                        {formatDriverTime(stop.scheduledArrivalTime)}
                      </span>
                    </div>
                    {stop.actualArrivalTime && (
                      <div>
                        <span className="text-slate-500">Actual Arr: </span>
                        <span className="font-mono font-semibold tabular-nums text-emerald-800">
                          {formatDriverTime(stop.actualArrivalTime)}
                        </span>
                      </div>
                    )}
                    {stop.actualDepartureTime && (
                      <div>
                        <span className="text-slate-500">Actual Dep: </span>
                        <span className="font-mono font-semibold tabular-nums text-emerald-800">
                          {formatDriverTime(stop.actualDepartureTime)}
                        </span>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
