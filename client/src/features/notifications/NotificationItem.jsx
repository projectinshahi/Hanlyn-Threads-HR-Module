import { useNavigate } from 'react-router-dom';
import { fmtStamp, fromFactory } from '@mrg/shared';
import { useNow } from '../../app/AppContext.jsx';
import { Icon } from '../../components/index.js';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/query.js';

export const LOOK = { 'Machine Offline': ['wifioff', 'red'], 'API Synchronisation Failed': ['plug', 'red'], 'Late Arrival': ['clock', 'orange'], 'Missing Punch': ['warn', 'orange'], 'Early Departure': ['out', 'orange'], 'Unusual Punch Activity': ['act', 'purple'], 'Data Synchronisation Completed': ['ok', 'green'] };

function ago(at, now) {
  const m = Math.max(0, Math.round((now - new Date(at)) / 60_000));
  return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`;
}

/** Opening a notification marks it as read and goes to its page. */
export function NotificationItem({ item: n, onOpen, style }) {
  const go = useNavigate(); const now = useNow(); const [icon, tone] = LOOK[n.category] || ['bell', 'blue'];
  const read = useAction(() => api.post(`/notifications/${n.id}/read`));
  const open = () => { if (!n.read) read.mutate(); onOpen?.(); go(n.link); };
  return <div className={`nitem ${n.read ? '' : 'unread'}`} style={style} role="button" tabIndex={0} onClick={open} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}>
    <span className={`ico t-${tone}`}><Icon n={icon} /></span><div style={{ flex: 1, minWidth: 0 }}><b>{n.title}</b><p>{n.body}</p><small className="muted">{n.category} · {fmtStamp(n.at)}</small></div>
    <time dateTime={n.at}>{ago(n.at, fromFactory(now.date, now.minute))}</time>{!n.read && <span className="udot" role="img" aria-label="Unread" />}</div>;
}
export const useReadAll = () => useAction(() => api.post('/notifications/read-all'), { success: 'All notifications marked as read' });
