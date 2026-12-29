import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { fmtDate } from '@mrg/shared';
import { Badge, Button, CategorySelect, DepartmentSelect, Empty, ExportButtons, IconButton, Loaded, PageHead, Person, SearchInput, Select, Table, Tag, useModal } from '../../components/index.js';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/query.js';
import { matches, useFilters } from '../../lib/useFilters.js';
import { AddEmployee, EditEmployee } from './EmployeeForm.jsx';

export default function EmployeesPage() {
  const { can, departmentName } = useApp(); const modal = useModal(); const go = useNavigate(); const editable = can('employees', 'edit');
  const [f, setF] = useFilters({ q: '', department: '', designation: '', category: '', status: 'Active' });
  const list = useApi('/employees'); const all = useMemo(() => list.data?.rows || [], [list.data]);
  const rows = useMemo(() => all.filter((e) => matches(f.q, e.name, e.id, e.deviceUserId) && (!f.department || e.department === f.department) && (!f.designation || e.designation === f.designation) && (!f.category || e.category === f.category) && (!f.status || e.status === f.status)), [all, f]);
  const setStatus = useAction(({ id, status }) => api.patch(`/employees/${id}/status`, { status }), { success: (e) => `${e.name} ${e.status === 'Active' ? 'activated' : 'deactivated'}` });

  const toggle = (e) => {
    const off = e.status === 'Active';
    modal.confirm({
      title: off ? 'Deactivate employee?' : 'Activate employee?', okLabel: off ? 'Deactivate' : 'Activate', danger: off,
      text: off ? `${e.name} will be removed from attendance counts and live presence. Historical punch records are kept.` : `${e.name} will be counted in attendance again.`,
      onOk: () => setStatus.mutate({ id: e.id, status: off ? 'Inactive' : 'Active' }),
    });
  };
  const columns = [
    { key: 'id', label: 'Employee ID', nowrap: true, sort: (e) => Number(e.id.split('-')[2]) },
    { key: 'name', label: 'Employee Name', render: (e) => <Person name={e.name} sub={e.email} /> },
    { key: 'department', label: 'Department', sort: (e) => departmentName(e.department), render: (e) => departmentName(e.department) },
    { key: 'designation', label: 'Designation' },
    { key: 'category', label: 'Category', render: (e) => <Tag>{e.category}</Tag> },
    { key: 'machineId', label: 'Assigned Machine', nowrap: true, tip: 'Home machine for this employee (if applicable). Employees can punch at any machine.' },
    { key: 'status', label: 'Status', render: (e) => <Badge>{e.status}</Badge> },
    { key: 'joinDate', label: 'Joining Date', nowrap: true, render: (e) => fmtDate(e.joinDate) },
    { key: 'actions', label: 'Actions', sortable: false, render: (e) => <span className="nw">
      <IconButton icon="eye" label={`View ${e.name}`} title="View" onClick={() => go(`/employees/${e.id}`)} />
      {editable && <><IconButton icon="edit" label={`Edit ${e.name}`} title="Edit" onClick={() => modal.open(<EditEmployee employee={e} />)} />
        <IconButton icon={e.status === 'Active' ? 'ban' : 'check'} label={`${e.status === 'Active' ? 'Deactivate' : 'Activate'} ${e.name}`} title={e.status === 'Active' ? 'Deactivate' : 'Activate'} onClick={() => toggle(e)} /></>}
    </span> },
  ];
  const build = () => {
    const names = new Map(all.map((e) => [e.id, e.name])); // a manager in another department is only known by ID
    return { file: 'Employee_List', title: 'Employee List', subtitle: `${rows.length} employees`, rows, columns: [
      { label: 'Employee ID', value: (e) => e.id }, { label: 'Name', value: (e) => e.name }, { label: 'Email', value: (e) => e.email }, { label: 'Phone', value: (e) => e.phone },
      { label: 'Department', value: (e) => departmentName(e.department) }, { label: 'Designation', value: (e) => e.designation }, { label: 'Category', value: (e) => e.category }, { label: 'Joining Date', value: (e) => fmtDate(e.joinDate) },
      { label: 'Reporting Manager', value: (e) => names.get(e.managerId) || e.managerId || '' }, { label: 'Device User ID', value: (e) => e.deviceUserId }, { label: 'Assigned Machine', value: (e) => e.machineId || '' }, { label: 'Status', value: (e) => e.status }] };
  };
  return <>
    <PageHead title="Employees" text="Employee master data, mapped to the device user IDs used by the punch machines."><ExportButtons formats={['csv', 'xlsx']} build={build} />{editable && <Button kind="pri" icon="plus" onClick={() => modal.open(<AddEmployee />)}>Add Employee</Button>}</PageHead>
    <Loaded query={list}>{() => <div className="card">
      <div className="filters"><SearchInput value={f.q} onChange={(q) => setF({ q })} placeholder="Search name, ID or device ID" /><DepartmentSelect value={f.department} onChange={(department) => setF({ department })} />
        <Select label="Designation" all="All designations" options={[...new Set(all.map((e) => e.designation))].sort()} value={f.designation} onChange={(designation) => setF({ designation })} />
        <CategorySelect value={f.category} onChange={(category) => setF({ category })} /><Select label="Status" all="All statuses" options={['Active', 'Inactive']} value={f.status} onChange={(status) => setF({ status })} />
        <span className="muted sm" style={{ marginLeft: 'auto' }}>{rows.length} of {all.length}</span></div>
      <Table caption="Employees" columns={columns} rows={rows} resetKey={JSON.stringify(f)} onRow={(e) => go(`/employees/${e.id}`)} empty={<Empty title="No employees found" text={f.q ? `Nothing matches “${f.q}”.` : 'Try another filter.'} />} />
    </div>}</Loaded>
  </>;
}
