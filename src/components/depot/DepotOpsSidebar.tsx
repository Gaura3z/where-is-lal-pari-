import {
  Activity,
  BarChart3,
  Bus,
  CalendarPlus,
  ClipboardCheck,
  Database,
  Flag,
  LayoutDashboard,
  LogOut,
  Radio,
  Route as RouteIcon,
  Sparkles,
  Ticket,
  UserCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import type { ComponentType } from 'react';
import { BrandMark } from '../common/BrandMark';
import { DepotOpsSection } from '../../types/depotOperations';

interface DepotNavItemConfig {
  id: DepotOpsSection;
  label: string;
  group:
    | 'Overview'
    | 'Fleet & Personnel'
    | 'Routes & Scheduling'
    | 'Live & Reports'
    | 'Governance';
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}

export const DEPOT_OPS_NAV_ITEMS: DepotNavItemConfig[] = [
  {
    id: DepotOpsSection.Overview,
    label: 'Depot Overview',
    group: 'Overview',
    icon: LayoutDashboard,
  },
  {
    id: DepotOpsSection.BusManagement,
    label: 'Bus Management',
    group: 'Fleet & Personnel',
    icon: Bus,
  },
  {
    id: DepotOpsSection.CrewManagement,
    label: 'Drivers & Conductors',
    group: 'Fleet & Personnel',
    icon: Users,
  },
  {
    id: DepotOpsSection.Maintenance,
    label: 'Maintenance',
    group: 'Fleet & Personnel',
    icon: Wrench,
  },
  {
    id: DepotOpsSection.RouteManagement,
    label: 'Routes & Stops',
    group: 'Routes & Scheduling',
    icon: RouteIcon,
  },
  {
    id: DepotOpsSection.TripScheduling,
    label: 'Daily Trip Scheduling',
    group: 'Routes & Scheduling',
    icon: CalendarPlus,
  },
  {
    id: DepotOpsSection.TripAssignments,
    label: 'Trip Assignments',
    group: 'Routes & Scheduling',
    icon: ClipboardCheck,
  },
  {
    id: DepotOpsSection.Reservations,
    label: 'Seat Reservations',
    group: 'Routes & Scheduling',
    icon: Ticket,
  },
  {
    id: DepotOpsSection.DailyOperations,
    label: 'Daily Operations',
    group: 'Live & Reports',
    icon: Activity,
  },
  {
    id: DepotOpsSection.GpsMonitoring,
    label: 'GPS Monitoring',
    group: 'Live & Reports',
    icon: Radio,
  },
  {
    id: DepotOpsSection.Reports,
    label: 'Reports',
    group: 'Live & Reports',
    icon: BarChart3,
  },
  {
    id: DepotOpsSection.AiAnalytics,
    label: 'AI Bus Analytics',
    group: 'Live & Reports',
    icon: Sparkles,
  },
  {
    id: DepotOpsSection.OfficialData,
    label: 'Official MSRTC Data',
    group: 'Governance',
    icon: Database,
  },
  {
    id: DepotOpsSection.PilotDeployment,
    label: 'Pilot Deployment',
    group: 'Governance',
    icon: Flag,
  },
  {
    id: DepotOpsSection.Approvals,
    label: 'Registration Approvals',
    group: 'Governance',
    icon: UserCheck,
  },
];

const NAV_GROUPS: DepotNavItemConfig['group'][] = [
  'Overview',
  'Fleet & Personnel',
  'Routes & Scheduling',
  'Live & Reports',
  'Governance',
];

interface DepotOpsSidebarProps {
  activeSection: DepotOpsSection;
  depotName: string;
  depotCode: string | null;
  divisionName: string;
  onSelectSection: (section: DepotOpsSection) => void;
  onLogout: () => void;
  isSigningOut: boolean;
  pendingAssignmentsCount: number;
  delayedCount: number;
  maintenanceCount: number;
  pendingApprovalsCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  allowedSections?: string[] | null;
}

export function DepotOpsSidebar({
  activeSection,
  depotName,
  depotCode,
  divisionName,
  onSelectSection,
  onLogout,
  isSigningOut,
  pendingAssignmentsCount,
  delayedCount,
  maintenanceCount,
  pendingApprovalsCount,
  mobileOpen,
  onCloseMobile,
  allowedSections,
}: DepotOpsSidebarProps) {
  const allowedSet = Array.isArray(allowedSections) ? new Set(allowedSections) : null;
  const handleSelect = (section: DepotOpsSection) => {
    onSelectSection(section);
    onCloseMobile();
  };

  const navContent = (
    <div className="flex h-full flex-col bg-navy-900 text-white">
      {/* Restrained MSRTC red governance strip */}
      <div className="h-1 w-full bg-red-700 shrink-0" aria-hidden="true" />

      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-4">
        <div className="min-w-0">
          <BrandMark variant="light" />
          <p className="mt-1.5 pl-11 text-[11px] font-semibold tracking-wide text-blue-100 truncate">
            {depotName}
          </p>
          <p className="pl-11 font-mono text-[10px] text-blue-300/80 truncate">
            {depotCode ? `${depotCode} · ` : ''}
            {divisionName}
          </p>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-blue-200 hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <nav
        aria-label="Depot operations navigation"
        className="flex-1 overflow-y-auto px-3 py-3 space-y-4"
      >
        {NAV_GROUPS.map((group) => {
          const items = DEPOT_OPS_NAV_ITEMS.filter(
            (item) => item.group === group && (!allowedSet || allowedSet.has(item.id))
          );
          if (items.length === 0) return null;
          return (
            <div key={group}>
              <p className="px-3 pb-1.5 text-[11px] font-semibold tracking-wide text-blue-300/80">
                {group}
              </p>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeSection === item.id;
                  let counterValue: number | null = null;
                  if (item.id === DepotOpsSection.TripAssignments && pendingAssignmentsCount > 0) {
                    counterValue = pendingAssignmentsCount;
                  } else if (item.id === DepotOpsSection.DailyOperations && delayedCount > 0) {
                    counterValue = delayedCount;
                  } else if (item.id === DepotOpsSection.Maintenance && maintenanceCount > 0) {
                    counterValue = maintenanceCount;
                  } else if (item.id === DepotOpsSection.Approvals && pendingApprovalsCount > 0) {
                    counterValue = pendingApprovalsCount;
                  }

                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => handleSelect(item.id)}
                        aria-current={isActive ? 'page' : undefined}
                        className={`flex min-h-9 w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors ${
                          isActive
                            ? 'bg-white text-navy-900 font-semibold'
                            : 'text-blue-100 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive ? 'text-red-700' : 'text-blue-300'
                            }`}
                            aria-hidden={true}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {counterValue !== null && (
                          <span
                            className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                              isActive ? 'text-red-700' : 'text-amber-300'
                            }`}
                          >
                            {counterValue}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-3">
        <button
          type="button"
          disabled={isSigningOut}
          onClick={onLogout}
          className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-red-200 transition-colors hover:bg-red-700/25 hover:text-white disabled:opacity-60"
        >
          <LogOut className="h-4 w-4 shrink-0 text-red-300" aria-hidden="true" />
          <span className="whitespace-nowrap">
            {isSigningOut ? 'Signing Out…' : 'Logout'}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64 lg:border-r lg:border-navy-950">
        {navContent}
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Depot operations navigation menu"
        >
          <div
            className="fixed inset-0 bg-navy-950/60"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] shadow-2xl">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
