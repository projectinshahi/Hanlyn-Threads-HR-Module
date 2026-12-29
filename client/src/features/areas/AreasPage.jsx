import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ZONES } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Badge, Button, Field, Icon, IconButton, Loaded, Mini, Modal, PageHead, useModal } from '../../components/index.js';
import { api } from '../../lib/api.js';
import { LIVE_MS, useAction, useApi } from '../../lib/query.js';
import { MachineRow } from '../machines/MachineRow.jsx';

export default function AreasPage() {
  const { can } = useApp(); const modal = useModal(); const go = useNavigate(); const list = useApi('/areas', {}, { refetchInterval: LIVE_MS }); const edit = can('areas', 'edit');
  return <><PageHead title="Areas" text="Office areas and the machines assigned to each. Counts use each person’s last punch location while they are inside the premises.">{edit && <Button kind="pri" icon="plus" onClick={() => modal.open(<AreaForm />)}>Add Area</Button>}</PageHead>
    <Loaded query={list}>{({ rows }) => <div className="grid g3">{rows.map((a) => <section className="card" key={a.id}>
      <div className="hd"><span className="ico t-blue" style={{ width: 32, height: 32, borderRadius: 9, display: 'grid', placeItems: 'center' }}><Icon n="pin" /></span><div><h3>{a.name}</h3><span className="sub">{[a.floor, a.zone].filter(Boolean).join(' · ')}</span></div>{edit && <div className="r"><IconButton icon="edit" label={`Edit ${a.name}`} onClick={() => modal.open(<AreaForm area={a} />)} /></div>}</div>
      <div className="bd"><div className="stat4 mb"><Mini label="Inside now (last punch here)">{a.insideNow}</Mini><Mini label="Punches today">{a.punchesToday}</Mini><Mini label="Employees today">{a.employeesToday}</Mini></div>
        <div className="sm muted mb">Machines</div>{a.machines.length ? a.machines.map((m) => <MachineRow key={m.id} machine={m} sub={`${m.id} · ${m.role} · ${m.direction}`}><Badge>{m.status}</Badge></MachineRow>) : <p className="muted sm">No machine assigned yet.</p>}
        {can('live') && <Button small className="mt" icon="users" onClick={() => go(`/live?tab=inside&area=${a.id}`)}>View people here</Button>}</div></section>)}</div>}</Loaded></>;
}

function AreaForm({ area }) {
  const { close } = useModal(); const [form, setForm] = useState({ name: area?.name || '', floor: area?.floor || '', zone: area?.zone || 'Internal' });
  const save = useAction((b) => (area ? api.put(`/areas/${area.id}`, b) : api.post('/areas', b)), { success: 'Area saved', onSuccess: close });
  const bind = (key, p) => ({ ...p, value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) }); const errors = save.error?.fields || {};
  return <Modal title={area ? 'Edit area' : 'Add area'} size="n" onSubmit={() => save.mutate(form)} footer={<><Button onClick={close}>Cancel</Button><Button kind="pri" type="submit" busy={save.isPending}>Save area</Button></>}><div className="fgrid">
    <Field label="Area name" required full error={errors.name}>{(p) => <input {...bind('name', p)} />}</Field><Field label="Floor" error={errors.floor}>{(p) => <input {...bind('floor', p)} />}</Field>
    <Field label="Zone type" error={errors.zone}>{(p) => <select {...bind('zone', p)}>{ZONES.map((z) => <option key={z}>{z}</option>)}</select>}</Field></div></Modal>;
}
