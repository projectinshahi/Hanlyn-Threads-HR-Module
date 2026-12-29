/** Part B. Mounted at /api/departments. Endpoints: see CONTRACTS.md */
import { Router } from 'express';
import { Department, Employee } from '../../models/index.js';
import { requires, scopeOf } from '../../core/auth.js';
import { audit } from '../../core/audit.js';
import { clock } from '../../core/clock.js';
import { badRequest, forbidden, notFound } from '../../core/errors.js';
import { parse, z } from '../../core/validate.js';
import { getSummaries } from '../attendance/service.js';
import { toRef } from '../employees/service.js';

export const router = Router();

const CODE_TAKEN = 'This code is already used';
const NAME_TAKEN = 'A department with this name exists';
const schema = z.object({
  code: z.string('Use 2–5 letters').trim().toUpperCase().regex(/^[A-Z]{2,5}$/, 'Use 2–5 letters'),
  name: z.string('Department name is required').trim().min(2, 'Department name is required').max(80, 'Use at most 80 characters'),
  headId: z.string().trim().nullish().transform((v) => v || null),
  description: z.string().trim().max(500, 'Use at most 500 characters').nullish().transform((v) => v || ''),
  active: z.boolean('Choose active or inactive'),
});

async function toRow(d) {
  const { date } = clock.now();
  const [head, total, [today]] = await Promise.all([
    d.headId && Employee.findById(d.headId).lean(),
    Employee.countDocuments({ department: d._id, status: 'Active' }),
    getSummaries({ from: date, to: date, department: d._id }),
  ]);
  return { code: d._id, name: d.name, head: head ? toRef(head) : null, description: d.description, active: d.active, total,
    presentToday: today?.present ?? 0, absentToday: today?.absent ?? 0, leaveToday: today?.leave ?? 0, attendancePct: today?.attendancePct ?? 0 };
}

async function find(req) {
  const d = await Department.findById(req.params.code).lean();
  if (!d || (scopeOf(req) && d._id !== scopeOf(req))) throw notFound('This department does not exist or is outside your access.');
  return d;
}

async function readForm(req, current = null) {
  const { code, ...values } = parse(schema, current ? { code: current._id, ...req.body } : req.body);
  const [all, head] = await Promise.all([Department.find({}, 'name').lean(), values.headId && Employee.findById(values.headId).lean()]);
  const fields = {};
  if (all.some((d) => d._id !== current?._id && d.name.toLowerCase() === values.name.toLowerCase())) fields.name = NAME_TAKEN;
  if (current && code !== current._id) fields.code = 'The department code cannot be changed';
  if (!current && all.some((d) => d._id === code)) fields.code = CODE_TAKEN;
  if (values.headId && values.headId !== current?.headId) { // a head who left stays until someone picks another
    if (!head || (scopeOf(req) && head.department !== scopeOf(req))) fields.headId = 'This employee does not exist';
    else if (head.status !== 'Active') fields.headId = 'This employee is inactive';
  }
  if (Object.keys(fields).length) throw badRequest(Object.values(fields)[0], fields);
  return { code, values, head };
}

/** Two people saving the same code or name at once: the database refuses the second. */
async function reportClash(saving) {
  try { return await saving; } catch (e) {
    if (e.code !== 11000) throw e;
    const fields = e.keyPattern?.name ? { name: NAME_TAKEN } : { code: CODE_TAKEN };
    throw badRequest(Object.values(fields)[0], fields);
  }
}

router.get('/', requires('departments'), async (req, res) => {
  const list = await Department.find(scopeOf(req) ? { _id: scopeOf(req) } : {}).sort('order name').lean();
  res.json({ rows: await Promise.all(list.map(toRow)) });
});

router.post('/', requires('departments', 'edit'), async (req, res) => {
  if (scopeOf(req)) throw forbidden('You can only work with your own department.');
  const { code, values } = await readForm(req);
  const last = await Department.findOne().sort('-order').lean();
  const d = await reportClash(Department.create({ _id: code, ...values, order: (last?.order ?? -1) + 1 }));
  await audit(req, 'Create', 'Departments', `Department added: ${code} ${values.name}`);
  res.status(201).json(await toRow(d));
});

router.put('/:code', requires('departments', 'edit'), async (req, res) => {
  const { code, values, head } = await readForm(req, await find(req));
  const d = await reportClash(Department.findByIdAndUpdate(code, values, { returnDocument: 'after', runValidators: true }).lean());
  await audit(req, 'Update', 'Departments', `Department updated: ${code}${head ? ` · manager ${head.name}` : ''}`);
  res.json(await toRow(d));
});

router.patch('/:code/status', requires('departments', 'edit'), async (req, res) => {
  const before = await find(req); const { active } = parse(z.object({ active: z.boolean('Choose active or inactive') }), req.body);
  if (active === before.active) return res.json(await toRow(before));
  const d = await Department.findByIdAndUpdate(before._id, { active }, { returnDocument: 'after' }).lean();
  await audit(req, 'Update', 'Departments', `Department ${active ? 'activated' : 'deactivated'}: ${before._id}`);
  return res.json(await toRow(d));
});
