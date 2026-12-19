import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { get } from '../api/client';
import { session, type VolunteerSession } from './session';

export type Role = 'coordinator' | 'volunteer' | 'public';
interface AuthValue {
  coordinator: boolean;
  volunteer: VolunteerSession | null;
  role: Role;
  /** Validates the key against GET /v1/dashboard; throws ApiError(401) if invalid. */
  signInCoordinator: (key: string) => Promise<void>;
  signInVolunteer: (id: string, token: string) => void;
  signOut: () => void;
  /** Called when an API call reports 401 for stored credentials. */
  dropVolunteer: () => void;
}

const Ctx = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [coordinator, setCoordinator] = useState(() => session.getCoordinatorKey() !== null);
  const [volunteer, setVolunteer] = useState<VolunteerSession | null>(() => session.getVolunteer());

  const signInCoordinator = useCallback(async (key: string) => {
    session.setCoordinatorKey(key.trim());
    try {
      await get('/v1/dashboard');
      setCoordinator(true);
    } catch (e) {
      session.clearCoordinatorKey();
      setCoordinator(false);
      throw e;
    }
  }, []);
  const signInVolunteer = useCallback((id: string, token: string) => {
    const v = { id: id.trim(), token: token.trim() };
    session.setVolunteer(v);
    setVolunteer(v);
  }, []);
  const signOut = useCallback(() => {
    session.clearCoordinatorKey();
    session.clearVolunteer();
    setCoordinator(false);
    setVolunteer(null);
  }, []);
  const dropVolunteer = useCallback(() => {
    session.clearVolunteer();
    setVolunteer(null);
  }, []);

  useEffect(() => {
    const h = () => {
      session.clearCoordinatorKey();
      setCoordinator(false);
    };
    window.addEventListener('wr:coordinator-invalid', h);
    return () => window.removeEventListener('wr:coordinator-invalid', h);
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      coordinator,
      volunteer,
      role: coordinator ? 'coordinator' : volunteer ? 'volunteer' : 'public',
      signInCoordinator,
      signInVolunteer,
      signOut,
      dropVolunteer,
    }),
    [coordinator, volunteer, signInCoordinator, signInVolunteer, signOut, dropVolunteer],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
