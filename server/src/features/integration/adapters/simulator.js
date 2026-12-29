/** Pretend devices for demo mode. The only code that may read SimulatedPunch, the "memory" of those devices. */
import { SimulatedPunch } from '../../../models/index.js';
import { DeviceError } from './index.js';

const inRange = (machine, { after, until }) => ({ machineId: machine._id, at: { $gt: after, $lte: until } });

export const simulator = {
  name: 'simulator',
  demoOnly: true,
  async testConnection() { return { ok: true, latencyMs: 184, message: '' }; },
  async fetchPunches(machine, range) {
    if (machine.status === 'Offline') throw new DeviceError('DEVICE_OFFLINE', 'Device unreachable — sync skipped');
    if (machine.status !== 'Online') throw new DeviceError('ETIMEDOUT', 'Device did not respond within 30s (attempt 3/3)');
    const rows = await SimulatedPunch.find(inRange(machine, range)).sort('at _id').lean();
    return rows.map(({ deviceEventId, deviceUserId, at, rawState }) => ({ deviceEventId, deviceUserId, at, rawState }));
  },
  countWaiting: (machine, range) => SimulatedPunch.countDocuments(inRange(machine, range)),
};
