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
  completeConductorTrip,
  fetchConductorDashboard,
  markConductorBusStandEvent,
  publishConductorGpsPing,
  startConductorTrip,
} from '../../services/conductorService';
import { subscribeToLiveTrackingUpdates } from '../../services/liveTrackingService';
import {
  ConductorAssignedTrip,
  ConductorDashboardPayload,
  ConductorGpsConflictError,
  ConductorNavSection,
} from '../../types/conductor';
import { ConductorHomeSection } from '../../components/conductor/ConductorHomeSection';
import { ConductorTripsSection } from '../../components/conductor/ConductorTripsSection';
import { ConductorTripDetailsSection } from '../../components/conductor/ConductorTripDetailsSection';
import { ConductorLiveLocationSection } from '../../components/conductor/ConductorLiveLocationSection';
import { ConductorBoardingSection } from '../../components/conductor/ConductorBoardingSection';
import { ConductorBusStandsSection } from '../../components/conductor/ConductorBusStandsSection';
import { ConductorIncidentsSection } from '../../components/conductor/ConductorIncidentsSection';
import { ConductorNotificationsSection } from '../../components/conductor/ConductorNotificationsSection';
import { ConductorProfileSection } from '../../components/conductor/ConductorProfileSection';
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

interface NavItemConfig {
  id: ConductorNavSection;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}

const CONDUCTOR_NAV_ITEMS: NavItemConfig[] = [
  {
    id: ConductorNavSection.Dashboard,
    label: 'Dashboard',
    shortLabel: 'Home',
    icon: LayoutDashboard,
  },
  {
    id: ConductorNavSection.MyTrips,
    label: 'My Trips',
    shortLabel: 'My Trips',
    icon: RouteIcon,
  },
  {
    id: ConductorNavSection.TripDetails,
    label: 'Trip Details',
    shortLabel: 'Details',
    icon: FileText,
  },
  {
    id: ConductorNavSection.LiveLocation,
    label: 'Live Location',
    shortLabel: 'Live GPS',
    icon: Radio,
  },
  {
    id: ConductorNavSection.PassengerBoarding,
    label: 'Passenger Boarding',
    shortLabel: 'Boarding',
    icon: ClipboardCheck,
  },
  {
    id: ConductorNavSection.BusStands,
    label: 'Bus Stands',
    shortLabel: 'Stands',
    icon: MapPin,
  },
  {
    id: ConductorNavSection.ReportIssue,
    label: 'Report Issue',
    shortLabel: 'Report',
    icon: ShieldAlert,
  },
  {
    id: ConductorNavSection.Notifications,
    label: 'Notifications',
    shortLabel: 'Alerts',
    icon: Bell,
  },
  {
    id: ConductorNavSection.Profile,
    label: 'My Profile',
    shortLabel: 'Profile',
    icon: UserCircle,
  },
];

function pickDefaultTrip(
  trips: ConductorAssignedTrip[],
  todayDateIst: string
): ConductorAssignedTrip | null {
  if (trips.length === 0) {
    return null;
  }
  const activeTrip = trips.find((t) =>
    ['boarding', 'departed', 'in_transit', 'delayed'].includes(t.tripStatus)
  );
  if (activeTrip) {
    return activeTrip;
  }
  const todayScheduled = trips.find(
    (t) => t.journeyDate === todayDateIst && t.tripStatus === 'scheduled'
  );
  if (todayScheduled) {
    return todayScheduled;
  }
  const anyToday = trips.find((t) => t.journeyDate === todayDateIst);
  if (anyToday) {
    return anyToday;
  }
  const upcoming = trips.find(
    (t) => t.journeyDate > todayDateIst && t.tripStatus !== 'cancelled'
  );
  return upcoming ?? trips[0];
}

