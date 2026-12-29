import { describe, it, expect } from 'vitest';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { fromFactory } from '@mrg/shared';
import { useDatabase, as, anonymous, golden, TODAY } from './helpers.js';
import { PunchEvent, SimulatedPunch, AuditLog, User, Employee, Department, Leave, Machine, PayrollSettings, AttendanceRules, Notification } from '../src/models/index.js';
import { audit } from '../src/core/audit.js';
import { encrypt, decrypt } from '../src/core/secrets.js';
import { nextId } from '../src/core/ids.js';
import { config } from '../src/core/config.js';

useDatabase({ seed: 'core' });
const g = golden('master');

describe('seed reproduces the prototype', () => {
  it('employees and departments', async () => {
    const rows = (await Employee.find().sort('_id').lean()).map((e) => ({ id: e._id, name: e.name, email: e.email, phone: e.phone, dept: e.department, des: e.designation, cat: e.category, join: e.joinDate, mgr: e.managerId, dev: e.deviceUserId, status: e.status, machine: e.machineId }));
    expect(rows).toEqual([...g.employees].sort((a, b) => a.id.localeCompare(b.id)));
    expect((await Department.find().sort('order').lean()).map((d) => [d._id, d.headId])).toEqual(g.departments.map((d) => [d.code, d.head]));
  });
  it('every punch and leave day', async () => {
    const sort = (a) => a.sort((x, y) => (x[0] < y[0] ? -1 : 1));
    const dev = Object.fromEntries(g.employees.map((e) => [e.id, e.dev]));
    const mine = (await SimulatedPunch.find().lean()).map((p) => [p.deviceEventId, p.deviceUserId, p.machineId, p.at.getTime(), p.rawState]);
    expect(sort(mine)).toEqual(sort(g.events.map(([id, e, m, d, t, st]) => [id, dev[e], m, fromFactory(d, t).getTime(), st])));
    const leaves = (await Leave.find().lean()).map((l) => [`${l.employeeId}|${l.date}`, l.type]);
    expect(sort(leaves)).toEqual(sort(g.leaves.map(([e, d, t]) => [`${e}|${d}`, t])));
  });
  it('holds back punches the machines have not delivered', async () => {
    for (const m of await Machine.find().lean()) {
      expect(await PunchEvent.countDocuments({ machineId: m._id, at: { $gt: m.lastSyncedAt } })).toBe(0);
      expect(await PunchEvent.countDocuments({ machineId: m._id })).toBe(await SimulatedPunch.countDocuments({ machineId: m._id, at: { $lte: m.lastSyncedAt } }));
    }
  });
  it('rules, holidays and statutory defaults', async () => {
    const r = await AttendanceRules.findById('default').lean();
    expect(r.holidays).toEqual(g.rules.holidays);
    const p = await PayrollSettings.findById('default').lean();
    for (const k of ['pf', 'esi', 'pt']) expect([p[k].on, p[k].verified]).toEqual([false, false]);
  });
});

describe('append-only records', () => {
  it.each([['PunchEvent', () => PunchEvent], ['AuditLog', () => AuditLog]])('%s cannot be changed or deleted', async (_n, get) => {
    const M = get(); if (M === AuditLog) await audit(null, 'Test', 'Core', 'entry');
    const doc = await M.findOne(); const before = await M.countDocuments(); const q = { _id: doc._id };
    const attempts = [() => M.updateOne(q, { at: new Date(0) }), () => M.updateMany({}, { at: new Date(0) }), () => M.findOneAndUpdate(q, { at: new Date(0) }), () => M.findByIdAndUpdate(doc._id, { at: new Date(0) }),
      () => M.replaceOne(q, {}), () => M.deleteOne(q), () => M.deleteMany({}), () => M.findByIdAndDelete(doc._id), () => { doc.at = new Date(0); return doc.save(); }, () => doc.deleteOne(), () => doc.updateOne({ at: new Date(0) }),
      () => M.bulkWrite([{ deleteOne: { filter: q } }]), () => M.bulkSave([doc])];
    for (const a of attempts) await expect((async () => a())(), a.toString()).rejects.toThrow(/append-only/);
    expect(await M.countDocuments()).toBe(before);
    expect((await M.findById(doc._id)).at.getTime()).not.toBe(0);
  });
  it('refuses the same device event twice', async () => {
    const p = await PunchEvent.findOne().lean(); delete p._id;
    await expect(PunchEvent.create(p)).rejects.toMatchObject({ code: 11000 });
  });
});

