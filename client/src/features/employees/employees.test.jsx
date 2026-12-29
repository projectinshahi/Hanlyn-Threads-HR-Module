import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { defaultPermissions } from '@mrg/shared';
import * as exporter from '../../lib/exporter.js';
import { bootstrapFor, fail, renderPage } from '../../test/render.jsx';
import EmployeesPage from './EmployeesPage.jsx';
import EmployeePage from './EmployeePage.jsx';

const person = (n, extra = {}) => ({ id: `MRG-EMP-00${n}`, name: `Person ${n}`, department: 'PRD', designation: 'Cutting Operator', category: 'Worker', email: `p${n}@mrgarments.com`, phone: '9876543210', joinDate: '2020-01-05', managerId: 'MRG-EMP-002', deviceUserId: `100${n}`, machineId: 'MRG-001', status: 'Active', ...extra });
const people = [person(1), person(2, { name: 'Boss Lady', designation: 'Line Supervisor', category: 'Supervisor', managerId: null }), person(3, { department: 'HR', designation: 'HR Executive', category: 'Staff' }), person(4, { status: 'Inactive' })];
const ref = ({ id, name, department, designation, category }) => ({ id, name, department, designation, category });
const lists = { 'GET /employees': { rows: people }, 'GET /employees/options': { rows: people.map((e) => ({ ...ref(e), status: e.status })) } };
const Where = () => { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; };
const app = <><Where /><Routes><Route path="/employees" element={<EmployeesPage />} /><Route path="/employees/:id" element={<EmployeePage />} /><Route path="*" element={null} /></Routes></>;
const where = () => screen.getByTestId('where').textContent;
const open = (options) => renderPage(app, { path: '/employees', routes: lists, ...options });
afterEach(() => vi.restoreAllMocks());

describe('employee list', () => {
  it('starts with active people and filters by address, search and every select', async () => {
    open({ path: '/employees?department=PRD' }); await screen.findByText('Person 1');
    expect(screen.queryByText('Person 3')).toBeNull(); expect(screen.queryByText('Person 4')).toBeNull(); screen.getByText('2 of 4');
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: '' } }); screen.getByText('Person 4'); expect(where()).toBe('/employees?department=PRD&status=');
    fireEvent.change(screen.getByLabelText('Department'), { target: { value: '' } }); screen.getByText('4 of 4');
    fireEvent.change(screen.getByLabelText('Designation'), { target: { value: 'HR Executive' } }); screen.getByText('1 of 4'); fireEvent.change(screen.getByLabelText('Designation'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Supervisor' } }); screen.getByText('Boss Lady'); screen.getByText('1 of 4'); fireEvent.change(screen.getByLabelText('Category'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Search name, ID or device ID'), { target: { value: '1003' } }); screen.getByText('Person 3'); screen.getByText('1 of 4');
    fireEvent.change(screen.getByLabelText('Search name, ID or device ID'), { target: { value: 'zzz' } }); screen.getByText('No employees found'); screen.getByText('Nothing matches “zzz”.');
  });
  it('exports the filtered rows with the prototype’s columns', async () => {
    const spy = vi.spyOn(exporter, 'exportRows').mockResolvedValue(true); open(); await screen.findByText('Person 1'); expect(screen.queryByText('PDF')).toBeNull(); fireEvent.click(screen.getByText('CSV'));
    const [format, x] = spy.mock.calls[0]; expect([format, x.file, x.subtitle, x.rows.length]).toEqual(['csv', 'Employee_List', '3 employees', 3]);
    expect(x.columns.map((c) => c.label)).toEqual(['Employee ID', 'Name', 'Email', 'Phone', 'Department', 'Designation', 'Category', 'Joining Date', 'Reporting Manager', 'Device User ID', 'Assigned Machine', 'Status']);
    expect(x.columns.map((c) => c.value(people[0]))).toEqual(['MRG-EMP-001', 'Person 1', 'p1@mrgarments.com', '9876543210', 'Production', 'Cutting Operator', 'Worker', '05 Jan 2020', 'Boss Lady', '1001', 'MRG-001', 'Active']);
    await waitFor(() => expect(screen.getByText('CSV').disabled).toBe(false));
  });
  it('hides changes from roles that may only look', async () => {
    open({ role: 'Management' }); await screen.findByText('Person 1');
    expect(screen.queryByText('Add Employee')).toBeNull(); expect(screen.queryByLabelText('Edit Person 1')).toBeNull(); expect(screen.queryByLabelText('Deactivate Person 1')).toBeNull();
    fireEvent.click(screen.getByLabelText('View Person 1')); expect(where()).toBe('/employees/MRG-EMP-001');
  });
  it('asks before deactivating', async () => {
    const { calls } = open({ routes: { ...lists, 'PATCH /employees/MRG-EMP-001/status': { ...people[0], status: 'Inactive' } } }); fireEvent.click(await screen.findByLabelText('Deactivate Person 1'));
    screen.getByText('Person 1 will be removed from attendance counts and live presence. Historical punch records are kept.'); expect(where()).toBe('/employees');
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' })); await screen.findByText('Person 1 deactivated');
    expect(calls.find((c) => c.method === 'PATCH').body).toEqual({ status: 'Inactive' });
  });
});

