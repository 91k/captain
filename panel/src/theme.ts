import { useSyncExternalStore } from 'react';

type Mode = 'light' | 'dark';
const system = matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();

const current = (): Mode => (localStorage.getItem('captain-mode') as Mode | null) ?? (system.matches ? 'dark' : 'light');

export function applyTheme(): void {
  document.documentElement.dataset.mode = current();
  listeners.forEach((notify) => notify());
}

export function toggleTheme(): void {
  localStorage.setItem('captain-mode', current() === 'dark' ? 'light' : 'dark');
  applyTheme();
}

system.addEventListener('change', applyTheme);

export const useDark = (): boolean =>
  useSyncExternalStore((notify) => (listeners.add(notify), () => listeners.delete(notify)), current) === 'dark';
