/**
 * Device adapters. A real biometric platform is added by writing one more adapter and registering it in register.js;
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
 * @property {boolean} [demoOnly]    true: does not exist outside demo mode
 * @property {(settings: object) => Promise<{ ok: boolean, latencyMs: number, message: string }>} testConnection
 *           settings = { baseUrl, authType, token }. message is only shown when ok is false.
 * @property {(machine: object, range: { after: Date, until: Date }) => Promise<RawPunch[]>} fetchPunches
 *           after < at <= until, oldest first. Must return everything in the range or throw: the range is not asked for again.
 *           Must give up after a time limit of its own; a call that never ends would block every later sync.
 *           Throws DeviceError when the device cannot be reached; code DEVICE_OFFLINE shows the machine as Offline,
 *           any other code as Sync Error. The message is stored and shown, so never put the token in it.
 *           Get the address and token from connectionSettings() in ../settings.js.
 * @property {(machine: object, range: { after: Date, until: Date }) => Promise<number|null>} countWaiting
 *           punches on the device in that range, or null if the device cannot tell
 */
import { config } from '../../../core/config.js';

export class DeviceError extends Error { constructor(code, message) { super(message); this.code = code; } }

/** @type {Map<string, DeviceAdapter>} */
const adapters = new Map();
const usable = (a) => !!a && (!a.demoOnly || config.demoMode);
export const registerAdapter = (adapter) => { adapters.set(adapter.name, adapter); };
export const adapterFor = (machine) => {
  const a = adapters.get(machine.adapter);
  if (!usable(a)) throw new DeviceError('NO_ADAPTER', `No adapter named "${machine.adapter}"`);
  return a;
};
/** Adapter for newly added machines: the first one registered that may be used. */
export const defaultAdapterName = () => [...adapters.values()].find(usable)?.name;
