/** Part A. Mounted at /api/permissions. Endpoints: see CONTRACTS.md */
import { Router } from 'express';
import { LEVELS, MODULE_KEYS, ROLES, defaultPermissions } from '@mrg/shared';
import { RolePermission } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { requires } from '../../core/auth.js';
import { conflict, forbidden } from '../../core/errors.js';
import { parse, z } from '../../core/validate.js';

export const router = Router();
const ADMIN = 'Super Admin';

/** Every role with every module; anything missing in the database counts as no access. */
async function matrix() {
  const saved = Object.fromEntries((await RolePermission.find().lean()).map((r) => [r._id, r.modules]));
  return { roles: Object.fromEntries(ROLES.map((r) => [r, Object.fromEntries(MODULE_KEYS.map((m) => [m, saved[r]?.[m] || 'none']))])) };
}

router.get('/', requires('users'), async (_req, res) => res.json(await matrix()));

router.patch('/', requires('users', 'edit'), async (req, res) => {
  const { role, module, level } = parse(z.object({ role: z.enum(ROLES, 'Unknown role'), module: z.enum(MODULE_KEYS, 'Unknown module'), level: z.enum(LEVELS, 'Choose No access, View or Full') }), req.body);
  if (role === ADMIN) throw conflict('Super Admin always has full access.', 'LOCKED');
  if (role === req.auth.role) throw forbidden('You cannot change the permissions of your own role.');
  await RolePermission.updateOne({ _id: role }, { $set: { [`modules.${module}`]: level } }, { upsert: true });
  await audit(req, 'Update', 'User Management', `Permission changed: ${role} · ${module} → ${level}`);
  res.json(await matrix());
});

router.post('/reset', requires('users', 'edit'), async (req, res) => {
  // For anyone else this would also change their own role.
  if (req.auth.role !== ADMIN) throw forbidden('Only a Super Admin can restore the default permissions.');
  await RolePermission.bulkWrite(Object.entries(defaultPermissions()).map(([_id, modules]) => ({ updateOne: { filter: { _id }, update: { $set: { modules } }, upsert: true } })));
  await audit(req, 'Update', 'User Management', 'Permission matrix restored to defaults');
  res.json(await matrix());
});
