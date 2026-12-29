/**
 * Payroll runs and their frozen records.
 *
 * MongoDB runs here without transactions, so a step that touches many documents is made safe like this:
 *   1. One atomic update of the PayrollRun document decides it. It also stores what is left to do in settingsSnapshot.unsettled.
 *   2. settle() does the rest. It can be repeated at any time without harm.
 * If the server stops in between, the next request that reads the month finishes the work first.
 * A PayrollRecord written by an approval carries that approval's ID, so records of a reversed approval never count.
 */
import { LOCKED_RUN_STATUSES, fmtMonth } from '@mrg/shared';
import { changed } from '../../core/bus.js';
import { conflict } from '../../core/errors.js';
import { clock } from '../../core/clock.js';
import { OvertimeDecision, PayrollAdjustment, PayrollRecord, PayrollRun } from '../../models/index.js';

let tail = Promise.resolve();
/** Runs payroll changes one after another, so a check ("is the month locked?") still holds when the change is written. Never nest it. */
export function exclusive(fn) {
  const result = tail.then(fn);
  tail = result.catch(() => {});
  return result;
}

export const isLocked = (run) => LOCKED_RUN_STATUSES.includes(run?.status);
/** Digits of the employee ID, so a four-digit ID keeps its own number. */
export const employeeNumber = (id) => id.replace('MRG-EMP-', '');
export const payslipNumber = (month, employeeId) => `PS-${month.replace('-', '')}-${employeeNumber(employeeId)}`;
const paymentReference = (method, reference, employeeId) => (method === 'Bank Transfer' ? `${reference}/${employeeNumber(employeeId)}` : method);

/** Marks a correction in its history. It stays findable when somebody edits the correction afterwards. */
export const correctionNote = (month) => `Created from post-approval correction for ${fmtMonth(month)}`;
/** Corrections raised because this approved month changed, except rejected ones. */
export const correctionsOf = (month) => ({ status: { $ne: 'Rejected' }, 'history.what': correctionNote(month) });

async function settle(run) {
  const todo = run?.settingsSnapshot?.unsettled;
  if (!todo) return run;
  const month = run._id; const { approvalId } = run.settingsSnapshot;
  if (todo.records) {
    const saved = new Set(await PayrollRecord.find({ month, 'snapshot.approvalId': approvalId }).distinct('employeeId'));
    const missing = todo.records.filter((r) => !saved.has(r.employeeId));
    if (missing.length) await PayrollRecord.bulkWrite(missing.map((r) => ({ replaceOne: { filter: { month, employeeId: r.employeeId }, replacement: { month, ...r, payslip: null, payment: null }, upsert: true } })));
    await markOvertime(month, todo.records);
  }
  if (todo.reversed) {
    await PayrollRecord.deleteMany({ month, 'snapshot.approvalId': todo.reversed });
    await OvertimeDecision.updateMany({ payrollMonth: month, status: 'Added to Payroll' }, { status: 'Approved', payrollMonth: null });
    // The next approval pays the current figures in full, so a correction on top would pay the difference twice.
    await PayrollAdjustment.updateMany(correctionsOf(month), { $set: { status: 'Rejected' }, $push: { history: { at: todo.at, by: todo.by, what: `Rejected · approval of ${fmtMonth(month)} was reversed` } } });
    changed('payroll');
  }
  if (todo.payslips) await issuePayslips(month, await PayrollRecord.find({ month, payslip: null }).distinct('employeeId'), run.processedAt);
  if (todo.payment) {
    const open = await PayrollRecord.find({ month, payment: null }).lean();
    if (open.length) await PayrollRecord.bulkWrite(open.map((r) => { const method = r.snapshot.paymentMethod; return { updateOne: { filter: { _id: r._id, payment: null }, update: { payment: { at: todo.payment.at, reference: paymentReference(method, todo.payment.reference, r.employeeId), method } } } }; }));
  }
  return PayrollRun.findByIdAndUpdate(month, { $unset: { 'settingsSnapshot.unsettled': 1 } }, { returnDocument: 'after' }).lean();
}

/** Marks the overtime inside frozen records as added to payroll. */
export async function markOvertime(month, records) {
  const ops = records.filter((r) => r.snapshot.overtimeDates?.length).map((r) => ({ updateMany: { filter: { employeeId: r.employeeId, date: { $in: r.snapshot.overtimeDates }, status: 'Approved' }, update: { status: 'Added to Payroll', payrollMonth: month } } }));
  if (ops.length) await OvertimeDecision.bulkWrite(ops);
}
/** Gives a payslip number to each person who has none yet. Returns how many. */
export async function issuePayslips(month, employeeIds, at = clock.now().at) {
  if (!employeeIds.length) return 0;
  const r = await PayrollRecord.bulkWrite(employeeIds.map((id) => ({ updateOne: { filter: { month, employeeId: id, payslip: null }, update: { payslip: { number: payslipNumber(month, id), at } } } })));
  return r.modifiedCount;
}

const load = (month) => PayrollRun.findById(month).lean();
/** The run of a month, or null. Call only inside exclusive(). */
export const settledRun = async (month) => settle(await load(month));
/** The run of a month, or null. For reading, outside exclusive(). */
export async function readRun(month) {
  const run = await load(month);
  return run?.settingsSnapshot?.unsettled ? exclusive(() => settledRun(month)) : run;
}
/** All runs, oldest first: status and dates only. */
export const readRuns = () => PayrollRun.find({}, { settingsSnapshot: 0, log: 0 }).sort('_id').lean();

/** Refuses a step that does not fit the current status. */
export function expectStatus(run, allowed, action) {
  if (!allowed.includes(run?.status || 'Not Generated')) throw conflict(`Payroll is “${run?.status || 'Not Generated'}”, so it cannot be ${action}.`, 'WRONG_STATUS');
}
/** The one atomic write that moves a run on. 409 when somebody else moved it first. */
export async function moveRun(month, from, set, entry) {
  const run = await PayrollRun.findOneAndUpdate({ _id: month, status: { $in: from } }, { $set: set, ...(entry ? { $push: { log: { $each: [entry], $position: 0 } } } : {}) }, { returnDocument: 'after', runValidators: true }).lean();
  if (!run) throw conflict('Someone else changed this payroll at the same time. Refresh and try again.', 'WRONG_STATUS');
  return settle(run);
}

/** Frozen records that count: those of the approval in force, and those approved one by one before it. Map(employeeId -> document) */
export async function frozenRecords(month, run, employeeId) {
  const docs = await PayrollRecord.find({ month, ...(employeeId && { employeeId }) }).lean(); const current = isLocked(run) ? run.settingsSnapshot?.approvalId : null;
  return new Map(docs.filter((d) => !d.snapshot.approvalId || d.snapshot.approvalId === current).map((d) => [d.employeeId, d]));
}
