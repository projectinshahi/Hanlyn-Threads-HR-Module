import { useState } from 'react';
import { addDays, fmtDayMonth, fmtTime } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { COLORS, Card, Chart, DateInput, Loaded, Segmented } from '../../components/index.js';
import { LIVE_MS, useApi } from '../../lib/query.js';

const RANGES = [['today', 'Today'], ['7', 'Last 7 Days'], ['30', 'Last 30 Days'], ['custom', 'Custom']];

export function TrendCard({ department, category }) {
  const { clock } = useApp(); const [range, setRange] = useState('7'); const [dates, setDates] = useState({ from: addDays(clock.date, -13), to: clock.date });
  const trend = useApi('/dashboard/trend', { range, department, category, ...(range === 'custom' ? dates : {}) }, { refetchInterval: LIVE_MS });
  return <Card title="Attendance Trend" right={<><Segmented items={RANGES} value={range} onChange={setRange} />{range === 'custom' && <><DateInput label="From" value={dates.from} onChange={(from) => setDates({ ...dates, from })} /><DateInput label="To" value={dates.to} onChange={(to) => setDates({ ...dates, to })} /></>}</>}>
    <Loaded query={trend}>{(d) => (d.kind === 'today' ? <Today {...d} /> : <Days days={d.days} />)}</Loaded></Card>;
}

const Item = ({ color, children }) => <span><i style={{ background: color }} />{children}</span>;

function Today({ points, live }) {
  const line = (label, key, color, extra) => ({ label, data: points.map((p) => p[key]), borderColor: color, tension: 0.3, pointRadius: 0, ...extra });
  return <><div className="legend">{[['Present', live.present, 'green'], ['Absent', live.absent, 'red'], ['Late', live.late, 'orange'], ['On Leave', live.leave, 'purple']].map(([l, v, c]) => <Item key={l} color={COLORS[c]}>{l} <b>{v}</b></Item>)}<span className="muted">Lines: inside office vs arrived, every 30 min</span></div>
    <Chart type="line" label="Attendance trend chart" options={{ scales: { x: { ticks: { maxTicksLimit: 8 } }, y: { beginAtZero: true } } }}
      data={{ labels: points.map((p) => fmtTime(p.minute)), datasets: [line('Inside office', 'inside', COLORS.green, { backgroundColor: 'rgba(22,163,74,.1)', fill: true }), line('Arrived (cumulative)', 'arrived', COLORS.blue, { borderDash: [5, 4] })] }} /></>;
}

function Days({ days }) {
  const onTime = ['Present (on time)', days.map((s) => s.present - s.late), COLORS.green]; const late = ['Late', days.map((s) => s.late), COLORS.orange]; const absent = ['Absent', days.map((s) => s.absent), COLORS.red]; const leave = ['On Leave', days.map((s) => s.leave), COLORS.purple];
  const perDay = (v) => (days.length ? Math.round(v.reduce((a, b) => a + b, 0) / days.length) : 0);
  const bar = ([label, data, backgroundColor], extra) => ({ label, data, backgroundColor, stack: 's', ...extra });
  return <><div className="legend">{[onTime, late, absent, leave].map(([l, v, c]) => <Item key={l} color={c}>{l} <b>{perDay(v)}</b>/day</Item>)}<span className="muted">{days.length} working days</span></div>
    <Chart type="bar" label="Attendance trend chart" options={{ scales: { x: { stacked: true, ticks: { maxTicksLimit: 12 } }, y: { stacked: true, beginAtZero: true } } }}
      data={{ labels: days.map((s) => fmtDayMonth(s.date)), datasets: [bar(onTime, { borderRadius: 2 }), bar(late), bar(leave), bar(absent, { borderRadius: 2 })] }} /></>;
}
