import { useMemo } from 'react';
import { Badge, Button, ChevronLeftIcon, ChevronRightIcon, Input, Segmented } from '@/components/ui';
import { today } from '@/lib/date';
import { useI18n } from '@/lib/i18n';
import { getPeriodLabel, insightPresets, isDayStr, PERIODS, periodSpan, shiftAnchor, spanLabel, type InsightRange } from '@/lib/range';
import { cn } from '@/lib/utils';
import type { CardPeriod } from '@/types';

type RangeBase = 'period' | 'range';

/**
 * Shared cycle / custom-range filter.
 * Fixes prior `onBlur` premature validation bug: applies cleanly via button click,
 * Enter key, or when both dates are changed to a valid ordered range.
 */
export default function ProgressRangeControls({
  base,
  period,
  anchor,
  rangeSel,
  draftStart,
  draftEnd,
  rangeLabel,
  atCurrent,
  onPeriod,
  onAnchor,
  onRange,
  onDraftStart,
  onDraftEnd,
  onInvalid,
}: {
  base: RangeBase;
  period: CardPeriod;
  anchor: string;
  rangeSel: InsightRange;
  draftStart: string;
  draftEnd: string;
  rangeLabel?: string;
  atCurrent?: boolean;
  onPeriod: (period: CardPeriod) => void;
  onAnchor: (anchor: string) => void;
  onRange: (range: InsightRange) => void;
  onDraftStart: (day: string) => void;
  onDraftEnd: (day: string) => void;
  onInvalid?: (message: string) => void;
}) {
  const { t, locale } = useI18n();
  const presets = useMemo(() => insightPresets(locale), [locale]);
  const span = base === 'period' && period !== 'total' ? periodSpan(period, anchor) : null;
  const canAdvance = atCurrent ?? (!span || span.end >= today());

  const applyCustom = (s = draftStart, e = draftEnd) => {
    if (!isDayStr(s) || !isDayStr(e) || s > e) {
      onInvalid?.(t('common.invalidDateRange'));
      return;
    }
    onRange({ key: 'custom', start: s, end: e });
  };

  return (
    <div className="grid gap-3 md:grid-cols-2 min-w-0">
      {/* Block 1: Period */}
      <div
        className={cn(
          'flex min-w-0 flex-col gap-3 rounded-[var(--radius-lg)] border p-3 transition-colors',
          base === 'period' ? 'border-border-strong bg-card' : 'border-border bg-surface/50 opacity-85 hover:opacity-100',
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">{t('range.filter.period')}</span>
          <Badge variant={base === 'period' ? 'ok' : 'neutral'}>
            {t(base === 'period' ? 'common.active' : 'common.switchTo')}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
              <span className="max-w-[190px] truncate px-1 font-mono text-[0.6875rem] tabular-nums text-muted-foreground" title={rangeLabel || spanLabel(span, locale)}>
                {spanLabel(span, locale)}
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

      {/* Block 2: Custom Range */}
      <div
        className={cn(
          'flex min-w-0 flex-col gap-3 rounded-[var(--radius-lg)] border p-3 transition-colors',
          base === 'range' ? 'border-border-strong bg-card' : 'border-border bg-surface/50 opacity-85 hover:opacity-100',
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">{t('range.filter.custom')}</span>
          <Badge variant={base === 'range' ? 'ok' : 'neutral'}>
            {t(base === 'range' ? 'common.active' : 'common.switchTo')}
          </Badge>
        </div>

        <div className="flex flex-col gap-2">
          <Segmented
            size="sm"
            value={base === 'range' ? rangeSel.key : ''}
            onValueChange={(key) => {
              if (key === 'custom') applyCustom();
              else {
                const found = presets.find((p) => p.key === key);
                if (found) onRange(found);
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
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              aria-label={t('range.startDate')}
              value={draftStart}
              max={draftEnd || undefined}
              onChange={(e) => onDraftStart(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') applyCustom(e.currentTarget.value, draftEnd); }}
              className="h-8 flex-1 min-w-[130px] font-mono text-xs"
            />
            <span className="text-xs text-subtle">—</span>
            <Input
              type="date"
              aria-label={t('range.endDate')}
              value={draftEnd}
              min={draftStart || undefined}
              onChange={(e) => onDraftEnd(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') applyCustom(draftStart, e.currentTarget.value); }}
              className="h-8 flex-1 min-w-[130px] font-mono text-xs"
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
