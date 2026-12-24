import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIcon,
  AlertTriangleIcon,
  Badge,
  Button,
  CalendarDaysIcon,
  Card,
  CardHeader,
  CardTitleGroup,
  ClockIcon,
  CodeIcon,
  EmptyState,
  ExternalLinkIcon,
  Field,
  FlameIcon,
  InlineNotice,
  LayersIcon,
  LineChartIcon,
  MoonIcon,
  RefreshIcon,
  RotateCcwIcon,
  Segmented,
  Select,
  ShieldCheckIcon,
  Skeleton,
  SparklesIcon,
  SunIcon,
  TrendingUpIcon,
  TrophyIcon,
  XIcon,
} from '@/components/ui';
import { api, isTauri } from '@/lib/api';
import { today } from '@/lib/date';
import { errText } from '@/lib/errors';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { getPlatformName, PLATFORM_ORDER } from '@/lib/platforms';
import { isDayStr } from '@/lib/range';
import { cn } from '@/lib/utils';
import type {
  GroupInfo,
  HallAward,
  HallAwardEntry,
  HallAwardId,
  HallCategory,
  HallMedalRow,
  HallOfFameData,
  Platform,
  UserLite,
} from '@/types';
import { PlatformDot, UserChip } from './AnalyticsPrimitives';
import { PageHeader } from './PageChrome';
import ProgressRangeControls, { type TimeFilterControls } from './ProgressRangeControls';
import UserDetailModal from './UserDetailModal';

type ScopeMode = 'all' | 'range';
type CategoryFilter = 'all' | HallCategory;

const CATEGORY_ORDER: HallCategory[] = ['grit', 'burst', 'peak', 'precision', 'fun'];

const AWARD_ICON: Record<HallAwardId, typeof TrophyIcon> = {
  grit_solved: ShieldCheckIcon,
  grit_unsolved: FlameIcon,
  daily_best_ac: TrophyIcon,
  daily_grinder: LayersIcon,
  hourly_blitz: ActivityIcon,
  weekly_king: CalendarDaysIcon,
  streak_master: FlameIcon,
  hardest_problem: SparklesIcon,
  rating_peak: LineChartIcon,
  rating_surge: TrendingUpIcon,
  long_comeback: ClockIcon,
  daily_wrong_grit: AlertTriangleIcon,
  oneshot_streak: SparklesIcon,
  repeat_ac: RotateCcwIcon,
  midnight_owl: MoonIcon,
  early_bird: SunIcon,
  tle_master: ClockIcon,
  ce_slayer: CodeIcon,
  re_collector: AlertTriangleIcon,
  avg_difficulty: TrendingUpIcon,
  blue_plus_hunter: ShieldCheckIcon,
  morning_discipline: SunIcon,
  cpp_purity: CodeIcon,
  template_master: LayersIcon,
};

const AWARD_UNIT_KEY: Record<HallAwardId, I18nKey> = {
  grit_solved: 'hall.unit.times',
  grit_unsolved: 'hall.unit.times',
  daily_best_ac: 'hall.unit.problems',
  daily_grinder: 'hall.unit.subs',
  hourly_blitz: 'hall.unit.problems',
  weekly_king: 'hall.unit.problems',
  streak_master: 'hall.unit.days',
  hardest_problem: 'hall.unit.score',
  rating_peak: 'hall.unit.rating',
  rating_surge: 'hall.unit.rating',
  long_comeback: 'hall.unit.days',
  daily_wrong_grit: 'hall.unit.times',
  oneshot_streak: 'hall.unit.streakProblems',
  repeat_ac: 'hall.unit.times',
  midnight_owl: 'hall.unit.subs',
  early_bird: 'hall.unit.subs',
  tle_master: 'hall.unit.times',
  ce_slayer: 'hall.unit.times',
  re_collector: 'hall.unit.times',
  avg_difficulty: 'hall.unit.avgScore',
  blue_plus_hunter: 'hall.unit.problems',
  morning_discipline: 'hall.unit.percent',
  cpp_purity: 'hall.unit.percent',
  template_master: 'hall.unit.problems',
};

const CATEGORY_TONE: Record<HallCategory, 'neutral' | 'ok' | 'warn' | 'bad' | 'info'> = {
  grit: 'bad',
  burst: 'ok',
  peak: 'info',
  precision: 'warn',
  fun: 'neutral',
};

function awardTitleKey(id: HallAwardId): I18nKey {
  return `hall.awards.${id}.title` as I18nKey;
}

function awardDescKey(id: HallAwardId): I18nKey {
  return `hall.awards.${id}.desc` as I18nKey;
}

