/** The salary engine and the seed against the prototype's own figures: every employee, every month, to the paisa. */
import { describe, expect, it } from 'vitest';
import { fromFactory, addDays } from '@mrg/shared';
import { AttendanceReview, AuditLog, OvertimeDecision, PayrollAdjustment, PayrollRun, SalaryRecord, SalaryTemplate } from '../src/models/index.js';
import { payTotals } from '../src/features/payroll/engine.js';
import { loadMonth } from '../src/features/payroll/service.js';
import { as, golden, useDatabase } from './helpers.js';

useDatabase();
const g = golden('payroll');
const at = (minutes) => fromFactory('2026-11-01', 0).getTime() + minutes * 60000; // prototype times count minutes from the first day of data
const line = (x) => ({ code: x.k, name: x.n, amount: x.amt, ...(x.id ? { adjustmentId: x.id } : {}) });

/** A golden record in the words of the contract. */
const expected = (r) => ({
  employee: r.e, month: r.mk, type: r.type, templateId: r.tpl, gross: r.gross, basisDays: r.basis, dailyRate: r.daily, hourlyRate: r.hourly,
  attendance: { calendarDays: r.att.cal, workDays: r.att.work, present: r.att.present, half: r.att.half, paidLeave: r.att.paidLeave, unpaidLeave: r.att.unpaidLeave, absent: r.att.absent, incomplete: r.att.inc, incompletePending: r.att.incPending, late: r.att.late, early: r.att.early, workHours: r.att.workH, notJoined: r.att.notJoined, upcoming: r.att.pending, overtimePending: r.att.otPend },
  paidDays: r.paidDays, earnings: r.earn.map(line), deductions: r.ded.map(line), overtimeHours: r.otHrs, overtimeAmount: r.otAmt, totalEarnings: r.totEarn, totalDeductions: r.totDed, rounding: r.round, net: r.net,
  flags: r.flags.map((f) => ({ level: f.lvl, message: f.msg })), status: r.st, frozen: r.frozen, paymentMethod: r.pay, bankMasked: r.bank,
  payslip: r.slip ? { number: r.slip.no, at: at(r.slip.at) } : null, payment: r.paid ? { at: at(r.paid.at), reference: r.paid.ref, method: r.paid.mode } : null,
});
const actual = (r) => {
  const { salaryId, templateName, snapshotAt, attendance: { halfOff, ...attendance }, payslip, payment, ...rest } = r;
  return { ...rest, employee: r.employee.id, attendance, payslip: payslip && { ...payslip, at: Date.parse(payslip.at) }, payment: payment && { ...payment, at: Date.parse(payment.at) } };
};
/** People whose figures change because of the owner's decision Q1 (half day on an off day). Nothing else may differ. */
const Q1 = {};
/**
 * Month totals exactly on a tie, like 152.235 h, are always rounded up. In the prototype floating-point noise decided, so it
 * was sometimes 0.01 h lower. These hourly-paid people get that 0.01 h more; for everybody else only the hours shown differ.
 */
const TIES_PAID = { '2026-12': ['MRG-EMP-158', 'MRG-EMP-238'] };
const onTie = (minutes) => Math.abs((((minutes * 100) / 60) % 1) - 0.5) < 1e-6;
/** The golden record with the tie rounded up. Only allowed where the exact minutes prove the tie. */
function withTie(want, got, minutes, paid) {
  if (got.attendance.workHours === want.attendance.workHours) return want;
  expect(onTie(minutes), `${want.employee}: hours differ without a tie`).toBe(true); expect(got.attendance.workHours - want.attendance.workHours).toBeCloseTo(0.01, 6);
  const next = { ...want, attendance: { ...want.attendance, workHours: got.attendance.workHours } };
  if (want.type !== 'Hourly Wage') return next;
  paid.push(want.employee);
  const [wages, ...others] = want.earnings; const amount = Math.round(got.attendance.workHours * want.hourlyRate * 100) / 100; const more = amount - wages.amount;
  expect(more).toBeCloseTo(0.01 * want.hourlyRate, 2); expect(others).toEqual([]); expect(want.deductions).toEqual([]);
  return { ...next, earnings: [{ ...wages, name: wages.name.replace(String(want.attendance.workHours), String(got.attendance.workHours)), amount }], totalEarnings: amount, net: Math.round(amount), rounding: Math.round((Math.round(amount) - amount) * 100) / 100 };
}

