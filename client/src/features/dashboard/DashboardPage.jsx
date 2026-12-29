import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PRESENCE, fmtDate, fmtStampTime, fmtTime } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { AreaSelect, Avatar, Badge, Bar, Button, COLORS, Card, CategorySelect, DateInput, DepartmentSelect, Empty, EventBadge, Icon, Loaded, PageHead, Person, PresenceBadge, Ring, SearchInput, Select, Table, toast, useModal } from '../../components/index.js';
import { LIVE_MS, useApi } from '../../lib/query.js';
import { matches, useFilters } from '../../lib/useFilters.js';
import { EmployeeModal } from '../live/EmployeeModal.jsx';
import { Live, RefreshButton, SyncNote, address, pressable, useMachineArea } from '../live/parts.jsx';
import { Kpis } from './Kpis.jsx';
import { TrendCard } from './TrendCard.jsx';

/** Module needed to open each figure's page. */
const NEEDS = { total: 'employees', present: 'attendance', absent: 'attendance', late: 'attendance', incomplete: 'attendance', inside: 'live', outside: 'live', verify: 'live', avg: 'reports' };

export default function DashboardPage() {
  const { clock, can } = useApp(); const go = useNavigate(); const today = clock.date;
  const [f, setF, clear] = useFilters({ date: today, department: '', category: '' });
  const data = useApi('/dashboard', f, { refetchInterval: LIVE_MS });
  const { date, department, category } = f;

  const open = (figure) => {
    if (!can(NEEDS[figure])) return toast('Your role cannot open that screen', 'warn');
    const day = { from: date, to: date, department };
    return go({
      total: address('/employees', { department, category, status: 'Active' }),
      present: address('/attendance/daily', { date, status: 'attended', department, category }), absent: address('/attendance/daily', { date, status: 'Absent', department, category }),
      late: address('/attendance/late', day), incomplete: address('/attendance/incomplete', day), avg: address('/reports', { report: 'hours', ...day }),
      inside: address('/live', { tab: 'inside', department, category }), outside: address('/live', { tab: 'outside', department, category }), verify: address('/live', { tab: 'verify', department, category }),
    }[figure]);
  };
  const openDepartment = (code) => (can('attendance') ? go(address('/attendance/daily', { date, department: code })) : toast('Your role cannot open Daily Attendance', 'warn'));
  const openMachine = (id) => (can('machines') ? go(`/machines/${id}`) : toast('Your role cannot open that screen', 'warn'));

  return <>
    <PageHead title="Attendance Overview" text="Monitor employee attendance, office occupancy and workforce activity across all locations."><RefreshButton />{can('reports') && <Button kind="pri" icon="chart" onClick={() => go('/reports')}>Reports</Button>}</PageHead>
    <Card raw className="mb"><div className="filters" style={{ border: 0 }}>
      <DateInput label="Date" value={date} onChange={(d) => setF({ date: d })} /><DepartmentSelect value={department} onChange={(d) => setF({ department: d })} /><CategorySelect value={category} onChange={(c) => setF({ category: c })} />
      {(department || category || date !== today) && <Button kind="ghost" small icon="x" onClick={clear}>Clear filters</Button>}
      <span className="muted sm" style={{ marginLeft: 'auto' }}>Showing <b>{fmtDate(data.data?.date || date)}</b> · Last sync {fmtStampTime(data.data?.lastReceivedAt)}{clock.demo && ' · Demo data'}</span></div></Card>
    <Loaded query={data}>{(d) => <>
      <Kpis d={d} onOpen={open} />
      <div className="grid g-dash mb"><Presence d={d} onOpen={open} past={d.date !== d.now.date} /><Recent punches={d.recent} /></div>
      <People rows={d.people} />
      <div className="grid g2 mb">
        <TrendCard department={department} category={category} />
        <Card title="Department-wise Attendance" sub={fmtDate(d.date)}>
          {d.departments.map((x) => <div key={x.code} className="hrow click" title={`${x.present} of ${x.total} present`} {...pressable(() => openDepartment(x.code))}><span>{x.name}</span><Bar parts={[{ value: x.attendancePct, color: x.attendancePct >= 85 ? COLORS.green : x.attendancePct >= 75 ? COLORS.orange : COLORS.red }]} /><span className="num">{x.attendancePct.toFixed(0)}%</span></div>)}
          {!d.departments.length && <Empty title="No departments" />}
        </Card>
      </div>
      <Machines rows={d.machines} onOpen={openMachine} />
    </>}</Loaded>
  </>;
}

