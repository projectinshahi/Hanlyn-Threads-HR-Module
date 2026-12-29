import { Link } from 'react-router-dom';
import { useApp } from '../../app/AppContext.jsx';
import { useDropdown } from '../../app/Shell.jsx';
import { Button, Empty, Icon, Loaded } from '../../components/index.js';
import { useApi } from '../../lib/query.js';
import { NotificationItem, useReadAll } from './NotificationItem.jsx';

/** On a phone the bell is not at the edge, so the list is placed against the screen instead of the button. */
const place = () => (window.innerWidth <= 480 ? { position: 'fixed', top: 58, left: 8, right: 8, width: 'auto' } : { width: 'min(380px,92vw)' });

/** Bell with unread count, and a dropdown with the 6 newest notifications. */
export function BellMenu() {
  const { unreadNotifications: n, can } = useApp(); const { ref, open, setOpen } = useDropdown(); const close = () => setOpen(false);
  const list = useApi('/notifications', { limit: 6 }, { enabled: open }); const readAll = useReadAll();
  return <div className="pmenu" ref={ref}><button type="button" className="ibtn" aria-label={`Notifications, ${n} unread`} aria-expanded={open} onClick={() => setOpen(!open)}><Icon n="bell" />{n > 0 && <span className="dot">{n > 9 ? '9+' : n}</span>}</button>
    {open && <div className="dd" style={{ ...place(), padding: 0 }}><div style={{ display: 'flex', alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid var(--line2)' }}><b>Notifications</b><span className="muted sm" style={{ marginLeft: 6 }}>{n} unread</span>{n > 0 && <span style={{ marginLeft: 'auto' }}><Button small kind="ghost" onClick={() => { close(); readAll.mutate(); }}>Mark all read</Button></span>}</div>
      <Loaded query={list}>{({ rows }) => (rows.length ? rows.map((x) => <NotificationItem key={x.id} item={x} onOpen={close} />) : <Empty title="No notifications" />)}</Loaded>
      {can('notifications') && <Link to="/notifications" onClick={close} style={{ display: 'block', textAlign: 'center', padding: 10, fontWeight: 600 }}>View all notifications</Link>}</div>}</div>;
}
