import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MODULE_KEYS, ROLES, allows, defaultPermissions } from '@mrg/shared';
import { Modal, Table, useModal } from '../components/index.js';
import { pdfText, safeText, toCsv } from '../lib/exporter.js';
import { useFilters } from '../lib/useFilters.js';
import { useAction, useApi } from '../lib/query.js';
import { api, setPreviewRole } from '../lib/api.js';
import { bootstrapFor, fail, renderPage } from '../test/render.jsx';
import { Shell } from './Shell.jsx';
import { PAGES, canOpen, homePath } from './pages.js';

describe('navigation', () => {
  it('uses known permission modules and existing page files', async () => {
    for (const p of PAGES) if (p.module) expect(MODULE_KEYS).toContain(p.module);
    expect(new Set(PAGES.map((p) => p.path)).size).toBe(31);
  });
  it.each(ROLES)('shows only permitted entries to %s', async (role) => {
    renderPage(<Shell>x</Shell>, { role, path: '/profile' });
    const nav = within(await screen.findByRole('navigation')); const can = (m) => allows(defaultPermissions()[role], m);
    for (const p of PAGES.filter((x) => !x.parent)) expect(!!nav.queryByTitle(p.title), `${role} ${p.title}`).toBe(canOpen(p, can));
    expect(homePath(can)).toBe('/dashboard');
  });
  it('sends signed-out users to login and temporary passwords to the change screen', async () => {
    const a = renderPage(<p>inside</p>, { routes: { 'GET /bootstrap': fail(401, { code: 'UNAUTHENTICATED', message: 'Please sign in.' }) } });
    await screen.findByText('Login page'); a.unmount();
    const b = bootstrapFor(); b.user.mustChangePassword = true;
    renderPage(<p>inside</p>, { bootstrap: b }); await screen.findByText('Change password page'); expect(screen.queryByText('inside')).toBeNull();
  });
  it('returns to login when the session ends while working', async () => {
    let alive = true;
    function Page() { const l = useApi('/things'); return <button onClick={() => l.refetch()}>inside</button>; }
    renderPage(<Page />, { routes: { 'GET /things': () => (alive ? {} : fail(401, { code: 'UNAUTHENTICATED', message: 'Your session expired. Please sign in again.' })) } });
    const b = await screen.findByText('inside'); alive = false; fireEvent.click(b); await screen.findByText('Login page'); expect(screen.queryByText('inside')).toBeNull();
  });
  it('sends the previewed role with each request', async () => {
    renderPage(<p>inside</p>); await screen.findByText('inside'); setPreviewRole('Management'); await api.get('/bootstrap');
    expect(fetch.mock.calls.at(-1)[1].headers['X-Preview-Role']).toBe('Management');
  });
});

describe('table', () => {
  const rows = Array.from({ length: 23 }, (_, i) => ({ id: i + 1, name: `N${i + 1}` })); const columns = [{ key: 'id', label: 'No', num: true }, { key: 'name', label: 'Name' }];
  it('pages, sorts and returns to page 1 when filters change', async () => {
    const ui = renderPage(<Table columns={columns} rows={rows} resetKey="a" />);
    await screen.findByText('N10'); expect(screen.queryByText('N11')).toBeNull();
    fireEvent.click(screen.getByLabelText('Page 3')); screen.getByText('N23'); screen.getByText('Showing 21–23 of 23');
    fireEvent.click(screen.getByText('No')); fireEvent.click(screen.getByText('No')); screen.getByText('N23'); screen.getByText('Showing 1–10 of 23');
    ui.unmount();
  });
  it('opens rows with the keyboard', async () => { const onRow = vi.fn(); renderPage(<Table columns={columns} rows={rows} onRow={onRow} />); fireEvent.keyDown((await screen.findByText('N1')).closest('tr'), { key: 'Enter' }); expect(onRow).toHaveBeenCalledWith(rows[0]); });
});

describe('modal, filters and actions', () => {
  function Demo() {
    const modal = useModal(); const [f, setF, clear] = useFilters({ status: '', q: '' }); const list = useApi('/things', f);
    const save = useAction((b) => api.post('/things', b), { success: 'Saved' });
    return <><button onClick={() => modal.open(<Modal title="Edit"><input aria-label="Name" /></Modal>)}>open</button><button onClick={() => setF({ status: 'Late' })}>late</button><button onClick={clear}>clear</button><button onClick={() => save.mutate({ a: 1 })}>save</button><p>count {list.data?.n}</p><p>{save.error?.fields.name}</p></>;
  }
  it('works end to end', async () => {
    let bad = true;
    const { calls } = renderPage(<Demo />, { path: '/x?status=Absent', routes: { 'GET /things': ({ params }) => ({ n: params.status || 'all' }), 'POST /things': () => (bad ? fail(400, { code: 'VALIDATION', message: 'No', fields: { name: 'Name is required' } }) : { ok: true }) } });
    await screen.findByText('count Absent'); fireEvent.click(screen.getByText('late')); await screen.findByText('count Late'); fireEvent.click(screen.getByText('clear')); await screen.findByText('count all');
    fireEvent.click(screen.getByText('open')); expect(document.activeElement).toBe(screen.getByLabelText('Name')); fireEvent.keyDown(document, { key: 'Escape' }); await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByText('save')); await screen.findByText('Name is required'); bad = false; const before = calls.length; fireEvent.click(screen.getByText('save')); await screen.findByText('Saved');
    await waitFor(() => expect(calls.slice(before).some((c) => c.path === '/things' && c.method === 'GET')).toBe(true));
  });
});

describe('export', () => {
  it('quotes CSV and neutralises formulas but keeps numbers', () => {
    expect(pdfText('₹500 → ₹600 – ≥ ½ · −3 “ok” മ')).toBe('Rs. 500 -> Rs. 600 – >= ½ · -3 “ok” ?'); expect(pdfText(null)).toBe('');
    expect(toCsv([{ label: 'A', value: (r) => r.a }], [{ a: 'x, "y"' }, { a: -5 }, { a: '=1+1' }])).toBe('﻿A\r\n"x, ""y"""\r\n-5\r\n\'=1+1');
    expect(safeText('-')).toBe("'-"); expect(safeText(null)).toBe('');
  });
});
