import type { DeliveryTask } from '@warmroute/shared';
import { Icon } from './icons';
import { fmtDate } from './ui';

const STEPS = [
  { key: 'OPEN', label: 'Open', icon: 'inbox', at: (t: DeliveryTask) => t.createdAt },
  { key: 'CLAIMED', label: 'Claimed', icon: 'hand', at: (t: DeliveryTask) => t.claimedAt },
  { key: 'IN_TRANSIT', label: 'In transit', icon: 'truck', at: (t: DeliveryTask) => t.inTransitAt },
  { key: 'DELIVERED', label: 'Delivered', icon: 'check', at: (t: DeliveryTask) => t.deliveredAt },
] as const;

export function Stepper({ task }: { task: DeliveryTask }) {
  const idx = STEPS.findIndex((s) => s.key === task.status);
  if (task.status === 'CANCELLED') return <p className="text-sm text-slate-700">Cancelled</p>;
  return (
    <ol className="grid grid-cols-4 gap-1" aria-label="Delivery progress">
      {STEPS.map((s, i) => {
        const done = i <= idx;
        const current = i === idx;
        const at = s.at(task);
        return (
          <li key={s.key} aria-current={current ? 'step' : undefined} className="min-w-0 text-xs">
            <div className="flex items-center gap-1">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors duration-500 ${
                  done ? (task.status === 'DELIVERED' ? 'bg-emerald-600 text-white' : 'bg-frost-600 text-white') : 'bg-ice-100 text-slate-500 ring-1 ring-inset ring-ice-300'
                } ${current && task.status !== 'DELIVERED' ? 'ring-4 ring-frost-500/25' : ''}`}
              >
                <Icon name={s.icon} className="h-3.5 w-3.5" />
              </span>
              {i < STEPS.length - 1 && (
                <span aria-hidden className="h-1 flex-1 overflow-hidden rounded-full bg-ice-200">
                  {i < idx && <span className={`block h-full origin-left animate-grow ${task.status === 'DELIVERED' ? 'bg-emerald-600' : 'bg-frost-600'}`} />}
                </span>
              )}
            </div>
            <p className={`mt-1.5 font-semibold ${done ? 'text-frost-900' : 'text-slate-600'}`}>
              {s.label}
              <span className="sr-only">{done ? ' (reached)' : ' (pending)'}</span>
            </p>
            <p className="pr-1 text-slate-600">
              {at ? (
                // Short two-line form so four columns fit on a phone; the full timestamp is in the tooltip.
                <time dateTime={at} title={fmtDate(at)}>
                  <span className="block">{new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                  <span className="block">{new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
                </time>
              ) : (
                '-'
              )}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
