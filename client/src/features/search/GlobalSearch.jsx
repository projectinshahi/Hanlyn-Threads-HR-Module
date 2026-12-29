import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar, Icon, useModal } from '../../components/index.js';
import { useApi } from '../../lib/query.js';
import { DayModal } from '../attendance/DayModal.jsx';

const LOOK = { day: ['clip', 'blue'], department: ['bld', 'purple'], machine: ['mach', 'green'], date: ['cal', 'orange'] };

/** Header search. "/" focuses it; arrows and Enter pick a result; Escape closes the list. */
export function GlobalSearch() {
  const go = useNavigate(); const modal = useModal(); const box = useRef(null); const input = useRef(null); const list = useId();
  const [text, setText] = useState(''); const [asked, setAsked] = useState(''); const [open, setOpen] = useState(false); const [chosen, setAt] = useState(0); const [enter, setEnter] = useState(false);
  const q = text.trim();
  useEffect(() => { const t = setTimeout(() => setAsked(q), 150); return () => clearTimeout(t); }, [q]);

  // Each text has its own cache entry, so a slow answer to older text can never replace a newer one.
  const found = useApi('/search', { q: asked }, { enabled: !!asked }); const ready = asked === q && !found.isPlaceholderData && !!found.data;
  const groups = found.data?.groups || []; const items = groups.flatMap((g) => g.items); const at = Math.max(0, Math.min(chosen, items.length - 1));

  const pick = (item) => {
    setOpen(false); setText(''); setEnter(false); input.current.blur();
    if (item.kind === 'day') modal.open(<DayModal employeeId={item.id} date={item.date} />); else go(item.link);
  };
  // Enter pressed before the answer arrived: wait for it instead of opening an outdated result.
  useEffect(() => { if (enter && ready) { setEnter(false); if (items[at]) pick(items[at]); } });
  useEffect(() => {
    const click = (e) => { if (!box.current.contains(e.target)) setOpen(false); };
    const slash = (e) => { if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.('input,textarea,select,[contenteditable],[role=dialog]')) { e.preventDefault(); input.current.focus(); } };
    document.addEventListener('mousedown', click); document.addEventListener('keydown', slash);
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', slash); };
  }, []);

  const key = (e) => {
    if (e.key === 'Escape') { setOpen(false); setEnter(false); }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) { e.preventDefault(); setOpen(true); setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length); }
    if (e.key === 'Enter' && q) { e.preventDefault(); setOpen(true); setEnter(true); }
  };
  const shown = open && !!q && (found.data || found.isError); let i = -1;
  return <div className="gsearch" ref={box}><Icon n="search" />
    <input ref={input} placeholder="Search employees, IDs, machines…" aria-label="Global search" autoComplete="off" maxLength={100} role="combobox" aria-expanded={!!shown} aria-controls={list} aria-activedescendant={shown && items.length ? `${list}-${at}` : undefined}
      value={text} onChange={(e) => { setText(e.target.value); setOpen(true); setAt(0); setEnter(false); }} onFocus={() => setOpen(true)} onKeyDown={key} />
    {shown && <div className="dd" role="listbox" id={list} style={{ minWidth: 'min(300px, 78vw)' }}>
      {found.isError ? <div className="empty" style={{ padding: 22 }}><Icon n="warn" /><b>Search is not available</b>{found.error.message}</div>
        : items.length ? groups.map((g) => <div key={g.label} role="group" aria-label={g.label}><div className="grp">{g.label}</div>{g.items.map((item) => { const n = ++i; return <Result key={`${item.kind}${item.id}`} id={`${list}-${n}`} item={item} on={n === at} pick={() => pick(item)} />; })}</div>)
          : ready && <div className="empty" style={{ padding: 22 }}><Icon n="search" /><b>No results for “{q}”</b>Try a name, employee ID (MRG-EMP-001), machine ID or department.</div>}
    </div>}</div>;
}

function Result({ id, item, on, pick }) {
  const row = useRef(null); const [icon, tone] = LOOK[item.kind] || [];
  useEffect(() => { if (on) row.current.scrollIntoView?.({ block: 'nearest' }); }, [on]);
  return <button type="button" ref={row} id={id} className={`it${on ? ' hl' : ''}`} role="option" aria-selected={on} tabIndex={-1} onClick={pick}>
    {item.kind === 'employee' ? <Avatar name={item.title} size={28} /> : <span className={`ico ico-sq t-${tone}`}><Icon n={icon} /></span>}<span><b>{item.title}</b><small>{item.subtitle}</small></span></button>;
}
