import { expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fail, renderPage } from '../../test/render.jsx';
import IntegrationPage from './IntegrationPage.jsx';

const log = { id: 'SYN-1', startedAt: '2026-12-29T10:00:00Z', completedAt: '2026-12-29T10:01:00Z', received: 9, processed: 8, failed: 2, duplicates: 1, status: 'Partial', note: 'MRG-004: offline', machines: [] };
const data = (settings = {}) => ({ settings: { baseUrl: 'https://a.example/v2', authType: 'Bearer Token', tokenSet: true, tokenTail: '3f9a', frequency: 5, enabled: true, ...settings }, connection: { label: 'Connected', tone: 'green' }, lastSuccessAt: '2026-12-29T10:00:00Z', nextSyncAt: '2026-12-29T10:05:00Z',
  totals: { received: 21640, processed: 1, failed: 2, duplicates: 3 }, machines: [{ id: 'MRG-001', name: 'Gate', apiDeviceId: 'DEV-1', status: 'Online' }], syncs: [log] });

it('saves settings with numbers and booleans, shows field errors and clears the token', async () => {
  let answer = fail(400, { code: 'VALIDATION', message: 'x', fields: { token: 'Token looks too short (min 16 characters)' } });
  const { calls } = renderPage(<IntegrationPage />, { routes: { 'GET /integration': data(), 'PUT /integration': () => answer } });
  await screen.findByText('21,640'); fireEvent.change(screen.getByLabelText('API Key / Token'), { target: { value: 'short' } }); fireEvent.change(screen.getByLabelText('Sync Frequency'), { target: { value: '10' } }); fireEvent.change(screen.getByLabelText('API Status'), { target: { value: 'false' } });
  fireEvent.click(screen.getByText('Save configuration')); await screen.findByText('Token looks too short (min 16 characters)');
  expect(calls.find((c) => c.method === 'PUT').body).toEqual({ baseUrl: 'https://a.example/v2', authType: 'Bearer Token', frequency: 10, enabled: false, token: 'short' });
  answer = data(); fireEvent.click(screen.getByText('Save configuration')); await screen.findByText('Configuration saved — token stored masked'); await waitFor(() => expect(screen.getByLabelText('API Key / Token').value).toBe(''));
});
it('shows the steps, then the result; logs are masked', async () => {
  renderPage(<IntegrationPage />, { routes: { 'GET /integration': data(), 'POST /integration/sync': log } });
  await screen.findByText('21,640'); fireEvent.click(screen.getByText('Sync Now')); within(screen.getByRole('dialog')).getByText('Fetching punch events from devices');
  await screen.findByText('Partial sync · 9 received, 2 failed', {}, { timeout: 4000 }); expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByText('View Logs')); expect(screen.getByRole('dialog').textContent).toContain('token=****3f9a (masked)');
});
it('only shows, for a role without change rights', async () => {
  const { bootstrapFor } = await import('../../test/render.jsx'); const b = bootstrapFor('Management'); b.permissions = { ...b.permissions, integration: 'view' };
  renderPage(<IntegrationPage />, { bootstrap: b, routes: { 'GET /integration': data() } });
  await screen.findByText('21,640'); expect(screen.queryByText('Sync Now')).toBeNull(); expect(screen.queryByText('Save configuration')).toBeNull(); expect(screen.getByLabelText(/API Base URL/).disabled).toBe(true);
});
