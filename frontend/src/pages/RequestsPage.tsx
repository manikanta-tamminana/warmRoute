import { useState, type FormEvent } from 'react';
import { CATEGORIES, REQUEST_STATUSES, RequestCreateSchema, SEVERITIES, type Category, type RequestStatus, type Severity } from '@warmroute/shared';
import { errorText, post } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { FormErrors } from '../components/FormErrors';
import { RequestCard } from '../components/RequestCard';
import { useToast } from '../components/Toast';
import { Icon } from '../components/icons';
import { Busy, catLabel, Empty, ErrorState, Field, FilterChips, PageHeader, RefreshButton, SeverityBadge, Skeleton } from '../components/ui';
import { loadRequests, useShelters } from '../hooks/useData';
import { useAsync } from '../hooks/useAsync';
import { validate } from '../validate';

export default function RequestsPage() {
  const { coordinator } = useAuth();
  const [status, setStatus] = useState<RequestStatus | ''>('');
  const shelters = useShelters();
  const reqs = useAsync(() => loadRequests(status ? { status } : {}), [status]);
  // Highest urgency first; requests without a live score (inactive) go last.
  const sorted = [...(reqs.data ?? [])].sort((a, b) => (b.urgency?.score ?? -1) - (a.urgency?.score ?? -1));

  return (
    <div className="space-y-6">
      <PageHeader title="Supply requests" subtitle="Sorted by live urgency score.">
        <RefreshButton onClick={reqs.reload} loading={reqs.loading} />
      </PageHeader>
      {coordinator ? <CreateForm shelters={shelters.data ?? []} onDone={reqs.reload} /> : <Empty>Sign in as coordinator to create requests.</Empty>}
      <div className="space-y-2">
        <FilterChips label="Filter by status" options={['', ...REQUEST_STATUSES] as const} value={status} onChange={setStatus} format={(s) => (s ? s.replace(/_/g, ' ') : 'All')} />
        <p className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          Severity: {[...SEVERITIES].reverse().map((s) => <SeverityBadge key={s} s={s} />)}
        </p>
      </div>
      {reqs.loading && !reqs.data && <Skeleton />}
      {reqs.error != null && <ErrorState error={reqs.error} onRetry={reqs.reload} />}
      {reqs.data?.length === 0 && <Empty>No requests found.</Empty>}
      <ul key={status} className={`stagger space-y-3 transition-opacity ${reqs.loading ? 'opacity-60' : ''}`}>
        {sorted.map((r) => (
          <RequestCard key={r.requestId} r={r} shelterName={shelters.name(r.shelterId)}
            actions={coordinator && r.status === 'OPEN' && r.quantityAllocated === 0 ? <CancelButton requestId={r.requestId} onDone={reqs.reload} /> : undefined} />
        ))}
      </ul>
    </div>
  );
}

function CancelButton({ requestId, onDone }: { requestId: string; onDone: () => void }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  async function cancel() {
    setBusy(true);
    try {
      await post(`/v1/requests/${requestId}/cancel`);
      toast('success', 'Request cancelled');
      onDone();
    } catch (x) {
      toast('error', errorText(x));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }
  if (!confirming) return <button className="btn-secondary" onClick={() => setConfirming(true)}>Cancel request</button>;
  return (
    <>
      <button className="btn-danger" disabled={busy} onClick={cancel}>Yes, cancel</button>
      <button className="btn-secondary" onClick={() => setConfirming(false)}>Keep</button>
    </>
  );
}

function CreateForm({ shelters, onDone }: { shelters: { shelterId: string; name: string }[]; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ shelterId: '', category: 'FOOD' as Category, quantity: '', severity: 'MEDIUM' as Severity, note: '' });
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const v = validate(RequestCreateSchema, { category: f.category, quantity: Number(f.quantity), severity: f.severity, ...(f.note.trim() ? { note: f.note } : {}) });
    if (!v.ok) return setErrors(v.errors);
    setErrors([]);
    setBusy(true);
    try {
      await post(`/v1/shelters/${f.shelterId}/requests`, v.data);
      toast('success', 'Request created');
      setF({ ...f, quantity: '', note: '' });
      onDone();
    } catch (x) {
      setErrors([errorText(x)]);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="card space-y-3" aria-labelledby="h-new-req">
      <h2 id="h-new-req" className="section-title"><Icon name="plus" className="h-5 w-5 text-frost-500" />New supply request</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Shelter" id="rs">
          <select id="rs" required className="input" value={f.shelterId} onChange={(e) => setF({ ...f, shelterId: e.target.value })}>
            <option value="" disabled>Select...</option>
            {shelters.map((s) => <option key={s.shelterId} value={s.shelterId}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Category" id="rc">
          <select id="rc" className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as Category })}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{catLabel(c)}</option>)}
          </select>
        </Field>
        <Field label="Quantity" id="rq"><input id="rq" type="number" min={1} className="input" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} /></Field>
        <Field label="Severity" id="rv">
          <select id="rv" className="input" value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value as Severity })}>
            {SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Note (optional)" id="rn"><input id="rn" className="input" maxLength={500} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      <FormErrors errors={errors} />
      <button className="btn-primary" disabled={busy || !f.shelterId}>{busy && <Busy />}{busy ? 'Saving...' : 'Create request'}</button>
    </form>
  );
}
