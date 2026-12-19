import { useState } from 'react';
import type { AllocationRunRecord, AllocationRunResult, Page, RunRequestSummary } from '@warmroute/shared';
import { errorText, get, post } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { ScoreBreakdown } from '../components/ScoreBreakdown';
import { useToast } from '../components/Toast';
import { catLabel, Empty, ErrorState, fmtDate, Notice, PageHeader, SignInPrompt, Skeleton } from '../components/ui';
import { useShelters } from '../hooks/useData';
import { useAsync } from '../hooks/useAsync';

const REASONS: Record<string, string> = {
  INSUFFICIENT_INVENTORY: 'Not enough available inventory in this category',
  REQUEST_NOT_ALLOCATABLE: 'Request is no longer allocatable',
  INVALID_SCORING_INPUT: 'Scoring input invalid',
  RUN_CAP_REACHED: 'Per-run allocation cap reached; run again to continue',
  CONFLICT: 'Concurrent update; try again',
};
const OUTCOME_STYLE: Record<RunRequestSummary['outcome'], string> = {
  FULLY_ALLOCATED: 'bg-emerald-100 text-emerald-900',
  PARTIALLY_ALLOCATED: 'bg-ice-200 text-frost-900',
  SKIPPED: 'bg-amber-100 text-amber-700',
};

export default function AllocationPage() {
  const { coordinator } = useAuth();
  const toast = useToast();
  const shelters = useShelters();
  const [result, setResult] = useState<AllocationRunResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<unknown>();
  const runs = useAsync(() => (coordinator ? get<Page<AllocationRunRecord>>('/v1/allocations/runs', { limit: 20 }) : Promise.resolve(undefined)), [coordinator]);

  async function run(dryRun: boolean) {
    setBusy(true);
    setConfirming(false);
    setError(undefined);
    try {
      const r = await post<AllocationRunResult>('/v1/allocations/run', { dryRun });
      setResult(r);
      toast('success', dryRun ? 'Preview complete (nothing was changed)' : `Allocation run complete: ${r.totals.unitsAllocated} units allocated`);
      if (!dryRun) runs.reload();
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
      <div className="card flex flex-wrap items-center gap-3">
        <button className="btn-secondary" disabled={busy} onClick={() => run(true)}>Preview (dry run)</button>
        {!confirming ? (
          <button className="btn-warm" disabled={busy} onClick={() => setConfirming(true)}>Run allocation</button>
        ) : (
          <div role="alertdialog" aria-label="Confirm allocation run" className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500 bg-amber-50 p-2 text-sm">
            <span>This reserves inventory and creates delivery tasks. Continue?</span>
            <button className="btn-danger" disabled={busy} onClick={() => run(false)}>Yes, run allocation</button>
            <button className="btn-secondary" onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        )}
        {busy && <span role="status" className="text-sm">Working...</span>}
      </div>
      {error != null && <ErrorState error={error} />}

      {result && (
        <section aria-labelledby="h-res" className="space-y-3">
          <h2 id="h-res" className="text-lg font-semibold">
            {result.dryRun ? 'Preview result (dry run, nothing saved)' : `Run result ${result.runId ?? ''}`}
          </h2>
          <p className="text-sm text-slate-700">
            {fmtDate(result.ranAt)} | {result.totals.requestsConsidered} requests considered | {result.totals.allocations} allocations | {result.totals.unitsAllocated} units
          </p>
          {result.truncated && <Notice tone="warn">The per-run cap was reached, so some requests were not processed. Run allocation again to continue.</Notice>}
          {result.requests.length === 0 && <Empty>No active requests to allocate.</Empty>}
          <ul className="space-y-3">
            {result.requests.map((q) => (
              <li key={q.requestId} className="card">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {q.score !== null && <span className="rounded bg-amber-500 px-2 py-0.5 font-bold text-slate-900">{q.score}</span>}
                  <strong>{shelters.name(q.shelterId)}</strong>
                  <span>{catLabel(q.category)}</span>
                  <span className={`rounded px-2 py-0.5 text-xs font-semibold ${OUTCOME_STYLE[q.outcome]}`}>{q.outcome.replace(/_/g, ' ')}</span>
                  <span className="ml-auto">Allocated {q.allocatedThisRun}, remaining {q.remainingAfterRun}</span>
                </div>
                {q.reason && <p className="mt-2 text-sm font-medium text-amber-700">Skipped: {REASONS[q.reason] ?? q.reason} ({q.reason})</p>}
                {q.scoreBreakdown.length > 0 && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-sm font-medium text-frost-700">Score breakdown</summary>
                    <ScoreBreakdown urgency={{ breakdown: q.scoreBreakdown }} />
                  </details>
                )}
              </li>
            ))}
          </ul>
          {result.skipped.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium">Skipped details ({result.skipped.length})</summary>
              <ul className="mt-1 list-inside list-disc">
                {result.skipped.map((s) => <li key={s.requestId}>{s.requestId}: {REASONS[s.reason] ?? s.reason}{s.detail ? ` - ${s.detail}` : ''}</li>)}
              </ul>
            </details>
          )}
        </section>
      )}

      <section aria-labelledby="h-runs">
        <div className="mb-2 flex items-center justify-between">
          <h2 id="h-runs" className="text-lg font-semibold">Run history</h2>
          <button className="btn-secondary" onClick={runs.reload}>Refresh</button>
        </div>
        {runs.loading && !runs.data && <Skeleton rows={2} />}
        {runs.error != null && <ErrorState error={runs.error} onRetry={runs.reload} />}
        {runs.data && runs.data.items.length === 0 && <Empty>No allocation runs yet.</Empty>}
        <ul className="space-y-2">
          {runs.data?.items.map((r) => (
            <li key={r.runId} className="card text-sm">
              <div className="flex flex-wrap gap-x-4">
                <time className="font-medium">{fmtDate(r.ranAt)}</time>
                <span>{r.totals.allocations} allocations</span>
                <span>{r.totals.unitsAllocated} units</span>
                <span>{r.skipped.length} skipped</span>
                {r.truncated && <span className="font-semibold text-amber-700">truncated</span>}
              </div>
              {r.allocations.length > 0 && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-frost-700">Allocations</summary>
                  <ul className="mt-1 space-y-1">
                    {r.allocations.map((a) => (
                      <li key={a.allocationId}>{shelters.name(a.shelterId)}: {a.quantity} x {catLabel(a.category)} (score {a.score})</li>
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
