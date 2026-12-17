import type { ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatTimeOnly(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatIsoDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function humanizeCode(value: string): string {
  return value
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export type StatusTone = 'positive' | 'warning' | 'danger' | 'neutral' | 'info';

export function getStatusTone(status: string): StatusTone {
  switch (status) {
    case 'active':
    case 'completed':
      return 'positive';
    case 'maintenance':
    case 'delayed':
    case 'draft':
    case 'boarding':
      return 'warning';
    case 'suspended':
    case 'cancelled':
    case 'out_of_service':
      return 'danger';
    case 'departed':
    case 'in_transit':
    case 'scheduled':
      return 'info';
    default:
      return 'neutral';
  }
}

interface StatusTextProps {
  status: string;
  label?: string;
}

export function StatusText({ status, label }: StatusTextProps) {
  const tone = getStatusTone(status);
  const text = label ?? humanizeCode(status);

  if (tone === 'positive') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
        {text}
      </span>
    );
  }
  if (tone === 'warning') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 whitespace-nowrap">
        {status === 'maintenance' ? (
          <Wrench className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
        ) : (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
        )}
        {text}
      </span>
    );
  }
  if (tone === 'danger') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap">
        <XCircle className="h-3.5 w-3.5 shrink-0 text-red-700" aria-hidden="true" />
        {text}
      </span>
    );
  }
  if (tone === 'info') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-800 whitespace-nowrap">
        <Clock className="h-3.5 w-3.5 shrink-0 text-blue-700" aria-hidden="true" />
        {text}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 whitespace-nowrap">
      <Info className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
      {text}
    </span>
  );
}

interface DataOriginTagProps {
  isSample: boolean;
}

export function DataOriginTag({ isSample }: DataOriginTagProps) {
  return isSample ? (
    <span className="text-[11px] font-mono font-medium text-amber-800 whitespace-nowrap">
      Sample / Dev
    </span>
  ) : (
    <span className="text-[11px] font-mono font-medium text-slate-500 whitespace-nowrap">
      Official
    </span>
  );
}

interface SectionHeaderProps {
  title: string;
  subtitle: string;
  action?: ReactNode;
}

export function SectionHeader({ title, subtitle, action }: SectionHeaderProps) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-slate-200 pb-4">
      <div className="min-w-0">
        <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-navy-900">
          {title}
        </h2>
        <p className="mt-1 text-sm text-slate-600">{subtitle}</p>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

interface EmptyStateBlockProps {
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyStateBlock({ title, description, action }: EmptyStateBlockProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-6 py-10 text-center">
      <p className="text-sm font-semibold text-navy-900">{title}</p>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-600">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

interface ModalShellProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  maxWidthClass?: string;
}

export function ModalShell({
  title,
  subtitle,
  onClose,
  children,
  maxWidthClass = 'max-w-xl',
}: ModalShellProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`flex max-h-[90vh] w-full ${maxWidthClass} flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold text-navy-900">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-slate-600">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200 hover:text-navy-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}
