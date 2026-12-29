/** Templates, salaries, settings, overtime, adjustments, dashboard and reports: valid and invalid input. */
import { describe, expect, it } from 'vitest';
import { r2 } from '@mrg/shared';
import { changed } from '../src/core/bus.js';
import { AuditLog, OvertimeDecision, PayrollSettings, SalaryRecord, SalaryTemplate } from '../src/models/index.js';
import { as, useDatabase } from './helpers.js';

useDatabase();
const M = '2026-11'; const id = 'MRG-EMP-001'; const code = (r) => r.body.error?.code; const fields = (r) => r.body.error?.fields || {};
const staff = { name: 'Field Staff', type: 'Monthly Fixed Salary', appliesTo: 'Field team', components: [{ name: 'Basic Salary', basis: 'pct_gross', value: 50 }, { name: 'House Rent Allowance', basis: 'pct_basic', value: 40 }, { name: 'Travel', basis: 'fixed', value: 1000 }, { name: 'Special Allowance', basis: 'balance', value: 0 }] };
const salary = { type: 'Monthly Fixed Salary', templateId: 'TPL-STF', gross: 31000, daily: 0, hourly: 0, otEligible: true, otMultiplier: 1.5, paymentMethod: 'Bank Transfer', bank: 'State Bank of India', accountNumber: '123456789012', ifsc: 'sbin0001234', pf: true, esi: true, pt: true, status: 'Active', reason: 'Annual increment', effectiveFrom: '2026-12' };

describe('salary structures', () => {
  it('previews, creates, updates and assigns', async () => {
    const hr = await as('hr'); const { body: p } = await hr.post('/payroll/templates/preview').send({ components: staff.components, gross: 25000 }).expect(200);
    expect(p.error).toBeNull(); expect(p.lines.map((l) => l.amount)).toEqual([12500, 5000, 1000, 6500]);
    expect((await hr.post('/payroll/templates/preview').send({ components: staff.components, gross: 1000 })).body.error).toMatch(/balancing amount would be negative/);
    const { body: t } = await hr.post('/payroll/templates').send(staff).expect(201); expect(t).toMatchObject({ name: 'Field Staff', employees: 0 }); expect(t.components.map((c) => c.code).slice(0, 2)).toEqual(['BASIC', 'HRA']);
    expect(fields(await hr.post('/payroll/templates').send({ ...staff, name: 'field staff' }).expect(400)).name).toMatch(/exists/);
    expect((await hr.put(`/payroll/templates/${t.id}`).send({ ...staff, appliesTo: 'Everyone' }).expect(200)).body.appliesTo).toBe('Everyone');
    const used = (await hr.get('/payroll/templates')).body.rows.find((x) => x.employees > 0 && x.type === 'Monthly Fixed Salary'); expect(code(await hr.put(`/payroll/templates/${used.id}`).send({ ...staff, name: used.name, type: 'Hourly Wage' }).expect(409))).toBe('TEMPLATE_IN_USE');
    await hr.put('/payroll/templates/NONE').send(staff).expect(404); await hr.post('/payroll/templates/NONE/assign').send({ effectiveFrom: '2026-12' }).expect(404);
    const count = await SalaryRecord.countDocuments(); const { assigned } = (await hr.post(`/payroll/templates/${t.id}/assign`).send({ department: 'HR', effectiveFrom: '2026-12' }).expect(200)).body;
    expect(assigned).toBeGreaterThan(0); expect(await SalaryRecord.countDocuments()).toBe(count + assigned);
    for (const s of await SalaryRecord.find({ templateId: t.id }).lean()) { const old = await SalaryRecord.findOne({ employeeId: s.employeeId, templateId: { $ne: t.id } }).sort('-effectiveFrom').lean(); expect([s.gross, s.accountLast4]).toEqual([old.gross, old.accountLast4]); }
  });
  it.each([
    ['no components', []], ['no balancing amount', [{ name: 'Basic Salary', basis: 'fixed', value: 5 }]], ['two balancing amounts', [{ name: 'A', basis: 'balance', value: 0 }, { name: 'B', basis: 'balance', value: 0 }]], ['a nameless component', [{ name: '', basis: 'balance', value: 0 }]],
    ['% of basic without basic', [{ name: 'HRA', basis: 'pct_basic', value: 40 }, { name: 'Rest', basis: 'balance', value: 0 }]], ['more than 100%', [{ name: 'Basic', basis: 'pct_gross', value: 101 }, { name: 'Rest', basis: 'balance', value: 0 }]],
    ['a negative value', [{ name: 'Basic', basis: 'fixed', value: -1 }, { name: 'Rest', basis: 'balance', value: 0 }]], ['a value that is not a number', [{ name: 'Basic', basis: 'fixed', value: 'NaN' }, { name: 'Rest', basis: 'balance', value: 0 }]],
  ])('refuses %s', async (_name, components) => { const count = await SalaryTemplate.countDocuments(); await (await as('hr')).post('/payroll/templates').send({ ...staff, name: 'Bad one', components }).expect(400); expect(await SalaryTemplate.countDocuments()).toBe(count); });
});

