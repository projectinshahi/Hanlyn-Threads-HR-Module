/** 'system' follows the device; 'light' and 'dark' override it. Remembered per browser. */
import { useSyncExternalStore } from 'react';

const KEY = 'mrg-theme'; const listeners = new Set();
const media = () => window.matchMedia?.('(prefers-color-scheme: dark)');
const emit = () => listeners.forEach((f) => f());
export const getTheme = () => { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : 'system'; };
export function setTheme(t) {
  if (t === 'system') { localStorage.removeItem(KEY); delete document.documentElement.dataset.theme; } else { localStorage.setItem(KEY, t); document.documentElement.dataset.theme = t; }
  emit();
}
export const isDark = () => (getTheme() === 'system' ? !!media()?.matches : getTheme() === 'dark');
export function initTheme() { setTheme(getTheme()); media()?.addEventListener?.('change', emit); }
const subscribe = (f) => { listeners.add(f); return () => listeners.delete(f); };
export const useTheme = () => useSyncExternalStore(subscribe, getTheme);
export const useIsDark = () => useSyncExternalStore(subscribe, isDark);
