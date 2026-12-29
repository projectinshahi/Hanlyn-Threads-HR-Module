import { useNavigate } from 'react-router-dom';
import { Badge, Button, IconButton, Loaded, PageHead, Person, SearchInput, Table, Tag, useModal } from '../../components/index.js';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/query.js';
import { matches, useFilters } from '../../lib/useFilters.js';
import { DepartmentForm } from './DepartmentForm.jsx';

export default function DepartmentsPage() {
  const { can } = useApp(); const modal = useModal(); const go = useNavigate(); const editable = can('departments', 'edit'); const seesPeople = can('employees');
  const [f, setF] = useFilters({ q: '' }); const list = useApi('/departments');
  const setActive = useAction(({ code, active }) => api.patch(`/departments/${code}/status`, { active }), { success: 'Department updated' });
  const view = (d) => go(`/employees?department=${d.code}`);
  const toggle = (d) => modal.confirm({
    title: d.active ? 'Deactivate department?' : 'Activate department?', okLabel: d.active ? 'Deactivate' : 'Activate', danger: d.active,
    text: d.active ? `${d.name} will be hidden from new employee assignment. Existing employees stay in it.` : `${d.name} will be available again.`,
    onOk: () => setActive.mutate({ code: d.code, active: !d.active }),
  });
  const columns = [
    { key: 'name', label: 'Department Name', render: (d) => <b>{d.name}</b> },
    { key: 'code', label: 'Code', render: (d) => <Tag>{d.code}</Tag> },
    { key: 'head', label: 'Department Head', sort: (d) => d.head?.name || '', render: (d) => (d.head ? <Person name={d.head.name} sub={d.head.designation} size={26} /> : <span className="muted">Not assigned</span>) },
    { key: 'total', label: 'Total Employees', num: true }, { key: 'presentToday', label: 'Present Today', num: true }, { key: 'absentToday', label: 'Absent Today', num: true },
    { key: 'attendancePct', label: 'Attendance %', num: true, render: (d) => <span className="nw"><b>{d.attendancePct.toFixed(1)}%</b></span> },
    { key: 'active', label: 'Status', sort: (d) => (d.active ? 1 : 0), render: (d) => <Badge>{d.active ? 'Active' : 'Inactive'}</Badge> },
    { key: 'actions', label: 'Actions', sortable: false, render: (d) => <span className="nw">
      {seesPeople && <IconButton icon="users" label={`View employees of ${d.name}`} title="View employees" onClick={() => view(d)} />}
      {editable && <><IconButton icon="edit" label={`Edit ${d.name}`} title="Edit / assign manager" onClick={() => modal.open(<DepartmentForm department={d} />)} />
        <IconButton icon={d.active ? 'ban' : 'check'} label={`${d.active ? 'Deactivate' : 'Activate'} ${d.name}`} title={d.active ? 'Deactivate' : 'Activate'} onClick={() => toggle(d)} /></>}
    </span> },
  ];
  return <>
    <PageHead title="Departments" text="Department master, heads and today’s attendance by department.">{editable && <Button kind="pri" icon="plus" onClick={() => modal.open(<DepartmentForm />)}>Add Department</Button>}</PageHead>
    <Loaded query={list}>{({ rows }) => <div className="card"><div className="filters"><SearchInput value={f.q} onChange={(q) => setF({ q })} placeholder="Search department" /></div>
      <Table caption="Departments" rowKey="code" columns={columns} rows={rows.filter((d) => matches(f.q, d.name, d.code))} resetKey={f.q} onRow={seesPeople ? view : undefined} /></div>}</Loaded>
  </>;
}
