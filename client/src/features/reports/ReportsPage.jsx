import { useMemo, useState } from 'react';
import { addDays, diffDays, fmtDate, fmtDayMonth, isDate } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { AreaSelect, Button, COLORS, Card, Chart, DateInput, DepartmentSelect, Empty, ExportButtons, Icon, Legend, Loaded, Note, PageHead, Select, StatusBadge, Table, Tip, toast } from '../../components/index.js';
import { LIVE_MS, useApi } from '../../lib/query.js';
import { useFilters } from '../../lib/useFilters.js';
import { TimeInside, recordExport, useMinuteNow } from '../live/parts.jsx';
import { formatValue, sortValue } from './format.js';

const MAX_DAYS = 92;
const REPORTS = [
  { id: 'daily', title: 'Daily Attendance Report', icon: 'clip', text: 'Employee-wise status, first IN, last OUT, punch count and duration for each day.' },
  { id: 'monthly', title: 'Monthly Attendance Report', icon: 'calg', text: 'Present / absent / leave days, late and early counts per employee for the period.' },
  { id: 'employee', title: 'Employee-wise Attendance Report', icon: 'user', text: 'Day-by-day attendance for one employee.' },
  { id: 'dept', title: 'Department-wise Attendance Report', icon: 'bld', text: 'Attendance and presence summary by department.' },
  { id: 'late', title: 'Late Arrival Report', icon: 'clock', text: 'Arrivals after shift start + grace period.' },
  { id: 'early', title: 'Early Exit Report', icon: 'out', text: 'Final exits before the configured shift end.' },
  { id: 'hours', title: 'Working Hours Report', icon: 'timer', text: 'Total time inside vs net working hours per employee.' },
  { id: 'occ', title: 'Live Occupancy Report', icon: 'door', text: 'People currently inside, grouped by last punch area.' },
  { id: 'machine', title: 'Machine-wise Activity Report', icon: 'mach', text: 'Events by machine and area; machine sync status.' },
  { id: 'inc', title: 'Incomplete Punch Report', icon: 'warn', text: 'Unmatched, duplicate or ambiguous punch sequences.' },
];

export default function ReportsPage() {
  const { clock } = useApp();
  const defaults = { from: addDays(clock.date, -6), to: clock.date, department: '', employee: '', area: '', q: '' };
  const [{ report: id, ...applied }, setF] = useFilters({ report: 'daily', ...defaults });
  const report = REPORTS.find((r) => r.id === id) || REPORTS[0];
  const reset = () => { setF(defaults); toast('Filters reset'); };
  return <>
    <PageHead title="Reports & Analytics" text="Choose a report, set filters, apply, then export to Excel, CSV or PDF." />
    <div className="grid" id="repGrid" style={{ gridTemplateColumns: 'minmax(0,260px) minmax(0,1fr)' }}>
      <Card title="Reports" className="rep-side"><div className="rlist">{REPORTS.map((r) => <button type="button" key={r.id} className={r === report ? 'on' : ''} aria-current={r === report || undefined} onClick={() => setF({ report: r.id })}><Icon n={r.icon} /><span>{r.title}</span></button>)}</div></Card>
      <Report key={report.id} report={report} applied={applied} apply={setF} reset={reset} />
    </div>
  </>;
}

function Report({ report, applied, apply, reset }) {
  const { can, departmentName, areaName } = useApp(); const minuteNow = useMinuteNow(); const path = `/reports/${report.id}`;
  const missing = report.id === 'employee' && !applied.employee;
  const { q, employee: employeeId, area: areaId, ...range } = applied;
  const data = useApi(path, { ...range, employeeId, areaId }, { enabled: !missing, refetchInterval: report.id === 'occ' ? LIVE_MS : false });
  const people = useApi('/employees/options', undefined, { staleTime: 60_000 }).data?.rows || [];
  const { columns, rows } = useMemo(() => search(data.data, q), [data.data, q]);

  const from = data.data?.from || applied.from; const to = data.data?.to || applied.to;
  const subtitle = [`${fmtDate(from)} – ${fmtDate(to)}`, applied.department && departmentName(applied.department), areaId && areaName(areaId), employeeId && (people.find((e) => e.id === employeeId)?.name || employeeId)].filter(Boolean).join(' · ');
  // Time inside runs on, so an export uses the moment of the click.
  const value = (c) => (r) => formatValue(c, c.key === 'timeInside' ? minuteNow() - r.since : r[c.key]);
  const build = () => ({ file: report.title.replace(/[^A-Za-z]+/g, '_'), title: report.title, subtitle, rows, columns: columns.map((c) => ({ label: c.label, value: value(c) })) });
  const ready = !missing && data.data && !data.isPlaceholderData;

  return <div>
    <Card title={report.title} sub={report.text} raw className="mb">
      <Filters key={JSON.stringify(applied)} applied={applied} people={people} apply={apply} reset={reset} />
      <div className="filters" style={{ border: 0 }}><span className="muted sm">{subtitle} · {ready ? rows.length.toLocaleString('en-IN') : 0} rows<DemoData /></span><span style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {can('reports', 'edit') ? ready && <ExportButtons build={build} onExported={(format) => recordExport(report.title, format)} /> : <span className="muted sm">Export not permitted for your role</span>}</span></div>
    </Card>
    {missing ? <Card><Empty icon="user" title="Choose an employee" text="Select an employee in the filters to run this report." /></Card> : <Loaded query={data}>{(d) => <>
      {d.note && <Note className="mb">{d.note}</Note>}
      {d.chart && <ReportChart chart={d.chart} title={report.title} />}
      <Card raw><Table columns={tableColumns(columns)} rows={rows} rowKey="key" resetKey={JSON.stringify(applied)} /></Card>
    </>}</Loaded>}
  </div>;
}
const DemoData = () => (useApp().clock.demo ? ' · Demo data' : null);

