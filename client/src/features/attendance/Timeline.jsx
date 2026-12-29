/** Punch timeline of one day and the note that explains the figures. detail = response of GET /attendance/day */
import { fmtDur, fmtTime } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Empty, EventBadge, Icon, Note, Tag } from '../../components/index.js';

const DOT = { PUNCH: 'P', UNKNOWN: 'Q' };

function Punch({ item }) {
  const { machines, machineName, areaName } = useApp(); const { direction, duplicate } = item;
  return <div className={`tli ${duplicate ? 'P' : DOT[direction] || direction}`} style={duplicate ? { opacity: 0.55 } : undefined}><div className="r1">
    <time>{fmtTime(item.minute)}</time><EventBadge direction={direction} /><span>{machineName(item.machineId)}</span>
    <span className="muted sm">{areaName(machines.find((m) => m.id === item.machineId)?.areaId)} · {item.eventId}</span>
    {duplicate && <Tag>Duplicate — ignored</Tag>}{direction === 'PUNCH' && !duplicate && <Tag>Internal checkpoint</Tag>}</div></div>;
}
function Gap({ item }) {
  if (item.kind === 'inside') return <div className="gap in">Inside premises · {fmtDur(item.minutes)}</div>;
  if (item.kind === 'outside') return <div className="gap out">Outside · {fmtDur(item.minutes)}</div>;
  if (item.kind === 'open') return <div className="gap in">Inside now · {fmtDur(item.minutes)} so far</div>;
  if (item.kind === 'noOut') return <div className="gap x"><Icon n="warn" /> No OUT punch — duration not calculated</div>;
  return <div className="gap x"><Icon n="warn" /> Unpaired — {item.from} followed by {item.to}; no duration counted</div>;
}

export function Timeline({ detail }) {
  const { timeline, record } = detail;
  if (!timeline.length) return record.status === 'On Leave' ? <Empty icon="clock" title="On leave" text="Approved leave for this date." /> : <Empty icon="clock" title="No punches recorded" text="No machine events for this date." />;
  return <div className="tl">{timeline.map((item, i) => (item.kind === 'punch' ? <Punch key={i} item={item} /> : <Gap key={i} item={item} />))}</div>;
}

export function DayExplanation({ detail }) {
  const { record: r, rules } = detail;
  if (r.flags.length) return <Note tone="orange"><b>Exception — duration not calculated.</b> {r.flags.map((f) => f.message).join('; ')}. The original machine events are kept unchanged; HR can add a review remark.</Note>;
  if (r.insideMinutes == null) return null;
  const deducted = r.insideMinutes - r.netMinutes;
  return <Note>Total time inside = sum of {r.pairs.length + (r.open ? 1 : 0)} valid IN→OUT pair(s) = <b>{fmtDur(r.insideMinutes)}</b>{r.provisional && ' (in progress)'}. Break deduction: {deducted ? fmtDur(deducted) : 'none'} ({rules.breakMode === 'fixed' ? `fixed ${rules.breakMin} min when inside > ${rules.breakAfter} h` : `${rules.breakMin} min minus time already spent outside`}). Net working hours = <b>{fmtDur(r.netMinutes)}</b>.</Note>;
}
