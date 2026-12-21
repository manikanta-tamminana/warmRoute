import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CATEGORY_LABELS, type Category, type RequestStatus, type Severity, type TaskStatus } from '@warmroute/shared';
import { errorText } from '../api/client';
import { CATEGORY_ICONS, Icon, type IconName } from './icons';

export const catLabel = (c: Category) => CATEGORY_LABELS[c] ?? c;
export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : '');
export const nf = (n: number) => n.toLocaleString();
export const percent = (value: number, max: number) => (max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0);

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-frost-900 sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

export function Busy({ className = 'h-4 w-4' }: { className?: string }) {
  return <span aria-hidden className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} />;
}

export function RefreshButton({ onClick, loading = false }: { onClick: () => void; loading?: boolean }) {
  return (
    <button type="button" className="btn-secondary" onClick={onClick} aria-busy={loading}>
      <Icon name="refresh" className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
      Refresh
    </button>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-20 animate-pulse items-center gap-4 rounded-2xl border border-ice-200 bg-white px-5">
          <div className="h-10 w-10 rounded-xl bg-ice-100" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-1/3 rounded bg-ice-200" />
            <div className="h-3 w-2/3 rounded bg-ice-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex animate-rise gap-3 rounded-2xl border border-red-300 bg-red-50 p-4 text-sm text-red-900">
      <Icon name="alert" className="h-5 w-5 text-red-700" />
      <div>
        <p className="font-semibold">Something went wrong</p>
        <p className="mt-1">{errorText(error)}</p>
        {onRetry && (
          <button className="btn-secondary mt-3" onClick={onRetry}>
            Retry
          </button>
        )}
      </div>
    </div>
  );
}

export function Empty({ children, icon = 'inbox' }: { children: ReactNode; icon?: IconName }) {
  return (
    <div className="animate-rise rounded-2xl border border-dashed border-ice-300 bg-white/70 px-6 py-8 text-center text-sm text-slate-700">
      <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-ice-100 text-frost-600">
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <div>{children}</div>
    </div>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn'; children: ReactNode }) {
  const c = tone === 'warn' ? 'border-amber-500/50 bg-amber-50 text-amber-700' : 'border-ice-300 bg-ice-100 text-frost-900';
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm ${c}`}>
      <Icon name={tone === 'warn' ? 'alert' : 'info'} className="mt-0.5 h-4 w-4" />
      <div className="min-w-0 break-words">{children}</div>
    </div>
  );
}

/** Dismissible inline confirmation or conflict message. Toasts do the screen-reader announcement. */
export function Banner({ tone, title, children, onDismiss }: { tone: 'success' | 'conflict'; title: string; children?: ReactNode; onDismiss: () => void }) {
  const ok = tone === 'success';
  return (
    <div className={`flex animate-pop items-start gap-3 rounded-2xl border p-4 text-sm ${ok ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-amber-500/60 bg-amber-50 text-amber-700'}`}>
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white ${ok ? 'bg-emerald-700' : 'bg-amber-700'}`}>
        <Icon name={ok ? 'check' : 'users'} className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        {children && <p className="mt-0.5">{children}</p>}
      </div>
      <button type="button" aria-label="Dismiss message" className="rounded p-1 hover:bg-black/5" onClick={onDismiss}>
        <Icon name="close" />
      </button>
    </div>
  );
}

/** Native modal dialog: focus is trapped and restored by the browser; Escape calls onClose. */
export function Modal({ labelledBy, label, role, onClose, children }: { labelledBy?: string; label?: string; role?: 'alertdialog'; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      role={role}
      aria-labelledby={labelledBy}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="!m-auto w-[min(32rem,calc(100%-2rem))] animate-pop rounded-2xl border border-ice-200 bg-white p-5 text-slate-900 shadow-lift backdrop:bg-frost-950/50 backdrop:backdrop-blur-sm"
    >
      {children}
    </dialog>
  );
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

export function FilterChips<T extends string>({ label, options, value, onChange, format, children }: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  format: (v: T) => ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o || 'all'}
          type="button"
          aria-pressed={value === o}
          onClick={() => onChange(o)}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors duration-200 active:scale-95 ${
            value === o ? 'border-frost-700 bg-frost-700 text-white shadow-sm' : 'border-ice-300 bg-white text-frost-700 hover:border-frost-500 hover:bg-ice-100'
          }`}
        >
          {format(o)}
        </button>
      ))}
      {children}
    </div>
  );
}

