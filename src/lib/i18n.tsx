import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DICTS, type I18nKey, type Locale } from './i18n-dict';
import { cn } from './utils';

export type { I18nKey, Locale };

const LANG_KEY = 'oj_lang';
const LANG_EVENT = 'oj-lang-change';
const DEFAULT_LOCALE: Locale = 'zh-CN';

export function readSavedLocale(): Locale {
  try {
    const raw = localStorage.getItem(LANG_KEY);
    if (raw === 'zh-CN' || raw === 'en-US') return raw;
  } catch { /* ignore storage errors */ }
  return DEFAULT_LOCALE;
}

export function applyLocale(locale: Locale) {
  document.documentElement.lang = locale;
}

export function setStoredLocale(locale: Locale) {
  try { localStorage.setItem(LANG_KEY, locale); } catch { /* ignore */ }
  applyLocale(locale);
  window.dispatchEvent(new CustomEvent<Locale>(LANG_EVENT, { detail: locale }));
}

export function translate(locale: Locale, key: I18nKey, vars?: Record<string, string | number>): string {
  const dict = DICTS[locale] ?? DICTS[DEFAULT_LOCALE];
  const tpl = dict[key] ?? DICTS['zh-CN'][key] ?? key;
  if (!vars) return tpl;
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: I18nKey, vars?: Record<string, string | number>) => string;
  formatNumber: (n: number) => string;
  formatDateTime: (epochOrMs: number | null | undefined, isMs?: boolean) => string;
  formatTime: (epochOrMs: number | null | undefined, isMs?: boolean) => string;
  formatMonthShort: (month1To12: number) => string;
  formatWeekdayShort: (day0To6: number) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

const numFormatCache = new Map<string, Intl.NumberFormat>();
const dtFormatCache = new Map<string, Intl.DateTimeFormat>();
const timeFormatCache = new Map<string, Intl.DateTimeFormat>();
const monthShortEnFmt = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });

function getNumFmt(locale: Locale) {
  let fmt = numFormatCache.get(locale);
  if (!fmt) { fmt = new Intl.NumberFormat(locale); numFormatCache.set(locale, fmt); }
  return fmt;
}
function getDtFmt(locale: Locale) {
  let fmt = dtFormatCache.get(locale);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    });
    dtFormatCache.set(locale, fmt);
  }
  return fmt;
}
function getTimeFmt(locale: Locale) {
  let fmt = timeFormatCache.get(locale);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, {
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    });
    timeFormatCache.set(locale, fmt);
  }
  return fmt;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => readSavedLocale());

  useEffect(() => {
    applyLocale(locale);
    const onEvt = (e: Event) => {
      const next = (e as CustomEvent<Locale>).detail;
      if (next === 'zh-CN' || next === 'en-US') {
        applyLocale(next);
        setLocaleState(next);
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key !== LANG_KEY) return;
      const next = readSavedLocale();
      applyLocale(next);
      setLocaleState(next);
    };
    window.addEventListener(LANG_EVENT, onEvt);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(LANG_EVENT, onEvt);
      window.removeEventListener('storage', onStorage);
    };
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setStoredLocale(next);
    setLocaleState(next);
  }, []);

  const t = useCallback(
    (key: I18nKey, vars?: Record<string, string | number>) => translate(locale, key, vars),
    [locale],
  );

  const value = useMemo<I18nContextValue>(() => ({
    locale,
    setLocale,
    t,
    formatNumber: (n: number) => getNumFmt(locale).format(n),
    formatDateTime: (ts, isMs = false) => {
      if (!ts) return translate(locale, 'common.never');
      return getDtFmt(locale).format(new Date(isMs ? ts : ts * 1000));
    },
    formatTime: (ts, isMs = false) => {
      if (!ts) return '—';
      return getTimeFmt(locale).format(new Date(isMs ? ts : ts * 1000));
    },
    formatMonthShort: (month1To12: number) => {
      if (locale === 'zh-CN') return `${month1To12}月`;
      return monthShortEnFmt.format(new Date(Date.UTC(2026, month1To12 - 1, 1)));
    },
    formatWeekdayShort: (day0To6: number) => {
      if (locale === 'zh-CN') return ['日', '一', '二', '三', '四', '五', '六'][day0To6] ?? '';
      return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day0To6] ?? '';
    },
  }), [locale, setLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      locale: DEFAULT_LOCALE,
      setLocale: setStoredLocale,
      t: (k, v) => translate(DEFAULT_LOCALE, k, v),
      formatNumber: (n) => getNumFmt(DEFAULT_LOCALE).format(n),
      formatDateTime: (ts, isMs = false) =>
        ts ? getDtFmt(DEFAULT_LOCALE).format(new Date(isMs ? ts : ts * 1000)) : '从未',
      formatTime: (ts, isMs = false) =>
        ts ? getTimeFmt(DEFAULT_LOCALE).format(new Date(isMs ? ts : ts * 1000)) : '—',
      formatMonthShort: (m) => `${m}月`,
      formatWeekdayShort: (d) => ['日', '一', '二', '三', '四', '五', '六'][d] ?? '',
    };
  }
  return ctx;
}

export function LanguageSwitcher({ compact = false, className }: { compact?: boolean; className?: string }) {
  const { locale, setLocale, t } = useI18n();
  return (
    <div
      className={cn(
        'inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-border bg-secondary p-1',
        compact && 'h-8',
        className,
      )}
      role="group"
      aria-label={t('common.language')}
    >
      {(['zh-CN', 'en-US'] as const).map((code) => {
        const active = locale === code;
        return (
          <button
            key={code}
            type="button"
            onClick={() => setLocale(code)}
            aria-pressed={active}
            className={cn(
              'inline-flex h-6 items-center justify-center rounded-[var(--radius-sm)] px-2 text-xs font-medium transition-colors duration-150',
              active
                ? 'bg-card text-foreground shadow-[var(--seg-active-shadow)]'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {code === 'zh-CN' ? '中' : 'EN'}
          </button>
        );
      })}
    </div>
  );
}
