import { PRESENCE, fmtDur, fmtStamp, fmtStampTime, fmtTime, fromFactory } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { AreaSelect, Bar, Button, COLORS, Card, CategorySelect, DepartmentSelect, Empty, ExportButtons, Icon, Kpi, Loaded, Note, PageHead, Person, SearchInput, StatusBadge, Table, Tabs, useModal } from '../../components/index.js';
import { LIVE_MS, useApi } from '../../lib/query.js';
import { matches, useFilters } from '../../lib/useFilters.js';
import { EmployeeModal } from './EmployeeModal.jsx';
import { Live, RefreshButton, SyncNote, TimeInside, pressable, recordExport, useMachineArea, useMinuteNow } from './parts.jsx';

const TABS = [['inside', 'Currently Inside'], ['outside', 'Currently Outside'], ['verify', 'Needs Verification']];

export default function LivePage() {
  const live = useApi('/live', undefined, { refetchInterval: LIVE_MS });
  const { clock, can, departmentName, machineName } = useApp(); const areaOf = useMachineArea(); const minuteNow = useMinuteNow();
  const [f, setF] = useFilters({ tab: 'inside', q: '', department: '', area: '', category: '' }); const tab = PRESENCE[f.tab] ? f.tab : 'inside';
  const found = (live.data?.rows || []).filter(({ employee: e, lastEvent }) => matches(f.q, e.name, e.id) && (!f.department || e.department === f.department) && (!f.category || e.category === f.category) && (!f.area || areaOf.id(lastEvent?.machineId) === f.area));
  const rows = found.filter((r) => r.state === tab);

  const build = () => ({
    file: `Live_Presence_${tab}`, title: `Live Presence – ${PRESENCE[tab]}`, subtitle: `As of ${fmtStamp(fromFactory(clock.date, minuteNow()))}`, rows,
    columns: [['Employee ID', (r) => r.employee.id], ['Name', (r) => r.employee.name], ['Department', (r) => departmentName(r.employee.department)], ['Designation', (r) => r.employee.designation], ['Status', (r) => PRESENCE[r.state]],
      ['Entry Time', (r) => (r.since != null ? fmtTime(r.since) : '')], ['Last Exit', (r) => (r.lastOut != null ? fmtTime(r.lastOut) : '')], ['Last Machine', (r) => (r.lastEvent ? machineName(r.lastEvent.machineId) : '')],
      ['Last Area', (r) => (r.lastEvent ? areaOf(r.lastEvent.machineId) : '')], ['Time Inside', (r) => (r.since != null ? fmtDur(minuteNow() - r.since) : '')]].map(([label, value]) => ({ label, value })),
  });
  return <>
    <PageHead title="Live Presence" text="See exactly who is inside the premises right now, based on recorded gate entry and exit events.">
      <Live>Live{live.data && ` · updated ${fmtTime(live.data.now.minute)}`}</Live>{can('reports', 'edit') && live.data && <ExportButtons formats={['csv', 'xlsx']} build={build} onExported={(format) => recordExport(`Live Presence – ${PRESENCE[tab]}`, format)} />}<RefreshButton />
    </PageHead>
    <Loaded query={live}>{(d) => <><Overview d={d} area={f.area} setF={setF} />
      <Card raw><div className="filters"><SearchInput value={f.q} onChange={(q) => setF({ q })} placeholder="Search name or ID" /><DepartmentSelect value={f.department} onChange={(department) => setF({ department })} /><AreaSelect value={f.area} onChange={(area) => setF({ area })} /><CategorySelect value={f.category} onChange={(category) => setF({ category })} /></div>
        <Tabs style={{ padding: '0 12px', margin: 0 }} value={tab} onChange={(t) => setF({ tab: t })} items={TABS.map(([k, l]) => [k, l, found.filter((r) => r.state === k).length])} />
        <People key={tab} tab={tab} rows={rows} searching={!!f.q} resetKey={JSON.stringify(f)} /></Card></>}</Loaded>
  </>;
}

