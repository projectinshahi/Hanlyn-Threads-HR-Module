/** Official payslip: on screen, as a PDF and on paper. */
import { useState } from 'react';
import { fmtDate, fmtMonth, fmtStamp, inWords, inr } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { Button, IconButton, KeyValues, Loaded, Modal, toast, useModal } from '../../components/index.js';
import { useMonthApi } from './parts.jsx';
import { unpaidDays } from './payslipText.js';

/** Creates the PDF, then writes the audit entry. */
export function useDownload() {
  const { departmentName, clock } = useApp(); const [busy, setBusy] = useState(false);
  const download = async (month, employeeId, loaded) => {
    setBusy(true);
    try {
      const slip = loaded || (await api.get(`/payroll/payslips/${month}/${employeeId}`)); const { downloadPayslip } = await import('./payslipPdf.js');
      await downloadPayslip(slip, departmentName, clock.demo); await api.post(`/payroll/payslips/${month}/${employeeId}/downloaded`);
    } catch (e) { toast(e.status ? e.message : 'The PDF could not be created.', 'err'); }
    setBusy(false);
  };
  return [download, busy];
}
export function DownloadButton({ month, employeeId }) { const [download, busy] = useDownload(); return <IconButton icon="dl" label="Download PDF" disabled={busy} onClick={() => download(month, employeeId)} />; }

function print() {
  const done = () => { document.body.classList.remove('print-slip'); window.removeEventListener('afterprint', done); };
  document.body.classList.add('print-slip'); window.addEventListener('afterprint', done); window.print();
}

export function PayslipModal({ employeeId, month }) {
  const { close } = useModal(); const query = useMonthApi(`/payroll/payslips/${month}/${employeeId}`); const [download, busy] = useDownload(); const ready = !!query.data;
  return <Modal title={`Payslip · ${query.data?.record.employee.name || employeeId}`} size="w" footer={<><Button onClick={close}>Close</Button><Button icon="print" disabled={!ready} onClick={print}>Print</Button><Button kind="pri" icon="dl" disabled={!ready} busy={busy} onClick={() => download(month, employeeId, query.data)}>Download PDF</Button></>}>
    <Loaded query={query}>{(slip) => <Payslip slip={slip} />}</Loaded></Modal>;
}

export function Payslip({ slip: { record: r, statutoryConfigured, period } }) {
  const { departmentName, clock } = useApp(); const { employee: e, attendance: a } = r; const statutory = r.deductions.some((x) => ['PF', 'ESI', 'PT'].includes(x.code));
  const line = (l, i) => <tr key={i}><td>{l.name}</td><td className="num">{inr(l.amount)}</td></tr>; const head = (label) => <thead><tr><th>{label}</th><th className="num">Amount</th></tr></thead>; const foot = (label, total) => <tfoot><tr><td><b>{label}</b></td><td className="num"><b>{inr(total)}</b></td></tr></tfoot>;
  return <div className="slip">
    <div className="slip-h"><span className="logo">MR</span><div><b>MR GARMENTS</b><span>Attendance & Workforce · Kerala, India</span></div><div className="r"><b>PAYSLIP</b><span>Payroll month: {fmtMonth(r.month)}</span></div></div>
    <div className="slip-g"><KeyValues rows={[['Employee name', e.name], ['Employee ID', e.id], ['Department', departmentName(e.department)], ['Designation', e.designation]]} /><KeyValues rows={[['Date of joining', fmtDate(e.joinDate)], ['Salary type', r.type], ['Paid days', r.paidDays], ['Unpaid days', unpaidDays(r)]]} /></div>
    <div className="slip-att">{[['Working days', a.workDays], ['Present days', `${a.present}${a.half ? ` + ${a.half} half` : ''}`], ['Paid leave', a.paidLeave], ['Unpaid leave', a.unpaidLeave], ['Overtime hours', r.overtimeHours]].map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}</div>
    <div className="slip-t"><table className="t">{head('Earnings')}<tbody>{r.earnings.map(line)}</tbody>{foot('Total earnings', r.totalEarnings)}</table>
      <table className="t">{head('Deductions')}<tbody>{r.deductions.length ? r.deductions.map(line) : <tr><td className="muted">No deductions</td><td /></tr>}{!statutory && <tr><td className="muted sm">Statutory deductions (PF / ESI / PT): {statutoryConfigured ? 'not applicable' : 'not configured'}</td><td /></tr>}</tbody>{foot('Total deductions', r.totalDeductions)}</table></div>
    <div className="netbox"><span>Net salary payable</span><b>{inr(r.net)}</b><small>{inWords(r.net)}</small></div>
    <p className="slip-f">Payslip no. {r.payslip.number} · Generated {fmtStamp(r.payslip.at)} · Payroll period {fmtDate(period.from)} – {fmtDate(period.to)} · Payment: {r.bankMasked}{r.payment ? ` · Paid ${fmtStamp(r.payment.at)} (${r.payment.reference})` : ''}<br /><b>Confidential.</b> This payslip is computer-generated and intended only for the named employee.{clock.demo ? ' Demo data — not a real salary statement.' : ''}</p>
  </div>;
}
