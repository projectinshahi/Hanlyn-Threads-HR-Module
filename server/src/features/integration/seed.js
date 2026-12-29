/** Sync history, machine error logs and totals, as in the prototype. ctx = { today: 'YYYY-MM-DD', now: Date } */
import { fromFactory, hm, machineStatus } from '@mrg/shared';
import { IntegrationSettings, Machine, SyncLog } from '../../models/index.js';
import { setCounter } from '../../core/ids.js';
import { between, mulberry32 } from '../../seed/random.js';

const RUNS = 60; const FIRST_ID = 4100;
/** Totals from before the runs listed. */
const EARLIER = { received: 18240, processed: 18102, failed: 96, duplicates: 42 };

const TIMEOUT = 'Device did not respond within 30s (attempt 3/3)';
/** Newest first. */
const ERRORS = {
  'Sync Error': [['15:25', 'HTTP 504', 'Gateway timeout from device bridge'], ['15:10', 'ETIMEDOUT', TIMEOUT], ['14:55', 'ETIMEDOUT', TIMEOUT]],
  Offline: [['12:05', 'DEVICE_OFFLINE', 'No heartbeat for 45 minutes'], ['11:20', 'DEVICE_OFFLINE', 'Heartbeat lost — device unreachable on network']],
};

/** What one machine did in a run. MRG-004 is the machine the failed runs are about. */
function machineResult(machine, log) {
  if (log.startedAt > machine.lastSyncedAt && machineStatus(machine) !== 'Online') return { machineId: machine._id, received: 0, status: machine.status === 'Offline' ? 'Skipped' : 'Failed' };
  return { machineId: machine._id, received: Math.round(log.received / 6), status: log.status !== 'Success' && machine._id === 'MRG-004' ? 'Partial' : 'Success' };
}

export async function seedIntegration({ today, now }) {
  const machines = await Machine.find().sort('_id').lean();
  const r = mulberry32(77); const at = (minutes) => new Date(now.getTime() + minutes * 60_000); const logs = [];
  for (let k = RUNS; k >= 1; k--) {
    const start = -k * 5 - 2; const received = Math.floor(between(r, 14, 96)); const failed = k % 9 === 0 ? Math.floor(between(r, 3, 12)) : 0; const duplicates = r() < 0.3 ? Math.floor(between(r, 1, 4)) : 0;
    const log = { _id: `SYN-${FIRST_ID + RUNS - k}`, startedAt: at(start), completedAt: at(start + between(r, 0.3, 1.6)), trigger: 'scheduled', received, processed: received - failed - duplicates, failed, duplicates,
      status: failed > 8 ? 'Failed' : failed ? 'Partial' : 'Success', note: failed ? 'MRG-004 Warehouse: request timed out after 30s (3 retries)' : 'All online devices synchronised' };
    logs.push({ ...log, machines: machines.map((m) => machineResult(m, log)) });
  }
  await SyncLog.insertMany(logs);
  await setCounter('SYN', FIRST_ID + RUNS - 1);

  const totals = Object.fromEntries(Object.entries(EARLIER).map(([k, before]) => [k, logs.reduce((a, l) => a + l[k], before)]));
  await IntegrationSettings.updateOne({ _id: 'default' }, { $set: { ...totals, lastSuccessAt: logs.findLast((l) => l.status !== 'Failed').completedAt } });
  for (const m of machines) if (ERRORS[m.status]) await Machine.updateOne({ _id: m._id }, { $set: { errorLog: ERRORS[m.status].map(([time, code, message]) => ({ at: fromFactory(today, hm(time)), code, message })) } });
}
