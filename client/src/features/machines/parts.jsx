/** Pieces shared by the machine, area and integration pages. */
import { fmtStamp, fmtStampTime, toFactory } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { useModal } from '../../components/index.js';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/query.js';

/** Time of the last data received; with the date when that was not today. */
export function LastSync({ machine }) {
  const { clock } = useApp(); const at = machine.lastSyncedAt;
  return at && toFactory(at).date !== clock.date ? fmtStamp(at) : fmtStampTime(at);
}

/** Asks, then enables or disables a machine: toggle(machine) */
export function useMachineToggle() {
  const modal = useModal();
  const save = useAction((m) => api.patch(`/machines/${m.id}/enabled`, { enabled: !m.enabled }), { success: (_d, m) => `${m.name} ${m.enabled ? 'disabled' : 'enabled'}` });
  return (m) => modal.confirm({
    title: m.enabled ? 'Disable machine?' : 'Enable machine?', okLabel: m.enabled ? 'Disable' : 'Enable', danger: m.enabled, onOk: () => save.mutate(m),
    text: m.enabled ? <>{m.name} will stop sending data to the system. {m.role === 'Premises Gate' && <><b>This is a gate machine</b> — live presence for people using it will freeze.</>}</> : `${m.name} will start sending data again. Run Sync Now to fetch queued punches.`,
  });
}
