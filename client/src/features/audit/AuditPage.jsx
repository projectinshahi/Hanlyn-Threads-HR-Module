import { useEffect, useState } from 'react';
import { addMonths, fmtDate, fmtStamp, monthOf, monthStart } from '@mrg/shared';
import { Avatar, Card, DateInput, ExportButtons, Loaded, Note, PageHead, SearchInput, Select, Table, Tag } from '../../components/index.js';
import { useApp } from '../../app/AppContext.jsx';
import { useApi } from '../../lib/query.js';
import { useFilters } from '../../lib/useFilters.js';

const COLUMNS = [
  { key: 'user', label: 'User', render: (a) => <span className="who"><Avatar name={a.user} size={26} /><b>{a.user}</b></span> },
  { key: 'action', label: 'Action', render: (a) => <Tag>{a.action}</Tag> },
  { key: 'module', label: 'Module' }, { key: 'description', label: 'Description' },
  { key: 'at', label: 'Date & Time', nowrap: true, render: (a) => fmtStamp(a.at) }, { key: 'ip', label: 'IP Address', nowrap: true },
];
const EXPORT = [['User', 'user'], ['Action', 'action'], ['Module', 'module'], ['Description', 'description'], ['Date & Time', 'at'], ['IP Address', 'ip']].map(([label, k]) => ({ label, value: (a) => (k === 'at' ? fmtStamp(a.at) : a[k]) }));

/** The search runs on the server, so it waits until typing stops. */
function useSettled(value) {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const t = setTimeout(() => setSettled(value), 250); return () => clearTimeout(t); }, [value]);
  return settled;
}

export default function AuditPage() {
  const { clock } = useApp(); const [f, setF] = useFilters({ q: '', module: '', user: '', from: monthStart(addMonths(monthOf(clock.date), -1)), to: clock.date });
  const list = useApi('/audit', { ...f, q: useSettled(f.q) }); const { rows = [], modules = [], users = [] } = list.data || {};
  return <><PageHead title="Audit Logs" text="Every sign-in and administrative change, with who did it and when. Entries cannot be edited."><ExportButtons build={() => ({ file: 'Audit_Log', title: 'Audit Log', subtitle: `${fmtDate(f.from)} – ${fmtDate(f.to)}`, columns: EXPORT, rows })} /></PageHead>
    <Card raw><div className="filters"><SearchInput value={f.q} onChange={(q) => setF({ q })} placeholder="Search description" />
      <Select label="Module" all="All modules" options={modules} value={f.module} onChange={(module) => setF({ module })} /><Select label="User" all="All users" options={users} value={f.user} onChange={(user) => setF({ user })} />
      <DateInput label="From" value={f.from} max={f.to} onChange={(from) => setF({ from })} /><DateInput label="To" value={f.to} min={f.from} onChange={(to) => setF({ to })} /></div>
      <Loaded query={list}>{({ truncated }) => <>{truncated && <Note tone="orange" className="mb">Only the newest 5,000 entries are shown. Choose a shorter period to see the rest.</Note>}
        <Table caption="Audit log" columns={COLUMNS} rows={rows} sort={{ key: 'at', dir: -1 }} resetKey={JSON.stringify(f)} /></>}</Loaded></Card></>;
}
