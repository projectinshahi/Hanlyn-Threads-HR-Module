import { COMPONENT_BASES, inr0 } from '@mrg/shared';
import { useApp } from '../../app/AppContext.jsx';
import { Button, Empty, IconButton, Loaded, PageHead, useModal } from '../../components/index.js';
import { useApi } from '../../lib/query.js';
import { plural } from './parts.jsx';
import { AssignTemplate, TemplateForm } from './TemplateForm.jsx';

const basisText = (c) => (c.basis === 'balance' ? COMPONENT_BASES.balance : c.basis === 'fixed' ? inr0(c.value) : `${c.value} ${COMPONENT_BASES[c.basis]}`);

export default function StructurePage() {
  const { can, departmentScope } = useApp(); const modal = useModal(); const query = useApi('/payroll/templates'); const edit = can('paySetup', 'edit'); const wide = edit && !departmentScope;
  return <>
    <PageHead title="Salary Structure" text="Reusable salary templates. Each component is a fixed amount or a percentage, with one balancing component so the parts always add up to the gross salary.">{wide && <Button kind="pri" icon="plus" onClick={() => modal.open(<TemplateForm />)}>Create Template</Button>}</PageHead>
    <Loaded query={query}>{({ rows }) => (rows.length ? <div className="grid g3">{rows.map((t) => <section className="card" key={t.id}>
      <div className="hd"><div><h3>{t.name}</h3><span className="sub">{t.type} · {t.appliesTo}</span></div>{edit && <div className="r">{wide && <IconButton icon="edit" label="Edit template" onClick={() => modal.open(<TemplateForm template={t} />)} />}<Button small icon="users" onClick={() => modal.open(<AssignTemplate template={t} />)}>Assign</Button></div>}</div>
      <div className="bd"><div className="tw"><table className="t"><thead><tr><th>Component</th><th>Basis</th>{t.example && <th className="num">At ₹25,000</th>}</tr></thead><tbody>
        {t.components.map((c, i) => <tr key={c.code}><td>{c.name}</td><td className="muted sm">{basisText(c)}</td>{t.example && <td className="num">{inr0(t.example[i].amount)}</td>}</tr>)}
        {t.example && <tr><td><b>Gross Salary</b></td><td /><td className="num"><b>{inr0(25000)}</b></td></tr>}</tbody></table></div>
      <p className="muted sm" style={{ margin: '10px 0 0' }}>{plural(t.employees, 'employee')} currently on this structure</p></div></section>)}</div> : <div className="card"><Empty icon="layers" title="No salary templates yet" text="Create one to start setting up salaries." /></div>)}</Loaded>
  </>;
}
