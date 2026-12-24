import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpIcon,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ExternalLinkIcon,
  InlineNotice,
  showToast,
  Skeleton,
} from '@/components/ui';
import { api, isTauri } from '@/lib/api';
import { toDay } from '@/lib/date';
import { mergeLeadingZeroPoints } from '@/lib/chart';
import { useI18n } from '@/lib/i18n';
import { getPlatformName, PLATFORM_META, PLATFORM_ORDER } from '@/lib/platforms';
import { isAcceptedSubmission } from '@/lib/submissions';
import { cn } from '@/lib/utils';
import { CountModeSwitch } from './AnalyticsPrimitives';
import { SubmissionRecordRow } from './SubmissionPrimitives';
import type { CountMode, RecordItem, TrendData, TrendPoint, UserPlatformData, UserPlatformSummary } from '@/types';

/**
 * User Detail Dialog:
 * - Desktop: fixed 75vw × 75vh centered modal (per AGENTS.md)
 * - Mobile: full-width bottom sheet (max-sm)
 * - Built on Base UI Dialog (focus trap, scroll lock, Escape, animations)
 */
export default function UserDetailModal({
  userId,
  userName,
  start,
  end,
  initialMode = 'both',
  onClose,
}: {
  userId: string;
  userName: string;
  start: string;
  end: string;
  initialMode?: CountMode;
  onClose: () => void;
}) {
  const { t, locale, formatNumber, formatWeekdayShort } = useI18n();
  const [mode, setMode] = useState<CountMode>(initialMode);
  const [data, setData] = useState<TrendData | null>(null);
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [platforms, setPlatforms] = useState<UserPlatformSummary[]>([]);
  const [recordOffset, setRecordOffset] = useState(0);
  const [recordTotal, setRecordTotal] = useState(0);
  const [recordSummary, setRecordSummary] = useState<UserPlatformData['record_summary']>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);
  const [trendError, setTrendError] = useState('');
  const [recordError, setRecordError] = useState('');
  const [loadingRecords, setLoadingRecords] = useState(true);
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const [showBackTop, setShowBackTop] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [flashDay, setFlashDay] = useState<string | null>(null);
  const dayRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);
  const leftScrollRef = useRef<HTMLDivElement | null>(null);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const flashTimer = useRef<number | null>(null);

  const syncScrollState = () => {
    const bodyTop = bodyScrollRef.current?.scrollTop ?? 0;
    const leftTop = leftScrollRef.current?.scrollTop ?? 0;
    const listTop = listScrollRef.current?.scrollTop ?? 0;
    setHeaderScrolled(Math.max(bodyTop, leftTop, listTop) > 4);
    setShowBackTop(Math.max(bodyTop, leftTop, listTop) > 160);
  };

  const scrollToTop = () => {
    bodyScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    leftScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    listScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    let alive = true;
    setData(null);
    setSelectedDay(null);
    setTrendError('');
    api.userTrend(userId, 180, start, end)
      .then((d) => {
        if (!alive) return;
        setData(d);
        const lastActive = [...d.points].reverse().find((p) => p.count > 0) || d.points[d.points.length - 1];
        setSelectedDay(lastActive?.day ?? null);
      })
      .catch((e) => { if (alive) setTrendError(String((e as Error)?.message || e)); });
    return () => { alive = false; };
  }, [userId, start, end]);

  useEffect(() => {
    let alive = true;
    setLoadingRecords(true);
    setLoadingMore(false);
    setRecordError('');
    setRecords([]);
    setRecordOffset(0);
    setRecordTotal(0);
    setRecordSummary(undefined);
    api.userPlatforms(userId, [], start, end, { limit: 500, offset: 0 })
      .then((d) => {
        if (!alive) return;
        setRecords(d.records || []);
        setPlatforms(d.platforms || []);
        setRecordOffset((d.offset || 0) + (d.records?.length || 0));
        setRecordTotal(d.total || 0);
        setRecordSummary(d.record_summary);
      })
      .catch((e) => {
        if (!alive) return;
        setRecords([]);
        setPlatforms([]);
        setRecordError(String((e as Error)?.message || e));
      })
      .finally(() => { if (alive) setLoadingRecords(false); });
    return () => { alive = false; };
  }, [userId, start, end]);

  useEffect(() => () => { if (flashTimer.current) window.clearTimeout(flashTimer.current); }, []);

  const activityPlatforms = useMemo(
    () => new Set(platforms.filter((p) => p.coverage === 'activity').map((p) => p.platform)),
    [platforms],
  );
  const visibleRecords = useMemo(
    () => records.filter((r) => !activityPlatforms.has(r.platform)),
    [records, activityPlatforms],
  );

  const groups = useMemo(() => {
    const map = new Map<string, RecordItem[]>();
    for (const row of visibleRecords) {
      const day = toDay(row.epoch_second);
      const list = map.get(day);
      if (list) list.push(row);
      else map.set(day, [row]);
    }
    return [...map.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([day, list]) => {
        const items = [...list].sort((a, b) => b.epoch_second - a.epoch_second);
        return { day, items, total: items.length, ac: items.filter(isAcceptedSubmission).length };
      });
  }, [visibleRecords]);

  const stats = useMemo(() => {
    const accepted = visibleRecords.filter(isAcceptedSubmission).length;
    const complete = recordSummary?.coverage === 'complete';
    const allAttempts = platforms.filter((platform) => platform.coverage !== 'activity');
    const loaded = visibleRecords.length;
    const failed = complete
      ? recordSummary.attempts
      : recordOffset >= recordTotal && loaded > accepted && allAttempts.length > 0 && allAttempts.every((p) => p.coverage === 'attempts')
        ? loaded - accepted
        : null;
    return {
      total: complete ? recordSummary.total : loaded,
      accepted: complete ? recordSummary.accepted : accepted,
      failed,
      activeDays: complete ? recordSummary.active_days : groups.length,
      complete,
    };
  }, [visibleRecords, recordSummary, platforms, groups.length, recordOffset, recordTotal]);

  const wd = (d: string) => formatWeekdayShort(new Date(`${d}T00:00:00Z`).getUTCDay());

  const jumpToDay = (day: string) => {
    setSelectedDay(day);
    const node = dayRefs.current[day];
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setFlashDay(day);
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => setFlashDay(null), 3000);
    } else if (!loadingRecords && recordOffset < recordTotal) {
      showToast(t('ud.jumpMissing'), { tone: 'info' });
    }
  };

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const next = await api.userPlatforms(userId, [], start, end, { limit: 500, offset: recordOffset });
      setRecords((curr) => [...curr, ...(next.records || [])]);
      setRecordOffset((next.offset || recordOffset) + (next.records?.length || 0));
      setRecordTotal(next.total || recordTotal);
      setRecordSummary(next.record_summary || recordSummary);
    } catch (reason) {
      setRecordError(String((reason as Error)?.message || reason));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        size="xl"
        className="sm:h-[88dvh] sm:w-[94vw] sm:max-w-[94vw] lg:h-[75vh] lg:w-[75vw] lg:max-w-[75vw]"
      >
        <DialogHeader scrolled={headerScrolled}>
          <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">
            USER INSIGHT · {start} — {end}
          </span>
          <DialogTitle>{t('ud.title', { name: userName })}</DialogTitle>
          <DialogDescription>{t('ud.subtitle')}</DialogDescription>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {!isTauri && <CountModeSwitch mode={mode} onChange={setMode} compact />}
          </div>
        </DialogHeader>

        {trendError && (
          <div className="px-4 pt-3">
            <InlineNotice tone="error">{t('ud.trendError', { msg: trendError })}</InlineNotice>
          </div>
        )}

        <div
          ref={bodyScrollRef}
          className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 pb-[calc(16px+var(--safe-bottom))] lg:grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:overflow-hidden lg:pb-4"
          onScroll={syncScrollState}
        >
          {/* Left: Trend Chart */}
          <div
            ref={leftScrollRef}
            onScroll={syncScrollState}
            className="flex shrink-0 min-w-0 flex-col gap-3 rounded-[var(--radius-md)] border border-border-soft bg-surface/50 p-3 sm:p-4 lg:min-h-0 lg:shrink lg:overflow-y-auto"
          >
            {data ? (
              <TrendChart
                points={data.points}
                mode={mode}
                selectedDay={selectedDay}
                onSelect={jumpToDay}
              />
            ) : !trendError ? (
              <Skeleton className="h-[260px] w-full" />
            ) : null}

            {platforms.some((p) => p.submission_url) && (
              <div className="flex flex-wrap items-center gap-2 border-t border-border-soft pt-3">
                {platforms.filter((p) => p.submission_url).map((p) => (
                  <a
                    key={p.platform}
                    href={p.submission_url}
                    target="_blank"
                    rel="noreferrer"
                    data-kubai-trigger=""
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-[var(--radius-xs)] border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-secondary transition-colors touch-target"
                  >
                    <span className="oj-dot" style={{ background: PLATFORM_META[p.platform].accent }} />
                    <span>{getPlatformName(p.platform, locale)}</span>
                    <ExternalLinkIcon size={11} trigger="parent" className="text-subtle" />
                  </a>
                ))}
              </div>
            )}

            {platforms.some((p) => p.submission_url && (p.coverage === 'activity' || p.coverage === 'accepted')) && (
              <InlineNotice tone="warning">
                {platforms
                  .filter((p) => p.submission_url && (p.coverage === 'activity' || p.coverage === 'accepted'))
                  .map((p) => getPlatformName(p.platform, locale))
                  .join(' / ')} — {t('ud.activityOnly')}
              </InlineNotice>
            )}
          </div>

          {/* Right: Summary & Daily Submission List */}
          <aside className="flex shrink-0 min-w-0 flex-col gap-3 lg:min-h-0 lg:shrink lg:overflow-hidden">
            <div className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="flex flex-col gap-0.5 rounded-[var(--radius-sm)] border border-border-soft bg-surface p-2">
                <span className="text-[0.6875rem] text-subtle">{t('ud.stat.total')}</span>
                <strong className="font-mono text-sm font-bold tabular-nums text-foreground">
                  {formatNumber(stats.total)}
                  {!stats.complete && recordTotal > recordOffset && (
                    <span className="font-normal text-subtle">/{formatNumber(recordTotal)}</span>
                  )}
                </strong>
              </div>
              <div className="flex flex-col gap-0.5 rounded-[var(--radius-sm)] border border-border-soft bg-surface p-2">
                <span className="text-[0.6875rem] text-subtle">{t('ud.stat.ac')}</span>
                <strong className="font-mono text-sm font-bold tabular-nums text-[var(--ok)]">
                  {formatNumber(stats.accepted)}
                </strong>
              </div>
              <div className="flex flex-col gap-0.5 rounded-[var(--radius-sm)] border border-border-soft bg-surface p-2">
                <span className="text-[0.6875rem] text-subtle">{t('ud.stat.failed')}</span>
                <strong className="font-mono text-sm font-bold tabular-nums text-[var(--bad)]">
                  {stats.failed == null ? '—' : formatNumber(stats.failed)}
                </strong>
              </div>
              <div className="flex flex-col gap-0.5 rounded-[var(--radius-sm)] border border-border-soft bg-surface p-2">
                <span className="text-[0.6875rem] text-subtle">{t('ud.stat.days')}</span>
                <strong className="font-mono text-sm font-bold tabular-nums text-foreground">
                  {formatNumber(stats.activeDays)}
                </strong>
              </div>
            </div>

            {!isTauri && recordSummary?.coverage === 'partial' && (
              <p className="shrink-0 text-[0.6875rem] text-subtle">{t('ud.stat.partial')}</p>
            )}

            {recordError && <InlineNotice tone="error">{t('ud.recordError', { msg: recordError })}</InlineNotice>}

            <div
              ref={listScrollRef}
              className="flex flex-col gap-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1"
              onScroll={syncScrollState}
            >
              {loadingRecords && (
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-14 w-full" />
                  <Skeleton className="h-14 w-full" />
                  <Skeleton className="h-14 w-full" />
                </div>
              )}
              {!loadingRecords && !recordError && !groups.length && (
                <EmptyState icon="inbox" size="md" title={t('ud.noRecords')} />
              )}
              {groups.map((group) => (
                <div
                  key={group.day}
                  ref={(node) => { dayRefs.current[group.day] = node; }}
                  className={cn(
                    'flex flex-col rounded-[var(--radius-md)] border border-border-soft bg-card p-3 transition-colors',
                    selectedDay === group.day && 'border-[var(--ok-border)]',
                    flashDay === group.day && 'ui-flash-day',
                  )}
                >
                  <div className="mb-1 flex items-center justify-between gap-2 border-b border-border-soft pb-2">
                    <strong className="font-mono text-xs font-semibold tabular-nums text-foreground">
                      {group.day} {wd(group.day)}
                    </strong>
                    <Badge variant="neutral" className="font-mono tabular-nums">
                      {group.total} · AC {group.ac}
                    </Badge>
                  </div>
                  {group.items.map((row) => (
                    <SubmissionRecordRow key={`${row.platform}-${row.submission_id}`} row={row} />
                  ))}
                </div>
              ))}
              {!loadingRecords && !recordError && recordOffset < recordTotal && (
                <Button variant="outline" size="sm" loading={loadingMore} onClick={() => void loadMore()} className="self-center">
                  {t('ud.loadMore', { shown: formatNumber(recordOffset), total: formatNumber(recordTotal) })}
                </Button>
              )}
            </div>
          </aside>
        </div>

        {/* Floating Back-to-Top button (bottom-right of modal) */}
        <button
          type="button"
          aria-label={t('common.backToTop')}
          title={t('common.backToTop')}
          onClick={scrollToTop}
          tabIndex={showBackTop ? 0 : -1}
          aria-hidden={!showBackTop}
          className={cn(
            'absolute right-4 bottom-[max(16px,var(--safe-bottom))] z-20 inline-flex h-10 w-10 items-center justify-center rounded-full',
            'border border-border bg-card/95 text-foreground shadow-[var(--shadow-md)] backdrop-blur-md',
            'hover:bg-secondary active:scale-95 transition-[opacity,transform,background-color] duration-[var(--dur-base)] ease-[var(--ease-out)] cursor-pointer touch-target',
            showBackTop
              ? 'opacity-100 translate-y-0 scale-100 pointer-events-auto'
              : 'opacity-0 translate-y-2 scale-90 pointer-events-none',
          )}
        >
          <ArrowUpIcon size={16} trigger="parent" />
        </button>
      </DialogContent>
    </Dialog>
  );
}

