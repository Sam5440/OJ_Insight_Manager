/**
 * 统计图表显示辅助：当序列开头连续多天都是 0 时，把它们合并为单个点，
 * 避免全量区间（如「总计」）在图表前段出现超长空白。
 * 合并点沿用最后一个 0 日期，并通过 mergedStart 标记被合并区间的起始日期。
 */
export function mergeLeadingZeroPoints<T extends { day: string }>(
  points: T[],
  isZero: (point: T) => boolean,
): Array<T & { mergedStart?: string }> {
  let end = 0;
  while (end < points.length && isZero(points[end])) end += 1;
  if (end <= 1) return points;
  const merged = { ...points[end - 1], mergedStart: points[0].day };
  return [merged, ...points.slice(end)];
}