describe('salaries', () => {
  it('keeps only the last 4 digits of an account and never returns more', async () => {
    const hr = await as('hr'); const before = await SalaryRecord.find({ employeeId: id }).lean(); const res = await hr.post(`/payroll/salaries/${id}`).send(salary).expect(201);
    expect(res.body).toMatchObject({ gross: 31000, accountLast4: '9012', effectiveFrom: '2026-12' });
    const all = JSON.stringify([res.body, (await hr.get(`/payroll/salaries/${id}`)).body, (await hr.get('/payroll/salaries')).body, await SalaryRecord.find().lean(), await AuditLog.find().lean()]);
    expect(all).not.toContain('123456789012'); expect(all).not.toContain('56789012'); expect(JSON.stringify([res.body, (await hr.get(`/payroll/salaries/${id}`)).body])).not.toContain('SBIN0001234');
    expect(await SalaryRecord.find({ _id: { $in: before.map((s) => s._id) } }).lean()).toEqual(before); expect(await SalaryRecord.countDocuments({ employeeId: id })).toBe(before.length + 1);
    // The account stays when it is left blank.
    expect((await hr.post(`/payroll/salaries/${id}`).send({ ...salary, gross: 32000, accountNumber: '', ifsc: '' }).expect(201)).body.accountLast4).toBe('9012');
    const { body } = await hr.get(`/payroll/salaries/${id}`); expect(body.current.gross).toBe(32000); expect(r2(body.breakdown.reduce((s, l) => s + l.amount, 0))).toBe(32000); expect(body.earliestMonth).toBe('2026-11'); expect(body.lockedUpTo).toBe('2026-10');
  });
  it('never carries account digits or IFSC over to another bank', async () => {
    const hr = await as('hr'); const post = (b) => hr.post(`/payroll/salaries/${id}`).send({ ...salary, bank: 'HDFC Bank', ...b });
    expect(fields(await post({ accountNumber: '', ifsc: '' }).expect(400)).accountNumber).toBe('Enter the account number at the new bank');
    const { body } = await post({ accountNumber: '555566667777', ifsc: '' }).expect(201); expect(body).toMatchObject({ bank: 'HDFC Bank', accountLast4: '7777' }); expect((await SalaryRecord.findOne({ employeeId: id }).sort('-changedAt -_id').lean()).ifsc).toBe('');
    expect((await post({ bank: 'State Bank of India', paymentMethod: 'Cash', accountNumber: '', ifsc: '' }).expect(201)).body.accountLast4).toBe('');
    await post({ bank: 'State Bank of India' }).expect(201);
  });
  it('previews without saving', async () => {
    const pay = await as('payroll'); const count = await SalaryRecord.countDocuments();
    expect((await pay.post(`/payroll/salaries/${id}/preview`).send({ type: 'Daily Wage', templateId: 'TPL-DLY', daily: 800, otMultiplier: 2 }).expect(200)).body).toEqual({ lines: [], dailyRate: 800, hourlyRate: 100, overtimeRate: 200, error: null });
    expect((await pay.post(`/payroll/salaries/${id}/preview`).send({ type: 'Monthly Fixed Salary', templateId: 'TPL-STF', gross: 26000, otMultiplier: 1.5 }).expect(200)).body).toMatchObject({ dailyRate: 1000, hourlyRate: 125, overtimeRate: 187.5 }); expect(await SalaryRecord.countDocuments()).toBe(count);
  });
  it.each([
    ['gross', { gross: 4999 }], ['gross', { gross: 500001 }], ['gross', { gross: -5 }], ['gross', { gross: null }], ['gross', { gross: 'NaN' }], ['gross', { gross: 1e300 }], ['daily', { type: 'Daily Wage', templateId: 'TPL-DLY', daily: 5001 }], ['hourly', { type: 'Hourly Wage', templateId: 'TPL-HRL', hourly: 10 }], ['otMultiplier', { otMultiplier: 4 }],
    ['templateId', { templateId: 'NONE' }], ['templateId', { templateId: 'TPL-DLY' }], ['accountNumber', { accountNumber: '1234' }], ['ifsc', { ifsc: 'WRONG' }], ['reason', { reason: '' }], ['effectiveFrom', { effectiveFrom: '2026-13' }], ['effectiveFrom', { effectiveFrom: '2099-01' }], ['paymentMethod', { paymentMethod: 'Barter' }],
  ])('refuses a wrong %s %j', async (field, change) => { const count = await SalaryRecord.countDocuments(); const res = await (await as('hr')).post(`/payroll/salaries/${id}`).send({ ...salary, ...change }); expect(res.status).toBe(400); expect(Object.keys(fields(res))).toContain(field); expect(await SalaryRecord.countDocuments()).toBe(count); });
  it('refuses months that are locked and unknown people', async () => { const hr = await as('hr'); expect(code(await hr.post(`/payroll/salaries/${id}`).send({ ...salary, effectiveFrom: '2026-10' }).expect(409))).toBe('MONTH_LOCKED'); await hr.get('/payroll/salaries/NONE').expect(404); });
});

