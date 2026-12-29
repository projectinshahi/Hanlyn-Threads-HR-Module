import { expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { fail, renderPage } from '../../test/render.jsx';
import { GlobalSearch } from './GlobalSearch.jsx';

const item = (id, title, o) => ({ kind: 'employee', id, title, subtitle: id, link: `/employees/${id}`, ...o });
const groups = [{ label: 'Employees', items: [item('E1', 'Arjun Menon'), item('E2', 'Arjun Das')] }, { label: 'Attendance records', items: [item('E1', 'Arjun Menon — today', { kind: 'day', link: null, date: '2026-12-29' })] }];
const Where = () => <output>{useLocation().pathname}</output>; const at = () => document.querySelector('output').textContent;
const show = async (answer) => { const ui = renderPage(<><GlobalSearch /><Where /><button>outside</button></>, { path: '/dashboard', routes: { 'GET /search': answer } }); return { ...ui, box: await screen.findByLabelText('Global search') }; };
const type = (box, value) => fireEvent.change(box, { target: { value } });

it('moves with arrows, opens with Enter and closes with Escape', async () => {
  const { box } = await show({ groups }); fireEvent.keyDown(document.body, { key: '/' }); expect(document.activeElement).toBe(box); type(box, 'arjun'); await screen.findByText('Arjun Das');
  const on = () => screen.getByRole('option', { selected: true }).textContent; expect(on()).toContain('Arjun Menon'); fireEvent.keyDown(box, { key: 'ArrowDown' }); expect(on()).toContain('Arjun Das'); fireEvent.keyDown(box, { key: 'ArrowUp' }); fireEvent.keyDown(box, { key: 'ArrowUp' }); expect(on()).toContain('— today');
  fireEvent.keyDown(box, { key: 'Escape' }); expect(screen.queryByRole('listbox')).toBeNull(); fireEvent.keyDown(box, { key: 'ArrowDown' }); fireEvent.keyDown(box, { key: 'ArrowDown' }); fireEvent.keyDown(box, { key: 'Enter' }); await waitFor(() => expect(at()).toBe('/employees/E2')); expect(box.value).toBe('');
});
it('opens an attendance record as a pop-up and closes on an outside click', async () => {
  const { box } = await show({ groups }); type(box, 'arjun'); await screen.findByText('Arjun Das'); fireEvent.mouseDown(screen.getByText('outside')); expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.focus(box); fireEvent.click(screen.getByText('Arjun Menon — today')); await screen.findByRole('dialog'); expect(at()).toBe('/dashboard');
});
it('leaves "/" alone inside other fields', async () => { const { box } = await show({ groups }); const other = document.createElement('input'); document.body.append(other); other.focus(); fireEvent.keyDown(other, { key: '/' }); expect(document.activeElement).not.toBe(box); other.remove(); });
it('never lets a slow older answer replace a newer one', async () => {
  const { box } = await show({ groups: [] }); const wait = {}; const real = fetch;
  vi.stubGlobal('fetch', vi.fn((url, o) => { const q = new URL(url, 'http://x').searchParams.get('q'); return q ? new Promise((r) => { wait[q] = (title) => r({ ok: true, status: 200, json: async () => ({ groups: [{ label: 'Employees', items: [item(q, title)] }] }) }); }) : real(url, o); }));
  type(box, 'ar'); await waitFor(() => expect(wait.ar).toBeTruthy()); type(box, 'arj'); fireEvent.keyDown(box, { key: 'Enter' }); await waitFor(() => expect(wait.arj).toBeTruthy());
  wait.ar('Old answer'); await new Promise((r) => { setTimeout(r, 50); }); expect(screen.queryByText('Old answer')).toBeNull(); expect(at()).toBe('/dashboard'); // Enter waits for its own answer
  wait.arj('New answer'); await waitFor(() => expect(at()).toBe('/employees/arj'));
});
it('says when nothing is found or the search fails', async () => {
  let answer = { groups: [] }; const { box } = await show(() => answer); type(box, 'zzz <b>'); await screen.findByText('No results for “zzz <b>”');
  answer = fail(400, { code: 'VALIDATION', message: 'Too long' }); type(box, 'other'); await screen.findByText('Search is not available');
});
