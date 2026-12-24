import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  ActivityIcon,
  CalendarDaysIcon,
  ChevronRightIcon,
  EmptyState,
  FlameIcon,
  LayersIcon,
  Segmented,
  TrophyIcon,
} from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { COUNT_MODES, getCountModeLabel, getCountModeNote, getPlatformName, PLATFORM_META, PLATFORM_ORDER } from '@/lib/platforms';
import { userHue } from '@/lib/theme';
import { cn } from '@/lib/utils';
import type { CardCell, CountMode, DifficultyBucket, LeaderboardRow as LeaderboardRowData, Platform, Snapshot, SnapshotStats } from '@/types';

export function useCountMode(): [CountMode, (mode: CountMode) => void] {
  const [mode, setMode] = useState<CountMode>(() => {
    try {
      const saved = localStorage.getItem('oj_count_mode');
      return saved === 'period' || saved === 'global' || saved === 'both' ? saved : 'both';
    } catch {
      return 'both';
    }
  });
  useEffect(() => {
    try { localStorage.setItem('oj_count_mode', mode); } catch { /* ignore */ }
  }, [mode]);
  return [mode, setMode];
}

export function countCellValue(cell: CardCell | undefined, mode: CountMode, key: 'cur' | 'prev'): number {
  if (!cell) return 0;
  if (mode === 'period') return cell[key];
  return cell[key === 'cur' ? 'cur_first' : 'prev_first'] ?? cell[key];
}

export function CountValue({ value, sub, className = '' }: { value: number; sub?: number; className?: string }) {
  const { formatNumber } = useI18n();
  const showSub = sub !== undefined && sub !== value;
  return (
    <span className={cn('inline-flex items-baseline gap-1 font-mono tabular-nums', className)}>
      <span>{formatNumber(value)}</span>
      {showSub && (
        <em className="not-italic text-[0.72em] font-normal text-subtle">
          ({formatNumber(sub)})
        </em>
      )}
    </span>
  );
}

export function CountModeSwitch({
  mode,
  onChange,
  compact = false,
}: {
  mode: CountMode;
  onChange: (mode: CountMode) => void;
  compact?: boolean;
}) {
  const { t, locale } = useI18n();
  return (
    <Segmented
      value={mode}
      onValueChange={onChange}
      size={compact ? 'sm' : 'md'}
      ariaLabel={t('countMode.label')}
      options={COUNT_MODES.map((item) => ({
        value: item.value,
        label: getCountModeLabel(item.value, locale),
        title: getCountModeNote(item.value, locale),
      }))}
    />
  );
}

export function UserChip({ id, children, className }: { id: string; children: string; className?: string }) {
  return (
    <span
      className={cn('user-chip', className)}
      style={{ '--chip-h': userHue(id) } as CSSProperties}
    >
      {children}
    </span>
  );
}

export function PlatformDot({ platform }: { platform: Platform }) {
  return (
    <span
      className="oj-dot"
      style={{ background: PLATFORM_META[platform].accent }}
      aria-hidden="true"
    />
  );
}

