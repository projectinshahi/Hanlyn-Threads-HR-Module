/** Demo payroll, made with the prototype's own random sequence: the same people, amounts and decisions. */
import { BANKS, addDays, addMonths, fmtMonth, fmtMonthShort, fromFactory, isMonthlyType, monthDates, monthEnd, monthOf, monthStart } from '@mrg/shared';
import { AttendanceReview, AuditLog, Employee, OvertimeDecision, PayrollAdjustment, PayrollRecord, PayrollRun, SalaryRecord, SalaryTemplate, User } from '../../models/index.js';
import { changed } from '../../core/bus.js';
import { setCounter } from '../../core/ids.js';
import { getRules } from '../../core/settings.js';
import { between, mulberry32, pick } from '../../seed/random.js';
import { getDayRecords } from '../attendance/service.js';
import { isWorkDay } from '../attendance/engine.js';
import { attendanceForPay, computePay, salaryFor } from './engine.js';
import { freeze, loadSettings } from './service.js';
import { payslipNumber } from './store.js';

const pct = (code, name, value, basis = 'pct_gross') => ({ code, name, basis, value });
const fixed = (code, name, value) => ({ code, name, basis: 'fixed', value });
const balance = (code, name) => ({ code, name, basis: 'balance', value: 0 });
const MONTHLY = 'Monthly Fixed Salary';
export const TEMPLATES = [
  { _id: 'TPL-WRK', name: 'Production Worker', type: MONTHLY, appliesTo: 'Workers (₹15,000 – ₹20,000)', components: [pct('BASIC', 'Basic Salary', 60), pct('HRA', 'House Rent Allowance', 20), fixed('TA', 'Travel Allowance', 1000), fixed('MED', 'Medical Allowance', 500), fixed('FOOD', 'Food Allowance', 1000), balance('OTH', 'Other Allowances')] },
  { _id: 'TPL-STF', name: 'Office Staff', type: MONTHLY, appliesTo: 'Office staff (₹20,000 – ₹35,000)', components: [pct('BASIC', 'Basic Salary', 60), pct('HRA', 'House Rent Allowance', 20), fixed('TA', 'Travel Allowance', 2000), fixed('MED', 'Medical Allowance', 1000), balance('OTH', 'Other Allowances')] },
  { _id: 'TPL-SUP', name: 'Supervisor', type: MONTHLY, appliesTo: 'Supervisors (₹30,000 – ₹45,000)', components: [pct('BASIC', 'Basic Salary', 50), pct('HRA', 'House Rent Allowance', 20), pct('DA', 'Dearness Allowance', 10, 'pct_basic'), fixed('TA', 'Travel Allowance', 2500), fixed('MED', 'Medical Allowance', 1250), balance('OTH', 'Other Allowances')] },
  { _id: 'TPL-MGT', name: 'Management', type: MONTHLY, appliesTo: 'Management (₹45,000 – ₹90,000)', components: [pct('BASIC', 'Basic Salary', 50), pct('HRA', 'House Rent Allowance', 25), fixed('TA', 'Travel Allowance', 5000), fixed('MED', 'Medical Allowance', 2500), balance('OTH', 'Other Allowances')] },
  { _id: 'TPL-DLY', name: 'Daily Wage Worker', type: 'Daily Wage', appliesTo: 'Contract tailors & loaders paid per day worked', components: [balance('WAGES', 'Daily Wages')] },
  { _id: 'TPL-HRL', name: 'Hourly Worker', type: 'Hourly Wage', appliesTo: 'Part-time / housekeeping paid per hour worked', components: [balance('WAGES', 'Hourly Wages')] },
  { _id: 'TPL-CON', name: 'Contract Consultant', type: 'Contract-based Salary', appliesTo: 'Fixed monthly contract fee', components: [balance('FEE', 'Contract Fee')] },
].map((t, order) => ({ ...t, order }));

const ADMIN = 'System Administrator';
const OT_CATEGORIES = ['Worker', 'Supervisor', 'Contract Employee'];

