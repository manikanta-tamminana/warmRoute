import type { DeliveryTask } from '@warmroute/shared';
import type { ReactNode } from 'react';
import { Stepper } from './Stepper';
import { catLabel, StatusBadge } from './ui';

export function TaskRow({ t, shelter, actions, showStepper = true }: { t: DeliveryTask; shelter: string; actions?: ReactNode; showStepper?: boolean }) {
  return (
    <li className="card space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <strong>{t.quantity} x {catLabel(t.category)}</strong>
        <span>to {shelter}</span>
        <StatusBadge status={t.status} />
        {t.claimedBy && <span className="text-xs text-slate-600">volunteer {t.claimedBy}</span>}
        {actions && <div className="ml-auto flex gap-2">{actions}</div>}
      </div>
      {showStepper && <Stepper task={t} />}
    </li>
  );
}
