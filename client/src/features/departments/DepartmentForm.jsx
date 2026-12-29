import { useEffect, useRef, useState } from 'react';
import { Button, Checkbox, Field, Modal, Select, useModal } from '../../components/index.js';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/query.js';

/** department: a row of GET /departments, or nothing to add one. */
export function DepartmentForm({ department }) {
  const { departmentName } = useApp(); const { close } = useModal(); const fields = useRef(null); const code = department?.code;
  const [form, setForm] = useState({ name: '', code: '', description: '', active: true, ...department && { name: department.name, code, description: department.description, active: department.active }, headId: department?.head?.id || '' });
  const people = useApi('/employees/options').data?.rows || [];
  const save = useAction((body) => (code ? api.put(`/departments/${code}`, body) : api.post('/departments', body)), { success: 'Department saved', onSuccess: close });
  const errors = save.error?.fields || {};
  useEffect(() => { if (save.error) fields.current?.querySelector('[aria-invalid=true]')?.focus(); }, [save.error]);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const heads = people.filter((e) => e.status === 'Active' && (!code || e.department === code || e.category === 'Management'));
  if (department?.head && !heads.some((e) => e.id === department.head.id)) heads.unshift(department.head);

  return <Modal title={code ? 'Edit department' : 'Add department'} onSubmit={() => { if (!save.isPending) save.mutate(form); }}
    footer={<><Button onClick={close}>Cancel</Button><Button kind="pri" icon="check" type="submit" busy={save.isPending}>Save</Button></>}>
    <div className="fgrid" ref={fields}>
      <Field label="Department Name" required error={errors.name}>{(p) => <input {...p} value={form.name} onChange={(e) => set('name')(e.target.value)} />}</Field>
      <Field label="Department Code" required error={errors.code}>{(p) => <input {...p} value={form.code} onChange={(e) => set('code')(e.target.value)} maxLength={5} readOnly={!!code} placeholder="e.g. PKG" />}</Field>
      <Field label="Department Head / Manager" full error={errors.headId}>{(p) => <Select {...p} all="Not assigned" value={form.headId} onChange={set('headId')} options={heads.map((e) => [e.id, `${e.name} · ${e.designation} (${departmentName(e.department)})`])} />}</Field>
      <Field label="Description" full error={errors.description}>{(p) => <textarea {...p} rows={2} value={form.description} onChange={(e) => set('description')(e.target.value)} />}</Field>
      <Checkbox label="Active" checked={form.active} onChange={(e) => set('active')(e.target.checked)} />
    </div>
  </Modal>;
}
