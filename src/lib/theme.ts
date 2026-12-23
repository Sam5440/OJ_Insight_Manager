import { createElement, useEffect, useState } from 'react';
import { Component, Moon, Sun, Sunset } from 'lucide-react';
import { api, isTauri } from './api';
import type { ThemeName } from '../types';

export const THEME_KEY = 'oj_theme';
export const THEME_EVENT = 'oj-theme-change';
export const THEME_ORDER: ThemeName[] = ['dark', 'light', 'gray', 'shadcn'];
export const THEME_LABEL: Record<ThemeName, string> = {
  dark: '深色',
  light: '浅色',
  gray: '灰色',
  shadcn: 'shadcn',
};
export const THEME_META_COLORS: Record<ThemeName, string> = {
  dark: '#0a0e13',
  light: '#f3f5f7',
  gray: '#101317',
  shadcn: '#09090b',
};
const THEME_ICONS: Record<ThemeName, typeof Moon> = {
  dark: Moon,
  light: Sun,
  gray: Sunset,
  shadcn: Component,
};

/** 跨用户比较各图表共用的高区分度色板（亮暗底均可读） */
export const SERIES_PALETTE: string[] = [
  '#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6',
  '#06b6d4', '#f97316', '#84cc16', '#6366f1', '#ef4444',
];

/** 确定性用户色相（配合 CSS --chip-h / --chip-l 自动适配亮暗主题） */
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
  const t: ThemeName = THEME_ORDER.includes(theme) ? theme : 'dark';
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_META_COLORS[t]);
}

/** 渲染根组件前调用，避免 #/admin、#/share/* 首帧主题闪烁或错误 */
export function initTheme() {
  const initial = readSavedTheme() ?? 'dark';
  applyTheme(initial);
  window.dispatchEvent(new CustomEvent<ThemeName>(THEME_EVENT, { detail: initial }));
}

export function setStoredTheme(theme: ThemeName) {
  const t: ThemeName = THEME_ORDER.includes(theme) ? theme : 'dark';
  try {
    localStorage.setItem(THEME_KEY, t);
  } catch { /* ignore storage errors */ }
  applyTheme(t);
  window.dispatchEvent(new CustomEvent<ThemeName>(THEME_EVENT, { detail: t }));
}

/**
 * 统一主题 Hook：
 * - 未手动切换前不写入 localStorage，保证服务端默认主题可生效；
 * - 监听自定义事件与 storage 事件，跨页面/跨组件实时同步。
 */
export function useTheme(): [ThemeName, (t: ThemeName) => void] {
  const [theme, setThemeState] = useState<ThemeName>(() => readSavedTheme() ?? 'dark');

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
      const next = readSavedTheme() ?? 'dark';
      applyTheme(next);
      setThemeState(next);
    };
    window.addEventListener(THEME_EVENT, onThemeEvent);
    window.addEventListener('storage', onStorage);

    if (!readSavedTheme() && !isTauri) {
      let alive = true;
      api.publicSettings().then((s) => {
        if (!alive || readSavedTheme() || !s.theme) return;
        const next = THEME_ORDER.includes(s.theme as ThemeName) ? (s.theme as ThemeName) : 'dark';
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

export function ThemeSwitcher({ theme, onChange, compact = false }: {
  theme: ThemeName;
  onChange: (t: ThemeName) => void;
  compact?: boolean;
}) {
  const cur: ThemeName = THEME_ORDER.includes(theme) ? theme : 'dark';
  return createElement(
    'div',
    {
      className: `theme-seg${compact ? ' theme-seg-compact' : ''}`,
      role: 'group',
      'aria-label': '界面主题',
    },
    THEME_ORDER.map((t) =>
      createElement(
        'button',
        {
          key: t,
          type: 'button',
          className: cur === t ? 'active' : '',
          title: `主题：${THEME_LABEL[t]}`,
          'aria-label': `主题：${THEME_LABEL[t]}`,
          'aria-pressed': cur === t,
          onClick: () => onChange(t),
        },
        createElement(THEME_ICONS[t], { size: 13 }),
      ),
    ),
  );
}
