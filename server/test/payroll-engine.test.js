/** The salary engine alone, with small cases worked out by hand. */
import { describe, expect, it } from 'vitest';
import { defaultPayrollSettings, monthDates, weekday } from '@mrg/shared';
import { attendanceForPay, componentAmounts, computePay, hoursOf, payTotals, salaryFor } from '../src/features/payroll/engine.js';

// June 2026: 30 days, 4 Sundays (7, 14, 21, 28) and one holiday (Mon 15) = 25 working days.
const MONTH = '2026-06'; const rules = { start: '09:00', end: '18:00', weeklyOff: [0], holidays: [{ date: '2026-06-15', name: 'Holiday' }] };
const person = { _id: 'MRG-EMP-900', name: 'Test Person', department: 'PRD', designation: 'Helper', category: 'Worker', joinDate: '2020-01-01' };
const off = (date) => weekday(date) === 0 || date === '2026-06-15';
const template = { name: 'Test', components: [{ code: 'BASIC', name: 'Basic Salary', basis: 'pct_gross', value: 60 }, { code: 'OTH', name: 'Other', basis: 'balance', value: 0 }] };
const day = (date, over = {}) => ({ date, status: weekday(date) === 0 ? 'Weekly Off' : off(date) ? 'Holiday' : 'Present', leaveType: null, firstIn: off(date) ? null : 540, lastOut: off(date) ? null : 1080, insideMinutes: off(date) ? null : 540, netMinutes: off(date) ? null : 480, lateBy: 0, earlyBy: 0, provisional: false, open: null, flags: [], ...over });
const settings = (over = {}) => { const s = defaultPayrollSettings(); for (const [k, v] of Object.entries(over)) s[k] = typeof v === 'object' ? { ...s[k], ...v } : v; return s; };
const monthly = { _id: 's', type: 'Monthly Fixed Salary', templateId: 'T', gross: 25000, otEligible: true, otMultiplier: 1.5, paymentMethod: 'Bank Transfer', bank: 'HDFC Bank', accountLast4: '1234', pf: true, esi: true, pt: true };
const daily = { ...monthly, type: 'Daily Wage', gross: 0, daily: 700 }; const hourly = { ...monthly, type: 'Hourly Wage', gross: 0, hourly: 95 };

/** days: { '10': { status: 'Absent' } } changes single days of an otherwise perfect month. */
function pay(days = {}, { salary = monthly, cfg = {}, employee = person, today = '2026-07-05', month = MONTH, ...rest } = {}) {
  const s = settings(cfg); const records = monthDates(month).filter((d) => d <= today && d >= employee.joinDate).map((d) => day(d, days[d.slice(8)]));
  const input = attendanceForPay({ employee, month, records, settings: s, rules, today, ...rest });
  return computePay({ employee, month, input, salary, template, settings: s, adjustments: rest.adjustments });
}
const NONE = { status: 'Absent', lastOut: null, insideMinutes: null, netMinutes: null }; const leave = (leaveType) => ({ ...NONE, status: 'On Leave', leaveType });
const HALF = { status: 'Half Day', netMinutes: 200, insideMinutes: 200, lastOut: 740 }; const late = (n) => ({ status: 'Late', lastOut: 1080 + n, insideMinutes: 540 + n, netMinutes: 480 + n });
const lines = (r) => Object.fromEntries(r.deductions.map((d) => [d.code, d.amount])); const messages = (r) => r.flags.map((f) => f.message).join('\n');

