import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  Calendar,
  Info,
  Loader2,
  MapPin,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { JourneySearchQuery } from '../../types/search';
import {
  PassengerSearchTripPayload,
  PublicBusStandOption,
} from '../../types/liveEta';
import { isSupabaseConfigured } from '../../services/supabaseClient';
import {
  fetchPublicBusStands,
  RealtimeConnectionStatus,
  searchPassengerLiveTrips,
  subscribeToLiveTrackingUpdates,
} from '../../services/liveTrackingService';
import { evaluateTripLiveEta } from '../../services/liveEtaEngine';
import { PassengerLiveTripCard } from './PassengerLiveTripCard';
import {
  PassengerTranslationKey,
  usePassengerTranslation,
} from '../../i18n';
import {
  ALL_REFERENCE_STAND_NAMES,
  searchReferenceTimetables,
} from '../../services/referenceTimetableService';
import { ReferenceTimetableResults } from './ReferenceTimetableResults';

interface SearchErrorKeys {
  fromStand?: PassengerTranslationKey;
  toStand?: PassengerTranslationKey;
  journeyDate?: PassengerTranslationKey;
}

function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function JourneySearchForm() {
  const { t, localizeStand } = usePassengerTranslation();

  const [fromStand, setFromStand] = useState('');
  const [toStand, setToStand] = useState('');
  const [journeyDate, setJourneyDate] = useState(getTodayIsoDate);
  const [errors, setErrors] = useState<SearchErrorKeys>({});
  const [submittedQuery, setSubmittedQuery] = useState<JourneySearchQuery | null>(
    null
  );

  const [standOptions, setStandOptions] = useState<PublicBusStandOption[]>([]);
  const [searchResults, setSearchResults] = useState<PassengerSearchTripPayload[]>(
    []
  );
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchErrorKey, setSearchErrorKey] = useState<PassengerTranslationKey | null>(
    null
  );
  const [schemaPending, setSchemaPending] = useState<boolean>(false);
  const [realtimeStatus, setRealtimeStatus] =
    useState<RealtimeConnectionStatus>('unavailable');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  // Periodic clock tick ensures stale GPS (>3 min) automatically transitions
  // to localized "Live location temporarily unavailable." without extra DB queries.
  const [clockMs, setClockMs] = useState<number>(() => Date.now());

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

  useEffect(() => {
    if (!isSupabaseConfigured) {
      return;
    }
    let cancelled = false;
    void fetchPublicBusStands()
      .then((res) => {
        if (!cancelled) {
          setStandOptions(res.stands);
        }
      })
      .catch(() => {
        // Non-blocking: passengers can still type stand names directly
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (searchResults.length === 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setClockMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [searchResults.length]);

  const executeSearch = useCallback(async (query: JourneySearchQuery) => {
    if (!isSupabaseConfigured) {
      setSearchResults([]);
      setSearchError(null);
      setSearchErrorKey(null);
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSearchError(null);
      setSearchErrorKey('search.errOffline');
      return;
    }

    setIsSearching(true);
    setSearchError(null);
    setSearchErrorKey(null);
    setSchemaPending(false);

    try {
      const response = await searchPassengerLiveTrips(
        query.fromStand,
        query.toStand,
        query.journeyDate
      );
      setSchemaPending(response.schemaPending);
      setSearchResults(response.trips);
      setClockMs(Date.now());
    } catch (err) {
      if (err instanceof Error && err.message) {
        setSearchError(err.message);
        setSearchErrorKey(null);
      } else {
        setSearchError(null);
        setSearchErrorKey('search.errLoadFailed');
      }
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  }, []);

  // Subscribe to Supabase Realtime updates only for genuine daily trip UUIDs
  // (exclude verified timetable preview rows prefixed with "tt-")
  const matchedTripIdsKey = useMemo(
    () =>
      searchResults
        .filter((r) => !r.trip_id.startsWith('tt-'))
        .map((r) => r.trip_id)
        .sort()
        .join(','),
    [searchResults]
  );

  useEffect(() => {
    if (!matchedTripIdsKey || schemaPending) {
      return;
    }
    const tripIds = matchedTripIdsKey.split(',').filter(Boolean);
    if (tripIds.length === 0) {
      return;
    }

    const unsubscribe = subscribeToLiveTrackingUpdates({
      channelName: `passenger-live-eta-${Date.now()}`,
      tripIds,
      onConnectionStatusChange: setRealtimeStatus,
      onGpsUpdate: (updatedLocation) => {
        setSearchResults((prev) =>
          prev.map((trip) =>
            trip.trip_id === updatedLocation.trip_id
              ? { ...trip, live_location: updatedLocation }
              : trip
          )
        );
        setClockMs(Date.now());
      },
      onStopEventUpdate: (updatedEvent) => {
        setSearchResults((prev) =>
          prev.map((trip) => {
            if (trip.trip_id !== updatedEvent.trip_id) {
              return trip;
            }
            const remaining = trip.stop_events.filter(
              (e) => e.route_stop_id !== updatedEvent.route_stop_id
            );
            return { ...trip, stop_events: [...remaining, updatedEvent] };
          })
        );
        setClockMs(Date.now());
      },
    });

    return unsubscribe;
  }, [matchedTripIdsKey, schemaPending]);

  const evaluatedTrips = useMemo(() => {
    return searchResults.map((trip) =>
      evaluateTripLiveEta(
        {
          tripId: trip.trip_id,
          tripCode: trip.trip_code,
          journeyDate: trip.journey_date,
          tripStatus: trip.trip_status,
          scheduledDeparture: trip.scheduled_departure,
          scheduledArrival: trip.scheduled_arrival,
          actualDeparture: trip.actual_departure,
          actualArrival: trip.actual_arrival,
          busId: trip.bus_id,
          busRegistrationNumber: trip.bus_registration_number,
          busTypeName: trip.bus_type_name,
          depotName: trip.depot_name,
          routeId: trip.route_id,
          routeCode: trip.route_code,
          routeName: trip.route_name,
          routeDistanceKm: trip.route_distance_km,
          routeEstimatedDurationMinutes: trip.route_estimated_duration_minutes,
          stops: trip.stops ?? [],
          liveLocation: trip.live_location ?? null,
          stopEvents: trip.stop_events ?? [],
          selectedBoardingStopId: trip.boarding_stop_id,
          selectedDestinationStopId: trip.destination_stop_id,
          serviceMode: trip.service_mode,
          serviceName: trip.service_name ?? null,
          timetableCode: trip.timetable_code ?? null,
          operatingDays: trip.operating_days ?? [],
          isVerifiedTimetable: trip.is_verified_timetable ?? false,
        },
        clockMs
      )
    );
  }, [searchResults, clockMs]);

  const serviceBreakdown = useMemo(() => {
    let liveTracked = 0;
    let scheduledTrips = 0;
    let verifiedTimetables = 0;
    for (const item of evaluatedTrips) {
      if (item.gpsValidation.isValidLive) {
        liveTracked += 1;
      } else if (item.serviceMode === 'verified_timetable') {
        verifiedTimetables += 1;
      } else {
        scheduledTrips += 1;
      }
    }
    return { liveTracked, scheduledTrips, verifiedTimetables };
  }, [evaluatedTrips]);

  const referenceMatches = useMemo(() => {
    if (!submittedQuery) {
      return [];
    }
    return searchReferenceTimetables(
      submittedQuery.fromStand,
      submittedQuery.toStand
    );
  }, [submittedQuery]);

  const mergedReferenceStandNames = useMemo(() => {
    const existingLower = new Set(
      standOptions.map((s) => s.name.trim().toLowerCase())
    );
    return ALL_REFERENCE_STAND_NAMES.filter(
      (name) => !existingLower.has(name.toLowerCase())
    );
  }, [standOptions]);

  function handleSwapStands() {
    setFromStand(toStand);
    setToStand(fromStand);
    setErrors({});
  }

  function handleReset() {
    setFromStand('');
    setToStand('');
    setJourneyDate(getTodayIsoDate());
    setErrors({});
    setSubmittedQuery(null);
    setSearchResults([]);
    setSearchError(null);
    setSearchErrorKey(null);
    setSchemaPending(false);
  }

  function validate(): SearchErrorKeys {
    const nextErrors: SearchErrorKeys = {};
    const cleanFrom = fromStand.trim();
    const cleanTo = toStand.trim();

    if (!cleanFrom) {
      nextErrors.fromStand = 'search.errFromRequired';
    }
    if (!cleanTo) {
      nextErrors.toStand = 'search.errToRequired';
    }
    if (
      cleanFrom &&
      cleanTo &&
      cleanFrom.toLowerCase() === cleanTo.toLowerCase()
    ) {
      nextErrors.toStand = 'search.errSameStands';
    }
    if (!journeyDate) {
      nextErrors.journeyDate = 'search.errDateRequired';
    }

    return nextErrors;
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setSubmittedQuery(null);
      return;
    }

    setErrors({});
    const query: JourneySearchQuery = {
      fromStand: fromStand.trim(),
      toStand: toStand.trim(),
      journeyDate,
    };
    setSubmittedQuery(query);
    void executeSearch(query);
  }

  const displayedSearchError = searchErrorKey ? t(searchErrorKey) : searchError;

  return (
    <div id="journey-search" className="scroll-mt-24">
      <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-1 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-xl font-bold text-navy-900 sm:text-2xl">
              {t('search.heading')}
            </h2>
            <p className="mt-1 text-sm text-slate-600">{t('search.subheading')}</p>
          </div>
          {submittedQuery && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex min-h-10 items-center gap-1.5 self-start rounded-md px-3 py-2 text-sm font-medium text-navy-800 hover:bg-blue-50 transition-colors whitespace-nowrap shrink-0 sm:self-auto"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              {t('search.clear')}
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-6">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
            {/* From Bus Stand */}
            <div className="lg:col-span-4">
              <label
                htmlFor="from-bus-stand"
                className="block text-sm font-semibold text-navy-900"
              >
                {t('search.fromLabel')}
              </label>
              <div className="relative mt-2">
                <MapPin
                  className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="from-bus-stand"
                  name="fromStand"
                  type="text"
                  list="msrtc-bus-stands-list"
                  value={fromStand}
                  onChange={(event) => {
                    setFromStand(event.target.value);
                    if (errors.fromStand) {
                      setErrors((prev) => ({ ...prev, fromStand: undefined }));
                    }
                  }}
                  placeholder={t('search.fromPlaceholder')}
                  autoComplete="off"
                  aria-invalid={Boolean(errors.fromStand)}
                  aria-describedby={
                    errors.fromStand ? 'from-stand-error' : undefined
                  }
                  className={`min-h-12 w-full rounded-lg border bg-white pl-11 pr-4 text-base text-slate-900 placeholder:text-slate-400 transition-colors ${
                    errors.fromStand
                      ? 'border-red-600'
                      : 'border-slate-300 hover:border-slate-400 focus:border-navy-800'
                  }`}
                />
              </div>
              {errors.fromStand && (
                <p
                  id="from-stand-error"
                  role="alert"
                  className="mt-1.5 text-sm text-red-700"
                >
                  {t(errors.fromStand)}
                </p>
              )}
            </div>

            {/* Swap Button */}
            <div className="flex items-end justify-start lg:col-span-1 lg:justify-center lg:pt-7">
              <button
                type="button"
                onClick={handleSwapStands}
                aria-label={t('search.swapAria')}
                title={t('search.swapTitle')}
                className="inline-flex h-12 w-12 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 text-navy-900 transition-colors duration-150 hover:border-navy-700 hover:bg-blue-50"
              >
                <ArrowLeftRight className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* To Bus Stand */}
            <div className="lg:col-span-4">
              <label
                htmlFor="to-bus-stand"
                className="block text-sm font-semibold text-navy-900"
              >
                {t('search.toLabel')}
              </label>
              <div className="relative mt-2">
                <MapPin
                  className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="to-bus-stand"
                  name="toStand"
                  type="text"
                  list="msrtc-bus-stands-list"
                  value={toStand}
                  onChange={(event) => {
                    setToStand(event.target.value);
                    if (errors.toStand) {
                      setErrors((prev) => ({ ...prev, toStand: undefined }));
                    }
                  }}
                  placeholder={t('search.toPlaceholder')}
                  autoComplete="off"
                  aria-invalid={Boolean(errors.toStand)}
                  aria-describedby={errors.toStand ? 'to-stand-error' : undefined}
                  className={`min-h-12 w-full rounded-lg border bg-white pl-11 pr-4 text-base text-slate-900 placeholder:text-slate-400 transition-colors ${
                    errors.toStand
                      ? 'border-red-600'
                      : 'border-slate-300 hover:border-slate-400 focus:border-navy-800'
                  }`}
                />
              </div>
              {errors.toStand && (
                <p
                  id="to-stand-error"
                  role="alert"
                  className="mt-1.5 text-sm text-red-700"
                >
                  {t(errors.toStand)}
                </p>
              )}
            </div>

            {/* Journey Date */}
            <div className="lg:col-span-3">
              <label
                htmlFor="journey-date"
                className="block text-sm font-semibold text-navy-900"
              >
                {t('search.dateLabel')}
              </label>
              <div className="relative mt-2">
                <Calendar
                  className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="journey-date"
                  name="journeyDate"
                  type="date"
                  value={journeyDate}
                  onChange={(event) => {
                    setJourneyDate(event.target.value);
                    if (errors.journeyDate) {
                      setErrors((prev) => ({ ...prev, journeyDate: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(errors.journeyDate)}
                  aria-describedby={
                    errors.journeyDate ? 'journey-date-error' : undefined
                  }
                  className={`min-h-12 w-full rounded-lg border bg-white pl-11 pr-3 text-base text-slate-900 tabular-nums transition-colors ${
                    errors.journeyDate
                      ? 'border-red-600'
                      : 'border-slate-300 hover:border-slate-400 focus:border-navy-800'
                  }`}
                />
              </div>
              {errors.journeyDate && (
                <p
                  id="journey-date-error"
                  role="alert"
                  className="mt-1.5 text-sm text-red-700"
                >
                  {t(errors.journeyDate)}
                </p>
              )}
            </div>
          </div>

          {/* Keep official database stand name as value so RPC search matches reliably */}
          <datalist id="msrtc-bus-stands-list">
            {standOptions.map((stand) => (
              <option key={stand.id} value={stand.name}>
                {localizeStand(stand.name)} · {localizeStand(stand.city)} ({stand.code})
              </option>
            ))}
            {mergedReferenceStandNames.map((standName) => (
              <option key={`ref-${standName}`} value={standName} />
            ))}
          </datalist>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-sm text-slate-600">{t('search.pilotNote')}</p>
              <Link
                to="/timetables"
                className="inline-block text-xs font-semibold text-navy-800 hover:underline"
              >
                Browse 15-Division Maharashtra MSRTC Timetables &amp; Depot Contacts →
              </Link>
            </div>
            <button
              type="submit"
              disabled={isSearching}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-navy-900 px-8 py-3 text-base font-semibold text-white transition-colors duration-150 hover:bg-navy-800 active:bg-navy-950 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isSearching ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="h-5 w-5" aria-hidden="true" />
              )}
              {isSearching ? t('search.searching') : t('search.submit')}
            </button>
          </div>
        </form>

        {/* Internet disconnected notice */}
        {!isOnline && (
          <div
            role="alert"
            className="mt-6 flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            <WifiOff className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">{t('search.offlineTitle')}</p>
              <p className="mt-0.5 text-xs">{t('search.offlineDesc')}</p>
            </div>
          </div>
        )}

        {/* Live Search Results Section */}
        {submittedQuery && (
          <div className="mt-6 space-y-4" aria-live="polite">
            {!isSupabaseConfigured ? (
              <div
                role="status"
                className="rounded-lg border border-blue-200 bg-blue-50 p-5"
              >
                <div className="flex items-start gap-3">
                  <Info
                    className="mt-0.5 h-5 w-5 shrink-0 text-navy-800"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-navy-900">
                      {t('search.backendNotConnectedTitle')}
                    </h3>
                    <p className="mt-1 text-sm leading-relaxed text-slate-700">
                      {t('search.backendNotConnectedDesc')}
                    </p>
                  </div>
                </div>
              </div>
            ) : schemaPending ? (
              <div
                role="status"
                className="rounded-lg border border-blue-200 bg-blue-50 p-5"
              >
                <div className="flex items-start gap-3">
                  <Info
                    className="mt-0.5 h-5 w-5 shrink-0 text-navy-800"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-navy-900">
                      {t('search.schemaPendingTitle')}
                    </h3>
                    <p className="mt-1 text-sm leading-relaxed text-slate-700">
                      {t('search.schemaPendingDesc')}
                    </p>
                  </div>
                </div>
              </div>
            ) : displayedSearchError ? (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-5 text-sm text-red-800"
              >
                <AlertTriangle
                  className="mt-0.5 h-5 w-5 shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <h3 className="font-semibold">{t('search.errorHeading')}</h3>
                  <p className="mt-1">{displayedSearchError}</p>
                </div>
              </div>
            ) : isSearching ? (
              <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-5 py-6 text-sm text-slate-700">
                <Loader2
                  className="h-4 w-4 animate-spin text-navy-800"
                  aria-hidden="true"
                />
                {t('search.loadingText')}
              </div>
            ) : evaluatedTrips.length === 0 ? (
              <div
                role="status"
                className="rounded-lg border border-slate-200 bg-slate-50 p-5"
              >
                <div className="flex items-start gap-3">
                  <Info
                    className="mt-0.5 h-5 w-5 shrink-0 text-navy-800"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-navy-900">
                      {t('search.noResultsTitle')}
                    </h3>
                    <p className="mt-1 text-sm leading-relaxed text-slate-700">
                      {t('search.noResultsDesc', {
                        from: localizeStand(submittedQuery.fromStand),
                        to: localizeStand(submittedQuery.toStand),
                        date: submittedQuery.journeyDate,
                      })}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-5">
                  <div>
                    <h3 className="text-base font-bold text-navy-900">
                      {evaluatedTrips.length === 1
                        ? t('search.serviceCountOne', { count: evaluatedTrips.length })
                        : t('search.serviceCountMany', { count: evaluatedTrips.length })}
                    </h3>
                    <p className="text-xs text-slate-600">
                      {localizeStand(submittedQuery.fromStand)} →{' '}
                      {localizeStand(submittedQuery.toStand)} ·{' '}
                      <span className="tabular-nums">{submittedQuery.journeyDate}</span>
                      {' · '}
                      <span className="font-semibold text-emerald-800 tabular-nums">
                        {t('search.liveTrackedCount', {
                          count: serviceBreakdown.liveTracked,
                        })}
                      </span>
                      {serviceBreakdown.scheduledTrips > 0 && (
                        <>
                          {' · '}
                          <span className="font-medium text-slate-700 tabular-nums">
                            {t('search.scheduledCount', {
                              count: serviceBreakdown.scheduledTrips,
                            })}
                          </span>
                        </>
                      )}
                      {serviceBreakdown.verifiedTimetables > 0 && (
                        <>
                          {' · '}
                          <span className="font-medium text-navy-800 tabular-nums">
                            {t('search.verifiedTimetableCount', {
                              count: serviceBreakdown.verifiedTimetables,
                            })}
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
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
                        ? t('search.realtimeActive')
                        : realtimeStatus === 'offline'
                          ? t('search.realtimeOffline')
                          : t('search.realtimeManual')}
                    </span>
                    <button
                      type="button"
                      onClick={() => void executeSearch(submittedQuery)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      {t('common.refresh')}
                    </button>
                  </div>
                </div>

                <div className="space-y-4">
                  {evaluatedTrips.map((evaluation, index) => (
                    <PassengerLiveTripCard
                      key={evaluation.tripId}
                      evaluation={evaluation}
                      defaultExpanded={index === 0}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* 15-Division Maharashtra MSRTC Reference Timetables (always available alongside live pilot trips) */}
            {!isSearching && (
              <ReferenceTimetableResults
                matches={referenceMatches}
                fromStand={submittedQuery.fromStand}
                toStand={submittedQuery.toStand}
              />
            )}

            {/* Non-intrusive Phase 12 Smart Advisor & Alternative Bus CTA */}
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
                  to={`/assistant?from=${encodeURIComponent(submittedQuery.fromStand)}&to=${encodeURIComponent(submittedQuery.toStand)}&date=${encodeURIComponent(submittedQuery.journeyDate)}`}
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
    </div>
  );
}
