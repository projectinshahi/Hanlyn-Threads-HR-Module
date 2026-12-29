import { useState } from 'react';
import { fmtTime } from '@mrg/shared';
import { Button, Card, KeyValues, toast, useModal } from '../../components/index.js';
import { useApp, useNow } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction } from '../../lib/query.js';

export function DemoTab({ demo }) {
  const { can, logout } = useApp(); const now = useNow(); const modal = useModal(); const [resetting, setResetting] = useState(false);
  const resetClock = useAction(() => api.post('/settings/demo/clock-reset'), { success: 'Demo clock reset to 03:40 PM' });
  const resetAll = async () => {
    setResetting(true);
    try { await api.post('/settings/demo/reset', { confirm: 'RESET' }); await logout(); } catch (e) { toast(e.message, 'err'); setResetting(false); }
  };
  const ask = () => modal.confirm({ title: 'Reset all demo data?', text: 'Every change made in the app by anyone (employees, machines, rules, reviews, users) will be discarded and the original sample data restored. Everyone will be signed out.', okLabel: 'Reset everything', onOk: resetAll });
  return <Card title="Demo data"><p className="muted" style={{ marginTop: 0 }}>This prototype runs on generated sample data for {demo.employees} employees over {demo.days} days, labelled as demo data. Changes are saved on the server and seen by everyone.</p>
    <KeyValues rows={[['Demo clock', `${fmtTime(now.minute)} today (started at 03:40 PM, runs in real time)`], ['Punch events generated', demo.punches.toLocaleString('en-IN')], ['Saved changes', `${demo.auditEntries} audit entries`]]} />
    {can('settings', 'edit') && <div className="mt" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><Button icon="clock" busy={resetClock.isPending} onClick={() => resetClock.mutate()}>Reset demo clock to 03:40 PM</Button><Button kind="dan" icon="ref" busy={resetting} onClick={ask}>Reset all demo data</Button></div>}</Card>;
}
