import { describe, expect, it } from 'vitest';
import { useDatabase, anonymous, as, TODAY } from './helpers.js';
import { AuditLog, RolePermission } from '../src/models/index.js';
import { getDayRecords, getPunches } from '../src/features/attendance/service.js';

useDatabase({ seed: 'core' });
const rows = async (who = 'admin') => (await (await as(who)).get('/areas').expect(200)).body.rows;

describe('areas', () => {
  it.each([['get', '/areas'], ['post', '/areas'], ['put', '/areas/AR-01']])('%s %s checks the role', async (method, url) => {
    expect((await anonymous()[method](`/api${url}`)).status).toBe(401);
    for (const who of ['payroll', 'manager', 'viewer']) expect((await (await as(who))[method](url)).status, who).toBe(403);
    for (const who of ['hr', 'management']) expect((await (await as(who))[method](url)).status, who).toBe(method === 'get' ? 200 : 403);
  });
  it('counts people, punches and machines per area', async () => {
    const list = await rows('hr'); expect(list.map((a) => a.id)).toEqual(['AR-01', 'AR-02', 'AR-03', 'AR-04', 'AR-05', 'AR-06']);
    expect(list[0]).toMatchObject({ name: 'Main Entrance', floor: 'Ground Floor', zone: 'Premises gate', active: true }); expect(list[0].machines.map((m) => [m.id, m.status])).toEqual([['MRG-001', 'Online'], ['MRG-006', 'Online']]);
    const punches = await getPunches({ from: TODAY, to: TODAY }); const inside = (await getDayRecords({ from: TODAY, to: TODAY })).filter((r) => r.state === 'inside');
    expect(list.reduce((n, a) => n + a.punchesToday, 0)).toBe(punches.length); expect(list.reduce((n, a) => n + a.insideNow, 0)).toBe(inside.length); expect(inside).toHaveLength(176);
    expect(list[0].employeesToday).toBe(new Set(punches.filter((p) => ['MRG-001', 'MRG-006'].includes(p.machineId)).map((p) => p.employeeId)).size);
  });
  it('counts only the own department for a department role', async () => {
    await RolePermission.updateOne({ _id: 'Department Manager' }, { 'modules.areas': 'view' });
    const list = await rows('manager'); const inside = (await getDayRecords({ from: TODAY, to: TODAY, department: 'PRD' })).filter((r) => r.state === 'inside').length;
    expect(list.reduce((n, a) => n + a.insideNow, 0)).toBe(inside); expect(list.reduce((n, a) => n + a.punchesToday, 0)).toBe((await getPunches({ from: TODAY, to: TODAY, department: 'PRD' })).length);
  });
  it('adds and edits, and refuses empty or repeated names', async () => {
    const c = await as('admin'); const { body } = await c.post('/areas').send({ name: ' Canteen ', floor: 'Ground', zone: 'Internal' }).expect(201);
    expect(body).toEqual({ id: 'AR-07', name: 'Canteen', floor: 'Ground', zone: 'Internal', active: true, machines: [], insideNow: 0, punchesToday: 0, employeesToday: 0 });
    expect((await c.post('/areas').send({ zone: 'x' })).body.error.fields).toEqual({ name: 'Area name is required', zone: 'Select a zone type' });
    const twice = await c.post('/areas').send({ name: 'WAREHOUSE', zone: 'Internal' }); expect([twice.status, twice.body.error.fields]).toEqual([409, { name: 'Area already exists' }]);
    expect((await c.put('/areas/AR-07').send({ name: 'canteen', zone: 'Premises gate' }).expect(200)).body).toMatchObject({ name: 'canteen', floor: '', zone: 'Premises gate' });
    expect((await c.put('/areas/AR-07').send({ name: 'Warehouse', zone: 'Internal' })).status).toBe(409); await c.put('/areas/AR-99').send({ name: 'n', zone: 'Internal' }).expect(404);
    expect((await AuditLog.find({ module: 'Areas' }).sort('_id').lean()).map((a) => [a.action, a.description])).toEqual([['Create', 'Area added: Canteen'], ['Update', 'Area updated: canteen']]);
  });
});
