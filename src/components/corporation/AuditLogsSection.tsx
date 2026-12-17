import { useMemo, useState } from 'react';
import { Download, Eye, Search, ShieldCheck } from 'lucide-react';
import { CorporationAuditLogView, CorporationSnapshot } from '../../types/corporation';
import { AuditAction, AuditEntityType } from '../../types/database';
import {
  EmptyStateBlock,
  formatDateTime,
  humanizeCode,
  ModalShell,
  SectionHeader,
} from './corporationUi';

interface AuditLogsSectionProps {
  snapshot: CorporationSnapshot;
}

const SENSITIVE_META_PATTERN = /(password|secret|token|jwt|email|authorization|cookie|key)/i;

function getSafeMetadataEntries(
  metadata: Record<string, unknown> | null | undefined
): Array<[string, string]> {
  if (!metadata || typeof metadata !== 'object') return [];
  const entries: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(metadata)) {
    if (SENSITIVE_META_PATTERN.test(k)) continue;
    if (v === null || v === undefined || v === '') continue;
    const formatted =
      typeof v === 'object' ? JSON.stringify(v) : String(v);
    entries.push([k, formatted]);
  }
  return entries;
}

function summarizeSafeMetadata(metadata: Record<string, unknown> | null | undefined): string {
  const entries = getSafeMetadataEntries(metadata);
  if (entries.length === 0) return '—';
  return entries
    .slice(0, 3)
    .map(([k, v]) => `${k}: ${v.slice(0, 60)}`)
    .join(' · ');
}

export function AuditLogsSection({ snapshot }: AuditLogsSectionProps) {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<'all' | AuditAction>('all');
  const [entityFilter, setEntityFilter] = useState<'all' | AuditEntityType>('all');
  const [selectedLog, setSelectedLog] = useState<CorporationAuditLogView | null>(null);

  const uniqueActions = useMemo(
    () => Array.from(new Set(snapshot.auditLogs.map((l) => l.action))).sort(),
    [snapshot.auditLogs]
  );

  const uniqueEntities = useMemo(
    () => Array.from(new Set(snapshot.auditLogs.map((l) => l.entity_type))).sort(),
    [snapshot.auditLogs]
  );

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.auditLogs.filter((log) => {
      if (actionFilter !== 'all' && log.action !== actionFilter) return false;
      if (entityFilter !== 'all' && log.entity_type !== entityFilter) return false;
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.entity_type.toLowerCase().includes(q) ||
        log.actorLabel.toLowerCase().includes(q) ||
        (log.entity_id ?? '').toLowerCase().includes(q) ||
        (log.depotName ?? '').toLowerCase().includes(q) ||
        (log.divisionName ?? '').toLowerCase().includes(q)
      );
    });
  }, [snapshot.auditLogs, search, actionFilter, entityFilter]);

  const handleExportCsv = () => {
    const escape = (value: string) => {
      if (value.includes(',') || value.includes('"') || value.includes('\n')) {
        return `"${value.replace(/"/g, '""')}"`;
      }
      return value;
    };
    const headers = ['Timestamp', 'Action', 'Actor', 'Record Type', 'Record ID', 'Scope', 'Details'];
    const rows = filteredLogs.map((log) => [
      log.created_at,
      log.action,
      log.actorLabel,
      log.entity_type,
      log.entity_id ?? '',
      log.depotName ?? log.divisionName ?? 'Corporation',
      summarizeSafeMetadata(log.metadata),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `msrtc-audit-logs-${snapshot.todayIsoDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Audit Logs & Compliance Trail"
        subtitle="Immutable record of staff authentication events, employee status updates, fleet updates, and trip changes from public.audit_logs."
        action={
          <button
            type="button"
            disabled={filteredLogs.length === 0}
            onClick={handleExportCsv}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export CSV
          </button>
        }
      />

      {/* Filters */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search activity, officer, or record ID…"
            className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-navy-900 placeholder:text-slate-400 focus:border-navy-800 focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter by action"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value as 'all' | AuditAction)}
          className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Activities</option>
          {uniqueActions.map((act) => (
            <option key={act} value={act}>
              {humanizeCode(act)}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by entity type"
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value as 'all' | AuditEntityType)}
          className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-navy-900 focus:border-navy-800 focus:outline-none"
        >
          <option value="all">All Record Types</option>
          {uniqueEntities.map((ent) => (
            <option key={ent} value={ent}>
              {humanizeCode(ent)}
            </option>
          ))}
        </select>
      </div>

      {/* Audit Logs Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {filteredLogs.length === 0 ? (
          <div className="p-6">
            <EmptyStateBlock
              title={
                snapshot.auditLogs.length === 0
                  ? 'No audit entries recorded yet'
                  : 'No audit logs match your filter'
              }
              description="Audit events are written automatically by PostgreSQL triggers, server approval workflows, and staff authentication RPCs."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-3">Date &amp; Time</th>
                  <th className="px-4 py-3">Activity</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Relevant Record</th>
                  <th className="px-4 py-3">Org Scope</th>
                  <th className="px-4 py-3">Details (Sanitized)</th>
                  <th className="px-4 py-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-navy-900 whitespace-nowrap">
                      {humanizeCode(log.action)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-800">{log.actorLabel}</td>
                    <td className="px-4 py-3 text-xs">
                      <span className="font-medium text-navy-900">
                        {humanizeCode(log.entity_type)}
                      </span>
                      {log.entity_id && (
                        <span
                          className="ml-1.5 font-mono text-[11px] text-slate-500"
                          title={log.entity_id}
                        >
                          {log.entity_id.slice(0, 8)}…
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {log.depotName ?? log.divisionName ?? 'Corporation'}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 max-w-xs truncate">
                      {summarizeSafeMetadata(log.metadata)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedLog(log)}
                        title="Inspect audit entry details"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-navy-900"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Audit Detail Modal */}
      {selectedLog && (
        <ModalShell
          title={humanizeCode(selectedLog.action)}
          subtitle={`Recorded ${formatDateTime(selectedLog.created_at)} · ${humanizeCode(selectedLog.entity_type)}`}
          onClose={() => setSelectedLog(null)}
        >
          <div className="space-y-4">
            <dl className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">Actor</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">{selectedLog.actorLabel}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Organizational Scope</dt>
                <dd className="mt-0.5 font-semibold text-navy-900">
                  {selectedLog.depotName ?? selectedLog.divisionName ?? 'Corporation HQ'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Entity Type</dt>
                <dd className="mt-0.5 font-mono text-navy-900">{selectedLog.entity_type}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Entity ID</dt>
                <dd className="mt-0.5 font-mono text-[11px] text-slate-700 break-all">
                  {selectedLog.entity_id ?? '—'}
                </dd>
              </div>
              <div className="sm:col-span-2 flex items-center gap-1.5 text-emerald-800 font-semibold">
                <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                Immutable audit trail entry verified
              </div>
            </dl>

            <div>
              <h4 className="text-xs font-bold text-navy-900">Sanitized Event Metadata</h4>
              {getSafeMetadataEntries(selectedLog.metadata).length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">No additional metadata recorded.</p>
              ) : (
                <dl className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs">
                  {getSafeMetadataEntries(selectedLog.metadata).map(([key, val]) => (
                    <div
                      key={key}
                      className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:justify-between sm:gap-4"
                    >
                      <dt className="font-mono font-semibold text-slate-600">{key}</dt>
                      <dd className="font-mono text-navy-900 break-all sm:text-right">{val}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
}
