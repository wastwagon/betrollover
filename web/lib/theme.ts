import { syncWebViewGoldStatusBar } from '@/lib/webview-status-bar';

/**
 * Theme preference: "system" follows the OS, "light" / "dark" are explicit choices.
 * The resolved value is always written to <html data-theme>, which drives both the
 * CSS tokens in globals.css and Tailwind's `dark:` variant (darkMode: selector).
 */

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'br-theme';
export const THEME_CHANGE_EVENT = 'br-theme-change';

/**
 * Inline script for <head>: sets data-theme before first paint so there is no flash.
 * Must stay dependency-free and ES5-safe.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem('${THEME_STORAGE_KEY}');var dark=p==='dark'||(p!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.setAttribute('data-theme',dark?'dark':'light');if(/iPhone|iPad|iPod/i.test(navigator.userAgent)){document.documentElement.setAttribute('data-ios','1');}}catch(e){document.documentElement.setAttribute('data-theme','light');}})();`;

export function readThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  } catch {
    return 'system';
  }
}

export function systemPrefersDark(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference === 'dark') return 'dark';
  if (preference === 'light') return 'light';
  return systemPrefersDark() ? 'dark' : 'light';
}

/** Store the preference and apply the resolved theme to the page. */
export function applyThemePreference(preference: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(preference);
  try {
    if (preference === 'system') window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    /* storage can be blocked (private mode); the theme still applies for this page view */
  }
  document.documentElement.setAttribute('data-theme', resolved);
  window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
  syncWebViewGoldStatusBar();
  return resolved;
}
