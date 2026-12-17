import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { SupportedLanguage } from '../types/navigation';
import {
  DEFAULT_PASSENGER_LANGUAGE,
  LanguageMetadata,
  LocalizationPortalScope,
  PASSENGER_LANGUAGES,
  PASSENGER_LANGUAGE_STORAGE_KEY,
  TranslationParams,
  getLanguageMetadata,
  isSupportedLanguage,
} from './languages';
import { PassengerTranslationKey } from './dictionaries/en';
import { translatePassenger } from './translator';
import { getLocalizedStandName } from './standNames';

export interface PassengerLanguageContextValue {
  scope: LocalizationPortalScope;
  language: SupportedLanguage;
  languageMeta: LanguageMetadata;
  availableLanguages: LanguageMetadata[];
  setLanguage: (nextLanguage: SupportedLanguage) => void;
  t: (key: PassengerTranslationKey, params?: TranslationParams) => string;
  localizeStand: (standName: string | null | undefined) => string;
}

const PassengerLanguageContext = createContext<PassengerLanguageContextValue | null>(
  null
);

function readStoredPassengerLanguage(): SupportedLanguage {
  if (typeof window === 'undefined') {
    return DEFAULT_PASSENGER_LANGUAGE;
  }
  try {
    const stored = window.localStorage.getItem(PASSENGER_LANGUAGE_STORAGE_KEY);
    if (isSupportedLanguage(stored)) {
      return stored;
    }
  } catch {
    // Storage unavailable (private mode or iframe restriction) — safely fall back to English
  }
  return DEFAULT_PASSENGER_LANGUAGE;
}

function persistPassengerLanguage(language: SupportedLanguage): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PASSENGER_LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Non-fatal if storage is blocked
  }
}

export function PassengerLanguageProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [language, setLanguageState] = useState<SupportedLanguage>(() =>
    readStoredPassengerLanguage()
  );

  const setLanguage = useCallback((nextLanguage: SupportedLanguage) => {
    if (!isSupportedLanguage(nextLanguage)) return;
    setLanguageState(nextLanguage);
    persistPassengerLanguage(nextLanguage);
  }, []);

  const languageMeta = useMemo(() => getLanguageMetadata(language), [language]);

  // Synchronize HTML lang and script attributes ONLY while inside Passenger Portal.
  // Restore English defaults on unmount so Staff Portal stays cleanly isolated.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const html = document.documentElement;
    html.lang = languageMeta.bcp47;
    html.setAttribute('data-script', languageMeta.scriptFamily);
    html.setAttribute('data-portal-lang', language);

    return () => {
      html.lang = 'en';
      html.removeAttribute('data-script');
      html.removeAttribute('data-portal-lang');
    };
  }, [language, languageMeta.bcp47, languageMeta.scriptFamily]);

  // Sync across tabs if a passenger changes language in another open passenger tab
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === PASSENGER_LANGUAGE_STORAGE_KEY &&
        isSupportedLanguage(event.newValue)
      ) {
        setLanguageState(event.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const t = useCallback(
    (key: PassengerTranslationKey, params?: TranslationParams) =>
      translatePassenger(language, key, params),
    [language]
  );

  const localizeStand = useCallback(
    (standName: string | null | undefined) =>
      getLocalizedStandName(standName, language),
    [language]
  );

  const value = useMemo<PassengerLanguageContextValue>(
    () => ({
      scope: 'passenger',
      language,
      languageMeta,
      availableLanguages: PASSENGER_LANGUAGES,
      setLanguage,
      t,
      localizeStand,
    }),
    [language, languageMeta, setLanguage, t, localizeStand]
  );

  return (
    <PassengerLanguageContext.Provider value={value}>
      {children}
    </PassengerLanguageContext.Provider>
  );
}

/**
 * Primary hook for Passenger Portal pages and components.
 */
export function usePassengerTranslation(): PassengerLanguageContextValue {
  const ctx = useContext(PassengerLanguageContext);
  if (!ctx) {
    throw new Error(
      'usePassengerTranslation must be used within a PassengerLanguageProvider.'
    );
  }
  return ctx;
}

const FALLBACK_ENGLISH_VALUE: PassengerLanguageContextValue = {
  scope: 'staff',
  language: DEFAULT_PASSENGER_LANGUAGE,
  languageMeta: getLanguageMetadata(DEFAULT_PASSENGER_LANGUAGE),
  availableLanguages: PASSENGER_LANGUAGES,
  setLanguage: () => {},
  t: (key, params) => translatePassenger(DEFAULT_PASSENGER_LANGUAGE, key, params),
  localizeStand: (standName) => standName ?? '',
};

/**
 * Safe hook for shared components (e.g. RouteProgressTimeline) that render in
 * BOTH the Passenger Portal (translated) and the Staff Portal (English default).
 */
export function useOptionalPassengerTranslation(): PassengerLanguageContextValue {
  const ctx = useContext(PassengerLanguageContext);
  return ctx ?? FALLBACK_ENGLISH_VALUE;
}
