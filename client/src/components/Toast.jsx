import { useSyncExternalStore } from 'react';
import { Icon } from './Icon.jsx';

let items = []; let seq = 0; const listeners = new Set();
const set = (next) => { items = next; listeners.forEach((f) => f()); };
/** kind: ok | err | warn. Can be called from anywhere. */
export function toast(message, kind = 'ok') { const id = ++seq; set([...items, { id, message, kind }]); setTimeout(() => set(items.filter((t) => t.id !== id)), 4200); }
export function Toasts() {
  const list = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => items);
  return <div className="toasts" aria-live="polite">{list.map((t) => <div key={t.id} className={`toast ${t.kind}`} role="status"><Icon n={t.kind === 'ok' ? 'ok' : 'warn'} /><span>{t.message}</span></div>)}</div>;
}
