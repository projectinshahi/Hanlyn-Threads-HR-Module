import { useState } from 'react';
import { fmtDur } from '@mrg/shared';
import { Button, Card, EventBadge, Field, Mini, Note, useModal } from '../../components/index.js';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/query.js';

const NUMBERS = ['grace', 'breakMin', 'fullDay', 'halfDay', 'breakAfter', 'earlyGrace'];

/** The parent gives this a new key when the saved rules change, so the inputs start from the saved values. */
export function RulesTab({ rules, lateToday }) {
  const { can } = useApp(); const modal = useModal(); const edit = can('settings', 'edit');
  const [v, setV] = useState(() => Object.fromEntries(['start', 'end', 'breakMode', 'lateFrom', ...NUMBERS].map((k) => [k, String(rules[k])])));
  // An empty number becomes null, so the server answers with the message for that field instead of taking it as 0.
  const save = useAction(() => api.put('/settings/rules', { ...v, ...Object.fromEntries(NUMBERS.map((k) => [k, v[k] === '' ? null : Number(v[k])])) }), { success: (d) => `Rules saved · late arrivals today ${d.lateBefore} → ${d.lateAfter}` });
  const restore = useAction(() => api.post('/settings/rules/reset'), { success: 'Default rules restored' });
  const ask = () => modal.confirm({ title: 'Restore default rules?', text: 'Start 09:00 AM, end 06:00 PM, 10 min grace, 60 min break, 8 h full day, 4 h half day.', okLabel: 'Restore', danger: false, onOk: () => restore.mutate() });
  const errors = save.error?.fields || {}; const props = (key) => ({ value: v[key], disabled: !edit, onChange: (e) => setV({ ...v, [key]: e.target.value }) });
  const number = (key, label, max, extra = {}) => <Field label={label} tip={extra.tip} error={errors[key]}>{(p) => <input {...p} {...props(key)} type="number" min={extra.min ?? 0} max={max} step={extra.step} />}</Field>;

  return <div className="grid g2">
    <Card title="Shift & attendance rules" sub="Changes recalculate every screen immediately."><form className="fgrid" noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Standard Office Start Time" error={errors.start}>{(p) => <input {...p} {...props('start')} type="time" />}</Field>
      <Field label="Standard Office End Time" error={errors.end}>{(p) => <input {...p} {...props('end')} type="time" />}</Field>
      {number('grace', 'Grace Period (minutes)', 120)}{number('breakMin', 'Break Duration (minutes)', 240)}
      {number('fullDay', 'Full-Day Working Hours', 16, { min: 1, step: 0.5 })}{number('halfDay', 'Half-Day Threshold (net hours)', 12, { step: 0.5, tip: 'A day with net working hours below this counts as Half Day.' })}
      <Field label="Break deduction" full error={errors.breakMode}>{(p) => <select {...p} {...props('breakMode')}><option value="fixed">Deduct the full break from time inside</option><option value="outside">Deduct only the part of the break not already taken outside</option></select>}</Field>
      {number('breakAfter', 'Deduct break when inside more than (hours)', 12, { step: 0.5 })}
      <Field label="Late Arrival Rule — count late time from" error={errors.lateFrom}>{(p) => <select {...p} {...props('lateFrom')}><option value="start">Shift start ({rules.start} → arrival)</option><option value="grace">End of grace period</option></select>}</Field>
      {number('earlyGrace', 'Early Departure Rule — tolerance (minutes)', 120)}
      {edit && <div className="fld full" style={{ flexDirection: 'row', gap: 8 }}><Button kind="pri" type="submit" icon="check" busy={save.isPending}>Save rules</Button><Button busy={restore.isPending} onClick={ask}>Restore defaults</Button></div>}</form></Card>
    <Example rules={rules} lateToday={lateToday} /></div>;
}

/** Break taken off a day of 8 hours inside with 1 hour outside, following the rule text of the form. */
const exampleBreak = (r) => (8 <= r.breakAfter ? 0 : r.breakMode === 'fixed' ? r.breakMin : Math.max(0, r.breakMin - 60));

function Example({ rules, lateToday }) {
  const punch = (time, direction, text) => <div className={`tli ${direction}`}><div className="r1"><time>{time}</time><EventBadge direction={direction} />{text}</div></div>;
  return <Card title="Time inside vs net working hours"><p className="muted" style={{ marginTop: 0 }}>Worked example with the current rules:</p>
    <div className="tl mb">{punch('09:00 AM', 'IN', 'First IN')}<div className="gap in">Inside · 4h 00m</div>{punch('01:00 PM', 'OUT', 'Exit for break')}<div className="gap out">Outside · 1h 00m</div>{punch('02:00 PM', 'IN', 'Return')}<div className="gap in">Inside · 4h 00m</div>{punch('06:00 PM', 'OUT', 'Final OUT')}</div>
    <div className="stat4"><Mini label="Total time inside premises">8h 00m</Mini><Mini label="Net working hours">{fmtDur(480 - exampleBreak(rules))}</Mini></div>
    <p className="muted sm">Both figures come only from valid IN→OUT pairs. If a pair is missing, the day is shown as an exception — no duration is invented.</p>
    <Note tone="orange" icon="clock">Late arrivals today with current rules: <b>{lateToday}</b>.</Note></Card>;
}
