import type { CountMode, Platform, RatingTone } from '../types';

export const PLATFORM_ORDER: Platform[] = ['codeforces', 'atcoder', 'luogu', 'nowcoder', 'qoj', 'leetcode'];

export const PLATFORM_META: Record<Platform, { name: string; short: string; accent: string; accountHint: string; secretHint?: string }> = {
  codeforces: { name: 'Codeforces', short: 'CF', accent: '#5aa6e8', accountHint: 'Handle' },
  atcoder: { name: 'AtCoder', short: 'ATC', accent: '#9aa4ae', accountHint: '用户名' },
  luogu: { name: '洛谷', short: 'LG', accent: '#4fa9df', accountHint: '用户名或 UID' },
  nowcoder: { name: '牛客', short: 'NC', accent: '#44c767', accountHint: '数字 User ID' },
  qoj: { name: 'QOJ', short: 'QOJ', accent: '#48d0c0', accountHint: '用户名', secretHint: '可选：UOJSESSID=...（QOJ 当前需登录查看完整提交）' },
  leetcode: { name: 'LeetCode', short: 'LC', accent: '#f3b23c', accountHint: '国际站用户名；中国站写 cn:用户名' },
};

export const METRICS = [
  { value: 'first_ac', label: '首次 AC' },
  { value: 'daily_unique', label: '当日去重 AC' },
  { value: 'accepted_submissions', label: 'AC 提交' },
  { value: 'activity', label: '平台活动' },
] as const;

/** AC 数量口径三模式：本期去重 / 全期去重（期内首次 AC）/ 一并显示（主值全期去重 + 括号本期去重） */
export const COUNT_MODES: Array<{ value: CountMode; label: string; note: string }> = [
  { value: 'period', label: '本期去重', note: '同一题目本周期内多次 AC 仅计一次' },
  { value: 'global', label: '全期去重', note: '仅统计历史上首次 AC 落在本周期内的题目，旧题重刷 / 补题不计' },
  { value: 'both', label: '一并显示', note: '主值为全期去重 AC 题数，括号内为本期去重 AC 题数' },
];

/**
 * AtCoder 段位色标（与 server/platforms.mjs 保持一致）。
 * AtCoder 的分数只看数字无法判断水平，官方以颜色区分段位；
 * 未定级（0 分 / 无记录）不归入任何颜色，由调用方显示为「未定级」。
 */
export const ATCODER_RATING_BANDS: Array<{ key: string; min: number; max: number | null; color: string; label: string }> = [
  { key: 'gray', min: 1, max: 399, color: '#808080', label: '灰' },
  { key: 'brown', min: 400, max: 799, color: '#804000', label: '茶' },
  { key: 'green', min: 800, max: 1199, color: '#008000', label: '绿' },
  { key: 'cyan', min: 1200, max: 1599, color: '#00c0c0', label: '水' },
  { key: 'blue', min: 1600, max: 1999, color: '#0000ff', label: '蓝' },
  { key: 'yellow', min: 2000, max: 2399, color: '#c0c000', label: '黄' },
  { key: 'orange', min: 2400, max: 2799, color: '#ff8000', label: '橙' },
  { key: 'red', min: 2800, max: null, color: '#ff0000', label: '红' },
];

/** rating → 段位色；后端找不到（旧接口 / 未定级）时前端就地推导，避免主题色错位 */
export function ratingTone(platform: Platform, rating: number | null | undefined): RatingTone | null {
  if (platform !== 'atcoder') return null;
  const value = Number(rating);
  if (!Number.isFinite(value) || value <= 0) return null;
  const band = ATCODER_RATING_BANDS.find((b) => value >= b.min && (b.max == null || value <= b.max));
  return band ? { key: band.key, color: band.color, label: band.label } : null;
}
