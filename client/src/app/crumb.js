import { createContext, useContext, useEffect } from 'react';
export const CrumbContext = createContext(() => {});
/** Detail pages call useCrumb(employee.name) so the breadcrumb and tab title show the name. */
export function useCrumb(text) { const set = useContext(CrumbContext); useEffect(() => { set(text || null); return () => set(null); }, [text, set]); }
