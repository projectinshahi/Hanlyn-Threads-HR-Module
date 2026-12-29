/** Individual salaries. Every change adds a row; old rows are never overwritten. */
import { Router } from 'express';
import { BANKS, PAYMENT_METHODS, PAY_TYPES, PAY_TYPE_SHORT, SALARY_STATUSES, fmtMonth, inr0, isMonthlyType, monthOf, r2 } from '@mrg/shared';
import { requires, scopeOf } from '../../core/auth.js';
import { audit } from '../../core/audit.js';
import { changed } from '../../core/bus.js';
import { clock } from '../../core/clock.js';
import { badRequest, notFound } from '../../core/errors.js';
import { parse, z, zMonth } from '../../core/validate.js';
import { Employee, SalaryRecord, SalaryTemplate } from '../../models/index.js';
import { bySalaryDate, componentAmounts } from './engine.js';
import { earliestMonth, lockedUpTo, payrollMonths } from './months.js';
import { currentSalary, employeeRef, loadRecords, loadSettings, salaryFigures, salaryView } from './service.js';
import { exclusive } from './store.js';
import { checkStartMonth, currentSalaries } from './templates.js';

export const salaryRouter = Router();
const TOO_LOW = 'This gross is too low for the selected structure — a component would be negative.';

async function load(req) {
  const employee = await Employee.findById(req.params.employeeId).lean();
  if (!employee || (scopeOf(req) && employee.department !== scopeOf(req))) throw notFound('This employee does not exist or is outside your access.');
  const history = (await SalaryRecord.find({ employeeId: employee._id }).lean()).sort(bySalaryDate);
  return { employee, history, current: currentSalary(history) };
}

salaryRouter.get('/', requires('paySetup'), async (req, res) => {
  const scope = scopeOf(req);
  const [people, templates, locked] = await Promise.all([currentSalaries(scope ? { department: scope } : {}), SalaryTemplate.find({}, 'name').lean(), lockedUpTo()]); const names = new Map(templates.map((t) => [t._id, t.name]));
  const rows = [...people.values()].map(({ employee, salary }) => ({ employee: employeeRef(employee), salary: salaryView(salary), templateName: salary ? names.get(salary.templateId) || salary.templateId : null }));
  res.json({ rows, missing: rows.filter((r) => !r.salary).length, earliestMonth: earliestMonth(locked) });
});

/** Suggested values of the salary form. */
function formDefaults(employee, current, settings, first) {
  const now = monthOf(clock.now().date);
  if (current) return { type: current.type, templateId: current.templateId, gross: current.gross, daily: current.daily, hourly: current.hourly, otEligible: current.otEligible, otMultiplier: current.otMultiplier, paymentMethod: current.paymentMethod, bank: current.bank, pf: current.pf, esi: current.esi, pt: current.pt, status: current.status,
    effectiveFrom: current.effectiveFrom < first ? first : now };
  const { category } = employee; const contract = category === 'Contract Employee';
  return { type: contract ? 'Daily Wage' : 'Monthly Fixed Salary', templateId: { Worker: 'TPL-WRK', Supervisor: 'TPL-SUP', Management: 'TPL-MGT', 'Contract Employee': 'TPL-DLY' }[category] || 'TPL-STF', gross: 20000, daily: 700, hourly: 95, otEligible: settings.ot.cats.includes(category), otMultiplier: settings.ot.weekday,
    paymentMethod: 'Bank Transfer', bank: BANKS[0], pf: true, esi: true, pt: true, status: 'Active', effectiveFrom: first };
}

salaryRouter.get('/:employeeId', requires('paySetup'), async (req, res) => {
  const { employee, history, current } = await load(req); const id = employee._id; const now = monthOf(clock.now().date);
  const [settings, locked, months, templates] = await Promise.all([loadSettings(), lockedUpTo(id), payrollMonths(), SalaryTemplate.find().lean()]);
  const names = new Map(templates.map((t) => [t._id, t.name])); const withName = (s) => s && { ...salaryView(s), templateName: names.get(s.templateId) || s.templateId };
  const records = (await Promise.all(months.rows.map(({ month }) => loadRecords(month, req, id)))).flatMap((m) => m.records);
  const figures = current ? salaryFigures(current, templates.find((t) => t._id === current.templateId), settings) : null; const first = earliestMonth(locked);
  res.json({
    employee: employeeRef(employee), current: withName(current), upcoming: withName([...history].reverse().find((s) => s.effectiveFrom > now && s !== current) || null), history: history.map(withName),
    breakdown: figures?.lines || [], dailyRate: figures?.dailyRate ?? null, hourlyRate: figures?.hourlyRate ?? null, overtimeRate: figures?.overtimeRate ?? null,
    latest: records.find((r) => r.month === months.previous) || null, defaults: formDefaults(employee, current, settings, first), earliestMonth: first, lockedUpTo: locked,
    payroll: records.reverse().map((r) => ({ month: r.month, status: r.status, totalEarnings: r.totalEarnings, totalDeductions: r.totalDeductions, net: r.net, payslip: r.payslip })),
  });
});

