/** Part D. Mounted at /api/machines. Endpoints: see CONTRACTS.md */
import { Router } from 'express';
import { MACHINE_DIRECTIONS, MACHINE_ROLES, MACHINE_STATUSES, MACHINE_TYPES } from '@mrg/shared';
import { Area, Employee, Machine, PunchEvent, SyncLog } from '../../models/index.js';
import { audit, notify } from '../../core/audit.js';
import { requires, scopeOf } from '../../core/auth.js';
import { changed } from '../../core/bus.js';
import { clock } from '../../core/clock.js';
import { config } from '../../core/config.js';
import { ApiError, badRequest, conflict, notFound } from '../../core/errors.js';
import { parse, z } from '../../core/validate.js';
import { getPunches } from '../attendance/service.js';
import { defaultAdapterName } from '../integration/adapters/index.js';
import { countWaiting, deliverRest, withMachine } from '../integration/ingest.js';
import { toMachine, toMachineWithConnection } from './serialize.js';

const SYNCS_SHOWN = 40;
const text = (message) => z.string({ error: message }).trim().min(1, message).max(120, 'Use at most 120 characters');
const MachineInput = z.object({
  id: z.string({ error: 'Use the format MRG-008' }).trim().toUpperCase().regex(/^MRG-\d{3}$/, 'Use the format MRG-008'),
  name: text('Machine name is required'), serial: text('Serial number is required'), location: text('Location is required'), areaId: text('Select an area'),
  floor: z.string().trim().max(60, 'Use at most 60 characters').nullish().transform((v) => v || ''),
  type: z.enum(MACHINE_TYPES, { error: 'Select a machine type' }), role: z.enum(MACHINE_ROLES, { error: 'Select a role' }), direction: z.enum(MACHINE_DIRECTIONS, { error: 'Select a direction' }),
  apiDeviceId: text('API Device ID is required'), connection: z.enum(MACHINE_STATUSES, { error: 'Select a status' }),
});

const noMachine = () => notFound('No machine with this ID.');
const load = async (id) => { const m = await Machine.findById(id); if (!m) throw noMachine(); return m; };

async function check(input, id = null) {
  if (!(await Area.exists({ _id: input.areaId }))) throw badRequest('Select an area', { areaId: 'Select an area' });
  const others = await Machine.find({ _id: { $ne: id }, $or: [{ _id: input.id }, { serial: input.serial }, { apiDeviceId: input.apiDeviceId }] }).lean();
  const fields = {};
  if (!id && others.some((m) => m._id === input.id)) fields.id = 'This Machine ID already exists';
  if (others.some((m) => m.serial === input.serial)) fields.serial = 'Serial number already registered';
  if (others.some((m) => m.apiDeviceId === input.apiDeviceId)) fields.apiDeviceId = 'API Device ID already mapped to another machine';
  if (Object.keys(fields).length) throw new ApiError(409, 'DUPLICATE', Object.values(fields)[0], fields);
}

/** From now on punches stream again; the ones made before stay on the device until the next sync. */
const goLive = (machine) => machine.set({ reconnectedAt: clock.now().at, backlog: true });
/** Receives what is still streaming, then returns the machine for changes. Call inside withMachine(). */
const loadAfterDelivery = async (id) => { await deliverRest(await load(id)); return load(id); };

const punchesToday = (req, machineIds) => { const { date } = clock.now(); return getPunches({ from: date, to: date, machineIds, department: scopeOf(req) || undefined, includeDuplicates: true }); };

async function detail(req, res) {
  const machine = (await load(req.params.id)).toObject(); const scope = scopeOf(req); const now = clock.now().at;
  const [punches, waiting, syncs] = await Promise.all([punchesToday(req, [machine._id]), countWaiting(machine), SyncLog.find({ startedAt: { $lte: now }, 'machines.machineId': machine._id }).sort('-startedAt -_id').limit(SYNCS_SHOWN).lean()]);
  const [people, unknown] = await Promise.all([
    Employee.find({ _id: { $in: [...new Set(punches.map((p) => p.employeeId).filter(Boolean))] } }).lean(),
    PunchEvent.find({ _id: { $in: punches.filter((p) => !p.employeeId).map((p) => p.id) } }).select('deviceUserId').lean()]);
  const byId = new Map(people.map((e) => [e._id, { id: e._id, name: e.name, department: e.department, designation: e.designation, category: e.category }]));
  const deviceUser = new Map(unknown.map((p) => [String(p._id), p.deviceUserId]));
  const counted = punches.filter((p) => !p.duplicate);
  res.json({
    machine: toMachineWithConnection(machine),
    // The device cannot say whose punches are waiting, so a department view gets no figure.
    stats: { punchesToday: counted.length, employeesToday: new Set(counted.map((p) => p.employeeId).filter(Boolean)).size, waiting: scope ? null : waiting },
    errors: machine.errorLog.map(({ at, code, message }) => ({ at, code, message })),
    punches: punches.toReversed().map((p) => ({ ...p, employee: byId.get(p.employeeId) || null, ...(!p.employeeId && { deviceUserId: deviceUser.get(p.id) }) })),
    syncs: syncs.map((s) => { const m = s.machines.find((x) => x.machineId === machine._id); return { id: s._id, at: s.startedAt, records: m.received, status: m.status }; }),
  });
}

