import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { defaultPermissions } from '@mrg/shared';
import { bootstrapFor, fail, renderPage } from '../../test/render.jsx';
import UsersPage from './UsersPage.jsx';

const user = (id, o) => ({ id, name: `Person ${id}`, email: `${id}@mrgarments.com`, role: 'HR Manager', department: null, areas: [], status: 'Active', mustChangePassword: false, lastLoginAt: null, ...o });
const rows = [user('U-001', { role: 'Super Admin' }), user('U-002', { department: 'HR', areas: ['AR-01'] }), user('U-003', { status: 'Inactive' })];
const rowOf = (id) => within(screen.getByText(`Person ${id}`).closest('tr'));

describe('users', () => {
  it('lists, searches and never offers to lock yourself out', async () => {
    renderPage(<UsersPage />, { path: '/users', routes: { 'GET /users': { rows } } }); await screen.findByText('Person U-002');
    rowOf('U-002').getByText('Human Resources'); rowOf('U-002').getByText('Main Gate'); rowOf('U-002').getByLabelText('Deactivate'); rowOf('U-003').getByLabelText('Activate');
    expect(rowOf('U-001').queryByLabelText('Deactivate')).toBeNull(); expect(rowOf('U-001').queryByLabelText('Reset password')).toBeNull();
    fireEvent.change(screen.getByPlaceholderText('Search users'), { target: { value: 'u-003' } }); await waitFor(() => expect(screen.queryByText('Person U-002')).toBeNull());
  });
  it('shows server messages in the form, then saves', async () => {
    let good = false; const { calls } = renderPage(<UsersPage />, { path: '/users', routes: { 'GET /users': { rows }, 'POST /users': () => (good ? rows[1] : fail(400, { code: 'VALIDATION', message: 'x', fields: { name: 'Enter the full name', department: 'Department Managers need an assigned department' } })) } });
    fireEvent.click(await screen.findByText('Add User')); const box = within(screen.getByRole('dialog')); fireEvent.click(box.getByText('Save user')); await box.findByText('Enter the full name'); box.getByText('Department Managers need an assigned department');
    good = true; fireEvent.change(box.getByLabelText(/Full name/), { target: { value: 'New Person' } }); fireEvent.click(box.getByLabelText('Production Block')); fireEvent.click(box.getByText('Save user')); await screen.findByText('User saved');
    expect(calls.filter((c) => c.method === 'POST').at(-1).body).toMatchObject({ name: 'New Person', role: 'Read-only User', areas: ['AR-02'], department: '' }); expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('shows a new temporary password once', async () => {
    renderPage(<UsersPage />, { path: '/users', routes: { 'GET /users': { rows }, 'POST /users/U-002/reset-password': { temporaryPassword: 'Mrg@7abc' } } });
    await screen.findByText('Person U-002'); fireEvent.click(rowOf('U-002').getByLabelText('Reset password')); fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset password' }));
    await screen.findByText('Mrg@7abc'); fireEvent.click(screen.getByText('Done')); expect(screen.queryByText('Mrg@7abc')).toBeNull();
  });
});

describe('permission matrix', () => {
  const routes = { 'GET /permissions': { roles: defaultPermissions() }, 'PATCH /permissions': { roles: defaultPermissions() } };
  it('changes a level and locks the Super Admin column', async () => {
    const { calls } = renderPage(<UsersPage />, { path: '/users?tab=perms', routes }); const box = await screen.findByLabelText('Management Audit Logs'); expect(screen.queryByLabelText('Super Admin Audit Logs')).toBeNull();
    fireEvent.change(box, { target: { value: 'view' } }); await screen.findByText('Permission updated'); expect(calls.find((c) => c.method === 'PATCH').body).toEqual({ role: 'Management', module: 'audit', level: 'view' });
  });
  it('is read-only for view access', async () => {
    const b = bootstrapFor('HR Manager'); b.permissions = { ...b.permissions, users: 'view' }; renderPage(<UsersPage />, { path: '/users?tab=perms', bootstrap: b, routes });
    await screen.findByText('Permission matrix'); await screen.findByText('Payroll Approval'); expect(screen.queryAllByRole('combobox')).toHaveLength(0); expect(screen.queryByText('Restore defaults')).toBeNull();
  });
});
