import { useState } from 'react';
import { MACHINE_DIRECTIONS, MACHINE_STATUSES, MACHINE_TYPES } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Button, Field, Modal, Note, useModal } from '../../components/index.js';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/query.js';

const EMPTY = { name: '', serial: '', location: '', areaId: '', floor: '', type: 'Fingerprint', role: 'Internal', direction: 'General Punch', apiDeviceId: '', connection: 'Online' };
const ROLE_OPTIONS = [['Premises Gate', 'Premises gate (entry/exit of building)'], ['Internal', 'Internal checkpoint (location only)']];

/** Add (no machine) or edit. machine needs `connection`, as sent by /machines. */
export function MachineForm({ machine }) {
  const { areas, machines } = useApp(); const { close } = useModal();
  const [form, setForm] = useState(() => (machine ? Object.fromEntries(['id', ...Object.keys(EMPTY)].map((k) => [k, machine[k] ?? ''])) : { id: `MRG-${String(Math.max(0, ...machines.map((m) => +m.id.split('-')[1])) + 1).padStart(3, '0')}`, ...EMPTY }));
  const save = useAction((b) => (machine ? api.put(`/machines/${machine.id}`, b) : api.post('/machines', b)), { success: 'Machine saved — presence recalculated', onSuccess: close });
  const field = (key, label, { options, optional, ...input } = {}) => <Field label={label} required={!optional} error={save.error?.fields?.[key]}>{(p) => {
    const common = { ...p, value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) };
    return options ? <select {...common}>{options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}</select> : <input {...common} {...input} />;
  }}</Field>;

  return <Modal title={machine ? 'Edit machine' : 'Add machine'} onSubmit={() => save.mutate(form)} footer={<><Button onClick={close}>Cancel</Button><Button kind="pri" type="submit" icon="check" busy={save.isPending}>Save machine</Button></>}>
    <div className="fgrid">
      {field('id', 'Machine ID', machine ? { readOnly: true } : { placeholder: 'MRG-008' })}{field('name', 'Machine Name')}{field('serial', 'Serial Number')}{field('location', 'Location')}
      {field('areaId', 'Area', { options: [['', 'Select area'], ...areas.map((a) => [a.id, a.name])] })}{field('floor', 'Floor', { optional: true })}
      {field('type', 'Machine Type', { options: MACHINE_TYPES })}{field('role', 'Punch Point Role', { options: ROLE_OPTIONS })}
      {field('direction', 'Machine Direction', { options: MACHINE_DIRECTIONS })}{field('apiDeviceId', 'API Device ID')}
      {field('connection', 'Status', { options: MACHINE_STATUSES })}
      <Note className="full">Only <b>premises gate</b> machines decide whether someone is inside the building. Changing role or direction recalculates live presence and durations immediately.</Note>
    </div></Modal>;
}
