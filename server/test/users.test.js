import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultPermissions } from '@mrg/shared';
import { anonymous, as, useDatabase } from './helpers.js';
import { AuditLog, RolePermission, User } from '../src/models/index.js';

useDatabase({ seed: 'core' });
const person = (o = {}) => ({ name: 'Test User', email: 'test.user@mrgarments.com', role: 'Read-only User', department: '', areas: [], status: 'Active', password: 'Temp@1234', ...o });
const bodyOf = (u, o) => ({ name: u.name, email: u.email, role: u.role, department: u.department, areas: u.areas, status: u.status, ...o });
const lastAudit = async () => (await AuditLog.findOne().sort('-_id').lean()).description;
const version = async (id) => (await User.findById(id).lean()).tokenVersion;
let before;
beforeEach(async () => { before = await User.find().select('+passwordHash').lean(); });
afterEach(async () => { await User.deleteMany({}); await User.insertMany(before); await RolePermission.deleteMany({}); await RolePermission.insertMany(Object.entries(defaultPermissions()).map(([_id, modules]) => ({ _id, modules }))); });
const allowUsers = (role) => RolePermission.updateOne({ _id: role }, { $set: { 'modules.users': 'edit' } });

describe('access', () => {
  const calls = [['get', '/users'], ['post', '/users'], ['put', '/users/U-005'], ['patch', '/users/U-005/status'], ['post', '/users/U-005/reset-password'], ['get', '/permissions'], ['patch', '/permissions'], ['post', '/permissions/reset']];
  it.each(['hr', 'management', 'manager', 'viewer', 'payroll'])('%s may use none of the endpoints', async (who) => {
    const c = await as(who); for (const [m, url] of calls) expect((await c[m](url).send({})).status, `${m} ${url}`).toBe(403);
  });
  it('nobody without a session', async () => { for (const [m, url] of calls) expect((await anonymous()[m](`/api${url}`)).status).toBe(401); });
  it('a preview of a role without the permission is refused; view alone cannot change', async () => {
    const p = await as('admin', { preview: 'HR Manager' }); for (const [m, url] of calls) expect((await p[m](url).send({})).status).toBe(403);
    await RolePermission.updateOne({ _id: 'HR Manager' }, { $set: { 'modules.users': 'view' } });
    const hr = await as('hr'); await hr.get('/users').expect(200); await hr.get('/permissions').expect(200); for (const [m, url] of calls.filter(([m]) => m !== 'get')) expect((await hr[m](url).send({})).status).toBe(403);
  });
});