describe('settings', () => {
  it('saves each section and reports the effect on the draft month', async () => {
    const admin = await as('admin'); const before = (await admin.get('/payroll/settings').expect(200)).body; expect([before.pf, before.esi, before.pt].some((s) => s.on || s.verified)).toBe(false);
    const { body } = await admin.put('/payroll/settings/attendance').send({ basis: 'calendar', paidLeave: before.paidLeave, absent: before.absent, halfDay: before.halfDay, dailyHoliday: before.dailyHoliday, incomplete: before.incomplete, late: before.late, early: before.early }).expect(200);
    expect(body.basis).toBe('calendar'); expect(body.impact).toMatchObject({ month: M, locked: false }); expect(body.impact.after).not.toBe(body.impact.before);
    await admin.put('/payroll/settings/attendance').send({ basis: before.basis, paidLeave: before.paidLeave, absent: before.absent, halfDay: before.halfDay, dailyHoliday: before.dailyHoliday, incomplete: before.incomplete, late: before.late, early: before.early }).expect(200);
    await admin.put('/payroll/settings/overtime').send(before.ot).expect(200); await admin.put('/payroll/settings/salary').send({ round: 'none' }).expect(200); await admin.put('/payroll/settings/salary').send({ round: before.round }).expect(200);
    const { start, process, payDay } = before.period; await admin.put('/payroll/settings/period').send({ start, process, payDay }).expect(200); await admin.put('/payroll/settings/period').send({ start, process, payDay: 40 }).expect(400); await admin.put('/payroll/settings/overtime').send({ ...before.ot, weekday: 9 }).expect(400); await admin.put('/payroll/settings/nothing').send({}).expect(404); await admin.put('/payroll/settings/__proto__').send({}).expect(404);
    const { impact, ...after } = (await admin.put('/payroll/settings/salary').send({ round: before.round })).body; expect(after).toEqual(before);
  });
  it('refuses statutory deductions that nobody verified, and ignores them if they were switched on anyway', async () => {
    const admin = await as('admin'); const { pf, esi, pt } = (await admin.get('/payroll/settings')).body; const net = async () => (await admin.get(`/payroll/runs/${M}`)).body.totals.net; const before = await net();
    for (const k of ['pf', 'esi', 'pt']) { const body = { pf, esi, pt }; body[k] = { ...body[k], on: true, verified: false }; const r = await admin.put('/payroll/settings/statutory').send(body).expect(400); expect(r.body.error.message).toMatch(/verified before enabling/); }
    await PayrollSettings.updateOne({ _id: 'default' }, { 'pf.on': true }); (await import('../src/core/bus.js')).changed('payroll'); expect(await net()).toBe(before);
    await admin.put('/payroll/settings/statutory').send({ pf: { ...pf, on: true, verified: true }, esi, pt }).expect(200); expect(await net()).toBeLessThan(before);
    await admin.put('/payroll/settings/statutory').send({ pf, esi, pt }).expect(200); expect(await net()).toBe(before);
  });
});

