import { useState } from 'react';
import { NOTIFICATION_CATEGORIES } from '@mrg/shared';
import { Button, Card, Checkbox, Field } from '../../components/index.js';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/query.js';

export function AlertsTab({ rules }) {
  const { can } = useApp(); const edit = can('settings', 'edit'); const [stale, setStale] = useState(String(rules.staleMin));
  const save = useAction((staleMin) => api.put('/settings/alerts', { staleMin }), { success: 'Alert settings saved' });
  // As in the prototype: nothing entered means 30, and less than 5 becomes 5.
  const submit = (e) => { e.preventDefault(); const staleMin = Math.max(5, Number(stale) || 30); setStale(String(staleMin)); save.mutate(staleMin); };
  return <Card title="Alert thresholds"><form className="fgrid" noValidate onSubmit={submit}>
    <Field label="Flag a machine as stale after (minutes without data)" error={save.error?.fields.staleMin}>{(p) => <input {...p} type="number" min="5" value={stale} disabled={!edit} onChange={(e) => setStale(e.target.value)} />}</Field>
    <div className="fld" role="group" aria-label="In-app notifications"><label>In-app notifications</label>{NOTIFICATION_CATEGORIES.map((c) => <Checkbox key={c} label={c} checked disabled readOnly />)}</div>
    {edit && <div className="fld"><Button kind="pri" type="submit" icon="check" busy={save.isPending}>Save</Button></div>}</form></Card>;
}
