import { QueryClient, useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { api } from './api.js';
import { toast } from '../components/Toast.jsx';

/** The server understood and said no: asking the same thing again will not help. */
const refused = (e) => e?.status >= 400 && e.status < 500;

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: (n, e) => n < 2 && !refused(e) } },
});
/** How often live screens refresh. */
export const LIVE_MS = 15_000;

/** useApi('/attendance/daily', { date }) — keeps the old rows on screen while new ones load. A refused request is not refreshed on a timer. */
export const useApi = (path, params, { refetchInterval = false, ...options } = {}) => useQuery({
  queryKey: [path, params || {}], queryFn: () => api.get(path, params), placeholderData: keepPreviousData, ...options,
  refetchInterval: (q) => (refused(q.state.error) ? false : refetchInterval),
});

/**
 * const save = useAction((body) => api.post('/employees', body), { success: 'Employee added', onSuccess })
 * Everything on screen is refetched after a change, because most figures depend on each other.
 * Form errors arrive as error.fields; other errors are shown as a toast.
 */
export function useAction(fn, { success, onSuccess, onError } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (data, vars) => {
      const msg = typeof success === 'function' ? success(data, vars) : success;
      if (msg) toast(msg);
      onSuccess?.(data, vars);
      await qc.invalidateQueries();
    },
    onError: (e, vars) => { if (!onError?.(e, vars) && !Object.keys(e.fields || {}).length) toast(e.message, 'err'); },
  });
}