describe('monthly and contract pay', () => {
  it('pays a full month in full', () => expect(pay()).toMatchObject({ gross: 25000, basisDays: 25, dailyRate: 1000, hourlyRate: 125, paidDays: 25, totalEarnings: 25000, totalDeductions: 0, net: 25000, flags: [] }));
  it('deducts unpaid leave, absence and half days, not paid leave', () => {
    const r = pay({ '01': NONE, '02': leave('Unpaid Leave'), '03': leave('Unpaid Leave'), '04': leave('Paid Leave'), '05': HALF });
    expect(lines(r)).toEqual({ LOP: 2000, ATT: 1500 }); expect(r).toMatchObject({ net: 21500, paidDays: 21.5 });
    expect(r.deductions[0].name).toBe('Unpaid Leave Deduction (2 days × ₹1,000.00)'); expect(r.deductions[1].name).toBe('Attendance Deduction (1 absent, 1 half day)');
  });
  it('treats a contract salary like a monthly one', () => expect(pay({ '01': NONE }, { salary: { ...monthly, type: 'Contract-based Salary', gross: 40000 } })).toMatchObject({ dailyRate: 1600, net: 38400 }));
  it('uses each day basis', () => {
    expect(pay({ '01': NONE })).toMatchObject({ basisDays: 25, net: 24000 });
    expect(pay({ '01': NONE }, { cfg: { basis: 'calendar' } })).toMatchObject({ basisDays: 30, dailyRate: 833.33, totalDeductions: 833.33, rounding: 0.33, net: 24167 });
    expect(pay({}, { cfg: { basis: 'fixed30' }, month: '2026-07', today: '2026-08-02' })).toMatchObject({ basisDays: 30, net: 25000 });
  });
  it('rounds the unrounded daily rate only once', () => expect(pay({ '01': NONE, '02': NONE, '03': NONE }, { cfg: { basis: 'calendar', round: 'none' }, salary: { ...monthly, gross: 20000 } })).toMatchObject({ dailyRate: 666.67, totalDeductions: 2000, net: 18000 }));
  it('charges a half day on a weekly off or holiday nothing (Q1)', () => {
    const r = pay({ '07': HALF, '15': HALF, '16': HALF });
    expect(r.attendance).toMatchObject({ half: 3, halfOff: 2 }); expect(lines(r)).toEqual({ ATT: 500 }); expect(r).toMatchObject({ paidDays: 24.5, net: 24500 });
  });
  it('follows the policy switches', () => {
    const days = { '01': NONE, '02': leave('Paid Leave'), '03': HALF };
    expect(pay(days, { cfg: { absent: 'review', paidLeave: 'unpaid', halfDay: 'none' } })).toMatchObject({ net: 24000, paidDays: 24 });
    expect(messages(pay(days, { cfg: { absent: 'review' } }))).toContain('held for HR decision (not deducted)');
  });
  it('deducts days before joining and does not count them as absence', () => {
    const r = pay({}, { employee: { ...person, joinDate: '2026-06-16' } }); // 1–14 June: 12 working days
    expect(r.attendance).toMatchObject({ notJoined: 12, absent: 0, present: 13 }); expect(r.deductions[0].name).toBe('Attendance Deduction (12 before joining)'); expect(r).toMatchObject({ net: 13000, paidDays: 13 });
  });
  it('applies late and early policies only when switched on, and never on a half day', () => {
    const days = { '01': { status: 'Late', lateBy: 20 }, '02': { status: 'Late', lateBy: 20 }, '03': { status: 'Late', lateBy: 20 }, '04': { ...HALF, lateBy: 20 }, '05': { earlyBy: 30 } };
    expect(pay(days).net).toBe(24500); // only the half day
    expect(lines(pay(days, { cfg: { late: { on: true }, early: { on: true, every: 1 } } }))).toEqual({ ATT: 500, LATE: 500, EARLY: 500 });
  });
  it('survives a month without working days', () => expect(pay({}, { rules: { ...rules, weeklyOff: [0, 1, 2, 3, 4, 5, 6] } })).toMatchObject({ basisDays: 0, dailyRate: 0, net: 25000 }));
});

describe('daily and hourly pay', () => {
  it('pays daily staff for days worked, paid leave and half days', () => {
    const r = pay({ '01': NONE, '02': leave('Paid Leave'), '03': leave('Unpaid Leave'), '04': HALF }, { salary: daily }); // 21 + 0.5 + 1
    expect(r).toMatchObject({ gross: 17500, hourlyRate: 87.5, net: 15750, totalDeductions: 0 }); expect(r.earnings[0].name).toBe('Daily Wages (22.5 days × ₹700.00)');
  });
  it('still pays daily staff half a day on an off day (Q1), and holidays only by policy', () => {
    expect(pay({ '07': HALF }, { salary: daily }).net).toBe(25 * 700 + 350);
    expect(pay({}, { salary: daily, cfg: { dailyHoliday: 'paid' } }).net).toBe(26 * 700);
  });
  it('pays hourly staff for net hours', () => {
    const r = pay({ '01': NONE, '02': HALF }, { salary: hourly }); // 23 × 480 + 200 min = 187.33 h
    expect(r.attendance.workHours).toBe(187.33); expect(r).toMatchObject({ dailyRate: 760, gross: 19000, totalEarnings: 17796.35, net: 17796, rounding: -0.35 });
  });
});

