import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  MailWarning,
  RefreshCw,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  fetchMyNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from '../../services/notificationService';
import type {
  InAppNotificationType,
  StaffNotificationRecord,
} from '../../types/notifications';

interface StaffNotificationBellProps {
  /** 'light' for white headers (CorporationHeader), 'dark' for navy headers (StaffLayout) */
  variant?: 'light' | 'dark';
  /** Optional custom navigation handler (e.g., switching Corporation Dashboard section without full reload) */
  onNavigateTarget?: (notification: StaffNotificationRecord) => void;
  /** Optional Corporation Admin quick link to open Email Delivery Monitor */
  onOpenDeliveryMonitor?: () => void;
}

function formatNotificationTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const diffMinutes = Math.floor((Date.now() - date.getTime()) / 60000);
  if (diffMinutes < 1) return 'Just now';
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getNotificationLabel(type: InAppNotificationType): string {
  switch (type) {
    case 'registration_assigned':
      return 'Pending Approval';
    case 'registration_escalated':
      return 'Escalated Request';
    case 'registration_approved':
      return 'Registration Approved';
    case 'registration_rejected':
      return 'Registration Rejected';
    case 'account_activation_pending':
      return 'Activation Pending';
    case 'account_activated':
      return 'Account Activated';
    case 'email_delivery_failed':
      return 'Email Delivery Failed';
    case 'password_reset_initiated':
      return 'Password Reset';
    case 'registration_submitted':
      return 'Request Submitted';
    default:
      return 'Account Update';
  }
}

function NotificationTypeIcon({ type }: { type: InAppNotificationType }) {
  switch (type) {
    case 'email_delivery_failed':
      return <MailWarning className="h-4 w-4 text-red-700" aria-hidden="true" />;
    case 'registration_escalated':
      return <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />;
    case 'registration_rejected':
      return <XCircle className="h-4 w-4 text-red-700" aria-hidden="true" />;
    case 'account_activated':
      return <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />;
    case 'registration_approved':
    case 'account_activation_pending':
    case 'registration_assigned':
      return <UserCheck className="h-4 w-4 text-navy-800" aria-hidden="true" />;
    default:
      return <Bell className="h-4 w-4 text-slate-600" aria-hidden="true" />;
  }
}

export function StaffNotificationBell({
  variant = 'light',
  onNavigateTarget,
  onOpenDeliveryMonitor,
}: StaffNotificationBellProps) {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<StaffNotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [migrationPending, setMigrationPending] = useState(false);

  const loadNotifications = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    setError(null);
    try {
      const data = await fetchMyNotifications(35);
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
      setMigrationPending(data.migrationPending);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Unable to load notifications.');
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNotifications(true);
    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) {
        return;
      }
      void loadNotifications(true);
    }, 45_000);
    return () => window.clearInterval(interval);
  }, [loadNotifications]);

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  async function handleSelectNotification(item: StaffNotificationRecord) {
    if (!item.is_read) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      try {
        await markNotificationAsRead(item.id);
      } catch {
        void loadNotifications(true);
      }
    }

    if (onNavigateTarget) {
      onNavigateTarget(item);
      setOpen(false);
      return;
    }

    if (item.action_path && item.action_path.startsWith('/staff/')) {
      navigate(item.action_path);
      setOpen(false);
    }
  }

  async function handleMarkSingleRead(event: React.MouseEvent, id: string) {
    event.stopPropagation();
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    setUnreadCount((prev) => Math.max(0, prev - 1));
    try {
      await markNotificationAsRead(id);
    } catch {
      void loadNotifications(true);
    }
  }

  async function handleMarkAllRead() {
    if (unreadCount === 0) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setUnreadCount(0);
    try {
      await markAllNotificationsAsRead();
    } catch {
      void loadNotifications(true);
    }
  }

  const buttonClass =
    variant === 'dark'
      ? 'relative inline-flex h-10 w-10 items-center justify-center rounded-md border border-blue-200/25 bg-navy-800/80 text-white transition-colors hover:bg-navy-800 whitespace-nowrap shrink-0'
      : 'relative inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 hover:text-navy-900 whitespace-nowrap shrink-0';

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void loadNotifications(false);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          unreadCount > 0
            ? `Staff notifications (${unreadCount} unread)`
            : 'Staff notifications'
        }
        className={buttonClass}
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-700 px-1 font-mono text-[10px] font-bold leading-none text-white tabular-nums">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Staff notifications"
          className="absolute right-0 z-50 mt-2 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg sm:w-[400px]"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
            <div>
              <h3 className="text-sm font-bold text-navy-900">Notifications</h3>
              <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                {unreadCount} unread · {notifications.length} recent
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-navy-900 transition-colors hover:bg-slate-100 whitespace-nowrap"
                >
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Mark all read
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadNotifications(false)}
                aria-label="Refresh notifications"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 hover:text-navy-900"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100">
            {migrationPending && (
              <div className="bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-900">
                Notification tables are awaiting the Phase 2 SQL migration (
                <code className="font-mono">20261205000200_phase2_notifications_and_delivery.sql</code>
                ) in Supabase.
              </div>
            )}

            {error && (
              <div className="bg-red-50 p-3.5 text-xs text-red-800">{error}</div>
            )}

            {!isLoading && !error && notifications.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <Bell className="mx-auto h-6 w-6 text-slate-300" aria-hidden="true" />
                <p className="mt-2 text-sm font-semibold text-slate-700">No notifications yet</p>
                <p className="mt-1 text-xs text-slate-500">
                  Registration requests, approvals, activations, and email delivery updates
                  for your account appear here.
                </p>
              </div>
            ) : (
              notifications.map((item) => (
                <div
                  key={item.id}
                  onClick={() => void handleSelectNotification(item)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void handleSelectNotification(item);
                    }
                  }}
                  className={`flex cursor-pointer items-start gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50 ${
                    item.is_read ? 'bg-white' : 'bg-blue-50/40'
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    <NotificationTypeIcon type={item.notification_type} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className={`text-xs leading-snug ${
                          item.is_read
                            ? 'font-medium text-slate-800'
                            : 'font-bold text-navy-900'
                        }`}
                      >
                        {item.title}
                      </p>
                      {!item.is_read && (
                        <span
                          className="mt-1 h-2 w-2 shrink-0 rounded-full bg-red-700"
                          aria-label="Unread"
                        />
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      {item.message}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-medium text-slate-600">
                        {getNotificationLabel(item.notification_type)}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums">
                          {formatNotificationTime(item.created_at)}
                        </span>
                        {!item.is_read && (
                          <button
                            type="button"
                            onClick={(e) => void handleMarkSingleRead(e, item.id)}
                            title="Mark as read"
                            className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-navy-900"
                          >
                            <Check className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Footer for Corporation Admin */}
          {onOpenDeliveryMonitor && (
            <div className="border-t border-slate-200 bg-slate-50 px-4 py-2.5">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenDeliveryMonitor();
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-navy-900 transition-colors hover:bg-slate-100"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Open Email Delivery Monitor & SMTP Settings
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
