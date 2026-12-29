import { addDays, fmtDur, fmtTime, hm } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Empty, ExportButtons, Loaded, PageHead, StatusBadge, Table } from '../../components/index.js';
import { useApi } from '../../lib/query.js';
import { useFilters } from '../../lib/useFilters.js';
import { Colored, Count, RangeFilters, dayKey, matchesPerson, rangeText, useLive, useOpenDay, usePersonColumns } from './parts.jsx';

export default function EarlyPage() {
  const { clock, rules } = useApp(); const openDay = useOpenDay(); const person = usePersonColumns();
  const [f, setF] = useFilters({ from: addDays(clock.date, -1), to: clock.date, q: '', department: '' });
  const query = useApi('/attendance/early', { from: f.from, to: f.to, department: f.department }, useLive(f.to)); const rows = (query.data?.rows || []).filter(matchesPerson(f.q));
  const end = fmtTime(hm(rules.end));

  const columns = [
    person.name, person.department, { key: 'shift', label: 'Shift End', sortable: false, nowrap: true, render: () => end }, { key: 'lastOut', label: 'Actual Exit', nowrap: true, render: (r) => fmtTime(r.lastOut) },
    { key: 'earlyBy', label: 'Left Early By', num: true, nowrap: true, render: (r) => <Colored bold tone="red">{fmtDur(r.earlyBy)}</Colored> }, { key: 'netMinutes', label: 'Net Hours', num: true, nowrap: true, render: (r) => fmtDur(r.netMinutes) },
    person.date, { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
  ];
  const build = () => ({
    file: 'Early_Departures', title: 'Early Exit Report', subtitle: rangeText(query.data), rows,
    columns: [person.exportId, person.exportName, person.exportDepartment, { label: 'Shift End', value: () => end }, { label: 'Actual Exit', value: (r) => fmtTime(r.lastOut) }, { label: 'Left Early By', value: (r) => fmtDur(r.earlyBy) }, { label: 'Net Hours', value: (r) => fmtDur(r.netMinutes) }, person.exportDate],
  });
  return <>
    <PageHead title="Early Departures" text={`Employees whose final gate OUT was before ${end}${rules.earlyGrace ? ` minus ${rules.earlyGrace} min tolerance` : ''}. Employees still inside today are not counted.`}><ExportButtons build={build} /></PageHead>
    <div className="card"><div className="filters"><RangeFilters f={f} setF={setF} /><Count>{rows.length} early departures</Count></div>
      <Loaded query={query}>{() => <Table caption="Early departures" columns={columns} rows={rows} rowKey={dayKey} onRow={openDay} sort={{ key: 'earlyBy', dir: -1 }} resetKey={JSON.stringify(f)} empty={<Empty icon="out" title="No early departures" />} />}</Loaded></div>
  </>;
}
