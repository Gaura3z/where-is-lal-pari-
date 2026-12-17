import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  Calendar,
  Info,
  Loader2,
  MapPin,
  ShieldCheck,
  Sparkles,
  Ticket,
} from 'lucide-react';
import type {
  AiProviderHealthStatus,
  DepartureTimeWindow,
  PassengerJourneyPreferences,
  RecommendationPreferenceMode,
  SmartRecommendationResponse,
} from '../../types/aiRecommendation';
import type { PublicBusStandOption } from '../../types/liveEta';
import { isSupabaseConfigured } from '../../services/supabaseClient';
import { fetchPublicBusStands } from '../../services/liveTrackingService';
import {
  fetchAiProviderStatus,
  fetchSmartBusRecommendations,
} from '../../services/aiRecommendationService';
import { DEFAULT_PASSENGER_PREFERENCES } from '../../services/recommendationEngine';
import {
  AlternativeBusCard,
  ConnectingJourneyCard,
  RecommendedBusCard,
} from '../../components/ai/RecommendedBusCard';
import { AiTravelAssistantPanel } from '../../components/ai/AiTravelAssistantPanel';
import { formatTimeOnly } from '../../components/corporation/corporationUi';
import { usePassengerTranslation } from '../../i18n';

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function PassengerAiAssistantPage() {
  const [searchParams] = useSearchParams();
  const { language, t, localizeStand } = usePassengerTranslation();

  const [fromStand, setFromStand] = useState(() => searchParams.get('from') ?? '');
  const [toStand, setToStand] = useState(() => searchParams.get('to') ?? '');
  const [journeyDate, setJourneyDate] = useState(
    () => searchParams.get('date') ?? getTodayIsoDate()
  );
  const [preferences, setPreferences] = useState<PassengerJourneyPreferences>(
    DEFAULT_PASSENGER_PREFERENCES
  );

  const [standOptions, setStandOptions] = useState<PublicBusStandOption[]>([]);
  const [providerStatus, setProviderStatus] = useState<AiProviderHealthStatus | null>(null);
  const [recommendation, setRecommendation] = useState<SmartRecommendationResponse | null>(
    null
  );
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetchAiProviderStatus().then(setProviderStatus);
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

  const runRecommendationSearch = useCallback(
    async (
      fromVal: string,
      toVal: string,
      dateVal: string,
      prefs: PassengerJourneyPreferences
    ) => {
      const cleanFrom = fromVal.trim();
      const cleanTo = toVal.trim();

      if (!cleanFrom || !cleanTo || !dateVal) {
        setError(t('ai.errSelectRoute'));
        return;
      }
      if (cleanFrom.toLowerCase() === cleanTo.toLowerCase()) {
        setError(t('ai.errSameStands'));
        return;
      }

      setError(null);
      setIsLoading(true);
      try {
        const result = await fetchSmartBusRecommendations({
          fromStand: cleanFrom,
          toStand: cleanTo,
          journeyDate: dateVal,
          language,
          preferences: prefs,
          includeAiSummary: true,
        });
        setRecommendation(result);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load verified bus recommendations right now.'
        );
      } finally {
        setIsLoading(false);
      }
    },
    [language, t]
  );

  useEffect(() => {
    const qFrom = searchParams.get('from');
    const qTo = searchParams.get('to');
    const qDate = searchParams.get('date') ?? getTodayIsoDate();
    if (qFrom && qTo) {
      void runRecommendationSearch(qFrom, qTo, qDate, DEFAULT_PASSENGER_PREFERENCES);
    }
  }, [searchParams, runRecommendationSearch]);

  function handleFormSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void runRecommendationSearch(fromStand, toStand, journeyDate, preferences);
  }

  return (
    <div className="bg-slate-50 pb-16">
      {/* Government-Style Navy Header Band */}
      <section className="bg-navy-900 py-10 text-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-3xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-200">
                {t('ai.eyebrow')}
              </p>
              <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-4xl">
                {t('ai.title')}
              </h1>
              <p className="mt-2 text-sm text-slate-200 sm:text-base">
                {t('ai.subtitle')}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2.5 text-xs">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-blue-300/35 bg-navy-800 px-3 py-1 font-semibold text-blue-100">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                  {t('ai.groundedBadge')}
                </span>
                {providerStatus && (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-blue-300/35 bg-navy-800 px-3 py-1 font-semibold text-slate-200">
                    <Sparkles className="h-3.5 w-3.5 text-blue-200" aria-hidden="true" />
                    {providerStatus.geminiConfigured
                      ? t('ai.providerLive')
                      : t('ai.providerFallback')}
                  </span>
                )}
              </div>
            </div>

            <Link
              to="/book"
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-blue-300/40 bg-navy-800 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-navy-700"
            >
              <Ticket className="h-4 w-4" aria-hidden="true" />
              {t('nav.book')}
            </Link>
          </div>
        </div>
      </section>

      {/* Transparent Deterministic Fallback Banner when Gemini Key is Unconfigured */}
      {providerStatus && !providerStatus.geminiConfigured && (
        <div className="border-b border-blue-200 bg-blue-50">
          <div className="mx-auto flex max-w-6xl items-start gap-2.5 px-4 py-2.5 text-xs text-navy-900 sm:px-6 lg:px-8">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
            <p>{t('ai.fallbackNotice')}</p>
          </div>
        </div>
      )}

      {/* Main Responsive 2-Column Layout */}
      <div className="mx-auto mt-8 max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* Left Column (7 cols): Smart Recommendation Planner & Ranked Results */}
          <div className="space-y-6 lg:col-span-7">
            <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <h2 className="text-lg font-bold text-navy-900">{t('ai.plannerHeading')}</h2>
              <p className="mt-1 text-xs text-slate-600">{t('ai.plannerSubheading')}</p>

              <form onSubmit={handleFormSubmit} className="mt-5 space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-11 sm:items-end">
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="ai-from-stand"
                      className="block text-xs font-semibold text-navy-900"
                    >
                      {t('search.fromLabel')}
                    </label>
                    <div className="relative mt-1.5">
                      <MapPin
                        className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        id="ai-from-stand"
                        type="text"
                        list="msrtc-ai-stands"
                        value={fromStand}
                        onChange={(e) => setFromStand(e.target.value)}
                        placeholder={t('search.fromPlaceholder')}
                        className="min-h-11 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800"
                      />
                    </div>
                  </div>

                  <div className="flex justify-start sm:col-span-1 sm:justify-center">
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

                  <div className="sm:col-span-5">
                    <label
                      htmlFor="ai-to-stand"
                      className="block text-xs font-semibold text-navy-900"
                    >
                      {t('search.toLabel')}
                    </label>
                    <div className="relative mt-1.5">
                      <MapPin
                        className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        id="ai-to-stand"
                        type="text"
                        list="msrtc-ai-stands"
                        value={toStand}
                        onChange={(e) => setToStand(e.target.value)}
                        placeholder={t('search.toPlaceholder')}
                        className="min-h-11 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-navy-800"
                      />
                    </div>
                  </div>
                </div>

                <datalist id="msrtc-ai-stands">
                  {standOptions.map((s) => (
                    <option key={s.id} value={s.name}>
                      {localizeStand(s.name)} · {localizeStand(s.city)} ({s.code})
                    </option>
                  ))}
                </datalist>

                {/* Preferences Grid (Privacy-Preserving) */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="ai-journey-date"
                      className="block text-xs font-semibold text-navy-900"
                    >
                      {t('search.dateLabel')}
                    </label>
                    <div className="relative mt-1.5">
                      <Calendar
                        className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        id="ai-journey-date"
                        type="date"
                        value={journeyDate}
                        onChange={(e) => setJourneyDate(e.target.value)}
                        className="min-h-11 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-2 text-sm text-slate-900 tabular-nums focus:border-navy-800"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="ai-pref-mode"
                      className="block text-xs font-semibold text-navy-900"
                    >
                      {t('ai.preferenceModeLabel')}
                    </label>
                    <select
                      id="ai-pref-mode"
                      value={preferences.mode}
                      onChange={(e) =>
                        setPreferences((prev) => ({
                          ...prev,
                          mode: e.target.value as RecommendationPreferenceMode,
                        }))
                      }
                      className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800"
                    >
                      <option value="balanced">{t('ai.prefBalanced')}</option>
                      <option value="earliest_arrival">{t('ai.prefEarliestArrival')}</option>
                      <option value="earliest_departure">
                        {t('ai.prefEarliestDeparture')}
                      </option>
                      <option value="shortest_duration">
                        {t('ai.prefShortestDuration')}
                      </option>
                      <option value="direct_preferred">{t('ai.prefDirectPreferred')}</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="ai-dep-window"
                      className="block text-xs font-semibold text-navy-900"
                    >
                      {t('ai.departureWindowLabel')}
                    </label>
                    <select
                      id="ai-dep-window"
                      value={preferences.departureWindow}
                      onChange={(e) =>
                        setPreferences((prev) => ({
                          ...prev,
                          departureWindow: e.target.value as DepartureTimeWindow,
                        }))
                      }
                      className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-navy-800"
                    >
                      <option value="any">{t('ai.windowAny')}</option>
                      <option value="morning">{t('ai.windowMorning')}</option>
                      <option value="afternoon">{t('ai.windowAfternoon')}</option>
                      <option value="evening">{t('ai.windowEvening')}</option>
                      <option value="night">{t('ai.windowNight')}</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                      <span>{t('ai.seatsNeededLabel')}</span>
                      <select
                        value={preferences.minSeatsRequired}
                        onChange={(e) =>
                          setPreferences((prev) => ({
                            ...prev,
                            minSeatsRequired: Number(e.target.value),
                          }))
                        }
                        className="min-h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-navy-900 tabular-nums"
                      >
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={preferences.directOnly}
                        onChange={(e) =>
                          setPreferences((prev) => ({
                            ...prev,
                            directOnly: e.target.checked,
                          }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-navy-900"
                      />
                      <span>{t('ai.directOnlyLabel')}</span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-navy-900 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-60"
                  >
                    {isLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                    )}
                    {isLoading ? t('ai.analyzingBtn') : t('ai.getRecommendationsBtn')}
                  </button>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}
              </form>
            </div>

            {/* Recommendation Results */}
            {recommendation && (
              <div className="space-y-5" aria-live="polite">
                {/* Phase 8 Delay Alert Advisory */}
                {recommendation.delayAlert && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-200 bg-red-50 p-4 space-y-1.5"
                  >
                    <div className="flex items-center gap-2 text-sm font-bold text-red-900">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                      {t('ai.delayAlertHeading')}
                    </div>
                    <p className="text-xs leading-relaxed text-red-900">
                      {recommendation.delayAlert.alertMessage}
                    </p>
                    <p className="text-[11px] font-medium text-red-800">
                      {t('ai.bookingUntouchedNote')}
                    </p>
                  </div>
                )}

                {/* Summary Box */}
                <div className="rounded-xl border border-blue-200 bg-white p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-navy-900">
                      <Sparkles className="h-3.5 w-3.5 text-navy-800" aria-hidden="true" />
                      {recommendation.aiProviderStatus === 'gemini_live'
                        ? t('ai.providerLive')
                        : t('ai.providerFallback')}
                    </span>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {localizeStand(recommendation.query.fromStand)} →{' '}
                      {localizeStand(recommendation.query.toStand)} ·{' '}
                      {recommendation.query.journeyDate}
                    </span>
                  </div>
                  <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-800">
                    {recommendation.summaryText}
                  </p>
                </div>

                {/* Recommended Verified Buses */}
                {recommendation.recommendedBuses.length > 0 ? (
                  <div className="space-y-3">
                    <h3 className="text-base font-bold text-navy-900">
                      {t('ai.recommendedHeading', {
                        count: recommendation.recommendedBuses.length,
                      })}
                    </h3>
                    {recommendation.recommendedBuses.map((opt, idx) => (
                      <RecommendedBusCard
                        key={opt.service.tripId}
                        option={opt}
                        isTopPick={idx === 0}
                      />
                    ))}
                  </div>
                ) : recommendation.connectingJourneys.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-700">
                    <p className="font-bold text-navy-900">{t('ai.noServicesTitle')}</p>
                    <p className="mt-1 text-xs text-slate-600">{t('ai.noServicesDesc')}</p>
                  </div>
                ) : null}

                {/* Verified Alternatives */}
                {recommendation.alternatives.length > 0 && (
                  <div className="space-y-3">
                    <div>
                      <h3 className="text-base font-bold text-navy-900">
                        {t('ai.alternativesHeading', {
                          count: recommendation.alternatives.length,
                        })}
                      </h3>
                      <p className="text-xs text-slate-600">
                        {t('ai.alternativesSubheading')}
                      </p>
                    </div>
                    {recommendation.alternatives.map((alt) => (
                      <AlternativeBusCard
                        key={`alt-${alt.service.tripId}`}
                        alternative={alt}
                      />
                    ))}
                  </div>
                )}

                {/* Verified Connecting Journeys */}
                {recommendation.connectingJourneys.length > 0 && (
                  <div className="space-y-3">
                    <div>
                      <h3 className="text-base font-bold text-navy-900">
                        {t('ai.connectingHeading', {
                          count: recommendation.connectingJourneys.length,
                        })}
                      </h3>
                      <p className="text-xs text-slate-600">
                        {t('ai.connectingSubheading')}
                      </p>
                    </div>
                    {recommendation.connectingJourneys.map((conn) => (
                      <ConnectingJourneyCard key={conn.id} journey={conn} />
                    ))}
                  </div>
                )}

                {/* Unavailable Direct Services (Full / Cancelled) Disclosure */}
                {recommendation.unavailableDirectServices.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                        {t('ai.unavailableDirectHeading', {
                          count: recommendation.unavailableDirectServices.length,
                        })}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {t('ai.unavailableDirectDesc')}
                      </p>
                    </div>
                    <ul className="divide-y divide-slate-100 text-xs">
                      {recommendation.unavailableDirectServices.map((u) => (
                        <li
                          key={u.service.tripId}
                          className="flex flex-wrap items-center justify-between gap-2 py-2"
                        >
                          <span className="font-semibold text-slate-700 tabular-nums">
                            {u.service.busRegistrationNumber ?? u.service.tripCode} ·{' '}
                            {formatTimeOnly(u.service.scheduledDeparture)}
                          </span>
                          <span className="rounded border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                            {u.ineligibleReason === 'cancelled'
                              ? t('delay.CANCELLED')
                              : t('booking.soldOut')}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Column (5 cols): Interactive Multilingual AI Travel Assistant */}
          <div className="lg:col-span-5 lg:sticky lg:top-20">
            <AiTravelAssistantPanel
              fromStand={fromStand}
              toStand={toStand}
              journeyDate={journeyDate}
              preferences={preferences}
              onRecommendationSnapshotReceived={(snapshot) => {
                setRecommendation(snapshot);
                if (!fromStand && snapshot.query.fromStand) {
                  setFromStand(snapshot.query.fromStand);
                }
                if (!toStand && snapshot.query.toStand) {
                  setToStand(snapshot.query.toStand);
                }
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
