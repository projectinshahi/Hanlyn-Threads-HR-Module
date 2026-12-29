import { Button, Field } from '../../components/index.js';
import { useApp } from '../../app/AppContext.jsx';
import { LoginAlert, LoginFrame } from './LoginFrame.jsx';
import { usePasswordForm } from './usePasswordForm.js';

/** Shown full screen while the user still has a temporary password. Calls onChanged() after PUT /profile/password succeeds. */
export function ChangePasswordPage({ onChanged }) {
  const { user, logout } = useApp(); const { submit, busy, errors, input } = usePasswordForm({ onChanged });
  return <LoginFrame><form noValidate onSubmit={submit}><div><span className="logo" style={{ marginBottom: 14 }}>MR</span><h1>Change your password</h1><p className="muted" style={{ margin: '6px 0 0' }}>Signed in as {user.email}</p></div>
    <LoginAlert tone="i">You signed in with a temporary password. Choose your own to continue.</LoginAlert>
    <input type="email" autoComplete="username" value={user.email} readOnly hidden />
    <Field label="Temporary password" error={errors.currentPassword}>{(p) => <input {...p} {...input('currentPassword')} autoFocus autoComplete="current-password" />}</Field>
    <Field label="New password" error={errors.newPassword}>{(p) => <input {...p} {...input('newPassword')} autoComplete="new-password" placeholder="Min 8 chars, 1 number, 1 symbol" />}</Field>
    <Field label="Confirm new password" error={errors.confirm}>{(p) => <input {...p} {...input('confirm')} autoComplete="new-password" />}</Field>
    <Button kind="pri" type="submit" style={{ height: 44 }} busy={busy}>Update password</Button>
    <button type="button" className="linkbtn" onClick={logout}>Sign out</button></form></LoginFrame>;
}