describe('users', () => {
  it('lists without secrets', async () => {
    const res = await (await as('admin')).get('/users').expect(200);
    expect(res.body.rows).toHaveLength(6); expect(Object.keys(res.body.rows[0]).sort()).toEqual(['areas', 'department', 'email', 'id', 'lastLoginAt', 'mustChangePassword', 'name', 'role', 'status']);
  });
  it('creates a user who must replace the temporary password', async () => {
    const admin = await as('admin'); const res = await admin.post('/users').send(person({ email: 'Test.User@MRgarments.com', areas: ['AR-01', 'AR-01'] })).expect(201);
    expect(res.body).toMatchObject({ id: expect.stringMatching(/^U-\d{3}$/), email: 'test.user@mrgarments.com', department: null, areas: ['AR-01'], mustChangePassword: true, lastLoginAt: null });
    expect(await lastAudit()).toBe('User created: test.user@mrgarments.com (Read-only User)');
    const again = await admin.post('/users').send(person({ email: 'TEST.user@mrgarments.com' }));
    expect([again.status, again.body.error.code, again.body.error.fields]).toEqual([409, 'DUPLICATE', { email: 'A user with this email exists' }]);
  });
  it('explains every wrong field', async () => {
    const admin = await as('admin'); const fields = async (o) => (await admin.post('/users').send(person(o)).expect(400)).body.error.fields;
    expect(await fields({ name: ' A ', email: 'x', password: 'weak' })).toEqual({ name: 'Enter the full name', email: 'Enter a valid email', password: 'Min 8 characters with a number and a symbol' });
    expect(await fields({ role: 'Department Manager' })).toEqual({ department: 'Department Managers need an assigned department' });
    expect(await fields({ department: 'XX' })).toHaveProperty('department'); expect(await fields({ areas: ['AR-99'] })).toHaveProperty('areas'); expect(await fields({ role: 'Owner' })).toHaveProperty('role');
  });
  it('ends sessions when role, department or status change, not for other edits', async () => {
    const admin = await as('admin'); const u = await User.findById('U-005').lean(); const put = (o) => admin.put('/users/U-005').send(bodyOf(u, o)).expect(200);
    await put({ name: 'Auditor Two' }); expect(await version('U-005')).toBe(0);
    await put({ role: 'Management' }); expect(await version('U-005')).toBe(1); expect(await lastAudit()).toBe('User updated: viewer@mrgarments.com (role Read-only User → Management)');
    await put({ role: 'Management', department: 'HR' }); expect(await version('U-005')).toBe(2);
    await put({ role: 'Management', department: 'HR', status: 'Inactive' }); expect(await version('U-005')).toBe(3);
    await admin.put('/users/U-999').send(bodyOf(u)).expect(404);
    expect((await admin.put('/users/U-005').send(bodyOf(u, { email: 'hr@mrgarments.com' }))).status).toBe(409);
  });
  it('activates and deactivates, but never yourself', async () => {
    const admin = await as('admin'); const viewer = await as('viewer');
    expect((await admin.patch('/users/U-005/status').send({ status: 'Inactive' }).expect(200)).body.status).toBe('Inactive'); expect(await lastAudit()).toBe('User deactivated: viewer@mrgarments.com');
    await viewer.get('/bootstrap').expect(401);
    await admin.patch('/users/U-005/status').send({ status: 'Active' }).expect(200); await viewer.get('/bootstrap').expect(401);
    expect((await admin.patch('/users/U-001/status').send({ status: 'Inactive' }).expect(409)).body.error.code).toBe('SELF');
    await admin.patch('/users/U-005/status').send({ status: 'Gone' }).expect(400);
  });
  it('resets to a random password that works once', async () => {
    const admin = await as('admin'); const viewer = await as('viewer');
    const a = (await admin.post('/users/U-005/reset-password').expect(200)).body.temporaryPassword; await viewer.get('/bootstrap').expect(401);
    const b = (await admin.post('/users/U-005/reset-password').expect(200)).body.temporaryPassword;
    expect(a).not.toBe(b); expect(b).toMatch(/^(?=.*\d)(?=.*[^A-Za-z0-9]).{12,}$/); expect(await lastAudit()).toBe('Password reset for viewer@mrgarments.com');
    await anonymous().post('/api/auth/login').send({ email: 'viewer', password: a }).expect(401);
    expect((await anonymous().post('/api/auth/login').send({ email: 'viewer', password: b }).expect(200)).body.user.mustChangePassword).toBe(true);
    expect((await admin.post('/users/U-001/reset-password').expect(409)).body.error.code).toBe('SELF');
    await admin.post('/users/U-999/reset-password').expect(404);
  });
});

