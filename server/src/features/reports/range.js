/** Date filters shared by the reports and the dashboard. */
import { addDays, diffDays } from '@mrg/shared';
import { z, zDate } from '../../core/validate.js';
import { badRequest } from '../../core/errors.js';
import { isWorkDay } from '../attendance/engine.js';
import { PunchEvent } from '../../models/index.js';

export const MAX_DAYS = 92;
export const zOptionalDate = z.preprocess((v) => v || undefined, zDate.optional());

/** First date in the punch register, or today when it is empty. */
export const registerStart = async (today) => (await PunchEvent.findOne({}, 'date').sort('date').lean())?.date || today;
export const clampDate = (date, first, today) => (date > today ? today : date < first ? first : date);

/** Puts the dates in order and keeps them inside the register. */
export function resolveRange(from, to, first, today) {
  const [a, b] = (from <= to ? [from, to] : [to, from]).map((d) => (d > today ? today : d));
  if (diffDays(b, a) >= MAX_DAYS) throw badRequest(`Choose at most ${MAX_DAYS} days`, { from: `Choose at most ${MAX_DAYS} days` });
  return { from: clampDate(a, first, today), to: clampDate(b, first, today) };
}
/** The last `count` working days up to and including `date`, oldest first. */
export function workDaysUpTo(date, count, first, rules) {
  const out = [];
  for (let d = date; d >= first && out.length < count; d = addDays(d, -1)) if (isWorkDay(d, rules)) out.unshift(d);
  return out;
}
