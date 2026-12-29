import { useCallback, useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';

/**
 * The page is drawn a moment after the address changes, and the router hands out the drawn state. A second quick change
 * must build on the address itself, or it would undo the first one.
 */
const newest = (drawn, pathname) => new URLSearchParams(window.location.pathname === pathname ? window.location.search : drawn);

/**
 * Page filters live in the URL, so a link can open a page already filtered.
 *   const [f, setF, clear] = useFilters({ date: today, department: '', status: '' });
 *   setF({ status: 'Late' })
 * Values equal to the default are left out of the URL.
 */
export function useFilters(defaults) {
  const [params, setParams] = useSearchParams(); const { pathname } = useLocation();
  const key = JSON.stringify(defaults);
  const values = useMemo(() => Object.fromEntries(Object.entries(JSON.parse(key)).map(([k, d]) => [k, params.get(k) ?? d])), [params, key]);
  const set = useCallback((patch) => setParams((prev) => {
    const next = newest(prev, pathname); const d = JSON.parse(key);
    for (const [k, v] of Object.entries(patch)) { if (v === undefined || v === null || String(v) === String(d[k] ?? '')) next.delete(k); else next.set(k, v); }
    return next;
  }, { replace: true }), [setParams, key, pathname]);
  const clear = useCallback(() => setParams((prev) => { const next = newest(prev, pathname); Object.keys(JSON.parse(key)).forEach((k) => next.delete(k)); return next; }, { replace: true }), [setParams, key, pathname]);
  return [values, set, clear];
}
/** Case-insensitive search over some text fields. */
export const matches = (q, ...fields) => !q || fields.join(' ').toLowerCase().includes(q.trim().toLowerCase());
