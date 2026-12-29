import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { defaultPayrollSettings } from '@mrg/shared';
import { bootstrapFor, fail, renderPage } from '../../test/render.jsx';
import AdjustmentsPage from './AdjustmentsPage.jsx';
import { DownloadButton } from './PayslipModal.jsx';
import { unpaidDays } from './payslipText.js';
import PayrollReportsPage from './PayrollReportsPage.jsx';
import PayrollSettingsPage from './PayrollSettingsPage.jsx';
import PayslipsPage from './PayslipsPage.jsx';
import RunPage from './RunPage.jsx';
import { SalaryTab } from './SalaryTab.jsx';

const employee = { id: 'MRG-EMP-001', name: 'Arjun Menon', department: 'PRD', designation: 'Tailor', category: 'Worker', joinDate: '2020-01-01' };
const record = { employee, month: '2026-11', type: 'Monthly Fixed Salary', templateName: 'Office Staff', gross: 25000, basisDays: 25, dailyRate: 1000, hourlyRate: 125, paidDays: 24, overtimeHours: 0, overtimeAmount: 0, earnings: [{ code: 'BASIC', name: 'Basic Salary', amount: 25000 }], deductions: [{ code: 'ATT', name: 'Attendance Deduction (1 absent)', amount: 1000 }], totalEarnings: 25000, totalDeductions: 1000, rounding: 0, net: 24000, status: 'Calculated', frozen: false, snapshotAt: null, bankMasked: 'HDFC Bank ••••1234', paymentMethod: 'Bank Transfer', payslip: null, payment: null,
  attendance: { workDays: 25, present: 24, half: 0, halfOff: 0, paidLeave: 0, unpaidLeave: 0, absent: 1, incomplete: 0, incompletePending: 0, late: 0, early: 0, workHours: 190, overtimePending: 0 }, flags: [] };
const frozen = { ...record, status: 'Approved', frozen: true, snapshotAt: '2026-12-01T06:00:00Z' };
const totals = { employees: 1, gross: 25000, earnings: 25000, deductions: 1000, overtime: 0, overtimeHours: 0, net: 24000, needsReview: 0, approved: 0, processed: 0, paid: 0 };
const run = (status, rows = [record], extra = {}) => ({ run: { month: '2026-11', status, log: [], approvedBy: 'Jobin', approvedAt: '2026-12-01T06:00:00Z' }, status, totals, rows, missing: [], leftOut: [], exceptions: [], pendingAdjustments: 0, duplicates: 0, unusual: 0, eligible: 1, absentPolicy: 'lop', ...extra });
const months = (status) => ({ current: '2026-12', previous: '2026-11', rows: [{ month: '2026-11', status, inProgress: false, locked: ['Approved', 'Processed', 'Paid'].includes(status) }, { month: '2026-12', status: 'Not Generated', inProgress: true, locked: false }] });
const at = (status, data = run(status), more = {}) => ({ 'GET /payroll/months': months(status), 'GET /payroll/runs/2026-11': data, ...more });
const button = (name) => screen.queryByRole('button', { name });

