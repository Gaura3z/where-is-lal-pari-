import { SupportedLanguage } from '../types/navigation';

export type LocalizationPortalScope = 'passenger' | 'staff';

export type TranslationParams = Record<string, string | number | null | undefined>;

export interface LanguageMetadata {
  code: SupportedLanguage;
  englishName: string;
  nativeName: string;
  bcp47: string;
  scriptFamily: 'latin' | 'indic';
  direction: 'ltr';
}

export const DEFAULT_PASSENGER_LANGUAGE: SupportedLanguage = SupportedLanguage.English;

// Non-sensitive UI preference key only — stores the 2-letter language code ('en', 'mr', 'hi', 'gu', 'kn', 'te')
export const PASSENGER_LANGUAGE_STORAGE_KEY = 'msrtc_passenger_language_v1';

export const PASSENGER_LANGUAGES: LanguageMetadata[] = [
  {
    code: SupportedLanguage.English,
    englishName: 'English',
    nativeName: 'English',
    bcp47: 'en-IN',
    scriptFamily: 'latin',
    direction: 'ltr',
  },
  {
    code: SupportedLanguage.Marathi,
    englishName: 'Marathi',
    nativeName: 'मराठी',
    bcp47: 'mr-IN',
    scriptFamily: 'indic',
    direction: 'ltr',
  },
  {
    code: SupportedLanguage.Hindi,
    englishName: 'Hindi',
    nativeName: 'हिन्दी',
    bcp47: 'hi-IN',
    scriptFamily: 'indic',
    direction: 'ltr',
  },
  {
    code: SupportedLanguage.Gujarati,
    englishName: 'Gujarati',
    nativeName: 'ગુજરાતી',
    bcp47: 'gu-IN',
    scriptFamily: 'indic',
    direction: 'ltr',
  },
  {
    code: SupportedLanguage.Kannada,
    englishName: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    bcp47: 'kn-IN',
    scriptFamily: 'indic',
    direction: 'ltr',
  },
  {
    code: SupportedLanguage.Telugu,
    englishName: 'Telugu',
    nativeName: 'తెలుగు',
    bcp47: 'te-IN',
    scriptFamily: 'indic',
    direction: 'ltr',
  },
];

const SUPPORTED_SET = new Set<string>(Object.values(SupportedLanguage));

export function isSupportedLanguage(value: unknown): value is SupportedLanguage {
  return typeof value === 'string' && SUPPORTED_SET.has(value);
}

export function getLanguageMetadata(code: SupportedLanguage): LanguageMetadata {
  return (
    PASSENGER_LANGUAGES.find((item) => item.code === code) ?? PASSENGER_LANGUAGES[0]
  );
}
