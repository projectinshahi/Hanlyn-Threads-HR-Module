import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { useModal } from '../../components/index.js';
import { bootstrapFor, fail, renderPage } from '../../test/render.jsx';
import CalendarPage from './CalendarPage.jsx';
import DailyPage from './DailyPage.jsx';
import EarlyPage from './EarlyPage.jsx';
import IncompletePage from './IncompletePage.jsx';
import LatePage from './LatePage.jsx';
import MonthlyPage from './MonthlyPage.jsx';
import { DayModal } from './DayModal.jsx';
import { DayExplanation, Timeline } from './Timeline.jsx';

const TODAY = '2026-12-29';
const ann = { id: 'MRG-EMP-001', name: 'Ann Mary', department: 'PRD', designation: 'Helper', category: 'Worker' }; const bob = { ...ann, id: 'MRG-EMP-002', name: 'Bob Jose', department: 'HR' };
const row = (employee, extra) => ({ employeeId: employee.id, employee, date: TODAY, status: 'Present', leaveType: null, punches: 2, firstIn: 540, firstInMachineId: 'MRG-001', lastOut: 1085, lastOutMachineId: 'MRG-001', insideMinutes: 545, netMinutes: 485, lateBy: 0, earlyBy: 0, provisional: false, delayed: false, state: 'outside', open: null, lastEvent: null, flags: [], pairs: [{ in: 540, out: 1085, minutes: 545 }], review: null, ...extra });
const broken = (employee, extra) => row(employee, { status: 'Incomplete', lastOut: null, insideMinutes: null, netMinutes: null, pairs: [], flags: [{ type: 'Missing OUT', message: 'No OUT punch after IN at 09:00 AM', minute: 540, machineId: 'MRG-001' }], lastValid: { minute: 540, direction: 'IN' }, ...extra });
const review = { employeeId: ann.id, date: TODAY, remark: 'Left by the main gate', reportedTime: '18:10', reviewedBy: 'Test HR', reviewedAt: '2026-12-29T10:10:00.000Z' };
const detail = (record, extra) => ({ employee: record.employee, record, review: null, timeline: [{ kind: 'punch', minute: 540, machineId: 'MRG-001', eventId: 'EV1', direction: 'IN', duplicate: false }], rules: { breakMin: 60, breakMode: 'fixed', breakAfter: 5 }, now: { date: TODAY, minute: 940 }, ...extra });
const bodyRows = () => screen.getAllByRole('row').slice(1).map((r) => r.textContent);
const Address = () => { const l = useLocation(); return <output>{l.pathname + l.search}</output>; };

describe('daily attendance', () => {
  const rows = [row(ann, { status: 'Late', lateBy: 20, open: { since: 820, machineId: 'MRG-001' }, provisional: true, netMinutes: 300 }), broken(bob), row({ ...ann, id: 'MRG-EMP-003', name: 'Cyril' }, { earlyBy: 45 })];
  const routes = { 'GET /attendance/daily': ({ params }) => ({ date: params.date, workDay: params.date !== '2026-12-25', holiday: params.date === '2026-12-25' ? 'Christmas' : null, rows }), 'GET /attendance/day': detail(rows[0]) };
  it('shows the figures, the counts and filters by status', async () => {
    const { calls } = renderPage(<><DailyPage /><Address /></>, { path: '/attendance/daily', routes }); await screen.findByText('Ann Mary');
    const [a, b] = bodyRows(); expect(a).toContain('Inside'); expect(a).toContain('5h 00m so far'); expect(a).toContain('0h 20m'); expect(b).toContain('Exception');
    fireEvent.click(screen.getByRole('button', { name: 'Late 1' })); expect(bodyRows()).toHaveLength(1); expect(screen.getByRole('status', { hidden: true, name: '' }).textContent).toBe('/attendance/daily?status=Late');
    fireEvent.click(screen.getByRole('button', { name: 'Present (all) 3' })); expect(bodyRows()).toHaveLength(3); expect(calls.filter((c) => c.path === '/attendance/daily')).toHaveLength(1);
  });
  it('opens with filters from the address, searches name and ID', async () => {
    renderPage(<DailyPage />, { path: '/attendance/daily?status=attended&q=emp-002', routes }); await screen.findByText('Bob Jose'); expect(bodyRows()).toHaveLength(1);
    fireEvent.change(screen.getByPlaceholderText('Employee name or ID'), { target: { value: 'nobody' } }); expect(screen.getByText('No matching records')).toBeTruthy();
  });
  it('explains a day off', async () => { renderPage(<DailyPage />, { path: '/attendance/daily?date=2026-12-25', routes }); await screen.findByText('25 Dec 2026 is a holiday (Christmas).'); });
  it('opens the day once from the button or the row', async () => {
    renderPage(<DailyPage />, { path: '/attendance/daily', routes }); fireEvent.click((await screen.findAllByRole('button', { name: 'Timeline' }))[0]);
    expect(await screen.findByRole('dialog', { name: 'Ann Mary · 29 Dec 2026' })).toBeTruthy(); expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });
  it('shows a server error', async () => { renderPage(<DailyPage />, { routes: { 'GET /attendance/daily': fail(400, { code: 'VALIDATION', message: 'Use a date like 2026-12-29' }) } }); await screen.findByText('Use a date like 2026-12-29'); });
});

