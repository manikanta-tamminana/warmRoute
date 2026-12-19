import { useState, type FormEvent } from 'react';
import { ShelterCreateSchema, ShelterUpdateSchema, type Shelter } from '@warmroute/shared';
import { api, errorText, post } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { FormErrors } from '../components/FormErrors';
import { RequestCard } from '../components/RequestCard';
import { useToast } from '../components/Toast';
import { Empty, ErrorState, Field, PageHeader, Progress, Skeleton } from '../components/ui';
import { loadRequests, useShelters } from '../hooks/useData';
import { useAsync } from '../hooks/useAsync';
import { validate } from '../validate';

export default function SheltersPage() {
  const { coordinator } = useAuth();
  const sh = useShelters();
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Shelter | null>(null);
  const current = sh.data?.find((s) => s.shelterId === selected);

  return (
    <div className="space-y-6">
      <PageHeader title="Shelters" subtitle="Capacity, occupancy and supply needs.">
        <button className="btn-secondary" onClick={sh.reload}>Refresh</button>
      </PageHeader>
      {sh.loading && !sh.data && <Skeleton />}
      {sh.error != null && <ErrorState error={sh.error} onRetry={sh.reload} />}
      {sh.data && sh.data.length === 0 && <Empty>No shelters registered yet.</Empty>}
      <ul className="grid gap-3 md:grid-cols-2">
        {sh.data?.map((s) => (
          <li key={s.shelterId} className="card">
            <h2 className="font-semibold text-frost-900">{s.name}</h2>
            <p className="text-sm text-slate-700">{s.address}</p>
            {s.contact && <p className="text-sm">Contact: {s.contact}</p>}
            <p className="mt-2 text-sm">{s.occupants} / {s.capacity} occupied</p>
            <Progress value={s.occupants} max={s.capacity} label={`${s.name} occupancy`} tone={s.occupants / s.capacity >= 0.9 ? 'amber' : 'blue'} />
            <div className="mt-3 flex gap-2">
              <button className="btn-secondary" aria-expanded={selected === s.shelterId} onClick={() => setSelected(selected === s.shelterId ? null : s.shelterId)}>
                {selected === s.shelterId ? 'Hide needs' : 'Supply needs'}
              </button>
              {coordinator && <button className="btn-secondary" onClick={() => setEditing(s)}>Edit</button>}
            </div>
          </li>
        ))}
      </ul>
      {current && <Needs shelter={current} />}
      {coordinator && editing && (
        <EditForm key={editing.shelterId} shelter={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); sh.reload(); }} />
      )}
      {coordinator ? <CreateForm onDone={sh.reload} /> : <Empty>Sign in as coordinator to register or edit shelters.</Empty>}
    </div>
  );
}

function Needs({ shelter }: { shelter: Shelter }) {
  const r = useAsync(() => loadRequests({ shelterId: shelter.shelterId }), [shelter.shelterId]);
  return (
    <section aria-labelledby="h-needs">
      <h2 id="h-needs" className="mb-2 text-lg font-semibold">Supply needs: {shelter.name}</h2>
      {r.loading && !r.data && <Skeleton rows={2} />}
      {r.error != null && <ErrorState error={r.error} onRetry={r.reload} />}
      {r.data?.length === 0 && <Empty>This shelter has no supply requests.</Empty>}
      <ul className="space-y-3">{r.data?.map((q) => <RequestCard key={q.requestId} r={q} />)}</ul>
    </section>
  );
}

function CreateForm({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: '', address: '', capacity: '', occupants: '0', contact: '' });
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function submit(e: FormEvent) {
    e.preventDefault();
    const v = validate(ShelterCreateSchema, { ...f, capacity: Number(f.capacity), occupants: Number(f.occupants) });
    if (!v.ok) return setErrors(v.errors);
    setErrors([]);
    setBusy(true);
    try {
      await post('/v1/shelters', v.data);
      toast('success', 'Shelter registered');
      setF({ name: '', address: '', capacity: '', occupants: '0', contact: '' });
      onDone();
    } catch (x) {
      setErrors([errorText(x)]);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="card space-y-3" aria-labelledby="h-new-sh">
      <h2 id="h-new-sh" className="text-lg font-semibold">Register shelter</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" id="sn"><input id="sn" className="input" value={f.name} onChange={set('name')} /></Field>
        <Field label="Address" id="sa"><input id="sa" className="input" value={f.address} onChange={set('address')} /></Field>
        <Field label="Capacity" id="sc"><input id="sc" type="number" min={1} className="input" value={f.capacity} onChange={set('capacity')} /></Field>
        <Field label="Current occupants" id="so"><input id="so" type="number" min={0} className="input" value={f.occupants} onChange={set('occupants')} /></Field>
        <Field label="Contact" id="sk"><input id="sk" className="input" value={f.contact} onChange={set('contact')} /></Field>
      </div>
      <FormErrors errors={errors} />
      <button className="btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Register shelter'}</button>
    </form>
  );
}

function EditForm({ shelter, onClose, onSaved }: { shelter: Shelter; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ capacity: String(shelter.capacity), occupants: String(shelter.occupants) });
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = { capacity: Number(f.capacity), occupants: Number(f.occupants) };
    const v = validate(ShelterUpdateSchema, body);
    if (!v.ok) return setErrors(v.errors);
    if (body.occupants > body.capacity) return setErrors(['occupants: cannot exceed capacity']);
    setErrors([]);
    setBusy(true);
    try {
      await api('PATCH', `/v1/shelters/${shelter.shelterId}`, { body: v.data });
      toast('success', `${shelter.name} updated`);
      onSaved();
    } catch (x) {
      setErrors([errorText(x)]);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="card space-y-3 border-frost-500" aria-labelledby="h-edit-sh">
      <h2 id="h-edit-sh" className="text-lg font-semibold">Edit {shelter.name}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Capacity" id="ec"><input id="ec" type="number" min={1} className="input" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} /></Field>
        <Field label="Current occupants" id="eo"><input id="eo" type="number" min={0} className="input" value={f.occupants} onChange={(e) => setF({ ...f, occupants: e.target.value })} /></Field>
      </div>
      <FormErrors errors={errors} />
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save changes'}</button>
        <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}