describe('sessions, roles and scope', () => {
  it('rejects missing, forged, unsigned and revoked sessions', async () => {
    const get = (t) => anonymous().get('/api/bootstrap').set('Authorization', `Bearer ${t}`);
    expect((await anonymous().get('/api/bootstrap')).status).toBe(401);
    expect((await get(jwt.sign({ v: 0 }, 'wrong-secret', { subject: 'U-001' }))).status).toBe(401);
    expect((await get(jwt.sign({ v: 0 }, '', { subject: 'U-001', algorithm: 'none' }))).status).toBe(401);
    expect((await get(jwt.sign({ v: 0 }, config.jwtSecret, { subject: 'U-005', expiresIn: '1h' }))).status).toBe(401); // no token ID: could not be signed out
    const old = jwt.sign({ v: 0 }, config.jwtSecret, { subject: 'U-005', jwtid: 'one', expiresIn: '1h' });
    expect((await get(old)).status).toBe(200);
    await User.updateOne({ _id: 'U-005' }, { $inc: { tokenVersion: 1 } });
    expect((await get(old)).status).toBe(401);
    await User.updateOne({ _id: 'U-005' }, { tokenVersion: 0 });
  });
  it('lets the browser compress large Excel files and work without HTTPS', async () => {
    const policy = (await anonymous().get('/api/bootstrap')).headers['content-security-policy'];
    expect(policy).toMatch(/worker-src 'self' blob:/); expect(policy).toMatch(/script-src 'self'(;|$)/); expect(policy).not.toContain('upgrade-insecure-requests');
  });
  it('bootstrap describes the user and never leaks secrets', async () => {
    const { body } = await (await as('admin')).get('/bootstrap').expect(200);
    expect(body.clock).toEqual({ date: TODAY, minute: 940, demo: true });
    expect(body.permissions.payroll).toBe('edit'); expect(JSON.stringify(body)).not.toMatch(/passwordHash|tokenCipher|tokenVersion/);
  });
  it('limits a Department Manager to one department, and to nothing when none is set', async () => {
    const get = async () => (await (await as('manager')).get('/bootstrap')).body;
    expect((await get()).departments.map((d) => d.code)).toEqual(['PRD']);
    await User.updateOne({ _id: 'U-004' }, { department: null });
    expect((await get()).departments).toEqual([]);
    await User.updateOne({ _id: 'U-004' }, { department: 'PRD' });
  });
  it('lets only a Super Admin preview, and a preview only takes rights away', async () => {
    const p = (await (await as('admin', { preview: 'Read-only User' })).get('/bootstrap')).body;
    expect([p.role, p.permissions.users]).toEqual(['Read-only User', 'none']);
    const v = (await (await as('viewer', { preview: 'HR Manager' })).get('/bootstrap')).body;
    expect([v.role, v.preview]).toEqual(['Read-only User', null]);
  });
  it('counts only notifications the caller may see', async () => {
    const prd = await Employee.findOne({ department: 'PRD' }); const acc = await Employee.findOne({ department: 'ACC' });
    const n = (o) => Notification.create({ category: 'Late Arrival', title: 't', at: new Date(), ...o });
    await n({ employeeId: prd._id }); await n({ employeeId: acc._id }); await n({ module: 'payroll' });
    expect((await (await as('admin')).get('/bootstrap')).body.unreadNotifications).toBe(3);
    expect((await (await as('manager')).get('/bootstrap')).body.unreadNotifications).toBe(1);
  });
  it('holds a temporary password at the door', async () => {
    await User.updateOne({ _id: 'U-006' }, { mustChangePassword: true });
    const c = await as('payroll');
    expect((await c.get('/bootstrap')).body.user.mustChangePassword).toBe(true);
    expect((await c.get('/employees')).body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    await User.updateOne({ _id: 'U-006' }, { mustChangePassword: false });
  });
  it('answers unknown endpoints and bad JSON in the standard shape', async () => {
    expect((await (await as('admin')).get('/nope')).body.error.code).toBe('NOT_FOUND');
    const bad = await (await as('admin')).post('/bootstrap').set('Content-Type', 'application/json').send('{bad');
    expect([bad.status, bad.body.error.code]).toEqual([400, 'VALIDATION']);
  });
});

describe('core helpers', () => {
  it('statutory deductions cannot be enabled unverified', async () => {
    const p = await PayrollSettings.findById('default'); p.pf.on = true;
    await expect(p.save()).rejects.toThrow(/must be verified/);
  });
  it('encrypts secrets and numbers records without clashes', async () => {
    expect(encrypt('abc')).not.toContain('abc'); expect(decrypt(encrypt('abc'))).toBe('abc');
    const ids = await Promise.all(Array.from({ length: 20 }, () => nextId('T'))); expect(new Set(ids).size).toBe(20);
  });
  it('uses a throwaway test database', () => expect(mongoose.connection.name).toMatch(/^mrg_test_/));
});
