import { QueryClient, useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { api } from './api.js';
import { toast } from '../components/Toast.jsx';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: (n, e) => n < 2 && !(e.status >= 400 && e.status < 500) } },
});
/** How often live screens refresh. */
export const LIVE_MS = 15_000;

/** useApi('/attendance/daily', { date }) — keeps the old rows on screen while new ones load. */
export const useApi = (path, params, options = {}) => useQuery({ queryKey: [path, params || {}], queryFn: () => api.get(path, params), placeholderData: keepPreviousData, ...options });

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
