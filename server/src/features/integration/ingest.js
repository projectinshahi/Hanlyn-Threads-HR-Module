/**
 * Brings punches from the devices into the register. The only writer of PunchEvent.
 *
 *   (lastSyncedAt, now]            what a machine still has to deliver
 *   backlog + reconnectedAt        punches between the two wait for a sync; later ones stream normally
 *
 * Nothing is lost or stored twice: lastSyncedAt moves only after the punches are saved, repeated event IDs are refused
 * by the database, and all work on one machine runs one after the other (withMachine).
 */
import { toFactory } from '@mrg/shared';
import { Employee, IntegrationSettings, Machine, PunchEvent, SyncLog } from '../../models/index.js';
import { changed } from '../../core/bus.js';
import { clock } from '../../core/clock.js';
import { conflict } from '../../core/errors.js';
import { audit, notify } from '../../core/audit.js';
import { nextId } from '../../core/ids.js';
import { DeviceError, adapterFor } from './adapters/index.js';
import './adapters/register.js';
import { loadSettings } from './settings.js';

const MAX_ERRORS = 50;
const EPOCH = new Date(0);

const queues = new Map();
/** Runs work after everything already queued for this machine. Use it for any change to a machine. */
export function withMachine(id, work) {
  const result = (queues.get(id) || Promise.resolve()).then(work);
  queues.set(id, result.catch(() => {}));
  return result;
}

const isReadable = (p) => !!p?.deviceEventId && !!p.deviceUserId && p.at instanceof Date && !Number.isNaN(p.at.getTime());

/** Saves raw punches. @returns {{ duplicates: number, unreadable: number, saved: number }} */
async function store(machine, punches, now, syncId) {
  const readable = punches.filter(isReadable);
  if (!readable.length) return { duplicates: 0, unreadable: punches.length, saved: 0 };
  const people = await Employee.find({ deviceUserId: { $in: readable.map((p) => String(p.deviceUserId)) } }).select('deviceUserId').lean();
  const byDeviceUser = new Map(people.map((e) => [e.deviceUserId, e._id]));
  const docs = readable.map((p) => ({
    machineId: machine._id, deviceEventId: String(p.deviceEventId), deviceUserId: String(p.deviceUserId), employeeId: byDeviceUser.get(String(p.deviceUserId)) ?? null,
    at: p.at, ...toFactory(p.at), rawState: ['IN', 'OUT'].includes(p.rawState) ? p.rawState : null, receivedAt: now, syncId,
  }));
  let duplicates = 0;
  try { await PunchEvent.collection.insertMany(docs, { ordered: false }); } catch (e) {
    const errors = [e.writeErrors ?? []].flat();
    if (!errors.length || errors.some((x) => x.code !== 11000)) throw e;
    duplicates = errors.length;
  }
  return { duplicates, unreadable: punches.length - readable.length, saved: docs.length - duplicates };
}

/**
 * Fetches and saves what one machine has. Call inside withMachine().
 * Without `everything`, a machine with a backlog only delivers what was punched since it reconnected.
 */
async function pull(machine, { everything = false, syncId = null } = {}) {
  const now = clock.now().at;
  const liveOnly = machine.backlog && !everything;
  const after = liveOnly ? new Date((machine.reconnectedAt ?? now).getTime() - 1) : machine.lastSyncedAt ?? EPOCH;
  // A device clock may run ahead: such punches are fetched again once their time has come.
  const punches = (await adapterFor(machine).fetchPunches(machine, { after, until: now })).filter((p) => !(p?.at > now));
  const result = await store(machine, punches, now, syncId);

  if (!liveOnly) {
    // Matching the state read above: if the machine was changed or the demo data reset meanwhile, keep the old position and fetch again.
    const { _id, createdAt = null, lastSyncedAt, status, enabled } = machine;
    await Machine.updateOne({ _id, createdAt, lastSyncedAt, status, enabled }, {
      $set: { lastSyncedAt: new Date(Math.max(now, lastSyncedAt ?? 0)), status: 'Online', ...(everything && { backlog: false, reconnectedAt: null }) },
      ...(result.unreadable && { $push: errorEntry(now, 'BAD_RECORD', `${result.unreadable} punch record(s) could not be read`) }),
    });
  }
  if (result.saved || machine.status !== 'Online' || (everything && machine.backlog)) changed('attendance');
  return { received: punches.length, ...result };
}

const errorEntry = (at, code, message) => ({ errorLog: { $each: [{ at, code, message }], $position: 0, $slice: MAX_ERRORS } });

/** Notes a device failure on the machine. The position stays, so nothing is skipped later. */
async function recordFailure(machine, error) {
  const status = error.code === 'DEVICE_OFFLINE' ? 'Offline' : 'Sync Error';
  await Machine.updateOne({ _id: machine._id }, { $set: { status }, $push: errorEntry(clock.now().at, error.code, error.message) });
  if (status !== machine.status) changed('attendance');
}

const isStreaming = (m) => !!m && m.enabled && m.status === 'Online';

/** Live delivery from one machine. Does nothing for machines that are offline, failing or disabled. */
export const stream = (id) => withMachine(id, async () => {
  const machine = await Machine.findById(id).lean();
  if (!isStreaming(machine)) return;
  try { await pull(machine); } catch (e) {
    if (!(e instanceof DeviceError)) throw e;
    await recordFailure(machine, e);
  }
});

/** Last delivery before a machine is disabled or set offline. Call inside withMachine(). */
export async function deliverRest(machine) {
  if (!isStreaming(machine)) return;
  try { await pull(machine); } catch (e) { if (!(e instanceof DeviceError)) throw e; } // unreachable: the rest stays on the device
}

