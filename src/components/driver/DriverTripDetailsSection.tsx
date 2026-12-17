import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bus,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Flag,
  Loader2,
  Lock,
  MapPin,
  Navigation,
  Phone,
  Play,
  Radio,
  ShieldAlert,
} from 'lucide-react';
import {
  DriverAssignedTrip,
  DriverGpsDisplayState,
  DriverNavSection,
} from '../../types/driver';
import {
  evaluateTripLiveEta,
  formatDelayMinutesSummary,
} from '../../services/liveEtaEngine';
import {
  DriverGpsStatusTag,
  DriverTripStatusTag,
  formatDriverDateLabel,
  formatDriverDateTime,
  formatDriverTime,
} from './driverUi';

interface DriverTripDetailsSectionProps {
  trips: DriverAssignedTrip[];
  selectedTrip: DriverAssignedTrip | null;
  todayDateIst: string;
  gpsDisplayState: DriverGpsDisplayState;
  gpsPermissionState: 'granted' | 'prompt' | 'denied' | 'unsupported';
  isTripActionBusy: boolean;
  onSelectTrip: (tripId: string) => void;
  onStartTrip: (tripId: string) => void;
  onCompleteTrip: (tripId: string) => void;
  onCheckGpsPermission: () => void;
  onNavigate: (section: DriverNavSection) => void;
}