describe('the last active Super Admin', () => {
  const second = (o) => User.create({ _id: 'U-090', name: 'Second Admin', email: 'second@mrgarments.com', role: 'Super Admin', passwordHash: 'x', ...o });
  const code = (r) => [r.status, r.body.error?.code];
  it('cannot be demoted or deactivated, not even by itself', async () => {
    await second({ status: 'Inactive' }); // an inactive one does not count
    const admin = await as('admin'); const u = await User.findById('U-001').lean();
    expect(code(await admin.put('/users/U-001').send(bodyOf(u, { role: 'HR Manager' })))).toEqual([409, 'LAST_ADMIN']);
    expect(code(await admin.put('/users/U-001').send(bodyOf(u, { status: 'Inactive' })))).toEqual([409, 'LAST_ADMIN']);
    await allowUsers('HR Manager'); expect(code(await (await as('hr')).patch('/users/U-001/status').send({ status: 'Inactive' }))).toEqual([409, 'LAST_ADMIN']);
    await admin.put('/users/U-001').send(bodyOf(u, { name: 'Renamed Admin' })).expect(200);
  });
  it('may step down when another one is active', async () => {
    await second(); const u = await User.findById('U-001').lean(); const admin = await as('admin');
    expect(code(await admin.put('/users/U-001').send(bodyOf(u, { status: 'Inactive' })))).toEqual([409, 'SELF']);
    await admin.put('/users/U-001').send(bodyOf(u, { role: 'HR Manager' })).expect(200); await admin.get('/bootstrap').expect(401);
  });
  it('survives two admins demoting each other at the same moment', async () => {
    await User.updateOne({ _id: 'U-002' }, { role: 'Super Admin' });
    const [a, b] = [await as('admin'), await as('hr')]; const [ua, ub] = [await User.findById('U-001').lean(), await User.findById('U-002').lean()];
    const results = await Promise.all([a.put('/users/U-002').send(bodyOf(ub, { role: 'Management' })), b.put('/users/U-001').send(bodyOf(ua, { role: 'Management' }))]);
    expect(results.map((r) => r.status).sort()).not.toEqual([200, 200]); expect(await User.countDocuments({ role: 'Super Admin', status: 'Active' })).toBe(1);
  });
});

describe('someone who may manage users but is no Super Admin', () => {
  // The same must hold for a Super Admin who previews that role.
  it.each([['the role itself', () => as('hr')], ['a preview of it', () => as('admin', { preview: 'HR Manager' })]])('%s cannot gain rights', async (_n, get) => {
    await allowUsers('HR Manager'); await User.create({ _id: 'U-090', name: 'Second Admin', email: 'second@mrgarments.com', role: 'Super Admin', passwordHash: 'x' });
    const c = await get(); const viewer = await User.findById('U-005').lean(); const admin = await User.findById('U-090').lean();
    await c.post('/users').send(person()).expect(201); await c.put('/users/U-005').send(bodyOf(viewer, { name: 'Changed Name' })).expect(200);
    await c.post('/users').send(person({ email: 'x@mrgarments.com', role: 'Super Admin' })).expect(403);
    await c.put('/users/U-005').send(bodyOf(viewer, { role: 'Super Admin' })).expect(403);
    await c.put('/users/U-090').send(bodyOf(admin, { name: 'Hacked Name' })).expect(403);
    await c.patch('/users/U-090/status').send({ status: 'Inactive' }).expect(403); await c.post('/users/U-090/reset-password').expect(403);
    await c.patch('/permissions').send({ role: 'HR Manager', module: 'payApprove', level: 'edit' }).expect(403); await c.post('/permissions/reset').expect(403);
  });
  it('cannot change its own role', async () => {
    await allowUsers('HR Manager'); const u = await User.findById('U-002').lean(); const hr = await as('hr');
    await hr.put('/users/U-002').send(bodyOf(u, { role: 'Management' })).expect(403); await hr.put('/users/U-002').send(bodyOf(u, { name: 'New Name' })).expect(200);
  });
});

describe('permissions', () => {
  it('shows, changes and restores the matrix', async () => {
    const admin = await as('admin'); expect((await admin.get('/permissions').expect(200)).body.roles).toEqual(defaultPermissions());
    const res = await admin.patch('/permissions').send({ role: 'Read-only User', module: 'audit', level: 'view' }).expect(200);
    expect(res.body.roles['Read-only User'].audit).toBe('view'); expect(await lastAudit()).toBe('Permission changed: Read-only User · audit → view');
    await (await as('viewer')).get('/audit').expect(200); // works at once
    expect((await admin.post('/permissions/reset').expect(200)).body.roles).toEqual(defaultPermissions()); expect(await lastAudit()).toBe('Permission matrix restored to defaults');
  });
  it('locks Super Admin and refuses unknown names', async () => {
    const admin = await as('admin'); const patch = (role, module, level) => admin.patch('/permissions').send({ role, module, level });
    expect((await patch('Super Admin', 'users', 'none').expect(409)).body.error.code).toBe('LOCKED');
    await patch('Owner', 'users', 'none').expect(400); await patch('Management', '$where', 'edit').expect(400); await patch('Management', 'users', 'all').expect(400);
  });
});
