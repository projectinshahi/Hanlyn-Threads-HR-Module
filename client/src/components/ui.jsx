/** Small building blocks. Markup and class names match the prototype. */
import { useId } from 'react';
import { ATTENDED, PRESENCE, DIRECTION_LABEL } from '@mrg/shared';
import { Icon } from './Icon.jsx';

export { Icon };
export const COLORS = { blue: '#2f63e8', green: '#16a34a', red: '#e5484d', orange: '#ea8a0c', purple: '#7c4ddb', grey: '#94a3b8', cyan: '#0891b2' };
const TONES = { Present: 'green', Late: 'orange', 'Half Day': 'blue', Absent: 'red', 'On Leave': 'purple', Incomplete: 'orange', 'Weekly Off': 'grey', Holiday: 'grey', 'Not Joined': 'grey',
  Online: 'green', Offline: 'red', 'Sync Error': 'orange', 'Sync Pending': 'blue', Disabled: 'grey', Active: 'green', Inactive: 'grey', Success: 'green', Failed: 'red', Partial: 'orange', Running: 'blue', Skipped: 'grey', Pending: 'orange', Reviewed: 'green',
  inside: 'green', outside: 'grey', verify: 'orange', 'Not Generated': 'grey', Draft: 'grey', Calculated: 'blue', 'Under Review': 'orange', Approved: 'green', Processed: 'purple', Paid: 'green', 'Needs Review': 'orange', 'Pending Review': 'orange', Rejected: 'red', 'Added to Payroll': 'purple', 'Pending Approval': 'orange', 'On Hold': 'orange', Upcoming: 'grey', 'Not configured': 'orange' };

export const Badge = ({ children, tone, plain }) => <span className={`bdg${plain ? ' nod' : ''} t-${tone || TONES[children] || 'grey'}`}>{children}</span>;
/** Day status of an attendance record. */
export const StatusBadge = ({ status }) => (status === 'Incomplete' ? <span className="bdg nod t-orange"><Icon n="warn" />Incomplete</span> : <Badge>{status}</Badge>);
export const PresenceBadge = ({ state }) => <Badge tone={TONES[state]}>{PRESENCE[state]}</Badge>;
/** direction: IN | OUT | PUNCH | UNKNOWN */
export const EventBadge = ({ direction }) => <span className={`ev ${{ PUNCH: 'P', UNKNOWN: 'Q' }[direction] || direction}`} title={direction === 'PUNCH' ? 'Internal checkpoint punch — does not change premises status' : direction === 'UNKNOWN' ? 'Device did not report IN/OUT' : undefined}>{DIRECTION_LABEL[direction]}</span>;
export const isAttended = (status) => ATTENDED.includes(status);
export const Tag = ({ children }) => <span className="tag">{children}</span>;

const AVATAR = ['#2f63e8', '#16a34a', '#7c4ddb', '#ea8a0c', '#0891b2', '#db2777', '#4f46e5', '#0d9488', '#b45309', '#64748b'];
export function Avatar({ name, size = 32 }) {
  let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) | 0;
  const initials = String(name || '?').split(' ').filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  return <span className="av" style={{ width: size, height: size, background: AVATAR[Math.abs(h) % AVATAR.length], fontSize: Math.round(size * 0.38) }}>{initials}</span>;
}
/** Avatar + name + second line. sub defaults to nothing. */
export const Person = ({ name, sub, size = 32 }) => <span className="who"><Avatar name={name} size={size} /><span><b>{name}</b>{sub != null && <small>{sub}</small>}</span></span>;

export const Tip = ({ text }) => <span className="tip" tabIndex={0} data-tip={text} aria-label={text}><Icon n="info" /></span>;
export const Button = ({ kind = '', small, icon, busy, children, className = '', ...p }) => <button type="button" {...p} disabled={p.disabled || busy} className={`btn ${kind}${small ? ' sm' : ''} ${className}`.trim()}>{(busy || icon) && <Icon n={busy ? 'load' : icon} spin={busy} />}{children}</button>;
/** Square, label-less button for table actions. label is read aloud and shown on hover. */
export const IconButton = ({ icon, label, ...p }) => <button type="button" className="btn sm ghost" title={label} aria-label={label} {...p} onClick={(e) => { e.stopPropagation(); p.onClick?.(e); }}><Icon n={icon} /></button>;

