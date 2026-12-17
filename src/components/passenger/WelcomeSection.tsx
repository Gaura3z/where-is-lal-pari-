import { useState } from 'react';
import { Bus } from 'lucide-react';
import { APP_CONFIG } from '../../config/appConfig';
import { usePassengerTranslation } from '../../i18n';

export function WelcomeSection() {
  const [imageFailed, setImageFailed] = useState(false);
  const { t } = usePassengerTranslation();

  const purposePoints = [
    {
      number: '01.',
      title: t('welcome.point1Title'),
      description: t('welcome.point1Desc'),
    },
    {
      number: '02.',
      title: t('welcome.point2Title'),
      description: t('welcome.point2Desc'),
    },
    {
      number: '03.',
      title: t('welcome.point3Title'),
      description: t('welcome.point3Desc'),
    },
  ];

  return (
    <section aria-labelledby="welcome-heading" className="py-14 sm:py-16">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-stretch">
          {/* Editorial Purpose Column */}
          <div className="flex flex-col justify-between lg:col-span-6">
            <div>
              <p className="text-sm font-medium text-navy-700">
                {t('welcome.eyebrow', { pilotLocation: t('common.pilotLocation') })}
              </p>
              <h2
                id="welcome-heading"
                className="mt-3 text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl"
              >
                {t('welcome.heading')}
              </h2>
              <p className="mt-4 text-base leading-relaxed text-slate-700">
                {t('welcome.intro')}
              </p>
            </div>

            <div className="mt-8 divide-y divide-slate-200 border-t border-slate-200">
              {purposePoints.map((item) => (
                <div key={item.number} className="py-4">
                  <h3 className="text-base font-semibold text-navy-900">
                    <span className="mr-2 font-mono text-sm font-semibold text-navy-700 tabular-nums">
                      {item.number}
                    </span>
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Documentary Depot Photograph */}
          <div className="lg:col-span-6">
            <figure className="flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="relative flex-1 min-h-[260px] bg-blue-50">
                {!imageFailed ? (
                  <img
                    src={APP_CONFIG.depotHeroImage}
                    alt={t('welcome.photoAlt')}
                    referrerPolicy="no-referrer"
                    onError={() => setImageFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full min-h-[280px] flex-col items-center justify-center bg-blue-50 px-6 text-center">
                    <Bus className="h-12 w-12 text-navy-800" aria-hidden="true" />
                    <p className="mt-3 text-base font-semibold text-navy-900">
                      {APP_CONFIG.appName}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      {t('common.pilotLocation')}
                    </p>
                  </div>
                )}
              </div>
              <figcaption className="border-t border-slate-200 bg-white px-5 py-3.5 text-xs text-slate-600">
                {t('welcome.photoCaption', {
                  pilotLocation: t('common.pilotLocation'),
                })}
              </figcaption>
            </figure>
          </div>
        </div>
      </div>
    </section>
  );
}
