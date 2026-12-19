import type { Dashboard } from '@warmroute/shared';
import { TASK_STATUSES } from '@warmroute/shared';
import { Link } from 'react-router-dom';
import { get } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useAsync } from '../hooks/useAsync';
import { ScoreBreakdown } from '../components/ScoreBreakdown';
import { catLabel, Empty, ErrorState, fmtDate, Notice, PageHeader, Progress, SeverityBadge, Skeleton, Stat, StatusBadge } from '../components/ui';
import { useShelters } from '../hooks/useData';

export default function DashboardPage() {
  const { coordinator } = useAuth();
  if (!coordinator)
    return (
      <div>
        <PageHeader title="Coordinator dashboard" />
        <Empty>
          The dashboard is for coordinators. <Link className="font-semibold text-frost-700 underline" to="/signin">Sign in</Link> with the coordinator key, or browse
          public <Link className="font-semibold text-frost-700 underline" to="/inventory">inventory</Link>, <Link className="font-semibold text-frost-700 underline" to="/requests">requests</Link> and{' '}
          <Link className="font-semibold text-frost-700 underline" to="/deliveries">deliveries</Link>.
        </Empty>
      </div>
    );
  return <DashboardView />;
}

function DashboardView() {
  const d = useAsync(() => get<Dashboard>('/v1/dashboard'), []);
  const shelters = useShelters();
  return (
    <div>
      <PageHeader title="Coordinator dashboard" subtitle={d.data ? `Generated ${fmtDate(d.data.generatedAt)}` : undefined}>
        <button className="btn-secondary" onClick={d.reload}>Refresh</button>
      </PageHeader>
      {d.loading && !d.data && <Skeleton rows={4} />}
      {d.error != null && <ErrorState error={d.error} onRetry={d.reload} />}
      {d.data && (
        <div className="space-y-6">
          {d.data.truncated && <Notice tone="warn">Some figures are truncated because the dataset exceeds the dashboard scan bound.</Notice>}
          <section aria-label="Key figures" className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Donated units" value={d.data.donatedUnits} hint={`${d.data.donationLots} lots`} />
            <Stat label="Available units" value={d.data.availableUnits} />
            <Stat label="Shelters" value={d.data.shelters} />
            <Stat label="Pending requests" value={d.data.pendingRequests} />
            <Stat label="Allocated units" value={d.data.allocatedUnits} />
            <Stat label="Delivered units" value={d.data.deliveredUnits} />
            <Stat label="Active deliveries" value={d.data.activeDeliveries} />
            <Stat label="Completed deliveries" value={d.data.completedDeliveries} />
          </section>

          <div className="grid gap-4 md:grid-cols-2">
            <section className="card" aria-labelledby="h-tasks">
              <h2 id="h-tasks" className="mb-3 font-semibold">Deliveries by status</h2>
              <ul className="space-y-2">
                {TASK_STATUSES.map((s) => (
                  <li key={s} className="flex items-center justify-between text-sm">
                    <StatusBadge status={s} /> <span className="font-semibold">{d.data!.tasks[s] ?? 0}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section className="card" aria-labelledby="h-inv">
              <h2 id="h-inv" className="mb-3 font-semibold">Inventory by category</h2>
              {d.data.inventory.length === 0 ? (
                <p className="text-sm text-slate-700">No inventory registered yet.</p>
              ) : (
                <ul className="space-y-3">
                  {d.data.inventory.map((r) => (
                    <li key={r.category}>
                      <div className="mb-1 flex justify-between text-sm">
                        <span>{catLabel(r.category)}</span>
                        <span>{r.quantityAvailable} available, {r.quantityAllocated} allocated, {r.quantityTotal} donated</span>
                      </div>
                      <Progress value={r.quantityAvailable} max={r.quantityTotal} label={`${catLabel(r.category)} available`} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="card" aria-labelledby="h-top">
            <h2 id="h-top" className="mb-3 font-semibold">Most urgent requests</h2>
            {d.data.topRequests.length === 0 ? (
              <p className="text-sm text-slate-700">No active requests.</p>
            ) : (
              <ul className="divide-y divide-ice-200">
                {d.data.topRequests.map((r) => (
                  <li key={r.requestId} className="py-3">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="rounded bg-amber-500 px-2 py-0.5 font-bold text-slate-900" title="Urgency score">{r.urgency?.score ?? '-'}</span>
                      <strong>{shelters.name(r.shelterId)}</strong>
                      <span>{catLabel(r.category)}</span>
                      <SeverityBadge s={r.severity} />
                      <StatusBadge status={r.status} />
                      <span className="ml-auto text-slate-700">{r.remaining} of {r.quantityRequested} remaining</span>
                    </div>
                    {r.urgency && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs font-medium text-frost-700">Why this score?</summary>
                        <ScoreBreakdown urgency={r.urgency} />
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card" aria-labelledby="h-vol">
            <h2 id="h-vol" className="mb-1 font-semibold">Volunteer activity</h2>
            <p className="mb-3 text-sm text-slate-700">
              {d.data.volunteers.registered} registered, {d.data.volunteers.withActiveToken} with an active token, {d.data.volunteers.activeNow} with a delivery in progress.
            </p>
            {d.data.volunteerActivity.length === 0 ? (
              <p className="text-sm text-slate-700">No volunteer has claimed a delivery yet.</p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead><tr className="text-slate-600"><th className="py-1">Volunteer</th><th>Claimed</th><th>In transit</th><th>Delivered</th></tr></thead>
                <tbody>
                  {d.data.volunteerActivity.map((v) => (
                    <tr key={v.volunteerId} className="border-t border-ice-200"><td className="py-1 font-medium">{v.name}</td><td>{v.claimed}</td><td>{v.inTransit}</td><td>{v.delivered}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="card" aria-labelledby="h-act">
            <h2 id="h-act" className="mb-3 font-semibold">Recent activity</h2>
            {d.data.recentActivity.length === 0 ? (
              <p className="text-sm text-slate-700">No activity yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {d.data.recentActivity.map((a) => (
                  <li key={a.eventId} className="flex flex-wrap gap-x-3">
                    <time className="text-slate-600">{fmtDate(a.ts)}</time>
                    <span className="font-medium">{a.action}</span>
                    <span>{a.summary}</span>
                    <span className="text-slate-600">({a.actor})</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