describe('overtime', () => {
  it('approves and rejects with the hours of the attendance records', async () => {
    const hr = await as('hr'); const { body } = await hr.get('/payroll/overtime').query({ month: M }); const waiting = body.rows.filter((o) => o.status === 'Pending Review'); const o = waiting[0]; const path = `/payroll/overtime/${o.employee.id}/${o.date}`;
    for (const hours of [0, -1, o.potentialHours + 0.5, null, 'NaN']) await hr.put(path).send({ status: 'Approved', hours }).expect(400); await hr.put(path).send({ status: 'Rejected' }).expect(400); await hr.put(`/payroll/overtime/${o.employee.id}/2026-11-31`).send({ status: 'Approved', hours: 1 }).expect(400); await hr.put(`/payroll/overtime/${o.employee.id}/2027-02-01`).send({ status: 'Approved', hours: 1 }).expect(400);
    const row = (await hr.put(path).send({ status: 'Approved', hours: o.potentialHours }).expect(200)).body; expect(row).toMatchObject({ status: 'Approved', approvedHours: o.potentialHours, amount: r2(o.potentialHours * o.hourlyRate * o.multiplier) });
    expect((await hr.put(path).send({ status: 'Rejected', remarks: 'Not authorised' }).expect(200)).body).toMatchObject({ status: 'Rejected', approvedHours: 0, amount: 0 });
    const items = waiting.slice(0, 4).map((w) => ({ employeeId: w.employee.id, date: w.date })); // the first is rejected by now and must stay so
    const two = await Promise.all([1, 2].map(() => hr.post('/payroll/overtime/approve').send({ month: M, items: [...items, items[1]] }))); expect(two.map((r) => r.body.approved).sort()).toEqual([0, 3]); expect((await OvertimeDecision.findOne({ employeeId: o.employee.id, date: o.date }).lean()).status).toBe('Rejected');
  });
});

describe('overtime in blocks that are not two-decimal hours', () => {
  it('approves the full potential as people see it', async () => {
    const hr = await as('hr'); const { ot } = await PayrollSettings.findById('default').lean(); await PayrollSettings.updateOne({ _id: 'default' }, { 'ot.block': 20 }); changed('payroll');
    try {
      const odd = (await hr.get('/payroll/overtime').query({ month: M })).body.rows.filter((o) => o.status === 'Pending Review' && o.potentialHours !== r2(o.potentialHours)); const up = odd.find((o) => r2(o.potentialHours) > o.potentialHours); const down = odd.find((o) => r2(o.potentialHours) < o.potentialHours); expect([!!up, !!down]).toEqual([true, true]);
      for (const o of [up, down]) { const path = `/payroll/overtime/${o.employee.id}/${o.date}`; const most = r2(o.potentialHours);
        const no = await hr.put(path).send({ status: 'Approved', hours: most + 0.01 }).expect(400); expect(fields(no).hours).toBe(`Enter 0.5 to ${most} hours`);
        for (const hours of [most, o.potentialHours]) expect((await hr.put(path).send({ status: 'Approved', hours }).expect(200)).body.approvedHours).toBe(o.potentialHours); }
    } finally { await PayrollSettings.updateOne({ _id: 'default' }, { ot }); changed('payroll'); }
  });
});

