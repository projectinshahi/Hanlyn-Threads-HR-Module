import { r2 } from '@mrg/shared';
/** Half days on a day off cost nothing, so they are not unpaid. */
export const unpaidDays = ({ attendance: a }) => r2(a.unpaidLeave + a.absent + (a.half - (a.halfOff || 0)) * 0.5);
