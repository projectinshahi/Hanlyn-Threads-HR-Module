import { machineStatus } from '@mrg/shared';

/** Machine as in CONTRACTS.md. status is the displayed one. */
export const toMachine = (m) => ({
  id: m._id, name: m.name, serial: m.serial, location: m.location, areaId: m.areaId, floor: m.floor, type: m.type, role: m.role, direction: m.direction, apiDeviceId: m.apiDeviceId,
  status: machineStatus(m), enabled: m.enabled, backlog: m.backlog, lastSyncedAt: m.lastSyncedAt,
});
/** Adds the stored connection: Online, Offline or Sync Error. */
export const toMachineWithConnection = (m) => ({ ...toMachine(m), connection: m.status });
