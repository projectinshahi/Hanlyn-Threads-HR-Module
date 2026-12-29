import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { fmtDate, fmtStamp, fmtStampTime, fmtTime, toFactory } from '@mrg/shared';
import { useApp, useNow } from '../../app/AppContext.jsx';
import { useCrumb } from '../../app/crumb.js';
import { Badge, Button, Card, Empty, EventBadge, Icon, KeyValues, Kpi, Loaded, Note, PageHead, Person, SearchInput, Table, Tag, toast, useModal } from '../../components/index.js';
import { api } from '../../lib/api.js';
import { LIVE_MS, useAction, useApi } from '../../lib/query.js';
import { matches } from '../../lib/useFilters.js';
import { MachineForm } from './MachineForm.jsx';
import { useMachineToggle } from './parts.jsx';

export default function MachinePage() {
  const { id } = useParams(); const go = useNavigate(); const query = useApi(`/machines/${id}`, {}, { refetchInterval: LIVE_MS, placeholderData: undefined });
  useCrumb(query.data?.machine.name);
  return <><button type="button" className="back" onClick={() => go('/machines')}><Icon n="back" />Machines & Devices</button>
    {query.error?.status === 404 ? <><PageHead title="Machine not found" /><Card><Empty icon="mach" title="No machine with this ID" /></Card></> : <Loaded query={query}>{(d) => <Detail {...d} />}</Loaded>}</>;
}

function Detail({ machine: m, stats, errors, punches, syncs }) {
  const { areaName, can, clock } = useApp(); const now = useNow(); const go = useNavigate(); const modal = useModal(); const toggle = useMachineToggle(); const [q, setQ] = useState('');
  const reconnect = useAction(() => api.post(`/machines/${m.id}/reconnect`), { onSuccess: () => toast('Device online — run Sync Now to fetch queued punches', 'warn') });
  const edit = can('machines', 'edit'); const live = m.status === 'Online';
  const activity = () => (can('reports') ? go(`/reports?report=machine&area=${m.areaId}`) : document.getElementById('machAct')?.scrollIntoView({ behavior: 'smooth' }));
  const who = (p) => p.employee?.name || 'Unknown user';
  const punchColumns = [
    { key: 'minute', label: 'Time', nowrap: true, render: (p) => fmtTime(p.minute) }, { key: 'employee', label: 'Employee', sort: who, render: (p) => <Person name={who(p)} sub={p.employee ? p.employee.id : `Device user ${p.deviceUserId ?? '—'} — not linked to an employee`} /> },
    { key: 'direction', label: 'Event', render: (p) => <><EventBadge direction={p.direction} />{p.duplicate && <> <Tag>Duplicate</Tag></>}</> }, { key: 'eventId', label: 'Source Event ID', render: (p) => <span className="sm muted">{m.apiDeviceId}/{p.eventId}</span> },
  ];
  const syncColumns = [{ key: 'id', label: 'Sync ID' }, { key: 'at', label: 'Time', nowrap: true, render: (s) => fmtStamp(s.at) }, { key: 'records', label: 'Records', num: true }, { key: 'status', label: 'Result', render: (s) => <Badge>{s.status}</Badge> }];

  return <>
    <PageHead title={<>{m.name} <span className="muted" style={{ fontWeight: 500, fontSize: 16 }}>{m.id}</span></>} text={`${m.location} · ${areaName(m.areaId)} · ${m.role}`}><Badge>{m.status}</Badge>
      {edit && clock.demo && m.enabled && (m.connection !== 'Online' || m.backlog) && <Button icon="wifi" busy={reconnect.isPending} onClick={() => reconnect.mutate()}>Mark reconnected (demo)</Button>}
      {edit && <><Button icon="edit" onClick={() => modal.open(<MachineForm machine={m} />)}>Edit</Button><Button icon="power" onClick={() => toggle(m)}>{m.enabled ? 'Disable' : 'Enable'}</Button></>}
      <Button kind="pri" icon="act" onClick={activity}>View Activity</Button></PageHead>
    {!live && <Note tone="orange" className="mb">{m.status === 'Sync Pending'
      ? <><b>Reconnected — queued punches not yet fetched.</b> Run Sync Now on API Integration to fetch the punches stored on the device.</>
      : <><b>{m.status === 'Disabled' ? 'This machine is disabled' : 'Data from this machine is not arriving'}.</b> Last data received {fmtStamp(m.lastSyncedAt)}.{stats.waiting != null && ` ${stats.waiting} punch(es) made since then are waiting on the device.`}</>}</Note>}
    <div className="kpis"><Kpi label="Total punches today" value={stats.punchesToday} /><Kpi label="Employees using machine today" value={stats.employeesToday} />
      <Kpi label="Last successful sync" small value={live ? fmtTime(now.minute) : fmtStampTime(m.lastSyncedAt)} compare={live ? 'Live stream' : m.lastSyncedAt && fmtDate(toFactory(m.lastSyncedAt).date)} /><Kpi label="Waiting on device" value={stats.waiting ?? '—'} compare="Not yet received" /></div>
    <div className="grid g2 mb"><Card title="Machine information"><KeyValues rows={[['Machine ID', m.id], ['Serial number', m.serial], ['API device ID', m.apiDeviceId], ['Type', m.type], ['Assigned area', can('areas') ? <Link to="/areas">{areaName(m.areaId)}</Link> : areaName(m.areaId)], ['Location / floor', `${m.location} · ${m.floor || '—'}`], ['Role', m.role], ['Direction', m.direction], ['Current status', <Badge key="s">{m.status}</Badge>]]} /></Card>
      <Card title="Error logs">{errors.length ? <div className="logbox">{errors.map((e) => `[${fmtStamp(e.at)}] ${e.code}  ${e.message}`).join('\n')}</div> : <Empty icon="ok" title="No errors" text="This machine has not reported any errors." />}</Card></div>
    <div className="grid g2"><Card id="machAct" raw title="Recent punch activity (today)" right={<SearchInput value={q} onChange={setQ} placeholder="Filter employee" />}><Table columns={punchColumns} rows={punches.filter((p) => matches(q, who(p), p.employeeId, p.deviceUserId))} size={8} resetKey={q} /></Card>
      <Card raw title="Sync history"><Table columns={syncColumns} rows={syncs} size={8} /></Card></div></>;
}