describe('monthly attendance', () => {
  it('averages the shown people and opens a profile', async () => {
    const s = (employee, attendancePct) => ({ employeeId: employee.id, employee, workDays: 23, present: 20, absent: 2, leave: 1, late: 3, early: 0, half: 0, incomplete: 0, daysCounted: 20, averageNet: 480, attendancePct, totalInside: 0, totalNet: 0 });
    renderPage(<><MonthlyPage /><Address /></>, { path: '/attendance/monthly', routes: { 'GET /attendance/monthly': { month: '2026-12', from: '2026-12-01', to: TODAY, months: ['2026-12', '2026-11'], rows: [s(ann, 95), s(bob, 70)] } } });
    await screen.findByText('Data: 01 Dec 2026 – 29 Dec 2026 · Average 82.5%'); expect(screen.getByText('95.0%').style.color).toBe('var(--green-t)'); expect(screen.getByText('70.0%').style.color).toBe('var(--red-t)');
    expect([...screen.getByLabelText('Month').options].map((o) => o.text)).toEqual(['Dec 2026', 'Nov 2026']);
    fireEvent.click(screen.getByText('Bob Jose')); await screen.findByText('/employees/MRG-EMP-002');
  });
});

describe('calendar', () => {
  const summary = { date: TODAY, workDay: true, total: 10, present: 8, late: 1, absent: 1, leave: 1, half: 0, incomplete: 2, early: 0, attendancePct: 80 };
  const days = (one) => Array.from({ length: 31 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, workDay: i !== 24, holiday: i === 24 ? 'Christmas' : null, record: null, summary: null, ...(i >= 24 && i < 29 ? one(i) : {}) }));
  const base = { month: '2026-12', months: ['2026-12'], firstDate: '2026-12-25' };
  const routes = {
    'GET /employees/options': { rows: [{ ...bob, status: 'Active' }, { ...ann, status: 'Active' }, { ...ann, id: 'MRG-EMP-009', name: 'Gone', status: 'Inactive' }] },
    'GET /attendance/calendar': ({ params }) => (params.employeeId ? { ...base, employee: ann, days: days((i) => ({ record: row(ann, { status: i === 24 ? 'Holiday' : 'On Leave', firstIn: null }) })) } : { ...base, employee: null, days: days(() => ({ summary })) }),
    [`GET /attendance/calendar/${TODAY}`]: { summary, departments: [{ code: 'PRD', name: 'Production', attendancePct: 80 }] }, 'GET /attendance/day': detail(row(ann)),
  };
  it('company view: colours, holidays, days without data and the day pop-up', async () => {
    renderPage(<><CalendarPage /><Address /></>, { path: '/attendance/calendar', routes }); const today = await screen.findByTitle('29 Dec 2026');
    expect(today.className).toBe('d cs-Incomplete today'); expect(today.textContent).toBe('2980% present1 absent · 1 leave · 2 inc.'); expect(screen.getByTitle('25 Dec 2026').textContent).toBe('25Christmas');
    expect(screen.getAllByText('Upcoming')).toHaveLength(2); expect(screen.getAllByText('No data')).toHaveLength(24);
    fireEvent.click(today); const box = await screen.findByRole('dialog', { name: 'Attendance on 29 Dec 2026' }); await within(box).findByText('Production');
    fireEvent.click(within(box).getByText('Open daily register')); await screen.findByText(`/attendance/daily?date=${TODAY}`);
  });
  it('one employee: active people only, own days, own pop-up', async () => {
    renderPage(<CalendarPage />, { path: '/attendance/calendar', routes }); await screen.findByText('Ann Mary (MRG-EMP-001)');
    expect([...screen.getByLabelText('Employee').options].map((o) => o.text)).toEqual(['All employees (organisation view)', 'Ann Mary (MRG-EMP-001)', 'Bob Jose (MRG-EMP-002)']);
    fireEvent.change(screen.getByLabelText('Employee'), { target: { value: ann.id } }); await waitFor(() => expect(screen.getByTitle('29 Dec 2026').className).toBe('d cs-Leave today'));
    fireEvent.click(screen.getByTitle('29 Dec 2026')); await screen.findByRole('dialog', { name: 'Ann Mary · 29 Dec 2026' });
  });
});

