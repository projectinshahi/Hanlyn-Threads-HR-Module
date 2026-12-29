/** The steps of a payroll run: generate, recalculate, submit, reopen, approve, reverse, process, pay. */
import { randomUUID } from 'node:crypto';
import { fmtMonth, fromFactory, inr, inr0, monthStart } from '@mrg/shared';
import { audit, notify } from '../../core/audit.js';
import { changed } from '../../core/bus.js';
import { clock } from '../../core/clock.js';
import { badRequest, conflict } from '../../core/errors.js';
import { PayrollAdjustment, PayrollRecord, PayrollRun } from '../../models/index.js';
import { monthFinished, payTotals } from './engine.js';
import { freeze, loadMonth, personOf, recordOf } from './service.js';
import { assertPayrollMonth } from './months.js';
import { correctionsOf, exclusive, expectStatus, frozenRecords, isLocked, issuePayslips, markOvertime, moveRun, settledRun } from './store.js';

const PAY_MINUTE = 11 * 60; // payments are recorded at 11:00 AM of the chosen day
const logEntry = (req, description) => ({ at: clock.now().at, by: req.auth.user.name, description });
const runLink = (month) => `/payroll/run?month=${month}`;
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Runs one step alone, then writes the audit entry and clears the caches. step(run) returns { action, description, done? }. */
const step = (req, month, fn) => exclusive(async () => {
  const result = await fn(await settledRun(month));
  if (!result) return; // nothing had to change
  const { action, description, done } = result;
  changed('payroll');
  await audit(req, action, 'Payroll', description);
  if (done) await done();
});

export async function generate(req, month) {
  await assertPayrollMonth(month);
  return step(req, month, async (run) => {
    if (run) throw conflict(`Payroll for ${fmtMonth(month)} has already been generated.`, 'ALREADY_GENERATED');
    const { records } = await loadMonth(month, null, run); const { at } = clock.now();
    const description = `Payroll generated for ${fmtMonth(month)}: ${records.length} employees, net ${inr0(payTotals(records).net)}`;
    try { await PayrollRun.create({ _id: month, status: 'Calculated', generatedBy: req.auth.user.name, generatedAt: at, calculatedAt: at, log: [logEntry(req, description)] }); }
    catch (e) { if (e.code === 11000) throw conflict(`Payroll for ${fmtMonth(month)} has already been generated.`, 'ALREADY_GENERATED'); throw e; }
    return { action: 'Generate', description };
  });
}

export const recalculate = (req, month) => step(req, month, async (run) => {
  expectStatus(run, ['Draft', 'Calculated'], 'recalculated');
  changed('payroll'); // work the figures out again even if nothing seems to have changed
  const { records } = await loadMonth(month, null, run);
  const description = `Payroll recalculated for ${fmtMonth(month)} with current attendance and rules — net ${inr0(payTotals(records).net)}`;
  await moveRun(month, ['Draft', 'Calculated'], { status: 'Calculated', calculatedAt: clock.now().at }, logEntry(req, description));
  return { action: 'Recalculate', description };
});

export const submit = (req, month) => step(req, month, async (run) => {
  expectStatus(run, ['Calculated'], 'submitted for review');
  const description = `Payroll for ${fmtMonth(month)} submitted for review`;
  await moveRun(month, ['Calculated'], { status: 'Under Review', submittedBy: req.auth.user.name, submittedAt: clock.now().at }, logEntry(req, description));
  return { action: 'Submit', description };
});

export const reopen = (req, month) => step(req, month, async (run) => {
  expectStatus(run, ['Under Review'], 'reopened');
  const description = `Payroll for ${fmtMonth(month)} reopened as draft`;
  await moveRun(month, ['Under Review'], { status: 'Draft' }, logEntry(req, description));
  return { action: 'Reopen', description };
});

