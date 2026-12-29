import { useNavigate } from 'react-router-dom';
import { PAY_TYPES, PAY_TYPE_SHORT, fmtMonth, inr0 } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Badge, Button, DepartmentSelect, ExportButtons, IconButton, Loaded, Note, PageHead, SearchInput, Select, Table, Tag, useModal } from '../../components/index.js';
import { useApi } from '../../lib/query.js';
import { matches, useFilters } from '../../lib/useFilters.js';
import { RowActions, useEmployeeColumns } from './parts.jsx';
import { SalaryForm } from './SalaryForm.jsx';
import { SalaryHistory } from './SalaryHistory.jsx';

const rate = (s) => (s ? s.gross || s.daily || s.hourly : null);

export default function SalariesPage() {
  const { can, departmentName } = useApp(); const modal = useModal(); const go = useNavigate(); const query = useApi('/payroll/salaries'); const [f, setF] = useFilters({ q: '', department: '', type: '', configured: '' }); const edit = can('paySetup', 'edit'); const person = useEmployeeColumns();
  const rows = (query.data?.rows || []).filter(({ employee: e, salary: s }) => matches(f.q, e.name, e.id) && (!f.department || e.department === f.department) && (!f.type || s?.type === f.type) && (!f.configured || (f.configured === 'yes') === !!s));
  const miss = query.data?.missing || 0; const openForm = (e) => modal.open(<SalaryForm employeeId={e.id} name={e.name} />);
  const columns = [person.employee, person.department, { key: 'designation', label: 'Designation', sort: (r) => r.employee.designation, render: (r) => r.employee.designation },
    { key: 'type', label: 'Salary Type', sort: (r) => r.salary?.type || '', render: (r) => (r.salary ? <Tag>{PAY_TYPE_SHORT[r.salary.type]}</Tag> : <Badge>Not configured</Badge>) }, { key: 'template', label: 'Structure', sort: (r) => r.templateName || '', render: (r) => r.templateName || '—' },
    { key: 'gross', label: 'Gross / Rate', num: true, nowrap: true, sort: (r) => rate(r.salary) ?? -1, render: ({ salary: s }) => (s ? <>{inr0(rate(s))}<span className="muted sm"> {s.gross ? '/mo' : s.daily ? '/day' : '/hr'}</span></> : '—') },
    { key: 'ot', label: 'Overtime', sort: (r) => (r.salary?.otEligible ? 1 : 0), render: ({ salary: s }) => (!s ? '—' : s.otEligible ? `×${s.otMultiplier}` : <span className="muted">Not eligible</span>) }, { key: 'from', label: 'Effective From', nowrap: true, sort: (r) => r.salary?.effectiveFrom || '', render: (r) => (r.salary ? fmtMonth(r.salary.effectiveFrom) : '—') },
    { key: 'pay', label: 'Payment', sort: (r) => r.salary?.paymentMethod || '', render: (r) => (r.salary ? <span className="sm">{r.salary.bankMasked}</span> : '—') }, { key: 'status', label: 'Payroll Status', sort: (r) => r.salary?.status || '', render: (r) => (r.salary ? <Badge>{r.salary.status}</Badge> : '—') },
    { key: 'actions', label: 'Actions', sortable: false, render: ({ employee: e, salary: s }) => <RowActions>{edit && (s ? <IconButton icon="edit" label="Edit salary" onClick={() => openForm(e)} /> : <Button small kind="pri" icon="plus" onClick={() => openForm(e)}>Add</Button>)}{s && <IconButton icon="clock" label="Salary history" onClick={() => modal.open(<SalaryHistory employeeId={e.id} name={e.name} />)} />}</RowActions> }];
  const build = () => ({ file: 'Employee_Salary_Setup', title: 'Employee Salary Setup', subtitle: 'Bank details masked', rows, columns: [['Employee ID', (r) => r.employee.id], ['Name', (r) => r.employee.name], ['Department', (r) => departmentName(r.employee.department)], ['Salary Type', (r) => r.salary?.type || 'Not configured'], ['Structure', (r) => r.templateName], ['Gross / Rate', (r) => rate(r.salary)], ['OT Eligible', (r) => (r.salary ? (r.salary.otEligible ? 'Yes' : 'No') : '')], ['Effective From', (r) => (r.salary ? fmtMonth(r.salary.effectiveFrom) : '')], ['Payment', (r) => r.salary?.bankMasked], ['Status', (r) => r.salary?.status]].map(([label, value]) => ({ label, value })) });
  return <>
    <PageHead title="Employee Salary Setup" text="Individual salary for each existing employee — linked to the same employee records, never duplicated. Every change is kept in salary history.">{(can('payReports', 'edit') || edit) && <ExportButtons build={build} formats={['csv', 'xlsx']} />}</PageHead>
    {miss > 0 && <Note tone="orange" className="mb"><b>{miss} active employee{miss > 1 ? 's have' : ' has'} no salary configured</b> and will be left out of payroll. <button type="button" className="linkbtn" onClick={() => setF({ configured: 'no' })}>Show them</button></Note>}
    <div className="card"><div className="filters"><SearchInput value={f.q} onChange={(q) => setF({ q })} placeholder="Search name or ID" /><DepartmentSelect value={f.department} onChange={(department) => setF({ department })} /><Select label="Salary type" all="All salary types" options={PAY_TYPES} value={f.type} onChange={(type) => setF({ type })} /><Select label="Configured" all="All" options={[['yes', 'Configured'], ['no', 'Not configured']]} value={f.configured} onChange={(configured) => setF({ configured })} /><span className="muted sm" style={{ marginLeft: 'auto' }}>{rows.length} employees</span></div>
      <Loaded query={query}>{() => <Table columns={columns} rows={rows} rowKey={(r) => r.employee.id} resetKey={JSON.stringify(f)} onRow={can('employees') ? (r) => go(`/employees/${r.employee.id}?tab=salary`) : undefined} />}</Loaded></div>
  </>;
}
