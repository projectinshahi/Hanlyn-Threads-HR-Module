/** Reviews incomplete punch days of a month in one go. The machine events stay as they are. */
import { useState } from 'react';
import { fmtDayMonth, fmtMonth } from '@mrg/shared';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/query.js';
import { Button, Empty, Field, Loaded, Modal, useModal } from '../../components/index.js';
import { DayModal } from '../attendance/DayModal.jsx';
import { EmployeeCell, useMonthApi } from './parts.jsx';

export function ExceptionsModal({ month }) {
  const modal = useModal(); const query = useMonthApi(`/payroll/runs/${month}`); const list = query.data?.exceptions || []; const people = new Map((query.data?.rows || []).map((r) => [r.employee.id, r.employee]));
  const [skipped, setSkipped] = useState([]); const [remark, setRemark] = useState('Verified with line supervisor — present full day'); const [error, setError] = useState(''); const chosen = list.map((e) => e.employeeId).filter((id) => !skipped.includes(id));
  const save = useAction((body) => api.post(`/payroll/runs/${month}/exceptions`, body), { success: ({ reviewed: n }) => `${n} exception day${n === 1 ? '' : 's'} reviewed — records ready`, onSuccess: modal.close, onError: (e) => setError(e.fields?.remark || e.fields?.employeeIds || '') });
  const submit = () => { if (!chosen.length) return setError('Select at least one employee'); if (remark.trim().length < 5) return setError('Add a remark'); setError(''); return save.mutate({ employeeIds: chosen, remark: remark.trim() }); };
  return <Modal title={`Review attendance exceptions · ${fmtMonth(month)}`} size="w" onSubmit={submit} footer={<><Button onClick={modal.close}>Cancel</Button><Button kind="pri" type="submit" icon="check" busy={save.isPending} disabled={!list.length}>Mark selected as reviewed</Button></>}>
    <Loaded query={query}>{() => (!list.length ? <Empty icon="ok" title="No pending exceptions" /> : <>
      <p className="muted" style={{ marginTop: 0 }}>These employees have incomplete punch days not yet reviewed. Confirming records an HR review in the existing Incomplete Punches module — the original machine events stay unchanged — and pays the day as present.</p>
      <div className="tw"><table className="t"><thead><tr><th><input type="checkbox" checked={!skipped.length} aria-label="Select all" onChange={(e) => setSkipped(e.target.checked ? [] : list.map((x) => x.employeeId))} /></th><th>Employee</th><th>Pending days</th><th aria-label="Timeline" /></tr></thead><tbody>
        {list.map(({ employeeId: id, days }) => <tr key={id}><td><input type="checkbox" checked={!skipped.includes(id)} aria-label={`Select ${people.get(id)?.name || id}`} onChange={(e) => setSkipped((s) => (e.target.checked ? s.filter((x) => x !== id) : [...s, id]))} /></td><td>{people.has(id) ? <EmployeeCell employee={people.get(id)} /> : id}</td>
          <td className="sm">{days.map((d) => <div key={d.date}>{fmtDayMonth(d.date)} — {d.type}</div>)}</td><td><Button small onClick={() => modal.open(<DayModal employeeId={id} date={days[0].date} />)}>Timeline</Button></td></tr>)}</tbody></table></div>
      <div className="mt"><Field label="HR remark" required error={error}>{(p) => <input {...p} value={remark} onChange={(e) => setRemark(e.target.value)} />}</Field></div></>)}</Loaded>
  </Modal>;
}
