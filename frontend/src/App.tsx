import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from './auth/AuthContext';
import { Icon, type IconName } from './components/icons';
import { Empty, PageHeader } from './components/ui';
import AdminPage from './pages/AdminPage';
import AllocationPage from './pages/AllocationPage';
import AuditPage from './pages/AuditPage';
import DashboardPage from './pages/DashboardPage';
import DeliveriesPage from './pages/DeliveriesPage';
import DonationsPage from './pages/DonationsPage';
import InventoryPage from './pages/InventoryPage';
import RequestsPage from './pages/RequestsPage';
import SharedSignIn from './pages/SignInPage';
import SheltersPage from './pages/SheltersPage';
import VolunteerPage from './pages/VolunteerPage';

interface NavItem { to: string; label: string; icon: IconName; end?: boolean }
const groups: { title: string; items: NavItem[] }[] = [
  { title: 'Overview', items: [{ to: '/', label: 'Dashboard', icon: 'dashboard', end: true }] },
  {
    title: 'Resource management',
    items: [
      { to: '/donations', label: 'Donations', icon: 'gift' },
      { to: '/inventory', label: 'Inventory', icon: 'box' },
    ],
  },
  {
    title: 'Relief operations',
    items: [
      { to: '/shelters', label: 'Shelters', icon: 'home' },
      { to: '/requests', label: 'Requests', icon: 'clipboard' },
      { to: '/allocation', label: 'Allocations', icon: 'split' },
      { to: '/deliveries', label: 'Deliveries', icon: 'truck' },
    ],
  },
  {
    title: 'System',
    items: [
      { to: '/volunteer', label: 'Volunteer', icon: 'hand' },
      { to: '/admin', label: 'Volunteers admin', icon: 'users' },
      { to: '/audit', label: 'Audit History', icon: 'history' },
    ],
  },
];

/** Breadcrumb trail for the top bar: group title and page label, taken from the navigation itself. */
function trail(pathname: string): string[] {
  for (const g of groups) for (const i of g.items) if (i.end ? pathname === i.to : pathname.startsWith(i.to)) return g.title === 'Overview' ? [i.label] : [g.title, i.label];
  return pathname === '/signin' ? ['Account', 'Sign in'] : ['Not found'];
}

const ringOnDark = 'focus-visible:ring-frost-500 focus-visible:ring-offset-frost-950';

function Logo() {
  return (
    <NavLink to="/" className={`flex items-center gap-2.5 rounded-lg text-lg font-bold tracking-tight text-white ${ringOnDark}`}>
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-terra-500 text-frost-950">
        <Icon name="truck" className="h-5 w-5" />
      </span>
      <span>Warm<span className="text-terra-500">Route</span></span>
    </NavLink>
  );
}