const zMoney = z.number('Enter an amount').min(0, 'Enter an amount').max(10000000, 'Enter a smaller amount').nullish().transform((v) => r2(v || 0));
const zRates = { type: z.enum(PAY_TYPES), templateId: z.string().max(40), gross: zMoney, daily: zMoney, hourly: zMoney, otMultiplier: z.number('Enter 1 to 3').min(1, 'Enter 1 to 3').max(3, 'Enter 1 to 3') };

salaryRouter.post('/:employeeId/preview', requires('paySetup'), async (req, res) => {
  const b = parse(z.object(zRates), req.body); await load(req);
  const figures = salaryFigures(b, await SalaryTemplate.findById(b.templateId).lean(), await loadSettings());
  res.json({ ...figures, error: figures.lines.some((l) => l.amount < 0) ? TOO_LOW : null });
});

const zSalary = z.object({
  ...zRates, effectiveFrom: z.string('Choose the effective month').pipe(zMonth), otEligible: z.boolean(), paymentMethod: z.enum(PAYMENT_METHODS), bank: z.union([z.enum(BANKS), z.literal('')]).nullish().transform((v) => v || ''),
  accountNumber: z.string().nullish().transform((v) => (v || '').replace(/\s/g, '')).refine((v) => !v || /^\d{9,18}$/.test(v), 'Account number must be 9–18 digits'),
  ifsc: z.string().trim().nullish().transform((v) => (v || '').toUpperCase()).refine((v) => !v || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), 'IFSC format: 4 letters, 0, 6 characters'),
  pf: z.boolean(), esi: z.boolean(), pt: z.boolean(), status: z.enum(SALARY_STATUSES), reason: z.string().trim().max(200, 'Use at most 200 characters').nullish().transform((v) => v || ''),
});
/** Account digits and IFSC belong to one bank: they are not carried over to another. */
const otherBank = (b, current) => !!current?.bank && b.bank !== current.bank;
/** Checks that need the template or the previous salary. Returns { field: message }. */
function salaryErrors(b, template, current) {
  const monthly = isMonthlyType(b.type); const e = {};
  if (!template) e.templateId = 'Choose a salary structure'; else if (template.type !== b.type) e.templateId = `This structure is for “${template.type}”`;
  if (monthly && !(b.gross >= 5000 && b.gross <= 500000)) e.gross = 'Enter a monthly gross between ₹5,000 and ₹5,00,000';
  else if (monthly && template && componentAmounts(template.components, b.gross).some((l) => l.amount < 0)) e.gross = 'Too low for this structure — a component would be negative';
  if (b.type === 'Daily Wage' && !(b.daily >= 200 && b.daily <= 5000)) e.daily = 'Enter a daily wage between ₹200 and ₹5,000';
  if (b.type === 'Hourly Wage' && !(b.hourly >= 30 && b.hourly <= 1000)) e.hourly = 'Enter an hourly rate between ₹30 and ₹1,000';
  if (b.paymentMethod === 'Bank Transfer' && !b.accountNumber && !current?.accountLast4) e.accountNumber = 'Account number is required for bank transfer';
  else if (b.paymentMethod === 'Bank Transfer' && !b.accountNumber && otherBank(b, current)) e.accountNumber = 'Enter the account number at the new bank';
  if (current && b.reason.length < 3) e.reason = 'Give a reason for the change';
  return e;
}

salaryRouter.post('/:employeeId', requires('paySetup', 'edit'), async (req, res) => {
  const b = parse(zSalary, req.body); const { user } = req.auth;
  const { saved, current } = await exclusive(async () => {
    const { employee, current: before } = await load(req);
    const errors = salaryErrors(b, await SalaryTemplate.findById(b.templateId).lean(), before);
    if (Object.keys(errors).length) throw badRequest(Object.values(errors)[0], errors);
    checkStartMonth(b.effectiveFrom, await lockedUpTo(employee._id));
    const { accountNumber, ifsc, reason, ...values } = b; // the full account number goes no further than this
    const kept = otherBank(b, before) ? null : before;
    const row = await SalaryRecord.create({ ...values, employeeId: employee._id, gross: isMonthlyType(b.type) ? b.gross : 0, daily: b.type === 'Daily Wage' ? b.daily : 0, hourly: b.type === 'Hourly Wage' ? b.hourly : 0,
      accountLast4: accountNumber ? accountNumber.slice(-4) : kept?.accountLast4 || '', ifsc: ifsc || kept?.ifsc || '', reason: reason || 'Salary on joining', changedBy: user.name, changedAt: clock.now().at });
    return { saved: row.toObject(), current: before };
  });
  changed('payroll');
  const rate = (s) => inr0(s.gross || s.daily || s.hourly);
  await audit(req, current ? 'Update' : 'Create', 'Salary Setup', `Salary ${current ? 'changed' : 'configured'} for ${saved.employeeId}: ${current ? `${rate(current)} → ` : ''}${rate(saved)} (${PAY_TYPE_SHORT[saved.type]}) effective ${fmtMonth(saved.effectiveFrom)}${b.accountNumber ? ' · bank account updated (masked)' : ''}`);
  res.status(201).json(salaryView(saved));
});
