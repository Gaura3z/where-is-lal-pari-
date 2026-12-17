import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bot,
  GitBranch,
  Globe,
  Info,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { StaffAiAnalyticsSnapshot } from '../../types/aiRecommendation';
import { fetchStaffAiAnalyticsSnapshot } from '../../services/aiRecommendationService';
import { formatDateTime } from '../corporation/corporationUi';
import { getLanguageMetadata } from '../../i18n';

interface StaffAiAnalyticsSectionProps {
  scopeLabel: string;
}

export function StaffAiAnalyticsSection({ scopeLabel }: StaffAiAnalyticsSectionProps) {
  const [snapshot, setSnapshot] = useState<StaffAiAnalyticsSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchStaffAiAnalyticsSnapshot();
      setSnapshot(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load AI recommendation analytics for your authorized scope.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-navy-900">
              AI Recommendation &amp; Travel Assistant Analytics
            </h2>
            <span className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-semibold text-navy-900">
              <ShieldCheck className="h-3.5 w-3.5 text-navy-700" aria-hidden="true" />
              {scopeLabel}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Privacy-preserving operational demand insights (most searched routes, unavailable
            corridors, alternative recommendations, and multilingual assistant usage). Strictly
            anonymized with zero passenger PII.
          </p>
        </div>

        <button
          type="button"
          disabled={isLoading}
          onClick={() => void loadAnalytics()}
          className="inline-flex min-h-9 items-center gap-1.5 self-start rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 disabled:opacity-50 sm:self-auto"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          Refresh Analytics
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {isLoading && !snapshot ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-navy-800" aria-hidden="true" />
          Loading role-scoped AI recommendation analytics…
        </div>
      ) : snapshot ? (
        <>
          {snapshot.schemaPending && (
            <div className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs text-navy-900">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
              <div>
                <p className="font-bold">Phase 12 Analytics Migration Pending</p>
                <p className="mt-0.5 text-slate-700">
                  Apply migration{' '}
                  <code className="font-mono">
                    20261206000400_phase12_ai_recommendation_analytics.sql
                  </code>{' '}
                  to persist and aggregate AI recommendation analytics across sessions.
                </p>
              </div>
            </div>
          )}

          {/* KPI Summary Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Smart Recommendation Queries</span>
                <Search className="h-4 w-4 text-navy-700" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold text-navy-900 tabular-nums">
                {snapshot.totalRecommendationSearches}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Verified direct &amp; preference-ranked searches
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>AI Travel Assistant Conversations</span>
                <Bot className="h-4 w-4 text-navy-700" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold text-navy-900 tabular-nums">
                {snapshot.totalAssistantConversations}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                Gemini live: {snapshot.geminiLiveResponses} · Fallback:{' '}
                {snapshot.fallbackResponses}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Alternative Bus Recommendations</span>
                <Sparkles className="h-4 w-4 text-navy-700" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold text-navy-900 tabular-nums">
                {snapshot.totalAlternativeRecommendations}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Triggered for full, cancelled, or delayed buses
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Delay-Aware Alerts Issued</span>
                <AlertTriangle className="h-4 w-4 text-red-700" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold text-red-700 tabular-nums">
                {snapshot.totalDelayAlerts}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Threshold: ≥ {snapshot.scoringConfig.significantDelayThresholdMinutes} min delay
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Unavailable Route Queries</span>
                <BarChart3 className="h-4 w-4 text-amber-700" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold text-amber-800 tabular-nums">
                {snapshot.totalUnavailableRouteQueries}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Corridors where no direct bus had available seats
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Verified Connecting Journeys</span>
                <GitBranch className="h-4 w-4 text-navy-700" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-bold text-navy-900 tabular-nums">
                {snapshot.totalConnectingSuggestions}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                Transfer window: {snapshot.scoringConfig.minTransferMinutes}–
                {snapshot.scoringConfig.maxTransferMinutes} min
              </p>
            </div>
          </div>

          {/* Tables Row 1: Most Searched Routes & Common Unavailable Routes */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-3.5">
                <h3 className="text-sm font-bold text-navy-900">Most Searched Routes</h3>
                <p className="text-xs text-slate-500">
                  Top passenger origin–destination corridors in your authorized scope
                </p>
              </div>
              {snapshot.mostSearchedRoutes.length === 0 ? (
                <p className="p-5 text-xs text-slate-500">
                  No anonymized recommendation searches recorded in this scope yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Corridor</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Searches</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Alternatives</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Delay Alerts</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {snapshot.mostSearchedRoutes.map((row, idx) => (
                        <tr key={`${row.fromStand}-${row.toStand}-${idx}`}>
                          <td className="px-4 py-2.5 font-semibold text-navy-900">
                            {row.fromStand} → {row.toStand}
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold text-slate-900 tabular-nums">
                            {row.searchCount}
                          </td>
                          <td className="px-4 py-2.5 text-right text-slate-700 tabular-nums">
                            {row.alternativesShownCount}
                          </td>
                          <td className="px-4 py-2.5 text-right text-red-700 tabular-nums">
                            {row.delayAlertsCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-3.5">
                <h3 className="text-sm font-bold text-navy-900">
                  Common Unavailable Routes (Demand Gap)
                </h3>
                <p className="text-xs text-slate-500">
                  Corridors where passengers found zero available direct buses
                </p>
              </div>
              {snapshot.commonUnavailableRoutes.length === 0 ? (
                <p className="p-5 text-xs text-slate-500">
                  No unavailable-route events recorded in this scope yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Corridor</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Unavailable Hits</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Connecting Suggested</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {snapshot.commonUnavailableRoutes.map((row, idx) => (
                        <tr key={`unavail-${row.fromStand}-${row.toStand}-${idx}`}>
                          <td className="px-4 py-2.5 font-semibold text-navy-900">
                            {row.fromStand} → {row.toStand}
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold text-amber-800 tabular-nums">
                            {row.unavailableCount}
                          </td>
                          <td className="px-4 py-2.5 text-right text-slate-700 tabular-nums">
                            {row.connectingSuggestedCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {/* Tables Row 2: Frequently Requested Journeys & Multilingual Breakdown */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-3.5">
                <h3 className="text-sm font-bold text-navy-900">
                  Frequently Requested Journeys (By Date)
                </h3>
                <p className="text-xs text-slate-500">
                  Highest-demand route and travel date combinations
                </p>
              </div>
              {snapshot.frequentlyRequestedJourneys.length === 0 ? (
                <p className="p-5 text-xs text-slate-500">
                  No dated journey requests recorded yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Journey</th>
                        <th className="px-4 py-2.5 font-semibold">Travel Date</th>
                        <th className="px-4 py-2.5 text-right font-semibold">Requests</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {snapshot.frequentlyRequestedJourneys.map((row, idx) => (
                        <tr key={`journey-${idx}`}>
                          <td className="px-4 py-2.5 font-semibold text-navy-900">
                            {row.fromStand} → {row.toStand}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600 tabular-nums">
                            {row.journeyDate ?? 'Any Date'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold text-slate-900 tabular-nums">
                            {row.requestCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-navy-900">
                    Multilingual Usage &amp; Scoring Weights
                  </h3>
                  <p className="text-xs text-slate-500">
                    Passenger language distribution and active deterministic ranking rules
                  </p>
                </div>
                <Globe className="h-4 w-4 text-navy-700" aria-hidden="true" />
              </div>

              {snapshot.languageUsage.length === 0 ? (
                <p className="text-xs text-slate-500">No language usage recorded yet.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {snapshot.languageUsage.map((item) => {
                    const meta = getLanguageMetadata(item.languageCode);
                    return (
                      <div
                        key={item.languageCode}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                      >
                        <p className="text-xs font-semibold text-navy-900">
                          {meta.nativeName}
                        </p>
                        <p className="text-lg font-bold text-slate-900 tabular-nums">
                          {item.count}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-700">
                <p className="font-bold text-navy-900">
                  Active Configurable Scoring Weights
                </p>
                <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1 tabular-nums sm:grid-cols-3">
                  <span>Availability: {snapshot.scoringConfig.availabilityWeight}</span>
                  <span>Arrival Time: {snapshot.scoringConfig.arrivalWeight}</span>
                  <span>Departure Pref: {snapshot.scoringConfig.departurePreferenceWeight}</span>
                  <span>Duration: {snapshot.scoringConfig.durationWeight}</span>
                  <span>Punctuality: {snapshot.scoringConfig.punctualityWeight}</span>
                  <span>Direct Bonus: +{snapshot.scoringConfig.directRouteBonus}</span>
                </div>
              </div>

              <p className="text-[11px] text-slate-400 tabular-nums">
                Last refreshed: {formatDateTime(snapshot.fetchedAt)}
              </p>
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
