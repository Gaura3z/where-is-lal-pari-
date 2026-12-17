import { useState } from 'react';
import {
  AlertTriangle,
  Bus,
  CheckCircle2,
  Clock,
  Flag,
  Loader2,
  MapPin,
  Phone,
  Play,
  Radio,
  Users,
} from 'lucide-react';
import {
  ConductorAssignedTrip,
  ConductorNavSection,
} from '../../types/conductor';
import {
  formatConductorDateLabel,
  formatConductorDateTime,
  formatConductorTime,
  TripStatusTag,
} from './conductorUi';

interface ConductorTripDetailsSectionProps {
  trips: ConductorAssignedTrip[];
  selectedTrip: ConductorAssignedTrip | null;
  todayDateIst: string;
  bookingIntegrationAvailable: boolean;
  liveGpsSchemaAvailable: boolean;
  isTripActionBusy: boolean;
  busyStopId: string | null;
  onSelectTrip: (tripId: string) => void;
  onStartTrip: (tripId: string) => void;
  onCompleteTrip: (tripId: string) => void;
  onMarkStopEvent: (tripId: string, routeStopId: string, eventType: 'arrived' | 'departed') => void;
  onNavigate: (section: ConductorNavSection) => void;
}

export function ConductorTripDetailsSection({
  trips,
  selectedTrip,
  todayDateIst,
  bookingIntegrationAvailable,
  liveGpsSchemaAvailable,
  isTripActionBusy,
  busyStopId,
  onSelectTrip,
  onStartTrip,
  onCompleteTrip,
  onMarkStopEvent,
  onNavigate,
}: ConductorTripDetailsSectionProps) {
  const [confirmCompleteOpen, setConfirmCompleteOpen] = useState(false);

  if (!selectedTrip) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <h1 className="text-lg font-bold text-navy-900">No Trip Selected</h1>
        <p className="mt-1 text-sm text-slate-600">
          Select an assigned trip from &ldquo;My Trips&rdquo; to view complete route
          details, timeline, and trip controls.
        </p>
      </div>
    );
  }

  const isLockedHistorical =
    selectedTrip.tripStatus === 'completed' || selectedTrip.tripStatus === 'cancelled';

  const isFutureDate = selectedTrip.journeyDate > todayDateIst;
  const isStarted =
    Boolean(selectedTrip.actualDeparture) ||
    ['departed', 'in_transit', 'delayed'].includes(selectedTrip.tripStatus);

  const canStart =
    !isLockedHistorical && !isStarted && !isFutureDate && Boolean(selectedTrip.busId);
  const canComplete = !isLockedHistorical && isStarted;

  return (
    <div className="space-y-6">
      {/* Header + Trip Switcher */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-navy-900">Trip Details</h1>
            <TripStatusTag status={selectedTrip.displayStatus} />
          </div>
          <p className="mt-1 font-mono text-xs text-slate-600 tabular-nums">
            Trip Code: {selectedTrip.tripCode} · Trip ID: {selectedTrip.id.slice(0, 8).toUpperCase()} ·{' '}
            {formatConductorDateLabel(selectedTrip.journeyDate)}
          </p>
        </div>

        {trips.length > 1 && (
          <div className="w-full sm:w-72">
            <label
              htmlFor="conductor-trip-details-select"
              className="block text-xs font-semibold text-navy-900"
            >
              Switch Assigned Trip
            </label>
            <select
              id="conductor-trip-details-select"
              value={selectedTrip.id}
              onChange={(e) => {
                setConfirmCompleteOpen(false);
                onSelectTrip(e.target.value);
              }}
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800"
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

      {/* Trip Metadata Grid */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-xs font-medium text-slate-500">Route</p>
            <p className="mt-1 text-base font-bold text-navy-900">
              {selectedTrip.routeName}
            </p>
            <p className="mt-0.5 text-xs text-slate-600">
              {selectedTrip.startingStandName} → {selectedTrip.destinationStandName}
            </p>
            {selectedTrip.routeDistanceKm !== null && (
              <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                {selectedTrip.routeDistanceKm} km
                {selectedTrip.routeEstimatedDurationMinutes
                  ? ` · ${selectedTrip.routeEstimatedDurationMinutes} min`
                  : ''}
              </p>
            )}
          </div>

          <div>
            <p className="text-xs font-medium text-slate-500">Bus Details</p>
            <p className="mt-1 flex items-center gap-1.5 font-mono text-base font-bold text-navy-900 tabular-nums">
              <Bus className="h-4 w-4 text-navy-800" aria-hidden="true" />
              {selectedTrip.busRegistrationNumber ?? 'Unassigned'}
            </p>
            <p className="mt-0.5 text-xs text-slate-600">
              {selectedTrip.busTypeName ?? 'Standard MSRTC Service'}
              {selectedTrip.busCapacity ? ` · ${selectedTrip.busCapacity} seats` : ''}
            </p>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-500">Driver Details</p>
            <p className="mt-1 text-sm font-bold text-navy-900">
              {selectedTrip.driverName ?? 'Driver not assigned'}
            </p>
            {selectedTrip.driverEmployeeCode && (
              <p className="font-mono text-xs text-slate-600">
                Staff ID: {selectedTrip.driverEmployeeCode}
              </p>
            )}
            {selectedTrip.driverPhone && (
              <a
                href={`tel:${selectedTrip.driverPhone.replace(/[^\d+]/g, '')}`}
                className="mt-1 inline-flex items-center gap-1 font-mono text-xs font-semibold text-navy-800 tabular-nums hover:underline"
              >
                <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                {selectedTrip.driverPhone}
              </a>
            )}
          </div>

          <div>
            <p className="text-xs font-medium text-slate-500">Timings &amp; Boarding</p>
            <p className="mt-1 font-mono text-xs text-slate-800 tabular-nums">
              Scheduled: {formatConductorTime(selectedTrip.scheduledDeparture)} →{' '}
              {formatConductorTime(selectedTrip.scheduledArrival)}
            </p>
            <p className="mt-0.5 font-mono text-xs text-emerald-800 tabular-nums">
              Actual Start: {formatConductorDateTime(selectedTrip.actualDeparture)}
            </p>
            {selectedTrip.actualArrival && (
              <p className="mt-0.5 font-mono text-xs text-slate-700 tabular-nums">
                Completed: {formatConductorDateTime(selectedTrip.actualArrival)}
              </p>
            )}
            {bookingIntegrationAvailable && (
              <p className="mt-1 text-xs font-semibold text-navy-900 tabular-nums">
                Boarded: {selectedTrip.boardedPassengerCount} /{' '}
                {selectedTrip.confirmedPassengerCount} passengers
              </p>
            )}
          </div>
        </div>

        {/* Start & End Trip Management Controls */}
        <div className="mt-6 border-t border-slate-200 pt-5">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!canStart || isTripActionBusy}
              onClick={() => onStartTrip(selectedTrip.id)}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
            >
              {isTripActionBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
              Start Trip
            </button>

            {!confirmCompleteOpen ? (
              <button
                type="button"
                disabled={!canComplete || isTripActionBusy}
                onClick={() => setConfirmCompleteOpen(true)}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-navy-900 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
              >
                <Flag className="h-4 w-4" aria-hidden="true" />
                Complete Trip
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2">
                <span className="text-xs font-semibold text-amber-950">
                  Confirm trip completion? This locks the trip and stops live GPS.
                </span>
                <button
                  type="button"
                  disabled={isTripActionBusy}
                  onClick={() => {
                    setConfirmCompleteOpen(false);
                    onCompleteTrip(selectedTrip.id);
                  }}
                  className="min-h-10 rounded-md bg-navy-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-navy-800"
                >
                  Confirm Complete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmCompleteOpen(false)}
                  className="min-h-10 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => onNavigate(ConductorNavSection.LiveLocation)}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
            >
              <Radio className="h-4 w-4" aria-hidden="true" />
              Live GPS Sharing
            </button>

            <button
              type="button"
              onClick={() => onNavigate(ConductorNavSection.PassengerBoarding)}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
            >
              <Users className="h-4 w-4" aria-hidden="true" />
              Verify Boarding
            </button>
          </div>

          {isFutureDate && !isLockedHistorical && (
            <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-amber-800">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              This trip is scheduled for {selectedTrip.journeyDate} and cannot be started
              before its operating date.
            </p>
          )}
          {isLockedHistorical && (
            <p className="mt-3 text-xs text-slate-600">
              This trip is {selectedTrip.tripStatus}. Historical trip records are
              read-only for conductors and require authorized Depot Officer correction.
            </p>
          )}
        </div>
      </section>

      {/* Complete Route Vertical Timeline */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-lg font-bold text-navy-900">
              Route Timeline &amp; Bus Stands
            </h2>
            <p className="text-xs text-slate-600">
              {selectedTrip.stops.length} official bus stands in sequence
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span className="font-semibold text-emerald-800">Completed</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-navy-900">Current</span>
            <span aria-hidden="true">·</span>
            <span>Upcoming</span>
          </div>
        </div>

        {selectedTrip.stops.length === 0 ? (
          <p className="py-6 text-sm text-slate-600">
            No intermediate bus stands are configured for this route yet.
          </p>
        ) : (
          <ol className="mt-5 space-y-4">
            {selectedTrip.stops.map((stop, idx) => {
              const isCompleted = stop.stopStatus === 'completed';
              const isCurrent = stop.stopStatus === 'current';
              const isBusy = busyStopId === stop.routeStopId;

              return (
                <li
                  key={stop.routeStopId}
                  className={`rounded-lg border p-4 ${
                    isCurrent
                      ? 'border-navy-800 bg-blue-50/50'
                      : isCompleted
                        ? 'border-emerald-200 bg-emerald-50/30'
                        : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-3">
                      <div
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md font-mono text-xs font-bold tabular-nums ${
                          isCompleted
                            ? 'bg-emerald-700 text-white'
                            : isCurrent
                              ? 'bg-navy-900 text-white'
                              : 'border border-slate-300 bg-slate-50 text-slate-700'
                        }`}
                      >
                        {isCompleted ? (
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          idx + 1
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-bold text-navy-900">
                            {stop.standName}
                          </h3>
                          <span className="text-xs font-semibold text-slate-500">
                            {isCompleted
                              ? 'Completed'
                              : isCurrent
                                ? 'Current Stand'
                                : 'Upcoming'}
                          </span>
                        </div>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-slate-600 tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3 text-slate-400" aria-hidden="true" />
                            {stop.city || stop.standCode}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3 text-slate-400" aria-hidden="true" />
                            Sched: {formatConductorTime(stop.scheduledArrivalTime)}
                          </span>
                          {stop.actualArrivalTime && (
                            <span className="font-semibold text-emerald-800">
                              Arrived: {formatConductorTime(stop.actualArrivalTime)}
                            </span>
                          )}
                          {stop.actualDepartureTime && (
                            <span className="font-semibold text-navy-900">
                              Departed: {formatConductorTime(stop.actualDepartureTime)}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    {!isLockedHistorical && liveGpsSchemaAvailable && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy || Boolean(stop.actualArrivalTime)}
                          onClick={() =>
                            onMarkStopEvent(selectedTrip.id, stop.routeStopId, 'arrived')
                          }
                          className="min-h-10 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                        >
                          {stop.actualArrivalTime ? 'Arrived' : 'Mark Arrival'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || Boolean(stop.actualDepartureTime)}
                          onClick={() =>
                            onMarkStopEvent(selectedTrip.id, stop.routeStopId, 'departed')
                          }
                          className="min-h-10 rounded-lg bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                        >
                          {stop.actualDepartureTime ? 'Departed' : 'Mark Departure'}
                        </button>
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
