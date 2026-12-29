/** Turns report values into text. The table, search, CSV, Excel and PDF all use it, so they always agree. */
import { fmtDate, fmtDur, fmtTime, inr } from '@mrg/shared';

/** column: { type, digits? } from the server. Plain counts stay numbers, so Excel can add them up. */
export function formatValue({ type, digits }, v) {
  if (v == null) return '—';
  if (type === 'date') return fmtDate(v);
  if (type === 'time') return typeof v === 'number' ? fmtTime(v) : v; // "Inside" instead of a last OUT
  if (type === 'duration') return fmtDur(v);
  if (type === 'percent') return `${v.toFixed(1)}%`;
  if (type === 'money') return inr(v);
  return type === 'number' && digits != null ? v.toFixed(digits) : v;
}
/** Text among times sorts after every time. */
export const sortValue = ({ type }, v) => (type === 'time' && typeof v === 'string' ? Infinity : v);
