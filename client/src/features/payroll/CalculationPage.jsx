import { WEEKDAYS, fmtDate, fmtDur, fmtMonth, fmtTime, inr, inr0, isMonthlyType, weekday } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { useFilters } from '../../lib/useFilters.js';
import { Badge, Button, Card, Empty, Icon, KeyValues, Loaded, Note, PageHead, Select, StatusBadge, Tag, useModal } from '../../components/index.js';
import { DayModal } from '../attendance/DayModal.jsx';
import { FlagList, MonthSelect, useMonthApi, usePayrollMonth } from './parts.jsx';
import { RecordModal, netSum } from './RecordModal.jsx';

export default function CalculationPage() {
  const [f, setF] = useFilters({ month: '', employee: '' }); const months = usePayrollMonth(f.month); const { month } = months;
  const run = useMonthApi(`/payroll/runs/${month}`, undefined, !!month); const people = (run.data?.rows || []).map((r) => r.employee).sort((a, b) => a.name.localeCompare(b.name));
  const id = (people.find((e) => e.id === f.employee) || people.find((e) => e.id === 'MRG-EMP-001') || people[0])?.id; const record = useMonthApi(`/payroll/records/${month}/${id}`, undefined, !!id);
  return <>
    <PageHead title="Attendance & Salary Calculation" text="See exactly how attendance becomes salary for one employee — every figure comes from the attendance records and the configured rules."><MonthSelect months={months.rows} value={month} onChange={(v) => setF({ month: v })} /><Select label="Employee" value={id} options={people.map((e) => [e.id, `${e.name} (${e.id})`])} onChange={(employee) => setF({ employee })} style={{ maxWidth: 260 }} /></PageHead>
    <Loaded query={months.query.isError ? months.query : run}>{() => (id ? <Loaded query={record}>{(d) => <Calculation d={d} month={month} />}</Loaded> : <Card><Empty icon="users" title="No employees with salary configured" /></Card>)}</Loaded>
  </>;
}

/** The calculation as steps: [title, text] */
function stepsOf({ record: r, policy }) {
  const a = r.attendance; const ded = (...codes) => r.deductions.filter((x) => codes.includes(x.code)); const join = (list) => list.map((x, i) => <div key={i}>{x}</div>);
  const steps = [['Attendance fetched from Attendance Management', `${a.workDays} scheduled working days · ${a.present} present · ${a.half} half day · ${a.paidLeave} approved paid leave · ${a.unpaidLeave} unpaid leave · ${a.absent} absent · ${a.incomplete} incomplete · ${a.late} late · ${a.workHours} net hours`]];
  if (isMonthlyType(r.type)) {
    const [lop] = ded('LOP'); const [att] = ded('ATT'); const late = ded('LATE', 'EARLY');
    steps.push(['Daily salary', <>{inr0(r.gross)} ÷ {r.basisDays} {{ working: 'working days', calendar: 'calendar days', fixed30: '(fixed 30)' }[policy.basis]} = <b>{inr(r.dailyRate)}</b></>],
      ['Unpaid leave deduction', lop ? <>{inr(r.dailyRate)} × {a.unpaidLeave + (policy.paidLeave === 'unpaid' ? a.paidLeave : 0)} = <b>{inr(lop.amount)}</b></> : 'None — approved paid leave is not deducted'],
      ['Attendance deduction', att ? <>{att.name.replace(/^Attendance Deduction /, '')} → <b>{inr(att.amount)}</b></> : 'None'],
      ['Late / early deduction', late.length ? join(late.map((x) => <>{x.name} <b>{inr(x.amount)}</b></>)) : `None — ${policy.late.on ? 'below the configured threshold' : 'no late deduction policy configured'}`]);
  } else steps.push(['Wages earned', join(r.earnings.filter((x) => x.code === 'WAGES').map((x) => <>{x.name} = <b>{inr(x.amount)}</b></>))]);
  const others = [...r.earnings.filter((x) => x.code === 'ADJ').map((x) => ['+', x]), ...r.deductions.filter((x) => !['LOP', 'ATT', 'LATE', 'EARLY'].includes(x.code)).map((x) => ['−', x])];
  steps.push(['Overtime earnings', r.overtimeAmount ? <>{r.overtimeHours} approved h × {inr(r.hourlyRate)} × rate = <b>{inr(r.overtimeAmount)}</b></> : 'None approved'],
    ['Approved adjustments & other deductions', others.length ? join(others.map(([sign, x]) => <>{x.name}: <b>{sign}{inr(x.amount)}</b></>)) : 'None'], ['Net salary', <>{netSum(r)} = <b style={{ fontSize: 16 }}>{inr(r.net)}</b></>]);
  return steps;
}
const policyRows = (p) => [['Payroll basis', { working: 'Scheduled working days', calendar: 'Calendar days', fixed30: 'Fixed 30 days' }[p.basis]], ['Approved paid leave', p.paidLeave === 'paid' ? 'Paid — not deducted' : 'Deducted'], ['Absence without leave', p.absent === 'lop' ? 'Loss of pay' : 'Held for HR review'], ['Half day', p.halfDay === 'half' ? 'Half-day deduction' : 'No deduction'],
  ['Incomplete punch', p.incomplete === 'hold' ? 'Paid as present; record held until HR review' : 'Paid as present; flagged only'], ['Late arrivals', p.late.on ? `Every ${p.late.every} late = ${p.late.days} day` : 'No deduction (no policy)'], ['Overtime', `${p.ot.approval ? 'Approved hours only' : 'All potential hours'} · weekday ×${p.ot.weekday}, holiday ×${p.ot.holiday}`]];

