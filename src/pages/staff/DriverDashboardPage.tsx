import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Bus,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  Radio,
  RefreshCw,
  Route as RouteIcon,
  ShieldAlert,
  UserCircle,
  X,
} from 'lucide-react';
import { useStaffAuth } from '../../context/StaffAuthContext';
import {
  completeDriverTrip,
  fetchDriverDashboard,
  publishDriverLiveGpsPing,
  startDriverTrip,
} from '../../services/driverService';
import { subscribeToLiveTrackingUpdates } from '../../services/liveTrackingService';
import {
  DriverAssignedTrip,
  DriverDashboardPayload,
  DriverGpsConflictError,
  DriverGpsDisplayState,
  DriverNavSection,
} from '../../types/driver';
import { DriverHomeSection } from '../../components/driver/DriverHomeSection';
import { DriverTripsSection } from '../../components/driver/DriverTripsSection';
import { DriverTripDetailsSection } from '../../components/driver/DriverTripDetailsSection';
import { DriverLiveGpsSection } from '../../components/driver/DriverLiveGpsSection';
import { DriverInspectionSection } from '../../components/driver/DriverInspectionSection';
import { DriverIncidentsSection } from '../../components/driver/DriverIncidentsSection';
import { DriverRouteInfoSection } from '../../components/driver/DriverRouteInfoSection';
import { DriverNotificationsSection } from '../../components/driver/DriverNotificationsSection';
import { DriverProfileSection } from '../../components/driver/DriverProfileSection';
import { RestrictedAccessNotice } from '../../components/staff/RestrictedAccessNotice';
import {
  isModuleAllowed,
  resolveEffectiveApprovedModules,
} from '../../config/staffModulePermissions';
import { DatabaseStaffRole } from '../../types/staff';

const GPS_PUBLISH_INTERVAL_MS = 10_000;

const BOTTOM_BAR_GRID_CLASSES: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
};

interface DriverNavItemConfig {
  id: DriverNavSection;
  label: string;
  icon: typeof LayoutDashboard;
}

const DRIVER_NAV_ITEMS: DriverNavItemConfig[] = [
  { id: DriverNavSection.Dashboard, label: 'Dashboard', icon: LayoutDashboard },
  { id: DriverNavSection.MyTrips, label: 'My Assigned Trips', icon: RouteIcon },
  { id: DriverNavSection.TripDetails, label: 'Trip Details', icon: FileText },
  { id: DriverNavSection.LiveGps, label: 'Live GPS Tracking', icon: Radio },
  { id: DriverNavSection.VehicleInspection, label: 'Vehicle Inspection', icon: ClipboardCheck },
  { id: DriverNavSection.ReportProblem, label: 'Report Vehicle Problem', icon: ShieldAlert },
  { id: DriverNavSection.RouteInfo, label: 'Route Information', icon: MapPin },
  { id: DriverNavSection.Notifications, label: 'Notifications', icon: Bell },
  { id: DriverNavSection.Profile, label: 'My Profile', icon: UserCircle },
];

function pickDefaultDriverTrip(
  trips: DriverAssignedTrip[],
  todayDateIst: string
): DriverAssignedTrip | null {
  if (trips.length === 0) return null;
  const active = trips.find((t) =>
    ['boarding', 'departed', 'in_transit', 'delayed'].includes(t.tripStatus)
  );
  if (active) return active;
  const todayReady = trips.find(
    (t) => t.journeyDate === todayDateIst && t.tripStatus !== 'cancelled' && t.tripStatus !== 'completed'
  );
  if (todayReady) return todayReady;
  const upcoming = trips.find(
    (t) => t.journeyDate >= todayDateIst && t.tripStatus !== 'cancelled' && t.tripStatus !== 'completed'
  );
  return upcoming ?? trips[0];
}

