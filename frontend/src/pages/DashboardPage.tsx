import type { Dashboard } from '@warmroute/shared';
import { TASK_STATUSES, type TaskStatus } from '@warmroute/shared';
import { Link } from 'react-router-dom';
import { get } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useAsync } from '../hooks/useAsync';
import { ScoreBreakdown } from '../components/ScoreBreakdown';
import { Icon, type IconName } from '../components/icons';
import { AnimatedNumber, CategoryTile, catLabel, Empty, ErrorState, fmtDate, Notice, PageHeader, RefreshButton, ScoreRing, SeverityBadge, Skeleton, Stat, StatusBadge, StockBar } from '../components/ui';
import { useShelters } from '../hooks/useData';

export default function DashboardPage() {
  const { coordinator } = useAuth();
  if (!coordinator)
    return (
      <div>
        <PageHeader title="Coordinator dashboard" />
        <Empty icon="lock">
          The dashboard is for coordinators. <Link className="font-semibold text-frost-700 underline" to="/signin">Sign in</Link> with the coordinator key, or browse
          public <Link className="font-semibold text-frost-700 underline" to="/inventory">inventory</Link>, <Link className="font-semibold text-frost-700 underline" to="/requests">requests</Link> and{' '}
          <Link className="font-semibold text-frost-700 underline" to="/deliveries">deliveries</Link>.
        </Empty>
      </div>
    );
  return <DashboardView />;
}

const CHART_COLORS: Record<TaskStatus, string> = {
  OPEN: '#e08a00',
  CLAIMED: '#7c5cc4',
  IN_TRANSIT: '#2b6a9e',
  DELIVERED: '#059669',
  CANCELLED: '#94a3b8',
};

