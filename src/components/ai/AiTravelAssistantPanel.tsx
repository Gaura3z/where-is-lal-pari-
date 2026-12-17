import { FormEvent, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  Send,
  ShieldCheck,
  User,
} from 'lucide-react';
import type {
  AiChatHistoryTurn,
  AiProviderStatus,
  PassengerJourneyPreferences,
  SmartRecommendationResponse,
} from '../../types/aiRecommendation';
import { sendAiTravelAssistantMessage } from '../../services/aiRecommendationService';
import { usePassengerTranslation } from '../../i18n';

interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  aiProviderStatus?: AiProviderStatus;
  aiNotice?: string | null;
  delayAlertMessage?: string | null;
  verifiedTimestamp?: string;
}

interface AiTravelAssistantPanelProps {
  fromStand: string;
  toStand: string;
  journeyDate: string;
  preferences: PassengerJourneyPreferences;
  onRecommendationSnapshotReceived?: (snapshot: SmartRecommendationResponse) => void;
}

export function AiTravelAssistantPanel({
  fromStand,
  toStand,
  journeyDate,
  preferences,
  onRecommendationSnapshotReceived,
}: AiTravelAssistantPanelProps) {
  const { language, t } = usePassengerTranslation();

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  // Optional read-only booked bus delay check (PNR + Registered Mobile)
  const [showPnrCheck, setShowPnrCheck] = useState(false);
  const [pnrNumber, setPnrNumber] = useState('');
  const [contactMobile, setContactMobile] = useState('');

  const suggestedQuestions = [t('ai.q1'), t('ai.q2'), t('ai.q3'), t('ai.q4')];

  async function submitQuestion(rawQuestion: string) {
    const clean = rawQuestion.trim();
    if (!clean || isSending) return;

    setChatError(null);
    const userMsg: ChatMessageItem = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: clean,
    };

    const historyPayload: AiChatHistoryTurn[] = messages.slice(-6).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setInputText('');
    setIsSending(true);

    try {
      const res = await sendAiTravelAssistantMessage({
        message: clean,
        language,
        fromStand: fromStand.trim() || undefined,
        toStand: toStand.trim() || undefined,
        journeyDate: journeyDate || undefined,
        preferences,
        pnrNumber: showPnrCheck && pnrNumber.trim() ? pnrNumber.trim().toUpperCase() : undefined,
        contactMobile:
          showPnrCheck && contactMobile.trim()
            ? contactMobile.replace(/\D/g, '')
            : undefined,
        history: historyPayload,
      });

      if (res.recommendationSnapshot && onRecommendationSnapshotReceived) {
        onRecommendationSnapshotReceived(res.recommendationSnapshot);
      }

      const assistantMsg: ChatMessageItem = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        text: res.reply,
        aiProviderStatus: res.aiProviderStatus,
        aiNotice: res.aiNotice,
        delayAlertMessage: res.recommendationSnapshot?.delayAlert?.alertMessage ?? null,
        verifiedTimestamp: res.verifiedDataTimestamp,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setChatError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the MSRTC AI Travel Assistant right now.'
      );
    } finally {
      setIsSending(false);
    }
  }

  function handleFormSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void submitQuestion(inputText);
  }

  return (
    <section
      aria-label={t('ai.chatHeading')}
      className="flex flex-col rounded-xl border border-slate-200 bg-white overflow-hidden"
    >
      {/* Panel Header */}
      <div className="border-b border-slate-200 bg-navy-900 px-5 py-4 text-white">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-navy-800 border border-blue-300/30">
            <Bot className="h-5 w-5 text-blue-200" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold leading-snug">{t('ai.chatHeading')}</h2>
            <p className="text-xs text-slate-200">{t('ai.chatSubheading')}</p>
          </div>
        </div>
      </div>

      {/* Optional Read-Only Booked Bus Delay Check */}
      <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5">
        <button
          type="button"
          onClick={() => setShowPnrCheck((prev) => !prev)}
          className="flex w-full items-center justify-between text-left text-xs font-semibold text-navy-900"
        >
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-navy-700" aria-hidden="true" />
            {t('ai.pnrCheckToggle')}
          </span>
          {showPnrCheck ? (
            <ChevronUp className="h-4 w-4 text-slate-500" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
          )}
        </button>

        {showPnrCheck && (
          <div className="mt-2.5 space-y-2.5">
            <p className="text-[11px] leading-relaxed text-slate-600">
              {t('ai.pnrCheckHint')}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={pnrNumber}
                onChange={(e) => setPnrNumber(e.target.value.toUpperCase())}
                placeholder={t('myBookings.pnrPlaceholder')}
                aria-label={t('myBookings.pnrLabel')}
                className="min-h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900 font-mono"
              />
              <input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={contactMobile}
                onChange={(e) => setContactMobile(e.target.value.replace(/\D/g, ''))}
                placeholder={t('myBookings.mobileLabel')}
                aria-label={t('myBookings.mobileLabel')}
                className="min-h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900 tabular-nums"
              />
            </div>
          </div>
        )}
      </div>

      {/* Conversation Timeline */}
      <div className="flex-1 space-y-3 overflow-y-auto p-4 max-h-[420px] min-h-[260px] bg-slate-50/50">
        {/* Welcome Message */}
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-navy-900 text-white">
            <Bot className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs leading-relaxed text-slate-800">
            <p>{t('ai.chatWelcome')}</p>
            <p className="mt-1.5 text-[11px] font-medium text-navy-800">
              {t('ai.groundedBadge')}
            </p>
          </div>
        </div>

        {/* Messages */}
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex items-start gap-2.5 ${
              msg.role === 'user' ? 'flex-row-reverse' : ''
            }`}
          >
            <div
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                msg.role === 'user'
                  ? 'bg-blue-100 text-navy-900'
                  : 'bg-navy-900 text-white'
              }`}
            >
              {msg.role === 'user' ? (
                <User className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Bot className="h-4 w-4" aria-hidden="true" />
              )}
            </div>

            <div
              className={`max-w-[85%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-navy-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-800'
              }`}
            >
              <p className="whitespace-pre-line">{msg.text}</p>

              {msg.delayAlertMessage && (
                <div className="mt-2 flex items-start gap-1.5 rounded border border-red-200 bg-red-50 px-2.5 py-2 text-[11px] text-red-800">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{msg.delayAlertMessage}</span>
                </div>
              )}

              {msg.role === 'assistant' && msg.aiProviderStatus === 'unavailable_fallback' && (
                <p className="mt-2 flex items-center gap-1 text-[11px] text-amber-800">
                  <Info className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {t('ai.providerFallback')}
                </p>
              )}
            </div>
          </div>
        ))}

        {isSending && (
          <div className="flex items-center gap-2 text-xs text-slate-600 pl-9">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-navy-800" aria-hidden="true" />
            <span>{t('ai.chatThinking')}</span>
          </div>
        )}
      </div>

      {/* Suggested Travel Questions */}
      <div className="border-t border-slate-200 bg-white px-4 pt-3 pb-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          {t('ai.suggestedQuestionsLabel')}
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {suggestedQuestions.map((question, idx) => (
            <button
              key={idx}
              type="button"
              disabled={isSending}
              onClick={() => void submitQuestion(question)}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-[11px] font-medium text-navy-900 transition-colors hover:border-navy-400 hover:bg-blue-50 disabled:opacity-50"
            >
              {question}
            </button>
          ))}
        </div>
      </div>

      {/* Error Alert */}
      {chatError && (
        <div
          role="alert"
          className="mx-4 mt-2 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{chatError}</span>
        </div>
      )}

      {/* Input Bar */}
      <form
        onSubmit={handleFormSubmit}
        className="flex items-center gap-2 border-t border-slate-200 bg-white p-3"
      >
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder={t('ai.chatPlaceholder')}
          maxLength={600}
          aria-label={t('ai.chatHeading')}
          className="min-h-10 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-navy-800"
        />
        <button
          type="submit"
          disabled={isSending || inputText.trim().length < 2}
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-navy-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-navy-800 disabled:opacity-50"
        >
          {isSending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="h-4 w-4" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">{t('ai.chatSendBtn')}</span>
        </button>
      </form>
    </section>
  );
}
