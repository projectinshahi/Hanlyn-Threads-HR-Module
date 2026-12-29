import { useState } from 'react';
import { Link } from 'react-router-dom';
import { EMPLOYEE_CATEGORIES, MONTHS, addMonths, fmtDate, fmtMonth, inr0, monthEnd, monthOf, monthStart, pad } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/query.js';
import { useFilters } from '../../lib/useFilters.js';
import { Badge, Button, Checkbox, Field, Loaded, Note, PageHead, Select, Tabs, toast } from '../../components/index.js';
import { numberOf } from './parts.jsx';

const TABS = [['period', 'Payroll Period'], ['attendance', 'Attendance Rules'], ['overtime', 'Overtime Rules'], ['salary', 'Salary Rules'], ['statutory', 'Statutory Settings']];
const SECTION = { period: Period, attendance: Attendance, overtime: Overtime, salary: Salary, statutory: Statutory };
/** Fields of the settings that belong to each tab. */
const PICK = {
  period: ({ period: { start, process, payDay } }) => ({ start, process, payDay }), overtime: (c) => c.ot, salary: (c) => ({ round: c.round }), statutory: ({ pf, esi, pt }) => ({ pf, esi, pt }),
  attendance: ({ basis, paidLeave, absent, halfDay, dailyHoliday, incomplete, late, early }) => ({ basis, paidLeave, absent, halfDay, dailyHoliday, incomplete, late, early }),
};

export default function PayrollSettingsPage() {
  const query = useApi('/payroll/settings'); const [f, setF] = useFilters({ tab: 'period' }); const tab = SECTION[f.tab] ? f.tab : 'period';
  return <>
    <PageHead title="Payroll Settings" text="Payroll period, attendance treatment, overtime, salary and statutory rules. Changes apply to draft payroll; approved payroll stays as approved." />
    <div className="pay-tabs"><Tabs items={TABS} value={tab} onChange={(v) => setF({ tab: v })} /></div>
    <Loaded query={query}>{(c) => { const saved = PICK[tab](c); return <Section key={tab + JSON.stringify(saved)} tab={tab} saved={saved} settings={c} />; }}</Loaded>
  </>;
}

/** Holds the form of one tab. Number inputs keep their text until saving, so they can be cleared while typing. */
function Section({ tab, saved, settings }) {
  const { can, departmentScope } = useApp(); const [v, setV] = useState(saved); const [errors, setErrors] = useState({}); const edit = can('paySettings', 'edit') && !departmentScope; const Body = SECTION[tab];
  const save = useAction((body) => api.put(`/payroll/settings/${tab}`, body), { success: ({ impact: i }) => (!i ? 'Settings saved' : i.locked ? 'Settings saved — approved payroll unchanged' : `Settings saved · ${fmtMonth(i.month)} draft net ${inr0(i.before)} → ${inr0(i.after)}`),
    onError: (e) => { setErrors(e.fields || {}); if (tab === 'statutory' && Object.keys(e.fields || {}).length) toast(e.message, 'err'); return false; } });
  const at = (path) => path.split('.').reduce((o, k) => o[k], v);
  const set = (path, value) => setV((o) => { const next = structuredClone(o); const keys = path.split('.'); const last = keys.pop(); keys.reduce((x, k) => x[k], next)[last] = value; return next; });
  const form = {
    v, edit, set, settings,
    number: (path, label, props = {}, hint) => <Field label={label} hint={hint} error={errors[path]}>{(p) => <input {...p} type="number" disabled={!edit} value={at(path) ?? ''} onChange={(e) => set(path, numberOf(e.target.value))} {...props} />}</Field>,
    choice: (path, label, options, hint) => <Field label={label} hint={hint} error={errors[path]}>{(p) => <Select {...p} disabled={!edit} value={at(path)} options={options} onChange={(x) => set(path, x)} />}</Field>,
    check: (path, label) => <Checkbox label={label} disabled={!edit} checked={at(path)} onChange={(e) => set(path, e.target.checked)} />,
    small: (path, label, props) => <input className={`inp${errors[path] ? ' err' : ''}`} type="number" aria-label={label} disabled={!edit} style={{ width: 70 }} value={at(path) ?? ''} onChange={(e) => set(path, numberOf(e.target.value))} {...props} />,
    error: (path) => <span className="ferr">{errors[path]}</span>,
    save: edit && <div className="fld full" style={{ flexDirection: 'row', gap: 8 }}><Button kind="pri" type="submit" icon="check" busy={save.isPending}>{tab === 'statutory' ? 'Save statutory settings' : 'Save'}</Button></div>,
  };
  return <form className="card" noValidate onSubmit={(e) => { e.preventDefault(); setErrors({}); save.mutate(v); }}><div className="bd"><Body form={form} /></div></form>;
}
const Fixed = ({ label, children, full }) => <div className={`fld${full ? ' full' : ''}`}><label>{label}</label><span className="sm">{children}</span></div>;
const Only = ({ label, text, hint }) => <Field label={label} hint={hint}>{(p) => <input {...p} value={text} disabled readOnly />}</Field>;
/** Link to a screen, or plain text for someone who may not open it. */
function To({ module, to, children }) { const { can } = useApp(); return can(module) ? <Link to={to}>{children}</Link> : children; }

