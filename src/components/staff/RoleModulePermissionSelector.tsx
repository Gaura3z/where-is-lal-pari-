import { CheckSquare, ShieldCheck, Square } from 'lucide-react';
import {
  getRecommendedBasicModules,
  getRoleModuleCatalog,
  getRoleModuleIds,
} from '../../config/staffModulePermissions';

interface RoleModulePermissionSelectorProps {
  roleCode: string;
  roleName: string;
  selectedModules: string[];
  onChange: (nextModules: string[]) => void;
  disabled?: boolean;
}

export function RoleModulePermissionSelector({
  roleCode,
  roleName,
  selectedModules,
  onChange,
  disabled = false,
}: RoleModulePermissionSelectorProps) {
  const catalog = getRoleModuleCatalog(roleCode);
  const allIds = getRoleModuleIds(roleCode);
  const basicIds = getRecommendedBasicModules(roleCode);
  const selectedSet = new Set(selectedModules);

  if (catalog.length === 0) {
    return null;
  }

  // Preserve group order from catalog
  const groups: string[] = [];
  for (const item of catalog) {
    if (!groups.includes(item.group)) {
      groups.push(item.group);
    }
  }

  function toggleModule(moduleId: string) {
    if (disabled) return;
    const next = new Set(selectedSet);
    if (next.has(moduleId)) {
      next.delete(moduleId);
    } else {
      next.add(moduleId);
    }
    const ordered = catalog.filter((m) => next.has(m.id)).map((m) => m.id);
    onChange(ordered);
  }

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3.5">
      <div className="flex flex-col gap-2 border-b border-slate-200 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-bold text-navy-900">
            <ShieldCheck className="h-4 w-4 text-navy-800" aria-hidden="true" />
            Approved Work Options ({roleName})
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            Only the checked options below will be visible and usable when this staff member logs in.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <span className="font-mono text-[11px] font-semibold text-navy-900 tabular-nums mr-1">
            {selectedSet.size}/{allIds.length} selected
          </span>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(allIds)}
            className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2 text-[11px] font-semibold text-navy-900 hover:bg-slate-50 disabled:opacity-50"
          >
            <CheckSquare className="h-3 w-3" aria-hidden="true" />
            Select All
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(basicIds)}
            className="inline-flex h-7 items-center rounded border border-blue-200 bg-blue-50 px-2 text-[11px] font-semibold text-navy-900 hover:bg-blue-100 disabled:opacity-50"
          >
            Essential Only
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange([])}
            className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            <Square className="h-3 w-3" aria-hidden="true" />
            Clear
          </button>
        </div>
      </div>

      <div className="max-h-64 space-y-3 overflow-y-auto pr-1">
        {groups.map((group) => {
          const items = catalog.filter((m) => m.group === group);
          return (
            <div key={group} className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {group}
              </p>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {items.map((item) => {
                  const checked = selectedSet.has(item.id);
                  return (
                    <label
                      key={item.id}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 transition-colors ${
                        checked
                          ? 'border-navy-800/40 bg-blue-50/60'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        onChange={() => toggleModule(item.id)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-navy-900 accent-navy-900 focus:ring-navy-800"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold text-navy-900">
                          {item.label}
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-slate-600">
                          {item.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {selectedSet.size === 0 && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">
          Select at least one work option above before approving or saving permissions.
        </p>
      )}
    </div>
  );
}
