import { z } from 'zod';
import { isDate, isMonth } from '@mrg/shared';
import { badRequest } from './errors.js';

export { z };
export const zDate = z.string().refine(isDate, 'Use a date like 2026-12-29');
export const zMonth = z.string().refine(isMonth, 'Use a month like 2026-12');
/** Optional query filter: '' and missing both mean "no filter". */
export const zFilter = z.string().trim().max(100).optional().transform((v) => v || undefined);

/** Parses input against a zod schema or throws the standard 400 with per-field messages. */
export function parse(schema, input) {
  const r = schema.safeParse(input ?? {});
  if (r.success) return r.data;
  const fields = {};
  for (const i of r.error.issues) { const k = i.path.join('.') || '_'; fields[k] ??= i.message; }
  throw badRequest(Object.values(fields)[0] || 'Some values are not valid.', fields);
}