const view = requires('machines'); const edit = requires('machines', 'edit');

export const router = Router()
  .get('/', view, async (req, res) => {
    const [machines, punches] = await Promise.all([Machine.find().sort('_id').lean(), punchesToday(req)]); const count = new Map();
    for (const p of punches) if (!p.duplicate) count.set(p.machineId, (count.get(p.machineId) || 0) + 1);
    res.json({ rows: machines.map((m) => ({ ...toMachineWithConnection(m), punchesToday: count.get(m._id) || 0 })) });
  })
  .get('/:id', view, detail)
  .post('/', edit, async (req, res) => {
    const { id, connection, ...input } = parse(MachineInput, req.body);
    await check({ id, ...input });
    const machine = await Machine.create({ _id: id, ...input, status: connection, lastSyncedAt: clock.now().at, adapter: defaultAdapterName() });
    changed('attendance');
    await audit(req, 'Create', 'Machines', `Machine added: ${id} ${input.name}`);
    res.status(201).json(toMachine(machine));
  })
  .put('/:id', edit, async (req, res) => {
    const { id } = req.params; await load(id);
    const { id: sent, connection, ...input } = parse(MachineInput, { ...req.body, id: req.body?.id ?? id });
    if (sent !== id) throw badRequest('The machine ID cannot be changed.', { id: 'The machine ID cannot be changed' });
    await check({ id, ...input }, id);
    const machine = await withMachine(id, async () => {
      const m = connection === 'Online' ? await load(id) : await loadAfterDelivery(id);
      const next = { ...input, status: connection }; const labels = { role: 'role', direction: 'dir', areaId: 'area', status: 'status' };
      const changes = Object.entries(labels).filter(([k]) => m[k] !== next[k]).map(([k, label]) => `${label} → ${next[k]}`);
      if (m.status !== 'Online' && connection === 'Online') goLive(m);
      await m.set(next).save();
      await audit(req, 'Update', 'Machines', `Machine configuration changed: ${id}${changes.length ? ` (${changes.join(', ')})` : ''}`);
      return m;
    });
    changed('attendance');
    res.json(toMachine(machine));
  })
  .patch('/:id/enabled', edit, async (req, res) => {
    const { enabled } = parse(z.object({ enabled: z.boolean({ error: 'Choose enabled or disabled' }) }), req.body);
    const machine = await withMachine(req.params.id, async () => {
      const m = enabled ? await load(req.params.id) : await loadAfterDelivery(req.params.id);
      if (m.enabled === enabled) return m;
      if (enabled && m.status === 'Online') goLive(m);
      await m.set({ enabled }).save();
      await audit(req, 'Update', 'Machines', `Machine ${enabled ? 'enabled' : 'disabled'}: ${m._id}`);
      return m;
    });
    changed('attendance');
    res.json(toMachine(machine));
  })
  .post('/:id/reconnect', edit, async (req, res) => {
    if (!config.demoMode) throw notFound();
    const machine = await withMachine(req.params.id, async () => {
      const m = await load(req.params.id);
      if (!m.enabled) throw conflict('This machine is disabled. Enable it first.');
      if (m.status === 'Online' && !m.backlog) throw conflict('This machine is already online.');
      await goLive(m).set({ status: 'Online' }).save();
      await audit(req, 'Update', 'Machines', `Machine reconnected: ${m._id}`);
      await notify({ category: 'Data Synchronisation Completed', title: `${m.name} reconnected`, body: 'Device is online again. Run Sync Now to fetch punches queued on the device.', link: '/integration', module: 'integration' });
      return m;
    });
    changed('attendance');
    res.json(toMachine(machine));
  });
