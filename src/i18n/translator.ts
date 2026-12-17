import { SupportedLanguage } from '../types/navigation';
import { DelayStatus } from '../types/liveEta';
import {
  BookingPaymentStatus,
  BookingStatus,
  PassengerGender,
} from '../types/booking';
import {
  DEFAULT_PASSENGER_LANGUAGE,
  TranslationParams,
  isSupportedLanguage,
} from './languages';
import {
  enDictionary,
  PassengerTranslationDictionary,
  PassengerTranslationKey,
} from './dictionaries/en';
import { mrDictionary } from './dictionaries/mr';
import { hiDictionary } from './dictionaries/hi';
import { guDictionary } from './dictionaries/gu';
import { knDictionary } from './dictionaries/kn';
import { teDictionary } from './dictionaries/te';

/**
 * Extensible dictionary registry for the Passenger Portal.
 * New Indian languages can be added by adding an enum value + metadata in
 * `languages.ts` and calling `registerPassengerDictionary(...)` or adding it here.
 */
const PASSENGER_DICTIONARIES: Record<string, Partial<PassengerTranslationDictionary>> = {
  [SupportedLanguage.English]: enDictionary,
  [SupportedLanguage.Marathi]: mrDictionary,
  [SupportedLanguage.Hindi]: hiDictionary,
  [SupportedLanguage.Gujarati]: guDictionary,
  [SupportedLanguage.Kannada]: knDictionary,
  [SupportedLanguage.Telugu]: teDictionary,
};

export function registerPassengerDictionary(
  language: SupportedLanguage | string,
  dictionary: Partial<PassengerTranslationDictionary>
): void {
  PASSENGER_DICTIONARIES[language] = dictionary;
}

export function getRegisteredPassengerLanguages(): string[] {
  return Object.keys(PASSENGER_DICTIONARIES);
}

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_match, token: string) => {
    const value = params[token];
    if (value === null || value === undefined) return '';
    return String(value);
  });
}

/**
 * 3-tier translation lookup with strict fallback guarantee:
 * 1. Selected language dictionary (if non-empty string)
 * 2. Canonical English dictionary
 * 3. Translation key string itself (never crashes or renders undefined)
 */
export function translatePassenger(
  language: SupportedLanguage | string,
  key: PassengerTranslationKey,
  params?: TranslationParams
): string {
  const safeLanguage = isSupportedLanguage(language)
    ? language
    : DEFAULT_PASSENGER_LANGUAGE;

  const selectedDict = PASSENGER_DICTIONARIES[safeLanguage];
  const candidate = selectedDict?.[key];

  if (typeof candidate === 'string' && candidate.trim().length > 0) {
    return interpolate(candidate, params);
  }

  const englishFallback = enDictionary[key];
  if (typeof englishFallback === 'string' && englishFallback.trim().length > 0) {
    return interpolate(englishFallback, params);
  }

  return key;
}

export function translateDelayStatus(
  language: SupportedLanguage,
  status: DelayStatus
): string {
  const map: Record<DelayStatus, PassengerTranslationKey> = {
    ON_TIME: 'delay.ON_TIME',
    DELAYED: 'delay.DELAYED',
    AHEAD_OF_SCHEDULE: 'delay.AHEAD_OF_SCHEDULE',
    LOCATION_UNAVAILABLE: 'delay.LOCATION_UNAVAILABLE',
    CANCELLED: 'delay.CANCELLED',
    SCHEDULE_UNAVAILABLE: 'delay.SCHEDULE_UNAVAILABLE',
  };
  return translatePassenger(language, map[status] ?? 'delay.LOCATION_UNAVAILABLE');
}