describe('employee form', () => {
  const field = (label) => within(screen.getByRole('dialog')).getByLabelText(new RegExp(`^${label}`));
  it('adds a person with the suggested numbers', async () => {
    const { calls } = open({ routes: { ...lists, 'GET /employees/new-defaults': { id: 'MRG-EMP-005', deviceUserId: '1005' }, 'POST /employees': ({ body }) => (body.name ? { ...body } : fail(400, { code: 'VALIDATION', message: 'x', fields: { name: 'Enter the full name', phone: 'Enter a 10-digit Indian mobile number' } })) } });
    fireEvent.click(await screen.findByText('Add Employee')); expect((await screen.findByLabelText(/^Employee ID/)).value).toBe('MRG-EMP-005');
    expect([field('Device User ID').value, field('Joining Date').value, field('Employee Category').value]).toEqual(['1005', '2026-12-29', 'Staff']);
    await waitFor(() => expect([...field('Reporting Manager').options].map((o) => o.text)).toEqual(['None', 'Boss Lady (Line Supervisor)']));
    fireEvent.submit(screen.getByRole('dialog')); await screen.findByText('Enter the full name'); await waitFor(() => expect(document.activeElement).toBe(field('Full Name')));
    fireEvent.change(field('Full Name'), { target: { value: 'New Person' } }); fireEvent.change(field('Department'), { target: { value: 'HR' } }); fireEvent.submit(screen.getByRole('dialog'));
    await screen.findByText('New Person added'); expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.filter((c) => c.method === 'POST').at(-1).body).toMatchObject({ id: 'MRG-EMP-005', name: 'New Person', department: 'HR', managerId: '', machineId: '', deviceUserId: '1005', status: 'Active' });
  });
  it('fills in the next free number when someone else took the suggested one', async () => {
    let next = 5; const { calls } = open({ routes: { ...lists, 'GET /employees/new-defaults': () => ({ id: `MRG-EMP-00${next}`, deviceUserId: `100${next}` }), 'POST /employees': ({ body }) => (body.id === 'MRG-EMP-005' ? fail(400, { code: 'VALIDATION', message: 'x', fields: { id: 'This Employee ID already exists' } }) : body) } });
    fireEvent.click(await screen.findByText('Add Employee')); await screen.findByLabelText(/^Employee ID/); fireEvent.change(field('Full Name'), { target: { value: 'Late Saver' } }); next = 6;
    fireEvent.submit(screen.getByRole('dialog')); await screen.findByText(/Someone else just used that number/); await waitFor(() => expect([field('Employee ID').value, field('Device User ID').value, field('Full Name').value]).toEqual(['MRG-EMP-006', '1006', 'Late Saver']));
    expect(screen.queryByText('This Employee ID already exists')).toBeNull(); fireEvent.submit(screen.getByRole('dialog')); await screen.findByText('Late Saver added'); expect(calls.at(-1)).toBeTruthy();
  });
  it('keeps a clash visible when the number was typed by hand', async () => {
    open({ routes: { ...lists, 'GET /employees/new-defaults': { id: 'MRG-EMP-005', deviceUserId: '1005' }, 'POST /employees': fail(400, { code: 'VALIDATION', message: 'x', fields: { deviceUserId: 'This device user ID is already mapped to another employee' } }) } });
    fireEvent.click(await screen.findByText('Add Employee')); await screen.findByLabelText(/^Employee ID/); fireEvent.change(field('Device User ID'), { target: { value: '1001' } }); fireEvent.submit(screen.getByRole('dialog'));
    await screen.findByText('This device user ID is already mapped to another employee'); expect(field('Device User ID').value).toBe('1001');
  });
  it('shows other failures as a message and keeps the form open', async () => {
    open({ routes: { ...lists, 'PUT /employees/MRG-EMP-001': fail(403, { code: 'FORBIDDEN', message: 'Not allowed any more.' }) } });
    fireEvent.click(await screen.findByLabelText('Edit Person 1')); fireEvent.submit(screen.getByRole('dialog')); await screen.findByText('Not allowed any more.'); screen.getByRole('dialog');
  });
  it('edits with a fixed ID, offering an inactive department only to people already in it', async () => {
    const b = bootstrapFor('HR Manager'); b.departments[1].active = false;
    const { calls } = open({ bootstrap: b, routes: { ...lists, 'PUT /employees/MRG-EMP-003': ({ body }) => body } });
    fireEvent.click(await screen.findByLabelText('Edit Person 1')); expect(field('Employee ID').readOnly).toBe(true); expect([...field('Department').options].map((o) => o.value)).toEqual(['', 'PRD']); fireEvent.click(screen.getByText('Cancel'));
    fireEvent.click(screen.getByLabelText('Edit Person 3')); expect([...field('Department').options].map((o) => o.value)).toEqual(['', 'PRD', 'HR']);
    fireEvent.change(field('Phone Number'), { target: { value: '9000000000' } }); fireEvent.submit(screen.getByRole('dialog')); await screen.findByText('Employee updated');
    expect(calls.find((c) => c.method === 'PUT').body).toMatchObject({ id: 'MRG-EMP-003', phone: '9000000000', managerId: 'MRG-EMP-002' });
  });
});

