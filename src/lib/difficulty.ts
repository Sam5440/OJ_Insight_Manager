import type { Platform } from '../types';
import type { Locale } from './i18n';

export type SchemeKey = 'official' | 'fine' | 'finer' | 'five' | 'three';

export interface DifficultyScheme {
  key: SchemeKey;
  label: string;
  note: string;
  step: number | null;
}

const NUMERIC_SCHEMES: DifficultyScheme[] = [
  { key: 'official', label: '官方 400 档', step: 400, note: '与平台官方难度分组一致：每 400 分一档' },
  { key: 'fine', label: '细分 200 档', step: 200, note: '每 200 分一档，比官方分组细一倍' },
  { key: 'finer', label: '精细 100 档', step: 100, note: '每 100 分一档（Codeforces rating 本身以 100 为步长）' },
];

const LUOGU_SCHEMES: DifficultyScheme[] = [
  { key: 'official', label: '官方 8 级', step: null, note: '洛谷原生 8 级难度标签，已是该平台最细粒度' },
  { key: 'five', label: '精简 5 档', step: null, note: '入门 / 普及- / 普及~提高 / 提高~省选 / 省选~NOI+ 五段合并' },
  { key: 'three', label: '粗分 3 档', step: null, note: '入门~普及 / 提高 / 省选~NOI+ 三段合并，适合整体概览' },
];

const LABEL_ONLY_SCHEMES: DifficultyScheme[] = [
  { key: 'official', label: '官方标签', step: null, note: '该平台只有官方难度标签，沿用平台原始档位' },
];

const SCHEME_EN_LABEL: Record<SchemeKey, string> = {
  official: 'Official',
  fine: '200 step',
  finer: '100 step',
  five: '5 tiers',
  three: '3 tiers',
};

const SCHEME_EN_NOTE: Record<SchemeKey, string> = {
  official: 'Matches the platform’s native difficulty grouping',
  fine: 'Grouped every 200 rating points',
  finer: 'Grouped every 100 rating points',
  five: 'Merged into 5 coarse tiers',
  three: 'Merged into 3 overview tiers',
};

export function getSchemeLabel(platform: Platform, scheme: DifficultyScheme, locale: Locale): string {
  if (locale === 'zh-CN') return scheme.label;
  if (platform === 'luogu' && scheme.key === 'official') return '8 tiers';
  if (!hasNumericDifficulty(platform) && platform !== 'luogu') return 'Official';
  return SCHEME_EN_LABEL[scheme.key] || scheme.label;
}

export function getSchemeNote(scheme: DifficultyScheme, locale: Locale): string {
  return locale === 'zh-CN' ? scheme.note : (SCHEME_EN_NOTE[scheme.key] || scheme.note);
}

/** Display translation for backend Luogu difficulty labels while keeping raw keys intact for matching */
const LUOGU_LABEL_EN: Record<string, string> = {
  '入门': 'Intro',
  '暂无评定': 'Unrated',
  '未知/特殊': 'Unknown',
  '普及-': 'Basic-',
  '普及/提高-': 'Basic/Med-',
  '普及+/提高': 'Basic+/Med',
  '提高+/省选-': 'Med+/Prov-',
  '省选/NOI-': 'Prov/NOI-',
  'NOI/NOI+/CTSC': 'NOI/CTSC',
  '普及~提高': 'Basic–Med',
  '提高~省选': 'Med–Prov',
  '省选~NOI+': 'Prov–NOI+',
  '入门~普及': 'Intro–Basic',
  '提高': 'Med',
};

export function formatDifficultyLabel(label: string, locale: Locale): string {
  if (locale === 'zh-CN') return label;
  return LUOGU_LABEL_EN[label] || label;
}

/**
 * 洛谷难度等级（API difficulty 1..7）→ CF/CP 等效参考分映射（与 server/store.mjs LUOGU_DIFFICULTY_SCORE 保持一致）。
 * 暂无评定（0）不参与平均难度计算。
 */
export const LUOGU_DIFFICULTY_SCORE: Record<number, number> = {
  1: 600,
  2: 900,
  3: 1200,
  4: 1600,
  5: 2000,
  6: 2400,
  7: 2900,
};

export function getLuoguScoreFormula(locale: Locale, scope: 'range' | 'lifetime' = 'range'): string {
  if (locale === 'zh-CN') {
    const scopeText = scope === 'lifetime' ? '生涯已通过题库' : '当前区间已通过题目';
    return `洛谷难度折算分（${scopeText}）：入门 600 · 普及- 900 · 普及/提高- 1200 · 普及+/提高 1600 · 提高+/省选- 2000 · 省选/NOI- 2400 · NOI/CTSC 2900（暂无评定不计）`;
  }
  const scopeText = scope === 'lifetime' ? 'lifetime passed list' : 'accepted problems in range';
  return `Luogu estimated rating (${scopeText}): Intro 600 · Basic- 900 · Basic/Med- 1200 · Basic+/Med 1600 · Med+/Prov- 2000 · Prov/NOI- 2400 · NOI/CTSC 2900 (Unrated excluded)`;
}

