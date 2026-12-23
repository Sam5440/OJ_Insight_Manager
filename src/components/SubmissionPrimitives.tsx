import type { CSSProperties, ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { PLATFORM_META } from '../lib/platforms';
import { formatSubmissionClock, formatSubmissionMinute, isAcceptedSubmission, verdictLabel, type SubmissionLike } from '../lib/submissions';
import type { Platform, ProblemSubmissionEntry, ProblemSubmissionGroup, RecordItem } from '../types';

export function PlatformBadge({ platform, className = '' }: { platform: Platform; className?: string }) {
  const meta = PLATFORM_META[platform];
  return <span className={`oj-badge ${className}`.trim()} style={{ borderColor: meta.accent, color: meta.accent }}>{meta.short}</span>;
}

export function ProblemTitle({ problemId, problemName, url, className = '' }: {
  problemId?: string | null; problemName?: string | null; url?: string | null; className?: string;
}) {
  const title = problemId || problemName || '未知题目';
  const showName = !!problemId && !!problemName && problemId !== problemName;
  const body = <><strong>{title}</strong>{showName && <span title={problemName}>{problemName}</span>}</>;
  return url
    ? <a className={`problem-title ${className}`.trim()} href={url} target="_blank" rel="noreferrer">{body}</a>
    : <div className={`problem-title ${className}`.trim()}>{body}</div>;
}

export function VerdictBadge({ row, compact = false }: { row: Pick<SubmissionLike, 'verdict' | 'record_kind'>; compact?: boolean }) {
  const accepted = isAcceptedSubmission(row);
  return <span className={`submission-verdict${accepted ? ' accepted' : ' rejected'}${compact ? ' compact' : ''}`}>{accepted ? 'AC' : verdictLabel(row.verdict)}</span>;
}

export function RecordSummary({ group, selected = false, onClick, children }: {
  group: ProblemSubmissionGroup;
  selected?: boolean;
  onClick?: () => void;
  children?: ReactNode;
}) {
  const known = group.attempts_known ?? true;
  const prefix = group.search_scoped ? '匹配记录中' : '当前范围内';
  const before = group.first_ac_at == null ? null : known ? group.attempts_before_first_ac ?? 0 : null;
  const accepted = group.accepted_count ?? (group.first_ac_at == null ? 0 : 1);
  const summary = group.first_ac_at == null
    ? `尚未 AC · ${prefix}${known ? `提交 ${group.submission_count} 次` : `有 ${group.submission_count} 条 AC，非 AC 未采集`}`
    : `首次 AC ${formatSubmissionMinute(group.first_ac_at)} · ${prefix}首 AC 前${before == null ? '的非 AC 次数未知' : `${before} 次提交`}`;
  return <div className={`problem-summary${selected ? ' selected' : ''}`} onClick={onClick}>
    {group.platform && <PlatformBadge platform={group.platform} />}
    <div className="problem-summary-main"><ProblemTitle problemId={group.problem_id} problemName={group.problem_name} url={group.problem_url} />
      <span className="problem-summary-meta" title={summary}>{summary}</span>
    </div>
    {group.difficulty && <span className="pill">难度 {group.difficulty}</span>}
    <span className="problem-summary-count" title={known ? '当前记录范围内的提交条数' : '当前可用 AC 记录条数；非 AC 提交未采集'}>{accepted} 次 AC{known ? ` · ${group.submission_count} 次提交` : <small> · 总提交未知</small>}</span>
    {group.latest_epoch_second != null && <time className="problem-summary-date">最近 {new Date((group.latest_epoch_second + 8 * 3600) * 1000).toISOString().slice(0, 10)}</time>}
    {children}
  </div>;
}

export function SubmissionTimelineRow({ row, firstAccepted = false, hideLanguage = false, leading, trailing, className = '' }: {
  row: ProblemSubmissionEntry | RecordItem;
  firstAccepted?: boolean;
  hideLanguage?: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
  className?: string;
}) {
  const accepted = isAcceptedSubmission(row);
  return <div className={`submission-timeline-row${accepted ? ' ac' : ''}${className ? ` ${className}` : ''}`}>
    {leading}
    <time>{formatSubmissionMinute(row.epoch_second)}</time>
    {!hideLanguage && <span className="submission-language">{row.language || '语言未知'}</span>}
    <VerdictBadge row={row} />
    {firstAccepted && <span className="submission-firstac">首个 AC</span>}
    {row.score != null && <span className="submission-score">得分 {row.score}</span>}
    <code>#{row.submission_id}</code>
    {trailing && <span className="submission-timeline-actions">{trailing}</span>}
  </div>;
}

export function SubmissionRecordRow({ row, trailing, onClick, className = '' }: {
  row: RecordItem; trailing?: ReactNode; onClick?: () => void; className?: string;
}) {
  const accepted = isAcceptedSubmission(row);
  const before = row.attempts_before;
  return <div className={`ud-row${accepted ? ' ok' : ''}${className ? ` ${className}` : ''}`} onClick={onClick}>
    <PlatformBadge platform={row.platform} />
    <div className="ud-main">
      <div className="ud-line1">
        <ProblemTitle problemId={row.problem_id} problemName={row.problem_name} url={row.problem_url} />
        <VerdictBadge row={row} />
      </div>
      <div className="ud-line2">
        <span>{formatSubmissionClock(row.epoch_second)}</span>
        {row.language && <span>{row.language}</span>}
        {row.difficulty && <span>{row.difficulty}</span>}
        {accepted && before != null && <em className={`ud-before${before ? '' : ' zero'}`}>{before ? `AC 前 ${before} 次错误` : '一次通过'}</em>}
        {trailing}
      </div>
    </div>
  </div>;
}

export function SubmissionList({ rows, empty, renderRow, className = '' }: {
  rows: SubmissionLike[];
  empty: string;
  renderRow?: (row: SubmissionLike, index: number) => ReactNode;
  className?: string;
}) {
  if (!rows.length) return <div className="empty">{empty}</div>;
  return <div className={className}>{rows.map((row, index) => renderRow?.(row, index) ?? (
    <a className="recent-submission-row" key={`${row.platform}-${row.submission_id}`} href={row.problem_url || undefined} target={row.problem_url ? '_blank' : undefined} rel="noreferrer">
      <PlatformBadge platform={row.platform} />
      <ProblemTitle problemId={row.problem_id} problemName={row.problem_name} />
      <small>{new Date(row.epoch_second * 1000).toLocaleDateString('zh-CN')}{row.difficulty ? ` · ${row.difficulty}` : ''}</small>
    </a>
  ) )}</div>;
}

export function ActivityRecord({ platform, problemId, problemName, problemUrl, epochSecond: _epochSecond, difficulty, language, detail, kind }: {
  platform: Platform; problemId: string; problemName: string; problemUrl: string; epochSecond: number;
  difficulty?: string | null; language?: string; detail: string; kind?: string;
}) {
  return <article className="activity-record">
    <PlatformBadge platform={platform} />
    <div className="submission-main"><ProblemTitle problemId={problemId} problemName={problemName} />
      <small>{detail}{kind ? ` · ${kind}` : ''}{difficulty ? ` · ${difficulty}` : ''}{language ? ` · ${language}` : ''}</small>
    </div>
    {problemUrl && <a href={problemUrl} target="_blank" rel="noreferrer" aria-label={`打开题目 ${problemId || problemName}`}><ExternalLink size={16} /></a>}
  </article>;
}

export function userChipStyle(_id: string, hue: number): CSSProperties {
  return { '--chip-h': hue } as CSSProperties;
}
