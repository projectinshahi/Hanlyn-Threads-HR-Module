/**
 * Device adapters. A real biometric platform is added by writing one more adapter and registering it here;
 * nothing else in the app knows which kind of device a punch came from.
 *
 * @typedef {object} RawPunch
 * @property {string} deviceEventId  unique per machine
 * @property {string} deviceUserId   the ID enrolled on the device
 * @property {Date}   at
 * @property {'IN'|'OUT'|null} rawState
 *
 * @typedef {object} DeviceAdapter
 * @property {string} name
 * @property {(settings: object) => Promise<{ ok: boolean, latencyMs: number, message: string }>} testConnection
 * @property {(machine: object, range: { after: Date, until: Date }) => Promise<RawPunch[]>} fetchPunches
 *           after < at <= until, oldest first. Throws DeviceError when the device cannot be reached.
 * @property {(machine: object, range: { after: Date, until: Date }) => Promise<number|null>} countWaiting
 *           punches still on the device, or null if the device cannot tell
 */
export class DeviceError extends Error { constructor(code, message) { super(message); this.code = code; } }

/** @type {Map<string, DeviceAdapter>} */
const adapters = new Map();
export const registerAdapter = (adapter) => { adapters.set(adapter.name, adapter); };
export const adapterFor = (machine) => {
  const a = adapters.get(machine.adapter);
  if (!a) throw new DeviceError('NO_ADAPTER', `No adapter named "${machine.adapter}"`);
  return a;
};
