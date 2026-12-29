/** Months, dashboard, payroll runs, single records and payslips. */
import { Router } from 'express';
import { fmtMonth, inr, monthEnd, monthStart, r2 } from '@mrg/shared';
import { can, requires, requiresAny, scopeOf } from '../../core/auth.js';
import { audit } from '../../core/audit.js';
import { changed } from '../../core/bus.js';
import { clock } from '../../core/clock.js';
import { conflict, notFound } from '../../core/errors.js';
import { nextId } from '../../core/ids.js';
import { parse, z, zDate, zMonth } from '../../core/validate.js';
import { AuditLog, Department, Employee, PayrollAdjustment } from '../../models/index.js';
import { createReviews } from '../attendance/service.js';
import { alsoRequires, anyPayroll, companyWide, monthParam, superAdminOnly } from './access.js';
import { adjustmentView } from './adjustments.js';
import { payTotals } from './engine.js';
import { assertPayrollMonth, payrollMonths } from './months.js';
import { answerRun, hideAmounts, loadMonth, nextOpenAfter, pendingDays, personOf, recordOf } from './service.js';
import * as runs from './runs.js';
import { correctionNote, correctionsOf, exclusive, settledRun } from './store.js';

export const runRouter = Router();
const zId = z.string().trim().min(1).max(40);

runRouter.get('/months', anyPayroll, async (_req, res) => res.json(await payrollMonths()));

/* ---- dashboard: totals only, never one person's pay ---- */
runRouter.get('/dashboard', requires('payroll'), async (req, res) => {
  const { month: asked } = parse(z.object({ month: z.union([zMonth, z.literal('')]).optional() }), req.query);
  const { previous } = await payrollMonths(); const month = await assertPayrollMonth(asked || previous);
  const view = await loadMonth(month, req); const { records, status } = view; const totals = payTotals(records); const scope = scopeOf(req); const today = clock.now().date;
  const departments = await Department.find(scope ? { _id: scope } : {}).sort('order name').lean();
  const activeEmployees = await Employee.countDocuments({ status: 'Active', joinDate: { $lte: today }, ...(scope && { department: scope }) }); // today, whichever month is shown
  const by = (list) => records.filter((r) => list.includes(r.status)).length;
  const total = (pick) => r2(records.reduce((s, r) => s + pick(r), 0));
  res.json({
    month, status, activeEmployees, totals,
    flow: [{ label: 'Draft', count: ['Draft', 'Calculated', 'Not Generated'].includes(status) ? by(['Calculated', 'Needs Review', 'Not Generated']) : 0 }, { label: 'Under Review', count: status === 'Under Review' ? records.filter((r) => !r.frozen).length : 0 },
      { label: 'Approved', count: by(['Approved']) }, { label: 'Processed', count: by(['Processed']) }, { label: 'Paid', count: totals.paid }],
    departments: departments.map((d) => { const t = payTotals(records.filter((r) => r.employee.department === d._id)); return { code: d._id, name: d.name, earnings: t.earnings, net: t.net }; }).filter((d) => d.earnings),
    impact: { present: total((r) => r.attendance.present), absent: total((r) => r.attendance.absent), leave: total((r) => r.attendance.paidLeave + r.attendance.unpaidLeave), unpaid: total((r) => r.attendance.unpaidLeave), late: total((r) => r.attendance.late), overtimeHours: totals.overtimeHours,
      exceptions: records.filter((r) => r.flags.some((f) => f.level !== 'info')).length },
    activity: await recentActivity(req, view),
  });
});
/** Latest payroll audit entries. Amounts are removed from entries about one person, and from all of them for a department-limited user. */
async function recentActivity(req, view) {
  const scoped = !!scopeOf(req); const ids = (text) => text.match(/MRG-EMP-\d+/g) || []; const rows = [];
  for await (const a of AuditLog.find({ module: { $in: ['Payroll', 'Salary Setup'] } }).sort('-at -_id').limit(500).lean().cursor()) {
    if (scoped && ids(a.description).some((id) => !view.people.has(id))) continue;
    rows.push({ id: String(a._id), user: a.user, role: a.role, action: a.action, module: a.module, description: scoped || ids(a.description).length ? hideAmounts(a.description) : a.description, at: a.at, ip: can(req, 'audit') ? a.ip : '' });
    if (rows.length === 7) break;
  }
  return rows;
}

