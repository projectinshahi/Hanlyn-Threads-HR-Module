import { AuditLog, Notification } from '../models/index.js';
import { clock } from './clock.js';

/** audit(req, 'Update', 'Employees', 'Employee profile updated: MRG-EMP-001 (phone)'). Never put secrets or full account numbers in it. */
export function audit(req, action, module, description, user = req?.auth?.user) {
  return AuditLog.create({ userId: user?._id || null, user: user?.name || 'System', role: user?.role || '', action, module, description, at: clock.now().at, ip: req?.ip || '' });
}
/** Creates a notification. Give employeeId when it is about one person, so department scope applies. */
export function notify({ category, title, body = '', link, employeeId = null, module = null, at = clock.now().at }) {
  return Notification.create({ category, title, body, link, employeeId, module, at });
}
/** Mongo filter for the notifications this caller may see. */
export function visibleNotifications(req, employeeIdsInScope) {
  const allowed = Object.entries(req.auth.permissions).filter(([, l]) => l !== 'none').map(([k]) => k);
  return { module: { $in: [null, ...allowed] }, ...(employeeIdsInScope ? { employeeId: { $in: employeeIdsInScope } } : {}) };
}
