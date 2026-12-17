import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { SupportedLanguage } from '../../src/types/navigation.ts';
import type { AiChatHistoryTurn } from '../../src/types/aiRecommendation.ts';

export const GEMINI_RECOMMENDATION_MODEL = 'gemini-4-hydrogen';

const LANGUAGE_INSTRUCTIONS: Record<SupportedLanguage, string> = {
  [SupportedLanguage.English]: 'English',
  [SupportedLanguage.Marathi]: 'Marathi (मराठी, Devanagari script)',
  [SupportedLanguage.Hindi]: 'Hindi (हिन्दी, Devanagari script)',
  [SupportedLanguage.Gujarati]: 'Gujarati (ગુજરાતી, Gujarati script)',
  [SupportedLanguage.Kannada]: 'Kannada (ಕನ್ನಡ, Kannada script)',
  [SupportedLanguage.Telugu]: 'Telugu (తెలుగు, Telugu script)',
};

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = '';

export function isGeminiConfigured(): boolean {
  return (process.env.GEMINI_API_KEY ?? '').trim().length > 0;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) {
    return null;
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

function buildMsrtcSystemInstruction(language: SupportedLanguage): string {
  const targetLang = LANGUAGE_INSTRUCTIONS[language] ?? 'English';
  return [
    'You are the official Smart Bus Travel Advisor for "Where Is My Lal Pari" (Maharashtra State Road Transport Corporation — MSRTC).',
    `Respond strictly in ${targetLang}.`,
    'CRITICAL GROUNDING & ACCURACY RULES:',
    '1. Answer EXCLUSIVELY using the verified JSON data supplied in the user context. NEVER invent, guess, or assume any bus number, schedule, departure/arrival time, seat count, ticket fare, GPS location, delay figure, route, or transfer.',
    '2. If no verified bus service, seat count, fare, or live GPS information is present in the JSON context, state clearly and politely that verified information is currently unavailable.',
    '3. Keep all official bus registration numbers (e.g. MH-20-BL-1234), trip codes, route codes, PNR numbers (MSRTC-...), dates, times, and ₹ fare values verbatim.',
    '4. NEVER claim to book, cancel, refund, or modify any passenger reservation. Always state clearly that bookings are never automatically cancelled or altered and direct passengers to use the Book Ticket or My Bookings pages for any action.',
    '5. Never recommend a bus marked cancelled, completed, or 0 available seats as available; instead highlight verified alternatives or verified connecting journeys present in the JSON context.',
    '6. Keep responses concise, structured, factual, and courteous (under 180 words unless listing multiple verified options). Plain text only without raw markdown code blocks.',
  ].join('\n');
}

export interface GeminiGenerationResult {
  ok: boolean;
  text: string | null;
  model: string | null;
  notice: string | null;
}

/**
 * Generates a strictly grounded multilingual explanation or travel assistant reply
 * via Gemini (`gemini-4-hydrogen`) on the server side only.
 * Never fabricates a Gemini response when the API key is missing or upstream fails.
 */
export async function generateGroundedMsrtcAdvice(params: {
  language: SupportedLanguage;
  userPrompt: string;
  verifiedContextJson: Record<string, unknown>;
  history?: AiChatHistoryTurn[];
}): Promise<GeminiGenerationResult> {
  const client = getGeminiClient();
  if (!client) {
    return {
      ok: false,
      text: null,
      model: null,
      notice:
        'AI language assistant is currently operating in verified deterministic mode because server GEMINI_API_KEY is not configured. All bus recommendations, availability, and alternatives remain live from the verified MSRTC database.',
    };
  }

  try {
    const safeHistory = (params.history ?? [])
      .slice(-6)
      .filter((turn) => typeof turn.text === 'string' && turn.text.trim().length > 0)
      .map((turn) => ({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.text.trim().slice(0, 800) }],
      }));

    const groundedUserMessage = [
      'PASSENGER REQUEST:',
      params.userPrompt.trim().slice(0, 800),
      '',
      'VERIFIED MSRTC BACKEND DATA (SOURCE OF TRUTH — DO NOT INVENT ANYTHING OUTSIDE THIS JSON):',
      JSON.stringify(params.verifiedContextJson),
    ].join('\n');

    const response = await client.models.generateContent({
      model: GEMINI_RECOMMENDATION_MODEL,
      contents: [
        ...safeHistory,
        {
          role: 'user',
          parts: [{ text: groundedUserMessage }],
        },
      ],
      config: {
        systemInstruction: buildMsrtcSystemInstruction(params.language),
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW,
        },
      },
    });

    const text = (response.text ?? '').trim();
    if (!text) {
      return {
        ok: false,
        text: null,
        model: GEMINI_RECOMMENDATION_MODEL,
        notice:
          'AI provider returned an empty response. Showing verified deterministic recommendations from the MSRTC database.',
      };
    }

    return {
      ok: true,
      text,
      model: GEMINI_RECOMMENDATION_MODEL,
      notice: null,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Unknown AI provider error';
    console.warn('[Phase 12 AI] Gemini call failed, using deterministic fallback:', errMsg);
    return {
      ok: false,
      text: null,
      model: GEMINI_RECOMMENDATION_MODEL,
      notice:
        'AI language provider is temporarily unavailable. Showing verified deterministic recommendations from the MSRTC database.',
    };
  }
}
