import { useNavigate } from 'react-router-dom';
import { fmtDate, fmtDur, fmtMonthShort, monthOf } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { DepartmentSelect, ExportButtons, Loaded, PageHead, Table } from '../../components/index.js';
import { useApi } from '../../lib/query.js';
import { useFilters } from '../../lib/useFilters.js';
import { Colored, Count, EmployeeSearch, MonthSelect, matchesPerson, usePersonColumns } from './parts.jsx';

const tone = (pct) => (pct >= 90 ? 'green' : pct >= 75 ? 'orange' : 'red');

export default function MonthlyPage() {
  const { clock } = useApp(); const go = useNavigate(); const person = usePersonColumns();
  const [f, setF] = useFilters({ month: monthOf(clock.date), department: '', q: '' });
  const query = useApi('/attendance/monthly', { month: f.month, department: f.department }); const data = query.data;
  const rows = (data?.rows || []).filter(matchesPerson(f.q)); const average = rows.length ? rows.reduce((sum, r) => sum + r.attendancePct, 0) / rows.length : 0;

  const columns = [
    person.name, person.department, { key: 'workDays', label: 'Working Days', num: true }, { key: 'present', label: 'Present Days', num: true }, { key: 'absent', label: 'Absent Days', num: true },
    { key: 'leave', label: 'Leave Days', num: true }, { key: 'late', label: 'Late Count', num: true }, { key: 'early', label: 'Early Exit Count', num: true },
    { key: 'averageNet', label: 'Average Hours', num: true, nowrap: true, render: (r) => fmtDur(r.averageNet) },
    { key: 'attendancePct', label: 'Attendance %', num: true, tip: '(Present days − ½ × Half days) ÷ working days. Leave counts as not present.', render: (r) => <Colored bold tone={tone(r.attendancePct)}>{r.attendancePct.toFixed(1)}%</Colored> },
  ];
  const build = () => ({
    file: `Monthly_Attendance_${data?.month || f.month}`, title: `Monthly Attendance Summary – ${fmtMonthShort(data?.month || f.month)}`, subtitle: data ? `${fmtDate(data.from)} to ${fmtDate(data.to)}` : '', rows,
    columns: [person.exportId, person.exportName, person.exportDepartment, ...[['Working Days', 'workDays'], ['Present', 'present'], ['Absent', 'absent'], ['Leave', 'leave'], ['Late', 'late'], ['Early Exit', 'early']].map(([label, key]) => ({ label, value: (r) => r[key] })),
      { label: 'Avg Hours', value: (r) => fmtDur(r.averageNet) }, { label: 'Attendance %', value: (r) => r.attendancePct.toFixed(1) }],
  });

  return <>
    <PageHead title="Monthly Attendance" text="Month-wise summary of working days, presence, leave, late arrivals and early exits per employee."><ExportButtons build={build} /></PageHead>
    <div className="card"><div className="filters">
      <MonthSelect months={data?.months} value={f.month} onChange={(month) => setF({ month })} /><DepartmentSelect value={f.department} onChange={(department) => setF({ department })} /><EmployeeSearch f={f} setF={setF} />
      {data && <Count>Data: {fmtDate(data.from)} – {fmtDate(data.to)} · Average {average.toFixed(1)}%</Count>}</div>
      <Loaded query={query}>{() => <Table caption="Monthly attendance" columns={columns} rows={rows} rowKey="employeeId" onRow={(r) => go(`/employees/${r.employeeId}`)} resetKey={JSON.stringify(f)} />}</Loaded></div>
  </>;
}