function Presence({ d, onOpen, past }) {
  const { live } = d; const share = (n) => (n / Math.max(1, live.total)) * 100;
  const stat = (key, icon, label, color) => <button type="button" className="ost" onClick={() => onOpen(key)}><span><Icon n={icon} />{label}</span><b style={color && { color }}>{live[key]}</b></button>;
  return <Card title="Live Office Presence" sub={past ? 'Always shows now, not the selected date' : ''} right={<Live>Live</Live>}><div className="occ"><Ring value={live.inside} total={live.total} /><div>
    <div className="occstats mb">{stat('inside', 'door', 'Currently inside', 'var(--green-t)')}{stat('outside', 'out', 'Currently outside')}{stat('verify', 'warn', 'Needs verification', 'var(--orange-t)')}</div>
    <Bar className="mb" parts={[{ value: share(live.inside), color: 'var(--green)' }, { value: share(live.verify), color: 'var(--orange)' }]} />
    <div className="muted sm">Office occupancy <b style={{ color: 'var(--ink)' }}>{live.inside} / {live.total}</b> · inferred from gate IN/OUT events and machine direction settings. Last updated {fmtTime(d.now.minute)}.</div><SyncNote notSynced={d.notSynced} /></div></div></Card>;
}

function Recent({ punches }) {
  const { machineName } = useApp(); const areaOf = useMachineArea(); const modal = useModal();
  const columns = [{ key: 'employee', label: 'Employee', sortable: false, render: (p) => <Person name={p.employee.name} sub={p.employee.id} size={26} /> }, { key: 'direction', label: 'Event', sortable: false, render: (p) => <EventBadge direction={p.direction} /> },
    { key: 'minute', label: 'Time', num: true, nowrap: true, sortable: false, render: (p) => fmtTime(p.minute) }, { key: 'machine', label: 'Machine', sortable: false, render: (p) => <><span className="nw">{machineName(p.machineId)}</span><br /><small className="muted">{areaOf(p.machineId)}</small></> }];
  return <Card title="Recent Punch Activity" raw right={<Live>Auto-updating</Live>}>{punches.length ? <Table paged={false} columns={columns} rows={punches} onRow={(p) => modal.open(<EmployeeModal employeeId={p.employee.id} />)} /> : <Empty title="No punches yet today" />}</Card>;
}

function People({ rows }) {
  const { departmentName, machineName } = useApp(); const areaOf = useMachineArea(); const modal = useModal();
  const [f, setFilters] = useState({ q: '', department: '', area: '', state: '' }); const setF = (patch) => setFilters({ ...f, ...patch });
  const shown = rows.filter((r) => matches(f.q, r.employee.name, r.employee.id) && (!f.department || r.employee.department === f.department) && (!f.area || areaOf.id(r.lastEvent?.machineId) === f.area) && (!f.state || r.state === f.state));
  const none = <span className="muted">—</span>;
  const columns = [{ key: 'id', label: 'Employee ID', nowrap: true, sort: (r) => r.employee.id, render: (r) => r.employee.id }, { key: 'name', label: 'Employee Name', sort: (r) => r.employee.name, render: (r) => <span className="who"><Avatar name={r.employee.name} size={28} /><b>{r.employee.name}</b></span> },
    { key: 'department', label: 'Department', sort: (r) => departmentName(r.employee.department), render: (r) => departmentName(r.employee.department) }, { key: 'area', label: 'Area', sort: (r) => (r.lastEvent ? areaOf(r.lastEvent.machineId) : ''), render: (r) => (r.lastEvent ? areaOf(r.lastEvent.machineId) : none) },
    { key: 'last', label: 'Last Punch Time', nowrap: true, sort: (r) => r.lastEvent?.minute, render: (r) => (r.lastEvent ? fmtTime(r.lastEvent.minute) : <span className="muted">No punch</span>) },
    { key: 'machine', label: 'Machine', sort: (r) => r.lastEvent?.machineId || '', render: (r) => (r.lastEvent ? <><span className="nw">{r.lastEvent.machineId}</span> <span className="muted sm">{machineName(r.lastEvent.machineId)}</span></> : '—') }, { key: 'state', label: 'Current Status', render: (r) => <PresenceBadge state={r.state} /> }];
  return <Card title="Who is inside right now" sub={`${shown.length} employees`} raw className="mb" right={<><SearchInput value={f.q} onChange={(q) => setF({ q })} placeholder="Search name or ID" /><DepartmentSelect value={f.department} onChange={(department) => setF({ department })} /><AreaSelect value={f.area} onChange={(area) => setF({ area })} />
    <Select label="Status" all="All statuses" options={Object.entries(PRESENCE)} value={f.state} onChange={(state) => setF({ state })} /><RefreshButton small /></>}>
    <Table columns={columns} rows={shown} rowKey={(r) => r.employee.id} size={8} resetKey={JSON.stringify(f)} onRow={(r) => modal.open(<EmployeeModal employeeId={r.employee.id} />)} /></Card>;
}

function Machines({ rows, onOpen }) {
  const { areaName } = useApp(); const most = Math.max(1, ...rows.map((m) => m.employeesToday));
  return <Card title="Machine-wise Activity" sub="Unique employees who punched today">{rows.map((m) => <div key={m.id} className="mrow" {...pressable(() => onOpen(m.id))}><div><b>{m.name} <span className="muted sm">{m.id}</span></b><small>{areaName(m.areaId)} · {m.role} · {m.punchesToday} punches today</small></div><Badge>{m.status}</Badge><Bar parts={[{ value: (m.employeesToday / most) * 100, color: COLORS.blue }]} /><span className="num b">{m.employeesToday}</span></div>)}</Card>;
}
