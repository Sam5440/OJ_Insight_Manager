import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  Badge,
  BarChartIcon,
  Button,
  Card,
  CardHeader,
  CardTitleGroup,
  CheckIcon,
  EmptyState,
  ExternalLinkIcon,
  InlineNotice,
  LayersIcon,
  LineChartIcon,
  Popover,
  PopoverContent,
  PopoverTrigger,
  RefreshIcon,
  Segmented,
  Select,
  showToast,
  Skeleton,
  UsersIcon,
} from '@/components/ui';
import { api } from '@/lib/api';
import { toDay } from '@/lib/date';
import { mergeLeadingZeroPoints } from '@/lib/chart';
import {
  applyScheme,
  applySchemeToBuckets,
  defaultScheme,
  difficultyBandColor,
  formatDifficultyLabel,
  getLuoguScoreFormula,
  getSchemeLabel,
  getSchemeNote,
  hasSchemeChoice,
  schemeOf,
  schemesOf,
  type BucketRow,
  type SchemeKey,
} from '@/lib/difficulty';
import { errText } from '@/lib/errors';
import { useI18n } from '@/lib/i18n';
import { preferredRecordUrl } from '@/lib/submissions';
import { getPlatformName, PLATFORM_META, PLATFORM_ORDER, ratingTone } from '@/lib/platforms';
import { spanLabel } from '@/lib/range';
import { SERIES_PALETTE } from '@/lib/theme';
import { cn } from '@/lib/utils';
import DrawerShell from './DrawerShell';
import { PageHeader } from './PageChrome';
import ProgressRangeControls, { type TimeFilterControls } from './ProgressRangeControls';
import { ActivityRecord } from './SubmissionPrimitives';
import type {
  BucketActivity,
  ComparePlatformSlice,
  DifficultyBucket,
  GroupInfo,
  Platform,
  PlatformCompareData,
  PlatformCompareUser,
  UserLite,
} from '@/types';

type CompareMetric = 'first_ac' | 'unique_ac' | 'accepted_submissions' | 'submission_total' | 'activity' | 'active_days' | 'avg_difficulty';
type CompareChart = 'grouped' | 'merged' | 'line';
type BarScale = 'linear' | 'log';
type BarOrder = 'name' | 'count';
const PREFS_KEY = 'oj_compare_prefs_v2';
const DEFAULT_COMPARE_PLATFORMS: Platform[] = ['codeforces', 'atcoder', 'luogu'];
const DEFAULT_DIFFICULTY_PLATFORMS: Platform[] = ['codeforces', 'atcoder', 'luogu'];
const COUNT_FALLBACK_METRICS: ReadonlySet<CompareMetric> = new Set(['first_ac', 'unique_ac', 'accepted_submissions']);
const PANEL_WIDTH = 860;
const seriesColor = (index: number) => SERIES_PALETTE[index % SERIES_PALETTE.length];

function readPrefs(): {
  platforms?: Platform[];
  diffPlatforms?: Platform[];
  schemes?: Record<string, SchemeKey>;
  barScale?: BarScale;
  barOrder?: BarOrder;
  showZero?: boolean;
  metric?: CompareMetric;
  chartType?: CompareChart;
} {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function metricInfo(
  user: PlatformCompareUser,
  platform: Platform,
  metric: CompareMetric,
): { value: number; raw: number | null; approx: boolean; estimated: boolean } {
  const slice: ComparePlatformSlice | undefined = user.by_platform?.[platform];
  if (slice) {
    const rawField = (slice as unknown as Record<string, unknown>)[metric];
    const num = rawField !== null && rawField !== undefined && rawField !== '' ? Number(rawField) : NaN;
    if (Number.isFinite(num)) {
      return {
        value: num,
        raw: num,
        approx: false,
        estimated: metric === 'avg_difficulty' && !!slice.avg_difficulty_estimated,
      };
    }
    // 仅活动量平台（洛谷 / LeetCode）：在 AC 题量口径下回退为每日活动量并标记估算 *
    if (slice.coverage === 'activity' && COUNT_FALLBACK_METRICS.has(metric)) {
      const act = Number(slice.activity) || 0;
      return { value: act, raw: act, approx: true, estimated: false };
    }
    return { value: 0, raw: null, approx: false, estimated: false };
  }
  const rawUser = (user as unknown as Record<string, unknown>)[metric];
  const num = rawUser !== null && rawUser !== undefined && rawUser !== '' ? Number(rawUser) : NaN;
  return { value: Number.isFinite(num) ? num : 0, raw: Number.isFinite(num) ? num : null, approx: false, estimated: false };
}

function metricValue(user: PlatformCompareUser, platform: Platform, metric: CompareMetric): number {
  return metricInfo(user, platform, metric).value;
}

function metricSuffix(info: { approx: boolean; estimated: boolean }): string {
  if (info.approx || info.estimated) return '*';
  return '';
}

const shortName = (name: string) => (name.length > 7 ? `${name.slice(0, 6)}…` : name);
const barName = (name: string) => (name.length > 4 ? `${name.slice(0, 3)}…` : name);

function niceScale(max: number): { top: number; ticks: number[] } {
  const raw = Math.max(1, max) / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(Math.max(1, raw))));
  const candidates = [1, 2, 5, 10].map((m) => m * pow);
  const step = Math.max(1, candidates.find((c) => c >= raw) ?? pow * 10);
  const top = Math.ceil(Math.max(1, max) / step) * step;
  const ticks: number[] = [];
  for (let v = top; v >= 0; v -= step) ticks.push(v);
  return { top, ticks };
}

function logTicks(max: number): number[] {
  const out: number[] = [];
  for (let e = 0; e < 9; e++) {
    for (const m of [1, 2, 5]) {
      const v = m * Math.pow(10, e);
      if (v > max) return out;
      out.push(v);
    }
  }
  return out;
}

