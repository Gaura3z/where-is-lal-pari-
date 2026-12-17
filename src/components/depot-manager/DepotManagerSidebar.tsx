import {
  Activity,
  BarChart3,
  Bus,
  ClipboardList,
  Database,
  Flag,
  LayoutDashboard,
  LogOut,
  Radio,
  Sparkles,
  Ticket,
  UserCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import type { ComponentType } from 'react';
import { BrandMark } from '../common/BrandMark';
import { DepotManagerSection } from '../../types/depotManager';

interface DepotManagerNavItemConfig {
  id: DepotManagerSection;
  label: string;
  group: 'Overview' | 'Personnel & Approvals' | 'Fleet & Service' | 'Monitoring & Reports';
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}

export const DEPOT_MANAGER_NAV_ITEMS: DepotManagerNavItemConfig[] = [
  {
    id: DepotManagerSection.Overview,
    label: 'Depot Overview',
    group: 'Overview',
    icon: LayoutDashboard,
  },
  {
    id: DepotManagerSection.Employees,
    label: 'Employee Supervision',
    group: 'Personnel & Approvals',
    icon: Users,
  },
  {
    id: DepotManagerSection.Approvals,
    label: 'Registration Approvals',
    group: 'Personnel & Approvals',
    icon: UserCheck,
  },
  {
    id: DepotManagerSection.CrewMonitoring,
    label: 'Driver & Conductor Monitor',
    group: 'Personnel & Approvals',
    icon: ClipboardList,
  },
  {
    id: DepotManagerSection.Buses,
    label: 'Bus Supervision',
    group: 'Fleet & Service',
    icon: Bus,
  },
  {
    id: DepotManagerSection.DailyService,
    label: 'Daily Service Monitor',
    group: 'Fleet & Service',
    icon: Activity,
  },
  {
    id: DepotManagerSection.Reservations,
    label: 'Seat Reservations',
    group: 'Fleet & Service',
    icon: Ticket,
  },
  {
    id: DepotManagerSection.Maintenance,
    label: 'Maintenance Monitoring',
    group: 'Fleet & Service',
    icon: Wrench,
  },
  {
    id: DepotManagerSection.LiveMonitoring,
    label: 'Live Bus Monitoring',
    group: 'Monitoring & Reports',
    icon: Radio,
  },
  {
    id: DepotManagerSection.OfficialData,
    label: 'Official MSRTC Data',
    group: 'Monitoring & Reports',
    icon: Database,
  },
  {
    id: DepotManagerSection.Reports,
    label: 'Performance Reports',
    group: 'Monitoring & Reports',
    icon: BarChart3,
  },
  {
    id: DepotManagerSection.AiAnalytics,
    label: 'AI Bus Analytics',
    group: 'Monitoring & Reports',
    icon: Sparkles,
  },
  {
    id: DepotManagerSection.PilotDeployment,
    label: 'Pilot Deployment',
    group: 'Monitoring & Reports',
    icon: Flag,
  },
];

const NAV_GROUPS: DepotManagerNavItemConfig['group'][] = [
  'Overview',
  'Personnel & Approvals',
  'Fleet & Service',
  'Monitoring & Reports',
];

interface DepotManagerSidebarProps {
  activeSection: DepotManagerSection;
  depotName: string;
  depotCode: string | null;
  divisionName: string;
  onSelectSection: (section: DepotManagerSection) => void;
  onLogout: () => void;
  isSigningOut: boolean;
  pendingApprovalsCount: number;
  delayedCount: number;
  maintenanceCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  allowedSections?: string[] | null;
}

export function DepotManagerSidebar({
  activeSection,
  depotName,
  depotCode,
  divisionName,
  onSelectSection,
  onLogout,
  isSigningOut,
  pendingApprovalsCount,
  delayedCount,
  maintenanceCount,
  mobileOpen,
  onCloseMobile,
  allowedSections,
}: DepotManagerSidebarProps) {
  const allowedSet = Array.isArray(allowedSections) ? new Set(allowedSections) : null;
  const handleSelect = (section: DepotManagerSection) => {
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
        aria-label="Depot manager navigation"
        className="flex-1 overflow-y-auto px-3 py-3 space-y-4"
      >
        {NAV_GROUPS.map((group) => {
          const items = DEPOT_MANAGER_NAV_ITEMS.filter(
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
                  if (item.id === DepotManagerSection.Approvals && pendingApprovalsCount > 0) {
                    counterValue = pendingApprovalsCount;
                  } else if (item.id === DepotManagerSection.DailyService && delayedCount > 0) {
                    counterValue = delayedCount;
                  } else if (item.id === DepotManagerSection.Maintenance && maintenanceCount > 0) {
                    counterValue = maintenanceCount;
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
          aria-label="Depot manager navigation menu"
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
