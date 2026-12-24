import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Badge,
  Card,
  CardHeader,
  CardTitleGroup,
  EmptyState,
  Input,
  Segmented,
  Skeleton,
  TrendingUpIcon,
} from '@/components/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { getPlatformName, PLATFORM_META, PLATFORM_ORDER } from '@/lib/platforms';
import { addDays } from '@/lib/range';
import { cn } from '@/lib/utils';
import type { DifficultyTrendData, DifficultyTrendItem, DifficultyTrendPlatform, Platform } from '@/types';

type Granularity = 'week' | 'month';
type DiffMetric = 'max' | 'avg' | 'trimmed';
type TrimRule = 'q1' | 'median' | 'custom';
type Scope = 'all' | 'range';

interface BucketPoint {
  bucketKey: string;
  bucketIndex: number;
  count: number;
  max: number;
  maxLabel: string;
  maxProblemId: string;
  avg: number;
  trimmed: number | null;
  trimmedCount: number;
}

interface ComputedSeries {
  platform: Platform;
  color: string;
  inkColor: string;
  totalProblems: number;
  overallMax: number;
  overallAvg: number;
  overallTrimmed: number | null;
  overallTrimmedCount: number;
  cutoff: number;
  strictCutoff: boolean;
  isEstimated: boolean;
  points: BucketPoint[];
  pointMap: Map<string, BucketPoint>;
  trendLine: { x1: number; y1: number; x2: number; y2: number; delta: number } | null;
}

/** High-contrast categorical series colors (uses existing tokens so CF & Luogu never blend) */
const TREND_SERIES_COLOR: Record<Platform, string> = {
  codeforces: 'var(--oj-codeforces)',
  atcoder: 'var(--oj-atcoder)',
  luogu: 'var(--lg-purple)',
  nowcoder: 'var(--oj-nowcoder)',
  qoj: 'var(--oj-qoj)',
  leetcode: 'var(--oj-leetcode)',
};

function weekMonday(day: string): string {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((dow + 6) % 7));
}

function bucketKeyFor(day: string, granularity: Granularity): string {
  return granularity === 'month' ? day.slice(0, 7) : weekMonday(day);
}

