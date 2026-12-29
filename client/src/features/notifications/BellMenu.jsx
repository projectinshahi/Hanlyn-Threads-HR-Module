import { Icon } from '../../components/index.js';
import { useApp } from '../../app/AppContext.jsx';
/** Part D. Bell with unread count, and a dropdown with the 6 newest notifications. useDropdown() is in app/Shell.jsx. */
export function BellMenu() { const { unreadNotifications: n } = useApp(); return <div className="pmenu"><button type="button" className="ibtn" aria-label={`Notifications, ${n} unread`}><Icon n="bell" />{n > 0 && <span className="dot">{n > 9 ? '9+' : n}</span>}</button></div>; }
