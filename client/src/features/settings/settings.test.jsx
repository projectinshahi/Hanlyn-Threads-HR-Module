import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { DEFAULT_RULES } from '@mrg/shared';
import { bootstrapFor, fail, renderPage } from '../../test/render.jsx';
import SettingsPage from './SettingsPage.jsx';

const rules = { ...DEFAULT_RULES, weeklyOff: [0], holidays: [{ date: '2026-12-25', name: 'Christmas' }, { date: '2026-01-26', name: 'Republic Day' }] };
const demo = { on: true, employees: 252, days: 59, punches: 44306, auditEntries: 12 }; const settings = { rules, lateToday: 24, demo };
const show = (tab, routes, extra) => renderPage(<SettingsPage />, { path: `/settings?tab=${tab}`, routes: { 'GET /settings': settings, ...routes }, ...extra });

describe('settings', () => {
  it('sends numbers, marks wrong fields and reports the effect', async () => {
    let ok = false; const { calls } = show('rules', { 'PUT /settings/rules': () => (ok ? { rules, lateBefore: 24, lateAfter: 20 } : fail(400, { code: 'VALIDATION', message: 'x', fields: { grace: 'Enter 0–120 minutes' } })) });
    const grace = await screen.findByLabelText('Grace Period (minutes)'); fireEvent.change(grace, { target: { value: '' } }); fireEvent.click(screen.getByText('Save rules')); await screen.findByText('Enter 0–120 minutes');
    ok = true; fireEvent.change(grace, { target: { value: '15' } }); fireEvent.click(screen.getByText('Save rules')); await screen.findByText('Rules saved · late arrivals today 24 → 20');
    const sent = calls.filter((c) => c.method === 'PUT').map((c) => c.body); expect(sent[0].grace).toBeNull(); expect(sent[1]).toMatchObject({ grace: 15, fullDay: 8, start: '09:00', breakMode: 'fixed' }); screen.getByText('7h 00m');
  });
  it.each([[{ breakMode: 'outside' }, '8h 00m'], [{ breakAfter: 8 }, '8h 00m'], [{ breakMode: 'outside', breakMin: 90 }, '7h 30m']])('worked example with %j', async (change, net) => {
    show('rules', { 'GET /settings': { ...settings, rules: { ...rules, ...change } } }); expect((await screen.findByText('Net working hours')).parentElement.textContent).toContain(net);
  });
  it('edits weekly off and holidays', async () => {
    const { calls } = show('hol', { 'PUT /settings/weekly-off': { rules }, 'POST /settings/holidays': fail(409, { code: 'DUPLICATE', message: 'A holiday already exists on that date' }), 'DELETE /settings/holidays/2026-12-25': { rules } });
    fireEvent.click(await screen.findByLabelText('Sat')); fireEvent.click(screen.getByText('Save weekly off')); await screen.findByText('Weekly off saved'); expect(calls.find((c) => c.method === 'PUT').body).toEqual({ days: [0, 6] });
    fireEvent.click(screen.getByText('Add')); await screen.findByText('A holiday already exists on that date');
    fireEvent.click(screen.getAllByLabelText('Remove')[1]); screen.getByText('Christmas on 25 Dec 2026 will become a working day.'); fireEvent.click(screen.getByRole('button', { name: 'Remove', hidden: false, description: '' })); await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
  });
  it('raises a too small stale limit to 5', async () => {
    const { calls } = show('alerts', { 'PUT /settings/alerts': { rules } }); fireEvent.change(await screen.findByLabelText(/Flag a machine/), { target: { value: '2' } }); fireEvent.click(screen.getByText('Save')); await screen.findByText('Alert settings saved'); expect(calls.find((c) => c.method === 'PUT').body).toEqual({ staleMin: 5 });
  });
  it('returns to login after a demo reset', async () => {
    show('demo', { 'POST /settings/demo/reset': { ok: true }, 'POST /auth/logout': fail(401, { code: 'UNAUTHENTICATED', message: 'Please sign in.' }) }); await screen.findByText('44,306');
    fireEvent.click(screen.getByText('Reset all demo data')); fireEvent.click(screen.getByText('Reset everything')); await screen.findByText('Login page');
  });
  it('has no demo tab outside demo mode and nothing to press with view access', async () => {
    const b = bootstrapFor('HR Manager'); b.permissions = { ...b.permissions, settings: 'view' };
    show('rules', { 'GET /settings': { ...settings, demo: { ...demo, on: false } } }, { bootstrap: b }); expect((await screen.findByLabelText('Grace Period (minutes)')).disabled).toBe(true); expect(screen.queryByText('Demo Data')).toBeNull(); expect(screen.queryByText('Save rules')).toBeNull();
  });
});
