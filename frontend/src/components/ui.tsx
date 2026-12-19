import type { ReactNode } from 'react';
import { CATEGORY_LABELS, type Category, type RequestStatus, type Severity, type TaskStatus } from '@warmroute/shared';
import { errorText } from '../api/client';

export const catLabel = (c: Category) => CATEGORY_LABELS[c] ?? c;
export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : '');
export const nf = (n: number) => n.toLocaleString();

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-frost-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-700">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 py-6 text-sm text-slate-700">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-frost-500 border-t-transparent" aria-hidden />
      {label}...
    </div>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-16 animate-pulse rounded-lg bg-ice-100" />
      ))}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-red-700 bg-red-50 p-4 text-sm text-red-900">
      <p className="font-semibold">Something went wrong</p>
      <p className="mt-1">{errorText(error)}</p>
      {onRetry && (
        <button className="btn-secondary mt-3" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-ice-300 bg-white p-6 text-center text-sm text-slate-700">{children}</div>;
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn'; children: ReactNode }) {
  const c = tone === 'warn' ? 'border-amber-500 bg-amber-50 text-amber-700' : 'border-frost-500 bg-ice-100 text-frost-900';
  return <div className={`rounded-md border-l-4 px-3 py-2 text-sm ${c}`}>{children}</div>;
}

export function Field({ label, id, hint, children }: { label: string; id: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-xs text-slate-600">{hint}</p>}
    </div>
  );
}

export function Progress({ value, max, label, tone = 'blue' }: { value: number; max: number; label: string; tone?: 'blue' | 'amber' | 'green' }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const color = tone === 'amber' ? 'bg-amber-500' : tone === 'green' ? 'bg-emerald-700' : 'bg-frost-600';
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className="h-2.5 w-full overflow-hidden rounded-full bg-ice-200"
    >
      <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

const sevStyle: Record<Severity, string> = {
  LOW: 'bg-slate-100 text-slate-800',
  MEDIUM: 'bg-ice-200 text-frost-900',
  HIGH: 'bg-amber-100 text-amber-700',
  CRITICAL: 'bg-red-100 text-red-900',
};
export const SeverityBadge = ({ s }: { s: Severity }) => (
  <span className={`rounded px-2 py-0.5 text-xs font-semibold ${sevStyle[s]}`}>{s}</span>
);

export function StatusBadge({ status }: { status: RequestStatus | TaskStatus }) {
  const style: Record<string, string> = {
    OPEN: 'bg-amber-100 text-amber-700',
    PARTIALLY_ALLOCATED: 'bg-ice-200 text-frost-900',
    ALLOCATED: 'bg-frost-600 text-white',
    CLAIMED: 'bg-ice-200 text-frost-900',
    IN_TRANSIT: 'bg-frost-600 text-white',
    FULFILLED: 'bg-emerald-100 text-emerald-900',
    DELIVERED: 'bg-emerald-100 text-emerald-900',
    CANCELLED: 'bg-slate-200 text-slate-800',
  };
  return <span className={`whitespace-nowrap rounded px-2 py-0.5 text-xs font-semibold ${style[status] ?? ''}`}>{status.replace(/_/g, ' ')}</span>;
}

export function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="card">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-700">{label}</p>
      <p className="mt-1 text-3xl font-bold text-frost-800">{typeof value === 'number' ? nf(value) : value}</p>
      {hint && <p className="mt-1 text-xs text-slate-600">{hint}</p>}
    </div>
  );
}

export function SignInPrompt({ what }: { what: string }) {
  return <Notice tone="warn">{what} Use the Sign in page as coordinator.</Notice>;
}
