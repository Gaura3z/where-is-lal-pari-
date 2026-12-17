import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Globe, Menu, X } from 'lucide-react';
import { BrandMark } from '../common/BrandMark';
import { APP_CONFIG, PASSENGER_NAV_ITEMS } from '../../config/appConfig';
import { SupportedLanguage } from '../../types/navigation';
import {
  PassengerTranslationKey,
  usePassengerTranslation,
} from '../../i18n';

const NAV_TRANSLATION_KEY: Record<string, PassengerTranslationKey> = {
  home: 'nav.home',
  search: 'nav.search',
  book: 'nav.book',
  'ai-assistant': 'nav.aiAssistant',
  'my-bookings': 'nav.myBookings',
  about: 'nav.about',
  contact: 'nav.contact',
};

export function PassengerHeader() {
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { language, availableLanguages, setLanguage, t } = usePassengerTranslation();

  function handleLanguageChange(nextCode: SupportedLanguage) {
    setLanguage(nextCode);
  }

  function handleNavClick(to: string) {
    setMobileMenuOpen(false);
    if (to === '/#journey-search') {
      if (location.pathname !== '/') {
        navigate('/');
        window.setTimeout(() => {
          document.getElementById('journey-search')?.scrollIntoView({ behavior: 'smooth' });
        }, 80);
      } else {
        document.getElementById('journey-search')?.scrollIntoView({ behavior: 'smooth' });
      }
      return;
    }
    navigate(to);
  }

  function isNavActive(to: string): boolean {
    if (to === '/') {
      return location.pathname === '/' && location.hash !== '#journey-search';
    }
    if (to === '/#journey-search') {
      return location.pathname === '/' && location.hash === '#journey-search';
    }
    return location.pathname === to;
  }

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:gap-6 lg:px-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <Link
          to="/"
          onClick={() => setMobileMenuOpen(false)}
          className="whitespace-nowrap shrink-0 rounded-md py-1"
          aria-label={`${APP_CONFIG.appName} — ${t('nav.home')}`}
        >
          <BrandMark variant="dark" />
        </Link>

        {/* Zone 2: Clean Navigation Links */}
        <nav
          aria-label={t('nav.passengerPortalNav')}
          className="hidden md:flex items-center gap-5 lg:gap-7"
        >
          {PASSENGER_NAV_ITEMS.map((item) => {
            const active = isNavActive(item.to);
            const labelKey = NAV_TRANSLATION_KEY[item.id];
            const label = labelKey ? t(labelKey) : item.label;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.to)}
                className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 ${
                  active
                    ? 'text-navy-900'
                    : 'text-slate-600 hover:text-navy-900'
                }`}
              >
                {label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[17px] h-0.5 bg-navy-900"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Native-Script Multilingual Selector (Desktop) */}
        <div className="hidden md:flex items-center shrink-0">
          <label htmlFor="passenger-language-select" className="sr-only">
            {t('nav.selectLanguage')}
          </label>
          <div className="relative inline-flex items-center">
            <Globe
              className="pointer-events-none absolute left-3 h-4 w-4 text-navy-800"
              aria-hidden="true"
            />
            <select
              id="passenger-language-select"
              value={language}
              onChange={(event) =>
                handleLanguageChange(event.target.value as SupportedLanguage)
              }
              aria-label={t('nav.selectLanguage')}
              className="min-h-10 cursor-pointer appearance-none rounded-md border border-slate-300 bg-slate-50 py-2 pl-9 pr-8 text-sm font-medium text-navy-900 transition-colors duration-150 hover:border-navy-700 hover:bg-white whitespace-nowrap shrink-0"
            >
              {availableLanguages.map((option) => (
                <option key={option.code} value={option.code} lang={option.bcp47}>
                  {option.nativeName}
                </option>
              ))}
            </select>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-2.5 text-xs text-slate-500"
            >
              ▾
            </span>
          </div>
        </div>

        {/* Mobile Menu Toggle */}
        <button
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          aria-expanded={mobileMenuOpen}
          aria-controls="passenger-mobile-nav"
          aria-label={mobileMenuOpen ? t('nav.closeMenu') : t('nav.openMenu')}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-slate-200 text-navy-900 transition-colors hover:bg-slate-100 md:hidden"
        >
          {mobileMenuOpen ? (
            <X className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Menu className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          id="passenger-mobile-nav"
          className="border-t border-slate-200 bg-white px-4 py-4 md:hidden"
        >
          {/* Native-Script Language Selector (Mobile — accessible immediately at top) */}
          <div className="mb-4 border-b border-slate-200 pb-4">
            <label
              htmlFor="passenger-language-select-mobile"
              className="flex items-center gap-1.5 text-xs font-semibold text-navy-900"
            >
              <Globe className="h-3.5 w-3.5 text-navy-800" aria-hidden="true" />
              {t('nav.languageLabel')}
            </label>
            <select
              id="passenger-language-select-mobile"
              value={language}
              onChange={(event) =>
                handleLanguageChange(event.target.value as SupportedLanguage)
              }
              aria-label={t('nav.selectLanguage')}
              className="mt-1.5 min-h-11 w-full rounded-md border border-slate-300 bg-slate-50 px-3 text-sm font-medium text-navy-900"
            >
              {availableLanguages.map((option) => (
                <option key={option.code} value={option.code} lang={option.bcp47}>
                  {option.nativeName}
                </option>
              ))}
            </select>
          </div>

          <nav aria-label={t('nav.mobilePassengerNav')} className="flex flex-col gap-1">
            {PASSENGER_NAV_ITEMS.map((item) => {
              const active = isNavActive(item.to);
              const labelKey = NAV_TRANSLATION_KEY[item.id];
              const label = labelKey ? t(labelKey) : item.label;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.to)}
                  className={`flex min-h-11 w-full items-center rounded-md px-3 text-left text-base font-medium transition-colors ${
                    active
                      ? 'bg-blue-50 text-navy-900'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>
        </div>
      )}
    </header>
  );
}
