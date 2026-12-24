import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Badge,
  Button,
  CalendarDaysIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Input,
  Progress,
} from '@/components/ui';
import { today } from '@/lib/date';
import { useI18n } from '@/lib/i18n';
import {
  addDays,
  customDays,
  getPeriodLabel,
  insightPresets,
  isDayStr,
  PERIODS,
  periodSpan,
  semesterYear,
  shiftAnchor,
  spanLabel,
  type InsightRange,
  type TimeFilter,
} from '@/lib/range';
import { cn } from '@/lib/utils';
import type { CardPeriod } from '@/types';

export interface TimeFilterControls {
  filter: TimeFilter;
  onPeriod: (period: CardPeriod) => void;
  onAnchor: (anchor: string) => void;
  onRange: (range: InsightRange) => void;
  onDraftStart: (day: string) => void;
  onDraftEnd: (day: string) => void;
}

const EXPAND_KEY = 'oj_time_filter_expanded';

function readInitialExpanded(): boolean {
  try {
    const saved = localStorage.getItem(EXPAND_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch { /* ignore */ }
  // Show compact summary bar by default on phones & square foldables (< 1024px)
  return typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;
}

/** Compute full calendar bounds & elapsed progress for the visual time progress bar */
function computeSpanProgress(filter: TimeFilter): {
  elapsed: number;
  total: number;
  pct: number;
  fullStart: string;
  fullEnd: string;
  showBar: boolean;
} {
  const { base, period, anchor, rangeSel, start, end } = filter;
  const nowDay = today();

  if (base === 'period' && period === 'total') {
    return { elapsed: 0, total: 0, pct: 100, fullStart: start, fullEnd: end, showBar: false };
  }

  let fullStart = start;
  let fullEnd = end;

  if (base === 'period') {
    if (period === 'week') {
      const dow = new Date(`${anchor}T00:00:00Z`).getUTCDay();
      fullStart = addDays(anchor, -((dow + 6) % 7));
      fullEnd = addDays(fullStart, 6);
    } else if (period === 'month') {
      fullStart = `${anchor.slice(0, 7)}-01`;
      fullEnd = new Date(Date.UTC(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)), 0)).toISOString().slice(0, 10);
    } else if (period === 'year') {
      const y = Number(anchor.slice(0, 4));
      fullStart = `${y}-01-01`;
      fullEnd = `${y}-12-31`;
    }
  } else if (rangeSel.key === 'semester') {
    const sy = semesterYear(start);
    fullStart = `${sy}-09-01`;
    fullEnd = `${sy + 1}-01-31`;
  } else if (rangeSel.key === 'semester-prev') {
    const sy = semesterYear(start);
    fullStart = `${sy}-09-01`;
    fullEnd = `${sy + 1}-01-31`;
  } else if (rangeSel.key === 'last-year') {
    const y = Number(start.slice(0, 4));
    fullStart = `${y}-01-01`;
    fullEnd = `${y}-12-31`;
  }

  const total = Math.max(1, Math.round(customDays(fullStart, fullEnd)));
  const effectiveEnd = nowDay < fullStart ? fullStart : (nowDay > fullEnd ? fullEnd : nowDay);
  const elapsed = nowDay < fullStart ? 0 : Math.max(1, Math.min(total, Math.round(customDays(fullStart, effectiveEnd))));
  const pct = Math.round((elapsed / total) * 100);
  return { elapsed, total, pct, fullStart, fullEnd, showBar: true };
}

interface PillRect {
  x: number;
  y: number;
  w: number;
  h: number;
  ready: boolean;
}

/**
 * 全站统一时间筛选：
 * - 收起时顶部显示紧凑摘要条（生效标签 + 日期区间 + 展开按钮）；
 * - 展开后「周期进度」与「区间进度」之间无分隔线，共用同一枚滑动选中浮窗在两行之间平滑移动；
 * - 时间范围调节与时间进度条统一放置在「区间进度」下方。
 */
