/**
 * Renders a page with a fake server.
 *   renderPage(<LatePage />, { path: '/attendance/late?q=an', routes: { 'GET /attendance/late': { rows: [] } } })
 * routes values may be functions: ({ params, body }) => data. Return fail(400, {...}) for an error. Calls are recorded in the result's `calls`.
 */
import { vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { defaultPermissions } from '@mrg/shared';
import { AppProvider } from '../app/AppContext.jsx';
import { ModalProvider } from '../components/Modal.jsx';
import { Toasts } from '../components/Toast.jsx';

export const bootstrapFor = (role = 'Super Admin', extra = {}) => ({
  user: { id: 'U-001', name: 'Test Person', email: 'test@mrgarments.com', role, department: null, areas: [], status: 'Active', mustChangePassword: false, lastLoginAt: null },
  role, preview: null, permissions: defaultPermissions()[role], departmentScope: role === 'Department Manager' ? 'PRD' : null,
  clock: { date: '2026-12-29', minute: 940, demo: true },
  departments: [{ code: 'PRD', name: 'Production', active: true }, { code: 'HR', name: 'Human Resources', active: true }],
  areas: [{ id: 'AR-01', name: 'Main Gate' }, { id: 'AR-02', name: 'Production Block' }],
  machines: [{ id: 'MRG-001', name: 'Main Entrance', areaId: 'AR-01', role: 'Premises Gate', status: 'Online' }],
  rules: { start: '09:00', end: '18:00', grace: 10, weeklyOff: [0], holidays: [], lateFrom: 'start', earlyGrace: 0 },
  unreadNotifications: 2, ...extra,
});
export const fail = (status, error) => ({ __status: status, error });

export function renderPage(element, { role, bootstrap, path = '/', routes = {} } = {}) {
  const calls = []; const all = { 'GET /bootstrap': bootstrap || bootstrapFor(role), ...routes };
  vi.stubGlobal('fetch', vi.fn(async (url, { method = 'GET', body } = {}) => {
    const u = new URL(url, 'http://x'); const p = u.pathname.replace(/^\/api/, ''); const params = Object.fromEntries(u.searchParams); const data = body ? JSON.parse(body) : undefined;
    calls.push({ method, path: p, params, body: data });
    const route = all[`${method} ${p}`]; const out = typeof route === 'function' ? route({ params, body: data }) : route;
    const status = out === undefined ? 404 : out?.__status || 200;
    return { ok: status < 400, status, json: async () => (out === undefined ? { error: { code: 'NOT_FOUND', message: `No fake for ${method} ${p}` } } : out?.__status ? { error: out.error } : out) };
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><AppProvider login={() => <p>Login page</p>} changePassword={() => <p>Change password page</p>}><ModalProvider>{element}</ModalProvider></AppProvider><Toasts /></MemoryRouter></QueryClientProvider>);
  return { ...ui, calls };
}
