import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { WEEKDAYS, fmtDate, fmtDur, fmtTime, isDate, weekday } from '@mrg/shared';
import { Avatar, Badge, Button, Card, DateInput, Empty, Icon, KeyValues, Loaded, Mini, PageHead, PresenceBadge, Segmented, StatusBadge, Table, Tabs, Tag, useModal } from '../../components/index.js';
import { useApp } from '../../app/AppContext.jsx';
import { useCrumb } from '../../app/crumb.js';
import { exportRows } from '../../lib/exporter.js';
import { LIVE_MS, useApi } from '../../lib/query.js';
import { useFilters } from '../../lib/useFilters.js';
import { DayExplanation, Timeline } from '../attendance/Timeline.jsx';
import { SalaryTab } from '../payroll/SalaryTab.jsx';
import { EditEmployee } from './EmployeeForm.jsx';

/** A new person starts a fresh page, so figures of two people never mix. */
export default function EmployeePage() { const { id } = useParams(); return <Profile key={id} id={id} />; }

function Profile({ id }) {
  const { can, clock, departmentName, departmentScope, machineName } = useApp(); const modal = useModal(); const go = useNavigate(); const panels = useRef(null);
  const [days, setDays] = useState('30'); const [f, setF] = useFilters({ tab: '', date: clock.date });
  const date = isDate(f.date) && f.date <= clock.date ? f.date : clock.date;
  const person = useApi(`/employees/${id}`); const found = !!person.data;
  const history = useApi(`/attendance/employee/${id}`, { days }, { enabled: found, refetchInterval: LIVE_MS });
  const detail = useApi('/attendance/day', { employeeId: id, date }, { enabled: found, refetchInterval: date === clock.date && LIVE_MS });
  useCrumb(person.data?.employee.name);

  if (person.error?.status === 404) return <><PageHead title="Employee not found" /><Card><Empty icon="user" title="This employee does not exist or is outside your access" text="Go back to the employee list." /></Card></>;
  if (!found) return <Loaded query={person}>{() => null}</Loaded>;

  const { employee: e, manager } = person.data; const seesList = can('employees'); const paid = can('paySetup'); const salary = paid && f.tab === 'salary';
  const showDay = (day) => { setF({ date: day }); panels.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); };
  const exportHistory = () => exportRows('csv', { file: `Attendance_${id}`, title: `Attendance History – ${e.name}`, subtitle: id, today: clock.date, rows: history.data.rows, columns: [
    { label: 'Date', value: (r) => fmtDate(r.date) }, { label: 'First IN', value: (r) => fmtTime(r.firstIn) }, { label: 'Last OUT', value: (r) => (r.open ? 'Inside' : fmtTime(r.lastOut)) }, { label: 'Punches', value: (r) => r.punches },
    { label: 'Time Inside', value: (r) => fmtDur(r.insideMinutes) }, { label: 'Net Hours', value: (r) => fmtDur(r.netMinutes) }, { label: 'Status', value: (r) => r.status },
    { label: 'Late By', value: (r) => (r.lateBy ? fmtDur(r.lateBy) : '') }, { label: 'Early By', value: (r) => (r.earlyBy ? fmtDur(r.earlyBy) : '') }, { label: 'Exception', value: (r) => r.flags.map((x) => x.type).join('; ') }] });
  const managerLink = manager && (!departmentScope || manager.department === departmentScope) ? <Link to={`/employees/${manager.id}`}>{manager.name}</Link> : manager?.name || '—';

  return <>
    <button type="button" className="back" onClick={() => go(seesList ? '/employees' : '/attendance/daily')}><Icon n="back" />{seesList ? 'Employees' : 'Daily Attendance'}</button>
    <div className="ph"><div style={{ display: 'flex', gap: 14, alignItems: 'center' }}><Avatar name={e.name} size={56} /><div><h1>{e.name}</h1><p>{e.id} · {e.designation} · {departmentName(e.department)}</p>
      <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}><Badge>{e.status}</Badge>{history.data?.today && <PresenceBadge state={history.data.today.state} />}<Tag>{e.category}</Tag></div></div></div>
      <div className="acts">{can('employees', 'edit') && <Button icon="edit" onClick={() => modal.open(<EditEmployee employee={e} manager={manager} />)}>Edit</Button>}<Button icon="dl" disabled={!history.data} onClick={exportHistory}>Export history</Button></div></div>
    {paid && <Tabs items={[['att', 'Attendance'], ['salary', 'Salary Information']]} value={salary ? 'salary' : 'att'} onChange={(k) => setF({ tab: k === 'salary' ? k : '' })} />}
    {salary ? <SalaryTab employeeId={id} /> : <>
      <div className="grid g3 mb" ref={panels}>
        <Card title="Personal Information"><KeyValues rows={[['Employee ID', e.id], ['Department', departmentName(e.department)], ['Designation', e.designation], ...(seesList ? [['Email', e.email], ['Phone', e.phone]] : []), ['Joining date', fmtDate(e.joinDate)], ['Category', e.category],
          ['Reporting manager', managerLink], ['Device user ID', e.deviceUserId], ['Assigned machine', e.machineId ? `${e.machineId} – ${machineName(e.machineId)}` : '—']]} /></Card>
        <Card title="Attendance Summary" right={<Segmented items={[['7', '7 days'], ['30', '30 days']]} value={days} onChange={setDays} />}><Loaded query={history}>{({ summary: s }) => <Summary s={s} />}</Loaded></Card>
        <Card title="Punch Timeline" sub={fmtDate(date)}><div className="mb"><DateInput label="Timeline date" min={e.joinDate <= clock.date ? e.joinDate : undefined} value={date} onChange={(day) => setF({ date: day })} /></div><Loaded query={detail}>{(d) => <Day detail={d} />}</Loaded></Card>
      </div>
      <Card title="Attendance History" sub="Click a day to see its punch timeline" raw><Loaded query={history}>{({ rows }) => <History rows={rows} resetKey={days} onDay={showDay} />}</Loaded></Card>
    </>}
  </>;
}

