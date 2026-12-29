/** Loads a payroll month, runs the salary engine and shapes the answers. */
import { ATTENDED, addMonths, isMonthlyType, monthEnd, monthOf, monthStart, r2 } from '@mrg/shared';
import { clock } from '../../core/clock.js';
import { onChanged } from '../../core/bus.js';
import { getPayrollSettings, getRules } from '../../core/settings.js';
import { scopeOf } from '../../core/auth.js';
import { notFound } from '../../core/errors.js';
import { Employee, OvertimeDecision, PayrollAdjustment, SalaryRecord, SalaryTemplate } from '../../models/index.js';
import { getDayRecords, getPunches, getReviews } from '../attendance/service.js';
import { attendanceForPay, bySalaryDate, componentAmounts, computePay, maskAccount, maskIfsc, payTotals, salaryFor } from './engine.js';
import { frozenRecords, isLocked, readRun } from './store.js';

/* ---- loading ---- */
const WORKING_DAYS = 26; // used only for the "about" figures on salary screens
const plainSettings = ({ _id, __v, createdAt, updatedAt, ...s }) => s;
export const loadSettings = async () => plainSettings(await getPayrollSettings());
const groupBy = (list, key) => { const m = new Map(); for (const x of list) { if (!m.has(x[key])) m.set(x[key], []); m.get(x[key]).push(x); } return m; };

/** Remembers one promise per month until data changes. Today's figures also move with the clock. */
function monthCache(topics, load) {
  const kept = new Map();
  for (const t of topics) onChanged(t, () => kept.clear());
  return (month) => {
    const now = clock.now(); const key = month >= monthOf(now.date) ? `${now.date} ${Math.floor(now.minute)}` : now.date;
    const hit = kept.get(month);
    if (hit?.key === key) return hit.value;
    const value = load(month); kept.set(month, { key, value });
    value.catch(() => { if (kept.get(month)?.value === value) kept.delete(month); });
    return value;
  };
}
const attendanceOf = monthCache(['attendance'], async (month) => {
  const range = { from: monthStart(month), to: monthEnd(month) };
  const [records, punches, reviews, rules] = await Promise.all([getDayRecords({ ...range, includeInactive: true }), getPunches({ ...range, includeDuplicates: true }), getReviews(range), getRules()]);
  return { rules, records: groupBy(records, 'employeeId'), punches: groupBy(punches.filter((p) => p.duplicate || p.minute < 300), 'employeeId'), reviews: groupBy(reviews, 'employeeId') };
});
/** What every person's salary would be right now, whether approved or not. */
const liveMonth = monthCache(['attendance', 'payroll'], async (month) => {
  const { date: today } = clock.now(); const end = monthEnd(month);
  const [att, settings, employees, salaries, templates, adjustments, decisions] = await Promise.all([attendanceOf(month), loadSettings(), Employee.find().sort('_id').lean(), SalaryRecord.find({ effectiveFrom: { $lte: month } }).lean(), SalaryTemplate.find().lean(),
    PayrollAdjustment.find({ month }).sort('createdAt _id').lean(), OvertimeDecision.find({ date: { $gte: monthStart(month), $lte: end } }).lean()]);
  const history = groupBy(salaries, 'employeeId'); const extra = groupBy(adjustments, 'employeeId'); const overtime = groupBy(decisions, 'employeeId'); const template = new Map(templates.map((t) => [t._id, t]));
  const people = new Map(); // id -> { employee, salary, input, pay }
  for (const employee of employees) {
    const id = employee._id; if (employee.joinDate > end) continue;
    const salary = salaryFor(history.get(id) || [], month);
    const input = attendanceForPay({ employee, month, records: att.records.get(id) || [], reviews: att.reviews.get(id), overtime: overtime.get(id), punches: att.punches.get(id), settings, rules: att.rules, today });
    const pay = salary?.status === 'Active' ? computePay({ employee, month, input, salary, template: template.get(salary.templateId), adjustments: extra.get(id), settings }) : null;
    people.set(id, { employee, salary, input, pay });
  }
  return { settings, rules: att.rules, people };
});

