/** Getting punches from the devices: nothing lost, nothing twice. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { fromFactory } from '@mrg/shared';
import { useDatabase, as, TODAY } from './helpers.js';
import { clock } from '../src/core/clock.js';
import { config } from '../src/core/config.js';
import { onChanged } from '../src/core/bus.js';
import { seedDatabase } from '../src/seed/index.js';
import { AuditLog, Employee, IntegrationSettings, Machine, Notification, PunchEvent, SimulatedPunch, SyncLog } from '../src/models/index.js';
import { DeviceError, adapterFor, defaultAdapterName, registerAdapter } from '../src/features/integration/adapters/index.js';
import { countWaiting, stream, syncAll } from '../src/features/integration/ingest.js';
import { startDeviceScheduler, tick } from '../src/features/integration/scheduler.js';

useDatabase({ seed: 'none' });
let admin; let names; let mark;
const BIG = [PunchEvent, SimulatedPunch]; // only ever added to, so removing the additions is enough
const copy = (from, to) => Promise.all(names.map((n) => mongoose.connection.collection(from + n).aggregate([{ $out: to + n }]).toArray()));
beforeAll(async () => { await seedDatabase({ today: TODAY }); names = (await mongoose.connection.listCollections()).map((c) => c.name).filter((n) => !BIG.some((M) => M.collection.name === n)); await copy('', 'copy_'); mark = new mongoose.Types.ObjectId(); admin = await as('admin'); });
beforeEach(async () => { await copy('copy_', ''); for (const M of BIG) await M.collection.deleteMany({ _id: { $gt: mark } }); clock.freeze(TODAY); }); // faster than seeding again; $out keeps the indexes
afterEach(() => vi.restoreAllMocks());

const at = (minute) => fromFactory(TODAY, minute);
const minute = (m) => clock.freeze(TODAY, m);
const machine = (id) => Machine.findById(id).lean();
const key = (p) => `${p.machineId}|${p.deviceEventId}|${p.deviceUserId}|${p.at.toISOString()}|${p.rawState}`;
const keys = async (Model, q = {}) => (await Model.find(q).lean()).map(key).sort();
const until = (m) => ({ at: { $lte: at(m) } });
const reconnect = (id) => admin.post(`/machines/${id}/reconnect`).expect(200);
const sync = async () => (await admin.post('/integration/sync').expect(200)).body;
const device = (p) => SimulatedPunch.create({ machineId: 'MRG-001', deviceUserId: '1001', rawState: 'IN', ...p });
const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});

/** A stand-in for a real device platform. */
const fake = { name: 'fake', punches: [], error: null, testConnection: async () => ({ ok: true, latencyMs: 12, message: '' }),
  fetchPunches: async (_m, { after, until: end }) => { if (fake.error) throw fake.error; return fake.punches.filter((p) => !(p.at <= after) && !(p.at > end)); }, countWaiting: async () => null };
registerAdapter(fake);
const useFake = async (id = 'MRG-002') => { fake.punches = []; fake.error = null; await Machine.updateOne({ _id: id }, { adapter: 'fake' }); };