const assertMonthFinished = (month) => { if (!monthFinished(month, clock.now().date)) throw conflict(`${fmtMonth(month)} is not complete yet — approve after month end`, 'MONTH_NOT_COMPLETE'); };

export const approve = (req, month) => step(req, month, async (run) => {
  expectStatus(run, ['Under Review'], 'approved');
  const view = await loadMonth(month, null, run); const { records, people, settings, frozen } = view;
  const open = records.filter((r) => r.status === 'Needs Review');
  if (open.length) throw conflict(`${count(open.length, 'record has', 'records have')} unresolved attendance exceptions: ${open.slice(0, 6).map((r) => r.employee.name).join(', ')}${open.length > 6 ? ` and ${open.length - 6} more` : ''}`, 'NEEDS_REVIEW');
  assertMonthFinished(month);
  if (!records.length) throw conflict('There are no payroll records to approve.', 'NO_RECORDS');

  const totals = payTotals(records); const { at } = clock.now(); const net = inr0(totals.net);
  const snapshots = records.map((r) => { const doc = frozen.get(r.employee.id); return doc ? { employeeId: r.employee.id, snapshot: doc.snapshot, snapshotAt: doc.snapshotAt } : { employeeId: r.employee.id, snapshot: freeze(people.get(r.employee.id), settings), snapshotAt: at }; });
  const approvalId = randomUUID();
  const description = `Payroll approved for ${fmtMonth(month)}: ${totals.employees} employees, net ${net}`;
  await moveRun(month, ['Under Review'], { status: 'Approved', approvedBy: req.auth.user.name, approvedAt: at, settingsSnapshot: { ...settings, approvalId, unsettled: { records: snapshots.map((s) => ({ ...s, snapshot: { ...s.snapshot, approvalId } })) } } }, logEntry(req, description));
  return { action: 'Approve', description, done: () => notify({ category: 'Payroll', title: `Payroll approved — ${fmtMonth(month)}`, body: `${totals.employees} employees · net ${net}. Ready for processing.`, link: runLink(month), module: 'payRun' }) };
});

/** How many corrections a reversal cancels. Refuses it when one of them is already part of another approved month. */
async function cancellableCorrections(month) {
  const list = await PayrollAdjustment.find(correctionsOf(month)).lean();
  for (const a of list.filter((x) => x.status === 'Approved')) {
    if (isLocked(await PayrollRun.findById(a.month, 'status').lean()) || (await PayrollRecord.exists({ month: a.month, employeeId: a.employeeId, 'snapshot.approvalId': null }))) throw conflict(`A correction for ${fmtMonth(month)} (${a._id}, ${a.employeeId}) is already part of the approved payroll of ${fmtMonth(a.month)}, so this approval can no longer be reversed. Use a correction adjustment instead.`, 'CORRECTION_LOCKED');
  }
  return list.length;
}

export const reverse = (req, month, reason) => step(req, month, async (run) => {
  if (run?.status === 'Paid' || (isLocked(run) && (await PayrollRecord.exists({ month, payment: { $ne: null } })))) throw conflict('Payments already recorded — use a correction adjustment instead', 'ALREADY_PAID');
  expectStatus(run, ['Approved'], 'reversed');
  const corrections = await cancellableCorrections(month);
  const { records } = await loadMonth(month, null, run); const { at } = clock.now();
  const description = `Payroll approval reversed for ${fmtMonth(month)} — reason: ${reason}${corrections ? ` · ${count(corrections, 'correction')} for this month cancelled` : ''}`;
  await moveRun(month, ['Approved'], { status: 'Under Review', approvedBy: null, approvedAt: null, settingsSnapshot: { unsettled: { reversed: run.settingsSnapshot?.approvalId, at, by: req.auth.user.name } }, reversals: [...run.reversals, { at, by: req.auth.user.name, reason, net: payTotals(records).net }] }, logEntry(req, description));
  return { action: 'Reverse', description };
});