function MemberPicker({
  users,
  groups,
  group,
  selected,
  colorOf,
  onGroup,
  onToggle,
  onSelect,
}: {
  users: UserLite[];
  groups: GroupInfo[];
  group: string;
  selected: string[];
  colorOf: (id: string) => string;
  onGroup: (groupId: string) => void;
  onToggle: (id: string) => void;
  onSelect: (ids: string[]) => void;
}) {
  const { t } = useI18n();
  const visible = useMemo(() => users.filter((u) => !group || u.groupId === group), [users, group]);
  const selectedVisibleCount = useMemo(
    () => visible.filter((u) => selected.includes(u.id)).length,
    [visible, selected],
  );
  return (
    <div className="flex flex-col gap-3 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <UsersIcon size={15} trigger="none" className="text-muted-foreground" />
          <strong className="text-sm font-semibold text-foreground">{t('cmp.members')}</strong>
          <Badge variant="neutral" className="font-mono tabular-nums">
            {t('cmp.selectedCount', { n: `${selectedVisibleCount}/${visible.length}` })}
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-36">
            <Select
              size="sm"
              ariaLabel={t('cmp.groupFilter')}
              value={group}
              onValueChange={(value) => {
                onGroup(value);
                const nextVisible = users.filter((u) => !value || u.groupId === value);
                const kept = selected.filter((id) => nextVisible.some((u) => u.id === id));
                // Preserve existing selection if still visible; otherwise select all in group
                onSelect(kept.length ? kept : nextVisible.map((u) => u.id));
              }}
              options={[
                { value: '', label: t('insights.allGroups') },
                ...groups.map((item) => ({ value: item.id, label: item.name })),
              ]}
            />
          </div>
          <Button variant="secondary" size="xs" onClick={() => onSelect(visible.map((u) => u.id))}>
            {t('cmp.selectAll')}
          </Button>
          <Button variant="ghost" size="xs" onClick={() => onSelect(visible.slice(0, 4).map((u) => u.id))}>
            Top 4
          </Button>
          <Button variant="ghost" size="xs" onClick={() => onSelect([])}>
            {t('cmp.clearSel')}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {visible.map((user) => {
          const active = selected.includes(user.id);
          const color = colorOf(user.id);
          return (
            <button
              key={user.id}
              type="button"
              aria-pressed={active}
              onClick={() => onToggle(user.id)}
              className={cn(
                'inline-flex h-8 items-center gap-2 rounded-full border px-3 text-xs font-medium transition-colors cursor-pointer touch-target',
                active
                  ? 'border-border-strong bg-card text-foreground shadow-[var(--shadow-xs)]'
                  : 'border-border-soft bg-surface/60 text-muted-foreground hover:bg-secondary/70 hover:text-foreground',
              )}
              style={active ? ({ borderColor: `color-mix(in srgb, ${color} 55%, var(--line))` } as CSSProperties) : undefined}
            >
              <span
                className="inline-flex h-4 w-4 items-center justify-center rounded-full border"
                style={{
                  borderColor: color,
                  backgroundColor: active ? color : 'transparent',
                  color: '#ffffff',
                }}
              >
                {active && <CheckIcon size={10} strokeWidth={3} trigger="none" />}
              </span>
              <span className="truncate">{user.name}</span>
            </button>
          );
        })}
        {!visible.length && <span className="text-xs text-subtle">{t('common.noData')}</span>}
      </div>
    </div>
  );
}

interface HoverTip { xPct: number; label: string; value: string; color: string }

