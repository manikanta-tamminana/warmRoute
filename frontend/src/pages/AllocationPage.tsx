import { useState } from 'react';
import type { AllocationRunRecord, AllocationRunResult, InventorySummaryRow, Page, RunRequestSummary, SupplyRequest } from '@warmroute/shared';
import { errorText, get, post } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { ScoreBreakdown } from '../components/ScoreBreakdown';
import { useToast } from '../components/Toast';
import { Icon } from '../components/icons';
import { AnimatedNumber, Busy, CategoryTile, catLabel, Empty, ErrorState, fmtDate, Modal, Notice, PageHeader, Progress, RefreshButton, ScoreRing, SeverityBadge, SignInPrompt, Skeleton, StockBar } from '../components/ui';
import { loadRequests, useShelters } from '../hooks/useData';
import { useAsync } from '../hooks/useAsync';

const REASONS: Record<string, string> = {
  INSUFFICIENT_INVENTORY: 'Not enough available inventory in this category',
  REQUEST_NOT_ALLOCATABLE: 'Request is no longer allocatable',
  INVALID_SCORING_INPUT: 'Scoring input invalid',
  RUN_CAP_REACHED: 'Per-run allocation cap reached; run again to continue',
  CONFLICT: 'Concurrent update; try again',
};
const OUTCOME_STYLE: Record<RunRequestSummary['outcome'], { badge: string; stripe: string; bar: 'green' | 'blue' | 'amber' }> = {
  FULLY_ALLOCATED: { badge: 'bg-emerald-100 text-emerald-900 ring-emerald-300', stripe: 'border-l-emerald-600', bar: 'green' },
  PARTIALLY_ALLOCATED: { badge: 'bg-sky-100 text-sky-900 ring-sky-300', stripe: 'border-l-sky-500', bar: 'blue' },
  SKIPPED: { badge: 'bg-amber-100 text-amber-700 ring-amber-500/40', stripe: 'border-l-amber-500', bar: 'amber' },
};
const INSUFFICIENT = { badge: 'bg-red-100 text-red-900 ring-red-300', stripe: 'border-l-red-600' };

