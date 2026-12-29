import { describe, expect, it } from 'vitest';
import { fromFactory } from '@mrg/shared';
import { anonymous, as, golden, TODAY, useDatabase } from './helpers.js';
import { AuditLog, Employee, RolePermission } from '../src/models/index.js';
import { config } from '../src/core/config.js';
import { seedAudit } from '../src/features/audit/seed.js';

useDatabase({ seed: 'core' });
const dayZero = fromFactory(golden('system').dayOfAbs0).getTime();

describe('audit log', () => {
  it('seeds the ten sample entries of the prototype', async () => {
    await seedAudit({ today: TODAY });
    const mine = (await AuditLog.find().sort('-at').lean()).map((a) => [a.user, a.action, a.module, a.description, a.at.getTime(), a.ip]);
    const theirs = golden('system').audit.filter((a) => /^AUD-1/.test(a.id)).map((a) => [a.user, a.action, a.module, a.desc, dayZero + a.at * 60_000, a.ip]);
    expect(mine).toHaveLength(10); expect(mine).toEqual(theirs);
  });
  it('is for Super Admin and HR only', async () => {
    await anonymous().get('/api/audit').expect(401);
    for (const who of ['management', 'manager', 'viewer', 'payroll']) await (await as(who)).get('/audit').expect(403);
    await (await as('hr')).get('/audit').expect(200); await (await as('admin', { preview: 'Management' })).get('/audit').expect(403);
  });
  it('filters by day, module, user and text, newest first', async () => {
    const hr = await as('hr'); const get = async (q = '') => (await hr.get(`/audit${q}`).expect(200)).body;
    const all = await get(); expect(all.rows).toHaveLength(10); expect(all.truncated).toBe(false); expect(all.users).toHaveLength(3); expect(all.modules).toEqual([...all.modules].sort());
    expect(Object.keys(all.rows[0]).sort()).toEqual(['action', 'at', 'description', 'id', 'ip', 'module', 'role', 'user']); expect([...all.rows].sort((a, b) => (a.at < b.at ? 1 : -1))).toEqual(all.rows);
    expect((await get(`?from=${TODAY}`)).rows).toHaveLength(2); expect((await get('?from=2026-12-28&to=2026-12-28')).rows).toHaveLength(3);
    expect((await get('?module=Authentication')).rows).toHaveLength(3); expect((await get('?user=System%20Administrator&q=LOGIN')).rows).toHaveLength(2);
    expect((await get('?q=.*')).rows).toHaveLength(0); expect((await get('?q=(Excel)')).rows).toHaveLength(1);
    await hr.get('/audit?from=yesterday').expect(400);
  });
  it('shows a department-limited user nothing about other departments', async () => {
    const mine = (await Employee.find({ department: 'PRD' }).sort('_id').lean()).map((e) => e._id); const other = (await Employee.findOne({ department: { $ne: 'PRD' } }).lean())._id;
    const add = (description, extra) => AuditLog.create({ user: 'Someone', action: 'Test', module: 'Scope', description, at: new Date('2026-12-29T09:00:00Z'), ...extra });
    await add(`own ${mine[0]}`); await add(`two ${mine[0]}, ${mine[1]}`); await add(`other ${other}`); await add(`mixed ${mine[0]} and ${other}`); await add(`longer ${mine[0]}9`); await add('whole company'); await add(`did ${other}`, { userId: 'U-004', user: 'The Manager' });
    await RolePermission.updateOne({ _id: 'Department Manager' }, { 'modules.audit': 'view' });
    try {
      const manager = await as('manager'); const get = async (q) => (await manager.get('/audit').query(q).expect(200)).body; const words = (b) => b.rows.map((r) => r.description.split(' ')[0]).sort();
      const scoped = await get({ module: 'Scope' }); expect(words(scoped)).toEqual(['did', 'own', 'two']); expect(scoped.users).toEqual(expect.arrayContaining(['Someone', 'The Manager']));
      expect(words(await get({ module: 'Scope', q: 'mixed' }))).toEqual([]); expect(words(await get({ module: 'Scope', q: 'TWO' }))).toEqual(['two']);
      expect(words(await (async () => (await (await as('admin')).get('/audit').query({ module: 'Scope' })).body)())).toHaveLength(7);
    } finally { await RolePermission.updateOne({ _id: 'Department Manager' }, { 'modules.audit': 'none' }); }
  });
  it('says when there are more than 5,000 entries', async () => {
    await AuditLog.insertMany(Array.from({ length: 5000 }, () => ({ user: 'Robot', action: 'Test', module: 'Bulk', description: 'x', at: new Date() })));
    const { body } = await (await as('admin')).get('/audit'); expect([body.rows.length, body.truncated]).toEqual([5000, true]);
    expect((await (await as('admin')).get('/audit?module=Bulk')).body.truncated).toBe(false);
  });
  it('records exports for roles that may export', async () => {
    const send = async (who, module, extra) => (await (await as(who)).post('/audit/exports').send({ module, title: 'Late Arrivals', format: 'xlsx', ...extra })).status;
    expect(await send('manager', 'Reports')).toBe(200); expect((await AuditLog.findOne().sort('-_id').lean())).toMatchObject({ action: 'Export', module: 'Reports', description: 'Exported Late Arrivals (XLSX)', userId: 'U-004' });
    expect(await send('manager', 'Payroll Reports')).toBe(403); expect(await send('viewer', 'Reports')).toBe(403); expect(await send('payroll', 'Reports')).toBe(403); expect(await send('payroll', 'Payroll Reports')).toBe(200);
    expect(await send('admin', 'Employees')).toBe(400); expect(await send('admin', 'Reports', { format: 'exe' })).toBe(400); expect(await send('admin', 'Reports', { title: ' ' })).toBe(400);
  });
  it('stays available outside demo mode', async () => { config.demoMode = false; try { await (await as('hr')).get('/audit').expect(200); } finally { config.demoMode = true; } });
});