export default function ProgressRangeControls({
  filter,
  onPeriod,
  onAnchor,
  onRange,
  onDraftStart,
  onDraftEnd,
  onInvalid,
}: TimeFilterControls & {
  onInvalid?: (message: string) => void;
}) {
  const { t, locale } = useI18n();
  const presets = useMemo(() => insightPresets(locale), [locale]);
  const [expanded, setExpanded] = useState<boolean>(readInitialExpanded);

  const rowsRef = useRef<HTMLDivElement | null>(null);
  const activeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [pill, setPill] = useState<PillRect>({ x: 0, y: 0, w: 0, h: 0, ready: false });
  const [animatePill, setAnimatePill] = useState(false);

  useEffect(() => {
    try { localStorage.setItem(EXPAND_KEY, expanded ? '1' : '0'); } catch { /* ignore */ }
  }, [expanded]);

  const { base, period, anchor, rangeSel, draftStart, draftEnd, start, end, atCurrent } = filter;
  const periodSpanValue = base === 'period' && period !== 'total' ? { start, end } : null;
  const atLatest = atCurrent ?? (!periodSpanValue || periodSpanValue.end >= today());
  const activeRangeKey = base === 'range'
    ? (rangeSel.key === 'custom' || rangeSel.key === 'saved' || !presets.some((p) => p.key === rangeSel.key)
      ? 'custom'
      : rangeSel.key)
    : '';

  const periodOptions = useMemo(() => PERIODS.map((item) => ({
    value: item.value,
    label: `${getPeriodLabel(item.value, locale)}${t('period.progressSuffix')}`,
  })), [locale, t]);

  const rangeOptions = useMemo(() => [
    ...presets.map((item) => ({
      value: item.key,
      label: item.label,
      title: item.hint,
    })),
    {
      value: 'custom',
      label: t('range.preset.custom'),
      title: undefined,
    },
  ], [presets, t]);

  const activeKey = base === 'period' ? `period:${period}` : `range:${activeRangeKey}`;

  const measurePill = useCallback(() => {
    const container = rowsRef.current;
    const target = activeBtnRef.current;
    if (!container || !target) {
      setPill((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    const cRect = container.getBoundingClientRect();
    const tRect = target.getBoundingClientRect();
    const next: PillRect = {
      x: tRect.left - cRect.left,
      y: tRect.top - cRect.top,
      w: tRect.width,
      h: tRect.height,
      ready: tRect.width > 0 && tRect.height > 0,
    };
    setPill((prev) => {
      if (
        prev.ready === next.ready &&
        Math.abs(prev.x - next.x) < 0.5 &&
        Math.abs(prev.y - next.y) < 0.5 &&
        Math.abs(prev.w - next.w) < 0.5 &&
        Math.abs(prev.h - next.h) < 0.5
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  useLayoutEffect(() => {
    if (!expanded) {
      setAnimatePill(false);
      return;
    }
    measurePill();
    const raf = requestAnimationFrame(() => setAnimatePill(true));
    return () => cancelAnimationFrame(raf);
  }, [expanded, activeKey, locale, measurePill]);

  useEffect(() => {
    if (!expanded) return;
    const container = rowsRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measurePill());
    observer.observe(container);
    return () => observer.disconnect();
  }, [expanded, measurePill]);

  const applyCustom = (s = draftStart, e = draftEnd) => {
    if (!isDayStr(s) || !isDayStr(e) || s > e) {
      onInvalid?.(t('common.invalidDateRange'));
      return;
    }
    onRange({ key: 'custom', start: s, end: e });
  };

  const activeSummaryLabel = base === 'period'
    ? `${getPeriodLabel(period, locale)}${t('period.progressSuffix')}`
    : (presets.find((p) => p.key === rangeSel.key)?.label || t('range.preset.custom'));

  const fullSpanText = base === 'period'
    ? (period === 'total' ? `${start} ~ ${end}` : spanLabel(periodSpanValue, locale))
    : spanLabel({ start, end }, locale);

  const progressInfo = useMemo(() => computeSpanProgress(filter), [filter]);

  const setActiveBtn = (isActive: boolean) => (el: HTMLButtonElement | null) => {
    if (isActive) activeBtnRef.current = el;
  };

  return (
    <div className="flex flex-col rounded-[var(--radius-md)] border border-border-soft bg-surface/40">
      {/* Compact always-visible summary bar */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge variant="ok" className="gap-1.5">
            <CalendarDaysIcon size={12} trigger="none" />
            <span>{activeSummaryLabel}</span>
          </Badge>

          {!expanded && (
            base === 'period' && period !== 'total' ? (
              <div className="inline-flex max-w-full items-center gap-0.5 rounded-[var(--radius-sm)] border border-border-soft bg-card px-1 py-0.5">
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="h-6 w-6"
                  aria-label={t('period.prev')}
                  title={t('period.prev')}
                  onClick={() => onAnchor(shiftAnchor(period, anchor, -1))}
                >
                  <ChevronLeftIcon size={14} trigger="parent" />
                </Button>
                <span
                  className="whitespace-nowrap px-1 font-mono text-[0.6875rem] tabular-nums text-foreground"
                  title={spanLabel(periodSpan(period, anchor), locale)}
                >
                  {start} ~ {end}
                </span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="h-6 w-6"
                  aria-label={t('period.next')}
                  title={t('period.next')}
                  disabled={atLatest}
                  onClick={() => onAnchor(shiftAnchor(period, anchor, 1))}
                >
                  <ChevronRightIcon size={14} trigger="parent" />
                </Button>
                {!atLatest && (
                  <Button variant="outline" size="xs" className="h-6 px-2" onClick={() => onAnchor(today())} title={t('period.backToday')}>
                    {t('common.today')}
                  </Button>
                )}
              </div>
            ) : (
              <span className="whitespace-nowrap font-mono text-[0.6875rem] tabular-nums text-muted-foreground">
                {fullSpanText}
              </span>
            )
          )}
        </div>

        <Button
          variant="ghost"
          size="xs"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="text-muted-foreground hover:text-foreground touch-target"
        >
          <span>{expanded ? t('range.collapse') : t('range.expand')}</span>
          <ChevronDownIcon
            size={14}
            trigger="none"
            className={cn('transition-transform duration-[var(--dur-fast)]', expanded && 'rotate-180')}
          />
        </Button>
      </div>

      {/* Expanded controls: no divider between Period & Range, one shared floating pill gliding across both rows */}
      {expanded && (
        <div className="flex flex-col gap-3 border-t border-border-soft p-3">
          <div ref={rowsRef} className="relative flex flex-col gap-2">
            {/* Single shared floating active pill moving smoothly between Row 1 and Row 2 */}
            <span
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute left-0 top-0 z-10 rounded-[var(--radius-sm)] border border-border-soft/90 bg-card shadow-[var(--seg-active-shadow)]',
                animatePill && 'transition-[transform,width,height,opacity] duration-[var(--dur-base)] ease-[var(--ease-spring)]',
              )}
              style={{
                width: `${pill.w}px`,
                height: `${pill.h}px`,
                transform: `translate3d(${pill.x}px, ${pill.y}px, 0)`,
                opacity: pill.ready ? 1 : 0,
              }}
            />

            {/* Row 1: Period */}
            <div className="flex min-w-0 flex-col gap-1.5 lg:flex-row lg:items-center lg:gap-3">
              <div className="flex shrink-0 items-center justify-between gap-2 whitespace-nowrap lg:w-[116px]">
                <span className="flex items-center gap-2 whitespace-nowrap text-xs font-semibold text-foreground">
                  <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full transition-colors', base === 'period' ? 'bg-[var(--ok)]' : 'bg-border-strong')} />
                  {t('range.filter.period')}
                </span>
                <span className={cn('text-[0.6875rem]', base === 'period' ? 'font-medium text-[var(--ok)]' : 'text-subtle lg:hidden')}>
                  {t(base === 'period' ? 'common.active' : 'common.switchTo')}
                </span>
              </div>
              <div className="flex min-w-0 flex-1 flex-wrap items-center">
                <div
                  role="group"
                  aria-label={t('range.filter.period')}
                  className="flex max-w-full flex-wrap items-center gap-1 rounded-[var(--radius-md)] border border-border bg-secondary p-1"
                >
                  {periodOptions.map((opt) => {
                    const active = base === 'period' && period === opt.value;
                    return (
                      <button
                        key={opt.value}
                        ref={setActiveBtn(active)}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onPeriod(opt.value)}
                        className={cn(
                          'relative z-20 inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] bg-transparent px-2.5 text-xs font-medium whitespace-nowrap transition-colors duration-[var(--dur-fast)]',
                          active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Row 2: Range presets (no divider above!) */}
            <div className="flex min-w-0 flex-col gap-1.5 lg:flex-row lg:items-center lg:gap-3">
              <div className="flex shrink-0 items-center justify-between gap-2 whitespace-nowrap lg:w-[116px]">
                <span className="flex items-center gap-2 whitespace-nowrap text-xs font-semibold text-foreground">
                  <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full transition-colors', base === 'range' ? 'bg-[var(--ok)]' : 'bg-border-strong')} />
                  {t('range.filter.custom')}
                </span>
                <span className={cn('text-[0.6875rem]', base === 'range' ? 'font-medium text-[var(--ok)]' : 'text-subtle lg:hidden')}>
                  {t(base === 'range' ? 'common.active' : 'common.switchTo')}
                </span>
              </div>
              <div className="flex min-w-0 flex-1 flex-wrap items-center">
                <div
                  role="group"
                  aria-label={t('range.filter.custom')}
                  className="flex max-w-full flex-wrap items-center gap-1 rounded-[var(--radius-md)] border border-border bg-secondary p-1"
                >
                  {rangeOptions.map((opt) => {
                    const active = base === 'range' && activeRangeKey === opt.value;
                    return (
                      <button
                        key={opt.value}
                        ref={setActiveBtn(active)}
                        type="button"
                        title={opt.title}
                        aria-pressed={active}
                        onClick={() => {
                          if (opt.value === 'custom') applyCustom();
                          else {
                            const found = presets.find((p) => p.key === opt.value);
                            if (found) onRange({ key: found.key, start: found.start, end: found.end });
                          }
                        }}
                        className={cn(
                          'relative z-20 inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] bg-transparent px-2.5 text-xs font-medium whitespace-nowrap transition-colors duration-[var(--dur-fast)]',
                          active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Unified Time Controls & Time Progress Bar (always placed below 区间进度) */}
          <div className="flex flex-col gap-2 rounded-[var(--radius-sm)] bg-secondary/45 p-3 lg:ml-[128px]">
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              {base === 'period' && period !== 'total' ? (
                <div className="inline-flex max-w-full flex-wrap items-center gap-1">
                  <Button
                    variant="outline"
                    size="icon-xs"
                    className="h-8 w-8 bg-card"
                    aria-label={t('period.prev')}
                    title={t('period.prev')}
                    onClick={() => onAnchor(shiftAnchor(period, anchor, -1))}
                  >
                    <ChevronLeftIcon size={14} trigger="parent" />
                  </Button>
                  <span
                    className="inline-flex h-8 items-center rounded-[var(--radius-sm)] border border-border-soft bg-card px-2.5 font-mono text-xs tabular-nums text-foreground"
                    title={spanLabel(periodSpan(period, anchor), locale)}
                  >
                    {start} ~ {end}
                  </span>
                  <Button
                    variant="outline"
                    size="icon-xs"
                    className="h-8 w-8 bg-card"
                    aria-label={t('period.next')}
                    title={t('period.next')}
                    disabled={atLatest}
                    onClick={() => onAnchor(shiftAnchor(period, anchor, 1))}
                  >
                    <ChevronRightIcon size={14} trigger="parent" />
                  </Button>
                  {!atLatest && (
                    <Button variant="outline" size="xs" className="h-8 bg-card px-2.5" onClick={() => onAnchor(today())} title={t('period.backToday')}>
                      {t('common.today')}
                    </Button>
                  )}
                </div>
              ) : (
                <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:flex sm:w-auto sm:flex-wrap">
                  <Input
                    type="date"
                    aria-label={t('range.startDate')}
                    value={draftStart}
                    max={draftEnd || undefined}
                    onChange={(e) => onDraftStart(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') applyCustom(e.currentTarget.value, draftEnd); }}
                    className="h-8 min-w-0 bg-card px-2 font-mono text-xs sm:w-[168px] sm:flex-none"
                  />
                  <span className="text-xs text-subtle" aria-hidden="true">—</span>
                  <Input
                    type="date"
                    aria-label={t('range.endDate')}
                    value={draftEnd}
                    min={draftStart || undefined}
                    onChange={(e) => onDraftEnd(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') applyCustom(draftStart, e.currentTarget.value); }}
                    className="h-8 min-w-0 bg-card px-2 font-mono text-xs sm:w-[168px] sm:flex-none"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => applyCustom()}
                    className="col-span-3 justify-self-end sm:col-auto sm:justify-self-auto"
                  >
                    {t('range.apply')}
                  </Button>
                </div>
              )}

              <span className="font-mono text-[0.6875rem] tabular-nums text-muted-foreground sm:ml-auto">
                {progressInfo.showBar
                  ? `${t('range.elapsedProgress', { cur: progressInfo.elapsed, total: progressInfo.total })} · ${progressInfo.pct}%`
                  : fullSpanText}
              </span>
            </div>

            {progressInfo.showBar && (
              <Progress
                value={progressInfo.elapsed}
                max={progressInfo.total}
                ariaLabel={`${activeSummaryLabel} ${progressInfo.pct}%`}
                className="h-1.5 bg-border-soft"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
