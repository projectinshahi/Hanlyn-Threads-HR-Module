/** Part A. Mounted at /api/users. Endpoints: see CONTRACTS.md */
import { Router } from 'express';
import { ROLES } from '@mrg/shared';
import { Area, Department, User } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { requires } from '../../core/auth.js';
import { publicUser } from '../../core/bootstrap.js';
import { ApiError, badRequest, conflict, forbidden, notFound } from '../../core/errors.js';
import { nextId } from '../../core/ids.js';
import { hashPassword, temporaryPassword } from '../../core/passwords.js';
import { parse, z } from '../../core/validate.js';
import { EMAIL, newPassword } from '../auth/rules.js';

export const router = Router();
const ADMIN = 'Super Admin';
const MODULE = 'User Management';

const Status = z.enum(['Active', 'Inactive'], 'Choose Active or Inactive');
const UserBody = z.object({
  name: z.string('Enter the full name').trim().min(3, 'Enter the full name').max(100, 'Use at most 100 characters'),
  email: z.string('Enter a valid email').trim().toLowerCase().max(200, 'Enter a valid email').regex(EMAIL, 'Enter a valid email'),
  role: z.enum(ROLES, 'Choose a role'),
  department: z.string().trim().nullish().transform((v) => v || null),
  areas: z.array(z.string()).max(100).default([]).transform((a) => [...new Set(a)]),
  status: Status.default('Active'),
});

/** Changes to existing accounts run one after the other: two admins removing each other at once must not both succeed. */
let queue = Promise.resolve();
const oneAtATime = (handler) => (req, res) => { const run = queue.then(() => handler(req, res)); queue = run.catch(() => {}); return run; };

async function checkLinks({ role, department, areas }) {
  if (role === 'Department Manager' && !department) throw badRequest('Department Managers need an assigned department', { department: 'Department Managers need an assigned department' });
  if (department && !(await Department.exists({ _id: department }))) throw badRequest('This department does not exist', { department: 'This department does not exist' });
  if (areas.length && (await Area.countDocuments({ _id: { $in: areas } })) !== areas.length) throw badRequest('One of the areas does not exist', { areas: 'One of the areas does not exist' });
}
async function checkEmailFree(email, exceptId) {
  if (await User.exists({ email, _id: { $ne: exceptId } })) throw new ApiError(409, 'DUPLICATE', 'A user with this email exists', { email: 'A user with this email exists' });
}
async function findUser(id) {
  const user = await User.findById(id).lean();
  if (!user) throw notFound('This user does not exist.');
  return user;
}
/** req.auth.role is the previewed role during a preview, so a preview cannot do this either. */
function checkMayManage(req, ...roles) {
  if (req.auth.role !== ADMIN && roles.includes(ADMIN)) throw forbidden('Only a Super Admin can manage Super Admin accounts.');
}
async function checkAdminRemains(user, { role = user.role, status = user.status }) {
  const losesAdmin = user.role === ADMIN && user.status === 'Active' && (role !== ADMIN || status !== 'Active');
  if (losesAdmin && !(await User.exists({ _id: { $ne: user._id }, role: ADMIN, status: 'Active' }))) throw conflict('At least one active Super Admin is required', 'LAST_ADMIN');
}

router.get('/', requires('users'), async (_req, res) => res.json({ rows: (await User.find().sort('_id').lean()).map(publicUser) }));

router.post('/', requires('users', 'edit'), async (req, res) => {
  const { password, ...body } = parse(UserBody.extend({ password: newPassword }), req.body);
  checkMayManage(req, body.role);
  await checkLinks(body); await checkEmailFree(body.email, null);
  const user = await User.create({ _id: await nextId('U'), ...body, passwordHash: await hashPassword(password), mustChangePassword: true });
  await audit(req, 'Create', MODULE, `User created: ${user.email} (${user.role})`);
  res.status(201).json(publicUser(user));
});

router.put('/:id', requires('users', 'edit'), oneAtATime(async (req, res) => {
  const body = parse(UserBody, req.body); const old = await findUser(req.params.id); const self = old._id === req.auth.user._id;
  await checkLinks(body); await checkEmailFree(body.email, old._id);
  await checkAdminRemains(old, body); checkMayManage(req, old.role, body.role);
  if (self && body.status !== 'Active') throw conflict('You cannot deactivate your own account.', 'SELF');
  if (self && req.auth.role !== ADMIN && (body.role !== old.role || body.department !== old.department)) throw forbidden('You cannot change your own role or department.');
  const access = body.role !== old.role || body.department !== old.department || body.status !== old.status;
  const user = await User.findByIdAndUpdate(old._id, { $set: body, ...(access ? { $inc: { tokenVersion: 1 } } : {}) }, { returnDocument: 'after', runValidators: true }).lean();
  await audit(req, 'Update', MODULE, `User updated: ${user.email}${old.role !== user.role ? ` (role ${old.role} → ${user.role})` : ''}`);
  res.json(publicUser(user));
}));

router.patch('/:id/status', requires('users', 'edit'), oneAtATime(async (req, res) => {
  const { status } = parse(z.object({ status: Status }), req.body); const old = await findUser(req.params.id);
  if (old._id === req.auth.user._id) throw conflict('You cannot change the status of your own account.', 'SELF');
  await checkAdminRemains(old, { status }); checkMayManage(req, old.role);
  if (status === old.status) return res.json(publicUser(old));
  const user = await User.findByIdAndUpdate(old._id, { $set: { status }, $inc: { tokenVersion: 1 } }, { returnDocument: 'after' }).lean();
  await audit(req, 'Update', MODULE, `User ${status === 'Active' ? 'activated' : 'deactivated'}: ${user.email}`);
  return res.json(publicUser(user));
}));

router.post('/:id/reset-password', requires('users', 'edit'), async (req, res) => {
  const user = await findUser(req.params.id);
  // Resetting signs the user out, so on yourself the new password would never be seen.
  if (user._id === req.auth.user._id) throw conflict('Change your own password in My Profile.', 'SELF');
  checkMayManage(req, user.role);
  const password = temporaryPassword();
  await User.updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(password), mustChangePassword: true }, $inc: { tokenVersion: 1 } });
  await audit(req, 'Update', MODULE, `Password reset for ${user.email}`);
  res.json({ temporaryPassword: password });
});
