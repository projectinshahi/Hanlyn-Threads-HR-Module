import { fmtDur, fmtTime, hm } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Empty, ExportButtons, Loaded, PageHead, Table } from '../../components/index.js';
import { useApi } from '../../lib/query.js';
import { useFilters } from '../../lib/useFilters.js';
import { Colored, Count, RangeFilters, dayKey, matchesPerson, rangeText, useLive, useOpenDay, usePersonColumns } from './parts.jsx';

export default function LatePage() {
  const { clock, rules, machineName } = useApp(); const openDay = useOpenDay(); const person = usePersonColumns();
  const [f, setF] = useFilters({ from: clock.date, to: clock.date, q: '', department: '' });
  const query = useApi('/attendance/late', { from: f.from, to: f.to, department: f.department }, useLive(f.to)); const rows = (query.data?.rows || []).filter(matchesPerson(f.q));
  const start = fmtTime(hm(rules.start));

  const columns = [
    person.name, person.department, { key: 'shift', label: 'Shift Start', sortable: false, nowrap: true, render: () => <>{start} <span className="muted sm">+{rules.grace}m grace</span></> },
    { key: 'firstIn', label: 'Actual Arrival', nowrap: true, render: (r) => fmtTime(r.firstIn) }, { key: 'lateBy', label: 'Late Duration', num: true, nowrap: true, render: (r) => <Colored bold tone="orange">{fmtDur(r.lateBy)}</Colored> },
    person.date, { key: 'machine', label: 'Machine', sort: (r) => machineName(r.firstInMachineId), render: (r) => machineName(r.firstInMachineId) },
  ];
  const build = () => ({
    file: 'Late_Arrivals', title: 'Late Arrival Report', subtitle: rangeText(query.data), rows,
    columns: [person.exportId, person.exportName, person.exportDepartment, { label: 'Shift Start', value: () => start }, { label: 'Grace (min)', value: () => rules.grace }, { label: 'Actual Arrival', value: (r) => fmtTime(r.firstIn) }, { label: 'Late Duration', value: (r) => fmtDur(r.lateBy) }, person.exportDate],
  });
  return <>
    <PageHead title="Late Arrivals" text={`Employees whose first gate IN was after ${start} plus the ${rules.grace}-minute grace period. Late duration is counted from ${rules.lateFrom === 'grace' ? 'the end of the grace period' : 'shift start'}.`}><ExportButtons build={build} /></PageHead>
    <div className="card"><div className="filters"><RangeFilters f={f} setF={setF} /><Count>{rows.length} late arrivals</Count></div>
      <Loaded query={query}>{() => <Table caption="Late arrivals" columns={columns} rows={rows} rowKey={dayKey} onRow={openDay} sort={{ key: 'lateBy', dir: -1 }} resetKey={JSON.stringify(f)} empty={<Empty icon="clock" title="No late arrivals" text="Nobody arrived after the grace period in this range." />} />}</Loaded></div>
  </>;
}
