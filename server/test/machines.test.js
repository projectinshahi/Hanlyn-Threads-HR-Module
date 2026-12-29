import { describe, expect, it } from 'vitest';
import { fromFactory } from '@mrg/shared';
import { useDatabase, anonymous, as, golden, TODAY } from './helpers.js';
import { AuditLog, Employee, Machine, Notification, PunchEvent, RolePermission } from '../src/models/index.js';
import { getPunches } from '../src/features/attendance/service.js';

useDatabase();
const at = (minute) => fromFactory(TODAY, minute);
const lastAudit = async () => (await AuditLog.findOne({ module: 'Machines' }).sort('-_id').lean()).description;
const NEW = { id: 'mrg-008', name: 'Canteen', serial: 'ZK-1', location: 'Canteen Door', areaId: 'AR-02', floor: '', type: 'RFID Card', role: 'Internal', direction: 'General Punch', apiDeviceId: 'DEV-8', connection: 'Online' };

describe('access', () => {
  const calls = [['get', '/machines'], ['get', '/machines/MRG-001'], ['post', '/machines'], ['put', '/machines/MRG-001'], ['patch', '/machines/MRG-001/enabled'], ['post', '/machines/MRG-004/reconnect']];
  it.each(calls)('%s %s', async (method, url) => {
    expect((await anonymous()[method](`/api${url}`)).status).toBe(401);
    for (const who of ['payroll', 'manager', 'viewer']) expect((await (await as(who))[method](url)).status, who).toBe(403);
    for (const who of ['hr', 'management']) expect((await (await as(who))[method](url)).status, who).toBe(method === 'get' ? 200 : 403);
    expect((await (await as('admin', { preview: 'HR Manager' }))[method](url)).status).toBe(method === 'get' ? 200 : 403);
  });
});

describe('list and detail', () => {
  it('lists every machine with its displayed status and punches today', async () => {
    const { rows } = (await (await as('hr')).get('/machines').expect(200)).body;
    expect(rows.map((m) => [m.id, m.status, m.connection])).toEqual([['MRG-001', 'Online', 'Online'], ['MRG-002', 'Online', 'Online'], ['MRG-003', 'Online', 'Online'], ['MRG-004', 'Sync Error', 'Sync Error'], ['MRG-005', 'Offline', 'Offline'], ['MRG-006', 'Online', 'Online'], ['MRG-007', 'Online', 'Online']]);
    const until = { 'MRG-004': 892, 'MRG-005': 680 }; // events: [id, employee, machine, date, minute, state]
    for (const m of rows) {
      const all = golden('master').events.filter(([, , id, d, t]) => id === m.id && d === TODAY && t <= (until[id] ?? 940)); const repeats = all.filter(([, e, id, , t, s], i) => all.some((x, j) => j !== i && x[1] === e && x[2] === id && x[5] === s && t - x[4] <= 1 && t - x[4] > 0));
      expect(m.punchesToday, m.id).toBe(all.length - repeats.length);
    }
    expect(JSON.stringify(rows)).not.toMatch(/adapter|errorLog/);
  });
  it('shows punches newest first, errors, waiting punches and sync history', async () => {
    const b = (await (await as('management')).get('/machines/MRG-004').expect(200)).body;
    expect(b.punches.length).toBeGreaterThan(10); expect(b.punches.map((p) => p.minute)).toEqual(b.punches.map((p) => p.minute).sort((x, y) => y - x));
    expect(b.punches[0].employee).toEqual({ id: expect.any(String), name: expect.any(String), department: expect.any(String), designation: expect.any(String), category: expect.any(String) });
    expect(b.stats.waiting).toBe(golden('master').events.filter(([, , id, d, t]) => id === 'MRG-004' && d === TODAY && t > 892 && t <= 940).length);
    expect(b.errors.map((e) => e.code)).toEqual(['HTTP 504', 'ETIMEDOUT', 'ETIMEDOUT']);
    expect(b.syncs).toHaveLength(40); expect(b.syncs[0]).toMatchObject({ id: 'SYN-4159', records: 0, status: 'Failed' });
    expect((await (await as('hr')).get('/machines/MRG-005')).body.syncs[0].status).toBe('Skipped');
    await (await as('hr')).get('/machines/MRG-999').expect(404);
  });
  it('limits a department role to its own people', async () => {
    await RolePermission.updateOne({ _id: 'Department Manager' }, { 'modules.machines': 'view' });
    const c = await as('manager'); const b = (await c.get('/machines/MRG-001').expect(200)).body; const all = (await (await as('admin')).get('/machines/MRG-001')).body;
    expect(b.punches.length).toBeGreaterThan(0); expect(b.punches.length).toBeLessThan(all.punches.length); expect(b.punches.every((p) => p.employee.department === 'PRD')).toBe(true);
    expect(b.stats).toEqual({ punchesToday: b.punches.filter((p) => !p.duplicate).length, employeesToday: new Set(b.punches.map((p) => p.employeeId)).size, waiting: null });
    expect((await c.get('/machines')).body.rows[0].punchesToday).toBe(b.stats.punchesToday);
    await RolePermission.updateOne({ _id: 'Department Manager' }, { 'modules.machines': 'none' });
  });
});