describe('adjustments', () => {
  const good = { employeeId: id, month: M, type: 'Bonus', amount: 500, description: 'Good work', status: 'Pending Approval' };
  it('reach payroll only when approved', async () => {
    const hr = await as('hr'); const pay = await as('payroll'); const net = async () => (await hr.get(`/payroll/records/${M}/${id}`)).body.record.net; const before = await net();
    const { body: a } = await hr.post('/payroll/adjustments').send(good).expect(201); expect(a.canApprove).toBe(false); expect(await net()).toBe(before); expect((await pay.get('/payroll/adjustments')).body.rows.find((x) => x.id === a.id).canApprove).toBe(true);
    const both = await Promise.all([pay.post(`/payroll/adjustments/${a.id}/decide`).send({ status: 'Approved' }), pay.post(`/payroll/adjustments/${a.id}/decide`).send({ status: 'Rejected' })]); expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await net()).toBe(both[0].status === 200 ? before + 500 : before); expect(code(await hr.put(`/payroll/adjustments/${a.id}`).send(good).expect(409))).toBe('WRONG_STATUS');
  });
  it.each([['amount', { amount: 0 }], ['amount', { amount: -5 }], ['amount', { amount: 500001 }], ['amount', { amount: null }], ['amount', { amount: 'NaN' }], ['amount', { amount: 0.001 }], ['amount', { type: 'Arrears / Correction', amount: -500001 }], ['type', { type: 'Gift' }], ['description', { description: 'x' }], ['confirmed', { type: 'Unpaid Leave' }], ['confirmed', { type: 'Attendance Adjustment', confirmed: false }], ['month', { month: '2027-01' }], ['status', { status: 'Approved' }]])('refuses a wrong %s %j', async (field, change) => { const r = await (await as('hr')).post('/payroll/adjustments').send({ ...good, ...change }); expect(r.status).toBe(400); expect(Object.keys(fields(r))).toContain(field); });
  it('accepts a negative correction and a confirmed unpaid leave', async () => { const hr = await as('hr'); await hr.post('/payroll/adjustments').send({ ...good, type: 'Arrears / Correction', amount: -250.5 }).expect(201); await hr.post('/payroll/adjustments').send({ ...good, type: 'Unpaid Leave', confirmed: true }).expect(201); expect(code(await hr.post('/payroll/adjustments').send({ ...good, month: '2026-10' }).expect(409))).toBe('MONTH_LOCKED'); await hr.post('/payroll/adjustments').send({ ...good, employeeId: 'NONE' }).expect(404); });
});

describe('dashboard and reports', () => {
  it('shows totals only on the dashboard', async () => {
    const md = await as('management'); const { body } = await md.get('/payroll/dashboard').query({ month: M }).expect(200); const run = (await md.get(`/payroll/runs/${M}`)).body;
    expect(body.totals).toEqual(run.totals); expect(r2(body.departments.reduce((s, d) => s + d.net, 0))).toBe(body.totals.net); expect(body.activity).toHaveLength(7);
    expect(Object.keys(body).sort()).toEqual(['activeEmployees', 'activity', 'departments', 'flow', 'impact', 'month', 'status', 'totals']); expect(JSON.stringify([body.flow, body.departments, body.impact])).not.toMatch(/MRG-EMP/);
    expect(body.activeEmployees).toBe(248); // everybody active today, also those who joined after that month
    for (const a of body.activity) if (/MRG-EMP/.test(a.description)) expect(a.description).not.toMatch(/₹\s?\d/);
  });
  it('agrees with the payroll run in every report', async () => {
    const pay = await as('payroll'); const { rows, totals } = (await pay.get('/payroll/runs/2026-10')).body; const get = async (r, q = {}) => (await pay.get(`/payroll/reports/${r}`).query({ month: '2026-10', ...q }).expect(200)).body; const sum = (list, k) => r2(list.reduce((s, x) => s + x[k], 0));
    for (const [r, key, total] of [['emp', 'net', totals.net], ['dept', 'net', totals.net], ['net', 'net', totals.net], ['paystat', 'net', totals.net], ['ot', 'amount', totals.overtime]]) expect([r, sum((await get(r)).rows, key)]).toEqual([r, total]);
    const summary = await get('summary'); expect(summary.rows.find((x) => x.key === '2026-10')).toMatchObject({ net: totals.net, employees: 244 }); expect(summary.chart.sets).toHaveLength(3);
    expect((await get('emp', { status: 'Approved' })).rows).toHaveLength(0); expect((await get('emp', { employeeId: id })).rows).toHaveLength(1); expect((await get('emp', { department: 'HR' })).rows).toHaveLength(rows.filter((x) => x.employee.department === 'HR').length); expect((await get('emp', { year: '2025' })).rows).toHaveLength(0);
    expect((await get('adv')).columns.map((c) => c.label)).toContain('In Payroll'); await pay.get('/payroll/reports/other').expect(404); await pay.get('/payroll/reports/emp?month=2027-05').expect(400); await pay.get('/payroll/reports/constructor').expect(404);
  });
});
