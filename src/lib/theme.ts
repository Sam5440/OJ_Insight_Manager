import { createElement, useEffect, useState } from 'react';
import { MoonIcon, SunIcon } from '@/components/ui/icons';
import { api, isTauri } from './api';
import { useI18n } from './i18n';
import { cn } from './utils';
import type { ThemeName } from '../types';

export const THEME_KEY = 'oj_theme';
export const DEFAULT_THEME: ThemeName = 'light';
export const THEME_EVENT = 'oj-theme-change';
export const THEME_ORDER: ThemeName[] = ['light', 'dark'];
export const THEME_LABEL: Record<ThemeName, string> = {
  light: '亮色',
  dark: '暗色',
};
export const THEME_META_COLORS: Record<ThemeName, string> = {
  light: '#ffffff',
  dark: '#09090b',
};

/** Cross-user comparison series palette (high contrast on light & dark) */
export const SERIES_PALETTE: string[] = [
  '#2563eb', '#10b981', '#d97706', '#db2777', '#7c3aed',
  '#0891b2', '#ea580c', '#65a30d', '#4f46e5', '#dc2626',
];

/** Deterministic user hue paired with CSS --chip-l / --chip-bg-l */
export function userHue(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function readSavedTheme(): ThemeName | null {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return saved && THEME_ORDER.includes(saved as ThemeName) ? (saved as ThemeName) : null;
  } catch {
    return null;
  }
}

export function applyTheme(theme: ThemeName) {
  const t: ThemeName = THEME_ORDER.includes(theme) ? theme : DEFAULT_THEME;
  document.documentElement.dataset.theme = t;
  document.documentElement.classList.toggle('dark', t === 'dark');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_META_COLORS[t]);
}

export function initTheme() {
  const initial = readSavedTheme() ?? DEFAULT_THEME;
  applyTheme(initial);
  window.dispatchEvent(new CustomEvent<ThemeName>(THEME_EVENT, { detail: initial }));
}

export function setStoredTheme(theme: ThemeName) {
  const t: ThemeName = THEME_ORDER.includes(theme) ? theme : DEFAULT_THEME;
  try {
    localStorage.setItem(THEME_KEY, t);
  } catch { /* ignore */ }
  applyTheme(t);
  window.dispatchEvent(new CustomEvent<ThemeName>(THEME_EVENT, { detail: t }));
}

export function useTheme(): [ThemeName, (t: ThemeName) => void] {
  const [theme, setThemeState] = useState<ThemeName>(() => readSavedTheme() ?? DEFAULT_THEME);

  useEffect(() => {
    const onThemeEvent = (e: Event) => {
      const next = (e as CustomEvent<ThemeName>).detail;
      if (next && THEME_ORDER.includes(next)) {
        applyTheme(next);
        setThemeState(next);
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key !== THEME_KEY) return;
      const next = readSavedTheme() ?? DEFAULT_THEME;
      applyTheme(next);
      setThemeState(next);
    };
    window.addEventListener(THEME_EVENT, onThemeEvent);
    window.addEventListener('storage', onStorage);

    if (!readSavedTheme() && !isTauri) {
      let alive = true;
      api.publicSettings().then((s) => {
        if (!alive || readSavedTheme() || !s.theme) return;
        const next = THEME_ORDER.includes(s.theme as ThemeName) ? (s.theme as ThemeName) : DEFAULT_THEME;
        applyTheme(next);
        setThemeState(next);
      }).catch(() => { /* ignore */ });
      return () => {
        alive = false;
        window.removeEventListener(THEME_EVENT, onThemeEvent);
        window.removeEventListener('storage', onStorage);
      };
    }

    return () => {
      window.removeEventListener(THEME_EVENT, onThemeEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return [theme, setStoredTheme];
}

export function ThemeSwitcher({ theme, onChange, compact = false, className }: {
  theme: ThemeName;
  onChange: (t: ThemeName) => void;
  compact?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const cur: ThemeName = THEME_ORDER.includes(theme) ? theme : DEFAULT_THEME;
  return createElement(
    'div',
    {
      className: cn(
        'inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-border bg-secondary p-1',
        compact && 'h-8',
        className,
      ),
      role: 'group',
      'aria-label': t('common.theme'),
    },
    THEME_ORDER.map((item) => {
      const active = cur === item;
      const label = t(item === 'light' ? 'common.theme.light' : 'common.theme.dark');
      const Icon = item === 'light' ? SunIcon : MoonIcon;
      return createElement(
        'button',
        {
          key: item,
          type: 'button',
          'data-kubai-trigger': '',
          className: cn(
            'inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] transition-colors duration-150',
            active
              ? 'bg-card text-foreground shadow-[var(--seg-active-shadow)]'
              : 'text-muted-foreground hover:text-foreground',
          ),
          title: `${t('common.theme')}: ${label}`,
          'aria-label': `${t('common.theme')}: ${label}`,
          'aria-pressed': active,
          onClick: () => onChange(item),
        },
        createElement(Icon, { size: 14, trigger: 'parent' }),
      );
    }),
  );
}
