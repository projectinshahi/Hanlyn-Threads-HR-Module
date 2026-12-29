/** Salary history and payroll history of one person. */
import { PAY_TYPE_SHORT, fmtMonth, fmtStamp, inr, inr0 } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Badge, Button, Empty, Loaded, Modal, useModal } from '../../components/index.js';
import { useApi } from '../../lib/query.js';
import { PayslipModal } from './PayslipModal.jsx';
import { RecordModal } from './RecordModal.jsx';

const CloseButton = () => { const { close } = useModal(); return <Button onClick={close}>Close</Button>; };
export const rateText = (s) => (s.gross ? inr0(s.gross) : s.daily ? `${inr0(s.daily)}/day` : `${inr0(s.hourly)}/hr`);

export function SalaryHistory({ employeeId, name }) {
  const query = useApi(`/payroll/salaries/${employeeId}`); const months = useApi('/payroll/months'); const now = months.data?.current;
  return <Modal title={`Salary history · ${name}`} size="w" footer={<CloseButton />}><Loaded query={query}>{({ history, current }) => (history.length ? <div className="tw"><table className="t"><thead><tr><th>Effective from</th><th>Type</th><th>Structure</th><th className="num">Gross / Rate</th><th>OT</th><th>Status</th><th>Changed by</th><th>Reason</th></tr></thead><tbody>
    {history.map((s) => <tr key={s.id}><td className="nw">{fmtMonth(s.effectiveFrom)} {s.id === current?.id ? <Badge tone="green" plain>Current</Badge> : now && s.effectiveFrom > now ? <Badge tone="blue" plain>Upcoming</Badge> : null}</td><td>{PAY_TYPE_SHORT[s.type]}</td><td>{s.templateName}</td><td className="num nw">{rateText(s)}</td><td>{s.otEligible ? `×${s.otMultiplier}` : '—'}</td><td><Badge>{s.status}</Badge></td><td className="nw">{s.changedBy}<br /><small className="muted">{fmtStamp(s.changedAt)}</small></td><td className="sm">{s.reason}</td></tr>)}
  </tbody></table></div> : <Empty icon="clock" title="No salary configured" />)}</Loaded></Modal>;
}

export function PayrollHistory({ employeeId, name }) {
  const { can } = useApp(); const modal = useModal(); const query = useApi(`/payroll/salaries/${employeeId}`);
  return <Modal title={`Payroll history · ${name}`} size="w" footer={<CloseButton />}><Loaded query={query}>{({ payroll }) => (payroll.length ? <div className="tw"><table className="t"><thead><tr><th>Month</th><th>Status</th><th className="num">Earnings</th><th className="num">Deductions</th><th className="num">Net</th><th aria-label="Actions" /></tr></thead><tbody>
    {payroll.map((r) => <tr key={r.month}><td className="nw">{fmtMonth(r.month)}</td><td><Badge>{r.status}</Badge></td><td className="num">{inr(r.totalEarnings)}</td><td className="num">{inr(r.totalDeductions)}</td><td className="num"><b>{inr(r.net)}</b></td>
      <td className="nw"><Button small onClick={() => modal.open(<RecordModal employeeId={employeeId} month={r.month} />)}>Details</Button> {r.payslip && can('payslips') && <Button small onClick={() => modal.open(<PayslipModal employeeId={employeeId} month={r.month} />)}>Payslip</Button>}</td></tr>)}
  </tbody></table></div> : <Empty icon="file" title="No payroll records yet" />)}</Loaded></Modal>;
}
