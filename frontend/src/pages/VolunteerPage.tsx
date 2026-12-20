import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { VolunteerCreateSchema, type DeliveryTask } from '@warmroute/shared';
import { ApiError, errorText, post } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { FormErrors } from '../components/FormErrors';
import { TaskRow } from '../components/TaskRow';
import { useToast } from '../components/Toast';
import { Icon } from '../components/icons';
import { Banner, Busy, catLabel, Empty, ErrorState, Field, Notice, PageHeader, RefreshButton, Skeleton } from '../components/ui';
import { loadTasks, useShelters } from '../hooks/useData';
import { useAsync } from '../hooks/useAsync';
import { validate } from '../validate';

export function TokenReveal({ volunteerId, token, onDismiss }: { volunteerId: string; token: string; onDismiss: () => void }) {
  const toast = useToast();
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast('success', `${what} copied`);
    } catch {
      toast('error', 'Copy failed. Select the text and copy it manually.');
    }
  };
  return (
    <div role="alert" className="animate-pop space-y-3 rounded-2xl border-2 border-amber-500 bg-amber-50 p-5 text-sm shadow-card">
      <p className="font-bold text-amber-700">Save this token now. It is shown only once and cannot be recovered.</p>
      <p>Volunteer id: <code className="break-all rounded bg-white px-1">{volunteerId}</code>{' '}
        <button className="btn-secondary" onClick={() => copy(volunteerId, 'Volunteer id')}>Copy id</button></p>
      <p>Token: <code className="break-all rounded bg-white px-1">{token}</code>{' '}
        <button className="btn-secondary" onClick={() => copy(token, 'Token')}>Copy token</button></p>
      <button className="btn-primary" onClick={onDismiss}>I have saved it</button>
    </div>
  );
}

export default function VolunteerPage() {
  const { volunteer, signInVolunteer, dropVolunteer } = useAuth();
  const toast = useToast();
  const shelters = useShelters();
  const open = useAsync(() => loadTasks({ status: 'OPEN' }), []);
  const mine = useAsync(() => (volunteer ? loadTasks({ volunteerId: volunteer.id }) : Promise.resolve([] as DeliveryTask[])), [volunteer?.id]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{ tone: 'success' | 'conflict'; title: string; text: string } | null>(null);
  const reloadAll = () => { open.reload(); mine.reload(); };

  async function act(t: DeliveryTask, action: 'claim' | 'release' | 'IN_TRANSIT' | 'DELIVERED') {
    setBusyId(t.taskId);
    setOutcome(null);
    try {
      if (action === 'claim' || action === 'release') await post(`/v1/tasks/${t.taskId}/${action}`, undefined, 'volunteer');
      else await post(`/v1/tasks/${t.taskId}/status`, { status: action }, 'volunteer');
      if (action === 'claim') setOutcome({ tone: 'success', title: 'It is yours', text: `${t.quantity} x ${catLabel(t.category)} to ${shelters.name(t.shelterId)} is now under My deliveries.` });
      toast('success', { claim: 'Delivery claimed. Thank you!', release: 'Delivery released back to the open pool', IN_TRANSIT: 'Marked in transit', DELIVERED: 'Marked delivered. Thank you!' }[action]);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'TASK_ALREADY_CLAIMED') {
        toast('info', 'Another volunteer already claimed this delivery. The list has been refreshed.');
        setOutcome({ tone: 'conflict', title: 'Someone got there first', text: 'Another volunteer claimed that delivery moments before you. Pick another one below.' });
      }
      else if (e instanceof ApiError && e.status === 401) toast('error', 'Your volunteer id or token was not accepted (it may have been revoked or replaced). Check your credentials.');
      else toast('error', errorText(e));
    } finally {
      setBusyId(null);
      reloadAll();
    }
  }

  const active = (mine.data ?? []).filter((t) => t.status === 'CLAIMED' || t.status === 'IN_TRANSIT');
  const done = (mine.data ?? []).filter((t) => t.status === 'DELIVERED');
  const disabled = (t: DeliveryTask) => busyId === t.taskId;

  return (
    <div className="space-y-6">
      <PageHeader title="Volunteer" subtitle="Claim and complete deliveries.">
        <RefreshButton onClick={reloadAll} loading={open.loading || mine.loading} />
      </PageHeader>
      <Register />
      {outcome && <Banner tone={outcome.tone} title={outcome.title} onDismiss={() => setOutcome(null)}>{outcome.text}</Banner>}
      {volunteer ? (
        <Notice>
          Using volunteer id <code>{volunteer.id}</code>.{' '}
          <button className="font-semibold underline" onClick={dropVolunteer}>Forget credentials</button>
        </Notice>
      ) : (
        <Identify onSave={signInVolunteer} />
      )}

      <section aria-labelledby="h-open">
        <h2 id="h-open" className="section-title mb-3"><Icon name="inbox" className="h-5 w-5 text-frost-500" />Open deliveries</h2>
        {open.loading && !open.data && <Skeleton rows={2} />}
        {open.error != null && <ErrorState error={open.error} onRetry={open.reload} />}
        {open.data?.length === 0 && <Empty>No open deliveries right now.</Empty>}
        <ul className="stagger space-y-3">
          {open.data?.map((t) => (
            <TaskRow key={t.taskId} t={t} shelter={shelters.name(t.shelterId)} showStepper={false}
              actions={<button className="btn-primary" disabled={!volunteer || disabled(t)} title={volunteer ? undefined : 'Enter your volunteer credentials first'} onClick={() => act(t, 'claim')}>{disabled(t) ? <Busy /> : <Icon name="hand" />}{disabled(t) ? 'Claiming...' : 'Claim'}</button>} />
          ))}
        </ul>
      </section>

      {volunteer && (
        <>
          <section aria-labelledby="h-mine">
            <h2 id="h-mine" className="section-title mb-3"><Icon name="truck" className="h-5 w-5 text-frost-500" />My deliveries</h2>
            {mine.loading && !mine.data && <Skeleton rows={2} />}
            {mine.error != null && <ErrorState error={mine.error} onRetry={mine.reload} />}
            {mine.data && active.length === 0 && <Empty>You have no active deliveries.</Empty>}
            <ul className="stagger space-y-3">
              {active.map((t) => (
                <TaskRow key={t.taskId} t={t} shelter={shelters.name(t.shelterId)}
                  actions={
                    <>
                      {t.status === 'CLAIMED' && <button className="btn-primary" disabled={disabled(t)} onClick={() => act(t, 'IN_TRANSIT')}>{disabled(t) ? <Busy /> : <Icon name="truck" />}Start transit</button>}
                      {t.status === 'IN_TRANSIT' && <button className="btn-primary" disabled={disabled(t)} onClick={() => act(t, 'DELIVERED')}>{disabled(t) ? <Busy /> : <Icon name="check" />}Mark delivered</button>}
                      {t.status === 'CLAIMED' && <button className="btn-secondary" disabled={disabled(t)} onClick={() => act(t, 'release')}>Release</button>}
                    </>
                  } />
              ))}
            </ul>
          </section>
          <section aria-labelledby="h-done">
            <h2 id="h-done" className="section-title mb-3"><Icon name="check" className="h-5 w-5 text-emerald-700" />Delivered history</h2>
            {mine.data && done.length === 0 && <Empty>No completed deliveries yet.</Empty>}
            <ul className="stagger space-y-3">{done.map((t) => <TaskRow key={t.taskId} t={t} shelter={shelters.name(t.shelterId)} />)}</ul>
          </section>
        </>
      )}
      <p className="text-sm text-slate-700">Track all deliveries on the <Link className="font-semibold text-frost-700 underline" to="/deliveries">Deliveries</Link> page.</p>
    </div>
  );
}