/* ---- profile: answers of part C as in the contract ---- */
const record = (date, extra = {}) => ({ employeeId: 'MRG-EMP-001', date, status: 'Present', leaveType: null, punches: 2, firstIn: 530, firstInMachineId: 'MRG-001', lastOut: 1085, lastOutMachineId: 'MRG-001', insideMinutes: 555, netMinutes: 495, lateBy: 0, earlyBy: 0, provisional: false, delayed: false, state: 'outside', open: null, lastEvent: null, flags: [], pairs: [], employee: ref(people[0]), review: null, ...extra });
const today = record('2026-12-29', { status: 'Late', firstIn: 560, lastOut: null, open: { since: 560, machineId: 'MRG-001' }, state: 'inside', provisional: true, insideMinutes: 380, netMinutes: 320, lateBy: 20, punches: 1 });
const rows = [today, record('2026-12-28', { status: 'Incomplete', insideMinutes: null, netMinutes: null, flags: [{ type: 'Missing OUT', message: 'No OUT', minute: 530, machineId: 'MRG-001' }], review: { remark: 'Left by the side gate' } }), record('2026-12-26', { earlyBy: 30 }), record('2026-12-25', { status: 'Holiday', firstIn: null, lastOut: null, punches: 0, insideMinutes: null, netMinutes: null })];
const summary = { employeeId: 'MRG-EMP-001', workDays: 24, present: 21, absent: 2, leave: 1, late: 3, early: 4, half: 0, incomplete: 5, daysCounted: 20, averageNet: 471, attendancePct: 87.5, totalInside: 1, totalNet: 1 };
const profile = { ...lists, 'GET /employees/MRG-EMP-001': { employee: people[0], manager: ref(people[1]) }, 'GET /employees/MRG-EMP-002': { employee: people[1], manager: null }, 'GET /attendance/employee/MRG-EMP-001': { summary, today, rows },
  'GET /attendance/day': ({ params }) => ({ employee: ref(people[0]), record: rows.find((r) => r.date === params.date) || null, review: null, timeline: [], rules: { breakMin: 60, breakMode: 'fixed', breakAfter: 5 }, now: { date: '2026-12-29', minute: 940 } }) };
const openProfile = (options = {}) => { const b = options.bootstrap || bootstrapFor(options.role); b.rules.holidays = [{ date: '2026-12-25', name: 'Christmas' }]; return renderPage(app, { path: '/employees/MRG-EMP-001', routes: profile, ...options, bootstrap: b }); };

