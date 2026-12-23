import { useEffect, useMemo, useState } from 'react';
import { Activity, CalendarDays, Flame, Layers3, Trophy } from 'lucide-react';
import { COUNT_MODES, PLATFORM_META, PLATFORM_ORDER } from '../lib/platforms';
import { userHue } from '../lib/theme';
import type { CardCell, CountMode, DifficultyBucket, LeaderboardRow as LeaderboardRowData, Platform, Snapshot, SnapshotStats } from '../types';

export function useCountMode(): [CountMode, (mode: CountMode) => void] {
  const [mode, setMode] = useState<CountMode>(() => {
    const saved = localStorage.getItem('oj_count_mode');
    return saved === 'period' || saved === 'global' || saved === 'both' ? saved : 'both';
  });
  useEffect(() => { localStorage.setItem('oj_count_mode', mode); }, [mode]);
  return [mode, setMode];
}

export function countCellValue(cell: CardCell | undefined, mode: CountMode, key: 'cur' | 'prev'): number {
  if (!cell) return 0;
  if (mode === 'period') return cell[key];
  return cell[key === 'cur' ? 'cur_first' : 'prev_first'] ?? cell[key];
}

export function CountValue({ value, sub, className = '' }: { value: number; sub?: number; className?: string }) {
  const showSub = sub !== undefined && sub !== value;
  return <span className={`count-value ${className}`.trim()}>{value.toLocaleString()}{showSub && <em className="count-sub">({sub.toLocaleString()})</em>}</span>;
}

export function CountModeSwitch({ mode, onChange, compact = false }: { mode: CountMode; onChange: (mode: CountMode) => void; compact?: boolean }) {
  return <div className={`segmented seg-inline count-mode-seg${compact ? ' seg-mini' : ''}`} aria-label="做题数统计口径">
    {COUNT_MODES.map((item) => <button key={item.value} type="button" className={mode === item.value ? 'active' : ''} aria-pressed={mode === item.value} title={item.note} onClick={() => onChange(item.value)}>{item.label}</button>)}
  </div>;
}

export function UserChip({ id, children }: { id: string; children: string }) {
  return <span className="user-chip" style={{ '--chip-h': userHue(id) } as React.CSSProperties}>{children}</span>;
}

export function PlatformDot({ platform }: { platform: Platform }) {
  return <span className="oj-dot" style={{ background: PLATFORM_META[platform].accent }} aria-hidden="true" />;
}

export function DifficultyDistribution({ data, showSummary = false }: { data: DifficultyBucket[]; showSummary?: boolean }) {
  const available = useMemo(() => PLATFORM_ORDER.filter((platform) => data.some((row) => row.platform === platform)), [data]);
  const [selected, setSelected] = useState<Platform | undefined>(available[0]);
  useEffect(() => {
    if (!selected || !available.includes(selected)) setSelected(available[0]);
  }, [available, selected]);
  const active = selected && available.includes(selected) ? selected : available[0];
  const shown = active ? data.filter((row) => row.platform === active) : [];
  if (!shown.length || !active) return <div className="empty">{data.length ? '当前范围没有可靠的难度数据。' : '暂无难度数据'}</div>;
  const max = Math.max(...shown.map((row) => row.count), 1);
  const total = shown.reduce((sum, row) => sum + row.count, 0);
  let accumulated = 0;
  const median = shown.find((row) => (accumulated += row.count) >= Math.ceil(total / 2))?.label || '暂无';
  const peak = shown.reduce((best, row) => row.count > best.count ? row : best, shown[0]);
  const highest = [...shown].reverse().find((row) => row.count > 0)?.label || '暂无';
  return <>
    <div className="difficulty-tabs" role="group" aria-label="难度分布平台">{available.map((platform) => <button type="button" aria-pressed={active === platform} className={active === platform ? 'active' : ''} onClick={() => setSelected(platform)} key={platform}>{PLATFORM_META[platform].short}</button>)}</div>
    <div className="histogram" role="img" aria-label={`${PLATFORM_META[active].name} 难度分布，共 ${total} 道`}>{shown.map((row, i) => <div key={`${row.platform}-${row.label}-${i}`} title={`${row.label}：${row.count}`}><strong>{row.count}</strong><i style={{ height: `${Math.max(8, (row.count / max) * 70)}%` }} /><span>{row.label}</span></div>)}</div>
    {showSummary && <div className="difficulty-summary"><span>中位难度<strong>{median}</strong></span><span>峰值区间<strong>{peak.label}</strong></span><span>最高难度<strong>{highest}</strong></span><span>有难度题目<strong>{total}</strong></span></div>}
  </>;
}