function Identify({ onSave }: { onSave: (id: string, token: string) => void }) {
  const [id, setId] = useState('');
  const [token, setToken] = useState('');
  return (
    <form className="card space-y-3" onSubmit={(e) => { e.preventDefault(); onSave(id, token); setToken(''); }} aria-labelledby="h-ident">
      <h2 id="h-ident" className="section-title">Identify yourself</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Volunteer id" id="vi"><input id="vi" className="input" autoComplete="off" value={id} onChange={(e) => setId(e.target.value)} /></Field>
        <Field label="Token" id="vt"><input id="vt" type="password" className="input" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></Field>
      </div>
      <button className="btn-primary" disabled={!id.trim() || !token.trim()}>Save for this tab</button>
    </form>
  );
}

function Register() {
  const { signInVolunteer } = useAuth();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<{ volunteerId: string; token: string } | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const v = validate(VolunteerCreateSchema, { name, contact });
    if (!v.ok) return setErrors(v.errors);
    setErrors([]);
    setBusy(true);
    try {
      const r = await post<{ volunteerId: string; token: string }>('/v1/volunteers', v.data);
      setIssued(r);
      signInVolunteer(r.volunteerId, r.token);
      setName('');
      setContact('');
    } catch (x) {
      setErrors([errorText(x)]);
    } finally {
      setBusy(false);
    }
  }
  if (issued) return <TokenReveal volunteerId={issued.volunteerId} token={issued.token} onDismiss={() => { setIssued(null); setOpen(false); }} />;
  return (
    <section className="card">
      <button className="font-semibold text-frost-700 underline" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide registration' : 'New volunteer? Register'}
      </button>
      {open && (
        <form onSubmit={submit} className="mt-3 animate-rise space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" id="vn"><input id="vn" className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Contact" id="vc"><input id="vc" className="input" value={contact} onChange={(e) => setContact(e.target.value)} /></Field>
          </div>
          <FormErrors errors={errors} />
          <button className="btn-primary" disabled={busy}>{busy && <Busy />}{busy ? 'Registering...' : 'Register'}</button>
        </form>
      )}
    </section>
  );
}
