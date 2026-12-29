/** Who may call which payroll endpoint. Every endpoint is tried by every demo login. */
import { describe, expect, it } from 'vitest';
import { PayrollAdjustment } from '../src/models/index.js';
import { anonymous, as, useDatabase } from './helpers.js';

useDatabase();
const M = '2026-11'; const id = 'MRG-EMP-001';
const ROLES = ['admin', 'hr', 'payroll', 'management', 'manager', 'viewer'];
// Bodies are empty or invalid on purpose: a permitted role gets past the access check (200, 400, 404 or 409), others get 403.
const CASES = [
  ['get', '/payroll/months', 'admin hr payroll management'],
  ['get', `/payroll/dashboard?month=${M}`, 'admin hr payroll management'],
  ['get', '/payroll/templates', 'admin hr payroll'], ['post', '/payroll/templates', 'admin hr'], ['put', '/payroll/templates/TPL-STF', 'admin hr'], ['post', '/payroll/templates/preview', 'admin hr payroll'], ['post', '/payroll/templates/TPL-STF/assign', 'admin hr'],
  ['get', '/payroll/salaries', 'admin hr payroll'], ['get', `/payroll/salaries/${id}`, 'admin hr payroll'], ['post', `/payroll/salaries/${id}`, 'admin hr'], ['post', `/payroll/salaries/${id}/preview`, 'admin hr payroll'],
  ['get', `/payroll/runs/${M}`, 'admin hr payroll management'],
  ['get', `/payroll/records/${M}/${id}`, 'admin hr payroll management'],
  ['get', `/payroll/overtime?month=${M}`, 'admin hr payroll management'], ['put', `/payroll/overtime/${id}/2026-11-03`, 'admin hr payroll'], ['post', '/payroll/overtime/approve', 'admin hr payroll'],
  ['get', '/payroll/adjustments', 'admin hr payroll management'], ['post', '/payroll/adjustments', 'admin hr payroll'], ['put', '/payroll/adjustments/none', 'admin hr payroll'], ['post', '/payroll/adjustments/none/decide', 'admin hr payroll'],
  ['get', '/payroll/payslips?month=2026-10', 'admin hr payroll'], ['get', `/payroll/payslips/2026-10/${id}`, 'admin hr payroll'], ['post', `/payroll/payslips/2026-10/${id}/downloaded`, 'admin hr payroll'], ['post', `/payroll/payslips/${M}`, 'admin hr payroll'],
  ...['summary', 'emp', 'dept', 'attded', 'ot', 'lop', 'adv', 'loan', 'net', 'paystat'].map((r) => ['get', `/payroll/reports/${r}?month=${M}`, 'admin hr payroll management']),
  ['get', '/payroll/settings', 'admin hr payroll'], ...['period', 'attendance', 'overtime', 'salary', 'statutory'].map((s) => ['put', `/payroll/settings/${s}`, 'admin payroll']),
  // The runs of October are paid, so these answer 409 (or 400) and change nothing.
  ...['generate', 'recalculate', 'submit', 'reopen', 'pay'].map((a) => ['post', `/payroll/runs/2026-10/${a}`, 'admin hr payroll']), ['post', '/payroll/runs/2026-10/process', 'admin hr payroll'], ['post', '/payroll/runs/2026-10/approve', 'admin management'], ['post', '/payroll/runs/2026-10/reverse', 'admin'],
  ['post', '/payroll/runs/2026-10/exceptions', 'admin hr'], ['post', `/payroll/records/2026-10/${id}/approve`, 'admin management'], ['post', `/payroll/records/${M}/${id}/correction`, 'admin hr payroll'],
];

describe('payroll access', () => {
  it.each(CASES)('%s %s is for %s', async (method, path, allowed) => {
    expect((await anonymous()[method](`/api${path}`).send({})).status).toBe(401);
    for (const role of ROLES) {
      const res = await (await as(role))[method](path).send(method === 'get' ? undefined : {}); const ok = allowed.split(' ').includes(role);
      if (ok) { expect([role, res.status]).not.toEqual([role, 403]); expect(res.status).toBeLessThan(method === 'get' ? 300 : 500); } else expect([role, res.status]).toEqual([role, 403]);
    }
  });

  it('follows the previewed role, not the real one', async () => {
    const preview = await as('admin', { preview: 'Management' }); await preview.get('/payroll/salaries').expect(403); await preview.get('/payroll/payslips').expect(403); await preview.get(`/payroll/runs/${M}`).expect(200); await preview.post(`/payroll/runs/${M}/recalculate`).expect(403);
    await (await as('admin', { preview: 'Read-only User' })).get('/payroll/months').expect(403);
  });

  it('never lets a preview hide who created an adjustment (Q4)', async () => {
    const admin = await as('admin'); const preview = await as('admin', { preview: 'Payroll Admin' });
    const { body: a } = await admin.post('/payroll/adjustments').send({ employeeId: id, month: M, type: 'Bonus', amount: 100, description: 'Test bonus', status: 'Pending Approval' }).expect(201);
    expect((await preview.post(`/payroll/adjustments/${a.id}/decide`).send({ status: 'Approved' }).expect(409)).body.error.code).toBe('SAME_PERSON');
    // The last editor counts as well as the creator, and a shared name does not matter.
    const hr = await as('hr'); await hr.put(`/payroll/adjustments/${a.id}`).send({ month: M, type: 'Bonus', amount: 120, description: 'Test bonus', status: 'Pending Approval' }).expect(200);
    for (const who of [admin, hr]) expect((await who.post(`/payroll/adjustments/${a.id}/decide`).send({ status: 'Approved' }).expect(409)).body.error.code).toBe('SAME_PERSON');
    await PayrollAdjustment.updateOne({ _id: a.id }, { createdBy: 'Payroll Administrator' });
    expect((await (await as('payroll')).post(`/payroll/adjustments/${a.id}/decide`).send({ status: 'Approved' }).expect(200)).body.status).toBe('Approved');
    const { body: b } = await admin.post('/payroll/adjustments').send({ employeeId: id, month: M, type: 'Bonus', amount: 100, description: 'Second bonus', status: 'Draft' }).expect(201);
    expect((await admin.post(`/payroll/adjustments/${b.id}/decide`).send({ status: 'Rejected' }).expect(200)).body.status).toBe('Rejected'); // rejecting your own is allowed
  });
});
