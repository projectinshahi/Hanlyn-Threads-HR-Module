/** Sessions, permissions and department scope. Every /api route except login and forgot-password goes through authenticate. */
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ROLES, allows } from '@mrg/shared';
import { config } from './config.js';
import { unauthorized, forbidden, notFound, ApiError } from './errors.js';
import { User, RolePermission } from '../models/index.js';

export const COOKIE = 'mrg_session';
const PREVIEW_DEPARTMENT = 'PRD';
/** Matches no department. Used when a Department Manager has none assigned, so they see nothing instead of everything. */
export const NO_DEPARTMENT = '__none__';

export const signToken = (user) => jwt.sign({ v: user.tokenVersion || 0 }, config.jwtSecret, { subject: user._id, jwtid: randomUUID(), expiresIn: `${config.sessionHours}h`, algorithm: 'HS256' });
const cookieOptions = () => ({ httpOnly: true, sameSite: 'strict', secure: config.production, path: '/api' });
/** remember=false: the cookie disappears when the browser closes. Either way the token lasts SESSION_HOURS. */
export const setSession = (res, user, remember) => res.cookie(COOKIE, signToken(user), { ...cookieOptions(), ...(remember ? { maxAge: config.sessionHours * 36e5 } : {}) });
export const clearSession = (res) => res.clearCookie(COOKIE, cookieOptions());

/** Signing out: this session's token is refused from now on. Other devices stay signed in. */
export async function endSession({ user, session }) {
  await User.updateOne({ _id: user._id }, { $pull: { endedSessions: { until: { $lt: new Date() } } } }); // expired tokens need no entry
  await User.updateOne({ _id: user._id }, { $push: { endedSessions: session } });
}

/** Sets req.auth = { user, role, preview, permissions, department, session } */
export async function authenticate(req, _res, next) {
  const header = req.get('authorization');
  const token = req.cookies?.[COOKIE] || (header?.startsWith('Bearer ') ? header.slice(7) : null);
  if (!token) throw unauthorized();
  let claims;
  try { claims = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }); } catch { throw unauthorized('Your session expired. Please sign in again.'); }
  const user = await User.findById(claims.sub).lean();
  if (!user || user.status !== 'Active' || (user.tokenVersion || 0) !== claims.v || !claims.jti || user.endedSessions?.some((s) => s.id === claims.jti)) throw unauthorized('Your session expired. Please sign in again.');

  // Only a Super Admin may preview another role, and a preview can only take rights away.
  const wanted = req.get('x-preview-role');
  const preview = user.role === 'Super Admin' && ROLES.includes(wanted) && wanted !== 'Super Admin' ? wanted : null;
  const role = preview || user.role;
  const perms = await RolePermission.findById(role).lean();
  const department = role !== 'Department Manager' ? null : preview ? PREVIEW_DEPARTMENT : user.department || NO_DEPARTMENT;
  req.auth = { user, role, preview, permissions: perms?.modules || {}, department, session: { id: claims.jti, until: new Date(claims.exp * 1000) } };
  next();
}

/** A temporary password only opens the endpoints needed to replace it. */
export function requireFreshPassword(req, _res, next) {
  const open = ['/bootstrap', '/auth/logout', '/profile/password'];
  if (req.auth.user.mustChangePassword && !open.includes(req.path)) throw new ApiError(403, 'PASSWORD_CHANGE_REQUIRED', 'Change your temporary password to continue.');
  next();
}

export const can = (req, module, level = 'view') => allows(req.auth.permissions, module, level);
/** Middleware. requires('attendance') or requires('attendance', 'edit') */
export const requires = (module, level = 'view') => (req, _res, next) => { if (!can(req, module, level)) throw forbidden(); next(); };
/** Middleware: any one of [['paySetup'], ['payRun', 'edit']] */
export const requiresAny = (...options) => (req, _res, next) => { if (!options.some(([m, l]) => can(req, m, l))) throw forbidden(); next(); };

/** Department code the caller is limited to, or null for the whole company. */
export const scopeOf = (req) => req.auth.department;
/** Combines a requested department filter with the caller's scope. */
export const departmentFilter = (req, requested) => scopeOf(req) || requested || undefined;
/** 404 (not 403), so nobody can discover which people exist elsewhere. */
export function assertInScope(req, employee) {
  if (!employee || (scopeOf(req) && employee.department !== scopeOf(req))) throw notFound('This employee does not exist or is outside your access.');
  return employee;
}
