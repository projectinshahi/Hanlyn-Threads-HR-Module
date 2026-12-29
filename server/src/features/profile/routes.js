/** Part A. Mounted at /api/profile. Endpoints: see CONTRACTS.md */
import { Router } from 'express';
import { AuditLog, User } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { setSession } from '../../core/auth.js';
import { publicUser } from '../../core/bootstrap.js';
import { badRequest } from '../../core/errors.js';
import { checkPassword, hashPassword } from '../../core/passwords.js';
import { parse, z } from '../../core/validate.js';
import { auditEntry } from '../audit/entry.js';
import { newPassword as newPasswordRule } from '../auth/rules.js';

export const router = Router();

router.get('/', async (req, res) => {
  const { user, permissions } = req.auth;
  const activity = await AuditLog.find({ userId: user._id }).sort('-at -_id').limit(10).lean();
  res.json({ user: publicUser(user), permissions, activity: activity.map(auditEntry) });
});

const Body = z.object({ currentPassword: z.string('Enter your current password').min(1, 'Enter your current password').max(200, 'Current password is incorrect'), newPassword: newPasswordRule, remember: z.boolean().default(false) })
  .refine((b) => b.newPassword !== b.currentPassword, { path: ['newPassword'], message: 'New password must be different' });

router.put('/password', async (req, res) => {
  const body = parse(Body, req.body);
  const { passwordHash } = await User.findById(req.auth.user._id).select('+passwordHash').lean();
  if (!(await checkPassword(body.currentPassword, passwordHash))) throw badRequest('Current password is incorrect', { currentPassword: 'Current password is incorrect' });
  const user = await User.findByIdAndUpdate(req.auth.user._id, { $set: { passwordHash: await hashPassword(body.newPassword), mustChangePassword: false }, $inc: { tokenVersion: 1 } }, { returnDocument: 'after' }).lean();
  setSession(res, user, body.remember); // the old session ended with the old password
  await audit(req, 'Update', 'Authentication', 'Password changed');
  res.json({ ok: true });
});
