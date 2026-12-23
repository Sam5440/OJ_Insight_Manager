import { type ReactNode } from 'react';
import { Badge } from '@/components/ui';
import { LanguageSwitcher, useI18n } from '@/lib/i18n';
import { preferredRecordUrl, formatSubmissionClock } from '@/lib/submissions';
import { ThemeSwitcher } from '@/lib/theme';
import { cn } from '@/lib/utils';
import type { Platform, ThemeName } from '@/types';
import { UserChip } from './AnalyticsPrimitives';
import { PlatformBadge, ProblemTitle } from './SubmissionPrimitives';

/**
 * Shared page header across App, Monitor, Submissions, Compare, and Admin.
 * Keeps actions naturally sized (never stretched full-width on phones) and wraps cleanly.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('flex flex-wrap items-start justify-between gap-3 sm:gap-4 min-w-0', className)}>
      <div className="flex min-w-0 flex-1 basis-[220px] flex-col gap-1">
        {eyebrow && (
          <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">
            {eyebrow}
          </span>
        )}
        <h1 className="text-xl sm:text-2xl font-bold leading-tight tracking-tight text-foreground">
          {title}
        </h1>
        {description && (
          <p className="text-sm text-muted-foreground leading-relaxed">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 max-w-full">
          {actions}
        </div>
      )}
    </header>
  );
}

/** Shared Language + Theme switcher pair used in topbar, sidebar, SharePage, and Admin. */
export function ThemeLangControls({
  theme,
  onChangeTheme,
  compact = true,
  className,
}: {
  theme: ThemeName;
  onChangeTheme: (next: ThemeName) => void;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('inline-flex shrink-0 items-center gap-2', className)}>
      <LanguageSwitcher compact={compact} />
      <ThemeSwitcher theme={theme} onChange={onChangeTheme} compact={compact} />
    </div>
  );
}

export interface RecordListRowItem {
  userId?: string;
  userName?: string;
  platform: Platform;
  submission_id: string;
  problem_id: string;
  problem_name: string;
  problem_url: string;
  submission_url?: string | null;
  epoch_second: number;
  language?: string | null;
  difficulty?: string | null;
}

/**
 * Shared recent-record row used in InsightsPage, DashboardPage, and TeamFeedPage.
 * Cleanly wraps on narrow phones (360px/390px) without squeezing problem titles.
 */
export function RecordListRow({
  item,
  showUser = false,
  className,
}: {
  item: RecordListRowItem;
  showUser?: boolean;
  className?: string;
}) {
  const { locale } = useI18n();
  const href = preferredRecordUrl(item);
  const timeText = formatSubmissionClock(item.epoch_second);

  const inner = (
    <>
      <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:shrink-0">
          <time className="font-mono text-[0.6875rem] tabular-nums text-subtle sm:w-[116px] sm:text-xs">
            {timeText}
          </time>
          {showUser && item.userId && item.userName && (
            <UserChip id={item.userId} className="max-w-[120px] sm:w-[100px] sm:justify-center">
              {item.userName}
            </UserChip>
          )}
          <PlatformBadge platform={item.platform} />
        </div>
        <div className="min-w-0 flex-1">
          <ProblemTitle problemId={item.problem_id} problemName={item.problem_name} />
        </div>
      </div>
      {(item.difficulty || item.language) && (
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:justify-end">
          {item.difficulty && (
            <Badge variant="outline" className="font-mono">
              {item.difficulty}
            </Badge>
          )}
          {item.language && (
            <span
              className="hidden md:inline-block max-w-[120px] truncate font-mono text-[0.6875rem] text-subtle"
              title={locale === 'en-US' ? item.language : item.language}
            >
              {item.language}
            </span>
          )}
        </div>
      )}
    </>
  );

  const cls = cn(
    'flex w-full min-w-0 flex-col gap-1.5 rounded-[var(--radius-sm)] px-2 py-2.5 sm:flex-row sm:items-center sm:gap-3 transition-colors',
    href && 'hover:bg-secondary/60 cursor-pointer no-underline',
    className,
  );

  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className={cls}>
      {inner}
    </a>
  ) : (
    <div className={cls}>{inner}</div>
  );
}