describe('employee profile', () => {
  it('shows the person, the summary and the history', async () => {
    const { calls } = openProfile(); await screen.findByRole('heading', { name: 'Person 1' }); await screen.findByText('24 working days · 1 on leave · 5 incomplete');
    screen.getByText('p1@mrgarments.com'); screen.getByText('MRG-001 – Main Entrance'); screen.getByText('87.5%'); screen.getByText('7h 51m'); expect(screen.getByText('Boss Lady').getAttribute('href')).toBe('/employees/MRG-EMP-002');
    const table = within(screen.getByRole('table')); table.getByText('Late by 0h 20m'); table.getByText('Missing OUT · Reviewed: Left by the side gate'); table.getByText('Left 0h 30m early'); table.getByText('Christmas'); table.getByText('Inside');
    expect(table.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Date', 'First IN', 'Last OUT', 'Total Punches', 'Total Duration', 'Net Hours', 'Attendance Status', 'Remarks']);
    fireEvent.click(screen.getByText('7 days')); await waitFor(() => expect(calls.some((c) => c.path === '/attendance/employee/MRG-EMP-001' && c.params.days === '7')).toBe(true));
  });
  it('opens another day from the history or the address', async () => {
    const { calls } = openProfile({ path: '/employees/MRG-EMP-001?date=2026-12-26' }); await screen.findByText('Inside 9h 15m'); fireEvent.click(await screen.findByText('Christmas'));
    await waitFor(() => expect(calls.at(-1).params).toEqual({ employeeId: 'MRG-EMP-001', date: '2026-12-25' })); expect(where()).toBe('/employees/MRG-EMP-001?date=2026-12-25'); await screen.findByText('Inside —');
  });
  it('ignores an impossible date in the address and copes with a day without data', async () => {
    const a = openProfile({ path: '/employees/MRG-EMP-001?date=2027-05-05' }); await screen.findByText('Inside 6h 20m'); expect(a.calls.find((c) => c.path === '/attendance/day').params.date).toBe('2026-12-29'); a.unmount();
    openProfile({ path: '/employees/MRG-EMP-001?date=2026-01-01' }); await screen.findByText('No punches recorded');
  });
  it('exports the history', async () => {
    const spy = vi.spyOn(exporter, 'exportRows').mockResolvedValue(true); openProfile(); await screen.findByText('Christmas'); fireEvent.click(screen.getByText('Export history'));
    const [format, x] = spy.mock.calls[0]; expect([format, x.file, x.title, x.subtitle]).toEqual(['csv', 'Attendance_MRG-EMP-001', 'Attendance History – Person 1', 'MRG-EMP-001']);
    expect(x.columns.map((c) => c.label)).toEqual(['Date', 'First IN', 'Last OUT', 'Punches', 'Time Inside', 'Net Hours', 'Status', 'Late By', 'Early By', 'Exception']);
    expect(x.columns.map((c) => c.value(rows[1]))).toEqual(['28 Dec 2026', '08:50 AM', '06:05 PM', 2, '—', '—', 'Incomplete', '', '', 'Missing OUT']);
  });
  it('shows the salary tab only with the salary permission', async () => {
    const a = openProfile({ path: '/employees/MRG-EMP-001?tab=salary' }); await screen.findByRole('tab', { name: 'Salary Information', selected: true }); expect(screen.queryByText('Attendance History')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Attendance' })); await screen.findByText('Attendance History'); a.unmount();
    openProfile({ role: 'Management', path: '/employees/MRG-EMP-001?tab=salary' }); await screen.findByText('Attendance History'); expect(screen.queryByRole('tab')).toBeNull(); expect(screen.queryByText('Edit')).toBeNull();
  });
  it('leaves out contact details for people without the employees module', async () => {
    const routes = { ...profile, 'GET /employees/MRG-EMP-001': { employee: { ...people[0], email: null, phone: null }, manager: null } };
    expect(defaultPermissions()['Read-only User'].employees).toBe('none'); openProfile({ role: 'Read-only User', routes }); await screen.findByText('Personal Information');
    expect(screen.queryByText('Email')).toBeNull(); expect(screen.queryByText('Phone')).toBeNull(); screen.getByText('Daily Attendance');
  });
  it('names a manager from another department without a link when the viewer cannot open it', async () => {
    const routes = { ...profile, 'GET /employees/MRG-EMP-001': { employee: people[0], manager: { ...ref(people[1]), department: 'MGT' } } };
    openProfile({ role: 'Department Manager', routes }); expect((await screen.findByText('Boss Lady')).tagName).toBe('DD');
  });
  it('says so when the person does not exist or is out of reach', async () => {
    openProfile({ path: '/employees/MRG-EMP-777' }); await screen.findByText('Employee not found'); screen.getByText('This employee does not exist or is outside your access');
  });
  it('keeps the profile usable while attendance cannot be loaded', async () => {
    openProfile({ routes: { ...profile, 'GET /attendance/employee/MRG-EMP-001': undefined, 'GET /attendance/day': undefined } }); await screen.findByText('Personal Information');
    expect((await screen.findAllByText('This could not be loaded')).length).toBe(3); expect(screen.getByText('Export history').disabled).toBe(true);
  });
});
