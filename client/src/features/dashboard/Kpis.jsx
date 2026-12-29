import { fmtDayMonth, fmtDur, fmtTime, hm } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Icon, Kpi } from '../../components/index.js';

/** better: 'more' | 'less' | null (neither) — decides the colour of a change. */
function change(value, before, { better, text = String, against }) {
  if (value == null || before == null) return { compare: 'No comparison' };
  const d = value - before; const good = better === 'more' ? d >= 0 : d <= 0;
  return { compare: <><Icon n={d >= 0 ? 'tup' : 'tdn'} />{d >= 0 ? '+' : '−'}{text(Math.abs(d))} vs {against}</>, compareTone: d === 0 || !better ? '' : good ? 'up' : 'down' };
}

/** The eight figures on top. Inside and outside are always live; the rest follow the selected date. */
export function Kpis({ d, onOpen }) {
  const { rules } = useApp(); const { summary: s, previous: p, live, history } = d; const isToday = d.date === d.now.date;
  const day = d.previousDate ? fmtDayMonth(d.previousDate) : ''; const sameTime = 'same time prev. day'; const past = (key) => history.map((x) => x[key]); const n = (v) => v.toLocaleString('en-IN');
  const average = isToday && p?.averageNet != null ? { compare: `In progress · prev. day ${fmtDur(p.averageNet)}` } : change(s.averageNet, p?.averageNet, { better: 'more', text: fmtDur, against: day });
  const cards = [
    ['total', 'Total Employees', n(s.total), 'users', 'blue', past('total'), 'Active employees in the selected department/category.', change(s.total, p?.total, { better: 'more', against: day })],
    ['present', 'Present Today', n(s.present), 'uchk', 'green', past('present'), 'Employees with at least one valid punch (includes Late, Half Day and Incomplete).', change(s.present, p?.present, { better: 'more', against: day })],
    ['inside', 'Currently Inside Office', n(live.inside), 'door', 'green', d.insideSeries, 'Live: employees whose latest gate punch is IN. Compared with the same time on the previous working day.', change(live.inside, d.previousInside, { better: 'more', against: sameTime })],
    ['outside', 'Currently Outside', n(live.outside), 'out', 'grey', d.insideSeries.map((v) => live.total - v), 'Live: last gate punch is OUT, or not arrived / absent / on leave.', change(live.outside, d.previousInside == null ? null : live.total - d.previousInside, { better: null, against: sameTime })],
    ['absent', 'Absent Today', n(s.absent), 'ux', 'red', past('absent'), 'No punch recorded and no approved leave.', change(s.absent, p?.absent, { better: 'less', against: day })],
    ['late', 'Late Arrivals', n(s.late), 'clock', 'orange', past('late'), `First IN after ${fmtTime(hm(rules.start))} + ${rules.grace} min grace.`, change(s.late, p?.late, { better: 'less', against: day })],
    ['incomplete', 'Incomplete Punches', n(s.incomplete), 'warn', 'orange', past('incomplete'), 'Unmatched or ambiguous punch sequences that need HR review.', change(s.incomplete, p?.incomplete, { better: 'less', against: day })],
    ['avg', isToday ? 'Avg Working Hours (so far)' : 'Average Working Hours', fmtDur(s.averageNet), 'timer', 'purple', past('averageNet').map((v) => v || 0), 'Average net working hours (time inside minus break rule) for employees with complete punch pairs.', average],
  ];
  return <div className="kpis">{cards.map(([key, label, value, icon, tone, trend, tip, compare]) => <Kpi key={key} {...{ label, value, icon, tone, trend, tip }} {...compare} onClick={() => onOpen(key)} />)}</div>;
}
