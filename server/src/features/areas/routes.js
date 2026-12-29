/** Part D. Mounted at /api/areas. Endpoints: see CONTRACTS.md */
import { Router } from 'express';
import { ZONES, pad } from '@mrg/shared';
import { Area, Machine } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { requires, scopeOf } from '../../core/auth.js';
import { clock } from '../../core/clock.js';
import { ApiError, notFound } from '../../core/errors.js';
import { parse, z } from '../../core/validate.js';
import { getDayRecords, getPunches } from '../attendance/service.js';
import { toMachine } from '../machines/serialize.js';

const AreaInput = z.object({
  name: z.string({ error: 'Area name is required' }).trim().min(1, 'Area name is required').max(80, 'Use at most 80 characters'),
  floor: z.string().trim().max(60, 'Use at most 60 characters').nullish().transform((v) => v || ''),
  zone: z.enum(ZONES, { error: 'Select a zone type' }),
});

/** Areas with their machines and today's figures. "Inside now" = inside the premises with the last punch in this area. */
async function rows(req, filter = {}) {
  const { date } = clock.now(); const department = scopeOf(req) || undefined;
  const [areas, machines, records, punches] = await Promise.all([Area.find(filter).sort('_id').lean(), Machine.find().sort('_id').lean(), getDayRecords({ from: date, to: date, department }), getPunches({ from: date, to: date, department })]);
  const areaOf = new Map(machines.map((m) => [m._id, m.areaId]));
  return areas.map((a) => {
    const here = punches.filter((p) => areaOf.get(p.machineId) === a._id);
    return {
      id: a._id, name: a.name, floor: a.floor, zone: a.zone, active: a.active, machines: machines.filter((m) => m.areaId === a._id).map(toMachine),
      insideNow: records.filter((r) => r.state === 'inside' && r.lastEvent && areaOf.get(r.lastEvent.machineId) === a._id).length,
      punchesToday: here.length, employeesToday: new Set(here.map((p) => p.employeeId).filter(Boolean)).size,
    };
  });
}

async function checkName(name, id = null) {
  const taken = (await Area.find({ _id: { $ne: id } }).select('name').lean()).some((a) => a.name.toLowerCase() === name.toLowerCase());
  if (taken) throw new ApiError(409, 'DUPLICATE', 'Area already exists', { name: 'Area already exists' });
}

const edit = requires('areas', 'edit');

export const router = Router()
  .get('/', requires('areas'), async (req, res) => res.json({ rows: await rows(req) }))
  .post('/', edit, async (req, res) => {
    const input = parse(AreaInput, req.body); await checkName(input.name);
    const last = Math.max(0, ...(await Area.distinct('_id')).map((id) => +id.split('-')[1]));
    const area = await Area.create({ _id: `AR-${pad(last + 1)}`, ...input });
    await audit(req, 'Create', 'Areas', `Area added: ${input.name}`);
    res.status(201).json((await rows(req, { _id: area._id }))[0]);
  })
  .put('/:id', edit, async (req, res) => {
    const { id } = req.params;
    if (!(await Area.exists({ _id: id }))) throw notFound('No area with this ID.');
    const input = parse(AreaInput, req.body); await checkName(input.name, id);
    await Area.updateOne({ _id: id }, { $set: input });
    await audit(req, 'Update', 'Areas', `Area updated: ${input.name}`);
    res.json((await rows(req, { _id: id }))[0]);
  });
