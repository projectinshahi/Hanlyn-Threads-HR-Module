/** Part A. Mounted at /api/auth. Endpoints: see CONTRACTS.md */
import crypto from 'node:crypto';
import { Router } from 'express';
import { machineStatus } from '@mrg/shared';
import { Machine, User } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { clearSession, endSession, setSession } from '../../core/auth.js';
import { publicUser } from '../../core/bootstrap.js';
import { clock } from '../../core/clock.js';
import { ApiError, unauthorized } from '../../core/errors.js';
import { checkPassword, hashPassword } from '../../core/passwords.js';
import { parse, z } from '../../core/validate.js';
import { getSummaries } from '../attendance/service.js';
import { demoOn } from '../settings/demo.js';
import { loginLimiter, loginName } from './loginLimiter.js';
import { EMAIL } from './rules.js';

/** Reached without a session: login, forgot-password, login-info. */
export const publicRouter = Router();
/** Needs a session: logout. */
export const router = Router();

const Login = z.object({
  email: z.string('Enter your email or username').trim().min(1, 'Enter your email or username').max(200, 'Enter your email or username'),
  password: z.string('Enter your password').min(1, 'Enter your password').max(200, 'This password is too long'),
  remember: z.boolean().default(false),
});
// Compared when the account does not exist, so both kinds of failure take equally long.
const nobodysHash = hashPassword(crypto.randomBytes(24).toString('hex'));

/** Accounts with this email, or with this part before the @. Two domains can share that part. */
async function findAccounts(typed) {
  const name = loginName(typed); const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return User.find(name.includes('@') ? { email: name } : { email: new RegExp(`^${escaped}@`) }).sort('_id').select('+passwordHash').lean();
}

publicRouter.post('/login', loginLimiter(), async (req, res) => {
  const { email, password, remember } = parse(Login, req.body);
  const accounts = await findAccounts(email); const fitting = [];
  for (const a of accounts) if (await checkPassword(password, a.passwordHash)) fitting.push(a);
  if (!accounts.length) await checkPassword(password, await nobodysHash);
  if (!fitting.length) throw unauthorized('Incorrect email or password. Please try again.');
  if (fitting.length > 1) throw unauthorized('More than one account fits this username. Sign in with your full email address.');
  const [found] = fitting;
  if (found.status !== 'Active') throw new ApiError(403, 'ACCOUNT_INACTIVE', 'This account is deactivated. Contact your administrator.');
  // The session is signed with the tokenVersion read above: a reset in between makes it invalid.
  const user = await User.findByIdAndUpdate(found._id, { lastLoginAt: clock.now().at }, { returnDocument: 'after' }).lean();
  setSession(res, found, remember);
  await audit(req, 'Login', 'Authentication', `${user.name} logged in (${user.role})`, user);
  res.json({ user: publicUser(user) });
});

publicRouter.post('/forgot-password', (req, res) => {
  const { email } = parse(z.object({ email: z.string('Enter a valid email address').trim().max(200, 'Enter a valid email address').regex(EMAIL, 'Enter a valid email address') }), req.body);
  res.json({ message: `If an account exists for ${email}, a reset link has been sent. (Simulated — no email is sent in this prototype.)` });
});

publicRouter.get('/login-info', async (_req, res) => {
  if (!demoOn()) return res.json({ demo: false });
  const { date } = clock.now();
  const [[today], machines] = await Promise.all([getSummaries({ from: date, to: date }), Machine.find().sort('_id').limit(4).lean()]);
  return res.json({ demo: true, inside: today?.inside ?? 0, total: today?.total ?? 0, machines: machines.map((m) => ({ name: m.name, status: machineStatus(m) })) });
});

router.post('/logout', async (req, res) => {
  await audit(req, 'Logout', 'Authentication', `${req.auth.user.name} logged out`);
  await endSession(req.auth); clearSession(res); res.json({ ok: true });
});
