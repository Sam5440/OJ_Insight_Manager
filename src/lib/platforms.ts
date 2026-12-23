import type { CountMode, Metric, Platform, RatingTone } from '../types';
import { translate, type Locale } from './i18n';

export const PLATFORM_ORDER: Platform[] = ['codeforces', 'atcoder', 'luogu', 'nowcoder', 'qoj', 'leetcode'];

export const PLATFORM_META: Record<Platform, {
  name: string;
  short: string;
  accent: string;
  inkVar: string;
  accountHint: string;
  secretHint?: string;
}> = {
  codeforces: {
    name: 'Codeforces',
    short: 'CF',
    accent: 'var(--oj-codeforces)',
    inkVar: 'var(--oj-codeforces-ink)',
    accountHint: 'Handle',
  },
  atcoder: {
    name: 'AtCoder',
    short: 'ATC',
    accent: 'var(--oj-atcoder)',
    inkVar: 'var(--oj-atcoder-ink)',
    accountHint: '用户名',
  },
  luogu: {
    name: '洛谷',
    short: 'LG',
    accent: 'var(--oj-luogu)',
    inkVar: 'var(--oj-luogu-ink)',
    accountHint: '用户名或 UID',
  },
  nowcoder: {
    name: '牛客',
    short: 'NC',
    accent: 'var(--oj-nowcoder)',
    inkVar: 'var(--oj-nowcoder-ink)',
    accountHint: '数字 User ID',
  },
  qoj: {
    name: 'QOJ',
    short: 'QOJ',
    accent: 'var(--oj-qoj)',
    inkVar: 'var(--oj-qoj-ink)',
    accountHint: '用户名',
    secretHint: '可选：UOJSESSID=...（QOJ 当前需登录查看完整提交）',
  },
  leetcode: {
    name: 'LeetCode',
    short: 'LC',
    accent: 'var(--oj-leetcode)',
    inkVar: 'var(--oj-leetcode-ink)',
    accountHint: '国际站用户名；中国站写 cn:用户名',
  },
};

export function getPlatformName(p: Platform, locale: Locale): string {
  return translate(locale, `platform.${p}`);
}

export function getPlatformHint(p: Platform, locale: Locale): string {
  return translate(locale, `platform.hint.${p}`);
}

export function getPlatformSecretHint(p: Platform, locale: Locale): string | undefined {
  return p === 'qoj' ? translate(locale, 'platform.secret.qoj') : undefined;
}

export const METRICS: ReadonlyArray<{ value: Metric; label: string }> = [
  { value: 'first_ac', label: '首次 AC' },
  { value: 'daily_unique', label: '当日去重 AC' },
  { value: 'accepted_submissions', label: 'AC 提交' },
  { value: 'activity', label: '平台活动' },
];

export function getMetricLabel(metric: Metric, locale: Locale): string {
  return translate(locale, `metric.${metric}`);
}

export const COUNT_MODES: Array<{ value: CountMode; label: string; note: string }> = [
  { value: 'period', label: '本期去重', note: '同一题目本周期内多次 AC 仅计一次' },
  { value: 'global', label: '全期去重', note: '仅统计历史上首次 AC 落在本周期内的题目，旧题重刷 / 补题不计' },
  { value: 'both', label: '一并显示', note: '主值为全期去重 AC 题数，括号内为本期去重 AC 题数' },
];

export function getCountModeLabel(mode: CountMode, locale: Locale): string {
  return translate(locale, `countMode.${mode}`);
}

export function getCountModeNote(mode: CountMode, locale: Locale): string {
  return translate(locale, `countMode.${mode}.note`);
}

export const ATCODER_RATING_BANDS: Array<{ key: string; min: number; max: number | null; color: string; label: string; en: string }> = [
  { key: 'gray', min: 1, max: 399, color: 'var(--atc-gray)', label: '灰', en: 'Gray' },
  { key: 'brown', min: 400, max: 799, color: 'var(--atc-brown)', label: '茶', en: 'Brown' },
  { key: 'green', min: 800, max: 1199, color: 'var(--atc-green)', label: '绿', en: 'Green' },
  { key: 'cyan', min: 1200, max: 1599, color: 'var(--atc-cyan)', label: '水', en: 'Cyan' },
  { key: 'blue', min: 1600, max: 1999, color: 'var(--atc-blue)', label: '蓝', en: 'Blue' },
  { key: 'yellow', min: 2000, max: 2399, color: 'var(--atc-yellow)', label: '黄', en: 'Yellow' },
  { key: 'orange', min: 2400, max: 2799, color: 'var(--atc-orange)', label: '橙', en: 'Orange' },
  { key: 'red', min: 2800, max: null, color: 'var(--atc-red)', label: '红', en: 'Red' },
];

export function ratingTone(platform: Platform, rating: number | null | undefined, locale: Locale = 'zh-CN'): RatingTone | null {
  if (platform !== 'atcoder') return null;
  const value = Number(rating);
  if (!Number.isFinite(value) || value <= 0) return null;
  const band = ATCODER_RATING_BANDS.find((b) => value >= b.min && (b.max == null || value <= b.max));
  return band ? { key: band.key, color: band.color, label: locale === 'en-US' ? band.en : band.label } : null;
}