/**
 * 各平台难度分档语义色（单源，亮/暗主题通过 CSS token 自动适配）：
 * - 洛谷：官方红/橙/黄/绿/蓝/紫/黑/灰
 * - 数值评分平台（CF / AtCoder / 牛客）：按分数段映射灰/棕/绿/青/蓝/黄/橙/红
 * - 其他标签平台：按档位循环色板区分相邻分档
 */
const LUOGU_TIER_COLORS: Record<string, string> = {
  '入门': 'var(--lg-red)',
  '普及-': 'var(--lg-orange)',
  '普及/提高-': 'var(--lg-yellow)',
  '普及+/提高': 'var(--lg-green)',
  '提高+/省选-': 'var(--lg-blue)',
  '省选/NOI-': 'var(--lg-purple)',
  'NOI/NOI+/CTSC': 'var(--lg-black)',
  '未知/特殊': 'var(--lg-gray)',
  '暂无评定': 'var(--lg-gray)',
  // 合并 5 档 / 3 档语义色
  '普及~提高': 'var(--lg-yellow)',
  '提高~省选': 'var(--lg-blue)',
  '省选~NOI+': 'var(--lg-purple)',
  '入门~普及': 'var(--lg-orange)',
  '提高': 'var(--lg-green)',
};

const LUOGU_ORDER_COLORS: string[] = [
  'var(--lg-gray)',
  'var(--lg-red)',
  'var(--lg-orange)',
  'var(--lg-yellow)',
  'var(--lg-green)',
  'var(--lg-blue)',
  'var(--lg-purple)',
  'var(--lg-black)',
];

const FALLBACK_BAND_COLORS: string[] = [
  'var(--atc-gray)',
  'var(--atc-green)',
  'var(--atc-cyan)',
  'var(--atc-blue)',
  'var(--atc-yellow)',
  'var(--atc-orange)',
  'var(--atc-red)',
];

export function difficultyBandColor(platform: Platform, order: number, label: string, index = 0): string {
  if (platform === 'luogu') {
    return LUOGU_TIER_COLORS[label] ?? LUOGU_ORDER_COLORS[order] ?? 'var(--lg-gray)';
  }
  if (hasNumericDifficulty(platform)) {
    const score = Number(order);
    if (!Number.isFinite(score)) return 'var(--atc-gray)';
    if (score < 400) return 'var(--atc-gray)';
    if (score < 800) return 'var(--atc-brown)';
    if (score < 1200) return 'var(--atc-green)';
    if (score < 1600) return 'var(--atc-cyan)';
    if (score < 2000) return 'var(--atc-blue)';
    if (score < 2400) return 'var(--atc-yellow)';
    if (score < 2800) return 'var(--atc-orange)';
    return 'var(--atc-red)';
  }
  if (platform === 'leetcode') {
    const key = label.toLowerCase();
    if (key.includes('easy') || key.includes('简单')) return 'var(--lg-green)';
    if (key.includes('med') || key.includes('中等')) return 'var(--lg-yellow)';
    if (key.includes('hard') || key.includes('困难')) return 'var(--lg-red)';
  }
  return FALLBACK_BAND_COLORS[index % FALLBACK_BAND_COLORS.length];
}

export const SCHEMES_BY_PLATFORM: Record<Platform, DifficultyScheme[]> = {
  codeforces: NUMERIC_SCHEMES,
  atcoder: NUMERIC_SCHEMES,
  luogu: LUOGU_SCHEMES,
  nowcoder: NUMERIC_SCHEMES,
  qoj: LABEL_ONLY_SCHEMES,
  leetcode: LABEL_ONLY_SCHEMES,
};

export const schemesOf = (platform: Platform): DifficultyScheme[] => SCHEMES_BY_PLATFORM[platform] ?? LABEL_ONLY_SCHEMES;
export const defaultScheme = (platform: Platform): SchemeKey => schemesOf(platform)[0].key;
export const schemeOf = (platform: Platform, key: SchemeKey): DifficultyScheme =>
  schemesOf(platform).find((s) => s.key === key) ?? schemesOf(platform)[0];
export const hasSchemeChoice = (platform: Platform) => schemesOf(platform).length > 1;
export const hasNumericDifficulty = (platform: Platform) =>
  platform === 'codeforces' || platform === 'atcoder' || platform === 'nowcoder';

export function bucketOf(value: number, step: number): { order: number; label: string } {
  const safe = Number.isFinite(value) ? value : 0;
  const order = Math.floor(Math.max(0, safe) / step) * step;
  return { order, label: `${order}–${order + step - 1}` };
}

/** Raw backend Luogu label matching (decoupled from UI display language) */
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

export function applyScheme(platform: Platform, rows: BucketRow[], key: SchemeKey): BucketRow[] {
  const scheme = schemeOf(platform, key);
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
