import { useEffect, useState, type ReactNode } from 'react';
import DrawerShell from './DrawerShell';
import { PlatformBadge, ProblemTitle, SubmissionTimelineRow } from './SubmissionPrimitives';
import { formatSubmissionMinute } from '../lib/submissions';
import type { ProblemSubmissionGroup, RecordItem } from '../types';

type TimelineItem = RecordItem | NonNullable<ProblemSubmissionGroup['submissions']>[number];

export function ProblemGroupCard({ group, open, rows, loading, onToggle, renderActions, detailsHref }: {
  group: ProblemSubmissionGroup;
  open: boolean;
  rows: TimelineItem[];
  loading: boolean;
  onToggle: () => void;
  renderActions?: (row: TimelineItem) => ReactNode;
  detailsHref?: string;
}) {
  return <article className="submission-group">
    <button type="button" className="submission-group-head" aria-expanded={open} onClick={onToggle}>
      <span className="submission-chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>
      {group.platform ? <PlatformBadge platform={group.platform} /> : <span className="oj-badge">OJ</span>}
      <span className="submission-problem"><ProblemTitle problemId={group.problem_id} problemName={group.problem_name} /></span>
      {group.difficulty && <span className="pill">难度 {group.difficulty}</span>}
      <span className="submission-group-meta">{group.first_ac_at == null ? '尚未 AC' : `首次 AC ${formatSubmissionMinute(group.first_ac_at)}`}{group.attempts_known && ` · AC 前 ${group.attempts_before_first_ac ?? 0} 次`}{!group.attempts_known && group.first_ac_at != null && ' · 失败次数未知'}</span>
      <span className="submission-attempt-count">{group.accepted_count ?? 0} 次 AC · {group.attempts_known ? `${group.submission_count} 次提交` : `${group.submission_count} 条已知 AC`}</span>
      {group.latest_epoch_second != null && <span className="submission-group-date">最近 {new Date((group.latest_epoch_second + 8 * 3600) * 1000).toISOString().slice(0, 10)}</span>}
    </button>
    {open && <div className="submission-timeline">{loading && <div className="submission-timeline-empty">正在读取该题的提交明细…</div>}{!loading && !rows.length && <div className="submission-timeline-empty">该题没有可显示的明细记录。</div>}
      {rows.map((row) => <SubmissionTimelineRow key={`${group.platform}-${row.submission_id}`} row={row} firstAccepted={!!group.first_ac_submission_id && String(group.first_ac_submission_id) === String(row.submission_id)} trailing={renderActions?.(row)} />)}
      {detailsHref && <a className="btn-ghost" href={detailsHref} target="_blank" rel="noreferrer">在平台查看题目</a>}
    </div>}
  </article>;
}

export function TimelineDayGroup({ day, rows, selected, flash, onAttach }: {
  day: string;
  rows: RecordItem[];
  selected: boolean;
  flash: boolean;
  onAttach?: (element: HTMLDivElement | null) => void;
}) {
  const accepted = rows.filter((row) => row.record_kind === 'accepted' || (!row.record_kind && ['AC', 'OK', 'ACCEPTED', 'ACTIVITY'].includes(String(row.verdict || 'AC').toUpperCase()))).length;
  const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][new Date(`${day}T00:00:00Z`).getUTCDay()];
  return <div className={`ud-day${selected ? ' sel' : ''}${flash ? ' flash' : ''}`} ref={onAttach}>
    <div className="ud-day-head"><strong>{day} {weekday}</strong><span>{rows.length} 条 · 通过 {accepted}</span></div>
    {rows.map((row) => <SubmissionTimelineRow key={`${row.platform}-${row.submission_id}`} row={row} />)}
  </div>;
}

export function RecordsDrawer({ open, title, subtitle, groups, loading, error, onClose, onGroup, expanded, rowsForGroup, loadMore, canLoadMore, loadingMore, countLabel, renderActions }: {
  open: boolean;
  title: string;
  subtitle?: string;
  groups: ProblemSubmissionGroup[];
  loading: boolean;
  error?: string;
  onClose: () => void;
  onGroup: (group: ProblemSubmissionGroup) => void;
  expanded: string | null;
  rowsForGroup: (group: ProblemSubmissionGroup) => TimelineItem[];
  loadMore?: () => void;
  canLoadMore?: boolean;
  loadingMore?: boolean;
  countLabel?: string;
  renderActions?: (group: ProblemSubmissionGroup, row: TimelineItem) => ReactNode;
}) {
  const [active, setActive] = useState<ProblemSubmissionGroup | null>(null);
  useEffect(() => { setActive(null); }, [title, open]);
  return <DrawerShell open={open} eyebrow="SUBMISSION DETAIL · UTC+8" title={title} subtitle={subtitle || countLabel} onClose={onClose} className="records-drawer">
    {loading && !groups.length && <div className="loading-block">正在读取提交记录…</div>}
    {error && <div className="warning">{error}</div>}
    {!loading && !groups.length && !error && <div className="empty">当前范围没有可显示的题目。</div>}
    <div className="submission-groups">{groups.map((group) => {
      const key = `${group.platform || ''}:${group.problem_key}`;
      const openGroup = expanded === key;
      return <ProblemGroupCard key={key} group={group} open={openGroup} rows={rowsForGroup(group)} loading={openGroup && loading} onToggle={() => { setActive(group); onGroup(group); }} renderActions={renderActions ? (row) => renderActions(group, row) : undefined} />;
    })}</div>
    {canLoadMore && <button type="button" className="btn-ghost submission-load-more" disabled={loadingMore} onClick={loadMore}>{loadingMore ? '正在加载…' : '加载更多题目'}</button>}
    {active && <p className="drawer-sub">最近提交可展开查看；组内顺序从早到晚。</p>}
  </DrawerShell>;
}

export type { TimelineItem };
