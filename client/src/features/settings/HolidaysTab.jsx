import { useState } from 'react';
import { WEEKDAYS, fmtDate } from '@mrg/shared';
import { Button, Card, Checkbox, IconButton, toast, useModal } from '../../components/index.js';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/query.js';

export function HolidaysTab({ rules }) {
  const { can } = useApp(); const modal = useModal(); const edit = can('settings', 'edit');
  const [days, setDays] = useState(rules.weeklyOff); const [date, setDate] = useState(''); const [name, setName] = useState('');
  const showError = { onError: (e) => { toast(e.message, 'err'); return true; } }; // these small forms have no room for messages under the inputs
  const saveDays = useAction(() => api.put('/settings/weekly-off', { days }), { success: 'Weekly off saved', ...showError });
  const add = useAction(() => api.post('/settings/holidays', { date, name }), { success: 'Holiday added', ...showError });
  const remove = useAction((h) => api.delete(`/settings/holidays/${h.date}`), { success: 'Holiday removed' });
  const ask = (h) => modal.confirm({ title: 'Remove holiday?', text: `${h.name} on ${fmtDate(h.date)} will become a working day.`, okLabel: 'Remove', onOk: () => remove.mutate(h) });
  const toggle = (d) => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d]);

  return <div className="grid g2">
    <Card title="Weekly off"><div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>{WEEKDAYS.map((d, i) => <Checkbox key={d} label={d} checked={days.includes(i)} disabled={!edit} onChange={() => toggle(i)} />)}</div>
      {edit && <Button kind="pri" icon="check" className="mt" busy={saveDays.isPending} onClick={() => saveDays.mutate()}>Save weekly off</Button>}</Card>
    <Card raw title="Holiday configuration" sub="Kerala government holidays observed">
      {edit && <form className="filters" noValidate onSubmit={(e) => { e.preventDefault(); add.mutate(); }}><input className="inp" type="date" aria-label="Holiday date" value={date} onChange={(e) => setDate(e.target.value)} /><input className="inp" aria-label="Holiday name" placeholder="Holiday name" style={{ flex: '1 1 140px' }} value={name} onChange={(e) => setName(e.target.value)} /><Button type="submit" icon="plus" busy={add.isPending}>Add</Button></form>}
      <div className="tw"><table className="t"><thead><tr><th>Date</th><th>Holiday</th><th /></tr></thead><tbody>{[...rules.holidays].sort((a, b) => a.date.localeCompare(b.date)).map((h) => <tr key={h.date}><td className="nw">{fmtDate(h.date)}</td><td>{h.name}</td><td className="num">{edit && <IconButton icon="x" label="Remove" onClick={() => ask(h)} />}</td></tr>)}</tbody></table></div></Card></div>;
}
