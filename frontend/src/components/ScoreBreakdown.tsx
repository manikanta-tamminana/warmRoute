import type { ScoreResult } from '@warmroute/shared';

export function ScoreBreakdown({ urgency }: { urgency: Pick<ScoreResult, 'breakdown'> & { scoringConfigVersion?: string } }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">Urgency score breakdown</caption>
        <thead>
          <tr className="text-slate-700">
            <th scope="col" className="py-1 pr-3">Factor</th>
            <th scope="col" className="py-1 pr-3">Value</th>
            <th scope="col" className="py-1 pr-3">Weight</th>
            <th scope="col" className="py-1">Contribution</th>
          </tr>
        </thead>
        <tbody>
          {urgency.breakdown.map((b) => (
            <tr key={b.component} className="border-t border-ice-200">
              <th scope="row" className="py-1 pr-3 font-medium">{b.component}</th>
              <td className="py-1 pr-3">{b.value}</td>
              <td className="py-1 pr-3">{b.weight}</td>
              <td className="py-1 font-semibold">{b.contribution}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {urgency.scoringConfigVersion && <p className="mt-1 text-xs text-slate-600">Scoring config {urgency.scoringConfigVersion}</p>}
    </div>
  );
}
