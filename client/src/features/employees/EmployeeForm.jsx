import { useEffect, useRef, useState } from 'react';
import { EMPLOYEE_CATEGORIES } from '@mrg/shared';
import { Button, Field, Loaded, Modal, Select, toast, useModal } from '../../components/index.js';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/query.js';

/** Opens with the next free numbers filled in. */
export function AddEmployee() {
  const { clock } = useApp(); const defaults = useApi('/employees/new-defaults', {}, { staleTime: 0, gcTime: 0 });
  if (!defaults.data) return <Modal title="Add employee"><Loaded query={defaults}>{() => null}</Loaded></Modal>;
  return <EmployeeForm start={{ ...defaults.data, name: '', email: '', phone: '', department: '', designation: '', category: 'Staff', joinDate: clock.date, managerId: '', machineId: '', status: 'Active' }} />;
}

/** manager: the current manager as an EmployeeRef, when known. */
export const EditEmployee = ({ employee, manager }) => <EmployeeForm start={{ ...employee, managerId: employee.managerId || '', machineId: employee.machineId || '' }} manager={manager} editing />;

function EmployeeForm({ start, manager, editing = false }) {
  const { departments, machines } = useApp(); const { close } = useModal(); const fields = useRef(null);
  const [form, setForm] = useState(start); const [suggested, setSuggested] = useState(start); const [errors, setErrors] = useState({});
  const people = useApi('/employees/options').data?.rows || [];

  /** Someone else took a suggested number while this form was open: offer the next free ones instead of an error. */
  const replaceTaken = async (wrong) => {
    const untouched = ['id', 'deviceUserId'].filter((k) => form[k] === suggested[k]);
    if (editing || !untouched.some((k) => wrong[k])) return wrong;
    const free = await api.get('/employees/new-defaults').catch(() => null);
    if (!free || untouched.some((k) => wrong[k] && free[k] === form[k])) return wrong;
    const next = Object.fromEntries(untouched.map((k) => [k, free[k]]));
    setForm((f) => ({ ...f, ...next })); setSuggested(free);
    toast('Someone else just used that number. The next free one is filled in — check it and save again.', 'warn');
    return Object.fromEntries(Object.entries(wrong).filter(([k]) => !untouched.includes(k)));
  };
  const save = useAction((body) => (editing ? api.put(`/employees/${start.id}`, body) : api.post('/employees', body)), {
    success: (e) => (editing ? 'Employee updated' : `${e.name} added`),
    onSuccess: close,
    onError: (e) => { replaceTaken(e.fields).then(setErrors); },
  });
  useEffect(() => { fields.current?.querySelector('[aria-invalid=true]')?.focus(); }, [errors]);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const input = (key, label, props = {}) => <Field label={label} required error={errors[key]}>{(p) => <input {...p} name={key} value={form[key]} onChange={(e) => set(key)(e.target.value)} {...props} />}</Field>;
  const select = (key, label, options, props = {}, required = false) => <Field label={label} required={required} error={errors[key]}>{(p) => <Select {...p} name={key} value={form[key]} onChange={set(key)} options={options} {...props} />}</Field>;

  const managers = people.filter((x) => x.status === 'Active' && ['Management', 'Supervisor'].includes(x.category) && x.id !== start.id).map((x) => [x.id, `${x.name} (${x.designation})`]);
  if (start.managerId && !managers.some(([id]) => id === start.managerId)) {
    const m = people.find((x) => x.id === start.managerId) || manager;
    managers.unshift([start.managerId, m ? `${m.name} (${m.status === 'Inactive' ? 'inactive' : m.designation})` : start.managerId]);
  }
  return <Modal title={editing ? 'Edit employee' : 'Add employee'} onSubmit={() => { if (!save.isPending) { setErrors({}); save.mutate(form); } }}
    footer={<><Button onClick={close}>Cancel</Button><Button kind="pri" icon="check" type="submit" busy={save.isPending}>{editing ? 'Save changes' : 'Add employee'}</Button></>}>
    <div className="fgrid" ref={fields}>
      {input('id', 'Employee ID', { placeholder: 'MRG-EMP-000', readOnly: editing })}{input('name', 'Full Name')}
      {input('email', 'Email', { type: 'email' })}{input('phone', 'Phone Number', { type: 'tel', placeholder: '10-digit mobile', inputMode: 'numeric' })}
      {select('department', 'Department', departments.filter((d) => d.active || d.code === start.department).map((d) => [d.code, d.name]), { all: 'Select department' }, true)}
      {input('designation', 'Designation', { list: 'designations' })}
      {select('category', 'Employee Category', EMPLOYEE_CATEGORIES, {}, true)}{input('joinDate', 'Joining Date', { type: 'date' })}
      {select('managerId', 'Reporting Manager', managers, { all: 'None' })}{input('deviceUserId', 'Device User ID', { inputMode: 'numeric' })}
      {select('machineId', 'Assigned Machine', machines.map((m) => [m.id, `${m.id} – ${m.name}`]), { all: 'Not applicable' })}{select('status', 'Employment Status', ['Active', 'Inactive'], {}, true)}
      <p className="full muted sm" style={{ margin: 0 }}>Device User ID must match the ID enrolled on the punch machines so that punches map to this employee.</p>
    </div>
    <datalist id="designations">{[...new Set(people.map((x) => x.designation))].map((x) => <option key={x} value={x} />)}</datalist>
  </Modal>;
}