const TONES = { blue: 'bg-frost-600', amber: 'bg-amber-500', green: 'bg-emerald-600', red: 'bg-red-600' } as const;

export function Progress({ value, max, label, tone = 'blue' }: { value: number; max: number; label: string; tone?: keyof typeof TONES }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className="h-2 w-full overflow-hidden rounded-full bg-ice-100 ring-1 ring-inset ring-ice-200"
    >
      <div className={`h-full origin-left animate-grow rounded-full transition-[width] duration-700 ${TONES[tone]}`} style={{ width: `${percent(value, max)}%` }} />
    </div>
  );
}

/** One bar split into available (green) and allocated (blue). Decorative: callers print the same figures as text. */
export function StockBar({ available, allocated, total }: { available: number; allocated: number; total: number }) {
  return (
    <div aria-hidden className="flex h-2.5 origin-left animate-grow overflow-hidden rounded-full bg-ice-100 ring-1 ring-inset ring-ice-200">
      <span className="bg-emerald-600 transition-[width] duration-700" style={{ width: `${percent(available, total)}%` }} />
      <span className="bg-frost-900 transition-[width] duration-700" style={{ width: `${percent(allocated, total)}%` }} />
    </div>
  );
}

/** Each severity has its own colour AND bar count, so it does not rely on colour alone. */
export const SEVERITY_STYLE: Record<Severity, { badge: string; bars: number; stripe: string; ring: string }> = {
  LOW: { badge: 'bg-slate-100 text-slate-700 ring-slate-300', bars: 1, stripe: 'border-l-slate-400', ring: 'text-slate-500' },
  MEDIUM: { badge: 'bg-sky-100 text-sky-900 ring-sky-300', bars: 2, stripe: 'border-l-sky-500', ring: 'text-sky-600' },
  HIGH: { badge: 'bg-orange-100 text-orange-900 ring-orange-300', bars: 3, stripe: 'border-l-orange-500', ring: 'text-orange-500' },
  CRITICAL: { badge: 'bg-red-700 text-white ring-red-800', bars: 4, stripe: 'border-l-red-600', ring: 'text-red-600' },
};

export function SeverityBadge({ s }: { s: Severity }) {
  const { badge, bars } = SEVERITY_STYLE[s];
  return (
    <span className={`badge ${badge}`}>
      <span aria-hidden className="flex items-end gap-px">
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={`w-0.5 rounded-sm bg-current ${i <= bars ? '' : 'opacity-25'}`} style={{ height: `${3 + i * 2}px` }} />
        ))}
      </span>
      {s}
    </span>
  );
}

/** Circular gauge for the 0-100 urgency score computed by the server. */
export function ScoreRing({ score, severity, title }: { score: number; severity?: Severity; title: string }) {
  const r = 19;
  const c = 2 * Math.PI * r;
  const tone = severity ? SEVERITY_STYLE[severity].ring : 'text-amber-500';
  return (
    <span className="relative inline-flex h-12 w-12 shrink-0 items-center justify-center" title={title}>
      <svg viewBox="0 0 48 48" className={`absolute inset-0 -rotate-90 ${tone}`} aria-hidden="true">
        <circle cx="24" cy="24" r={r} fill="none" strokeWidth="4.5" className="stroke-ice-100" />
        <circle cx="24" cy="24" r={r} fill="none" strokeWidth="4.5" stroke="currentColor" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - percent(score, 100) / 100)} className="animate-ring transition-[stroke-dashoffset] duration-700" />
      </svg>
      <span className="text-sm font-bold text-frost-900">
        <span className="sr-only">Urgency score </span>
        {score}
      </span>
    </span>
  );
}

