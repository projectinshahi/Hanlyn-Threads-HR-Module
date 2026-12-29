/** Decisions about potential overtime. The hours always come from the attendance records. */
import { Router } from 'express';
import { fmtMonth, monthOf, r2 } from '@mrg/shared';
import { requires } from '../../core/auth.js';
import { audit } from '../../core/audit.js';
import { changed } from '../../core/bus.js';
import { clock } from '../../core/clock.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { parse, z, zDate, zMonth } from '../../core/validate.js';
import { OvertimeDecision } from '../../models/index.js';
import { overtimeMultiplier } from './engine.js';
import { assertPayrollMonth, payrollMonths } from './months.js';
import { employeeRef, loadMonth, personOf, recordOf } from './service.js';
import { exclusive, settledRun } from './store.js';

export const overtimeRouter = Router();

/** OvertimeRow[] of people who are eligible for overtime. */
function overtimeRows(view) {
  return view.eligible.filter((p) => p.salary?.otEligible).flatMap((p) => {
    const hourlyRate = recordOf(view, p.employee._id)?.hourlyRate || 0;
    return p.input.overtime.map((o) => { const multiplier = overtimeMultiplier(o, p.salary, view.settings); return { employee: employeeRef(p.employee), date: o.date, holiday: o.holiday, exit: o.exit, potentialHours: o.potentialHours, approvedHours: o.approvedHours, multiplier, hourlyRate, amount: r2(o.approvedHours * hourlyRate * multiplier), status: o.status, remarks: o.remarks }; });
  });
}
const rowOf = (view, employeeId, date) => overtimeRows(view).find((o) => o.employee.id === employeeId && o.date === date);

overtimeRouter.get('/', requires('payRun'), async (req, res) => {
  const { month: asked } = parse(z.object({ month: z.union([zMonth, z.literal('')]).optional() }), req.query);
  const month = await assertPayrollMonth(asked || (await payrollMonths()).previous); const view = await loadMonth(month, req);
  res.json({ month, locked: view.locked, rows: overtimeRows(view), policy: { min: view.settings.ot.min, block: view.settings.ot.block } });
});

/** Loads the month for a change and refuses approved ones. */
async function openMonth(req, month) {
  const view = await loadMonth(month, req, await settledRun(month));
  if (view.locked) throw conflict(`Payroll for ${fmtMonth(month)} is approved — overtime for this month is locked.`, 'MONTH_LOCKED');
  return view;
}

overtimeRouter.put('/:employeeId/:date', requires('payRun', 'edit'), async (req, res) => {
  const { employeeId } = req.params; const { date } = parse(z.object({ date: zDate }), { date: req.params.date });
  const { status, hours, remarks } = parse(z.object({ status: z.enum(['Approved', 'Rejected']), hours: z.number('Enter the approved hours').nullish(), remarks: z.string().trim().max(300, 'Use at most 300 characters').nullish().transform((v) => v || '') }), req.body);
  const month = await assertPayrollMonth(monthOf(date));
  const row = await exclusive(async () => {
    const view = await openMonth(req, month); personOf(view, employeeId);
    const o = rowOf(view, employeeId, date);
    if (!o) throw notFound('There is no potential overtime for this employee on that day.');
    if (view.frozen.has(employeeId)) throw conflict(`This person’s payroll for ${fmtMonth(month)} is already approved.`, 'MONTH_LOCKED');
    const most = r2(o.potentialHours); const asked = r2(hours || 0); // 100 minutes are 1.666… hours; people see and enter 1.67
    const range = `Enter ${Math.min(0.5, most)} to ${most} hours`;
    if (status === 'Approved' && !(asked > 0 && asked <= most)) throw badRequest(range, { hours: range });
    const approved = asked === most ? o.potentialHours : asked;
    if (status === 'Rejected' && remarks.length < 3) throw badRequest('Give a reason for rejecting', { remarks: 'Give a reason for rejecting' });
    const { user } = req.auth;
    await OvertimeDecision.findOneAndUpdate({ employeeId, date }, { status, hours: status === 'Approved' ? approved : 0, remarks, payrollMonth: null, decidedBy: user.name, decidedAt: clock.now().at }, { upsert: true, runValidators: true });
    changed('payroll');
    await audit(req, status === 'Approved' ? 'Approve' : 'Reject', 'Payroll', `Overtime ${status.toLowerCase()}: ${employeeId} on ${date}${status === 'Approved' ? ` · ${asked} h` : ''}`);
    return rowOf(await loadMonth(month, req, view.run), employeeId, date);
  });
  res.json(row);
});

overtimeRouter.post('/approve', requires('payRun', 'edit'), async (req, res) => {
  const { month, items } = parse(z.object({ month: zMonth, items: z.array(z.object({ employeeId: z.string().max(40), date: zDate })).min(1, 'Select at least one entry').max(5000) }), req.body);
  await assertPayrollMonth(month);
  const result = await exclusive(async () => {
    const view = await openMonth(req, month); const waiting = new Map(overtimeRows(view).filter((o) => o.status === 'Pending Review' && !view.frozen.has(o.employee.id)).map((o) => [`${o.employee.id}|${o.date}`, o]));
    items.forEach((i) => personOf(view, i.employeeId)); // 404 for anyone outside the caller's department
    const chosen = [...new Set(items.map((i) => `${i.employeeId}|${i.date}`))].map((k) => waiting.get(k)).filter(Boolean); // decided entries stay as they are
    if (!chosen.length) return { approved: 0, hours: 0 };
    const decision = { status: 'Approved', remarks: 'Bulk approved', payrollMonth: null, decidedBy: req.auth.user.name, decidedAt: clock.now().at };
    const r = await OvertimeDecision.bulkWrite(chosen.map((o) => ({ updateOne: { filter: { employeeId: o.employee.id, date: o.date }, update: { $setOnInsert: { ...decision, hours: o.potentialHours } }, upsert: true } })));
    changed('payroll');
    await audit(req, 'Approve', 'Payroll', `${r.upsertedCount} overtime entries approved in bulk for ${fmtMonth(month)}`);
    return { approved: r.upsertedCount, hours: r2(chosen.reduce((s, o) => s + o.potentialHours, 0)) };
  });
  res.json(result);
});
