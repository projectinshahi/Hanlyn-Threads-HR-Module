import { MODULES, ROLES } from '@mrg/shared';
import { Badge, Button, Card, Loaded, useModal } from '../../components/index.js';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/query.js';

const LABEL = { none: 'No access', view: 'View', edit: 'Full' }; const TONE = { none: 'grey', view: 'blue', edit: 'green' };

export function PermissionMatrix() {
  const { can, role: myRole } = useApp(); const modal = useModal(); const list = useApi('/permissions'); const edit = can('users', 'edit');
  const change = useAction((body) => api.patch('/permissions', body), { success: 'Permission updated' });
  const restore = useAction(() => api.post('/permissions/reset'), { success: 'Permissions restored' });
  const ask = () => modal.confirm({ title: 'Restore default permissions?', text: 'All roles go back to the standard access matrix.', okLabel: 'Restore', danger: false, onOk: () => restore.mutate() });
  const locked = (role) => !edit || role === 'Super Admin' || role === myRole;
  // Show the chosen level while it is being saved.
  const levelOf = (roles, role, module) => (change.isPending && change.variables.role === role && change.variables.module === module ? change.variables.level : roles[role][module]);

  return <Card raw title="Permission matrix" sub="Full = view and change. Department Managers only see their assigned department." right={myRole === 'Super Admin' && <Button small busy={restore.isPending} onClick={ask}>Restore defaults</Button>}>
    <Loaded query={list}>{({ roles }) => <div className="tw"><table className="t perm"><thead><tr><th>Module</th>{ROLES.map((r) => <th key={r}>{r}</th>)}</tr></thead>
      <tbody>{MODULES.map(([module, label]) => <tr key={module}><td><b>{label}</b></td>{ROLES.map((role) => { const level = levelOf(roles, role, module); return <td key={role}>{locked(role) ? <Badge tone={TONE[level]}>{LABEL[level]}</Badge>
        : <select value={level} aria-label={`${role} ${label}`} onChange={(e) => change.mutate({ role, module, level: e.target.value })}>{Object.entries(LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</td>; })}</tr>)}</tbody></table></div>}</Loaded></Card>;
}
