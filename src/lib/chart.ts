/**
 * 统计图表显示辅助：当序列开头连续多天都是 0 时，把它们合并为单个点，
 * 避免全量区间（如「总计」）在图表前段出现超长空白。
 * 合并点保留被合并区间最后一个日期（最接近首个非零点），并用 merged 标记。
 */
export function mergeLeadingZeroPoints<T extends { day: string }>(
  points: T[],
  isZero: (point: T) => boolean,
): Array<T & { merged?: boolean }> {
  let end = 0;
  while (end < points.length && isZero(points[end])) end += 1;
  if (end <= 1) return points;
  const merged = { ...points[end - 1], merged: true };
  return [merged, ...points.slice(end)];
}