/** Keeps the rows in which any column, as shown, contains the text. */
function search(data, text) {
  if (!data) return { columns: [], rows: [] };
  const q = text.trim().toLowerCase();
  return { columns: data.columns, rows: q ? data.rows.filter((r) => data.columns.some((c) => String(formatValue(c, r[c.key])).toLowerCase().includes(q))) : data.rows };
}
const tableColumns = (columns) => columns.map((c) => ({
  key: c.key, label: c.label, num: c.align === 'right', nowrap: true, sort: c.key === 'timeInside' ? (r) => -r.since : (r) => sortValue(c, r[c.key]),
  render: (r) => (c.type === 'status' ? <StatusBadge status={r[c.key]} /> : c.key === 'timeInside' ? <TimeInside since={r.since} /> : formatValue(c, r[c.key])),
}));

/** Nothing happens until Apply Filter is pressed. */
function Filters({ applied, people, apply, reset }) {
  const [draft, setDraft] = useState(applied); const set = (key) => (value) => setDraft({ ...draft, [key]: value });
  const changed = JSON.stringify(draft) !== JSON.stringify(applied);
  const submit = (e) => {
    e.preventDefault(); const [from, to] = [draft.from, draft.to].sort();
    if (diffDays(to, from) >= MAX_DAYS) return toast(`Choose at most ${MAX_DAYS} days`, 'err');
    apply({ ...draft, from, to }); return toast('Filters applied');
  };
  const options = people.filter((e) => e.status === 'Active' || e.id === draft.employee).map((e) => [e.id, `${e.name} (${e.id})`]);
  if (draft.employee && !options.some(([id]) => id === draft.employee)) options.unshift([draft.employee, draft.employee]);
  return <form className="filters" onSubmit={submit}>
    <Labelled label="From"><DateInput label="From" value={draft.from} onChange={set('from')} /></Labelled><Labelled label="To"><DateInput label="To" value={draft.to} onChange={set('to')} /></Labelled>
    <Labelled label="Department"><DepartmentSelect value={draft.department} onChange={set('department')} /></Labelled>
    <Labelled label="Employee"><Select label="Employee" all="All employees" options={options} value={draft.employee} onChange={set('employee')} style={{ maxWidth: 220 }} /></Labelled>
    <Labelled label={<>Area <Tip text="Employees: their assigned machine’s area. Machine report: the machine’s area. Occupancy: last punch area." /></>}><AreaSelect value={draft.area} onChange={set('area')} /></Labelled>
    <Labelled label="Search" wide><input className="inp" aria-label="Search" value={draft.q} onChange={(e) => set('q')(e.target.value)} placeholder="Search within results" /></Labelled>
    <Labelled label={'\u00a0'}><div style={{ display: 'flex', gap: 8 }}><Button type="submit" kind="pri" icon="filter">Apply Filter{changed && ' •'}</Button><Button onClick={() => { setDraft(applied); reset(); }}>Reset</Button></div></Labelled>
  </form>;
}

/** A grid, not the usual flex column: on phones .filters stretches flex children, which would make each box 140px tall. */
const Labelled = ({ label, wide, children }) => <div className="fld" style={{ display: 'grid', ...(wide ? { flex: '1 1 180px' } : {}) }}><label>{label}</label>{children}</div>;

function ReportChart({ chart, title }) {
  const datasets = chart.sets.map((s) => ({ label: s.label, data: s.data, backgroundColor: COLORS[s.tone], borderRadius: 3, maxBarThickness: 28, ...(chart.stacked ? { stack: 's' } : {}) }));
  return <Card title="Chart" className="mb" right={<div style={{ marginBottom: -12 }}><Legend items={chart.sets.map((s) => [s.label, COLORS[s.tone]])} /></div>}>
    <Chart type={chart.type} height="s" label={`${title} chart`} data={{ labels: chart.labels.map((l) => (isDate(l) ? fmtDayMonth(l) : l)), datasets }}
      options={{ indexAxis: chart.horizontal ? 'y' : 'x', scales: { x: { stacked: chart.stacked, beginAtZero: true, ticks: { maxTicksLimit: 14 } }, y: { stacked: chart.stacked, beginAtZero: true } } }} /></Card>;
}
