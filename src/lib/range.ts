import { currentYear, today } from './date';
import type { CardPeriod } from '../types';

/**
 * 时间区间工具：进度总览与跨用户比较共用同一套定义。
 * 全部以 UTC+8 的日期串（YYYY-MM-DD）为唯一起点，避免时区漂移。
 */

export const isDayStr = (v: string | null | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

export const clampToToday = (end: string) => (end > today() ? today() : end);

/** 某天所属学期年份：9 月 1 日之后算当年秋季学期，之前算上一年秋季学期 */
export function semesterYear(day = today()): number {
  const y = Number(day.slice(0, 4));
  return day >= `${y}-09-01` ? y : y - 1;
}

/** 学期区间：[Y-09-01, Y+1-01-31]，未结束的学期截止今天 */
export function semesterSpan(y: number): { start: string; end: string } {
  return { start: `${y}-09-01`, end: clampToToday(`${y + 1}-01-31`) };
}

export function yearSpan(y: number): { start: string; end: string } {
  return { start: `${y}-01-01`, end: clampToToday(`${y}-12-31`) };
}

/** ym 形如 2026-09 */
export function monthSpan(ym: string): { start: string; end: string } {
  const last = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);
  return { start: `${ym}-01`, end: clampToToday(last) };
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

/** 周期基准日后移（delta 可为负）：用于回溯历史周/月/年 */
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

/**
 * 周期 → 具体日期区间（与 server/store.mjs 的 cards() 完全一致）。
 * 当前周期截止今天，历史周期取完整周期；period=total 返回 null 代表「全部历史」。
 */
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

export const PERIODS: Array<{ value: CardPeriod; label: string }> = [
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'year', label: '本年' },
  { value: 'total', label: '总计' },
];

export interface InsightRange { key: string; start: string; end: string }

/** 区间预设：第一项「本学期进度」默认选中 */
export function insightPresets(): Array<InsightRange & { label: string; hint: string }> {
  const sem = semesterYear();
  const cur = semesterSpan(sem);
  const prev = semesterSpan(sem - 1);
  const rolling = (days: number): { start: string; end: string } => ({
    start: addDays(today(), -(days - 1)),
    end: today(),
  });
  return [
    { key: 'semester', label: '本学期进度', hint: `${sem} 学年秋季学期 · ${cur.start} ~ ${cur.end}`, ...cur },
    { key: 'semester-prev', label: '上学期进度', hint: `${sem - 1} 学年秋季学期 · ${prev.start} ~ ${prev.end}`, ...prev },
    { key: 'last30', label: '最近 30 天', hint: '滚动 30 天', ...rolling(30) },
    { key: 'last90', label: '最近 90 天', hint: '滚动 90 天', ...rolling(90) },
    { key: 'last-year', label: '去年全年', hint: `${currentYear() - 1} 年`, ...yearSpan(currentYear() - 1) },
  ];
}

/** 从 URL 查询参数解析统计区间：start/end > day > semester > month > year */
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

/** 反向：把区间写成最简洁的 URL 查询参数（学期 / 年 / 月 / 日 / 任意起止） */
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

/** 区间文案：全部历史 / 起止 + 天数 */
export function spanLabel(span: { start: string; end: string } | null): string {
  if (!span) return '全部历史';
  return `${span.start} ~ ${span.end} · ${customDays(span.start, span.end)} 天`;
}