describe('the register', () => {
  it('equals everything on the devices after reconnecting and syncing every machine', async () => {
    minute(960); await tick();
    await reconnect('MRG-004'); await reconnect('MRG-005');
    minute(1000); await tick(); minute(1300);
    const log = await sync();
    expect([log.status, log.trigger]).toEqual(['Success', 'manual']);
    const all = await keys(SimulatedPunch);
    expect(await keys(PunchEvent)).toEqual(all); expect(new Set(all).size).toBe(all.length);
    for (const m of await Machine.find().lean()) expect([m.status, m.backlog, m.reconnectedAt, m.lastSyncedAt]).toEqual(['Online', false, null, at(1300)]);
    const people = new Map((await Employee.find().lean()).map((e) => [e.deviceUserId, e._id]));
    for (const p of await PunchEvent.find().lean()) if (p.employeeId !== people.get(p.deviceUserId)) throw new Error(`wrong person for ${p.deviceEventId}`);
  });
  it('streams online machines only, and does not repeat', async () => {
    minute(1000); await tick({}); const n = await PunchEvent.countDocuments();
    expect(await keys(PunchEvent, { machineId: 'MRG-001' })).toEqual(await keys(SimulatedPunch, { machineId: 'MRG-001', ...until(1000) }));
    expect(await PunchEvent.countDocuments({ machineId: 'MRG-004', at: { $gt: at(892) } })).toBe(0);
    await tick(); expect(await PunchEvent.countDocuments()).toBe(n);
  });
  it('holds the backlog until a sync, while later punches stream', async () => {
    minute(950); await reconnect('MRG-004');
    expect((await machine('MRG-004')).lastSyncedAt).toEqual(at(892));
    await device({ machineId: 'MRG-004', deviceEventId: 'EDGE', at: at(950) });
    minute(1100); await stream('MRG-004');
    const got = await keys(PunchEvent, { machineId: 'MRG-004', at: { $gt: at(892) } });
    expect(got).toEqual(await keys(SimulatedPunch, { machineId: 'MRG-004', at: { $gte: at(950), $lte: at(1100) } })); expect(got.length).toBeGreaterThan(1);
    const queued = await SimulatedPunch.countDocuments({ machineId: 'MRG-004', at: { $gt: at(892), $lt: at(950) } });
    expect(queued).toBeGreaterThan(0); expect(await countWaiting(await machine('MRG-004'))).toBe(queued);
    const log = await sync();
    expect(log.duplicates).toBe(got.length); expect(log.note).toContain(`MRG-004: fetched ${queued + got.length} queued punches`);
    expect(await keys(PunchEvent, { machineId: 'MRG-004' })).toEqual(await keys(SimulatedPunch, { machineId: 'MRG-004', ...until(1100) }));
  });
  it('survives streams, scheduled rounds, syncs and reconnects at the same time', async () => {
    minute(980);
    await Promise.all([tick(), reconnect('MRG-004'), stream('MRG-001'), tick(), syncAll({ trigger: 'scheduled' }).catch(() => {}), reconnect('MRG-005'), stream('MRG-004'), tick()]);
    minute(990); await Promise.all([sync(), tick(), stream('MRG-001')]);
    expect(await keys(PunchEvent)).toEqual(await keys(SimulatedPunch, until(990)));
  });
  it('keeps its place when saving fails half way, and catches up later', async () => {
    minute(1200); const err = quiet(); const save = PunchEvent.collection.insertMany.bind(PunchEvent.collection);
    vi.spyOn(PunchEvent.collection, 'insertMany').mockImplementation(async (docs) => { await save(docs.slice(0, Math.ceil(docs.length / 2))); throw new Error('disk full'); });
    const log = await sync();
    expect(log.status).toBe('Partial'); expect(log.machines.find((m) => m.machineId === 'MRG-001')).toEqual({ machineId: 'MRG-001', received: 0, status: 'Failed' });
    expect(await machine('MRG-001')).toMatchObject({ lastSyncedAt: at(940), status: 'Online' }); expect(err).toHaveBeenCalled();
    vi.restoreAllMocks(); await sync();
    expect(await keys(PunchEvent, { machineId: 'MRG-001' })).toEqual(await keys(SimulatedPunch, { machineId: 'MRG-001', ...until(1200) }));
    expect((await machine('MRG-001')).lastSyncedAt).toEqual(at(1200));
  });
  it('fetches again when the demo data was reset during a fetch', async () => {
    minute(1000); const { fetchPunches } = adapterFor({ adapter: 'simulator' });
    vi.spyOn(adapterFor({ adapter: 'simulator' }), 'fetchPunches').mockImplementationOnce(async (...a) => { const r = await fetchPunches(...a); await Machine.collection.updateOne({ _id: 'MRG-001' }, { $set: { createdAt: new Date(1) } }); return r; });
    await stream('MRG-001'); expect((await machine('MRG-001')).lastSyncedAt).toEqual(at(940));
    await stream('MRG-001'); expect((await machine('MRG-001')).lastSyncedAt).toEqual(at(1000));
  });
  it('keeps punches of unknown device users without an employee', async () => {
    await device({ deviceEventId: 'WHO', deviceUserId: '777777', at: at(945) }); minute(946); await stream('MRG-001');
    expect(await PunchEvent.findOne({ deviceEventId: 'WHO' }).lean()).toMatchObject({ employeeId: null, deviceUserId: '777777', date: TODAY, minute: 945 });
    const { body } = await admin.get('/machines/MRG-001').expect(200);
    expect(body.punches[0]).toMatchObject({ eventId: 'WHO', employee: null, deviceUserId: '777777' });
  });
  it('tells the rest of the app only when something changed', async () => {
    let n = 0; onChanged('attendance', () => { n++; });
    await stream('MRG-001'); expect(n).toBe(0); minute(1000); await stream('MRG-001'); expect(n).toBe(1);
  });
  it('never moves backwards when the demo clock is turned back', async () => {
    minute(1100); await sync(); minute(940); await tick(); await sync();
    expect((await machine('MRG-001')).lastSyncedAt).toEqual(at(1100)); minute(1150); await tick();
    expect(await keys(PunchEvent, { machineId: 'MRG-001' })).toEqual(await keys(SimulatedPunch, { machineId: 'MRG-001', ...until(1150) }));
  });
});

