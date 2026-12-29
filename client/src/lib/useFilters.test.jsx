import { expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { useFilters } from './useFilters.js';

it('keeps every change when filters change faster than the page is drawn', async () => {
  window.history.replaceState(null, '', '/late?status=Absent&page=2'); let set; let clear;
  function Page() { const [f, s, c] = useFilters({ status: '', q: '' }); set = s; clear = c; return <p>{`${f.status}|${f.q}`}</p>; }
  render(<BrowserRouter><Page /></BrowserRouter>); screen.getByText('Absent|');
  const first = set; // both calls come from the same drawing
  act(() => { first({ status: '' }); first({ q: 'mrg' }); });
  await screen.findByText('|mrg'); expect(window.location.search).toBe('?page=2&q=mrg');
  act(() => clear()); await screen.findByText('|'); expect(window.location.search).toBe('?page=2');
  window.history.replaceState(null, '', '/');
});
