import { Icon } from '../../components/index.js';
/** Part F. "/" focuses it; arrows and Enter pick a result. */
export function GlobalSearch() { return <div className="gsearch"><Icon n="search" /><input placeholder="Search employees, IDs, machines…" aria-label="Global search" autoComplete="off" /></div>; }
