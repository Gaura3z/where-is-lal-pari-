import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bus,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  MapPin,
  Radio,
  RefreshCw,
  Route,
  WifiOff,
} from 'lucide-react';
import {
  BusLiveLocationRecord,
  BusStandRecord,
  TripStopEventRecord,
} from '../../types/database';
import {
  CorporationRouteView,
  CorporationTripView,
} from '../../types/corporation';
import {
  DelayStatus,
  LiveTripEtaEvaluation,
  OrderedRouteStopInput,
  RouteProgressStopItem,
} from '../../types/liveEta';
import {
  buildStaffLiveEtaSummary,
  evaluateTripLiveEta,
  formatDelayMinutesSummary,
  formatDelayStatusLabel,
} from '../../services/liveEtaEngine';
import {
  fetchStaffLiveTelemetry,
  RealtimeConnectionStatus,
  recordTripStopEvent,
  subscribeToLiveTrackingUpdates,
} from '../../services/liveTrackingService';
import { RouteProgressTimeline } from './RouteProgressTimeline';
import {
  EmptyStateBlock,
  formatDateTime,
  formatTimeOnly,
  ModalShell,
} from '../corporation/corporationUi';

interface StaffLiveEtaPanelProps {
  scopeLabel: string;
  depotId?: string | null;
  trips: CorporationTripView[];
  routes: CorporationRouteView[];
  busStands: BusStandRecord[];
  todayIsoDate: string;
  canConfirmStopEvents?: boolean;
}

function getStaffDelayTextClass(status: DelayStatus): string {
  switch (status) {
    case 'ON_TIME':
      return 'text-navy-900 font-semibold';
    case 'AHEAD_OF_SCHEDULE':
      return 'text-emerald-700 font-semibold';
    case 'DELAYED':
    case 'CANCELLED':
      return 'text-red-700 font-bold';
    case 'LOCATION_UNAVAILABLE':
    case 'SCHEDULE_UNAVAILABLE':
      return 'text-slate-600 font-medium';
  }
}