export const PageHead = ({ title, text, children }) => <div className="ph"><div><h1>{title}</h1>{text && <p>{text}</p>}</div>{children && <div className="acts">{children}</div>}</div>;
export const Card = ({ title, sub, right, raw, className = '', children, ...p }) => (
  <section className={`card ${className}`} {...p}>{title != null && <div className="hd"><h3>{title}</h3>{sub && <span className="sub">{sub}</span>}{right && <div className="r">{right}</div>}</div>}{raw ? children : <div className="bd">{children}</div>}</section>
);
/** tone: blue green orange red purple grey */
export const Note = ({ tone = 'blue', icon, className = '', children }) => <div className={`note t-${tone} ${className}`}><Icon n={icon || (tone === 'orange' ? 'warn' : tone === 'green' ? 'ok' : 'info')} /><div>{children}</div></div>;
export const Empty = ({ title, text, icon = 'search', children }) => <div className="empty"><Icon n={icon} /><b>{title}</b>{text}{children}</div>;
export const Loading = ({ text = 'Loading…' }) => <div className="loading" role="status"><Icon n="load" spin />{text}</div>;
export const ErrorBox = ({ error, retry }) => <div className="card"><Empty icon={error?.status === 403 ? 'lock' : 'warn'} title={error?.status === 403 ? 'You don’t have access to this' : 'This could not be loaded'} text={error?.message}>{retry && <div className="mt"><Button small icon="ref" onClick={retry}>Try again</Button></div>}</Empty></div>;
/** Shows loading and error states for a useApi() result, then calls children(data). */
export const Loaded = ({ query, children }) => (query.data !== undefined ? <div className={query.isPlaceholderData ? 'fetching' : undefined}>{children(query.data)}</div> : query.isError ? <ErrorBox error={query.error} retry={() => query.refetch()} /> : <Loading />);

export const Mini = ({ label, children, sub }) => <div className="mini"><span>{label}</span><b>{children}</b>{sub && <div className="muted sm">{sub}</div>}</div>;
/** rows: [[label, value], ...] */
export const KeyValues = ({ rows, className = '' }) => <dl className={`kv dl ${className}`}>{rows.map(([k, v]) => [<dt key={`${k}t`}>{k}</dt>, <dd key={`${k}d`}>{v}</dd>])}</dl>;

export function Kpi({ label, value, icon, tone = 'blue', tip, compare, compareTone, trend, onClick, small }) {
  const inner = <><div className="top1">{icon && <span className={`ico t-${tone}`}><Icon n={icon} /></span>}<span className="lbl">{label}</span>{tip && <Tip text={tip} />}</div><div className="row"><span className="val" style={small ? { fontSize: 22 } : undefined}>{value}</span>{trend?.length > 0 && <Spark values={trend} color={COLORS[tone]} />}</div>{compare && <span className={`cmp ${compareTone || ''}`}>{compare}</span>}</>;
  return onClick ? <button type="button" className="kpi" onClick={onClick} aria-label={`${label}: open details`}>{inner}</button> : <div className="kpi static">{inner}</div>;
}
export function Spark({ values, color }) {
  const W = 64; const H = 26; const max = Math.max(...values, 1); const w = W / values.length;
  return <svg className="spark" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">{values.map((v, i) => { const h = Math.max(2, (v / max) * H); return <rect key={i} x={i * w + 1} y={H - h} width={Math.max(1, w - 2)} height={h} rx="1.5" fill={color} opacity={i === values.length - 1 ? 1 : 0.35} />; })}</svg>;
}
export function Ring({ value, total, color = COLORS.green, label = 'inside' }) {
  const R = 86; const C = 2 * Math.PI * R; const p = total ? value / total : 0;
  return <div className="ring"><svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r={R} stroke="var(--grey-s)" strokeWidth="18" fill="none" /><circle cx="100" cy="100" r={R} stroke={color} strokeWidth="18" fill="none" strokeLinecap="round" strokeDasharray={`${C * p} ${C}`} /></svg><div className="c"><div><b>{value}</b><span>of {total} {label}<br />{Math.round(p * 100)}% occupancy</span></div></div></div>;
}
/** parts: [{ value: 0..100, color }] */
export const Bar = ({ parts, className = '' }) => <div className={`pbar ${className}`}>{parts.map((p, i) => <i key={i} style={{ width: `${p.value}%`, background: p.color }} />)}</div>;
export const Legend = ({ items, children }) => <div className="legend">{items.map(([label, color]) => <span key={label}><i style={{ background: color }} />{label}</span>)}{children}</div>;

/** items: [[key, label, count?], ...] */
export const Tabs = ({ items, value, onChange, style }) => <div className="tabs" role="tablist" style={style}>{items.map(([k, l, n]) => <button type="button" role="tab" aria-selected={k === value} key={k} className={k === value ? 'on' : ''} onClick={() => onChange(k)}>{l}{n != null && <span className="c">{n}</span>}</button>)}</div>;
export const Segmented = ({ items, value, onChange }) => <div className="seg">{items.map(([k, l]) => <button type="button" key={k} aria-pressed={k === value} className={k === value ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}</div>;

/** Label + input + error. children is a function receiving { id, className, 'aria-invalid' } */
export function Field({ label, required, error, hint, full, tip, children }) {
  const id = useId();
  return <div className={`fld${full ? ' full' : ''}`}><label htmlFor={id}>{label}{required && <span className="req"> *</span>}{tip && <Tip text={tip} />}</label>{children({ id, className: `inp${error ? ' err' : ''}`, 'aria-invalid': !!error || undefined, 'aria-describedby': error ? `${id}-e` : undefined })}{hint && <span className="muted sm">{hint}</span>}<span className="ferr" id={`${id}-e`}>{error}</span></div>;
}
export const Checkbox = ({ label, ...p }) => <label className="chk"><input type="checkbox" {...p} />{label}</label>;
