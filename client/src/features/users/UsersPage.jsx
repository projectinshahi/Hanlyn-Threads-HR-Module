import { fmtStamp } from '@mrg/shared';
import { Badge, Button, Card, IconButton, Loaded, PageHead, Person, SearchInput, Table, Tabs, useModal } from '../../components/index.js';
import { Modal } from '../../components/Modal.jsx';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/query.js';
import { matches, useFilters } from '../../lib/useFilters.js';
import { PermissionMatrix } from './PermissionMatrix.jsx';
import { UserForm } from './UserForm.jsx';

export default function UsersPage() {
  const { can } = useApp(); const modal = useModal(); const [f, setF] = useFilters({ tab: 'users', q: '' }); const perms = f.tab === 'perms';
  return <><PageHead title="User Management" text="Who can sign in, what role they have, and what each role can see.">{!perms && can('users', 'edit') && <Button kind="pri" icon="plus" onClick={() => modal.open(<UserForm />)}>Add User</Button>}</PageHead>
    <Tabs items={[['users', 'Users'], ['perms', 'Roles & Permissions']]} value={perms ? 'perms' : 'users'} onChange={(tab) => setF({ tab })} />
    {perms ? <PermissionMatrix /> : <UserList q={f.q} onSearch={(q) => setF({ q })} />}</>;
}

function UserList({ q, onSearch }) {
  const { can, role, user: me, departmentName, areaName } = useApp(); const modal = useModal(); const list = useApi('/users');
  const setStatus = useAction(({ id, status }) => api.patch(`/users/${id}/status`, { status }), { success: 'User updated' });
  const reset = useAction((u) => api.post(`/users/${u.id}/reset-password`), { onSuccess: ({ temporaryPassword }, u) => modal.open(<TemporaryPassword name={u.name} password={temporaryPassword} />) });

  const askStatus = (u) => {
    const off = u.status === 'Active';
    modal.confirm({ title: off ? 'Deactivate user?' : 'Activate user?', text: off ? `${u.name} will no longer be able to sign in.` : `${u.name} will be able to sign in again.`, okLabel: off ? 'Deactivate' : 'Activate', danger: off, onOk: () => setStatus.mutate({ id: u.id, status: off ? 'Inactive' : 'Active' }) });
  };
  const askReset = (u) => modal.confirm({ title: 'Reset password?', text: `A temporary password will be generated for ${u.email}. They must change it after signing in.`, okLabel: 'Reset password', danger: false, onOk: () => reset.mutate(u) });
  // Only a Super Admin may touch Super Admin accounts; the server checks the same.
  const mayManage = (u) => can('users', 'edit') && (u.role !== 'Super Admin' || role === 'Super Admin');

  const columns = [
    { key: 'name', label: 'User', render: (u) => <Person name={u.name} sub={u.email} /> },
    { key: 'role', label: 'Role', render: (u) => <Badge plain tone={u.role === 'Super Admin' ? 'purple' : 'blue'}>{u.role}</Badge> },
    { key: 'department', label: 'Department', sort: (u) => u.department || '', render: (u) => (u.department ? departmentName(u.department) : 'All') },
    { key: 'areas', label: 'Areas', sort: (u) => u.areas.length, render: (u) => (u.areas.length ? u.areas.map(areaName).join(', ') : 'All') },
    { key: 'lastLoginAt', label: 'Last Login', nowrap: true, render: (u) => fmtStamp(u.lastLoginAt) },
    { key: 'status', label: 'Status', render: (u) => <Badge>{u.status}</Badge> },
    { key: 'actions', label: 'Actions', sortable: false, render: (u) => (mayManage(u) ? <span className="nw"><IconButton icon="edit" label="Edit / assign role" onClick={() => modal.open(<UserForm user={u} />)} />
      {u.id !== me.id && <><IconButton icon="key" label="Reset password" onClick={() => askReset(u)} /><IconButton icon={u.status === 'Active' ? 'ban' : 'check'} label={u.status === 'Active' ? 'Deactivate' : 'Activate'} onClick={() => askStatus(u)} /></>}</span> : '—') },
  ];
  return <Card raw><div className="filters"><SearchInput value={q} onChange={onSearch} placeholder="Search users" /></div>
    <Loaded query={list}>{({ rows }) => <Table caption="Users" columns={columns} rows={rows.filter((u) => matches(q, u.name, u.email, u.role))} resetKey={q} />}</Loaded></Card>;
}

function TemporaryPassword({ name, password }) {
  const { close } = useModal();
  return <Modal title="Temporary password" size="n" footer={<Button kind="pri" onClick={close}>Done</Button>}><p style={{ marginTop: 0 }}>Share this with <b>{name}</b> securely. It is shown only once.</p><div className="logbox" style={{ fontSize: 16, textAlign: 'center' }}>{password}</div></Modal>;
}
