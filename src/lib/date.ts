import { translate, type Locale } from './i18n';

export function toDay(ts: number) {
  return new Date((ts + 8 * 3600) * 1000).toISOString().slice(0, 10);
}

const dtCache = new Map<string, Intl.DateTimeFormat>();

export function formatDateTime(ts: number | null, locale: Locale = 'zh-CN') {
  if (!ts) return translate(locale, 'common.never');
  let fmt = dtCache.get(locale);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    });
    dtCache.set(locale, fmt);
  }
  return fmt.format(new Date(ts * 1000));
}

export function today() {
  return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
}

export function currentYear() {
  return Number(today().slice(0, 4));
}
