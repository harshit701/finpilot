import { NavLink, Outlet } from 'react-router-dom';
import { EntryProvider, useEntry } from '../entry/EntryContext';

const ICONS = {
  home: '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  list: '<path d="M5 7h14M5 12h14M5 17h9"/>',
  upload: '<path d="M12 15V4M7 9l5-5 5 5M5 20h14"/>',
  book: '<path d="M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z"/>',
  goal: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
} as const;

function NavIcon({ name }: { name: keyof typeof ICONS }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}

const LEFT = [
  { to: '/', label: 'Home', icon: 'home' },
  { to: '/history', label: 'History', icon: 'list' },
] as const;

const RIGHT = [
  { to: '/import', label: 'Import', icon: 'upload' },
  { to: '/learn', label: 'Learn', icon: 'book' },
  { to: '/goals', label: 'Goals', icon: 'goal' },
] as const;

function Shell() {
  const { openEntry } = useEntry();
  const item = (n: (typeof LEFT)[number] | (typeof RIGHT)[number]) => (
    <NavLink key={n.to} to={n.to} end={n.to === '/'} aria-label={n.label}>
      <NavIcon name={n.icon} />
      <span>{n.label}</span>
    </NavLink>
  );

  return (
    <>
      <div className="app-main">
        <Outlet />
      </div>
      <nav className="nav" aria-label="Main">
        {LEFT.map(item)}
        <button type="button" className="plus" aria-label="Add an entry" onClick={openEntry}>
          +
        </button>
        {RIGHT.map(item)}
      </nav>
    </>
  );
}

export function AppShell() {
  return (
    <EntryProvider>
      <Shell />
    </EntryProvider>
  );
}
