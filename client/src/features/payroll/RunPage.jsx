import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PAY_TYPE_SHORT, RECORD_STATUSES, fmtMonth, fmtStamp, inr, inr0 } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/query.js';
import { matches, useFilters } from '../../lib/useFilters.js';
import { Badge, Button, Card, CategorySelect, DepartmentSelect, Empty, Icon, IconButton, Loaded, Mini, Note, PageHead, SearchInput, Select, Table, Tag, toast, useModal } from '../../components/index.js';
import { AdjustmentForm } from './AdjustmentForm.jsx';
import { ExceptionsModal } from './ExceptionsModal.jsx';
import { ExcelButton, MonthSelect, NameCell, RowActions, Stepper, isLocked, plural, useEmployeeColumns, useMonthApi, usePayrollMonth } from './parts.jsx';
import { PayslipModal } from './PayslipModal.jsx';
import { RecordModal } from './RecordModal.jsx';
import { GenerateModal, RunActions } from './runActions.jsx';

export default function RunPage() {
  const [f, setF] = useFilters({ month: '', department: '', category: '', status: '', q: '' }); const months = usePayrollMonth(f.month); const { month, inProgress } = months; const query = useMonthApi(`/payroll/runs/${month}`, undefined, !!month); const d = query.data;
  return <>
    <PageHead title="Monthly Payroll Processing" text="Generate payroll from attendance, check exceptions, review, approve, issue payslips and record payment.">{d && <RunActions month={month} data={d} inProgress={inProgress} />}</PageHead>
    <div className="card mb"><div className="filters" style={{ border: 0 }}><MonthSelect months={months.rows} value={month} onChange={(v) => setF({ month: v })} /><DepartmentSelect value={f.department} onChange={(department) => setF({ department })} /><CategorySelect value={f.category} onChange={(category) => setF({ category })} /><Select label="Payroll status" all="All payroll statuses" options={RECORD_STATUSES.slice(1)} value={f.status} onChange={(status) => setF({ status })} />{d && <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>Run status <Badge>{d.status}</Badge></span>}</div>
      <div className="bd" style={{ borderTop: '1px solid var(--line2)' }}><Stepper status={d?.status || 'Not Generated'} /></div></div>
    <Loaded query={months.query.isError ? months.query : query}>{(data) => (data.status === 'Not Generated' ? <NotGenerated d={data} month={month} /> : <Run key={month} d={data} month={month} inProgress={inProgress} f={f} setF={setF} />)}</Loaded>
  </>;
}

function NotGenerated({ d, month }) {
  const { can, departmentScope } = useApp(); const modal = useModal();
  return <Card raw><div className="empty" style={{ padding: '48px 16px' }}><Icon n="file" /><b>Payroll for {fmtMonth(month)} has not been generated</b>{d.eligible - d.missing.length} employees are ready. Generating fetches their attendance for the month, validates it and calculates salary.
    <div style={{ marginTop: 16 }}>{can('payRun', 'edit') && !departmentScope ? <Button kind="pri" icon="file" onClick={() => modal.open(<GenerateModal month={month} />)}>Generate Payroll</Button> : <span className="muted">Your role cannot generate payroll.</span>}</div></div></Card>;
}

const names = (list) => `${list.slice(0, 5).map((e) => `${e.name} (${e.id})`).join(', ')}${list.length > 5 ? ` and ${list.length - 5} more` : ''}`;

