/** Part E. "Salary" tab of the employee profile. */
import { fmtMonth, inr, inr0, isMonthlyType } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Badge, Button, Card, Empty, KeyValues, Loaded, Note, useModal } from '../../components/index.js';
import { useMonthApi, Breakdown, NoAccessPay, componentLines } from './parts.jsx';
import { RecordModal } from './RecordModal.jsx';
import { SalaryForm } from './SalaryForm.jsx';
import { PayrollHistory, SalaryHistory } from './SalaryHistory.jsx';

export function SalaryTab({ employeeId }) {
  const { can } = useApp(); const query = useMonthApi(`/payroll/salaries/${employeeId}`, undefined, can('paySetup'));
  return can('paySetup') ? <Loaded query={query}>{(d) => <Salary d={d} />}</Loaded> : <NoAccessPay />;
}

function Salary({ d }) {
  const { can, departmentName } = useApp(); const modal = useModal(); const { employee: e, current: s, breakdown, upcoming, latest } = d; const edit = can('paySetup', 'edit');
  const openForm = () => modal.open(<SalaryForm employeeId={e.id} name={e.name} />);
  if (!s) return <Card title="Salary Information"><Empty icon="file" title="No salary configured" text={`${e.name} will not be included in payroll until a salary structure is added.`}>{edit && <div style={{ marginTop: 16 }}><Button kind="pri" icon="plus" onClick={openForm}>Add Salary Structure</Button></div>}</Empty></Card>;
  const monthly = isMonthlyType(s.type); const basic = breakdown.find((c) => c.code === 'BASIC')?.amount || 0; const allowances = breakdown.filter((c) => c.code !== 'BASIC').reduce((sum, c) => sum + c.amount, 0);
  return <div className="grid g2 mb">
    <Card title="Salary Information" right={<>{edit && <Button small icon="edit" onClick={openForm}>Edit Salary</Button>}<Button small icon="clock" onClick={() => modal.open(<SalaryHistory employeeId={e.id} name={e.name} />)}>Salary History</Button><Button small icon="file" onClick={() => modal.open(<PayrollHistory employeeId={e.id} name={e.name} />)}>Payroll History</Button></>}>
      <KeyValues rows={[['Employee ID', e.id], ['Employee name', e.name], ['Department', departmentName(e.department)], ['Designation', e.designation], ['Salary type', s.type], ['Salary structure', s.templateName], ['Basic salary', monthly ? inr0(basic) : '—'], ['Allowances', monthly ? inr0(allowances) : '—'],
        ['Gross salary', <b key="g">{monthly ? `${inr0(s.gross)} / month` : `Paid per ${s.type === 'Daily Wage' ? 'day' : 'hour'} worked`}</b>], ['Overtime eligibility', s.otEligible ? 'Eligible' : 'Not eligible'], ['Overtime rate', s.otEligible ? `× ${s.otMultiplier} (${inr(d.overtimeRate)}/h)` : '—'], ['Daily wage', inr(d.dailyRate)], ['Hourly rate', inr(d.hourlyRate)], ['Effective from', fmtMonth(s.effectiveFrom)],
        ['Payment method', s.paymentMethod], ['Bank account', `${s.bankMasked}${s.ifscMasked ? ` · ${s.ifscMasked}` : ''}`], ['Payroll status', <Badge key="st">{s.status}</Badge>]]} />
    </Card>
    <Card title="Salary breakdown">
      {monthly ? <Breakdown lines={componentLines(breakdown)} total={['Gross Salary', inr0(s.gross)]} /> : <Breakdown lines={[[s.type === 'Daily Wage' ? 'Daily wage' : 'Hourly rate', inr(s.daily || s.hourly)]]} />}
      {upcoming && <Note className="mt">Salary change scheduled from <b>{fmtMonth(upcoming.effectiveFrom)}</b> ({inr0(upcoming.gross || upcoming.daily || upcoming.hourly)}).</Note>}
      {latest && <Note tone="grey" icon="file" className="mt">{fmtMonth(latest.month)} payroll: <Badge>{latest.status}</Badge> · net <b>{inr(latest.net)}</b> <button type="button" className="linkbtn" onClick={() => modal.open(<RecordModal employeeId={e.id} month={latest.month} />)}>View calculation</button></Note>}
    </Card>
  </div>;
}
