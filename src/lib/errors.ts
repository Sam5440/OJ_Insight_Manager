import { readSavedLocale, translate } from './i18n';

export function errText(e: unknown): string {
  const fallback = translate(readSavedLocale(), 'common.unknownError');
  if (e instanceof Error) return e.message || e.name || fallback;
  if (typeof e === 'string') return e;
  if (e && typeof (e as { message?: unknown }).message === 'string') return (e as { message: string }).message;
  try {
    return String(e);
  } catch {
    return fallback;
  }
}
