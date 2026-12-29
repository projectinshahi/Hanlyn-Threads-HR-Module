import { fmtStamp } from '@mrg/shared';
import { Avatar, Button, Card, Empty, Field, KeyValues, Loaded, PageHead, Tag } from '../../components/index.js';
import { useApp } from '../../app/AppContext.jsx';
import { useApi } from '../../lib/query.js';
import { rememberedEmail } from '../auth/rememberedEmail.js';
import { usePasswordForm } from '../auth/usePasswordForm.js';

export default function ProfilePage() {
  const { departmentName } = useApp(); const profile = useApi('/profile');
  return <><PageHead title="My Profile" text="Your account details and password." />
    <Loaded query={profile}>{({ user, activity }) => <><div className="grid g2">
      <Card title="Account"><div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 16 }}><Avatar name={user.name} size={52} /><div style={{ minWidth: 0, overflowWrap: 'anywhere' }}><b style={{ fontSize: 17 }}>{user.name}</b><div className="muted">{user.email}</div></div></div>
        <KeyValues rows={[['Role', user.role], ['Department scope', user.department ? departmentName(user.department) : 'All departments'], ['Last login', fmtStamp(user.lastLoginAt)], ['Session', rememberedEmail() === user.email ? 'Remembered on this device' : 'Ends when the browser closes']]} /></Card>
      <PasswordCard /></div>
      <Card title="My recent activity" raw className="mt">{activity.length ? <div className="tw"><table className="t"><tbody>{activity.map((a) => <tr key={a.id}><td><Tag>{a.action}</Tag></td><td>{a.description}</td><td className="nw muted">{fmtStamp(a.at)}</td></tr>)}</tbody></table></div> : <Empty title="No activity yet" />}</Card></>}</Loaded></>;
}

function PasswordCard() {
  const { submit, busy, errors, input } = usePasswordForm();
  return <Card title="Change password"><form className="fgrid" noValidate onSubmit={submit}>
    <Field label="Current password" full error={errors.currentPassword}>{(p) => <input {...p} {...input('currentPassword')} autoComplete="current-password" />}</Field>
    <Field label="New password" error={errors.newPassword}>{(p) => <input {...p} {...input('newPassword')} autoComplete="new-password" />}</Field>
    <Field label="Confirm new password" error={errors.confirm}>{(p) => <input {...p} {...input('confirm')} autoComplete="new-password" />}</Field>
    <div className="fld"><Button kind="pri" type="submit" busy={busy}>Update password</Button></div></form></Card>;
}