export const process = (req, month) => step(req, month, async (run) => {
  expectStatus(run, ['Approved'], 'processed');
  const description = `Payroll processed for ${fmtMonth(month)} — payslips generated`;
  await moveRun(month, ['Approved'], { status: 'Processed', processedAt: clock.now().at, 'settingsSnapshot.unsettled': { payslips: true } }, logEntry(req, description));
  return { action: 'Process', description };
});

export const pay = (req, month, { date, reference }) => step(req, month, async (run) => {
  expectStatus(run, ['Processed'], 'marked as paid');
  if (date > clock.now().date) throw badRequest('The payment date cannot be in the future', { date: 'Choose a date up to today' });
  if (date < monthStart(month)) throw badRequest('The payment date is before the payroll month', { date: 'This is before the payroll month' });
  const at = fromFactory(date, PAY_MINUTE); const n = await PayrollRecord.countDocuments({ month, payment: null });
  const description = `Salary payment marked paid for ${fmtMonth(month)}: ${n} employees (ref ${reference})`;
  await moveRun(month, ['Processed'], { status: 'Paid', paidAt: at, 'settingsSnapshot.unsettled': { payment: { at, reference } } }, logEntry(req, description));
  return { action: 'Pay', description, done: () => notify({ category: 'Payroll', title: `Salaries paid — ${fmtMonth(month)}`, body: `${n} employees marked paid.`, link: runLink(month), module: 'payRun' }) };
});

/** Approves and freezes one person before the run itself is approved. */
export const approveRecord = (req, month, employeeId) => step(req, month, async (run) => {
  const view = await loadMonth(month, req, run); const person = personOf(view, employeeId); const record = recordOf(view, employeeId);
  expectStatus(run, ['Calculated', 'Under Review'], 'approved');
  if (!record) throw conflict('This employee has no active salary for that month.', 'NO_SALARY');
  if (record.frozen) throw conflict('This record is already approved.', 'ALREADY_APPROVED');
  if (record.status === 'Needs Review') throw conflict(`Resolve this record’s exceptions first: ${person.employee.name}`, 'NEEDS_REVIEW');
  assertMonthFinished(month);
  const snapshot = freeze(person, view.settings);
  await PayrollRecord.create({ month, employeeId, snapshot, snapshotAt: clock.now().at });
  await markOvertime(month, [{ employeeId, snapshot }]);
  const description = `Payroll record approved: ${employeeId} ${fmtMonth(month)} net ${inr(record.net)}`;
  await PayrollRun.updateOne({ _id: month }, { $push: { log: { $each: [logEntry(req, description)], $position: 0 } } });
  return { action: 'Approve', description };
});

/** Issues missing payslips of an approved month, for one person or everyone in scope. The last one completes the step "Processed". */
export async function generatePayslips(req, month, employeeId) {
  let generated = 0;
  await step(req, month, async (run) => {
    const view = await loadMonth(month, req, run); if (employeeId) personOf(view, employeeId);
    if (!isLocked(run)) throw conflict('Only approved payroll can generate an official payslip', 'WRONG_STATUS');
    if (employeeId && !recordOf(view, employeeId)) throw conflict('This employee is not part of the approved payroll.', 'NO_RECORD');
    generated = await issuePayslips(month, view.records.filter((r) => !r.payslip && (!employeeId || r.employee.id === employeeId)).map((r) => r.employee.id));
    const description = employeeId ? `Payslip generated: ${employeeId} ${fmtMonth(month)}` : `${generated} payslips generated for ${fmtMonth(month)}`;
    const complete = run.status === 'Approved' && [...(await frozenRecords(month, run)).values()].every((d) => d.payslip);
    if (!generated && !complete) return null;
    await moveRun(month, [run.status], complete ? { status: 'Processed', processedAt: clock.now().at } : {}, logEntry(req, description));
    return { action: 'Payslip', description };
  });
  return generated;
}
