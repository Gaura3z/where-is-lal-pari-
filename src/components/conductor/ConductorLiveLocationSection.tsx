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
  ConductorAssignedTrip,
  ConductorGpsConflictError,
} from '../../types/conductor';
import { formatConductorDateTime, TripStatusTag } from './conductorUi';

const GPS_STALE_THRESHOLD_MS = 3 * 60_000;

interface ConductorLiveLocationSectionProps {
  trips: ConductorAssignedTrip[];
  selectedTrip: ConductorAssignedTrip | null;
  liveGpsSchemaAvailable: boolean;
  isOnline: boolean;
  isBroadcasting: boolean;
  broadcastingTripId: string | null;
  gpsStatusText: string | null;
  gpsError: string | null;
  gpsConflict: ConductorGpsConflictError | null;
  onSelectTrip: (tripId: string) => void;
  onStartSharing: (trip: ConductorAssignedTrip, takeOverSource?: boolean) => void;
  onStopSharing: () => void;
}

export function ConductorLiveLocationSection({
  trips,
  selectedTrip,
  liveGpsSchemaAvailable,
  isOnline,
  isBroadcasting,
  broadcastingTripId,
  gpsStatusText,
  gpsError,
  gpsConflict,
  onSelectTrip,
  onStartSharing,
  onStopSharing,
}: ConductorLiveLocationSectionProps) {
  if (!selectedTrip) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <h1 className="text-lg font-bold text-navy-900">Live Bus Location Sharing</h1>
        <p className="mt-1 text-sm text-slate-600">
          Select an assigned trip from &ldquo;My Trips&rdquo; to manage mobile GPS
          sharing for your bus.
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
    Date.now() - lastRecordedMs <= GPS_STALE_THRESHOLD_MS &&
    isOnline;

  const isBroadcastingThisTrip = isBroadcasting && broadcastingTripId === selectedTrip.id;
  const isCompletedOrCancelled =
    selectedTrip.tripStatus === 'completed' || selectedTrip.tripStatus === 'cancelled';

  const activeSourceLabel = !live || !live.is_active
    ? 'No active GPS device'
    : live.active_source_role === 'conductor'
      ? 'Conductor Mobile Device'
      : live.active_source_role === 'depot_staff'
        ? 'Depot Operations Override'
        : 'Driver Mobile Device';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-navy-900">
              Live Bus Location Sharing
            </h1>
            <TripStatusTag status={selectedTrip.displayStatus} />
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Share authorized mobile GPS coordinates for your assigned bus so passengers
            receive accurate real-time ETAs.
          </p>
        </div>

        {trips.length > 1 && (
          <div className="w-full sm:w-72">
            <label
              htmlFor="conductor-gps-trip-select"
              className="block text-xs font-semibold text-navy-900"
            >
              Assigned Trip
            </label>
            <select
              id="conductor-gps-trip-select"
              value={selectedTrip.id}
              disabled={isBroadcasting}
              onChange={(e) => onSelectTrip(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 disabled:bg-slate-100"
            >
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.journeyDate} · {t.tripCode} ({t.busRegistrationNumber ?? 'No Bus'})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Connectivity & Schema Alerts */}
      {!isOnline && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <WifiOff className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Internet Connection Unavailable</p>
            <p className="mt-0.5 text-xs">
              Live location unavailable. GPS readings cannot be uploaded while offline;
              sharing will resume once mobile data reconnects.
            </p>
          </div>
        </div>
      )}

      {!liveGpsSchemaAvailable && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          Live GPS telemetry tables are pending migration in Supabase. Apply Phase 8 and
          Conductor migrations to enable database GPS uploads.
        </div>
      )}

      {/* Controlled Driver vs Conductor Source Conflict Banner */}
      {gpsConflict && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h2 className="font-bold text-amber-950">
                Driver Device Currently Sharing Live GPS
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-amber-900">
                {gpsConflict.error} Last driver update:{' '}
                <span className="font-mono font-semibold tabular-nums">
                  {formatConductorDateTime(gpsConflict.lastUpdatedAt)}
                </span>
                .
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onStartSharing(selectedTrip, true)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800"
                >
                  <Radio className="h-4 w-4" aria-hidden="true" />
                  Confirm Handover to Conductor Device
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Primary GPS Status & Controls Panel */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-xs font-medium text-slate-500">Assigned Bus &amp; Route</p>
            <p className="mt-1 flex items-center gap-1.5 font-mono text-base font-bold text-navy-900 tabular-nums">
              <Bus className="h-4 w-4 text-navy-800" aria-hidden="true" />
              {selectedTrip.busRegistrationNumber ?? 'Unassigned'}
            </p>
            <p className="mt-0.5 text-xs text-slate-600">{selectedTrip.routeName}</p>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-500">GPS Connection Status</p>
            <p className="mt-1 flex items-center gap-1.5 text-sm font-bold text-navy-900">
              {isBroadcastingThisTrip ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  <span className="text-emerald-800">Sharing Active</span>
                </>
              ) : isFreshLiveCoordinates ? (
                <>
                  <Radio className="h-4 w-4 text-navy-800" aria-hidden="true" />
                  <span>Active ({activeSourceLabel})</span>
                </>
              ) : (
                <span className="text-slate-700">Live location unavailable.</span>
              )}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">Source: {activeSourceLabel}</p>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-500">Current GPS Coordinates</p>
            {isFreshLiveCoordinates && live?.latitude !== null && live?.longitude !== null ? (
              <>
                <p className="mt-1 flex items-center gap-1 font-mono text-sm font-bold text-navy-900 tabular-nums">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-navy-800" aria-hidden="true" />
                  {live.latitude.toFixed(5)}, {live.longitude.toFixed(5)}
                </p>
                <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                  {live.accuracy_meters !== null
                    ? `±${Math.round(live.accuracy_meters)}m`
                    : 'Accuracy n/a'}
                  {live.speed_kmph !== null ? ` · ${live.speed_kmph} km/h` : ''}
                </p>
              </>
            ) : (
              <p className="mt-1 text-sm font-semibold text-slate-700">
                Live location unavailable.
              </p>
            )}
          </div>

          <div>
            <p className="text-xs font-medium text-slate-500">
              Last Successful Update &amp; Network
            </p>
            <p className="mt-1 font-mono text-xs font-semibold text-navy-900 tabular-nums">
              {live?.gps_recorded_at
                ? formatConductorDateTime(live.gps_recorded_at)
                : 'No update uploaded yet'}
            </p>
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
              {isOnline ? (
                <>
                  <Wifi className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  Internet Available
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5 text-red-700" aria-hidden="true" />
                  Internet Offline
                </>
              )}
            </p>
          </div>
        </div>

        {/* Large Start / Stop Controls */}
        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-5">
          {!isBroadcastingThisTrip ? (
            <button
              type="button"
              disabled={
                !liveGpsSchemaAvailable ||
                !selectedTrip.busId ||
                isCompletedOrCancelled ||
                !isOnline ||
                (isBroadcasting && broadcastingTripId !== selectedTrip.id)
              }
              onClick={() => onStartSharing(selectedTrip, false)}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-navy-900 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
            >
              <Radio className="h-4 w-4" aria-hidden="true" />
              Start Location Sharing
            </button>
          ) : (
            <button
              type="button"
              onClick={onStopSharing}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-red-700 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-red-800 whitespace-nowrap"
            >
              <Square className="h-4 w-4" aria-hidden="true" />
              Stop Location Sharing
            </button>
          )}

          {isBroadcastingThisTrip && (
            <p className="text-xs font-semibold text-emerald-800">
              Location sharing continues while you check Boarding or Bus Stands on this
              dashboard.
            </p>
          )}
        </div>

        {gpsStatusText && (
          <p className="mt-3 text-xs font-medium text-navy-800">{gpsStatusText}</p>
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

        {isCompletedOrCancelled && (
          <p className="mt-3 text-xs text-slate-600">
            Location sharing is disabled because this trip is {selectedTrip.tripStatus}.
          </p>
        )}
      </section>
    </div>
  );
}
