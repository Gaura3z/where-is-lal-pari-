export interface PassengerNavItem {
  id: string;
  label: string;
  to: string;
}

export enum SupportedLanguage {
  English = 'en',
  Marathi = 'mr',
  Hindi = 'hi',
  Gujarati = 'gu',
  Kannada = 'kn',
  Telugu = 'te',
}

export interface LanguageOption {
  code: SupportedLanguage;
  label: string;
  nativeLabel: string;
  bcp47: string;
  scriptFamily: 'latin' | 'indic';
  available: boolean;
}
