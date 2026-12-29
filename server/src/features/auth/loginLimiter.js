import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { ApiError } from '../../core/errors.js';

/** What was typed, reduced to the part that identifies the account: "Admin@MrGarments.com", " admin " and "ADMIN" are one. */
export const loginName = (typed) => String(typed ?? '').trim().toLowerCase();
const accountKey = (typed) => loginName(typed).split('@')[0];

/**
 * At most 10 wrong passwords per 15 minutes for one address and account. Attempts are counted before the password is
 * checked and taken back when it was right, so parallel guesses cannot slip through. Unknown accounts count the same way.
 */
export const loginLimiter = () => rateLimit({
  windowMs: 15 * 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip || '')}|${accountKey(req.body?.email)}`,
  skipSuccessfulRequests: true, requestWasSuccessful: (_req, res) => res.statusCode !== 401,
  handler: (_req, _res, next) => next(new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed sign-ins. Wait 15 minutes and try again.')),
});
