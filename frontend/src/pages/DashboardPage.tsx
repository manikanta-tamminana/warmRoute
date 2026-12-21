import { TASK_STATUSES, type Dashboard, type TaskStatus } from '@warmroute/shared';
import { Link } from 'react-router-dom';
import { get } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useAsync } from '../hooks/useAsync';
import { AuditList } from '../components/AuditList';
import { Hero, HeroChip } from '../components/Hero';
import { ScoreBreakdown } from '../components/ScoreBreakdown';
import { Icon, type IconName } from '../components/icons';
import { AnimatedNumber, CategoryTile, catLabel, Empty, ErrorState, fmtDate, Notice, PageHeader, percent, Progress, ScoreRing, SeverityBadge, Skeleton, Stat, StatusBadge, StockBar } from '../components/ui';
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
  OPEN: '#E9A23B',
  CLAIMED: '#7C5CC4',
  IN_TRANSIT: '#167D78',
  DELIVERED: '#477A59',
  CANCELLED: '#94A3B8',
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

function Panel({ id, title, icon, children, className = '', action }: { id: string; title: string; icon: IconName; children: React.ReactNode; className?: string; action?: React.ReactNode }) {
  return (
    <section className={`card ${className}`} aria-labelledby={id}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 id={id} className="section-title">
          <Icon name={icon} className="h-5 w-5 text-frost-500" />
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const linkCls = 'text-sm font-semibold text-frost-700 underline-offset-2 hover:underline';

interface Alert { tone: 'critical' | 'warn' | 'info'; text: string; to: string; cta: string }

/** Pending actions, derived only from the dashboard and shelter data already loaded. Nothing is invented. */
function buildAlerts(d: Dashboard, shelters: { name: string; occupants: number; capacity: number }[]): Alert[] {
  const out: Alert[] = [];
  const open = d.topRequests.filter((r) => r.remaining > 0);
  const critical = open.filter((r) => r.severity === 'CRITICAL').length;
  if (critical > 0) out.push({ tone: 'critical', text: `${critical} critical ${critical === 1 ? 'request still needs' : 'requests still need'} supplies.`, to: '/requests', cta: 'Review requests' });
  const empty = new Set(d.inventory.filter((r) => r.quantityAvailable === 0).map((r) => r.category));
  for (const cat of new Set(open.filter((r) => empty.has(r.category)).map((r) => r.category)))
    out.push({ tone: 'warn', text: `No ${catLabel(cat).toLowerCase()} available, but shelters are waiting for it.`, to: '/donations', cta: 'Register a donation' });
  if (d.tasks.OPEN > 0) out.push({ tone: 'info', text: `${d.tasks.OPEN} ${d.tasks.OPEN === 1 ? 'delivery is' : 'deliveries are'} waiting for a volunteer.`, to: '/volunteer', cta: 'Open volunteer page' });
  for (const s of shelters.filter((x) => x.capacity > 0 && x.occupants / x.capacity >= 0.9).slice(0, 3))
    out.push({ tone: 'warn', text: `${s.name} is at ${percent(s.occupants, s.capacity)}% of its capacity.`, to: '/shelters', cta: 'View shelters' });
  const noToken = d.volunteers.registered - d.volunteers.withActiveToken;
  if (noToken > 0) out.push({ tone: 'info', text: `${noToken} registered ${noToken === 1 ? 'volunteer has' : 'volunteers have'} no active token.`, to: '/admin', cta: 'Manage volunteers' });
  return out;
}

const ALERT_STYLE = {
  critical: { box: 'border-red-300 bg-red-50', icon: 'text-red-700' },
  warn: { box: 'border-amber-500/40 bg-amber-50', icon: 'text-amber-700' },
  info: { box: 'border-ice-300 bg-ice-50', icon: 'text-frost-600' },
} as const;

const STAGES: { status: Exclude<TaskStatus, 'CANCELLED'>; label: string }[] = [
  { status: 'OPEN', label: 'Open' },
  { status: 'CLAIMED', label: 'Claimed' },
  { status: 'IN_TRANSIT', label: 'In transit' },
  { status: 'DELIVERED', label: 'Delivered' },
];

function DashboardView() {
  const d = useAsync(() => get<Dashboard>('/v1/dashboard'), []);
  const shelters = useShelters();
  const data = d.data;
  const alerts = data ? buildAlerts(data, shelters.data ?? []) : [];
  const stageTotal = data ? STAGES.reduce((n, s) => n + (data.tasks[s.status] ?? 0), 0) : 0;
  return (
    <div className="space-y-5">
      <Hero
        eyebrow="Winter relief operations"
        title="Delivering Warmth. Coordinating Hope."
        text="A unified platform coordinating winter supplies, shelter requests and volunteer deliveries."
        actions={
          <button type="button" className="btn-secondary" onClick={d.reload} aria-busy={d.loading}>
            <Icon name="refresh" className={`h-4 w-4 ${d.loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
        status={
          data ? (
            <>
              {data.pendingRequests > 0 ? (
                <HeroChip tone="warn"><Icon name="clipboard" className="h-3.5 w-3.5" />{data.pendingRequests} shelter {data.pendingRequests === 1 ? 'request' : 'requests'} pending</HeroChip>
              ) : (
                <HeroChip tone="good"><Icon name="check" className="h-3.5 w-3.5" />All shelter requests are served</HeroChip>
              )}
              <HeroChip><Icon name="truck" className="h-3.5 w-3.5" />{data.activeDeliveries} active {data.activeDeliveries === 1 ? 'delivery' : 'deliveries'}</HeroChip>
              <HeroChip><Icon name="clock" className="h-3.5 w-3.5" />Updated {fmtDate(data.generatedAt)}</HeroChip>
            </>
          ) : undefined
        }
      />
      {d.loading && !data && <Skeleton rows={4} />}
      {d.error != null && <ErrorState error={d.error} onRetry={d.reload} />}
      {data && (
        <div className="space-y-5">
          {data.truncated && <Notice tone="warn">Some figures are truncated because the dataset exceeds the dashboard scan bound.</Notice>}
          <section aria-label="Key figures" className="stagger grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Stat label="Total donated supplies" value={data.donatedUnits} hint={`Donated units across ${data.donationLots} ${data.donationLots === 1 ? 'lot' : 'lots'}`} icon="gift" />
            <Stat label="Available inventory" value={data.availableUnits} icon="box" accent="green" hint={data.availableUnits === 0 ? 'Nothing available to allocate' : undefined} meter={{ value: data.availableUnits, max: data.donatedUnits, caption: 'of donated' }} />
            <Stat label="Pending shelter requests" value={data.pendingRequests} icon="clipboard" accent="amber" hint="Awaiting full allocation" />
            <Stat label="Active deliveries" value={data.activeDeliveries} icon="truck" accent="violet" hint={`${data.tasks.OPEN} open, ${data.tasks.CLAIMED} claimed, ${data.tasks.IN_TRANSIT} in transit`} />
          </section>

          <section aria-label="Operations at a glance" className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: 'Shelters', value: data.shelters, icon: 'home' as const },
              { label: 'Allocated units', value: data.allocatedUnits, icon: 'split' as const },
              { label: 'Delivered units', value: data.deliveredUnits, icon: 'check' as const },
              { label: 'Completed deliveries', value: data.completedDeliveries, icon: 'activity' as const },
            ].map((m) => (
              <div key={m.label} className="flex items-center gap-3 rounded-2xl border border-ice-200 bg-cream-50 px-4 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-terra-600 ring-1 ring-terra-500/30"><Icon name={m.icon} className="h-5 w-5" /></span>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{m.label}</p>
                  <p className="text-xl font-bold tabular-nums text-frost-900"><AnimatedNumber value={m.value} /></p>
                </div>
              </div>
            ))}
          </section>

          <div className="grid items-start gap-5 lg:grid-cols-5">
            <Panel id="h-inv" title="Inventory overview" icon="box" className="lg:col-span-3">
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
                    <span className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-frost-900" />Allocated</span>
                  </p>
                </>
              )}
            </Panel>

            <Panel id="h-alerts" title="Operational alerts" icon="alert" className="lg:col-span-2">
              {alerts.length === 0 ? (
                <div className="flex items-start gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">
                  <Icon name="check" className="mt-0.5 h-5 w-5 text-emerald-700" />
                  <p><strong className="block">Nothing needs attention.</strong>Requests are served and every delivery has an owner.</p>
                </div>
              ) : (
                <ul className="stagger space-y-2.5">
                  {alerts.map((a) => (
                    <li key={a.text} className={`flex items-start gap-3 rounded-xl border p-3 text-sm ${ALERT_STYLE[a.tone].box}`}>
                      <Icon name={a.tone === 'info' ? 'info' : 'alert'} className={`mt-0.5 h-4 w-4 ${ALERT_STYLE[a.tone].icon}`} />
                      <div className="min-w-0">
                        <p className="break-words">{a.text}</p>
                        <Link className={linkCls} to={a.to}>{a.cta}</Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <div className="grid items-start gap-5 lg:grid-cols-5">
            <Panel id="h-top" title="Most urgent requests" icon="alert" className="lg:col-span-3" action={<Link className={linkCls} to="/requests">All requests</Link>}>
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

            <Panel id="h-tasks" title="Delivery overview" icon="truck" className="lg:col-span-2" action={<Link className={linkCls} to="/deliveries">All deliveries</Link>}>
              <ol aria-label="Deliveries by stage" className="mb-5 grid grid-cols-4 gap-1.5 text-center">
                {STAGES.map((s) => (
                  <li key={s.status} className="rounded-xl bg-ice-50 px-1 py-2 ring-1 ring-inset ring-ice-200">
                    <p className="text-lg font-bold tabular-nums text-frost-900">{data.tasks[s.status] ?? 0}</p>
                    <p className="text-[0.7rem] font-semibold uppercase tracking-wide text-slate-600">{s.label}</p>
                    <span aria-hidden className="mx-auto mt-1.5 block h-1 w-6 rounded-full" style={{ background: CHART_COLORS[s.status] }} />
                  </li>
                ))}
              </ol>
              <div className="flex flex-wrap items-center gap-5">
                <Donut counts={data.tasks} />
                <ul className="min-w-[9rem] flex-1 space-y-2">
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
              {stageTotal > 0 && (
                <div className="mt-5">
                  <Progress value={data.tasks.DELIVERED ?? 0} max={stageTotal} label="Share of deliveries completed" tone="green" />
                  <p className="mt-1 text-xs text-slate-600">{percent(data.tasks.DELIVERED ?? 0, stageTotal)}% of deliveries completed</p>
                </div>
              )}
            </Panel>
          </div>

          <div className="grid items-start gap-5 xl:grid-cols-2">
            <Panel id="h-vol" title="Volunteer activity" icon="users" action={<Link className={linkCls} to="/admin">Manage</Link>}>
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

            <Panel id="h-act" title="Recent activity" icon="clock" action={<Link className={linkCls} to="/audit">Full history</Link>}>
              {data.recentActivity.length === 0 ? <p className="text-sm text-slate-700">No activity yet.</p> : <AuditList events={data.recentActivity} />}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
