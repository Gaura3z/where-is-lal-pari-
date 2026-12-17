import type {
  DriverDisplayTripStatus,
  DriverGpsDisplayState,
} from '../../types/driver';

export function formatDriverTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '—';
  return new Date(parsed).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatDriverDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '—';
  return new Date(parsed).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatDriverDateLabel(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return isoDate;
  }
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  return date.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const DRIVER_STATUS_META: Record<
  DriverDisplayTripStatus,
  { label: string; textClass: string; surfaceClass: string }
> = {
  upcoming: {
    label: 'Upcoming',
    textClass: 'text-slate-700',
    surfaceClass: 'border-slate-300 bg-slate-50',
  },
  ready_to_start: {
    label: 'Ready to Start',
    textClass: 'text-navy-900',
    surfaceClass: 'border-blue-300 bg-blue-50',
  },
  in_progress: {
    label: 'In Progress',
    textClass: 'text-emerald-900',
    surfaceClass: 'border-emerald-300 bg-emerald-50',
  },
  delayed: {
    label: 'Delayed',
    textClass: 'text-amber-900',
    surfaceClass: 'border-amber-300 bg-amber-50',
  },
  completed: {
    label: 'Completed',
    textClass: 'text-slate-700',
    surfaceClass: 'border-slate-300 bg-slate-100',
  },
  cancelled: {
    label: 'Cancelled',
    textClass: 'text-red-800',
    surfaceClass: 'border-red-300 bg-red-50',
  },
};

export function DriverTripStatusTag({ status }: { status: DriverDisplayTripStatus }) {
  const meta = DRIVER_STATUS_META[status];
  return (
    <span
      className={`inline-block border px-2 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0 ${meta.surfaceClass} ${meta.textClass}`}
    >
      {meta.label}
    </span>
  );
}

export const DRIVER_GPS_STATUS_META: Record<
  DriverGpsDisplayState,
  { label: string; textClass: string; surfaceClass: string }
> = {
  gps_active: {
    label: 'GPS Active',
    textClass: 'text-emerald-900',
    surfaceClass: 'border-emerald-300 bg-emerald-50',
  },
  connecting: {
    label: 'Connecting',
    textClass: 'text-navy-900',
    surfaceClass: 'border-blue-300 bg-blue-50',
  },
  permission_denied: {
    label: 'Permission Denied',
    textClass: 'text-red-900',
    surfaceClass: 'border-red-300 bg-red-50',
  },
  gps_unavailable: {
    label: 'GPS Unavailable',
    textClass: 'text-slate-700',
    surfaceClass: 'border-slate-300 bg-slate-50',
  },
  connection_lost: {
    label: 'Connection Lost',
    textClass: 'text-amber-900',
    surfaceClass: 'border-amber-300 bg-amber-50',
  },
};

export function DriverGpsStatusTag({ state }: { state: DriverGpsDisplayState }) {
  const meta = DRIVER_GPS_STATUS_META[state];
  return (
    <span
      className={`inline-block border px-2 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0 ${meta.surfaceClass} ${meta.textClass}`}
    >
      {meta.label}
    </span>
  );
}
