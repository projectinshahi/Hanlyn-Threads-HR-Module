import { useNavigate } from 'react-router-dom';
import { WEEKDAYS, fmtDate, fmtTime, monthOf, weekday } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Bar, Button, COLORS, Loaded, Mini, Modal, PageHead, Select, useModal } from '../../components/index.js';
import { useApi } from '../../lib/query.js';
import { useFilters } from '../../lib/useFilters.js';
import { DayModal } from './DayModal.jsx';
import { MonthSelect } from './parts.jsx';

const EMPLOYEE_LEGEND = [['Present', 'Present'], ['Absent', 'Absent'], ['Leave', 'On leave'], ['Holiday', 'Holiday / weekly off'], ['Incomplete', 'Incomplete']];
const COMPANY_LEGEND = [['Present', '≥ 85% present'], ['Incomplete', '75–85%'], ['Absent', '< 75%'], ['Holiday', 'Holiday / weekly off']];
/** Colour of an employee's day; every other status counts as present. */
const STATUS_COLOR = { 'On Leave': 'Leave', 'Weekly Off': 'Off', Holiday: 'Holiday', Incomplete: 'Incomplete', Absent: 'Absent', 'Not Joined': 'Off' };

/** The stylesheet's .cs-* colours lose against `.cal .d`, so the squares set them here. On a phone the colour is all they show. */
const BACKGROUND = { Present: 'green', Absent: 'red', Leave: 'purple', Holiday: 'grey', Off: 'grey', Incomplete: 'orange' };

/** What one square shows: { color, lines } */
function describe({ record, summary, workDay, holiday }) {
  if (record) return { color: STATUS_COLOR[record.status] || 'Present', lines: [record.status, record.firstIn != null && <span className="muted">{fmtTime(record.firstIn)}</span>] };
  if (!workDay) return { color: holiday ? 'Holiday' : 'Off', lines: [holiday || 'Weekly off'] };
  const { attendancePct: pct, absent, leave, incomplete } = summary;
  return { color: pct >= 85 ? 'Present' : pct >= 75 ? 'Incomplete' : 'Absent', lines: [<><b>{pct.toFixed(0)}%</b> present</>, `${absent} absent · ${leave} leave${incomplete ? ` · ${incomplete} inc.` : ''}`] };
}
function Square({ day, today, onOpen }) {
  const number = <span className="n">{+day.date.slice(8)}</span>;
  if (!day.record && !day.summary) return <div className="d na">{number}<span className="s muted">{day.date > today ? 'Upcoming' : 'No data'}</span></div>;
  const { color, lines } = describe(day);
  return <button type="button" className={`d cs-${color}${day.date === today ? ' today' : ''}`} title={fmtDate(day.date)} style={{ background: `var(--${BACKGROUND[color]}-s)` }} onClick={() => onOpen(day.date)}>{number}{lines.filter(Boolean).map((line, i) => <span className="s" key={i}>{line}</span>)}</button>;
}

/** Totals of one day for the whole company, or the caller's department. */
function CompanyDayModal({ date }) {
  const modal = useModal(); const go = useNavigate(); const query = useApi(`/attendance/calendar/${date}`);
  return <Modal title={`Attendance on ${fmtDate(date)}`} footer={<><Button onClick={modal.close}>Close</Button><Button kind="pri" onClick={() => { modal.close(); go(`/attendance/daily?date=${date}`); }}>Open daily register</Button></>}>
    <Loaded query={query}>{({ summary: s, departments }) => <>
      <div className="stat4 mb">{[['Present', s.present], ['Late', s.late], ['Absent', s.absent], ['On Leave', s.leave], ['Incomplete', s.incomplete], ['Attendance', `${s.attendancePct.toFixed(1)}%`]].map(([label, value]) => <Mini key={label} label={label}>{value}</Mini>)}</div>
      {departments.map((d) => <div className="hrow" key={d.code}><span>{d.name}</span><Bar parts={[{ value: d.attendancePct, color: COLORS.green }]} /><span className="num">{d.attendancePct.toFixed(0)}%</span></div>)}
    </>}</Loaded></Modal>;
}

export default function CalendarPage() {
  const { clock } = useApp(); const modal = useModal();
  const [f, setF] = useFilters({ month: monthOf(clock.date), employee: '' });
  const query = useApi('/attendance/calendar', { month: f.month, employeeId: f.employee });
  const options = useApi('/employees/options'); const people = (options.data?.rows || []).filter((e) => e.status === 'Active' || e.id === f.employee).sort((a, b) => a.name.localeCompare(b.name));

  return <>
    <PageHead title="Attendance Calendar" text="Month view of attendance. Pick an employee to see their own day-by-day status, or view the whole organisation." />
    <div className="card"><div className="filters">
      <MonthSelect months={query.data?.months} value={f.month} onChange={(month) => setF({ month })} />
      <Select label="Employee" all="All employees (organisation view)" options={people.map((e) => [e.id, `${e.name} (${e.id})`])} value={f.employee} onChange={(employee) => setF({ employee })} style={{ minWidth: 240 }} />
      <div className="legend" style={{ margin: '0 0 0 auto' }}>{(f.employee ? EMPLOYEE_LEGEND : COMPANY_LEGEND).map(([color, label]) => <span key={color}><i className={`cs-${color}`} style={{ border: '1px solid var(--line)' }} />{label}</span>)}</div></div>
      <div className="bd"><Loaded query={query}>{({ days, employee }) => <div className="cal">
        {WEEKDAYS.map((d) => <div className="dow" key={d}>{d}</div>)}{Array.from({ length: weekday(days[0].date) }, (_, i) => <div key={i} />)}
        {days.map((d) => <Square key={d.date} day={d} today={clock.date} onOpen={(date) => modal.open(employee ? <DayModal employeeId={employee.id} date={date} /> : <CompanyDayModal date={date} />)} />)}</div>}</Loaded></div></div>
  </>;
}
