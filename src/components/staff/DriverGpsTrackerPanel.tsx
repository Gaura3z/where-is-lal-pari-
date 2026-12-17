import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bus,
  CheckCircle2,
  Loader2,
  MapPin,
  Radio,
  RefreshCw,
  Square,
  WifiOff,
} from 'lucide-react';
import { StaffProfile } from '../../types/auth';
import { RouteProgressStopItem } from '../../types/liveEta';
import {
  DriverAssignedTripItem,
  fetchDriverAssignedTrips,
  publishDriverGpsPing,
  recordTripStopEvent,
} from '../../services/liveTrackingService';
import {
  evaluateTripLiveEta,
  formatDelayMinutesSummary,
  formatDelayStatusLabel,
} from '../../services/liveEtaEngine';
import { RouteProgressTimeline } from '../live/RouteProgressTimeline';
import { formatDateTime, formatTimeOnly } from '../corporation/corporationUi';
import { BusLiveLocationRecord, TripStatus } from '../../types/database';
import { fetchPilotPublicStatus } from '../../services/pilotService';

interface DriverGpsTrackerPanelProps {
  profile: StaffProfile;
}

const MIN_GPS_PUBLISH_INTERVAL_MS = 10_000;

export function DriverGpsTrackerPanel({ profile }: DriverGpsTrackerPanelProps) {
  const [trips, setTrips] = useState<DriverAssignedTripItem[]>([]);
  const [selectedTripId, setSelectedTripId] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [schemaPending, setSchemaPending] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [isBroadcasting, setIsBroadcasting] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [confirmingStopId, setConfirmingStopId] = useState<string | null>(null);
  const [pilotEnvMode, setPilotEnvMode] = useState<'development' | 'testing' | 'pilot_production'>(
    'pilot_production'
  );
  const [allowSimulatedGps, setAllowSimulatedGps] = useState<boolean>(false);
  const [simStepIndex, setSimStepIndex] = useState<number>(-1);
  const [simulatedPreviewLocation, setSimulatedPreviewLocation] =
    useState<BusLiveLocationRecord | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const lastPublishMsRef = useRef<number>(0);

  useEffect(() => {
    let active = true;
    fetchPilotPublicStatus()
      .then((status) => {
        if (!active) return;
        setPilotEnvMode(status.environmentMode);
        // Hard guard: never enable simulated GPS in pilot_production
        setAllowSimulatedGps(
          status.environmentMode !== 'pilot_production' && status.allowSimulatedGps
        );
      })
      .catch(() => {
        if (active) setAllowSimulatedGps(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadAssignedTrips = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const result = await fetchDriverAssignedTrips(profile.id);
      setTrips(result.trips);
      setSchemaPending(result.schemaPending);
      setSelectedTripId((prev) => {
        if (prev && result.trips.some((t) => t.id === prev)) {
          return prev;
        }
        return result.trips[0]?.id ?? '';
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unable to load assigned trips for today.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [profile.id]);

  useEffect(() => {
    void loadAssignedTrips();
  }, [loadAssignedTrips]);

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

  const stopGpsWatch = useCallback(
    async (
      tripToStop: DriverAssignedTripItem | null,
      nextState: 'stopped' | 'permission_denied' | 'offline' = 'stopped'
    ) => {
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setIsBroadcasting(false);

      if (tripToStop && tripToStop.bus_id && !schemaPending && navigator.onLine) {
        try {
          const updated = await publishDriverGpsPing({
            tripId: tripToStop.id,
            busId: tripToStop.bus_id,
            depotId: tripToStop.depot_id,
            latitude: null,
            longitude: null,
            accuracyMeters: null,
            speedKmph: null,
            headingDeg: null,
            gpsRecordedAt: new Date().toISOString(),
            trackingState: nextState,
          });
          setTrips((prev) =>
            prev.map((item) =>
              item.id === tripToStop.id ? { ...item, liveLocation: updated } : item
            )
          );
        } catch {
          // Best-effort state cleanup
        }
      }
    },
    [schemaPending]
  );

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const selectedTrip = useMemo(
    () => trips.find((t) => t.id === selectedTripId) ?? null,
    [trips, selectedTripId]
  );

  const liveEvaluation = useMemo(() => {
    if (!selectedTrip) {
      return null;
    }
    return evaluateTripLiveEta({
      tripId: selectedTrip.id,
      tripCode: selectedTrip.trip_code,
      journeyDate: selectedTrip.journey_date,
      tripStatus: selectedTrip.trip_status as TripStatus,
      scheduledDeparture: selectedTrip.scheduled_departure,
      scheduledArrival: selectedTrip.scheduled_arrival,
      actualDeparture: null,
      actualArrival: null,
      busId: selectedTrip.bus_id,
      busRegistrationNumber: selectedTrip.bus_registration_number,
      busTypeName: null,
      depotName: profile.depotName,
      routeId: selectedTrip.route_id,
      routeCode: selectedTrip.route_code,
      routeName: selectedTrip.route_name,
      routeDistanceKm: null,
      routeEstimatedDurationMinutes: null,
      stops: selectedTrip.stops,
      liveLocation:
        allowSimulatedGps && simulatedPreviewLocation
          ? simulatedPreviewLocation
          : selectedTrip.liveLocation,
      stopEvents: selectedTrip.stopEvents,
    });
  }, [selectedTrip, profile.depotName, allowSimulatedGps, simulatedPreviewLocation]);

  function handleStepSimulatedGps() {
    if (!allowSimulatedGps || pilotEnvMode === 'pilot_production' || !selectedTrip) {
      return;
    }
    const geoStops = selectedTrip.stops.filter(
      (s) => typeof s.latitude === 'number' && typeof s.longitude === 'number'
    );
    const fallbackWaypoints = [
      { lat: 19.9209, lng: 74.7311, label: 'Vaijapur Bus Stand (Test Waypoint 1)' },
      { lat: 19.8511, lng: 75.0044, label: 'Lasur Station (Test Waypoint 2)' },
      { lat: 19.8762, lng: 75.3433, label: 'Chhatrapati Sambhajinagar (Test Waypoint 3)' },
    ];
    const nextIdx =
      geoStops.length > 0
        ? (simStepIndex + 1) % geoStops.length
        : (simStepIndex + 1) % fallbackWaypoints.length;

    const lat =
      geoStops.length > 0
        ? (geoStops[nextIdx].latitude as number)
        : fallbackWaypoints[nextIdx].lat;
    const lng =
      geoStops.length > 0
        ? (geoStops[nextIdx].longitude as number)
        : fallbackWaypoints[nextIdx].lng;
    const label =
      geoStops.length > 0 ? geoStops[nextIdx].stand_name : fallbackWaypoints[nextIdx].label;

    const nowIso = new Date().toISOString();
    setSimStepIndex(nextIdx);
    setSimulatedPreviewLocation({
      trip_id: selectedTrip.id,
      bus_id: selectedTrip.bus_id ?? 'simulated-bus',
      depot_id: selectedTrip.depot_id,
      latitude: lat,
      longitude: lng,
      accuracy_meters: 12,
      speed_kmph: 48,
      heading_deg: 110,
      gps_recorded_at: nowIso,
      server_received_at: nowIso,
      tracking_state: 'active',
      is_active: true,
      updated_at: nowIso,
    });
    setStatusMessage(
      `SIMULATED GPS TEST MODE (local browser preview only — NOT sent to database): positioned near ${label}.`
    );
  }

  function handleClearSimulatedGps() {
    setSimStepIndex(-1);
    setSimulatedPreviewLocation(null);
    setStatusMessage('Exited Simulated GPS Test Mode. Restored live telemetry view.');
  }

  function startGpsBroadcast() {
    if (!selectedTrip) {
      return;
    }
    if (!selectedTrip.bus_id) {
      setGpsError(
        'No bus registration is assigned to this trip yet. Contact your Depot Operations officer.'
      );
      return;
    }
    if (
      selectedTrip.trip_status === 'cancelled' ||
      selectedTrip.trip_status === 'completed'
    ) {
      setGpsError(`Cannot broadcast GPS for a ${selectedTrip.trip_status} trip.`);
      return;
    }
    if (!('geolocation' in navigator)) {
      setGpsError('This device browser does not support mobile GPS geolocation.');
      return;
    }

    setGpsError(null);
    setStatusMessage('Requesting device GPS lock…');
    setIsBroadcasting(true);
    lastPublishMsRef.current = 0;

    const tripSnapshot = selectedTrip;
    watchIdRef.current = navigator.geolocation.watchPosition(
      async (position) => {
        const now = Date.now();
        if (now - lastPublishMsRef.current < MIN_GPS_PUBLISH_INTERVAL_MS) {
          return;
        }
        lastPublishMsRef.current = now;

        if (!navigator.onLine) {
          setGpsError('Internet disconnected. Waiting for connection to resume GPS upload.');
          return;
        }

        const speedKmph =
          typeof position.coords.speed === 'number' && position.coords.speed >= 0
            ? Math.round(position.coords.speed * 3.6 * 10) / 10
            : null;
        const headingDeg =
          typeof position.coords.heading === 'number' &&
          Number.isFinite(position.coords.heading) &&
          position.coords.heading >= 0
            ? Math.round(position.coords.heading)
            : null;

        try {
          const updated = await publishDriverGpsPing({
            tripId: tripSnapshot.id,
            busId: tripSnapshot.bus_id as string,
            depotId: tripSnapshot.depot_id,
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracyMeters: position.coords.accuracy ?? null,
            speedKmph,
            headingDeg,
            gpsRecordedAt: new Date(position.timestamp || Date.now()).toISOString(),
            trackingState: 'active',
          });
          setGpsError(null);
          setStatusMessage(
            `Live GPS sent at ${formatTimeOnly(updated.gps_recorded_at)} (±${Math.round(
              position.coords.accuracy ?? 0
            )}m).`
          );
          setTrips((prev) =>
            prev.map((item) =>
              item.id === tripSnapshot.id ? { ...item, liveLocation: updated } : item
            )
          );
        } catch (err) {
          setGpsError(
            err instanceof Error
              ? err.message
              : 'Failed to publish GPS reading to MSRTC server.'
          );
        }
      },
      (geoErr) => {
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setGpsError(
            'GPS location permission denied on this device. Passengers will see "Live location temporarily unavailable." until permission is enabled.'
          );
          void stopGpsWatch(tripSnapshot, 'permission_denied');
        } else if (geoErr.code === geoErr.POSITION_UNAVAILABLE) {
          setGpsError('Device GPS position is temporarily unavailable.');
        } else {
          setGpsError('GPS lock timed out. Ensure outdoor sky visibility and location services.');
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      }
    );
  }

  async function handleConfirmStopArrival(stop: RouteProgressStopItem) {
    if (!selectedTrip) {
      return;
    }
    setConfirmingStopId(stop.routeStopId);
    setErrorMessage(null);
    try {
      const nowIso = new Date().toISOString();
      const scheduledMs = stop.scheduledArrivalTime
        ? Date.parse(stop.scheduledArrivalTime)
        : null;
      const delayMinutes =
        scheduledMs !== null && Number.isFinite(scheduledMs)
          ? Math.round((Date.now() - scheduledMs) / 60_000)
          : null;

      const recorded = await recordTripStopEvent({
        tripId: selectedTrip.id,
        routeStopId: stop.routeStopId,
        busStandId: stop.busStandId,
        depotId: selectedTrip.depot_id,
        eventType: 'arrived',
        confirmedBy: 'driver',
        arrivedAt: nowIso,
        delayMinutes,
      });

      setTrips((prev) =>
        prev.map((item) => {
          if (item.id !== selectedTrip.id) {
            return item;
          }
          const others = item.stopEvents.filter(
            (e) => e.route_stop_id !== recorded.route_stop_id
          );
          return { ...item, stopEvents: [...others, recorded] };
        })
      );
      setStatusMessage(`Confirmed arrival at ${stop.standName}.`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to confirm stop arrival.'
      );
    } finally {
      setConfirmingStopId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-red-700">
            Driver Live Operations · Mobile GPS & Stop Confirmation
          </p>
          <h1 className="mt-1 text-2xl font-bold text-navy-900">
            Assigned Trip GPS Broadcaster
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Broadcast live bus location from your mobile device and confirm stand arrivals
            so passengers and depot officers receive accurate ETAs.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAssignedTrips()}
          disabled={isLoading}
          className="inline-flex min-h-10 items-center gap-2 self-start rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-navy-900 hover:bg-slate-50 disabled:opacity-60 sm:self-auto"
        >
          <RefreshCw
            className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          Refresh Trips
        </button>
      </div>

      {!isOnline && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <WifiOff className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Internet connection lost</p>
            <p className="mt-0.5 text-xs">
              Live GPS telemetry cannot be uploaded while offline. Passengers will see
              &ldquo;Live location temporarily unavailable.&rdquo; until connectivity resumes.
            </p>
          </div>
        </div>
      )}

      {schemaPending && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-navy-900">
          <p className="font-semibold">Phase 8 Live GPS migration pending</p>
          <p className="mt-1 text-xs text-slate-700">
            Apply migration{' '}
            <code className="font-mono">
              20261206000100_phase8_live_gps_eta_and_route_progress.sql
            </code>{' '}
            in Supabase to activate live GPS telemetry storage and Realtime ETA streaming.
          </p>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          {errorMessage}
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-navy-800" aria-hidden="true" />
          Loading your assigned trips for today…
        </div>
      ) : trips.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8">
          <h2 className="text-base font-semibold text-navy-900">
            No Trips Assigned Today
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            You do not have an active trip scheduled for today under your employee ID (
            <span className="font-mono font-medium text-navy-900">
              {profile.employeeCode}
            </span>
            ). Once Depot Operations assigns a trip and bus to you, it will appear here
            automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Trip selector */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <label
              htmlFor="driver-assigned-trip"
              className="block text-sm font-semibold text-navy-900"
            >
              Select Assigned Trip
            </label>
            <select
              id="driver-assigned-trip"
              value={selectedTripId}
              disabled={isBroadcasting}
              onChange={(e) => setSelectedTripId(e.target.value)}
              className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-navy-800 disabled:bg-slate-100"
            >
              {trips.map((trip) => (
                <option key={trip.id} value={trip.id}>
                  {trip.trip_code} — {trip.route_name} (
                  {trip.bus_registration_number ?? 'Bus unassigned'} ·{' '}
                  {formatTimeOnly(trip.scheduled_departure)})
                </option>
              ))}
            </select>

            {selectedTrip && liveEvaluation && (
              <div className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-200 pt-5 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <p className="text-xs font-medium text-slate-500">Assigned Bus</p>
                  <p className="mt-1 flex items-center gap-1.5 text-sm font-bold text-navy-900 tabular-nums">
                    <Bus className="h-4 w-4 text-navy-700" aria-hidden="true" />
                    {selectedTrip.bus_registration_number ?? 'Unassigned'}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">Delay Status</p>
                  <p className="mt-1 text-sm font-bold text-navy-900">
                    {formatDelayStatusLabel(liveEvaluation.delayStatus)}
                  </p>
                  <p className="text-xs text-slate-600">
                    {formatDelayMinutesSummary(
                      liveEvaluation.estimatedDelayMinutes,
                      liveEvaluation.delayStatus
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">Current Location</p>
                  <p className="mt-1 text-sm font-medium text-slate-900">
                    {liveEvaluation.currentLocationLabel}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">Last GPS Update</p>
                  <p className="mt-1 text-sm font-medium text-slate-900 tabular-nums">
                    {liveEvaluation.lastGpsUpdateTime
                      ? formatDateTime(liveEvaluation.lastGpsUpdateTime)
                      : 'Not sent yet'}
                  </p>
                </div>
              </div>
            )}

            {/* Controls */}
            {selectedTrip && (
              <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-5">
                {!isBroadcasting ? (
                  <button
                    type="button"
                    disabled={schemaPending || !selectedTrip.bus_id}
                    onClick={startGpsBroadcast}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50"
                  >
                    <Radio className="h-4 w-4" aria-hidden="true" />
                    Start Live Mobile GPS
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void stopGpsWatch(selectedTrip, 'stopped')}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-red-700 bg-red-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-800"
                  >
                    <Square className="h-4 w-4" aria-hidden="true" />
                    Stop GPS Broadcast
                  </button>
                )}

                {isBroadcasting && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Broadcasting live GPS (10s throttle)
                  </span>
                )}
              </div>
            )}

            {statusMessage && (
              <p className="mt-3 text-xs font-medium text-navy-800">{statusMessage}</p>
            )}

            {gpsError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{gpsError}</span>
              </div>
            )}

            {/* Strictly Isolated Simulated GPS Test Mode (Non-Production ONLY — Never writes to production DB) */}
            {selectedTrip && allowSimulatedGps && pilotEnvMode !== 'pilot_production' && (
              <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold uppercase tracking-wide text-amber-900">
                      Simulated GPS Test Mode ({pilotEnvMode} environment only)
                    </p>
                    <p className="mt-0.5 text-[11px] text-amber-900">
                      Runs strictly in local browser memory to verify ETA and route progress. Simulated coordinates are NEVER uploaded to Supabase or mixed with pilot production tracking.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBroadcasting}
                      onClick={handleStepSimulatedGps}
                      className="min-h-8 rounded-lg border border-amber-700 bg-white px-3 font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                    >
                      Step Simulated Coordinate
                    </button>
                    {simulatedPreviewLocation && (
                      <button
                        type="button"
                        onClick={handleClearSimulatedGps}
                        className="min-h-8 rounded-lg border border-slate-300 bg-white px-3 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Reset Test Mode
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Route Progress & Stop Confirmation */}
          {selectedTrip && liveEvaluation && (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-4 flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-bold text-navy-900">
                    <MapPin className="h-4 w-4 text-navy-700" aria-hidden="true" />
                    Route Progress &amp; Stop Confirmation
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {selectedTrip.route_code} · {selectedTrip.route_name}
                  </p>
                </div>
                <span className="text-xs font-semibold text-navy-900 tabular-nums">
                  {liveEvaluation.completionPercentage}% complete
                </span>
              </div>

              <RouteProgressTimeline
                stops={liveEvaluation.routeProgress}
                onConfirmStopArrival={
                  !schemaPending ? (stop) => void handleConfirmStopArrival(stop) : undefined
                }
                confirmingStopId={confirmingStopId}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