export default function App() {
  const { role, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const roleLabel = role === 'public' ? 'Public (not signed in)' : role === 'coordinator' ? 'Coordinator' : 'Volunteer';
  const crumbs = trail(pathname);
  const account = `rounded-lg px-3 py-1.5 text-sm font-semibold text-white ring-1 ring-white/25 transition-colors hover:bg-white/10 ${ringOnDark}`;

  // The drawer is closed by navigation, Escape and the backdrop.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[60] focus:rounded focus:bg-white focus:p-2">
        Skip to content
      </a>

      {/* Phone and small tablet: top bar with a Menu button that opens the navigation drawer. */}
      <div className="sticky top-0 z-30 flex items-center justify-between gap-2 bg-frost-950 px-4 py-2.5 md:hidden">
        <Logo />
        <button type="button" className={`flex items-center gap-1.5 ${account}`} aria-expanded={open} aria-controls="main-nav" onClick={() => setOpen(true)}>
          <Icon name="menu" />
          Menu
        </button>
      </div>
      {open && <div aria-hidden className="fixed inset-0 z-40 bg-frost-950/60 md:hidden" onClick={() => setOpen(false)} />}

      <aside
        className={`${open ? 'fixed inset-y-0 left-0 z-50 flex w-72 animate-drawer' : 'hidden'} flex-col overflow-y-auto bg-frost-950 text-white md:fixed md:inset-y-0 md:left-0 md:z-30 md:flex md:w-60 md:animate-none`}
      >
        <div className="flex items-center justify-between px-4 py-4 md:py-5">
          <Logo />
          <button type="button" className={`md:hidden ${account}`} aria-label="Close menu" onClick={() => setOpen(false)}>
            <Icon name="close" />
          </button>
        </div>
        <nav id="main-nav" aria-label="Main" className="flex-1 px-2.5 pb-3">
          {groups.map((g) => (
            <div key={g.title} className="mt-4 first:mt-1">
              <p className="eyebrow px-3 pb-1.5 text-[0.68rem] text-ice-300/70">{g.title}</p>
              <ul className="flex flex-col gap-0.5">
                {g.items.map((l) => (
                  <li key={l.to}>
                    <NavLink
                      to={l.to}
                      end={l.end}
                      className={({ isActive }) =>
                        `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${ringOnDark} ${
                          isActive ? 'bg-frost-600/25 text-white shadow-[inset_3px_0_0_#D88B65]' : 'text-ice-300 hover:bg-white/5 hover:text-white'
                        }`
                      }
                    >
                      <Icon name={l.icon} className="h-[18px] w-[18px]" />
                      {l.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-4 py-4 md:flex-col md:items-stretch">
          <span className="flex items-center gap-2 text-xs font-semibold text-ice-300" aria-label={`Signed in as ${role}`}>
            <span aria-hidden className={`h-2 w-2 rounded-full ${role === 'public' ? 'bg-slate-400' : 'bg-emerald-400'}`} />
            {roleLabel}
          </span>
          {role === 'public' ? (
            <NavLink to="/signin" className={`text-center ${account}`}>
              Sign in
            </NavLink>
          ) : (
            <button type="button" onClick={signOut} className={account}>
              Sign out
            </button>
          )}
        </div>
      </aside>

      <div className="min-w-0 md:pl-60">
        {/* Desktop top bar: where you are, and who you are. Page titles stay in each page's own heading. */}
        <header className="sticky top-0 z-20 hidden h-14 items-center justify-between gap-4 border-b border-ice-200 bg-white/90 px-6 backdrop-blur md:flex">
          <ol aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm text-slate-600">
            <li>WarmRoute</li>
            {crumbs.map((c, i) => (
              <li key={c} className="flex items-center gap-1.5" aria-current={i === crumbs.length - 1 ? 'page' : undefined}>
                <Icon name="chevron" className="h-3.5 w-3.5 text-slate-400" />
                <span className={i === crumbs.length - 1 ? 'font-semibold text-frost-900' : ''}>{c}</span>
              </li>
            ))}
          </ol>
          <span className="flex items-center gap-2 rounded-full border border-ice-200 bg-ice-50 py-1 pl-1 pr-3 text-xs font-semibold text-frost-900">
            <span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full bg-frost-600 text-white">
              <Icon name={role === 'public' ? 'user' : role === 'coordinator' ? 'lock' : 'hand'} className="h-3.5 w-3.5" />
            </span>
            {roleLabel}
          </span>
        </header>
        <main id="main" className="min-w-0">
          <div key={pathname} className="mx-auto max-w-6xl animate-rise px-4 py-6 sm:px-6 lg:py-8">
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/signin" element={<SharedSignIn />} />
              <Route path="/donations" element={<DonationsPage />} />
              <Route path="/inventory" element={<InventoryPage />} />
              <Route path="/shelters" element={<SheltersPage />} />
              <Route path="/requests" element={<RequestsPage />} />
              <Route path="/allocation" element={<AllocationPage />} />
              <Route path="/deliveries" element={<DeliveriesPage />} />
              <Route path="/volunteer" element={<VolunteerPage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="/audit" element={<AuditPage />} />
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
    </div>
  );
}
