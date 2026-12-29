import { expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { bootstrapFor, renderPage } from '../../test/render.jsx';
import DashboardPage from './DashboardPage.jsx';

const summary = (o) => ({ date: '2026-12-29', workDay: true, total: 100, present: 80, late: 9, absent: 15, leave: 5, half: 1, incomplete: 2, early: 0, inside: 70, outside: 28, verify: 2, averageNet: 300, attendancePct: 80, ...o });
const person = { id: 'MRG-EMP-001', name: 'Arjun Menon', department: 'PRD', designation: 'Tailor', category: 'Worker' };
const other = { ...person, id: 'MRG-EMP-002', name: 'Rahul Kumar', department: 'HR' };
const row = (employee, state) => ({ employee, state, status: 'Present', since: 540, lastOut: null, lastOutMachineId: null, lastEvent: { minute: 600, machineId: 'MRG-001', direction: 'IN' }, delayed: false, punches: 1, issue: null });
const dashboard = (o) => ({ date: '2026-12-29', previousDate: '2026-12-28', now: { date: '2026-12-29', minute: 940 }, summary: summary(), previous: summary({ date: '2026-12-28', present: 85, absent: 10, averageNet: 460 }), live: summary(), previousInside: 65, history: [summary()], insideSeries: [10, 70],
  departments: [{ code: 'PRD', name: 'Production', present: 40, total: 50, attendancePct: 80 }], machines: [{ id: 'MRG-001', name: 'Main Entrance', areaId: 'AR-01', role: 'Premises Gate', status: 'Online', employeesToday: 60, punchesToday: 90 }],
  recent: [{ id: 'p1', employeeId: person.id, machineId: 'MRG-001', minute: 930, direction: 'OUT', employee: person }], people: [row(person, 'inside'), row(other, 'verify')], lastReceivedAt: '2026-12-29T10:07:00.000Z', notSynced: [{ id: 'MRG-004', name: 'Warehouse', status: 'Sync Error', lastSyncedAt: '2026-12-29T09:22:00.000Z' }], ...o });
const Where = () => { const l = useLocation(); return <output>{l.pathname + l.search}</output>; };
const show = async (options = {}, data = {}) => { const ui = renderPage(<><DashboardPage /><Where /></>, { path: '/dashboard', routes: { 'GET /dashboard': dashboard(data), 'GET /dashboard/trend': { kind: 'days', days: [summary(), summary({ present: 90 })] } }, ...options }); await screen.findByText('Total Employees'); return ui; };
const kpi = (name) => screen.getByRole('button', { name: `${name}: open details` });

it('shows figures, comparisons and live presence', async () => {
  await show();
  expect(kpi('Present Today').textContent).toContain('−5 vs 28 Dec'); expect(kpi('Present Today').querySelector('.cmp').className).toContain('down'); expect(kpi('Absent Today').querySelector('.cmp').className).toContain('down');
  expect(kpi('Currently Inside Office').textContent).toContain('+5 vs same time prev. day'); expect(kpi('Currently Outside').querySelector('.cmp').className.trim()).toBe('cmp');
  expect(kpi('Avg Working Hours (so far)').textContent).toContain('In progress · prev. day 7h 40m');
  screen.getByText(/Last sync 03:37 PM/); screen.getByText(/Warehouse \(Sync Error, last received 02:52 PM\)/); expect((await screen.findByText('/day', { selector: '.legend span:first-child', exact: false })).textContent).toBe('Present (on time) 76/day');
});
it('has no comparison on the first day and explains a past date', async () => {
  await show({ path: '/dashboard?date=2026-11-02' }, { date: '2026-11-02', previousDate: null, previous: null, previousInside: null });
  expect(screen.getAllByText('No comparison')).toHaveLength(8); screen.getByText('Always shows now, not the selected date'); kpi('Average Working Hours');
});
it.each([
  ['Total Employees', '/employees?department=PRD&category=Worker&status=Active'], ['Present Today', '/attendance/daily?date=2026-12-28&status=attended&department=PRD&category=Worker'], ['Absent Today', '/attendance/daily?date=2026-12-28&status=Absent&department=PRD&category=Worker'],
  ['Currently Inside Office', '/live?tab=inside&department=PRD&category=Worker'], ['Currently Outside', '/live?tab=outside&department=PRD&category=Worker'], ['Late Arrivals', '/attendance/late?from=2026-12-28&to=2026-12-28&department=PRD'],
  ['Incomplete Punches', '/attendance/incomplete?from=2026-12-28&to=2026-12-28&department=PRD'], ['Avg Working Hours (so far)', '/reports?report=hours&from=2026-12-28&to=2026-12-28&department=PRD']])('%s opens its page with the filters', async (name, target) => {
  const { calls } = await show({ path: '/dashboard?date=2026-12-28&department=PRD&category=Worker' }); expect(calls.find((c) => c.path === '/dashboard').params).toEqual({ date: '2026-12-28', department: 'PRD', category: 'Worker' });
  fireEvent.click(kpi(name)); await waitFor(() => expect(document.querySelector('output').textContent).toBe(target));
});
it('refuses pages the role cannot open', async () => {
  const boot = bootstrapFor('Read-only User'); boot.permissions = { ...boot.permissions, attendance: 'none', live: 'none', reports: 'none' }; await show({ bootstrap: boot });
  for (const name of ['Total Employees', 'Present Today', 'Currently Inside Office', 'Avg Working Hours (so far)']) fireEvent.click(kpi(name));
  expect(screen.getAllByText('Your role cannot open that screen')).toHaveLength(4); fireEvent.click(screen.getByTitle('40 of 50 present')); screen.getByText('Your role cannot open Daily Attendance');
  expect(document.querySelector('output').textContent).toBe('/dashboard'); expect(screen.queryByRole('button', { name: 'Reports' })).toBeNull();
});
it('filters the people table without another request', async () => {
  const { calls } = await show(); const card = within(screen.getByText('Who is inside right now').closest('section')); const before = calls.length;
  card.getByText('Rahul Kumar'); fireEvent.change(card.getByLabelText('Status'), { target: { value: 'verify' } }); expect(card.queryByText('Arjun Menon')).toBeNull(); card.getByText('1 employees');
  fireEvent.change(card.getByLabelText('Status'), { target: { value: '' } }); fireEvent.change(card.getByPlaceholderText('Search name or ID'), { target: { value: 'emp-001' } }); card.getByText('Arjun Menon'); expect(card.queryByText('Rahul Kumar')).toBeNull(); expect(calls.length).toBe(before);
});
it('asks for a custom trend range', async () => {
  const { calls } = await show(); fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
  await waitFor(() => expect(calls.at(-1).params).toEqual({ range: 'custom', from: '2026-12-16', to: '2026-12-29' }));
});
