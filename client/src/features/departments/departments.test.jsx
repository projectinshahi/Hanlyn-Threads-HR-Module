import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { fail, renderPage } from '../../test/render.jsx';
import DepartmentsPage from './DepartmentsPage.jsx';

const head = { id: 'MRG-EMP-002', name: 'Boss Lady', department: 'PRD', designation: 'Production Manager', category: 'Management' };
const rows = [
  { code: 'PRD', name: 'Production', head, description: 'Sewing', active: true, total: 10, presentToday: 8, absentToday: 1, leaveToday: 1, attendancePct: 80 },
  { code: 'HR', name: 'Human Resources', head: null, description: '', active: false, total: 3, presentToday: 2, absentToday: 1, leaveToday: 0, attendancePct: 66.6667 }];
const options = { rows: [{ ...head, status: 'Active' }, { id: 'MRG-EMP-003', name: 'Hari HR', department: 'HR', designation: 'HR Executive', category: 'Staff', status: 'Active' }, { id: 'MRG-EMP-004', name: 'Gone Guy', department: 'PRD', designation: 'Tailor', category: 'Worker', status: 'Inactive' }] };
const routes = { 'GET /departments': { rows }, 'GET /employees/options': options };
const Where = () => { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output>; };
const open = (extra = {}) => renderPage(<><Where /><Routes><Route path="/departments" element={<DepartmentsPage />} /><Route path="*" element={null} /></Routes></>, { path: '/departments', routes, ...extra });
const heads = () => [...screen.getByLabelText('Department Head / Manager').options].map((o) => o.text);

describe('departments', () => {
  it('lists figures, searches and opens the employees of one', async () => {
    open(); const row = within((await screen.findByText('Human Resources')).closest('tr')); row.getByText('Not assigned'); row.getByText('66.7%'); row.getByText('Inactive');
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Department Name', 'Code', 'Department Head', 'Total Employees', 'Present Today', 'Absent Today', 'Attendance %', 'Status', 'Actions']);
    fireEvent.change(screen.getByLabelText('Search department'), { target: { value: 'prd' } }); expect(screen.queryByText('Human Resources')).toBeNull();
    fireEvent.click(screen.getByText('Production')); expect(screen.getByTestId('where').textContent).toBe('/employees?department=PRD');
  });
  it('offers no changes to Management', async () => { open({ role: 'Management' }); await screen.findByText('Production'); expect(screen.queryByText('Add Department')).toBeNull(); expect(screen.queryByLabelText('Edit Production')).toBeNull(); screen.getByLabelText('View employees of Production'); });
  it('adds one and shows what is wrong first', async () => {
    const { calls } = open({ routes: { ...routes, 'POST /departments': ({ body }) => (body.code ? rows[0] : fail(400, { code: 'VALIDATION', message: 'x', fields: { code: 'Use 2–5 letters' } })) } });
    fireEvent.click(await screen.findByText('Add Department')); await waitFor(() => expect(heads()).toEqual(['Not assigned', 'Boss Lady · Production Manager (Production)', 'Hari HR · HR Executive (Human Resources)']));
    fireEvent.change(screen.getByLabelText(/^Department Name/), { target: { value: 'Packing' } }); fireEvent.submit(screen.getByRole('dialog')); await screen.findByText('Use 2–5 letters');
    fireEvent.change(screen.getByLabelText(/^Department Code/), { target: { value: 'pkg' } }); fireEvent.click(screen.getByLabelText('Active')); fireEvent.submit(screen.getByRole('dialog')); await screen.findByText('Department saved');
    expect(calls.filter((c) => c.method === 'POST').at(-1).body).toEqual({ code: 'pkg', name: 'Packing', headId: '', description: '', active: false }); expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('edits with a fixed code and heads from the department or Management', async () => {
    const { calls } = open({ routes: { ...routes, 'PUT /departments/HR': rows[1] } }); fireEvent.click(await screen.findByLabelText('Edit Human Resources')); expect(screen.getByLabelText(/^Department Code/).readOnly).toBe(true);
    await waitFor(() => expect(heads()).toEqual(['Not assigned', 'Boss Lady · Production Manager (Production)', 'Hari HR · HR Executive (Human Resources)']));
    fireEvent.change(screen.getByLabelText('Department Head / Manager'), { target: { value: 'MRG-EMP-003' } }); fireEvent.submit(screen.getByRole('dialog')); await screen.findByText('Department saved');
    expect(calls.find((c) => c.method === 'PUT').body).toEqual({ code: 'HR', name: 'Human Resources', headId: 'MRG-EMP-003', description: '', active: false });
  });
  it('asks before switching off', async () => {
    const { calls } = open({ routes: { ...routes, 'PATCH /departments/PRD/status': rows[0] } }); fireEvent.click(await screen.findByLabelText('Deactivate Production'));
    screen.getByText('Production will be hidden from new employee assignment. Existing employees stay in it.'); fireEvent.click(screen.getByRole('button', { name: 'Deactivate' })); await screen.findByText('Department updated');
    expect(calls.find((c) => c.method === 'PATCH').body).toEqual({ active: false });
  });
});
