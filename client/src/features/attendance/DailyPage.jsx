import { DAY_STATUSES, fmtDate, fmtDur, fmtTime } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Avatar, Badge, Button, CategorySelect, DateInput, DepartmentSelect, ExportButtons, Loaded, Note, PageHead, Select, StatusBadge, Table, isAttended } from '../../components/index.js';
import { useApi } from '../../lib/query.js';
import { useFilters } from '../../lib/useFilters.js';
import { Colored, EmployeeSearch, RowButton, dayKey, durationOr, matchesPerson, useLive, useOpenDay, usePersonColumns } from './parts.jsx';

const STATUSES = DAY_STATUSES.slice(0, 6); // days off are not worth a filter
const hasStatus = (status) => (r) => !status || (status === 'attended' ? isAttended(r.status) : r.status === status);

export default function DailyPage() {
  const { clock } = useApp(); const openDay = useOpenDay(); const person = usePersonColumns();
  const [f, setF] = useFilters({ date: clock.date, department: '', category: '', q: '', status: '' });
  const query = useApi('/attendance/daily', { date: f.date, department: f.department, category: f.category }, useLive(f.date)); const day = query.data;
  const people = (day?.rows || []).filter(matchesPerson(f.q)); const rows = people.filter(hasStatus(f.status));
  const buttons = [['', 'All'], ['attended', 'Present (all)'], ...STATUSES.map((s) => [s, s])];

  const columns = [
    { key: 'employeeId', label: 'Employee ID', nowrap: true },
    { ...person.name, label: 'Employee Name', render: (r) => <span className="who"><Avatar name={r.employee.name} size={28} /><b>{r.employee.name}</b></span> }, person.department,
    { key: 'firstIn', label: 'First IN', nowrap: true, render: (r) => fmtTime(r.firstIn) },
    { key: 'lastOut', label: 'Last OUT', nowrap: true, render: (r) => (r.open ? <Badge tone="green">Inside</Badge> : fmtTime(r.lastOut)) },
    { key: 'punches', label: 'Total Punches', num: true },
    { key: 'netMinutes', label: 'Working Duration', num: true, nowrap: true, tip: 'Net working hours: time inside minus break rule.', render: (r) => (r.netMinutes != null ? <>{fmtDur(r.netMinutes)}{r.provisional && <span className="muted sm"> so far</span>}</> : r.flags.length ? <span className="muted sm">Exception</span> : '—') },
    { key: 'status', label: 'Attendance Status', render: (r) => <StatusBadge status={r.status} /> },
    { key: 'lateBy', label: 'Late By', num: true, nowrap: true, render: (r) => (r.lateBy ? <Colored tone="orange">{fmtDur(r.lateBy)}</Colored> : '—') },
    { key: 'earlyBy', label: 'Early Exit', num: true, nowrap: true, render: (r) => (r.earlyBy ? <Colored tone="red">{fmtDur(r.earlyBy)}</Colored> : '—') },
    { key: 'action', label: 'Action', sortable: false, render: (r) => <RowButton onClick={() => openDay(r)}>Timeline</RowButton> },
  ];
  const build = () => ({
    file: `Daily_Attendance_${day?.date || f.date}`, title: 'Daily Attendance Register', subtitle: fmtDate(day?.date || f.date), rows,
    columns: [person.exportId, person.exportName, person.exportDepartment, { label: 'First IN', value: (r) => fmtTime(r.firstIn) }, { label: 'Last OUT', value: (r) => (r.open ? 'Inside' : fmtTime(r.lastOut)) }, { label: 'Punches', value: (r) => r.punches },
      { label: 'Time Inside', value: (r) => fmtDur(r.insideMinutes) }, { label: 'Net Hours', value: (r) => fmtDur(r.netMinutes) }, { label: 'Status', value: (r) => r.status }, { label: 'Late By', value: (r) => durationOr(r.lateBy, '') }, { label: 'Early Exit', value: (r) => durationOr(r.earlyBy, '') }],
  });

  return <>
    <PageHead title="Daily Attendance" text="Attendance register for one day — first IN, last OUT, punches and calculated duration for every employee."><ExportButtons build={build} /></PageHead>
    {day && !day.workDay && <Note tone="grey" className="mb">{fmtDate(day.date)} is a {day.holiday ? `holiday (${day.holiday})` : 'weekly off'}.</Note>}
    <div className="card mb"><div className="filters" style={{ border: 0 }}>{buttons.map(([value, label]) => <Button key={value} small kind={f.status === value ? 'pri' : ''} aria-pressed={f.status === value} onClick={() => setF({ status: value })}>{label} <b>{people.filter(hasStatus(value)).length}</b></Button>)}</div></div>
    <div className="card"><div className="filters">
      <DateInput label="Date" value={f.date} onChange={(date) => setF({ date })} /><EmployeeSearch f={f} setF={setF} />
      <DepartmentSelect value={f.department} onChange={(department) => setF({ department })} /><CategorySelect value={f.category} onChange={(category) => setF({ category })} />
      <Select label="Status" all="All statuses" options={buttons.slice(1)} value={f.status} onChange={(status) => setF({ status })} /></div>
      <Loaded query={query}>{() => <Table caption="Daily attendance" columns={columns} rows={rows} rowKey={dayKey} onRow={openDay} resetKey={JSON.stringify(f)} />}</Loaded></div>
  </>;
}
