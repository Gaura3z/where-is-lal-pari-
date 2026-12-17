import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, CheckCheck, Loader2, RefreshCw } from 'lucide-react';
import type { StaffNotificationRecord } from '../../types/notifications';
import {
  fetchMyNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from '../../services/notificationService';
import { formatDriverDateTime } from './driverUi';

type NotifFilter = 'all' | 'unread';

interface DriverNotificationsSectionProps {
  onUnreadCountChanged: (count: number) => void;
}

export function DriverNotificationsSection({
  onUnreadCountChanged,
}: DriverNotificationsSectionProps) {
  const [items, setItems] = useState<StaffNotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<NotifFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const loadNotifications = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetchMyNotifications(50);
      setItems(res.notifications);
      setUnreadCount(res.unreadCount);
      onUnreadCountChanged(res.unreadCount);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load driver notifications.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [onUnreadCountChanged]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  async function handleMarkRead(id: string) {
    setBusyId(id);
    try {
      await markNotificationAsRead(id);
      setItems((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
      );
      const nextUnread = Math.max(0, unreadCount - 1);
      setUnreadCount(nextUnread);
      onUnreadCountChanged(nextUnread);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark notification as read.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    setMarkingAll(true);
    try {
      await markAllNotificationsAsRead();
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
      onUnreadCountChanged(0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to mark all notifications as read.'
      );
    } finally {
      setMarkingAll(false);
    }
  }

  const visibleItems = useMemo(
    () => (filter === 'unread' ? items.filter((n) => !n.is_read) : items),
    [items, filter]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">Notifications</h1>
          <p className="mt-1 text-sm text-slate-600">
            Trip assignments, schedule changes, depot instructions, vehicle inspection alerts, and
            GPS notices addressed to your driver account.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`min-h-10 rounded-md px-3 py-1.5 text-xs font-semibold ${
                filter === 'all' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              All ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('unread')}
              className={`min-h-10 rounded-md px-3 py-1.5 text-xs font-semibold ${
                filter === 'unread' ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              disabled={markingAll}
              onClick={() => void handleMarkAllRead()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50 disabled:opacity-50"
            >
              <CheckCheck className="h-4 w-4" />
              Mark All Read
            </button>
          )}

          <button
            type="button"
            disabled={isLoading}
            onClick={() => void loadNotifications()}
            aria-label="Refresh notifications"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-14 text-sm text-slate-600">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-navy-900" />
          Loading your notifications...
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <Bell className="mx-auto h-9 w-9 text-slate-400" />
          <h2 className="mt-3 text-base font-bold text-navy-900">
            {filter === 'unread' ? 'No Unread Notifications' : 'No Notifications Yet'}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Depot instructions, trip updates, and official messages sent to your account will
            appear here.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {visibleItems.map((notif) => (
            <div
              key={notif.id}
              className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between ${
                notif.is_read ? 'bg-white' : 'bg-blue-50/40'
              }`}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold text-navy-900">{notif.title}</p>
                  {!notif.is_read && (
                    <span className="border border-blue-300 bg-blue-100 px-1.5 py-0.5 text-[11px] font-semibold text-navy-900">
                      Unread
                    </span>
                  )}
                </div>
                <p className="mt-1 text-sm text-slate-700">{notif.message}</p>
                <p className="mt-1.5 font-mono text-xs text-slate-500">
                  {formatDriverDateTime(notif.created_at)}
                </p>
              </div>

              {!notif.is_read && (
                <button
                  type="button"
                  disabled={busyId === notif.id}
                  onClick={() => void handleMarkRead(notif.id)}
                  className="inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {busyId === notif.id ? 'Saving...' : 'Mark Read'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