function TrendChart({
  points,
  mode,
  selectedDay,
  onSelect,
}: {
  points: TrendPoint[];
  mode: CountMode;
  selectedDay: string | null;
  onSelect: (day: string) => void;
}) {
  const { t, locale, formatNumber, formatWeekdayShort } = useI18n();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const W = 640;
  const H = 264;
  const pad = { l: 36, r: 16, t: 24, b: 28 };
  const pointMain = (p: TrendPoint) => (mode === 'period' ? p.count : (p.count_first ?? p.count));
  const pointSub = (p: TrendPoint) => (mode === 'both' ? p.count : undefined);
  const cnt = (v: number, sub?: number) =>
    sub !== undefined && sub !== v ? `${formatNumber(v)} (${formatNumber(sub)})` : formatNumber(v);
  const wd = (d: string) => formatWeekdayShort(new Date(`${d}T00:00:00Z`).getUTCDay());

  // 开头连续 0 题的日子合并为一个点，避免全量区间图表被超长空白前缀拉垮
  const chartPoints = useMemo(
    () => mergeLeadingZeroPoints(points, (p) => pointMain(p) === 0),
    [points, mode],
  );

  const { max, iw, ih, step, line, area, ticks, dotEvery } = useMemo(() => {
    let m = 1;
    for (const p of chartPoints) {
      const v = mode === 'period' ? p.count : (p.count_first ?? p.count);
      if (v > m) m = v;
    }
    const innerW = W - pad.l - pad.r;
    const innerH = H - pad.t - pad.b;
    const st = innerW / Math.max(1, chartPoints.length);
    const px = (i: number) => pad.l + st * (i + 0.5);
    const py = (v: number) => pad.t + (1 - v / m) * innerH;
    const ln = chartPoints.map((p, i) => {
      const v = mode === 'period' ? p.count : (p.count_first ?? p.count);
      return `${i ? 'L' : 'M'}${px(i).toFixed(1)},${py(v).toFixed(1)}`;
    }).join(' ');
    const ar = chartPoints.length
      ? `${ln} L${px(chartPoints.length - 1).toFixed(1)},${(pad.t + innerH).toFixed(1)} L${px(0).toFixed(1)},${(pad.t + innerH).toFixed(1)} Z`
      : '';
    const tk = chartPoints.length ? [0, Math.floor(chartPoints.length / 2), chartPoints.length - 1] : [];
    const de = chartPoints.length > 90 ? 5 : chartPoints.length > 40 ? 2 : 1;
    return { max: m, iw: innerW, ih: innerH, step: st, line: ln, area: ar, ticks: tk, dotEvery: de };
  }, [chartPoints, mode]);

  const x = (i: number) => pad.l + step * (i + 0.5);
  const y = (v: number) => pad.t + (1 - v / max) * ih;
  const hp = hoverIdx != null ? chartPoints[hoverIdx] : null;
  const tipMain = hp ? pointMain(hp) : 0;
  const tipSub = hp ? pointSub(hp) : undefined;

  return (
    <div className="relative select-none" onMouseLeave={() => setHoverIdx(null)}>
      {hp && (
        <div
          className="pointer-events-none absolute top-0 z-10 flex w-[min(190px,90%)] -translate-x-1/2 flex-col gap-1 rounded-[var(--radius-md)] border border-border bg-popover p-2 text-xs text-popover-foreground shadow-[var(--shadow-md)]"
          style={{ left: `${Math.min(72, Math.max(28, ((hoverIdx! + 0.5) / Math.max(1, chartPoints.length)) * 100))}%` }}
        >
          <div className="font-mono text-[0.6875rem] font-semibold text-foreground">
            {hp.mergedStart ? `${hp.mergedStart} ~ ${hp.day}` : `${hp.day} ${wd(hp.day)}`}
          </div>
          <div className="font-mono tabular-nums text-foreground">{cnt(tipMain, tipSub)} {t('common.problemsUnit')}</div>
          {PLATFORM_ORDER.filter((p) => {
            const by = hp.by[p];
            if (!by) return false;
            const v = mode === 'period' ? by.n : (by.n_first ?? by.n);
            return v > 0 || (mode === 'both' && by.n > 0);
          }).map((p) => {
            const by = hp.by[p]!;
            const v = mode === 'period' ? by.n : (by.n_first ?? by.n);
            const sub = mode === 'both' ? by.n : undefined;
            return (
              <div key={p} className="flex items-center gap-1.5 font-mono text-[0.6875rem] tabular-nums text-muted-foreground">
                <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />
                <span className="flex-1 truncate">{getPlatformName(p, locale)}</span>
                <strong className="text-foreground">{cnt(v, sub)}</strong>
                {by.approx && <span className="text-[var(--warn)]">*</span>}
              </div>
            );
          })}
        </div>
      )}

      <div className="overflow-x-auto pb-1">
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full min-w-[440px]">
          <line x1={pad.l} y1={pad.t + ih} x2={W - pad.r} y2={pad.t + ih} stroke="var(--line)" strokeWidth="1" />
          <line x1={pad.l} y1={pad.t} x2={pad.l} y2={pad.t + ih} stroke="var(--line)" strokeWidth="1" />
          {[0, 0.5].map((f) => (
            <line key={f} x1={pad.l} y1={pad.t + f * ih} x2={W - pad.r} y2={pad.t + f * ih} stroke="var(--line-soft)" strokeWidth="1" strokeDasharray="3 3" />
          ))}
          <text x={4} y={pad.t + 8} fill="var(--faint)" fontSize="11" fontFamily="var(--font-mono)">{max}</text>
          <text x={4} y={pad.t + ih / 2 + 4} fill="var(--faint)" fontSize="11" fontFamily="var(--font-mono)">{Math.round(max / 2)}</text>
          <text x={4} y={pad.t + ih} fill="var(--faint)" fontSize="11" fontFamily="var(--font-mono)">0</text>
          {area && <path d={area} fill="color-mix(in srgb, var(--ok) 14%, transparent)" />}
          {line && <path d={line} fill="none" stroke="var(--ok)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}

          {chartPoints.map((p, i) => (
            <rect
              key={p.day}
              x={pad.l + step * i}
              y={pad.t}
              width={step}
              height={ih}
              tabIndex={p.mergedStart ? -1 : 0}
              role={p.mergedStart ? undefined : 'button'}
              aria-label={p.mergedStart ? `${p.mergedStart} ~ ${p.day}: ${pointMain(p)}` : `${p.day}: ${pointMain(p)}`}
              fill={!p.mergedStart && p.day === selectedDay ? 'color-mix(in srgb, var(--ok) 16%, transparent)' : 'transparent'}
              onMouseEnter={() => setHoverIdx(i)}
              onFocus={() => setHoverIdx(i)}
              onBlur={() => setHoverIdx((cur) => (cur === i ? null : cur))}
              onClick={() => { if (!p.mergedStart) onSelect(p.day); }}
              onKeyDown={(e) => { if (!p.mergedStart && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(p.day); } }}
              style={{ cursor: p.mergedStart ? 'default' : 'pointer', outline: 'none' }}
            />
          ))}
          {chartPoints.map((p, i) =>
            i % dotEvery === 0 || (!p.mergedStart && p.day === selectedDay) ? (
              <circle
                key={p.day}
                cx={x(i)}
                cy={y(pointMain(p))}
                r={!p.mergedStart && p.day === selectedDay ? 4 : 2.2}
                fill={!p.mergedStart && p.day === selectedDay ? 'var(--ok)' : 'var(--panel)'}
                stroke="var(--ok)"
                strokeWidth={1.5}
                style={{ pointerEvents: 'none' }}
              />
            ) : null,
          )}
          {hoverIdx != null && (
            <line x1={x(hoverIdx)} y1={pad.t} x2={x(hoverIdx)} y2={pad.t + ih} stroke="var(--line-strong)" strokeWidth="1" style={{ pointerEvents: 'none' }} />
          )}
          {ticks.map((i) => (
            <text
              key={i}
              x={Math.min(W - 20, Math.max(pad.l, x(i)))}
              y={H - 8}
              fill="var(--faint)"
              fontSize="11"
              fontFamily="var(--font-mono)"
              textAnchor={i === 0 ? 'start' : i === chartPoints.length - 1 ? 'end' : 'middle'}
            >
              {chartPoints[i]?.mergedStart
                ? `${chartPoints[i]!.mergedStart!.slice(0, 7)} ~ ${chartPoints[i]!.day.slice(0, 7)}`
                : chartPoints[i]?.day.slice(5)}
            </text>
          ))}
        </svg>
      </div>
    </div>
  );
}
