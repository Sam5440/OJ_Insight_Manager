import { useMemo } from 'react';
import { Badge, Button, ChevronLeftIcon, ChevronRightIcon, Input, Segmented } from '@/components/ui';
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

/**
 * 全站统一时间筛选：周期进度与区间进度合并为一个面板，双行显示。
 * 第一行按周期切换（可前后翻页），第二行按预设/自定义区间切换。
 * 日期草稿由 App 持有并传入，避免切页丢失；应用前会校验合法性。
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
  const { base, period, anchor, rangeSel, draftStart, draftEnd, start, end, atCurrent } = filter;
  const periodSpanValue = base === 'period' && period !== 'total' ? { start, end } : null;
  const canAdvance = atCurrent ?? (!periodSpanValue || periodSpanValue.end >= today());
  const activeRangeKey = base === 'range'
    ? (rangeSel.key === 'custom' || rangeSel.key === 'saved' || !presets.some((p) => p.key === rangeSel.key)
      ? 'custom'
      : rangeSel.key)
    : '';

  const applyCustom = (s = draftStart, e = draftEnd) => {
    if (!isDayStr(s) || !isDayStr(e) || s > e) {
      onInvalid?.(t('common.invalidDateRange'));
      return;
    }
    onRange({ key: 'custom', start: s, end: e });
  };

  return (
    <div className="flex flex-col divide-y divide-border-soft overflow-hidden rounded-[var(--radius-md)] border border-border-soft bg-surface/40">
      {/* Row 1: Period */}
      <div
        className={cn(
          'flex min-w-0 flex-col gap-2 p-3 md:flex-row md:items-center md:gap-3',
          base === 'period' && 'bg-secondary/35',
        )}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 whitespace-nowrap md:w-[168px]">
          <span className="flex items-center gap-2 whitespace-nowrap text-xs font-semibold text-foreground">
            <span className={cn('h-1.5 w-1.5 rounded-full', base === 'period' ? 'bg-[var(--ok)]' : 'bg-border-strong')} />
            {t('range.filter.period')}
          </span>
          <Badge variant={base === 'period' ? 'ok' : 'neutral'}>
            {t(base === 'period' ? 'common.active' : 'common.switchTo')}
          </Badge>
        </div>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <Segmented
            size="sm"
            value={base === 'period' ? period : ('' as CardPeriod)}
            onValueChange={(v) => onPeriod(v as CardPeriod)}
            ariaLabel={t('range.filter.period')}
            className="flex-wrap"
            options={PERIODS.map((item) => ({
              value: item.value,
              label: `${getPeriodLabel(item.value, locale)}${t('period.progressSuffix')}`,
              muted: base === 'range' && period === item.value,
            }))}
          />
          {base === 'period' && period !== 'total' && (
            <div className="flex items-center gap-1 rounded-[var(--radius-md)] border border-border bg-secondary p-1">
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('period.prev')}
                title={t('period.prev')}
                onClick={() => onAnchor(shiftAnchor(period, anchor, -1))}
              >
                <ChevronLeftIcon size={14} trigger="parent" />
              </Button>
              <span
                className="max-w-[190px] truncate px-1 font-mono text-[0.6875rem] tabular-nums text-muted-foreground"
                title={spanLabel(periodSpan(period, anchor), locale)}
              >
                {spanLabel(periodSpanValue, locale)}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('period.next')}
                title={t('period.next')}
                disabled={canAdvance}
                onClick={() => onAnchor(shiftAnchor(period, anchor, 1))}
              >
                <ChevronRightIcon size={14} trigger="parent" />
              </Button>
              {!canAdvance && (
                <Button variant="outline" size="xs" onClick={() => onAnchor(today())} title={t('period.backToday')}>
                  {t('common.today')}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Row 2: Custom / preset range */}
      <div
        className={cn(
          'flex min-w-0 flex-col gap-2 p-3 md:flex-row md:items-start md:gap-3',
          base === 'range' && 'bg-secondary/35',
        )}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 whitespace-nowrap md:w-[168px] md:pt-1">
          <span className="flex items-center gap-2 whitespace-nowrap text-xs font-semibold text-foreground">
            <span className={cn('h-1.5 w-1.5 rounded-full', base === 'range' ? 'bg-[var(--ok)]' : 'bg-border-strong')} />
            {t('range.filter.custom')}
          </span>
          <Badge variant={base === 'range' ? 'ok' : 'neutral'}>
            {t(base === 'range' ? 'common.active' : 'common.switchTo')}
          </Badge>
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
            options={[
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
            ]}
          />
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Input
              type="date"
              aria-label={t('range.startDate')}
              value={draftStart}
              max={draftEnd || undefined}
              onChange={(e) => onDraftStart(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') applyCustom(e.currentTarget.value, draftEnd); }}
              className="h-8 min-w-[130px] flex-1 font-mono text-xs"
            />
            <span className="text-xs text-subtle">—</span>
            <Input
              type="date"
              aria-label={t('range.endDate')}
              value={draftEnd}
              min={draftStart || undefined}
              onChange={(e) => onDraftEnd(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') applyCustom(draftStart, e.currentTarget.value); }}
              className="h-8 min-w-[130px] flex-1 font-mono text-xs"
            />
            <Button variant="secondary" size="sm" onClick={() => applyCustom()}>
              {t('range.apply')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
