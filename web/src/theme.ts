import { useSyncExternalStore } from 'react';

type Theme = 'light' | 'dark';
const KEY = 'obsura.theme';
const listeners = new Set<() => void>();
const read = (): Theme => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#282425' : '#ddd9d6');
  listeners.forEach((notify) => notify());
}

export function toggleTheme() {
  const next = read() === 'dark' ? 'light' : 'dark';
  localStorage.setItem(KEY, next);
  apply(next);
}

apply(read());

export const useTheme = () =>
  useSyncExternalStore((notify) => {
    listeners.add(notify);
    return () => listeners.delete(notify);
  }, read);
