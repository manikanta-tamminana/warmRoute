import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, errorText } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Icon } from '../components/icons';
import { Busy, Field, Notice, PageHeader } from '../components/ui';
import { useToast } from '../components/Toast';

export default function SignInPage() {
  const { role, signInCoordinator, signInVolunteer } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const [key, setKey] = useState('');
  const [vid, setVid] = useState('');
  const [vtoken, setVtoken] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function coord(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await signInCoordinator(key);
      setKey('');
      toast('success', 'Signed in as coordinator');
      nav('/');
    } catch (x) {
      setErr(x instanceof ApiError && x.status === 401 ? 'That coordinator key was not accepted.' : errorText(x));
    } finally {
      setBusy(false);
    }
  }
  function vol(e: FormEvent) {
    e.preventDefault();
    signInVolunteer(vid, vtoken);
    setVtoken('');
    toast('success', 'Volunteer credentials saved for this tab. They are checked when you claim a delivery.');
    nav('/volunteer');
  }

  return (
    <div>
      <PageHeader title="Sign in" subtitle="Credentials are kept in this browser tab only (sessionStorage) and cleared on sign out." />
      <p className="mb-4 text-sm">Current role: <strong>{role}</strong></p>
      <div className="stagger grid gap-4 lg:grid-cols-2">
        <form onSubmit={coord} className="card space-y-3">
          <h2 className="section-title"><Icon name="lock" className="h-5 w-5 text-frost-500" />Coordinator</h2>
          <Field label="Coordinator key" id="ckey">
            <input id="ckey" className="input" type="password" autoComplete="off" required value={key} onChange={(e) => setKey(e.target.value)} />
          </Field>
          {err && <p role="alert" className="text-sm font-medium text-red-800">{err}</p>}
          <button className="btn-primary" disabled={busy || !key.trim()}>{busy && <Busy />}{busy ? 'Checking...' : 'Sign in as coordinator'}</button>
        </form>
        <form onSubmit={vol} className="card space-y-3">
          <h2 className="section-title"><Icon name="hand" className="h-5 w-5 text-frost-500" />Volunteer</h2>
          <Field label="Volunteer id" id="vid">
            <input id="vid" className="input" autoComplete="off" required value={vid} onChange={(e) => setVid(e.target.value)} />
          </Field>
          <Field label="Volunteer token" id="vtoken">
            <input id="vtoken" className="input" type="password" autoComplete="off" required value={vtoken} onChange={(e) => setVtoken(e.target.value)} />
          </Field>
          <button className="btn-primary" disabled={!vid.trim() || !vtoken.trim()}>Use these credentials</button>
          <Notice>No volunteer account yet? Register on the Volunteer page.</Notice>
        </form>
      </div>
    </div>
  );
}
