import { Outlet } from 'react-router-dom';
import { PassengerHeader } from '../components/passenger/PassengerHeader';
import { PassengerFooter } from '../components/passenger/PassengerFooter';
import { PassengerPilotBar } from '../components/pilot/PassengerPilotBar';
import { PassengerLanguageProvider } from '../i18n';

export function PassengerLayout() {
  return (
    <PassengerLanguageProvider>
      <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
        <PassengerHeader />
        <main className="flex-1">
          <Outlet />
        </main>
        <PassengerPilotBar />
        <PassengerFooter />
      </div>
    </PassengerLanguageProvider>
  );
}

