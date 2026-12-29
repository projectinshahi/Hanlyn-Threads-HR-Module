import { ADJUSTMENT_STATUSES, ADJUSTMENT_TYPES, fmtMonth, fmtStamp, inr } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/query.js';
import { matches, useFilters } from '../../lib/useFilters.js';
import { Badge, Button, Empty, ExportButtons, IconButton, Loaded, Modal, PageHead, SearchInput, Select, Table, useModal } from '../../components/index.js';
import { AdjustmentForm } from './AdjustmentForm.jsx';
import { RowActions, useEmployeeColumns } from './parts.jsx';

const kindText = (a) => (a.kind === 'earn' ? 'Earning' : 'Deduction');
const isOpen = (a) => !a.locked && ['Draft', 'Pending Approval'].includes(a.status);

export default function AdjustmentsPage() {
  const { can } = useApp(); const modal = useModal(); const person = useEmployeeColumns(); const query = useApi('/payroll/adjustments'); const months = useApi('/payroll/months').data?.rows || []; const [f, setF] = useFilters({ q: '', month: '', type: '', status: '' }); const edit = can('payRun', 'edit');
  const rows = (query.data?.rows || []).filter((a) => matches(f.q, a.employee.name, a.employee.id) && (!f.month || a.month === f.month) && (!f.type || a.type === f.type) && (!f.status || a.status === f.status));
  const decide = useAction(({ a, status }) => api.post(`/payroll/adjustments/${a.id}/decide`, { status }), { success: (r) => `Adjustment ${r.status.toLowerCase()}` });
  const ask = (a, status) => { const yes = status === 'Approved'; modal.confirm({ title: `${yes ? 'Approve' : 'Reject'} adjustment?`, text: `${a.type} ${inr(a.amount)} for ${a.employee.name} (${fmtMonth(a.month)}). ${yes ? 'It will be included in that month’s payroll.' : ''}`, okLabel: yes ? 'Approve' : 'Reject', danger: !yes, onOk: () => decide.mutate({ a, status }) }); };
  const columns = [{ key: 'id', label: 'ID', nowrap: true }, person.employee, { key: 'type', label: 'Adjustment Type', render: (a) => <>{a.type}<br /><small className={a.kind === 'earn' ? 'up' : 'down'}>{kindText(a)}</small></> }, { key: 'amount', label: 'Amount', num: true, nowrap: true, render: (a) => inr(a.amount) }, { key: 'month', label: 'Payroll Month', nowrap: true, render: (a) => fmtMonth(a.month) },
    { key: 'description', label: 'Description', render: (a) => <>{a.description}{a.remarks && <><br /><small className="muted">{a.remarks}</small></>}</> }, { key: 'createdBy', label: 'Created By', render: (a) => <>{a.createdBy}<br /><small className="muted">{fmtStamp(a.createdAt)}</small></> },
    { key: 'status', label: 'Approval Status', render: (a) => <><Badge>{a.status}</Badge>{edit && isOpen(a) && !a.canApprove && <><br /><small className="muted">You created or last edited this — someone else must approve it</small></>}</> },
    { key: 'actions', label: 'Actions', sortable: false, render: (a) => <RowActions>{edit && isOpen(a) && <><IconButton icon="edit" label="Edit" onClick={() => modal.open(<AdjustmentForm adjustment={a} />)} />{a.canApprove && <IconButton icon="check" label="Approve" onClick={() => ask(a, 'Approved')} />}<IconButton icon="ban" label="Reject" onClick={() => ask(a, 'Rejected')} /></>}<IconButton icon="clock" label="History" onClick={() => modal.open(<History a={a} />)} /></RowActions> }];
  const build = () => ({ file: 'Payroll_Adjustments', title: 'Deductions & Adjustments', rows, columns: [['ID', (a) => a.id], ['Employee ID', (a) => a.employee.id], ['Name', (a) => a.employee.name], ['Type', (a) => a.type], ['Earning/Deduction', kindText], ['Amount', (a) => a.amount], ['Month', (a) => fmtMonth(a.month)], ['Description', (a) => a.description], ['Remarks', (a) => a.remarks], ['Created By', (a) => a.createdBy], ['Status', (a) => a.status]].map(([label, value]) => ({ label, value })) });
  return <>
    <PageHead title="Deductions & Adjustments" text="Advances, loan recoveries, bonuses, reimbursements and corrections. Only approved entries reach the payroll of their month."><ExportButtons build={build} formats={['csv', 'xlsx']} />{edit && <Button kind="pri" icon="plus" onClick={() => modal.open(<AdjustmentForm />)}>Add Adjustment</Button>}</PageHead>
    <div className="card"><div className="filters"><SearchInput value={f.q} onChange={(q) => setF({ q })} placeholder="Search employee" /><Select label="Month" all="All months" options={months.map((m) => [m.month, fmtMonth(m.month)])} value={f.month} onChange={(month) => setF({ month })} /><Select label="Type" all="All types" options={Object.keys(ADJUSTMENT_TYPES)} value={f.type} onChange={(type) => setF({ type })} /><Select label="Status" all="All statuses" options={ADJUSTMENT_STATUSES} value={f.status} onChange={(status) => setF({ status })} /></div>
      <Loaded query={query}>{() => <Table columns={columns} rows={rows} resetKey={JSON.stringify(f)} empty={<Empty icon="file" title="No adjustments" text="Add one with “Add Adjustment”." />} />}</Loaded></div>
  </>;
}

function History({ a }) {
  const { close } = useModal();
  return <Modal title={`Adjustment history · ${a.id}`} size="n" footer={<Button onClick={close}>Close</Button>}><p style={{ marginTop: 0 }}><b>{a.type}</b> {inr(a.amount)} · {a.employee.name} · {fmtMonth(a.month)}</p>
    <div className="tl">{a.history.map((h, i) => <div className="tli" key={i}><div className="r1"><time style={{ minWidth: 'auto' }}>{fmtStamp(h.at)}</time><span>{h.what}</span><span className="muted sm">{h.by}</span></div></div>)}</div></Modal>;
}
