import { PASSWORD_HINT, PASSWORD_RULE } from '@mrg/shared';
import { z } from '../../core/validate.js';

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** bcrypt ignores everything after 72 bytes, so longer passwords would be weaker than they look. */
export const newPassword = z.string(PASSWORD_HINT).regex(PASSWORD_RULE, PASSWORD_HINT).refine((p) => Buffer.byteLength(p) <= 72, 'Use at most 72 characters');
