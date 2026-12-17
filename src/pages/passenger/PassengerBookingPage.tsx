import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Bus,
  Calendar,
  CheckCircle2,
  CreditCard,
  Info,
  Loader2,
  Lock,
  MapPin,
  Search,
  ShieldCheck,
  Sparkles,
  Ticket,
  Users,
} from 'lucide-react';
import {
  BookableBusServiceItem,
  BookingPaymentConfigStatus,
  PassengerBookingRecord,
  PassengerGender,
  PassengerSeatInput,
  TripSeatAvailabilitySnapshot,
} from '../../types/booking';
import { PublicBusStandOption } from '../../types/liveEta';
import { isSupabaseConfigured } from '../../services/supabaseClient';
import { fetchPublicBusStands } from '../../services/liveTrackingService';
import {
  acquireTripSeatLocks,
  CreatedPendingBookingResponse,
  createPendingBooking,
  fetchBookingPaymentConfig,
  fetchTripSeatAvailability,
  releaseTripSeatLocks,
  rememberSessionBooking,
  searchBookableBusServices,
  verifyBookingPayment,
} from '../../services/bookingService';
import {
  formatDurationMinutes,
  validatePassengerBookingDetails,
} from '../../services/seatLayoutEngine';
import { BusSeatMap } from '../../components/booking/BusSeatMap';
import { DigitalTicketCard } from '../../components/booking/DigitalTicketCard';
import { formatTimeOnly } from '../../components/corporation/corporationUi';
import {
  PassengerTranslationKey,
  translateValidationMessage,
  usePassengerTranslation,
} from '../../i18n';

type BookingStep = 'search' | 'seats' | 'passengers' | 'payment' | 'confirmed';

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface RazorpayWindow extends Window {
  Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
}

