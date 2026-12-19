import { useState, type FormEvent } from 'react';
import { CATEGORIES, DonationCreateSchema, DonorCreateSchema, type AuditEvent, type Category, type Donor, type InventoryLot, type InventorySummaryRow, type Page } from '@warmroute/shared';
import { errorText, get, getAll, post } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { FormErrors } from '../components/FormErrors';
import { useToast } from '../components/Toast';
import { catLabel, Empty, ErrorState, Field, fmtDate, PageHeader, Progress, SignInPrompt, Skeleton } from '../components/ui';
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
        <button className="btn-secondary" onClick={refresh}>Refresh</button>
      </PageHeader>

      <section aria-label="Totals by category" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {summary.loading && !summary.data && <Skeleton rows={2} />}
        {summary.error != null && <div className="sm:col-span-3"><ErrorState error={summary.error} onRetry={summary.reload} /></div>}
        {rows.map((r) => (
          <div key={r.category} className="card">
            <p className="font-semibold">{catLabel(r.category)}</p>
            <p className="my-1 text-sm">{r.quantityAvailable} available | {r.quantityAllocated} allocated | {r.quantityTotal} donated ({r.lots} lots)</p>
            <Progress value={r.quantityAvailable} max={r.quantityTotal} label={`${catLabel(r.category)} available`} />
          </div>
        ))}
      </section>

      <section aria-labelledby="h-lots">
        <h2 id="h-lots" className="mb-2 text-lg font-semibold">Lots</h2>
        <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Filter by category">
          {(['', ...CATEGORIES] as const).map((c) => (
            <button
              key={c || 'all'}
              aria-pressed={cat === c}
              onClick={() => setCat(c)}
              className={`rounded-full border px-3 py-1 text-sm font-medium ${cat === c ? 'border-frost-700 bg-frost-700 text-white' : 'border-frost-500 bg-white text-frost-700 hover:bg-ice-100'}`}
            >
              {c ? catLabel(c) : 'All'}
            </button>
          ))}
          <label className="ml-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={availableOnly} onChange={(e) => setAvailableOnly(e.target.checked)} /> Available only
          </label>
        </div>
        {lots.loading && !lots.data && <Skeleton />}
        {lots.error != null && <ErrorState error={lots.error} onRetry={lots.reload} />}
        {lots.data && lots.data.length === 0 && <Empty>No inventory lots match this filter.</Empty>}
        {lots.data && lots.data.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-ice-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-ice-100 text-slate-800">
                <tr>
                  <th scope="col" className="p-2">Category</th>
                  <th scope="col" className="p-2">Unit</th>
                  <th scope="col" className="p-2">Available / total</th>
                  <th scope="col" className="p-2">Registered</th>
                </tr>
              </thead>
              <tbody>
                {lots.data.map((l) => (
                  <tr key={l.lotId} className="border-t border-ice-200">
                    <td className="p-2">{catLabel(l.category)}</td>
                    <td className="p-2">{l.unit}</td>
                    <td className="p-2">
                      <span className="font-semibold">{l.quantityAvailable}</span> / {l.quantityTotal}
                      <div className="mt-1 w-28"><Progress value={l.quantityAvailable} max={l.quantityTotal} label="Lot available" /></div>
                    </td>
                    <td className="p-2">{fmtDate(l.createdAt)}</td>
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
  const setLine = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErrors([]);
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
      <h2 id="h-don" className="text-lg font-semibold">Register donation</h2>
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
          <div key={i} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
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
        <button type="button" className="btn-secondary" onClick={() => setLines((ls) => [...ls, blank()])}>Add item</button>
      </fieldset>
      <FormErrors errors={errors} />
      <button className="btn-primary" disabled={busy || !donorId}>{busy ? 'Saving...' : 'Register donation'}</button>
    </form>
  );
}

function LotHistory() {
  const h = useAsync(() => get<Page<AuditEvent>>('/v1/audit', { entityType: 'LOT', limit: 50 }), []);
  return (
    <section className="card" aria-labelledby="h-hist">
      <div className="mb-2 flex items-center justify-between">
        <h2 id="h-hist" className="text-lg font-semibold">Inventory history</h2>
        <button className="btn-secondary" onClick={h.reload}>Refresh</button>
      </div>
      {h.loading && !h.data && <Skeleton rows={2} />}
      {h.error != null && <ErrorState error={h.error} onRetry={h.reload} />}
      {h.data && h.data.items.length === 0 && <p className="text-sm text-slate-700">No inventory events yet.</p>}
      <ul className="space-y-2 text-sm">
        {h.data?.items.map((a) => (
          <li key={a.eventId} className="flex flex-wrap gap-x-3">
            <time className="text-slate-600">{fmtDate(a.ts)}</time>
            <span className="font-medium">{a.action}</span>
            <span>{a.summary}</span>
            <span className="text-slate-600">({a.actor})</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