describe('overtime', () => {
  const approve = (date, hours) => ({ overtime: [{ date, status: 'Approved', hours }] });
  it('counts minutes after shift end in blocks, from the minimum', () => {
    const potential = (n, cfg) => attendanceForPay({ employee: person, month: MONTH, records: [day('2026-06-01', late(n))], settings: settings(cfg), rules, today: '2026-06-02' }).overtime[0]?.potentialHours;
    expect([29, 30, 59, 60, 125].map((n) => potential(n))).toEqual([undefined, 0.5, 0.5, 1, 2]); expect(potential(45, { ot: { block: 15, min: 30 } })).toBe(0.75);
  });
  it('pays only approved hours, at the workday or off-day rate', () => {
    expect(pay({ '01': late(120) })).toMatchObject({ overtimeHours: 0, net: 25000 }); expect(messages(pay({ '01': late(120) }))).toContain('1 overtime entry awaiting approval');
    expect(pay({ '01': late(120) }, approve('2026-06-01', 2))).toMatchObject({ overtimeHours: 2, overtimeAmount: 375, net: 25375 });
    const sunday = { '07': { status: 'Present', lastOut: 900, insideMinutes: 360, netMinutes: 300 } }; // 5 net hours, all overtime
    expect(pay(sunday, approve('2026-06-07', 5))).toMatchObject({ overtimeHours: 5, overtimeAmount: 1250, net: 26250 });
  });
  it('pays everything when approval is not needed, nothing when rejected or not eligible', () => {
    expect(pay({ '01': late(120) }, { cfg: { ot: { approval: false } } }).overtimeAmount).toBe(375);
    expect(pay({ '01': late(120) }, { cfg: { ot: { approval: false } }, overtime: [{ date: '2026-06-01', status: 'Rejected', hours: 0 }] }).overtimeAmount).toBe(0);
    expect(pay({ '01': late(120) }, { ...approve('2026-06-01', 2), salary: { ...monthly, otEligible: false } }).overtimeAmount).toBe(0);
  });
  it('never pays more than the attendance still shows', () => expect(pay({ '01': late(60) }, approve('2026-06-01', 3)).overtimeHours).toBe(1));
  it('ignores days with an exception or a person still inside', () => {
    const odd = { ...late(120), flags: [{ type: 'Missing OUT' }], status: 'Incomplete' };
    expect(pay({ '01': odd }, { cfg: { ot: { approval: false } } }).overtimeHours).toBe(0); expect(pay({ '01': { ...late(120), open: { since: 1 } } }, { cfg: { ot: { approval: false } } }).overtimeHours).toBe(0);
  });
});