function demoSalaries(employees, today) {
  const r = mulberry32(4242); const rows = [];
  const to500 = (a, b) => Math.round(between(r, a, b) / 500) * 500;
  employees.forEach((e, i) => {
    if (e.status !== 'Active') return;
    if (e.joinDate > addDays(today, -20)) return; // two recent joiners: salary not set up yet
    if (e.category === 'Contract Employee' && e.department === 'WH' && i % 3 === 0) return; // a few contract loaders too
    let type = MONTHLY; let templateId; let gross = 0; let daily = 0; let hourly = 0;
    if (e.category === 'Worker') { if (e.designation === 'Housekeeping') { type = 'Hourly Wage'; templateId = 'TPL-HRL'; hourly = 95; } else { templateId = 'TPL-WRK'; gross = to500(15000, 20000); } }
    else if (e.category === 'Contract Employee') { type = 'Daily Wage'; templateId = 'TPL-DLY'; daily = Math.round(between(r, 640, 760) / 10) * 10; }
    else if (e.category === 'Supervisor') { templateId = 'TPL-SUP'; gross = to500(30000, 45000); }
    else if (e.category === 'Management') { templateId = 'TPL-MGT'; gross = e.designation === 'Managing Director' ? 90000 : to500(45000, 85000); }
    else if (e.designation === 'Business Analyst') { type = 'Contract-based Salary'; templateId = 'TPL-CON'; gross = 40000; }
    else { templateId = 'TPL-STF'; gross = to500(20000, 35000); }
    if (e._id === 'MRG-EMP-001') { type = MONTHLY; templateId = 'TPL-STF'; gross = 25000; }
    if (!isMonthlyType(type)) gross = 0;
    const now = { employeeId: e._id, type, templateId, gross, daily, hourly, otEligible: OT_CATEGORIES.includes(e.category), otMultiplier: 1.5, paymentMethod: r() < 0.05 ? 'Cash' : 'Bank Transfer', bank: pick(r, BANKS), accountLast4: String(1000 + Math.floor(r() * 9000)), ifsc: `XXXX0${100000 + Math.floor(r() * 899999)}`,
      pf: gross <= 25000, esi: gross <= 21000, pt: true, status: 'Active', changedBy: ADMIN, changedAt: fromFactory(addDays(today, -60)), reason: 'Annual salary revision FY 2026-27', effectiveFrom: '2026-04' };
    rows.push(now);
    if (i % 9 === 0 && gross) rows.push({ ...now, effectiveFrom: '2025-04', gross: Math.round((gross * 0.92) / 500) * 500, changedAt: fromFactory(addDays(today, -420)), reason: 'Salary on joining / previous revision' });
  });
  return rows;
}

