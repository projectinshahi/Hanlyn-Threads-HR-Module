import { expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { fail, renderPage } from '../../test/render.jsx';
import MachinesPage from './MachinesPage.jsx';
import MachinePage from './MachinePage.jsx';

const machine = { id: 'MRG-004', name: 'Warehouse', serial: 'S4', location: 'Gate', areaId: 'AR-01', floor: '', type: 'Fingerprint', role: 'Premises Gate', direction: 'General Punch', apiDeviceId: 'DEV-4', status: 'Sync Error', connection: 'Sync Error', enabled: true, backlog: false, lastSyncedAt: '2026-12-29T09:22:00Z', punchesToday: 3 };
const online = { ...machine, id: 'MRG-001', name: 'Main Entrance', status: 'Online', connection: 'Online' };

it('filters, and offers changes only to roles that may make them', async () => {
  const a = renderPage(<MachinesPage />, { path: '/machines?status=Online', routes: { 'GET /machines': { rows: [machine, online] } } });
  await screen.findByText('MRG-001'); expect(screen.queryByText('MRG-004')).toBeNull(); fireEvent.click(screen.getByLabelText('Sync Pending / Error: open details')); await screen.findByText('MRG-004'); screen.getByText('02:52 PM'); screen.getByLabelText('Edit'); a.unmount();
  renderPage(<MachinesPage />, { role: 'HR Manager', routes: { 'GET /machines': { rows: [machine] } } }); await screen.findByText('MRG-004'); expect(screen.queryByLabelText('Edit')).toBeNull(); expect(screen.queryByText('Add Machine')).toBeNull();
});
it('suggests the next ID and shows server messages beside the fields', async () => {
  const { calls } = renderPage(<MachinesPage />, { routes: { 'GET /machines': { rows: [online] }, 'POST /machines': fail(400, { code: 'VALIDATION', message: 'x', fields: { serial: 'Serial number is required' } }) } });
  fireEvent.click(await screen.findByText('Add Machine')); expect(screen.getByLabelText(/^Machine ID/).value).toBe('MRG-002'); fireEvent.click(screen.getByText('Save machine')); await screen.findByText('Serial number is required');
  expect(calls.find((c) => c.method === 'POST').body).toMatchObject({ id: 'MRG-002', connection: 'Online', direction: 'General Punch', areaId: '' });
});
it('detail explains missing data and unknown users', async () => {
  const detail = { machine, stats: { punchesToday: 1, employeesToday: 0, waiting: 12 }, errors: [{ at: '2026-12-29T09:55:00Z', code: 'HTTP 504', message: 'Gateway timeout' }], syncs: [], punches: [{ id: '1', eventId: 'EV9', machineId: 'MRG-004', employeeId: null, employee: null, deviceUserId: '9001', minute: 600, direction: 'IN', duplicate: true }] };
  const page = <Routes><Route path="/machines/:id" element={<MachinePage />} /></Routes>;
  const a = renderPage(page, { path: '/machines/MRG-004', routes: { 'GET /machines/MRG-004': detail, 'PATCH /machines/MRG-004/enabled': machine } });
  await screen.findByText(/12 punch\(es\) made since then are waiting/); screen.getByText(/Device user 9001/); screen.getByText('Duplicate'); screen.getByText(/HTTP 504 Gateway timeout/); screen.getByText('Mark reconnected (demo)');
  fireEvent.click(screen.getByText('Disable')); within(screen.getByRole('dialog')).getByText('This is a gate machine'); fireEvent.click(within(screen.getByRole('dialog')).getByText('Disable')); await screen.findByText('Warehouse disabled');
  expect(a.calls.find((c) => c.method === 'PATCH').body).toEqual({ enabled: false }); a.unmount();
  renderPage(page, { path: '/machines/MRG-009', routes: { 'GET /machines/MRG-009': fail(404, { code: 'NOT_FOUND', message: 'x' }) } }); await screen.findByText('Machine not found');
});
