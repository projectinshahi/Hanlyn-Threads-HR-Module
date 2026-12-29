/** The buttons that move a payroll month forward, and their dialogs. */
import { useEffect, useState } from 'react';
import { fmtMonth, inr0 } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/query.js';
import { Button, Field, Icon, Modal, Note, toast, useModal } from '../../components/index.js';
import { ExceptionsModal } from './ExceptionsModal.jsx';

/** Creates the run and shows what is being done. It stays open so the summary can be read. */
export function GenerateModal({ month }) {
  const { close } = useModal(); const [at, setAt] = useState(0); const [error, setError] = useState(''); const steps = [`Select payroll month · ${fmtMonth(month)}`, 'Fetch attendance from Attendance Management', 'Validate attendance', 'Calculate salary'];
  const { mutate, data } = useAction(() => api.post(`/payroll/runs/${month}/generate`), { onError: (e) => { setError(e.message); return true; } });
  useEffect(() => { const t = setTimeout(() => mutate(), 0); return () => clearTimeout(t); }, [mutate]); // the timeout keeps React's double mount in development from sending it twice
  useEffect(() => { if (error || at >= steps.length || (at === steps.length - 1 && !data)) return undefined; const t = setTimeout(() => setAt(at + 1), 350); return () => clearTimeout(t); }, [at, data, error, steps.length]);
  const finished = data && at >= steps.length;
  return <Modal title={`Generate payroll · ${fmtMonth(month)}`} size="n">
    <div className="steps">{steps.map((s, i) => <div key={s}>{at > i ? <Icon n="check" /> : at === i && !error ? <Icon n="load" spin /> : <Icon n="clock" />}{at === i && !error ? <b>{s}</b> : <span className={at > i ? '' : 'muted'}>{s}</span>}</div>)}</div>
    <div className="mt" aria-live="polite">{error && <Note tone="orange">{error}</Note>}{finished && <><Note tone="green"><b>{data.totals.employees} payroll records calculated.</b> {data.rows.reduce((s, r) => s + r.attendance.workDays, 0).toLocaleString('en-IN')} working-day records fetched from attendance. {data.totals.needsReview} need review · {data.missing.length} without salary configuration.</Note><div style={{ textAlign: 'right', marginTop: 12 }}><Button kind="pri" onClick={close}>View payroll</Button></div></>}</div>
  </Modal>;
}

function CannotApprove({ month, rows }) {
  const { can } = useApp(); const modal = useModal();
  return <Modal title="Cannot approve yet" size="n" footer={<><Button onClick={modal.close}>Close</Button>{can('payRun', 'edit') && can('attendance', 'edit') && <Button kind="pri" onClick={() => modal.open(<ExceptionsModal month={month} />)}>Review exceptions</Button>}</>}>
    <p style={{ marginTop: 0 }}>{rows.length} record(s) have unresolved attendance exceptions:</p><ul>{rows.slice(0, 6).map((r) => <li key={r.employee.id}>{r.employee.name} — {r.flags.find((f) => f.level === 'block')?.message}</li>)}</ul>{rows.length > 6 && <p className="muted">…and {rows.length - 6} more</p>}</Modal>;
}

function ReverseModal({ month }) {
  const { close } = useModal(); const [reason, setReason] = useState(''); const [error, setError] = useState('');
  const save = useAction(() => api.post(`/payroll/runs/${month}/reverse`, { reason: reason.trim() }), { onSuccess: () => { close(); toast('Approval reversed — payroll back to review', 'warn'); }, onError: (e) => setError(e.fields?.reason || '') });
  return <Modal title="Reverse payroll approval" size="n" onSubmit={() => (reason.trim().length < 10 ? setError('Explain the reason (at least 10 characters)') : save.mutate())} footer={<><Button onClick={close}>Cancel</Button><Button kind="dan" type="submit" busy={save.isPending}>Reverse approval</Button></>}>
    <Note tone="orange" className="mb">Only for correcting an approval made in error, before any payment. Snapshots are discarded and payroll returns to Under Review. Corrections already raised for this month are cancelled, because the next approval includes those changes. This is recorded in the audit log.</Note>
    <Field label="Reason" required error={error}>{(p) => <textarea {...p} rows="3" value={reason} onChange={(e) => setReason(e.target.value)} />}</Field></Modal>;
}

