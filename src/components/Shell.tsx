import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { isActive, Link, navigate, useLocation } from '../lib/router';
import { useDb, useStore } from '../lib/store';
import { LogoMark, Wordmark } from './Logo';
import {
  IconCheckpoint,
  IconChevronRight,
  IconChevronDown,
  IconWorkspace,
  IconMind,
  IconOverview,
  IconCalendarClock,
  IconPlanner,
  IconPlus,
  IconProgress,
  IconSearch,
  IconSettings,
  IconThoughts,
  IconTimer,
  IconPlay,
} from './icons';
import { Button, IconButton, Menu, cx, useConfirm, useToast } from './ui';
import { hasSampleData, withoutSample } from '../lib/data/sample';
import { QuickCapture } from './QuickCapture';
import { SearchDialog } from './SearchDialog';

interface ShellApi {
  openCapture: () => void;
  openSearch: () => void;
}
const ShellContext = createContext<ShellApi>({ openCapture: () => {}, openSearch: () => {} });
export const useShell = () => useContext(ShellContext);

/** The five primary destinations. Everything else is reached from these screens or the "More" menu. */
const NAV = [
  { to: '/', label: 'Today', icon: IconOverview },
  { to: '/workspaces', label: 'Workspaces', icon: IconWorkspace },
  { to: '/focus', label: 'Focus', icon: IconTimer },
  { to: '/planner', label: 'Planner', icon: IconPlanner },
  { to: '/reset', label: 'Mind reset', icon: IconMind },
];

/** Secondary destinations, in one menu on every screen size. */
const MORE = [
  { to: '/checkpoints', label: 'Saved places', icon: IconCheckpoint },
  { to: '/thoughts', label: 'Parked thoughts', icon: IconThoughts },
  { to: '/catch-up', label: 'Plans changed? Catch up', icon: IconCalendarClock },
  { to: '/progress', label: 'Progress', icon: IconProgress },
  { to: '/settings', label: 'Settings', icon: IconSettings },
];

