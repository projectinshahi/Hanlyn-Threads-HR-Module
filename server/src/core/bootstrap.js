/** GET /api/bootstrap: what the app shell needs before any page loads. */
import { Router } from 'express';
import { machineStatus } from '@mrg/shared';
import { Department, Area, Machine, Employee, Notification } from '../models/index.js';
import { clock } from './clock.js';
import { getRules } from './settings.js';
import { scopeOf } from './auth.js';
import { visibleNotifications } from './audit.js';

export const publicUser = (u) => ({ id: u._id, name: u.name, email: u.email, role: u.role, department: u.department, areas: u.areas, status: u.status, mustChangePassword: !!u.mustChangePassword, lastLoginAt: u.lastLoginAt });
export const scopedEmployeeIds = async (req) => (scopeOf(req) ? Employee.find({ department: scopeOf(req) }).distinct('_id') : null);

export const bootstrapRouter = Router().get('/', async (req, res) => {
  const scope = scopeOf(req);
  const [departments, areas, machines, rules, ids] = await Promise.all([
    Department.find(scope ? { _id: scope } : {}).sort('order name').lean(), Area.find().sort('_id').lean(), Machine.find().sort('_id').lean(), getRules(), scopedEmployeeIds(req)]);
  const unread = await Notification.countDocuments({ ...visibleNotifications(req, ids), readBy: { $ne: req.auth.user._id } });
  const now = clock.now();
  res.json({
    user: publicUser(req.auth.user), role: req.auth.role, preview: req.auth.preview, permissions: req.auth.permissions, departmentScope: scope,
    clock: { date: now.date, minute: now.minute, demo: clock.isDemo },
    departments: departments.map((d) => ({ code: d._id, name: d.name, active: d.active })),
    areas: areas.map((a) => ({ id: a._id, name: a.name })),
    machines: machines.map((m) => ({ id: m._id, name: m.name, areaId: m.areaId, role: m.role, status: machineStatus(m) })),
    rules: { start: rules.start, end: rules.end, grace: rules.grace, weeklyOff: rules.weeklyOff, holidays: rules.holidays, lateFrom: rules.lateFrom, earlyGrace: rules.earlyGrace },
    unreadNotifications: unread,
  });
});
