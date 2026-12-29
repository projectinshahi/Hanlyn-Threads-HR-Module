import { useEffect, useState } from 'react';
import { API_AUTH_TYPES, SYNC_FREQUENCIES, fmtDate, fmtStamp, fmtStampTime, fmtTime, toFactory } from '@mrg/shared';
import { useApp, useNow } from '../../app/AppContext.jsx';
import { Badge, Button, Card, Field, Icon, Loaded, Mini, Modal, PageHead, Table, toast, useModal } from '../../components/index.js';
import { api } from '../../lib/api.js';
import { LIVE_MS, useAction, useApi } from '../../lib/query.js';
import { MachineRow } from '../machines/MachineRow.jsx';
import { LastSync } from '../machines/parts.jsx';

const STEPS = ['Connecting to attendance API', 'Fetching punch events from devices', 'Validating and removing duplicates', 'Updating attendance calculations'];
const STEP_MS = 550;
const count = (n) => n.toLocaleString('en-IN');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Badge inside a Mini tile, where a <span> would be styled as the tile's label. Long text wraps instead of running into the next tile. */
const TileBadge = ({ tone, children }) => <i className={`bdg t-${tone}`} style={{ fontStyle: 'normal', whiteSpace: 'normal', letterSpacing: 0 }}>{children}</i>;

export default function IntegrationPage() {
  const { can, clock, refresh } = useApp(); const now = useNow(); const modal = useModal(); const query = useApi('/integration', {}, { refetchInterval: LIVE_MS }); const edit = can('integration', 'edit');
  const test = useAction(() => api.post('/integration/test'), { onSuccess: (r) => toast(r.message, r.ok ? 'ok' : 'err') });
  // The steps are shown long enough to be read, also when the server is faster.
  const sync = useAction(() => Promise.all([api.post('/integration/sync'), wait(STEPS.length * STEP_MS)]).then(([log]) => log), {
    onSuccess: (l) => { modal.close(); toast(l.status === 'Success' ? `Sync complete · ${l.received} records received` : l.status === 'Failed' ? `Sync failed — ${l.note}` : `Partial sync · ${l.received} received, ${l.failed} failed`, { Success: 'ok', Failed: 'err' }[l.status] || 'warn'); },
    onError: () => modal.close(),
  });
  const syncNow = () => { modal.open(<SyncSteps />); sync.mutate(); };
  const reload = async () => { await refresh(); toast(`Data refreshed · ${fmtTime(now.minute)}`); };
  const columns = [{ key: 'id', label: 'Sync ID', nowrap: true }, { key: 'startedAt', label: 'Started At', nowrap: true, render: (l) => fmtStamp(l.startedAt) }, { key: 'completedAt', label: 'Completed At', nowrap: true, render: (l) => fmtStampTime(l.completedAt) },
    { key: 'received', label: 'Records Received', num: true }, { key: 'processed', label: 'Records Processed', num: true }, { key: 'failed', label: 'Failed Records', num: true }, { key: 'duplicates', label: 'Duplicates', num: true }, { key: 'status', label: 'Status', render: (l) => <Badge>{l.status}</Badge> }];

  return <><PageHead title="API Integration" text={`Connection to the attendance device platform.${clock.demo ? ' The demo uses simulated devices; real ones connect through the same screens.' : ''}`}>
    <Button icon="ref" onClick={reload}>Refresh</Button><Button icon="file" disabled={!query.data} onClick={() => modal.open(<Logs data={query.data} />)}>View Logs</Button>
    {edit && <><Button icon="plug" busy={test.isPending} onClick={() => test.mutate()}>{test.isPending ? 'Testing…' : 'Test Connection'}</Button><Button kind="pri" icon="ref" busy={sync.isPending} onClick={syncNow}>{sync.isPending ? 'Syncing…' : 'Sync Now'}</Button></>}</PageHead>
    <Loaded query={query}>{({ settings: s, connection, lastSuccessAt, nextSyncAt, totals, machines, syncs }) => <>
      <div className="stat4 mb"><Mini label="API connection"><TileBadge tone={connection.tone}>{connection.label}</TileBadge></Mini><Mini label="Authentication" sub={s.authType}>{s.tokenSet ? <TileBadge tone="green">Authorised</TileBadge> : <TileBadge tone="red">Token missing</TileBadge>}</Mini>
        <Mini label="Last successful sync" sub={lastSuccessAt && fmtDate(toFactory(lastSuccessAt).date)}>{fmtStampTime(lastSuccessAt)}</Mini><Mini label="Next scheduled sync" sub={`Every ${s.frequency} min`}>{fmtStampTime(nextSyncAt)}</Mini>
        <Mini label="Records received">{count(totals.received)}</Mini><Mini label="Records processed">{count(totals.processed)}</Mini><Mini label="Failed records">{count(totals.failed)}</Mini><Mini label="Duplicate records" sub="Ignored by event ID">{count(totals.duplicates)}</Mini></div>
      <div className="grid g2 mb"><Card title="API configuration"><Configuration key={JSON.stringify(s)} settings={s} edit={edit} /></Card>
        <Card title="Device sync status">{machines.map((m) => <MachineRow key={m.id} machine={m} sub={`${m.id} · ${m.apiDeviceId}`} columns="auto auto"><span className="sm muted nw">{m.status === 'Online' ? 'Live' : <LastSync machine={m} />}</span><Badge>{m.status}</Badge></MachineRow>)}</Card></div>
      <Card raw title="Sync history" sub={`${syncs.length} runs`}><Table columns={columns} rows={syncs} /></Card></>}</Loaded></>;
}

