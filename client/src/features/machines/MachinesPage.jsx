import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/AppContext.jsx';
import { Badge, Button, Card, IconButton, Kpi, Loaded, PageHead, SearchInput, Select, Table, Tag, useModal } from '../../components/index.js';
import { LIVE_MS, useApi } from '../../lib/query.js';
import { matches, useFilters } from '../../lib/useFilters.js';
import { MachineForm } from './MachineForm.jsx';
import { LastSync, useMachineToggle } from './parts.jsx';

/** Slim, so all three actions fit beside the other nine columns on a laptop. */
const SLIM = { padding: '0 5px' };
const STATUSES = ['Online', 'Offline', 'Sync Error', 'Sync Pending', 'Disabled'];

export default function MachinesPage() {
  const { can, areaName } = useApp(); const go = useNavigate(); const modal = useModal(); const toggle = useMachineToggle();
  const [f, setF] = useFilters({ q: '', status: '' }); const list = useApi('/machines', {}, { refetchInterval: LIVE_MS }); const edit = can('machines', 'edit');
  const open = (m) => go(`/machines/${m.id}`); const form = (m) => modal.open(<MachineForm machine={m} />);
  const columns = [
    { key: 'id', label: 'Machine ID', nowrap: true, render: (m) => <b>{m.id}</b> }, { key: 'name', label: 'Machine Name' }, { key: 'serial', label: 'Serial Number', nowrap: true, render: (m) => <span className="sm">{m.serial}</span> },
    { key: 'location', label: 'Location' }, { key: 'area', label: 'Area', sort: (m) => areaName(m.areaId), render: (m) => areaName(m.areaId) }, { key: 'type', label: 'Machine Type', render: (m) => <>{m.type}<br /><small className="muted">{m.role}</small></> },
    { key: 'direction', label: 'Direction', render: (m) => <Tag>{m.direction}</Tag>, tip: 'IN / OUT: every punch counts as that direction. General Punch: direction comes from the IN/OUT key the employee presses on the device.' },
    { key: 'sync', label: 'Last Sync', nowrap: true, sort: (m) => (m.status === 'Online' ? '9' : m.lastSyncedAt), render: (m) => (m.status === 'Online' ? <span className="live"><i />Live</span> : <LastSync machine={m} />) },
    { key: 'status', label: 'Connection Status', render: (m) => <Badge>{m.status}</Badge> },
    { key: 'actions', label: 'Actions', sortable: false, render: (m) => <span className="nw" style={{ margin: '0 -6px' }}><IconButton style={SLIM} icon="eye" label="View" onClick={() => open(m)} />{edit && <><IconButton style={SLIM} icon="edit" label="Edit" onClick={() => form(m)} /><IconButton style={SLIM} icon={m.enabled ? 'power' : 'check'} label={m.enabled ? 'Disable' : 'Enable'} onClick={() => toggle(m)} /></>}</span> },
  ];

  return <><PageHead title="Machines & Devices" text="All punch machines, where they are, which way they count, and whether their data is reaching the system.">{edit && <><Button icon="layers" onClick={() => go('/areas')}>Areas</Button><Button kind="pri" icon="plus" onClick={() => form()}>Add Machine</Button></>}</PageHead>
    <Loaded query={list}>{({ rows }) => {
      const count = (...s) => rows.filter((m) => s.includes(m.status)).length;
      const card = (label, value, icon, tone, status) => <Kpi label={label} value={value} icon={icon} tone={tone} onClick={() => setF({ status })} />;
      return <><div className="kpis">{card('Total Machines', rows.length, 'mach', 'blue', '')}{card('Online Machines', count('Online'), 'wifi', 'green', 'Online')}{card('Offline Machines', count('Offline', 'Disabled'), 'wifioff', 'red', 'Offline')}{card('Sync Pending / Error', count('Sync Error', 'Sync Pending'), 'warn', 'orange', 'Sync Error')}</div>
        <Card raw><div className="filters"><SearchInput value={f.q} onChange={(q) => setF({ q })} placeholder="Search ID, name, serial" /><Select label="Status" all="All statuses" options={STATUSES} value={f.status} onChange={(status) => setF({ status })} /></div>
          <Table columns={columns} rows={rows.filter((m) => (!f.status || m.status === f.status) && matches(f.q, m.id, m.name, m.serial, m.location))} onRow={open} resetKey={JSON.stringify(f)} /></Card></>;
    }}</Loaded></>;
}