function MetricChart({
  users,
  platforms,
  metric,
  chartType,
}: {
  users: PlatformCompareUser[];
  platforms: Platform[];
  metric: CompareMetric;
  chartType: CompareChart;
}) {
  const { locale, formatNumber } = useI18n();
  const [tip, setTip] = useState<HoverTip | null>(null);
  const W = PANEL_WIDTH;
  const H = 300;
  const pad = { l: 48, r: 16, t: 28, b: 56 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const effectiveChart: CompareChart = metric === 'avg_difficulty' && chartType === 'merged' ? 'grouped' : chartType;
  const valueOf = (u: PlatformCompareUser, p: Platform) => metricValue(u, p, metric);
  const { totals, max, ticks, slot, barW, showBarValue } = useMemo(() => {
    const tots = users.map((u) => platforms.reduce((sum, p) => sum + valueOf(u, p), 0));
    let rawMax = 1;
    if (effectiveChart === 'merged') {
      for (const v of tots) if (v > rawMax) rawMax = v;
    } else {
      for (const u of users) {
        for (const p of platforms) {
          const v = valueOf(u, p);
          if (v > rawMax) rawMax = v;
        }
      }
    }
    const scale = niceScale(rawMax);
    const sl = iw / Math.max(1, users.length);
    const bw = effectiveChart === 'merged'
      ? Math.min(48, sl * 0.5)
      : Math.min(44, (sl * 0.74) / Math.max(1, platforms.length));
    return {
      totals: tots,
      max: scale.top,
      ticks: scale.ticks,
      slot: sl,
      barW: bw,
      showBarValue: (sl * 0.74) / Math.max(1, platforms.length) >= 22,
    };
  }, [users, platforms, metric, effectiveChart, iw]);
  const y = (v: number) => pad.t + (1 - Math.max(0, v) / max) * ih;

  const showTip = (cxSvg: number, label: string, info: { value: number; raw: number | null; approx: boolean; estimated: boolean }, color: string) => {
    const text = info.raw == null ? '—' : `${formatNumber(info.raw)}${metricSuffix(info)}`;
    setTip({ xPct: Math.min(82, Math.max(18, (cxSvg / W) * 100)), label, value: text, color });
  };

  return (
    <div className="flex flex-col gap-3 select-none" onMouseLeave={() => setTip(null)}>
      <div className="overflow-x-auto" onScroll={() => { if (tip) setTip(null); }}>
        <div className="relative min-w-[480px] w-full">
          {tip && (
            <div
              className="pointer-events-none absolute top-0 z-10 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-[var(--radius-sm)] border border-border bg-popover px-3 py-1.5 text-xs shadow-[var(--shadow-md)]"
              style={{ left: `${tip.xPct}%` }}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: tip.color }} />
              <span className="text-muted-foreground">{tip.label}</span>
              <strong className="font-mono font-bold tabular-nums text-foreground">{tip.value}</strong>
            </div>
          )}
          <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full">
          {ticks.map((tick) => {
            const ty = y(tick);
            return (
              <g key={tick}>
                <line x1={pad.l} y1={ty} x2={W - pad.r} y2={ty} stroke="var(--line-soft)" strokeWidth="1" />
                <text x={pad.l - 8} y={ty + 4} textAnchor="end" fill="var(--faint)" fontSize="11" fontFamily="var(--font-mono)">
                  {formatNumber(tick)}
                </text>
              </g>
            );
          })}
          {users.map((user, ui) => {
            const cx = pad.l + slot * ui + slot / 2;
            const infos = platforms.map((p) => metricInfo(user, p, metric));
            return (
              <g key={user.user_id}>
                {effectiveChart === 'grouped' && infos.map((info, pi) => {
                  const p = platforms[pi];
                  const v = info.value;
                  const x = cx - (platforms.length * barW) / 2 + pi * barW;
                  const bw = Math.max(2, barW - 2);
                  const suffix = metricSuffix(info);
                  return (
                    <g key={p}>
                      <rect
                        x={x}
                        y={y(v)}
                        width={bw}
                        height={Math.max(0, pad.t + ih - y(v))}
                        fill={PLATFORM_META[p].accent}
                        fillOpacity={info.approx || info.estimated ? 0.82 : 1}
                        rx="3"
                        style={{ cursor: 'pointer' }}
                        onMouseEnter={() => showTip(x + bw / 2, `${user.user_name} · ${getPlatformName(p, locale)}`, info, PLATFORM_META[p].accent)}
                        onClick={() => showTip(x + bw / 2, `${user.user_name} · ${getPlatformName(p, locale)}`, info, PLATFORM_META[p].accent)}
                      />
                      {showBarValue && (
                        <text
                          x={x + bw / 2}
                          y={Math.max(pad.t + 10, y(v) - 4)}
                          textAnchor="middle"
                          fill={suffix ? 'var(--warn)' : 'var(--muted)'}
                          fontSize="10"
                          fontFamily="var(--font-mono)"
                        >
                          {info.raw == null ? '—' : `${formatNumber(info.raw)}${suffix}`}
                        </text>
                      )}
                    </g>
                  );
                })}
                {effectiveChart === 'merged' && (() => {
                  let base = 0;
                  return infos.map((info, pi) => {
                    const p = platforms[pi];
                    const v = info.value;
                    const y0 = y(base + v);
                    const height = Math.max(0, y(base) - y0);
                    base += v;
                    return (
                      <rect
                        key={p}
                        x={cx - barW / 2}
                        y={y0}
                        width={barW}
                        height={height}
                        fill={PLATFORM_META[p].accent}
                        fillOpacity={info.approx || info.estimated ? 0.82 : 1}
                        rx="2"
                        style={{ cursor: 'pointer' }}
                        onMouseEnter={() => showTip(cx, `${user.user_name} · ${getPlatformName(p, locale)}`, info, PLATFORM_META[p].accent)}
                        onClick={() => showTip(cx, `${user.user_name} · ${getPlatformName(p, locale)}`, info, PLATFORM_META[p].accent)}
                      />
                    );
                  });
                })()}
                <text x={cx} y={H - pad.b + 20} textAnchor="middle" fill="var(--ink-2)" fontSize="12" fontWeight="500">
                  {shortName(user.user_name)}
                </text>
                {effectiveChart === 'merged' && (
                  <text x={cx} y={Math.max(pad.t + 10, y(totals[ui]) - 6)} textAnchor="middle" fill="var(--ink)" fontSize="11" fontWeight="700" fontFamily="var(--font-mono)">
                    {formatNumber(totals[ui])}
                  </text>
                )}
              </g>
            );
          })}
          {effectiveChart === 'line' && platforms.map((p) => {
            const pts = users.map((u, ui) => `${(pad.l + slot * ui + slot / 2).toFixed(1)},${y(valueOf(u, p)).toFixed(1)}`).join(' ');
            return (
              <g key={p}>
                <polyline points={pts} fill="none" stroke={PLATFORM_META[p].accent} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                {users.map((u, ui) => {
                  const cx = pad.l + slot * ui + slot / 2;
                  const info = metricInfo(u, p, metric);
                  return (
                    <circle
                      key={u.user_id}
                      cx={cx}
                      cy={y(info.value)}
                      r="4"
                      fill={PLATFORM_META[p].accent}
                      style={{ cursor: 'pointer' }}
                      onMouseEnter={() => showTip(cx, `${u.user_name} · ${getPlatformName(p, locale)}`, info, PLATFORM_META[p].accent)}
                      onClick={() => showTip(cx, `${u.user_name} · ${getPlatformName(p, locale)}`, info, PLATFORM_META[p].accent)}
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-muted-foreground">
        {platforms.map((p) => (
          <span key={p} className="inline-flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-[3px]" style={{ background: PLATFORM_META[p].accent }} />
            <span>{getPlatformName(p, locale)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Horizontal difficulty bar chart with accessible Popover details (vibedesign No.009/No.026).
 * Uses high-contrast chip backing when label sits outside or inside short/bright bars.
 */
function DifficultyBarChart({
  platform,
  buckets,
  users,
  scale,
  order,
  showZero,
  picked,
  onPick,
  onDetail,
}: {
  platform: Platform;
  buckets: BucketRow[];
  users: PlatformCompareUser[];
  scale: BarScale;
  order: BarOrder;
  showZero: boolean;
  picked: string | null;
  onPick: (userId: string | null) => void;
  onDetail: (user: PlatformCompareUser, bucket: BucketRow) => void;
}) {
  const { t, locale, formatNumber } = useI18n();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [trackW, setTrackW] = useState(0);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const update = () => setTrackW(el.clientWidth);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const byName = (a: PlatformCompareUser, b: PlatformCompareUser) => a.user_name.localeCompare(b.user_name, locale);
  const colorMap = useMemo(() => {
    const m = new Map<string, string>();
    users.forEach((u, idx) => m.set(u.user_id, seriesColor(idx)));
    return m;
  }, [users]);
  const colorOf = (userId: string) => colorMap.get(userId) || seriesColor(0);
  const pickedVisible = !!picked && buckets.some((b) => showZero || Number(b.byUser[picked] || 0) > 0);
  const { max, scaledMax, axisTicks } = useMemo(() => {
    let m = 1;
    for (const b of buckets) {
      for (const u of users) {
        const v = Number(b.byUser[u.user_id] || 0);
        if (v > m) m = v;
      }
    }
    const sm = Math.max(1e-9, scale === 'log' ? Math.log1p(m) : m);
    const ticks = scale === 'log' ? [0, ...logTicks(m)] : niceScale(m).ticks.slice().reverse();
    return { max: m, scaledMax: sm, axisTicks: ticks };
  }, [buckets, users, scale]);
  const valueAt = (v: number) => (scale === 'log' ? Math.log1p(v) : v);
  const posOf = (v: number) => Math.min(100, (valueAt(v) / scaledMax) * 100);
  const effectiveW = trackW || 320;
  const minGapPct = Math.max(9, (34 / effectiveW) * 100);

  const tickPos: Array<{ tick: number; pct: number }> = [];
  for (const tick of axisTicks) {
    const pct = posOf(tick);
    if (tickPos.length && pct - tickPos[tickPos.length - 1].pct < minGapPct) continue;
    tickPos.push({ tick, pct });
  }
  void max;

  const renderedBuckets = buckets.map((bucket) => {
    const bars = users
      .filter((u) => showZero || Number(bucket.byUser[u.user_id] || 0) > 0)
      .sort((a, b) =>
        order === 'count'
          ? Number(bucket.byUser[b.user_id] || 0) - Number(bucket.byUser[a.user_id] || 0) || byName(a, b)
          : byName(a, b),
      );
    return { bucket, bars };
  }).filter((item) => item.bars.length > 0);

  return (
    <div className="flex flex-col gap-2 min-w-0">
      <div className="grid grid-cols-[92px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)] items-center gap-3 px-3 pb-1 text-[0.6875rem] font-mono text-subtle">
        <span className="truncate">{t('dash.difficulty')}</span>
        <div className="relative h-4">
          {tickPos.map(({ tick, pct }) => (
            <span
              key={tick}
              className="absolute top-0 -translate-x-1/2 whitespace-nowrap tabular-nums"
              style={{ left: `${pct}%` }}
            >
              {tick}
            </span>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        {renderedBuckets.map(({ bucket, bars }, gi) => {
          const displayLabel = formatDifficultyLabel(bucket.label, locale);
          const bandColor = difficultyBandColor(platform, bucket.order, bucket.label, gi);
          const washPct = gi % 2 === 0 ? 9 : 4;
          const borderPct = gi % 2 === 0 ? 32 : 20;

          return (
            <div
              key={`${bucket.order}\0${bucket.label}`}
              className="grid grid-cols-[92px_minmax(0,1fr)] sm:grid-cols-[120px_minmax(0,1fr)] items-start gap-3 rounded-[var(--radius-sm)] border border-l-4 px-3 py-2.5"
              style={{
                borderColor: `color-mix(in srgb, ${bandColor} ${borderPct}%, var(--line))`,
                borderLeftColor: bandColor,
                backgroundColor: `color-mix(in srgb, ${bandColor} ${washPct}%, var(--panel))`,
              }}
            >
              <div className="flex min-w-0 items-center gap-1.5 pt-0.5" title={displayLabel}>
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
                  style={{ backgroundColor: bandColor }}
                />
                <span className="truncate font-mono text-xs font-semibold text-foreground">
                  {displayLabel}
                </span>
              </div>
              <div className="relative flex flex-col gap-1" ref={gi === 0 ? trackRef : undefined}>
                <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                  {tickPos.map(({ tick, pct }) => (
                    <i
                      key={tick}
                      className="absolute inset-y-0 w-px"
                      style={{
                        left: `${pct}%`,
                        backgroundColor: 'color-mix(in srgb, var(--ink) 8%, transparent)',
                      }}
                    />
                  ))}
                </div>

                {bars.map((user) => {
                  const value = Number(bucket.byUser[user.user_id] || 0);
                  const pct = posOf(value);
                  const width = value > 0 ? Math.max(1.5, pct) : 0;
                  const name = barName(user.user_name);
                  const barPx = (width / 100) * effectiveW;
                  const inside = value > 0 && barPx >= 24 + String(value).length * 7 + name.length * 10;
                  const selected = picked === user.user_id;
                  const dim = pickedVisible && !selected;
                  const color = colorOf(user.user_id);

                  return (
                    <Popover key={user.user_id}>
                      <PopoverTrigger
                        nativeButton
                        onClick={() => onPick(selected ? null : user.user_id)}
                        className={cn(
                          'group relative z-10 flex h-6 w-full items-center rounded-[var(--radius-xs)] text-left transition-opacity cursor-pointer',
                          dim && 'opacity-30 hover:opacity-75',
                        )}
                      >
                        <div
                          className="h-5 rounded-[var(--radius-xs)] transition-[width] duration-[var(--dur-base)] ease-[var(--ease-out)]"
                          style={{ width: `${width}%`, backgroundColor: color }}
                        />
                        <span
                          className={cn(
                            'pointer-events-none flex items-center gap-1.5 whitespace-nowrap font-mono text-[0.6875rem] tabular-nums leading-none',
                            inside
                              ? 'absolute -translate-x-full mr-1 px-1 py-0.5 rounded-[3px] bg-black/28 text-white'
                              : 'pl-2 text-foreground',
                          )}
                          style={inside ? { left: `${width}%` } : undefined}
                        >
                          <strong className="font-bold">{formatNumber(value)}</strong>
                          <span className="font-sans font-medium opacity-90">{name}</span>
                        </span>
                      </PopoverTrigger>
                      <PopoverContent side="top" align="start" className="flex w-60 flex-col gap-2 p-3">
                        <div className="flex flex-col gap-0.5">
                          <strong className="text-sm font-semibold text-foreground">
                            {user.user_name} · {displayLabel}
                          </strong>
                          <span className="font-mono text-xs text-muted-foreground tabular-nums">
                            {formatNumber(value)} {t('common.problemsUnit')}
                          </span>
                        </div>
                        {value > 0 && (
                          <Button variant="default" size="xs" onClick={() => onDetail(user, bucket)}>
                            <ExternalLinkIcon size={12} trigger="parent" />
                            <span>{t('cmp.viewBucket')}</span>
                          </Button>
                        )}
                      </PopoverContent>
                    </Popover>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BucketDrawer({
  target,
  start,
  end,
  step,
  onClose,
}: {
  target: { user: PlatformCompareUser; platform: Platform; bucket: BucketRow } | null;
  start: string | null;
  end: string | null;
  step: number | null;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const lastTargetRef = useRef(target);
  if (target) lastTargetRef.current = target;
  const shown = target ?? lastTargetRef.current;
  const [activity, setActivity] = useState<BucketActivity | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!target) return;
    let alive = true;
    setLoading(true);
    setError('');
    setActivity(null);
    api.bucketActivity(target.user.user_id, target.platform, target.bucket.order, target.bucket.label, start, end, step)
      .then((value) => { if (alive) setActivity(value); })
      .catch((reason) => { if (alive) setError(errText(reason)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [target, start, end, step]);

  return (
    <DrawerShell
      open={!!target}
      eyebrow={shown ? `${t('cmp.drawerEyebrow')} · ${getPlatformName(shown.platform, locale)}` : t('cmp.drawerEyebrow')}
      title={shown ? formatDifficultyLabel(shown.bucket.label, locale) : ''}
      subtitle={shown?.user.user_name}
      onClose={onClose}
    >
      {loading && (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      )}
      {error && <InlineNotice tone="error">{error}</InlineNotice>}
      {activity && (
        <div className="flex flex-col gap-3">
          <InlineNotice tone="info">
            <strong className="font-semibold">{activity.total} {t('common.itemsUnit')}</strong> · {activity.metric_note}
          </InlineNotice>
          {!activity.items.length ? (
            <EmptyState icon="inbox" size="md" title={t('cmp.drawerEmpty')} />
          ) : (
            <div className="flex flex-col gap-2">
              {activity.items.map((item) => (
                <ActivityRecord
                  key={`${item.record_kind || 'accepted'}-${item.submission_id}`}
                  platform={item.platform}
                  problemId={item.problem_id}
                  problemName={item.problem_name}
                  problemUrl={preferredRecordUrl(item)}
                  detail={toDay(item.epoch_second)}
                  kind={item.record_kind === 'attempt' ? item.verdict || 'WA' : 'AC'}
                  difficulty={item.difficulty}
                  language={item.language}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </DrawerShell>
  );
}

export default function PlatformCompare({ users, groups, time }: { users: UserLite[]; groups: GroupInfo[]; time: TimeFilterControls }) {
  const { t, locale, formatNumber } = useI18n();
  const savedPrefs = useMemo(readPrefs, []);
  const start = time.filter.start;
  const end = time.filter.end;
  const span = time.filter.base === 'period' && time.filter.period === 'total' ? null : { start, end };
  const [platforms, setPlatforms] = useState<Platform[]>(
    savedPrefs.platforms?.length ? savedPrefs.platforms : DEFAULT_COMPARE_PLATFORMS,
  );
  const [group, setGroup] = useState('');
  const [selected, setSelected] = useState<string[]>(users.map((u) => u.id));
  const [metric, setMetric] = useState<CompareMetric>(savedPrefs.metric ?? 'unique_ac');
  const [chartType, setChartType] = useState<CompareChart>(savedPrefs.chartType ?? 'grouped');
  const [diffPlatforms, setDiffPlatforms] = useState<Platform[]>(
    savedPrefs.diffPlatforms?.length ? savedPrefs.diffPlatforms : DEFAULT_DIFFICULTY_PLATFORMS,
  );
  const [schemes, setSchemes] = useState<Record<string, SchemeKey>>(() => {
    const init: Record<string, SchemeKey> = {};
    for (const p of PLATFORM_ORDER) init[p] = savedPrefs.schemes?.[p] ?? defaultScheme(p);
    return init;
  });
  const [barScale, setBarScale] = useState<BarScale>(savedPrefs.barScale ?? 'log');
  const [barOrder, setBarOrder] = useState<BarOrder>(savedPrefs.barOrder ?? 'name');
  const [showZero, setShowZero] = useState(savedPrefs.showZero ?? false);
  const [pickedByPlatform, setPickedByPlatform] = useState<Record<string, string | null>>({});
  const [data, setData] = useState<PlatformCompareData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [detail, setDetail] = useState<{ user: PlatformCompareUser; platform: Platform; bucket: BucketRow } | null>(null);

  // Persist user preferences in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ platforms, diffPlatforms, schemes, barScale, barOrder, showZero, metric, chartType }));
    } catch { /* ignore */ }
  }, [platforms, diffPlatforms, schemes, barScale, barOrder, showZero, metric, chartType]);

  useEffect(() => {
    setSelected((prev) => {
      const kept = prev.filter((id) => users.some((u) => u.id === id));
      return kept.length ? kept : users.map((u) => u.id);
    });
  }, [users]);

  const queryPlatforms = useMemo(
    () => PLATFORM_ORDER.filter((p) => platforms.includes(p) || diffPlatforms.includes(p)),
    [platforms, diffPlatforms],
  );

  useEffect(() => {
    if (!selected.length) { setData(null); return; }
    const ctrl = new AbortController();
    setLoading(true);
    api.platformCompare(queryPlatforms, selected, start, end, ctrl.signal)
      .then((value) => { if (!ctrl.signal.aborted) { setData(value); setError(''); } })
      .catch((reason) => { if (!ctrl.signal.aborted) setError(errText(reason)); })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    return () => { ctrl.abort(); };
  }, [queryPlatforms, selected, start, end, refreshKey]);

  const rows = data?.users || [];
  const metricPlatforms = useMemo(
    () => queryPlatforms.filter((p) => platforms.includes(p)),
    [queryPlatforms, platforms],
  );
  const activeDiffPlatforms = useMemo(() => {
    return PLATFORM_ORDER.filter((p) => diffPlatforms.includes(p)).sort((a, b) => {
      const ia = DEFAULT_DIFFICULTY_PLATFORMS.indexOf(a);
      const ib = DEFAULT_DIFFICULTY_PLATFORMS.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
  }, [diffPlatforms]);

  const toggleUser = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]));
  const togglePlatform = (p: Platform) =>
    setPlatforms((prev) => {
      const next = prev.includes(p) ? prev.filter((v) => v !== p) : [...prev, p];
      return next.length ? next : prev;
    });
  const toggleDiffPlatform = (p: Platform) =>
    setDiffPlatforms((prev) => {
      const next = prev.includes(p) ? prev.filter((v) => v !== p) : [...prev, p];
      return next.length ? next : prev;
    });

  const schemeKeyOf = (p: Platform): SchemeKey => schemes[p] ?? defaultScheme(p);
  const dailyKey: 'first_ac' | 'unique_ac' | 'accepted_submissions' | 'activity' | 'active_days' =
    metric === 'first_ac' || metric === 'unique_ac' || metric === 'accepted_submissions' || metric === 'activity' || metric === 'active_days'
      ? metric
      : 'unique_ac';
  const dailyPoints = data?.daily_points || [];
  const chartDailyPoints = useMemo(
    () =>
      mergeLeadingZeroPoints(dailyPoints, (point) => {
        const values = Object.values(point.users || {});
        return values.every((v) => Number(v[dailyKey] || 0) === 0);
      }),
    [dailyPoints, dailyKey],
  );
  const dailyPeak = useMemo(
    () => Math.max(1, ...chartDailyPoints.flatMap((item) => Object.values(item.users || {}).map((v) => Number(v[dailyKey] || 0)))),
    [chartDailyPoints, dailyKey],
  );
  const rowColorMap = useMemo(() => {
    const map = new Map<string, string>();
    rows.forEach((r, idx) => map.set(r.user_id, seriesColor(idx)));
    return map;
  }, [rows]);

  const diffMatrix = useMemo(() => {
    if (!data) return null;
    const out: Record<string, BucketRow[]> = {};
    for (const p of activeDiffPlatforms) {
      out[p] = applyScheme(p, data.difficulty_matrix?.[p] || [], schemeKeyOf(p));
    }
    return out;
  }, [data, activeDiffPlatforms, schemes]);

  const memberDifficulty = useMemo(() => {
    const map = new Map<string, DifficultyBucket[]>();
    for (const user of rows) {
      const merged = new Map<string, DifficultyBucket>();
      for (const p of metricPlatforms) {
        const list = user.difficulty_by_platform?.[p] || (metricPlatforms.length === 1 ? user.difficulty : []);
        for (const bucket of applySchemeToBuckets(p, list, schemeKeyOf(p))) {
          const key = `${bucket.order}\0${bucket.label}`;
          const cur = merged.get(key);
          if (cur) cur.count += bucket.count;
          else merged.set(key, { platform: p, label: bucket.label, count: bucket.count, order: bucket.order });
        }
      }
      map.set(user.user_id, [...merged.values()].sort((a, b) => a.order - b.order));
    }
    return map;
  }, [rows, metricPlatforms, schemes]);

  const avgDiffSummary = useMemo(() => {
    return metricPlatforms.map((p) => {
      const vals = rows
        .map((u) => u.by_platform?.[p]?.avg_difficulty)
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      const mean = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
      const estimated = rows.some((u) => u.by_platform?.[p]?.avg_difficulty_estimated);
      const scope: 'range' | 'lifetime' = rows.some((u) => u.by_platform?.[p]?.avg_difficulty_scope === 'lifetime') ? 'lifetime' : 'range';
      return { platform: p, mean, count: vals.length, estimated, scope };
    });
  }, [metricPlatforms, rows]);

  const hasActivityOnlyMetricPlatform = useMemo(
    () => rows.some((u) => metricPlatforms.some((p) => u.by_platform?.[p]?.coverage === 'activity')),
    [rows, metricPlatforms],
  );
  const hasEstimatedDiffPlatform = useMemo(
    () => avgDiffSummary.some((s) => s.estimated),
    [avgDiffSummary],
  );

  const metricOptions: Array<{ value: CompareMetric; label: string }> = [
    { value: 'first_ac', label: t('cmp.metric.first_ac') },
    { value: 'unique_ac', label: t('cmp.metric.unique_ac') },
    { value: 'accepted_submissions', label: t('cmp.metric.accepted_submissions') },
    { value: 'submission_total', label: t('cmp.metric.submission_total') },
    { value: 'activity', label: t('cmp.metric.activity') },
    { value: 'active_days', label: t('cmp.metric.active_days') },
    { value: 'avg_difficulty', label: t('cmp.metric.avg_difficulty') },
  ];

  const chartOptions: Array<{ value: CompareChart; label: string; icon: typeof BarChartIcon }> = [
    { value: 'grouped', label: t('cmp.chart.grouped'), icon: BarChartIcon },
    { value: 'merged', label: t('cmp.chart.merged'), icon: LayersIcon },
    { value: 'line', label: t('cmp.chart.line'), icon: LineChartIcon },
  ];

  const colorOf = (id: string) => rowColorMap.get(id) || 'var(--ok)';

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <PageHeader
        eyebrow={t('cmp.eyebrow')}
        title={t('cmp.title')}
        description={t('cmp.desc')}
        actions={
          <Button variant="outline" size="sm" loading={loading} onClick={() => setRefreshKey((v) => v + 1)}>
            <RefreshIcon size={14} trigger="parent" />
            <span>{t('common.refresh')}</span>
          </Button>
        }
      />

      {/* Time filter */}
      <Card id="cmp-time">
        <ProgressRangeControls {...time} onInvalid={(message) => showToast(message, { tone: 'warning' })} />
      </Card>

      {/* Member picker */}
      <Card id="cmp-members">
        <MemberPicker
          users={users}
          groups={groups}
          group={group}
          selected={selected}
          colorOf={colorOf}
          onGroup={setGroup}
          onToggle={toggleUser}
          onSelect={setSelected}
        />
      </Card>

      {/* Platform filters & Display options (always mounted to prevent CLS, No.028) */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card id="cmp-platforms">
          <CardHeader>
            <CardTitleGroup eyebrow="PLATFORMS" title={t('cmp.platforms')} />
          </CardHeader>
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">{t('cmp.section.metrics')}</span>
            <div className="flex flex-wrap gap-2">
              {PLATFORM_ORDER.map((p) => {
                const active = platforms.includes(p);
                return (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={active}
                    onClick={() => togglePlatform(p)}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 text-xs font-medium transition-colors cursor-pointer',
                      active
                        ? 'bg-secondary text-foreground border-border-strong'
                        : 'bg-card text-muted-foreground border-border-soft hover:text-foreground',
                    )}
                    style={active ? { borderColor: `color-mix(in srgb, ${PLATFORM_META[p].accent} 50%, var(--line))` } : undefined}
                  >
                    <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />
                    <span>{getPlatformName(p, locale)}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">{t('cmp.section.difficulty')}</span>
            <div className="flex flex-wrap gap-2">
              {PLATFORM_ORDER.map((p) => {
                const active = diffPlatforms.includes(p);
                return (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleDiffPlatform(p)}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 text-xs font-medium transition-colors cursor-pointer',
                      active
                        ? 'bg-secondary text-foreground border-border-strong'
                        : 'bg-card text-muted-foreground border-border-soft hover:text-foreground',
                    )}
                    style={active ? { borderColor: `color-mix(in srgb, ${PLATFORM_META[p].accent} 50%, var(--line))` } : undefined}
                  >
                    <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />
                    <span>{getPlatformName(p, locale)}</span>
                    {!hasSchemeChoice(p) && <span className="text-[0.6875rem] text-subtle">· tag</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </Card>

        <Card id="cmp-display">
          <CardHeader>
            <CardTitleGroup eyebrow="DISPLAY" title={t('cmp.scheme')} />
          </CardHeader>
          <div className="flex flex-col gap-3">
            {activeDiffPlatforms.map((p) => {
              const current = schemeKeyOf(p);
              const options = schemesOf(p);
              return (
                <div key={p} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-medium text-foreground">
                    <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />
                    {getPlatformName(p, locale)}
                  </span>
                  {options.length > 1 ? (
                    <Segmented
                      size="sm"
                      value={current}
                      onValueChange={(v) => setSchemes((prev) => ({ ...prev, [p]: v as SchemeKey }))}
                      ariaLabel={`${getPlatformName(p, locale)} ${t('cmp.scheme')}`}
                      options={options.map((item) => ({
                        value: item.key,
                        label: getSchemeLabel(p, item, locale),
                        title: getSchemeNote(item, locale),
                      }))}
                    />
                  ) : (
                    <Badge variant="neutral">{getSchemeLabel(p, options[0], locale)}</Badge>
                  )}
                </div>
              );
            })}

            <div className="flex flex-wrap items-center gap-3 border-t border-border-soft pt-3">
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">{t('cmp.scale')}</span>
                <Segmented
                  size="sm"
                  value={barScale}
                  onValueChange={(v) => setBarScale(v as BarScale)}
                  options={[
                    { value: 'linear', label: t('cmp.scale.linear') },
                    { value: 'log', label: t('cmp.scale.log') },
                  ]}
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">{t('insights.sort.label')}</span>
                <Segmented
                  size="sm"
                  value={barOrder}
                  onValueChange={(v) => setBarOrder(v as BarOrder)}
                  options={[
                    { value: 'name', label: t('insights.sort.name') },
                    { value: 'count', label: t('insights.sort.total') },
                  ]}
                />
              </div>
              <button
                type="button"
                aria-pressed={showZero}
                onClick={() => setShowZero((v) => !v)}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 text-xs font-medium transition-colors cursor-pointer',
                  showZero ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                {showZero && <CheckIcon size={12} trigger="none" />}
                <span>0 {t('common.problemsUnit')}</span>
              </button>
            </div>
          </div>
        </Card>
      </div>

      {error && <InlineNotice tone="error">{error}</InlineNotice>}

      {/* Difficulty comparison cards */}
      <div id="cmp-difficulty" className="flex flex-col gap-4">
        {!selected.length ? (
          <EmptyState icon="inbox" size="lg" title={t('cmp.emptyMembers')} />
        ) : loading ? (
          <Skeleton className="h-64 w-full rounded-[var(--radius-lg)]" />
        ) : (
          activeDiffPlatforms.map((p) => {
            const rowsOf = (diffMatrix?.[p] || []).filter((b) => b.order < 9999);
            const total = rowsOf.reduce((sum, b) => sum + b.total, 0);
            const active = schemeOf(p, schemeKeyOf(p));
            return (
              <Card key={p} id={`cmp-card-${p}`}>
                <CardHeader>
                  <CardTitleGroup
                    eyebrow={`${getPlatformName(p, locale)} · ${spanLabel(span, locale)}`}
                    title={
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />
                        <span>{getPlatformName(p, locale)} · {t('cmp.section.difficulty')}</span>
                        <Badge variant="neutral" className="font-mono tabular-nums">
                          {formatNumber(total)} {t('common.problemsUnit')} · {getSchemeLabel(p, active, locale)}
                        </Badge>
                      </span>
                    }
                    description={getSchemeNote(active, locale)}
                  />
                </CardHeader>

                {rowsOf.length ? (
                  <DifficultyBarChart
                    platform={p}
                    buckets={rowsOf}
                    users={rows}
                    scale={barScale}
                    order={barOrder}
                    showZero={showZero}
                    picked={pickedByPlatform[p] ?? null}
                    onPick={(userId) => setPickedByPlatform((prev) => ({ ...prev, [p]: userId }))}
                    onDetail={(user, bucket) => setDetail({ user, platform: p, bucket })}
                  />
                ) : (
                  <EmptyState icon="chart" size="sm" title={t('cmp.emptyData')} />
                )}

                {rows.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-border-soft pt-3">
                    {rows.map((user, index) => {
                      const current = pickedByPlatform[p] ?? null;
                      const isAct = current === user.user_id;
                      const dim = !!current && !isAct;
                      return (
                        <button
                          key={user.user_id}
                          type="button"
                          aria-pressed={isAct}
                          onClick={() => setPickedByPlatform((prev) => ({ ...prev, [p]: prev[p] === user.user_id ? null : user.user_id }))}
                          className={cn(
                            'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-opacity cursor-pointer',
                            isAct ? 'border-border-strong bg-secondary text-foreground' : 'border-border-soft bg-card text-muted-foreground hover:text-foreground',
                            dim && 'opacity-40',
                          )}
                        >
                          <i className="h-2 w-2 rounded-full" style={{ background: seriesColor(index) }} />
                          <span>{user.user_name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </Card>
            );
          })
        )}
      </div>

      {/* Metrics comparison */}
      <Card id="cmp-metrics">
        <CardHeader>
          <CardTitleGroup
            eyebrow={`${metricPlatforms.map((p) => PLATFORM_META[p].short).join(' / ') || '—'} · ${spanLabel(span, locale)}`}
            title={t('cmp.section.metrics')}
          />
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-40">
              <Select
                size="sm"
                ariaLabel={t('cmp.metric')}
                value={metric}
                onValueChange={(v) => setMetric(v as CompareMetric)}
                options={metricOptions}
              />
            </div>
            <Segmented
              size="sm"
              value={chartType}
              onValueChange={(v) => setChartType(v as CompareChart)}
              ariaLabel={t('cmp.chartType')}
              options={chartOptions.map((c) => {
                const Icon = c.icon;
                return {
                  value: c.value,
                  label: (
                    <span className="inline-flex items-center gap-1">
                      <Icon size={13} trigger="none" />
                      <span>{c.label}</span>
                    </span>
                  ),
                };
              })}
            />
          </div>
        </CardHeader>

        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : !rows.length ? (
          <EmptyState icon="chart" size="md" title={t('cmp.emptyMembers')} />
        ) : (
          <>
            {/* Platform average difficulty summary bar placed directly above the metrics chart */}
            <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-sm)] border border-border-soft bg-surface/60 px-3 py-2">
              <span className="text-xs font-semibold text-foreground">{t('cmp.avgDiffStrip')}</span>
              <div className="flex flex-wrap items-center gap-2">
                {avgDiffSummary.map((item) => (
                  <button
                    key={item.platform}
                    type="button"
                    aria-pressed={metric === 'avg_difficulty'}
                    title={item.estimated ? getLuoguScoreFormula(locale, item.scope) : undefined}
                    onClick={() => setMetric('avg_difficulty')}
                    className={cn(
                      'inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-xs)] border px-2 font-mono text-xs tabular-nums transition-colors cursor-pointer',
                      metric === 'avg_difficulty'
                        ? 'border-border-strong bg-card text-foreground shadow-[var(--shadow-xs)]'
                        : 'border-border-soft bg-card/70 text-muted-foreground hover:border-border-strong hover:text-foreground',
                    )}
                  >
                    <span className="oj-dot" style={{ background: PLATFORM_META[item.platform].accent }} />
                    <span className="font-sans font-medium">{PLATFORM_META[item.platform].short}</span>
                    <strong className="font-bold text-foreground">
                      {item.mean != null ? `${formatNumber(item.mean)}${item.estimated ? '*' : ''}` : '—'}
                    </strong>
                  </button>
                ))}
              </div>
              {hasEstimatedDiffPlatform && (
                <span
                  className="text-[0.6875rem] text-subtle"
                  title={getLuoguScoreFormula(locale, avgDiffSummary.find((s) => s.estimated)?.scope)}
                >
                  {t('cmp.avgDiffEstimatedNote')}
                </span>
              )}
            </div>

            {metric === 'avg_difficulty' && chartType === 'merged' && (
              <InlineNotice tone="info">{t('cmp.avgDiffNoMerge')}</InlineNotice>
            )}
            {COUNT_FALLBACK_METRICS.has(metric) && hasActivityOnlyMetricPlatform && (
              <InlineNotice tone="warning">{t('cmp.approxActivityNote')}</InlineNotice>
            )}

            <MetricChart users={rows} platforms={metricPlatforms} metric={metric} chartType={chartType} />

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {rows.map((user, index) => {
                const isSingleAtCoder = metricPlatforms.length === 1 && metricPlatforms[0] === 'atcoder';
                const tone = isSingleAtCoder ? (user.rating?.tone ?? ratingTone('atcoder', user.rating?.rating, locale)) : null;
                const sumMetric = (key: CompareMetric): { total: number; approx: boolean; hasData: boolean } => {
                  let total = 0;
                  let approx = false;
                  let hasData = false;
                  for (const p of metricPlatforms) {
                    const info = metricInfo(user, p, key);
                    if (info.raw != null) {
                      total += info.raw;
                      hasData = true;
                      if (info.approx) approx = true;
                    }
                  }
                  return { total, approx, hasData };
                };
                const firstAcInfo = sumMetric('first_ac');
                const uniqueAcInfo = sumMetric('unique_ac');
                const acceptedInfo = sumMetric('accepted_submissions');
                const avgBreakdown = metricPlatforms
                  .map((p) => ({
                    platform: p,
                    val: user.by_platform?.[p]?.avg_difficulty ?? null,
                    estimated: !!user.by_platform?.[p]?.avg_difficulty_estimated,
                    scope: (user.by_platform?.[p]?.avg_difficulty_scope || 'range') as 'range' | 'lifetime',
                  }))
                  .filter((x) => x.val != null);

                return (
                  <article key={user.user_id} className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-border-soft bg-surface/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="inline-flex min-w-0 items-center gap-2 truncate text-sm font-semibold text-foreground">
                        <span className="oj-dot" style={{ background: seriesColor(index) }} />
                        <span className="truncate">{user.user_name}</span>
                      </strong>
                      <Badge
                        variant="outline"
                        className="font-mono tabular-nums"
                        style={tone ? { color: tone.color, borderColor: tone.color } : undefined}
                      >
                        {user.rating?.rating && user.rating.rating > 0 ? user.rating.rating : t('dash.ratingUnrated')}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
                      <span className="text-muted-foreground">
                        {t('cmp.metric.first_ac')}:{' '}
                        <strong className="text-foreground">
                          {firstAcInfo.hasData ? formatNumber(firstAcInfo.total) : '—'}
                          {firstAcInfo.approx && <em className="ml-0.5 not-italic text-[var(--warn)]">*</em>}
                        </strong>
                      </span>
                      <span className="text-muted-foreground">
                        {t('cmp.metric.unique_ac')}:{' '}
                        <strong className="text-foreground">
                          {uniqueAcInfo.hasData ? formatNumber(uniqueAcInfo.total) : '—'}
                          {uniqueAcInfo.approx && <em className="ml-0.5 not-italic text-[var(--warn)]">*</em>}
                        </strong>
                      </span>
                      <span className="text-muted-foreground">
                        {t('cmp.metric.accepted_submissions')}:{' '}
                        <strong className="text-foreground">
                          {acceptedInfo.hasData ? formatNumber(acceptedInfo.total) : '—'}
                          {acceptedInfo.approx && <em className="ml-0.5 not-italic text-[var(--warn)]">*</em>}
                        </strong>
                      </span>
                      <span className="text-muted-foreground">{t('cmp.metric.submission_total')}: <strong className="text-foreground">{user.submission_total != null ? formatNumber(user.submission_total) : '—'}</strong></span>
                      <span className="text-muted-foreground">{t('cmp.metric.active_days')}: <strong className="text-foreground">{formatNumber(user.active_days)}</strong></span>
                      <span className="text-muted-foreground">{t('cmp.metric.avg_difficulty')}: <strong className="text-foreground">{user.avg_difficulty != null ? formatNumber(user.avg_difficulty) : '—'}</strong></span>
                    </div>
                    {avgBreakdown.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {avgBreakdown.map((item) => (
                          <span
                            key={item.platform}
                            title={item.estimated ? getLuoguScoreFormula(locale, item.scope) : undefined}
                            className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] border border-border-soft bg-card px-1.5 py-0.5 font-mono text-[0.6875rem] tabular-nums text-muted-foreground"
                          >
                            <i className="h-1.5 w-1.5 rounded-full" style={{ background: PLATFORM_META[item.platform].accent }} />
                            <span>{PLATFORM_META[item.platform].short}</span>
                            <strong className="text-foreground">
                              {formatNumber(item.val!)}{item.estimated ? '*' : ''}
                            </strong>
                          </span>
                        ))}
                      </div>
                    )}
                    {(memberDifficulty.get(user.user_id) ?? []).length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {(memberDifficulty.get(user.user_id) ?? []).map((item: DifficultyBucket) => (
                          <span
                            key={`${item.platform}-${item.order}-${item.label}`}
                            className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] bg-card border border-border-soft px-1.5 py-0.5 font-mono text-[0.6875rem] tabular-nums text-muted-foreground"
                          >
                            {formatDifficultyLabel(item.label, locale)}
                            <strong className="text-foreground">{item.count}</strong>
                          </span>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>

            {chartDailyPoints.length > 0 && (
              <div className="flex flex-col gap-3 border-t border-border-soft pt-4">
                <h3 className="text-sm font-semibold text-foreground">{t('cmp.section.trend')}</h3>
                <div className="flex flex-col gap-2">
                  {rows.map((user, index) => (
                    <div key={user.user_id} className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-3">
                      <span className="inline-flex items-center gap-1.5 truncate text-xs font-medium text-foreground">
                        <span className="oj-dot" style={{ background: seriesColor(index) }} />
                        <span className="truncate">{user.user_name}</span>
                      </span>
                      <div className="h-8 w-full overflow-hidden rounded-[var(--radius-xs)] bg-secondary/40 px-1 py-1">
                        <svg viewBox={`0 0 ${Math.max(1, chartDailyPoints.length)} 24`} preserveAspectRatio="none" className="block h-full w-full" aria-label={user.user_name}>
                          {chartDailyPoints.map((point, di) => {
                            const count = Number(point.users?.[user.user_id]?.[dailyKey] || 0);
                            const barH = Math.max(count ? 3 : 1, (count / dailyPeak) * 24);
                            const dayLabel = point.mergedStart ? `${point.mergedStart} ~ ${point.day}` : point.day;
                            return (
                              <rect
                                key={point.day}
                                x={di}
                                y={24 - barH}
                                width={0.85}
                                height={barH}
                                fill={seriesColor(index)}
                                fillOpacity={count ? 0.92 : 0.16}
                              >
                                <title>{`${dayLabel}: ${count}`}</title>
                              </rect>
                            );
                          })}
                        </svg>
                      </div>
                    </div>
                  ))}
                  <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-3 font-mono text-[0.6875rem] text-subtle">
                    <span />
                    <div className="flex justify-between">
                      <span>
                        {chartDailyPoints[0]?.mergedStart
                          ? `${chartDailyPoints[0]!.mergedStart!.slice(0, 7)} ~ ${chartDailyPoints[0]!.day.slice(0, 7)}`
                          : chartDailyPoints[0]?.day.slice(5)}
                      </span>
                      {chartDailyPoints.length > 2 && <span>{chartDailyPoints[Math.floor(chartDailyPoints.length / 2)]?.day.slice(5)}</span>}
                      <span>{chartDailyPoints[chartDailyPoints.length - 1]?.day.slice(5)}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <BucketDrawer
        target={detail}
        start={start}
        end={end}
        step={detail ? schemeOf(detail.platform, schemeKeyOf(detail.platform)).step : null}
        onClose={() => setDetail(null)}
      />
    </div>
  );
}