function rankStyle(rank: number): {
  badge: string;
  card: string;
  labelKey: I18nKey | null;
} {
  if (rank === 1) {
    return {
      badge: 'bg-[var(--rank-1-bg)] text-[var(--rank-1)] border-[var(--rank-1)]/35',
      card: 'border-[var(--rank-1)]/30 bg-[var(--rank-1-bg)]/55',
      labelKey: 'hall.rank.1',
    };
  }
  if (rank === 2) {
    return {
      badge: 'bg-[var(--rank-2-bg)] text-[var(--rank-2)] border-[var(--rank-2)]/35',
      card: 'border-[var(--rank-2)]/30 bg-[var(--rank-2-bg)]/55',
      labelKey: 'hall.rank.2',
    };
  }
  if (rank === 3) {
    return {
      badge: 'bg-[var(--rank-3-bg)] text-[var(--rank-3)] border-[var(--rank-3)]/35',
      card: 'border-[var(--rank-3)]/30 bg-[var(--rank-3-bg)]/55',
      labelKey: 'hall.rank.3',
    };
  }
  return {
    badge: 'bg-secondary text-muted-foreground border-border-soft',
    card: 'border-border-soft bg-surface/50',
    labelKey: null,
  };
}

function formatPrimaryValue(awardId: HallAwardId, value: number, formatNumber: (n: number) => string): string {
  if (awardId === 'rating_surge') return `+${formatNumber(value)}`;
  if (awardId === 'morning_discipline') return value.toFixed(1);
  if (awardId === 'cpp_purity') return value.toFixed(2);
  return formatNumber(value);
}

function PlatformDotsInline({
  platforms,
  locale,
}: {
  platforms: Platform[];
  locale: 'zh-CN' | 'en-US';
}) {
  if (!platforms.length) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1" title={platforms.map((p) => getPlatformName(p, locale)).join(' / ')}>
      {platforms.slice(0, 4).map((p) => (
        <PlatformDot key={p} platform={p} />
      ))}
    </span>
  );
}