export function DriverDashboardPage() {
  const navigate = useNavigate();
  const { profile: authProfile, signOut, refreshProfile, isSubmitting } = useStaffAuth();

  const [activeSection, setActiveSection] = useState<DriverNavSection>(
    DriverNavSection.Dashboard
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [dashboard, setDashboard] = useState<DriverDashboardPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedTripId, setSelectedTripId] = useState<string>('');
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [incidentPrefill, setIncidentPrefill] = useState<string>('');

  const [isTripActionBusy, setIsTripActionBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Persistent Live GPS state kept across tab switches
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [gpsPermissionState, setGpsPermissionState] = useState<
    'granted' | 'prompt' | 'denied' | 'unsupported'
  >('prompt');
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [broadcastingTripId, setBroadcastingTripId] = useState<string | null>(null);
  const [gpsDisplayState, setGpsDisplayState] =
    useState<DriverGpsDisplayState>('gps_unavailable');
  const [lastSuccessfulUpdateIso, setLastSuccessfulUpdateIso] = useState<string | null>(null);
  const [gpsStatusText, setGpsStatusText] = useState<string | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsConflict, setGpsConflict] = useState<DriverGpsConflictError | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const lastPublishAtRef = useRef<number>(0);
  const lastCoordsRef = useRef<{ lat: number; lng: number; accuracy: number | null } | null>(
    null
  );
  const broadcastingTripIdRef = useRef<string | null>(null);
  const takeOverSourceRef = useRef<boolean>(false);

  // Detect browser geolocation permission state cleanly
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsPermissionState('unsupported');
      return;
    }
    if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((status) => {
          setGpsPermissionState(
            status.state === 'granted'
              ? 'granted'
              : status.state === 'denied'
              ? 'denied'
              : 'prompt'
          );
          if (status.state === 'denied') {
            setGpsDisplayState('permission_denied');
          }
          status.onchange = () => {
            setGpsPermissionState(
              status.state === 'granted'
                ? 'granted'
                : status.state === 'denied'
                ? 'denied'
                : 'prompt'
            );
            if (status.state === 'denied') {
              setGpsDisplayState('permission_denied');
            }
          };
        })
        .catch(() => {
          // Permissions API optional on older mobile browsers
        });
    }
  }, []);

  const loadDashboard = useCallback(async (silent = false) => {
    if (silent) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setLoadError(null);

    try {
      const payload = await fetchDriverDashboard();
      setDashboard(payload);
      setUnreadCount(payload.summary.unreadNotifications);
      setSelectedTripId((prev) => {
        if (prev && payload.trips.some((t) => t.id === prev)) {
          return prev;
        }
        return pickDefaultDriverTrip(payload.trips, payload.summary.todayDateIst)?.id ?? '';
      });
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load Driver Dashboard data.'
      );
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard(false);
  }, [loadDashboard]);

  // Network online / offline monitoring for weak connections
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (broadcastingTripIdRef.current) {
        setGpsDisplayState('connecting');
        setGpsError(null);
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      if (broadcastingTripIdRef.current) {
        setGpsDisplayState('connection_lost');
        setGpsError(
          'Internet connection lost. Live GPS updates will resume automatically when network signal returns.'
        );
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const assignedTripIdsKey = useMemo(
    () => (dashboard?.trips ?? []).map((t) => t.id).sort().join(','),
    [dashboard?.trips]
  );

  // Realtime subscription to bus_live_locations and trip_stop_events
  useEffect(() => {
    if (!dashboard || dashboard.trips.length === 0 || !dashboard.liveGpsSchemaAvailable) {
      return;
    }

    const tripIds = dashboard.trips.map((t) => t.id);
    const unsubscribe = subscribeToLiveTrackingUpdates({
      channelName: `driver-trips-${dashboard.profile.id}`,
      depotId: dashboard.profile.depotId,
      tripIds,
      onGpsUpdate: (liveRow) => {
        setDashboard((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            trips: prev.trips.map((trip) =>
              trip.id === liveRow.trip_id ? { ...trip, liveLocation: liveRow } : trip
            ),
          };
        });
      },
      onStopEventUpdate: () => {
        void loadDashboard(true);
      },
    });

    return () => {
      unsubscribe();
    };
  }, [
    assignedTripIdsKey,
    dashboard?.profile.id,
    dashboard?.profile.depotId,
    dashboard?.liveGpsSchemaAvailable,
    loadDashboard,
  ]);

  const stopGpsSharing = useCallback(async (sendStopSignal = true) => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    const activeTripId = broadcastingTripIdRef.current;
    broadcastingTripIdRef.current = null;
    takeOverSourceRef.current = false;
    setIsBroadcasting(false);
    setBroadcastingTripId(null);
    setGpsConflict(null);
    setGpsDisplayState('gps_unavailable');

    if (sendStopSignal && activeTripId && typeof navigator !== 'undefined' && navigator.onLine) {
      try {
        const res = await publishDriverLiveGpsPing({
          tripId: activeTripId,
          latitude: lastCoordsRef.current?.lat ?? null,
          longitude: lastCoordsRef.current?.lng ?? null,
          accuracyMeters: lastCoordsRef.current?.accuracy ?? null,
          speedKmph: 0,
          headingDeg: null,
          gpsRecordedAt: new Date().toISOString(),
          trackingState: 'stopped',
          takeOverSource: true,
        });
        if (res.ok) {
          setDashboard((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              trips: prev.trips.map((t) =>
                t.id === activeTripId ? { ...t, liveLocation: res.liveLocation } : t
              ),
            };
          });
        }
      } catch {
        // Non-blocking cleanup
      }
    }

    setGpsStatusText('Live GPS sharing stopped.');
  }, []);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, []);

  const startGpsSharing = useCallback(
    async (trip: DriverAssignedTrip, takeOverSource = false) => {
      setGpsError(null);
      setGpsConflict(null);

      if (!trip.busId) {
        setGpsError('No verified bus is assigned to this trip yet.');
        setGpsDisplayState('gps_unavailable');
        return;
      }
      if (trip.tripStatus === 'completed' || trip.tripStatus === 'cancelled') {
        setGpsError('Live GPS cannot be shared for completed or cancelled trips.');
        setGpsDisplayState('gps_unavailable');
        return;
      }
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setGpsError('Geolocation is not supported on this device or browser.');
        setGpsDisplayState('gps_unavailable');
        return;
      }

      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }

      broadcastingTripIdRef.current = trip.id;
      takeOverSourceRef.current = takeOverSource;
      lastPublishAtRef.current = 0;
      setIsBroadcasting(true);
      setBroadcastingTripId(trip.id);
      setGpsDisplayState('connecting');
      setGpsStatusText('Connecting to device GPS satellites...');

      const watchId = navigator.geolocation.watchPosition(
        async (position) => {
          setGpsPermissionState('granted');
          const now = Date.now();
          if (now - lastPublishAtRef.current < GPS_PUBLISH_INTERVAL_MS) {
            return;
          }
          lastPublishAtRef.current = now;

          const { latitude, longitude, accuracy, speed, heading } = position.coords;
          lastCoordsRef.current = {
            lat: latitude,
            lng: longitude,
            accuracy: Number.isFinite(accuracy) ? accuracy : null,
          };

          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setGpsDisplayState('connection_lost');
            setGpsError('Connection lost. Waiting for mobile data to publish GPS update.');
            return;
          }

          try {
            const speedKmph =
              typeof speed === 'number' && Number.isFinite(speed) && speed >= 0
                ? Number((speed * 3.6).toFixed(1))
                : null;
            const headingDeg =
              typeof heading === 'number' && Number.isFinite(heading) && heading >= 0
                ? Number(heading.toFixed(1))
                : null;
            const recordedIso = new Date(position.timestamp || Date.now()).toISOString();

            const result = await publishDriverLiveGpsPing({
              tripId: trip.id,
              latitude,
              longitude,
              accuracyMeters: Number.isFinite(accuracy) ? Number(accuracy.toFixed(1)) : null,
              speedKmph,
              headingDeg,
              gpsRecordedAt: recordedIso,
              trackingState: 'active',
              takeOverSource: takeOverSourceRef.current,
            });

            if (!result.ok) {
              if (watchIdRef.current !== null && navigator.geolocation) {
                navigator.geolocation.clearWatch(watchIdRef.current);
                watchIdRef.current = null;
              }
              broadcastingTripIdRef.current = null;
              setIsBroadcasting(false);
              setBroadcastingTripId(null);
              setGpsDisplayState('gps_unavailable');
              setGpsConflict(result.conflict);
              setGpsStatusText(null);
              return;
            }

            setGpsError(null);
            setGpsConflict(null);
            setGpsDisplayState('gps_active');
            setLastSuccessfulUpdateIso(recordedIso);
            setGpsStatusText(
              `Live GPS active · Last sent at ${new Date().toLocaleTimeString('en-IN', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })} (±${Math.round(accuracy)} m)`
            );
            setDashboard((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                trips: prev.trips.map((t) =>
                  t.id === trip.id ? { ...t, liveLocation: result.liveLocation } : t
                ),
              };
            });
          } catch (err) {
            setGpsDisplayState('connection_lost');
            setGpsError(
              err instanceof Error
                ? err.message
                : 'Weak network signal. Retrying live GPS update automatically.'
            );
          }
        },
        (geoErr) => {
          if (geoErr.code === geoErr.PERMISSION_DENIED) {
            setGpsPermissionState('denied');
            setGpsDisplayState('permission_denied');
            setGpsError(
              'Location permission denied. Enable GPS access in browser/phone settings and retry.'
            );
            void stopGpsSharing(false);
          } else if (geoErr.code === geoErr.POSITION_UNAVAILABLE) {
            setGpsDisplayState('gps_unavailable');
            setGpsError(
              'GPS signal unavailable. Ensure device Location/GPS is turned on.'
            );
          } else {
            setGpsDisplayState('connecting');
            setGpsError('GPS fix timed out. Retrying while live sharing remains active.');
          }
        },
        {
          enableHighAccuracy: true,
          maximumAge: 5_000,
          timeout: 15_000,
        }
      );

      watchIdRef.current = watchId;
    },
    [stopGpsSharing]
  );

  function handleCheckGpsPermission() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsPermissionState('unsupported');
      setFeedback({
        type: 'error',
        text: 'GPS geolocation is not supported on this browser.',
      });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      () => {
        setGpsPermissionState('granted');
        setFeedback({
          type: 'success',
          text: 'GPS permission verified and ready for trip departure.',
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGpsPermissionState('denied');
          setGpsDisplayState('permission_denied');
          setFeedback({
            type: 'error',
            text: 'Location permission denied. Allow location access in browser settings.',
          });
        } else {
          setFeedback({
            type: 'error',
            text: 'Unable to acquire GPS signal right now. Check phone Location toggle.',
          });
        }
      },
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  }

  const selectedTrip = useMemo(() => {
    if (!dashboard) return null;
    return (
      dashboard.trips.find((t) => t.id === selectedTripId) ??
      pickDefaultDriverTrip(dashboard.trips, dashboard.summary.todayDateIst)
    );
  }, [dashboard, selectedTripId]);

  const activeTrip = useMemo(() => {
    if (!dashboard) return null;
    return (
      dashboard.trips.find((t) =>
        ['boarding', 'departed', 'in_transit', 'delayed'].includes(t.tripStatus)
      ) ?? null
    );
  }, [dashboard]);

  const upcomingTrip = useMemo(() => {
    if (!dashboard) return null;
    return (
      dashboard.trips.find(
        (t) =>
          (t.displayStatus === 'ready_to_start' || t.displayStatus === 'upcoming') &&
          t.journeyDate >= dashboard.summary.todayDateIst
      ) ?? null
    );
  }, [dashboard]);

  const allowedDriverModules = useMemo(() => {
    if (!authProfile?.approvedModules) return null;
    return resolveEffectiveApprovedModules(
      DatabaseStaffRole.Driver,
      authProfile.approvedModules
    );
  }, [authProfile?.approvedModules]);

  const visibleNavItems = useMemo(() => {
    if (!allowedDriverModules) return DRIVER_NAV_ITEMS;
    return DRIVER_NAV_ITEMS.filter((item) => allowedDriverModules.includes(item.id));
  }, [allowedDriverModules]);

  const canUseLiveGps = isModuleAllowed(
    DatabaseStaffRole.Driver,
    authProfile?.approvedModules,
    DriverNavSection.LiveGps
  );
  const canViewNotifications = isModuleAllowed(
    DatabaseStaffRole.Driver,
    authProfile?.approvedModules,
    DriverNavSection.Notifications
  );
  const canViewProfile = isModuleAllowed(
    DatabaseStaffRole.Driver,
    authProfile?.approvedModules,
    DriverNavSection.Profile
  );

  useEffect(() => {
    if (
      visibleNavItems.length > 0 &&
      !visibleNavItems.some((item) => item.id === activeSection)
    ) {
      setActiveSection(visibleNavItems[0].id);
    }
  }, [visibleNavItems, activeSection]);

  function handleNavigate(section: DriverNavSection) {
    if (!isModuleAllowed(DatabaseStaffRole.Driver, authProfile?.approvedModules, section)) {
      setFeedback({
        type: 'error',
        text: 'This work option is not enabled in your approved permissions.',
      });
      setMobileMenuOpen(false);
      return;
    }
    setActiveSection(section);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleSelectTripAndNavigate(tripId: string, section: DriverNavSection) {
    setSelectedTripId(tripId);
    handleNavigate(section);
  }

  async function handleStartTrip(tripId: string) {
    setIsTripActionBusy(true);
    setFeedback(null);
    try {
      const res = await startDriverTrip(tripId);
      setFeedback({ type: 'success', text: res.message });
      await loadDashboard(true);

      // Immediately initiate authorized live GPS sharing for the started trip (if approved)
      const startedTrip = dashboard?.trips.find((t) => t.id === tripId);
      if (startedTrip && dashboard?.liveGpsSchemaAvailable && canUseLiveGps) {
        void startGpsSharing(
          { ...startedTrip, tripStatus: 'in_transit', actualDeparture: res.actualDeparture },
          false
        );
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to start trip.',
      });
    } finally {
      setIsTripActionBusy(false);
    }
  }

  async function handleCompleteTrip(tripId: string) {
    setIsTripActionBusy(true);
    setFeedback(null);
    try {
      if (broadcastingTripIdRef.current === tripId) {
        await stopGpsSharing(true);
      }
      const res = await completeDriverTrip(tripId);
      setFeedback({ type: 'success', text: res.message });
      await loadDashboard(true);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to complete trip.',
      });
    } finally {
      setIsTripActionBusy(false);
    }
  }

  async function handleLogout() {
    if (broadcastingTripIdRef.current) {
      await stopGpsSharing(true);
    }
    await signOut();
    navigate('/staff/login', { replace: true });
  }

  const driverName = dashboard?.profile.fullName ?? authProfile?.fullName ?? 'MSRTC Driver';
  const driverId = dashboard?.profile.employeeCode ?? authProfile?.employeeCode ?? '—';
  const depotName = dashboard?.profile.depotName ?? authProfile?.depotName ?? 'Assigned Depot';
  const currentNavLabel =
    DRIVER_NAV_ITEMS.find((item) => item.id === activeSection)?.label ?? 'Dashboard';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Fixed Sidebar (lg+) with all 10 Required Items */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col border-r border-navy-800 bg-navy-900 text-white">
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-navy-900">
            <Bus className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight text-white">
              Where Is My Lal Pari
            </p>
            <p className="truncate text-xs text-blue-200">MSRTC Driver Portal</p>
          </div>
        </div>

        <div className="border-b border-white/10 bg-navy-950/40 px-5 py-3.5">
          <p className="truncate text-sm font-semibold text-white">{driverName}</p>
          <p className="mt-0.5 truncate text-xs text-blue-200">
            Driver ID: <span className="font-mono font-semibold text-white">{driverId}</span>
          </p>
          <p className="mt-0.5 truncate text-xs text-slate-300">{depotName}</p>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Driver Navigation">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            const showUnread = item.id === DriverNavSection.Notifications && unreadCount > 0;
            const showGpsActive = item.id === DriverNavSection.LiveGps && isBroadcasting;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                  isActive
                    ? 'bg-white text-navy-900'
                    : 'text-blue-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {showUnread && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-xs font-bold ${
                      isActive ? 'bg-navy-900 text-white' : 'bg-white text-navy-900'
                    }`}
                  >
                    {unreadCount}
                  </span>
                )}
                {showGpsActive && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[11px] font-bold uppercase ${
                      isActive
                        ? 'bg-emerald-700 text-white'
                        : 'border border-emerald-400/40 bg-emerald-500/20 text-emerald-200'
                    }`}
                  >
                    ON
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => void handleLogout()}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:border-red-600 hover:bg-red-700 disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" />
            Logout
          </button>
        </div>
      </aside>

      {/* Mobile Compact Header (< lg) */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-navy-800 bg-navy-900 px-3 text-white lg:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open driver menu"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/10"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold leading-tight">{currentNavLabel}</p>
            <p className="truncate text-[11px] leading-tight text-blue-200">
              {driverId} · {depotName}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {canViewNotifications && (
            <button
              type="button"
              onClick={() => handleNavigate(DriverNavSection.Notifications)}
              aria-label="Notifications"
              className="relative flex h-10 w-10 items-center justify-center rounded-lg text-blue-100 hover:bg-white/10"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute right-1.5 top-1.5 rounded bg-white px-1 font-mono text-[10px] font-bold text-navy-900">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
          )}
          {canViewProfile && (
            <button
              type="button"
              onClick={() => handleNavigate(DriverNavSection.Profile)}
              aria-label="My Profile"
              className="flex h-10 w-10 items-center justify-center rounded-lg text-blue-100 hover:bg-white/10"
            >
              <UserCircle className="h-5 w-5" />
            </button>
          )}
        </div>
      </header>

      {/* Mobile Slide-Out Navigation Drawer (< lg) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-navy-900 text-white shadow-xl">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-navy-900">
                  <Bus className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">Driver Portal</p>
                  <p className="truncate text-xs text-blue-200">MSRTC Maharashtra</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-blue-100 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="border-b border-white/10 bg-navy-950/40 px-4 py-3">
              <p className="truncate text-sm font-semibold text-white">{driverName}</p>
              <p className="truncate text-xs text-blue-200">
                Driver ID: <span className="font-mono font-semibold text-white">{driverId}</span>
              </p>
              <p className="truncate text-xs text-slate-300">{depotName}</p>
            </div>

            <nav
              className="flex-1 space-y-1 overflow-y-auto px-3 py-3"
              aria-label="Mobile Driver Menu"
            >
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                const showUnread =
                  item.id === DriverNavSection.Notifications && unreadCount > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-left text-sm font-semibold ${
                      isActive
                        ? 'bg-white text-navy-900'
                        : 'text-blue-100 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {showUnread && (
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-xs font-bold ${
                          isActive ? 'bg-navy-900 text-white' : 'bg-white text-navy-900'
                        }`}
                      >
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="border-t border-white/10 p-3">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleLogout()}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white hover:border-red-600 hover:bg-red-700 disabled:opacity-50"
              >
                <LogOut className="h-4 w-4" />
                Logout
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="lg:pl-64">
        {/* Desktop Header Bar (Section 3 required header controls) */}
        <header className="hidden lg:flex lg:items-center lg:justify-between border-b border-slate-200 bg-white px-8 py-3.5">
          <div>
            <p className="text-xs font-semibold text-slate-500">
              MSRTC Official Staff Portal · {depotName}
            </p>
            <p className="text-sm font-bold text-navy-900">{currentNavLabel}</p>
          </div>
          <div className="flex items-center gap-2.5">
            {isBroadcasting && canUseLiveGps && (
              <button
                type="button"
                onClick={() => handleNavigate(DriverNavSection.LiveGps)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
              >
                <Radio className="h-3.5 w-3.5" />
                GPS Active
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadDashboard(true)}
              disabled={isRefreshing}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {canViewNotifications && (
              <button
                type="button"
                onClick={() => handleNavigate(DriverNavSection.Notifications)}
                aria-label="Driver notifications"
                className="relative inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-slate-300 bg-white text-navy-900 hover:bg-slate-50"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 rounded bg-navy-900 px-1 font-mono text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>
            )}
            {canViewProfile && (
              <button
                type="button"
                onClick={() => handleNavigate(DriverNavSection.Profile)}
                aria-label="Driver profile"
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
              >
                <UserCircle className="h-4 w-4" />
                <span className="max-w-[140px] truncate">{driverName}</span>
              </button>
            )}
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => void handleLogout()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              Logout
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-5 pb-24 sm:px-6 lg:px-8 lg:py-7 lg:pb-10">
          <div className="mb-4">
            <RestrictedAccessNotice
              roleCode={DatabaseStaffRole.Driver}
              approvedModules={authProfile?.approvedModules}
            />
          </div>

          {/* Action Feedback Banner */}
          {feedback && (
            <div
              role="status"
              className={`mb-5 flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
                feedback.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                )}
                <p className="font-medium">{feedback.text}</p>
              </div>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                aria-label="Dismiss message"
                className="shrink-0 rounded p-1 hover:bg-black/5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Optional Migration Notice */}
          {dashboard && dashboard.migrationWarnings.length > 0 && (
            <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              <p className="font-semibold">Database Setup Notice</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-amber-900">
                {dashboard.migrationWarnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          )}

          {isLoading ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-16 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-navy-900" />
              <p className="mt-3 text-sm font-semibold text-navy-900">
                Loading your assigned MSRTC driver duties...
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Verifying driver profile, assigned depot, daily trips, and live GPS readiness.
              </p>
            </div>
          ) : loadError || !dashboard ? (
            <div className="rounded-xl border border-red-200 bg-white p-6 text-center">
              <AlertTriangle className="mx-auto h-8 w-8 text-red-600" />
              <h1 className="mt-3 text-lg font-bold text-navy-900">
                Unable to Load Driver Dashboard
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                {loadError ?? 'The driver portal could not be initialized.'}
              </p>
              <button
                type="button"
                onClick={() => void loadDashboard(false)}
                className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
              >
                <RefreshCw className="h-4 w-4" />
                Retry
              </button>
            </div>
          ) : (
            <>
              {activeSection === DriverNavSection.Dashboard &&
                isModuleAllowed(
                  DatabaseStaffRole.Driver,
                  authProfile?.approvedModules,
                  DriverNavSection.Dashboard
                ) && (
                  <DriverHomeSection
                    data={dashboard}
                    activeTrip={activeTrip}
                    upcomingTrip={upcomingTrip}
                    gpsDisplayState={gpsDisplayState}
                    isBroadcasting={isBroadcasting}
                    isTripActionBusy={isTripActionBusy}
                    onSelectTripAndNavigate={handleSelectTripAndNavigate}
                    onStartTrip={(tripId) => void handleStartTrip(tripId)}
                    onNavigate={handleNavigate}
                  />
                )}

              {activeSection === DriverNavSection.MyTrips &&
                isModuleAllowed(
                  DatabaseStaffRole.Driver,
                  authProfile?.approvedModules,
                  DriverNavSection.MyTrips
                ) && (
                  <DriverTripsSection
                    trips={dashboard.trips}
                    todayDateIst={dashboard.summary.todayDateIst}
                    selectedTripId={selectedTrip?.id ?? ''}
                    onSelectTripAndNavigate={handleSelectTripAndNavigate}
                  />
                )}

              {activeSection === DriverNavSection.TripDetails &&
                isModuleAllowed(
                  DatabaseStaffRole.Driver,
                  authProfile?.approvedModules,
                  DriverNavSection.TripDetails
                ) && (
                  <DriverTripDetailsSection
                    trips={dashboard.trips}
                    selectedTrip={selectedTrip}
                    todayDateIst={dashboard.summary.todayDateIst}
                    gpsDisplayState={gpsDisplayState}
                    gpsPermissionState={gpsPermissionState}
                    isTripActionBusy={isTripActionBusy}
                    onSelectTrip={setSelectedTripId}
                    onStartTrip={(tripId) => void handleStartTrip(tripId)}
                    onCompleteTrip={(tripId) => void handleCompleteTrip(tripId)}
                    onCheckGpsPermission={handleCheckGpsPermission}
                    onNavigate={handleNavigate}
                  />
                )}

              {activeSection === DriverNavSection.LiveGps &&
                isModuleAllowed(
                  DatabaseStaffRole.Driver,
                  authProfile?.approvedModules,
                  DriverNavSection.LiveGps
                ) && (
                  <DriverLiveGpsSection
                    trips={dashboard.trips}
                    selectedTrip={selectedTrip}
                    liveGpsSchemaAvailable={dashboard.liveGpsSchemaAvailable}
                    isOnline={isOnline}
                    isBroadcasting={isBroadcasting}
                    broadcastingTripId={broadcastingTripId}
                    gpsDisplayState={gpsDisplayState}
                    lastSuccessfulUpdateIso={lastSuccessfulUpdateIso}
                    gpsStatusText={gpsStatusText}
                    gpsError={gpsError}
                    gpsConflict={gpsConflict}
                    onSelectTrip={setSelectedTripId}
                    onStartSharing={(trip, takeOver) => void startGpsSharing(trip, takeOver)}
                    onStopSharing={() => void stopGpsSharing(true)}
                  />
                )}

              {activeSection === DriverNavSection.VehicleInspection &&
                isModuleAllowed(
                  DatabaseStaffRole.Driver,
                  authProfile?.approvedModules,
                  DriverNavSection.VehicleInspection
                ) && (
                  <DriverInspectionSection
                    trips={dashboard.trips}
                    selectedTrip={selectedTrip}
                    inspectionSchemaAvailable={dashboard.inspectionSchemaAvailable}
                    onSelectTrip={setSelectedTripId}
                    onInspectionSubmitted={() => loadDashboard(true)}
                    onReportProblemWithContext={(prefill) => {
                      setIncidentPrefill(prefill);
                      handleNavigate(DriverNavSection.ReportProblem);
                    }}
                    onNavigate={handleNavigate}
                  />
                )}

              {activeSection === DriverNavSection.ReportProblem &&
                isModuleAllowed(
                  DatabaseStaffRole.Driver,
                  authProfile?.approvedModules,
                  DriverNavSection.ReportProblem
                ) && (
                  <DriverIncidentsSection
                    trips={dashboard.trips}
                    selectedTrip={selectedTrip}
                    depotName={dashboard.profile.depotName}
                    photoStorageAvailable={dashboard.photoStorageAvailable}
                    prefillDescription={incidentPrefill}
                    onIncidentCreated={() => {
                      setIncidentPrefill('');
                      void loadDashboard(true);
                    }}
                  />
                )}

              {activeSection === DriverNavSection.RouteInfo &&
                isModuleAllowed(
                  DatabaseStaffRole.Driver,
                  authProfile?.approvedModules,
                  DriverNavSection.RouteInfo
                ) && (
                  <DriverRouteInfoSection
                    trips={dashboard.trips}
                    selectedTrip={selectedTrip}
                    onSelectTrip={setSelectedTripId}
                  />
                )}

              {activeSection === DriverNavSection.Notifications &&
                isModuleAllowed(
                  DatabaseStaffRole.Driver,
                  authProfile?.approvedModules,
                  DriverNavSection.Notifications
                ) && (
                  <DriverNotificationsSection
                    onUnreadCountChanged={(count) => setUnreadCount(count)}
                  />
                )}

              {activeSection === DriverNavSection.Profile &&
                isModuleAllowed(
                  DatabaseStaffRole.Driver,
                  authProfile?.approvedModules,
                  DriverNavSection.Profile
                ) && (
                  <DriverProfileSection
                    profile={dashboard.profile}
                    onProfileUpdated={async () => {
                      await refreshProfile();
                      await loadDashboard(true);
                    }}
                  />
                )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (< lg) */}
      {(() => {
        const bottomTabs = [
          { id: DriverNavSection.Dashboard, label: 'Home', icon: LayoutDashboard },
          { id: DriverNavSection.MyTrips, label: 'Trips', icon: RouteIcon },
          { id: DriverNavSection.LiveGps, label: 'Live GPS', icon: Radio },
          { id: DriverNavSection.VehicleInspection, label: 'Inspect', icon: ClipboardCheck },
        ].filter((tab) =>
          isModuleAllowed(DatabaseStaffRole.Driver, authProfile?.approvedModules, tab.id)
        );
        const gridClass = BOTTOM_BAR_GRID_CLASSES[bottomTabs.length + 1] ?? 'grid-cols-5';
        return (
          <nav
            aria-label="Mobile Bottom Navigation"
            className={`fixed inset-x-0 bottom-0 z-30 grid h-16 ${gridClass} border-t border-slate-200 bg-white lg:hidden`}
          >
            {bottomTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleNavigate(tab.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                    isActive ? 'bg-blue-50/70 text-navy-900' : 'text-slate-600'
                  }`}
                >
                  <Icon className={`h-5 w-5 ${isActive ? 'text-navy-900' : 'text-slate-500'}`} />
                  <span>{tab.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-600"
            >
              <Menu className="h-5 w-5 text-slate-500" />
              <span>More</span>
              {canViewNotifications && unreadCount > 0 && (
                <span className="absolute right-3 top-1.5 rounded bg-navy-900 px-1 font-mono text-[10px] font-bold text-white">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
          </nav>
        );
      })()}
    </div>
  );
}
