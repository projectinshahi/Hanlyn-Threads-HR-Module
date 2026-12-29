/** Filter controls. Each calls onChange(value). */
import { EMPLOYEE_CATEGORIES } from '@mrg/shared';
import { useApp } from '../app/AppContext.jsx';
import { Icon } from './Icon.jsx';

/** options: ['A', 'B'] or [['value', 'Label'], ...]. all: text of the "no filter" option. */
export const Select = ({ value, onChange, options, all, label, ...p }) => (
  <select className="inp" value={value ?? ''} onChange={(e) => onChange(e.target.value)} aria-label={label} {...p}>
    {all != null && <option value="">{all}</option>}
    {options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}
  </select>
);
export const SearchInput = ({ value, onChange, placeholder }) => <div className="sinp"><Icon n="search" /><input className="inp" type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} /></div>;
export function DateInput({ value, onChange, label, min, max }) {
  const { clock } = useApp();
  return <input type="date" className="inp" value={value} min={min} max={max ?? clock.date} aria-label={label} title={label} onChange={(e) => e.target.value && onChange(e.target.value)} />;
}
export const DepartmentSelect = ({ value, onChange, all = 'All departments' }) => { const { departments } = useApp(); return <Select label="Department" all={departments.length > 1 ? all : null} options={departments.map((d) => [d.code, d.name])} value={value} onChange={onChange} />; };
export const AreaSelect = ({ value, onChange }) => { const { areas } = useApp(); return <Select label="Area" all="All areas" options={areas.map((a) => [a.id, a.name])} value={value} onChange={onChange} />; };
export const CategorySelect = ({ value, onChange }) => <Select label="Category" all="All categories" options={EMPLOYEE_CATEGORIES} value={value} onChange={onChange} />;
