import type { DeliveryTask } from '@warmroute/shared';
import { fmtDate } from './ui';

const STEPS = [
  { key: 'OPEN', label: 'Open', at: (t: DeliveryTask) => t.createdAt },
  { key: 'CLAIMED', label: 'Claimed', at: (t: DeliveryTask) => t.claimedAt },
  { key: 'IN_TRANSIT', label: 'In transit', at: (t: DeliveryTask) => t.inTransitAt },
  { key: 'DELIVERED', label: 'Delivered', at: (t: DeliveryTask) => t.deliveredAt },
] as const;

export function Stepper({ task }: { task: DeliveryTask }) {
  const idx = STEPS.findIndex((s) => s.key === task.status);
  if (task.status === 'CANCELLED') return <p className="text-sm text-slate-700">Cancelled</p>;
  return (
    <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Delivery progress">
      {STEPS.map((s, i) => {
        const done = i <= idx;
        const at = s.at(task);
        return (
          <li key={s.key} aria-current={i === idx ? 'step' : undefined} className="text-xs">
            <div className={`h-1.5 rounded-full ${done ? 'bg-frost-600' : 'bg-ice-200'}`} />
            <p className={`mt-1 font-semibold ${done ? 'text-frost-900' : 'text-slate-600'}`}>
              {s.label}
              <span className="sr-only">{done ? ' (reached)' : ' (pending)'}</span>
            </p>
            <p className="text-slate-600">{at ? fmtDate(at) : '-'}</p>
          </li>
        );
      })}
    </ol>
  );
}
