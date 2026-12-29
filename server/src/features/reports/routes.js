/** Part F. Mounted at /api/reports. Endpoints: see CONTRACTS.md */
import { Router } from 'express';
import { addDays, datesBetween } from '@mrg/shared';
import { clock } from '../../core/clock.js';
import { assertInScope, departmentFilter, requires } from '../../core/auth.js';
import { badRequest, notFound } from '../../core/errors.js';
import { getRules } from '../../core/settings.js';
import { parse, z, zFilter } from '../../core/validate.js';
import { Area, Department, Machine } from '../../models/index.js';
import { isWorkDay } from '../attendance/engine.js';
import { employeesById } from '../live/presence.js';
import { REPORTS } from './build.js';
import { registerStart, resolveRange, zOptionalDate } from './range.js';

export const router = Router();

router.get('/:id', requires('reports'), async (req, res) => {
  if (!Object.hasOwn(REPORTS, req.params.id)) throw notFound('There is no such report.');
  const [title, build] = REPORTS[req.params.id];
  const q = parse(z.object({ from: zOptionalDate, to: zOptionalDate, department: zFilter, employeeId: zFilter, areaId: zFilter }), req.query);
  const now = clock.now(); const today = now.date;
  if (req.params.id === 'employee' && !q.employeeId) throw badRequest('Select an employee in the filters to run this report.', { employeeId: 'Select an employee' });

  const [first, rules, people, machines, areas, departments] = await Promise.all([registerStart(today), getRules(), employeesById(), Machine.find().sort('_id').lean(), Area.find().sort('_id').lean(), Department.find().sort('order name').lean()]);
  if (q.employeeId) assertInScope(req, people.get(q.employeeId));
  const to = q.to || today; const range = resolveRange(q.from || addDays(to, -6), to, first, today); const dates = datesBetween(range.from, range.to);
  // An employee's area is that of their home machine. The occupancy and machine reports read areaId differently: see build.js.
  const areaOf = new Map(machines.map((m) => [m._id, m.areaId]));
  const employeeIds = q.employeeId || q.areaId ? [...people.values()].filter((e) => (!q.employeeId || e._id === q.employeeId) && (!q.areaId || areaOf.get(e.machineId) === q.areaId)).map((e) => e._id) : undefined;

  const names = new Map(departments.map((d) => [d._id, d.name]));
  const report = await build({ ...range, dates, workDates: dates.filter((d) => isWorkDay(d, rules)), rules, now, department: departmentFilter(req, q.department), employeeId: q.employeeId, areaId: q.areaId, people, employeeIds, machines, areas, departments, departmentName: (code) => names.get(code) || code });
  res.json({ title, ...range, note: null, ...report });
});