describe('editing a machine', () => {
  const save = async (id, change) => { const m = (await admin.get(`/machines/${id}`)).body.machine; return (await admin.put(`/machines/${id}`).send({ ...m, ...change }).expect(200)).body; };
  it.each([['connection', (id, on) => save(id, { connection: on ? 'Online' : 'Offline' })], ['switch', async (id, on) => (await admin.patch(`/machines/${id}/enabled`).send({ enabled: on }).expect(200)).body]])('going away and coming back by %s loses nothing', async (_n, set) => {
    minute(1000); await set('MRG-001', false); // takes what was still streaming with it
    expect((await machine('MRG-001')).lastSyncedAt).toEqual(at(1000));
    minute(1090); await tick(); expect(await PunchEvent.countDocuments({ machineId: 'MRG-001', at: { $gt: at(1000) } })).toBe(0);
    expect((await admin.get('/machines/MRG-001')).body.stats.waiting).toBeGreaterThan(0);
    expect((await set('MRG-001', true)).status).toBe('Sync Pending');
    minute(1110); await set('MRG-001', false); minute(1112); await set('MRG-001', true); // again before any sync
    minute(1240); await sync();
    expect(await keys(PunchEvent, { machineId: 'MRG-001' })).toEqual(await keys(SimulatedPunch, { machineId: 'MRG-001', ...until(1240) }));
    expect((await admin.get('/machines/MRG-001')).body).toMatchObject({ machine: { status: 'Online' }, stats: { waiting: 0 } });
  });
});

