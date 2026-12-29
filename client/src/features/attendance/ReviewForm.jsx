import { useState } from 'react';
import { fmtDate } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Button, Field, Loaded, Modal, Note, useModal } from '../../components/index.js';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/query.js';
import { Timeline } from './Timeline.jsx';

/** HR remark on an incomplete day. Stored beside the punches, which never change. */
export function ReviewForm({ employeeId, date }) {
  const modal = useModal(); const { refresh } = useApp(); const query = useApi('/attendance/day', { employeeId, date });
  const [loadedLater] = useState(!query.data); // the pop-up focuses its first field only if that is there at once
  const [remark, setRemark] = useState(''); const [reportedTime, setTime] = useState(''); const [errors, setErrors] = useState({});
  const save = useAction((body) => api.post('/attendance/reviews', body), {
    success: 'Marked as reviewed. Original punch events unchanged.', onSuccess: modal.close,
    onError: (e) => { setErrors(e.fields); if (e.status === 409) { modal.close(); refresh(); } }, // someone else was faster, or the missing punch arrived
  });
  const submit = () => {
    if (remark.trim().length < 5) { setErrors({ remark: 'Add a remark of at least 5 characters' }); return; }
    setErrors({}); save.mutate({ employeeId, date, remark, reportedTime });
  };
  return <Modal title="Review attendance exception" onSubmit={submit} footer={<><Button onClick={modal.close}>Cancel</Button><Button kind="pri" type="submit" icon="check" busy={save.isPending} disabled={!query.data}>Mark as reviewed</Button></>}>
    <Loaded query={query}>{(d) => <>
      <p style={{ margin: '0 0 12px' }}><b>{d.employee.name}</b> · {fmtDate(date)} · {d.record.flags.map((f) => f.type).join(', ')}</p>
      <Note icon="lock" className="mb">Machine events below are read-only. Your remark and any noted time are stored separately and recorded in the audit log.</Note>
      <Timeline detail={d} />
      <div className="fgrid mt">
        <Field label="HR remark" required full error={errors.remark}>{(p) => <textarea {...p} rows={3} autoFocus={loadedLater} value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="e.g. Employee confirmed exit at 06:10 PM via Main Entrance; device did not register OUT." />}</Field>
        <Field label="Actual time reported (optional)" hint="Kept as a note, not written into machine data" error={errors.reportedTime}>{(p) => <input {...p} type="time" value={reportedTime} onChange={(e) => setTime(e.target.value)} />}</Field>
      </div></>}</Loaded></Modal>;
}
