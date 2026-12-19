import type { ReactNode } from 'react';
import type { SupplyRequest } from '@warmroute/shared';
import { ScoreBreakdown } from './ScoreBreakdown';
import { catLabel, Progress, SeverityBadge, StatusBadge } from './ui';

export function RequestCard({ r, shelterName, actions }: { r: SupplyRequest; shelterName?: string; actions?: ReactNode }) {
  return (
    <li className="card">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {r.urgency && (
          <span className="rounded bg-amber-500 px-2 py-0.5 font-bold text-slate-900" title="Live urgency score">
            <span className="sr-only">Urgency score </span>{r.urgency.score}
          </span>
        )}
        {shelterName && <strong>{shelterName}</strong>}
        <span>{catLabel(r.category)}</span>
        <SeverityBadge s={r.severity} />
        <StatusBadge status={r.status} />
        {actions && <div className="ml-auto flex gap-2">{actions}</div>}
      </div>
      <div className="mt-3">
        <Progress value={r.quantityAllocated} max={r.quantityRequested} label="Allocated of requested" tone="blue" />
        <p className="mt-1 text-xs text-slate-700">
          Requested {r.quantityRequested} | Allocated {r.quantityAllocated} | Delivered {r.quantityDelivered} | <strong>Remaining {r.remaining}</strong>
        </p>
        {r.quantityDelivered > 0 && <div className="mt-1"><Progress value={r.quantityDelivered} max={r.quantityRequested} label="Delivered of requested" tone="green" /></div>}
      </div>
      {r.note && <p className="mt-2 text-sm text-slate-800">Note: {r.note}</p>}
      {r.urgency ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-medium text-frost-700">Score breakdown</summary>
          <div className="mt-2"><ScoreBreakdown urgency={r.urgency} /></div>
        </details>
      ) : (
        <p className="mt-2 text-xs text-slate-600">No live urgency (request is not active).</p>
      )}
    </li>
  );
}