function Summary({ s }) {
  return <><div className="stat4"><Mini label="Present days">{s.present}</Mini><Mini label="Absent days">{s.absent}</Mini><Mini label="Late arrivals">{s.late}</Mini><Mini label="Early departures">{s.early}</Mini><Mini label="Avg working hours">{fmtDur(s.averageNet)}</Mini><Mini label="Attendance %">{s.attendancePct.toFixed(1)}%</Mini></div>
    <p className="muted sm" style={{ margin: '10px 0 0' }}>{s.workDays} working days · {s.leave} on leave · {s.incomplete} incomplete</p></>;
}

function Day({ detail }) {
  const r = detail.record;
  if (!r) return <Empty icon="clock" title="No punches recorded" text="No machine events for this date." />;
  return <><div className="mb" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><StatusBadge status={r.status} /><Tag>Inside {fmtDur(r.insideMinutes)}</Tag><Tag>Net {fmtDur(r.netMinutes)}</Tag></div>
    <Timeline detail={detail} />{(r.flags.length > 0 || r.insideMinutes != null) && <div className="mt"><DayExplanation detail={detail} /></div>}</>;
}

function History({ rows, resetKey, onDay }) {
  const { rules } = useApp(); const holiday = (date) => rules.holidays.find((h) => h.date === date)?.name;
  const remarks = (r) => [r.lateBy > 0 && `Late by ${fmtDur(r.lateBy)}`, r.earlyBy > 0 && `Left ${fmtDur(r.earlyBy)} early`, r.flags[0]?.type, r.review && `Reviewed: ${r.review.remark}`, holiday(r.date)].filter(Boolean).join(' · ') || '—';
  return <Table caption="Attendance history" rowKey="date" rows={rows} resetKey={resetKey} onRow={(r) => onDay(r.date)} columns={[
    { key: 'date', label: 'Date', nowrap: true, render: (r) => <>{fmtDate(r.date)} <span className="muted sm">{WEEKDAYS[weekday(r.date)]}</span></> },
    { key: 'firstIn', label: 'First IN', nowrap: true, render: (r) => fmtTime(r.firstIn) },
    { key: 'lastOut', label: 'Last OUT', nowrap: true, render: (r) => (r.open ? <Badge tone="green">Inside</Badge> : fmtTime(r.lastOut)) },
    { key: 'punches', label: 'Total Punches', num: true },
    { key: 'insideMinutes', label: 'Total Duration', num: true, nowrap: true, tip: 'Total time inside premises from valid IN→OUT pairs.', render: (r) => fmtDur(r.insideMinutes) },
    { key: 'netMinutes', label: 'Net Hours', num: true, nowrap: true, render: (r) => fmtDur(r.netMinutes) },
    { key: 'status', label: 'Attendance Status', render: (r) => <StatusBadge status={r.status} /> },
    { key: 'remarks', label: 'Remarks', sortable: false, render: (r) => <span className="sm">{remarks(r)}</span> },
  ]} />;
}
