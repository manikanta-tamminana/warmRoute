import { useState } from 'react';
import { CATEGORIES, type AuditEvent, type Category, type InventoryLot, type InventorySummaryRow, type Page } from '@warmroute/shared';
import { get, getAll } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { AuditList } from '../components/AuditList';
import { DonationForm } from '../components/DonationForm';
import { Icon } from '../components/icons';
import { AnimatedNumber, Busy, CategoryTile, catLabel, Empty, ErrorState, FilterChips, fmtDate, PageHeader, Progress, RefreshButton, SignInPrompt, Skeleton, StockBar } from '../components/ui';
import { useAsync } from '../hooks/useAsync';

/** Presentation-only stock signal: nothing left, or 25% or less of the donated units still available. */
export function StockBadge({ available, total }: { available: number; total: number }) {
  if (total === 0) return null;
  if (available === 0) return <span className="badge ml-auto bg-red-100 text-red-900 ring-red-300">Out of stock</span>;
  if (available * 4 <= total) return <span className="badge ml-auto bg-amber-100 text-amber-700 ring-amber-500/40">Low stock</span>;
  return null;
}

export default function InventoryPage() {
  const { coordinator } = useAuth();
  const [cat, setCat] = useState<Category | ''>('');
  const [availableOnly, setAvailableOnly] = useState(false);
  const summary = useAsync(() => get<{ rows: InventorySummaryRow[]; truncated: boolean }>('/v1/inventory/summary'), []);
  const lots = useAsync(() => getAll<InventoryLot>('/v1/inventory', { category: cat, availableOnly: availableOnly ? 'true' : undefined }), [cat, availableOnly]);
  const refresh = () => {
    summary.reload();
    lots.reload();
  };
  const rows = summary.data?.rows ?? [];

  return (
    <div className="space-y-6">
      <PageHeader title="Inventory" subtitle="Donated supplies available for allocation.">
        <RefreshButton onClick={refresh} loading={summary.loading || lots.loading} />
      </PageHeader>

      <section aria-label="Totals by category" className="stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {summary.loading && !summary.data && <Skeleton rows={2} />}
        {summary.error != null && <div className="sm:col-span-3"><ErrorState error={summary.error} onRetry={summary.reload} /></div>}
        {rows.map((r) => (
          <div key={r.category} className={`card card-hover ${cat === r.category ? 'border-frost-500 ring-2 ring-frost-500/30' : ''}`}>
            <div className="flex items-center gap-3">
              <CategoryTile category={r.category} />
              <div>
                <p className="font-semibold text-frost-900">{catLabel(r.category)}</p>
                <p className="text-xs text-slate-600">{r.lots} {r.lots === 1 ? 'lot' : 'lots'}</p>
              </div>
              <StockBadge available={r.quantityAvailable} total={r.quantityTotal} />
            </div>
            <p className="mt-3 text-3xl font-bold tabular-nums text-frost-900">
              <AnimatedNumber value={r.quantityAvailable} /> <span className="text-sm font-medium text-emerald-800"><span aria-hidden className="mr-1 inline-block h-2 w-2 rounded-sm bg-emerald-600" />available</span>
            </p>
            <div className="my-2">
              <StockBar available={r.quantityAvailable} allocated={r.quantityAllocated} total={r.quantityTotal} />
            </div>
            <dl className="flex justify-between text-xs text-slate-600">
              <div className="flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-sm bg-frost-900" /><dt>Allocated</dt><dd className="font-semibold text-frost-700">{r.quantityAllocated}</dd></div>
              <div className="flex gap-1"><dt>Donated</dt><dd className="font-semibold text-slate-900">{r.quantityTotal}</dd></div>
            </dl>
          </div>
        ))}
      </section>

      <p className="-mt-3 text-xs text-slate-600">Low stock means 25% or less of the donated units are still available. Green is available, blue is allocated.</p>

      <section aria-labelledby="h-lots">
        <h2 id="h-lots" className="section-title mb-3">Lots</h2>
        <div className="mb-3">
          <FilterChips label="Filter by category" options={['', ...CATEGORIES] as const} value={cat} onChange={setCat} format={(c) => (c ? catLabel(c) : 'All')}>
            <label className="ml-2 flex cursor-pointer items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={availableOnly} onChange={(e) => setAvailableOnly(e.target.checked)} /> Available only
            </label>
            {lots.loading && lots.data && <span className="flex items-center gap-2 text-xs text-slate-600"><Busy className="h-3 w-3" />Updating</span>}
          </FilterChips>
        </div>
        {lots.loading && !lots.data && <Skeleton />}
        {lots.error != null && <ErrorState error={lots.error} onRetry={lots.reload} />}
        {lots.data && lots.data.length === 0 && <Empty>No inventory lots match this filter.</Empty>}
        {lots.data && lots.data.length > 0 && (
          // Small screens show each lot as a labelled block instead of a squeezed table.
          <div key={`${cat}-${availableOnly}`} className={`animate-rise overflow-x-auto rounded-2xl border border-ice-200 bg-white shadow-card transition-opacity ${lots.loading ? 'opacity-60' : ''}`}>
            <table className="w-full text-left text-sm max-sm:block">
              <thead className="bg-ice-100 text-xs uppercase tracking-wide text-slate-700 max-sm:sr-only">
                <tr>
                  <th scope="col" className="px-4 py-3">Category</th>
                  <th scope="col" className="px-4 py-3">Unit</th>
                  <th scope="col" className="px-4 py-3">Available / total</th>
                  <th scope="col" className="px-4 py-3">Registered</th>
                </tr>
              </thead>
              <tbody className="max-sm:block">
                {lots.data.map((l) => (
                  <tr key={l.lotId} className="border-t border-ice-200 transition-colors hover:bg-ice-50 max-sm:block max-sm:py-2">
                    <td className="px-4 py-3 font-medium max-sm:block max-sm:py-1">
                      <span className="flex items-center gap-2"><CategoryTile category={l.category} className="h-8 w-8" />{catLabel(l.category)}</span>
                    </td>
                    <td className="break-words px-4 py-3 max-sm:block max-sm:py-1"><span aria-hidden className="mr-2 text-xs text-slate-500 sm:hidden">Unit</span>{l.unit}</td>
                    <td className="px-4 py-3 max-sm:block max-sm:py-1">
                      <span aria-hidden className="mr-2 text-xs text-slate-500 sm:hidden">Available / total</span>
                      <span className="text-base font-bold tabular-nums text-frost-900">{l.quantityAvailable}</span> <span className="tabular-nums text-slate-600">/ {l.quantityTotal}</span>
                      <div className="mt-1 w-32"><Progress value={l.quantityAvailable} max={l.quantityTotal} label="Lot available" tone="green" /></div>
                    </td>
                    <td className="px-4 py-3 text-slate-600 max-sm:block max-sm:py-1">{fmtDate(l.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {coordinator ? (
        <>
          <DonationForm onDone={refresh} />
          <LotHistory />
        </>
      ) : (
        <SignInPrompt what="Registering donations and viewing inventory history are coordinator-only." />
      )}
    </div>
  );
}

function LotHistory() {
  const h = useAsync(() => get<Page<AuditEvent>>('/v1/audit', { entityType: 'LOT', limit: 50 }), []);
  return (
    <section className="card" aria-labelledby="h-hist">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="h-hist" className="section-title"><Icon name="clock" className="h-5 w-5 text-frost-500" />Inventory history</h2>
        <RefreshButton onClick={h.reload} loading={h.loading} />
      </div>
      {h.loading && !h.data && <Skeleton rows={2} />}
      {h.error != null && <ErrorState error={h.error} onRetry={h.reload} />}
      {h.data && h.data.items.length === 0 && <Empty icon="clock">No inventory events yet.</Empty>}
      {h.data && h.data.items.length > 0 && <AuditList events={h.data.items} />}
    </section>
  );
}