export function DifficultyDistribution({ data, showSummary = false }: { data: DifficultyBucket[]; showSummary?: boolean }) {
  const { t, locale, formatNumber } = useI18n();
  const sections = useMemo(() => (
    PLATFORM_ORDER
      .map((platform) => ({
        platform,
        buckets: data.filter((row) => row.platform === platform),
      }))
      .filter((section) => section.buckets.length > 0)
  ), [data]);

  if (!sections.length) {
    return (
      <EmptyState
        icon="chart"
        size="sm"
        title={data.length ? t('dash.diffNoReliable') : t('dash.diffEmpty')}
      />
    );
  }

  const single = sections.length === 1;
  const maxBuckets = Math.max(...sections.map((s) => s.buckets.length));
  const useThreeCols = sections.length === 3 && maxBuckets <= 8;
  const gridCols = single ? 'grid-cols-1' : useThreeCols ? 'grid-cols-1 xl:grid-cols-3' : 'grid-cols-1 xl:grid-cols-2';
  // For 2-column grids, expand a lone trailing compact card across both columns to avoid an empty hole.
  const trailingSingle = !single && !useThreeCols && sections.length % 2 === 1 && !sections.some((s) => s.buckets.length > 12);

  return (
    <div className={cn('grid gap-4 min-w-0', gridCols)}>
      {sections.map(({ platform, buckets }, idx) => {
        const max = Math.max(...buckets.map((row) => row.count), 1);
        const total = buckets.reduce((sum, row) => sum + row.count, 0);
        let accumulated = 0;
        const median = buckets.find((row) => (accumulated += row.count) >= Math.ceil(total / 2))?.label || '—';
        const peak = buckets.reduce((best, row) => (row.count > best.count ? row : best), buckets[0]);
        const highest = [...buckets].reverse().find((row) => row.count > 0)?.label || '—';
        const isLast = idx === sections.length - 1;
        const wide = !single && !useThreeCols && (buckets.length > 12 || (trailingSingle && isLast));
        const accent = PLATFORM_META[platform].accent;

        return (
          <section
            key={platform}
            aria-label={`${getPlatformName(platform, locale)} ${t('dash.difficulty')}`}
            className={cn(
              'flex min-w-0 flex-col gap-3 rounded-[var(--radius-md)] border border-border bg-surface/50 p-4',
              wide && 'xl:col-span-2',
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <PlatformDot platform={platform} />
                <h3 className="truncate text-sm font-semibold text-foreground">
                  {getPlatformName(platform, locale)}
                </h3>
              </div>
              <span className="shrink-0 rounded-[var(--radius-xs)] bg-secondary px-2 py-0.5 font-mono text-[0.6875rem] font-medium tabular-nums text-muted-foreground">
                {formatNumber(total)} {t('common.problemsUnit')}
              </span>
            </div>

            <div
              className="histogram flex h-40 items-end gap-1.5 overflow-x-auto pb-1 pt-2"
              role="list"
              aria-label={`${getPlatformName(platform, locale)} ${t('dash.difficulty')}: ${total}`}
            >
              {buckets.map((row, i) => (
                <div
                  key={`${row.platform}-${row.label}-${i}`}
                  role="listitem"
                  title={`${row.label}: ${row.count}`}
                  aria-label={`${row.label}: ${formatNumber(row.count)}`}
                  className="flex h-full min-w-[40px] flex-1 flex-col items-center justify-end gap-1"
                >
                  <span className="font-mono text-[0.6875rem] tabular-nums text-muted-foreground">
                    {formatNumber(row.count)}
                  </span>
                  <div
                    className="w-full max-w-[32px] rounded-t-[var(--radius-xs)] transition-all duration-[var(--dur-base)] ease-[var(--ease-out)]"
                    style={{
                      height: `${Math.max(6, (row.count / max) * 72)}%`,
                      background: accent,
                    }}
                  />
                  <span className="max-w-full truncate font-mono text-[0.6875rem] text-subtle">
                    {row.label}
                  </span>
                </div>
              ))}
            </div>

            {showSummary && (
              <div className={cn('grid gap-2 rounded-[var(--radius-sm)] bg-secondary/60 p-3', useThreeCols ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4')}>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[0.6875rem] text-subtle">{t('dash.diffMedian')}</span>
                  <strong className="truncate font-mono text-sm font-semibold tabular-nums text-foreground">{median}</strong>
                </div>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[0.6875rem] text-subtle">{t('dash.diffPeak')}</span>
                  <strong className="truncate font-mono text-sm font-semibold tabular-nums text-foreground">{peak.label}</strong>
                </div>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[0.6875rem] text-subtle">{t('dash.diffHighest')}</span>
                  <strong className="truncate font-mono text-sm font-semibold tabular-nums text-foreground">{highest}</strong>
                </div>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[0.6875rem] text-subtle">{t('dash.diffTotal')}</span>
                  <strong className="font-mono text-sm font-semibold tabular-nums text-foreground">{formatNumber(total)}</strong>
                </div>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

export function PlatformSummaryList({
  rows,
  onSelect,
}: {
  rows: Snapshot['platforms'];
  onSelect?: (platform: Platform) => void;
  linked?: boolean;
}) {
  const { t, locale, formatNumber } = useI18n();
  if (!rows.length) {
    return <EmptyState icon="database" size="sm" title={t('dash.noPlatformData')} />;
  }
  return (
    <div className="flex flex-col divide-y divide-border-soft">
      {rows.map((row) => {
        const interactive = !!onSelect;
        const inner = (
          <>
            <PlatformDot platform={row.platform} />
            <strong className="min-w-0 flex-1 truncate text-left text-sm font-medium text-foreground">
              {getPlatformName(row.platform, locale)}
            </strong>
            <span className="font-mono text-xs tabular-nums text-foreground">
              {row.solved == null ? t('dash.noSolved') : t('dash.solvedCount', { n: formatNumber(row.solved) })}
            </span>
            <span className="hidden sm:inline font-mono text-[0.6875rem] tabular-nums text-subtle">
              {t('dash.cachedRecords', { n: formatNumber(row.cached_records) })}
              {row.status ? ` · ${row.status}` : ''}
            </span>
            {interactive && (
              <ChevronRightIcon size={14} trigger="none" className="shrink-0 text-subtle transition-colors group-hover:text-foreground" />
            )}
          </>
        );
        return interactive ? (
          <button
            key={row.platform}
            type="button"
            onClick={() => onSelect?.(row.platform)}
            className="group flex min-h-11 w-full items-center gap-3 rounded-[var(--radius-sm)] px-2 py-2 whitespace-normal hover:bg-secondary/60 transition-colors cursor-pointer"
          >
            {inner}
          </button>
        ) : (
          <div key={row.platform} className="flex min-h-11 w-full items-center gap-3 px-2 py-2">
            {inner}
          </div>
        );
      })}
    </div>
  );
}

export function StatCards({ stats }: { stats: SnapshotStats }) {
  const { t, formatNumber } = useI18n();
  const cards = [
    { label: t('stat.solved'), value: stats.solved, sub: t('stat.solved.sub'), icon: TrophyIcon },
    { label: t('stat.accepted'), value: stats.accepted_submissions, sub: t('stat.accepted.sub'), icon: LayersIcon },
    { label: t('stat.activeDays'), value: stats.active_days, sub: t('stat.activeDays.sub'), icon: CalendarDaysIcon },
    { label: t('stat.streak'), value: stats.longest_streak, sub: t('stat.streak.sub', { n: stats.current_streak }), icon: FlameIcon },
    { label: t('stat.peak'), value: stats.peak_count, sub: stats.peak_day || '—', icon: ActivityIcon },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
      {cards.map(({ label, value, sub, icon: Icon }) => (
        <div
          key={label}
          data-kubai-trigger=""
          className="flex min-w-0 flex-col gap-2 rounded-[var(--radius-md)] border border-border bg-surface/60 p-3 sm:p-4"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
            <span className="truncate">{label}</span>
            <Icon size={15} trigger="parent" className="text-subtle shrink-0" />
          </div>
          <strong className="font-mono text-2xl font-bold leading-none tabular-nums text-foreground">
            {formatNumber(value)}
          </strong>
          <small className="truncate font-mono text-[0.6875rem] text-subtle">{sub}</small>
        </div>
      ))}
    </div>
  );
}

export function LeaderboardRow({
  row,
  mode,
  previousLabel,
  onPick,
  getCell,
  compact = false,
}: {
  row: LeaderboardRowData;
  mode: CountMode;
  previousLabel?: string | null;
  onPick?: (user: { id: string; name: string }) => void;
  getCell: (cell: CardCell | undefined, mode: CountMode, key: 'cur' | 'prev') => number;
  compact?: boolean;
}) {
  const { t, locale, formatNumber } = useI18n();
  const move = row.prev_rank == null ? null : row.prev_rank - row.rank;
  const current = mode === 'period' ? row.cur : row.cur_first ?? row.cur;
  const currentSub = mode === 'both' ? row.cur : undefined;
  const previous = mode === 'period' ? row.prev : row.prev_first ?? row.prev;
  const previousSub = mode === 'both' ? row.prev : undefined;

  const rankCls =
    row.rank === 1 ? 'bg-[var(--rank-1-bg)] text-[var(--rank-1)] border-[var(--rank-1)]/30'
      : row.rank === 2 ? 'bg-[var(--rank-2-bg)] text-[var(--rank-2)] border-[var(--rank-2)]/30'
        : row.rank === 3 ? 'bg-[var(--rank-3-bg)] text-[var(--rank-3)] border-[var(--rank-3)]/30'
          : 'bg-secondary text-muted-foreground border-border-soft';

  const content = (
    <>
      <span className={cn('inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border font-mono text-xs font-bold tabular-nums', rankCls)}>
        {row.rank}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="truncate text-sm font-semibold text-foreground">{row.userName}</strong>
          <span className="truncate text-xs text-subtle">{row.groupName}</span>
          {!compact && move != null && move !== 0 && (
            <span className={cn('font-mono text-[0.6875rem] font-semibold tabular-nums', move > 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]')}>
              {move > 0 ? `▲${move}` : `▼${-move}`}
            </span>
          )}
        </div>
        {!compact && (
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {PLATFORM_ORDER.map((platform) => {
              const cell = row.cells[platform];
              if (!cell) return null;
              const value = getCell(cell, mode, 'cur');
              const sub = mode === 'both' ? cell.cur : undefined;
              if (value === 0 && (sub === undefined || sub === 0)) return null;
              return (
                <span
                  key={platform}
                  title={`${getPlatformName(platform, locale)}: ${formatNumber(value)}${cell.approx ? ` · ${t('insights.approxNote')}` : ''}`}
                  className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] bg-secondary/80 px-1.5 py-0.5 text-[0.6875rem] font-mono tabular-nums text-foreground"
                >
                  <i className="h-1.5 w-1.5 rounded-full" style={{ background: PLATFORM_META[platform].accent }} />
                  <CountValue value={value} sub={sub} />
                  {cell.approx && <span className="text-[var(--warn)]">*</span>}
                </span>
              );
            })}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-0.5">
        <span className="text-sm font-bold text-foreground">
          <CountValue value={current} sub={currentSub} />
          <span className="ml-1 text-xs font-normal text-subtle">{t('common.problemsUnit')}</span>
        </span>
        <span className="font-mono text-[0.6875rem] text-subtle">
          {!compact && previousLabel ? (
            <>
              {previousLabel} <CountValue value={previous} sub={previousSub} /> ·{' '}
            </>
          ) : null}
          {t('insights.activeDaysShort', { n: row.active_days })}
        </span>
      </div>
    </>
  );

  if (onPick) {
    return (
      <button
        type="button"
        onClick={() => onPick({ id: row.userId, name: row.userName })}
        title={t('insights.pickHint')}
        className="flex w-full items-center gap-3 rounded-[var(--radius-sm)] px-3 py-3 text-left whitespace-normal transition-colors hover:bg-secondary/60 cursor-pointer"
      >
        {content}
      </button>
    );
  }
  return <div className="flex w-full items-center gap-3 px-3 py-3">{content}</div>;
}

export function LeaderboardList({
  rows,
  mode,
  previousLabel,
  onPick,
  getCell,
  empty,
  compact = false,
}: {
  rows: LeaderboardRowData[];
  mode: CountMode;
  previousLabel?: string | null;
  onPick?: (user: { id: string; name: string }) => void;
  getCell: (cell: CardCell | undefined, mode: CountMode, key: 'cur' | 'prev') => number;
  empty?: string;
  compact?: boolean;
}) {
  const { t } = useI18n();
  if (!rows.length) {
    return <EmptyState icon="trophy" size="md" title={empty || t('insights.emptyRank')} />;
  }
  return (
    <div className="flex flex-col divide-y divide-border-soft">
      {rows.map((row) => (
        <LeaderboardRow
          key={row.userId}
          row={row}
          mode={mode}
          previousLabel={previousLabel}
          onPick={onPick}
          getCell={getCell}
          compact={compact}
        />
      ))}
    </div>
  );
}