describe('answer key', () => {
  it.each(Object.keys(g.payroll))('matches every record of %s', async (month) => {
    const { body } = await (await as('admin')).get(`/payroll/runs/${month}`).expect(200); const want = g.payroll[month];
    expect(body.status).toBe(want.status); expect(body.rows).toHaveLength(want.records.length); expect(body.rows.length).toBe(244);
    const differing = []; const paid = []; const view = await loadMonth(month, null); const extra = { earn: 0, net: 0 };
    body.rows.forEach((r, i) => { try {
      const plain = expected(want.records[i]); const e = withTie(plain, r, view.people.get(r.employee.id).input.workMinutes, paid); extra.earn += e.totalEarnings - plain.totalEarnings; extra.net += e.net - plain.net;
      expect(actual(r)).toEqual(e);
    } catch (e) { differing.push(r.employee.id); if (!Q1[month]?.includes(r.employee.id)) throw e; } });
    expect(differing).toEqual(Q1[month] || []); expect(paid).toEqual(TIES_PAID[month] || []);
    expect(body.rows.filter((r) => r.attendance.halfOff).map((r) => r.employee.id)).toEqual(Q1[month] || []);
    expect(body.missing.map((e) => e.id)).toEqual(want.missing);
    if (!Q1[month]) { const t = want.totals; const near = (a, b) => expect(a).toBeCloseTo(b, 2); near(body.totals.gross, t.gross + extra.earn); near(body.totals.earnings, t.earn + extra.earn); near(body.totals.deductions, t.ded); near(body.totals.net, t.net + extra.net); near(body.totals.overtime, t.ot); near(body.totals.overtimeHours, t.otH); expect([body.totals.needsReview, body.totals.approved, body.totals.processed, body.totals.paid]).toEqual([t.review, t.approved, t.processed, t.paid]); }
    expect(body.totals).toEqual(payTotals(body.rows));
  });
  it('matches every overtime entry', async () => {
    const hr = await as('hr'); const all = {};
    for (const m of ['2026-11', '2026-12']) for (const o of (await hr.get('/payroll/overtime').query({ month: m }).expect(200)).body.rows) all[`${o.employee.id}|${o.date}`] = { pot: o.potentialHours, holiday: o.holiday, exit: o.exit, st: o.status, appr: o.approvedHours, rem: o.remarks };
    const eligible = Object.fromEntries(Object.entries(g.overtime).filter(([k]) => g.salaries[k.split('|')[0]]?.[0].otElig)); // the screen lists only people who can be paid for it
    expect(Object.keys(all).length).toBeGreaterThan(500); expect(all).toEqual(eligible);
  });
});

describe('demo data', () => {
  it('has the prototype’s templates and salaries', async () => {
    expect((await SalaryTemplate.find().sort('order').lean()).map((t) => ({ id: t._id, name: t.name, type: t.type, for: t.appliesTo, comps: t.components.map((c) => ({ code: c.code, name: c.name, b: c.basis, v: c.value })) }))).toEqual(g.templates);
    const rows = await SalaryRecord.find().lean(); const have = {};
    for (const s of rows.sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))) (have[s.employeeId] ??= []).push({ e: s.employeeId, type: s.type, tpl: s.templateId, gross: s.gross, daily: s.daily, hourly: s.hourly, otElig: s.otEligible, otMult: s.otMultiplier, pay: s.paymentMethod, bank: s.bank, last4: s.accountLast4, ifsc: s.ifsc, pf: s.pf, esi: s.esi, pt: s.pt, status: s.status, by: s.changedBy, at: s.changedAt.getTime(), reason: s.reason, eff: s.effectiveFrom });
    expect(have).toEqual(Object.fromEntries(Object.entries(g.salaries).map(([id, list]) => [id, list.map(({ id: _, ...s }) => ({ ...s, at: at(s.at) }))])));
  });
  it('has the prototype’s adjustments, overtime decisions, reviews, run dates and audit entries', async () => {
    const adjustments = await PayrollAdjustment.find().sort('_id').lean();
    expect(adjustments.map((a) => ({ id: a._id, e: a.employeeId, type: a.type, amt: a.amount, mk: a.month, desc: a.description, rem: a.remarks, st: a.status, by: a.createdBy, at: a.createdAt.getTime(), hist: a.history.map((h) => ({ at: h.at.getTime(), by: h.by, what: h.what })) }))).toEqual(g.adjustments.map((a) => ({ ...a, at: at(a.at), hist: a.hist.map((h) => ({ ...h, at: at(h.at) })) })));
    expect(adjustments.every((a) => ['U-001', 'U-002'].includes(a.createdById))).toBe(true);
    expect(await OvertimeDecision.countDocuments()).toBe(Object.entries(g.overtime).filter(([k, o]) => k.includes('2026-11') && o.st !== 'Pending Review').length);
    const reviews = Object.fromEntries((await AttendanceReview.find().lean()).map((r) => [`${r.employeeId}|${r.date}`, { remark: r.remark, corr: r.reportedTime, by: r.reviewedBy, at: r.reviewedAt.getTime() }]));
    expect(reviews).toEqual(Object.fromEntries(Object.entries(g.reviews).map(([k, r]) => [k, { ...r, at: at(r.at) }])));
    expect((await PayrollRun.findById('2026-10').lean()).paidAt).toEqual(fromFactory(addDays('2026-12-29', -56)));
    const audit = golden('system').audit.filter((a) => a.module === 'Payroll').map((a) => [a.user, a.action, a.desc, at(a.at), a.ip]).sort();
    expect((await AuditLog.find({ module: 'Payroll' }).lean()).map((a) => [a.user, a.action, a.description, a.at.getTime(), a.ip]).sort()).toEqual(audit);
  });
});