function PayModal({ month }) {
  const { clock } = useApp(); const { close } = useModal(); const [date, setDate] = useState(clock.date); const [reference, setReference] = useState(''); const [errors, setErrors] = useState({});
  const save = useAction(() => api.post(`/payroll/runs/${month}/pay`, { date, reference: reference.trim() }), { success: (r) => `${r.totals.paid} payments recorded`, onSuccess: close, onError: (e) => setErrors(e.fields || {}) });
  return <Modal title={`Mark payroll as paid · ${fmtMonth(month)}`} size="n" onSubmit={() => { setErrors({}); if (reference.trim().length < 4) setErrors({ reference: 'Enter the payment reference' }); else save.mutate(); }} footer={<><Button onClick={close}>Cancel</Button><Button kind="pri" type="submit" icon="ok" busy={save.isPending}>Mark as paid</Button></>}>
    <div className="fgrid"><Field label="Payment date" error={errors.date}>{(p) => <input {...p} type="date" max={clock.date} value={date} onChange={(e) => setDate(e.target.value)} />}</Field><Field label="Bank batch reference" required error={errors.reference}>{(p) => <input {...p} value={reference} placeholder="e.g. NEFT-BATCH-1126" onChange={(e) => setReference(e.target.value)} />}</Field></div>
    <p className="muted sm">Bank-transfer employees get this reference; cash and cheque payments are marked with their method.</p></Modal>;
}

/** data: the answer of GET /payroll/runs/:month */
export function RunActions({ month, data, inProgress }) {
  const { can, role, preview, departmentScope } = useApp(); const modal = useModal(); const { status, totals: t, rows } = data; const label = fmtMonth(month);
  const step = useAction((name) => api.post(`/payroll/runs/${month}/${name}`), { success: (r, name) => ({ recalculate: `Recalculated ${r.totals.employees} records · net ${inr0(r.totals.net)}`, submit: 'Submitted for management review', reopen: 'Payroll reopened as draft', approve: 'Payroll approved and locked', process: 'Payroll processed · payslips generated' })[name] });
  const ask = (name, title, text, okLabel) => modal.confirm({ title, text, okLabel, danger: false, onOk: () => step.mutate(name) }); const busy = step.isPending;
  if (departmentScope) return null; // the run belongs to the whole company
  const edit = can('payRun', 'edit');
  const approve = () => {
    const blocked = rows.filter((r) => r.status === 'Needs Review');
    if (blocked.length) return modal.open(<CannotApprove month={month} rows={blocked} />);
    if (inProgress) return toast(`${label} is not complete yet — approve after month end`, 'warn');
    return ask('approve', `Approve payroll for ${label}?`, <>{t.employees} employees · gross {inr0(t.gross)} · deductions {inr0(t.deductions)} · <b>net {inr0(t.net)}</b>.<br />Approval freezes every record as a snapshot. Later attendance changes will not alter it; corrections must go through adjustments.</>, 'Approve payroll');
  };
  return <>
    {status === 'Not Generated' && edit && <Button kind="pri" icon="file" onClick={() => modal.open(<GenerateModal month={month} />)}>Generate Payroll</Button>}
    {['Draft', 'Calculated'].includes(status) && edit && <><Button kind={status === 'Draft' ? 'pri' : ''} icon="ref" busy={busy} onClick={() => step.mutate('recalculate')}>Recalculate</Button>{status === 'Calculated' && <Button kind="pri" icon="check" disabled={busy} onClick={() => ask('submit', 'Submit payroll for review?', <>{t.employees} records · net {inr0(t.net)}. {t.needsReview ? <><b>{t.needsReview} record(s) still need review</b> and must be resolved before approval.</> : 'All records are ready.'}</>, 'Submit for review')}>Submit for Review</Button>}</>}
    {status === 'Under Review' && edit && <Button icon="back" disabled={busy} onClick={() => ask('reopen', 'Reopen as draft?', 'Payroll goes back to draft so HR can correct attendance, salary or adjustments. It will need to be submitted again.', 'Reopen')}>Reopen as Draft</Button>}
    {status === 'Under Review' && can('payApprove', 'edit') && <Button kind="pri" icon="shield" busy={busy} onClick={approve}>Approve Payroll</Button>}
    {status === 'Approved' && role === 'Super Admin' && !preview && <Button icon="back" disabled={busy} onClick={() => modal.open(<ReverseModal month={month} />)}>Reverse Approval</Button>}
    {status === 'Approved' && (edit || can('payslips', 'edit')) && <Button kind="pri" icon="file" busy={busy} onClick={() => ask('process', 'Process payroll?', `Generates official payslips for all ${t.employees} approved records.`, 'Process & generate payslips')}>Process & Generate Payslips</Button>}
    {status === 'Processed' && edit && <Button kind="pri" icon="ok" onClick={() => modal.open(<PayModal month={month} />)}>Mark as Paid</Button>}
  </>;
}