function buildBucketAxis(minDay: string, maxDay: string, granularity: Granularity): string[] {
  const out: string[] = [];
  if (granularity === 'month') {
    let y = Number(minDay.slice(0, 4));
    let m = Number(minDay.slice(5, 7));
    const endYm = maxDay.slice(0, 7);
    let guard = 0;
    while (guard++ < 240) {
      const ym = `${y}-${String(m).padStart(2, '0')}`;
      out.push(ym);
      if (ym >= endYm) break;
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
    return out;
  }
  let cur = weekMonday(minDay);
  const end = weekMonday(maxDay);
  let guard = 0;
  while (cur <= end && guard++ < 400) {
    out.push(cur);
    cur = addDays(cur, 7);
  }
  return out;
}

function computeCutoff(
  items: DifficultyTrendItem[],
  rule: TrimRule,
  customThreshold?: number,
): { cutoff: number; strict: boolean } {
  if (!items.length) return { cutoff: 0, strict: false };
  const sorted = items.map((x) => x.score).sort((a, b) => a - b);
  const minVal = sorted[0];
  if (rule === 'custom' && customThreshold != null && Number.isFinite(customThreshold)) {
    return { cutoff: Math.round(customThreshold), strict: false };
  }
  const q = rule === 'median' ? 0.5 : 0.25;
  const pctVal = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
  if (pctVal === minVal && sorted.some((v) => v > minVal)) {
    return { cutoff: pctVal, strict: true };
  }
  return { cutoff: pctVal, strict: false };
}

function metricValueOf(point: BucketPoint, metric: DiffMetric): number | null {
  if (metric === 'max') return point.max;
  if (metric === 'avg') return point.avg;
  return point.trimmed;
}

function linearRegression(pairs: Array<{ x: number; y: number }>): { x1: number; y1: number; x2: number; y2: number; delta: number } | null {
  if (pairs.length < 2) return null;
  const n = pairs.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (const p of pairs) {
    sumX += p.x;
    sumY += p.y;
    sumXY += p.x * p.y;
    sumXX += p.x * p.x;
  }
  const denom = n * sumXX - sumX * sumX;
  if (Math.abs(denom) < 1e-9) return null;
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  const x1 = pairs[0].x;
  const x2 = pairs[pairs.length - 1].x;
  const y1 = slope * x1 + intercept;
  const y2 = slope * x2 + intercept;
  return { x1, y1, x2, y2, delta: Math.round(y2 - y1) };
}

function niceTicks(rawMin: number, rawMax: number, count = 5): { min: number; max: number; ticks: number[] } {
  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
    return { min: 0, max: 1200, ticks: [0, 400, 800, 1200] };
  }
  const span = Math.max(100, rawMax - rawMin);
  const roughStep = span / Math.max(2, count - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;
  const niceMult = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = Math.max(50, niceMult * mag);
  const lo = Math.floor((rawMin - span * 0.08) / step) * step;
  const min = rawMin >= 0 ? Math.max(0, lo) : lo;
  const max = Math.ceil((rawMax + span * 0.08) / step) * step;
  const ticks: number[] = [];
  for (let v = min; v <= max + step * 0.01; v += step) {
    ticks.push(Math.round(v));
  }
  return { min, max, ticks };
}

function formatBucketLabel(key: string, granularity: Granularity): string {
  return granularity === 'month' ? key : key.slice(5);
}

function formatBucketTooltipTitle(key: string, granularity: Granularity): string {
  if (granularity === 'month') return key;
  return `${key} ~ ${addDays(key, 6)}`;
}

export default function DifficultyTrendPanel({
  userId,
  lockPlatform,
  rangeStart,
  rangeEnd,
}: {
  userId: string;
  lockPlatform?: Platform | null;
  rangeStart: string;
  rangeEnd: string;
}) {
  const { t, locale, formatNumber } = useI18n();
  const [granularity, setGranularity] = useState<Granularity>('week');
  const [scope, setScope] = useState<Scope>('all');
  const [metric, setMetric] = useState<DiffMetric>('avg');
  const [trimRule, setTrimRule] = useState<TrimRule>('q1');
  const [showTrendLine, setShowTrendLine] = useState(true);
  const [customCutoffs, setCustomCutoffs] = useState<Partial<Record<Platform, string>>>({});
  const [hiddenPlatforms, setHiddenPlatforms] = useState<Set<Platform>>(() => new Set());
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const [data, setData] = useState<DifficultyTrendData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const seqRef = useRef(0);

  const chartBoxRef = useRef<HTMLDivElement | null>(null);
  const [chartWidth, setChartWidth] = useState(760);

  useEffect(() => {
    const el = chartBoxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && w > 0) setChartWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [data]);

  const effectiveStart = scope === 'range' ? rangeStart : null;
  const effectiveEnd = scope === 'range' ? rangeEnd : null;

  useEffect(() => {
    if (!userId) {
      setData(null);
      return;
    }
    const seq = ++seqRef.current;
    setLoading(true);
    setError('');
    setHoverIdx(null);
    api.difficultyTrend(userId, {
      platform: lockPlatform || null,
      start: effectiveStart,
      end: effectiveEnd,
    })
      .then((res) => {
        if (seqRef.current === seq) setData(res);
      })
      .catch((e) => {
        if (seqRef.current === seq) setError(String((e as Error)?.message || e));
      })
      .finally(() => {
        if (seqRef.current === seq) setLoading(false);
      });
  }, [userId, lockPlatform, effectiveStart, effectiveEnd]);

  // Seed sensible custom thresholds when switching to custom mode
  const seedCustomCutoffs = () => {
    if (!data) return;
    setCustomCutoffs((prev) => {
      const next = { ...prev };
      for (const p of data.platforms) {
        if (next[p.platform] != null && next[p.platform] !== '') continue;
        const { cutoff, strict } = computeCutoff(p.items, 'q1');
        const effective = strict
          ? (p.items.map((i) => i.score).filter((v) => v > cutoff).sort((a, b) => a - b)[0] ?? cutoff)
          : cutoff;
        next[p.platform] = String(effective);
      }
      return next;
    });
  };

  const orderedPlatforms: DifficultyTrendPlatform[] = useMemo(() => {
    if (!data) return [];
    const map = new Map(data.platforms.map((p) => [p.platform, p]));
    return PLATFORM_ORDER.map((p) => map.get(p)).filter((x): x is DifficultyTrendPlatform => !!x && x.items.length > 0);
  }, [data]);

  const bucketAxis = useMemo(() => {
    let minDay = '9999-99-99';
    let maxDay = '0000-00-00';
    for (const p of orderedPlatforms) {
      for (const item of p.items) {
        if (item.day < minDay) minDay = item.day;
        if (item.day > maxDay) maxDay = item.day;
      }
    }
    if (minDay > maxDay) return [];
    return buildBucketAxis(minDay, maxDay, granularity);
  }, [orderedPlatforms, granularity]);

  const allSeries: ComputedSeries[] = useMemo(() => {
    if (!bucketAxis.length) return [];
    const idxMap = new Map(bucketAxis.map((k, i) => [k, i]));
    return orderedPlatforms.map((pData) => {
      const rawCustom = customCutoffs[pData.platform];
      const customNum = rawCustom != null && rawCustom.trim() !== '' && Number.isFinite(Number(rawCustom))
        ? Number(rawCustom)
        : undefined;
      const { cutoff, strict } = computeCutoff(pData.items, trimRule, customNum);
      const passesTrim = (score: number) => (strict ? score > cutoff : score >= cutoff);

      const effectiveMinKept = pData.items
        .map((x) => x.score)
        .filter(passesTrim)
        .sort((a, b) => a - b)[0];

      const buckets = new Map<string, DifficultyTrendItem[]>();
      let overallTrimSum = 0;
      let overallTrimCount = 0;
      for (const item of pData.items) {
        const key = bucketKeyFor(item.day, granularity);
        let list = buckets.get(key);
        if (!list) {
          list = [];
          buckets.set(key, list);
        }
        list.push(item);
        if (passesTrim(item.score)) {
          overallTrimSum += item.score;
          overallTrimCount += 1;
        }
      }

      const points: BucketPoint[] = [];
      const pointMap = new Map<string, BucketPoint>();
      for (const [key, list] of buckets.entries()) {
        const bucketIndex = idxMap.get(key);
        if (bucketIndex === undefined) continue;
        let maxItem = list[0];
        let sum = 0;
        let trimSum = 0;
        let trimCount = 0;
        for (const it of list) {
          sum += it.score;
          if (it.score > maxItem.score) maxItem = it;
          if (passesTrim(it.score)) {
            trimSum += it.score;
            trimCount += 1;
          }
        }
        const pt: BucketPoint = {
          bucketKey: key,
          bucketIndex,
          count: list.length,
          max: maxItem.score,
          maxLabel: maxItem.label,
          maxProblemId: maxItem.problem_id,
          avg: Math.round(sum / list.length),
          trimmed: trimCount ? Math.round(trimSum / trimCount) : null,
          trimmedCount: trimCount,
        };
        points.push(pt);
        pointMap.set(key, pt);
      }
      points.sort((a, b) => a.bucketIndex - b.bucketIndex);

      const regressionPairs = points
        .map((pt) => {
          const y = metricValueOf(pt, metric);
          return y == null ? null : { x: pt.bucketIndex, y };
        })
        .filter((x): x is { x: number; y: number } => x !== null);

      return {
        platform: pData.platform,
        color: TREND_SERIES_COLOR[pData.platform],
        inkColor: PLATFORM_META[pData.platform].inkVar,
        totalProblems: pData.total_problems,
        overallMax: pData.max_score,
        overallAvg: pData.avg_score,
        overallTrimmed: overallTrimCount ? Math.round(overallTrimSum / overallTrimCount) : null,
        overallTrimmedCount: overallTrimCount,
        cutoff: effectiveMinKept ?? cutoff,
        strictCutoff: strict,
        isEstimated: pData.is_estimated,
        points,
        pointMap,
        trendLine: linearRegression(regressionPairs),
      };
    });
  }, [orderedPlatforms, bucketAxis, granularity, metric, trimRule, customCutoffs]);

  const visibleSeries = useMemo(() => {
    if (lockPlatform) return allSeries;
    return allSeries.filter((s) => !hiddenPlatforms.has(s.platform));
  }, [allSeries, hiddenPlatforms, lockPlatform]);

  const togglePlatform = (p: Platform) => {
    if (lockPlatform) return;
    setHiddenPlatforms((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  };

  // SVG layout metrics (responsive via ResizeObserver, crisp 1:1 text & circles)
  const W = Math.max(280, chartWidth);
  const H = W < 460 ? 236 : 292;
  const PAD_L = W < 460 ? 40 : 48;
  const PAD_R = W < 460 ? 12 : 20;
  const PAD_T = 18;
  const PAD_B = 34;
  const plotW = Math.max(80, W - PAD_L - PAD_R);
  const plotH = Math.max(80, H - PAD_T - PAD_B);

  const { yMin, yMax, ticks } = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const s of visibleSeries) {
      for (const pt of s.points) {
        const v = metricValueOf(pt, metric);
        if (v == null) continue;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (showTrendLine && s.trendLine) {
        lo = Math.min(lo, s.trendLine.y1, s.trendLine.y2);
        hi = Math.max(hi, s.trendLine.y1, s.trendLine.y2);
      }
    }
    const nice = niceTicks(lo, hi, W < 460 ? 4 : 5);
    return { yMin: nice.min, yMax: nice.max, ticks: nice.ticks };
  }, [visibleSeries, metric, showTrendLine, W]);

  const xOf = (idx: number) =>
    bucketAxis.length <= 1
      ? PAD_L + plotW / 2
      : PAD_L + (idx / (bucketAxis.length - 1)) * plotW;

  const yOf = (val: number) =>
    PAD_T + (1 - (val - yMin) / Math.max(1, yMax - yMin)) * plotH;

  const xTicks = useMemo(() => {
    const n = bucketAxis.length;
    if (!n) return [];
    const maxLabels = W < 420 ? 4 : W < 680 ? 6 : 10;
    if (n <= maxLabels) return bucketAxis.map((k, i) => ({ key: k, i }));
    const step = Math.ceil((n - 1) / (maxLabels - 1));
    const out: Array<{ key: string; i: number }> = [];
    for (let i = 0; i < n; i += step) out.push({ key: bucketAxis[i], i });
    if (out[out.length - 1].i !== n - 1) out.push({ key: bucketAxis[n - 1], i: n - 1 });
    return out;
  }, [bucketAxis, W]);

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!bucketAxis.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    const clamped = Math.max(PAD_L, Math.min(PAD_L + plotW, relX));
    const ratio = bucketAxis.length <= 1 ? 0 : (clamped - PAD_L) / plotW;
    const rawIdx = Math.round(ratio * Math.max(0, bucketAxis.length - 1));
    // Snap to nearest bucket that has at least one visible point
    let bestIdx = rawIdx;
    let bestDist = Infinity;
    for (const s of visibleSeries) {
      for (const pt of s.points) {
        if (metricValueOf(pt, metric) == null) continue;
        const dist = Math.abs(pt.bucketIndex - rawIdx);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = pt.bucketIndex;
        }
      }
    }
    setHoverIdx(bestDist < Infinity ? bestIdx : rawIdx);
  };

  const hoveredKey = hoverIdx != null && hoverIdx >= 0 && hoverIdx < bucketAxis.length ? bucketAxis[hoverIdx] : null;
  const tooltipItems = useMemo(() => {
    if (!hoveredKey) return [];
    return visibleSeries
      .map((s) => ({ series: s, point: s.pointMap.get(hoveredKey) || null }))
      .filter((x): x is { series: ComputedSeries; point: BucketPoint } => x.point !== null);
  }, [hoveredKey, visibleSeries]);

  const hasLuogu = orderedPlatforms.some((p) => p.platform === 'luogu');
  const activeMetricLabel = metric === 'max'
    ? t('dash.diffTrend.max')
    : metric === 'trimmed'
      ? t('dash.diffTrend.trimmed')
      : t('dash.diffTrend.avg');

  const summaryGridCls =
    visibleSeries.length === 1
      ? 'grid-cols-1'
      : visibleSeries.length === 2
        ? 'grid-cols-1 md:grid-cols-2'
        : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3';

  return (
    <Card>
      <CardHeader>
        <CardTitleGroup
          eyebrow={t('dash.diffTrend.eyebrow')}
          title={t('dash.diffTrend.title')}
          description={t('dash.diffTrend.desc')}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            size="sm"
            ariaLabel={t('dash.diffTrend.granularity')}
            value={granularity}
            onValueChange={(v) => { setGranularity(v as Granularity); setHoverIdx(null); }}
            options={[
              { value: 'week', label: t('dash.diffTrend.byWeek') },
              { value: 'month', label: t('dash.diffTrend.byMonth') },
            ]}
          />
          <Segmented
            size="sm"
            ariaLabel={t('dash.timeRange')}
            value={scope}
            onValueChange={(v) => { setScope(v === 'range' ? 'range' : 'all'); setHoverIdx(null); }}
            options={[
              { value: 'all', label: t('dash.scopeAllTime') },
              { value: 'range', label: t('dash.scopeCurrentRange') },
            ]}
          />
        </div>
      </CardHeader>

      <div className="flex flex-col gap-3 border-t border-border-soft pt-3">
        {/* Metric + Trim + Trendline controls */}
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            size="sm"
            ariaLabel={t('dash.diffTrend.metric')}
            value={metric}
            onValueChange={(v) => setMetric(v as DiffMetric)}
            options={[
              { value: 'max', label: t('dash.diffTrend.max') },
              { value: 'avg', label: t('dash.diffTrend.avg') },
              { value: 'trimmed', label: t('dash.diffTrend.trimmed') },
            ]}
          />

          {metric === 'trimmed' && (
            <Segmented
              size="sm"
              ariaLabel={t('dash.diffTrend.trimRule')}
              value={trimRule}
              onValueChange={(v) => {
                const next = v as TrimRule;
                if (next === 'custom') seedCustomCutoffs();
                setTrimRule(next);
              }}
              options={[
                { value: 'q1', label: t('dash.diffTrend.trimQ1') },
                { value: 'median', label: t('dash.diffTrend.trimMedian') },
                { value: 'custom', label: t('dash.diffTrend.trimCustom') },
              ]}
            />
          )}

          <button
            type="button"
            aria-pressed={showTrendLine}
            onClick={() => setShowTrendLine((v) => !v)}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 text-xs font-medium transition-colors cursor-pointer select-none',
              showTrendLine
                ? 'border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok)]'
                : 'border-border bg-card text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
            )}
          >
            <TrendingUpIcon size={14} trigger="none" />
            <span>{t('dash.diffTrend.trendLine')}</span>
          </button>
        </div>

        {/* Custom threshold inputs when metric=trimmed & trimRule=custom */}
        {metric === 'trimmed' && trimRule === 'custom' && orderedPlatforms.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-sm)] border border-border-soft bg-surface/60 px-3 py-2">
            {orderedPlatforms.map((p) => (
              <label key={p.platform} className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                <span className="oj-dot" style={{ background: TREND_SERIES_COLOR[p.platform] }} />
                <span className="font-medium text-foreground">{getPlatformName(p.platform, locale)}</span>
                <span className="font-mono text-[0.6875rem] text-subtle">≥</span>
                <Input
                  type="number"
                  step={50}
                  aria-label={t('dash.diffTrend.thresholdLabel', { platform: getPlatformName(p.platform, locale) })}
                  value={customCutoffs[p.platform] ?? ''}
                  onChange={(e) => setCustomCutoffs((prev) => ({ ...prev, [p.platform]: e.target.value }))}
                  className="h-7 w-20 px-2 font-mono text-xs tabular-nums"
                />
              </label>
            ))}
          </div>
        )}

        {/* Platform toggle chips with trend delta */}
        {allSeries.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {allSeries.map((s) => {
              const hidden = !lockPlatform && hiddenPlatforms.has(s.platform);
              const delta = s.trendLine?.delta ?? null;
              return (
                <button
                  key={s.platform}
                  type="button"
                  disabled={!!lockPlatform}
                  aria-pressed={!hidden}
                  onClick={() => togglePlatform(s.platform)}
                  className={cn(
                    'inline-flex h-8 items-center gap-2 rounded-full border px-3 text-xs transition-all select-none',
                    !lockPlatform && 'cursor-pointer',
                    hidden
                      ? 'border-border-soft bg-secondary/40 text-subtle opacity-60 hover:opacity-100'
                      : 'border-border bg-card text-foreground shadow-[var(--shadow-xs)] hover:bg-secondary/50',
                  )}
                >
                  <span
                    className="oj-dot"
                    style={{ background: hidden ? 'var(--line-strong)' : s.color }}
                    aria-hidden="true"
                  />
                  <span className="font-medium">{getPlatformName(s.platform, locale)}</span>
                  {metric === 'trimmed' && (
                    <span className="font-mono text-[0.6875rem] text-subtle tabular-nums">
                      {t('dash.diffTrend.cutoffHint', { v: s.cutoff })}
                    </span>
                  )}
                  {showTrendLine && delta != null && !hidden && (
                    <span
                      className={cn(
                        'font-mono text-[0.6875rem] font-semibold tabular-nums',
                        delta > 0 ? 'text-[var(--ok)]' : delta < 0 ? 'text-[var(--bad)]' : 'text-subtle',
                      )}
                    >
                      {delta > 0 ? `↗ +${delta}` : delta < 0 ? `↘ ${delta}` : `→ ${t('dash.diffTrend.flat')}`}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {error && <EmptyState icon="alert" size="sm" title={error} />}

        {loading && !data ? (
          <Skeleton className="h-[260px] w-full rounded-[var(--radius-md)]" />
        ) : !orderedPlatforms.length ? (
          <EmptyState icon="chart" size="sm" title={t('dash.diffTrend.empty')} />
        ) : !visibleSeries.length ? (
          <EmptyState icon="chart" size="sm" title={t('dash.diffTrend.noPlatformSelected')} />
        ) : (
          <>
            <div
              ref={chartBoxRef}
              className="relative w-full min-w-0 rounded-[var(--radius-md)] border border-border-soft bg-surface/40 p-2 sm:p-3"
              onMouseLeave={() => setHoverIdx(null)}
            >
              <svg
                width={W}
                height={H}
                viewBox={`0 0 ${W} ${H}`}
                className="block w-full max-w-full overflow-visible select-none touch-pan-y"
                role="img"
                aria-label={`${t('dash.diffTrend.title')} - ${activeMetricLabel}`}
                onPointerMove={handlePointerMove}
                onPointerDown={handlePointerMove}
              >
                <defs>
                  {visibleSeries.length === 1 && (
                    <linearGradient id={`diff-area-${visibleSeries[0].platform}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={visibleSeries[0].color} stopOpacity={0.18} />
                      <stop offset="100%" stopColor={visibleSeries[0].color} stopOpacity={0.01} />
                    </linearGradient>
                  )}
                </defs>

                {/* Horizontal gridlines & Y-axis labels */}
                {ticks.map((tick) => {
                  const y = yOf(tick);
                  return (
                    <g key={tick}>
                      <line
                        x1={PAD_L}
                        x2={PAD_L + plotW}
                        y1={y}
                        y2={y}
                        stroke="var(--line-soft)"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={PAD_L - 8}
                        y={y + 3.5}
                        textAnchor="end"
                        fill="var(--faint)"
                        className="font-mono text-[10px] tabular-nums"
                      >
                        {tick}
                      </text>
                    </g>
                  );
                })}

                {/* X-axis labels */}
                {xTicks.map(({ key, i }) => (
                  <text
                    key={key}
                    x={xOf(i)}
                    y={H - 10}
                    textAnchor={i === 0 ? 'start' : i === bucketAxis.length - 1 ? 'end' : 'middle'}
                    fill="var(--faint)"
                    className="font-mono text-[10px] tabular-nums"
                  >
                    {formatBucketLabel(key, granularity)}
                  </text>
                ))}

                {/* Hovered vertical crosshair */}
                {hoverIdx != null && (
                  <line
                    x1={xOf(hoverIdx)}
                    x2={xOf(hoverIdx)}
                    y1={PAD_T}
                    y2={PAD_T + plotH}
                    stroke="var(--line-strong)"
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                )}

                {/* Single-platform subtle area fill */}
                {visibleSeries.length === 1 && (() => {
                  const s = visibleSeries[0];
                  const active = s.points
                    .map((pt) => ({ x: xOf(pt.bucketIndex), y: metricValueOf(pt, metric) }))
                    .filter((p): p is { x: number; y: number } => p.y != null);
                  if (active.length < 2) return null;
                  const baseY = PAD_T + plotH;
                  const d = [
                    `M ${active[0].x} ${baseY}`,
                    ...active.map((p) => `L ${p.x} ${yOf(p.y)}`),
                    `L ${active[active.length - 1].x} ${baseY}`,
                    'Z',
                  ].join(' ');
                  return <path d={d} fill={`url(#diff-area-${s.platform})`} />;
                })()}

                {/* Regression trend lines (behind data lines) */}
                {showTrendLine && visibleSeries.map((s) => {
                  if (!s.trendLine) return null;
                  return (
                    <line
                      key={`trend-${s.platform}`}
                      x1={xOf(s.trendLine.x1)}
                      y1={yOf(s.trendLine.y1)}
                      x2={xOf(s.trendLine.x2)}
                      y2={yOf(s.trendLine.y2)}
                      stroke={s.color}
                      strokeWidth={1.75}
                      strokeDasharray="6 4"
                      strokeOpacity={0.55}
                      strokeLinecap="round"
                    />
                  );
                })}

                {/* Series segments (solid for consecutive buckets, dashed bridge for gaps) */}
                {visibleSeries.map((s) => {
                  const activePts = s.points
                    .map((pt) => ({ pt, val: metricValueOf(pt, metric) }))
                    .filter((x): x is { pt: BucketPoint; val: number } => x.val != null);
                  return (
                    <g key={s.platform}>
                      {activePts.slice(1).map((cur, idx) => {
                        const prev = activePts[idx];
                        const isGap = cur.pt.bucketIndex - prev.pt.bucketIndex > 1;
                        return (
                          <line
                            key={`${s.platform}-${prev.pt.bucketKey}-${cur.pt.bucketKey}`}
                            x1={xOf(prev.pt.bucketIndex)}
                            y1={yOf(prev.val)}
                            x2={xOf(cur.pt.bucketIndex)}
                            y2={yOf(cur.val)}
                            stroke={s.color}
                            strokeWidth={isGap ? 1.5 : 2.25}
                            strokeDasharray={isGap ? '2 4' : undefined}
                            strokeOpacity={isGap ? 0.65 : 0.95}
                            strokeLinecap="round"
                          />
                        );
                      })}
                      {activePts.map(({ pt, val }) => {
                        const isHover = hoverIdx === pt.bucketIndex;
                        const cx = xOf(pt.bucketIndex);
                        const cy = yOf(val);
                        const dense = activePts.length > 26;
                        return (
                          <circle
                            key={`${s.platform}-${pt.bucketKey}`}
                            cx={cx}
                            cy={cy}
                            r={isHover ? 5.5 : dense ? 2.6 : 3.4}
                            fill={s.color}
                            stroke="var(--panel)"
                            strokeWidth={isHover ? 2.2 : 1.5}
                          />
                        );
                      })}
                    </g>
                  );
                })}
              </svg>

              {/* Floating Tooltip */}
              {hoveredKey && hoverIdx != null && tooltipItems.length > 0 && (
                <div
                  className={cn(
                    'pointer-events-none absolute top-3 z-10 w-[min(280px,calc(100%-24px))] rounded-[var(--radius-md)] border border-border bg-popover/96 p-3 text-xs shadow-[var(--shadow-md)] backdrop-blur-sm',
                    hoverIdx > bucketAxis.length * 0.55 ? 'left-3' : 'right-3',
                  )}
                >
                  <div className="mb-2 flex items-center justify-between gap-2 border-b border-border-soft pb-1.5 font-mono text-[0.6875rem] font-semibold text-foreground tabular-nums">
                    <span>{formatBucketTooltipTitle(hoveredKey, granularity)}</span>
                    <span className="text-subtle">{activeMetricLabel}</span>
                  </div>
                  <div className="flex flex-col gap-2">
                    {tooltipItems.map(({ series: s, point }) => (
                      <div key={s.platform} className="flex flex-col gap-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                            <span className="oj-dot" style={{ background: s.color }} />
                            <span>{getPlatformName(s.platform, locale)}</span>
                          </span>
                          <span className="font-mono text-[0.6875rem] text-subtle tabular-nums">
                            {t('dash.diffTrend.problems', { n: formatNumber(point.count) })}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 pl-3.5 font-mono text-[0.6875rem] tabular-nums">
                          <div className={cn('flex flex-col', metric === 'max' && 'text-foreground font-semibold')}>
                            <span className="text-[0.625rem] font-normal text-subtle">{t('dash.diffTrend.tooltipMax')}</span>
                            <span title={point.maxProblemId}>
                              {formatNumber(point.max)}
                              {s.isEstimated ? ` (${point.maxLabel})` : ''}
                            </span>
                          </div>
                          <div className={cn('flex flex-col', metric === 'avg' && 'text-foreground font-semibold')}>
                            <span className="text-[0.625rem] font-normal text-subtle">{t('dash.diffTrend.tooltipAvg')}</span>
                            <span>{formatNumber(point.avg)}</span>
                          </div>
                          <div className={cn('flex flex-col', metric === 'trimmed' && 'text-foreground font-semibold')}>
                            <span className="text-[0.625rem] font-normal text-subtle">{t('dash.diffTrend.tooltipTrimmed')}</span>
                            <span>
                              {point.trimmed == null
                                ? '—'
                                : `${formatNumber(point.trimmed)} (${point.trimmedCount})`}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Per-platform summary strip */}
            <div className={cn('grid gap-3', summaryGridCls)}>
              {visibleSeries.map((s) => {
                const delta = s.trendLine?.delta ?? null;
                return (
                  <div
                    key={s.platform}
                    className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-border-soft bg-surface/50 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-2 text-xs font-semibold text-foreground">
                        <span className="oj-dot" style={{ background: s.color }} />
                        <span className="truncate">{getPlatformName(s.platform, locale)}</span>
                        {s.isEstimated && (
                          <span className="font-mono text-[0.625rem] font-normal text-subtle">*</span>
                        )}
                      </span>
                      <Badge variant="neutral" className="font-mono text-[0.6875rem] tabular-nums">
                        {t('dash.diffTrend.problems', { n: formatNumber(s.totalProblems) })}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-4 gap-2 text-[0.6875rem]">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-subtle">{t('dash.diffTrend.max')}</span>
                        <strong className={cn('font-mono text-xs tabular-nums', metric === 'max' ? 'text-foreground' : 'text-muted-foreground')}>
                          {formatNumber(s.overallMax)}
                        </strong>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-subtle">{t('dash.diffTrend.avg')}</span>
                        <strong className={cn('font-mono text-xs tabular-nums', metric === 'avg' ? 'text-foreground' : 'text-muted-foreground')}>
                          {formatNumber(s.overallAvg)}
                        </strong>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-subtle">{t('dash.diffTrend.trimmed')}</span>
                        <strong
                          className={cn('font-mono text-xs tabular-nums', metric === 'trimmed' ? 'text-foreground' : 'text-muted-foreground')}
                          title={t('dash.diffTrend.keptCount', { kept: s.overallTrimmedCount, total: s.totalProblems })}
                        >
                          {s.overallTrimmed == null ? '—' : formatNumber(s.overallTrimmed)}
                        </strong>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-subtle">{t('dash.diffTrend.trendChange')}</span>
                        <strong
                          className={cn(
                            'font-mono text-xs tabular-nums',
                            delta == null || delta === 0 ? 'text-subtle' : delta > 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]',
                          )}
                        >
                          {delta == null ? '—' : delta > 0 ? `+${delta}` : delta < 0 ? `${delta}` : t('dash.diffTrend.flat')}
                        </strong>
                      </div>
                    </div>
                    {metric === 'trimmed' && (
                      <div className="font-mono text-[0.6875rem] text-subtle tabular-nums">
                        {t('dash.diffTrend.cutoffHint', { v: s.cutoff })} · {t('dash.diffTrend.keptCount', { kept: s.overallTrimmedCount, total: s.totalProblems })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Methodology / scheme footnote */}
            <div className="flex flex-col gap-0.5 text-[0.6875rem] leading-relaxed text-subtle">
              <span>{data?.scheme === 'native' ? t('dash.diffTrend.schemeNative') : t('dash.diffTrend.schemeClist')}</span>
              {hasLuogu && <span>* {t('dash.diffTrend.luoguNote')}</span>}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
