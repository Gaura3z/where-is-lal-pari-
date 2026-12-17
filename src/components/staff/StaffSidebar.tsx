import { Link } from 'react-router-dom';
import { ChevronRight, Loader2, LogOut, X } from 'lucide-react';
import { BrandMark } from '../common/BrandMark';
import { StaffPortalDefinition } from '../../types/staff';
import { StaffProfile } from '../../types/auth';

interface StaffSidebarProps {
  portal: StaffPortalDefinition;
  profile: StaffProfile | null;
  activeSectionId: string;
  onSelectSection: (sectionId: string) => void;
  onSignOut: () => void;
  isSigningOut: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  allowedSections?: string[] | null;
}

export function StaffSidebar({
  portal,
  profile,
  activeSectionId,
  onSelectSection,
  onSignOut,
  isSigningOut,
  mobileOpen,
  onCloseMobile,
  allowedSections,
}: StaffSidebarProps) {
  const allowedSet = Array.isArray(allowedSections) ? new Set(allowedSections) : null;
  const visibleItems = allowedSet
    ? portal.sidebarItems.filter((item) => allowedSet.has(item.id))
    : portal.sidebarItems;
  const defaultSectionId = visibleItems[0]?.id ?? 'overview';
  const sidebarContent = (
    <div className="flex h-full flex-col bg-navy-900 text-slate-100">
      {/* Sidebar Header */}
      <div className="flex h-16 items-center justify-between border-b border-navy-800 px-5">
        <Link
          to={portal.route}
          onClick={() => {
            onSelectSection(defaultSectionId);
            onCloseMobile();
          }}
          className="rounded-md py-1"
          aria-label="Where Is My Lal Pari Staff Portal"
        >
          <BrandMark variant="light" />
        </Link>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close staff navigation"
          className="inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-300 hover:bg-navy-800 hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Authenticated Staff Account Summary (No manual role switcher) */}
      <div className="border-b border-navy-800 px-5 py-4">
        <p className="text-xs font-medium text-blue-200">{portal.title}</p>
        <p className="mt-1 truncate text-sm font-semibold text-white">
          {profile?.fullName || profile?.email || 'Authenticated Staff'}
        </p>
        {profile?.fullName && profile.email && (
          <p className="mt-0.5 truncate text-xs text-slate-300">{profile.email}</p>
        )}
      </div>

      {/* Role-Specific Sidebar Navigation Placeholder */}
      <nav
        aria-label={`${portal.title} sidebar navigation`}
        className="flex-1 overflow-y-auto px-3 py-4"
      >
        <p className="px-3 text-xs font-medium text-blue-200">
          Workspace Navigation
        </p>
        <ul className="mt-2 space-y-1">
          {visibleItems.map((item) => {
            const isActive = item.id === activeSectionId;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    onSelectSection(item.id);
                    onCloseMobile();
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex min-h-11 w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors duration-150 ${
                    isActive
                      ? 'bg-navy-700 text-white'
                      : 'text-slate-300 hover:bg-navy-800 hover:text-white'
                  }`}
                >
                  <span className="truncate">{item.label}</span>
                  <ChevronRight
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-blue-200' : 'text-slate-400'
                    }`}
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Sidebar Footer: Authenticated Sign Out */}
      <div className="border-t border-navy-800 p-4">
        <p className="truncate px-2 text-xs text-slate-400">
          {profile?.depotName || profile?.divisionName || 'MSRTC Corporation'}
        </p>
        <button
          type="button"
          disabled={isSigningOut}
          onClick={() => {
            onCloseMobile();
            onSignOut();
          }}
          className="mt-2.5 flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-navy-700 px-3 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-navy-800 hover:text-white disabled:opacity-60"
        >
          {isSigningOut ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-200" aria-hidden="true" />
          ) : (
            <LogOut className="h-4 w-4 shrink-0 text-blue-200" aria-hidden="true" />
          )}
          <span className="whitespace-nowrap">
            {isSigningOut ? 'Signing Out…' : 'Sign Out'}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-20 lg:block lg:w-64">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw]">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
