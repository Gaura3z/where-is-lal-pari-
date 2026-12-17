import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Mail,
  RefreshCw,
  Send,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  fetchEmailDeliveryLogs,
  fetchEmailTemplatePreviews,
  resendRegistrationInvitation,
} from '../../services/notificationService';
import type {
  EmailDeliveryLogRecord,
  EmailDeliveryStatus,
  EmailProviderStatusSummary,
  EmailTemplatePreviewItem,
} from '../../types/notifications';

function formatTimestamp(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatEventTypeLabel(type: string): string {
  switch (type) {
    case 'registration_submitted':
      return 'Registration Submitted';
    case 'registration_approved':
      return 'Registration Approved (Invite)';
    case 'registration_rejected':
      return 'Registration Rejected';
    case 'account_activated':
      return 'Account Activated';
    case 'password_reset':
      return 'Password Reset';
    case 'invitation_resent':
      return 'Invitation Resent';
    default:
      return type;
  }
}

function DeliveryStatusText({ status }: { status: EmailDeliveryStatus }) {
  switch (status) {
    case 'sent':
    case 'delivered':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {status === 'delivered' ? 'Delivered' : 'Sent'}
        </span>
      );
    case 'failed':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700">
          <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Failed
        </span>
      );
    case 'provider_not_configured':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Provider Not Configured
        </span>
      );
    case 'skipped_duplicate':
      return (
        <span className="text-xs font-semibold text-slate-600">Skipped Duplicate</span>
      );
    default:
      return <span className="text-xs font-semibold text-navy-800">Queued</span>;
  }
}

