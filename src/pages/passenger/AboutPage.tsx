import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { APP_CONFIG } from '../../config/appConfig';
import { usePassengerTranslation } from '../../i18n';

export function AboutPage() {
  const { t } = usePassengerTranslation();

  const roadmapPrinciples = [
    {
      number: '01.',
      title: t('about.principle1Title'),
      detail: t('about.principle1Desc'),
    },
    {
      number: '02.',
      title: t('about.principle2Title'),
      detail: t('about.principle2Desc'),
    },
    {
      number: '03.',
      title: t('about.principle3Title'),
      detail: t('about.principle3Desc'),
    },
  ];

  return (
    <div>
      <section className="bg-navy-900 py-12 text-white">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-blue-200 hover:text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {t('common.backToHome')}
          </Link>
          <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
            {t('about.title', { appName: APP_CONFIG.appName })}
          </h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-slate-200">
            {t('about.subtitle', { organization: t('common.organization') })}
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
          <h2 className="text-xl font-bold text-navy-900">
            {t('about.purposeHeading')}
          </h2>
          <p className="mt-3 text-base leading-relaxed text-slate-700">
            {t('about.purposePara1', { appName: APP_CONFIG.appName })}
          </p>
          <p className="mt-4 text-base leading-relaxed text-slate-700">
            {t('about.purposePara2', {
              pilotLocation: t('common.pilotLocation'),
              pilotDivision: t('common.pilotDivision'),
            })}
          </p>

          <div className="mt-8 divide-y divide-slate-200 border-t border-slate-200">
            {roadmapPrinciples.map((item) => (
              <div key={item.number} className="py-5">
                <h3 className="text-base font-semibold text-navy-900">
                  <span className="mr-2 font-mono text-sm text-navy-700 tabular-nums">
                    {item.number}
                  </span>
                  {item.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  {item.detail}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-6 border-t border-slate-200 pt-6">
            <Link
              to="/"
              className="inline-flex min-h-11 items-center rounded-lg bg-navy-900 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800 whitespace-nowrap"
            >
              {t('about.returnToSearch')}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
