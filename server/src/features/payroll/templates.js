/** Salary structures: reusable templates that split a gross salary into components. */
import { Router } from 'express';
import { COMPONENT_BASES, PAY_TYPES, addMonths, fmtMonth, isMonthlyType, monthOf } from '@mrg/shared';
import { departmentFilter, requires } from '../../core/auth.js';
import { audit } from '../../core/audit.js';
import { changed } from '../../core/bus.js';
import { clock } from '../../core/clock.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { nextId } from '../../core/ids.js';
import { parse, z, zFilter, zMonth } from '../../core/validate.js';
import { Employee, PayrollRecord, SalaryRecord, SalaryTemplate } from '../../models/index.js';
import { companyWide } from './access.js';
import { componentAmounts } from './engine.js';
import { lockedUpTo } from './months.js';
import { currentSalary } from './service.js';
import { exclusive } from './store.js';

export const templateRouter = Router();
const EXAMPLE_GROSS = 25000;
const MAX_MONTHS_AHEAD = 24;

/** Current salary of every active employee. Map(employeeId -> { employee, salary }) */
export async function currentSalaries(filter = {}) {
  const [employees, salaries] = await Promise.all([Employee.find({ status: 'Active', ...filter }).sort('_id').lean(), SalaryRecord.find().lean()]);
  const history = new Map();
  for (const s of salaries) { if (!history.has(s.employeeId)) history.set(s.employeeId, []); history.get(s.employeeId).push(s); }
  return new Map(employees.map((employee) => [employee._id, { employee, salary: currentSalary(history.get(employee._id) || []) }]));
}
/** Refuses a start month that is approved already or too far away to be meant. */
export function checkStartMonth(month, locked) {
  if (locked && month <= locked) throw conflict(`Payroll up to ${fmtMonth(locked)} is approved — choose a later month`, 'MONTH_LOCKED');
  if (month > addMonths(monthOf(clock.now().date), MAX_MONTHS_AHEAD)) throw badRequest('Choose a month within the next two years', { effectiveFrom: 'Choose a month within the next two years' });
}

const view = (t, employees) => ({ id: t._id, name: t.name, type: t.type, appliesTo: t.appliesTo, components: t.components.map(({ code, name, basis, value }) => ({ code, name, basis, value })), employees });
const usersOf = async (id) => [...(await currentSalaries()).values()].filter((x) => x.salary?.templateId === id).length;

const zComponents = z.array(z.object({ name: z.string().trim().max(60, 'Use shorter component names'), basis: z.enum(Object.keys(COMPONENT_BASES)), value: z.number('Enter a value').min(0, 'Values cannot be negative').max(500000, 'A component value is too large') })).max(20, 'Use at most 20 components');
/** Payroll needs to recognise basic pay and dearness allowance (PF is based on them), so the code comes from the name. */
const withCodes = (components) => components.map((c, i) => ({ ...c, code: /basic/i.test(c.name) ? 'BASIC' : /dearness|^da$/i.test(c.name) ? 'DA' : /house rent|hra/i.test(c.name) ? 'HRA' : `C${i + 1}` }));
export function componentsError(c) {
  if (!c.length) return 'Add at least one component';
  if (c.some((x) => !x.name)) return 'Every component needs a name';
  if (c.filter((x) => x.basis === 'balance').length !== 1) return 'Exactly one component must be the balancing amount';
  if (c.some((x) => x.basis === 'pct_basic') && !c.some((x) => x.code === 'BASIC')) return 'A “% of basic” component needs a Basic Salary component';
  if (c.filter((x) => x.basis === 'pct_gross').reduce((s, x) => s + x.value, 0) > 100) return 'Percentages of gross add up to more than 100%';
  return '';
}

templateRouter.get('/', requires('paySetup'), async (_req, res) => {
  const [templates, people] = await Promise.all([SalaryTemplate.find().sort('order _id').lean(), currentSalaries()]); const used = {};
  for (const { salary } of people.values()) if (salary) used[salary.templateId] = (used[salary.templateId] || 0) + 1;
  res.json({ rows: templates.map((t) => ({ ...view(t, used[t._id] || 0), example: isMonthlyType(t.type) ? componentAmounts(t.components, EXAMPLE_GROSS) : null })) });
});

