import { useNavigate } from 'react-router-dom';
import { fmtMonth, fmtStamp, inr, inr0, r2 } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Badge, Button, COLORS, Card, Chart, Empty, KeyValues, Kpi, Loaded, Mini, Note, PageHead, Tag } from '../../components/index.js';
import { useFilters } from '../../lib/useFilters.js';
import { MonthSelect, plural, useMonthApi, usePayrollMonth } from './parts.jsx';

export default function PayrollDashboardPage() {
  const { can } = useApp(); const go = useNavigate(); const [f, setF] = useFilters({ month: '' }); const { rows, month, query } = usePayrollMonth(f.month);
  const data = useMonthApi('/payroll/dashboard', { month }, !!month);
  return <>
    <PageHead title="Payroll Overview" text="Salary cost, deductions and payroll progress — calculated from employee salaries and the attendance records already in this system.">
      <MonthSelect months={rows} value={month} onChange={(v) => setF({ month: v })} />{can('payRun') && <Button kind="pri" icon="file" onClick={() => go(`/payroll/run?month=${month}`)}>Open Payroll</Button>}
    </PageHead>
    <Loaded query={query.isError ? query : data}>{(d) => <Overview d={d} />}</Loaded>
  </>;
}

function Overview({ d }) {
  const { totals: t, status, impact } = d; const label = fmtMonth(d.month);
  const kpis = [['Total Employees', d.activeEmployees, 'users', 'blue', 'Active employees in the attendance system.'], ['Eligible for Payroll', t.employees, 'uchk', 'green', 'Active employees with an active salary configuration for this month.'],
    ['Total Monthly Gross', inr0(t.gross), 'file', 'blue', 'Sum of monthly gross (or wages earned for daily/hourly staff).'], ['Total Deductions', inr0(t.deductions), 'ux', 'red', 'Attendance, unpaid leave, recoveries, other and statutory deductions.'],
    ['Total Overtime Amount', inr0(t.overtime), 'timer', 'purple', `Approved overtime only · ${t.overtimeHours} hours`], ['Net Salary Payable', inr0(t.net), 'ok', 'green', 'Total earnings minus total deductions, after rounding.'],
    ['Payroll Processed', t.processed, 'check', 'green', 'Records with payslips generated or paid.'], ['Payroll Pending', t.employees - t.processed, 'clock', 'orange', 'Eligible records not yet processed.']];
  const bar = (name, key, color) => ({ label: name, data: d.departments.map((x) => Math.round(x[key])), backgroundColor: color, borderRadius: 3, maxBarThickness: 18 });
  return <>
    {status === 'Not Generated' && <Note className="mb">Payroll for {label} has not been generated. Figures below are a <b>live projection</b> from current attendance.</Note>}
    <div className="kpis">{kpis.map(([name, value, icon, tone, tip]) => <Kpi key={name} label={name} value={value} icon={icon} tone={tone} tip={tip} />)}</div>
    <div className="grid g2 mb">
      <Card title="Monthly Payroll Summary"><KeyValues rows={[['Payroll month', label], ['Employees in payroll', t.employees], ['Total gross salary', inr(t.gross)], ['Total deductions', inr(t.deductions)], ['Overtime', inr(t.overtime)], ['Total net salary', <b key="n">{inr(t.net)}</b>], ['Payroll status', <Badge key="s">{status}</Badge>], ['Needs review', plural(t.needsReview, 'record')]]} /></Card>
      <Card title="Payroll Processing Status">
        <div className="pflow">{d.flow.map((s) => <div key={s.label} className={s.count ? 'on' : ''}><b>{s.count}</b><span>{s.label}</span></div>)}</div>
        <p className="muted sm" style={{ margin: '12px 0 0' }}>Run status for {label}: <Badge>{status}</Badge>. {status === 'Under Review' ? 'Waiting for management approval.' : status === 'Approved' ? 'Locked — corrections only through adjustments.' : ''}</p>
      </Card>
    </div>
    <div className="grid g2 mb">
      <Card title="Department-wise Payroll" sub="Gross vs net">{d.departments.length ? <Chart type="bar" label="Salary expenditure by department" data={{ labels: d.departments.map((x) => x.name), datasets: [bar('Total earnings', 'earnings', COLORS.blue), bar('Net payable', 'net', COLORS.green)] }}
        options={{ indexAxis: 'y', plugins: { legend: { display: true, position: 'bottom' }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${inr0(c.raw)}` } } }, scales: { x: { beginAtZero: true, ticks: { callback: (v) => `₹${(v / 1e5).toFixed(1)}L` } }, y: {} } }} /> : <Empty icon="chart" title="No payroll for this month" />}</Card>
      <Card title="Attendance Impact on Payroll">
        <div className="stat4"><Mini label="Present days">{impact.present}</Mini><Mini label="Absent days">{impact.absent}</Mini><Mini label="Leave days">{impact.leave} <span className="muted sm">({impact.unpaid} unpaid)</span></Mini><Mini label="Late arrivals">{impact.late}</Mini><Mini label="Overtime hours">{r2(impact.overtimeHours)}</Mini><Mini label="Employees with exceptions">{impact.exceptions}</Mini></div>
        <p className="muted sm" style={{ margin: '10px 0 0' }}>Pulled from Attendance Management — not re-entered.</p>
      </Card>
    </div>
    <Card title="Recent Payroll Activity" raw>{d.activity.length ? <div className="tw"><table className="t"><tbody>{d.activity.map((a) => <tr key={a.id}><td><Tag>{a.action}</Tag></td><td>{a.description}</td><td className="nw">{a.user}</td><td className="nw muted">{fmtStamp(a.at)}</td></tr>)}</tbody></table></div> : <Empty title="No payroll activity yet" />}</Card>
  </>;
}
