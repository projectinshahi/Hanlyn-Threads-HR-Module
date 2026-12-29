import { RECORD_STATUSES, fmtDate, fmtMonth, inr, inr0 } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useApi } from '../../lib/query.js';
import { useFilters } from '../../lib/useFilters.js';
import { Button, COLORS, Card, Chart, DepartmentSelect, ExportButtons, Icon, Loaded, PageHead, Select, Table } from '../../components/index.js';

const REPORTS = [['summary', 'Monthly Payroll Summary'], ['emp', 'Employee-wise Salary Report'], ['dept', 'Department-wise Salary Report'], ['attded', 'Attendance Deduction Report'], ['ot', 'Overtime Payment Report'], ['lop', 'Unpaid Leave Deduction Report'], ['adv', 'Salary Advance Report'], ['loan', 'Loan Recovery Report'], ['net', 'Net Salary Payable Report'], ['paystat', 'Payroll Payment Status Report']];
const show = (c, v) => (v == null ? '—' : c.type === 'money' ? inr(v) : c.type === 'date' ? fmtDate(v) : v);
const Filter = ({ label, children }) => <div className="fld" style={{ display: 'grid' }}><label>{label}</label>{children}</div>;
/** The one amount worth adding up: a net column, or else the last amount that is not a rate or an average. */
const totalColumn = (columns) => { const money = columns.filter((c) => c.type === 'money'); return money.find((c) => /^net/i.test(c.label)) || money.filter((c) => !/avg|rate/i.test(c.label)).at(-1); };

export default function PayrollReportsPage() {
  const { can, clock, departmentName } = useApp(); const months = useApi('/payroll/months'); const previous = months.data?.previous || '';
  // An empty month means the previous one, so "all months" needs a value of its own.
  const [f, setF] = useFilters({ report: 'summary', year: clock.date.slice(0, 4), month: '', department: '', employee: '', status: '' }); const [id, title] = REPORTS.find(([k]) => k === f.report) || REPORTS[0];
  const wanted = f.month === 'all' ? '' : f.month || previous; const month = wanted.startsWith(f.year) ? wanted : '';
  const query = useApi(`/payroll/reports/${id}`, { year: f.year, month, department: f.department, employeeId: f.employee, status: f.status }, { enabled: !!previous, placeholderData: undefined }); const d = query.data;
  const all = (months.data?.rows || []).map((r) => r.month); const years = [...new Set(all.map((m) => m.slice(0, 4)))]; const person = d?.employees.find((e) => e.id === f.employee);
  const sub = `${month ? fmtMonth(month) : `All months ${f.year}`}${f.department ? ` · ${departmentName(f.department)}` : ''}${f.employee ? ` · ${person?.name || f.employee}` : ''}${f.status ? ` · ${f.status}` : ''}`;
  const sumOf = d && totalColumn(d.columns); const audit = (format) => { api.post('/audit/exports', { module: 'Payroll Reports', title, format }).catch(() => {}); };
  const build = () => ({ file: title.replace(/[^A-Za-z]+/g, '_'), title, subtitle: `${sub} · Bank details masked`, rows: d.rows, columns: d.columns.map((c) => ({ label: c.label, value: (r) => (c.type === 'money' ? r[c.key] : show(c, r[c.key])) })) });
  return <>
    <PageHead title="Payroll Reports" text="Ten payroll reports built from the same calculation data as the payroll dashboard." />
    <div className="grid" style={{ gridTemplateColumns: 'minmax(0,260px) minmax(0,1fr)' }} id="repGrid">
      <Card title="Reports" className="rep-side"><div className="rlist">{REPORTS.map(([k, name]) => <button type="button" key={k} className={k === id ? 'on' : ''} aria-pressed={k === id} onClick={() => setF({ report: k })}><Icon n="file" /><span>{name}</span></button>)}</div></Card>
      <div>
        <div className="card mb"><div className="hd"><h3>{title}</h3><span className="sub">{sub}</span></div>
          <div className="filters"><Filter label="Year"><Select label="Year" options={years} value={f.year} onChange={(year) => setF({ year })} /></Filter><Filter label="Month"><Select label="Month" options={[['all', 'All months'], ...all.filter((m) => m.startsWith(f.year)).map((m) => [m, fmtMonth(m)])]} value={month || 'all'} onChange={(v) => setF({ month: v })} /></Filter><Filter label="Department"><DepartmentSelect value={f.department} onChange={(department) => setF({ department })} /></Filter>
            <Filter label="Employee"><Select label="Employee" all="All employees" style={{ maxWidth: 220 }} options={(d?.employees || []).map((e) => [e.id, `${e.name} (${e.id})`])} value={f.employee} onChange={(employee) => setF({ employee })} /></Filter><Filter label="Payroll status"><Select label="Status" all="All" options={RECORD_STATUSES.slice(1)} value={f.status} onChange={(status) => setF({ status })} /></Filter>
            <Filter label={'\u00a0'}><Button onClick={() => setF({ year: clock.date.slice(0, 4), month: '', department: '', employee: '', status: '' })}>Reset</Button></Filter></div>
          <div className="filters" style={{ border: 0 }}><span className="muted sm">{d && <>{d.rows.length} rows{d.rows.length > 0 && sumOf && <> · Total {sumOf.label.toLowerCase()}: <b>{inr(d.rows.reduce((s, r) => s + (r[sumOf.key] || 0), 0))}</b></>}</>}</span><span style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>{can('payReports', 'edit') ? d && <ExportButtons build={build} onExported={audit} /> : <span className="muted sm">Export not permitted for your role</span>}</span></div></div>
        <Loaded query={months.isError ? months : query}>{(r) => <>{r.chart && <ReportChart chart={r.chart} title={title} />}<Card raw><Table key={id} rowKey="key" rows={r.rows} resetKey={JSON.stringify(f)} columns={r.columns.map((c) => ({ key: c.key, label: c.label, num: c.align === 'right', nowrap: true, render: (x) => show(c, x[c.key]) }))} /></Card></>}</Loaded>
      </div>
    </div>
  </>;
}

const ReportChart = ({ chart: c, title }) => <Card title="Chart" className="mb"><Chart type="bar" height="s" label={`${title} chart`} data={{ labels: c.labels, datasets: c.sets.map((s) => ({ label: s.label, data: s.data.map(Math.round), backgroundColor: COLORS[s.tone], borderRadius: 3, maxBarThickness: 26 })) }}
  options={{ indexAxis: c.horizontal ? 'y' : 'x', plugins: { legend: { display: true, position: 'bottom' }, tooltip: { callbacks: { label: (x) => `${x.dataset.label}: ${inr0(x.raw)}` } } }, scales: { x: { beginAtZero: true }, y: { beginAtZero: true } } }} /></Card>;
