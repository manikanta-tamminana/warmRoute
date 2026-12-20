import type { ScoreResult } from '@warmroute/shared';

export function ScoreBreakdown({ urgency }: { urgency: Pick<ScoreResult, 'breakdown'> & { scoringConfigVersion?: string } }) {
  return (
    <div className="mt-2 overflow-x-auto rounded-xl border border-ice-200 bg-ice-50 p-3">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">Urgency score breakdown</caption>
        <thead>
          <tr className="text-slate-600">
            <th scope="col" className="py-1 pr-3">Factor</th>
            <th scope="col" className="py-1 pr-3">Value</th>
            <th scope="col" className="py-1 pr-3">Weight</th>
            <th scope="col" className="py-1">Contribution</th>
          </tr>
        </thead>
        <tbody>
          {urgency.breakdown.map((b) => (
            <tr key={b.component} className="border-t border-ice-200">
              <th scope="row" className="py-1.5 pr-3 font-medium">{b.component}</th>
              <td className="py-1.5 pr-3">
                <span className="flex items-center gap-2">
                  <span className="w-7 tabular-nums">{b.value}</span>
                  {/* value is on a 0-100 scale */}
                  <span aria-hidden className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-ice-200 sm:block">
                    <span className="block h-full origin-left animate-grow rounded-full bg-frost-500" style={{ width: `${Math.min(100, Math.max(0, b.value))}%` }} />
                  </span>
                </span>
              </td>
              <td className="py-1.5 pr-3 tabular-nums">{b.weight}</td>
              <td className="py-1.5 font-semibold tabular-nums">{b.contribution}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {urgency.scoringConfigVersion && <p className="mt-1 text-xs text-slate-600">Scoring config {urgency.scoringConfigVersion}</p>}
    </div>
  );
}
