import { Link } from 'react-router-dom';
import { JourneySearchForm } from '../../components/passenger/JourneySearchForm';
import { WelcomeSection } from '../../components/passenger/WelcomeSection';
import { APP_CONFIG } from '../../config/appConfig';
import { usePassengerTranslation } from '../../i18n';

export function PassengerHomePage() {
  const { t } = usePassengerTranslation();

  return (
    <div>
      {/* Civic Navy Hero Band */}
      <section className="bg-navy-900 pb-24 pt-12 text-white sm:pb-28 sm:pt-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <p className="text-sm font-medium text-blue-200">
            {t('common.organization')} <span aria-hidden="true">·</span>{' '}
            {t('common.pilotLocation')}
          </p>
          <h1 className="mt-3 max-w-3xl text-3xl font-bold tracking-tight text-white sm:text-5xl sm:leading-[1.18]">
            {t('home.heroTitle')}
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-200 sm:text-lg">
            {t('home.heroSubtitle', { appName: APP_CONFIG.appName })}
          </p>
        </div>
      </section>

      {/* Primary Journey Search Interface */}
      <section
        aria-label={t('search.heading')}
        className="mx-auto -mt-16 max-w-6xl px-4 sm:px-6 lg:px-8"
      >
        <JourneySearchForm />
      </section>

      {/* Welcome & Purpose Section */}
      <WelcomeSection />

      {/* Public Service Information Strip */}
      <section
        aria-labelledby="pilot-overview-heading"
        className="border-t border-slate-200 bg-white py-14"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2
                id="pilot-overview-heading"
                className="text-xl font-bold text-navy-900 sm:text-2xl"
              >
                {t('home.pilotHeading')}
              </h2>
              <p className="mt-1 text-sm text-slate-600">{t('home.pilotSubheading')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-5 text-sm font-semibold text-navy-800">
              <Link to="/timetables" className="hover:underline whitespace-nowrap shrink-0">
                31 Divisions, Depots &amp; Timetables
              </Link>
              <Link to="/about" className="hover:underline whitespace-nowrap shrink-0">
                {t('home.aboutPlatformLink')}
              </Link>
              <Link to="/contact" className="hover:underline whitespace-nowrap shrink-0">
                {t('home.passengerInquiriesLink')}
              </Link>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-8 border-t border-slate-200 pt-8 md:grid-cols-3">
            <div>
              <h3 className="text-base font-semibold text-navy-900">
                {t('home.pilotCoverageTitle')}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {t('home.pilotCoverageDesc', {
                  division: t('common.pilotDivision'),
                })}
              </p>
            </div>
            <div>
              <h3 className="text-base font-semibold text-navy-900">
                {t('home.verifiedDataTitle')}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {t('home.verifiedDataDesc')}
              </p>
            </div>
            <div>
              <h3 className="text-base font-semibold text-navy-900">
                {t('home.multilingualTitle')}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {t('home.multilingualDesc')}
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