function Configuration({ settings, edit }) {
  const [form, setForm] = useState({ baseUrl: settings.baseUrl, authType: settings.authType, frequency: settings.frequency, enabled: settings.enabled, token: '' });
  const save = useAction((b) => api.put('/integration', b), { success: 'Configuration saved — token stored masked', onSuccess: () => setForm((f) => ({ ...f, token: '' })) });
  const errors = save.error?.fields || {}; const bind = (key, p, read = (v) => v) => ({ ...p, disabled: !edit, value: String(form[key]), onChange: (e) => setForm({ ...form, [key]: read(e.target.value) }) });
  return <form className="fgrid" noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(form); }}>
    <Field label="API Base URL" required full error={errors.baseUrl}>{(p) => <input {...bind('baseUrl', p)} />}</Field>
    <Field label="API Key / Token" full error={errors.token} hint="Stored encrypted on the server. Never shown in full here or in logs.">{(p) => <input type="password" autoComplete="off" placeholder={settings.tokenSet ? `••••••••••••••••${settings.tokenTail} — leave blank to keep` : 'Paste new token'} {...bind('token', p)} />}</Field>
    <Field label="Authentication Type" error={errors.authType}>{(p) => <select {...bind('authType', p)}>{API_AUTH_TYPES.map((x) => <option key={x}>{x}</option>)}</select>}</Field>
    <Field label="Sync Frequency" error={errors.frequency}>{(p) => <select {...bind('frequency', p, Number)}>{SYNC_FREQUENCIES.map((x) => <option key={x} value={x}>{`Every ${x} minute${x > 1 ? 's' : ''}`}</option>)}</select>}</Field>
    <Field label="API Status" error={errors.enabled}>{(p) => <select {...bind('enabled', p, (v) => v === 'true')}><option value="true">Enabled</option><option value="false">Disabled</option></select>}</Field>
    {edit && <div className="fld" style={{ justifyContent: 'flex-end' }}><Button kind="pri" type="submit" icon="check" busy={save.isPending}>Save configuration</Button></div>}</form>;
}

/** Shows progress only. The last step keeps turning until the page closes the dialog. */
function SyncSteps() {
  const [at, setAt] = useState(0);
  useEffect(() => { const t = setInterval(() => setAt((n) => Math.min(n + 1, STEPS.length - 1)), STEP_MS); return () => clearInterval(t); }, []);
  return <Modal title="Synchronising attendance data" size="n"><div className="steps" aria-live="polite">{STEPS.map((s, i) => <div key={s}><Icon n={i < at ? 'check' : i === at ? 'load' : 'clock'} spin={i === at} />{i < at ? <span>{s}</span> : i === at ? <b>{s}</b> : <span className="muted">{s}</span>}</div>)}</div></Modal>;
}

function Logs({ data: { syncs, settings } }) {
  const { close } = useModal();
  const lines = syncs.slice(0, 25).map((l) => `[${fmtStamp(l.startedAt)}] ${l.id} ${l.status.toUpperCase()} received=${l.received} processed=${l.processed} failed=${l.failed} duplicates=${l.duplicates}\n    ${l.note}`);
  return <Modal title="Integration logs" size="w" footer={<Button onClick={close}>Close</Button>}><p className="muted sm" style={{ marginTop: 0 }}>Credentials are masked in all logs.</p><div className="logbox">{[...lines, `[config] auth=${settings.authType} token=${settings.tokenSet ? `****${settings.tokenTail} (masked)` : 'not set'}`].join('\n')}</div></Modal>;
}