const STATUS_STYLE: Record<RequestStatus | TaskStatus, string> = {
  OPEN: 'bg-amber-100 text-amber-700 ring-amber-500/40',
  PARTIALLY_ALLOCATED: 'bg-sky-100 text-sky-900 ring-sky-300',
  ALLOCATED: 'bg-frost-600 text-white ring-frost-700',
  CLAIMED: 'bg-violet-100 text-violet-900 ring-violet-300',
  IN_TRANSIT: 'bg-frost-600 text-white ring-frost-700',
  FULFILLED: 'bg-emerald-100 text-emerald-900 ring-emerald-300',
  DELIVERED: 'bg-emerald-100 text-emerald-900 ring-emerald-300',
  CANCELLED: 'bg-slate-200 text-slate-700 ring-slate-300',
};

export function StatusBadge({ status }: { status: RequestStatus | TaskStatus }) {
  return (
    <span className={`badge ${STATUS_STYLE[status] ?? ''}`}>
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full bg-current ${status === 'IN_TRANSIT' ? 'animate-pulse' : ''}`} />
      {status.replace(/_/g, ' ')}
    </span>
  );
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Counts from the previous value to the new one. Screen readers get only the final value. */
export function AnimatedNumber({ value }: { value: number }) {
  const [shown, setShown] = useState(() => (reducedMotion() ? value : 0));
  const current = useRef(shown);
  useEffect(() => {
    const from = current.current;
    const show = (n: number) => {
      current.current = n;
      setShown(n);
    };
    if (reducedMotion() || from === value) return show(value);
    const t0 = performance.now();
    let frame = requestAnimationFrame(function step(t) {
      const p = Math.min(1, Math.max(0, (t - t0) / 700));
      show(Math.round(from + (value - from) * (1 - (1 - p) ** 3)));
      if (p < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return (
    <>
      <span aria-hidden="true">{nf(shown)}</span>
      <span className="sr-only">{nf(value)}</span>
    </>
  );
}

const ACCENTS = {
  blue: 'bg-ice-100 text-frost-600',
  amber: 'bg-amber-100 text-amber-700',
  green: 'bg-emerald-100 text-emerald-800',
  violet: 'bg-violet-100 text-violet-800',
} as const;

export function Stat({ label, value, hint, icon, accent = 'blue', meter }: {
  label: string;
  value: number;
  hint?: string;
  icon: IconName;
  accent?: keyof typeof ACCENTS;
  meter?: { value: number; max: number; caption: string };
}) {
  return (
    <div className="card card-hover flex flex-col">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</p>
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${ACCENTS[accent]}`}>
          <Icon name={icon} className="h-5 w-5" />
        </span>
      </div>
      <p className="mt-1 text-3xl font-bold tabular-nums text-frost-900">
        <AnimatedNumber value={value} />
      </p>
      {hint && <p className="mt-1 text-xs text-slate-600">{hint}</p>}
      {meter && meter.max > 0 && (
        <div className="mt-auto pt-3">
          <Progress value={meter.value} max={meter.max} label={`${label}: ${meter.caption}`} tone={accent === 'green' ? 'green' : accent === 'amber' ? 'amber' : 'blue'} />
          <p className="mt-1 text-xs text-slate-600">{percent(meter.value, meter.max)}% {meter.caption}</p>
        </div>
      )}
    </div>
  );
}

export function CategoryTile({ category, className = 'h-10 w-10' }: { category: Category; className?: string }) {
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-xl bg-ice-100 text-frost-600 ${className}`}>
      <Icon name={CATEGORY_ICONS[category]} className="h-5 w-5" />
    </span>
  );
}

export function SignInPrompt({ what }: { what: string }) {
  return <Notice tone="warn">{what} Use the Sign in page as coordinator.</Notice>;
}
