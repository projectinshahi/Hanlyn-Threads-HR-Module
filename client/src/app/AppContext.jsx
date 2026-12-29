/**
 * Session and shared lookups.
 *   const { user, role, can, clock, departments, areas, machines, rules, departmentName, areaName, machineName } = useApp();
 *   can('employees', 'edit')
 *   const { date, minute } = useNow();   // ticks every second; use clock.date when only the day matters
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { allows } from '@mrg/shared';
import { api, setPreviewRole, setUnauthorizedHandler } from '../lib/api.js';
import { toast } from '../components/Toast.jsx';
import { ErrorBox, Icon } from '../components/ui.jsx';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export function AppProvider({ children, login: Login, changePassword: ChangePassword }) {
  const qc = useQueryClient(); const [notice, setNotice] = useState('');
  const q = useQuery({ queryKey: ['/bootstrap', {}], queryFn: () => api.get('/bootstrap').then((d) => ({ ...d, receivedAt: Date.now() })), refetchInterval: 60_000, retry: false, staleTime: 15_000 });

  const signedOut = useCallback((message = '') => { setPreviewRole(null); setNotice(message); qc.setQueryData(['/bootstrap', {}], null); qc.removeQueries({ predicate: (x) => x.queryKey[0] !== '/bootstrap' }); }, [qc]);
  useEffect(() => { setUnauthorizedHandler((m) => signedOut(m === 'Please sign in.' ? '' : m)); return () => setUnauthorizedHandler(() => {}); }, [signedOut]);

  const expired = q.error?.status === 401 && !!q.data;
  useEffect(() => { if (expired) signedOut(q.error.message); }, [expired, q.error, signedOut]);
  const data = q.data;
  const value = useMemo(() => {
    if (!data) return null;
    const names = (list, k) => { const m = new Map(list.map((x) => [x[k], x.name])); return (id) => m.get(id) || id || '—'; };
    return {
      ...data,
      can: (module, level) => allows(data.permissions, module, level),
      departmentName: names(data.departments, 'code'), areaName: names(data.areas, 'id'), machineName: names(data.machines, 'id'),
      refresh: () => qc.invalidateQueries(),
      async logout() { try { await api.post('/auth/logout'); } catch (e) { if (e.status !== 401) { toast(e.message, 'err'); return; } } signedOut('You have been signed out.'); },
      async previewAs(role) { setPreviewRole(role); await qc.resetQueries(); toast(role ? `Previewing as ${role}` : 'Back to Super Admin'); },
    };
  }, [data, qc, signedOut]);

  if (!value) {
    if (q.isPending) return <div className="boot"><Icon n="load" spin /></div>;
    if (q.isError && q.error.status !== 401) return <div className="boot"><ErrorBox error={q.error} retry={() => q.refetch()} /></div>;
    return <Login message={notice || (q.error?.message === 'Please sign in.' ? '' : q.error?.message) || ''} onSignedIn={() => { setNotice(''); setPreviewRole(null); return qc.resetQueries(); }} />;
  }
  return <Ctx.Provider value={value}>{data.user.mustChangePassword ? <ChangePassword onChanged={() => qc.resetQueries()} /> : children}</Ctx.Provider>;
}

/** Server time, moved on locally between bootstrap refreshes. */
export function useNow() {
  const { clock, receivedAt } = useApp(); const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  return { date: clock.date, minute: Math.min(1439, clock.minute + Math.max(0, Date.now() - receivedAt) / 60_000), demo: clock.demo };
}
