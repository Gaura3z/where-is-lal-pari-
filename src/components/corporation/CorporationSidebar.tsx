import {
  AlertTriangle,
  BarChart3,
  Building2,
  Bus,
  CalendarClock,
  ClipboardList,
  Database,
  Flag,
  GitBranch,
  Landmark,
  LayoutDashboard,
  LogOut,
  Mail,
  MapPin,
  Network,
  Route as RouteIcon,
  Settings,
  ShieldCheck,
  Sparkles,
  Ticket,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { ComponentType } from 'react';
import { BrandMark } from '../common/BrandMark';
import { CorporationSection } from '../../types/corporation';

interface NavItemConfig {
  id: CorporationSection;
  label: string;
  group: 'Executive' | 'Organization & People' | 'Fleet & Network' | 'Operations & Reports' | 'Governance & System';
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}

export const CORPORATION_NAV_ITEMS: NavItemConfig[] = [
  {
    id: CorporationSection.Overview,
    label: 'Overview',
    group: 'Executive',
    icon: LayoutDashboard,
  },
  {
    id: CorporationSection.Divisions,
    label: 'Divisions',
    group: 'Organization & People',
    icon: Network,
  },
  {
    id: CorporationSection.Depots,
    label: 'Depots',
    group: 'Organization & People',
    icon: Building2,
  },
  {
    id: CorporationSection.Employees,
    label: 'Employees & Approvals',
    group: 'Organization & People',
    icon: Users,
  },
  {
    id: CorporationSection.RolePermissions,
    label: 'Role Permissions',
    group: 'Organization & People',
    icon: ShieldCheck,
  },
  {
    id: CorporationSection.OrganizationManagement,
    label: 'Organization Setup',
    group: 'Organization & People',
    icon: Landmark,
  },
  {
    id: CorporationSection.ApprovalHierarchy,
    label: 'Approval Hierarchy',
    group: 'Organization & People',
    icon: GitBranch,
  },
  {
    id: CorporationSection.BusFleet,
    label: 'Bus Fleet',
    group: 'Fleet & Network',
    icon: Bus,
  },
  {
    id: CorporationSection.BusStands,
    label: 'Bus Stands',
    group: 'Fleet & Network',
    icon: MapPin,
  },
  {
    id: CorporationSection.Routes,
    label: 'Routes & Stops',
    group: 'Fleet & Network',
    icon: RouteIcon,
  },
  {
    id: CorporationSection.TripsAndServices,
    label: 'Trips & Services',
    group: 'Operations & Reports',
    icon: CalendarClock,
  },
  {
    id: CorporationSection.Reservations,
    label: 'Seat Reservations',
    group: 'Operations & Reports',
    icon: Ticket,
  },
  {
    id: CorporationSection.DelaysAndIncidents,
    label: 'Delays & Incidents',
    group: 'Operations & Reports',
    icon: AlertTriangle,
  },
  {
    id: CorporationSection.ReportsAndAnalytics,
    label: 'Reports & Analytics',
    group: 'Operations & Reports',
    icon: BarChart3,
  },
  {
    id: CorporationSection.AiAnalytics,
    label: 'AI Bus Analytics',
    group: 'Operations & Reports',
    icon: Sparkles,
  },
  {
    id: CorporationSection.AuditLogs,
    label: 'Audit Logs',
    group: 'Governance & System',
    icon: ClipboardList,
  },
  {
    id: CorporationSection.Notifications,
    label: 'Notifications',
    group: 'Governance & System',
    icon: Mail,
  },
  {
    id: CorporationSection.OfficialData,
    label: 'Official MSRTC Data',
    group: 'Governance & System',
    icon: Database,
  },
  {
    id: CorporationSection.PilotDeployment,
    label: 'Pilot Deployment',
    group: 'Governance & System',
    icon: Flag,
  },
  {
    id: CorporationSection.DataImport,
    label: 'CSV Data Import',
    group: 'Governance & System',
    icon: Upload,
  },
  {
    id: CorporationSection.Settings,
    label: 'Settings',
    group: 'Governance & System',
    icon: Settings,
  },
];

const NAV_GROUPS: NavItemConfig['group'][] = [
  'Executive',
  'Organization & People',
  'Fleet & Network',
  'Operations & Reports',
  'Governance & System',
];

interface CorporationSidebarProps {
  activeSection: CorporationSection;
  onSelectSection: (section: CorporationSection) => void;
  onLogout: () => void;
  isSigningOut: boolean;
  delayedCount: number;
  pendingApprovalsCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  allowedSections?: string[] | null;
}

export function CorporationSidebar({
  activeSection,
  onSelectSection,
  onLogout,
  isSigningOut,
  delayedCount,
  pendingApprovalsCount,
  mobileOpen,
  onCloseMobile,
  allowedSections,
}: CorporationSidebarProps) {
  const allowedSet = Array.isArray(allowedSections) ? new Set(allowedSections) : null;
  const handleSelect = (section: CorporationSection) => {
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
          <p className="mt-1.5 pl-11 text-[11px] font-medium tracking-wide text-blue-200">
            MSRTC Corporation HQ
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
        aria-label="Corporation administration navigation"
        className="flex-1 overflow-y-auto px-3 py-3 space-y-4"
      >
        {NAV_GROUPS.map((group) => {
          const items = CORPORATION_NAV_ITEMS.filter(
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
                  const counterValue =
                    item.id === CorporationSection.DelaysAndIncidents && delayedCount > 0
                      ? delayedCount
                      : item.id === CorporationSection.Employees && pendingApprovalsCount > 0
                        ? pendingApprovalsCount
                        : null;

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
          aria-label="Navigation menu"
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
