import type {
  AiProviderHealthStatus,
  AiTravelAssistantChatRequest,
  AiTravelAssistantChatResponse,
  PassengerJourneyPreferences,
  SmartRecommendationResponse,
  StaffAiAnalyticsSnapshot,
} from '../types/aiRecommendation';
import { SupportedLanguage } from '../types/navigation';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';
import { DEFAULT_RECOMMENDATION_SCORING_CONFIG } from './recommendationEngine';

export async function fetchAiProviderStatus(): Promise<AiProviderHealthStatus> {
  try {
    const res = await fetch('/api/ai/status');
    if (!res.ok) {
      throw new Error('Unable to check AI provider status.');
    }
    return (await res.json()) as AiProviderHealthStatus;
  } catch {
    return {
      geminiConfigured: false,
      activeModel: null,
      fallbackEnabled: true,
      statusMessage:
        'Smart recommendations are operating in verified deterministic fallback mode.',
    };
  }
}

export async function fetchSmartBusRecommendations(params: {
  fromStand: string;
  toStand: string;
  journeyDate: string;
  language: SupportedLanguage;
  preferences?: Partial<PassengerJourneyPreferences>;
  selectedTripId?: string | null;
  includeAiSummary?: boolean;
}): Promise<SmartRecommendationResponse> {
  const res = await fetch('/api/ai/recommend', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = (await res.json()) as SmartRecommendationResponse & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error ?? 'Unable to load smart bus recommendations.');
  }
  return payload;
}

export async function sendAiTravelAssistantMessage(
  request: AiTravelAssistantChatRequest
): Promise<AiTravelAssistantChatResponse> {
  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  const payload = (await res.json()) as AiTravelAssistantChatResponse & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error ?? 'Unable to reach the AI Travel Assistant.');
  }
  return payload;
}

export async function fetchStaffAiAnalyticsSnapshot(): Promise<StaffAiAnalyticsSnapshot> {
  if (!isSupabaseConfigured) {
    return {
      fetchedAt: new Date().toISOString(),
      schemaPending: false,
      scopeRole: 'unavailable',
      totalRecommendationSearches: 0,
      totalAssistantConversations: 0,
      totalAlternativeRecommendations: 0,
      totalDelayAlerts: 0,
      totalUnavailableRouteQueries: 0,
      totalConnectingSuggestions: 0,
      geminiLiveResponses: 0,
      fallbackResponses: 0,
      mostSearchedRoutes: [],
      frequentlyRequestedJourneys: [],
      commonUnavailableRoutes: [],
      languageUsage: [],
      scoringConfig: DEFAULT_RECOMMENDATION_SCORING_CONFIG,
      warnings: ['Supabase is not configured.'],
    };
  }

  const client = getSupabaseClient();
  const { data: sessionData } = await client.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) {
    throw new Error('Staff authentication session is required to view AI analytics.');
  }

  const res = await fetch('/api/ai/staff/analytics', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const payload = (await res.json()) as StaffAiAnalyticsSnapshot & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error ?? 'Unable to load AI recommendation analytics.');
  }
  return payload;
}
