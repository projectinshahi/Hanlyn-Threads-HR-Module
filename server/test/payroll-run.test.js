/** The monthly run from review to payment, with wrong orders, simultaneous requests and a crash half way. */
import { describe, expect, it } from 'vitest';
import { AttendanceReview, AuditLog, Employee, Notification, OvertimeDecision, PayrollAdjustment, PayrollRecord, PayrollRun, PayrollSettings, RolePermission, SalaryRecord } from '../src/models/index.js';
import { r2 } from '@mrg/shared';
import { changed } from '../src/core/bus.js';
import { as, useDatabase } from './helpers.js';

useDatabase();
const M = '2026-11'; const run = (path = '') => `/payroll/runs/${M}${path}`; const code = (r) => r.body.error?.code;
const status = async () => (await PayrollRun.findById(M).lean()).status;

describe('payroll run', () => {
  it('follows the order of steps', async () => {
    const hr = await as('hr'); const md = await as('management'); const admin = await as('admin');
    for (const [who, path, body] of [[md, '/approve'], [hr, '/reopen'], [hr, '/process'], [hr, '/pay', { date: '2026-12-01', reference: 'NEFT-1' }], [admin, '/reverse', { reason: 'Wrong attendance used' }]]) { const r = await who.post(run(path)).send(body || {}); expect([path, r.status, code(r)]).toEqual([path, 409, 'WRONG_STATUS']); }
    expect(code(await hr.post(run('/generate')).expect(409))).toBe('ALREADY_GENERATED');
    expect(code(await admin.post(`/payroll/payslips/${M}`).send({}).expect(409))).toBe('WRONG_STATUS');
    expect((await hr.post(run('/recalculate')).expect(200)).body.run.calculatedAt).toBeTruthy();
    expect((await hr.post(run('/submit')).expect(200)).body.status).toBe('Under Review');
    expect(code(await hr.post(run('/submit')).expect(409))).toBe('WRONG_STATUS'); expect(code(await hr.post(run('/recalculate')).expect(409))).toBe('WRONG_STATUS');
    expect((await hr.post(run('/reopen')).expect(200)).body.status).toBe('Draft'); expect(code(await hr.post(run('/submit')).expect(409))).toBe('WRONG_STATUS');
    expect((await hr.post(run('/recalculate')).expect(200)).body.status).toBe('Calculated'); await hr.post(run('/submit')).expect(200);
  });

  it('refuses approval while exceptions are open, then reviews them', async () => {
    const hr = await as('hr'); const md = await as('management');
    const r = await md.post(run('/approve')).expect(409); expect(code(r)).toBe('NEEDS_REVIEW'); expect(r.body.error.message).toMatch(/^6 records have unresolved attendance exceptions: .+,/);
    const { exceptions, rows } = (await hr.get(run()).expect(200)).body; expect(exceptions).toHaveLength(6); expect(exceptions[0].days[0]).toEqual({ date: expect.stringMatching(/^2026-11-/), type: expect.any(String) });
    expect(code(await md.post(`/payroll/records/${M}/${exceptions[0].employeeId}/approve`).expect(409))).toBe('NEEDS_REVIEW');
    await hr.post(run('/exceptions')).send({ employeeIds: exceptions.map((e) => e.employeeId), remark: 'no' }).expect(400);
    const before = await AttendanceReview.countDocuments();
    const done = await hr.post(run('/exceptions')).send({ employeeIds: exceptions.map((e) => e.employeeId), remark: 'Checked with supervisor' }).expect(200);
    expect(done.body.reviewed).toBe(exceptions.flatMap((e) => e.days).length); expect(await AttendanceReview.countDocuments()).toBe(before + done.body.reviewed);
    const after = (await hr.get(run())).body; expect(after.totals.needsReview).toBe(0); expect(after.rows.map((x) => x.net)).toEqual(rows.map((x) => x.net)); // a review never changes the amount
  });

  it('approves one person early and locks only that person', async () => {
    const md = await as('management'); const hr = await as('hr'); const { rows } = (await hr.get('/payroll/overtime').query({ month: M })).body; const approved = rows.find((o) => o.status === 'Approved'); const id = approved.employee.id;
    const live = (await hr.get(`/payroll/records/${M}/${id}`)).body.record;
    const [a, b] = await Promise.all([1, 2].map(() => md.post(`/payroll/records/${M}/${id}/approve`))); expect([a.status, b.status].sort()).toEqual([200, 409]); expect(code(a.status === 409 ? a : b)).toBe('ALREADY_APPROVED');
    const saved = (await hr.get(`/payroll/records/${M}/${id}`)).body.record; expect(saved).toMatchObject({ status: 'Approved', frozen: true, net: live.net, earnings: live.earnings });
    expect((await OvertimeDecision.findOne({ employeeId: id, date: approved.date }).lean())).toMatchObject({ status: 'Added to Payroll', payrollMonth: M });
    expect(code(await hr.put(`/payroll/overtime/${id}/${approved.date}`).send({ status: 'Rejected', remarks: 'Too late' }).expect(409))).toBe('MONTH_LOCKED');
    expect(code(await hr.post('/payroll/adjustments').send({ employeeId: id, month: M, type: 'Bonus', amount: 10, description: 'Late', status: 'Draft' }).expect(409))).toBe('MONTH_LOCKED');
    expect((await hr.get(run())).body.totals.approved).toBe(1); expect(await status()).toBe('Under Review');
  });

  it('lets only one of two approvals win, against each other and against a reopen', async () => {
    const md = await as('management'); const admin = await as('admin'); const before = (await md.get(run())).body;
    const results = await Promise.all([md.post(run('/approve')), admin.post(run('/approve')), admin.post(run('/reopen'))]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]); expect(results.filter((r) => r.status === 409).every((r) => code(r) === 'WRONG_STATUS')).toBe(true);
    expect(await status()).toBe('Approved'); expect(await PayrollRecord.countDocuments({ month: M })).toBe(244);
    const after = (await md.get(run())).body; expect(after.totals).toEqual({ ...before.totals, approved: 244 }); expect(after.rows.map((r) => [r.employee.id, r.net])).toEqual(before.rows.map((r) => [r.employee.id, r.net]));
    expect(await Notification.countDocuments({ title: 'Payroll approved — November 2026' })).toBe(1); expect(await AuditLog.countDocuments({ description: /^Payroll approved for November 2026: 244/ })).toBe(1);
    const run1 = await PayrollRun.findById(M).lean(); expect(run1.settingsSnapshot.unsettled).toBeUndefined(); expect(run1.settingsSnapshot.basis).toBe('working');
    expect(await OvertimeDecision.countDocuments({ date: /^2026-11/, status: 'Approved' })).toBe(0); expect(await OvertimeDecision.countDocuments({ payrollMonth: M, status: 'Added to Payroll' })).toBeGreaterThan(300);
  });

  it('keeps an approved record unchanged when attendance, salary, rules and people change', async () => {
    const hr = await as('hr'); const md = await as('management'); const id = 'MRG-EMP-001'; const before = (await hr.get(run())).body;
    await PayrollSettings.updateOne({ _id: 'default' }, { basis: 'calendar', round: 'up' }); await SalaryRecord.updateMany({}, { $inc: { gross: 1000 } }); await Employee.updateOne({ _id: id }, { name: 'New Name', department: 'HR' }); await Employee.updateOne({ _id: 'MRG-EMP-002' }, { status: 'Inactive' }); changed('attendance'); changed('payroll');
    const after = (await hr.get(run())).body; expect(after.rows).toEqual(before.rows); expect(after.totals).toEqual(before.totals); expect(after.missing.length).toBe(2);
    const one = (await hr.get(`/payroll/records/${M}/${id}`)).body; expect(one.record).toEqual(before.rows.find((r) => r.employee.id === id)); expect(one.policy.basis).toBe('working');
    expect(one.changed).toMatchObject({ corrected: 0 }); expect(one.changed.net).not.toBe(one.record.net); expect(one.changed.difference).toBeCloseTo(one.changed.net - one.record.net, 2);
    const slip = await hr.get(`/payroll/payslips/${M}/${id}`).expect(409); expect(code(slip)).toBe('NOT_PROCESSED');

    // The correction: amount from the server, next open month, only once
    expect(code(await hr.post(`/payroll/records/2026-12/${id}/correction`).expect(409))).toBe('WRONG_STATUS'); await md.post(`/payroll/records/${M}/${id}/correction`).expect(403);
    const twice = await Promise.all([1, 2].map(() => hr.post(`/payroll/records/${M}/${id}/correction`).send({ amount: 99999 }))); expect(twice.map((r) => r.status).sort()).toEqual([201, 409]);
    const made = twice.find((r) => r.status === 201).body; expect(made).toMatchObject({ month: '2026-12', type: 'Arrears / Correction', amount: one.changed.difference, status: 'Pending Approval', canApprove: false, locked: false });
    expect((await hr.get(`/payroll/records/${M}/${id}`)).body.changed.corrected).toBe(one.changed.difference);
    expect(code(await hr.post(`/payroll/adjustments/${made.id}/decide`).send({ status: 'Approved' }).expect(409))).toBe('SAME_PERSON');
    await PayrollSettings.updateOne({ _id: 'default' }, { basis: 'working', round: 'nearest' }); await SalaryRecord.updateMany({}, { $inc: { gross: -1000 } }); await Employee.updateOne({ _id: id }, { name: 'Arjun Menon', department: 'QC' }); await Employee.updateOne({ _id: 'MRG-EMP-002' }, { status: 'Active' }); changed('attendance'); changed('payroll');
  });

  it('locks salary, overtime and adjustments of an approved month', async () => {
    const hr = await as('hr'); const admin = await as('admin'); const salary = { type: 'Monthly Fixed Salary', templateId: 'TPL-STF', gross: 26000, daily: 0, hourly: 0, otEligible: true, otMultiplier: 1.5, paymentMethod: 'Cash', pf: true, esi: true, pt: true, status: 'Active', reason: 'Annual increment', effectiveFrom: M };
    expect(code(await hr.post('/payroll/salaries/MRG-EMP-001').send(salary).expect(409))).toBe('MONTH_LOCKED'); expect(code(await hr.post('/payroll/templates/TPL-STF/assign').send({ effectiveFrom: M }).expect(409))).toBe('MONTH_LOCKED');
    const { body: ot } = await hr.get('/payroll/overtime').query({ month: M }); expect(ot.locked).toBe(true); const pending = ot.rows.find((o) => o.status === 'Pending Review');
    expect(code(await hr.put(`/payroll/overtime/${pending.employee.id}/${pending.date}`).send({ status: 'Approved', hours: 0.5 }).expect(409))).toBe('MONTH_LOCKED'); expect(code(await hr.post('/payroll/overtime/approve').send({ month: M, items: [{ employeeId: pending.employee.id, date: pending.date }] }).expect(409))).toBe('MONTH_LOCKED');
    expect(code(await hr.post('/payroll/adjustments').send({ employeeId: 'MRG-EMP-001', month: M, type: 'Bonus', amount: 100, description: 'Late bonus', status: 'Draft' }).expect(409))).toBe('MONTH_LOCKED');
    const waiting = await PayrollAdjustment.findOne({ month: M, status: 'Pending Approval' }).lean();
    expect(code(await admin.post(`/payroll/adjustments/${waiting._id}/decide`).send({ status: 'Approved' }).expect(409))).toBe('MONTH_LOCKED'); expect(code(await hr.put(`/payroll/adjustments/${waiting._id}`).send({ month: '2026-12', type: 'Bonus', amount: 5, description: 'Moved', status: 'Draft' }).expect(409))).toBe('MONTH_LOCKED');
    expect(code(await hr.post(run('/exceptions')).send({ employeeIds: ['MRG-EMP-001'], remark: 'Checked again' }).expect(409))).toBe('MONTH_LOCKED');
  });

  it('is reversed only by a real Super Admin, and releases the overtime', async () => {
    const reason = { reason: 'Attendance of one line was wrong' };
    for (const who of [await as('hr'), await as('management'), await as('payroll'), await as('admin', { preview: 'Management' })]) await who.post(run('/reverse')).send(reason).expect(403);
    const admin = await as('admin'); await admin.post(run('/reverse')).send({ reason: 'short' }).expect(400);
    // The correction of MRG-EMP-001 (made above) was approved for December and December's record is approved too: paid once already, so no reversal.
    const id = 'MRG-EMP-001'; const fix = await PayrollAdjustment.findOne({ employeeId: id, type: 'Arrears / Correction', month: '2026-12' }).lean(); expect(fix.status).toBe('Pending Approval');
    await PayrollAdjustment.updateOne({ _id: fix._id }, { status: 'Approved' }); await PayrollRecord.create({ month: '2026-12', employeeId: id, snapshot: { net: 1 }, snapshotAt: new Date() });
    const refused = await admin.post(run('/reverse')).send(reason).expect(409); expect(code(refused)).toBe('CORRECTION_LOCKED'); expect(refused.body.error.message).toContain(`(${fix._id}, ${id})`); expect(await status()).toBe('Approved');
    await PayrollRecord.deleteOne({ month: '2026-12', employeeId: id }); changed('payroll');
    const december = async () => (await admin.get(`/payroll/records/2026-12/${id}`)).body.record; const withFix = await december();
    const all = await admin.post(run('/reverse')).send(reason).expect(200); expect(all.body.status).toBe('Under Review'); expect(all.body.run.approvedBy).toBeNull(); expect(all.body.totals.approved).toBe(0);
    // Otherwise the next approval would pay the new figures and December the difference once more.
    const after = await PayrollAdjustment.findById(fix._id).lean(); expect(after.status).toBe('Rejected'); expect(after.history.at(-1)).toMatchObject({ by: 'System Administrator', what: 'Rejected · approval of November 2026 was reversed' });
    expect(r2(withFix.net - (await december()).net)).toBeCloseTo(fix.amount, 0); expect(await AuditLog.countDocuments({ description: /reversed for November 2026.*· 1 correction for this month cancelled$/ })).toBe(1);
    expect(await PayrollRecord.countDocuments({ month: M })).toBe(0); expect(await OvertimeDecision.countDocuments({ $or: [{ payrollMonth: M }, { status: 'Added to Payroll' }] })).toBe(0); expect((await PayrollRun.findById(M).lean()).reversals).toMatchObject([{ reason: reason.reason, by: 'System Administrator' }]);
    expect(await OvertimeDecision.countDocuments({ date: /^2026-11/, status: 'Approved' })).toBeGreaterThan(300);
  });

  it('finishes an approval that was cut off half way, and ignores one that never happened', async () => {
    const admin = await as('admin'); const md = await as('management'); const before = (await admin.get(run())).body;
    // The server dies while the records are written: the first attempt to save them fails.
    const bulk = PayrollRecord.bulkWrite; PayrollRecord.bulkWrite = async (ops) => { await bulk.call(PayrollRecord, ops.slice(0, 100)); throw new Error('power cut'); };
    await md.post(run('/approve')).expect(500); PayrollRecord.bulkWrite = bulk;
    expect(await PayrollRecord.countDocuments({ month: M })).toBe(100); expect(await status()).toBe('Approved');
    changed('payroll'); const [a, b] = await Promise.all([admin.get(run()), admin.get('/payroll/dashboard').query({ month: M })]); // the next readers finish it, also at the same time
    expect(a.body.rows.map((r) => [r.employee.id, r.net, r.status])).toEqual(before.rows.map((r) => [r.employee.id, r.net, 'Approved'])); expect(b.body.totals).toEqual(a.body.totals); expect(await PayrollRecord.countDocuments({ month: M })).toBe(244); expect(await OvertimeDecision.countDocuments({ date: /^2026-11/, status: 'Approved' })).toBe(0);
    // The same for a reversal: the decision counts at once, the clean-up follows.
    const remove = PayrollRecord.deleteMany; PayrollRecord.deleteMany = async () => { throw new Error('power cut'); };
    await admin.post(run('/reverse')).send({ reason: 'Approved by mistake' }).expect(500); PayrollRecord.deleteMany = remove;
    expect(await PayrollRecord.countDocuments({ month: M })).toBe(244); const back = (await admin.get(run())).body; expect(back.status).toBe('Under Review'); expect(back.totals).toEqual({ ...before.totals, approved: 0 }); expect(await PayrollRecord.countDocuments({ month: M })).toBe(0);
    // Leftover records of another approval never count.
    await PayrollRecord.create({ month: M, employeeId: 'MRG-EMP-001', snapshot: { ...before.rows[0], net: 1, approvalId: 'gone' }, snapshotAt: new Date() }); expect((await admin.get(run())).body.rows[0].net).toBe(before.rows[0].net);
    await md.post(run('/approve')).expect(200); expect((await admin.get(run())).body.rows[0].net).toBe(before.rows[0].net);
  });

  it('issues payslips, processes and pays once', async () => {
    const hr = await as('hr'); const admin = await as('admin'); const payroll = await as('payroll');
    expect((await payroll.post(`/payroll/payslips/${M}`).send({ employeeId: 'MRG-EMP-001' }).expect(200)).body).toEqual({ generated: 1 }); expect((await payroll.post(`/payroll/payslips/${M}`).send({ employeeId: 'MRG-EMP-001' })).body).toEqual({ generated: 0 }); expect(await status()).toBe('Approved');
    const both = await Promise.all([hr.post(run('/process')), payroll.post(run('/process'))]); expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const done = (await hr.get(run())).body; expect(done.status).toBe('Processed'); expect(new Set(done.rows.map((r) => r.payslip.number)).size).toBe(244); expect(done.rows[0].payslip.number).toBe('PS-202611-001');
    expect(code(await admin.post(run('/reverse')).send({ reason: 'Too late for this' }).expect(409))).toBe('WRONG_STATUS');
    await hr.post(run('/pay')).send({ date: '2026-12-01', reference: 'abc' }).expect(400); await hr.post(run('/pay')).send({ date: '2027-01-05', reference: 'NEFT-1126' }).expect(400); await hr.post(run('/pay')).send({ date: '2026-10-01', reference: 'NEFT-1126' }).expect(400);
    const paid = await Promise.all([hr.post(run('/pay')).send({ date: '2026-12-01', reference: 'NEFT-1126' }), payroll.post(run('/pay')).send({ date: '2026-12-02', reference: 'OTHER-1' })]); expect(paid.map((r) => r.status).sort()).toEqual([200, 409]);
    const rows = (await hr.get(run())).body.rows; expect(new Set(rows.map((r) => r.payment.at)).size).toBe(1); expect(rows.every((r) => (r.paymentMethod === 'Cash' ? r.payment.reference === 'Cash' : /^(NEFT-1126|OTHER-1)\/\d{3}$/.test(r.payment.reference)))).toBe(true);
    expect(code(await admin.post(run('/reverse')).send({ reason: 'Paid already, try anyway' }).expect(409))).toBe('ALREADY_PAID');
    expect((await hr.get(`/payroll/payslips/${M}/MRG-EMP-001`).expect(200)).body).toMatchObject({ statutoryConfigured: false, period: { from: '2026-11-01', to: '2026-11-30' }, record: { status: 'Paid' } });
  });

  it('completes "Processed" when the last payslip is issued one by one', async () => {
    await PayrollRun.updateOne({ _id: '2026-10' }, { status: 'Approved' }); await PayrollRecord.updateMany({ month: '2026-10' }, { payment: null }); await PayrollRecord.updateMany({ month: '2026-10', employeeId: { $in: ['MRG-EMP-001', 'MRG-EMP-002'] } }, { payslip: null });
    const hr = await as('hr'); await hr.post('/payroll/payslips/2026-10').send({ employeeId: 'MRG-EMP-001' }).expect(200); expect((await PayrollRun.findById('2026-10').lean()).status).toBe('Approved');
    expect((await hr.post('/payroll/payslips/2026-10').send({}).expect(200)).body.generated).toBe(1); expect((await PayrollRun.findById('2026-10').lean()).status).toBe('Processed');
  });

  it('handles the current month and refuses future ones', async () => {
    const hr = await as('hr'); const admin = await as('admin');
    const two = await Promise.all([hr.post('/payroll/runs/2026-12/generate'), admin.post('/payroll/runs/2026-12/generate')]); expect(two.map((r) => r.status).sort()).toEqual([201, 409]); expect(code(two.find((r) => r.status === 409))).toBe('ALREADY_GENERATED');
    const { exceptions, rows } = (await hr.get('/payroll/runs/2026-12')).body; if (exceptions.length) await hr.post('/payroll/runs/2026-12/exceptions').send({ employeeIds: exceptions.map((e) => e.employeeId), remark: 'Checked with supervisor' }).expect(200);
    await hr.post('/payroll/runs/2026-12/submit').expect(200); expect(code(await admin.post('/payroll/runs/2026-12/approve').expect(409))).toBe('MONTH_NOT_COMPLETE'); expect(code(await admin.post(`/payroll/records/2026-12/${rows[0].employee.id}/approve`).expect(409))).toBe('MONTH_NOT_COMPLETE');
    for (const m of ['2027-01', '2020-01', '2026-13', 'soon']) { await hr.get(`/payroll/runs/${m}`).expect(400); await hr.post(`/payroll/runs/${m}/generate`).expect(400); }
  });

  it('reports inactive people who still have attendance to be paid (Q3)', async () => {
    const { leftOut } = (await (await as('hr')).get('/payroll/runs/2026-12')).body; expect(leftOut.length).toBeGreaterThan(0);
    const inactive = await Employee.find({ status: 'Inactive' }).distinct('_id'); expect(leftOut.every((e) => inactive.includes(e.id))).toBe(true);
  });
});

