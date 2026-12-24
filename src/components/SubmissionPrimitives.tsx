import type { CSSProperties, ReactNode } from 'react';
import { Badge, ExternalLinkIcon } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { getPlatformName, PLATFORM_META } from '@/lib/platforms';
import { formatSubmissionClock, formatSubmissionMinute, isAcceptedSubmission, preferredRecordUrl, verdictLabel, type SubmissionLike } from '@/lib/submissions';
import { cn } from '@/lib/utils';
import type { Platform, ProblemSubmissionEntry, ProblemSubmissionGroup, RecordItem } from '@/types';

/** Accessible platform badge using calibrated light/dark ink token */
export function PlatformBadge({ platform, className = '' }: { platform: Platform; className?: string }) {
  const { locale } = useI18n();
  const meta = PLATFORM_META[platform];
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center justify-center rounded-[var(--radius-xs)] border px-1.5 font-mono text-[0.6875rem] font-semibold leading-none whitespace-nowrap',
        className,
      )}
      style={{
        borderColor: `color-mix(in srgb, ${meta.accent} 40%, var(--line))`,
        color: meta.inkVar,
        backgroundColor: `color-mix(in srgb, ${meta.accent} 10%, transparent)`,
      }}
    >
      {getPlatformName(platform, locale)}
    </span>
  );
}

export function ProblemTitle({
  problemId,
  problemName,
  url,
  className = '',
}: {
  problemId?: string | null;
  problemName?: string | null;
  url?: string | null;
  className?: string;
}) {
  const { t } = useI18n();
  const title = problemId || problemName || t('sub.unknownProblem');
  const showName = !!problemId && !!problemName && problemId !== problemName;
  const body = (
    <>
      <strong className="truncate font-semibold text-foreground">{title}</strong>
      {showName && (
        <span className="truncate text-xs text-muted-foreground" title={problemName}>
          {problemName}
        </span>
      )}
    </>
  );
  return url ? (
    <a
      className={cn('flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 hover:underline underline-offset-2', className)}
      href={url}
      target="_blank"
      rel="noreferrer"
    >
      {body}
    </a>
  ) : (
    <div className={cn('flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5', className)}>{body}</div>
  );
}

export function VerdictBadge({ row, compact = false }: { row: Pick<SubmissionLike, 'verdict' | 'record_kind'>; compact?: boolean }) {
  const accepted = isAcceptedSubmission(row);
  return (
    <Badge
      variant={accepted ? 'ok' : 'bad'}
      className={cn('font-mono tabular-nums', compact && 'px-1.5 py-0.5')}
    >
      {accepted ? 'AC' : verdictLabel(row.verdict)}
    </Badge>
  );
}

export function SubmissionTimelineRow({
  row,
  firstAccepted = false,
  hideLanguage = false,
  leading,
  trailing,
  className = '',
}: {
  row: ProblemSubmissionEntry | RecordItem;
  firstAccepted?: boolean;
  hideLanguage?: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
  className?: string;
}) {
  const { t } = useI18n();
  const accepted = isAcceptedSubmission(row);
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-dashed border-border-soft py-2 font-mono text-xs tabular-nums text-muted-foreground',
        accepted && 'text-foreground',
        className,
      )}
    >
      {leading}
      <time className="shrink-0 text-subtle sm:w-[128px]">{formatSubmissionMinute(row.epoch_second)}</time>
      {!hideLanguage && (
        <span className="max-w-[140px] shrink-0 truncate text-muted-foreground sm:w-[112px]">
          {row.language || t('sub.langUnknown')}
        </span>
      )}
      <VerdictBadge row={row} />
      {firstAccepted && <Badge variant="ok">{t('sub.firstAc')}</Badge>}
      {row.score != null && (
        <span className="text-xs text-muted-foreground">{t('sub.score', { n: row.score })}</span>
      )}
      <code className="text-[0.6875rem] text-subtle">#{row.submission_id}</code>
      {trailing && <span className="ml-auto flex items-center gap-1">{trailing}</span>}
    </div>
  );
}

export function SubmissionRecordRow({
  row,
  trailing,
  showDate = false,
  className = '',
}: {
  row: RecordItem;
  trailing?: ReactNode;
  showDate?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const accepted = isAcceptedSubmission(row);
  const before = row.attempts_before;
  return (
    <div
      className={cn(
        'flex items-start gap-3 border-b border-border-soft py-2 last:border-b-0',
        className,
      )}
    >
      <div className="pt-0.5"><PlatformBadge platform={row.platform} /></div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-start justify-between gap-2">
          <ProblemTitle problemId={row.problem_id} problemName={row.problem_name} url={preferredRecordUrl(row)} />
          <VerdictBadge row={row} compact />
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[0.6875rem] text-subtle">
          <span>{showDate ? formatSubmissionMinute(row.epoch_second) : formatSubmissionClock(row.epoch_second)}</span>
          {row.language && <span>· {row.language}</span>}
          {row.difficulty && <span>· {row.difficulty}</span>}
          {accepted && before != null && (
            <span className={cn('font-medium', before ? 'text-[var(--warn)]' : 'text-[var(--ok)]')}>
              · {before ? t('ud.attemptsBefore', { n: before }) : t('ud.firstPass')}
            </span>
          )}
          {trailing}
        </div>
      </div>
    </div>
  );
}

export function ActivityRecord({
  platform,
  problemId,
  problemName,
  problemUrl,
  difficulty,
  language,
  detail,
  kind,
}: {
  platform: Platform;
  problemId: string;
  problemName: string;
  problemUrl: string;
  epochSecond?: number;
  difficulty?: string | null;
  language?: string;
  detail: string;
  kind?: string;
}) {
  const { t } = useI18n();
  return (
    <article className="flex items-center gap-3 rounded-[var(--radius-sm)] border border-border-soft bg-surface/60 p-3">
      <PlatformBadge platform={platform} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <ProblemTitle problemId={problemId} problemName={problemName} />
        <small className="truncate font-mono text-[0.6875rem] text-subtle">
          {detail}
          {kind ? ` · ${kind}` : ''}
          {difficulty ? ` · ${difficulty}` : ''}
          {language ? ` · ${language}` : ''}
        </small>
      </div>
      {problemUrl && (
        <a
          href={problemUrl}
          target="_blank"
          rel="noreferrer"
          data-kubai-trigger=""
          aria-label={`${t('common.open')} ${problemId || problemName}`}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors touch-target"
        >
          <ExternalLinkIcon size={15} trigger="parent" />
        </a>
      )}
    </article>
  );
}

export function userChipStyle(_id: string, hue: number): CSSProperties {
  return { '--chip-h': hue } as CSSProperties;
}

export type { ProblemSubmissionGroup };
