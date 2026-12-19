import { NavLink, Route, Routes } from 'react-router-dom';
import { useState } from 'react';
import { useAuth } from './auth/AuthContext';
import AdminPage from './pages/AdminPage';
import AllocationPage from './pages/AllocationPage';
import DashboardPage from './pages/DashboardPage';
import DeliveriesPage from './pages/DeliveriesPage';
import InventoryPage from './pages/InventoryPage';
import RequestsPage from './pages/RequestsPage';
import SharedSignIn from './pages/SignInPage';
import SheltersPage from './pages/SheltersPage';
import VolunteerPage from './pages/VolunteerPage';

const links = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/inventory', label: 'Inventory' },
  { to: '/shelters', label: 'Shelters' },
  { to: '/requests', label: 'Requests' },
  { to: '/allocation', label: 'Allocation' },
  { to: '/deliveries', label: 'Deliveries' },
  { to: '/volunteer', label: 'Volunteer' },
  { to: '/admin', label: 'Volunteers admin' },
];

export default function App() {
  const { role, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:p-2">
        Skip to content
      </a>
      <header className="bg-frost-900 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <NavLink to="/" className="text-xl font-bold tracking-tight">
            Warm<span className="text-amber-500">Route</span>
          </NavLink>
          <div className="flex items-center gap-3">
            <span className="rounded-full bg-frost-700 px-3 py-1 text-xs font-semibold" aria-label={`Signed in as ${role}`}>
              {role === 'public' ? 'Public (not signed in)' : role === 'coordinator' ? 'Coordinator' : 'Volunteer'}
            </span>
            {role === 'public' ? (
              <NavLink to="/signin" className="rounded px-3 py-1 text-sm font-semibold ring-1 ring-ice-300 hover:bg-frost-700">
                Sign in
              </NavLink>
            ) : (
              <button onClick={signOut} className="rounded px-3 py-1 text-sm font-semibold ring-1 ring-ice-300 hover:bg-frost-700">
                Sign out
              </button>
            )}
            <button
              className="rounded px-2 py-1 ring-1 ring-ice-300 md:hidden"
              aria-expanded={open}
              aria-controls="main-nav"
              onClick={() => setOpen((o) => !o)}
            >
              Menu
            </button>
          </div>
        </div>
        <nav id="main-nav" aria-label="Main" className={`${open ? 'block' : 'hidden'} border-t border-frost-700 md:block`}>
          <ul className="mx-auto flex max-w-6xl flex-col px-2 md:flex-row md:flex-wrap">
            {links.map((l) => (
              <li key={l.to}>
                <NavLink
                  to={l.to}
                  end={l.end}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) =>
                    `block px-3 py-2 text-sm font-medium hover:bg-frost-700 ${isActive ? 'border-b-2 border-amber-500 text-white' : 'text-ice-200'}`
                  }
                >
                  {l.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-4 py-6">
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
          <Route path="*" element={<p>Page not found.</p>} />
        </Routes>
      </main>
    </div>
  );
}