/* ---- the monthly run ---- */
const edit = requires('payRun', 'edit');
const answer = async (req, res, status = 200) => res.status(status).json(await answerRun(req, req.params.month));
runRouter.param('month', (req, _res, next) => { monthParam(req); next(); });

runRouter.get('/runs/:month', requires('payRun'), async (req, res) => { await assertPayrollMonth(req.params.month); await answer(req, res); });
runRouter.post('/runs/:month/generate', edit, companyWide, async (req, res) => { await runs.generate(req, req.params.month); await answer(req, res, 201); });
runRouter.post('/runs/:month/recalculate', edit, companyWide, async (req, res) => { await runs.recalculate(req, req.params.month); await answer(req, res); });
runRouter.post('/runs/:month/submit', edit, companyWide, async (req, res) => { await runs.submit(req, req.params.month); await answer(req, res); });
runRouter.post('/runs/:month/reopen', edit, companyWide, async (req, res) => { await runs.reopen(req, req.params.month); await answer(req, res); });
runRouter.post('/runs/:month/approve', requires('payApprove', 'edit'), companyWide, async (req, res) => { await runs.approve(req, req.params.month); await answer(req, res); });
runRouter.post('/runs/:month/reverse', superAdminOnly, async (req, res) => {
  const { reason } = parse(z.object({ reason: z.string('Explain the reason (at least 10 characters)').trim().min(10, 'Explain the reason (at least 10 characters)').max(500) }), req.body);
  await runs.reverse(req, req.params.month, reason); await answer(req, res);
});
runRouter.post('/runs/:month/process', requiresAny(['payRun', 'edit'], ['payslips', 'edit']), companyWide, async (req, res) => { await runs.process(req, req.params.month); await answer(req, res); });
runRouter.post('/runs/:month/pay', edit, companyWide, async (req, res) => {
  const body = parse(z.object({ date: zDate, reference: z.string('Enter the payment reference').trim().min(4, 'Enter the payment reference').max(60, 'Use at most 60 characters') }), req.body);
  await runs.pay(req, req.params.month, body); await answer(req, res);
});
runRouter.post('/runs/:month/exceptions', ...alsoRequires(['payRun', 'edit'], ['attendance', 'edit']), async (req, res) => {
  const { month } = req.params;
  const { employeeIds, remark } = parse(z.object({ employeeIds: z.array(zId).min(1, 'Select at least one employee').max(5000), remark: z.string('Add a remark').trim().min(5, 'Add a remark').max(500) }), req.body);
  await assertPayrollMonth(month);
  const reviewed = await exclusive(async () => {
    const view = await loadMonth(month, req, await settledRun(month));
    if (view.locked) throw conflict('That payroll month is locked', 'MONTH_LOCKED');
    const items = employeeIds.flatMap((id) => { const p = personOf(view, id); return view.frozen.has(id) ? [] : pendingDays(p.input).map((d) => ({ employeeId: id, date: d.date })); });
    return items.length ? createReviews({ items, remark, user: req.auth.user }) : 0;
  });
  changed('payroll');
  await audit(req, 'Review', 'Attendance', `${reviewed} incomplete punch exception(s) reviewed for ${fmtMonth(month)} payroll (${employeeIds.length} employees)`);
  res.json({ reviewed });
});

/* ---- one person's record ---- */
const DIFFERENCE = 1; // rupees; smaller changes after approval are rounding
/** What a frozen record would be with today's data, and how much of the difference already has a correction. */
async function changeSinceApproval(view, record) {
  const person = view.people.get(record.employee.id);
  if (!record.frozen || !person.pay || !person.input.days.some((d) => d.record)) return null;
  const difference = r2(person.pay.net - record.net);
  if (Math.abs(difference) < DIFFERENCE) return null;
  const earlier = await PayrollAdjustment.find({ employeeId: record.employee.id, ...correctionsOf(view.month) }, 'amount').lean();
  return { net: person.pay.net, difference, corrected: r2(earlier.reduce((s, a) => s + a.amount, 0)) };
}

