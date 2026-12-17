import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bus,
  Calendar,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  MapPin,
  Navigation,
  Radio,
  RefreshCw,
  Search,
  Ticket,
  X,
  XCircle,
} from 'lucide-react';
import {
  ConfigurableCancellationRule,
  PassengerBookingRecord,
} from '../../types/booking';
import { LiveTripEtaEvaluation } from '../../types/liveEta';
import {
  cancelPassengerBooking,
  fetchBookedTripLiveTracking,
  getSessionRememberedBookings,
  lookupPassengerBookings,
  rememberSessionBooking,
} from '../../services/bookingService';
import {
  DEFAULT_CONFIGURABLE_CANCELLATION_RULES,
  evaluateConfigurableCancellation,
} from '../../services/seatLayoutEngine';
import {
  evaluateTripLiveEta,
  LIVE_LOCATION_UNAVAILABLE_MESSAGE,
} from '../../services/liveEtaEngine';
import { DigitalTicketCard } from '../../components/booking/DigitalTicketCard';
import { RouteProgressTimeline } from '../../components/live/RouteProgressTimeline';
import { formatDateTime, formatTimeOnly } from '../../components/corporation/corporationUi';
import {
  PassengerTranslationKey,
  translateBookingStatus,
  translateDelayMinutesSummary,
  translateDelayStatus,
  usePassengerTranslation,
} from '../../i18n';

type BookingTab = 'upcoming' | 'completed' | 'cancelled';

function classifyBookingTab(booking: PassengerBookingRecord): BookingTab {
  if (booking.bookingStatus === 'cancelled' || booking.bookingStatus === 'expired') {
    return 'cancelled';
  }
  if (booking.bookingStatus === 'completed' || booking.tripStatus === 'completed') {
    return 'completed';
  }
  const depMs = Date.parse(booking.scheduledDeparture);
  if (Number.isFinite(depMs) && depMs < Date.now() - 12 * 3_600_000) {
    return 'completed';
  }
  return 'upcoming';
}