/** ctx = { today: 'YYYY-MM-DD', now: Date } */
export async function seedPayroll({ today }) {
  const current = monthOf(today); const last = addMonths(current, -1); const before = addMonths(current, -2);
  const [employees, users, rules, settings] = await Promise.all([Employee.find().sort('_id').lean(), User.find().lean(), getRules(), loadSettings()]);
  const user = (id) => users.find((u) => u._id === id); const admin = user('U-001'); const hr = user('U-002'); const director = user('U-003');
  const salaries = demoSalaries(employees, today); const salaryOf = (id, month) => salaryFor(salaries.filter((s) => s.employeeId === id), month);
  const paid = employees.filter((e) => salaries.some((s) => s.employeeId === e._id));
  const at = (days, minute = 0) => fromFactory(addDays(today, days), minute);
  const r = mulberry32(9090); const someone = () => paid[Math.floor(r() * paid.length)]._id;

  // Adjustments
  const adjustments = [];
  const add = (employeeId, type, amount, month, description, status, by = hr) => {
    const n = adjustments.length + 1; const decided = status === 'Approved' || status === 'Rejected';
    adjustments.push({ _id: `ADJ-${String(n).padStart(3, '0')}`, employeeId, type, amount, month, description, remarks: '', status, createdBy: by.name, createdById: by._id, createdAt: at(-5, 600 + n + 1), history: [{ at: at(-6, 540), by: by.name, what: 'Created' }, ...(decided ? [{ at: at(-5, 600), by: ADMIN, what: status }] : [])] });
  };
  const loans = [1500, 2000, 1000, 2500];
  add('MRG-EMP-001', 'Other Deduction', 300, last, 'Canteen dues', 'Approved');
  [2000, 3000, 5000, 1500, 2500].forEach((amount) => add(someone(), 'Salary Advance', amount, last, `Advance taken ${fmtMonthShort(last)}`, 'Approved'));
  loans.forEach((amount, i) => add(someone(), 'Loan Recovery', amount, last, `Loan LN-0${21 + i} instalment ${3 + i} of 10`, 'Approved'));
  add(someone(), 'Bonus', 2500, last, 'Best line output — September', 'Approved', admin);
  add(someone(), 'Bonus', 2000, last, 'Zero-defect award', 'Approved', admin);
  add(someone(), 'Incentive', 3500, last, 'Sales target achieved', 'Pending Approval');
  add(someone(), 'Reimbursement', 1240, last, 'Travel to Kochi buyer visit', 'Draft');
  add(someone(), 'Other Deduction', 800, last, 'Uniform replacement', 'Rejected');
  loans.forEach((amount, i) => add(someone(), 'Loan Recovery', amount, before, `Loan LN-0${21 + i} instalment ${2 + i} of 10`, 'Approved', admin));
  add(someone(), 'Salary Advance', 3000, current, 'Festival advance', 'Pending Approval');

  // Last month's overtime: most approved, some rejected, some still waiting
  const lastRecords = await getDayRecords({ from: monthStart(last), to: monthEnd(last), employeeIds: paid.map((e) => e._id) }); const recordsOf = new Map(paid.map((e) => [e._id, []]));
  for (const d of lastRecords) recordsOf.get(d.employeeId)?.push(d);
  const decisions = [];
  for (const employee of paid) {
    if (!salaryOf(employee._id, last).otEligible) continue;
    for (const o of attendanceForPay({ employee, month: last, records: recordsOf.get(employee._id), settings, rules, today }).overtime) {
      const x = r(); if (x >= 0.9) continue;
      const approved = x < 0.84;
      decisions.push({ employeeId: employee._id, date: o.date, status: approved ? 'Approved' : 'Rejected', hours: approved ? o.potentialHours : 0, remarks: approved ? '' : 'Not pre-approved by line supervisor', decidedBy: hr.name, decidedAt: at(-20, 600) });
    }
  }

  // Last month's incomplete days: all reviewed except a handful
  const open = paid.flatMap((e) => recordsOf.get(e._id).filter((d) => d.status === 'Incomplete'));
  for (let i = open.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [open[i], open[j]] = [open[j], open[i]]; }
  const reviews = open.slice(6).map((d) => ({ employeeId: d.employeeId, date: d.date, remark: 'Verified with line supervisor — present full day', reportedTime: null, reviewedBy: hr.name, reviewedById: hr._id, reviewedAt: fromFactory(addDays(d.date, 1), 600) }));

  // Two months back: a paid run. Its attendance lies before the first punch, so the days are made up here.
  const dates = monthDates(before); const workDays = dates.filter((d) => isWorkDay(d, rules)).length; const approvalId = `seed-${before}`;
  const approvedAt = at(-58); const processedAt = at(-57); const paidAt = at(-56); const templates = new Map(TEMPLATES.map((t) => [t._id, t])); const records = [];
  for (const employee of paid) {
    const salary = salaryOf(employee._id, before); if (employee.joinDate > dates.at(-1) || !salary) continue;
    const paidLeave = r() < 0.3 ? 1 : 0; const unpaidLeave = r() < 0.12 ? (r() < 0.5 ? 2 : 1) : 0; const absent = r() < 0.08 ? 1 : 0; const half = r() < 0.05 ? 1 : 0;
    const away = paidLeave + unpaidLeave + absent;
    const input = { calendarDays: dates.length, workDays, holidays: 0, upcoming: 0, noData: 0, notJoined: 0, present: workDays - away - half, half, halfOff: 0, paidLeave, unpaidLeave, absent, incomplete: 0, incompletePending: 0,
      late: Math.floor(r() * 3), early: r() < 0.2 ? 1 : 0, workMinutes: (workDays - away) * 8 * 60, unusual: 0, duplicates: 0, days: [],
      overtime: salary.otEligible && r() < 0.5 ? [{ date: null, potentialHours: 2, holiday: false, status: 'Approved', approvedHours: Math.round(between(r, 1, 6) * 2) / 2 }] : [] };
    const pay = computePay({ employee, month: before, input, salary: { _id: 'seed', ...salary }, template: templates.get(salary.templateId), adjustments: adjustments.filter((a) => a.employeeId === employee._id && a.month === before), settings });
    records.push({ month: before, employeeId: employee._id, snapshot: { ...freeze({ pay: { ...pay, flags: [] }, salary, input }, settings), overtimeDates: [], approvalId }, snapshotAt: approvedAt, payslip: { number: payslipNumber(before, employee._id), at: processedAt }, payment: { at: paidAt, reference: `UTR${5520000 + Math.floor(r() * 99999)}`, method: salary.paymentMethod } });
  }

  const generatedAt = at(0, 665);
  await SalaryTemplate.insertMany(TEMPLATES);
  const saved = await SalaryRecord.insertMany(salaries); const salaryId = (record) => String(saved.find((s) => s.employeeId === record.employeeId && s.effectiveFrom <= before)._id);
  records.forEach((x) => { x.snapshot.salaryId = salaryId(x); });
  await Promise.all([
    PayrollAdjustment.insertMany(adjustments), setCounter('ADJ', adjustments.length), OvertimeDecision.insertMany(decisions), AttendanceReview.insertMany(reviews), PayrollRecord.insertMany(records),
    PayrollRun.create([
      { _id: before, status: 'Paid', generatedBy: ADMIN, generatedAt: at(-60), calculatedAt: at(-60), approvedBy: director.name, approvedAt, processedAt, paidAt, settingsSnapshot: { ...settings, approvalId },
        log: [{ at: paidAt, by: ADMIN, description: 'Payment marked as paid for all employees' }, { at: processedAt, by: ADMIN, description: 'Payroll processed — payslips generated' }, { at: approvedAt, by: director.name, description: 'Payroll approved' }, { at: at(-60), by: ADMIN, description: 'Payroll generated' }] },
      { _id: last, status: 'Calculated', generatedBy: hr.name, generatedAt, log: [{ at: generatedAt, by: hr.name, description: 'Payroll generated and calculated from attendance' }] },
    ]),
    AuditLog.insertMany([[hr, 'Generate', `Payroll generated for ${fmtMonth(last)}`, generatedAt], [director, 'Approve', `Payroll approved for ${fmtMonth(before)}`, approvedAt], [admin, 'Pay', `Salary payment marked paid for ${fmtMonth(before)}`, paidAt], [admin, 'Update', 'Salary structure template updated: Office Staff', at(-30, 720)]]
      .map(([u, action, description, when]) => ({ userId: u._id, user: u.name, role: u.role, action, module: 'Payroll', description, at: when, ip: '192.168.10.31' }))),
  ]);
  changed('attendance'); changed('payroll');
}
