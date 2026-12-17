import { useEffect } from 'react';
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { PassengerLayout } from './layouts/PassengerLayout';
import { PassengerHomePage } from './pages/passenger/PassengerHomePage';
import { PassengerBookingPage } from './pages/passenger/PassengerBookingPage';
import { PassengerAiAssistantPage } from './pages/passenger/PassengerAiAssistantPage';
import { MyBookingsPage } from './pages/passenger/MyBookingsPage';
import { AboutPage } from './pages/passenger/AboutPage';
import { ContactPage } from './pages/passenger/ContactPage';
import { TimetableDirectoryPage } from './pages/passenger/TimetableDirectoryPage';
import { StaffLoginPage } from './pages/staff/StaffLoginPage';
import { StaffRegisterPage } from './pages/staff/StaffRegisterPage';
import { StaffRegistrationStatusPage } from './pages/staff/StaffRegistrationStatusPage';
import { StaffForgotPasswordPage } from './pages/staff/StaffForgotPasswordPage';
import { StaffResetPasswordPage } from './pages/staff/StaffResetPasswordPage';
import { StaffActivateAccountPage } from './pages/staff/StaffActivateAccountPage';
import { StaffRoleWorkspacePage } from './pages/staff/StaffRoleWorkspacePage';
import { CorporationDashboardPage } from './pages/staff/CorporationDashboardPage';
import { DivisionDashboardPage } from './pages/staff/DivisionDashboardPage';
import { DepotOperationsDashboardPage } from './pages/staff/DepotOperationsDashboardPage';
import { DepotManagerDashboardPage } from './pages/staff/DepotManagerDashboardPage';
import { ConductorDashboardPage } from './pages/staff/ConductorDashboardPage';
import { DriverDashboardPage } from './pages/staff/DriverDashboardPage';
import { StaffAuthProvider } from './context/StaffAuthContext';
import { ProtectedStaffRoute } from './components/staff/ProtectedStaffRoute';
import { DatabaseStaffRole } from './types/staff';

function AuthCallbackRedirector() {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (pathname.startsWith('/staff/')) {
      return;
    }

    const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
    const searchParams = new URLSearchParams(search);
    const authType = hashParams.get('type') ?? searchParams.get('type');
    const hasAuthTokens = Boolean(
      hashParams.get('access_token') ||
        hashParams.get('error_code') ||
        hashParams.get('error') ||
        searchParams.get('error_code') ||
        searchParams.get('token_hash') ||
        searchParams.get('code')
    );

    if (!hasAuthTokens) {
      return;
    }

    if (authType === 'recovery' && !searchParams.get('token_hash')) {
      navigate(`/staff/reset-password${search}${hash}`, { replace: true });
      return;
    }

    if (
      searchParams.get('token_hash') ||
      authType === 'invite' ||
      hashParams.get('error_code') ||
      searchParams.get('error_code')
    ) {
      navigate(`/staff/activate-account${search}${hash}`, { replace: true });
    }
  }, [pathname, search, hash, navigate]);

  return null;
}

function ScrollManager() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (hash && !hash.includes('=')) {
      const targetId = hash.replace('#', '');
      const element = document.getElementById(targetId);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth' });
        return;
      }
    }
    window.scrollTo({ top: 0, left: 0 });
  }, [pathname, hash]);

  return null;
}

function StaffPortalBoundary() {
  return (
    <StaffAuthProvider>
      <Outlet />
    </StaffAuthProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthCallbackRedirector />
      <ScrollManager />
      <Routes>
        {/* Public Passenger Portal — Completely separate from Staff Portal */}
        <Route element={<PassengerLayout />}>
          <Route path="/" element={<PassengerHomePage />} />
          <Route path="/book" element={<PassengerBookingPage />} />
          <Route path="/assistant" element={<PassengerAiAssistantPage />} />
          <Route path="/my-bookings" element={<MyBookingsPage />} />
          <Route path="/timetables" element={<TimetableDirectoryPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/contact" element={<ContactPage />} />
        </Route>

        {/* Protected Staff Portal Boundary */}
        <Route path="/staff" element={<StaffPortalBoundary />}>
          <Route index element={<Navigate to="/staff/login" replace />} />
          <Route path="login" element={<StaffLoginPage />} />
          <Route path="register" element={<StaffRegisterPage />} />
          <Route path="registration-status" element={<StaffRegistrationStatusPage />} />
          <Route path="forgot-password" element={<StaffForgotPasswordPage />} />
          <Route path="reset-password" element={<StaffResetPasswordPage />} />
          <Route path="activate-account" element={<StaffActivateAccountPage />} />

          {/* 8 Role-Specific Protected Staff Routes */}
          <Route
            path="corporation"
            element={
              <ProtectedStaffRoute allowedRole={DatabaseStaffRole.Corporation}>
                <CorporationDashboardPage />
              </ProtectedStaffRoute>
            }
          />
          <Route
            path="division"
            element={
              <ProtectedStaffRoute allowedRole={DatabaseStaffRole.Division}>
                <DivisionDashboardPage />
              </ProtectedStaffRoute>
            }
          />
          <Route
            path="depot-operations"
            element={
              <ProtectedStaffRoute allowedRole={DatabaseStaffRole.DepotOperations}>
                <DepotOperationsDashboardPage />
              </ProtectedStaffRoute>
            }
          />
          <Route
            path="depot-manager"
            element={
              <ProtectedStaffRoute allowedRole={DatabaseStaffRole.DepotManager}>
                <DepotManagerDashboardPage />
              </ProtectedStaffRoute>
            }
          />
          <Route
            path="traffic-operations"
            element={
              <ProtectedStaffRoute allowedRole={DatabaseStaffRole.TrafficOperations}>
                <StaffRoleWorkspacePage role={DatabaseStaffRole.TrafficOperations} />
              </ProtectedStaffRoute>
            }
          />
          <Route
            path="traffic-controller"
            element={
              <ProtectedStaffRoute allowedRole={DatabaseStaffRole.TrafficController}>
                <StaffRoleWorkspacePage role={DatabaseStaffRole.TrafficController} />
              </ProtectedStaffRoute>
            }
          />
          <Route
            path="driver"
            element={
              <ProtectedStaffRoute allowedRole={DatabaseStaffRole.Driver}>
                <DriverDashboardPage />
              </ProtectedStaffRoute>
            }
          />
          <Route
            path="conductor"
            element={
              <ProtectedStaffRoute allowedRole={DatabaseStaffRole.Conductor}>
                <ConductorDashboardPage />
              </ProtectedStaffRoute>
            }
          />

          {/* Legacy Phase 0/2A Staff Paths redirect to Staff Login for automatic role resolution */}
          <Route path="admin" element={<Navigate to="/staff/login" replace />} />
          <Route path="operations" element={<Navigate to="/staff/login" replace />} />
          <Route path="crew" element={<Navigate to="/staff/login" replace />} />
        </Route>

        {/* Fallback to Passenger Portal Homepage */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
