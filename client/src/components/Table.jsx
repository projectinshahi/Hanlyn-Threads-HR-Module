import { useMemo, useState } from 'react';
import { Icon } from './Icon.jsx';
import { Empty, Tip } from './ui.jsx';

/**
 * Sortable, paged table.
 * columns: [{ key, label, num?, nowrap?, sortable? (default true), sort?: (row) => value, render?: (row) => node, tip? }]
 * Give resetKey something that changes with the filters, so the table goes back to page 1.
 */
export function Table({ columns, rows, rowKey = 'id', onRow, sort: initial, size: initialSize = 10, paged = true, caption, empty, resetKey }) {
  const [sort, setSort] = useState(initial || null); // { key, dir: 1 | -1 }
  const [size, setSize] = useState(initialSize);
  const [state, setState] = useState({ page: 1, resetKey });
  const page = state.resetKey === resetKey ? state.page : 1;
  const setPage = (p) => setState({ page: p, resetKey });

  const sorted = useMemo(() => {
    const c = sort && columns.find((x) => x.key === sort.key);
    if (!c) return rows;
    const get = c.sort || ((r) => r[c.key]);
    return [...rows].sort((a, b) => {
      const x = get(a); const y = get(b);
      if (x == null || y == null) return (x == null ? (y == null ? 0 : -1) : 1) * sort.dir;
      return (typeof x === 'string' ? x.localeCompare(String(y)) : x - y) * sort.dir;
    });
  }, [rows, sort, columns]);

  const pages = Math.max(1, Math.ceil(sorted.length / size)); const at = Math.min(page, pages);
  const shown = paged ? sorted.slice((at - 1) * size, at * size) : sorted;
  const first = Math.max(1, at - 2); const last = Math.min(pages, first + 4);
  const numbers = [...(first > 1 ? [1, ...(first > 2 ? ['a'] : [])] : []), ...Array.from({ length: last - first + 1 }, (_, i) => first + i), ...(last < pages ? [...(last < pages - 1 ? ['b'] : []), pages] : [])];
  const id = (r, i) => (typeof rowKey === 'function' ? rowKey(r) : r[rowKey]) ?? i;

  return <>
    <div className="tw"><table className="t">
      {caption && <caption className="sr">{caption}</caption>}
      <thead><tr>{columns.map((c) => <th key={c.key} className={c.num ? 'num' : ''} aria-sort={sort?.key === c.key ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}>
        {c.sortable === false ? c.label : <button type="button" onClick={() => { setSort({ key: c.key, dir: sort?.key === c.key ? -sort.dir : 1 }); setPage(1); }}>{c.label}{sort?.key === c.key && <Icon n={sort.dir > 0 ? 'cu' : 'cd'} />}</button>}{c.tip && <Tip text={c.tip} />}</th>)}</tr></thead>
      <tbody>{shown.length ? shown.map((r, i) => <tr key={id(r, i)} {...(onRow ? { className: 'click', tabIndex: 0, onClick: () => onRow(r), onKeyDown: (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onRow(r); } } } : {})}>
        {columns.map((c) => <td key={c.key} className={`${c.num ? 'num ' : ''}${c.nowrap ? 'nw' : ''}`}>{c.render ? c.render(r) : r[c.key] ?? '—'}</td>)}</tr>)
        : <tr><td colSpan={columns.length}>{empty || <Empty title="No matching records" text="Try clearing a filter or changing the date range." />}</td></tr>}</tbody>
    </table></div>
    {paged && sorted.length > 0 && <div className="pager"><span>Showing {(at - 1) * size + 1}–{Math.min(sorted.length, at * size)} of {sorted.length.toLocaleString('en-IN')}</span>
      <label className="nw">Rows <select value={size} onChange={(e) => { setSize(+e.target.value); setPage(1); }}>{[8, 10, 25, 50, 100].map((n) => <option key={n}>{n}</option>)}</select></label>
      <div className="r"><button type="button" disabled={at <= 1} onClick={() => setPage(at - 1)} aria-label="Previous page"><Icon n="cl" /></button>
        {numbers.map((n) => (typeof n === 'string' ? <span key={n}>…</span> : <button type="button" key={n} className={n === at ? 'on' : ''} aria-label={`Page ${n}`} aria-current={n === at ? 'page' : undefined} onClick={() => setPage(n)}>{n}</button>))}
        <button type="button" disabled={at >= pages} onClick={() => setPage(at + 1)} aria-label="Next page"><Icon n="cr" /></button></div></div>}
  </>;
}