describe('sync results', () => {
  it('counts what arrived since the last sync and reports unreachable machines', async () => {
    const before = await IntegrationSettings.findById('default').lean(); minute(1000); await tick();
    const scheduled = await SyncLog.findById('SYN-4160').lean(); expect(scheduled).toMatchObject({ trigger: 'scheduled', status: 'Partial' });
    minute(1002); await stream('MRG-001'); minute(1010); const log = await sync();
    const pending = await SimulatedPunch.countDocuments({ machineId: 'MRG-004', at: { $gt: at(892), $lte: at(1010) } });
    expect(log).toMatchObject({ id: 'SYN-4161', status: 'Partial', failed: pending, duplicates: 0 });
    expect(log.received).toBe(await PunchEvent.countDocuments({ at: { $gt: at(1000), $lte: at(1010) } }));
    expect(log.note).toMatch(new RegExp(`MRG-004 Warehouse: request timed out \\(${pending} punches waiting\\); MRG-005 Management Block: offline`));
    expect(Object.fromEntries(log.machines.map((m) => [m.machineId, m.status]))).toMatchObject({ 'MRG-001': 'Success', 'MRG-004': 'Failed', 'MRG-005': 'Skipped' });
    const after = await IntegrationSettings.findById('default').lean();
    expect(after.received - before.received).toBe(scheduled.received + log.received); expect(after.lastSuccessAt).toEqual(at(1010));
    expect((await machine('MRG-004')).errorLog[0]).toMatchObject({ code: 'ETIMEDOUT', at: at(1010) }); expect((await machine('MRG-005')).errorLog[0].code).toBe('DEVICE_OFFLINE');
    expect((await AuditLog.findOne({ action: 'Sync' }).sort('-at').lean()).description).toBe(`API synchronisation initiated manually — Partial (${log.received} received, ${pending} failed)`);
    expect(await Notification.countDocuments({ title: 'Sync completed with errors' })).toBe(2);
  });
  it('keeps at most 50 errors per machine', async () => { for (let i = 0; i < 52; i++) await syncAll({ trigger: 'scheduled' }); expect((await machine('MRG-005')).errorLog).toHaveLength(50); });
  it('skips disabled machines and aborts when the integration is disabled', async () => {
    await admin.patch('/machines/MRG-004/enabled').send({ enabled: false }); await admin.patch('/machines/MRG-005/enabled').send({ enabled: false });
    const log = await sync(); expect(log.status).toBe('Success'); expect(log.note).toBe('MRG-004 disabled — skipped; MRG-005 disabled — skipped');
    await IntegrationSettings.updateOne({ _id: 'default' }, { enabled: false }); const ok = (await IntegrationSettings.findById('default').lean()).lastSuccessAt; minute(950);
    expect(await sync()).toMatchObject({ status: 'Failed', received: 0, note: 'API integration disabled — sync aborted', machines: [] });
    expect((await IntegrationSettings.findById('default').lean()).lastSuccessAt).toEqual(ok);
    minute(1000); const n = await SyncLog.countDocuments(); await tick(); expect(await SyncLog.countDocuments()).toBe(n); // no scheduled runs
    expect((await machine('MRG-001')).lastSyncedAt).toEqual(at(1000)); // live punches go on, as in the prototype
  });
  it('allows one sync at a time and frees the lock after an error', async () => {
    const answers = await Promise.all([admin.post('/integration/sync'), admin.post('/integration/sync')]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]); expect(answers.find((a) => a.status === 409).body.error.code).toBe('SYNC_RUNNING');
    quiet(); vi.spyOn(SyncLog, 'create').mockRejectedValueOnce(new Error('down')); await admin.post('/integration/sync').expect(500); await sync();
  });
});

describe('scheduler', () => {
  it('syncs when due, reports only changes, and alerts once per outage', async () => {
    const titles = async (category) => (await Notification.find({ category }).lean()).map((n) => n.title);
    minute(937); await tick(); expect(await SyncLog.countDocuments()).toBe(60);
    minute(938); await tick(); minute(942); await tick(); expect(await SyncLog.countDocuments()).toBe(61);
    minute(943); await tick(); expect(await SyncLog.countDocuments()).toBe(62); expect((await titles('API Synchronisation Failed')).filter((t) => t === 'Sync completed with errors')).toHaveLength(1);
    expect((await titles('Machine Offline')).sort()).toEqual(['MRG-004 Warehouse is not sending data', 'MRG-005 Management Block is offline']);
    await reconnect('MRG-005'); await admin.patch('/machines/MRG-004/enabled').send({ enabled: false }); minute(956); await tick(); expect((await titles('Data Synchronisation Completed')).filter((t) => t === 'Scheduled sync completed')).toHaveLength(2);
    await Machine.updateOne({ _id: 'MRG-005' }, { status: 'Offline' }); minute(970); await tick(); expect(await titles('Machine Offline')).toHaveLength(2);
    minute(990); await tick(); await tick(); expect(await titles('Machine Offline')).toHaveLength(3);
  });
  it('does nothing more once the demo clock has stopped at 11:59 PM', async () => {
    minute(1439); await tick(); const n = [await SyncLog.countDocuments(), await PunchEvent.countDocuments(), await Notification.countDocuments()];
    for (let i = 0; i < 3; i++) await tick(); expect([await SyncLog.countDocuments(), await PunchEvent.countDocuments(), await Notification.countDocuments()]).toEqual(n);
  });
  it('carries on after an error and stops cleanly', async () => {
    const err = quiet(); let rounds = 0; const find = Machine.find.bind(Machine);
    vi.spyOn(Machine, 'find').mockImplementation((...a) => { if (++rounds === 1) throw new Error('database away'); return find(...a); });
    minute(1000); const stop = startDeviceScheduler({ everyMs: 10 });
    await vi.waitFor(async () => expect((await machine('MRG-001')).lastSyncedAt).toEqual(at(1000)), { timeout: 5000 });
    await stop(); expect(err).toHaveBeenCalled(); const done = rounds; await new Promise((r) => { setTimeout(r, 60); }); expect(rounds).toBe(done);
  });
});