describe('late and early', () => {
  it('sorts by the longest first and names the rules', async () => {
    const bootstrap = bootstrapFor(); Object.assign(bootstrap.rules, { lateFrom: 'grace', earlyGrace: 15 });
    const a = renderPage(<LatePage />, { bootstrap, routes: { 'GET /attendance/late': { from: TODAY, to: TODAY, rows: [row(ann, { lateBy: 12 }), row(bob, { lateBy: 40 })] } } });
    await screen.findByText('2 late arrivals'); expect(bodyRows()[0]).toContain('Bob Jose'); expect(screen.getByText(/counted from the end of the grace period/)).toBeTruthy(); expect(bodyRows()[0]).toContain('Main Entrance'); a.unmount();
    const b = renderPage(<EarlyPage />, { bootstrap, routes: { 'GET /attendance/early': { from: '2026-12-28', to: TODAY, rows: [] } } });
    await screen.findByText('No early departures'); expect(screen.getByText(/before 06:00 PM minus 15 min tolerance/)).toBeTruthy(); expect(b.calls.find((c) => c.path === '/attendance/early').params).toEqual({ from: '2026-12-28', to: TODAY });
  });
});

describe('incomplete punches and reviews', () => {
  const setup = (role, extra = {}) => { const rows = [broken(ann), broken(bob, { review })]; return renderPage(<IncompletePage />, { role, routes: { 'GET /attendance/incomplete': () => ({ from: '2026-12-16', to: TODAY, rows }), 'GET /attendance/day': () => detail(rows[0]), 'POST /attendance/reviews': () => { rows[0] = { ...rows[0], review }; return review; }, ...extra } }); };
  it('starts with pending ones; roles without the right see no button', async () => {
    setup('Management'); await screen.findByText('Ann Mary'); expect(bodyRows()).toHaveLength(1); expect(screen.queryByRole('button', { name: 'Review' })).toBeNull(); expect(bodyRows()[0]).toContain('09:00 AM IN');
    fireEvent.change(screen.getByLabelText('Review status'), { target: { value: '' } }); expect(bodyRows()).toHaveLength(2); expect(screen.getByText('Left by the main gate — Test HR')).toBeTruthy();
    fireEvent.click(screen.getByText('Ann Mary')); await screen.findByText(/Exception — duration not calculated/); expect(screen.queryByText('Review exception')).toBeNull();
  });
  it('checks the remark, saves and closes', async () => {
    const { calls } = setup('HR Manager'); fireEvent.click(await screen.findByRole('button', { name: 'Review' })); const remark = await screen.findByLabelText(/HR remark/);
    fireEvent.change(remark, { target: { value: ' abc ' } }); fireEvent.click(screen.getByText('Mark as reviewed')); await screen.findByText('Add a remark of at least 5 characters'); expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.change(remark, { target: { value: 'Left by the main gate' } }); fireEvent.change(screen.getByLabelText('Actual time reported (optional)'), { target: { value: '18:10' } }); fireEvent.click(screen.getByText('Mark as reviewed'));
    await screen.findByText('Marked as reviewed. Original punch events unchanged.'); expect(screen.queryByRole('dialog')).toBeNull(); await screen.findByText('All caught up');
    expect(calls.find((c) => c.method === 'POST').body).toEqual({ employeeId: ann.id, date: TODAY, remark: 'Left by the main gate', reportedTime: '18:10' });
  });
  it('tells when someone else was faster', async () => {
    setup('HR Manager', { 'POST /attendance/reviews': fail(409, { code: 'ALREADY_REVIEWED', message: 'This exception has already been reviewed.' }) }); fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
    fireEvent.change(await screen.findByLabelText(/HR remark/), { target: { value: 'Left by the main gate' } }); fireEvent.click(screen.getByText('Mark as reviewed')); await screen.findByText('This exception has already been reviewed.'); expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('day pop-up', () => {
  const Open = () => { const modal = useModal(); return <button onClick={() => modal.open(<DayModal employeeId={ann.id} date={TODAY} />)}>open</button>; };
  it('goes from the pop-up to the review form, and shows a review as text', async () => {
    const a = renderPage(<Open />, { role: 'HR Manager', routes: { 'GET /attendance/day': detail(broken(ann)) } }); fireEvent.click(await screen.findByText('open')); fireEvent.click(await screen.findByText('Review exception')); await screen.findByRole('dialog', { name: 'Review attendance exception' }); a.unmount();
    renderPage(<Open />, { role: 'HR Manager', routes: { 'GET /attendance/day': detail(broken(ann), { review: { ...review, remark: '<img src=x> gate' } }) } }); fireEvent.click(await screen.findByText('open'));
    await screen.findByText(/<img src=x> gate/); expect(screen.getByText(/HR-noted actual OUT: 06:10 PM/)).toBeTruthy(); expect(screen.queryByText('Review exception')).toBeNull(); expect(document.querySelector('img')).toBeNull();
  });
  it('opens the profile only for roles that can see it', async () => {
    const bootstrap = bootstrapFor('Payroll Admin'); bootstrap.permissions = { payRun: 'view' }; renderPage(<Open />, { bootstrap, routes: { 'GET /attendance/day': detail(row(ann)) } });
    fireEvent.click(await screen.findByText('open')); await screen.findByText('Punch timeline'); expect(screen.queryByText('Open profile')).toBeNull();
  });
});

describe('timeline and explanation', () => {
  const show = async (d) => { const { container } = renderPage(<main><Timeline detail={d} /><DayExplanation detail={d} /></main>); await waitFor(() => expect(container.querySelector('main')).toBeTruthy()); return container.querySelector('main'); };
  it('draws every kind of item', async () => {
    const p = (direction, extra) => ({ kind: 'punch', minute: 540, machineId: 'MRG-001', eventId: 'EV7', direction, duplicate: false, ...extra });
    const c = await show(detail(row(ann), { timeline: [p('IN'), p('IN', { duplicate: true }), { kind: 'inside', minutes: 65 }, p('OUT'), { kind: 'outside', minutes: 5 }, p('PUNCH'), p('UNKNOWN'), { kind: 'unpaired', from: 'IN', to: 'IN' }, { kind: 'open', minutes: 10 }, { kind: 'noOut' }] }));
    expect([...c.querySelectorAll('.tli')].map((x) => x.className)).toEqual(['tli IN', 'tli P', 'tli OUT', 'tli P', 'tli Q']);
    expect([...c.querySelectorAll('.gap')].map((x) => x.textContent.trim())).toEqual(['Inside premises · 1h 05m', 'Outside · 0h 05m', 'Unpaired — IN followed by IN; no duration counted', 'Inside now · 0h 10m so far', 'No OUT punch — duration not calculated']);
    expect(c.textContent).toContain('Main Gate · EV7'); expect(c.textContent).toContain('Duplicate — ignored'); expect(c.textContent).toContain('Internal checkpoint');
  });
  it('explains the break rule', async () => {
    const c = await show(detail(row(ann))); expect(c.textContent).toContain('sum of 1 valid IN→OUT pair(s) = 9h 05m. Break deduction: 1h 00m (fixed 60 min when inside > 5 h). Net working hours = 8h 05m.');
  });
  it('explains break credit, and days without punches', async () => {
    const a = await show(detail(row(ann, { netMinutes: 545 }), { rules: { breakMin: 60, breakMode: 'outside', breakAfter: 5 } })); expect(a.textContent).toContain('Break deduction: none (60 min minus time already spent outside)');
    const b = await show(detail(row(ann, { status: 'On Leave', insideMinutes: null, netMinutes: null }), { timeline: [] })); expect(b.textContent).toBe('On leaveApproved leave for this date.');
  });
});
