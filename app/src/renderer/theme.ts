import { useEffect, useState } from 'react';
import type { WindowTheme } from '../shared/ipc';
import type { ThemePreference } from '../shared/preferences';

export type Theme = WindowTheme;

/**
 * The theme choice is saved in settings.json by the main process (Settings ›
 * General). A copy is kept in localStorage so the first paint already has the
 * right colours, before the settings arrive over IPC.
 */
const KEY = 'shipcove.theme';

export function cachedThemePreference(): ThemePreference {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'system' || v === 'light' || v === 'dark') return v;
  } catch {
    // Storage can be unavailable; fall back to the system setting.
  }
  return 'system';
}

export function cacheThemePreference(pref: ThemePreference): void {
  try {
    localStorage.setItem(KEY, pref);
  } catch {
    // Not cached; the saved setting still applies on the next start.
  }
}

/** The light/dark choice from before the Settings screen existed, if any. */
export function legacyThemeChoice(): Theme | null {
  const v = cachedThemePreference();
  return v === 'system' ? null : v;
}

function systemQuery(): MediaQueryList | undefined {
  return window.matchMedia?.('(prefers-color-scheme: dark)');
}

export function systemTheme(): Theme {
  return systemQuery()?.matches ? 'dark' : 'light';
}

export function resolveTheme(pref: ThemePreference, system: Theme = systemTheme()): Theme {
  return pref === 'system' ? system : pref;
}

export function applyTheme(theme: Theme): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  // Tell the window so the title bar buttons match. Best effort.
  void window.shipcove?.setTheme?.(theme).catch?.(() => undefined);
}

/** Applies a theme preference and follows the system setting while it is "system". */
export function useAppliedTheme(pref: ThemePreference): Theme {
  const [system, setSystem] = useState<Theme>(systemTheme);
  useEffect(() => {
    const q = systemQuery();
    if (!q) return undefined;
    const onChange = () => setSystem(q.matches ? 'dark' : 'light');
    q.addEventListener('change', onChange);
    return () => q.removeEventListener('change', onChange);
  }, []);
  const theme = resolveTheme(pref, system);
  useEffect(() => applyTheme(theme), [theme]);
  return theme;
}
