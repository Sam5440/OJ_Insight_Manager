// 平台等级色标（后端与前端共用的唯一来源）。
// AtCoder 的分数字面值没有颜色语义，用户看到「2600」时无法判断水平；
// 官方按 rating 段位着色（灰/茶/绿/水/蓝/黄/橙/红），这里给出同样的阈值与色值，
// 前端 `src/lib/platforms.ts` 使用相同的表，避免两边各写一份。

/** AtCoder rating 段位：min 为该色起点（含），直到下一档 min。 */
export const ATCODER_RATING_BANDS = [
  { key: 'gray',min: 1, max: 399, color: '#808080', label: '灰' },
  { key: 'brown', min: 400, max: 799, color: '#804000', label: '茶' },
  { key: 'green', min: 800, max: 1199, color: '#008000', label: '绿' },
  { key: 'cyan', min: 1200, max: 1599, color: '#00c0c0', label: '水' },
  { key: 'blue', min: 1600, max: 1999, color: '#0000ff', label: '蓝' },
  { key: 'yellow', min: 2000, max: 2399, color: '#c0c000', label: '黄' },
  { key: 'orange', min: 2400, max: 2799, color: '#ff8000', label: '橙' },
  { key: 'red', min: 2800, max: null, color: '#ff0000', label: '红' },
];

/**
 * 返回 rating 对应的段位信息；rating 为 null / 非数字 / 未定级（<=0）时返回 null。
 * 未定级用「无数值」表达，而不是硬塞灰色——否则 0 分和 399 分看起来一样。
 */
export function atcoderRatingColor(rating) {
  const value = Number(rating);
  if (!Number.isFinite(value) || value <= 0) return null;
  const band = ATCODER_RATING_BANDS.find((b) => value >= b.min && (b.max == null || value <= b.max));
  return band ? { key: band.key, color: band.color, label: band.label } : null;
}
