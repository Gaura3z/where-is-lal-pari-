import { CheckCircle2, Clock, Loader2, Lock, MapPin } from 'lucide-react';
import type { ConductorAssignedTrip } from '../../types/conductor';
import { formatConductorTime, TripStatusTag } from './conductorUi';

interface ConductorBusStandsSectionProps {
  trips: ConductorAssignedTrip[];
  selectedTrip: ConductorAssignedTrip | null;
  liveGpsSchemaAvailable: boolean;
  busyStopId: string | null;
  onSelectTrip: (tripId: string) => void;
  onMarkStopEvent: (tripId: string, routeStopId: string, eventType: 'arrived' | 'departed') => void;
}

export function ConductorBusStandsSection({
  trips,
  selectedTrip,
  liveGpsSchemaAvailable,
  busyStopId,
  onSelectTrip,
  onMarkStopEvent,
}: ConductorBusStandsSectionProps) {
  if (!selectedTrip) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <h1 className="text-lg font-bold text-navy-900">Bus Stand Management</h1>
        <p className="mt-1 text-sm text-slate-600">
          Select an assigned trip to record official bus stand arrivals and departures.
        </p>
      </div>
    );
  }

  const isReadOnlyTrip =
    selectedTrip.tripStatus === 'completed' || selectedTrip.tripStatus === 'cancelled';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-navy-900">Bus Stands</h1>
            <TripStatusTag status={selectedTrip.displayStatus} />
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {selectedTrip.routeName} · Bus{' '}
            <span className="font-mono font-semibold text-navy-900">
              {selectedTrip.busRegistrationNumber ?? 'Unassigned'}
            </span>
          </p>
        </div>

        {trips.length > 1 && (
          <div className="w-full sm:w-72">
            <label
              htmlFor="conductor-stands-trip-select"
              className="block text-xs font-semibold text-navy-900"
            >
              Assigned Trip
            </label>
            <select
              id="conductor-stands-trip-select"
              value={selectedTrip.id}
              onChange={(e) => onSelectTrip(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
            >
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.journeyDate} · {t.tripCode} ({t.routeName})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-slate-700">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
        <p>
          Official route stops are configured by Depot Operations and cannot be added or
          removed by conductors. Record each bus stand&apos;s arrival and departure time
          as the bus operates.
        </p>
      </div>

      {!liveGpsSchemaAvailable && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          Bus stand event recording requires the Phase 8 / Conductor SQL migrations in
          Supabase.
        </div>
      )}

      {selectedTrip.stops.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          No route stops configured for this trip in Supabase.
        </div>
      ) : (
        <div className="space-y-3">
          {selectedTrip.stops.map((stop, idx) => {
            const isBusy = busyStopId === stop.routeStopId;
            const isCompleted = stop.stopStatus === 'completed';
            const isCurrent = stop.stopStatus === 'current';

            return (
              <article
                key={stop.routeStopId}
                className={`rounded-xl border p-4 sm:p-5 ${
                  isCurrent
                    ? 'border-navy-800 bg-blue-50/40'
                    : isCompleted
                      ? 'border-emerald-200 bg-white'
                      : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-500 tabular-nums">
                        Stop {idx + 1}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <h2 className="flex items-center gap-1.5 text-base font-bold text-navy-900">
                        <MapPin className="h-4 w-4 text-navy-800" aria-hidden="true" />
                        {stop.standName}
                      </h2>
                      <span
                        className={`border px-2 py-0.5 text-xs font-semibold ${
                          isCompleted
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                            : isCurrent
                              ? 'border-blue-300 bg-blue-50 text-navy-900'
                              : 'border-slate-200 bg-slate-50 text-slate-600'
                        }`}
                      >
                        {isCompleted
                          ? 'Completed'
                          : isCurrent
                            ? 'Current Stand'
                            : 'Upcoming'}
                      </span>
                    </div>

                    <dl className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                      <div>
                        <dt className="text-slate-500">Scheduled Arrival</dt>
                        <dd className="mt-0.5 flex items-center gap-1 font-mono font-semibold text-slate-900 tabular-nums">
                          <Clock className="h-3 w-3 text-slate-400" aria-hidden="true" />
                          {formatConductorTime(stop.scheduledArrivalTime)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Actual Arrival</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-emerald-800 tabular-nums">
                          {formatConductorTime(stop.actualArrivalTime)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Scheduled Departure</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                          {formatConductorTime(stop.scheduledDepartureTime)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Actual Departure</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-navy-900 tabular-nums">
                          {formatConductorTime(stop.actualDepartureTime)}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {/* Large Touch-Friendly Controls */}
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      disabled={
                        isReadOnlyTrip ||
                        !liveGpsSchemaAvailable ||
                        isBusy ||
                        Boolean(stop.actualArrivalTime)
                      }
                      onClick={() =>
                        onMarkStopEvent(selectedTrip.id, stop.routeStopId, 'arrived')
                      }
                      className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-navy-900 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none whitespace-nowrap"
                    >
                      {isBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : stop.actualArrivalTime ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                      ) : null}
                      {stop.actualArrivalTime ? 'Arrival Recorded' : 'Mark Arrival'}
                    </button>

                    <button
                      type="button"
                      disabled={
                        isReadOnlyTrip ||
                        !liveGpsSchemaAvailable ||
                        isBusy ||
                        Boolean(stop.actualDepartureTime)
                      }
                      onClick={() =>
                        onMarkStopEvent(selectedTrip.id, stop.routeStopId, 'departed')
                      }
                      className="inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none whitespace-nowrap"
                    >
                      {isBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : stop.actualDepartureTime ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                      ) : null}
                      {stop.actualDepartureTime ? 'Departure Recorded' : 'Mark Departure'}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