export function ConductorDashboardPage() {
  const navigate = useNavigate();
  const { profile: authProfile, signOut, refreshProfile, isSubmitting } = useStaffAuth();

  const [activeSection, setActiveSection] = useState<ConductorNavSection>(
    ConductorNavSection.Dashboard
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [dashboard, setDashboard] = useState<ConductorDashboardPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedTripId, setSelectedTripId] = useState<string>('');
  const [unreadCount, setUnreadCount] = useState<number>(0);

  const [isTripActionBusy, setIsTripActionBusy] = useState(false);
  const [busyStopId, setBusyStopId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Persistent Live GPS sharing state (kept across section switches)
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [broadcastingTripId, setBroadcastingTripId] = useState<string | null>(null);
  const [gpsStatusText, setGpsStatusText] = useState<string | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsConflict, setGpsConflict] = useState<ConductorGpsConflictError | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const lastPublishAtRef = useRef<number>(0);
  const lastCoordsRef = useRef<{ lat: number; lng: number; accuracy: number | null } | null>(
    null
  );
  const broadcastingTripIdRef = useRef<string | null>(null);
  const takeOverSourceRef = useRef<boolean>(false);

  const loadDashboard = useCallback(async (silent = false) => {
    if (silent) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setLoadError(null);

    try {
      const payload = await fetchConductorDashboard();
      setDashboard(payload);
      setUnreadCount(payload.summary.unreadNotifications);
      setSelectedTripId((prev) => {
        if (prev && payload.trips.some((t) => t.id === prev)) {
          return prev;
        }
        return pickDefaultTrip(payload.trips, payload.summary.todayDateIst)?.id ?? '';
      });
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to load Conductor Dashboard data.'
      );
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard(false);
  }, [loadDashboard]);

  // Network online/offline monitoring for live GPS sharing
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => {
      setIsOnline(false);
      if (broadcastingTripIdRef.current) {
        setGpsError(
          'Internet connection lost. Live location updates will resume automatically when back online.'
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

  // Realtime subscription to bus_live_locations and trip_stop_events for assigned trips
  useEffect(() => {
    if (!dashboard || dashboard.trips.length === 0 || !dashboard.liveGpsSchemaAvailable) {
      return;
    }

    const tripIds = dashboard.trips.map((t) => t.id);
    const unsubscribe = subscribeToLiveTrackingUpdates({
      channelName: `conductor-trips-${dashboard.profile.id}`,
      depotId: dashboard.profile.depotId,
      tripIds,
      onGpsUpdate: (liveRow) => {
        setDashboard((prev) => {
          if (!prev) {
            return prev;
          }
          return {
            ...prev,
            trips: prev.trips.map((trip) =>
              trip.id === liveRow.trip_id
                ? { ...trip, liveLocation: liveRow }
                : trip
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

    if (sendStopSignal && activeTripId && typeof navigator !== 'undefined' && navigator.onLine) {
      try {
        const res = await publishConductorGpsPing({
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
        // Non-blocking cleanup on stop
      }
    }

    setGpsStatusText('Location sharing stopped.');
  }, []);

  // Ensure GPS watch is cleared if page unmounts
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, []);

  const startGpsSharing = useCallback(
    async (trip: ConductorAssignedTrip, takeOverSource = false) => {
      setGpsError(null);
      setGpsConflict(null);

      if (!trip.busId) {
        setGpsError('No verified bus is assigned to this trip yet.');
        return;
      }
      if (trip.tripStatus === 'completed' || trip.tripStatus === 'cancelled') {
        setGpsError('Live GPS cannot be shared for completed or cancelled trips.');
        return;
      }
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setGpsError(
          'Geolocation is not supported on this device or browser. Live location unavailable.'
        );
        return;
      }

      // Stop any previous watcher before starting a new one
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }

      broadcastingTripIdRef.current = trip.id;
      takeOverSourceRef.current = takeOverSource;
      lastPublishAtRef.current = 0;
      setIsBroadcasting(true);
      setBroadcastingTripId(trip.id);
      setGpsStatusText('Acquiring live GPS fix from your device...');

      const watchId = navigator.geolocation.watchPosition(
        async (position) => {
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
            setGpsError('Device is offline. Waiting for internet connection to publish GPS.');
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

            const result = await publishConductorGpsPing({
              tripId: trip.id,
              latitude,
              longitude,
              accuracyMeters: Number.isFinite(accuracy) ? Number(accuracy.toFixed(1)) : null,
              speedKmph,
              headingDeg,
              gpsRecordedAt: new Date(position.timestamp || Date.now()).toISOString(),
              trackingState: 'active',
              takeOverSource: takeOverSourceRef.current,
            });

            if (!result.ok) {
              // Driver is actively broadcasting — pause and ask conductor to confirm takeover
              if (watchIdRef.current !== null && navigator.geolocation) {
                navigator.geolocation.clearWatch(watchIdRef.current);
                watchIdRef.current = null;
              }
              broadcastingTripIdRef.current = null;
              setIsBroadcasting(false);
              setBroadcastingTripId(null);
              setGpsConflict(result.conflict);
              setGpsStatusText(null);
              return;
            }

            setGpsError(null);
            setGpsConflict(null);
            setGpsStatusText(
              `Live coordinates published at ${new Date().toLocaleTimeString('en-IN', {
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
            setGpsError(
              err instanceof Error
                ? err.message
                : 'Unable to publish live bus location right now.'
            );
          }
        },
        (geoErr) => {
          if (geoErr.code === geoErr.PERMISSION_DENIED) {
            setGpsError(
              'Location permission was denied. Please enable GPS permission in your browser settings and try again.'
            );
            void stopGpsSharing(false);
          } else if (geoErr.code === geoErr.POSITION_UNAVAILABLE) {
            setGpsError(
              'GPS signal is currently unavailable. Move to an open area and ensure device Location is turned on.'
            );
          } else {
            setGpsError(
              'GPS fix timed out. Retrying automatically while location sharing remains active.'
            );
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

  const selectedTrip = useMemo(() => {
    if (!dashboard) return null;
    return (
      dashboard.trips.find((t) => t.id === selectedTripId) ??
      pickDefaultTrip(dashboard.trips, dashboard.summary.todayDateIst)
    );
  }, [dashboard, selectedTripId]);

  const activeTripForHome = useMemo(() => {
    if (!dashboard) return null;
    return pickDefaultTrip(dashboard.trips, dashboard.summary.todayDateIst);
  }, [dashboard]);

  const allowedConductorModules = useMemo(() => {
    if (!authProfile?.approvedModules) return null;
    return resolveEffectiveApprovedModules(
      DatabaseStaffRole.Conductor,
      authProfile.approvedModules
    );
  }, [authProfile?.approvedModules]);

  const visibleNavItems = useMemo(() => {
    if (!allowedConductorModules) return CONDUCTOR_NAV_ITEMS;
    return CONDUCTOR_NAV_ITEMS.filter((item) => allowedConductorModules.includes(item.id));
  }, [allowedConductorModules]);

  const canUseLiveLocation = isModuleAllowed(
    DatabaseStaffRole.Conductor,
    authProfile?.approvedModules,
    ConductorNavSection.LiveLocation
  );
  const canViewNotifications = isModuleAllowed(
    DatabaseStaffRole.Conductor,
    authProfile?.approvedModules,
    ConductorNavSection.Notifications
  );

  useEffect(() => {
    if (
      visibleNavItems.length > 0 &&
      !visibleNavItems.some((item) => item.id === activeSection)
    ) {
      setActiveSection(visibleNavItems[0].id);
    }
  }, [visibleNavItems, activeSection]);

  function handleNavigate(section: ConductorNavSection) {
    if (!isModuleAllowed(DatabaseStaffRole.Conductor, authProfile?.approvedModules, section)) {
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

  function handleSelectTripAndNavigate(tripId: string, section: ConductorNavSection) {
    setSelectedTripId(tripId);
    handleNavigate(section);
  }

  async function handleStartTrip(tripId: string) {
    setIsTripActionBusy(true);
    setFeedback(null);
    try {
      const res = await startConductorTrip(tripId);
      setFeedback({ type: 'success', text: res.message });
      await loadDashboard(true);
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
      const res = await completeConductorTrip(tripId);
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

  async function handleMarkStopEvent(
    tripId: string,
    routeStopId: string,
    eventType: 'arrived' | 'departed'
  ) {
    setBusyStopId(routeStopId);
    setFeedback(null);
    try {
      const res = await markConductorBusStandEvent(tripId, routeStopId, eventType);
      setFeedback({ type: 'success', text: res.message });
      await loadDashboard(true);
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to record bus stand event.',
      });
    } finally {
      setBusyStopId(null);
    }
  }

  async function handleLogout() {
    if (broadcastingTripIdRef.current) {
      await stopGpsSharing(true);
    }
    await signOut();
    navigate('/staff/login', { replace: true });
  }

  const conductorName =
    dashboard?.profile.fullName ?? authProfile?.fullName ?? 'MSRTC Conductor';
  const conductorStaffId =
    dashboard?.profile.employeeCode ?? authProfile?.employeeCode ?? '—';
  const depotName =
    dashboard?.profile.depotName ?? authProfile?.depotName ?? 'Assigned Depot';

  const currentNavLabel =
    CONDUCTOR_NAV_ITEMS.find((item) => item.id === activeSection)?.label ?? 'Dashboard';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Left Sidebar (lg+) */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col bg-navy-900 text-white border-r border-navy-800">
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-navy-900">
            <Bus className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight text-white">
              Where Is My Lal Pari
            </p>
            <p className="truncate text-xs text-blue-200">
              MSRTC Conductor Portal
            </p>
          </div>
        </div>

        <div className="border-b border-white/10 px-5 py-3.5 bg-navy-950/40">
          <p className="truncate text-sm font-semibold text-white">{conductorName}</p>
          <p className="mt-0.5 truncate text-xs text-blue-200">
            ID: <span className="font-mono font-semibold text-white">{conductorStaffId}</span>
          </p>
          <p className="mt-0.5 truncate text-xs text-slate-300">{depotName}</p>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Conductor Navigation">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            const showUnread = item.id === ConductorNavSection.Notifications && unreadCount > 0;
            const showGpsActive = item.id === ConductorNavSection.LiveLocation && isBroadcasting;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex w-full min-h-11 items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                  isActive
                    ? 'bg-white text-navy-900'
                    : 'text-blue-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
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
                        : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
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
            className="flex w-full min-h-11 items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-700 hover:border-red-600 disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" />
            Logout
          </button>
        </div>
      </aside>

      {/* Mobile Compact Header (< lg) */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-navy-800 bg-navy-900 px-3 text-white lg:hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open conductor menu"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/10"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold leading-tight">{currentNavLabel}</p>
            <p className="truncate text-[11px] text-blue-200 leading-tight">
              {conductorStaffId} · {depotName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isBroadcasting && canUseLiveLocation && (
            <button
              type="button"
              onClick={() => handleNavigate(ConductorNavSection.LiveLocation)}
              className="rounded border border-emerald-400/50 bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white"
            >
              GPS ON
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadDashboard(true)}
            disabled={isRefreshing}
            aria-label="Refresh dashboard"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-blue-100 hover:bg-white/10 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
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
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-navy-900">
                  <Bus className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">Conductor Portal</p>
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
              <p className="truncate text-sm font-semibold text-white">{conductorName}</p>
              <p className="truncate text-xs text-blue-200">
                Staff ID: <span className="font-mono font-semibold text-white">{conductorStaffId}</span>
              </p>
              <p className="truncate text-xs text-slate-300">{depotName}</p>
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1" aria-label="Mobile Conductor Menu">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                const showUnread =
                  item.id === ConductorNavSection.Notifications && unreadCount > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`flex w-full min-h-11 items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-left text-sm font-semibold ${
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
                className="flex w-full min-h-11 items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 hover:border-red-600 disabled:opacity-50"
              >
                <LogOut className="h-4 w-4" />
                Logout
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Container */}
      <div className="lg:pl-64">
        {/* Desktop Top Utility Strip */}
        <div className="hidden lg:flex lg:items-center lg:justify-between border-b border-slate-200 bg-white px-8 py-3.5">
          <div>
            <p className="text-xs font-semibold text-slate-500">
              MSRTC Official Staff Portal · Conductor Operations
            </p>
            <p className="text-sm font-bold text-navy-900">{currentNavLabel}</p>
          </div>
          <div className="flex items-center gap-3">
            {isBroadcasting && canUseLiveLocation && (
              <button
                type="button"
                onClick={() => handleNavigate(ConductorNavSection.LiveLocation)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
              >
                <Radio className="h-3.5 w-3.5" />
                Live GPS Sharing Active
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadDashboard(true)}
              disabled={isRefreshing}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              Refresh Data
            </button>
          </div>
        </div>

        <main className="mx-auto max-w-6xl px-4 py-5 pb-24 sm:px-6 lg:px-8 lg:py-7 lg:pb-10">
          <div className="mb-4">
            <RestrictedAccessNotice
              roleCode={DatabaseStaffRole.Conductor}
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

          {/* Migration Advisory Banner (only when optional schema tables are pending) */}
          {dashboard && dashboard.migrationWarnings.length > 0 && (
            <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              <p className="font-semibold">Database Integration Notice</p>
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
                Loading your assigned MSRTC conductor duties...
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Verifying conductor profile, depot assignment, and daily trips.
              </p>
            </div>
          ) : loadError || !dashboard ? (
            <div className="rounded-xl border border-red-200 bg-white p-6 text-center">
              <AlertTriangle className="mx-auto h-8 w-8 text-red-600" />
              <h1 className="mt-3 text-lg font-bold text-navy-900">
                Unable to Load Conductor Dashboard
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                {loadError ?? 'The conductor workspace could not be initialized.'}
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
              {activeSection === ConductorNavSection.Dashboard &&
                isModuleAllowed(
                  DatabaseStaffRole.Conductor,
                  authProfile?.approvedModules,
                  ConductorNavSection.Dashboard
                ) && (
                  <ConductorHomeSection
                    data={dashboard}
                    activeTrip={activeTripForHome}
                    isTripActionBusy={isTripActionBusy}
                    onSelectTripAndNavigate={handleSelectTripAndNavigate}
                    onStartTrip={(tripId) => void handleStartTrip(tripId)}
                    onNavigate={handleNavigate}
                  />
                )}

              {activeSection === ConductorNavSection.MyTrips &&
                isModuleAllowed(
                  DatabaseStaffRole.Conductor,
                  authProfile?.approvedModules,
                  ConductorNavSection.MyTrips
                ) && (
                  <ConductorTripsSection
                    trips={dashboard.trips}
                    todayDateIst={dashboard.summary.todayDateIst}
                    selectedTripId={selectedTrip?.id ?? ''}
                    onSelectTripAndNavigate={handleSelectTripAndNavigate}
                  />
                )}

              {activeSection === ConductorNavSection.TripDetails &&
                isModuleAllowed(
                  DatabaseStaffRole.Conductor,
                  authProfile?.approvedModules,
                  ConductorNavSection.TripDetails
                ) && (
                  <ConductorTripDetailsSection
                    trips={dashboard.trips}
                    selectedTrip={selectedTrip}
                    todayDateIst={dashboard.summary.todayDateIst}
                    bookingIntegrationAvailable={dashboard.bookingIntegrationAvailable}
                    liveGpsSchemaAvailable={dashboard.liveGpsSchemaAvailable}
                    isTripActionBusy={isTripActionBusy}
                    busyStopId={busyStopId}
                    onSelectTrip={setSelectedTripId}
                    onStartTrip={(tripId) => void handleStartTrip(tripId)}
                    onCompleteTrip={(tripId) => void handleCompleteTrip(tripId)}
                    onMarkStopEvent={(tripId, stopId, eventType) =>
                      void handleMarkStopEvent(tripId, stopId, eventType)
                    }
                    onNavigate={handleNavigate}
                  />
                )}

              {activeSection === ConductorNavSection.LiveLocation &&
                isModuleAllowed(
                  DatabaseStaffRole.Conductor,
                  authProfile?.approvedModules,
                  ConductorNavSection.LiveLocation
                ) && (
                  <ConductorLiveLocationSection
                    trips={dashboard.trips}
                    selectedTrip={selectedTrip}
                    liveGpsSchemaAvailable={dashboard.liveGpsSchemaAvailable}
                    isOnline={isOnline}
                    isBroadcasting={isBroadcasting}
                    broadcastingTripId={broadcastingTripId}
                    gpsStatusText={gpsStatusText}
                    gpsError={gpsError}
                    gpsConflict={gpsConflict}
                    onSelectTrip={setSelectedTripId}
                    onStartSharing={(trip, takeOver) => void startGpsSharing(trip, takeOver)}
                    onStopSharing={() => void stopGpsSharing(true)}
                  />
                )}

              {activeSection === ConductorNavSection.PassengerBoarding &&
                isModuleAllowed(
                  DatabaseStaffRole.Conductor,
                  authProfile?.approvedModules,
                  ConductorNavSection.PassengerBoarding
                ) && (
                  <ConductorBoardingSection
                    trips={dashboard.trips}
                    selectedTrip={selectedTrip}
                    onSelectTrip={setSelectedTripId}
                    onBoardingCountChanged={() => void loadDashboard(true)}
                  />
                )}

              {activeSection === ConductorNavSection.BusStands &&
                isModuleAllowed(
                  DatabaseStaffRole.Conductor,
                  authProfile?.approvedModules,
                  ConductorNavSection.BusStands
                ) && (
                  <ConductorBusStandsSection
                    trips={dashboard.trips}
                    selectedTrip={selectedTrip}
                    liveGpsSchemaAvailable={dashboard.liveGpsSchemaAvailable}
                    busyStopId={busyStopId}
                    onSelectTrip={setSelectedTripId}
                    onMarkStopEvent={(tripId, stopId, eventType) =>
                      void handleMarkStopEvent(tripId, stopId, eventType)
                    }
                  />
                )}

              {activeSection === ConductorNavSection.ReportIssue &&
                isModuleAllowed(
                  DatabaseStaffRole.Conductor,
                  authProfile?.approvedModules,
                  ConductorNavSection.ReportIssue
                ) && (
                  <ConductorIncidentsSection
                    trips={dashboard.trips}
                    selectedTrip={selectedTrip}
                    depotName={dashboard.profile.depotName}
                    onIncidentCreated={() => void loadDashboard(true)}
                  />
                )}

              {activeSection === ConductorNavSection.Notifications &&
                isModuleAllowed(
                  DatabaseStaffRole.Conductor,
                  authProfile?.approvedModules,
                  ConductorNavSection.Notifications
                ) && (
                  <ConductorNotificationsSection
                    onUnreadCountChanged={(count) => setUnreadCount(count)}
                  />
                )}

              {activeSection === ConductorNavSection.Profile &&
                isModuleAllowed(
                  DatabaseStaffRole.Conductor,
                  authProfile?.approvedModules,
                  ConductorNavSection.Profile
                ) && (
                  <ConductorProfileSection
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
          {
            id: ConductorNavSection.Dashboard,
            label: 'Home',
            icon: LayoutDashboard,
          },
          {
            id: ConductorNavSection.MyTrips,
            label: 'Trips',
            icon: RouteIcon,
          },
          {
            id: ConductorNavSection.LiveLocation,
            label: 'Live GPS',
            icon: Radio,
          },
          {
            id: ConductorNavSection.PassengerBoarding,
            label: 'Boarding',
            icon: ClipboardCheck,
          },
        ].filter((tab) =>
          isModuleAllowed(DatabaseStaffRole.Conductor, authProfile?.approvedModules, tab.id)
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
                    isActive ? 'text-navy-900 bg-blue-50/70' : 'text-slate-600'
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