export function PassengerBookingPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { language, t, localizeStand } = usePassengerTranslation();

  const [step, setStep] = useState<BookingStep>('search');

  // Step 1: Bus Search state
  const [fromStand, setFromStand] = useState(() => searchParams.get('from') ?? '');
  const [toStand, setToStand] = useState(() => searchParams.get('to') ?? '');
  const [journeyDate, setJourneyDate] = useState(
    () => searchParams.get('date') ?? getTodayIsoDate()
  );
  const [standOptions, setStandOptions] = useState<PublicBusStandOption[]>([]);
  const [services, setServices] = useState<BookableBusServiceItem[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchErrorKey, setSearchErrorKey] = useState<PassengerTranslationKey | null>(
    null
  );
  const [schemaPending, setSchemaPending] = useState(false);

  // Payment gateway status
  const [paymentConfig, setPaymentConfig] = useState<BookingPaymentConfigStatus | null>(
    null
  );

  // Step 2: Seat Selection & Lock state
  const [selectedService, setSelectedService] = useState<BookableBusServiceItem | null>(
    null
  );
  const [seatSnapshot, setSeatSnapshot] = useState<TripSeatAvailabilitySnapshot | null>(
    null
  );
  const [isLoadingSeats, setIsLoadingSeats] = useState(false);
  const [selectedSeats, setSelectedSeats] = useState<string[]>([]);
  const [lockExpiresAt, setLockExpiresAt] = useState<string | null>(null);
  const [isLockingSeats, setIsLockingSeats] = useState(false);
  const [seatError, setSeatError] = useState<string | null>(null);
  const [seatErrorKey, setSeatErrorKey] = useState<PassengerTranslationKey | null>(null);

  // Step 3: Passenger Info state
  const [passengers, setPassengers] = useState<PassengerSeatInput[]>([]);
  const [contactMobile, setContactMobile] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [boardingStopId, setBoardingStopId] = useState('');
  const [droppingStopId, setDroppingStopId] = useState('');
  const [passengerErrors, setPassengerErrors] = useState<Record<string, string>>({});
  const [isCreatingBooking, setIsCreatingBooking] = useState(false);

  // Step 4: Payment & Verification state
  const [pendingOrder, setPendingOrder] =
    useState<CreatedPendingBookingResponse | null>(null);
  const [isVerifyingPayment, setIsVerifyingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // Step 5: Confirmed Digital Ticket state
  const [confirmedBooking, setConfirmedBooking] =
    useState<PassengerBookingRecord | null>(null);

  // Load bus stands & payment mode status on mount
  useEffect(() => {
    void fetchBookingPaymentConfig().then(setPaymentConfig);
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    void fetchPublicBusStands()
      .then((res) => {
        if (!cancelled) setStandOptions(res.stands);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const runBusSearch = useCallback(
    async (fromVal: string, toVal: string, dateVal: string) => {
      const cleanFrom = fromVal.trim();
      const cleanTo = toVal.trim();
      if (!cleanFrom || !cleanTo || !dateVal) {
        setSearchError(null);
        setSearchErrorKey('booking.errMissingFields');
        return;
      }
      if (cleanFrom.toLowerCase() === cleanTo.toLowerCase()) {
        setSearchError(null);
        setSearchErrorKey('booking.errSameStand');
        return;
      }

      setSearchError(null);
      setSearchErrorKey(null);
      setSchemaPending(false);
      setHasSearched(true);
      setIsSearching(true);

      try {
        const res = await searchBookableBusServices(cleanFrom, cleanTo, dateVal);
        setSchemaPending(res.schemaPending);
        setServices(res.services);
      } catch (err) {
        setServices([]);
        if (err instanceof Error && err.message) {
          setSearchError(err.message);
          setSearchErrorKey(null);
        } else {
          setSearchError(null);
          setSearchErrorKey('search.errLoadFailed');
        }
      } finally {
        setIsSearching(false);
      }
    },
    []
  );

  // Auto-run search if arriving from homepage with ?from=&to=&date=
  useEffect(() => {
    const qFrom = searchParams.get('from');
    const qTo = searchParams.get('to');
    const qDate = searchParams.get('date') ?? getTodayIsoDate();
    if (qFrom && qTo) {
      void runBusSearch(qFrom, qTo, qDate);
    }
  }, [searchParams, runBusSearch]);

  function handleSearchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void runBusSearch(fromStand, toStand, journeyDate);
  }

  async function handleSelectService(service: BookableBusServiceItem) {
    if (!service.is_bookable || service.service_mode !== 'daily_trip') {
      return;
    }

    setSelectedService(service);
    setSelectedSeats([]);
    setLockExpiresAt(null);
    setSeatError(null);
    setSeatErrorKey(null);
    setBoardingStopId(service.boarding_stop_id);
    setDroppingStopId(service.dropping_stop_id);
    setStep('seats');
    setIsLoadingSeats(true);

    try {
      const availability = await fetchTripSeatAvailability(service.trip_id);
      setSeatSnapshot(availability);
      if (availability.lockedByMeSeats.length > 0) {
        setSelectedSeats(availability.lockedByMeSeats);
        setLockExpiresAt(availability.myLockExpiresAt);
      }
    } catch (err) {
      setSeatError(
        err instanceof Error ? err.message : t('search.errLoadFailed')
      );
      setSeatErrorKey(null);
      setSeatSnapshot(null);
    } finally {
      setIsLoadingSeats(false);
    }
  }

  function handleToggleSeat(seatNumber: string) {
    setSeatError(null);
    setSeatErrorKey(null);
    setSelectedSeats((prev) => {
      if (prev.includes(seatNumber)) {
        return prev.filter((s) => s !== seatNumber);
      }
      if (prev.length >= 6) {
        setSeatErrorKey('booking.maxSeatsError');
        return prev;
      }
      return [...prev, seatNumber];
    });
  }

  async function handleBackToSearch() {
    if (selectedService && lockExpiresAt) {
      await releaseTripSeatLocks(selectedService.trip_id);
    }
    setSelectedService(null);
    setSeatSnapshot(null);
    setSelectedSeats([]);
    setLockExpiresAt(null);
    setSeatError(null);
    setSeatErrorKey(null);
    setPendingOrder(null);
    setStep('search');
  }

  async function handleLockSeatsAndContinue() {
    if (!selectedService) return;
    if (selectedSeats.length === 0) {
      setSeatError(null);
      setSeatErrorKey('booking.minSeatError');
      return;
    }

    setIsLockingSeats(true);
    setSeatError(null);
    setSeatErrorKey(null);

    try {
      const lockRes = await acquireTripSeatLocks(selectedService.trip_id, selectedSeats);
      if (!lockRes.ok) {
        const conflictText =
          lockRes.conflictSeats && lockRes.conflictSeats.length > 0
            ? ` ${t('booking.seatConflictPrefix', {
                seats: lockRes.conflictSeats.join(', '),
              })}`
            : '';
        setSeatError(
          `${lockRes.error ?? t('booking.minSeatError')}${conflictText}`
        );
        // Refresh seat map immediately to reflect real availability
        const refreshed = await fetchTripSeatAvailability(selectedService.trip_id);
        setSeatSnapshot(refreshed);
        const blocked = new Set([
          ...refreshed.bookedSeats,
          ...refreshed.lockedByOtherSeats,
        ]);
        setSelectedSeats((prev) => prev.filter((s) => !blocked.has(s)));
        return;
      }

      setLockExpiresAt(lockRes.expiresAt ?? null);
      // Sync passenger rows with locked seats, preserving any already entered names
      setPassengers((prev) => {
        const bySeat = new Map(prev.map((p) => [p.seatNumber, p]));
        return selectedSeats.map(
          (seatNo) =>
            bySeat.get(seatNo) ?? {
              seatNumber: seatNo,
              fullName: '',
              age: 25,
              gender: 'male' as PassengerGender,
            }
        );
      });
      setPassengerErrors({});
      setStep('passengers');
    } catch (err) {
      setSeatError(
        err instanceof Error ? err.message : t('search.errLoadFailed')
      );
    } finally {
      setIsLockingSeats(false);
    }
  }

  const handleLockExpired = useCallback(() => {
    if (!selectedService) return;
    setLockExpiresAt(null);
    setSeatError(null);
    setSeatErrorKey('booking.lockExpiredError');
    setStep('seats');
    void fetchTripSeatAvailability(selectedService.trip_id)
      .then((refreshed) => {
        setSeatSnapshot(refreshed);
        setSelectedSeats([]);
      })
      .catch(() => undefined);
  }, [selectedService]);

  const validDroppingStops = useMemo(() => {
    if (!selectedService) return [];
    const boardingStop = selectedService.stops.find(
      (s) => s.route_stop_id === boardingStopId
    );
    const minSeq = boardingStop ? boardingStop.stop_sequence : 0;
    return selectedService.stops.filter((s) => s.stop_sequence > minSeq);
  }, [selectedService, boardingStopId]);

  async function handlePassengerSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedService) return;

    const validation = validatePassengerBookingDetails({
      passengers,
      contactMobile,
      boardingStopId,
      droppingStopId,
    });
    if (!validation.valid) {
      setPassengerErrors(validation.errors);
      return;
    }

    setPassengerErrors({});
    setIsCreatingBooking(true);
    setPaymentError(null);

    try {
      const created = await createPendingBooking({
        tripId: selectedService.trip_id,
        boardingStopId,
        droppingStopId,
        contactMobile: contactMobile.replace(/\D/g, ''),
        contactEmail: contactEmail.trim() || undefined,
        passengers,
      });
      setPendingOrder(created);
      setStep('payment');
    } catch (err) {
      setPassengerErrors({
        submit:
          err instanceof Error ? err.message : t('search.errLoadFailed'),
      });
    } finally {
      setIsCreatingBooking(false);
    }
  }

  async function handleCompleteTestBooking() {
    if (!pendingOrder) return;
    setIsVerifyingPayment(true);
    setPaymentError(null);

    try {
      const confirmed = await verifyBookingPayment({
        bookingId: pendingOrder.booking.id,
        providerOrderId: pendingOrder.paymentOrder.providerOrderId,
        testOrderToken: pendingOrder.paymentOrder.testOrderToken ?? undefined,
      });
      rememberSessionBooking(confirmed);
      setConfirmedBooking(confirmed);
      setLockExpiresAt(null);
      setStep('confirmed');
    } catch (err) {
      setPaymentError(
        err instanceof Error ? err.message : t('search.errLoadFailed')
      );
    } finally {
      setIsVerifyingPayment(false);
    }
  }

  async function handleLaunchRazorpayCheckout() {
    if (!pendingOrder || !pendingOrder.paymentOrder.razorpayKeyId) {
      setPaymentError(t('booking.devModeNotice'));
      return;
    }

    setPaymentError(null);
    const win = window as RazorpayWindow;
    if (!win.Razorpay) {
      setPaymentError(t('booking.devModeNotice'));
      return;
    }

    const rzp = new win.Razorpay({
      key: pendingOrder.paymentOrder.razorpayKeyId,
      amount: pendingOrder.paymentOrder.amountPaise,
      currency: pendingOrder.paymentOrder.currency,
      name: 'Where Is My Lal Pari — MSRTC',
      description: `Seat Reservation (${pendingOrder.booking.pnrNumber})`,
      order_id: pendingOrder.paymentOrder.providerOrderId,
      prefill: {
        contact: pendingOrder.booking.contactMobile,
      },
      theme: {
        color: '#0f2744',
      },
      handler: async (response: {
        razorpay_payment_id: string;
        razorpay_order_id: string;
        razorpay_signature: string;
      }) => {
        setIsVerifyingPayment(true);
        try {
          const confirmed = await verifyBookingPayment({
            bookingId: pendingOrder.booking.id,
            providerOrderId: response.razorpay_order_id,
            razorpayPaymentId: response.razorpay_payment_id,
            razorpaySignature: response.razorpay_signature,
          });
          rememberSessionBooking(confirmed);
          setConfirmedBooking(confirmed);
          setLockExpiresAt(null);
          setStep('confirmed');
        } catch (err) {
          setPaymentError(
            err instanceof Error ? err.message : t('search.errLoadFailed')
          );
        } finally {
          setIsVerifyingPayment(false);
        }
      },
    });
    rzp.open();
  }

  const stepItems: Array<{ id: BookingStep; label: string }> = [
    { id: 'search', label: t('booking.step1') },
    { id: 'seats', label: t('booking.step2') },
    { id: 'passengers', label: t('booking.step3') },
    { id: 'payment', label: t('booking.step4') },
    { id: 'confirmed', label: t('booking.step5') },
  ];
  const currentStepIndex = stepItems.findIndex((item) => item.id === step);

  const displayedSearchError = searchErrorKey ? t(searchErrorKey) : searchError;
  const displayedSeatError = seatErrorKey ? t(seatErrorKey) : seatError;

  return (
    <div className="bg-slate-50 pb-16">
      {/* Header Band */}
      <section className="bg-navy-900 py-10 text-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-200">
                {t('booking.eyebrow')}
              </p>
              <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-4xl">
                {t('booking.title')}
              </h1>
              <p className="mt-2 max-w-2xl text-sm text-slate-200 sm:text-base">
                {t('booking.subtitle')}
              </p>
            </div>
            <Link
              to="/my-bookings"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-blue-300/40 bg-navy-800 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-navy-700"
            >
              <Ticket className="h-4 w-4" aria-hidden="true" />
              {t('nav.myBookings')}
            </Link>
          </div>
        </div>
      </section>

      {/* Progress Stepper */}
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl overflow-x-auto px-4 py-3 sm:px-6 lg:px-8">
          <ol className="flex items-center gap-2 text-xs font-semibold sm:gap-4">
            {stepItems.map((item, idx) => {
              const isActive = idx === currentStepIndex;
              const isCompleted = idx < currentStepIndex;
              return (
                <li
                  key={item.id}
                  className={`flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 ${
                    isActive
                      ? 'bg-navy-900 text-white'
                      : isCompleted
                        ? 'bg-blue-50 text-navy-900'
                        : 'text-slate-500'
                  }`}
                >
                  {isCompleted && (
                    <CheckCircle2
                      className="h-3.5 w-3.5 text-emerald-700"
                      aria-hidden="true"
                    />
                  )}
                  <span>{item.label}</span>
                </li>
              );
            })}
          </ol>
        </div>
      </div>

      {/* Environment Payment Mode Notice */}
      {paymentConfig && paymentConfig.mode === 'development_test' && (
        <div className="border-b border-amber-200 bg-amber-50">
          <div className="mx-auto flex max-w-6xl items-start gap-2.5 px-4 py-2.5 text-xs text-amber-950 sm:px-6 lg:px-8">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
              aria-hidden="true"
            />
            <p>
              <strong>{t('booking.devModeBannerTitle')}</strong>{' '}
              {t('booking.devModeNotice')}
            </p>
          </div>
        </div>
      )}

      {/* Main Content Container */}
      <div className="mx-auto mt-8 max-w-6xl px-4 sm:px-6 lg:px-8">
        {/* STEP 1: BUS SEARCH */}
        {step === 'search' && (
          <div className="space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="text-lg font-bold text-navy-900">
                {t('booking.searchHeading')}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {t('booking.searchSubheading')}
              </p>

              <form onSubmit={handleSearchSubmit} className="mt-5">
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-end">
                  <div className="lg:col-span-4">
                    <label
                      htmlFor="book-from-stand"
                      className="block text-sm font-semibold text-navy-900"
                    >
                      {t('search.fromLabel')}
                    </label>
                    <div className="relative mt-1.5">
                      <MapPin
                        className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        id="book-from-stand"
                        type="text"
                        list="msrtc-booking-stands"
                        value={fromStand}
                        onChange={(e) => setFromStand(e.target.value)}
                        placeholder={t('search.fromPlaceholder')}
                        className="min-h-11 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800"
                      />
                    </div>
                  </div>

                  <div className="flex justify-start lg:col-span-1 lg:justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        setFromStand(toStand);
                        setToStand(fromStand);
                      }}
                      aria-label={t('search.swapAria')}
                      title={t('search.swapTitle')}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 text-navy-900 hover:bg-blue-50"
                    >
                      <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="lg:col-span-4">
                    <label
                      htmlFor="book-to-stand"
                      className="block text-sm font-semibold text-navy-900"
                    >
                      {t('search.toLabel')}
                    </label>
                    <div className="relative mt-1.5">
                      <MapPin
                        className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        id="book-to-stand"
                        type="text"
                        list="msrtc-booking-stands"
                        value={toStand}
                        onChange={(e) => setToStand(e.target.value)}
                        placeholder={t('search.toPlaceholder')}
                        className="min-h-11 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800"
                      />
                    </div>
                  </div>

                  <div className="lg:col-span-3">
                    <label
                      htmlFor="book-journey-date"
                      className="block text-sm font-semibold text-navy-900"
                    >
                      {t('search.dateLabel')}
                    </label>
                    <div className="relative mt-1.5">
                      <Calendar
                        className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        id="book-journey-date"
                        type="date"
                        value={journeyDate}
                        onChange={(e) => setJourneyDate(e.target.value)}
                        className="min-h-11 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 tabular-nums focus:border-navy-800"
                      />
                    </div>
                  </div>
                </div>

                {/* Keep raw DB stand name in value so Supabase RPC matches reliably */}
                <datalist id="msrtc-booking-stands">
                  {standOptions.map((s) => (
                    <option key={s.id} value={s.name}>
                      {localizeStand(s.name)} · {localizeStand(s.city)} ({s.code})
                    </option>
                  ))}
                </datalist>

                {displayedSearchError && (
                  <p role="alert" className="mt-3 text-sm font-medium text-red-700">
                    {displayedSearchError}
                  </p>
                )}

                <div className="mt-5 flex justify-end">
                  <button
                    type="submit"
                    disabled={isSearching}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-900 px-7 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-60"
                  >
                    {isSearching ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Search className="h-4 w-4" aria-hidden="true" />
                    )}
                    {isSearching
                      ? t('booking.searchingServices')
                      : t('booking.searchSubmit')}
                  </button>
                </div>
              </form>
            </div>

            {/* Search Results */}
            {hasSearched && (
              <div className="space-y-4">
                {!isSupabaseConfigured ? (
                  <div className="rounded-xl border border-blue-200 bg-blue-50 p-5 text-sm text-navy-900">
                    {t('booking.supabaseNotConfigured')}
                  </div>
                ) : schemaPending ? (
                  <div className="rounded-xl border border-blue-200 bg-blue-50 p-5 text-sm text-navy-900">
                    <p className="font-bold">{t('booking.schemaPendingTitle')}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-700">
                      {t('booking.schemaPendingDesc')}
                    </p>
                  </div>
                ) : isSearching ? (
                  <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
                    <Loader2
                      className="h-4 w-4 animate-spin text-navy-800"
                      aria-hidden="true"
                    />
                    {t('booking.loadingServices')}
                  </div>
                ) : services.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-700">
                    <p className="font-semibold text-navy-900">
                      {t('booking.noServicesTitle')}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      {t('booking.noServicesDesc')}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-bold text-navy-900">
                        {services.length === 1
                          ? t('booking.servicesCountOne', { count: services.length })
                          : t('booking.servicesCountMany', { count: services.length })}
                      </h3>
                      <p className="text-xs text-slate-600 tabular-nums">
                        {localizeStand(fromStand)} → {localizeStand(toStand)} ·{' '}
                        {journeyDate}
                      </p>
                    </div>

                    {services.map((service) => {
                      const availableSeats =
                        typeof service.total_seats === 'number'
                          ? Math.max(
                              0,
                              service.total_seats -
                                service.booked_seats_count -
                                service.locked_seats_count
                            )
                          : null;
                      const canSelectSeats =
                        service.is_bookable &&
                        service.service_mode === 'daily_trip' &&
                        (availableSeats === null || availableSeats > 0);

                      const formattedDuration =
                        typeof service.duration_minutes === 'number' &&
                        service.duration_minutes > 0
                          ? formatDurationMinutes(service.duration_minutes)
                          : t('booking.durationUnavailable');

                      return (
                        <article
                          key={service.trip_id}
                          className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-navy-300"
                        >
                          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                            {/* Left: Bus & Route details */}
                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                {/* Official bus registration number and trip code remain verbatim */}
                                <span className="inline-flex items-center gap-1.5 text-base font-bold text-navy-900 tabular-nums">
                                  <Bus className="h-4 w-4 text-navy-800" aria-hidden="true" />
                                  {service.bus_registration_number ??
                                    t('booking.busAssignmentPending')}
                                </span>
                                {service.bus_type_name && (
                                  <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-700">
                                    {service.bus_type_name}
                                  </span>
                                )}
                                <span className="font-mono text-xs text-slate-500">
                                  {service.trip_code}
                                </span>
                              </div>

                              <p className="text-sm font-semibold text-slate-800">
                                {service.service_name ? `${service.service_name} · ` : ''}
                                {service.route_name}{' '}
                                <span className="font-normal text-slate-500">
                                  · {service.depot_name}
                                </span>
                              </p>

                              <div className="grid grid-cols-1 gap-2 pt-1 text-xs text-slate-600 sm:grid-cols-3">
                                <div>
                                  <span className="block text-[11px] uppercase text-slate-500">
                                    {t('booking.depArrLabel')}
                                  </span>
                                  <strong className="font-bold text-slate-900 tabular-nums">
                                    {formatTimeOnly(service.scheduled_departure)} →{' '}
                                    {formatTimeOnly(service.scheduled_arrival)}
                                  </strong>
                                  <span className="ml-1.5 text-slate-500">
                                    ({formattedDuration})
                                  </span>
                                </div>
                                <div>
                                  <span className="block text-[11px] uppercase text-slate-500">
                                    {t('booking.boardingStandLabel')}
                                  </span>
                                  <strong className="font-semibold text-navy-900">
                                    {localizeStand(service.boarding_stand_name)}
                                  </strong>
                                </div>
                                <div>
                                  <span className="block text-[11px] uppercase text-slate-500">
                                    {t('booking.droppingStandLabel')}
                                  </span>
                                  <strong className="font-semibold text-navy-900">
                                    {localizeStand(service.dropping_stand_name)}
                                  </strong>
                                </div>
                              </div>
                            </div>

                            {/* Right: Availability, Fare & Action */}
                            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-3 lg:w-72 lg:flex-col lg:items-end lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
                              <div className="text-left lg:text-right">
                                <p className="text-xs font-medium text-slate-500">
                                  {t('booking.verifiedFareLabel')}
                                </p>
                                <p className="text-lg font-bold text-navy-900 tabular-nums">
                                  {service.fare_verified &&
                                  typeof service.base_fare_inr === 'number'
                                    ? `₹${service.base_fare_inr.toFixed(2)}`
                                    : t('booking.fareNotVerified')}
                                </p>
                                <p className="mt-0.5 text-xs font-semibold tabular-nums">
                                  {service.service_mode === 'verified_timetable' ? (
                                    <span className="text-amber-800">
                                      {t('booking.timetableOnlyAwaiting')}
                                    </span>
                                  ) : availableSeats !== null ? (
                                    <span
                                      className={
                                        availableSeats > 0
                                          ? 'text-emerald-800'
                                          : 'text-red-700'
                                      }
                                    >
                                      {t('booking.seatsAvailableOf', {
                                        available: availableSeats,
                                        total: service.total_seats,
                                      })}
                                    </span>
                                  ) : (
                                    <span className="text-slate-500">
                                      {t('booking.capacityUnavailable')}
                                    </span>
                                  )}
                                </p>
                              </div>

                              <button
                                type="button"
                                disabled={!canSelectSeats}
                                onClick={() => void handleSelectService(service)}
                                className="inline-flex min-h-10 items-center justify-center rounded-lg bg-navy-900 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                              >
                                {service.service_mode === 'verified_timetable'
                                  ? t('booking.awaitingDailyBus')
                                  : availableSeats === 0
                                    ? t('booking.soldOut')
                                    : t('booking.selectSeats')}
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}

                {/* Phase 12 Smart Advisor & Alternative Bus CTA */}
                {!isSearching && (
                  <div className="flex flex-col gap-3 rounded-xl border border-blue-200 bg-blue-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-2.5">
                      <Sparkles
                        className="mt-0.5 h-5 w-5 shrink-0 text-navy-800"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-sm font-bold text-navy-900">
                          {t('ai.inlineCtaTitle')}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-700">
                          {t('ai.inlineCtaDesc')}
                        </p>
                      </div>
                    </div>
                    <Link
                      to={`/assistant?from=${encodeURIComponent(fromStand.trim())}&to=${encodeURIComponent(toStand.trim())}&date=${encodeURIComponent(journeyDate)}`}
                      className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 self-start rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800 sm:self-center"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      {t('ai.inlineCtaBtn')}
                    </Link>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* STEP 2: INTERACTIVE SEAT SELECTION */}
        {step === 'seats' && selectedService && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4">
              <div>
                <p className="text-xs font-semibold text-slate-500 tabular-nums">
                  {selectedService.depot_name} · {selectedService.journey_date} ·{' '}
                  {t('booking.departureTimeLabel', {
                    time: formatTimeOnly(selectedService.scheduled_departure),
                  })}
                </p>
                <h2 className="mt-0.5 text-lg font-bold text-navy-900">
                  {selectedService.route_name} (
                  {selectedService.bus_registration_number ?? selectedService.trip_code})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void handleBackToSearch()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                {t('booking.changeBus')}
              </button>
            </div>

            {displayedSeatError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{displayedSeatError}</span>
              </div>
            )}

            {isLoadingSeats ? (
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
                <Loader2
                  className="h-4 w-4 animate-spin text-navy-800"
                  aria-hidden="true"
                />
                {t('booking.loadingSeatMap')}
              </div>
            ) : seatSnapshot ? (
              <>
                <BusSeatMap
                  seatConfig={seatSnapshot.seatConfig}
                  bookedSeats={seatSnapshot.bookedSeats}
                  lockedByOtherSeats={seatSnapshot.lockedByOtherSeats}
                  lockedByMeSeats={seatSnapshot.lockedByMeSeats}
                  selectedSeats={selectedSeats}
                  lockExpiresAt={lockExpiresAt}
                  farePerSeatInr={selectedService.base_fare_inr}
                  reservationFeePerSeatInr={selectedService.reservation_fee_inr}
                  fareVerified={selectedService.fare_verified}
                  onToggleSeat={handleToggleSeat}
                  onLockExpired={handleLockExpired}
                />

                <div className="flex flex-wrap items-center justify-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
                  <button
                    type="button"
                    disabled={selectedSeats.length === 0 || isLockingSeats}
                    onClick={() => void handleLockSeatsAndContinue()}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-900 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50"
                  >
                    {isLockingSeats ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Lock className="h-4 w-4" aria-hidden="true" />
                    )}
                    {isLockingSeats
                      ? t('booking.lockingSeats')
                      : t('booking.lockSeatsAndContinue', {
                          count: selectedSeats.length,
                        })}
                  </button>
                </div>
              </>
            ) : null}
          </div>
        )}

        {/* STEP 3: PASSENGER INFORMATION */}
        {step === 'passengers' && selectedService && (
          <form onSubmit={handlePassengerSubmit} className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4">
              <div>
                <h2 className="text-lg font-bold text-navy-900">{t('pax.heading')}</h2>
                <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                  {t('pax.lockedSeatsSummary', {
                    seats: selectedSeats.join(', '),
                    route: selectedService.route_name,
                    date: selectedService.journey_date,
                  })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStep('seats')}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                {t('pax.editSeats')}
              </button>
            </div>

            {/* Boarding & Dropping Points */}
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-bold uppercase tracking-wide text-navy-900">
                {t('pax.boardingDroppingHeading')}
              </h3>
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="pax-boarding-stop"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    {t('pax.boardingPointLabel')}
                  </label>
                  <select
                    id="pax-boarding-stop"
                    value={boardingStopId}
                    onChange={(e) => {
                      const nextBoarding = e.target.value;
                      setBoardingStopId(nextBoarding);
                      const bStop = selectedService.stops.find(
                        (s) => s.route_stop_id === nextBoarding
                      );
                      const dStop = selectedService.stops.find(
                        (s) => s.route_stop_id === droppingStopId
                      );
                      if (bStop && dStop && dStop.stop_sequence <= bStop.stop_sequence) {
                        const nextValid = selectedService.stops.find(
                          (s) => s.stop_sequence > bStop.stop_sequence
                        );
                        setDroppingStopId(nextValid?.route_stop_id ?? '');
                      }
                    }}
                    className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                  >
                    {selectedService.stops.slice(0, -1).map((stop) => (
                      <option key={stop.route_stop_id} value={stop.route_stop_id}>
                        #{stop.stop_sequence} · {localizeStand(stop.stand_name)} (
                        {localizeStand(stop.city)})
                      </option>
                    ))}
                  </select>
                  {passengerErrors.boardingStopId && (
                    <p className="mt-1 text-xs text-red-700">
                      {translateValidationMessage(
                        language,
                        passengerErrors.boardingStopId
                      )}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="pax-dropping-stop"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    {t('pax.droppingPointLabel')}
                  </label>
                  <select
                    id="pax-dropping-stop"
                    value={droppingStopId}
                    onChange={(e) => setDroppingStopId(e.target.value)}
                    className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                  >
                    {validDroppingStops.map((stop) => (
                      <option key={stop.route_stop_id} value={stop.route_stop_id}>
                        #{stop.stop_sequence} · {localizeStand(stop.stand_name)} (
                        {localizeStand(stop.city)})
                      </option>
                    ))}
                  </select>
                  {passengerErrors.droppingStopId && (
                    <p className="mt-1 text-xs text-red-700">
                      {translateValidationMessage(
                        language,
                        passengerErrors.droppingStopId
                      )}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Per-Seat Passenger Forms */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-navy-800" aria-hidden="true" />
                <h3 className="text-sm font-bold uppercase tracking-wide text-navy-900">
                  {t('pax.detailsHeading', { count: passengers.length })}
                </h3>
              </div>

              {passengers.map((passenger, idx) => (
                <div
                  key={passenger.seatNumber}
                  className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-12"
                >
                  <div className="sm:col-span-2 flex items-center">
                    <span className="inline-flex rounded border border-navy-800 bg-navy-900 px-2.5 py-1 text-xs font-bold text-white tabular-nums">
                      {t('pax.seatBadge', { seat: passenger.seatNumber })}
                    </span>
                  </div>

                  <div className="sm:col-span-5">
                    <label
                      htmlFor={`pax-name-${idx}`}
                      className="block text-xs font-semibold text-slate-700"
                    >
                      {t('pax.fullNameLabel')}
                    </label>
                    <input
                      id={`pax-name-${idx}`}
                      type="text"
                      required
                      value={passenger.fullName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPassengers((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, fullName: val } : item
                          )
                        );
                      }}
                      placeholder={t('pax.fullNamePlaceholder')}
                      className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                    />
                    {passengerErrors[`passenger_${idx}_fullName`] && (
                      <p className="mt-1 text-xs text-red-700">
                        {translateValidationMessage(
                          language,
                          passengerErrors[`passenger_${idx}_fullName`]
                        )}
                      </p>
                    )}
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor={`pax-age-${idx}`}
                      className="block text-xs font-semibold text-slate-700"
                    >
                      {t('pax.ageLabel')}
                    </label>
                    <input
                      id={`pax-age-${idx}`}
                      type="number"
                      min={1}
                      max={120}
                      required
                      value={passenger.age}
                      onChange={(e) => {
                        const parsed = Number.parseInt(e.target.value, 10);
                        setPassengers((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, age: Number.isFinite(parsed) ? parsed : 0 }
                              : item
                          )
                        );
                      }}
                      className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 tabular-nums"
                    />
                    {passengerErrors[`passenger_${idx}_age`] && (
                      <p className="mt-1 text-xs text-red-700">
                        {translateValidationMessage(
                          language,
                          passengerErrors[`passenger_${idx}_age`]
                        )}
                      </p>
                    )}
                  </div>

                  <div className="sm:col-span-3">
                    <label
                      htmlFor={`pax-gender-${idx}`}
                      className="block text-xs font-semibold text-slate-700"
                    >
                      {t('pax.genderLabel')}
                    </label>
                    <select
                      id={`pax-gender-${idx}`}
                      value={passenger.gender}
                      onChange={(e) => {
                        const gender = e.target.value as PassengerGender;
                        setPassengers((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, gender } : item
                          )
                        );
                      }}
                      className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                    >
                      <option value="male">{t('pax.genderMale')}</option>
                      <option value="female">{t('pax.genderFemale')}</option>
                      <option value="other">{t('pax.genderOther')}</option>
                      <option value="prefer_not_to_say">{t('pax.genderPreferNot')}</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>

            {/* Contact Details */}
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-bold uppercase tracking-wide text-navy-900">
                {t('pax.contactHeading')}
              </h3>
              <p className="mt-1 text-xs text-slate-600">{t('pax.contactSubheading')}</p>

              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="pax-mobile"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    {t('pax.mobileLabel')}
                  </label>
                  <input
                    id="pax-mobile"
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    required
                    value={contactMobile}
                    onChange={(e) =>
                      setContactMobile(e.target.value.replace(/\D/g, '').slice(0, 10))
                    }
                    placeholder={t('pax.mobilePlaceholder')}
                    className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 tabular-nums"
                  />
                  {passengerErrors.contactMobile && (
                    <p className="mt-1 text-xs text-red-700">
                      {translateValidationMessage(
                        language,
                        passengerErrors.contactMobile
                      )}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="pax-email"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    {t('pax.emailLabel')}
                  </label>
                  <input
                    id="pax-email"
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder={t('pax.emailPlaceholder')}
                    className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                  />
                </div>
              </div>

              {passengerErrors.submit && (
                <div
                  role="alert"
                  className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800"
                >
                  {translateValidationMessage(language, passengerErrors.submit)}
                </div>
              )}

              <div className="mt-6 flex justify-end">
                <button
                  type="submit"
                  disabled={isCreatingBooking}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-900 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50"
                >
                  {isCreatingBooking ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <CreditCard className="h-4 w-4" aria-hidden="true" />
                  )}
                  {isCreatingBooking ? t('pax.preparing') : t('pax.proceedToPayment')}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* STEP 4: PAYMENT & SERVER-SIDE VERIFICATION */}
        {step === 'payment' && pendingOrder && (
          <div className="mx-auto max-w-2xl space-y-5">
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-navy-900">{t('pay.heading')}</h2>
                  <p className="mt-0.5 text-xs text-slate-600 font-mono">
                    {t('pay.pendingPnr', {
                      pnr: pendingOrder.booking.pnrNumber,
                      seats: pendingOrder.booking.passengers
                        .map((p) => p.seatNumber)
                        .join(', '),
                    })}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-navy-900">
                  <ShieldCheck
                    className="h-3.5 w-3.5 text-emerald-700"
                    aria-hidden="true"
                  />
                  {t('pay.serverVerified')}
                </span>
              </div>

              <dl className="mt-4 space-y-2.5 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-600">{t('pay.routeLabel')}</dt>
                  <dd className="font-semibold text-navy-900 text-right">
                    {pendingOrder.booking.routeName}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-600">{t('pay.boardingDroppingLabel')}</dt>
                  <dd className="font-semibold text-slate-900 text-right">
                    {localizeStand(pendingOrder.booking.boardingStandName)} →{' '}
                    {localizeStand(pendingOrder.booking.droppingStandName)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-600">{t('pay.journeyDateTimeLabel')}</dt>
                  <dd className="font-semibold text-slate-900 tabular-nums text-right">
                    {pendingOrder.booking.journeyDate} ·{' '}
                    {formatTimeOnly(pendingOrder.booking.scheduledDeparture)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3 border-t border-slate-200 pt-3">
                  <dt className="font-bold text-navy-900">
                    {t('pay.amountPayableLabel')}
                  </dt>
                  <dd className="text-base font-bold text-navy-900 tabular-nums text-right">
                    {pendingOrder.booking.fareVerified &&
                    typeof pendingOrder.paymentOrder.amountInr === 'number'
                      ? `₹${pendingOrder.paymentOrder.amountInr.toFixed(2)}`
                      : t('pay.testModeZero')}
                  </dd>
                </div>
              </dl>

              {pendingOrder.paymentOrder.isTestMode ? (
                <div className="mt-5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
                  <p className="font-bold">{t('pay.testModeHeading')}</p>
                  <p className="mt-1 leading-relaxed">{t('pay.testModeBody')}</p>
                </div>
              ) : (
                <div className="mt-5 flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-4 text-xs text-navy-900">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <p>{t('pay.liveModeInfo')}</p>
                </div>
              )}

              {paymentError && (
                <div
                  role="alert"
                  className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800"
                >
                  {paymentError}
                </div>
              )}

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={isVerifyingPayment}
                  onClick={() => setStep('passengers')}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  {t('common.back')}
                </button>

                {pendingOrder.paymentOrder.isTestMode ? (
                  <button
                    type="button"
                    disabled={isVerifyingPayment}
                    onClick={() => void handleCompleteTestBooking()}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-900 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50"
                  >
                    {isVerifyingPayment ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    )}
                    {isVerifyingPayment
                      ? t('pay.verifyingServer')
                      : t('pay.confirmTestBooking')}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isVerifyingPayment}
                    onClick={() => void handleLaunchRazorpayCheckout()}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-900 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50"
                  >
                    {isVerifyingPayment ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <CreditCard className="h-4 w-4" aria-hidden="true" />
                    )}
                    {isVerifyingPayment
                      ? t('pay.verifyingPayment')
                      : t('pay.payWithRazorpay')}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* STEP 5: CONFIRMED DIGITAL TICKET */}
        {step === 'confirmed' && confirmedBooking && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-emerald-950">
              <div className="flex items-center gap-2.5">
                <CheckCircle2
                  className="h-5 w-5 shrink-0 text-emerald-700"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-sm font-bold">
                    {t('pay.confirmedHeading', { pnr: confirmedBooking.pnrNumber })}
                  </p>
                  <p className="text-xs text-emerald-900">
                    {t('pay.confirmedSubheading')}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/my-bookings?pnr=${encodeURIComponent(confirmedBooking.pnrNumber)}`
                    )
                  }
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800"
                >
                  {t('pay.openMyBookings')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmedBooking(null);
                    setPendingOrder(null);
                    setSelectedService(null);
                    setSeatSnapshot(null);
                    setSelectedSeats([]);
                    setStep('search');
                  }}
                  className="inline-flex min-h-9 items-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50"
                >
                  {t('pay.bookAnother')}
                </button>
              </div>
            </div>

            <DigitalTicketCard
              booking={confirmedBooking}
              onTrackLiveBus={(b) =>
                navigate(`/my-bookings?pnr=${encodeURIComponent(b.pnrNumber)}&track=1`)
              }
            />
          </div>
        )}
      </div>
    </div>
  );
}
