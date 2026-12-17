import { ChangeEvent, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
} from 'lucide-react';
import {
  CsvImportExecutionResult,
  OrganizationWorkspaceSnapshot,
  OrgImportEntityType,
} from '../../types/organization';
import { executeOrganizationImport } from '../../services/organizationService';
import {
  EmptyStateBlock,
  formatDateTime,
  humanizeCode,
  StatusText,
} from '../corporation/corporationUi';

interface OrganizationImportPanelProps {
  snapshot: OrganizationWorkspaceSnapshot;
  onMutated: (notice: string) => Promise<void>;
}

interface TemplateConfig {
  type: OrgImportEntityType;
  label: string;
  columns: string[];
  sampleRow: string[];
  description: string;
}

const IMPORT_TEMPLATES: TemplateConfig[] = [
  {
    type: 'divisions',
    label: 'Divisions',
    columns: ['code', 'name', 'region', 'status'],
    sampleRow: ['PUNE', 'Pune Division', 'Western Maharashtra', 'active'],
    description: 'State-wide MSRTC divisions (Corporation Admin only).',
  },
  {
    type: 'depots',
    label: 'Depots',
    columns: ['code', 'name', 'division_code', 'city', 'district', 'state', 'status'],
    sampleRow: ['VJP', 'Vaijapur Depot', 'CSN', 'Vaijapur', 'Chhatrapati Sambhajinagar', 'Maharashtra', 'active'],
    description: 'Operating depots linked to an existing division_code.',
  },
  {
    type: 'departments',
    label: 'Departments',
    columns: ['code', 'name', 'organizational_scope', 'description', 'status'],
    sampleRow: ['TRAFFIC_CTRL', 'Traffic Control & Dispatch', 'depot', 'Bus stand dispatch and trip monitoring', 'active'],
    description: 'Functional departments (scope: corporation, division, depot, or all).',
  },
  {
    type: 'designations',
    label: 'Designations',
    columns: ['code', 'name', 'role_code', 'allow_public_registration', 'description', 'status'],
    sampleRow: ['DEPOT_MGR', 'Depot Manager', 'depot_manager', 'true', 'Depot head officer', 'active'],
    description: 'Official titles mapped to canonical role_code (division, depot_manager, driver, conductor, etc.).',
  },
  {
    type: 'positions',
    label: 'Organizational Positions',
    columns: ['code', 'title', 'role_code', 'organizational_scope', 'division_code', 'depot_code', 'status'],
    sampleRow: ['POS-VJP-DM', 'Depot Manager — Vaijapur', 'depot_manager', 'depot', 'CSN', 'VJP', 'active'],
    description: 'Official organizational posts scoped to corporation, division, or depot.',
  },
];

/**
 * RFC-4180 compliant lightweight CSV parser that supports quoted values,
 * embedded commas, escaped quotes (""), and CRLF/LF newlines.
 */
