import type { ReactNode } from 'react';
import type { SupplyRequest } from '@warmroute/shared';
import { ScoreBreakdown } from './ScoreBreakdown';
import { CategoryTile, catLabel, Progress, ScoreRing, SEVERITY_STYLE, SeverityBadge, StatusBadge } from './ui';

export function RequestCard({ r, shelterName, actions }: { r: SupplyRequest; shelterName?: string; actions?: ReactNode }) {
  return (
    <li className={`card card-hover border-l-4 ${SEVERITY_STYLE[r.severity].stripe}`}>
      <div className="flex flex-wrap items-center gap-2.5 text-sm">
        {r.urgency ? <ScoreRing score={r.urgency.score} severity={r.severity} title="Live urgency score" /> : <CategoryTile category={r.category} className="h-12 w-12" />}
        <div className="min-w-0">
          {shelterName && <strong className="block text-base text-frost-900">{shelterName}</strong>}
          <span className="text-slate-700">{catLabel(r.category)}</span>
        </div>
        <SeverityBadge s={r.severity} />
        <StatusBadge status={r.status} />
        {actions && <div className="ml-auto flex flex-wrap gap-2">{actions}</div>}
      </div>
      <div className="mt-4">
        <Progress value={r.quantityAllocated} max={r.quantityRequested} label="Allocated of requested" tone="blue" />
        <p className="mt-1.5 text-xs tabular-nums text-slate-600">
          Requested {r.quantityRequested} | Allocated {r.quantityAllocated} | Delivered {r.quantityDelivered} | <strong className="text-frost-900">Remaining {r.remaining}</strong>
        </p>
        {r.quantityDelivered > 0 && <div className="mt-1.5"><Progress value={r.quantityDelivered} max={r.quantityRequested} label="Delivered of requested" tone="green" /></div>}
      </div>
      {r.note && <p className="mt-3 break-words rounded-lg bg-ice-50 px-3 py-2 text-sm text-slate-800">Note: {r.note}</p>}
      {r.urgency ? (
        <details className="disclosure mt-3">
          <summary>Score breakdown</summary>
          <ScoreBreakdown urgency={r.urgency} />
        </details>
      ) : (
        <p className="mt-3 text-xs text-slate-600">No live urgency (request is not active).</p>
      )}
    </li>
  );
}
