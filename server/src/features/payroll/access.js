/** Access rules that several payroll routes share. */
import { zMonth, parse, z } from '../../core/validate.js';
import { can, requires, requiresAny, scopeOf } from '../../core/auth.js';
import { forbidden } from '../../core/errors.js';

export const anyPayroll = requiresAny(...['payroll', 'paySetup', 'payRun', 'payApprove', 'payslips', 'payReports', 'paySettings'].map((m) => [m, 'view']));
/** Payroll runs, templates and settings belong to the whole company, so a department-limited user may not change them. */
export const companyWide = (req, _res, next) => { if (scopeOf(req)) throw forbidden('Only someone with access to the whole company can do this.'); next(); };
export const superAdminOnly = (req, _res, next) => { if (req.auth.user.role !== 'Super Admin' || req.auth.preview) throw forbidden('Only a Super Admin can reverse an approval.'); next(); };
export const alsoRequires = (...pairs) => pairs.map(([m, l]) => requires(m, l));
export const monthParam = (req) => parse(z.object({ month: zMonth }), { month: req.params.month }).month;
export const samePerson = (req, adjustment) => [adjustment.createdById, adjustment.updatedById].includes(req.auth.user._id);
export const mayApprove = (req, adjustment) => can(req, 'payRun', 'edit') && !samePerson(req, adjustment);
