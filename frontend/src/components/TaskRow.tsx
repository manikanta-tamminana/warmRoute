import type { DeliveryTask } from '@warmroute/shared';
import type { ReactNode } from 'react';
import { Icon } from './icons';
import { Stepper } from './Stepper';
import { CategoryTile, catLabel, StatusBadge } from './ui';

export function TaskRow({ t, shelter, actions, showStepper = true }: { t: DeliveryTask; shelter: string; actions?: ReactNode; showStepper?: boolean }) {
  return (
    <li className="card card-hover space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <CategoryTile category={t.category} />
        <div className="min-w-0 flex-1 basis-40">
          <strong className="block text-base text-frost-900">{t.quantity} x {catLabel(t.category)} <span className="ml-1 text-xs font-medium text-slate-500" title={`Delivery ${t.taskId}`}>#{t.taskId.slice(-6)}</span></strong>
          <span className="flex items-center gap-1 break-words text-slate-700">
            <Icon name="pin" className="h-3.5 w-3.5 text-slate-500" />
            to {shelter}
          </span>
          {t.claimedBy && <span className="block break-all text-xs text-slate-600">volunteer {t.claimedBy}</span>}
        </div>
        <StatusBadge status={t.status} />
        {actions && <div className="ml-auto flex flex-wrap gap-2">{actions}</div>}
      </div>
      {showStepper && <Stepper task={t} />}
    </li>
  );
}
