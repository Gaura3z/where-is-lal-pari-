import { Link } from 'react-router-dom';
import { BrandMark } from '../common/BrandMark';
import { APP_CONFIG } from '../../config/appConfig';
import { usePassengerTranslation } from '../../i18n';

export function PassengerFooter() {
  const { t } = usePassengerTranslation();

  return (
    <footer className="border-t border-navy-800 bg-navy-900 text-slate-200">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
          <div className="md:col-span-6">
            <BrandMark variant="light" />
            <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-300">
              {t('footer.tagline', {
                organization: t('common.organization'),
                pilotLocation: t('common.pilotLocation'),
              })}
            </p>
          </div>

          <div className="md:col-span-3">
            <h2 className="text-sm font-semibold text-white">
              {t('footer.passengerPortal')}
            </h2>
            <ul className="mt-3 space-y-2.5 text-sm text-slate-300">
              <li>
                <Link to="/" className="hover:text-white transition-colors">
                  {t('nav.home')}
                </Link>
              </li>
              <li>
                <Link to="/#journey-search" className="hover:text-white transition-colors">
                  {t('nav.search')}
                </Link>
              </li>
              <li>
                <Link to="/book" className="hover:text-white transition-colors">
                  {t('nav.book')}
                </Link>
              </li>
              <li>
                <Link to="/assistant" className="hover:text-white transition-colors">
                  {t('nav.aiAssistant')}
                </Link>
              </li>
              <li>
                <Link to="/my-bookings" className="hover:text-white transition-colors">
                  {t('nav.myBookings')}
                </Link>
              </li>
              <li>
                <Link to="/timetables" className="hover:text-white transition-colors">
                  Maharashtra Timetables
                </Link>
              </li>
              <li>
                <Link to="/about" className="hover:text-white transition-colors">
                  {t('nav.about')}
                </Link>
              </li>
              <li>
                <Link to="/contact" className="hover:text-white transition-colors">
                  {t('nav.contact')}
                </Link>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3">
            <h2 className="text-sm font-semibold text-white">
              {t('footer.pilotDepot')}
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              {t('footer.pilotDepotName')}
              <br />
              {t('common.pilotDivision')}
              <br />
              {t('common.maharashtraIndia')}
            </p>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-2 border-t border-navy-800 pt-6 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between">
          <p>
            {t('footer.copyright', {
              year: new Date().getFullYear(),
              appName: APP_CONFIG.appName,
            })}
          </p>
          <p>{t('common.pilotLocation')}</p>
        </div>
      </div>
    </footer>
  );
}
