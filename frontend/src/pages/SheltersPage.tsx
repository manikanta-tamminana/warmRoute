import { useEffect, useRef, useState, type FormEvent } from 'react';
import { SEVERITIES, ShelterCreateSchema, ShelterUpdateSchema, type Shelter, type SupplyRequest } from '@warmroute/shared';
import { api, errorText, post } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { FormErrors } from '../components/FormErrors';
import { RequestCard } from '../components/RequestCard';
import { useToast } from '../components/Toast';
import { Icon } from '../components/icons';
import { Busy, Empty, ErrorState, Field, Modal, PageHeader, percent, Progress, RefreshButton, SeverityBadge, Skeleton } from '../components/ui';
import { loadRequests, useShelters } from '../hooks/useData';
import { useAsync } from '../hooks/useAsync';
import { validate } from '../validate';

/** Open requests of one shelter: how many, and the most severe one. Counts come from the loaded request list. */
function RequestSummary({ requests, loaded }: { requests: SupplyRequest[]; loaded: boolean }) {
  if (!loaded) return null;
  const open = requests.filter((r) => r.status === 'OPEN' || r.status === 'PARTIALLY_ALLOCATED');
  if (open.length === 0) return <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-emerald-800"><Icon name="check" className="h-3.5 w-3.5" />No open supply requests</p>;
  const worst = [...SEVERITIES].reverse().find((sv) => open.some((r) => r.severity === sv));
  return (
    <p className="mt-3 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-700">
      <Icon name="clipboard" className="h-3.5 w-3.5 text-slate-500" />
      {open.length} open supply {open.length === 1 ? 'request' : 'requests'}
      {worst && <SeverityBadge s={worst} />}
    </p>
  );
}

export default function SheltersPage() {
  const { coordinator } = useAuth();
  const sh = useShelters();
  const allReqs = useAsync(() => loadRequests(), []);
  const byShelter = new Map<string, SupplyRequest[]>();
  for (const r of allReqs.data ?? []) byShelter.set(r.shelterId, [...(byShelter.get(r.shelterId) ?? []), r]);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Shelter | null>(null);
  const current = sh.data?.find((s) => s.shelterId === selected);

  return (
    <div className="space-y-6">
      <PageHeader title="Shelters" subtitle="Capacity, occupancy and supply needs.">
        <RefreshButton onClick={() => { sh.reload(); allReqs.reload(); }} loading={sh.loading} />
      </PageHeader>
      {sh.loading && !sh.data && <Skeleton />}
      {sh.error != null && <ErrorState error={sh.error} onRetry={sh.reload} />}
      {sh.data && sh.data.length === 0 && <Empty icon="home">No shelters registered yet.</Empty>}
      <ul className="stagger grid gap-4 lg:grid-cols-2">
        {sh.data?.map((s) => {
          const pct = percent(s.occupants, s.capacity);
          const nearFull = s.occupants / s.capacity >= 0.9;
          return (
            <li key={s.shelterId} className={`card card-hover flex flex-col ${selected === s.shelterId ? 'border-frost-500 ring-2 ring-frost-500/30' : ''}`}>
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-ice-100 text-frost-600">
                  <Icon name="home" className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1 break-words">
                  <h2 className="font-semibold text-frost-900">{s.name}</h2>
                  <p className="text-sm text-slate-600">{s.address}</p>
                  {s.contact && <p className="text-sm text-slate-600">Contact: {s.contact}</p>}
                </div>
                {nearFull && <span className="badge bg-amber-100 text-amber-700 ring-amber-500/40">{s.occupants >= s.capacity ? 'Full' : 'Near capacity'}</span>}
              </div>
              <div className="mt-4 flex items-baseline justify-between text-sm">
                <p><span className="text-2xl font-bold tabular-nums text-frost-900">{s.occupants}</span> <span className="text-slate-600">/ {s.capacity} occupied</span></p>
                <p className="font-semibold tabular-nums text-slate-700">{pct}%</p>
              </div>
              <div className="mt-1">
                <Progress value={s.occupants} max={s.capacity} label={`${s.name} occupancy`} tone={nearFull ? 'amber' : 'blue'} />
              </div>
              <p className="mt-1 text-xs text-slate-600">{Math.max(0, s.capacity - s.occupants)} {s.capacity - s.occupants === 1 ? 'place' : 'places'} free</p>
              <RequestSummary requests={byShelter.get(s.shelterId) ?? []} loaded={!!allReqs.data} />
              <div className="mt-auto flex flex-wrap gap-2 pt-4">
                <button className="btn-secondary" aria-expanded={selected === s.shelterId} onClick={() => setSelected(selected === s.shelterId ? null : s.shelterId)}>
                  <Icon name="clipboard" />
                  {selected === s.shelterId ? 'Hide needs' : 'Supply needs'}
                </button>
                {coordinator && <button className="btn-secondary" onClick={() => setEditing(s)}>Edit</button>}
              </div>
            </li>
          );
        })}
      </ul>
      {current && <Needs key={current.shelterId} shelter={current} />}
      {coordinator && editing && (
        <Modal key={editing.shelterId} labelledBy="h-edit-sh" onClose={() => setEditing(null)}>
          <EditForm shelter={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); sh.reload(); }} />
        </Modal>
      )}
      {coordinator ? <CreateForm onDone={sh.reload} /> : <Empty>Sign in as coordinator to register or edit shelters.</Empty>}
    </div>
  );
}

function Needs({ shelter }: { shelter: Shelter }) {
  // The panel renders below the grid, so bring it into view when it opens.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    // Block body on purpose: newer browsers return a Promise here, which React would try to call as a cleanup.
    ref.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
  }, []);
  const r = useAsync(() => loadRequests({ shelterId: shelter.shelterId }), [shelter.shelterId]);
  return (
    <section aria-labelledby="h-needs" className="scroll-mt-4 animate-rise" ref={ref}>
      <h2 id="h-needs" className="section-title mb-3">Supply needs: {shelter.name}</h2>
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
      <h2 id="h-new-sh" className="section-title"><Icon name="plus" className="h-5 w-5 text-frost-500" />Register shelter</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" id="sn"><input id="sn" className="input" value={f.name} onChange={set('name')} /></Field>
        <Field label="Address" id="sa"><input id="sa" className="input" value={f.address} onChange={set('address')} /></Field>
        <Field label="Capacity" id="sc"><input id="sc" type="number" min={1} className="input" value={f.capacity} onChange={set('capacity')} /></Field>
        <Field label="Current occupants" id="so"><input id="so" type="number" min={0} className="input" value={f.occupants} onChange={set('occupants')} /></Field>
        <Field label="Contact" id="sk"><input id="sk" className="input" value={f.contact} onChange={set('contact')} /></Field>
      </div>
      <FormErrors errors={errors} />
      <button className="btn-primary" disabled={busy}>{busy && <Busy />}{busy ? 'Saving...' : 'Register shelter'}</button>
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
    <form onSubmit={submit} className="space-y-3">
      <h2 id="h-edit-sh" className="section-title">Edit {shelter.name}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Capacity" id="ec"><input id="ec" type="number" min={1} className="input" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} /></Field>
        <Field label="Current occupants" id="eo"><input id="eo" type="number" min={0} className="input" value={f.occupants} onChange={(e) => setF({ ...f, occupants: e.target.value })} /></Field>
      </div>
      <FormErrors errors={errors} />
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy}>{busy && <Busy />}{busy ? 'Saving...' : 'Save changes'}</button>
        <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}
