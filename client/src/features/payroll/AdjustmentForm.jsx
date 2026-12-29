/** Add or edit a deduction or adjustment. It reaches payroll only after someone else approves it. */
import { useState } from 'react';
import { ADJUSTMENT_TYPES, fmtMonth } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/query.js';
import { Button, Checkbox, Field, Modal, Note, Select, toast, useModal } from '../../components/index.js';
import { numberOf } from './parts.jsx';

const DOUBLE_RISK = ['Unpaid Leave', 'Attendance Adjustment'];
const TYPES = Object.entries(ADJUSTMENT_TYPES).map(([t, kind]) => [t, `${t} (${kind === 'earn' ? 'earning' : 'deduction'})`]);

export function AdjustmentForm({ adjustment: x, employee, month }) {
  const { close } = useModal(); const { departmentName } = useApp(); const open = (useApi('/payroll/months').data?.rows || []).filter((m) => !m.locked).map((m) => m.month);
  const [a, setA] = useState({ employeeId: x?.employee.id || employee?.id || '', type: x?.type || 'Salary Advance', amount: x ? String(x.amount) : '', month: x?.month || month || '', description: x?.description || '', remarks: x?.remarks || '' }); const [confirmed, setConfirmed] = useState(false); const [errors, setErrors] = useState({});
  const payMonth = open.includes(a.month) ? a.month : open[0] || ''; const run = useApi(`/payroll/runs/${payMonth}`, undefined, { enabled: !!payMonth }); const records = run.data?.rows || []; const set = (key) => (v) => setA((o) => ({ ...o, [key]: v?.target ? v.target.value : v }));
  const people = records.map((r) => r.employee); const own = x?.employee || employee; if (own && !people.some((e) => e.id === own.id)) people.push(own); people.sort((p, q) => p.name.localeCompare(q.name));
  const save = useAction((body) => (x ? api.put(`/payroll/adjustments/${x.id}`, body) : api.post('/payroll/adjustments', body)), { success: (r) => (r.status === 'Draft' ? 'Saved as draft' : 'Submitted for approval'), onSuccess: close, onError: (e) => setErrors(e.fields || {}) });
  const submit = (status) => { setErrors({}); if (DOUBLE_RISK.includes(a.type) && !confirmed) { toast('Confirm this is not already deducted by attendance', 'err'); return; } save.mutate({ ...a, month: payMonth, amount: numberOf(a.amount), status, confirmed }); };
  const attendance = !run.isPlaceholderData && records.find((r) => r.employee.id === a.employeeId)?.attendance;
  return <Modal title={x ? 'Edit adjustment' : 'Add adjustment'} onSubmit={() => submit('Pending Approval')} footer={<><Button onClick={close}>Cancel</Button><Button disabled={save.isPending} onClick={() => submit('Draft')}>Save as draft</Button><Button kind="pri" type="submit" disabled={save.isPending}>Submit for approval</Button></>}>
    <div className="fgrid">
      <Field label="Employee" required full error={errors.employeeId}>{(p) => <Select {...p} all="Select employee" disabled={!!x} value={a.employeeId} onChange={set('employeeId')} options={people.map((e) => [e.id, `${e.name} (${e.id}) · ${departmentName(e.department)}`])} />}</Field>
      <Field label="Adjustment type" error={errors.type}>{(p) => <Select {...p} value={a.type} options={TYPES} onChange={set('type')} />}</Field>
      <Field label="Amount (₹)" required error={errors.amount}>{(p) => <input {...p} type="number" step="0.01" value={a.amount} onChange={set('amount')} />}</Field>
      <Field label="Effective payroll month" required error={errors.month} hint="Approved months are locked.">{(p) => <Select {...p} value={payMonth} options={open.map((m) => [m, fmtMonth(m)])} onChange={set('month')} />}</Field>
      <Field label="Description" required error={errors.description}>{(p) => <input {...p} value={a.description} placeholder="e.g. Advance taken 12 Oct" onChange={set('description')} />}</Field>
      <Field label="Remarks" full error={errors.remarks}>{(p) => <textarea {...p} rows="2" value={a.remarks} onChange={set('remarks')} />}</Field>
      <div className="full">{a.type === 'Arrears / Correction' && <Note>Use a negative amount to recover an overpayment.</Note>}
        {DOUBLE_RISK.includes(a.type) && a.employeeId && payMonth && <><Note tone="orange">Attendance already gives {attendance ? attendance.unpaidLeave : 0} unpaid leave and {attendance ? attendance.absent : 0} absent day(s) for {fmtMonth(payMonth)}{attendance && attendance.unpaidLeave + attendance.absent > 0 ? ', which are deducted automatically' : ''}. Add only what attendance does not record — <b>do not deduct the same day twice</b>.</Note>
          <div className="mt"><Checkbox label="I confirm this is not already in the attendance deduction" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /></div></>}</div>
    </div>
  </Modal>;
}
