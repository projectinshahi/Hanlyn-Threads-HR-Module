/** Pieces shared by the dashboard, live presence and reports. */
import { useState } from 'react';
import { fmtDur, fmtStampTime, fmtTime } from '@mrg/shared';
import { useApp, useNow } from '../../app/AppContext.jsx';
import { Button, Note, toast } from '../../components/index.js';
import { api } from '../../lib/api.js';

/** Name of the area a machine stands in. */
export function useMachineArea() {
  const { machines, areaName } = useApp(); const areaOf = new Map(machines.map((m) => [m.id, m.areaId]));
  return Object.assign((id) => areaName(areaOf.get(id)), { id: (machineId) => areaOf.get(machineId) });
}
/** Current factory minute for one-off use, such as an export. Use useNow() for anything that stays on screen. */
export function useMinuteNow() { const { clock, receivedAt } = useApp(); return () => Math.min(1439, clock.minute + Math.max(0, Date.now() - receivedAt) / 60_000); }

/** Time since a minute of today. Keeps moving without re-rendering the whole page. */
export function TimeInside({ since }) { const now = useNow(); return fmtDur(Math.max(0, now.minute - since)); }

export const Live = ({ children }) => <span className="live"><i />{children}</span>;

/** Warns when a gate has not delivered its latest punches. */
export const SyncNote = ({ notSynced }) => notSynced.length > 0 && <Note tone="orange" className="mt"><b>Some gate data may be delayed.</b> {notSynced.map((m) => `${m.name} (${m.status}, last received ${fmtStampTime(m.lastSyncedAt)})`).join(', ')}. People who used these gates may show their earlier status until the device syncs.</Note>;

export function RefreshButton({ small }) {
  const { refresh } = useApp(); const minute = useMinuteNow(); const [busy, setBusy] = useState(false);
  return <Button small={small} icon="ref" busy={busy} onClick={async () => { setBusy(true); try { await refresh(); toast(`Data refreshed · ${fmtTime(minute())}`); } finally { setBusy(false); } }}>Refresh</Button>;
}

/** Makes a <div> row work like a button, also from the keyboard. */
export const pressable = (onPress) => ({ role: 'button', tabIndex: 0, onClick: onPress, onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPress(); } } });

/** Address with filters; empty ones are left out. */
export const address = (path, params) => { const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString(); return q ? `${path}?${q}` : path; };

/** Writes the audit entry for a finished export. */
export async function recordExport(title, format) {
  try { await api.post('/audit/exports', { module: 'Reports', title, format }); } catch (e) {
    if (e.status !== 404) toast(`The export was saved, but not written to the audit log: ${e.message}`, 'err'); // 404: the audit endpoint is not built yet
  }
}