export function StaffLiveEtaPanel({
  scopeLabel,
  depotId = null,
  trips,
  routes,
  busStands,
  todayIsoDate,
  canConfirmStopEvents = false,
}: StaffLiveEtaPanelProps) {
  const [liveLocationsByTripId, setLiveLocationsByTripId] = useState<
    Record<string, BusLiveLocationRecord>
  >({});
  const [stopEventsByTripId, setStopEventsByTripId] = useState<
    Record<string, TripStopEventRecord[]>
  >({});
  const [isLoadingTelemetry, setIsLoadingTelemetry] = useState<boolean>(true);
  const [schemaPending, setSchemaPending] = useState<boolean>(false);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);
  const [realtimeStatus, setRealtimeStatus] =
    useState<RealtimeConnectionStatus>('connecting');
  const [selectedEvaluationTripId, setSelectedEvaluationTripId] = useState<
    string | null
  >(null);
  const [confirmingStopId, setConfirmingStopId] = useState<string | null>(null);
  const [clockMs, setClockMs] = useState<number>(() => Date.now());
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const loadTelemetry = useCallback(async () => {
    setIsLoadingTelemetry(true);
    setTelemetryError(null);
    try {
      const snapshot = await fetchStaffLiveTelemetry(depotId);
      setLiveLocationsByTripId(snapshot.liveLocationsByTripId);
      setStopEventsByTripId(snapshot.stopEventsByTripId);
      setSchemaPending(snapshot.schemaPending);
      setClockMs(Date.now());
    } catch (err) {
      setTelemetryError(
        err instanceof Error
          ? err.message
          : 'Unable to load live GPS and ETA telemetry.'
      );
    } finally {
      setIsLoadingTelemetry(false);
    }
  }, [depotId]);

  useEffect(() => {
    void loadTelemetry();
  }, [loadTelemetry]);

  // Local freshness timer so stale GPS (>3m) degrades automatically with zero DB traffic
  useEffect(() => {
    const timer = window.setInterval(() => {
      setClockMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const activeTrips = useMemo(() => {
    return trips.filter((trip) => {
      const isOperationalActive = [
        'boarding',
        'departed',
        'in_transit',
        'delayed',
      ].includes(trip.trip_status);
      const hasTodayTelemetry =
        trip.journey_date === todayIsoDate &&
        trip.trip_status === 'scheduled' &&
        (Boolean(liveLocationsByTripId[trip.id]) ||
          (stopEventsByTripId[trip.id]?.length ?? 0) > 0);
      return isOperationalActive || hasTodayTelemetry;
    });
  }, [trips, todayIsoDate, liveLocationsByTripId, stopEventsByTripId]);

  const activeTripIdsKey = useMemo(
    () => activeTrips.map((t) => t.id).sort().join(','),
    [activeTrips]
  );

  const subscriptionTripsKey = depotId ? '' : activeTripIdsKey;

  useEffect(() => {
    if (schemaPending) {
      return;
    }
    const tripIds = subscriptionTripsKey
      ? subscriptionTripsKey.split(',').filter(Boolean)
      : undefined;

    const unsubscribe = subscribeToLiveTrackingUpdates({
      channelName: `staff-live-eta-${depotId ?? 'all'}-${Date.now()}`,
      depotId,
      tripIds: depotId ? undefined : tripIds,
      onConnectionStatusChange: setRealtimeStatus,
      onGpsUpdate: (updatedLoc) => {
        setLiveLocationsByTripId((prev) => ({
          ...prev,
          [updatedLoc.trip_id]: updatedLoc,
        }));
        setClockMs(Date.now());
      },
      onStopEventUpdate: (updatedEvt) => {
        setStopEventsByTripId((prev) => {
          const existing = prev[updatedEvt.trip_id] ?? [];
          const others = existing.filter(
            (e) => e.route_stop_id !== updatedEvt.route_stop_id
          );
          return {
            ...prev,
            [updatedEvt.trip_id]: [...others, updatedEvt],
          };
        });
        setClockMs(Date.now());
      },
    });

    return unsubscribe;
  }, [depotId, subscriptionTripsKey, schemaPending]);

  const routeMap = useMemo(
    () => new Map(routes.map((route) => [route.id, route])),
    [routes]
  );
  const standMap = useMemo(
    () => new Map(busStands.map((stand) => [stand.id, stand])),
    [busStands]
  );

  const summary = useMemo(() => {
    const evaluations: LiveTripEtaEvaluation[] = activeTrips.map((trip) => {
      const route = routeMap.get(trip.route_id);
      const stops: OrderedRouteStopInput[] = (route?.stops ?? []).map((rs) => {
        const stand = standMap.get(rs.bus_stand_id);
        return {
          route_stop_id: rs.id,
          bus_stand_id: rs.bus_stand_id,
          stand_code: rs.standCode,
          stand_name: rs.standName,
          city: rs.standCity,
          stop_sequence: rs.stop_sequence,
          distance_from_origin_km: rs.distance_from_origin_km,
          scheduled_offset_minutes: rs.scheduled_offset_minutes,
          latitude:
            typeof stand?.latitude === 'number' ? stand.latitude : null,
          longitude:
            typeof stand?.longitude === 'number' ? stand.longitude : null,
        };
      });

      return evaluateTripLiveEta(
        {
          tripId: trip.id,
          tripCode: trip.trip_code,
          journeyDate: trip.journey_date,
          tripStatus: trip.trip_status,
          scheduledDeparture: trip.scheduled_departure,
          scheduledArrival: trip.scheduled_arrival,
          actualDeparture: trip.actual_departure,
          actualArrival: trip.actual_arrival,
          busId: trip.bus_id,
          busRegistrationNumber: trip.busRegistrationNumber,
          busTypeName: null,
          depotName: trip.depotName,
          routeId: trip.route_id,
          routeCode: trip.routeCode,
          routeName: trip.routeName,
          routeDistanceKm: route?.distance_km ?? null,
          routeEstimatedDurationMinutes:
            route?.estimated_duration_minutes ?? null,
          stops,
          liveLocation: liveLocationsByTripId[trip.id] ?? null,
          stopEvents: stopEventsByTripId[trip.id] ?? [],
        },
        clockMs
      );
    });

    return buildStaffLiveEtaSummary(evaluations);
  }, [
    activeTrips,
    routeMap,
    standMap,
    liveLocationsByTripId,
    stopEventsByTripId,
    clockMs,
  ]);

  const selectedEvaluation = useMemo(() => {
    if (!selectedEvaluationTripId) {
      return null;
    }
    return (
      summary.evaluations.find((e) => e.tripId === selectedEvaluationTripId) ??
      null
    );
  }, [summary.evaluations, selectedEvaluationTripId]);

  const selectedTripRecord = useMemo(() => {
    if (!selectedEvaluationTripId) {
      return null;
    }
    return activeTrips.find((t) => t.id === selectedEvaluationTripId) ?? null;
  }, [activeTrips, selectedEvaluationTripId]);

  async function handleConfirmStopArrival(stop: RouteProgressStopItem) {
    if (!selectedTripRecord || !canConfirmStopEvents) {
      return;
    }
    setConfirmingStopId(stop.routeStopId);
    setTelemetryError(null);
    try {
      const scheduledMs = stop.scheduledArrivalTime
        ? Date.parse(stop.scheduledArrivalTime)
        : null;
      const delayMinutes =
        scheduledMs !== null && Number.isFinite(scheduledMs)
          ? Math.round((Date.now() - scheduledMs) / 60_000)
          : null;

      const recorded = await recordTripStopEvent({
        tripId: selectedTripRecord.id,
        routeStopId: stop.routeStopId,
        busStandId: stop.busStandId,
        depotId: selectedTripRecord.depot_id,
        eventType: 'arrived',
        confirmedBy: 'depot_staff',
        arrivedAt: new Date().toISOString(),
        delayMinutes,
      });

      setStopEventsByTripId((prev) => {
        const existing = prev[recorded.trip_id] ?? [];
        const others = existing.filter(
          (e) => e.route_stop_id !== recorded.route_stop_id
        );
        return {
          ...prev,
          [recorded.trip_id]: [...others, recorded],
        };
      });
    } catch (err) {
      setTelemetryError(
        err instanceof Error
          ? err.message
          : 'Unable to record stop arrival confirmation.'
      );
    } finally {
      setConfirmingStopId(null);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-red-700">
            Live ETA, Delay Detection &amp; Route Progress
          </p>
          <h3 className="mt-0.5 text-base font-bold text-navy-900">
            {scopeLabel} — Live Arrival &amp; Punctuality Monitor
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Automatic ETA and delay classification from verified driver mobile GPS and
            confirmed bus stand arrivals. Stale or missing GPS is never displayed as live.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <Radio
              className={`h-3.5 w-3.5 ${
                realtimeStatus === 'connected'
                  ? 'text-emerald-700'
                  : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            {realtimeStatus === 'connected'
              ? 'Realtime active'
              : realtimeStatus === 'offline'
                ? 'Offline'
                : 'Standby'}
          </span>
          <button
            type="button"
            disabled={isLoadingTelemetry}
            onClick={() => void loadTelemetry()}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-navy-900 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoadingTelemetry ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Sync Live ETA
          </button>
        </div>
      </div>

      {!isOnline && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Internet connection lost. Live ETA and Realtime GPS updates will resume
            automatically once connectivity is restored.
          </span>
        </div>
      )}

      {schemaPending && (
        <div className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-navy-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" aria-hidden="true" />
          <span>
            Phase 8 database tables (<code className="font-mono">bus_live_locations</code>{' '}
            and <code className="font-mono">trip_stop_events</code>) are not applied yet in
            Supabase. Apply migration{' '}
            <code className="font-mono">
              20261206000100_phase8_live_gps_eta_and_route_progress.sql
            </code>{' '}
            to stream live driver GPS into this monitor.
          </span>
        </div>
      )}

      {telemetryError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          {telemetryError}
        </div>
      )}

      {/* Required Staff Live ETA Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
          <p className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Total Active Buses</span>
            <Bus className="h-4 w-4 text-navy-800" aria-hidden="true" />
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-navy-900 tabular-nums">
            {summary.totalActiveBuses}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
          <p className="flex items-center justify-between text-xs font-semibold text-emerald-800">
            <span>On-Time Buses</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-emerald-800 tabular-nums">
            {summary.onTimeBuses}
          </p>
          {summary.aheadOfScheduleBuses > 0 && (
            <p className="mt-0.5 text-[11px] text-emerald-700 tabular-nums">
              {summary.aheadOfScheduleBuses} ahead of schedule
            </p>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
          <p className="flex items-center justify-between text-xs font-semibold text-red-700">
            <span>Delayed Buses</span>
            <AlertTriangle className="h-4 w-4 text-red-700" aria-hidden="true" />
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-red-700 tabular-nums">
            {summary.delayedBuses}
          </p>
          {summary.routeDeviatedBuses > 0 && (
            <p className="mt-0.5 text-[11px] text-red-700 tabular-nums">
              {summary.routeDeviatedBuses} off route corridor
            </p>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
          <p className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Buses Without GPS</span>
            <WifiOff className="h-4 w-4 text-slate-500" aria-hidden="true" />
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-800 tabular-nums">
            {summary.busesWithoutGps}
          </p>
        </div>
      </div>

      {/* Upcoming Bus Arrivals & Route Progress Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <p className="flex items-center gap-2 text-xs font-semibold text-navy-900">
            <Clock className="h-4 w-4 text-navy-800" aria-hidden="true" />
            Upcoming Bus Arrivals &amp; Live Delay Status (
            {summary.evaluations.length})
          </p>
          {isLoadingTelemetry && (
            <Loader2
              className="h-3.5 w-3.5 animate-spin text-navy-700"
              aria-hidden="true"
            />
          )}
        </div>

        {summary.evaluations.length === 0 ? (
          <div className="p-5">
            <EmptyStateBlock
              title="No active buses with scheduled trips right now"
              description="Active trips (boarding, departed, in transit, or delayed) will appear here with automatic live ETA, delay detection, and vertical route progress."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-white text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Bus &amp; Trip</th>
                  <th className="px-4 py-2.5">Route &amp; Current Location</th>
                  <th className="px-4 py-2.5">Next Upcoming Stand</th>
                  <th className="px-4 py-2.5">Scheduled / Expected ETA</th>
                  <th className="px-4 py-2.5">Delay Detection</th>
                  <th className="px-4 py-2.5">Last GPS Update</th>
                  <th className="px-4 py-2.5 text-right">Route Progress</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {summary.evaluations.map((item) => {
                  const nextStop = item.nextUpcomingArrival;
                  return (
                    <tr key={item.tripId} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 align-top">
                        <p className="font-mono font-bold text-navy-900">
                          {item.busRegistrationNumber}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {item.tripCode}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-navy-900">
                          {item.routeName}
                        </p>
                        <p className="mt-0.5 text-slate-600">
                          {item.currentLocationLabel}
                        </p>
                        {item.gpsValidation.isRouteDeviated && (
                          <p className="mt-0.5 font-semibold text-red-700">
                            Route deviation: {item.gpsValidation.deviationDistanceKm} km
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        {nextStop ? (
                          <div>
                            <p className="flex items-center gap-1 font-semibold text-navy-900">
                              <MapPin
                                className="h-3.5 w-3.5 text-navy-700"
                                aria-hidden="true"
                              />
                              {nextStop.standName}
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              Stop #{nextStop.stopSequence}
                              {typeof nextStop.remainingDistanceKm === 'number'
                                ? ` · ${nextStop.remainingDistanceKm} km away`
                                : ''}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-500">Final stop reached</span>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top font-mono tabular-nums">
                        <p className="text-slate-600">
                          Sched:{' '}
                          <strong className="text-slate-900">
                            {formatTimeOnly(
                              nextStop?.scheduledArrivalTime ??
                                item.scheduledBoardingArrivalTime
                            )}
                          </strong>
                        </p>
                        <p className="mt-0.5 text-navy-900">
                          ETA:{' '}
                          <strong>
                            {nextStop?.expectedArrivalTime
                              ? formatTimeOnly(nextStop.expectedArrivalTime)
                              : 'Unavailable'}
                          </strong>
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className={getStaffDelayTextClass(item.delayStatus)}>
                          {formatDelayStatusLabel(item.delayStatus)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600 tabular-nums">
                          {formatDelayMinutesSummary(
                            item.estimatedDelayMinutes,
                            item.delayStatus
                          )}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-[11px] text-slate-600 whitespace-nowrap tabular-nums">
                        {item.lastGpsUpdateTime
                          ? formatDateTime(item.lastGpsUpdateTime)
                          : 'No GPS signal'}
                      </td>
                      <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedEvaluationTripId(item.tripId)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-navy-900 hover:bg-blue-50"
                        >
                          <Route className="h-3.5 w-3.5" aria-hidden="true" />
                          Timeline ({item.completionPercentage}%)
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Live Route Progress Timeline Modal */}
      {selectedEvaluation && (
        <ModalShell
          title={`Live Route Progress — ${selectedEvaluation.busRegistrationNumber}`}
          subtitle={`${selectedEvaluation.tripCode} · ${selectedEvaluation.routeName}`}
          onClose={() => setSelectedEvaluationTripId(null)}
          maxWidthClass="max-w-2xl"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-3">
              <div>
                <p className="text-[11px] font-semibold uppercase text-slate-500">
                  Delay Status
                </p>
                <p
                  className={`mt-1 ${getStaffDelayTextClass(
                    selectedEvaluation.delayStatus
                  )}`}
                >
                  {formatDelayStatusLabel(selectedEvaluation.delayStatus)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase text-slate-500">
                  Current Location
                </p>
                <p className="mt-1 font-medium text-navy-900">
                  {selectedEvaluation.currentLocationLabel}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase text-slate-500">
                  Last GPS Ping
                </p>
                <p className="mt-1 font-mono text-slate-700 tabular-nums">
                  {selectedEvaluation.lastGpsUpdateTime
                    ? formatDateTime(selectedEvaluation.lastGpsUpdateTime)
                    : 'Unavailable'}
                </p>
              </div>
            </div>

            {selectedEvaluation.warnings.length > 0 && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                {selectedEvaluation.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </div>
            )}

            <RouteProgressTimeline
              stops={selectedEvaluation.routeProgress}
              onConfirmStopArrival={
                canConfirmStopEvents && !schemaPending
                  ? (stop) => void handleConfirmStopArrival(stop)
                  : undefined
              }
              confirmingStopId={confirmingStopId}
            />
          </div>
        </ModalShell>
      )}
    </section>
  );
}
