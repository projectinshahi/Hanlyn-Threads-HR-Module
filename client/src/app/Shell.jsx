import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, NavLink, matchPath, useLocation, useNavigate } from 'react-router-dom';
import { ROLES, fmtDate, fmtTime, pad } from '@mrg/shared';
import { Avatar, Button, Icon, Tag, toast, useModal } from '../components/index.js';
import { setTheme, useTheme } from '../lib/theme.js';
import { BellMenu } from '../features/notifications/BellMenu.jsx';
import { GlobalSearch } from '../features/search/GlobalSearch.jsx';
import { useApp, useNow } from './AppContext.jsx';
import { GROUPS, PAGES, canOpen } from './pages.js';
import { CrumbContext } from './crumb.js';

const COLLAPSED = 'mrg-sidebar-collapsed';
export const pageAt = (pathname) => PAGES.find((x) => matchPath({ path: x.path, end: true }, pathname));

export function Shell({ children }) {
  const app = useApp(); const modal = useModal(); const { pathname } = useLocation(); const page = pageAt(pathname);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED) === '1'); const [open, setOpen] = useState(false); const [crumb, setCrumb] = useState(null);
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [pathname]);
  useEffect(() => { document.title = `${(page?.parent && crumb) || page?.title || 'Page not found'} · MR Garments`; }, [page, crumb]);
  const toggle = () => { if (window.innerWidth <= 1024) setOpen(!open); else { localStorage.setItem(COLLAPSED, collapsed ? '0' : '1'); setCollapsed(!collapsed); } };
  const signOut = () => modal.confirm({ title: 'Sign out?', text: 'You will need to sign in again to access the dashboard.', okLabel: 'Sign out', danger: false, onOk: app.logout });
  const parent = page?.parent && PAGES.find((x) => x.path === page.parent);
  const crumbs = !page ? ['Page not found'] : parent ? [parent.group, parent.title, crumb || pathname.split('/').pop()] : [page.group, page.title];

  return <CrumbContext.Provider value={setCrumb}><div className={`shell${collapsed ? ' col' : ''}${open ? ' open' : ''}`}>
    <div className="scrim" onClick={() => setOpen(false)} />
    <aside className="side" aria-label="Main navigation"><div className="brand"><span className="logo">MR</span><div><b>MR Garments</b><span>Attendance & Workforce</span></div></div>
      <nav className="nav">{GROUPS.map((g) => { const items = PAGES.filter((x) => x.group === g && !x.parent && canOpen(x, app.can)); return items.length > 0 && <Fragment key={g}><h6>{g}</h6>{items.map((x) => <NavLink key={x.path} to={x.path} end title={x.title} className={x === page || x === parent ? 'on' : ''}><Icon n={x.icon} /><span>{x.title}</span>{x.path === '/notifications' && app.unreadNotifications > 0 && <span className="cnt">{app.unreadNotifications}</span>}</NavLink>)}</Fragment>; })}
        <a href="#logout" title="Logout" onClick={(e) => { e.preventDefault(); signOut(); }}><Icon n="out" /><span>Logout</span></a></nav>
      <div className="sidefoot"><div className="me"><Avatar name={app.user.name} size={34} /><div><b>{app.user.name}</b><span>{app.role}</span></div></div></div></aside>
    <div className="main">
      {app.preview && <div className="banner"><Icon n="eye" /><span>Previewing the app as <b>{app.preview}</b>{app.departmentScope ? ` (${app.departmentName(app.departmentScope)})` : ''}. Navigation and actions are limited to that role.</span><Button small onClick={() => app.previewAs(null)}>Exit preview</Button></div>}
      <header className="top"><button type="button" className="ibtn" onClick={toggle} aria-label="Toggle sidebar"><Icon n="menu" /></button>
        <div className="crumb" aria-label="Breadcrumb">{crumbs.map((c, i) => (i === crumbs.length - 1 ? <b key={i}>{c}</b> : <Fragment key={i}><span>{c}</span><Icon n="cr" /></Fragment>))}</div>
        <GlobalSearch /><Clock /><Refresh /><BellMenu /><UserMenu signOut={signOut} /></header>
      <main className="content">{children}</main></div>
  </div></CrumbContext.Provider>;
}

function Clock() { const n = useNow(); return <div className="clock"><span>{fmtDate(n.date)} · {fmtTime(n.minute)}</span><small>{n.demo ? `Demo clock · ${pad(new Date().getSeconds())}s` : 'India Standard Time'}</small></div>; }
function Refresh() {
  const { refresh } = useApp(); const n = useNow(); const [busy, setBusy] = useState(false);
  return <button type="button" className="ibtn" aria-label="Refresh data" title="Refresh" disabled={busy} onClick={async () => { setBusy(true); try { await refresh(); toast(`Data refreshed · ${fmtTime(n.minute)}`); } finally { setBusy(false); } }}><Icon n="ref" spin={busy} /></button>;
}

/** Closes a dropdown on outside click, Escape and navigation. */
export function useDropdown() {
  const ref = useRef(null); const [open, setOpen] = useState(false); const loc = useLocation();
  useEffect(() => setOpen(false), [loc]);
  useEffect(() => {
    if (!open) return undefined;
    const click = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); }; const key = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', click); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key); };
  }, [open]);
  return { ref, open, setOpen };
}

function UserMenu({ signOut }) {
  const app = useApp(); const { ref, open, setOpen } = useDropdown(); const theme = useTheme(); const go = useNavigate(); const line = <div style={{ borderTop: '1px solid var(--line2)', margin: '4px 0' }} />;
  const preview = async (r) => { setOpen(false); await app.previewAs(r); go('/'); };
  return <div className="pmenu" ref={ref}><button type="button" className="ibtn" aria-label="User menu" aria-expanded={open} style={{ width: 'auto', padding: '0 6px', gap: 6, display: 'flex' }} onClick={() => setOpen(!open)}><Avatar name={app.user.name} size={28} /><Icon n="cd" /></button>
    {open && <div className="dd" style={{ maxHeight: 'min(640px, 80vh)' }}><div style={{ padding: 10, display: 'flex', gap: 10, alignItems: 'center' }}><Avatar name={app.user.name} size={36} /><div><b>{app.user.name}</b><div className="muted sm">{app.user.email}</div><Tag>{app.user.role}</Tag></div></div>{line}
      <Link className="it" to="/profile"><Icon n="user" />My Profile</Link>{app.can('settings') && <Link className="it" to="/settings"><Icon n="set" />Settings</Link>}
      <div className="grp">Theme</div><div style={{ padding: '2px 10px 6px' }}><div className="seg">{[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => <button type="button" key={k} className={theme === k ? 'on' : ''} aria-pressed={theme === k} onClick={() => setTheme(k)}>{l}</button>)}</div></div>
      {app.user.role === 'Super Admin' && <><div className="grp">Preview as role</div>{ROLES.slice(1).map((r) => <button type="button" className="it" key={r} onClick={() => preview(r)}><Icon n="eye" />{r}</button>)}</>}
      {line}<button type="button" className="it" onClick={() => { setOpen(false); signOut(); }}><Icon n="out" />Logout</button></div>}</div>;
}