/* ---- one month, as seen by one caller ---- */
const policyOf = ({ basis, paidLeave, absent, halfDay, incomplete, late, ot, round }) => ({ basis, paidLeave, absent, halfDay, incomplete, late, ot: { approval: ot.approval, weekday: ot.weekday, holiday: ot.holiday }, round });
/** What is stored when a record is approved. Includes the rules used and the overtime days inside it. */
export const freeze = (person, settings) => ({ ...person.pay, policy: policyOf(settings), overtimeDates: person.salary.otEligible ? person.input.overtime.filter((o) => o.status === 'Approved').map((o) => o.date) : [] });

export function frozenRecord(doc) {
  const { policy, overtimeDates, approvalId, ...pay } = doc.snapshot;
  return { ...pay, status: doc.payment ? 'Paid' : doc.payslip ? 'Processed' : 'Approved', frozen: true, snapshotAt: doc.snapshotAt, payslip: doc.payslip || null, payment: doc.payment || null };
}
const liveRecord = (pay, run) => ({ ...pay, status: !run ? 'Not Generated' : pay.flags.some((f) => f.level === 'block') ? 'Needs Review' : 'Calculated', frozen: false, snapshotAt: null, payslip: null, payment: null });

/**
 * { month, run, status, locked, settings, people, frozen, eligible, records }.
 * records: PayRecord[] by employee ID. An approved month holds exactly its frozen records.
 * req limits everything to the caller's department; without it the whole company is returned.
 * run: pass it inside exclusive(), where readRun() may not be used.
 */
export async function loadMonth(month, req, run) {
  const current = run === undefined ? await readRun(month) : run;
  const { settings, rules, people } = await liveMonth(month); const frozen = await frozenRecords(month, current); const locked = isLocked(current); const scope = req ? scopeOf(req) : null;
  const visible = [...people.values()].filter((p) => !scope || p.employee.department === scope);
  const eligible = visible.filter((p) => p.employee.status === 'Active');
  const records = visible.map((p) => {
    const doc = frozen.get(p.employee._id);
    if (doc) return frozenRecord(doc);
    return !locked && p.employee.status === 'Active' && p.pay ? liveRecord(p.pay, current) : null;
  }).filter(Boolean);
  return { month, run: current, status: current?.status || 'Not Generated', locked, settings, rules, people: new Map(visible.map((p) => [p.employee._id, p])), frozen, eligible, records };
}
/** Only the PayRecords of a month. An approved month is answered from its frozen records alone, so long histories stay quick. */
export async function loadRecords(month, req, employeeId) {
  const run = await readRun(month); const scope = scopeOf(req);
  if (!isLocked(run)) { const view = await loadMonth(month, req, run); return { status: view.status, records: view.records.filter((r) => !employeeId || r.employee.id === employeeId) }; }
  const frozen = await frozenRecords(month, run, employeeId); const inScope = scope && new Set(await Employee.find({ department: scope }).distinct('_id'));
  return { status: run.status, records: [...frozen.values()].filter((d) => !inScope || inScope.has(d.employeeId)).map(frozenRecord).sort((a, b) => a.employee.id.localeCompare(b.employee.id)) };
}
export const recordOf = (view, employeeId) => view.records.find((r) => r.employee.id === employeeId) || null;
/** The person in this month, or 404 when unknown or in another department. */
export function personOf(view, employeeId) {
  const p = view.people.get(employeeId);
  if (!p) throw notFound('This employee does not exist or is outside your access.');
  return p;
}

