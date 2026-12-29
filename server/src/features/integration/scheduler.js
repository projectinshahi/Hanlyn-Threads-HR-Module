/** Live streaming, scheduled syncs and "machine offline" alerts. Started once by index.js. */
import { fmtStampTime } from '@mrg/shared';
import { Machine, Notification } from '../../models/index.js';
import { clock } from '../../core/clock.js';
import { notify } from '../../core/audit.js';
import { getRules } from '../../core/settings.js';
import { latestSync, stream, syncAll } from './ingest.js';
import { loadSettings } from './settings.js';

const EVERY_MS = 15_000;

let round = Promise.resolve(); let paused = false;
/** Runs work while no device round is running or can start. For replacing the whole database. */
export async function whilePaused(work) {
  paused = true;
  try { await round; return await work(); } finally { paused = false; }
}

/** One round. Each step and machine is tried on its own, so one failure does not hold up the rest. */
export async function tick({ onError = (what, e) => console.error(`Device scheduler, ${what}:`, e) } = {}) {
  const attempt = async (what, work) => { try { return await work(); } catch (e) { onError(what, e); return undefined; } };
  const machines = (await attempt('reading machines', () => Machine.find({ enabled: true, status: 'Online' }).select('_id').lean())) || [];
  for (const { _id } of machines) await attempt(`live punches of ${_id}`, () => stream(_id));
  await attempt('scheduled sync', async () => { if (await isSyncDue()) await syncAll({ trigger: 'scheduled' }).catch((e) => { if (e.code !== 'SYNC_RUNNING') throw e; }); });
  await attempt('offline alerts', alertSilentMachines);
}

async function isSyncDue() {
  const [{ enabled, frequency }, last] = await Promise.all([loadSettings(), latestSync()]);
  return enabled && (!last || clock.now().at - last.startedAt >= frequency * 60_000);
}

/** One notification per outage: it is skipped when there is already one since the machine was last heard. */
async function alertSilentMachines() {
  const now = clock.now().at; const { staleMin } = await getRules();
  for (const m of await Machine.find({ enabled: true, status: { $ne: 'Online' } }).lean()) {
    const heard = new Date(Math.max(m.lastSyncedAt ?? m.createdAt ?? now, m.reconnectedAt ?? 0)); const link = `/machines/${m._id}`;
    if (now - heard < staleMin * 60_000 || (await Notification.exists({ category: 'Machine Offline', link, at: { $gte: heard } }))) continue;
    await notify({ category: 'Machine Offline', module: 'machines', link, title: `${m._id} ${m.name} is ${m.status === 'Offline' ? 'offline' : 'not sending data'}`, body: `Nothing received since ${fmtStampTime(heard)}. Punches at this device are queued on the device and will arrive after reconnection.` });
  }
}

/** @returns {() => Promise<void>} stop function; resolves when a round in progress has finished */
export function startDeviceScheduler({ everyMs = EVERY_MS } = {}) {
  let stopped = false; let timer;
  const onError = (what, e) => { if (!stopped) console.error(`Device scheduler, ${what}:`, e); }; // the database closes while stopping
  const plan = () => { timer = setTimeout(() => { round = (paused ? Promise.resolve() : tick({ onError })).finally(() => { if (!stopped) plan(); }); }, everyMs); };
  plan();
  return () => { stopped = true; clearTimeout(timer); return round; };
}
