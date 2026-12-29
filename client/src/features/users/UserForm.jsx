import { useState } from 'react';
import { ROLES } from '@mrg/shared';
import { Button, Checkbox, Field, Modal, useModal } from '../../components/index.js';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/query.js';

/** Adds a user, or edits the given one. The server checks the input and answers with a message per field. */
export function UserForm({ user }) {
  const { departments, areas, role } = useApp(); const { close } = useModal();
  const [v, setV] = useState(() => (user ? { name: user.name, email: user.email, role: user.role, department: user.department || '', areas: user.areas, status: user.status } : { name: '', email: '', role: 'Read-only User', department: '', areas: [], status: 'Active', password: '' }));
  const save = useAction((body) => (user ? api.put(`/users/${user.id}`, body) : api.post('/users', body)), { success: 'User saved', onSuccess: close });
  const errors = save.error?.fields || {}; const input = (key) => ({ value: v[key], onChange: (e) => setV({ ...v, [key]: e.target.value }) });
  const toggleArea = (id) => setV({ ...v, areas: v.areas.includes(id) ? v.areas.filter((x) => x !== id) : [...v.areas, id] });
  const roles = role === 'Super Admin' ? ROLES : ROLES.filter((r) => r !== 'Super Admin');

  return <Modal title={user ? 'Edit user' : 'Add user'} onSubmit={() => save.mutate(v)} footer={<><Button onClick={close}>Cancel</Button><Button kind="pri" type="submit" icon="check" busy={save.isPending}>Save user</Button></>}><div className="fgrid">
    <Field label="Full name" required error={errors.name}>{(p) => <input {...p} {...input('name')} />}</Field>
    <Field label="Email" required error={errors.email}>{(p) => <input {...p} {...input('email')} type="email" />}</Field>
    <Field label="Role" error={errors.role}>{(p) => <select {...p} {...input('role')}>{roles.map((r) => <option key={r}>{r}</option>)}</select>}</Field>
    <Field label="Assigned department" error={errors.department}>{(p) => <select {...p} {...input('department')}><option value="">All departments</option>{departments.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}</select>}</Field>
    <div className="fld full" role="group" aria-label="Assigned areas"><label>Assigned areas</label><div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>{areas.map((a) => <Checkbox key={a.id} label={a.name} checked={v.areas.includes(a.id)} onChange={() => toggleArea(a.id)} />)}</div><span className="ferr">{errors.areas}</span></div>
    {!user && <Field label="Temporary password" required full error={errors.password}>{(p) => <input {...p} {...input('password')} type="password" autoComplete="new-password" placeholder="Min 8 chars, 1 number, 1 symbol" />}</Field>}
    <Field label="Status" error={errors.status}>{(p) => <select {...p} {...input('status')}><option>Active</option><option>Inactive</option></select>}</Field>
  </div></Modal>;
}
