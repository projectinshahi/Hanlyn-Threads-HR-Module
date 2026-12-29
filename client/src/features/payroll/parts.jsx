/** Pieces that several payroll screens share. */
import { LOCKED_RUN_STATUSES, RUN_STATUSES, fmtMonth, inr0 } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Avatar, Button, Card, Empty, Icon, Note, Person, Select } from '../../components/index.js';
import { exportRows } from '../../lib/exporter.js';
import { useApi } from '../../lib/query.js';
import './payroll.css';

export const isLocked = (status) => LOCKED_RUN_STATUSES.includes(status);
export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

/** Payroll months and the chosen one. choose(months) gives the default; an empty choice means the previous month. */
export function usePayrollMonth(chosen, choose = (m) => m.previous) {
  const query = useApi('/payroll/months'); const rows = query.data?.rows || [];
  const month = chosen || (query.data ? choose(query.data) : '');
  return { query, rows, month, current: query.data?.current, locked: !!rows.find((r) => r.month === month)?.locked, inProgress: !!month && month === query.data?.current };
}
/** Data of one month. Never shows another month's figures while loading, because buttons act on what is shown. */
export const useMonthApi = (path, params, enabled = true) => useApi(path, params, { enabled, placeholderData: undefined });

export const MonthSelect = ({ months, value, onChange, all }) => <Select label="Payroll month" value={value} onChange={onChange} all={all} options={months.map((m) => [m.month, `${fmtMonth(m.month)}${m.inProgress ? ' (in progress)' : ''}`])} />;

const STEPS = [['Select month', 'Not Generated'], ['Fetch attendance', 'Draft'], ['Validate', 'Draft'], ['Calculate', 'Calculated'], ['Review', 'Under Review'], ['Approve', 'Approved'], ['Payslips', 'Processed'], ['Payment', 'Paid']];
export function Stepper({ status }) {
  const at = RUN_STATUSES.indexOf(status);
  return <div className="stepper" role="list">{STEPS.map(([label, s], i) => {
    const step = RUN_STATUSES.indexOf(s); const done = at > step || (status === 'Paid' && s === 'Paid') || (i <= 2 && at >= 2) || (i === 0 && at >= 1);
    const now = !done && (step === at + 1 || (at === 0 && i === 0) || (step === at && s !== 'Draft'));
    return <div key={label} className={`stp ${done ? 'done' : now ? 'now' : ''}`} role="listitem" aria-current={now ? 'step' : undefined}><span>{done ? <Icon n="check" /> : i + 1}</span><b>{label}</b></div>;
  })}</div>;
}

export function FlagList({ flags }) {
  if (!flags.length) return <Note tone="green">No attendance exceptions for this month.</Note>;
  return <div style={{ display: 'grid', gap: 6 }}>{flags.map((f) => <Note key={f.message} tone={f.level === 'info' ? 'grey' : 'orange'}>{f.level === 'block' && <b>Needs review: </b>}{f.message}</Note>)}</div>;
}
export const NoAccessPay = ({ text }) => <Card><Empty icon="lock" title="Salary information is confidential" text={text || 'Your role does not have permission to view individual salaries.'} /></Card>;

/** lines: [[label, amount text], ...] */
export const Breakdown = ({ lines, total }) => <div className="breakdown">{lines.map(([label, value], i) => <div key={i}><span>{label}</span><b>{value}</b></div>)}{total && <div className="tot"><span>{total[0]}</span><b>{total[1]}</b></div>}</div>;
export const componentLines = (lines) => lines.map((l) => [l.name, inr0(l.amount)]);

export function EmployeeCell({ employee }) { return <Person name={employee.name} sub={employee.id} />; }
export const NameCell = ({ employee }) => <span className="who"><Avatar name={employee.name} size={28} /><b>{employee.name}</b></span>;
/** Buttons inside a clickable row: a click on them must not open the row. */
export const RowActions = ({ children }) => <span className="nw" onClick={(e) => e.stopPropagation()}>{children}</span>;

export function useEmployeeColumns() {
  const { departmentName } = useApp();
  return {
    employee: { key: 'employee', label: 'Employee', sort: (r) => r.employee.name, render: (r) => <EmployeeCell employee={r.employee} /> },
    department: { key: 'department', label: 'Department', sort: (r) => departmentName(r.employee.department), render: (r) => departmentName(r.employee.department) },
  };
}
/** The run screen names its button "Export to Excel", unlike the shared export buttons. */
export function ExcelButton({ build }) {
  const { clock } = useApp();
  return <Button small icon="xls" onClick={() => exportRows('xlsx', { ...build(), today: clock.date, demo: clock.demo })}>Export to Excel</Button>;
}
/** Text of a number input to a number, or null when empty. */
export const numberOf = (text) => (String(text ?? '').trim() === '' ? null : Number(text));