describe('department scope', () => {
  it('limits lists, totals and actions, and refuses company-wide steps', async () => {
    await RolePermission.updateOne({ _id: 'Department Manager' }, { $set: Object.fromEntries(['payroll', 'paySetup', 'payRun', 'payApprove', 'payslips', 'payReports', 'paySettings', 'attendance'].map((k) => [`modules.${k}`, 'edit'])) });
    const me = await as('manager'); const admin = await as('admin'); const all = (await admin.get('/payroll/runs/2026-12')).body; const mine = (await me.get('/payroll/runs/2026-12').expect(200)).body; const ours = all.rows.filter((r) => r.employee.department === 'PRD');
    expect(mine.rows).toEqual(ours); expect(mine.totals.net).toBeCloseTo(ours.reduce((s, r) => s + r.net, 0), 2); expect(mine.leftOut.concat(mine.missing).every((e) => e.department === 'PRD')).toBe(true); expect(JSON.stringify(mine.run.log)).not.toMatch(/₹\d/);
    const outsider = all.rows.find((r) => r.employee.department !== 'PRD').employee.id; const insider = ours[0].employee.id;
    const { body: dash } = await me.get('/payroll/dashboard').query({ month: M }).expect(200); expect(dash.departments.map((d) => d.code)).toEqual(['PRD']); expect(dash.totals.employees).toBeLessThan(120); expect(JSON.stringify(dash.activity)).not.toMatch(/₹\d/);
    for (const [method, path, body] of [['get', `/payroll/records/${M}/${outsider}`], ['get', `/payroll/salaries/${outsider}`], ['post', `/payroll/salaries/${outsider}/preview`, { type: 'Daily Wage', templateId: 'TPL-DLY', daily: 700, otMultiplier: 1.5 }], ['get', `/payroll/payslips/${M}/${outsider}`], ['post', `/payroll/records/2026-12/${outsider}/approve`], ['post', `/payroll/records/${M}/${outsider}/correction`],
      ['put', `/payroll/overtime/${outsider}/2026-12-05`, { status: 'Rejected', remarks: 'Not needed' }], ['post', '/payroll/overtime/approve', { month: '2026-12', items: [{ employeeId: outsider, date: '2026-12-05' }] }], ['post', '/payroll/adjustments', { employeeId: outsider, month: '2026-12', type: 'Bonus', amount: 5, description: 'Hello', status: 'Draft' }], ['post', '/payroll/runs/2026-12/exceptions', { employeeIds: [outsider], remark: 'Checked it' }], ['post', '/payroll/payslips/2026-11', { employeeId: outsider }]]) {
      const r = await me[method](path).send(body); expect([path, r.status]).toEqual([path, 404]); }
    for (const p of ['recalculate', 'submit', 'reopen', 'approve', 'process', 'generate']) await me.post(`/payroll/runs/2026-12/${p}`).expect(403);
    await me.put('/payroll/settings/salary').send({ round: 'up' }).expect(403); await me.put('/payroll/templates/TPL-STF').send({}).expect(403);
    await me.get(`/payroll/records/2026-12/${insider}`).expect(200);
    for (const [path, pick] of [['/payroll/salaries', (r) => r.employee.department], ['/payroll/overtime?month=2026-12', (r) => r.employee.department], ['/payroll/adjustments', (r) => r.employee.department], [`/payroll/payslips?month=${M}`, (r) => r.employee.department], ['/payroll/reports/emp?month=2026-11', (r) => r.department === 'Production' && 'PRD'], ['/payroll/reports/adv?month=2026-11', (r) => r.department === 'Production' && 'PRD'], ['/payroll/reports/dept?month=2026-11&department=HR', (r) => r.key]]) { const { body } = await me.get(path).expect(200); expect([path, [...new Set(body.rows.map(pick))].filter((x) => x !== 'PRD')]).toEqual([path, []]); }
    await me.get(`/payroll/reports/emp?employeeId=${outsider}`).expect(404);
    const foreign = await PayrollAdjustment.findOne({ status: 'Pending Approval', employeeId: { $nin: await Employee.find({ department: 'PRD' }).distinct('_id') } }).lean(); if (foreign) await me.post(`/payroll/adjustments/${foreign._id}/decide`).send({ status: 'Rejected' }).expect(404);
    expect((await me.post('/payroll/templates/TPL-SUP/assign').send({ effectiveFrom: '2027-01' }).expect(200)).body.assigned).toBeGreaterThan(0); const assigned = await SalaryRecord.find({ reason: 'Template assigned: Supervisor' }).distinct('employeeId'); expect(await Employee.countDocuments({ _id: { $in: assigned }, department: { $ne: 'PRD' } })).toBe(0);
  });
});
