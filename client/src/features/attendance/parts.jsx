/** Pieces the attendance pages share. */
import { useEffect, useRef, useState } from 'react';
import { fmtDate, fmtDur, fmtMonthShort } from '@mrg/shared';
import { Button, DateInput, DepartmentSelect, Person, SearchInput, Select, useModal } from '../../components/index.js';
import { useApp } from '../../app/AppContext.jsx';
import { LIVE_MS } from '../../lib/query.js';
import { matches } from '../../lib/useFilters.js';
import { DayModal } from './DayModal.jsx';

export const dayKey = (r) => `${r.employeeId}|${r.date}`;
export const matchesPerson = (q) => (r) => matches(q, r.employee.name, r.employee.id);
/** Today's figures move, so pages that include today refresh by themselves. */
export const useLive = (to) => ({ refetchInterval: to >= useApp().clock.date ? LIVE_MS : false });

/** Keeps its own text: the address follows a moment later, and letters typed in between would be lost. */
export function EmployeeSearch({ f, setF }) {
  const [text, setText] = useState(f.q); const sent = useRef([]); // values on their way to the address
  useEffect(() => {
    const i = sent.current.indexOf(f.q);
    if (i < 0) setText(f.q); // changed by a link or the back button
    sent.current = sent.current.slice(i + 1);
  }, [f.q]);
  return <SearchInput value={text} onChange={(q) => { sent.current.push(q); setText(q); setF({ q }); }} placeholder="Employee name or ID" />;
}
export const RangeFilters = ({ f, setF }) => <>
  <DateInput label="From date" value={f.from} onChange={(from) => setF({ from })} /><span className="muted">to</span><DateInput label="To date" value={f.to} onChange={(to) => setF({ to })} />
  <EmployeeSearch f={f} setF={setF} /><DepartmentSelect value={f.department} onChange={(department) => setF({ department })} /></>;
/** months: from the server, newest first */
export const MonthSelect = ({ months = [], value, onChange }) => <Select label="Month" options={(months.includes(value) ? months : [value, ...months]).map((m) => [m, fmtMonthShort(m)])} value={value} onChange={onChange} />;
export const Count = ({ children }) => <span className="muted sm" style={{ marginLeft: 'auto' }}>{children}</span>;
export const Colored = ({ tone, bold, children }) => <span style={{ color: `var(--${tone}-t)`, fontWeight: bold ? 700 : undefined }}>{children}</span>;

/** Opens the day pop-up of a row. */
export function useOpenDay() { const modal = useModal(); return (r) => modal.open(<DayModal employeeId={r.employeeId} date={r.date} />); }
/** Button inside a clickable row: the row itself must not react too. */
export const RowButton = ({ onClick, ...p }) => <Button small {...p} onClick={(e) => { e.stopPropagation(); onClick(); }} />;

export const rangeText = (d) => (d ? `${fmtDate(d.from)} – ${fmtDate(d.to)}` : '');
export const durationOr = (minutes, other) => (minutes ? fmtDur(minutes) : other);

/** Columns several tables start with. */
export function usePersonColumns() {
  const { departmentName } = useApp();
  return {
    name: { key: 'name', label: 'Employee', sort: (r) => r.employee.name, render: (r) => <Person name={r.employee.name} sub={r.employee.id} /> },
    department: { key: 'department', label: 'Department', sort: (r) => departmentName(r.employee.department), render: (r) => departmentName(r.employee.department) },
    date: { key: 'date', label: 'Date', nowrap: true, render: (r) => fmtDate(r.date) },
    exportId: { label: 'Employee ID', value: (r) => r.employee.id }, exportName: { label: 'Name', value: (r) => r.employee.name },
    exportDepartment: { label: 'Department', value: (r) => departmentName(r.employee.department) }, exportDate: { label: 'Date', value: (r) => fmtDate(r.date) },
  };
}