export function translateDelayMinutesSummary(
  language: SupportedLanguage,
  delayMinutes: number | null,
  status: DelayStatus
): string {
  if (status === 'CANCELLED') {
    return translatePassenger(language, 'delay.summaryCancelled');
  }
  if (delayMinutes === null || status === 'LOCATION_UNAVAILABLE' || status === 'SCHEDULE_UNAVAILABLE') {
    return translatePassenger(language, 'delay.summaryUnavailable');
  }
  if (delayMinutes === 0 || status === 'ON_TIME') {
    return translatePassenger(language, 'delay.summaryOnTime');
  }
  if (delayMinutes > 0) {
    return translatePassenger(language, 'delay.summaryDelayed', { mins: delayMinutes });
  }
  return translatePassenger(language, 'delay.summaryEarly', {
    mins: Math.abs(delayMinutes),
  });
}

export function translateBookingStatus(
  language: SupportedLanguage,
  status: BookingStatus
): string {
  const map: Record<BookingStatus, PassengerTranslationKey> = {
    confirmed: 'status.booking.confirmed',
    cancelled: 'status.booking.cancelled',
    completed: 'status.booking.completed',
    pending_payment: 'status.booking.pending_payment',
    expired: 'status.booking.expired',
  };
  return translatePassenger(language, map[status] ?? 'status.booking.pending_payment');
}

export function translatePaymentStatus(
  language: SupportedLanguage,
  status: BookingPaymentStatus
): string {
  const map: Record<BookingPaymentStatus, PassengerTranslationKey> = {
    paid: 'status.payment.paid',
    test_paid: 'status.payment.test_paid',
    pending: 'status.payment.pending',
    failed: 'status.payment.failed',
    refund_pending: 'status.payment.refund_pending',
    refunded: 'status.payment.refunded',
  };
  return translatePassenger(language, map[status] ?? 'status.payment.pending');
}

export function translatePassengerStatus(
  language: SupportedLanguage,
  status: 'reserved' | 'confirmed' | 'cancelled'
): string {
  const map: Record<'reserved' | 'confirmed' | 'cancelled', PassengerTranslationKey> = {
    reserved: 'status.passenger.reserved',
    confirmed: 'status.passenger.confirmed',
    cancelled: 'status.passenger.cancelled',
  };
  return translatePassenger(language, map[status] ?? 'status.passenger.reserved');
}

export function translateGender(
  language: SupportedLanguage,
  gender: PassengerGender | string
): string {
  const map: Record<string, PassengerTranslationKey> = {
    male: 'pax.genderMale',
    female: 'pax.genderFemale',
    other: 'pax.genderOther',
    prefer_not_to_say: 'pax.genderPreferNot',
  };
  const key = map[gender];
  return key ? translatePassenger(language, key) : gender;
}

/**
 * Translates deterministic client-side validation messages returned by
 * `validatePassengerBookingDetails()` in `seatLayoutEngine.ts` without mutating
 * the shared server-side validation engine.
 */
const VALIDATION_KEY_BY_ENGLISH_MESSAGE: Record<string, PassengerTranslationKey> = {
  'Select at least one available seat before continuing.': 'val.minSeat',
  'Maximum 6 seats can be reserved in a single booking.': 'val.maxSeats',
  'Enter a valid 10-digit Indian mobile number starting with 6-9.': 'val.invalidMobile',
  'Enter a valid 10-digit Indian mobile number starting with 6–9.': 'val.invalidMobile',
  'Select a boarding bus stand.': 'val.boardingRequired',
  'Select a dropping bus stand.': 'val.droppingRequired',
  'Boarding and dropping points must be different.': 'val.sameBoardingDropping',
  'Duplicate or missing seat assignment.': 'val.duplicateSeat',
  'Enter passenger full name (2-100 characters).': 'val.fullNameLength',
  'Enter passenger full name (2–100 characters).': 'val.fullNameLength',
  'Full name should contain letters and spaces only.': 'val.fullNameChars',
  'Enter a valid age between 1 and 120.': 'val.ageRange',
  'Select a valid gender option.': 'val.genderInvalid',
};

export function translateValidationMessage(
  language: SupportedLanguage,
  message: string
): string {
  const matchedKey = VALIDATION_KEY_BY_ENGLISH_MESSAGE[message];
  if (matchedKey) {
    return translatePassenger(language, matchedKey);
  }
  return message;
}