describe('exceptions, adjustments and rounding', () => {
  const INCOMPLETE = { status: 'Incomplete', netMinutes: null, insideMinutes: null, flags: [{ type: 'Missing OUT' }] };
  it('pays an incomplete day but blocks approval until HR reviews it', () => {
    const r = pay({ '01': INCOMPLETE }); expect(r.net).toBe(25000); expect(r.flags).toEqual([{ level: 'block', message: '1 incomplete punch day pending HR review — paid as present, not treated as absence' }]);
    expect(pay({ '01': INCOMPLETE }, { reviews: [{ date: '2026-06-01' }] }).flags).toEqual([]); expect(pay({ '01': INCOMPLETE }, { cfg: { incomplete: 'present' } }).flags[0].level).toBe('warn');
  });
  const adj = (type, amount, status = 'Approved') => ({ _id: `A-${type}-${status}`, type, amount, status, description: 'x' });
  it('uses approved adjustments only and gives each its code', () => {
    const r = pay({}, { adjustments: [adj('Bonus', 1000), adj('Salary Advance', 500), adj('Loan Recovery', 250.5), adj('Arrears / Correction', -100), adj('Arrears / Correction', 40), adj('Bonus', 9999, 'Draft'), adj('Bonus', 9999, 'Rejected')] });
    expect(r.earnings.slice(2).map((e) => [e.code, e.amount])).toEqual([['ADJ', 1000], ['ADJ', 40]]); expect(r.deductions.map((e) => [e.code, e.amount])).toEqual([['ADV', 500], ['LOAN', 250.5], ['ADJ', 100]]);
    expect(r.net).toBe(25190); expect(r.rounding).toBe(0.5); expect(messages(r)).toBe('1 adjustment not yet approved — excluded');
  });
  it('caps net at zero and says what was not recovered (Q2)', () => {
    const r = pay({}, { adjustments: [adj('Loan Recovery', 30000.75)] });
    expect(r).toMatchObject({ net: 0, totalDeductions: 30000.75, rounding: 0 }); expect(r.flags).toEqual([{ level: 'warn', message: 'Deductions exceed earnings — net capped at ₹0; ₹5,000.75 not recovered' }]);
  });
  it.each([['nearest', 24999, -0.4], ['up', 25000, 0.6], ['none', 24999.4, 0]])('rounds %s', (round, net, rounding) => expect(pay({}, { cfg: { round }, adjustments: [adj('Other Deduction', 0.6)] })).toMatchObject({ net, rounding }));
  it('warns about night punches, long days, duplicates, open months and missing data', () => {
    const r = pay({ '01': { insideMinutes: 800 } }, { today: '2026-06-20', punches: [{ date: '2026-06-02', minute: 134, duplicate: false }, { date: '2026-06-02', minute: 540, duplicate: true }] });
    expect(messages(r)).toBe('2 days with unusual working hours (night punch or > 13 h inside)\n1 duplicate machine record ignored\nMonth not complete — 8 working days still to come'); expect(r.paidDays).toBe(17);
    const s = settings(); const input = attendanceForPay({ employee: person, month: MONTH, records: [], settings: s, rules, today: '2026-07-05' });
    expect(messages(computePay({ employee: person, month: MONTH, input, salary: monthly, template, settings: s }))).toContain('25 working days without attendance data');
  });
});

describe('statutory deductions', () => {
  const on = { pf: { on: true, verified: true }, esi: { on: true, verified: true, limit: 30000 }, pt: { on: true, verified: true } };
  it('stay out unless both enabled and verified', () => { expect(pay().deductions).toEqual([]); expect(pay({}, { cfg: { pf: { on: true }, esi: { on: true }, pt: { on: true } } }).deductions).toEqual([]); });
  it('follow what was earned', () => {
    expect(lines(pay({}, { cfg: on }))).toEqual({ PF: 1800, ESI: 188, PT: 208 }); // 12% of 15,000; 0.75% of 25,000 rounded up
    expect(lines(pay({ '01': NONE, '02': NONE, '03': NONE, '04': NONE, '05': NONE }, { cfg: on }))).toEqual({ ATT: 5000, PF: 1440, ESI: 150, PT: 180 });
    expect(pay({}, { cfg: on, salary: { ...monthly, pf: false, esi: false, pt: false } }).deductions).toEqual([]);
  });
});

describe('components, salary history and totals', () => {
  it('always adds up to the gross', () => {
    for (const gross of [5000, 16667, 25000.55, 499999.99]) expect(componentAmounts(template.components, gross).reduce((s, c) => s + c.amount, 0)).toBeCloseTo(gross, 2);
    expect(componentAmounts([], 9000)).toEqual([{ code: 'BASIC', name: 'Basic Salary', amount: 9000 }]);
  });
  it('picks the salary in force, the newest change winning within a month', () => {
    const h = [{ _id: 'a', effectiveFrom: '2026-01', changedAt: 1 }, { _id: 'b', effectiveFrom: '2026-06', changedAt: 2 }, { _id: 'c', effectiveFrom: '2026-06', changedAt: 3 }, { _id: 'd', effectiveFrom: '2026-09', changedAt: 0 }];
    expect(['2025-12', '2026-05', '2026-06', '2026-10'].map((m) => salaryFor(h, m)?._id)).toEqual([undefined, 'a', 'c', 'd']);
  });
  it('totals wages, not the notional gross, for daily staff', () => expect(payTotals([{ ...pay({ '01': NONE }, { salary: daily }), status: 'Paid' }, { ...pay(), status: 'Needs Review' }])).toMatchObject({ employees: 2, gross: 41800, net: 41800, needsReview: 1, approved: 1, processed: 1, paid: 1 }));
});

it.each([[8222.7, 137.05], [9134.099999999999, 152.24], [8646.900000000003, 144.12], [8222.69, 137.04], [480, 8], [0, 0]])('%s minutes are %s hours', (minutes, hours) => { expect(hoursOf(minutes)).toBe(hours); });
