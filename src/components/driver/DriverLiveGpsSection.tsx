import {
  AlertTriangle,
  Bus,
  CheckCircle2,
  MapPin,
  Radio,
  ShieldAlert,
  Square,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  DriverAssignedTrip,
  DriverGpsConflictError,
  DriverGpsDisplayState,
} from '../../types/driver';
import {
  DriverGpsStatusTag,
  DriverTripStatusTag,
  formatDriverDateTime,
} from './driverUi';

const GPS_STALE_THRESHOLD_MS = 3 * 60_000;

interface DriverLiveGpsSectionProps {
  trips: DriverAssignedTrip[];
  selectedTrip: DriverAssignedTrip | null;
  liveGpsSchemaAvailable: boolean;
  isOnline: boolean;
  isBroadcasting: boolean;
  broadcastingTripId: string | null;
  gpsDisplayState: DriverGpsDisplayState;
  lastSuccessfulUpdateIso: string | null;
  gpsStatusText: string | null;
  gpsError: string | null;
  gpsConflict: DriverGpsConflictError | null;
  onSelectTrip: (tripId: string) => void;
  onStartSharing: (trip: DriverAssignedTrip, takeOverSource?: boolean) => void;
  onStopSharing: () => void;
}

export function DriverLiveGpsSection({
  trips,
  selectedTrip,
  liveGpsSchemaAvailable,
  isOnline,
  isBroadcasting,
  broadcastingTripId,
  gpsDisplayState,
  lastSuccessfulUpdateIso,
  gpsStatusText,
  gpsError,
  gpsConflict,
  onSelectTrip,
  onStartSharing,
  onStopSharing,
}: DriverLiveGpsSectionProps) {
  if (!selectedTrip) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <Radio className="mx-auto h-9 w-9 text-slate-400" />
        <h1 className="mt-3 text-lg font-bold text-navy-900">Live GPS Tracking</h1>
        <p className="mt-1 text-sm text-slate-600">
          Select an assigned active trip from &ldquo;My Assigned Trips&rdquo; to share live bus
          location to passengers and Depot Operations.
        </p>
      </div>
    );
  }

  const live = selectedTrip.liveLocation;
  const lastRecordedMs = live?.gps_recorded_at ? Date.parse(live.gps_recorded_at) : NaN;
  const isFreshLiveCoordinates =
    Boolean(live) &&
    live?.is_active === true &&
    live?.tracking_state === 'active' &&
    typeof live?.latitude === 'number' &&
    typeof live?.longitude === 'number' &&
    !(live.latitude === 0 && live.longitude === 0) &&
    Number.isFinite(lastRecordedMs) &&
    Date.now() - lastRecordedMs <= GPS_STALE_THRESHOLD_MS;

  const isTripActiveForGps = ['boarding', 'departed', 'in_transit', 'delayed'].includes(
    selectedTrip.tripStatus
  );
  const isHistoricalTrip =
    selectedTrip.tripStatus === 'completed' || selectedTrip.tripStatus === 'cancelled';
  const isSharingThisTrip = isBroadcasting && broadcastingTripId === selectedTrip.id;

  const canStartSharing =
    liveGpsSchemaAvailable &&
    isTripActiveForGps &&
    Boolean(selectedTrip.busId) &&
    !isHistoricalTrip;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-navy-900">Live GPS Location Sharing</h1>
            <DriverGpsStatusTag state={gpsDisplayState} />
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Reuses the official Phase 8 live tracking database so passengers and depot officers see
            real-time bus arrival updates.
          </p>
        </div>

        {trips.length > 1 && (
          <div className="w-full sm:w-72">
            <label
              htmlFor="driver-gps-trip-select"
              className="block text-xs font-semibold text-navy-900"
            >
              Assigned Trip
            </label>
            <select
              id="driver-gps-trip-select"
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

      {!liveGpsSchemaAvailable && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">Phase 8 Live GPS Schema Pending</p>
          <p className="mt-1 text-xs text-amber-900">
            Live GPS updates require the Phase 8 Supabase migration (`bus_live_locations`). No
            simulated or placeholder coordinates are displayed.
          </p>
        </div>
      )}

      {/* Selected Trip & Network Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Bus className="h-4 w-4 text-navy-900" />
              <span className="font-mono text-base font-bold text-navy-900">
                {selectedTrip.busRegistrationNumber ?? 'No Bus Assigned'}
              </span>
              <DriverTripStatusTag status={selectedTrip.displayStatus} />
            </div>
            <p className="mt-1 text-xs text-slate-600">
              {selectedTrip.routeName} · Trip{' '}
              <span className="font-mono font-semibold">{selectedTrip.tripCode}</span> ·{' '}
              {selectedTrip.depotName}
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold">
            {isOnline ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-800">
                <Wifi className="h-4 w-4" />
                Mobile Data Connected
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-800">
                <WifiOff className="h-4 w-4" />
                Connection Lost (Offline)
              </span>
            )}
          </div>
        </div>

        {/* Warning when trip is not started yet */}
        {!isTripActiveForGps && !isHistoricalTrip && (
          <div className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-navy-900">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-navy-800" />
            <div>
              <p className="font-semibold">Start the trip before sharing live GPS</p>
              <p className="mt-0.5 text-xs text-slate-700">
                Authorized GPS updates are permitted only for an active, started trip. Open
                &ldquo;Trip Details&rdquo; and tap &ldquo;Start Trip&rdquo; to begin the journey.
              </p>
            </div>
          </div>
        )}

        {/* Warning when trip is active but driver is NOT sharing */}
        {isTripActiveForGps && !isSharingThisTrip && !isFreshLiveCoordinates && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">Driver Phone Is Not Sharing Location</p>
              <p className="mt-0.5 text-xs text-amber-900">
                Passengers currently see &ldquo;Live location unavailable.&rdquo; Tap &ldquo;Start
                Live GPS Sharing&rdquo; below to publish real-time coordinates.
              </p>
            </div>
          </div>
        )}

        {/* Conductor vs Driver GPS Source Conflict Resolution */}
        {gpsConflict && (
          <div
            role="alert"
            className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-3"
          >
            <div className="flex items-start gap-2.5 text-sm text-amber-950">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              <div>
                <p className="font-bold">
                  Conductor Device Is Currently Sharing Live GPS for This Trip
                </p>
                <p className="mt-1 text-xs text-amber-900">{gpsConflict.error}</p>
                <p className="mt-1 font-mono text-xs text-amber-800">
                  Active source: {gpsConflict.activeSourceRole} · Last update:{' '}
                  {formatDriverDateTime(gpsConflict.lastUpdatedAt)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onStartSharing(selectedTrip, true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800"
            >
              <Radio className="h-4 w-4" />
              Switch Active GPS Source to My Driver Device
            </button>
          </div>
        )}

        {gpsError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            <p>{gpsError}</p>
          </div>
        )}

        {gpsStatusText && !gpsError && (
          <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <p>{gpsStatusText}</p>
          </div>
        )}

        {/* Large Touch-Friendly Start / Stop GPS Controls */}
        <div className="flex flex-wrap items-center gap-3">
          {!isSharingThisTrip ? (
            <button
              type="button"
              disabled={!canStartSharing}
              onClick={() => onStartSharing(selectedTrip, false)}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-navy-900 px-6 py-3 text-sm font-semibold text-white hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
            >
              <Radio className="h-4 w-4" />
              Start Live GPS Sharing
            </button>
          ) : (
            <button
              type="button"
              onClick={onStopSharing}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-red-700 px-6 py-3 text-sm font-semibold text-white hover:bg-red-800 sm:w-auto"
            >
              <Square className="h-4 w-4" />
              Stop GPS Sharing
            </button>
          )}
        </div>
      </section>

      {/* Current Live Telemetry Readout (Never displays stale/old coordinates as live) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <h2 className="text-base font-bold text-navy-900">Live Telemetry Status</h2>
          <span className="font-mono text-xs text-slate-600">
            Last successful update:{' '}
            <strong>
              {formatDriverDateTime(lastSuccessfulUpdateIso ?? live?.gps_recorded_at)}
            </strong>
          </span>
        </div>

        {!isFreshLiveCoordinates ? (
          <div className="py-8 text-center">
            <MapPin className="mx-auto h-9 w-9 text-slate-400" />
            <p className="mt-3 text-base font-bold text-navy-900">
              Live location unavailable.
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Old or stopped coordinates are never displayed as live telemetry. Start GPS sharing on
              an active trip to transmit real-time bus coordinates.
            </p>
          </div>
        ) : (
          <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-xs text-slate-500">Live Coordinates (WGS-84)</dt>
              <dd className="mt-1 font-mono text-sm font-bold tabular-nums text-navy-900">
                {live?.latitude?.toFixed(5)}, {live?.longitude?.toFixed(5)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Speed</dt>
              <dd className="mt-1 font-mono text-sm font-bold tabular-nums text-navy-900">
                {typeof live?.speed_kmph === 'number' ? `${live.speed_kmph} km/h` : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">GPS Accuracy</dt>
              <dd className="mt-1 font-mono text-sm font-bold tabular-nums text-navy-900">
                {typeof live?.accuracy_meters === 'number'
                  ? `±${Math.round(live.accuracy_meters)} m`
                  : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Active GPS Source</dt>
              <dd className="mt-1 text-sm font-bold capitalize text-emerald-800">
                {live?.active_source_role ?? 'driver'} device
              </dd>
            </div>
          </dl>
        )}
      </section>
    </div>
  );
}
