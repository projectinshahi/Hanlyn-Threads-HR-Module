/** Part A. Mounted at /api/audit. Endpoints: see CONTRACTS.md */
import { Router } from 'express';
import { addDays, fromFactory } from '@mrg/shared';
import { AuditLog, Employee } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { can, requires, scopeOf } from '../../core/auth.js';
import { forbidden } from '../../core/errors.js';
import { parse, z, zDate, zFilter } from '../../core/validate.js';
import { auditEntry } from './entry.js';

export const router = Router();
const LIMIT = 5000;
const optionalDate = z.preprocess((v) => v || undefined, zDate.optional());

/** What a department-limited user may read: their own entries, and entries that name only people of their department. */
async function visibleTo(req) {
  if (!scopeOf(req)) return {};
  const numbers = (await Employee.find({ department: scopeOf(req) }).distinct('_id')).map((id) => id.replace('MRG-EMP-', '')).filter((n) => /^\d+$/.test(n));
  const own = { userId: req.auth.user._id };
  if (!numbers.length) return own;
  return { $or: [own, { $and: [{ description: /MRG-EMP-\d/ }, { description: { $not: new RegExp(`MRG-EMP-(?!(?:${numbers.join('|')})(?!\\d))`) } }] }] };
}

router.get('/', requires('audit'), async (req, res) => {
  const { from, to, module, user, q } = parse(z.object({ from: optionalDate, to: optionalDate, module: zFilter, user: zFilter, q: zFilter }), req.query);
  const text = q && new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const visible = await visibleTo(req);
  const filter = {
    $and: [visible],
    ...(from || to ? { at: { ...(from && { $gte: fromFactory(from) }), ...(to && { $lt: fromFactory(addDays(to, 1)) }) } } : {}),
    ...(module && { module }), ...(user && { user }),
    ...(text && { $or: [{ description: text }, { action: text }, { user: text }] }),
  };
  const [rows, modules, users] = await Promise.all([AuditLog.find(filter).sort('-at -_id').limit(LIMIT + 1).lean(), AuditLog.distinct('module', visible), AuditLog.distinct('user', visible)]);
  res.json({ rows: rows.slice(0, LIMIT).map(auditEntry), modules: modules.sort(), users: users.sort(), truncated: rows.length > LIMIT });
});

/** Exports are made in the browser; this records that one happened. */
const EXPORT_PERMISSION = { Reports: 'reports', 'Payroll Reports': 'payReports' };
router.post('/exports', async (req, res) => {
  const { module, title, format } = parse(z.object({
    module: z.enum(Object.keys(EXPORT_PERMISSION), 'Unknown module'), title: z.string('Enter a title').trim().min(1, 'Enter a title').max(150, 'Use at most 150 characters'), format: z.enum(['csv', 'xlsx', 'pdf'], 'Use csv, xlsx or pdf'),
  }), req.body);
  if (!can(req, EXPORT_PERMISSION[module], 'edit')) throw forbidden();
  await audit(req, 'Export', module, `Exported ${title} (${format.toUpperCase()})`);
  res.json({ ok: true });
});
