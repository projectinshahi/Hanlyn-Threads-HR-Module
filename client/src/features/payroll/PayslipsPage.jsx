import { useNavigate } from 'react-router-dom';
import { fmtMonth, inr } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/query.js';
import { matches, useFilters } from '../../lib/useFilters.js';
import { Badge, Button, Card, DepartmentSelect, Empty, Loaded, PageHead, SearchInput, Table, useModal } from '../../components/index.js';
import { MonthSelect, RowActions, isLocked, plural, useEmployeeColumns, useMonthApi, usePayrollMonth } from './parts.jsx';
import { DownloadButton, PayslipModal } from './PayslipModal.jsx';

const latestLocked = (m) => m.rows.findLast((r) => r.locked)?.month || m.previous;

export default function PayslipsPage() {
  const { can } = useApp(); const modal = useModal(); const go = useNavigate(); const person = useEmployeeColumns(); const [f, setF] = useFilters({ month: '', q: '', department: '' }); const months = usePayrollMonth(f.month, latestLocked); const { month } = months; const edit = can('payslips', 'edit');
  const query = useMonthApi('/payroll/payslips', { month }, !!month); const all = query.data?.rows || []; const rows = all.filter(({ employee: e }) => matches(f.q, e.name, e.id) && (!f.department || e.department === f.department));
  const locked = isLocked(query.data?.status); const waiting = locked ? all.filter((r) => !r.payslip).length : 0; const open = (r) => modal.open(<PayslipModal employeeId={r.employee.id} month={month} />);
  const generate = useAction((employeeId) => api.post(`/payroll/payslips/${month}`, employeeId ? { employeeId } : {}), { success: ({ generated: n }, one) => (one ? 'Payslip generated' : `${n} payslips generated`) });
  const columns = [person.employee, person.department, { key: 'number', label: 'Payslip No.', nowrap: true, sort: (r) => r.payslip?.number || '', render: (r) => r.payslip?.number || <span className="muted">Not generated</span> },
    ...[['totalEarnings', 'Earnings'], ['totalDeductions', 'Deductions']].map(([key, label]) => ({ key, label, num: true, nowrap: true, render: (r) => inr(r[key]) })), { key: 'net', label: 'Net Pay', num: true, nowrap: true, render: (r) => <b>{inr(r.net)}</b> }, { key: 'status', label: 'Status', render: (r) => <Badge>{r.status}</Badge> },
    { key: 'actions', label: 'Actions', sortable: false, render: (r) => <RowActions>{r.payslip ? <><Button small onClick={() => open(r)}>View</Button><DownloadButton month={month} employeeId={r.employee.id} /></> : edit ? <Button small kind="pri" disabled={generate.isPending} onClick={() => generate.mutate(r.employee.id)}>Generate</Button> : '—'}</RowActions> }];
  return <>
    <PageHead title="Payslips" text="Official payslips are generated only from approved payroll. Download as PDF or print."><MonthSelect months={months.rows} value={month} onChange={(v) => setF({ month: v })} />{waiting > 0 && edit && <Button kind="pri" icon="file" busy={generate.isPending} onClick={() => generate.mutate()}>Generate {plural(waiting, 'payslip')}</Button>}</PageHead>
    <Loaded query={months.query.isError ? months.query : query}>{({ status }) => (!locked ? <Card raw><Empty icon="lock" title={`No official payslips for ${fmtMonth(month)} yet`} text={`Payroll status is “${status}”. Payslips can be generated after the payroll is approved.`}>{can('payRun') && <div style={{ marginTop: 14 }}><Button onClick={() => go(`/payroll/run?month=${month}`)}>Open payroll processing</Button></div>}</Empty></Card>
      : <div className="card"><div className="filters"><SearchInput value={f.q} onChange={(q) => setF({ q })} placeholder="Search by employee" /><DepartmentSelect value={f.department} onChange={(department) => setF({ department })} /><span className="muted sm" style={{ marginLeft: 'auto' }}>{rows.length} records · {rows.filter((r) => r.payslip).length} payslips</span></div>
        <Table columns={columns} rows={rows} rowKey={(r) => r.employee.id} resetKey={JSON.stringify(f)} onRow={(r) => r.payslip && open(r)} /></div>)}</Loaded>
  </>;
}