function Run({ d, month, inProgress, f, setF }) {
  const { can } = useApp(); const { run, status, totals: t, rows: all } = d; const [byAbsence, setByAbsence] = useState(0); const locked = isLocked(status);
  const rows = all.filter((r) => matches(f.q, r.employee.name, r.employee.id) && (!f.department || r.employee.department === f.department) && (!f.category || r.employee.category === f.category) && (!f.status || r.status === f.status));
  return <>
    {locked && <Note tone="green" icon="lock" className="mb"><b>Payroll {status.toLowerCase()} — locked.</b> Approved by {run.approvedBy || '—'} on {fmtStamp(run.approvedAt)}. Figures are a frozen snapshot; later attendance changes do not alter them. Corrections go through Deductions & Adjustments.</Note>}
    {d.leftOut.length > 0 && <Note tone="orange" className="mb"><b>{plural(d.leftOut.length, 'inactive employee')} attended in {fmtMonth(month)} but {d.leftOut.length === 1 ? 'is' : 'are'} not in this payroll:</b> {names(d.leftOut)}. Settle their pay separately, or make them active before approval.</Note>}
    <div className="stat4 mb">{[['Employees', t.employees], ['Gross', inr0(t.gross)], ['Overtime', inr0(t.overtime)], ['Deductions', inr0(t.deductions)], ['Net payable', inr0(t.net)], ['Needs review', t.needsReview]].map(([label, value]) => <Mini key={label} label={label}>{value}</Mini>)}</div>
    {!locked && <Validation d={d} month={month} inProgress={inProgress} onShowAbsent={() => { toast('Sorted by absent days'); setByAbsence(byAbsence + 1); }} />}
    <div className="card"><div className="filters"><SearchInput value={f.q} onChange={(q) => setF({ q })} placeholder="Search employee" /><span className="muted sm">{rows.length} of {all.length} records{run?.calculatedAt ? ` · last calculated ${fmtStamp(run.calculatedAt)}` : ''}</span>{can('payRun') && <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}><Register rows={rows} month={month} status={status} /></span>}</div>
      <Records key={byAbsence} rows={rows} month={month} status={status} sort={byAbsence ? { key: 'absent', dir: -1 } : undefined} resetKey={JSON.stringify(f)} /></div>
    {run?.log?.length > 0 && <Card title="Run history" raw className="mt"><div className="tw"><table className="t"><tbody>{run.log.slice(0, 8).map((l, i) => <tr key={i}><td className="nw muted">{fmtStamp(l.at)}</td><td>{l.description}</td><td className="nw">{l.by}</td></tr>)}</tbody></table></div></Card>}
  </>;
}

function Validation({ d, month, inProgress, onShowAbsent }) {
  const { can } = useApp(); const modal = useModal(); const go = useNavigate(); const live = d.rows.filter((r) => !r.frozen); const count = (pick) => live.filter((r) => pick(r.attendance)).length; const incomplete = d.exceptions.length; const overtime = count((a) => a.overtimePending); const button = (label, onClick) => <Button small onClick={onClick}>{label}</Button>;
  const items = [['warn', incomplete, 'Missing / incomplete punches', `${d.exceptions.reduce((s, e) => s + e.days.length, 0)} day(s) need HR review — not treated as absence`, incomplete > 0 && can('payRun', 'edit') && can('attendance', 'edit') && button('Review now', () => modal.open(<ExceptionsModal month={month} />))],
    ['warn', d.missing.length, 'Missing salary configuration', 'Left out of payroll until configured', d.missing.length > 0 && can('paySetup', 'edit') && button('Configure', () => go('/payroll/salaries?configured=no'))],
    ['info', count((a) => a.absent), 'Absent without leave record', d.absentPolicy === 'lop' ? 'Deducted as loss of pay (policy)' : 'Held for HR decision', button('Show', onShowAbsent)],
    ['warn', overtime, 'Overtime awaiting approval', 'Not paid until approved', overtime > 0 && button('Review OT', () => go(`/payroll/overtime?month=${month}`))],
    ['info', d.pendingAdjustments, 'Adjustments not yet approved', 'Excluded until approved', d.pendingAdjustments > 0 && button('Open', () => go(`/payroll/adjustments?month=${month}`))],
    ['warn', d.unusual, 'Unusual working hours', 'Night punch or more than 13 h inside'], ['info', d.duplicates, 'Duplicate machine records', 'Ignored automatically — no double counting']];
  return <Card title="Attendance validation" sub="Checked against the Attendance module" className="mb">
    <div className="vgrid">{items.map(([level, n, title, text, action]) => <div key={title} className={`vitem ${n ? `v-${level}` : 'v-ok'}`}><Icon n={n ? (level === 'info' ? 'info' : 'warn') : 'ok'} /><div><b>{n} · {title}</b><span>{text}</span></div>{n > 0 && action}</div>)}</div>
    {inProgress && <Note tone="orange" icon="clock" className="mt">{fmtMonth(month)} is still in progress. Remaining working days are not counted yet; approve after month end.</Note>}</Card>;
}

