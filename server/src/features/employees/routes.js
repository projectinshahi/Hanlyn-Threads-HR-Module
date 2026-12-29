/** Part B. Mounted at /api/employees. Endpoints: see CONTRACTS.md */
import { Router } from 'express';
import { Employee } from '../../models/index.js';
import { assertInScope, can, requires, requiresAny, scopeOf } from '../../core/auth.js';
import { audit } from '../../core/audit.js';
import { changed } from '../../core/bus.js';
import { parse, z } from '../../core/validate.js';
import { newDefaults, readForm, reportClash, toEmployee, toRef } from './service.js';

export const router = Router();

const inScope = (req) => (scopeOf(req) ? { department: scopeOf(req) } : {});
const find = async (req) => assertInScope(req, await Employee.findById(req.params.id).lean());
const announce = () => { changed('attendance'); changed('payroll'); };

router.get('/', requires('employees'), async (req, res) => {
  const rows = await Employee.find(inScope(req)).collation({ locale: 'en', numericOrdering: true }).sort('_id').lean();
  res.json({ rows: rows.map(toEmployee) });
});

router.get('/options', requiresAny(...['employees', 'attendance', 'reports', 'payRun', 'paySetup', 'payReports', 'departments'].map((m) => [m])), async (req, res) => {
  const rows = await Employee.find(inScope(req)).sort('name _id').lean();
  res.json({ rows: rows.map((e) => ({ ...toRef(e), status: e.status })) });
});

router.get('/new-defaults', requires('employees', 'edit'), async (_req, res) => { res.json(await newDefaults()); });

router.get('/:id', requiresAny(['employees'], ['attendance']), async (req, res) => {
  const e = await find(req); const manager = e.managerId && await Employee.findById(e.managerId).lean();
  res.json({ employee: { ...toEmployee(e), ...(can(req, 'employees') ? {} : { email: null, phone: null }) }, manager: manager ? toRef(manager) : null });
});

router.post('/', requires('employees', 'edit'), async (req, res) => {
  const e = await reportClash(Employee.create(await readForm(req)));
  await audit(req, 'Create', 'Employees', `Employee added: ${e._id} ${e.name}`);
  announce();
  res.status(201).json(toEmployee(e));
});

router.put('/:id', requires('employees', 'edit'), async (req, res) => {
  const before = await find(req); const { _id, ...values } = await readForm(req, before);
  const after = await reportClash(Employee.findByIdAndUpdate(_id, values, { returnDocument: 'after', runValidators: true }).lean());
  const fields = Object.keys(values).filter((k) => values[k] !== before[k]);
  await audit(req, 'Update', 'Employees', `Employee profile updated: ${_id} (${fields.join(', ') || 'no changes'})`);
  announce();
  res.json(toEmployee(after));
});

router.patch('/:id/status', requires('employees', 'edit'), async (req, res) => {
  const before = await find(req); const { status } = parse(z.object({ status: z.enum(['Active', 'Inactive'], 'Select a status') }), req.body);
  if (status === before.status) return res.json(toEmployee(before));
  const after = await Employee.findByIdAndUpdate(before._id, { status }, { returnDocument: 'after' }).lean();
  await audit(req, 'Update', 'Employees', `Employee ${status === 'Active' ? 'activated' : 'deactivated'}: ${before._id}`);
  announce();
  return res.json(toEmployee(after));
});
