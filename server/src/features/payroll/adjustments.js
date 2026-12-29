/** Deductions and adjustments. Only approved ones reach the payroll of their month. */
import { Router } from 'express';
import { ADJUSTMENT_TYPES, fmtMonth, inr, r2 } from '@mrg/shared';
import { assertInScope, requires, scopeOf } from '../../core/auth.js';
import { audit } from '../../core/audit.js';
import { changed } from '../../core/bus.js';
import { clock } from '../../core/clock.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { nextId } from '../../core/ids.js';
import { parse, z, zMonth } from '../../core/validate.js';
import { Employee, PayrollAdjustment, PayrollRecord, SalaryRecord } from '../../models/index.js';
import { mayApprove, samePerson } from './access.js';
import { salaryFor } from './engine.js';
import { assertOpen, assertPayrollMonth } from './months.js';
import { employeeRef } from './service.js';
import { exclusive, isLocked, readRuns } from './store.js';

export const adjustmentRouter = Router();
const OPEN = ['Draft', 'Pending Approval'];
const MAX_AMOUNT = 500000;
const DOUBLE_RISK = ['Unpaid Leave', 'Attendance Adjustment']; // attendance already deducts these by itself

export const adjustmentView = (req, a, employee, locked) => ({ id: a._id, employee: employeeRef(employee), month: a.month, type: a.type, kind: ADJUSTMENT_TYPES[a.type], amount: a.amount, description: a.description, remarks: a.remarks, status: a.status,
  createdBy: a.createdBy, createdAt: a.createdAt, locked, canApprove: mayApprove(req, a), history: a.history.map(({ at, by, what }) => ({ at, by, what })) });

adjustmentRouter.get('/', requires('payRun'), async (req, res) => {
  const scope = scopeOf(req); const people = new Map((await Employee.find(scope ? { department: scope } : {}).lean()).map((e) => [e._id, e]));
  const [list, runs, own] = await Promise.all([PayrollAdjustment.find({ employeeId: { $in: [...people.keys()] } }).sort('-createdAt -_id').lean(), readRuns(), PayrollRecord.find({ 'snapshot.approvalId': null }, 'month employeeId').lean()]);
  const locked = new Set([...runs.filter(isLocked).map((r) => r._id), ...own.map((r) => `${r.month}|${r.employeeId}`)]);
  res.json({ rows: list.map((a) => adjustmentView(req, a, people.get(a.employeeId), locked.has(a.month) || locked.has(`${a.month}|${a.employeeId}`))) });
});

const zAdjustment = z.object({
  employeeId: z.string('Select an employee').trim().min(1, 'Select an employee').max(40),
  month: zMonth, type: z.enum(Object.keys(ADJUSTMENT_TYPES), 'Choose an adjustment type'),
  amount: z.number('Enter a positive amount'),
  description: z.string('Add a short description').trim().min(3, 'Add a short description').max(200, 'Use at most 200 characters'),
  remarks: z.string().trim().max(500, 'Use at most 500 characters').nullish().transform((v) => v || ''),
  status: z.enum(OPEN), confirmed: z.boolean().optional(),
});
async function readBody(req) {
  const b = parse(zAdjustment, req.body); b.amount = r2(b.amount);
  if (!b.amount || (b.type !== 'Arrears / Correction' && b.amount < 0)) throw badRequest('Enter a positive amount', { amount: 'Enter a positive amount' });
  if (Math.abs(b.amount) > MAX_AMOUNT) throw badRequest('Amount looks too large', { amount: 'Amount looks too large' });
  const employee = assertInScope(req, await Employee.findById(b.employeeId).lean());
  await assertPayrollMonth(b.month);
  if (!salaryFor(await SalaryRecord.find({ employeeId: b.employeeId }).lean(), b.month)) throw badRequest('This employee has no salary for that month', { employeeId: 'This employee has no salary for that month' });
  if (DOUBLE_RISK.includes(b.type) && !b.confirmed) throw badRequest('Confirm this is not already deducted by attendance', { confirmed: 'Confirm this is not already deducted by attendance' });
  const { confirmed, employeeId, ...values } = b;
  return { employee, values };
}
const auditText = (word, a) => `Adjustment ${word}: ${a.type} ${inr(a.amount)} for ${a.employeeId} (${fmtMonth(a.month)}) — ${a.status}`;

adjustmentRouter.post('/', requires('payRun', 'edit'), async (req, res) => {
  const { employee, values } = await readBody(req); const { user } = req.auth;
  const saved = await exclusive(async () => {
    await assertOpen(values.month, employee._id);
    const { at } = clock.now();
    const a = await PayrollAdjustment.create({ _id: await nextId('ADJ'), employeeId: employee._id, ...values, createdBy: user.name, createdById: user._id, createdAt: at, history: [{ at, by: user.name, what: `Created · ${values.status}` }] });
    changed('payroll');
    return a.toObject();
  });
  await audit(req, 'Create', 'Payroll', auditText('added', saved));
  res.status(201).json(adjustmentView(req, saved, employee, false));
});

/** The adjustment and its employee, or 404 when it belongs to another department. */
async function find(req, id) {
  const a = await PayrollAdjustment.findById(id).lean(); const employee = a && (await Employee.findById(a.employeeId).lean());
  if (!a || !employee || (scopeOf(req) && employee.department !== scopeOf(req))) throw notFound('This adjustment does not exist or is outside your access.');
  return { a, employee };
}
/** Changes an adjustment that is still open. The condition repeats the check, so two decisions cannot both win. */
async function change(req, id, check, update) {
  return exclusive(async () => {
    const { a, employee } = await find(req, id);
    if (!OPEN.includes(a.status)) throw conflict(`This adjustment is already ${a.status.toLowerCase()}.`, 'WRONG_STATUS');
    await assertOpen(a.month, a.employeeId, 'That payroll month is locked');
    await check(a);
    const saved = await PayrollAdjustment.findOneAndUpdate({ _id: id, status: a.status }, update, { returnDocument: 'after', runValidators: true }).lean();
    if (!saved) throw conflict('Someone else changed this at the same time. Refresh and try again.');
    changed('payroll');
    return adjustmentView(req, saved, employee, false);
  });
}

adjustmentRouter.put('/:id', requires('payRun', 'edit'), async (req, res) => {
  const { a: before } = await find(req, req.params.id); const { values } = await readBody({ auth: req.auth, body: { ...req.body, employeeId: before.employeeId } });
  const what = { at: clock.now().at, by: req.auth.user.name, what: `Edited · ${values.status}` };
  const saved = await change(req, req.params.id, (a) => assertOpen(values.month, a.employeeId), { $set: { ...values, updatedById: req.auth.user._id }, $push: { history: what } });
  await audit(req, 'Update', 'Payroll', auditText('updated', { ...saved, employeeId: saved.employee.id }));
  res.json(saved);
});

adjustmentRouter.post('/:id/decide', requires('payRun', 'edit'), async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['Approved', 'Rejected']) }), req.body);
  const saved = await change(req, req.params.id, (a) => {
    if (status === 'Approved' && samePerson(req, a)) throw conflict('You created or last edited this adjustment, so someone else must approve it.', 'SAME_PERSON');
  }, { $set: { status }, $push: { history: { at: clock.now().at, by: req.auth.user.name, what: status } } });
  await audit(req, status === 'Approved' ? 'Approve' : 'Reject', 'Payroll', `Adjustment ${saved.id} ${status.toLowerCase()}: ${saved.type} ${inr(saved.amount)} for ${saved.employee.id}`);
  res.json(saved);
});
