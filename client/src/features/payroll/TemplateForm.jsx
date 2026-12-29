/** Create, edit and assign salary templates. */
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { COMPONENT_BASES, PAY_TYPES, inr0 } from '@mrg/shared';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/query.js';
import { Button, CategorySelect, DepartmentSelect, Field, Icon, Modal, Note, Select, toast, useModal } from '../../components/index.js';
import { Breakdown, componentLines, numberOf } from './parts.jsx';

const BASES = Object.entries(COMPONENT_BASES); let nextKey = 0;
const row = (c) => ({ key: ++nextKey, name: c.name, basis: c.basis, value: String(c.value) });
const START = { name: '', type: PAY_TYPES[0], appliesTo: '', components: [{ name: 'Basic Salary', basis: 'pct_gross', value: 50 }, { name: 'House Rent Allowance', basis: 'pct_gross', value: 20 }, { name: 'Other Allowances', basis: 'balance', value: 0 }] };

/** Waits until typing stops, so previews are not requested for every key. */
export function useSettled(value, ms = 300) {
  const [settled, set] = useState(value); const key = JSON.stringify(value);
  useEffect(() => { const t = setTimeout(() => set(JSON.parse(key)), ms); return () => clearTimeout(t); }, [key, ms]);
  return settled;
}

export function TemplateForm({ template }) {
  const { close } = useModal(); const [t, setT] = useState(() => { const x = template || START; return { name: x.name, type: x.type, appliesTo: x.appliesTo || '', components: x.components.map(row) }; });
  const [sample, setSample] = useState('25000'); const [errors, setErrors] = useState({});
  const components = t.components.map((c) => ({ name: c.name.trim(), basis: c.basis, value: numberOf(c.value) ?? 0 })); const asked = useSettled({ components, gross: numberOf(sample) || 0 });
  const preview = useQuery({ queryKey: ['template-preview', asked], queryFn: () => api.post('/payroll/templates/preview', asked), retry: false, placeholderData: (old) => old });
  const save = useAction((body) => (template ? api.put(`/payroll/templates/${template.id}`, body) : api.post('/payroll/templates', body)), { success: 'Salary template saved', onSuccess: close, onError: (e) => setErrors(e.fields || {}) });
  const change = (key, patch) => setT((x) => ({ ...x, components: x.components.map((c) => (c.key === key ? { ...c, ...patch } : c)) }));
  const problem = preview.error?.message || preview.data?.error; const lines = preview.error ? [] : preview.data?.lines || [];
  const wrong = errors.components || Object.entries(errors).find(([k]) => k.startsWith('components.'))?.[1];
  return <Modal title={template ? 'Edit salary template' : 'Create salary template'} size="w" onSubmit={() => { setErrors({}); save.mutate({ name: t.name.trim(), type: t.type, appliesTo: t.appliesTo.trim(), components }); }}
    footer={<><Button onClick={close}>Cancel</Button><Button kind="pri" type="submit" icon="check" busy={save.isPending}>Save template</Button></>}>
    <div className="fgrid">
      <Field label="Template name" required error={errors.name}>{(p) => <input {...p} value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} />}</Field>
      <Field label="Salary type" error={errors.type}>{(p) => <Select {...p} value={t.type} options={PAY_TYPES} onChange={(type) => setT({ ...t, type })} />}</Field>
      <Field label="Applies to" full error={errors.appliesTo}>{(p) => <input {...p} value={t.appliesTo} placeholder="e.g. Office staff (₹20,000 – ₹35,000)" onChange={(e) => setT({ ...t, appliesTo: e.target.value })} />}</Field>
      <div className="full">
        <div className="crow muted sm" style={{ fontWeight: 600 }}><span>Component (earnings)</span><span>Basis</span><span>Value</span><span /></div>
        {t.components.map((c) => <div className="crow" key={c.key}>
          <input className="inp" value={c.name} placeholder="Component name" aria-label="Component name" onChange={(e) => change(c.key, { name: e.target.value })} />
          <Select label="Basis" value={c.basis} options={BASES} onChange={(basis) => change(c.key, { basis })} />
          <input className="inp" type="number" min="0" step="any" value={c.value} aria-label="Value" onChange={(e) => change(c.key, { value: e.target.value })} />
          <button type="button" className="btn sm ghost" aria-label="Remove" onClick={() => setT((x) => ({ ...x, components: x.components.filter((y) => y.key !== c.key) }))}><Icon n="x" /></button></div>)}
        <Button small icon="plus" className="mt" onClick={() => setT((x) => ({ ...x, components: [...x.components, row({ name: '', basis: 'fixed', value: 0 })] }))}>Add component</Button>
        <span className="ferr" style={{ display: 'block' }} role="alert">{wrong}</span>
      </div>
      <Field label="Preview with gross salary">{(p) => <input {...p} type="number" min="0" value={sample} onChange={(e) => setSample(e.target.value)} />}</Field>
      <div className="full">{lines.length > 0 && <Breakdown lines={componentLines(lines)} total={['Gross Salary', inr0(asked.gross)]} />}{problem && <Note tone="orange" className={lines.length ? 'mt' : ''}>{problem}</Note>}</div>
    </div>
  </Modal>;
}

export function AssignTemplate({ template }) {
  const { close } = useModal(); const setup = useApi('/payroll/salaries'); const months = useApi('/payroll/months'); const first = setup.data?.earliestMonth; const current = months.data?.current;
  const [f, setF] = useState({ department: '', category: '' }); const [chosen, setChosen] = useState(null); const [error, setError] = useState('');
  const effectiveFrom = chosen ?? (first && current ? (current < first ? first : current) : '');
  const assign = useAction((body) => api.post(`/payroll/templates/${template.id}/assign`, body), { onSuccess: ({ assigned: n }) => { close(); if (n) toast(`Assigned to ${n} employee${n > 1 ? 's' : ''}`); else toast('No matching employees with a compatible salary type', 'warn'); }, onError: (e) => { setError(e.fields?.effectiveFrom || e.message); return true; } });
  const submit = () => (!effectiveFrom || (first && effectiveFrom < first) ? setError('Choose a month after the last approved payroll') : assign.mutate({ ...f, effectiveFrom }));
  return <Modal title={`Assign “${template.name}”`} size="n" onSubmit={submit} footer={<><Button onClick={close}>Cancel</Button><Button kind="pri" type="submit" busy={assign.isPending}>Assign</Button></>}>
    <p className="muted" style={{ marginTop: 0 }}>Employees keep their current gross / rate; only the component split changes. A new salary-history entry is created.</p>
    <div className="fgrid">
      <div className="fld"><label>Department</label><DepartmentSelect value={f.department} onChange={(department) => setF({ ...f, department })} /></div>
      <div className="fld"><label>Category</label><CategorySelect value={f.category} onChange={(category) => setF({ ...f, category })} /></div>
      <Field label="Effective from" full error={error}>{(p) => <input {...p} type="month" value={effectiveFrom} min={first} onChange={(e) => { setChosen(e.target.value); setError(''); }} />}</Field>
    </div>
  </Modal>;
}
