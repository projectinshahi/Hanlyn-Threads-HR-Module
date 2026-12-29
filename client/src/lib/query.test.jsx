import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from './api.js';
import { useApi } from './query.js';

it.each([[400, false], [500, true]])('after a %i answer, refreshing on a timer continues: %s', async (status, continues) => {
  const get = vi.spyOn(api, 'get').mockRejectedValue(Object.assign(new Error('no'), { status }));
  const Page = () => <p>{useApi('/x', {}, { refetchInterval: 20 }).isError ? 'failed' : 'loading'}</p>;
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Page /></QueryClientProvider>);
  await screen.findByText('failed'); await new Promise((r) => { setTimeout(r, 150); });
  if (continues) expect(get.mock.calls.length).toBeGreaterThan(1); else expect(get).toHaveBeenCalledTimes(1);
  get.mockRestore();
});
