import { memo, type ReactNode } from 'react';
import {
  Badge,
  ChevronRightIcon,
  EmptyState,
  ExternalLinkIcon,
  InlineNotice,
  Skeleton,
} from '@/components/ui';
import { toDay } from '@/lib/date';
import { useI18n } from '@/lib/i18n';
import { formatSubmissionMinute } from '@/lib/submissions';
import { cn } from '@/lib/utils';
import { PlatformBadge, ProblemTitle, SubmissionTimelineRow } from './SubmissionPrimitives';
import type { ProblemSubmissionGroup, RecordItem } from '@/types';

export type TimelineItem = RecordItem | NonNullable<ProblemSubmissionGroup['submissions']>[number];

export const ProblemGroupCard = memo(function ProblemGroupCard({
  group,
  open,
  rows,
  loading,
  error,
  onToggle,
  renderActions,
  detailsHref,
}: {
  group: ProblemSubmissionGroup;
  open: boolean;
  rows: TimelineItem[];
  loading: boolean;
  error?: string;
  onToggle: () => void;
  renderActions?: (row: TimelineItem) => ReactNode;
  detailsHref?: string;
}) {
  const { t } = useI18n();
  const latestDay = group.latest_epoch_second != null ? toDay(group.latest_epoch_second) : null;

  return (
    <article className="overflow-hidden rounded-[var(--radius-md)] border border-border bg-card transition-colors hover:border-[var(--line-strong)]">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 p-3 text-left whitespace-normal transition-colors hover:bg-secondary/40 cursor-pointer"
      >
        <ChevronRightIcon
          size={15}
          trigger="none"
          className={cn(
            'shrink-0 text-subtle transition-transform duration-[var(--dur-fast)] ease-[var(--ease-out)]',
            open && 'rotate-90 text-foreground',
          )}
        />
        {group.platform ? (
          <PlatformBadge platform={group.platform} />
        ) : (
          <Badge variant="outline">OJ</Badge>
        )}
        <div className="min-w-0 flex-1 basis-[200px]">
          <ProblemTitle problemId={group.problem_id} problemName={group.problem_name} />
        </div>
        {group.difficulty && (
          <Badge variant="pill">{t('sub.difficulty', { d: group.difficulty })}</Badge>
        )}
        <span className="font-mono text-[0.6875rem] tabular-nums text-subtle">
          {group.first_ac_at == null
            ? t('sub.notAcceptedYet')
            : t('sub.firstAcAt', { t: formatSubmissionMinute(group.first_ac_at) })}
          {group.attempts_known
            ? ` · ${t('sub.attemptsBefore', { n: group.attempts_before_first_ac ?? 0 })}`
            : group.first_ac_at != null
              ? ` · ${t('sub.attemptsUnknown')}`
              : ''}
        </span>
        <span className="font-mono text-xs font-medium tabular-nums text-foreground">
          {t('sub.acCount', { n: group.accepted_count ?? 0 })}
          <span className="text-subtle">
            {' · '}
            {group.attempts_known
              ? t('sub.subCount', { n: group.submission_count })
              : t('sub.knownAcCount', { n: group.submission_count })}
          </span>
        </span>
        {latestDay && (
          <time className="font-mono text-[0.6875rem] tabular-nums text-subtle">
            {t('sub.latestDate', { d: latestDay })}
          </time>
        )}
      </button>

      {open && (
        <div className="border-t border-border-soft bg-surface/60 px-4 pb-3 pt-1">
          {loading && (
            <div className="flex flex-col gap-2 py-3">
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-5 w-3/4" />
            </div>
          )}
          {!loading && error && (
            <div className="py-2">
              <InlineNotice tone="error">{t('sub.timelineError', { msg: error })}</InlineNotice>
            </div>
          )}
          {!loading && !error && !rows.length && (
            <EmptyState size="sm" icon="inbox" title={t('sub.timelineEmpty')} />
          )}
          {!loading && !error && rows.map((row) => (
            <SubmissionTimelineRow
              key={`${group.platform}-${row.submission_id}`}
              row={row}
              firstAccepted={!!group.first_ac_submission_id && String(group.first_ac_submission_id) === String(row.submission_id)}
              trailing={renderActions?.(row)}
            />
          ))}
          {detailsHref && (
            <a
              href={detailsHref}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex min-h-8 items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground touch-target"
            >
              <ExternalLinkIcon size={13} trigger="none" />
              <span>{t('sub.openInPlatform')}</span>
            </a>
          )}
        </div>
      )}
    </article>
  );
});