function parseCsvContent(rawText: string): { headers: string[]; rows: Array<Record<string, string>> } {
  const text = rawText.replace(/^\uFEFF/, '');
  const lines: string[][] = [];
  let currentField = '';
  let currentRow: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        lines.push(currentRow);
      }
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        lines.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      lines.push(currentRow);
    }
  }

  if (lines.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = lines[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const rows = lines.slice(1).map((cols) => {
    const record: Record<string, string> = {};
    headers.forEach((header, idx) => {
      record[header] = (cols[idx] ?? '').trim();
    });
    return record;
  });

  return { headers, rows };
}

export function OrganizationImportPanel({ snapshot, onMutated }: OrganizationImportPanelProps) {
  const isCorp = snapshot.callerScope.canManageCorporation;
  const canImport = snapshot.callerScope.canImport && snapshot.schemaReady;

  const allowedTemplates = useMemo(
    () =>
      isCorp
        ? IMPORT_TEMPLATES
        : IMPORT_TEMPLATES.filter((t) => t.type === 'depots' || t.type === 'positions'),
    [isCorp]
  );

  const [selectedType, setSelectedType] = useState<OrgImportEntityType>(
    allowedTemplates[0]?.type ?? 'depots'
  );
  const [fileName, setFileName] = useState<string>('');
  const [parsedHeaders, setParsedHeaders] = useState<string[]>([]);
  const [parsedRows, setParsedRows] = useState<Array<Record<string, string>>>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importResult, setImportResult] = useState<CsvImportExecutionResult | null>(null);

  const activeTemplate =
    allowedTemplates.find((t) => t.type === selectedType) ?? allowedTemplates[0];

  function handleDownloadTemplate() {
    if (!activeTemplate) return;
    const csvLines = [
      activeTemplate.columns.join(','),
      activeTemplate.sampleRow.map((val) => (val.includes(',') ? `"${val}"` : val)).join(','),
    ];
    const blob = new Blob([csvLines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `msrtc_${activeTemplate.type}_template.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setParseError(null);
    setImportResult(null);

    if (!file) {
      setFileName('');
      setParsedHeaders([]);
      setParsedRows([]);
      return;
    }

    if (file.size > 1_800_000) {
      setParseError('File is too large. Keep CSV files under 1.8 MB and 500 rows per batch.');
      return;
    }

    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const { headers, rows } = parseCsvContent(content);
      if (headers.length === 0 || rows.length === 0) {
        setParseError('No data rows were found in this CSV file.');
        setParsedHeaders([]);
        setParsedRows([]);
        return;
      }
      if (rows.length > 500) {
        setParseError(
          `Found ${rows.length} rows. Maximum 500 rows are allowed per upload batch.`
        );
        setParsedHeaders([]);
        setParsedRows([]);
        return;
      }
      setParsedHeaders(headers);
      setParsedRows(rows);
    };
    reader.onerror = () => {
      setParseError('Unable to read the selected CSV file.');
    };
    reader.readAsText(file);
  }

  async function handleRunImport() {
    if (!canImport || parsedRows.length === 0) return;
    setParseError(null);
    setIsImporting(true);
    try {
      const result = await executeOrganizationImport({
        importType: selectedType,
        fileName: fileName || `${selectedType}.csv`,
        rows: parsedRows,
      });
      setImportResult(result);
      await onMutated(result.message);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Unable to execute CSV import.');
    } finally {
      setIsImporting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* CSV Upload & Validation Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-base font-bold text-navy-900">
              Bulk Organizational CSV Import
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Safely import MSRTC master records from CSV spreadsheets. Existing codes and names are automatically skipped and never overwritten.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download {activeTemplate?.label} Template
          </button>
        </div>

        {/* Entity Selector */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-100 p-1">
          {allowedTemplates.map((tpl) => (
            <button
              key={tpl.type}
              type="button"
              onClick={() => {
                setSelectedType(tpl.type);
                setParsedHeaders([]);
                setParsedRows([]);
                setFileName('');
                setParseError(null);
                setImportResult(null);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                selectedType === tpl.type
                  ? 'bg-white text-navy-900 shadow-sm'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              {tpl.label}
            </button>
          ))}
        </div>

        {activeTemplate && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
            <p className="font-semibold text-navy-900">{activeTemplate.description}</p>
            <p className="mt-1">
              Expected columns:{' '}
              <code className="font-mono text-navy-800">
                {activeTemplate.columns.join(', ')}
              </code>
            </p>
          </div>
        )}

        {/* File Picker */}
        <div className="flex flex-col gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50/50 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-navy-800" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-navy-900">
                {fileName ? fileName : `Select a ${activeTemplate?.label} CSV file`}
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                {parsedRows.length > 0
                  ? `${parsedRows.length} row(s) parsed and ready for server-side validation.`
                  : 'UTF-8 CSV format · Maximum 500 rows per upload batch.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap">
              <Upload className="h-4 w-4" aria-hidden="true" />
              Choose CSV
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={!canImport || isImporting}
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
            <button
              type="button"
              disabled={!canImport || parsedRows.length === 0 || isImporting}
              onClick={() => void handleRunImport()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              {isImporting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              )}
              Run Validated Import
            </button>
          </div>
        </div>

        {parseError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
            <span>{parseError}</span>
          </div>
        )}

        {/* Preview First 8 Rows */}
        {parsedRows.length > 0 && !importResult && (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700">
              Preview (showing first {Math.min(8, parsedRows.length)} of {parsedRows.length} rows)
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-white text-slate-600">
                <tr>
                  {parsedHeaders.map((h) => (
                    <th key={h} className="px-3 py-2 font-mono font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsedRows.slice(0, 8).map((row, idx) => (
                  <tr key={idx}>
                    {parsedHeaders.map((h) => (
                      <td key={h} className="px-3 py-2 text-slate-700">
                        {row[h] || '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Import Execution Report */}
        {importResult && (
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold text-navy-900">{importResult.message}</p>
              <div className="flex items-center gap-4 font-mono text-xs tabular-nums">
                <span className="text-emerald-800 font-semibold">
                  Inserted: {importResult.insertedRows}
                </span>
                <span className="text-slate-600">
                  Skipped: {importResult.skippedDuplicates}
                </span>
                <span className="text-red-700 font-semibold">
                  Errors: {importResult.failedRows}
                </span>
              </div>
            </div>
            <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">CSV Row</th>
                    <th className="px-3 py-2 font-semibold">Code</th>
                    <th className="px-3 py-2 font-semibold">Outcome</th>
                    <th className="px-3 py-2 font-semibold">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {importResult.rowResults.map((r) => (
                    <tr key={`${r.rowNumber}-${r.code}`}>
                      <td className="px-3 py-2 font-mono tabular-nums text-slate-600">
                        {r.rowNumber}
                      </td>
                      <td className="px-3 py-2 font-mono font-semibold text-navy-900">{r.code}</td>
                      <td className="px-3 py-2">
                        <StatusText
                          status={
                            r.status === 'inserted'
                              ? 'active'
                              : r.status === 'skipped_duplicate'
                                ? 'draft'
                                : 'cancelled'
                          }
                          label={humanizeCode(r.status)}
                        />
                      </td>
                      <td className="px-3 py-2 text-slate-600">{r.reason || 'Inserted cleanly'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Import History Ledger */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="font-display text-sm font-bold text-navy-900">
            Import Audit History
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Immutable log of all bulk CSV uploads performed in your organizational scope.
          </p>
        </div>
        <div className="overflow-x-auto">
          {snapshot.importLogs.length === 0 ? (
            <div className="p-6">
              <EmptyStateBlock
                title="No CSV imports recorded yet"
                description="Completed upload batches will appear here with row-level inserted, skipped, and failed counts."
              />
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-5 py-3 font-semibold">File Name</th>
                  <th className="px-4 py-3 font-semibold">Entity</th>
                  <th className="px-4 py-3 font-semibold text-right">Total</th>
                  <th className="px-4 py-3 font-semibold text-right">Inserted</th>
                  <th className="px-4 py-3 font-semibold text-right">Skipped</th>
                  <th className="px-4 py-3 font-semibold text-right">Errors</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 font-semibold text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.importLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-semibold text-navy-900">{log.file_name}</td>
                    <td className="px-4 py-3 text-slate-700">{humanizeCode(log.import_type)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{log.total_rows}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-800 font-semibold">
                      {log.inserted_rows}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                      {log.skipped_duplicates}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-red-700">
                      {log.failed_rows}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText
                        status={
                          log.status === 'completed'
                            ? 'completed'
                            : log.status === 'completed_with_errors'
                              ? 'delayed'
                              : 'cancelled'
                        }
                        label={humanizeCode(log.status)}
                      />
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-500">
                      {formatDateTime(log.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