export function MyBookingsPage() {
  const [searchParams] = useSearchParams();
  const { language, t, localizeStand } = usePassengerTranslation();

  const [pnrInput, setPnrInput] = useState(() => searchParams.get('pnr') ?? '');
  const [mobileInput, setMobileInput] = useState('');
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupErrorKey, setLookupErrorKey] = useState<PassengerTranslationKey | null>(
    null
  );
  const [schemaPending, setSchemaPending] = useState(false);

  const [bookings, setBookings] = useState<PassengerBookingRecord[]>(() =>
    getSessionRememberedBookings()
  );
  const [cancellationRules, setCancellationRules] = useState<
    ConfigurableCancellationRule[]
  >(DEFAULT_CONFIGURABLE_CANCELLATION_RULES);
  const [activeTab, setActiveTab] = useState<BookingTab>('upcoming');

  // Digital Ticket modal
  const [ticketModalBooking, setTicketModalBooking] =
    useState<PassengerBookingRecord | null>(null);

  // Cancellation modal
  const [cancelModalBooking, setCancelModalBooking] =
    useState<PassengerBookingRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Live Tracking panel strictly for one booked trip
  const [trackedBooking, setTrackedBooking] = useState<PassengerBookingRecord | null>(
    null
  );
  const [liveEvaluation, setLiveEvaluation] = useState<LiveTripEtaEvaluation | null>(
    null
  );
  const [isLoadingTracking, setIsLoadingTracking] = useState(false);
  const [trackingError, setTrackingError] = useState<string | null>(null);

  const loadBookedTripLiveTracking = useCallback(
    async (booking: PassengerBookingRecord) => {
      setTrackedBooking(booking);
      setIsLoadingTracking(true);
      setTrackingError(null);
      setLiveEvaluation(null);

      try {
        const tripPayload = await fetchBookedTripLiveTracking({
          pnrNumber: booking.pnrNumber,
          contactMobile: booking.contactMobile,
        });
        const evaluated = evaluateTripLiveEta(tripPayload, Date.now());
        setLiveEvaluation(evaluated);
      } catch (err) {
        setTrackingError(
          err instanceof Error ? err.message : t('search.errLoadFailed')
        );
      } finally {
        setIsLoadingTracking(false);
      }
    },
    [t]
  );

  const autoTrackedPnrRef = useRef<string | null>(null);

  // If navigated directly with ?pnr=...&track=1 and booking is in session memory, auto-open tracking once
  useEffect(() => {
    const pnr = searchParams.get('pnr');
    const shouldTrack = searchParams.get('track') === '1';
    const normalizedPnr = pnr ? pnr.trim().toUpperCase() : '';
    if (normalizedPnr && shouldTrack && autoTrackedPnrRef.current !== normalizedPnr) {
      const match = bookings.find(
        (b) => b.pnrNumber.toUpperCase() === normalizedPnr
      );
      if (match && match.bookingStatus === 'confirmed') {
        autoTrackedPnrRef.current = normalizedPnr;
        void loadBookedTripLiveTracking(match);
      }
    }
  }, [searchParams, bookings, loadBookedTripLiveTracking]);

  async function handleLookupSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleanPnr = pnrInput.trim().toUpperCase();
    const cleanMobile = mobileInput.replace(/\D/g, '');

    if (!cleanPnr || cleanPnr.length < 6) {
      setLookupError(null);
      setLookupErrorKey('myBookings.errInvalidPnr');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(cleanMobile)) {
      setLookupError(null);
      setLookupErrorKey('myBookings.errInvalidMobile');
      return;
    }

    setLookupError(null);
    setLookupErrorKey(null);
    setSchemaPending(false);
    setIsLookingUp(true);

    try {
      const res = await lookupPassengerBookings({
        pnrNumber: cleanPnr,
        contactMobile: cleanMobile,
      });
      setSchemaPending(res.schemaPending);
      if (res.cancellationRules.length > 0) {
        setCancellationRules(res.cancellationRules);
      }
      if (res.bookings.length === 0) {
        setLookupError(null);
        setLookupErrorKey('myBookings.errNotFound');
        return;
      }

      // Merge looked-up bookings into state & in-memory session cache
      setBookings((prev) => {
        const byId = new Map(prev.map((b) => [b.id, b]));
        for (const item of res.bookings) {
          byId.set(item.id, item);
          rememberSessionBooking(item);
        }
        return Array.from(byId.values()).sort(
          (a, b) => Date.parse(b.bookedAt) - Date.parse(a.bookedAt)
        );
      });

      const firstTab = classifyBookingTab(res.bookings[0]);
      setActiveTab(firstTab);
    } catch (err) {
      if (err instanceof Error && err.message) {
        setLookupError(err.message);
        setLookupErrorKey(null);
      } else {
        setLookupError(null);
        setLookupErrorKey('search.errLoadFailed');
      }
    } finally {
      setIsLookingUp(false);
    }
  }

  const categorizedBookings = useMemo(() => {
    const grouped: Record<BookingTab, PassengerBookingRecord[]> = {
      upcoming: [],
      completed: [],
      cancelled: [],
    };
    for (const b of bookings) {
      grouped[classifyBookingTab(b)].push(b);
    }
    return grouped;
  }, [bookings]);

  const cancelPreview = useMemo(() => {
    if (!cancelModalBooking) return null;
    return evaluateConfigurableCancellation({
      scheduledDepartureIso: cancelModalBooking.scheduledDeparture,
      totalPaidInr: cancelModalBooking.totalAmountInr,
      rules: cancellationRules,
    });
  }, [cancelModalBooking, cancellationRules]);

  async function handleConfirmCancellation() {
    if (!cancelModalBooking) return;
    setIsCancelling(true);
    setCancelError(null);

    try {
      const updated = await cancelPassengerBooking({
        pnrNumber: cancelModalBooking.pnrNumber,
        contactMobile: cancelModalBooking.contactMobile,
        reason: cancelReason.trim() || undefined,
      });
      rememberSessionBooking(updated);
      setBookings((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      if (trackedBooking?.id === updated.id) {
        setTrackedBooking(null);
        setLiveEvaluation(null);
      }
      setCancelModalBooking(null);
      setCancelReason('');
      setActiveTab('cancelled');
    } catch (err) {
      setCancelError(
        err instanceof Error ? err.message : t('search.errLoadFailed')
      );
    } finally {
      setIsCancelling(false);
    }
  }

  const tabDefinitions: Array<{ id: BookingTab; label: string; count: number }> = [
    {
      id: 'upcoming',
      label: t('myBookings.tabUpcoming'),
      count: categorizedBookings.upcoming.length,
    },
    {
      id: 'completed',
      label: t('myBookings.tabCompleted'),
      count: categorizedBookings.completed.length,
    },
    {
      id: 'cancelled',
      label: t('myBookings.tabCancelled'),
      count: categorizedBookings.cancelled.length,
    },
  ];
  const activeTabLabel =
    tabDefinitions.find((item) => item.id === activeTab)?.label ?? activeTab;

  const visibleBookings = categorizedBookings[activeTab];
  const displayedLookupError = lookupErrorKey ? t(lookupErrorKey) : lookupError;

  const localizedLivePublicMsg =
    liveEvaluation &&
    liveEvaluation.gpsValidation.publicMessage === LIVE_LOCATION_UNAVAILABLE_MESSAGE
      ? t('live.locationTemporarilyUnavailable')
      : liveEvaluation?.gpsValidation.publicMessage;

  const localizedLiveLocationLabel =
    liveEvaluation &&
    liveEvaluation.currentLocationLabel === LIVE_LOCATION_UNAVAILABLE_MESSAGE
      ? t('live.locationTemporarilyUnavailable')
      : localizeStand(liveEvaluation?.currentLocationLabel);

  return (
    <div className="bg-slate-50 pb-16">
      {/* Header Band */}
      <section className="bg-navy-900 py-10 text-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-200">
                {t('myBookings.eyebrow')}
              </p>
              <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-4xl">
                {t('myBookings.title')}
              </h1>
              <p className="mt-2 max-w-2xl text-sm text-slate-200 sm:text-base">
                {t('myBookings.subtitle')}
              </p>
            </div>
            <Link
              to="/book"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-navy-900 transition-colors hover:bg-blue-50"
            >
              <Ticket className="h-4 w-4" aria-hidden="true" />
              {t('myBookings.bookNew')}
            </Link>
          </div>
        </div>
      </section>

      <div className="mx-auto mt-8 max-w-6xl space-y-6 px-4 sm:px-6 lg:px-8">
        {/* Secure Booking Lookup Form */}
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-bold text-navy-900">
            {t('myBookings.lookupHeading')}
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            {t('myBookings.lookupSubheading')}
          </p>

          <form
            onSubmit={handleLookupSubmit}
            className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end"
          >
            <div className="md:col-span-5">
              <label
                htmlFor="lookup-pnr"
                className="block text-xs font-semibold text-navy-900"
              >
                {t('myBookings.pnrLabel')}
              </label>
              <input
                id="lookup-pnr"
                type="text"
                value={pnrInput}
                onChange={(e) => setPnrInput(e.target.value.toUpperCase())}
                placeholder={t('myBookings.pnrPlaceholder')}
                className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900"
              />
            </div>

            <div className="md:col-span-4">
              <label
                htmlFor="lookup-mobile"
                className="block text-xs font-semibold text-navy-900"
              >
                {t('myBookings.mobileLabel')}
              </label>
              <input
                id="lookup-mobile"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={mobileInput}
                onChange={(e) =>
                  setMobileInput(e.target.value.replace(/\D/g, '').slice(0, 10))
                }
                placeholder={t('pax.mobilePlaceholder')}
                className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 tabular-nums"
              />
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={isLookingUp}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-navy-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-60"
              >
                {isLookingUp ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="h-4 w-4" aria-hidden="true" />
                )}
                {isLookingUp ? t('myBookings.findingButton') : t('myBookings.findButton')}
              </button>
            </div>
          </form>

          {schemaPending && (
            <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 p-3.5 text-xs text-navy-900">
              {t('myBookings.schemaPending')}
            </div>
          )}

          {displayedLookupError && (
            <p role="alert" className="mt-3 text-xs font-medium text-red-700">
              {displayedLookupError}
            </p>
          )}
        </section>

        {/* Live GPS & Phase 8 ETA Panel Strictly for the Selected Booked Trip */}
        {trackedBooking && (
          <section
            aria-label={t('myBookings.liveTrackHeading', {
              pnr: trackedBooking.pnrNumber,
            })}
            className="overflow-hidden rounded-xl border-2 border-navy-800 bg-white"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 bg-navy-900 px-5 py-3.5 text-white">
              <div className="flex items-center gap-2">
                <Radio className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-bold">
                    {t('myBookings.liveTrackHeading', {
                      pnr: trackedBooking.pnrNumber,
                    })}
                  </h2>
                  <p className="text-xs text-blue-200">
                    {t('myBookings.liveTrackSubheading', {
                      tripCode: trackedBooking.tripCode,
                      route: trackedBooking.routeName,
                    })}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isLoadingTracking}
                  onClick={() => void loadBookedTripLiveTracking(trackedBooking)}
                  className="inline-flex min-h-8 items-center gap-1 rounded border border-blue-300/40 bg-navy-800 px-3 py-1 text-xs font-semibold text-white hover:bg-navy-700"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isLoadingTracking ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  {t('myBookings.refreshGps')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTrackedBooking(null);
                    setLiveEvaluation(null);
                    setTrackingError(null);
                  }}
                  aria-label={t('myBookings.closeTracking')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded border border-blue-300/40 bg-navy-800 text-white hover:bg-navy-700"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="p-5">
              {isLoadingTracking ? (
                <div className="flex items-center gap-2 text-sm text-slate-600">
                  <Loader2
                    className="h-4 w-4 animate-spin text-navy-800"
                    aria-hidden="true"
                  />
                  {t('myBookings.loadingTracking')}
                </div>
              ) : trackingError ? (
                <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{trackingError}</span>
                </div>
              ) : liveEvaluation ? (
                <div className="space-y-5">
                  {!liveEvaluation.gpsValidation.isValidLive && (
                    <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3.5 text-xs text-navy-900">
                      <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">{localizedLivePublicMsg}</p>
                        <p className="mt-0.5 text-slate-600">
                          {t('myBookings.scheduledFallbackNote')}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                      <p className="text-[11px] font-semibold uppercase text-slate-500">
                        {t('live.currentBusLocation')}
                      </p>
                      <p className="mt-1 flex items-start gap-1.5 text-sm font-bold text-navy-900">
                        <Navigation
                          className="mt-0.5 h-4 w-4 shrink-0 text-navy-700"
                          aria-hidden="true"
                        />
                        <span>{localizedLiveLocationLabel}</span>
                      </p>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                      <p className="text-[11px] font-semibold uppercase text-slate-500">
                        {t('myBookings.expectedAtBoarding')}
                      </p>
                      <p className="mt-1 text-base font-bold text-navy-900 tabular-nums">
                        {liveEvaluation.expectedBoardingArrivalTime
                          ? formatTimeOnly(liveEvaluation.expectedBoardingArrivalTime)
                          : t('common.unavailable')}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {localizeStand(trackedBooking.boardingStandName)}
                      </p>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                      <p className="text-[11px] font-semibold uppercase text-slate-500">
                        {t('myBookings.delayStatusLabel')}
                      </p>
                      <p className="mt-1 text-sm font-bold text-navy-900">
                        {translateDelayStatus(language, liveEvaluation.delayStatus)}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                        {translateDelayMinutesSummary(
                          language,
                          liveEvaluation.estimatedDelayMinutes,
                          liveEvaluation.delayStatus
                        )}
                      </p>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                      <p className="text-[11px] font-semibold uppercase text-slate-500">
                        {t('myBookings.tripStatusLastGps')}
                      </p>
                      <p className="mt-1 text-sm font-bold capitalize text-navy-900">
                        {liveEvaluation.tripStatus.replace('_', ' ')}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                        {liveEvaluation.lastGpsUpdateTime
                          ? formatDateTime(liveEvaluation.lastGpsUpdateTime)
                          : t('live.noGpsReceived')}
                      </p>
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-600">
                      {t('myBookings.liveRouteProgress')}
                    </h3>
                    <RouteProgressTimeline stops={liveEvaluation.routeProgress} />
                  </div>
                </div>
              ) : null}
            </div>
          </section>
        )}

        {/* Categorized Bookings Tabs */}
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 px-4 pt-3">
            {tabDefinitions.map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative px-4 py-2.5 text-sm font-semibold transition-colors ${
                    isSelected
                      ? 'text-navy-900'
                      : 'text-slate-600 hover:text-navy-900'
                  }`}
                >
                  {tab.label}{' '}
                  <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs tabular-nums text-slate-700">
                    {tab.count}
                  </span>
                  {isSelected && (
                    <span className="absolute inset-x-0 bottom-0 h-0.5 bg-navy-900" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="p-5">
            {visibleBookings.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center">
                <Ticket
                  className="mx-auto h-8 w-8 text-slate-400"
                  aria-hidden="true"
                />
                <p className="mt-2 text-sm font-semibold text-navy-900">
                  {t('myBookings.emptyTitle', { tab: activeTabLabel })}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  {t('myBookings.emptyDesc')}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {visibleBookings.map((booking) => {
                  const isConfirmed = booking.bookingStatus === 'confirmed';
                  const isTest =
                    booking.paymentMode === 'development_test' ||
                    booking.paymentStatus === 'test_paid';

                  return (
                    <article
                      key={booking.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/50 p-5"
                    >
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {/* Official PNR remains unchanged */}
                            <span className="font-mono text-sm font-bold text-navy-900">
                              {booking.pnrNumber}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-semibold ${
                                booking.bookingStatus === 'confirmed'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                                  : booking.bookingStatus === 'cancelled'
                                    ? 'border-red-200 bg-red-50 text-red-800'
                                    : 'border-slate-300 bg-white text-slate-700'
                              }`}
                            >
                              {booking.bookingStatus === 'confirmed' ? (
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              ) : booking.bookingStatus === 'cancelled' ? (
                                <XCircle className="h-3 w-3" aria-hidden="true" />
                              ) : (
                                <Clock className="h-3 w-3" aria-hidden="true" />
                              )}
                              {translateBookingStatus(language, booking.bookingStatus)}
                            </span>
                            {isTest && (
                              <span className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                                {t('myBookings.testModeBadge')}
                              </span>
                            )}
                          </div>

                          <p className="text-base font-bold text-navy-900">
                            {booking.routeName}{' '}
                            <span className="text-xs font-normal text-slate-600">
                              · {booking.depotName}
                            </span>
                          </p>

                          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-700">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Calendar
                                className="h-3.5 w-3.5 text-slate-500"
                                aria-hidden="true"
                              />
                              {booking.journeyDate} ·{' '}
                              {formatTimeOnly(booking.scheduledDeparture)}
                            </span>
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Bus
                                className="h-3.5 w-3.5 text-slate-500"
                                aria-hidden="true"
                              />
                              {booking.busRegistrationNumber ??
                                t('myBookings.busPending')}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <MapPin
                                className="h-3.5 w-3.5 text-slate-500"
                                aria-hidden="true"
                              />
                              {localizeStand(booking.boardingStandName)} →{' '}
                              {localizeStand(booking.droppingStandName)}
                            </span>
                            <span className="font-semibold text-navy-900 tabular-nums">
                              {t('myBookings.seatsInline', {
                                seats: booking.passengers
                                  .map((p) => p.seatNumber)
                                  .join(', '),
                              })}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setTicketModalBooking(booking)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-navy-800 bg-white px-3.5 py-1.5 text-xs font-semibold text-navy-900 transition-colors hover:bg-blue-50"
                          >
                            <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
                            {t('myBookings.btnDigitalTicket')}
                          </button>

                          {isConfirmed && activeTab === 'upcoming' && (
                            <button
                              type="button"
                              onClick={() => void loadBookedTripLiveTracking(booking)}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-navy-800"
                            >
                              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                              {t('myBookings.btnTrackLive')}
                            </button>
                          )}

                          {isConfirmed && activeTab === 'upcoming' && (
                            <button
                              type="button"
                              onClick={() => {
                                setCancelModalBooking(booking);
                                setCancelReason('');
                                setCancelError(null);
                              }}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-semibold text-red-800 transition-colors hover:bg-red-100"
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              {t('myBookings.btnCancel')}
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Digital Ticket Modal */}
      {ticketModalBooking && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('ticket.title')}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4"
        >
          <div className="relative my-8 w-full max-w-4xl">
            <button
              type="button"
              onClick={() => setTicketModalBooking(null)}
              aria-label={t('myBookings.closeTicketModal')}
              className="mb-2 ml-auto flex h-9 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-semibold text-navy-900 shadow-sm hover:bg-slate-100 print:hidden"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              {t('myBookings.closeTicketModal')}
            </button>
            <DigitalTicketCard
              booking={ticketModalBooking}
              onTrackLiveBus={(b) => {
                setTicketModalBooking(null);
                void loadBookedTripLiveTracking(b);
              }}
            />
          </div>
        </div>
      )}

      {/* Configurable Cancellation Modal */}
      {cancelModalBooking && cancelPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('myBookings.cancelDialogTitle', {
            pnr: cancelModalBooking.pnrNumber,
          })}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-base font-bold text-navy-900">
                  {t('myBookings.cancelDialogTitle', {
                    pnr: cancelModalBooking.pnrNumber,
                  })}
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {cancelModalBooking.routeName} ·{' '}
                  {t('myBookings.seatsInline', {
                    seats: cancelModalBooking.passengers
                      .map((p) => p.seatNumber)
                      .join(', '),
                  })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCancelModalBooking(null)}
                aria-label={t('common.close')}
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Configurable Rule Disclaimer */}
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
              <p className="font-bold">{t('myBookings.cancelDisclaimerTitle')}</p>
              <p className="mt-1 leading-relaxed">
                {t('myBookings.cancelDisclaimerBody')}
              </p>
            </div>

            <dl className="mt-4 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-600">{t('myBookings.cancelHoursBefore')}</dt>
                <dd className="font-semibold text-slate-900 tabular-nums">
                  {t('myBookings.cancelHoursValue', {
                    hours: cancelPreview.hoursBeforeDeparture,
                  })}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-600">{t('myBookings.cancelMatchedTier')}</dt>
                <dd className="font-semibold text-navy-900 text-right">
                  {cancelPreview.rule.ruleLabel}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-600">
                  {t('myBookings.cancelEstRefund', {
                    pct: cancelPreview.refundPercentage,
                  })}
                </dt>
                <dd className="font-bold text-emerald-800 tabular-nums">
                  ₹{cancelPreview.refundAmountInr.toFixed(2)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-600">{t('myBookings.cancelFee')}</dt>
                <dd className="font-semibold text-red-700 tabular-nums">
                  ₹{cancelPreview.cancellationFeeInr.toFixed(2)}
                </dd>
              </div>
            </dl>

            {!cancelPreview.canCancel ? (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
                {t('myBookings.cancelClosed')}
              </div>
            ) : (
              <div className="mt-4">
                <label
                  htmlFor="cancel-reason-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  {t('myBookings.cancelReasonLabel')}
                </label>
                <input
                  id="cancel-reason-input"
                  type="text"
                  maxLength={200}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder={t('myBookings.cancelReasonPlaceholder')}
                  className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                />
              </div>
            )}

            {cancelError && (
              <p role="alert" className="mt-3 text-xs font-medium text-red-700">
                {cancelError}
              </p>
            )}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => setCancelModalBooking(null)}
                className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50"
              >
                {t('myBookings.keepBooking')}
              </button>
              {cancelPreview.canCancel && (
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => void handleConfirmCancellation()}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                >
                  {isCancelling && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  )}
                  {isCancelling
                    ? t('myBookings.cancelling')
                    : t('myBookings.confirmCancel')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