function Calculation({ d, month }) {
  const { clock } = useApp(); const modal = useModal(); const { record: r, days, policy } = d; const { employee: e } = r; const openDay = (date) => modal.open(<DayModal employeeId={e.id} date={date} />);
  return <>
    <div className="grid g2 mb">
      <Card title={`${e.name} · ${fmtMonth(month)}`} right={<Button small onClick={() => modal.open(<RecordModal employeeId={e.id} month={month} />)}>Full breakdown</Button>}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}><Badge>{r.status}</Badge><Tag>{r.type}</Tag><Tag>Gross {inr0(r.gross)}</Tag>{r.frozen && <Tag><Icon n="lock" /> Approved snapshot</Tag>}</div>
        <div className="csteps">{stepsOf(d).map(([title, text], i) => <div className="cstep" key={title}><span>{i + 1}</span><div><b>{title}</b><div>{text}</div></div></div>)}</div></Card>
      <Card title="Validation & policy applied"><FlagList flags={r.flags} /><div className="mt"><KeyValues rows={policyRows(policy)} /></div></Card>
    </div>
    {days ? <Card title="Day-by-day attendance and payroll treatment" sub="Click a day for its punch timeline" raw><div className="tw"><table className="t"><thead><tr><th>Date</th><th>Attendance status</th><th>First IN</th><th>Last OUT</th><th className="num">Net hours</th><th>Payroll treatment</th></tr></thead><tbody>
      {days.map(({ date, record: x, treatment }) => { const past = x && date <= clock.date; return <tr key={date} {...(past ? { className: 'click', tabIndex: 0, onClick: () => openDay(date), onKeyDown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openDay(date); } } } : {})}>
        <td className="nw">{fmtDate(date)} <span className="muted sm">{WEEKDAYS[weekday(date)]}</span></td><td>{x ? <StatusBadge status={x.status} /> : <Badge tone="grey">{treatment || '—'}</Badge>}</td><td className="nw">{x ? fmtTime(x.firstIn) : '—'}</td><td className="nw">{x ? (x.open ? 'Inside' : fmtTime(x.lastOut)) : '—'}</td><td className="num">{x ? fmtDur(x.netMinutes) : '—'}</td><td className="sm">{treatment}{x?.status === 'On Leave' && <> <Tag>{x.leaveType}</Tag></>}</td></tr>; })}
    </tbody></table></div></Card> : <Card><Note tone="grey" icon="lock">{fmtMonth(month)} was paid from a stored snapshot. There are no daily punch records for that month in the attendance history.</Note></Card>}
  </>;
}
