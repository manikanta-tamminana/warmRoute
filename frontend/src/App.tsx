import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { useState } from 'react';
import { useAuth } from './auth/AuthContext';
import { Icon, type IconName } from './components/icons';
import { Empty, PageHeader } from './components/ui';
import AdminPage from './pages/AdminPage';
import AllocationPage from './pages/AllocationPage';
import DashboardPage from './pages/DashboardPage';
import DeliveriesPage from './pages/DeliveriesPage';
import InventoryPage from './pages/InventoryPage';
import RequestsPage from './pages/RequestsPage';
import SharedSignIn from './pages/SignInPage';
import SheltersPage from './pages/SheltersPage';
import VolunteerPage from './pages/VolunteerPage';

const links: { to: string; label: string; icon: IconName; end?: boolean }[] = [
  { to: '/', label: 'Dashboard', icon: 'dashboard', end: true },
  { to: '/inventory', label: 'Inventory', icon: 'box' },
  { to: '/shelters', label: 'Shelters', icon: 'home' },
  { to: '/requests', label: 'Requests', icon: 'clipboard' },
  { to: '/allocation', label: 'Allocation', icon: 'split' },
  { to: '/deliveries', label: 'Deliveries', icon: 'truck' },
  { to: '/volunteer', label: 'Volunteer', icon: 'hand' },
  { to: '/admin', label: 'Volunteers admin', icon: 'users' },
];

const ringOnDark = 'focus-visible:ring-ice-300 focus-visible:ring-offset-frost-950';

export default function App() {
  const { role, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const roleLabel = role === 'public' ? 'Public (not signed in)' : role === 'coordinator' ? 'Coordinator' : 'Volunteer';
  const account = `rounded-lg px-3 py-1.5 text-sm font-semibold text-white ring-1 ring-white/30 transition-colors hover:bg-white/10 ${ringOnDark}`;
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:p-2">
        Skip to content
      </a>
      <header className="bg-gradient-to-b from-frost-900 to-frost-950 text-white md:fixed md:inset-y-0 md:left-0 md:z-30 md:flex md:w-56 md:flex-col md:overflow-y-auto">
        <div className="flex items-center justify-between gap-2 px-4 py-3 md:py-5">
          <NavLink to="/" className={`flex items-center gap-2.5 rounded-lg text-xl font-bold tracking-tight ${ringOnDark}`}>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-frost-950">
              <Icon name="truck" className="h-5 w-5" />
            </span>
            <span>Warm<span className="text-amber-500">Route</span></span>
          </NavLink>
          <button
            type="button"
            className={`flex items-center gap-1.5 md:hidden ${account}`}
            aria-expanded={open}
            aria-controls="main-nav"
            onClick={() => setOpen((o) => !o)}
          >
            <Icon name={open ? 'close' : 'menu'} />
            Menu
          </button>
        </div>
        <nav id="main-nav" aria-label="Main" className={`${open ? 'block animate-rise' : 'hidden'} border-t border-white/10 md:block md:flex-1 md:animate-none md:border-t-0`}>
          <ul className="flex flex-col gap-0.5 p-2">
            {links.map((l) => (
              <li key={l.to}>
                <NavLink
                  to={l.to}
                  end={l.end}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${ringOnDark} ${
                      isActive ? 'bg-white/10 text-white shadow-[inset_3px_0_0_#e08a00]' : 'text-ice-200 hover:bg-white/5 hover:text-white'
                    }`
                  }
                >
                  <Icon name={l.icon} className="h-[18px] w-[18px]" />
                  {l.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-4 py-2 md:flex-col md:items-stretch md:py-4">
          <span className="flex items-center gap-2 text-xs font-semibold text-ice-200" aria-label={`Signed in as ${role}`}>
            <span aria-hidden className={`h-2 w-2 rounded-full ${role === 'public' ? 'bg-slate-400' : 'bg-emerald-400'}`} />
            {roleLabel}
          </span>
          {role === 'public' ? (
            <NavLink to="/signin" onClick={() => setOpen(false)} className={`text-center ${account}`}>
              Sign in
            </NavLink>
          ) : (
            <button type="button" onClick={signOut} className={account}>
              Sign out
            </button>
          )}
        </div>
      </header>
      <main id="main" className="min-w-0 md:pl-56">
        <div key={pathname} className="mx-auto max-w-6xl animate-rise px-4 py-6 sm:px-6 lg:py-8">
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/signin" element={<SharedSignIn />} />
            <Route path="/inventory" element={<InventoryPage />} />
            <Route path="/shelters" element={<SheltersPage />} />
            <Route path="/requests" element={<RequestsPage />} />
            <Route path="/allocation" element={<AllocationPage />} />
            <Route path="/deliveries" element={<DeliveriesPage />} />
            <Route path="/volunteer" element={<VolunteerPage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route
              path="*"
              element={
                <>
                  <PageHeader title="Page not found" />
                  <Empty icon="pin">There is nothing at this address. Use the navigation to get back on route.</Empty>
                </>
              }
            />
          </Routes>
        </div>
      </main>
    </div>
  );
}
