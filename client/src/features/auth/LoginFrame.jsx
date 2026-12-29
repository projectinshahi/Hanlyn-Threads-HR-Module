import { Icon } from '../../components/index.js';
import { useApi } from '../../lib/query.js';

/** The two-column sign-in layout with the artwork on the left. children: the form. */
export function LoginFrame({ children }) {
  const info = useApi('/auth/login-info').data; const demo = info?.demo;
  return <div className="login"><div className="lside"><div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><span className="logo" style={{ background: '#fff', color: '#0f1b33' }}>MR</span><div><b style={{ fontSize: 16 }}>MR Garments</b><div style={{ color: '#a9b7d4', fontSize: 12.5 }}>Attendance & Workforce Monitoring</div></div></div>
    <h2>Every gate punch, in one place.</h2><p>All punch machines across the premises, consolidated into one live view of who is in, who is out, and how the day is going.</p>
    {demo && <div className="lvis" aria-hidden="true"><div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}><b style={{ fontSize: 13 }}>Live office presence</b><span className="live" style={{ color: '#6fdc98' }}><i />Live</span></div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10 }}><b style={{ fontSize: 40, letterSpacing: '-.03em' }}>{info.inside}</b><span style={{ color: '#a9b7d4' }}>of {info.total} inside now</span></div>
      <div className="pbar" style={{ background: '#22355f', marginBottom: 12 }}><i style={{ width: `${info.total ? (info.inside / info.total) * 100 : 0}%`, background: '#4ade80' }} /></div>
      {info.machines.map((m) => <div className="r" key={m.name}><span>{m.name}</span><span>{m.status}</span></div>)}</div>}
    <p style={{ fontSize: 12, color: '#7f8fb3', marginTop: demo ? undefined : 'auto' }}>{demo ? 'Prototype · demo data · © MR Garments' : '© MR Garments'}</p></div>
    <div className="lform">{children}</div></div>;
}
/** tone: e error, i information, s success */
export const LoginAlert = ({ tone, children }) => <div className={`alert ${tone}`} role={tone === 'e' ? 'alert' : 'status'}><Icon n={{ e: 'warn', i: 'info', s: 'ok' }[tone]} /><span>{children}</span></div>;