function Records({ rows, month, status, ...table }) {
  const { can } = useApp(); const modal = useModal(); const person = useEmployeeColumns(); const edit = can('payRun', 'edit'); const approver = can('payApprove', 'edit') && ['Calculated', 'Under Review'].includes(status);
  const approve = useAction((id) => api.post(`/payroll/records/${month}/${id}/approve`), { success: (r) => `${r.employee.name}: approved and locked` });
  const slip = useAction((employeeId) => api.post(`/payroll/payslips/${month}`, { employeeId }), { success: 'Payslip generated' });
  // Live records are always worked out afresh, so recalculating one person means reading it again.
  const recalculate = useAction((id) => api.get(`/payroll/records/${month}/${id}`), { success: ({ record: r }) => `${r.employee.name}: recalculated · net ${inr(r.net)}` });
  const open = (r) => modal.open(<RecordModal employeeId={r.employee.id} month={month} />); const days = (key, label, field = key) => ({ key, label, num: true, sort: (r) => r.attendance[field], render: (r) => r.attendance[field] });
  const columns = [{ key: 'id', label: 'Employee ID', nowrap: true, sort: (r) => r.employee.id, render: (r) => r.employee.id }, { key: 'name', label: 'Employee Name', sort: (r) => r.employee.name, render: (r) => <NameCell employee={r.employee} /> }, person.department, { key: 'type', label: 'Salary Type', render: (r) => <Tag>{PAY_TYPE_SHORT[r.type]}</Tag> },
    { key: 'gross', label: 'Gross Salary', num: true, nowrap: true, render: (r) => inr0(r.gross) }, { key: 'present', label: 'Present Days', num: true, sort: (r) => r.attendance.present + r.attendance.half / 2, render: ({ attendance: a }) => `${a.present}${a.half ? ` + ${a.half}½` : ''}` }, days('paidLeave', 'Paid Leave'), days('unpaidLeave', 'Unpaid Leave'), days('absent', 'Absent Days'),
    { key: 'overtimeHours', label: 'Overtime Hours', num: true }, { key: 'overtimeAmount', label: 'Overtime Amount', num: true, nowrap: true, render: (r) => (r.overtimeAmount ? inr0(r.overtimeAmount) : '—') }, { key: 'totalDeductions', label: 'Total Deductions', num: true, nowrap: true, render: (r) => inr0(r.totalDeductions) }, { key: 'net', label: 'Net Payable', num: true, nowrap: true, render: (r) => <b>{inr(r.net, r.net % 1 ? 2 : 0)}</b> }, { key: 'status', label: 'Payroll Status', render: (r) => <Badge>{r.status}</Badge> },
    { key: 'actions', label: 'Actions', sortable: false, render: (r) => { const id = r.employee.id; return <RowActions><IconButton icon="eye" label="View details" onClick={() => open(r)} />
      {!r.frozen && edit && <><IconButton icon="edit" label="Edit adjustments" onClick={() => modal.open(<AdjustmentForm employee={r.employee} month={month} />)} /><IconButton icon="ref" label="Recalculate" disabled={recalculate.isPending} onClick={() => recalculate.mutate(id)} /></>}
      {!r.frozen && approver && r.status === 'Calculated' && <IconButton icon="check" label="Approve" disabled={approve.isPending} onClick={() => modal.confirm({ title: `Approve ${r.employee.name}?`, text: `Net ${inr(r.net)} for ${fmtMonth(month)}. The record is frozen and can no longer be changed.`, okLabel: 'Approve', danger: false, onOk: () => approve.mutate(id) })} />}
      {r.frozen && isLocked(status) && !r.payslip && can('payslips', 'edit') && <IconButton icon="file" label="Generate payslip" disabled={slip.isPending} onClick={() => slip.mutate(id)} />}
      {r.payslip && can('payslips') && <IconButton icon="file" label="View payslip" onClick={() => modal.open(<PayslipModal employeeId={id} month={month} />)} />}</RowActions>; } }];
  return <Table columns={columns} rows={rows} rowKey={(r) => r.employee.id} onRow={open} empty={<Empty title="No payroll records match" text="Change the department, status or search." />} {...table} />;
}

function Register({ rows, month, status }) {
  const { departmentName } = useApp(); const day = (key) => (r) => r.attendance[key];
  return <ExcelButton build={() => ({ file: `Payroll_${month}`, title: `Payroll Register – ${fmtMonth(month)}`, subtitle: `Status: ${status} · Bank details masked`, rows, columns: [['Employee ID', (r) => r.employee.id], ['Name', (r) => r.employee.name], ['Department', (r) => departmentName(r.employee.department)], ['Salary Type', (r) => r.type], ['Gross', (r) => r.gross], ['Working Days', day('workDays')], ['Present', day('present')], ['Half Days', day('half')], ['Paid Leave', day('paidLeave')], ['Unpaid Leave', day('unpaidLeave')], ['Absent', day('absent')],
    ['OT Hours', (r) => r.overtimeHours], ['OT Amount', (r) => r.overtimeAmount], ['Total Earnings', (r) => r.totalEarnings], ['Total Deductions', (r) => r.totalDeductions], ['Net Payable', (r) => r.net], ['Status', (r) => r.status], ['Payment', (r) => r.bankMasked]].map(([label, value]) => ({ label, value })) })} />;
}
