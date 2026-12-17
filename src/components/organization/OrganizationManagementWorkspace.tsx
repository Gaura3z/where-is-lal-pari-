import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { OrganizationWorkspaceSnapshot } from '../../types/organization';
import { fetchOrganizationWorkspaceSnapshot } from '../../services/organizationService';
import { SectionHeader } from '../corporation/corporationUi';
import {
  OrganizationSetupWizardPanel,
  OrgWorkspaceTab,
} from './OrganizationSetupWizardPanel';
import {
  OrgDepartmentsPanel,
  OrgDepotsPanel,
  OrgDesignationsPanel,
  OrgDivisionsPanel,
  OrgPositionsAndOfficersPanel,
} from './OrganizationStructurePanels';
import { ApprovalHierarchyPanel } from './ApprovalHierarchyPanel';
import { OrganizationImportPanel } from './OrganizationImportPanel';

interface OrganizationManagementWorkspaceProps {
  mode?: 'full' | 'approvals' | 'import';
  initialTab?: OrgWorkspaceTab;
  onParentDataChanged?: (notice: string) => Promise<void> | void;
}

const FULL_TABS: Array<{ id: OrgWorkspaceTab; label: string }> = [
  { id: 'overview', label: 'Setup & Profile' },
  { id: 'divisions', label: 'Divisions' },
  { id: 'depots', label: 'Depots' },
  { id: 'departments', label: 'Departments' },
  { id: 'designations', label: 'Designations' },
  { id: 'positions', label: 'Positions & Officers' },
  { id: 'approvals', label: 'Approval Rules' },
  { id: 'import', label: 'CSV Import' },
];

export function OrganizationManagementWorkspace({
  mode = 'full',
  initialTab = 'overview',
  onParentDataChanged,
}: OrganizationManagementWorkspaceProps) {
  const [snapshot, setSnapshot] = useState<OrganizationWorkspaceSnapshot | null>(null);
  const [activeTab, setActiveTab] = useState<OrgWorkspaceTab>(
    mode === 'approvals' ? 'approvals' : mode === 'import' ? 'import' : initialTab
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (mode === 'approvals') setActiveTab('approvals');
    else if (mode === 'import') setActiveTab('import');
  }, [mode]);

  const loadData = useCallback(async (isInitial: boolean) => {
    if (isInitial) setLoading(true);
    else setRefreshing(true);
    setError(null);
    try {
      const next = await fetchOrganizationWorkspaceSnapshot();
      setSnapshot(next);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load organizational management records.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(true);
  }, [loadData]);

  const handleMutated = useCallback(
    async (message: string) => {
      setNotice(message);
      await loadData(false);
      if (onParentDataChanged) {
        await onParentDataChanged(message);
      }
    },
    [loadData, onParentDataChanged]
  );

  const headerTitle =
    mode === 'approvals'
      ? 'Approval Hierarchy & Routing Rules'
      : mode === 'import'
        ? 'Organizational CSV Data Import'
        : 'MSRTC Organizational Management';

  const headerSubtitle =
    mode === 'approvals'
      ? 'Configure automatic staff registration approval routing and review baseline RBAC authority rules.'
      : mode === 'import'
        ? 'Upload validated CSV files to create divisions, depots, departments, designations, and positions safely.'
        : 'Guided organization setup, divisions, depots, departments, designations, official positions, and officer assignments.';

  return (
    <div className="space-y-5">
      <SectionHeader
        title={headerTitle}
        subtitle={headerSubtitle}
        action={
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadData(false)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh Data
          </button>
        }
      />

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="text-emerald-800 hover:text-emerald-950"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
            <div>
              <p className="font-semibold">Unable to load organizational workspace</p>
              <p className="mt-0.5 text-red-800">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadData(false)}
            className="inline-flex min-h-9 items-center gap-1.5 self-start rounded-lg border border-red-300 bg-white px-3 text-xs font-semibold text-red-800 hover:bg-red-100 whitespace-nowrap sm:self-auto"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      )}

      {loading && !snapshot ? (
        <div className="flex min-h-[42vh] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center">
          <Loader2 className="h-7 w-7 animate-spin text-navy-800" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold text-navy-900">
            Loading organizational structure…
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Verifying role scope and fetching live PostgreSQL organizational records.
          </p>
        </div>
      ) : snapshot ? (
        <>
          {!snapshot.schemaReady && snapshot.schemaNotice && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <div>
                <p className="font-bold">Database migration required for full Phase 1 tables</p>
                <p className="mt-1 leading-relaxed">{snapshot.schemaNotice}</p>
              </div>
            </div>
          )}

          {mode === 'full' && (
            <nav
              aria-label="Organizational management modules"
              className="flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1"
            >
              {FULL_TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-white text-navy-900 shadow-sm'
                        : 'text-slate-600 hover:text-navy-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          )}

          {activeTab === 'overview' && (
            <OrganizationSetupWizardPanel
              snapshot={snapshot}
              onSelectTab={setActiveTab}
              onMutated={handleMutated}
            />
          )}
          {activeTab === 'divisions' && (
            <OrgDivisionsPanel snapshot={snapshot} onMutated={handleMutated} />
          )}
          {activeTab === 'depots' && (
            <OrgDepotsPanel snapshot={snapshot} onMutated={handleMutated} />
          )}
          {activeTab === 'departments' && (
            <OrgDepartmentsPanel snapshot={snapshot} onMutated={handleMutated} />
          )}
          {activeTab === 'designations' && (
            <OrgDesignationsPanel snapshot={snapshot} onMutated={handleMutated} />
          )}
          {activeTab === 'positions' && (
            <OrgPositionsAndOfficersPanel snapshot={snapshot} onMutated={handleMutated} />
          )}
          {activeTab === 'approvals' && (
            <ApprovalHierarchyPanel snapshot={snapshot} onMutated={handleMutated} />
          )}
          {activeTab === 'import' && (
            <OrganizationImportPanel snapshot={snapshot} onMutated={handleMutated} />
          )}
        </>
      ) : null}
    </div>
  );
}