/** Punches made but not received, or null when the device cannot tell. */
export async function countWaiting(machine) {
  if (isStreaming(machine) && !machine.backlog) return 0;
  const after = machine.lastSyncedAt ?? EPOCH; const until = clock.now().at;
  let onDevice = null;
  try { onDevice = await adapterFor(machine).countWaiting(machine, { after, until }); } catch (e) { if (!(e instanceof DeviceError)) throw e; }
  if (onDevice == null) return null;
  return Math.max(0, onDevice - (await PunchEvent.countDocuments({ machineId: machine._id, at: { $gt: after, $lte: until } })));
}

/** One machine's share of a sync. @returns {{ status, received, failed, duplicates, note }} */
const syncMachine = (id, { syncId, startedAt, since }) => withMachine(id, async () => {
  const machine = await Machine.findById(id).lean();
  const none = { received: 0, failed: 0, unreadable: 0, duplicates: 0, note: '' };
  if (!machine?.enabled) return { ...none, status: 'Skipped', note: `${id} disabled — skipped` };
  try {
    const r = await pull(machine, { everything: true, syncId });
    const queued = machine.backlog || machine.status !== 'Online';
    // What a live machine streamed since the previous sync belongs to this one's figures.
    const streamed = queued ? 0 : await PunchEvent.countDocuments({ machineId: id, syncId: null, receivedAt: { $gt: since, $lte: startedAt }, at: { $gt: new Date(since - 864e5) } });
    return { status: r.unreadable ? 'Partial' : 'Success', received: r.received + streamed, failed: r.unreadable, unreadable: r.unreadable, duplicates: r.duplicates, note: queued ? `${id}: fetched ${r.received} queued punches` : r.unreadable ? `${id}: ${r.unreadable} record(s) could not be read` : '' };
  } catch (e) {
    if (!(e instanceof DeviceError)) {
      console.error(`Sync of ${id} failed:`, e);
      return { ...none, status: 'Failed', note: `${id} ${machine.name}: punches could not be fetched and saved, will be tried again` };
    }
    await recordFailure(machine, e);
    const offline = e.code === 'DEVICE_OFFLINE'; const waiting = await countWaiting(machine);
    const reason = offline ? 'offline' : e.code === 'ETIMEDOUT' ? 'request timed out' : e.message;
    return { ...none, status: offline ? 'Skipped' : 'Failed', failed: offline ? 0 : waiting || 0, note: `${id} ${machine.name}: ${reason}${waiting ? ` (${waiting} punches waiting)` : ''}`, unreachable: true };
  }
});

/** The latest sync up to now. The demo clock can be turned back, so later ones may exist. */
export const latestSync = () => SyncLog.findOne({ startedAt: { $lte: clock.now().at } }).sort('-startedAt -_id').lean();

let running = false;
/** Fetches everything from every machine. req is set for a manual sync. @returns the saved SyncLog */
export async function syncAll({ trigger = 'manual', req = null } = {}) {
  if (running) throw conflict('A synchronisation is already running.', 'SYNC_RUNNING');
  running = true;
  try { return await runSync(trigger, req); } finally { running = false; }
}

async function runSync(trigger, req) {
  const [{ enabled }, previous, syncId] = await Promise.all([loadSettings(), latestSync(), nextId('SYN', 4)]);
  const startedAt = clock.now().at; const results = [];
  if (enabled) for (const id of (await Machine.find().select('_id').sort('_id').lean()).map((m) => m._id)) results.push({ machineId: id, ...(await syncMachine(id, { syncId, startedAt, since: previous?.startedAt ?? EPOCH })) });

  const sum = (k) => results.reduce((a, r) => a + r[k], 0);
  const received = sum('received'); const failed = sum('failed'); const duplicates = sum('duplicates');
  const processed = Math.max(0, received - duplicates - sum('unreadable'));
  const status = !enabled ? 'Failed' : failed || results.some((r) => r.unreachable || r.status === 'Failed') ? 'Partial' : 'Success';
  const note = !enabled ? 'API integration disabled — sync aborted' : results.map((r) => r.note).filter(Boolean).join('; ') || 'All online devices synchronised';
  const completedAt = clock.now().at;
  const log = await SyncLog.create({ _id: syncId, startedAt, completedAt, trigger, received, processed, failed, duplicates, status, note, machines: results.map(({ machineId, received: n, status: s }) => ({ machineId, received: n, status: s })) });
  await IntegrationSettings.updateOne({ _id: 'default' }, { $inc: { received, processed, failed, duplicates }, ...(status !== 'Failed' && { $set: { lastSuccessAt: completedAt } }) });

  const name = trigger === 'manual' ? 'Manual sync' : 'Scheduled sync';
  if (trigger === 'manual') await audit(req, 'Sync', 'API Integration', `API synchronisation initiated manually — ${status} (${received} received, ${failed} failed)`);
  // Scheduled syncs run every few minutes, so they only report a change for better or worse.
  if (trigger === 'manual' || (previous?.status === 'Success') !== (status === 'Success')) {
    const about = { module: 'integration', link: '/integration' };
    if (status === 'Success') await notify({ ...about, category: 'Data Synchronisation Completed', title: `${name} completed`, body: `${received} records received, ${processed} processed, ${duplicates} duplicates ignored.` });
    else await notify({ ...about, category: 'API Synchronisation Failed', title: status === 'Failed' ? 'Sync failed' : 'Sync completed with errors', body: note });
  }
  return log.toObject();
}
