/** One person's payroll record: attendance, earnings, deductions and warnings. */
import { useNavigate } from 'react-router-dom';
import { fmtMonth, fmtStamp, inWords, inr } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Badge, Button, Icon, Loaded, Mini, Modal, Note, Tag, useModal } from '../../components/index.js';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/query.js';
import { ExceptionsModal } from './ExceptionsModal.jsx';
import { FlagList, useMonthApi } from './parts.jsx';
import { PayslipModal } from './PayslipModal.jsx';

export const BASIS_TEXT = { working: 'scheduled working days', calendar: 'calendar days', fixed30: 'days' };
/** "₹30,000.00 − ₹1,200.00 + ₹0.40 rounding" */
export const netSum = (r) => `${inr(r.totalEarnings)} − ${inr(r.totalDeductions)}${r.rounding ? ` ${r.rounding > 0 ? '+' : '−'} ${inr(Math.abs(r.rounding))} rounding` : ''}`;

const Lines = ({ label, lines, total }) => <div className="tw"><table className="t"><thead><tr><th>{label}</th><th className="num">Amount</th></tr></thead><tbody>
  {lines.length ? lines.map((l, i) => <tr key={i}><td>{l.name}</td><td className="num nw">{inr(l.amount)}</td></tr>) : <tr><td className="muted">None</td><td /></tr>}<tr><td><b>Total {label.toLowerCase()}</b></td><td className="num"><b>{inr(total)}</b></td></tr></tbody></table></div>;

export function RecordModal({ employeeId, month }) {
  const { can } = useApp(); const modal = useModal(); const go = useNavigate(); const query = useMonthApi(`/payroll/records/${month}/${employeeId}`); const r = query.data?.record;
  return <Modal title={`${r?.employee.name || employeeId} · ${fmtMonth(month)}`} size="w" footer={<>
    <Button onClick={modal.close}>Close</Button>
    {can('payRun') && <Button onClick={() => { modal.close(); go(`/payroll/calculation?month=${month}&employee=${employeeId}`); }}>Day-by-day calculation</Button>}
    {r && !r.frozen && r.attendance.incompletePending > 0 && can('payRun', 'edit') && can('attendance', 'edit') && <Button onClick={() => modal.open(<ExceptionsModal month={month} />)}>Review exceptions</Button>}
    {r?.payslip && can('payslips') && <Button kind="pri" onClick={() => modal.open(<PayslipModal employeeId={employeeId} month={month} />)}>Payslip</Button>}</>}>
    <Loaded query={query}>{(d) => <Details d={d} month={month} />}</Loaded>
  </Modal>;
}

function Details({ d, month }) {
  const { record: r, changed, policy } = d; const a = r.attendance;
  const minis = [['Working days', a.workDays], ['Present', `${a.present}${a.half ? ` + ${a.half} half` : ''}`], ['Paid leave', a.paidLeave], ['Unpaid leave', a.unpaidLeave], ['Absent', a.absent], ['Incomplete', `${a.incomplete}${a.incompletePending ? ` (${a.incompletePending} pending)` : ''}`], ['Late arrivals', a.late], ['Overtime', `${r.overtimeHours} h`], ['Paid days', r.paidDays]];
  return <>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}><Badge>{r.status}</Badge><Tag>{r.type}</Tag><Tag>{r.templateName}</Tag>{r.frozen ? <Tag><Icon n="lock" /> Snapshot {fmtStamp(r.snapshotAt)}</Tag> : <Tag>Live — recalculates until approved</Tag>}</div>
    {changed && <Changed changed={changed} month={month} employeeId={r.employee.id} />}
    <div className="stat4 mb">{minis.map(([label, value]) => <Mini key={label} label={label}>{value}</Mini>)}</div>
    <div className="grid g2 mb"><Lines label="Earnings" lines={r.earnings} total={r.totalEarnings} /><Lines label="Deductions" lines={r.deductions} total={r.totalDeductions} /></div>
    <div className="netbox"><span>Net salary payable</span><b>{inr(r.net)}</b><small>{netSum(r)} · {inWords(r.net)}</small></div>
    <p className="muted sm">Daily salary {inr(r.dailyRate)}{r.gross && r.basisDays ? ` = gross ÷ ${r.basisDays} ${BASIS_TEXT[policy.basis]}` : ''} · hourly {inr(r.hourlyRate)} · payment {r.bankMasked}</p>
    <h4 style={{ margin: '12px 0 8px' }}>Validation</h4><FlagList flags={r.flags} />
  </>;
}

/** The approved figure stays; the difference can go into the next open month. */
function Changed({ changed, month, employeeId }) {
  const { can } = useApp(); const { close } = useModal(); const open = Math.abs(changed.difference - changed.corrected) >= 1;
  const raise = useAction(() => api.post(`/payroll/records/${month}/${employeeId}/correction`), { success: (a) => `Correction of ${inr(a.amount)} raised for ${fmtMonth(a.month)} — pending approval`, onSuccess: close });
  return <Note tone="orange" className="mb"><b>Attendance changed after approval.</b> Recalculating today would give {inr(changed.net)} (difference {inr(changed.difference)}). The approved figure stays unchanged.{' '}
    {changed.corrected ? `Corrections of ${inr(changed.corrected)} already exist. ` : ''}{open && can('payRun', 'edit') && <button type="button" className="linkbtn" disabled={raise.isPending} onClick={() => raise.mutate()}>Raise correction adjustment</button>}</Note>;
}