function EntryEvidence({
  awardId,
  entry,
}: {
  awardId: HallAwardId;
  entry: HallAwardEntry;
}) {
  const { t, locale, formatNumber } = useI18n();
  const problemHref = entry.problem_url || entry.submission_url || '';
  const problemLabel = entry.problem_name || entry.problem_id || '';
  const hasDateRange = !!(entry.day && entry.end_day && entry.end_day !== entry.day);
  const dateText = hasDateRange ? `${entry.day} ~ ${entry.end_day}` : (entry.day || '');

  const metaParts: ReactNode[] = [];

  if (awardId === 'grit_solved' && entry.meta.total_attempts != null) {
    metaParts.push(
      <Badge key="solved" variant="ok" className="px-1.5 py-0.5 text-[0.625rem]">
        {t('hall.meta.solved')}
      </Badge>,
    );
    metaParts.push(
      <span key="tot" className="font-mono text-[0.6875rem] tabular-nums text-subtle">
        {t('hall.meta.totalAttempts', { n: formatNumber(entry.meta.total_attempts) })}
      </span>,
    );
  } else if (awardId === 'grit_unsolved') {
    metaParts.push(
      <Badge key="unsolved" variant="bad" className="px-1.5 py-0.5 text-[0.625rem]">
        {t('hall.meta.unsolved')}
      </Badge>,
    );
  } else if (awardId === 'daily_best_ac' && entry.meta.total_ac_subs != null && entry.meta.total_ac_subs !== entry.value) {
    metaParts.push(
      <span key="acsubs" className="font-mono text-[0.6875rem] tabular-nums text-subtle">
        {t('hall.meta.totalAcSubs', { n: formatNumber(entry.meta.total_ac_subs) })}
      </span>,
    );
  } else if (awardId === 'daily_grinder' && entry.meta.ac_count != null && entry.meta.wrong_count != null) {
    metaParts.push(
      <span key="grinder" className="font-mono text-[0.6875rem] tabular-nums text-subtle">
        {t('hall.meta.acAndTotal', {
          ac: formatNumber(entry.meta.ac_count),
          wrong: formatNumber(entry.meta.wrong_count),
        })}
      </span>,
    );
  } else if (awardId === 'hourly_blitz' && entry.time_label) {
    metaParts.push(
      <span key="win" className="font-mono text-[0.6875rem] tabular-nums text-muted-foreground">
        {entry.time_label}
      </span>,
    );
  } else if (awardId === 'hardest_problem') {
    if (entry.meta.diff_label && entry.platform === 'luogu') {
      metaParts.push(
        <Badge key="dl" variant="neutral" className="px-1.5 py-0.5 text-[0.625rem]">
          {entry.meta.diff_label}
        </Badge>,
      );
    }
    if (entry.meta.is_estimated) {
      metaParts.push(
        <Badge key="est" variant="warn" className="px-1.5 py-0.5 text-[0.625rem]">
          {t('hall.meta.estimated')}
        </Badge>,
      );
    }
  } else if (awardId === 'rating_peak') {
    if (entry.meta.delta != null) {
      const sign = entry.meta.delta > 0 ? '+' : '';
      metaParts.push(
        <span
          key="delta"
          className={cn(
            'font-mono text-[0.6875rem] font-semibold tabular-nums',
            entry.meta.delta > 0 ? 'text-[var(--ok)]' : entry.meta.delta < 0 ? 'text-[var(--bad)]' : 'text-subtle',
          )}
        >
          {`${sign}${formatNumber(entry.meta.delta)}`}
        </span>,
      );
    }
    if (entry.meta.rank != null) {
      metaParts.push(
        <span key="crank" className="font-mono text-[0.6875rem] tabular-nums text-subtle">
          {t('hall.meta.contestRank', { n: formatNumber(entry.meta.rank) })}
        </span>,
      );
    }
  } else if (awardId === 'rating_surge') {
    if (entry.meta.old_rating != null && entry.meta.new_rating != null) {
      metaParts.push(
        <span key="move" className="font-mono text-[0.6875rem] tabular-nums text-muted-foreground">
          {t('hall.meta.ratingMove', {
            old: formatNumber(entry.meta.old_rating),
            new: formatNumber(entry.meta.new_rating),
          })}
        </span>,
      );
    }
    if (entry.meta.rank != null) {
      metaParts.push(
        <span key="crank" className="font-mono text-[0.6875rem] tabular-nums text-subtle">
          {t('hall.meta.contestRank', { n: formatNumber(entry.meta.rank) })}
        </span>,
      );
    }
  } else if (awardId === 'long_comeback' && entry.meta.wrong_count != null) {
    metaParts.push(
      <span key="wc" className="font-mono text-[0.6875rem] tabular-nums text-subtle">
        {t('hall.meta.wrongCount', { n: formatNumber(entry.meta.wrong_count) })}
      </span>,
    );
  } else if (awardId === 'daily_wrong_grit' && entry.meta.ac_count != null) {
    metaParts.push(
      <span key="acday" className="font-mono text-[0.6875rem] tabular-nums text-subtle">
        {t('hall.meta.acOnDay', { n: formatNumber(entry.meta.ac_count) })}
      </span>,
    );
  } else if (awardId === 'midnight_owl') {
    if (entry.time_label) {
      metaParts.push(
        <span key="tm" className="font-mono text-[0.6875rem] tabular-nums text-muted-foreground">
          {t('hall.meta.latestTime', { t: entry.time_label })}
        </span>,
      );
    }
    if (entry.meta.ac_count != null && entry.meta.ac_count > 0) {
      metaParts.push(
        <span key="acday" className="font-mono text-[0.6875rem] tabular-nums text-subtle">
          {t('hall.meta.acOnDay', { n: formatNumber(entry.meta.ac_count) })}
        </span>,
      );
    }
  } else if (awardId === 'early_bird') {
    if (entry.time_label) {
      metaParts.push(
        <span key="tm" className="font-mono text-[0.6875rem] tabular-nums text-muted-foreground">
          {t('hall.meta.earliestTime', { t: entry.time_label })}
        </span>,
      );
    }
    if (entry.meta.ac_count != null && entry.meta.ac_count > 0) {
      metaParts.push(
        <span key="acday" className="font-mono text-[0.6875rem] tabular-nums text-subtle">
          {t('hall.meta.acOnDay', { n: formatNumber(entry.meta.ac_count) })}
        </span>,
      );
    }
  } else if ((awardId === 'tle_master' || awardId === 're_collector') && entry.meta.solved !== undefined) {
    metaParts.push(
      <Badge
        key="state"
        variant={entry.meta.solved ? 'ok' : 'neutral'}
        className="px-1.5 py-0.5 text-[0.625rem]"
      >
        {t(entry.meta.solved ? 'hall.meta.solved' : 'hall.meta.unsolved')}
      </Badge>,
    );
  } else if (awardId === 'avg_difficulty' && entry.meta.graded_count != null) {
    metaParts.push(
      <span key="gs" className="font-mono text-[0.6875rem] tabular-nums text-subtle">
        {t('hall.meta.gradedSample', { n: formatNumber(entry.meta.graded_count) })}
      </span>,
    );
  } else if (awardId === 'blue_plus_hunter') {
    if (entry.meta.ratio_pct != null && entry.meta.luogu_total != null) {
      metaParts.push(
        <span key="lr" className="font-mono text-[0.6875rem] tabular-nums text-subtle">
          {t('hall.meta.luoguRatio', {
            pct: entry.meta.ratio_pct.toFixed(1),
            total: formatNumber(entry.meta.luogu_total),
          })}
        </span>,
      );
    }
    if (entry.meta.purple_plus != null && entry.meta.purple_plus > 0) {
      metaParts.push(
        <Badge key="pp" variant="info" className="px-1.5 py-0.5 text-[0.625rem]">
          {t('hall.meta.purplePlus', { n: formatNumber(entry.meta.purple_plus) })}
        </Badge>,
      );
    }
  } else if (awardId === 'morning_discipline') {
    if (entry.meta.part_count != null && entry.meta.total_count != null) {
      metaParts.push(
        <span key="pt" className="font-mono text-[0.6875rem] tabular-nums text-subtle">
          {t('hall.meta.partTotal', {
            part: formatNumber(entry.meta.part_count),
            total: formatNumber(entry.meta.total_count),
          })}
        </span>,
      );
    }
    if (entry.meta.sleep_zero_count === 0) {
      metaParts.push(
        <Badge key="sz" variant="ok" className="px-1.5 py-0.5 text-[0.625rem]">
          {t('hall.meta.sleepZero')}
        </Badge>,
      );
    }
  } else if (awardId === 'cpp_purity') {
    if (entry.meta.lang_name) {
      metaParts.push(
        <Badge key="lang" variant="neutral" className="px-1.5 py-0.5 text-[0.625rem]">
          {entry.meta.lang_name}
        </Badge>,
      );
    }
    if (entry.meta.part_count != null && entry.meta.total_count != null) {
      metaParts.push(
        <span key="pt" className="font-mono text-[0.6875rem] tabular-nums text-subtle">
          {t('hall.meta.partTotal', {
            part: formatNumber(entry.meta.part_count),
            total: formatNumber(entry.meta.total_count),
          })}
        </span>,
      );
    }
  } else if (awardId === 'template_master' && entry.meta.ratio_pct != null && entry.meta.total_ac != null) {
    metaParts.push(
      <span key="tr" className="font-mono text-[0.6875rem] tabular-nums text-subtle">
        {t('hall.meta.totalAcRatio', {
          pct: entry.meta.ratio_pct.toFixed(1),
          total: formatNumber(entry.meta.total_ac),
        })}
      </span>,
    );
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-snug text-muted-foreground">
      {entry.platform && (
        <span className="inline-flex shrink-0 items-center gap-1" title={getPlatformName(entry.platform, locale)}>
          <PlatformDot platform={entry.platform} />
        </span>
      )}
      {!entry.platform && entry.platforms && entry.platforms.length > 0 && (
        <PlatformDotsInline platforms={entry.platforms} locale={locale} />
      )}

      {problemLabel && (
        problemHref ? (
          <a
            href={problemHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-w-0 max-w-full items-center gap-1 font-medium text-foreground hover:text-[var(--ok)] hover:underline"
            title={entry.problem_id ? `${entry.problem_id} · ${problemLabel}` : problemLabel}
          >
            <span className="truncate">{problemLabel}</span>
            <ExternalLinkIcon size={11} trigger="none" className="shrink-0 opacity-65" />
          </a>
        ) : (
          <span className="min-w-0 truncate font-medium text-foreground">{problemLabel}</span>
        )
      )}

      {!problemLabel && entry.contest_name && (
        <span className="min-w-0 truncate font-medium text-foreground" title={entry.contest_name}>
          {entry.contest_name}
        </span>
      )}

      {dateText && (
        <span className="shrink-0 font-mono text-[0.6875rem] tabular-nums text-subtle">
          {dateText}
        </span>
      )}

      {metaParts}
    </div>
  );
}

function MedalTableCard({
  rows,
  totalAwards,
  loading,
  focusUserId,
  onPickUser,
  onToggleFocus,
}: {
  rows: HallMedalRow[];
  totalAwards: number;
  loading: boolean;
  focusUserId: string;
  onPickUser: (user: { id: string; name: string }) => void;
  onToggleFocus: (userId: string) => void;
}) {
  const { t, formatNumber } = useI18n();
  const totalMedals = useMemo(() => rows.reduce((sum, r) => sum + r.medals, 0), [rows]);
  const podium = rows.slice(0, 3);

  return (
    <Card>
      <CardHeader>
        <CardTitleGroup
          eyebrow={t('hall.medal.eyebrow')}
          title={t('hall.medal.title')}
          description={t('hall.medal.desc')}
        />
        {rows.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-md)] bg-secondary/60 px-3 py-2 font-mono text-xs tabular-nums">
            <span>
              <strong className="text-foreground">{formatNumber(totalAwards)}</strong>{' '}
              <span className="text-subtle">{t('hall.medal.statAwards', { n: formatNumber(totalAwards) }).replace(String(formatNumber(totalAwards)), '').trim()}</span>
            </span>
            <span className="text-subtle">·</span>
            <span>
              <strong className="text-foreground">{formatNumber(totalMedals)}</strong>{' '}
              <span className="text-subtle">{t('hall.medal.statMedals', { n: formatNumber(totalMedals) }).replace(String(formatNumber(totalMedals)), '').trim()}</span>
            </span>
            <span className="text-subtle">·</span>
            <span>
              <strong className="text-foreground">{formatNumber(rows.length)}</strong>{' '}
              <span className="text-subtle">{t('hall.medal.statMembers', { n: formatNumber(rows.length) }).replace(String(formatNumber(rows.length)), '').trim()}</span>
            </span>
          </div>
        )}
      </CardHeader>

      {loading && !rows.length ? (
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 md:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-28 w-full rounded-[var(--radius-md)]" />
            ))}
          </div>
          <Skeleton className="h-40 w-full rounded-[var(--radius-md)]" />
        </div>
      ) : !rows.length ? (
        <EmptyState icon="trophy" size="sm" title={t('hall.medal.empty')} />
      ) : (
        <div className="flex flex-col gap-4 min-w-0">
          {/* Top-3 Medal Showcase */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 min-w-0">
            {podium.map((row) => {
              const st = rankStyle(row.rank);
              const focused = focusUserId === row.user_id;
              return (
                <div
                  key={row.user_id}
                  className={cn(
                    'flex min-w-0 flex-col gap-3 rounded-[var(--radius-md)] border p-3 transition-shadow',
                    st.card,
                    focused && 'ring-2 ring-[var(--ok)]',
                  )}
                >
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className={cn('inline-flex shrink-0 items-center rounded-[var(--radius-xs)] border px-2 py-0.5 font-mono text-[0.6875rem] font-bold tabular-nums', st.badge)}>
                      {st.labelKey ? `${t(st.labelKey)} #${row.rank}` : `#${row.rank}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => onToggleFocus(row.user_id)}
                      className={cn(
                        'shrink-0 rounded-[var(--radius-xs)] px-2 py-0.5 text-[0.6875rem] font-medium transition-colors cursor-pointer',
                        focused
                          ? 'bg-[var(--ok)] text-[var(--on-accent)]'
                          : 'bg-card/80 text-muted-foreground hover:bg-card hover:text-foreground',
                      )}
                    >
                      {t(focused ? 'hall.clearFocus' : 'hall.focusAction')}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onPickUser({ id: row.user_id, name: row.user_name })}
                    className="flex min-w-0 items-center gap-2 text-left cursor-pointer group"
                  >
                    <UserChip id={row.user_id} className="max-w-[70%] group-hover:underline">
                      {row.user_name}
                    </UserChip>
                    <span className="min-w-0 flex-1 truncate text-xs text-subtle">{row.group_name}</span>
                  </button>

                  <div className="grid grid-cols-4 gap-2 rounded-[var(--radius-sm)] bg-card/80 p-2 font-mono tabular-nums">
                    <div className="flex flex-col items-center gap-0.5">
                      <span className="text-[0.625rem] font-medium text-[var(--rank-1)]">{t('hall.medal.goldFull')}</span>
                      <strong className="text-base font-bold leading-none text-foreground">{formatNumber(row.gold)}</strong>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <span className="text-[0.625rem] font-medium text-[var(--rank-2)]">{t('hall.medal.silverFull')}</span>
                      <strong className="text-base font-bold leading-none text-foreground">{formatNumber(row.silver)}</strong>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <span className="text-[0.625rem] font-medium text-[var(--rank-3)]">{t('hall.medal.bronzeFull')}</span>
                      <strong className="text-base font-bold leading-none text-foreground">{formatNumber(row.bronze)}</strong>
                    </div>
                    <div className="flex flex-col items-center gap-0.5">
                      <span className="text-[0.625rem] font-medium text-subtle">{t('hall.medal.top10Short')}</span>
                      <strong className="text-base font-bold leading-none text-muted-foreground">{formatNumber(row.top10)}</strong>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Complete Ranked Medal List */}
          <div className="flex flex-col divide-y divide-border-soft rounded-[var(--radius-md)] border border-border-soft bg-surface/35 overflow-hidden">
            {rows.map((row) => {
              const st = rankStyle(row.rank);
              const focused = focusUserId === row.user_id;
              const shownHighlights = row.highlights.slice(0, 3);
              const extraHighlights = row.highlights.length - shownHighlights.length;
              return (
                <div
                  key={row.user_id}
                  className={cn(
                    'flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 transition-colors',
                    focused ? 'bg-[var(--ok-bg)] ring-1 ring-inset ring-[var(--ok)]/45' : 'hover:bg-secondary/45',
                  )}
                >
                  <span className={cn('inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-xs)] border font-mono text-xs font-bold tabular-nums', st.badge)}>
                    {row.rank}
                  </span>

                  <div className="flex min-w-0 flex-1 basis-[180px] flex-col gap-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onPickUser({ id: row.user_id, name: row.user_name })}
                        className="truncate text-sm font-semibold text-foreground hover:text-[var(--ok)] hover:underline cursor-pointer"
                      >
                        {row.user_name}
                      </button>
                      <span className="truncate text-xs text-subtle">{row.group_name}</span>
                    </div>
                    {shownHighlights.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        {shownHighlights.map((h) => (
                          <Badge
                            key={`${h.award_id}-${h.rank}`}
                            variant="outline"
                            className={cn(
                              'px-1.5 py-0.5 text-[0.625rem]',
                              h.rank === 1 && 'border-[var(--rank-1)]/35 bg-[var(--rank-1-bg)] text-[var(--rank-1)]',
                              h.rank === 2 && 'border-[var(--rank-2)]/35 bg-[var(--rank-2-bg)] text-[var(--rank-2)]',
                              h.rank === 3 && 'border-[var(--rank-3)]/35 bg-[var(--rank-3-bg)] text-[var(--rank-3)]',
                            )}
                          >
                            {`${t(awardTitleKey(h.award_id))}${h.count > 1 ? ` ×${h.count}` : ''}`}
                          </Badge>
                        ))}
                        {extraHighlights > 0 && (
                          <span className="font-mono text-[0.625rem] text-subtle">+{extraHighlights}</span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 font-mono text-xs tabular-nums">
                    <span className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] border border-[var(--rank-1)]/30 bg-[var(--rank-1-bg)] px-2 py-0.5 font-semibold text-[var(--rank-1)]">
                      {t('hall.medal.gold')} {formatNumber(row.gold)}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] border border-[var(--rank-2)]/30 bg-[var(--rank-2-bg)] px-2 py-0.5 font-semibold text-[var(--rank-2)]">
                      {t('hall.medal.silver')} {formatNumber(row.silver)}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-[var(--radius-xs)] border border-[var(--rank-3)]/30 bg-[var(--rank-3-bg)] px-2 py-0.5 font-semibold text-[var(--rank-3)]">
                      {t('hall.medal.bronze')} {formatNumber(row.bronze)}
                    </span>
                    <span className="min-w-[60px] text-right text-[0.6875rem] text-subtle">
                      {t('hall.medal.top10', { n: formatNumber(row.top10) })}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
}

function AwardCard({
  award,
  focusUserId,
  onPickUser,
}: {
  award: HallAward;
  focusUserId: string;
  onPickUser: (user: { id: string; name: string }) => void;
}) {
  const { t, formatNumber } = useI18n();
  const Icon = AWARD_ICON[award.id] || TrophyIcon;
  const unit = t(AWARD_UNIT_KEY[award.id]);
  const podium = award.entries.slice(0, 3);
  const rest = award.entries.slice(3);

  return (
    <Card className="gap-3">
      <CardHeader className="items-start gap-2.5">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-border bg-secondary/80 text-foreground">
            <Icon size={17} trigger="none" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[0.9375rem] font-semibold leading-snug text-foreground">
                {t(awardTitleKey(award.id))}
              </h2>
              <Badge variant={CATEGORY_TONE[award.category]} className="px-1.5 py-0.5 text-[0.625rem]">
                {t(`hall.category.${award.category}` as I18nKey)}
              </Badge>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t(awardDescKey(award.id))}
            </p>
          </div>
        </div>
        <Badge variant="outline" className="shrink-0 font-mono text-[0.6875rem] tabular-nums">
          {t('hall.award.topBadge', { n: award.entries.length })}
        </Badge>
      </CardHeader>

      {!award.entries.length ? (
        <EmptyState
          icon="trophy"
          size="sm"
          title={isTauri ? t('hall.award.emptyDesktop') : t('hall.award.empty')}
        />
      ) : (
        <div className="flex flex-col gap-2 min-w-0">
          {/* Podium: Ranks 1–3 */}
          <div className="flex flex-col gap-2 min-w-0">
            {podium.map((entry) => {
              const st = rankStyle(entry.rank);
              const focused = focusUserId === entry.user_id;
              return (
                <div
                  key={`${award.id}-${entry.rank}`}
                  className={cn(
                    'flex min-w-0 items-start justify-between gap-3 rounded-[var(--radius-md)] border p-3 transition-colors',
                    st.card,
                    focused && 'ring-2 ring-[var(--ok)]',
                  )}
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className={cn('inline-flex shrink-0 items-center rounded-[var(--radius-xs)] border px-1.5 py-0.5 font-mono text-[0.6875rem] font-bold tabular-nums', st.badge)}>
                        {st.labelKey ? `${t(st.labelKey)} #${entry.rank}` : `#${entry.rank}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => onPickUser({ id: entry.user_id, name: entry.user_name })}
                        className="inline-flex min-w-0 items-center cursor-pointer group"
                      >
                        <UserChip id={entry.user_id} className="max-w-[160px] group-hover:underline">
                          {entry.user_name}
                        </UserChip>
                      </button>
                      <span className="truncate text-[0.6875rem] text-subtle">{entry.group_name}</span>
                    </div>
                    <EntryEvidence awardId={award.id} entry={entry} />
                  </div>

                  <div className="flex shrink-0 flex-col items-end justify-center gap-0.5 pl-1">
                    <strong className="font-mono text-lg font-bold leading-none tabular-nums text-foreground">
                      {formatPrimaryValue(award.id, entry.value, formatNumber)}
                    </strong>
                    <span className="text-[0.6875rem] leading-none text-subtle">{unit}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Ranks 4–10 (always visible) */}
          {rest.length > 0 && (
            <div className="flex flex-col divide-y divide-border-soft rounded-[var(--radius-md)] border border-border-soft bg-surface/40 overflow-hidden">
              {rest.map((entry) => {
                const focused = focusUserId === entry.user_id;
                return (
                  <div
                    key={`${award.id}-${entry.rank}`}
                    className={cn(
                      'flex min-w-0 items-start justify-between gap-2.5 px-3 py-2 transition-colors',
                      focused ? 'bg-[var(--ok-bg)] ring-1 ring-inset ring-[var(--ok)]/45' : 'hover:bg-secondary/45',
                    )}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[var(--radius-xs)] border border-border-soft bg-secondary font-mono text-[0.6875rem] font-semibold tabular-nums text-muted-foreground">
                        {entry.rank}
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => onPickUser({ id: entry.user_id, name: entry.user_name })}
                            className="truncate text-xs font-semibold text-foreground hover:text-[var(--ok)] hover:underline cursor-pointer"
                          >
                            {entry.user_name}
                          </button>
                          <span className="truncate text-[0.6875rem] text-subtle">{entry.group_name}</span>
                        </div>
                        <EntryEvidence awardId={award.id} entry={entry} />
                      </div>
                    </div>

                    <div className="flex shrink-0 items-baseline gap-1 pt-0.5 font-mono tabular-nums">
                      <strong className="text-sm font-bold text-foreground">
                        {formatPrimaryValue(award.id, entry.value, formatNumber)}
                      </strong>
                      <span className="text-[0.625rem] text-subtle">{unit}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

export default function HallOfFamePage({
  groups,
  users,
  time,
}: {
  groups: GroupInfo[];
  users: UserLite[];
  time: TimeFilterControls;
}) {
  const { t, locale } = useI18n();
  const [scope, setScope] = useState<ScopeMode>('all');
  const [groupId, setGroupId] = useState('');
  const [platform, setPlatform] = useState<Platform | ''>('');
  const [focusUserId, setFocusUserId] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [data, setData] = useState<HallOfFameData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [pick, setPick] = useState<{ id: string; name: string } | null>(null);
  const reqSeq = useRef(0);

  const memberOptions = useMemo(
    () => users.filter((u) => !groupId || u.groupId === groupId),
    [users, groupId],
  );

  useEffect(() => {
    if (focusUserId && !memberOptions.some((u) => u.id === focusUserId)) {
      setFocusUserId('');
    }
  }, [memberOptions, focusUserId]);

  useEffect(() => {
    const ctrl = new AbortController();
    const seq = ++reqSeq.current;
    setLoading(true);
    api.hallOfFame(
      {
        start: scope === 'range' ? time.filter.start : null,
        end: scope === 'range' ? time.filter.end : null,
        groupId: groupId || null,
        platform: platform || null,
        limit: 10,
      },
      ctrl.signal,
    )
      .then((result) => {
        if (seq === reqSeq.current) {
          setData(result);
          setError('');
        }
      })
      .catch((e) => {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        if (seq === reqSeq.current) setError(errText(e));
      })
      .finally(() => {
        if (seq === reqSeq.current) setLoading(false);
      });
    return () => ctrl.abort();
  }, [scope, time.filter.start, time.filter.end, groupId, platform, refreshKey]);

  const categoryCounts = useMemo(() => {
    const map: Record<CategoryFilter, number> = {
      all: 0,
      grit: 0,
      burst: 0,
      peak: 0,
      precision: 0,
      fun: 0,
    };
    for (const a of data?.awards || []) {
      map.all += 1;
      map[a.category] += 1;
    }
    return map;
  }, [data]);

  const shownAwards = useMemo(() => {
    if (!data) return [];
    return category === 'all' ? data.awards : data.awards.filter((a) => a.category === category);
  }, [data, category]);

  const modalRange = useMemo(() => {
    if (scope === 'range') return { start: time.filter.start, end: time.filter.end };
    const firstDays = users.map((u) => u.first_day).filter((d): d is string => isDayStr(d)).sort();
    return { start: firstDays[0] || time.filter.start, end: today() };
  }, [scope, time.filter.start, time.filter.end, users]);

  const focusUserName = useMemo(
    () => users.find((u) => u.id === focusUserId)?.name || '',
    [users, focusUserId],
  );

  const toggleFocus = useCallback((uid: string) => {
    setFocusUserId((prev) => (prev === uid ? '' : uid));
  }, []);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        eyebrow={t('hall.eyebrow')}
        title={t('hall.title')}
        description={t('hall.desc')}
        actions={
          <>
            {data && !isTauri && (
              <Badge variant="outline" className="hidden sm:inline-flex font-mono text-[0.6875rem]">
                {t(data.difficulty_scheme === 'clist' ? 'hall.scheme.clist' : 'hall.scheme.native')}
              </Badge>
            )}
            <Button variant="outline" size="sm" loading={loading} onClick={() => setRefreshKey((v) => v + 1)}>
              <RefreshIcon size={14} trigger="parent" />
              <span>{t('insights.refreshAll')}</span>
            </Button>
          </>
        }
      />

      {error && (
        <InlineNotice
          tone="error"
          action={
            <Button variant="outline" size="xs" onClick={() => setRefreshKey((v) => v + 1)}>
              {t('common.retry')}
            </Button>
          }
        >
          {error}
        </InlineNotice>
      )}

      {/* Unified Filter Card */}
      <Card>
        <div className="flex flex-wrap items-end gap-3 min-w-0">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">{t('hall.scope.label')}</span>
            <Segmented<ScopeMode>
              size="sm"
              ariaLabel={t('hall.scope.label')}
              value={scope}
              onValueChange={setScope}
              options={[
                { value: 'all', label: t('hall.scope.all') },
                { value: 'range', label: t('hall.scope.range') },
              ]}
            />
          </div>

          <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label={t('insights.groupFilter')}>
              <Select
                size="sm"
                ariaLabel={t('insights.groupFilter')}
                value={groupId}
                onValueChange={(v) => { setGroupId(v); setFocusUserId(''); }}
                options={[
                  { value: '', label: t('insights.allGroups') },
                  ...groups.map((g) => ({ value: g.id, label: g.name })),
                ]}
              />
            </Field>
            <Field label={t('hall.platformFilter')}>
              <Select
                size="sm"
                ariaLabel={t('hall.platformFilter')}
                value={platform}
                onValueChange={(v) => setPlatform(v as Platform | '')}
                options={[
                  { value: '', label: t('hall.allPlatforms') },
                  ...PLATFORM_ORDER.map((p) => ({ value: p, label: getPlatformName(p, locale) })),
                ]}
              />
            </Field>
            <Field label={t('hall.focusMember')}>
              <Select
                size="sm"
                ariaLabel={t('hall.focusMember')}
                value={focusUserId}
                onValueChange={setFocusUserId}
                options={[
                  { value: '', label: t('hall.allMembers') },
                  ...memberOptions.map((u) => ({ value: u.id, label: u.name })),
                ]}
              />
            </Field>
          </div>
        </div>

        {scope === 'range' && (
          <div className="border-t border-border-soft pt-3">
            <ProgressRangeControls
              {...time}
              onInvalid={(msg) => setError(msg)}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-soft pt-3">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={t('hall.title')}>
            {(['all', ...CATEGORY_ORDER] as CategoryFilter[]).map((cat) => {
              const active = category === cat;
              const count = data ? categoryCounts[cat] : (cat === 'all' ? 24 : 0);
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(cat)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-secondary/45 text-muted-foreground hover:bg-secondary hover:text-foreground',
                  )}
                >
                  <span>{t(`hall.category.${cat}` as I18nKey)}</span>
                  {count > 0 && (
                    <span
                      className={cn(
                        'font-mono text-[0.6875rem] tabular-nums',
                        active ? 'opacity-85' : 'text-subtle',
                      )}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {focusUserName && (
            <button
              type="button"
              onClick={() => setFocusUserId('')}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ok-border)] bg-[var(--ok-bg)] px-2.5 py-1 text-xs font-medium text-[var(--ok)] cursor-pointer hover:opacity-85"
            >
              <span>{`${t('hall.focusMember')}: ${focusUserName}`}</span>
              <XIcon size={12} trigger="none" />
            </button>
          )}
        </div>
      </Card>

      {/* Medal Table */}
      <MedalTableCard
        rows={data?.medal_table || []}
        totalAwards={data?.total_awards || 0}
        loading={loading}
        focusUserId={focusUserId}
        onPickUser={setPick}
        onToggleFocus={toggleFocus}
      />

      {/* Award Cards Grid */}
      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 min-w-0">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-96 w-full rounded-[var(--radius-lg)]" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 min-w-0">
          {shownAwards.map((award) => (
            <AwardCard
              key={award.id}
              award={award}
              focusUserId={focusUserId}
              onPickUser={setPick}
            />
          ))}
        </div>
      )}

      {pick && (
        <UserDetailModal
          userId={pick.id}
          userName={pick.name}
          start={modalRange.start}
          end={modalRange.end}
          onClose={() => setPick(null)}
        />
      )}
    </div>
  );
}