export function DriverTripDetailsSection({
  trips,
  selectedTrip,
  todayDateIst,
  gpsDisplayState,
  gpsPermissionState,
  isTripActionBusy,
  onSelectTrip,
  onStartTrip,
  onCompleteTrip,
  onCheckGpsPermission,
  onNavigate,
}: DriverTripDetailsSectionProps) {
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);

  const etaEvaluation = useMemo(() => {
    if (!selectedTrip) return null;
    return evaluateTripLiveEta({
      tripId: selectedTrip.id,
      tripCode: selectedTrip.tripCode,
      journeyDate: selectedTrip.journeyDate,
      tripStatus: selectedTrip.tripStatus,
      scheduledDeparture: selectedTrip.scheduledDeparture,
      scheduledArrival: selectedTrip.scheduledArrival,
      actualDeparture: selectedTrip.actualDeparture,
      actualArrival: selectedTrip.actualArrival,
      busId: selectedTrip.busId,
      busRegistrationNumber: selectedTrip.busRegistrationNumber,
      busTypeName: selectedTrip.busTypeName,
      depotName: selectedTrip.depotName,
      routeId: selectedTrip.routeId,
      routeCode: selectedTrip.routeCode,
      routeName: selectedTrip.routeName,
      routeDistanceKm: selectedTrip.routeDistanceKm,
      routeEstimatedDurationMinutes: selectedTrip.routeEstimatedDurationMinutes,
      stops: selectedTrip.stops.map((s) => ({
        route_stop_id: s.routeStopId,
        bus_stand_id: s.busStandId,
        stand_code: s.standCode,
        stand_name: s.standName,
        city: s.city,
        stop_sequence: s.stopSequence,
        distance_from_origin_km: s.distanceFromOriginKm,
        scheduled_offset_minutes: s.scheduledOffsetMinutes,
        latitude: s.latitude,
        longitude: s.longitude,
      })),
      liveLocation: selectedTrip.liveLocation,
      stopEvents: selectedTrip.stopEvents,
    });
  }, [selectedTrip]);

  if (!selectedTrip) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <Bus className="mx-auto h-9 w-9 text-slate-400" />
        <h1 className="mt-3 text-lg font-bold text-navy-900">No Trip Selected</h1>
        <p className="mt-1 text-sm text-slate-600">
          Select an assigned trip from &ldquo;My Assigned Trips&rdquo; to inspect route stops,
          readiness checks, and trip actions.
        </p>
      </div>
    );
  }

  const isInProgress = ['departed', 'in_transit', 'delayed'].includes(selectedTrip.tripStatus);
  const isCompleted = selectedTrip.tripStatus === 'completed';
  const isCancelled = selectedTrip.tripStatus === 'cancelled';
  const hasSafetyBlocker =
    selectedTrip.latestInspection?.overallStatus === 'problem_reported';

  const canStart =
    !isInProgress &&
    !isCompleted &&
    !isCancelled &&
    !selectedTrip.actualDeparture &&
    selectedTrip.journeyDate <= todayDateIst &&
    Boolean(selectedTrip.busId) &&
    !hasSafetyBlocker;

  const canComplete = isInProgress && !isCompleted && !isCancelled;

  const completedStops = selectedTrip.stops.filter((s) => s.stopStatus === 'completed').length;
  const totalStops = selectedTrip.stops.length;
  const stopProgressPct =
    etaEvaluation && typeof etaEvaluation.completionPercentage === 'number'
      ? Math.round(etaEvaluation.completionPercentage)
      : totalStops > 0
      ? Math.round((completedStops / totalStops) * 100)
      : 0;

  const nextStopName =
    etaEvaluation?.nextUpcomingArrival?.standName ??
    selectedTrip.stops.find((s) => s.stopStatus === 'current')?.standName ??
    selectedTrip.stops.find((s) => s.stopStatus === 'upcoming')?.standName ??
    selectedTrip.destinationStandName;

  return (
    <div className="space-y-6">
      {/* Header & Trip Switcher */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-navy-900">{selectedTrip.routeName}</h1>
            <DriverTripStatusTag status={selectedTrip.displayStatus} />
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Trip ID{' '}
            <span className="font-mono font-semibold text-navy-900">
              {selectedTrip.tripCode}
            </span>{' '}
            · {formatDriverDateLabel(selectedTrip.journeyDate)} · {selectedTrip.depotName}
          </p>
        </div>

        {trips.length > 1 && (
          <div className="w-full sm:w-72">
            <label
              htmlFor="driver-details-trip-select"
              className="block text-xs font-semibold text-navy-900"
            >
              Switch Assigned Trip
            </label>
            <select
              id="driver-details-trip-select"
              value={selectedTrip.id}
              onChange={(e) => {
                setConfirmEndOpen(false);
                onSelectTrip(e.target.value);
              }}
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

      {/* Trip Metadata Overview */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-xs text-slate-500">Bus Registration</p>
            <p className="mt-0.5 font-mono text-base font-bold text-navy-900">
              {selectedTrip.busRegistrationNumber ?? 'Pending Allocation'}
            </p>
            <p className="text-xs text-slate-600">
              {selectedTrip.busTypeName ?? 'Standard MSRTC'}
              {selectedTrip.busCapacity ? ` · ${selectedTrip.busCapacity} seats` : ''}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Starting &amp; Destination</p>
            <p className="mt-0.5 text-sm font-bold text-navy-900">
              {selectedTrip.startingStandName} → {selectedTrip.destinationStandName}
            </p>
            <p className="text-xs text-slate-600">
              Route <span className="font-mono">{selectedTrip.routeCode}</span>
              {selectedTrip.routeDistanceKm !== null
                ? ` · ${selectedTrip.routeDistanceKm} km`
                : ''}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Scheduled Timing</p>
            <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-navy-900">
              {formatDriverTime(selectedTrip.scheduledDeparture)} –{' '}
              {formatDriverTime(selectedTrip.scheduledArrival)}
            </p>
            <p className="text-xs text-slate-600">
              Actual Dep:{' '}
              <span className="font-mono">{formatDriverTime(selectedTrip.actualDeparture)}</span>
              {selectedTrip.actualArrival && (
                <>
                  {' · '}Arr:{' '}
                  <span className="font-mono">{formatDriverTime(selectedTrip.actualArrival)}</span>
                </>
              )}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Assigned Conductor</p>
            <p className="mt-0.5 text-sm font-bold text-navy-900">
              {selectedTrip.conductorName ?? 'Not Assigned Yet'}
            </p>
            {selectedTrip.conductorPhone ? (
              <a
                href={`tel:${selectedTrip.conductorPhone}`}
                className="mt-0.5 inline-flex items-center gap-1 font-mono text-xs font-semibold text-navy-800 hover:underline"
              >
                <Phone className="h-3 w-3" />
                {selectedTrip.conductorPhone}
              </a>
            ) : (
              <p className="text-xs text-slate-500">
                {selectedTrip.conductorEmployeeCode ?? 'Assigned by Depot'}
              </p>
            )}
          </div>
        </div>

        {selectedTrip.notes && (
          <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50/60 px-4 py-3 text-sm text-navy-900">
            <p className="text-xs font-bold uppercase tracking-wide text-navy-800">
              Trip Instructions
            </p>
            <p className="mt-0.5 text-sm text-slate-800">{selectedTrip.notes}</p>
          </div>
        )}

        <div className="mt-4 flex items-center gap-2 text-xs text-slate-500">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span>
            Assigned bus, route, and schedule are controlled by {selectedTrip.depotName} Operations
            and cannot be altered directly by the driver.
          </span>
        </div>
      </section>

      {/* Before Starting Readiness Checklist & Start Trip Action */}
      {!isInProgress && !isCompleted && !isCancelled && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-bold text-navy-900">Before-Starting Trip Readiness</h2>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-200 p-3.5">
              <p className="text-xs text-slate-500">1. Assigned Bus</p>
              <p className="mt-1 font-mono text-sm font-bold text-navy-900">
                {selectedTrip.busRegistrationNumber ?? 'Missing Bus'}
              </p>
              <p className="mt-0.5 text-xs text-emerald-800">
                {selectedTrip.busId ? 'Verified by Depot' : 'Awaiting Depot Allocation'}
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 p-3.5">
              <p className="text-xs text-slate-500">2. Official Route</p>
              <p className="mt-1 truncate text-sm font-bold text-navy-900">
                {selectedTrip.routeCode} ({selectedTrip.stops.length} stops)
              </p>
              <p className="mt-0.5 text-xs text-emerald-800">Verified Schedule</p>
            </div>

            <div className="rounded-lg border border-slate-200 p-3.5">
              <p className="text-xs text-slate-500">3. GPS Permission</p>
              <p className="mt-1 text-sm font-bold text-navy-900 capitalize">
                {gpsPermissionState === 'granted'
                  ? 'Allowed'
                  : gpsPermissionState === 'denied'
                  ? 'Permission Denied'
                  : gpsPermissionState === 'unsupported'
                  ? 'Unsupported'
                  : 'Prompt Required'}
              </p>
              <button
                type="button"
                onClick={onCheckGpsPermission}
                className="mt-0.5 text-xs font-semibold text-navy-800 hover:underline"
              >
                Check GPS Permission →
              </button>
            </div>

            <div className="rounded-lg border border-slate-200 p-3.5">
              <p className="text-xs text-slate-500">4. Vehicle Readiness</p>
              <p
                className={`mt-1 text-sm font-bold ${
                  selectedTrip.latestInspection?.overallStatus === 'ready'
                    ? 'text-emerald-800'
                    : hasSafetyBlocker
                    ? 'text-red-700'
                    : 'text-amber-800'
                }`}
              >
                {selectedTrip.latestInspection?.overallStatus === 'ready'
                  ? 'Inspection Passed'
                  : hasSafetyBlocker
                  ? 'Safety Issue Flagged'
                  : 'Pending Check'}
              </p>
              <button
                type="button"
                onClick={() => onNavigate(DriverNavSection.VehicleInspection)}
                className="mt-0.5 text-xs font-semibold text-navy-800 hover:underline"
              >
                Open Vehicle Check →
              </button>
            </div>
          </div>

          {hasSafetyBlocker && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-300 bg-red-50 p-3.5 text-xs text-red-900"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
              <p>
                <strong>Departure Blocked:</strong> A vehicle safety problem was recorded in the
                latest pre-trip inspection. Complete a cleared inspection after workshop repair or
                contact Depot Operations for a replacement vehicle.
              </p>
            </div>
          )}

          {selectedTrip.journeyDate > todayDateIst && (
            <p className="text-xs font-medium text-amber-900">
              Scheduled for {formatDriverDateLabel(selectedTrip.journeyDate)}. Trip start unlocks
              on the operating date.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              disabled={!canStart || isTripActionBusy}
              onClick={() => onStartTrip(selectedTrip.id)}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-navy-900 px-6 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isTripActionBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              Start Trip &amp; Start Live GPS
            </button>
            <button
              type="button"
              onClick={() => onNavigate(DriverNavSection.VehicleInspection)}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-navy-900 hover:bg-slate-50"
            >
              <ClipboardCheck className="h-4 w-4" />
              Vehicle Inspection
            </button>
          </div>
        </section>
      )}

      {/* During Journey Live Status & End Trip Control */}
      {isInProgress && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-navy-900">Live Journey Monitor</h2>
              <p className="text-xs text-slate-600">
                Started at{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {formatDriverDateTime(selectedTrip.actualDeparture)}
                </span>
              </p>
            </div>
            <DriverGpsStatusTag state={gpsDisplayState} />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 p-4">
              <p className="text-xs text-slate-500">Next Bus Stand</p>
              <p className="mt-1 text-base font-bold text-navy-900">{nextStopName}</p>
              {etaEvaluation?.nextUpcomingArrival?.remainingDistanceKm !== null &&
                etaEvaluation?.nextUpcomingArrival?.remainingDistanceKm !== undefined && (
                  <p className="mt-0.5 font-mono text-xs text-slate-600">
                    {etaEvaluation.nextUpcomingArrival.remainingDistanceKm.toFixed(1)} km remaining
                  </p>
                )}
            </div>

            <div className="rounded-lg border border-slate-200 p-4">
              <p className="text-xs text-slate-500">Route Progress</p>
              <p className="mt-1 font-mono text-base font-bold tabular-nums text-navy-900">
                {stopProgressPct}%
              </p>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full bg-navy-900 transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, stopProgressPct))}%` }}
                />
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-4">
              <p className="text-xs text-slate-500">Schedule &amp; Delay Status</p>
              {etaEvaluation?.delayStatus === 'DELAYED' ? (
                <>
                  <p className="mt-1 text-base font-bold text-amber-800">Delayed</p>
                  <p className="mt-0.5 text-xs text-amber-900">
                    {formatDelayMinutesSummary(
                      etaEvaluation.estimatedDelayMinutes,
                      etaEvaluation.delayStatus
                    )}
                  </p>
                </>
              ) : etaEvaluation?.delayStatus === 'ON_TIME' ||
                etaEvaluation?.delayStatus === 'AHEAD_OF_SCHEDULE' ? (
                <>
                  <p className="mt-1 text-base font-bold text-emerald-800">On Schedule</p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Computed from verified schedule &amp; live GPS
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-1 text-sm font-semibold text-slate-700">
                    Awaiting Live GPS Fix
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Delay alerts require active GPS coordinates
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => onNavigate(DriverNavSection.LiveGps)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-navy-900 bg-white px-4 py-2 text-xs font-semibold text-navy-900 hover:bg-blue-50"
            >
              <Radio className="h-4 w-4" />
              Manage Live GPS Sharing
            </button>

            {canComplete && !confirmEndOpen && (
              <button
                type="button"
                disabled={isTripActionBusy}
                onClick={() => setConfirmEndOpen(true)}
                className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <Flag className="h-4 w-4" />
                End Trip
              </button>
            )}
          </div>

          {confirmEndOpen && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-3">
              <div className="flex items-start gap-2.5 text-sm text-amber-950">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                <div>
                  <p className="font-bold">Confirm End Trip?</p>
                  <p className="mt-0.5 text-xs text-amber-900">
                    Ending this trip records the final arrival time, marks Trip{' '}
                    <span className="font-mono font-semibold">{selectedTrip.tripCode}</span> as
                    Completed, saves trip history, and automatically stops live GPS sharing.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isTripActionBusy}
                  onClick={() => {
                    setConfirmEndOpen(false);
                    onCompleteTrip(selectedTrip.id);
                  }}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {isTripActionBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                  Confirm End Trip &amp; Stop GPS
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmEndOpen(false)}
                  className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Journey Route Timeline */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 className="text-base font-bold text-navy-900">
          Journey Route Timeline ({selectedTrip.stops.length} Bus Stands)
        </h2>

        {selectedTrip.stops.length === 0 ? (
          <p className="mt-4 text-sm text-slate-600">
            No intermediate bus stands are listed for this route yet.
          </p>
        ) : (
          <ol className="mt-4 space-y-3">
            {selectedTrip.stops.map((stop) => (
              <li
                key={stop.routeStopId}
                className={`flex flex-col gap-2 rounded-lg border p-3.5 sm:flex-row sm:items-center sm:justify-between ${
                  stop.stopStatus === 'current'
                    ? 'border-navy-900 bg-blue-50/40'
                    : 'border-slate-200 bg-white'
                }`}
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
                      {stop.stopStatus === 'current' && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-navy-900">
                          <Navigation className="h-3 w-3" />
                          Current / Next
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600">
                      <MapPin className="mr-1 inline h-3 w-3 text-slate-400" />
                      {stop.city || stop.standCode}
                      {stop.distanceFromOriginKm !== null
                        ? ` · ${stop.distanceFromOriginKm} km`
                        : ''}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 pl-10 text-xs sm:pl-0">
                  <span className="inline-flex items-center gap-1 font-mono text-slate-700">
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    Sched: {formatDriverTime(stop.scheduledArrivalTime)}
                  </span>
                  {stop.actualArrivalTime && (
                    <span className="font-mono font-semibold text-emerald-800">
                      Arr: {formatDriverTime(stop.actualArrivalTime)}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