describe('other device platforms', () => {
  const punch = (id, m, rawState = 'IN') => ({ deviceEventId: id, deviceUserId: '1001', at: at(m), rawState });
  it('need only an adapter', async () => {
    await useFake(); fake.punches = [punch('a', 941), punch('a', 941), punch('b', 943, 'odd'), punch('later', 960), { deviceEventId: 'broken', at: new Date('x') }]; minute(945);
    const log = await sync(); expect(log.machines.find((m) => m.machineId === 'MRG-002')).toEqual({ machineId: 'MRG-002', received: 4, status: 'Partial' });
    expect(log.duplicates).toBe(1); expect((await machine('MRG-002')).errorLog[0].code).toBe('BAD_RECORD');
    const mine = () => PunchEvent.find({ machineId: 'MRG-002', at: { $gt: at(940) } }).sort('at').lean();
    expect((await mine()).map((p) => [p.deviceEventId, p.rawState, p.employeeId])).toEqual([['a', 'IN', 'MRG-EMP-001'], ['b', null, 'MRG-EMP-001']]);
    fake.punches = [punch('later', 960)]; minute(961); await stream('MRG-002'); expect(await mine()).toHaveLength(3);
  });
  it('drive the machine status, and recover by themselves at the next sync', async () => {
    await useFake(); fake.error = new DeviceError('DEVICE_OFFLINE', 'No route'); minute(945); await stream('MRG-002');
    expect(await machine('MRG-002')).toMatchObject({ status: 'Offline', lastSyncedAt: at(940), errorLog: [{ code: 'DEVICE_OFFLINE', message: 'No route' }] });
    expect((await admin.get('/machines/MRG-002')).body.stats.waiting).toBeNull();
    fake.error = null; fake.punches = [punch('q', 943)]; minute(950); await sync();
    expect(await machine('MRG-002')).toMatchObject({ status: 'Online', lastSyncedAt: at(950) }); expect(await PunchEvent.exists({ deviceEventId: 'q' })).toBeTruthy();
  });
  it('replace the simulator outside demo mode', async () => {
    expect(defaultAdapterName()).toBe('simulator');
    config.demoMode = false;
    try {
      expect(() => adapterFor({ adapter: 'simulator' })).toThrow(/No adapter/); expect(defaultAdapterName()).toBe('fake');
      await admin.post('/machines/MRG-005/reconnect').expect(404);
      expect((await admin.post('/integration/test')).body).toMatchObject({ ok: false, message: 'No adapter named "simulator"' });
      const n = await PunchEvent.countDocuments(); minute(1000); await sync(); expect(await PunchEvent.countDocuments()).toBe(n); expect((await machine('MRG-001')).lastSyncedAt).toEqual(at(940));
    } finally { config.demoMode = true; }
  });
});
