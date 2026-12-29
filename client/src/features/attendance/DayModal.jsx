import { useNavigate } from 'react-router-dom';
import { fmtDate, fmtDur, fmtStamp, fmtTime, hm } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Button, Loaded, Mini, Modal, Note, StatusBadge, useModal } from '../../components/index.js';
import { LIVE_MS, useApi } from '../../lib/query.js';
import { ReviewForm } from './ReviewForm.jsx';
import { DayExplanation, Timeline } from './Timeline.jsx';

/** One employee's day: figures, timeline, explanation, review. Open with modal.open(<DayModal employeeId="MRG-EMP-001" date="2026-12-29" />) */
export function DayModal({ employeeId, date }) {
  const { can, clock } = useApp(); const modal = useModal(); const go = useNavigate();
  const query = useApi('/attendance/day', { employeeId, date }, { refetchInterval: date === clock.date ? LIVE_MS : false }); const d = query.data;
  const reviewable = d?.record.status === 'Incomplete' && !d.review && can('attendance', 'edit');
  const footer = <>
    {reviewable && <Button icon="msg" onClick={() => modal.open(<ReviewForm employeeId={employeeId} date={date} />)}>Review exception</Button>}
    <Button onClick={modal.close}>Close</Button>
    {(can('employees') || can('attendance')) && <Button kind="pri" onClick={() => { modal.close(); go(`/employees/${employeeId}`); }}>Open profile</Button>}</>;
  return <Modal title={`${d?.employee.name || employeeId} · ${fmtDate(date)}`} size="w" footer={footer}>
    <Loaded query={query}>{(detail) => { const { record: r, review } = detail; return <>
      <div className="stat4 mb">
        <div className="mini"><span>Status</span><StatusBadge status={r.status} /></div>
        <Mini label="First IN">{fmtTime(r.firstIn)}</Mini><Mini label="Last OUT">{r.open ? 'Inside' : fmtTime(r.lastOut)}</Mini>
        <Mini label="Time inside">{fmtDur(r.insideMinutes)}</Mini><Mini label="Net working">{fmtDur(r.netMinutes)}</Mini>
        <Mini label="Late by / Early">{r.lateBy ? fmtDur(r.lateBy) : '—'} / {r.earlyBy ? fmtDur(r.earlyBy) : '—'}</Mini></div>
      <DayExplanation detail={detail} />
      <h4 className="sec">Punch timeline <span className="muted sm">(machine records — read only)</span></h4>
      <Timeline detail={detail} />
      {review && <Note tone="green" className="mt"><b>Reviewed by {review.reviewedBy}</b> on {fmtStamp(review.reviewedAt)} — “{review.remark}”{review.reportedTime && ` · HR-noted actual OUT: ${fmtTime(hm(review.reportedTime))} (stored separately, device record unchanged)`}</Note>}
    </>; }}</Loaded></Modal>;
}
