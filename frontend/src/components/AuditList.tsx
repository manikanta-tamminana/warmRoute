import type { AuditEvent } from '@warmroute/shared';
import { fmtDate } from './ui';

/** Friendly name and colour per audit entity type. Unknown types fall back to the raw type, never a guess. */
const KIND: Record<string, { label: string; chip: string; dot: string }> = {
  DONATION: { label: 'Donation', chip: 'bg-emerald-100 text-emerald-900 ring-emerald-300', dot: 'bg-emerald-600' },
  DONOR: { label: 'Donor', chip: 'bg-emerald-100 text-emerald-900 ring-emerald-300', dot: 'bg-emerald-600' },
  LOT: { label: 'Inventory', chip: 'bg-ice-100 text-frost-900 ring-ice-300', dot: 'bg-frost-600' },
  ALLOCATION: { label: 'Allocation', chip: 'bg-terra-100 text-terra-700 ring-terra-500/40', dot: 'bg-terra-500' },
  RUN: { label: 'Allocation run', chip: 'bg-terra-100 text-terra-700 ring-terra-500/40', dot: 'bg-terra-500' },
  REQUEST: { label: 'Request', chip: 'bg-amber-100 text-amber-700 ring-amber-500/40', dot: 'bg-amber-500' },
  TASK: { label: 'Delivery', chip: 'bg-violet-100 text-violet-900 ring-violet-300', dot: 'bg-violet-500' },
  SHELTER: { label: 'Shelter', chip: 'bg-sky-100 text-sky-900 ring-sky-300', dot: 'bg-sky-500' },
  VOLUNTEER: { label: 'Volunteer', chip: 'bg-slate-100 text-slate-700 ring-slate-300', dot: 'bg-slate-500' },
};
export const AUDIT_TYPES = Object.keys(KIND);
export const auditLabel = (t: string) => KIND[t]?.label ?? t;

export function AuditList({ events, className = 'max-h-96' }: { events: AuditEvent[]; className?: string }) {
  return (
    <ul className={`${className} overflow-auto text-sm`}>
      {events.map((a) => {
        const k = KIND[a.entityType];
        return (
          <li key={a.eventId} className="relative border-l-2 border-ice-200 pb-4 pl-4 last:pb-0">
            <span aria-hidden className={`absolute -left-[5px] top-1.5 h-2 w-2 rounded-full ${k?.dot ?? 'bg-slate-400'}`} />
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 break-words">
              <span className={`badge ${k?.chip ?? 'bg-slate-100 text-slate-700 ring-slate-300'}`}>{auditLabel(a.entityType)}</span>
              <span className="font-semibold text-frost-900">{a.action}</span>
              <span>{a.summary}</span>
            </p>
            <p className="mt-0.5 break-all text-xs text-slate-600">
              <time dateTime={a.ts}>{fmtDate(a.ts)}</time> <span>({a.actor})</span>
              <span className="ml-2" title={`${a.entityType} ${a.entityId}`}>ref …{a.entityId.slice(-6)}</span>
            </p>
          </li>
        );
      })}
    </ul>
  );
}
