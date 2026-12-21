import type { AuditEvent, Donor, InventoryLot, InventorySummaryRow, Page } from '@warmroute/shared';
import { get, getAll } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { AuditList } from '../components/AuditList';
import { DonationForm } from '../components/DonationForm';
import { Icon } from '../components/icons';
import { CategoryTile, catLabel, Empty, ErrorState, fmtDate, nf, PageHeader, RefreshButton, SignInPrompt, Skeleton, Stat } from '../components/ui';
import { useAsync } from '../hooks/useAsync';

export default function DonationsPage() {
  const { coordinator } = useAuth();
  const summary = useAsync(() => get<{ rows: InventorySummaryRow[]; truncated: boolean }>('/v1/inventory/summary'), []);
  const lots = useAsync(() => getAll<InventoryLot>('/v1/inventory'), []);
  // Donor names and the donation audit feed are coordinator-only; the lot list itself is public.
  const donors = useAsync(() => (coordinator ? getAll<Donor>('/v1/donors') : Promise.resolve([] as Donor[])), [coordinator]);
  const feed = useAsync(() => (coordinator ? get<Page<AuditEvent>>('/v1/audit', { entityType: 'DONATION', limit: 20 }) : Promise.resolve(undefined)), [coordinator]);
  const reload = () => { summary.reload(); lots.reload(); donors.reload(); feed.reload(); };

  const rows = summary.data?.rows ?? [];
  const totalUnits = rows.reduce((n, r) => n + r.quantityTotal, 0);
  const donorName = new Map((donors.data ?? []).map((d) => [d.donorId, d.name]));
  const recent = [...(lots.data ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 15);

  return (
    <div className="space-y-6">
      <PageHeader title="Donations" subtitle="Register incoming supplies. Every donation becomes inventory that can be allocated to shelters.">
        <RefreshButton onClick={reload} loading={summary.loading || lots.loading} />
      </PageHeader>

      <section aria-label="Donation summary" className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Units received" value={totalUnits} icon="gift" hint="All donations to date" />
        <Stat label="Lots received" value={rows.reduce((n, r) => n + r.lots, 0)} icon="box" accent="green" hint="One lot per donated item line" />
        <Stat label="Categories in stock" value={rows.filter((r) => r.quantityAvailable > 0).length} icon="split" accent="amber" hint={`of ${rows.length} categories`} />
        <Stat label="Donors" value={donors.data?.length ?? 0} icon="users" accent="violet" hint={coordinator ? 'Registered donors' : 'Visible to coordinators'} />
      </section>
      {summary.error != null && <ErrorState error={summary.error} onRetry={summary.reload} />}

      {coordinator ? <DonationForm onDone={reload} /> : <SignInPrompt what="Registering donations is coordinator-only." />}

      <section aria-labelledby="h-recent">
        <h2 id="h-recent" className="section-title mb-3"><Icon name="box" className="h-5 w-5 text-frost-500" />Recently received</h2>
        {lots.loading && !lots.data && <Skeleton rows={2} />}
        {lots.error != null && <ErrorState error={lots.error} onRetry={lots.reload} />}
        {lots.data && recent.length === 0 && <Empty icon="gift">No donations have been registered yet.</Empty>}
        {recent.length > 0 && (
          <div className="overflow-x-auto rounded-2xl border border-ice-200 bg-white shadow-card">
            <table className="w-full min-w-[34rem] text-left text-sm">
              <thead className="bg-ice-100 text-xs uppercase tracking-wide text-slate-700">
                <tr>
                  <th scope="col" className="px-4 py-3">Received</th>
                  {coordinator && <th scope="col" className="px-4 py-3">Donor</th>}
                  <th scope="col" className="px-4 py-3">Supplies</th>
                  <th scope="col" className="px-4 py-3 text-right">Quantity</th>
                  <th scope="col" className="px-4 py-3 text-right">Still available</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((l) => (
                  <tr key={l.lotId} className="border-t border-ice-200 transition-colors hover:bg-ice-50">
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">{fmtDate(l.createdAt)}</td>
                    {coordinator && <td className="break-words px-4 py-3 font-medium">{donorName.get(l.donorId) ?? '-'}</td>}
                    <td className="px-4 py-3"><span className="flex items-center gap-2"><CategoryTile category={l.category} className="h-8 w-8" />{catLabel(l.category)} <span className="text-slate-600">({l.unit})</span></span></td>
                    <td className="px-4 py-3 text-right tabular-nums">{nf(l.quantityTotal)}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-emerald-800">{nf(l.quantityAvailable)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {coordinator && (
        <section className="card" aria-labelledby="h-don-act">
          <h2 id="h-don-act" className="section-title mb-3"><Icon name="clock" className="h-5 w-5 text-frost-500" />Donation activity</h2>
          {feed.loading && !feed.data && <Skeleton rows={2} />}
          {feed.error != null && <ErrorState error={feed.error} onRetry={feed.reload} />}
          {feed.data && feed.data.items.length === 0 && <p className="text-sm text-slate-700">No donation events yet.</p>}
          {feed.data && feed.data.items.length > 0 && <AuditList events={feed.data.items} />}
        </section>
      )}
    </div>
  );
}