/* ---- shapes sent to the client ---- */
export const employeeRef = (e) => ({ id: e._id, name: e.name, department: e.department, designation: e.designation, category: e.category });
const AMOUNT = /[−-]?₹\s?[\d,]+(\.\d+)?/g;
/** Audit texts can hold a person's salary. Screens that show totals only get them without amounts. */
export const hideAmounts = (text) => text.replace(AMOUNT, '₹•••');
export const pendingDays = (input) => input.days.filter((d) => d.treatment === 'Incomplete — HR review').map((d) => ({ date: d.date, type: d.record.flags[0]?.type || 'Incomplete' }));

export function runResponse(req, view) {
  const { run, records, eligible, people } = view; const scoped = !!scopeOf(req);
  const hasFlag = (r, text) => r.flags.some((f) => f.message.includes(text));
  return {
    run: run && { month: run._id, status: run.status, generatedBy: run.generatedBy || null, generatedAt: run.generatedAt || null, calculatedAt: run.calculatedAt || null, approvedBy: run.approvedBy || null, approvedAt: run.approvedAt || null, processedAt: run.processedAt || null, paidAt: run.paidAt || null,
      log: run.log.map((l) => ({ ...l, description: scoped ? hideAmounts(l.description) : l.description })) },
    status: view.status, totals: payTotals(records), rows: records,
    missing: eligible.filter((p) => !p.pay).map((p) => employeeRef(p.employee)),
    leftOut: [...people.values()].filter((p) => p.employee.status !== 'Active' && !view.frozen.has(p.employee._id) && p.input.days.some((d) => ATTENDED.includes(d.record?.status))).map((p) => employeeRef(p.employee)),
    exceptions: records.filter((r) => !r.frozen && r.attendance.incompletePending).map((r) => ({ employeeId: r.employee.id, days: pendingDays(people.get(r.employee.id).input) })),
    pendingAdjustments: view.pendingAdjustments, duplicates: records.filter((r) => hasFlag(r, 'duplicate machine')).length, unusual: records.filter((r) => !r.frozen && hasFlag(r, 'unusual working')).length,
    eligible: eligible.length, absentPolicy: view.settings.absent,
  };
}
export async function answerRun(req, month) {
  const view = await loadMonth(month, req);
  const waiting = await PayrollAdjustment.find({ month, status: { $in: ['Draft', 'Pending Approval'] } }, 'employeeId').lean();
  return runResponse(req, { ...view, pendingAdjustments: waiting.filter((a) => view.people.has(a.employeeId)).length });
}

/* ---- salaries ---- */
export const currentSalary = (history) => salaryFor(history, monthOf(clock.now().date)) || [...history].sort(bySalaryDate)[0] || null;
export const salaryView = (s) => s && { id: String(s._id), employeeId: s.employeeId, effectiveFrom: s.effectiveFrom, type: s.type, templateId: s.templateId, gross: s.gross, daily: s.daily, hourly: s.hourly, otEligible: s.otEligible, otMultiplier: s.otMultiplier, paymentMethod: s.paymentMethod,
  bank: s.bank, accountLast4: s.accountLast4, ifscMasked: maskIfsc(s.ifsc), bankMasked: maskAccount(s), pf: s.pf, esi: s.esi, pt: s.pt, status: s.status, reason: s.reason, changedBy: s.changedBy, changedAt: s.changedAt };
/** Breakdown and rates of a salary, independent of any month. */
export function salaryFigures(s, template, settings) {
  const { shift } = settings.ot; const monthly = isMonthlyType(s.type);
  const daily = monthly ? s.gross / WORKING_DAYS : s.type === 'Daily Wage' ? s.daily : s.hourly * shift;
  return { lines: monthly ? componentAmounts(template?.components, s.gross) : [], dailyRate: r2(daily), hourlyRate: r2(daily / shift), overtimeRate: r2((daily / shift) * s.otMultiplier) };
}
export const nextOpenAfter = (month, rows) => rows.find((r) => r.month > month && !r.locked)?.month || addMonths(rows.at(-1).month, 1);
