import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * Page filters live in the URL, so a link can open a page already filtered.
 *   const [f, setF, clear] = useFilters({ date: today, department: '', status: '' });
 *   setF({ status: 'Late' })
 * Values equal to the default are left out of the URL.
 */
export function useFilters(defaults) {
  const [params, setParams] = useSearchParams();
  const key = JSON.stringify(defaults);
  const values = useMemo(() => Object.fromEntries(Object.entries(JSON.parse(key)).map(([k, d]) => [k, params.get(k) ?? d])), [params, key]);
  const set = useCallback((patch) => setParams((prev) => {
    const next = new URLSearchParams(prev); const d = JSON.parse(key);
    for (const [k, v] of Object.entries(patch)) { if (v === undefined || v === null || String(v) === String(d[k] ?? '')) next.delete(k); else next.set(k, v); }
    return next;
  }, { replace: true }), [setParams, key]);
  const clear = useCallback(() => setParams((prev) => { const next = new URLSearchParams(prev); Object.keys(JSON.parse(key)).forEach((k) => next.delete(k)); return next; }, { replace: true }), [setParams, key]);
  return [values, set, clear];
}
/** Case-insensitive search over some text fields. */
export const matches = (q, ...fields) => !q || fields.join(' ').toLowerCase().includes(q.trim().toLowerCase());
