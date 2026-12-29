/** Ten payroll reports, built from the same records as the payroll screens. */
import { Router } from 'express';
import { PAY_TYPE_SHORT, RECORD_STATUSES, fmtMonth, inWords, monthEnd, r2, toFactory } from '@mrg/shared';
import { requires, scopeOf } from '../../core/auth.js';
import { badRequest, notFound } from '../../core/errors.js';
import { parse, z, zFilter, zMonth } from '../../core/validate.js';
import { Department, Employee, PayrollAdjustment } from '../../models/index.js';
import { payTotals } from './engine.js';
import { payrollMonths } from './months.js';
import { employeeRef, loadRecords } from './service.js';

export const reportRouter = Router();
const TITLES = { summary: 'Monthly Payroll Summary', emp: 'Employee-wise Salary Report', dept: 'Department-wise Salary Report', attded: 'Attendance Deduction Report', ot: 'Overtime Payment Report', lop: 'Unpaid Leave Deduction Report', adv: 'Salary Advance Report', loan: 'Loan Recovery Report', net: 'Net Salary Payable Report', paystat: 'Payroll Payment Status Report' };

const text = (key, label) => ({ key, label, type: 'text', align: 'left' });
const number = (key, label) => ({ key, label, type: 'number', align: 'right' });
const money = (key, label) => ({ key, label, type: 'money', align: 'right' });
const status = (key, label) => ({ key, label, type: 'status', align: 'left' });
const PERSON = [text('id', 'Employee ID'), text('name', 'Name'), text('department', 'Department')];
const deducted = (r, codes) => r2(r.deductions.filter((x) => codes.includes(x.code)).reduce((s, x) => s + x.amount, 0));
const totalsRow = (records) => { const t = payTotals(records); return { employees: t.employees, gross: t.gross, overtime: t.overtime, earnings: t.earnings, deductions: t.deductions, net: t.net }; };

/** Reports with one row per payroll record: columns, which records, and the values. */
const PER_PERSON = {
  emp: { columns: [text('type', 'Salary Type'), money('gross', 'Gross'), number('paidDays', 'Paid Days'), money('earnings', 'Total Earnings'), money('deductions', 'Total Deductions'), money('net', 'Net Pay'), status('status', 'Status')],
    values: (r) => ({ type: PAY_TYPE_SHORT[r.type], gross: r.gross, paidDays: r.paidDays, earnings: r.totalEarnings, deductions: r.totalDeductions, net: r.net, status: r.status }) },
  attded: { columns: [number('absent', 'Absent'), number('half', 'Half Days'), number('late', 'Late'), number('early', 'Early'), money('daily', 'Daily Rate'), money('attendance', 'Attendance Deduction'), money('lateEarly', 'Late/Early Deduction')],
    keep: (r) => deducted(r, ['ATT', 'LATE', 'EARLY']) > 0, values: (r) => ({ absent: r.attendance.absent, half: r.attendance.half, late: r.attendance.late, early: r.attendance.early, daily: r.dailyRate, attendance: deducted(r, ['ATT']), lateEarly: deducted(r, ['LATE', 'EARLY']) }) },
  ot: { columns: [number('hours', 'Approved OT Hours'), money('hourly', 'Hourly Rate'), money('amount', 'Overtime Amount')], keep: (r) => r.overtimeAmount > 0, values: (r) => ({ hours: r.overtimeHours, hourly: r.hourlyRate, amount: r.overtimeAmount }) },
  lop: { columns: [number('unpaid', 'Unpaid Leave Days'), number('paid', 'Paid Leave Days'), money('daily', 'Daily Rate'), money('amount', 'Deduction')], keep: (r) => deducted(r, ['LOP']) > 0, values: (r) => ({ unpaid: r.attendance.unpaidLeave, paid: r.attendance.paidLeave, daily: r.dailyRate, amount: deducted(r, ['LOP']) }) },
  net: { columns: [text('method', 'Payment Method'), text('bank', 'Bank (masked)'), money('net', 'Net Payable'), text('words', 'In Words')], values: (r) => ({ method: r.paymentMethod, bank: r.bankMasked, net: r.net, words: inWords(r.net) }) },
  paystat: { columns: [money('net', 'Net'), status('status', 'Payroll Status'), text('payslip', 'Payslip'), { ...text('paidOn', 'Paid On'), type: 'date' }, text('reference', 'Reference')], values: (r) => ({ net: r.net, status: r.status, payslip: r.payslip?.number || null, paidOn: r.payment ? toFactory(r.payment.at).date : null, reference: r.payment?.reference || null }) },
};

const zQuery = z.object({ month: z.union([zMonth, z.literal('')]).optional(), year: z.union([z.string().regex(/^\d{4}$/, 'Use a year like 2026'), z.literal('')]).optional(), department: zFilter, employeeId: zFilter, status: z.union([z.enum(RECORD_STATUSES), z.literal('')]).optional() });

