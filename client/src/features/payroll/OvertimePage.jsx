import { useState } from 'react';
import { OVERTIME_STATUSES, fmtDate, fmtMonth, fmtTime, hm, inr, r2 } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/query.js';
import { matches, useFilters } from '../../lib/useFilters.js';
import { Badge, Button, DepartmentSelect, Empty, ExportButtons, Field, KeyValues, Kpi, Loaded, Modal, Note, PageHead, SearchInput, Select, Table, Tag, useModal } from '../../components/index.js';
import { MonthSelect, RowActions, numberOf, useEmployeeColumns, useMonthApi, usePayrollMonth } from './parts.jsx';

const TILES = [['Pending Review', 'orange', 'clock'], ['Approved', 'green', 'check'], ['Rejected', 'red', 'ban'], ['Added to Payroll', 'purple', 'file']];
const keyOf = (o) => `${o.employee.id}|${o.date}`;

export default function OvertimePage() {
  const { can, rules, departmentName } = useApp(); const modal = useModal(); const person = useEmployeeColumns();
  // "all" stands for every status, because an empty value means the default filter
  const [f, setF] = useFilters({ month: '', department: '', q: '', status: 'Pending Review' }); const months = usePayrollMonth(f.month); const { month } = months;
  const query = useMonthApi('/payroll/overtime', { month }, !!month); const { rows: all = [], locked, policy } = query.data || {}; const edit = can('payRun', 'edit') && !locked;
  const shown = all.filter((o) => matches(f.q, o.employee.name, o.employee.id) && (!f.department || o.employee.department === f.department)); const rows = shown.filter((o) => f.status === 'all' || o.status === f.status); const pending = rows.filter((o) => o.status === 'Pending Review');
  const approve = useAction((list) => api.post('/payroll/overtime/approve', { month, items: list.map((o) => ({ employeeId: o.employee.id, date: o.date })) }), { success: ({ approved }) => `${approved} overtime entries approved` });
  const bulk = () => modal.confirm({ title: `Approve ${pending.length} overtime entries?`, text: `Approves the full potential hours (${r2(pending.reduce((s, o) => s + o.potentialHours, 0))} h in total) for the entries shown.`, okLabel: 'Approve all shown', danger: false, onOk: () => approve.mutate(pending) });
  const shiftEnd = (o) => (o.holiday ? null : fmtTime(hm(rules.end)));
  const columns = [person.employee, person.department, { key: 'date', label: 'Date', nowrap: true, render: (o) => <>{fmtDate(o.date)}{o.holiday && <> <Tag>Off day</Tag></>}</> }, { key: 'end', label: 'Shift End', sortable: false, nowrap: true, render: (o) => shiftEnd(o) || '—' }, { key: 'exit', label: 'Actual Exit', nowrap: true, render: (o) => fmtTime(o.exit) },
    { key: 'potentialHours', label: 'Potential OT (h)', num: true, tip: 'From punches: time after shift end, capped by net hours beyond the standard shift. Breaks excluded; incomplete days never count.' }, { key: 'approvedHours', label: 'Approved OT (h)', num: true }, { key: 'multiplier', label: 'OT Rate', num: true, nowrap: true, render: (o) => <>×{o.multiplier} <span className="muted sm">{inr(o.hourlyRate)}/h</span></> }, { key: 'amount', label: 'OT Amount', num: true, nowrap: true, render: (o) => (o.amount ? inr(o.amount) : '—') },
    { key: 'status', label: 'Approval Status', render: (o) => <><Badge>{o.status}</Badge>{o.remarks && <><br /><small className="muted">{o.remarks}</small></>}</> }, { key: 'actions', label: 'Actions', sortable: false, render: (o) => (edit && o.status !== 'Added to Payroll' ? <RowActions><Button small onClick={() => modal.open(<ReviewOvertime o={o} />)}>Review</Button></RowActions> : '—') }];
  const build = () => ({ file: `Overtime_${month}`, title: `Overtime – ${fmtMonth(month)}`, rows, columns: [['Employee ID', (o) => o.employee.id], ['Name', (o) => o.employee.name], ['Department', (o) => departmentName(o.employee.department)], ['Date', (o) => fmtDate(o.date)], ['Shift End', (o) => shiftEnd(o) || 'Off day'], ['Actual Exit', (o) => fmtTime(o.exit)], ['Potential OT (h)', (o) => o.potentialHours], ['Approved OT (h)', (o) => o.approvedHours], ['Rate', (o) => `x${o.multiplier}`], ['Amount', (o) => o.amount], ['Status', (o) => o.status], ['Remarks', (o) => o.remarks]].map(([label, value]) => ({ label, value })) });
  return <>
    <PageHead title="Overtime Management" text="Potential overtime is worked out from punch records after the shift end and approved OT policy. Only approved hours reach payroll."><ExportButtons build={build} formats={['csv', 'xlsx']} />{edit && pending.length > 0 && <Button kind="pri" icon="check" busy={approve.isPending} onClick={bulk}>Approve {pending.length} shown</Button>}</PageHead>
    {locked && <Note tone="green" icon="lock" className="mb">Payroll for {fmtMonth(month)} is approved — overtime for this month is locked.</Note>}
    <div className="kpis">{TILES.map(([s, tone, icon]) => <Kpi key={s} label={s} tone={tone} icon={icon} value={all.filter((o) => o.status === s).length} onClick={() => setF({ status: s })} />)}</div>
    <div className="card"><div className="filters"><MonthSelect months={months.rows} value={month} onChange={(v) => setF({ month: v })} /><SearchInput value={f.q} onChange={(q) => setF({ q })} placeholder="Search employee" /><DepartmentSelect value={f.department} onChange={(department) => setF({ department })} /><Select label="Status" options={[['all', 'All statuses'], ...OVERTIME_STATUSES]} value={f.status} onChange={(status) => setF({ status })} />
      <span className="muted sm" style={{ marginLeft: 'auto' }}>Shift {fmtTime(hm(rules.start))}–{fmtTime(hm(rules.end))}{policy && ` · min ${policy.min} min in ${policy.block}-min blocks`}</span></div>
      <Loaded query={months.query.isError ? months.query : query}>{() => <Table columns={columns} rows={rows} rowKey={keyOf} resetKey={JSON.stringify(f)} empty={<Empty icon="timer" title="No overtime entries" text="Nothing matches this filter." />} />}</Loaded></div>
  </>;
}

