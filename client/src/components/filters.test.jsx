import { useState } from 'react';
import { expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { SearchInput } from './filters.jsx';

it('keeps every letter when the filter follows late, and still takes changes from outside', async () => {
  let setLater; const late = [];
  function Page() { const [q, setQ] = useState(''); setLater = setQ; return <SearchInput value={q} onChange={(v) => late.push(v)} placeholder="Find" />; }
  render(<Page />); const box = screen.getByLabelText('Find');
  for (const v of ['a', 'ab', 'abc']) fireEvent.change(box, { target: { value: v } });
  expect(box.value).toBe('abc');
  for (const v of late) { act(() => setLater(v)); expect(box.value).toBe('abc'); }
  act(() => setLater('')); expect(box.value).toBe('');
});
