/** Add or change one person's salary. Every save adds a row to the salary history. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BANKS, PAYMENT_METHODS, PAY_TYPES, PAY_TYPE_SHORT, fmtMonth, inr, inr0, isMonthlyType } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/query.js';
import { Button, Checkbox, Field, KeyValues, Loaded, Modal, Note, Select, useModal } from '../../components/index.js';
import { Breakdown, componentLines, numberOf } from './parts.jsx';
import { useSettled } from './TemplateForm.jsx';

export function SalaryForm({ employeeId, name }) {
  const query = useApi(`/payroll/salaries/${employeeId}`); const templates = useApi('/payroll/templates');
  if (!query.data || !templates.data) return <Modal title={`Salary · ${name}`} size="w"><Loaded query={query.data ? templates : query} /></Modal>;
  return <Form data={query.data} templates={templates.data.rows} />;
}

function Form({ data, templates }) {
  const { close } = useModal(); const { departmentName } = useApp(); const { employee, current, defaults: d } = data; const [errors, setErrors] = useState({});
  const [s, setS] = useState({ ...d, gross: d.gross || '', daily: d.daily || '', hourly: d.hourly || '', accountNumber: '', ifsc: '', reason: '' });
  const set = (key) => (v) => setS((x) => ({ ...x, [key]: v?.target ? v.target.value : v }));
  const tick = (key) => (e) => setS((x) => ({ ...x, [key]: e.target.checked })); const monthly = isMonthlyType(s.type);
  const rates = { type: s.type, templateId: s.templateId, gross: monthly ? numberOf(s.gross) : null, daily: s.type === 'Daily Wage' ? numberOf(s.daily) : null, hourly: s.type === 'Hourly Wage' ? numberOf(s.hourly) : null, otMultiplier: numberOf(s.otMultiplier) };
  const save = useAction((body) => api.post(`/payroll/salaries/${employee.id}`, body), { success: (r) => `Salary saved — applies from ${fmtMonth(r.effectiveFrom)}`, onSuccess: close,
    onError: (e) => { if (Object.keys(e.fields || {}).length) { setErrors(e.fields); return false; } if (e.code !== 'MONTH_LOCKED') return false; setErrors({ effectiveFrom: e.message }); return true; } });
  const sameBank = !!current && (!current.bank || s.bank === current.bank); // otherwise the old account number does not apply
  const submit = () => { setErrors({}); if (current && s.reason.trim().length < 3) { setErrors({ reason: 'Give a reason for the change' }); return; } save.mutate({ ...rates, effectiveFrom: s.effectiveFrom, otEligible: s.otEligible, paymentMethod: s.paymentMethod, bank: s.bank, accountNumber: s.accountNumber, ifsc: s.ifsc, pf: s.pf, esi: s.esi, pt: s.pt, status: s.status, reason: s.reason }); };
  const number = (key, props) => (p) => <input {...p} type="number" value={s[key]} onChange={set(key)} {...props} />;
  return <Modal title={`${current ? 'Edit salary' : 'Add salary structure'} · ${employee.name}`} size="w" onSubmit={submit} footer={<><Button onClick={close}>Cancel</Button><Button kind="pri" type="submit" icon="check" busy={save.isPending}>Save salary</Button></>}>
    <div className="fgrid">
      <div className="full"><KeyValues className="four" rows={[['Employee ID', employee.id], ['Name', employee.name], ['Department', departmentName(employee.department)], ['Designation', employee.designation]]} /></div>
      <Field label="Salary Type" required error={errors.type}>{(p) => <Select {...p} value={s.type} options={PAY_TYPES} onChange={set('type')} />}</Field>
      <Field label="Salary Structure" required error={errors.templateId}>{(p) => <Select {...p} value={s.templateId} options={templates.map((t) => [t.id, `${t.name} (${PAY_TYPE_SHORT[t.type]})`])} onChange={set('templateId')} />}</Field>
      {monthly && <Field label="Monthly Gross Salary (₹)" required error={errors.gross}>{number('gross', { min: 0, step: 'any' })}</Field>}
      {s.type === 'Daily Wage' && <Field label="Daily Wage (₹)" required error={errors.daily}>{number('daily', { min: 0, step: 'any' })}</Field>}
      {s.type === 'Hourly Wage' && <Field label="Hourly Rate (₹)" required error={errors.hourly}>{number('hourly', { min: 0, step: 'any' })}</Field>}
      <Field label="Effective From (month)" required error={errors.effectiveFrom} hint={data.lockedUpTo ? `Payroll up to ${fmtMonth(data.lockedUpTo)} is approved and cannot change.` : ''}>{(p) => <input {...p} type="month" value={s.effectiveFrom} min={data.earliestMonth} onChange={set('effectiveFrom')} />}</Field>
      <Field label="Overtime Eligibility">{(p) => <Select {...p} value={s.otEligible ? '1' : '0'} options={[['1', 'Eligible'], ['0', 'Not eligible']]} onChange={(v) => setS({ ...s, otEligible: v === '1' })} />}</Field>
      <Field label="Overtime Rate (× hourly rate)" error={errors.otMultiplier}>{number('otMultiplier', { min: 1, max: 3, step: 0.25 })}</Field>
      <Field label="Payment Method" error={errors.paymentMethod}>{(p) => <Select {...p} value={s.paymentMethod} options={PAYMENT_METHODS} onChange={set('paymentMethod')} />}</Field>
      <Field label="Bank" error={errors.bank}>{(p) => <Select {...p} value={s.bank} all={s.bank ? null : 'Select bank'} options={BANKS} onChange={set('bank')} />}</Field>
      <Field label="Bank Account Number" error={errors.accountNumber} hint="Only the last 4 digits are shown anywhere in the app.">{(p) => <input {...p} inputMode="numeric" autoComplete="off" value={s.accountNumber} onChange={set('accountNumber')} placeholder={sameBank && current.accountLast4 ? `•••• ${current.accountLast4} — leave blank to keep` : '9–18 digits'} />}</Field>
      <Field label="IFSC" error={errors.ifsc}>{(p) => <input {...p} autoComplete="off" style={s.ifsc ? { textTransform: 'uppercase' } : undefined} value={s.ifsc} onChange={set('ifsc')} placeholder={sameBank && current.ifscMasked ? `${current.ifscMasked} — leave blank to keep` : 'e.g. FDRL0001234'} />}</Field>
      <div className="fld"><label>Statutory applicability</label><div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', paddingTop: 8 }}><Checkbox label="PF" checked={s.pf} onChange={tick('pf')} /><Checkbox label="ESI" checked={s.esi} onChange={tick('esi')} /><Checkbox label="Professional Tax" checked={s.pt} onChange={tick('pt')} /></div><span className="muted sm">Applied only if enabled and verified in Payroll Settings.</span></div>
      <Field label="Payroll Status">{(p) => <Select {...p} value={s.status} options={[['Active', 'Active'], ['On Hold', 'On Hold (excluded from payroll)']]} onChange={set('status')} />}</Field>
      <Field label="Reason for change" full required={!!current} error={errors.reason}>{(p) => <input {...p} value={s.reason} onChange={set('reason')} placeholder={current ? 'e.g. Annual increment' : 'e.g. Salary on joining'} />}</Field>
      <div className="full"><div className="muted sm b" style={{ marginBottom: 6 }}>Automatic salary breakdown</div><SalaryPreview employeeId={employee.id} rates={rates} /></div>
    </div>
  </Modal>;
}

function SalaryPreview({ employeeId, rates }) {
  const asked = useSettled(rates); const monthly = isMonthlyType(asked.type);
  const { data: p, error } = useQuery({ queryKey: ['salary-preview', employeeId, asked], queryFn: () => api.post(`/payroll/salaries/${employeeId}/preview`, asked).then((r) => ({ ...r, asked })), retry: false, placeholderData: (old) => old });
  if (error) return <Note tone="orange">{Object.values(error.fields || {})[0] || error.message}</Note>;
  if (!p || p.asked.type !== asked.type) return null; // an answer for another salary type has other lines
  const shift = p.hourlyRate ? Math.round((p.dailyRate / p.hourlyRate) * 2) / 2 : 8;
  if (!monthly) return <><Breakdown lines={[['Daily wage', inr(p.dailyRate)], [`Hourly rate (÷ ${shift} h shift)`, inr(p.hourlyRate)], [`Overtime per hour (× ${p.asked.otMultiplier})`, inr(p.overtimeRate)]]} total={['Earning for 26 days', inr0(p.dailyRate * 26)]} /><p className="muted sm">Paid for days actually worked, from attendance.</p></>;
  return <><Breakdown lines={componentLines(p.lines)} total={['Gross Salary', inr0(p.asked.gross)]} /><p className="muted sm">Daily salary ≈ {inr(p.dailyRate)} (÷ 26 working days) · hourly {inr(p.hourlyRate)} · overtime {inr(p.overtimeRate)}/h</p>{p.error && <Note tone="orange">{p.error}</Note>}</>;
}
