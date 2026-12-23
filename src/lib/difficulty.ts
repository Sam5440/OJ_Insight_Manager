import type { Platform } from '../types';

/**
 * 难度分档方案（按平台独立配置）。
 *
 * - Codeforces / AtCoder：难度是数值（Elo 近似），后端统一输出 100 分细档，
 *   前端再按所选方案聚合成 400 / 200 / 100 三档，官方 400 档为默认。
 * - 洛谷：平台只有 8 级官方难度标签，没有逐题分数，无法再细分，
 *   因此另外两套方案是按官方标签合并出的 5 段 / 3 段。
 * - 其余平台（牛客 / QOJ / LeetCode）：沿用后端给出的官方标签。
 */

export type SchemeKey = 'official' | 'fine' | 'finer' | 'five' | 'three';

export interface DifficultyScheme {
  key: SchemeKey;
  label: string;
  note: string;
  /** 数值平台的聚合步长；标签型平台为 null（只做标签合并） */
  step: number | null;
}

/** 数值难度平台：官方 400 档（默认）→ 200 档 → 100 档，一档比一档细 */
const NUMERIC_SCHEMES: DifficultyScheme[] = [
  { key: 'official', label: '官方 400 档', step: 400, note: '与平台官方难度分组一致：每 400 分一档' },
  { key: 'fine', label: '细分 200 档', step: 200, note: '每 200 分一档，比官方分组细一倍' },
  { key: 'finer', label: '精细 100 档', step: 100, note: '每 100 分一档（Codeforces rating 本身以 100 为步长）' },
];

/** 洛谷：官方 8 级标签已是最细粒度，另两套是合并档位 */
const LUOGU_SCHEMES: DifficultyScheme[] = [
  { key: 'official', label: '官方 8 级', step: null, note: '洛谷原生 8 级难度标签，已是该平台最细粒度' },
  { key: 'five', label: '精简 5 档', step: null, note: '入门 / 普及- / 普及~提高 / 提高~省选 / 省选~NOI+ 五段合并' },
  { key: 'three', label: '粗分 3 档', step: null, note: '入门~普及 / 提高 / 省选~NOI+ 三段合并，适合整体概览' },
];

/** 只有官方标签、没有更多分法的平台 */
const LABEL_ONLY_SCHEMES: DifficultyScheme[] = [
  { key: 'official', label: '官方标签', step: null, note: '该平台只有官方难度标签，沿用平台原始档位' },
];

export const SCHEMES_BY_PLATFORM: Record<Platform, DifficultyScheme[]> = {
  codeforces: NUMERIC_SCHEMES,
  atcoder: NUMERIC_SCHEMES,
  luogu: LUOGU_SCHEMES,
  nowcoder: LABEL_ONLY_SCHEMES,
  qoj: LABEL_ONLY_SCHEMES,
  leetcode: LABEL_ONLY_SCHEMES,
};

export const schemesOf = (platform: Platform): DifficultyScheme[] => SCHEMES_BY_PLATFORM[platform] ?? LABEL_ONLY_SCHEMES;

export const defaultScheme = (platform: Platform): SchemeKey => schemesOf(platform)[0].key;

export const schemeOf = (platform: Platform, key: SchemeKey): DifficultyScheme =>
  schemesOf(platform).find((s) => s.key === key) ?? schemesOf(platform)[0];

/** 该平台是否支持多套分档方案（只有一套时前端不显示切换） */
export const hasSchemeChoice = (platform: Platform) => schemesOf(platform).length > 1;

/** 数值难度是否可自由分档（只有 CF / AtCoder 有逐题数值难度） */
export const hasNumericDifficulty = (platform: Platform) => platform === 'codeforces' || platform === 'atcoder';

/** 难度值 → 档位：下限向下取整到 step 的倍数，负数（AtCoder 未评级题）归入 0 档 */
export function bucketOf(value: number, step: number): { order: number; label: string } {
  const safe = Number.isFinite(value) ? value : 0;
  const order = Math.floor(Math.max(0, safe) / step) * step;
  return { order, label: `${order}–${order + step - 1}` };
}

/** 洛谷官方标签 → 合并档位的成员表 */
const LUOGU_MERGE: Partial<Record<SchemeKey, Array<{ label: string; members: string[] }>>> = {
  five: [
    { label: '入门', members: ['入门', '暂无评定', '未知/特殊'] },
    { label: '普及-', members: ['普及-'] },
    { label: '普及~提高', members: ['普及/提高-', '普及+/提高'] },
    { label: '提高~省选', members: ['提高+/省选-'] },
    { label: '省选~NOI+', members: ['省选/NOI-', 'NOI/NOI+/CTSC'] },
  ],
  three: [
    { label: '入门~普及', members: ['入门', '暂无评定', '未知/特殊', '普及-', '普及/提高-'] },
    { label: '提高', members: ['普及+/提高', '提高+/省选-'] },
    { label: '省选~NOI+', members: ['省选/NOI-', 'NOI/NOI+/CTSC'] },
  ],
};

export interface SimpleBucket {
  label: string;
  count: number;
  order: number;
}

/** 成员维度难度分布（单平台）按方案聚合 */
export function applySchemeToBuckets(platform: Platform, buckets: SimpleBucket[], key: SchemeKey): SimpleBucket[] {
  const rows = buckets.map((b) => ({ order: b.order, label: b.label, total: b.count, byUser: { _: b.count } }));
  return applyScheme(platform, rows, key).map((row) => ({ label: row.label, count: row.total, order: row.order }));
}

export interface BucketRow {
  order: number;
  label: string;
  byUser: Record<string, number>;
  total: number;
}

/**
 * 把后端档位（数值平台为 100 分细档）按当前方案聚合。
 * 返回的 order 用于排序，label 用于坐标轴与提示。
 */
export function applyScheme(platform: Platform, rows: BucketRow[], key: SchemeKey): BucketRow[] {
  const scheme = schemeOf(platform, key);
  // 数值平台：按 step 把细档合并（step=100 时等价于原样）
  if (hasNumericDifficulty(platform) && scheme.step) {
    const step = scheme.step;
    const merged = new Map<number, BucketRow>();
    for (const row of rows) {
      if (row.order >= 9999) continue;
      const bucket = bucketOf(Number(row.order), step);
      let slot = merged.get(bucket.order);
      if (!slot) { slot = { order: bucket.order, label: bucket.label, byUser: {}, total: 0 }; merged.set(bucket.order, slot); }
      for (const [userId, count] of Object.entries(row.byUser)) {
        slot.byUser[userId] = (slot.byUser[userId] || 0) + Number(count || 0);
      }
      slot.total += row.total;
    }
    return [...merged.values()].sort((a, b) => a.order - b.order);
  }
  // 标签型平台：按标签名合并
  const groups = LUOGU_MERGE[scheme.key];
  if (!groups) return rows.filter((row) => row.order < 9999);
  const merged: BucketRow[] = groups.map((group, index) => ({ order: index, label: group.label, byUser: {}, total: 0 }));
  for (const row of rows) {
    const index = groups.findIndex((group) => group.members.includes(row.label));
    const slot = merged[index < 0 ? 0 : index];
    for (const [userId, count] of Object.entries(row.byUser)) {
      slot.byUser[userId] = (slot.byUser[userId] || 0) + Number(count || 0);
    }
    slot.total += row.total;
  }
  return merged.filter((row) => row.total > 0);
}
