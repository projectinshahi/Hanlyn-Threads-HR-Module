import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

const ROUNDS = process.env.NODE_ENV === 'test' ? 4 : 12;
export const hashPassword = (plain) => bcrypt.hash(plain, ROUNDS);
export const checkPassword = (plain, hash) => bcrypt.compare(plain, hash);
/** Random temporary password that satisfies PASSWORD_RULE, e.g. "Mrg@7f3k9q2x4" */
export const temporaryPassword = () => `Mrg@${crypto.randomInt(10)}${crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, 'x')}`;
