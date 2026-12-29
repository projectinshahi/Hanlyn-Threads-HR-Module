/** Which payroll months exist, and which of them can no longer change. */
import { addMonths, fmtMonth, monthOf } from '@mrg/shared';
import { clock } from '../../core/clock.js';
import { badRequest, conflict } from '../../core/errors.js';
import { PayrollRecord, PayrollRun } from '../../models/index.js';
import { isLocked, readRuns } from './store.js';

/** Every month from the first payroll run (at least the previous month) up to the current one. */
export async function payrollMonths(runs) {
  const list = runs || (await readRuns()); const current = monthOf(clock.now().date); const previous = addMonths(current, -1);
  const byId = new Map(list.map((r) => [r._id, r])); const rows = [];
  for (let m = list.length && list[0]._id < previous ? list[0]._id : previous; m <= current; m = addMonths(m, 1)) rows.push({ month: m, status: byId.get(m)?.status || 'Not Generated', inProgress: m === current, locked: isLocked(byId.get(m)) });
  return { rows, current, previous };
}
export async function assertPayrollMonth(month) {
  const { rows, current } = await payrollMonths();
  if (month > current) throw badRequest(`${fmtMonth(month)} has not started yet.`, { month: 'This month has not started yet' });
  if (!rows.some((r) => r.month === month)) throw badRequest(`There is no payroll for ${fmtMonth(month)}.`, { month: `Choose a month from ${fmtMonth(rows[0].month)}` });
  return month;
}

/** The latest approved month, for one person also counting a record approved on its own. */
export async function lockedUpTo(employeeId, runs) {
  const months = (runs || (await readRuns())).filter(isLocked).map((r) => r._id);
  if (employeeId) {
    const own = await PayrollRecord.find({ employeeId, 'snapshot.approvalId': null }).distinct('month');
    months.push(...own);
  }
  return months.sort().at(-1) || null;
}
/** First month a salary may still start in. */
export const earliestMonth = (locked) => (locked ? addMonths(locked, 1) : addMonths(monthOf(clock.now().date), -1));

/** 409 when a month is approved, or this person's record in it. Call inside exclusive(). */
export async function assertOpen(month, employeeId, message = 'That payroll month is approved — choose an open month') {
  if (isLocked(await PayrollRun.findById(month, 'status').lean())) throw conflict(message, 'MONTH_LOCKED');
  if (employeeId && (await PayrollRecord.exists({ month, employeeId, 'snapshot.approvalId': null }))) throw conflict(`This person’s payroll for ${fmtMonth(month)} is already approved.`, 'MONTH_LOCKED');
}