function Period({ form }) {
  const { clock } = useApp(); const current = monthOf(clock.date); const month = addMonths(current, -1); const { period } = form.settings;
  return <><div className="fgrid">{form.number('start', 'Payroll start date (day of month)', { min: 1, max: 28 })}<Only label="Payroll end date" text={period.end} hint="Period runs to the last day of the month" />{form.number('process', 'Payroll processing date (day of month)', { min: 1, max: 31 })}{form.number('payDay', 'Payment date (day of next month)', { min: 1, max: 15 })}{form.save}</div>
    <Note className="mt">{fmtMonth(month)}: period {fmtDate(monthStart(month))} – {fmtDate(monthEnd(month))}, processing on day {period.process}, payment on {pad(period.payDay)} {MONTHS[+current.slice(5) - 1]}.</Note></>;
}

function Attendance({ form: f }) {
  const policy = (key, label, word, hint) => <div className="fld">{f.check(`${key}.on`, label)}<div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>Every {f.small(`${key}.every`, `${label}: every`, { min: 1, max: 10 })} {word} = {f.small(`${key}.days`, `${label}: days`, { min: 0.5, max: 1, step: 0.5 })} day</div>{hint && <span className="muted sm">{hint}</span>}{f.error(`${key}.every`)}{f.error(`${key}.days`)}</div>;
  return <><div className="fgrid">
    {f.choice('basis', 'Salary days basis', [['working', 'Scheduled working days (excludes weekly offs & holidays)'], ['calendar', 'Calendar days'], ['fixed30', 'Fixed 30 days']], 'Daily salary = monthly gross ÷ these days')}{f.choice('paidLeave', 'Approved paid leave', [['paid', 'Paid — no deduction'], ['unpaid', 'Deduct as unpaid']])}
    {f.choice('absent', 'Absent with no leave record', [['lop', 'Deduct as loss of pay'], ['review', 'Hold for HR decision — no automatic deduction']], 'Unpaid leave (LOP) is always deducted')}{f.choice('halfDay', 'Half-day calculation', [['half', 'Deduct half a day'], ['none', 'No deduction']])}
    <Only label="Weekly off" text="Paid (included in monthly salary)" hint="Weekly off days are set in Settings → Holidays & Weekly Off" /><Only label="Holiday rules — monthly staff" text="Paid holiday" />
    {f.choice('dailyHoliday', 'Holiday rules — daily wage staff', [['unpaid', 'Not paid unless worked'], ['paid', 'Paid holiday']])}{f.choice('incomplete', 'Incomplete punch records', [['hold', 'Pay as present, hold record until HR reviews'], ['present', 'Pay as present, flag only']], 'Never counted as absence')}
    {policy('late', 'Late deduction policy', 'late', 'Off by default — no deduction unless approved policy')}{policy('early', 'Early exit policy', 'early')}{f.save}</div>
    <Note tone="grey" className="mt">Shift timings, grace period and half-day threshold come from the existing <To module="settings" to="/settings">Attendance Rules</To> — payroll never redefines them. Late or early is not counted on a day already deducted as a half day, so the same exception is never deducted twice.</Note></>;
}

