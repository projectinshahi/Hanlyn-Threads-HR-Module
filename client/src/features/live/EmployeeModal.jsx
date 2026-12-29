import { useNavigate } from 'react-router-dom';
import { PRESENCE, fmtTime } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Avatar, Button, KeyValues, Loaded, Modal, Note, PresenceBadge, StatusBadge, useModal } from '../../components/index.js';
import { LIVE_MS, useApi } from '../../lib/query.js';
import { Timeline } from '../attendance/Timeline.jsx';
import { TimeInside, useMachineArea } from './parts.jsx';

/** Quick view of one person's presence today. modal.open(<EmployeeModal employeeId="MRG-EMP-001" />) */
export function EmployeeModal({ employeeId }) {
  const { clock, can } = useApp(); const modal = useModal(); const go = useNavigate();
  const day = useApi('/attendance/day', { employeeId, date: clock.date }, { refetchInterval: LIVE_MS });
  const profile = can('employees') || can('attendance');
  return <Modal title="Employee details" footer={<><Button onClick={modal.close}>Close</Button>{profile && <Button kind="pri" onClick={() => { modal.close(); go(`/employees/${employeeId}`); }}>Open full profile</Button>}</>}>
    <Loaded query={day}>{(d) => <Details detail={d} />}</Loaded>
  </Modal>;
}

function Details({ detail }) {
  const { departmentName, machineName } = useApp(); const areaOf = useMachineArea(); const { employee: e, record: r } = detail; const last = r.lastEvent;
  return <>
    <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 16 }}><Avatar name={e.name} size={52} /><div><b style={{ fontSize: 17 }}>{e.name}</b><div className="muted">{e.id} · {e.designation} · {departmentName(e.department)}</div>
      <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}><PresenceBadge state={r.state} /><StatusBadge status={r.status} /></div></div></div>
    <div className="mb"><KeyValues rows={[
      ['Premises status', <>{PRESENCE[r.state]}{r.open && <> since {fmtTime(r.open.since)} (<TimeInside since={r.open.since} />)</>}</>],
      ['Last punch location', last ? `${machineName(last.machineId)} · ${areaOf(last.machineId)} at ${fmtTime(last.minute)}` : 'No punch today'],
      ['First IN today', fmtTime(r.firstIn)], ['Category', e.category]]} /></div>
    {r.delayed && <Note tone="orange" className="mb">A gate this employee used today is not fully synced — status may be behind.</Note>}
    <Timeline detail={detail} />
  </>;
}
