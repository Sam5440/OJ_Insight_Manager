import { today } from './date';
import { translate, type Locale } from './i18n';
import type { CardPeriod } from '../types';

export const isDayStr = (v: string | null | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

export const clampToToday = (end: string) => (end > today() ? today() : end);

export function semesterYear(day = today()): number {
  const y = Number(day.slice(0, 4));
  return day >= `${y}-09-01` ? y : y - 1;
}

export function semesterSpan(y: number): { start: string; end: string } {
  return { start: `${y}-09-01`, end: clampToToday(`${y + 1}-01-31`) };
}

export function yearSpan(y: number): { start: string; end: string } {
  return { start: `${y}-01-01`, end: clampToToday(`${y}-12-31`) };
}

export function monthSpan(ym: string): { start: string; end: string } {
  const last = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);
  return { start: `${ym}-01`, end: clampToToday(last) };
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

export function shiftAnchor(period: CardPeriod, anchor: string, delta: number): string {
  if (period === 'year') return `${Number(anchor.slice(0, 4)) + delta}-01-01`;
  if (period === 'month') {
    const y = Number(anchor.slice(0, 4));
    const m = Number(anchor.slice(5, 7)) - 1 + delta;
    return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  }
  if (period === 'week') return addDays(anchor, delta * 7);
  return anchor;
}

export function periodSpan(period: CardPeriod, anchor: string): { start: string; end: string } | null {
  if (period === 'total') return null;
  const t = today();
  if (period === 'week') {
    const dow = new Date(`${anchor}T00:00:00Z`).getUTCDay();
    const monday = addDays(anchor, -((dow + 6) % 7));
    const sunday = addDays(monday, 6);
    return { start: monday, end: sunday > t ? t : sunday };
  }
  if (period === 'month') {
    const first = `${anchor.slice(0, 7)}-01`;
    const last = new Date(Date.UTC(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)), 0)).toISOString().slice(0, 10);
    return { start: first, end: last > t ? t : last };
  }
  const y = Number(anchor.slice(0, 4));
  const yearEnd = `${y}-12-31`;
  return { start: `${y}-01-01`, end: yearEnd > t ? t : yearEnd };
}

export const customDays = (start: string, end: string) =>
  (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000 + 1;

/** 确保起止日期至少覆盖 minDays 天；不足时向前补足 start，end 保持不变 */
export function ensureMinSpanDays(start: string, end: string, minDays = 365): { start: string; end: string; padded: boolean } {
  const days = customDays(start, end);
  if (days >= minDays) return { start, end, padded: false };
  return { start: addDays(end, -(minDays - 1)), end, padded: true };
}

export const PERIODS: Array<{ value: CardPeriod; label: string }> = [
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'year', label: '本年' },
  { value: 'total', label: '总计' },
];

export function getPeriodLabel(period: CardPeriod, locale: Locale): string {
  return translate(locale, `period.${period}`);
}

export interface InsightRange { key: string; start: string; end: string }

export type RangeBase = 'period' | 'range';

/** 全站统一时间筛选状态（App 持有，所有子界面共享） */
export interface TimeFilter {
  base: RangeBase;
  period: CardPeriod;
  anchor: string;
  rangeSel: InsightRange;
  draftStart: string;
  draftEnd: string;
  start: string;
  end: string;
  atCurrent: boolean;
}

export function resolveTimeFilter(state: {
  base: RangeBase;
  period: CardPeriod;
  anchor: string;
  rangeSel: InsightRange;
}, totalStart?: string | null): { start: string; end: string; atCurrent: boolean } {
  let span: { start: string; end: string };
  const end = today();
  const fallbackTotalStart = isDayStr(totalStart) && totalStart <= end ? totalStart : end;
  if (state.base === 'range') {
    span = { start: state.rangeSel.start, end: state.rangeSel.end };
  } else if (state.period === 'total') {
    // 总计：从用户最早一条有记录的数据日期开始，而不是固定 2000-01-01
    span = { start: fallbackTotalStart, end };
  } else {
    span = periodSpan(state.period, state.anchor) || { start: fallbackTotalStart, end };
  }
  return { ...span, atCurrent: span.end >= end };
}

export function insightPresets(locale: Locale = 'zh-CN'): Array<InsightRange & { label: string; hint: string }> {
  const sem = semesterYear();
  const cur = semesterSpan(sem);
  const prev = semesterSpan(sem - 1);
  const rolling = (days: number): { start: string; end: string } => ({
    start: addDays(today(), -(days - 1)),
    end: today(),
  });
  return [
    { key: 'semester', label: translate(locale, 'range.preset.semester'), hint: `${sem} · ${cur.start} ~ ${cur.end}`, ...cur },
    { key: 'semester-prev', label: translate(locale, 'range.preset.semesterPrev'), hint: `${sem - 1} · ${prev.start} ~ ${prev.end}`, ...prev },
    { key: 'last30', label: translate(locale, 'range.preset.last30'), hint: `${rolling(30).start} ~ ${today()}`, ...rolling(30) },
    { key: 'last90', label: translate(locale, 'range.preset.last90'), hint: `${rolling(90).start} ~ ${today()}`, ...rolling(90) },
    { key: 'last365', label: translate(locale, 'range.preset.last365'), hint: `${rolling(365).start} ~ ${today()}`, ...rolling(365) },
  ];
}

export function rangeFromQuery(q: URLSearchParams): { start: string; end: string } | null {
  const start = q.get('start');
  const end = q.get('end');
  if (isDayStr(start) && isDayStr(end) && start <= end) return { start, end };
  const day = q.get('day');
  if (isDayStr(day)) return { start: day, end: day };
  const sem = q.get('semester');
  if (sem && /^\d{4}$/.test(sem)) return semesterSpan(Number(sem));
  const month = q.get('month');
  if (month && /^\d{4}-\d{2}$/.test(month)) return monthSpan(month);
  const year = q.get('year');
  if (year && /^\d{4}$/.test(year)) return yearSpan(Number(year));
  return null;
}

export function queryFromRange(start: string, end: string): string {
  const semi = semesterYear(start);
  if (start === `${semi}-09-01` && end === semesterSpan(semi).end) return `semester=${semi}`;
  const y = Number(start.slice(0, 4));
  if (start === `${y}-01-01` && end === yearSpan(y).end) return `year=${y}`;
  const mon = monthSpan(start.slice(0, 7));
  if (start === mon.start && end === mon.end) return `month=${start.slice(0, 7)}`;
  if (start === end) return `day=${start}`;
  return `start=${start}&end=${end}`;
}

export function spanLabel(span: { start: string; end: string } | null, locale: Locale = 'zh-CN'): string {
  if (!span) return translate(locale, 'common.allHistory');
  return `${span.start} ~ ${span.end} · ${translate(locale, 'range.daysCount', { n: customDays(span.start, span.end) })}`;
}