export function PlatformSummaryList({ rows, onSelect, linked = false }: { rows: Snapshot['platforms']; onSelect?: (platform: Platform) => void; linked?: boolean }) {
  if (!rows.length) return <div className="empty">该用户还没有本地数据。管理员可在后台绑定账号并同步。</div>;
  return <div className="platform-table">{rows.map((row) => {
    const content = <><PlatformDot platform={row.platform} /><strong>{PLATFORM_META[row.platform].name}</strong><span>{row.solved == null ? '暂无解题数' : `已解 ${row.solved.toLocaleString()} 题`}</span><small>缓存 {row.cached_records} 条{!linked ? ` · ${row.status || '未同步'}` : ''}</small></>;
    return linked ? <a key={row.platform} href="#" onClick={(event) => { event.preventDefault(); onSelect?.(row.platform); }}>{content}</a> : <button key={row.platform} type="button" onClick={() => onSelect?.(row.platform)}>{content}</button>;
  })}</div>;
}

export function StatCards({ stats }: { stats: SnapshotStats }) {
  const cards = [
    { label: '解题数', value: stats.solved, sub: '至少 AC 一次的不同题', icon: Trophy },
    { label: 'AC 提交', value: stats.accepted_submissions, sub: '可获取逐题记录的 AC 提交', icon: Layers3 },
    { label: '活跃天数', value: stats.active_days, sub: '有活动记录的日期数', icon: CalendarDays },
    { label: '最长连续', value: stats.longest_streak, sub: `当前连续 ${stats.current_streak} 天`, icon: Flame },
    { label: '峰值日', value: stats.peak_count, sub: stats.peak_day || '—', icon: Activity },
  ];
  return <div className="stats-grid">{cards.map(({ label, value, sub, icon: Icon }) => <div className="stat-card" key={label} title={sub}><div className="stat-label"><span>{label}</span><Icon size={15} /></div><strong>{value.toLocaleString()}</strong><small>{sub}</small></div>)}</div>;
}

export function LeaderboardRow({ row, mode, previousLabel, onPick, getCell, compact = false }: {
  row: LeaderboardRowData;
  mode: CountMode;
  previousLabel?: string | null;
  onPick?: (user: { id: string; name: string }) => void;
  getCell: (cell: CardCell | undefined, mode: CountMode, key: 'cur' | 'prev') => number;
  compact?: boolean;
}) {
  const move = row.prev_rank == null ? null : row.prev_rank - row.rank;
  const current = mode === 'period' ? row.cur : row.cur_first ?? row.cur;
  const currentSub = mode === 'both' ? row.cur : undefined;
  const previous = mode === 'period' ? row.prev : row.prev_first ?? row.prev;
  const previousSub = mode === 'both' ? row.prev : undefined;
  return <div className={`leader-row${onPick ? ' clickable' : ''}${compact ? ' share-leader-row' : ''}`} role={onPick ? 'button' : undefined} tabIndex={onPick ? 0 : undefined} onClick={onPick ? () => onPick({ id: row.userId, name: row.userName }) : undefined} onKeyDown={onPick ? (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onPick({ id: row.userId, name: row.userName }); } } : undefined} title={onPick ? '点击查看该用户全部提交' : undefined}>
    <em className={`leader-rank${row.rank <= 3 ? ` r${row.rank}` : ''}`}>{row.rank}</em><strong>{row.userName}</strong><small>{row.groupName}</small>
    {!compact && (move != null && move !== 0 ? <em className={`leader-move${move > 0 ? ' up' : ' down'}`}>{move > 0 ? `▲${move}` : `▼${-move}`}</em> : <em className="leader-move">{move === 0 ? '—' : ''}</em>)}
    <b><CountValue value={current} sub={currentSub} /><i> 题</i></b>
    {!compact && (previousLabel ? <span>{previousLabel} <CountValue value={previous} sub={previousSub} /></span> : <span />)}
    <span>活跃 {row.active_days} 天</span>
    {!compact && <div className="leader-cells">{PLATFORM_ORDER.map((platform) => {
      const cell = row.cells[platform];
      if (!cell) return null;
      const value = getCell(cell, mode, 'cur');
      const sub = mode === 'both' ? cell.cur : undefined;
      if (value === 0 && (sub === undefined || sub === 0)) return null;
      return <span key={platform} className="leader-cell" title={`${PLATFORM_META[platform].name}：${value.toLocaleString()}${sub !== undefined && sub !== value ? `（本期去重 ${sub.toLocaleString()}）` : ''}${cell.approx ? ' · 活动量口径' : ''}`}><i style={{ background: PLATFORM_META[platform].accent }} /><CountValue value={value} sub={sub} /></span>;
    })}</div>}
  </div>;
}

export function LeaderboardList({ rows, mode, previousLabel, onPick, getCell, empty = '当前区间暂无排行数据。', compact = false }: {
  rows: LeaderboardRowData[];
  mode: CountMode;
  previousLabel?: string | null;
  onPick?: (user: { id: string; name: string }) => void;
  getCell: (cell: CardCell | undefined, mode: CountMode, key: 'cur' | 'prev') => number;
  empty?: string;
  compact?: boolean;
}) {
  if (!rows.length) return <div className="empty">{empty}</div>;
  return <div className={`leader-table${compact ? ' compact' : ''}`}>{rows.map((row) => <LeaderboardRow key={row.userId} row={row} mode={mode} previousLabel={previousLabel} onPick={onPick} getCell={getCell} compact={compact} />)}</div>;
}
