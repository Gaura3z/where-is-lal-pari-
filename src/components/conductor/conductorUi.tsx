import type { ConductorDisplayTripStatus } from '../../types/conductor';

export function formatConductorTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '—';
  return new Date(parsed).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatConductorDateTime(iso: string | null | undefined): string {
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

export function formatConductorDateLabel(isoDate: string): string {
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

export const DISPLAY_STATUS_META: Record<
  ConductorDisplayTripStatus,
  { label: string; textClass: string; borderClass: string }
> = {
  scheduled: {
    label: 'Scheduled',
    textClass: 'text-slate-700',
    borderClass: 'border-slate-300 bg-slate-50',
  },
  ready_to_start: {
    label: 'Ready to Start',
    textClass: 'text-navy-900',
    borderClass: 'border-blue-300 bg-blue-50',
  },
  in_progress: {
    label: 'In Progress',
    textClass: 'text-emerald-900',
    borderClass: 'border-emerald-300 bg-emerald-50',
  },
  delayed: {
    label: 'Delayed',
    textClass: 'text-amber-900',
    borderClass: 'border-amber-300 bg-amber-50',
  },
  completed: {
    label: 'Completed',
    textClass: 'text-slate-700',
    borderClass: 'border-slate-300 bg-slate-100',
  },
  cancelled: {
    label: 'Cancelled',
    textClass: 'text-red-800',
    borderClass: 'border-red-300 bg-red-50',
  },
};

export function TripStatusTag({ status }: { status: ConductorDisplayTripStatus }) {
  const meta = DISPLAY_STATUS_META[status];
  return (
    <span
      className={`inline-block border px-2 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0 ${meta.borderClass} ${meta.textClass}`}
    >
      {meta.label}
    </span>
  );
}