templateRouter.post('/preview', requires('paySetup'), async (req, res) => {
  const { components, gross } = parse(z.object({ components: zComponents, gross: z.number('Enter a gross salary').min(0, 'Enter a gross salary').max(10000000, 'Enter a smaller gross salary') }), req.body);
  const list = withCodes(components); const error = componentsError(list); const lines = error ? [] : componentAmounts(list, gross);
  res.json({ lines, error: error || (lines.some((l) => l.amount < 0) ? 'Fixed and percentage components exceed this gross — the balancing amount would be negative.' : null) });
});

async function readTemplate(req, id) {
  const b = parse(z.object({ name: z.string('Enter a template name').trim().min(3, 'Enter a template name').max(60, 'Use at most 60 characters'), type: z.enum(PAY_TYPES), appliesTo: z.string().trim().max(120, 'Use at most 120 characters').nullish().transform((v) => v || ''), components: zComponents }), req.body);
  b.components = withCodes(b.components); const error = componentsError(b.components);
  if (error) throw badRequest(error, { components: error });
  if ((await SalaryTemplate.find({ _id: { $ne: id } }, 'name').lean()).some((t) => t.name.toLowerCase() === b.name.toLowerCase())) throw badRequest('A template with this name exists', { name: 'A template with this name exists' });
  return b;
}
const edit = requires('paySetup', 'edit');

templateRouter.post('/', edit, companyWide, async (req, res) => {
  const saved = await exclusive(async () => {
    const b = await readTemplate(req, null);
    return SalaryTemplate.create({ _id: await nextId('TPL'), ...b, order: (await SalaryTemplate.countDocuments()) + 1 });
  });
  changed('payroll'); await audit(req, 'Create', 'Payroll', `Salary structure template created: ${saved.name}`);
  res.status(201).json(view(saved, 0));
});
templateRouter.put('/:id', edit, companyWide, async (req, res) => {
  const { id } = req.params;
  const saved = await exclusive(async () => {
    const before = await SalaryTemplate.findById(id).lean(); if (!before) throw notFound('This template does not exist.');
    const b = await readTemplate(req, id);
    if (b.type !== before.type && (await SalaryRecord.exists({ templateId: id }))) throw conflict(`Employees already use this structure for “${before.type}”. Create a new template for another salary type.`, 'TEMPLATE_IN_USE');
    return SalaryTemplate.findByIdAndUpdate(id, b, { returnDocument: 'after', runValidators: true }).lean();
  });
  changed('payroll'); await audit(req, 'Update', 'Payroll', `Salary structure template updated: ${saved.name}`);
  res.json(view(saved, await usersOf(id)));
});

/** Employees keep their gross or rate; only the split changes. Adds a new salary row for each. */
templateRouter.post('/:id/assign', edit, async (req, res) => {
  const { department, category, effectiveFrom } = parse(z.object({ department: zFilter, category: zFilter, effectiveFrom: zMonth }), req.body);
  const result = await exclusive(async () => {
    const t = await SalaryTemplate.findById(req.params.id).lean(); if (!t) throw notFound('This template does not exist.');
    checkStartMonth(effectiveFrom, await lockedUpTo());
    const dept = departmentFilter(req, department); const people = await currentSalaries({ ...(dept && { department: dept }), ...(category && { category }) });
    const frozen = new Set(await PayrollRecord.find({ month: { $gte: effectiveFrom }, 'snapshot.approvalId': null }).distinct('employeeId'));
    const rows = [...people.values()].filter(({ employee, salary: s }) => s && s.templateId !== t._id && (s.type === t.type || (isMonthlyType(s.type) && isMonthlyType(t.type))) && !frozen.has(employee._id) && !(isMonthlyType(t.type) && componentAmounts(t.components, s.gross).some((l) => l.amount < 0)))
      .map(({ salary: { _id, __v, ...s } }) => ({ ...s, type: t.type, templateId: t._id, effectiveFrom, changedBy: req.auth.user.name, changedAt: clock.now().at, reason: `Template assigned: ${t.name}` }));
    if (rows.length) await SalaryRecord.insertMany(rows);
    return { assigned: rows.length, name: t.name };
  });
  changed('payroll'); await audit(req, 'Update', 'Payroll', `Salary template “${result.name}” assigned to ${result.assigned} employee(s) from ${fmtMonth(effectiveFrom)}`);
  res.json({ assigned: result.assigned });
});