export function NotificationDeliveryMonitor() {
  const [activeTab, setActiveTab] = useState<'logs' | 'templates'>('logs');
  const [logs, setLogs] = useState<EmailDeliveryLogRecord[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    sent: 0,
    failed: 0,
    providerNotConfigured: 0,
  });
  const [providerStatus, setProviderStatus] = useState<EmailProviderStatusSummary | null>(null);
  const [migrationPending, setMigrationPending] = useState(false);

  const [templates, setTemplates] = useState<EmailTemplatePreviewItem[]>([]);
  const [selectedTemplateIdx, setSelectedTemplateIdx] = useState(0);

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const [resendingRequestId, setResendingRequestId] = useState<string | null>(null);

  const loadDeliveryData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [logRes, templateRes] = await Promise.all([
        fetchEmailDeliveryLogs(120),
        fetchEmailTemplatePreviews().catch(() => null),
      ]);
      setLogs(logRes.logs);
      setSummary(logRes.summary);
      setProviderStatus(logRes.providerStatus);
      setMigrationPending(logRes.migrationPending);
      if (templateRes) {
        setTemplates(templateRes.templates);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notification delivery logs.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDeliveryData();
  }, [loadDeliveryData]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((row) => {
      if (statusFilter !== 'all' && row.delivery_status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const empCode = String(row.metadata?.employee_code ?? '').toLowerCase();
      return (
        row.recipient_email.toLowerCase().includes(q) ||
        row.notification_type.toLowerCase().includes(q) ||
        row.provider_name.toLowerCase().includes(q) ||
        empCode.includes(q)
      );
    });
  }, [logs, searchQuery, statusFilter]);

  async function handleResendFromLog(registrationId: string) {
    setResendingRequestId(registrationId);
    setActionBanner(null);
    try {
      const result = await resendRegistrationInvitation(registrationId);
      setActionBanner({ tone: 'success', text: result.message });
      await loadDeliveryData();
    } catch (err) {
      setActionBanner({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to resend activation invitation.',
      });
    } finally {
      setResendingRequestId(null);
    }
  }

  const activeTemplate = templates[selectedTemplateIdx] ?? null;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-red-700">
            MSRTC Notification Governance
          </p>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-navy-900">
            Email Delivery Monitor & SMTP Readiness
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Track automated staff activation invitations, lifecycle email delivery attempts,
            and custom SMTP provider readiness across MSRTC.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadDeliveryData()}
            disabled={isLoading}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-navy-900 transition-colors hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw
              className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh Logs
          </button>
        </div>
      </div>

      {/* SMTP / Provider Warning Banner (Always honest — never pretends emails were sent) */}
      {providerStatus && providerStatus.warnings.length > 0 && (
        <section
          aria-label="SMTP and Email Provider Configuration Notices"
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert
              className="mt-0.5 h-5 w-5 shrink-0 text-amber-800"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-amber-950">
                  Email Provider / Custom SMTP Action Required Before Full Production Rollout
                </h3>
                <span className="font-mono text-xs font-semibold text-amber-900">
                  Active Mode: {providerStatus.activeProvider}
                </span>
              </div>
              <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-amber-900">
                {providerStatus.warnings.map((warning, index) => (
                  <li key={index}>{warning}</li>
                ))}
              </ul>
              <p className="text-xs text-amber-900/90">
                Refer to <code className="font-mono font-semibold">docs/SMTP_AND_EMAIL_CONFIGURATION.md</code>{' '}
                for Resend / Brevo SMTP setup in Supabase Auth and server environment secrets.
                Future SMS &amp; WhatsApp channels are structurally prepared (currently inactive).
              </p>
            </div>
          </div>
        </section>
      )}

      {migrationPending && (
        <div
          role="status"
          className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-navy-900"
        >
          Apply <code className="font-mono font-semibold">supabase/migrations/20261205000200_phase2_notifications_and_delivery.sql</code>{' '}
          in your Supabase SQL Editor to activate persistent <code className="font-mono">user_notifications</code>{' '}
          and <code className="font-mono">email_delivery_logs</code> storage.
        </div>
      )}

      {actionBanner && (
        <div
          role={actionBanner.tone === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border p-3.5 text-sm ${
            actionBanner.tone === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          {actionBanner.text}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Logged Delivery Attempts</p>
          <p className="mt-1 font-mono text-2xl font-bold text-navy-900 tabular-nums">
            {summary.total}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Sent / Handed Off</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {summary.sent}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Failed Delivery</p>
          <p className="mt-1 font-mono text-2xl font-bold text-red-700 tabular-nums">
            {summary.failed}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs font-medium text-slate-500">Provider Unconfigured</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            {summary.providerNotConfigured}
          </p>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'logs'
              ? 'border-red-700 text-navy-900'
              : 'border-transparent text-slate-500 hover:text-navy-900'
          }`}
        >
          <Mail className="h-4 w-4" aria-hidden="true" />
          Delivery Audit Log
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('templates')}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'templates'
              ? 'border-red-700 text-navy-900'
              : 'border-transparent text-slate-500 hover:text-navy-900'
          }`}
        >
          <Eye className="h-4 w-4" aria-hidden="true" />
          MSRTC Email Templates (A–E)
        </button>
      </div>

      {activeTab === 'logs' ? (
        <section className="rounded-xl border border-slate-200 bg-white">
          {/* Filters */}
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search recipient email, Employee ID, event, or provider..."
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-navy-800 sm:max-w-sm"
            />
            <div className="flex items-center gap-2">
              <label htmlFor="delivery-status-filter" className="text-xs font-semibold text-slate-600 whitespace-nowrap">
                Status:
              </label>
              <select
                id="delivery-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:border-navy-800"
              >
                <option value="all">All statuses</option>
                <option value="sent">Sent</option>
                <option value="failed">Failed</option>
                <option value="provider_not_configured">Provider Not Configured</option>
                <option value="skipped_duplicate">Skipped Duplicate</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Recipient</th>
                  <th className="px-4 py-3">Event Type</th>
                  <th className="px-4 py-3">Provider</th>
                  <th className="px-4 py-3">Attempt</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Details / Error</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">
                      {isLoading
                        ? 'Loading notification delivery records…'
                        : 'No email delivery attempts match the current filter.'}
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((row) => {
                    const canRetryInvite =
                      Boolean(row.related_registration_id) &&
                      (row.notification_type === 'registration_approved' ||
                        row.notification_type === 'invitation_resent');
                    const empCode =
                      typeof row.metadata?.employee_code === 'string'
                        ? row.metadata.employee_code
                        : null;

                    return (
                      <tr key={row.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {formatTimestamp(row.sent_at ?? row.created_at)}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">{row.recipient_email}</p>
                          {empCode && (
                            <p className="font-mono text-xs text-slate-500">{empCode}</p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs font-medium text-navy-900">
                          {formatEventTypeLabel(row.notification_type)}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600">
                          {row.provider_name}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                          #{row.attempt_number}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <DeliveryStatusText status={row.delivery_status} />
                        </td>
                        <td className="max-w-xs px-4 py-3 text-xs text-slate-600">
                          {row.error_message ? (
                            <span className="text-red-800">{row.error_message}</span>
                          ) : row.provider_message_id ? (
                            <span className="font-mono text-slate-500">
                              ID: {row.provider_message_id}
                            </span>
                          ) : (
                            <span className="text-slate-400">Accepted by mailer</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {canRetryInvite && row.related_registration_id ? (
                            <button
                              type="button"
                              disabled={resendingRequestId === row.related_registration_id}
                              onClick={() =>
                                void handleResendFromLog(row.related_registration_id!)
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-navy-900 bg-white px-2.5 text-xs font-semibold text-navy-900 transition-colors hover:bg-blue-50 disabled:opacity-50 whitespace-nowrap"
                            >
                              <Send className="h-3 w-3" aria-hidden="true" />
                              {resendingRequestId === row.related_registration_id
                                ? 'Sending…'
                                : 'Resend Invite'}
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-4">
            <h3 className="text-sm font-bold text-navy-900">
              Branded MSRTC Email Events
            </h3>
            <p className="text-xs text-slate-600">
              All templates sanitize dynamic values and exclude passwords, access tokens,
              and internal secrets.
            </p>
            <div className="mt-3 space-y-1.5">
              {templates.map((tpl, idx) => (
                <button
                  key={tpl.eventType}
                  type="button"
                  onClick={() => setSelectedTemplateIdx(idx)}
                  className={`w-full rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                    idx === selectedTemplateIdx
                      ? 'border-navy-900 bg-navy-900 text-white'
                      : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <p className="text-xs font-bold">{tpl.label}</p>
                  <p
                    className={`mt-0.5 truncate text-[11px] ${
                      idx === selectedTemplateIdx ? 'text-blue-200' : 'text-slate-500'
                    }`}
                  >
                    {tpl.subject}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-8">
            {activeTemplate ? (
              <div className="space-y-3">
                <div className="border-b border-slate-200 pb-3">
                  <p className="text-xs font-semibold text-slate-500">Subject Line</p>
                  <p className="mt-0.5 text-sm font-bold text-navy-900">
                    {activeTemplate.subject}
                  </p>
                </div>
                <iframe
                  title={`Preview: ${activeTemplate.label}`}
                  srcDoc={activeTemplate.html}
                  sandbox=""
                  className="h-[540px] w-full rounded-lg border border-slate-200 bg-slate-50"
                />
              </div>
            ) : (
              <p className="py-12 text-center text-sm text-slate-500">
                Loading MSRTC email template previews…
              </p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
