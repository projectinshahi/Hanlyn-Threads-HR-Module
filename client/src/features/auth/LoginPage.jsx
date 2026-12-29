import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Checkbox, Field, Icon, toast } from '../../components/index.js';
import { api } from '../../lib/api.js';
import { LoginAlert, LoginFrame } from './LoginFrame.jsx';
import { useApi } from '../../lib/query.js';
import { rememberEmail, rememberedEmail } from './rememberedEmail.js';

/** message: why the user was signed out, or ''. Calls onSignedIn() after POST /auth/login succeeds. */
export function LoginPage({ message, onSignedIn }) {
  const [mode, setMode] = useState('login'); const [visited, setVisited] = useState(false);
  const go = (to) => { setVisited(true); setMode(to); };
  return <LoginFrame>{mode === 'forgot' ? <ForgotForm onBack={() => go('login')} /> : <LoginForm message={visited ? '' : message} onForgot={() => go('forgot')} onSignedIn={onSignedIn} />}</LoginFrame>;
}

function LoginForm({ message, onForgot, onSignedIn }) {
  const demo = useApi('/auth/login-info').data?.demo; const navigate = useNavigate();
  const [email, setEmail] = useState(rememberedEmail); const [password, setPassword] = useState(''); const [remember, setRemember] = useState(!!rememberedEmail());
  const [show, setShow] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState(null); const passwordBox = useRef(null); const emailBox = useRef(null);
  useEffect(() => { (emailBox.current.value ? passwordBox : emailBox).current.focus(); }, []);
  const fields = error?.fields || {};

  const submit = async (e) => {
    e.preventDefault();
    const missing = { ...(!email.trim() && { email: 'Enter your email or username' }), ...(!password && { password: 'Enter your password' }) };
    if (Object.keys(missing).length) { setError({ fields: missing }); (missing.email ? emailBox : passwordBox).current.focus(); return; }
    setBusy(true); setError(null);
    try {
      const { user } = await api.post('/auth/login', { email, password, remember });
      rememberEmail(remember ? user.email : null);
      if (message === 'You have been signed out.') navigate('/', { replace: true }); // after an expired session the page stays
      await onSignedIn();
      toast(`Welcome back, ${user.name}`);
    } catch (err) { setError(err); setPassword(''); setBusy(false); passwordBox.current?.focus(); }
  };
  return <form noValidate onSubmit={submit}><div><span className="logo" style={{ marginBottom: 14 }}>MR</span><h1>Sign in</h1><p className="muted" style={{ margin: '6px 0 0' }}>Attendance & Workforce Monitoring</p></div>
    {error?.message && !Object.keys(fields).length && <LoginAlert tone="e">{error.message}</LoginAlert>}{message && !error && <LoginAlert tone="i">{message}</LoginAlert>}
    <Field label="Email or username" error={fields.email}>{(p) => <input {...p} ref={emailBox} autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={demo ? 'admin@mrgarments.com' : 'name@mrgarments.com'} />}</Field>
    <Field label="Password" error={fields.password}>{(p) => <div className="pw"><input {...p} ref={passwordBox} type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /><button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}><Icon n={show ? 'eyeoff' : 'eye'} /></button></div>}</Field>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}><Checkbox label="Remember me" checked={remember} onChange={(e) => setRemember(e.target.checked)} /><button type="button" className="linkbtn" onClick={onForgot}>Forgot password?</button></div>
    <Button kind="pri" type="submit" style={{ height: 44 }} busy={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
    {demo && <div className="demo"><b>Demo access (prototype only)</b><br />Admin: <code>admin@mrgarments.com</code> / <code>Admin@123</code><br /><span className="muted">Other role logins are listed in User Management.</span></div>}</form>;
}

function ForgotForm({ onBack }) {
  const [email, setEmail] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [info, setInfo] = useState('');
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError(''); setInfo('');
    try { setInfo((await api.post('/auth/forgot-password', { email })).message); } catch (err) { setError(err.message); }
    setBusy(false);
  };
  return <form noValidate onSubmit={submit}><div><button type="button" className="back" onClick={onBack}><Icon n="back" />Back to sign in</button><h1>Reset your password</h1><p className="muted" style={{ margin: '6px 0 0' }}>Enter your work email and we’ll send a reset link.</p></div>
    {info && <LoginAlert tone="s">{info}</LoginAlert>}{error && <LoginAlert tone="e">{error}</LoginAlert>}
    <Field label="Email">{(p) => <input {...p} type="email" autoFocus autoComplete="email" placeholder="name@mrgarments.com" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
    <Button kind="pri" type="submit" style={{ height: 44 }} busy={busy}>{busy ? 'Sending…' : 'Send reset link'}</Button></form>;
}
