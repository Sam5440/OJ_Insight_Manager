import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, CalendarDaysIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, Input, Segmented } from '@/components/ui';
import { today } from '@/lib/date';
import { useI18n } from '@/lib/i18n';
import {
  getPeriodLabel,
  insightPresets,
  isDayStr,
  PERIODS,
  periodSpan,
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

/**
 * 全站统一时间筛选：
 * - 顶部始终显示紧凑摘要条（当前生效周期/区间 + 前后翻页 + 展开/收起按钮），避免手机与折叠屏首屏被筛选器占满；
 * - 展开后呈现简洁双行面板（第一行周期进度，第二行预设/自定义区间），去除多层嵌套边框。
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
    muted: base === 'range' && period === item.value,
  })), [locale, t, base, period]);

  const rangeOptions = useMemo(() => [
    ...presets.map((item) => ({
      value: item.key,
      label: item.label,
      title: item.hint,
      muted: base === 'period' && rangeSel.key === item.key,
    })),
    {
      value: 'custom',
      label: t('range.preset.custom'),
      muted: base === 'period' && rangeSel.key === 'custom',
    },
  ], [presets, t, base, rangeSel.key]);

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
    : `${start} ~ ${end}`;

  return (
    <div className="flex flex-col rounded-[var(--radius-md)] border border-border-soft bg-surface/40">
      {/* Compact always-visible summary bar */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge variant="ok" className="gap-1.5">
            <CalendarDaysIcon size={12} trigger="none" />
            <span>{activeSummaryLabel}</span>
          </Badge>

          {base === 'period' && period !== 'total' ? (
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
          )}
        </div>

        <Button
          variant="ghost"
          size="xs"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="text-muted-foreground hover:text-foreground touch-target"
        >
          <span>{expanded ? '收起' : '切换时间'}</span>
          <ChevronDownIcon
            size={14}
            trigger="none"
            className={cn('transition-transform duration-[var(--dur-fast)]', expanded && 'rotate-180')}
          />
        </Button>
      </div>

      {/* Expanded clean two-row controls */}
      {expanded && (
        <div className="flex flex-col divide-y divide-border-soft border-t border-border-soft">
          {/* Row 1: Period */}
          <div
            className={cn(
              'flex min-w-0 flex-col gap-2 p-3 lg:flex-row lg:items-center lg:gap-3',
              base === 'period' && 'bg-secondary/35',
            )}
          >
            <div className="flex shrink-0 items-center justify-between gap-2 whitespace-nowrap lg:w-[132px]">
              <span className="flex items-center gap-2 whitespace-nowrap text-xs font-semibold text-foreground">
                <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', base === 'period' ? 'bg-[var(--ok)]' : 'bg-border-strong')} />
                {t('range.filter.period')}
              </span>
              <span className={cn('text-[0.6875rem]', base === 'period' ? 'font-medium text-[var(--ok)]' : 'text-subtle lg:hidden')}>
                {t(base === 'period' ? 'common.active' : 'common.switchTo')}
              </span>
            </div>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <Segmented
                size="sm"
                value={base === 'period' ? period : ('' as CardPeriod)}
                onValueChange={(v) => onPeriod(v as CardPeriod)}
                ariaLabel={t('range.filter.period')}
                className="flex-wrap"
                options={periodOptions}
              />
            </div>
          </div>

          {/* Row 2: Custom / preset range */}
          <div
            className={cn(
              'flex min-w-0 flex-col gap-2 p-3 lg:flex-row lg:items-start lg:gap-3',
              base === 'range' && 'bg-secondary/35',
            )}
          >
            <div className="flex shrink-0 items-center justify-between gap-2 whitespace-nowrap lg:w-[132px] lg:pt-1.5">
              <span className="flex items-center gap-2 whitespace-nowrap text-xs font-semibold text-foreground">
                <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', base === 'range' ? 'bg-[var(--ok)]' : 'bg-border-strong')} />
                {t('range.filter.custom')}
              </span>
              <span className={cn('text-[0.6875rem]', base === 'range' ? 'font-medium text-[var(--ok)]' : 'text-subtle lg:hidden')}>
                {t(base === 'range' ? 'common.active' : 'common.switchTo')}
              </span>
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Segmented
                size="sm"
                value={activeRangeKey}
                onValueChange={(key) => {
                  if (key === 'custom') applyCustom();
                  else {
                    const found = presets.find((p) => p.key === key);
                    if (found) onRange({ key: found.key, start: found.start, end: found.end });
                  }
                }}
                ariaLabel={t('range.filter.custom')}
                className="flex-wrap"
                options={rangeOptions}
              />
              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:flex sm:flex-wrap">
                <Input
                  type="date"
                  aria-label={t('range.startDate')}
                  value={draftStart}
                  max={draftEnd || undefined}
                  onChange={(e) => onDraftStart(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') applyCustom(e.currentTarget.value, draftEnd); }}
                  className="h-8 min-w-0 px-2 font-mono text-xs sm:w-[152px] sm:flex-none"
                />
                <span className="text-xs text-subtle" aria-hidden="true">—</span>
                <Input
                  type="date"
                  aria-label={t('range.endDate')}
                  value={draftEnd}
                  min={draftStart || undefined}
                  onChange={(e) => onDraftEnd(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') applyCustom(draftStart, e.currentTarget.value); }}
                  className="h-8 min-w-0 px-2 font-mono text-xs sm:w-[152px] sm:flex-none"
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
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