reportRouter.get('/:id', requires('payReports'), async (req, res) => {
  const { id } = req.params; if (!Object.hasOwn(TITLES, id)) throw notFound('There is no such report.');
  const f = parse(zQuery, req.query); const all = (await payrollMonths()).rows.map((r) => r.month); const scope = scopeOf(req);
  if (f.month && !all.includes(f.month)) throw badRequest(`There is no payroll for ${fmtMonth(f.month)}.`, { month: 'Choose another month' });
  const [people, departments] = await Promise.all([Employee.find(scope ? { department: scope } : {}).sort('name').lean(), Department.find(scope ? { _id: scope } : {}).sort('order name').lean()]);
  const person = f.employeeId && people.find((e) => e._id === f.employeeId);
  if (f.employeeId && !person) throw notFound('This employee does not exist or is outside your access.');
  const inYear = all.filter((m) => !f.year || m.startsWith(f.year)); const months = id === 'summary' || !f.month ? inYear : inYear.filter((m) => m === f.month); const month = f.month || months.at(-1);
  const load = async (m) => { const { status: run, records } = await loadRecords(m, req); return { run, records: records.filter(keepRecord) }; };
  const keepRecord = (r) => (!f.department || r.employee.department === f.department) && (!f.employeeId || r.employee.id === f.employeeId) && (!f.status || r.status === f.status);
  const departmentName = new Map(departments.map((d) => [d._id, d.name])); const nameOf = (code) => departmentName.get(code) || code;
  let columns; let rows; let chart = null;

  if (id === 'summary') {
    columns = [text('month', 'Month'), status('status', 'Run Status'), number('employees', 'Employees'), money('gross', 'Gross'), money('overtime', 'Overtime'), money('earnings', 'Total Earnings'), money('deductions', 'Deductions'), money('net', 'Net Payable')];
    rows = await Promise.all(months.map(async (m) => { const { run, records } = await load(m); return { key: m, month: fmtMonth(m), status: run, ...totalsRow(records) }; }));
    chart = { type: 'bar', stacked: false, horizontal: false, labels: rows.map((r) => r.month), sets: [{ label: 'Total earnings', tone: 'blue', data: rows.map((r) => r.earnings) }, { label: 'Deductions', tone: 'red', data: rows.map((r) => r.deductions) }, { label: 'Net payable', tone: 'green', data: rows.map((r) => r.net) }] };
  } else if (id === 'adv' || id === 'loan') {
    const byId = new Map(people.map((e) => [e._id, e])); const locked = new Set((await payrollMonths()).rows.filter((r) => r.locked).map((r) => r.month));
    const list = await PayrollAdjustment.find({ type: id === 'adv' ? 'Salary Advance' : 'Loan Recovery', month: { $in: months } }).sort('createdAt _id').lean();
    columns = [...PERSON, text('month', 'Month'), text('description', 'Description'), money('amount', 'Recovery Amount'), status('status', 'Approval'), text('inPayroll', 'In Payroll')];
    rows = list.filter((a) => { const e = byId.get(a.employeeId); return e && (!f.department || e.department === f.department) && (!f.employeeId || e._id === f.employeeId); }).map((a) => { const e = byId.get(a.employeeId);
      return { key: a._id, id: e._id, name: e.name, department: nameOf(e.department), month: fmtMonth(a.month), description: a.description, amount: a.amount, status: a.status, inPayroll: a.status !== 'Approved' ? 'No' : locked.has(a.month) ? 'Deducted (approved payroll)' : 'Included in draft' }; });
  } else {
    const records = month && inYear.includes(month) ? (await load(month)).records : [];
    if (id === 'dept') {
      columns = [text('department', 'Department'), number('employees', 'Employees'), money('gross', 'Gross'), money('overtime', 'Overtime'), money('deductions', 'Deductions'), money('net', 'Net Payable'), money('average', 'Avg Net / Employee')];
      rows = departments.map((d) => { const t = totalsRow(records.filter((r) => r.employee.department === d._id)); return { key: d._id, department: d.name, ...t, average: t.employees ? r2(t.net / t.employees) : 0 }; }).filter((r) => r.employees);
      chart = { type: 'bar', stacked: false, horizontal: true, labels: rows.map((r) => r.department), sets: [{ label: 'Gross', tone: 'blue', data: rows.map((r) => r.gross) }, { label: 'Net payable', tone: 'green', data: rows.map((r) => r.net) }] };
    } else {
      const { columns: own, keep = () => true, values } = PER_PERSON[id];
      columns = [...PERSON, ...own];
      rows = records.filter(keep).map((r) => ({ key: r.employee.id, id: r.employee.id, name: r.employee.name, department: nameOf(r.employee.department), ...values(r) }));
    }
  }
  const end = month && monthEnd(month);
  res.json({ title: TITLES[id], columns, rows, chart: rows.length ? chart : null, months: inYear, years: [...new Set(all.map((m) => m.slice(0, 4)))], employees: people.filter((e) => e.status === 'Active' && (!end || e.joinDate <= end)).map(employeeRef) });
});