function Overtime({ form: f }) {
  const { cats } = f.v;
  return <div className="fgrid">{f.number('shift', 'Standard shift duration (hours)', { step: 0.5, min: 4, max: 12 })}{f.number('min', 'Minimum overtime (minutes)', { min: 0, max: 240 })}{f.number('block', 'Count overtime in blocks of (minutes)', { min: 1, max: 60 })}{f.number('weekday', 'Weekday overtime rate (× hourly)', { step: 0.25, min: 1, max: 3 })}{f.number('holiday', 'Holiday / weekly-off overtime rate', { step: 0.25, min: 1, max: 4 })}
    <Field label="Overtime approval requirement">{(p) => <Select {...p} disabled={!f.edit} value={f.v.approval ? '1' : '0'} options={[['1', 'HR approval required before payment'], ['0', 'Pay all potential overtime automatically']]} onChange={(x) => f.set('approval', x === '1')} />}</Field>
    <div className="fld full"><label>Overtime eligibility (default for new salary setups)</label><div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>{EMPLOYEE_CATEGORIES.map((c) => <Checkbox key={c} label={c} disabled={!f.edit} checked={cats.includes(c)} onChange={(e) => f.set('cats', e.target.checked ? [...cats, c] : cats.filter((x) => x !== c))} />)}</div></div>{f.save}</div>;
}

function Salary({ form: f }) {
  return <div className="fgrid">{f.choice('round', 'Salary rounding', [['nearest', 'Round net pay to nearest rupee'], ['up', 'Round net pay up'], ['none', 'No rounding (paise)']])}
    <Fixed label="Monthly salary calculation">Gross from salary structure; deductions at the daily rate</Fixed><Fixed label="Daily wage calculation">Daily wage × days worked (+ paid leave / holidays per policy)</Fixed><Fixed label="Hourly wage calculation">Hourly rate × net hours worked from punches</Fixed>
    <Fixed label="Allowance & deduction configuration" full>Allowances are set per <To module="paySetup" to="/payroll/structure">salary structure</To>; deductions come from attendance, <To module="payRun" to="/payroll/adjustments">adjustments</To> and statutory settings.</Fixed>{f.save}</div>;
}

function Statutory({ form: f }) {
  const box = (key, title, inner) => { const active = f.settings[key].on && f.settings[key].verified; return <section className="card" key={key}><div className="hd"><h3>{title}</h3><div className="r"><Badge tone={active ? 'green' : 'grey'}>{active ? 'Active' : 'Not applied'}</Badge></div></div><div className="bd"><div className="mb">{f.check(`${key}.on`, `Enable ${title.split(' (')[0]}`)}</div>{f.error(`${key}.on`)}<div className="mb">{f.check(`${key}.verified`, 'I have verified applicability and current rules')}</div>{inner}</div></section>; };
  return <><Note tone="orange" className="mb"><b>Verify before real payroll use.</b> Statutory deductions are off by default. Confirm applicability, rates and wage limits with MR Garments’ accountant or the current PF/ESI/Kerala PT rules before enabling. Values below are illustrative.</Note>
    <div className="grid g3">{box('pf', 'Provident Fund (PF)', <>{f.number('pf.rate', 'Employee contribution (%)', { step: 0.5, min: 0 })}{f.number('pf.ceiling', 'Wage ceiling (₹)', { min: 0 })}</>)}{box('esi', 'Employee State Insurance (ESI)', <>{f.number('esi.rate', 'Employee contribution (%)', { step: 0.05, min: 0 })}{f.number('esi.limit', 'Gross wage limit (₹)', { min: 0 })}</>)}
      {box('pt', 'Professional Tax', <div className="fld"><label>Monthly slabs (gross up to → PT)</label>{f.v.pt.slabs.map(([limit], i) => <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}><span className="sm" style={{ minWidth: 90 }}>≤ {limit >= 9999999 ? 'above' : inr0(limit)}</span>{f.small(`pt.slabs.${i}.1`, `Tax for slab ${i + 1}`, { min: 0, style: { width: 90 } })}{f.error(`pt.slabs.${i}.1`)}</div>)}</div>)}</div>
    <div className="mt">{f.save}</div></>;
}