function Overview({ d, area, setF }) {
  const { machines } = useApp(); const most = Math.max(1, ...d.areas.map((a) => a.inside)); const names = (gate) => machines.filter((m) => (m.role === 'Premises Gate') === gate).map((m) => m.name).join(', ');
  const pick = (id) => setF(id ? { area: id, tab: 'inside' } : { area: '' });
  return <>
    <div className="kpis">
      <Kpi label="Inside premises" value={d.counts.inside} icon="door" tone="green" compare={`${((d.counts.inside / Math.max(1, d.total)) * 100).toFixed(0)}% of ${d.total} active`} onClick={() => setF({ tab: 'inside' })} />
      <Kpi label="Outside / not arrived" value={d.counts.outside} icon="out" tone="grey" compare="Includes absent and on leave" onClick={() => setF({ tab: 'outside' })} />
      <Kpi label="Needs verification" value={d.counts.verify} icon="warn" tone="orange" tip="Unmatched or ambiguous gate punches today — not counted as inside or outside." compare="Review in Incomplete Punches" onClick={() => setF({ tab: 'verify' })} />
      <Kpi label="Last data received" value={fmtStampTime(d.lastReceivedAt)} small icon="wifi" compare={`${d.machinesOnline}/${d.machinesTotal} machines live`} />
    </div>
    <div className="grid g2 mb">
      <Card title="Area-wise occupancy" sub="Click an area to list who is there">
        {d.areas.map((a) => <div key={a.id} className={`hrow click${area === a.id ? ' b' : ''}`} {...pressable(() => pick(a.id))}><span>{a.name}</span><Bar parts={[{ value: (a.inside / most) * 100, color: area === a.id ? COLORS.blue : COLORS.green }]} /><span className="num">{a.inside}</span></div>)}
        {area && <Button small icon="x" className="mt" onClick={() => pick('')}>Show all areas</Button>}
      </Card>
      <Card title="How presence is worked out">
        <Note><b>Inside premises</b> is decided only by gate machines ({names(true)}). An IN at a gate marks the person inside; an OUT marks them outside.</Note>
        <Note tone="grey" icon="pin" className="mt"><b>Last punch location</b> comes from any machine. Internal machines ({names(false)}) only show where someone last punched — they never mark anyone as entering or leaving the building.</Note>
        <SyncNote notSynced={d.notSynced} />
      </Card>
    </div>
  </>;
}

function People({ tab, rows, searching, resetKey }) {
  const { departmentName, machineName } = useApp(); const areaOf = useMachineArea(); const modal = useModal();
  const last = (r) => r.lastEvent?.machineId; const dash = (id, text) => (id ? text(id) : '—'); const muted = (t) => <span className="muted">{t}</span>;
  const name = { key: 'name', label: 'Employee Name', sort: (r) => r.employee.name, render: (r) => <Person name={r.employee.name} sub={r.employee.id} /> };
  const department = { key: 'department', label: 'Department', sort: (r) => departmentName(r.employee.department), render: (r) => departmentName(r.employee.department) };
  const columns = {
    inside: [name, department, { key: 'designation', label: 'Designation', sort: (r) => r.employee.designation, render: (r) => r.employee.designation },
      { key: 'since', label: 'Entry Time', nowrap: true, tip: 'Time of the latest IN at a gate (current stay).', render: (r) => fmtTime(r.since) }, { key: 'last', label: 'Last Activity', nowrap: true, sort: (r) => r.lastEvent?.minute, render: (r) => fmtTime(r.lastEvent?.minute) },
      { key: 'machine', label: 'Last Machine', nowrap: true, sort: (r) => machineName(last(r)), render: (r) => machineName(last(r)) }, { key: 'area', label: 'Last Punch Area', sort: (r) => areaOf(last(r)), render: (r) => areaOf(last(r)) },
      { key: 'time', label: 'Time Inside', num: true, nowrap: true, sort: (r) => -r.since, render: (r) => <><TimeInside since={r.since} />{r.delayed && <span title="Gate data delayed"> <Icon n="warn" /></span>}</> }],
    outside: [name, department,
      { key: 'lastOut', label: 'Last Exit Time', nowrap: true, render: (r) => (r.lastOut != null ? fmtTime(r.lastOut) : muted(r.status === 'On Leave' ? 'On leave' : r.punches ? '—' : 'Not arrived today')) },
      { key: 'machine', label: 'Last Machine', sort: (r) => dash(r.lastOutMachineId, machineName), render: (r) => dash(r.lastOutMachineId, machineName) }, { key: 'area', label: 'Last Area', sort: (r) => dash(r.lastOutMachineId, areaOf), render: (r) => dash(r.lastOutMachineId, areaOf) },
      { key: 'status', label: 'Today', render: (r) => <StatusBadge status={r.status} /> }],
    verify: [name, department, { key: 'issue', label: 'Issue', sort: (r) => r.issue?.type, render: (r) => <><b>{r.issue?.type}</b><br /><small className="muted">{r.issue?.message}</small></> },
      { key: 'last', label: 'Last Punch', nowrap: true, sort: (r) => r.lastEvent?.minute, render: (r) => fmtTime(r.lastEvent?.minute) }, { key: 'machine', label: 'Machine', sort: (r) => machineName(last(r)), render: (r) => machineName(last(r)) }],
  }[tab];
  return <Table columns={columns} rows={rows} rowKey={(r) => r.employee.id} resetKey={resetKey} onRow={(r) => modal.open(<EmployeeModal employeeId={r.employee.id} />)}
    empty={<Empty title={searching ? 'No employees match your search' : 'Nobody in this list'} text={searching ? 'Check the spelling or clear filters.' : ''} />} />;
}
