import { useSyncExternalStore } from 'react';

type Theme = 'light' | 'dark';
const KEY = 'obsura.theme';
const listeners = new Set<() => void>();
const read = (): Theme => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#000000' : '#e8e8ea');
  listeners.forEach((notify) => notify());
}

export function toggleTheme() {
  const next = read() === 'dark' ? 'light' : 'dark';
  localStorage.setItem(KEY, next);
  apply(next);
}

// Follow the system until the person picks a theme.
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
  if (!localStorage.getItem(KEY)) apply(e.matches ? 'dark' : 'light');
});
apply(read());

export const useTheme = () =>
  useSyncExternalStore((notify) => {
    listeners.add(notify);
    return () => listeners.delete(notify);
  }, read);