function Donut({ counts }: { counts: Dashboard['tasks'] }) {
  const total = TASK_STATUSES.reduce((n, s) => n + (counts[s] ?? 0), 0);
  const r = 42;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="relative mx-auto h-36 w-36 shrink-0 animate-pop">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="12" className="stroke-ice-100" />
        {total > 0 &&
          TASK_STATUSES.map((s) => {
            const len = ((counts[s] ?? 0) / total) * c;
            const start = offset;
            offset += len;
            return len > 0 ? (
              <circle key={s} cx="50" cy="50" r={r} fill="none" strokeWidth="12" stroke={CHART_COLORS[s]} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-start} className="transition-all duration-700" />
            ) : null;
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold text-frost-900"><AnimatedNumber value={total} /></span>
        <span className="text-xs text-slate-600">deliveries</span>
      </div>
    </div>
  );
}

function Panel({ id, title, icon, children, className = '' }: { id: string; title: string; icon: IconName; children: React.ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`} aria-labelledby={id}>
      <h2 id={id} className="section-title mb-4">
        <Icon name={icon} className="h-5 w-5 text-frost-500" />
        {title}
      </h2>
      {children}
    </section>
  );
}

function DashboardView() {
  const d = useAsync(() => get<Dashboard>('/v1/dashboard'), []);
  const shelters = useShelters();
  const data = d.data;
  return (
    <div>
      <PageHeader title="Coordinator dashboard" subtitle={data ? `Generated ${fmtDate(data.generatedAt)}` : undefined}>
        <RefreshButton onClick={d.reload} loading={d.loading} />
      </PageHeader>
      {d.loading && !data && <Skeleton rows={4} />}
      {d.error != null && <ErrorState error={d.error} onRetry={d.reload} />}
      {data && (
        <div className="space-y-5">
          {data.truncated && <Notice tone="warn">Some figures are truncated because the dataset exceeds the dashboard scan bound.</Notice>}
          <section aria-label="Key figures" className="stagger grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Stat label="Donated units" value={data.donatedUnits} hint={`${data.donationLots} lots`} icon="box" />
            <Stat label="Available units" value={data.availableUnits} icon="inbox" accent="green" meter={{ value: data.availableUnits, max: data.donatedUnits, caption: 'of donated' }} />
            <Stat label="Shelters" value={data.shelters} icon="home" />
            <Stat label="Pending requests" value={data.pendingRequests} icon="clipboard" accent="amber" />
            <Stat label="Allocated units" value={data.allocatedUnits} icon="split" accent="violet" meter={{ value: data.allocatedUnits, max: data.donatedUnits, caption: 'of donated' }} />
            <Stat label="Delivered units" value={data.deliveredUnits} icon="check" accent="green" meter={{ value: data.deliveredUnits, max: data.allocatedUnits, caption: 'of allocated' }} />
            <Stat label="Active deliveries" value={data.activeDeliveries} icon="truck" />
            <Stat label="Completed deliveries" value={data.completedDeliveries} icon="check" accent="green" />
          </section>

          <div className="grid gap-5 lg:grid-cols-5">
            <Panel id="h-tasks" title="Deliveries by status" icon="truck" className="lg:col-span-2">
              <div className="flex flex-wrap items-center gap-5">
                <Donut counts={data.tasks} />
                <ul className="min-w-[10rem] flex-1 space-y-2">
                  {TASK_STATUSES.map((s) => (
                    <li key={s} className="flex items-center justify-between gap-2 text-sm">
                      <span className="flex items-center gap-2">
                        <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: CHART_COLORS[s] }} />
                        <StatusBadge status={s} />
                      </span>
                      <span className="font-semibold tabular-nums">{data.tasks[s] ?? 0}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </Panel>
            <Panel id="h-inv" title="Inventory by category" icon="box" className="lg:col-span-3">
              {data.inventory.length === 0 ? (
                <p className="text-sm text-slate-700">No inventory registered yet.</p>
              ) : (
                <>
                  <ul className="space-y-3.5">
                    {data.inventory.map((r) => (
                      <li key={r.category} className="flex items-center gap-3">
                        <CategoryTile category={r.category} className="h-9 w-9" />
                        <div className="min-w-0 flex-1">
                          <div className="mb-1 flex flex-wrap justify-between gap-x-3 text-sm">
                            <span className="font-medium">{catLabel(r.category)}</span>
                            <span className="text-xs tabular-nums text-slate-600">{r.quantityAvailable} available, {r.quantityAllocated} allocated, {r.quantityTotal} donated</span>
                          </div>
                          <StockBar available={r.quantityAvailable} allocated={r.quantityAllocated} total={r.quantityTotal} />
                        </div>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-4 flex gap-4 text-xs text-slate-600">
                    <span className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-emerald-600" />Available</span>
                    <span className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-frost-500" />Allocated</span>
                  </p>
                </>
              )}
            </Panel>
          </div>

          <Panel id="h-top" title="Most urgent requests" icon="alert">
            {data.topRequests.length === 0 ? (
              <p className="text-sm text-slate-700">No active requests.</p>
            ) : (
              <ul className="stagger divide-y divide-ice-200">
                {data.topRequests.map((r) => (
                  <li key={r.requestId} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center gap-2.5 text-sm">
                      {r.urgency ? <ScoreRing score={r.urgency.score} severity={r.severity} title="Urgency score" /> : <span title="Urgency score">-</span>}
                      <div>
                        <strong className="block">{shelters.name(r.shelterId)}</strong>
                        <span className="text-slate-600">{catLabel(r.category)}</span>
                      </div>
                      <SeverityBadge s={r.severity} />
                      <StatusBadge status={r.status} />
                      <span className="ml-auto tabular-nums text-slate-700">{r.remaining} of {r.quantityRequested} remaining</span>
                    </div>
                    {r.urgency && (
                      <details className="disclosure mt-1">
                        <summary>Why this score?</summary>
                        <ScoreBreakdown urgency={r.urgency} />
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <div className="grid items-start gap-5 xl:grid-cols-2">
            <Panel id="h-vol" title="Volunteer activity" icon="users">
              <p className="mb-3 text-sm text-slate-700">
                {data.volunteers.registered} registered, {data.volunteers.withActiveToken} with an active token, {data.volunteers.activeNow} with a delivery in progress.
              </p>
              {data.volunteerActivity.length === 0 ? (
                <p className="text-sm text-slate-700">No volunteer has claimed a delivery yet.</p>
              ) : (
                <div className="max-h-96 overflow-auto">
                  <table className="w-full text-left text-sm">
                    <thead><tr className="text-xs text-slate-600"><th scope="col" className="py-1.5 pr-2">Volunteer</th><th scope="col" className="pr-2">Claimed</th><th scope="col" className="pr-2">In transit</th><th scope="col">Delivered</th></tr></thead>
                    <tbody>
                      {data.volunteerActivity.map((v) => (
                        <tr key={v.volunteerId} className="border-t border-ice-200 transition-colors hover:bg-ice-50">
                          <td className="py-2 pr-2 font-medium">{v.name}</td>
                          <td className="pr-2 tabular-nums">{v.claimed}</td>
                          <td className="pr-2 tabular-nums">{v.inTransit}</td>
                          <td className="tabular-nums">{v.delivered}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <Panel id="h-act" title="Recent activity" icon="clock">
              {data.recentActivity.length === 0 ? (
                <p className="text-sm text-slate-700">No activity yet.</p>
              ) : (
                <ul className="max-h-96 overflow-auto text-sm">
                  {data.recentActivity.map((a) => (
                    <li key={a.eventId} className="relative border-l-2 border-ice-200 pb-3 pl-4 last:pb-0">
                      <span aria-hidden className="absolute -left-[5px] top-1.5 h-2 w-2 rounded-full bg-frost-500" />
                      <p className="break-words"><span className="font-semibold text-frost-900">{a.action}</span> <span>{a.summary}</span></p>
                      <p className="text-xs text-slate-600"><time>{fmtDate(a.ts)}</time> <span>({a.actor})</span></p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
