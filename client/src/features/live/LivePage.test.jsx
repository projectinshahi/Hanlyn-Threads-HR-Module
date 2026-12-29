import { expect, it, vi } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { bootstrapFor, fail, renderPage } from '../../test/render.jsx';
import * as exporter from '../../lib/exporter.js';
import { EmployeeModal } from './EmployeeModal.jsx';
import LivePage from './LivePage.jsx';
import { recordExport } from './parts.jsx';

const person = (id, name, department) => ({ id, name, department, designation: 'Tailor', category: 'Worker' });
const arjun = person('MRG-EMP-001', 'Arjun Menon', 'PRD'); const rahul = person('MRG-EMP-002', 'Rahul Kumar', 'HR'); const priya = person('MRG-EMP-003', 'Priya Raj', 'HR');
const row = (employee, o) => ({ employee, state: 'inside', status: 'Present', since: 900, lastOut: null, lastOutMachineId: null, lastEvent: { minute: 905, machineId: 'MRG-001', direction: 'IN' }, delayed: false, punches: 1, issue: null, ...o });
const live = { now: { date: '2026-12-29', minute: 940 }, total: 3, counts: { inside: 1, outside: 1, verify: 1 }, areas: [{ id: 'AR-01', name: 'Main Gate', inside: 1 }, { id: 'AR-02', name: 'Production Block', inside: 0 }], lastReceivedAt: '2026-12-29T10:07:00.000Z', machinesOnline: 5, machinesTotal: 7, notSynced: [],
  rows: [row(arjun, { delayed: true }), row(rahul, { state: 'outside', status: 'Absent', since: null, lastEvent: null, punches: 0 }), row(priya, { state: 'verify', status: 'Incomplete', since: null, issue: { type: 'Missing IN', message: 'OUT at 10:00 AM without a matching IN' } })] };
const detail = { employee: arjun, record: { state: 'inside', status: 'Present', open: { since: 900, machineId: 'MRG-001' }, lastEvent: { minute: 905, machineId: 'MRG-001', direction: 'IN' }, firstIn: 540, delayed: true, flags: [], pairs: [] }, review: null, timeline: [], rules: {}, now: { date: '2026-12-29', minute: 940 } };
const routes = { 'GET /live': live, 'GET /attendance/day': detail };

it('lists each state and keeps time inside moving', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    renderPage(<LivePage />, { path: '/live', routes }); const table = within(await screen.findByRole('table')); table.getByText('Arjun Menon'); table.getByText('0h 40m'); table.getByTitle('Gate data delayed');
    await act(() => vi.advanceTimersByTimeAsync(45_000)); table.getByText('0h 41m');
    fireEvent.click(screen.getByRole('tab', { name: /Currently Outside/ })); screen.getByText('Not arrived today'); fireEvent.click(screen.getByRole('tab', { name: /Needs Verification/ })); screen.getByText('Missing IN');
  } finally { vi.useRealTimers(); }
});
it('takes its filters from the address and picks areas', async () => {
  renderPage(<LivePage />, { path: '/live?tab=outside&department=PRD', routes }); await screen.findByText('Nobody in this list');
  expect(screen.getByRole('tab', { name: /Currently Inside/ }).textContent).toBe('Currently Inside1'); fireEvent.click(screen.getByText('Main Gate', { selector: '.hrow span' })); screen.getByText('Arjun Menon');
  fireEvent.keyDown(screen.getByText('Production Block', { selector: '.hrow span' }).parentElement, { key: 'Enter' }); expect(screen.queryByText('Arjun Menon')).toBeNull(); fireEvent.click(screen.getByText('Show all areas')); screen.getByText('Arjun Menon');
  fireEvent.change(screen.getByPlaceholderText('Search name or ID'), { target: { value: 'zzz' } }); screen.getByText('No employees match your search');
});
it('exports only with permission and records it', async () => {
  const save = vi.spyOn(exporter, 'exportRows').mockResolvedValue(true);
  const a = renderPage(<LivePage />, { path: '/live', routes: { ...routes, 'POST /audit/exports': { ok: true } } }); fireEvent.click(await screen.findByRole('button', { name: 'CSV' }));
  await vi.waitFor(() => expect(a.calls.at(-1)).toMatchObject({ path: '/audit/exports', body: { module: 'Reports', title: 'Live Presence – Inside', format: 'csv' } }));
  const { columns, rows } = save.mock.calls[0][1]; expect(rows.map((r) => columns.map((c) => c.value(r)))).toEqual([['MRG-EMP-001', 'Arjun Menon', 'Production', 'Tailor', 'Inside', '03:00 PM', '', 'Main Entrance', 'Main Gate', '0h 40m']]); expect(screen.queryByRole('button', { name: 'PDF' })).toBeNull();
  a.unmount(); renderPage(<LivePage />, { role: 'Read-only User', path: '/live', routes }); await screen.findByRole('table'); expect(screen.queryByRole('button', { name: 'CSV' })).toBeNull(); save.mockRestore();
});
it('tolerates a missing audit endpoint but shows real errors', async () => {
  let answer = fail(404, { code: 'NOT_FOUND', message: 'No such endpoint' }); renderPage(<p>page</p>, { routes: { 'POST /audit/exports': () => answer } }); await screen.findByText('page');
  await act(() => recordExport('X', 'csv')); expect(screen.queryByText(/audit log/)).toBeNull(); answer = fail(500, { code: 'INTERNAL', message: 'Broken' }); await act(() => recordExport('X', 'csv')); screen.getByText(/not written to the audit log: Broken/);
});
it('shows one person from the day endpoint', async () => {
  const boot = bootstrapFor('Read-only User'); boot.permissions = { ...boot.permissions, attendance: 'none' };
  const a = renderPage(<EmployeeModal employeeId="MRG-EMP-001" />, { routes }); const box = within(await screen.findByRole('dialog')); await box.findByText('Arjun Menon'); expect(a.calls.at(-1)).toMatchObject({ path: '/attendance/day', params: { employeeId: 'MRG-EMP-001', date: '2026-12-29' } });
  expect(box.getByText(/since 03:00 PM/).textContent).toBe('Inside since 03:00 PM (0h 40m)'); box.getByText('Main Entrance · Main Gate at 03:05 PM'); box.getByText(/not fully synced/); box.getByRole('button', { name: 'Open full profile' });
  a.unmount(); renderPage(<EmployeeModal employeeId="MRG-EMP-001" />, { bootstrap: boot, routes }); await screen.findByText('Arjun Menon'); expect(screen.queryByText('Open full profile')).toBeNull();
});
