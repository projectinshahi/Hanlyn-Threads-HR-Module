import { expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { fail, renderPage } from '../../test/render.jsx';
import * as exporter from '../../lib/exporter.js';
import ReportsPage from './ReportsPage.jsx';
import { formatValue } from './format.js';

const columns = [{ key: 'date', label: 'Date', type: 'date', align: 'left' }, { key: 'name', label: 'Name', type: 'text', align: 'left' }, { key: 'lastOut', label: 'Last OUT', type: 'time', align: 'left' }, { key: 'status', label: 'Status', type: 'status', align: 'left' }];
const rows = [{ key: 'a', date: '2026-12-29', name: 'Arjun Menon', lastOut: 'Inside', status: 'Late' }, { key: 'b', date: '2026-12-28', name: 'Rahul Kumar', lastOut: 1080, status: 'Present' }, { key: 'c', date: '2026-12-28', name: 'Priya Raj', lastOut: null, status: 'Absent' }];
const chart = { type: 'bar', stacked: true, horizontal: false, labels: ['2026-12-29'], sets: [{ label: 'Late', tone: 'orange', data: [1] }] };
const report = ({ params }) => ({ title: 'x', from: params.from, to: params.to, note: null, columns, rows, chart });
const routes = { 'GET /reports/daily': report, 'GET /reports/late': report, 'GET /reports/employee': report, 'GET /employees/options': { rows: [{ id: 'MRG-EMP-001', name: 'Arjun Menon', status: 'Active' }, { id: 'MRG-EMP-009', name: 'Old Person', status: 'Inactive' }] }, 'POST /audit/exports': { ok: true } };
const show = (path = '/reports', options = {}) => renderPage(<ReportsPage />, { path, routes, ...options }); const asked = (calls) => calls.filter((c) => c.path.startsWith('/reports'));

it('applies drafts only when asked, and searches inside the result', async () => {
  const { calls } = show(); await screen.findByText('Rahul Kumar'); expect(asked(calls)[0]).toMatchObject({ path: '/reports/daily', params: { from: '2026-12-23', to: '2026-12-29' } });
  screen.getByText('23 Dec 2026 – 29 Dec 2026 · 3 rows · Demo data'); fireEvent.change(screen.getByLabelText('Department'), { target: { value: 'HR' } }); fireEvent.change(screen.getByLabelText('Search'), { target: { value: '06:00 pm' } });
  const button = screen.getByRole('button', { name: 'Apply Filter •' }); expect(asked(calls)).toHaveLength(1); fireEvent.click(button);
  await waitFor(() => expect(asked(calls).at(-1).params).toEqual({ from: '2026-12-23', to: '2026-12-29', department: 'HR' })); await screen.findByText(/Human Resources · 1 rows/); expect(screen.queryByText('Arjun Menon')).toBeNull(); screen.getByText('Filters applied');
  fireEvent.click(screen.getByRole('button', { name: 'Reset' })); await screen.findByText('Arjun Menon'); expect(screen.getByLabelText('Department').value).toBe('');
});
it('opens from a link and keeps the filters when another report is picked', async () => {
  const { calls } = show('/reports?report=late&from=2026-12-01&to=2026-12-05&area=AR-01'); await screen.findByText('Rahul Kumar'); expect(asked(calls)[0]).toMatchObject({ path: '/reports/late', params: { from: '2026-12-01', to: '2026-12-05', areaId: 'AR-01' } });
  fireEvent.click(screen.getByRole('button', { name: 'Employee-wise Attendance Report' })); screen.getByText('Choose an employee'); expect(asked(calls)).toHaveLength(1); expect(screen.queryByText('CSV')).toBeNull(); expect(screen.queryByText(/Old Person/)).toBeNull();
  await screen.findByText('Arjun Menon (MRG-EMP-001)'); fireEvent.change(screen.getByLabelText('Employee'), { target: { value: 'MRG-EMP-001' } }); fireEvent.click(screen.getByRole('button', { name: 'Apply Filter •' }));
  await waitFor(() => expect(asked(calls).at(-1)).toMatchObject({ path: '/reports/employee', params: { employeeId: 'MRG-EMP-001', areaId: 'AR-01' } }));
});
it('orders reversed dates and refuses more than 92 days', async () => {
  const { calls } = show(); await screen.findByText('Rahul Kumar'); const set = (l, value) => fireEvent.change(screen.getByLabelText(l), { target: { value } }); const go = () => fireEvent.click(screen.getByRole('button', { name: /Apply Filter/ }));
  set('From', '2026-01-01'); go(); screen.getByText('Choose at most 92 days'); expect(asked(calls)).toHaveLength(1);
  set('From', '2026-12-20'); set('To', '2026-12-10'); go(); await waitFor(() => expect(asked(calls).at(-1).params).toEqual({ from: '2026-12-10', to: '2026-12-20' }));
});
it('sorts "Inside" after every time', async () => {
  show(); await screen.findByText('Rahul Kumar'); const names = () => [...document.querySelectorAll('tbody tr')].map((r) => r.children[1].textContent);
  fireEvent.click(screen.getByRole('button', { name: 'Last OUT' })); expect(names()).toEqual(['Priya Raj', 'Rahul Kumar', 'Arjun Menon']);
});
it('exports what is shown and writes the audit entry', async () => {
  const save = vi.spyOn(exporter, 'exportRows').mockResolvedValue(true); const { calls, unmount } = show('/reports?q=late'); fireEvent.click(await screen.findByRole('button', { name: 'Excel' }));
  await waitFor(() => expect(calls.at(-1)).toMatchObject({ method: 'POST', path: '/audit/exports', body: { module: 'Reports', title: 'Daily Attendance Report', format: 'xlsx' } }));
  const made = save.mock.calls[0][1]; expect(made).toMatchObject({ file: 'Daily_Attendance_Report', title: 'Daily Attendance Report', subtitle: '23 Dec 2026 – 29 Dec 2026' }); expect(made.rows.map((r) => made.columns.map((c) => c.value(r)))).toEqual([['29 Dec 2026', 'Arjun Menon', 'Inside', 'Late']]);
  unmount(); show('/reports', { role: 'Read-only User' }); await screen.findByText('Rahul Kumar'); screen.getByText('Export not permitted for your role'); expect(screen.queryByText('CSV')).toBeNull(); save.mockRestore();
});
it('shows server errors', async () => { show('/reports?from=2020-01-01', { routes: { ...routes, 'GET /reports/daily': fail(400, { code: 'VALIDATION', message: 'Choose at most 92 days' }) } }); await screen.findByText('Choose at most 92 days'); });
it('formats every column type', () => {
  expect([['date', '2026-12-29'], ['time', 940], ['time', 'Inside'], ['duration', 485], ['percent', 84.67], ['money', 5], ['number', 1200], ['text', 'a'], ['time', null]].map(([type, v]) => formatValue({ type }, v))).toEqual(['29 Dec 2026', '03:40 PM', 'Inside', '8h 05m', '84.7%', '₹5.00', 1200, 'a', '—']);
  expect(formatValue({ type: 'number', digits: 1 }, 5)).toBe('5.0');
});