function ReviewOvertime({ o }) {
  const { close } = useModal(); const [hours, setHours] = useState(String(r2(o.approvedHours || o.potentialHours))); const [remarks, setRemarks] = useState(o.remarks || ''); const [errors, setErrors] = useState({});
  const save = useAction((body) => api.put(`/payroll/overtime/${o.employee.id}/${o.date}`, body), { success: (r) => `Overtime ${r.status.toLowerCase()}`, onSuccess: close, onError: (e) => setErrors(e.fields || {}) });
  const decide = (status) => { setErrors({}); save.mutate({ status, hours: status === 'Approved' ? numberOf(hours) : null, remarks: remarks.trim() }); };
  return <Modal title={`Review overtime · ${o.employee.name}`} size="n" onSubmit={() => decide('Approved')} footer={<><Button onClick={close}>Cancel</Button><Button kind="dan" disabled={save.isPending} onClick={() => decide('Rejected')}>Reject</Button><Button kind="pri" type="submit" disabled={save.isPending}>Approve</Button></>}>
    <KeyValues className="mb" rows={[['Date', `${fmtDate(o.date)}${o.holiday ? ' (off day — holiday rate)' : ''}`], ['Actual exit', fmtTime(o.exit)], ['Potential overtime', `${r2(o.potentialHours)} h`], ['Rate', `×${o.multiplier} · ${inr(o.hourlyRate)}/h`]]} />
    <div className="fgrid"><Field label="Approved hours" required error={errors.hours}>{(p) => <input {...p} type="number" step="0.5" min="0" max={r2(o.potentialHours)} value={hours} onChange={(e) => setHours(e.target.value)} />}</Field>
      <Field label="Remarks" full error={errors.remarks}>{(p) => <input {...p} value={remarks} placeholder="e.g. Rush order — approved by line supervisor" onChange={(e) => setRemarks(e.target.value)} />}</Field></div>
  </Modal>;
}
