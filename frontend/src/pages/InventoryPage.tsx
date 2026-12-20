import { useState, type FormEvent } from 'react';
import { CATEGORIES, DonationCreateSchema, DonorCreateSchema, type AuditEvent, type Category, type Donor, type InventoryLot, type InventorySummaryRow, type Page } from '@warmroute/shared';
import { errorText, get, getAll, post } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { FormErrors } from '../components/FormErrors';
import { useToast } from '../components/Toast';
import { Icon } from '../components/icons';
import { AnimatedNumber, Banner, Busy, CategoryTile, catLabel, Empty, ErrorState, Field, FilterChips, fmtDate, PageHeader, Progress, RefreshButton, SignInPrompt, Skeleton, StockBar } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import { validate } from '../validate';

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
            </div>
            <p className="mt-3 text-3xl font-bold tabular-nums text-frost-900">
              <AnimatedNumber value={r.quantityAvailable} /> <span className="text-sm font-medium text-emerald-800"><span aria-hidden className="mr-1 inline-block h-2 w-2 rounded-sm bg-emerald-600" />available</span>
            </p>
            <div className="my-2">
              <StockBar available={r.quantityAvailable} allocated={r.quantityAllocated} total={r.quantityTotal} />
            </div>
            <dl className="flex justify-between text-xs text-slate-600">
              <div className="flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-sm bg-frost-500" /><dt>Allocated</dt><dd className="font-semibold text-frost-700">{r.quantityAllocated}</dd></div>
              <div className="flex gap-1"><dt>Donated</dt><dd className="font-semibold text-slate-900">{r.quantityTotal}</dd></div>
            </dl>
          </div>
        ))}
      </section>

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

interface Line { category: Category; unit: string; quantity: string }
const blank = (): Line => ({ category: 'FOOD', unit: '', quantity: '' });

function DonationForm({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const donors = useAsync(() => getAll<Donor>('/v1/donors'), []);
  const [donorId, setDonorId] = useState('');
  const [newName, setNewName] = useState('');
  const [newContact, setNewContact] = useState('');
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<number | null>(null);
  const setLine = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErrors([]);
    setAdded(null);
    setBusy(true);
    try {
      let id = donorId;
      if (id === '__new') {
        const v = validate(DonorCreateSchema, { name: newName, contact: newContact });
        if (!v.ok) return setErrors(v.errors);
        id = (await post<Donor>('/v1/donors', v.data)).donorId;
      }
      const v = validate(DonationCreateSchema, { donorId: id, items: lines.map((l) => ({ category: l.category, unit: l.unit, quantity: Number(l.quantity) })) });
      if (!v.ok) return setErrors(v.errors);
      await post('/v1/donations', v.data);
      toast('success', 'Donation registered');
      setAdded(v.data.items.reduce((n, i) => n + i.quantity, 0));
      setLines([blank()]);
      setDonorId('');
      setNewName('');
      setNewContact('');
      donors.reload();
      onDone();
    } catch (x) {
      setErrors([errorText(x)]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-4" aria-labelledby="h-don">
      <h2 id="h-don" className="section-title"><Icon name="plus" className="h-5 w-5 text-frost-500" />Register donation</h2>
      {added !== null && (
        <Banner tone="success" title="Donation registered" onDismiss={() => setAdded(null)}>{added} units added to inventory.</Banner>
      )}
      <Field label="Donor" id="donor">
        <select id="donor" className="input" value={donorId} onChange={(e) => setDonorId(e.target.value)} required>
          <option value="" disabled>Select a donor...</option>
          {donors.data?.map((d) => <option key={d.donorId} value={d.donorId}>{d.name}</option>)}
          <option value="__new">+ New donor</option>
        </select>
      </Field>
      {donors.error != null && <ErrorState error={donors.error} onRetry={donors.reload} />}
      {donorId === '__new' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Donor name" id="dname"><input id="dname" className="input" value={newName} onChange={(e) => setNewName(e.target.value)} /></Field>
          <Field label="Donor contact" id="dcontact"><input id="dcontact" className="input" value={newContact} onChange={(e) => setNewContact(e.target.value)} /></Field>
        </div>
      )}
      <fieldset className="space-y-2">
        <legend className="label">Items</legend>
        {lines.map((l, i) => (
          <div key={i} className="grid animate-rise grid-cols-2 items-end gap-2 rounded-xl bg-ice-50 p-3 sm:grid-cols-[2fr_1fr_1fr_auto]">
            <Field label="Category" id={`cat${i}`}>
              <select id={`cat${i}`} className="input" value={l.category} onChange={(e) => setLine(i, { category: e.target.value as Category })}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{catLabel(c)}</option>)}
              </select>
            </Field>
            <Field label="Unit" id={`unit${i}`}><input id={`unit${i}`} className="input" placeholder="e.g. boxes" value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })} /></Field>
            <Field label="Quantity" id={`qty${i}`}><input id={`qty${i}`} className="input" type="number" min={1} step={1} value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} /></Field>
            <button type="button" className="btn-secondary" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label={`Remove item ${i + 1}`}>Remove</button>
          </div>
        ))}
        <button type="button" className="btn-secondary" onClick={() => setLines((ls) => [...ls, blank()])}><Icon name="plus" />Add item</button>
      </fieldset>
      <FormErrors errors={errors} />
      <button className="btn-primary" disabled={busy || !donorId}>{busy && <Busy />}{busy ? 'Saving...' : 'Register donation'}</button>
    </form>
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
      {h.data && h.data.items.length === 0 && <p className="text-sm text-slate-700">No inventory events yet.</p>}
      <ul className="max-h-96 overflow-auto text-sm">
        {h.data?.items.map((a) => (
          <li key={a.eventId} className="relative border-l-2 border-ice-200 pb-3 pl-4 last:pb-0">
            <span aria-hidden className="absolute -left-[5px] top-1.5 h-2 w-2 rounded-full bg-frost-500" />
            <p className="break-words"><span className="font-semibold text-frost-900">{a.action}</span> <span>{a.summary}</span></p>
            <p className="text-xs text-slate-600"><time>{fmtDate(a.ts)}</time> <span>({a.actor})</span></p>
          </li>
        ))}
      </ul>
    </section>
  );
}
