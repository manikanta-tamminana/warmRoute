// Credentials live in sessionStorage only (cleared when the tab closes). Never logged.
const COORD = 'wr.coordinatorKey';
const VOL = 'wr.volunteer';

export interface VolunteerSession {
  id: string;
  token: string;
}

export const session = {
  getCoordinatorKey: (): string | null => sessionStorage.getItem(COORD),
  setCoordinatorKey: (k: string) => sessionStorage.setItem(COORD, k),
  clearCoordinatorKey: () => sessionStorage.removeItem(COORD),
  getVolunteer: (): VolunteerSession | null => {
    const raw = sessionStorage.getItem(VOL);
    if (!raw) return null;
    try {
      const v = JSON.parse(raw) as VolunteerSession;
      return typeof v.id === 'string' && typeof v.token === 'string' ? v : null;
    } catch {
      return null;
    }
  },
  setVolunteer: (v: VolunteerSession) => sessionStorage.setItem(VOL, JSON.stringify(v)),
  clearVolunteer: () => sessionStorage.removeItem(VOL),
};