runRouter.get('/records/:month/:employeeId', requiresAny(['payRun'], ['paySetup'], ['payslips']), async (req, res) => {
  const { month, employeeId } = req.params; await assertPayrollMonth(month);
  const view = await loadMonth(month, req); const person = personOf(view, employeeId); const record = recordOf(view, employeeId);
  if (!record) throw notFound('No payroll record for this employee');
  const seen = person.input.days.some((d) => d.record);
  const { basis, paidLeave, absent, halfDay, incomplete, late, ot, round } = view.frozen.get(employeeId)?.snapshot.policy || view.settings;
  res.json({ record, changed: await changeSinceApproval(view, record), days: seen ? person.input.days : null, policy: { basis, paidLeave, absent, halfDay, incomplete, late, ot: { approval: ot.approval, weekday: ot.weekday, holiday: ot.holiday }, round }, pendingDays: pendingDays(person.input) });
});
runRouter.post('/records/:month/:employeeId/approve', requires('payApprove', 'edit'), async (req, res) => {
  const { month, employeeId } = req.params; await assertPayrollMonth(month);
  await runs.approveRecord(req, month, employeeId);
  res.json(recordOf(await loadMonth(month, req), employeeId));
});
runRouter.post('/records/:month/:employeeId/correction', edit, async (req, res) => {
  const { month, employeeId } = req.params; await assertPayrollMonth(month);
  const adjustment = await exclusive(async () => {
    const view = await loadMonth(month, req, await settledRun(month)); personOf(view, employeeId); const record = recordOf(view, employeeId);
    if (!record?.frozen) throw conflict('Only an approved record can be corrected. This one still recalculates.', 'WRONG_STATUS');
    const change = await changeSinceApproval(view, record); const amount = change ? r2(change.difference - change.corrected) : 0;
    if (Math.abs(amount) < DIFFERENCE) throw conflict(change ? 'A correction for this difference already exists.' : 'Nothing has changed since approval.', 'NOTHING_TO_CORRECT');
    const next = nextOpenAfter(month, (await payrollMonths()).rows); const { at } = clock.now(); const { user } = req.auth;
    const saved = await PayrollAdjustment.create({ _id: await nextId('ADJ'), employeeId, month: next, type: 'Arrears / Correction', amount, description: `Correction for ${fmtMonth(month)} — attendance changed after approval`, remarks: `Approved net unchanged; difference carried to ${fmtMonth(next)}`,
      status: 'Pending Approval', createdBy: user.name, createdById: user._id, createdAt: at, history: [{ at, by: user.name, what: correctionNote(month) }] });
    changed('payroll');
    await audit(req, 'Correction', 'Payroll', `Correction adjustment raised for ${employeeId}: ${inr(amount)} into ${fmtMonth(next)} (for ${fmtMonth(month)})`);
    return adjustmentView(req, saved.toObject(), view.people.get(employeeId).employee, false);
  });
  res.status(201).json(adjustment);
});

/* ---- payslips ---- */
runRouter.get('/payslips', requires('payslips'), async (req, res) => {
  const { month: asked } = parse(z.object({ month: z.union([zMonth, z.literal('')]).optional() }), req.query);
  const { rows, previous } = await payrollMonths(); const month = await assertPayrollMonth(asked || rows.findLast((r) => r.locked)?.month || previous);
  const view = await loadMonth(month, req);
  res.json({ month, status: view.status, rows: view.records.filter((r) => r.frozen) });
});
async function payslipOf(req) {
  const { month, employeeId } = req.params; await assertPayrollMonth(month);
  const view = await loadMonth(month, req); personOf(view, employeeId); const record = recordOf(view, employeeId);
  if (!record?.payslip) throw conflict('Payslips are available only after payroll is approved and processed', 'NOT_PROCESSED');
  return { view, record };
}
runRouter.get('/payslips/:month/:employeeId', requires('payslips'), async (req, res) => {
  const { view, record } = await payslipOf(req); const s = view.run?.settingsSnapshot || view.settings; const { month } = record;
  res.json({ record, statutoryConfigured: ['pf', 'esi', 'pt'].some((k) => s[k]?.on), period: { from: monthStart(month), to: monthEnd(month) } });
});
/** The PDF is made in the browser; this writes the audit entry for it. */
runRouter.post('/payslips/:month/:employeeId/downloaded', requires('payslips'), async (req, res) => {
  const { record } = await payslipOf(req);
  await audit(req, 'Export', 'Payroll', `Payslip downloaded: ${record.employee.id} ${fmtMonth(record.month)}`);
  res.json({ ok: true });
});
runRouter.post('/payslips/:month', requires('payslips', 'edit'), async (req, res) => {
  const { month } = req.params; const { employeeId } = parse(z.object({ employeeId: zId.optional() }), req.body); await assertPayrollMonth(month);
  res.json({ generated: await runs.generatePayslips(req, month, employeeId) });
});
