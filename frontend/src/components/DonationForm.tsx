import { useState, type FormEvent } from 'react';
import { CATEGORIES, DonationCreateSchema, DonorCreateSchema, type Category, type Donor } from '@warmroute/shared';
import { errorText, getAll, post } from '../api/client';
import { useAsync } from '../hooks/useAsync';
import { validate } from '../validate';
import { FormErrors } from './FormErrors';
import { useToast } from './Toast';
import { Icon } from './icons';
import { Banner, Busy, catLabel, ErrorState, Field } from './ui';

interface Line { category: Category; unit: string; quantity: string }
const blank = (): Line => ({ category: 'FOOD', unit: '', quantity: '' });

export function DonationForm({ onDone }: { onDone: () => void }) {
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
