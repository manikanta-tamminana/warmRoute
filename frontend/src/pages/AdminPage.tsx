import { useState } from 'react';
import type { Volunteer } from '@warmroute/shared';
import { api, errorText, getAll, post } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/Toast';
import { Empty, ErrorState, fmtDate, PageHeader, RefreshButton, SignInPrompt, Skeleton } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import { TokenReveal } from './VolunteerPage';

export default function AdminPage() {
  const { coordinator } = useAuth();
  if (!coordinator)
    return (
      <div>
        <PageHeader title="Volunteers admin" />
        <SignInPrompt what="Volunteer management is coordinator-only." />
      </div>
    );
  return <AdminView />;
}

function AdminView() {
  const toast = useToast();
  const vols = useAsync(() => getAll<Volunteer>('/v1/volunteers'), []);
  const [issued, setIssued] = useState<{ volunteerId: string; token: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function replace(v: Volunteer) {
    if (!window.confirm(`Replace the token for ${v.name}? The old token stops working immediately.`)) return;
    setBusy(v.volunteerId);
    try {
      setIssued(await post<{ volunteerId: string; token: string }>(`/v1/volunteers/${v.volunteerId}/token`));
      vols.reload();
    } catch (e) {
      toast('error', errorText(e));
    } finally {
      setBusy(null);
    }
  }
  async function revoke(v: Volunteer) {
    if (!window.confirm(`Revoke the token for ${v.name}? They cannot act until a new token is issued.`)) return;
    setBusy(v.volunteerId);
    try {
      await api('DELETE', `/v1/volunteers/${v.volunteerId}/token`);
      toast('success', `Token revoked for ${v.name}`);
      vols.reload();
    } catch (e) {
      toast('error', errorText(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Volunteers admin" subtitle="Replace or revoke volunteer tokens.">
        <RefreshButton onClick={vols.reload} loading={vols.loading} />
      </PageHeader>
      {issued && <TokenReveal volunteerId={issued.volunteerId} token={issued.token} onDismiss={() => setIssued(null)} />}
      {vols.loading && !vols.data && <Skeleton />}
      {vols.error != null && <ErrorState error={vols.error} onRetry={vols.reload} />}
      {vols.data?.length === 0 && <Empty>No volunteers registered yet.</Empty>}
      <ul className="stagger space-y-3">
        {vols.data?.map((v) => (
          <li key={v.volunteerId} className="card card-hover flex flex-wrap items-center gap-3 text-sm">
            <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ice-100 text-base font-bold text-frost-700">
              {v.name.trim().charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-semibold text-frost-900">{v.name}</p>
              <p className="break-all text-slate-600">{v.contact ? `${v.contact} | ` : ''}<code>{v.volunteerId}</code> | registered {fmtDate(v.createdAt)}</p>
            </div>
            <span className={`badge ${v.hasActiveToken ? 'bg-emerald-100 text-emerald-900 ring-emerald-300' : 'bg-slate-200 text-slate-700 ring-slate-300'}`}>
              {v.hasActiveToken ? 'Token active' : 'No active token'}
            </span>
            <div className="ml-auto flex flex-wrap gap-2">
              <button className="btn-secondary" disabled={busy === v.volunteerId} onClick={() => replace(v)}>Replace token</button>
              <button className="btn-danger" disabled={busy === v.volunteerId || !v.hasActiveToken} onClick={() => revoke(v)}>Revoke</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