describe('payroll run', () => {
  it.each([
    ['HR Manager', 'Calculated', ['Recalculate', 'Submit for Review'], ['Approve Payroll', 'Mark as Paid']], ['HR Manager', 'Draft', ['Recalculate'], ['Submit for Review']], ['HR Manager', 'Under Review', ['Reopen as Draft'], ['Approve Payroll']], ['Management', 'Under Review', ['Approve Payroll'], ['Reopen as Draft']],
    ['Super Admin', 'Approved', ['Reverse Approval', 'Process & Generate Payslips'], ['Approve Payroll']], ['HR Manager', 'Approved', ['Process & Generate Payslips'], ['Reverse Approval']], ['Management', 'Approved', [], ['Reverse Approval', 'Process & Generate Payslips']], ['Payroll Admin', 'Processed', ['Mark as Paid'], ['Reverse Approval']], ['Super Admin', 'Paid', [], ['Mark as Paid', 'Reverse Approval']],
  ])('%s in %s sees the right buttons', async (role, status, shown, hidden) => {
    renderPage(<RunPage />, { role, routes: at(status) }); await screen.findByText('MRG-EMP-001');
    shown.forEach((n) => expect(screen.queryAllByRole('button', { name: n }).length, n).toBeGreaterThan(0)); hidden.forEach((n) => expect(button(n), n).toBeNull());
  });
  it('hides the reversal while previewing', async () => { renderPage(<RunPage />, { bootstrap: bootstrapFor('Super Admin', { preview: 'Super Admin' }), routes: at('Approved') }); await screen.findByText('MRG-EMP-001'); expect(button('Reverse Approval')).toBeNull(); });
  it('does not send an approval while exceptions are open', async () => {
    const blocked = { ...record, status: 'Needs Review', flags: [{ level: 'block', message: '1 incomplete punch day pending HR review' }] };
    const { calls } = renderPage(<RunPage />, { role: 'Management', routes: at('Under Review', run('Under Review', [blocked])) }); await userEvent.click(await screen.findByRole('button', { name: 'Approve Payroll' }));
    expect(within(screen.getByRole('dialog')).getByText(/1 incomplete punch day/)).toBeTruthy(); expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });
  it('approves after confirming, and shows why the server refused', async () => {
    const { calls } = renderPage(<RunPage />, { role: 'Management', routes: at('Under Review', run('Under Review'), { 'POST /payroll/runs/2026-11/approve': fail(409, { code: 'WRONG_STATUS', message: 'Someone else was faster' }) }) });
    await userEvent.click(await screen.findByRole('button', { name: 'Approve Payroll' })); await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve payroll' })); expect(await screen.findByText('Someone else was faster')).toBeTruthy(); expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });
  it('names inactive people who are left out', async () => { renderPage(<RunPage />, { role: 'HR Manager', routes: at('Calculated', run('Calculated', [record], { leftOut: [{ ...employee, id: 'MRG-EMP-249', name: 'Pradeep Chandran' }] })) }); expect(await screen.findByText(/Pradeep Chandran \(MRG-EMP-249\)/)).toBeTruthy(); });
  it('generates once, also when React mounts twice', async () => {
    const { calls } = renderPage(<RunPage />, { role: 'HR Manager', routes: at('Not Generated', { ...run('Not Generated'), run: null }, { 'POST /payroll/runs/2026-11/generate': run('Calculated') }) });
    await userEvent.click((await screen.findAllByRole('button', { name: 'Generate Payroll' }))[0]); expect(await screen.findByText('1 payroll records calculated.', {}, { timeout: 4000 })).toBeTruthy(); expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });
  it('raises a correction without sending an amount', async () => {
    const { calls } = renderPage(<RunPage />, { role: 'HR Manager', routes: at('Approved', run('Approved', [frozen]), { 'GET /payroll/records/2026-11/MRG-EMP-001': { record: frozen, changed: { net: 25000, difference: 1000, corrected: 0 }, days: null, policy: { basis: 'working' }, pendingDays: [] }, 'POST /payroll/records/2026-11/MRG-EMP-001/correction': { amount: 1000, month: '2026-12' } }) });
    await userEvent.click(await screen.findByRole('button', { name: 'View details' })); await userEvent.click(await screen.findByRole('button', { name: 'Raise correction adjustment' })); expect(await screen.findByText('Correction of ₹1,000.00 raised for December 2026 — pending approval')).toBeTruthy(); expect(calls.find((c) => c.method === 'POST').body).toEqual({});
  });
});

describe('adjustments', () => {
  const row = (extra) => ({ id: 'ADJ-001', employee, month: '2026-12', type: 'Bonus', kind: 'earn', amount: 500, description: 'Good work', remarks: '', status: 'Pending Approval', createdBy: 'HR', createdAt: '2026-12-24T06:00:00Z', locked: false, canApprove: true, history: [], ...extra });
  const page = (rows, role = 'HR Manager') => renderPage(<AdjustmentsPage />, { role, routes: at('Calculated', run('Calculated'), { 'GET /payroll/adjustments': { rows }, 'GET /payroll/runs/2026-12': run('Not Generated') }) });
  it('hides approval of your own entry and says why', async () => { page([row({ canApprove: false })]); expect(await screen.findByText(/someone else must approve it/)).toBeTruthy(); expect(button('Approve')).toBeNull(); expect(button('Reject')).toBeTruthy(); });
  it('offers only the history of locked entries, and to people who may only view', async () => { page([row({ locked: true })]); expect(await screen.findByRole('button', { name: 'History' })).toBeTruthy(); expect(button('Approve')).toBeNull(); expect(button('Edit')).toBeNull(); });
  it('asks to confirm deductions that attendance may have made already', async () => {
    const { calls } = page([]); await userEvent.click(await screen.findByRole('button', { name: 'Add Adjustment' })); const box = within(screen.getByRole('dialog')); await waitFor(() => expect(box.getByRole('option', { name: /Arjun Menon/ })).toBeTruthy());
    await userEvent.selectOptions(box.getByLabelText(/^Employee/), 'MRG-EMP-001'); await userEvent.selectOptions(box.getByLabelText('Adjustment type'), 'Unpaid Leave'); expect(box.getByText(/0 unpaid leave and 1 absent day/)).toBeTruthy(); await userEvent.click(box.getByRole('button', { name: 'Submit for approval' })); expect(await screen.findByText('Confirm this is not already deducted by attendance')).toBeTruthy(); expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });
});

describe('payslips', () => {
  it('does not offer payslips before approval, even for someone approved early', async () => { renderPage(<PayslipsPage />, { role: 'HR Manager', routes: at('Under Review', run('Under Review'), { 'GET /payroll/payslips': { month: '2026-11', status: 'Under Review', rows: [frozen] } }) }); expect(await screen.findByText('No official payslips for November 2026 yet')).toBeTruthy(); expect(button(/Generate/)).toBeNull(); });
  it('creates a PDF and then records the download', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn(); vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const slip = { record: { ...frozen, payslip: { number: 'PS-202611-001', at: '2026-12-01T06:00:00Z' } }, statutoryConfigured: false, period: { from: '2026-11-01', to: '2026-11-30' } };
    const { calls } = renderPage(<DownloadButton month="2026-11" employeeId="MRG-EMP-001" />, { routes: { 'GET /payroll/payslips/2026-11/MRG-EMP-001': slip, 'POST /payroll/payslips/2026-11/MRG-EMP-001/downloaded': { ok: true } } });
    await userEvent.click(await screen.findByRole('button', { name: 'Download PDF' })); await waitFor(() => expect(calls.some((c) => c.path.endsWith('/downloaded'))).toBe(true), { timeout: 8000 }); expect(URL.createObjectURL.mock.calls[0][0].size).toBeGreaterThan(3000);
  }, 12000);
  it('does not count a half day on a day off as unpaid (Q1)', () => expect(unpaidDays({ attendance: { unpaidLeave: 1, absent: 2, half: 3, halfOff: 1 } })).toBe(4));
});

describe('settings, reports and the salary tab', () => {
  it('shows statutory deductions as not applied and passes on the refusal', async () => {
    const message = 'Confirm PF rules are verified before enabling';
    renderPage(<PayrollSettingsPage />, { path: '/?tab=statutory', routes: { 'GET /payroll/settings': defaultPayrollSettings(), 'PUT /payroll/settings/statutory': fail(400, { code: 'INVALID', message, fields: { 'pf.on': message } }) } });
    expect(await screen.findAllByText('Not applied')).toHaveLength(3); expect(screen.getByText('Verify before real payroll use.')).toBeTruthy(); await userEvent.click(screen.getByLabelText('Enable Provident Fund')); await userEvent.click(button('Save statutory settings')); expect((await screen.findAllByText(message)).length).toBe(2);
  });
  it('is read-only for people who may only view', async () => { renderPage(<PayrollSettingsPage />, { role: 'HR Manager', routes: { 'GET /payroll/settings': defaultPayrollSettings() } }); expect((await screen.findByLabelText('Payroll start date (day of month)')).disabled).toBe(true); expect(button('Save')).toBeNull(); });
  it('offers exports only with permission', async () => {
    const report = { title: 'x', columns: [{ key: 'net', label: 'Net Pay', type: 'money', align: 'right' }], rows: [{ key: 'a', net: 1500 }], chart: null, months: [], employees: [] }; renderPage(<PayrollReportsPage />, { role: 'HR Manager', path: '/?report=emp', routes: { 'GET /payroll/months': months('Calculated'), 'GET /payroll/reports/emp': report } });
    expect(await screen.findByText('Export not permitted for your role')).toBeTruthy(); expect(await screen.findAllByText('₹1,500.00')).toHaveLength(2); expect(button('CSV')).toBeNull();
  });
  it('keeps salaries away from people without access, without asking the server', async () => { const { calls } = renderPage(<SalaryTab employeeId="MRG-EMP-001" />, { role: 'Management' }); expect(await screen.findByText('Salary information is confidential')).toBeTruthy(); expect(calls.some((c) => c.path.startsWith('/payroll'))).toBe(false); });
  it('shows the salary with masked bank details', async () => {
    const current = { id: 's1', effectiveFrom: '2026-04', type: 'Monthly Fixed Salary', templateName: 'Office Staff', gross: 25000, otEligible: true, otMultiplier: 1.5, paymentMethod: 'Bank Transfer', bankMasked: 'HDFC Bank ••••1234', ifscMasked: 'HDFC••••', status: 'Active' };
    renderPage(<SalaryTab employeeId="MRG-EMP-001" />, { role: 'Payroll Admin', routes: { 'GET /payroll/salaries/MRG-EMP-001': { employee, current, upcoming: null, history: [current], breakdown: record.earnings, dailyRate: 961.54, hourlyRate: 120.19, overtimeRate: 180.29, latest: record, payroll: [] } } });
    expect(await screen.findByText('HDFC Bank ••••1234 · HDFC••••')).toBeTruthy(); expect(screen.getByText('₹25,000 / month')).toBeTruthy(); expect(button('Edit Salary')).toBeNull(); expect(button('Salary History')).toBeTruthy();
  });
});