/** What a run would work with: pending requests by live urgency, and stock per category against pending demand. */
function RunContext({ shelterName }: { shelterName: (id: string) => string }) {
  const reqs = useAsync(() => loadRequests(), []);
  const inv = useAsync(() => get<{ rows: InventorySummaryRow[]; truncated: boolean }>('/v1/inventory/summary'), []);
  const pending = (reqs.data ?? []).filter((r): r is SupplyRequest => (r.status === 'OPEN' || r.status === 'PARTIALLY_ALLOCATED') && r.remaining > 0).sort((a, b) => (b.urgency?.score ?? -1) - (a.urgency?.score ?? -1));
  const demand = new Map<string, number>();
  for (const r of pending) demand.set(r.category, (demand.get(r.category) ?? 0) + r.remaining);
  return (
    <section aria-label="Before you run" className="grid gap-4 lg:grid-cols-2">
      <div className="card">
        <h2 className="section-title mb-3"><Icon name="clipboard" className="h-5 w-5 text-frost-500" />Pending requests</h2>
        {reqs.loading && !reqs.data && <Skeleton rows={1} />}
        {reqs.error != null && <ErrorState error={reqs.error} onRetry={reqs.reload} />}
        {reqs.data && pending.length === 0 && <p className="text-sm text-slate-700">No pending requests. Nothing to allocate.</p>}
        <ul className="stagger divide-y divide-ice-200">
          {pending.slice(0, 6).map((r) => (
            <li key={r.requestId} className="flex flex-wrap items-center gap-2.5 py-2.5 text-sm first:pt-0 last:pb-0">
              {r.urgency ? <ScoreRing score={r.urgency.score} severity={r.severity} title="Urgency score" /> : <CategoryTile category={r.category} className="h-12 w-12" />}
              <div className="min-w-0 flex-1">
                <strong className="block break-words">{shelterName(r.shelterId)}</strong>
                <span className="text-slate-600">{catLabel(r.category)}</span>
              </div>
              <SeverityBadge s={r.severity} />
              <span className="tabular-nums text-slate-700">needs {r.remaining}</span>
            </li>
          ))}
        </ul>
        {pending.length > 6 && <p className="mt-2 text-xs text-slate-600">and {pending.length - 6} more, ordered by urgency.</p>}
      </div>
      <div className="card">
        <h2 className="section-title mb-3"><Icon name="box" className="h-5 w-5 text-frost-500" />Available inventory</h2>
        {inv.loading && !inv.data && <Skeleton rows={1} />}
        {inv.error != null && <ErrorState error={inv.error} onRetry={inv.reload} />}
        <ul className="space-y-3">
          {inv.data?.rows.map((r) => {
            const need = demand.get(r.category) ?? 0;
            return (
              <li key={r.category} className="flex items-center gap-3">
                <CategoryTile category={r.category} className="h-9 w-9" />
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 text-sm">
                    <span className="font-medium">{catLabel(r.category)}</span>
                    <span className="text-xs tabular-nums text-slate-600">{r.quantityAvailable} available{need > 0 ? `, ${need} requested` : ''}</span>
                  </div>
                  <StockBar available={r.quantityAvailable} allocated={r.quantityAllocated} total={r.quantityTotal} />
                  {need > r.quantityAvailable && <p className="mt-1 text-xs font-medium text-amber-700">Short by {need - r.quantityAvailable}: some requests can only be partly served.</p>}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function Outcomes({ requests }: { requests: RunRequestSummary[] }) {
  const short = (q: RunRequestSummary) => q.reason === 'INSUFFICIENT_INVENTORY';
  const tiles = [
    { label: 'Fully allocated', n: requests.filter((q) => q.outcome === 'FULLY_ALLOCATED').length, tone: 'border-emerald-300 bg-emerald-50 text-emerald-900' },
    { label: 'Partially allocated', n: requests.filter((q) => q.outcome === 'PARTIALLY_ALLOCATED').length, tone: 'border-sky-300 bg-sky-50 text-sky-900' },
    { label: 'Insufficient inventory', n: requests.filter(short).length, tone: 'border-red-300 bg-red-50 text-red-900' },
    { label: 'Skipped (other)', n: requests.filter((q) => q.outcome === 'SKIPPED' && !short(q)).length, tone: 'border-amber-500/50 bg-amber-50 text-amber-700' },
  ];
  return (
    <dl className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <div key={t.label} className={`rounded-2xl border p-4 ${t.tone}`}>
          <dt className="text-xs font-semibold">{t.label}</dt>
          <dd className="text-3xl font-bold"><AnimatedNumber value={t.n} /></dd>
        </div>
      ))}
    </dl>
  );
}

export default function AllocationPage() {
  const { coordinator } = useAuth();
  const toast = useToast();
  const shelters = useShelters();
  const [result, setResult] = useState<AllocationRunResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<unknown>();
  const [ran, setRan] = useState(0); // remounts the context panel so stock shown is the stock left after a real run
  const runs = useAsync(() => (coordinator ? get<Page<AllocationRunRecord>>('/v1/allocations/runs', { limit: 20 }) : Promise.resolve(undefined)), [coordinator]);

  async function run(dryRun: boolean) {
    setBusy(true);
    setConfirming(false);
    setError(undefined);
    try {
      const r = await post<AllocationRunResult>('/v1/allocations/run', { dryRun });
      setResult(r);
      toast('success', dryRun ? 'Preview complete (nothing was changed)' : `Allocation run complete: ${r.totals.unitsAllocated} units allocated`);
      if (!dryRun) {
        runs.reload();
        setRan((n) => n + 1);
      }
    } catch (e) {
      setError(e);
      toast('error', errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!coordinator)
    return (
      <div>
        <PageHeader title="Allocation" />
        <SignInPrompt what="Running allocation is coordinator-only." />
      </div>
    );

  return (
    <div className="space-y-6">
      <PageHeader title="Allocation" subtitle="Highest urgency first; greedy partial fulfilment from available inventory." />
      <div className="card flex flex-wrap items-center gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-ice-100 text-frost-600">
            <Icon name="split" className="h-6 w-6" />
          </span>
          <p className="text-sm text-slate-700">Preview shows what a run would do without saving anything. Running reserves inventory and creates delivery tasks.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-secondary" disabled={busy} onClick={() => run(true)}>Preview (dry run)</button>
          <button className="btn-warm" disabled={busy} onClick={() => setConfirming(true)}>Run allocation</button>
          {busy && <span role="status" className="flex items-center gap-2 text-sm"><Busy />Working...</span>}
        </div>
      </div>
      <RunContext key={ran} shelterName={shelters.name} />
      {confirming && (
        <Modal role="alertdialog" label="Confirm allocation run" onClose={() => setConfirming(false)}>
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
              <Icon name="alert" className="h-5 w-5" />
            </span>
            <div>
              <p className="font-semibold text-frost-900">Run allocation?</p>
              <p className="mt-1 text-sm text-slate-700">This reserves inventory and creates delivery tasks. Continue?</p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button className="btn-secondary" onClick={() => setConfirming(false)}>Cancel</button>
            <button className="btn-danger" disabled={busy} onClick={() => run(false)}>Yes, run allocation</button>
          </div>
        </Modal>
      )}
      {error != null && <ErrorState error={error} />}

      {result && (
        <section key={result.runId ?? result.ranAt} aria-labelledby="h-res" className="animate-rise space-y-4">
          <div>
            <h2 id="h-res" className="section-title flex-wrap break-all">
              {result.dryRun ? 'Preview result (dry run, nothing saved)' : `Run result ${result.runId ?? ''}`}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {fmtDate(result.ranAt)} | {result.totals.requestsConsidered} requests considered | {result.totals.allocations} allocations | {result.totals.unitsAllocated} units
            </p>
          </div>
          {result.truncated && <Notice tone="warn">The per-run cap was reached, so some requests were not processed. Run allocation again to continue.</Notice>}
          {result.requests.length === 0 ? <Empty>No active requests to allocate.</Empty> : <Outcomes requests={result.requests} />}
          <ul className="stagger space-y-3">
            {result.requests.map((q) => {
              const short = q.reason === 'INSUFFICIENT_INVENTORY';
              const style = short ? { ...OUTCOME_STYLE[q.outcome], ...INSUFFICIENT } : OUTCOME_STYLE[q.outcome];
              const outstanding = q.allocatedThisRun + q.remainingAfterRun;
              return (
                <li key={q.requestId} className={`card border-l-4 ${style.stripe}`}>
                  <div className="flex flex-wrap items-center gap-2.5 text-sm">
                    {q.score !== null ? <ScoreRing score={q.score} title="Urgency score" /> : <CategoryTile category={q.category} className="h-12 w-12" />}
                    <div>
                      <strong className="block text-base text-frost-900">{shelters.name(q.shelterId)}</strong>
                      <span className="text-slate-700">{catLabel(q.category)}</span>
                    </div>
                    <span className={`badge ${style.badge}`}>{q.outcome.replace(/_/g, ' ')}</span>
                    <span className="ml-auto font-medium tabular-nums">Allocated {q.allocatedThisRun}, remaining {q.remainingAfterRun}</span>
                  </div>
                  <div className="mt-3">
                    <Progress value={q.allocatedThisRun} max={outstanding} label="Share of outstanding quantity covered by this run" tone={OUTCOME_STYLE[q.outcome].bar} />
                  </div>
                  {q.reason && (
                    <p className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-sm font-medium ${short ? 'bg-red-50 text-red-900' : 'bg-amber-50 text-amber-700'}`}>
                      <Icon name="alert" className="mt-0.5 h-4 w-4" />
                      <span className="min-w-0 break-words">Skipped: {REASONS[q.reason] ?? q.reason} ({q.reason})</span>
                    </p>
                  )}
                  {q.scoreBreakdown.length > 0 && (
                    <details className="disclosure mt-3">
                      <summary>Score breakdown</summary>
                      <ScoreBreakdown urgency={{ breakdown: q.scoreBreakdown }} />
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
          {result.skipped.length > 0 && (
            <details className="disclosure text-sm">
              <summary>Skipped details ({result.skipped.length})</summary>
              <ul className="mt-1 list-inside list-disc break-words">
                {result.skipped.map((s) => <li key={s.requestId}>{s.requestId}: {REASONS[s.reason] ?? s.reason}{s.detail ? ` - ${s.detail}` : ''}</li>)}
              </ul>
            </details>
          )}
        </section>
      )}

      <section aria-labelledby="h-runs">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id="h-runs" className="section-title"><Icon name="clock" className="h-5 w-5 text-frost-500" />Run history</h2>
          <RefreshButton onClick={runs.reload} loading={runs.loading} />
        </div>
        {runs.loading && !runs.data && <Skeleton rows={2} />}
        {runs.error != null && <ErrorState error={runs.error} onRetry={runs.reload} />}
        {runs.data && runs.data.items.length === 0 && <Empty icon="clock">No allocation runs yet.</Empty>}
        <ul className="stagger space-y-2">
          {runs.data?.items.map((r) => (
            <li key={r.runId} className="card text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <time className="mr-auto font-semibold text-frost-900">{fmtDate(r.ranAt)}</time>
                <span className="badge bg-ice-100 text-frost-900 ring-ice-300">{r.totals.allocations} allocations</span>
                <span className="badge bg-emerald-100 text-emerald-900 ring-emerald-300">{r.totals.unitsAllocated} units</span>
                <span className="badge bg-slate-100 text-slate-700 ring-slate-300">{r.skipped.length} skipped</span>
                {r.truncated && <span className="badge bg-amber-100 text-amber-700 ring-amber-500/40">truncated</span>}
              </div>
              {r.allocations.length > 0 && (
                <details className="disclosure mt-2">
                  <summary>Allocations</summary>
                  <ul className="mt-2 divide-y divide-ice-200 rounded-xl bg-ice-50 px-3">
                    {r.allocations.map((a) => (
                      <li key={a.allocationId} className="py-1.5">{shelters.name(a.shelterId)}: {a.quantity} x {catLabel(a.category)} (score {a.score})</li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
