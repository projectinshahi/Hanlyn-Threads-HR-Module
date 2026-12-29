import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/AppContext.jsx';

/** One line per machine; opens the machine when the role may see it. columns: grid columns after the name. */
export function MachineRow({ machine, sub, columns = 'auto', children }) {
  const { can } = useApp(); const go = useNavigate(); const open = () => go(`/machines/${machine.id}`);
  const link = can('machines') ? { role: 'link', tabIndex: 0, onClick: open, onKeyDown: (e) => { if (e.key === 'Enter') open(); } } : {};
  return <div className="mrow" style={{ gridTemplateColumns: `minmax(0,1fr) ${columns}`, cursor: link.role ? 'pointer' : 'default' }} {...link}><div><b>{machine.name}</b><small>{sub}</small></div>{children}</div>;
}