export function Shell({ children }: { children: ReactNode }) {
  const { path } = useLocation();
  const db = useDb();
  const [captureOpen, setCaptureOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const sessionLive = !!db.activeSession;

  // Global shortcuts: "/" search, "n" capture a thought. Ignored while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
      if (e.key === '/') {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setCaptureOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Move focus to the main region on navigation so screen readers announce the new page.
  useEffect(() => {
    const main = document.getElementById('main');
    const scroller = document.querySelector('.canvas__scroll');
    scroller?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
    main?.focus({ preventScroll: true });
  }, [path]);

  const api: ShellApi = { openCapture: () => setCaptureOpen(true), openSearch: () => setSearchOpen(true) };
  const inboxCount = db.thoughts.filter((t) => t.status === 'inbox').length;

  return (
    <ShellContext.Provider value={api}>
      <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>
        Skip to content
      </a>
      <div className="app">
        <div className="frame">
          <nav className="rail" aria-label="Main">
            <Link to="/" className="rail__logo" aria-label="RESTART home">
              <LogoMark size={26} />
            </Link>
            <div className="rail__nav">
              {NAV.map((n) => (
                <Link key={n.to} to={n.to} className="rail__item" aria-current={isActive(n.to, path) ? 'page' : undefined} aria-label={n.label}>
                  <n.icon size={20} aria-hidden="true" />
                  <span className="rail__label" aria-hidden="true">{n.label}</span>
                  {n.to === '/focus' && sessionLive && <span className="rail__dot" aria-hidden="true" />}
                </Link>
              ))}
            </div>
            <div className="rail__bottom">
              <Link to="/thoughts" className="rail__item" aria-current={isActive('/thoughts', path) ? 'page' : undefined} aria-label="Parked thoughts">
                <IconThoughts size={20} aria-hidden="true" />
                <span className="rail__label" aria-hidden="true">Parked thoughts</span>
                {inboxCount > 0 && <span className="rail__dot" aria-hidden="true" />}
              </Link>
              <Link to="/settings" className="rail__item" aria-current={isActive('/settings', path) ? 'page' : undefined} aria-label="Settings">
                <IconSettings size={20} aria-hidden="true" />
                <span className="rail__label" aria-hidden="true">Settings</span>
              </Link>
            </div>
          </nav>

          <div className="canvas">
            <header className="mobilebar">
              <Link to="/" className="mobilebar__brand" aria-label="RESTART home">
                <span className="tile tile--sm" style={{ background: 'var(--cream)' }}>
                  <LogoMark size={20} />
                </span>
                <Wordmark />
              </Link>
              <IconButton label="Search" onClick={api.openSearch}>
                <IconSearch aria-hidden="true" />
              </IconButton>
              <IconButton label="Capture a thought" onClick={api.openCapture}>
                <IconPlus aria-hidden="true" />
              </IconButton>
              <Menu label="More" items={MORE.map((m) => ({ label: m.label, icon: <m.icon />, onSelect: () => navigate(m.to) }))} />
            </header>
            <div className="canvas__scroll">
              <SampleBanner />
              <main id="main" tabIndex={-1} style={{ outline: 'none' }}>
                {children}
              </main>
            </div>
          </div>
        </div>

        <nav className="tabbar" aria-label="Main">
          <TabItem to="/" label="Today" icon={<IconOverview size={20} />} path={path} />
          <TabItem to="/workspaces" label="Workspaces" icon={<IconWorkspace size={20} />} path={path} />
          <Link to="/focus" className="tabbar__focus" aria-label={sessionLive ? 'Focus session (in progress)' : 'Start focusing'} aria-current={isActive('/focus', path) ? 'page' : undefined}>
            <IconPlay size={22} aria-hidden="true" />
            {sessionLive && <span className="rail__dot" aria-hidden="true" />}
          </Link>
          <TabItem to="/planner" label="Planner" icon={<IconPlanner size={20} />} path={path} />
          <TabItem to="/reset" label="Mind reset" icon={<IconMind size={20} />} path={path} />
        </nav>
      </div>

      <QuickCapture open={captureOpen} onClose={() => setCaptureOpen(false)} />
      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
    </ShellContext.Provider>
  );
}

/** Shown on every screen while sample records exist, so example data is never mistaken for the person's own. */
function SampleBanner() {
  const db = useDb();
  const store = useStore();
  const confirm = useConfirm();
  const toast = useToast();
  if (!hasSampleData(db)) return null;
  const remove = async () => {
    const ok = await confirm({ title: 'Remove sample data?', body: 'The sample workspaces, tasks, saved places and plans are removed. Anything you created yourself stays.', confirmLabel: 'Remove sample data' });
    if (!ok) return;
    store.update(withoutSample);
    toast.show('Sample data removed');
  };
  return (
    <div className="sample-banner" role="note">
      <p><strong>Sample data.</strong> You are looking at example records, not your own work.</p>
      <Button variant="outline" size="sm" onClick={remove}>Remove sample data</Button>
    </div>
  );
}

function TabItem({ to, label, icon, path }: { to: string; label: string; icon: ReactNode; path: string }) {
  return (
    <Link to={to} className="tabbar__item" aria-current={isActive(to, path) ? 'page' : undefined}>
      <span aria-hidden="true">{icon}</span>
      {label}
    </Link>
  );
}

/** Page frame: title row with the global actions on the right, as in the reference. */
export function Page({
  title,
  eyebrow,
  lead,
  actions,
  breadcrumbs,
  children,
  className,
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  lead?: ReactNode;
  actions?: ReactNode;
  breadcrumbs?: Array<{ label: string; to?: string }>;
  children: ReactNode;
  className?: string;
}) {
  const db = useDb();
  const { openSearch, openCapture } = useShell();
  const name = db.preferences.displayName.trim();
  const initials = name ? name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase() : 'You';
  const inboxCount = db.thoughts.filter((t) => t.status === 'inbox').length;

  useEffect(() => {
    document.title = typeof title === 'string' ? `${title}, RESTART` : 'RESTART';
  }, [title]);

  return (
    <div className={cx('page', className)}>
      {breadcrumbs && (
        <nav aria-label="Breadcrumb" className="breadcrumbs">
          {breadcrumbs.map((b, i) => (
            <span key={i} className="row gap-2">
              {b.to ? <Link to={b.to}>{b.label}</Link> : <span aria-current="page">{b.label}</span>}
              {i < breadcrumbs.length - 1 && <IconChevronRight size={12} className="breadcrumbs__sep" aria-hidden="true" />}
            </span>
          ))}
        </nav>
      )}
      <div className="page__head">
        <div className="page__titles">
          {eyebrow && <div className="page__eyebrow">{eyebrow}</div>}
          <h1>{title}</h1>
          {lead && <p className="page__lead">{lead}</p>}
        </div>
        {actions && <div className="row gap-2 wrap" style={{ justifyContent: 'flex-end' }}>{actions}</div>}
        <div className="page__global">
          <IconButton label="Search (/)" onClick={openSearch}>
            <IconSearch aria-hidden="true" />
          </IconButton>
          <IconButton label="Capture a thought (N)" onClick={openCapture}>
            <IconThoughts aria-hidden="true" />
            {inboxCount > 0 && <span className="icon-btn__badge" aria-hidden="true">{inboxCount > 9 ? '9+' : inboxCount}</span>}
          </IconButton>
          <Menu
            label="More"
            triggerClassName="user-pill"
            trigger={
              <>
                <span className="avatar" aria-hidden="true">{initials === 'You' ? 'Y' : initials}</span>
                <span>{name || 'Your profile'}</span>
                <IconChevronDown size={14} aria-hidden="true" />
              </>
            }
            items={MORE.map((m, i) => ({ label: m.label, icon: <m.icon />, onSelect: () => navigate(m.to), separatorBefore: i === MORE.length - 1 }))}
          />
        </div>
      </div>
      {children}
    </div>
  );
}