describe('changes', () => {
  it('adds a machine', async () => {
    const c = await as('admin'); const { body } = await c.post('/machines').send(NEW).expect(201);
    expect(body).toMatchObject({ id: 'MRG-008', status: 'Online', enabled: true, backlog: false, floor: '' }); expect(await lastAudit()).toBe('Machine added: MRG-008 Canteen');
    expect(await Machine.findById('MRG-008').lean()).toMatchObject({ adapter: 'simulator', lastSyncedAt: at(940) });
  });
  it('checks every field, with the prototype’s messages', async () => {
    const c = await as('admin'); const send = async (b) => { const r = await c.post('/machines').send(b); return [r.status, r.body.error.fields]; };
    expect(await send({})).toEqual([400, { id: 'Use the format MRG-008', name: 'Machine name is required', serial: 'Serial number is required', location: 'Location is required', areaId: 'Select an area', type: 'Select a machine type', role: 'Select a role', direction: 'Select a direction', apiDeviceId: 'API Device ID is required', connection: 'Select a status' }]);
    expect(await send({ ...NEW, id: 'M-1', name: '  ' })).toEqual([400, { id: 'Use the format MRG-008', name: 'Machine name is required' }]);
    expect(await send({ ...NEW, id: 'MRG-009', serial: 'x', apiDeviceId: 'y', areaId: 'AR-99' })).toEqual([400, { areaId: 'Select an area' }]);
    expect(await send(NEW)).toEqual([409, { id: 'This Machine ID already exists', serial: 'Serial number already registered', apiDeviceId: 'API Device ID already mapped to another machine' }]);
    expect((await send({ ...NEW, id: 'MRG-009', connection: 'Sync Pending' }))[1]).toEqual({ connection: 'Select a status' });
    const own = { ...NEW, id: 'MRG-008' };
    await c.put('/machines/MRG-008').send(own).expect(200); // its own numbers are not duplicates
    expect((await c.put('/machines/MRG-008').send({ ...own, id: 'MRG-010' })).body.error.fields).toEqual({ id: 'The machine ID cannot be changed' });
    expect((await c.put('/machines/MRG-008').send({ ...own, serial: 'ZK-SF460-21A0471' })).status).toBe(409);
    await c.put('/machines/MRG-999').send(own).expect(404); await c.patch('/machines/MRG-999/enabled').send({ enabled: true }).expect(404); await c.patch('/machines/MRG-008/enabled').send({}).expect(400);
  });
  it('recalculates directions after an edit and says what changed', async () => {
    const c = await as('admin'); const m = (await c.get('/machines/MRG-006')).body.machine;
    await c.put('/machines/MRG-006').send({ ...m, direction: 'OUT', areaId: 'AR-02' }).expect(200);
    expect(await lastAudit()).toBe('Machine configuration changed: MRG-006 (dir → OUT, area → AR-02)');
    expect((await getPunches({ from: TODAY, to: TODAY, machineIds: ['MRG-006'] })).every((p) => p.direction === 'OUT')).toBe(true);
    await c.put('/machines/MRG-006').send(m).expect(200); const before = await AuditLog.countDocuments(); await c.put('/machines/MRG-006').send(m).expect(200);
    expect(await lastAudit()).toBe('Machine configuration changed: MRG-006'); expect(await AuditLog.countDocuments()).toBe(before + 1);
  });
  it('disables, enables and reconnects', async () => {
    const c = await as('admin'); const set = async (enabled) => (await c.patch('/machines/MRG-003/enabled').send({ enabled }).expect(200)).body;
    expect((await set(false)).status).toBe('Disabled'); expect(await lastAudit()).toBe('Machine disabled: MRG-003'); expect((await c.post('/machines/MRG-003/reconnect')).status).toBe(409);
    expect(await set(true)).toMatchObject({ status: 'Sync Pending', backlog: true });
    const again = await AuditLog.countDocuments(); await set(true); expect(await AuditLog.countDocuments()).toBe(again);
    expect((await c.post('/machines/MRG-001/reconnect')).status).toBe(409);
    expect((await c.post('/machines/MRG-004/reconnect').expect(200)).body).toMatchObject({ status: 'Sync Pending', lastSyncedAt: at(892).toISOString() });
    expect(await Notification.findOne({ title: 'Warehouse reconnected' }).lean()).toMatchObject({ link: '/integration', module: 'integration' });
  });
  it('leaves punches already received with the person they were matched to', async () => {
    const p = await PunchEvent.findOne({ machineId: 'MRG-001', employeeId: { $ne: null } }).lean(); await Employee.updateOne({ _id: p.employeeId }, { deviceUserId: '999001' });
    await (await as('admin')).post('/integration/sync').expect(200); expect((await PunchEvent.findById(p._id).lean()).employeeId).toBe(p.employeeId);
  });
});
