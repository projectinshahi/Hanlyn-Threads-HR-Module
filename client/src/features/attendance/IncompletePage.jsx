import { addDays, fmtTime } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Badge, Empty, ExportButtons, Loaded, PageHead, Select, Table, useModal } from '../../components/index.js';
import { useApi } from '../../lib/query.js';
import { useFilters } from '../../lib/useFilters.js';
import { RangeFilters, RowButton, dayKey, matchesPerson, rangeText, useLive, useOpenDay, usePersonColumns } from './parts.jsx';
import { ReviewForm } from './ReviewForm.jsx';

const lastValid = (r) => (r.lastValid ? `${fmtTime(r.lastValid.minute)} ${r.lastValid.direction}` : '—');

export default function IncompletePage() {
  const { can, clock, machineName } = useApp(); const modal = useModal(); const openDay = useOpenDay(); const person = usePersonColumns(); const mayReview = can('attendance', 'edit');
  const [f, setF] = useFilters({ from: addDays(clock.date, -13), to: clock.date, q: '', department: '', status: 'Pending' });
  const query = useApi('/attendance/incomplete', { from: f.from, to: f.to, department: f.department }, useLive(f.to)); const all = (query.data?.rows || []).filter(matchesPerson(f.q));
  const rows = all.filter((r) => !f.status || (f.status === 'Reviewed') === !!r.review); const pending = all.filter((r) => !r.review).length;

  const columns = [
    person.name, person.date, { key: 'lastValid', label: 'Last Valid Punch', sortable: false, nowrap: true, render: lastValid },
    { key: 'missing', label: 'Missing Event', sort: (r) => r.flags[0].type, render: (r) => <><b>{r.flags[0].type}</b><br /><small className="muted">{r.flags[0].message}</small></> },
    { key: 'machine', label: 'Machine', sort: (r) => machineName(r.flags[0].machineId), render: (r) => <span className="nw">{machineName(r.flags[0].machineId)}</span> },
    { key: 'remarks', label: 'Remarks', sortable: false, render: (r) => (r.review ? <><Badge>Reviewed</Badge><br /><small className="muted">{r.review.remark} — {r.review.reviewedBy}</small></> : <Badge>Pending</Badge>) },
    { key: 'action', label: 'Action', sortable: false, render: (r) => (r.review ? <RowButton onClick={() => openDay(r)}>View</RowButton> : mayReview ? <RowButton kind="pri" onClick={() => modal.open(<ReviewForm employeeId={r.employeeId} date={r.date} />)}>Review</RowButton> : '—') },
  ];
  const build = () => ({
    file: 'Incomplete_Punches', title: 'Incomplete Punch Report', subtitle: rangeText(query.data), rows,
    columns: [person.exportId, person.exportName, person.exportDate, { label: 'Last Valid Punch', value: lastValid }, { label: 'Missing Event', value: (r) => r.flags[0].type }, { label: 'Detail', value: (r) => r.flags[0].message }, { label: 'Machine', value: (r) => machineName(r.flags[0].machineId) }, { label: 'Review', value: (r) => (r.review ? `Reviewed: ${r.review.remark}` : 'Pending') }],
  });
  return <>
    <PageHead title="Incomplete Punches" text="Unmatched, missing or ambiguous punch sequences. HR adds a remark and marks each one reviewed — the original machine events are never changed."><ExportButtons build={build} /></PageHead>
    <div className="card"><div className="filters"><RangeFilters f={f} setF={setF} /><Select label="Review status" all="All" options={[['Pending', `Pending (${pending})`], ['Reviewed', `Reviewed (${all.length - pending})`]]} value={f.status} onChange={(status) => setF({ status })} /></div>
      <Loaded query={query}>{() => <Table caption="Incomplete punches" columns={columns} rows={rows} rowKey={dayKey} onRow={openDay} resetKey={JSON.stringify(f)} empty={<Empty icon="ok" title={f.status === 'Pending' ? 'All caught up' : 'No exceptions'} text="No incomplete punch records in this range." />} />}</Loaded></div>
  </>;
}
