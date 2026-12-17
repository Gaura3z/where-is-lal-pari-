export {
  DEFAULT_PASSENGER_LANGUAGE,
  PASSENGER_LANGUAGES,
  PASSENGER_LANGUAGE_STORAGE_KEY,
  getLanguageMetadata,
  isSupportedLanguage,
  type LanguageMetadata,
  type LocalizationPortalScope,
  type TranslationParams,
} from './languages';

export {
  enDictionary,
  type PassengerTranslationDictionary,
  type PassengerTranslationKey,
} from './dictionaries/en';

export {
  getRegisteredPassengerLanguages,
  registerPassengerDictionary,
  translateBookingStatus,
  translateDelayMinutesSummary,
  translateDelayStatus,
  translateGender,
  translatePassenger,
  translatePassengerStatus,
  translatePaymentStatus,
  translateValidationMessage,
} from './translator';

export { getLocalizedStandName } from './standNames';

export {
  PassengerLanguageProvider,
  useOptionalPassengerTranslation,
  usePassengerTranslation,
  type PassengerLanguageContextValue,
} from './PassengerLanguageContext';
