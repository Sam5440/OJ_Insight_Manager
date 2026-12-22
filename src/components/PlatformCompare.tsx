import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import { PLATFORM_META, PLATFORM_ORDER, ratingTone } from '../lib/platforms';
import { errText } from '../lib/errors';
import type { GroupInfo, Platform, PlatformCompareData, UserLite } from '../types';
import { Select } from './ui/select';

type Metric = 'first_ac' | 'unique_ac' | 'accepted_submissions' | 'activity' | 'active_days';
const metricOptions: Array<{ value: Metric; label: string }> = [
  { value: 'first_ac', label: '首次 AC' }, { value: 'unique_ac', label: '区间去重 AC' },
  { value: 'accepted_submissions', label: 'AC 提交' }, { value: 'active_days', label: '活跃天数' }, { value: 'activity', label: '平台活动' },
];

export default function PlatformCompare({ users, groups }: { users: UserLite[]; groups: GroupInfo[] }) {
  const [platform, setPlatform] = useState<Platform>('codeforces');
  const [group, setGroup] = useState('');
  const [selected, setSelected] = useState<string[]>(users.slice(0, Math.min(4, users.length)).map((user) => user.id));
  const [start, setStart] = useState(() => new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10));
  const [end, setEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [metric, setMetric] = useState<Metric>('unique_ac');
  const [data, setData] = useState<PlatformCompareData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => setSelected((prev) => prev.filter((id) => users.some((user) => user.id === id)).length ? prev.filter((id) => users.some((user) => user.id === id)) : users.slice(0, Math.min(4, users.length)).map((user) => user.id)), [users]);
  useEffect(() => {
    if (!selected.length) { setData(null); return; }
    let alive = true;
    setLoading(true);
    api.platformCompare(platform, selected, start || null, end || null).then((value) => { if (alive) { setData(value); setError(''); } })
      .catch((reason) => { if (alive) setError(errText(reason)); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [platform, selected, start, end, refreshKey]);
  const visibleUsers = users.filter((user) => !group || user.groupId === group);
  const rows = data?.users || [];
  const values = rows.map((user) => Number(user[metric] || 0));
  const maxValue = Math.max(1, ...values);
  const toggle = (id: string) => setSelected((prev) => prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]);
  return <>
    <header className="topbar"><div><small>PLATFORM COMPARISON · UTC+8</small><h1>跨用户比较</h1><p>固定单个平台，在同一时间范围内比较多位成员的训练量、平台分数与难度分布。</p></div>
      <button className="primary" onClick={() => setRefreshKey((value) => value + 1)} disabled={loading}><RefreshCw size={15} className={loading ? 'spin' : ''}/>刷新</button></header>
    <section className="panel compare-controls">
      <div className="compare-filter-row">
        <label>平台<Select ariaLabel="选择比较平台" value={platform} onValueChange={(value) => setPlatform(value as Platform)} options={PLATFORM_ORDER.map((p) => ({ value: p, label: PLATFORM_META[p].name }))} /></label>
        <label>分组<Select ariaLabel="按分组筛选成员" value={group} onValueChange={(value) => { setGroup(value); setSelected(users.filter((user) => !value || user.groupId === value).slice(0, 4).map((user) => user.id)); }} options={[{ value: '', label: '全部分组' }, ...groups.map((item) => ({ value: item.id, label: item.name }))]} /></label>
        <label>开始日期<input type="date" value={start} max={end || undefined} onChange={(event) => setStart(event.target.value)} /></label>
        <label>结束日期<input type="date" value={end} min={start || undefined} onChange={(event) => setEnd(event.target.value)} /></label>
      </div>
      <div className="compare-members"><strong>比较成员</strong><div>{visibleUsers.map((user) => <label key={user.id} className="compare-member"><input type="checkbox" checked={selected.includes(user.id)} onChange={() => toggle(user.id)} /><span>{user.name}</span></label>)}</div><small>已选 {selected.length} 位</small></div>
    </section>
    {error && <div className="warning">{error}</div>}
    <section className="panel compare-chart-panel"><div className="panel-head"><div><small>{PLATFORM_META[platform].name} · {start || '全部'} — {end || '至今'}</small><h2>成员指标比较</h2></div>
      <div className="compare-metric-tabs">{metricOptions.map((item) => <button key={item.value} className={metric === item.value ? 'active' : ''} onClick={() => setMetric(item.value)}>{item.label}</button>)}</div>
    </div>
    {loading && <div className="loading-block">读取平台数据…</div>}
    {!loading && rows.length === 0 && <div className="empty">选择至少一位成员后查看比较结果。</div>}
    {!!rows.length && <div className="compare-bars">{rows.map((user, index) => {
      const value = Number(user[metric] || 0);
      const width = value === 0 ? 1 : Math.max(2, value / maxValue * 100);
      const color = 'hsl(' + ((index * 67 + 144) % 360) + ' 58% 58%)';
      return <div className="compare-bar-row" key={user.user_id}><span>{user.user_name}</span><div><i style={{ width: width + '%', background: color }}/></div><strong>{value.toLocaleString()}</strong></div>;
    })}</div>}
    {!!rows.length && <div className="compare-summary-grid">{rows.map((user) => {
      // AtCoder 分数带上段位色：光看数字很难判断 172 / 408 / 682 的差距，颜色忠实还原官方段位
      const tone = ratingTone(platform, user.rating?.rating);
      return <article key={user.user_id}><div className="compare-summary-head"><strong>{user.user_name}</strong><span style={tone ? { color: tone.color, borderColor: tone.color } : undefined}>{user.rating?.rating == null || user.rating.rating <= 0 ? (platform === 'atcoder' ? 'Rating 未定级' : 'Rating —') : 'Rating ' + user.rating.rating.toLocaleString()}{tone ? ` · ${tone.label}` : ''}</span></div><div className="compare-stats"><span>首次 AC <b>{user.first_ac ?? '—'}</b></span><span>区间去重 <b>{user.unique_ac ?? '—'}</b></span><span>AC 提交 <b>{user.accepted_submissions}</b></span><span>活跃天 <b>{user.active_days}</b></span><span>平台活动 <b>{user.activity}</b></span></div><div className="compare-difficulty">{user.difficulty.length ? user.difficulty.map((item) => <span key={item.label}>{item.label}<b>{item.count}</b></span>) : <small>暂无难度分布</small>}</div></article>; })}</div>}
    {!!rows.length && <div className="compare-daily"><div className="panel-head"><div><small>DAILY TREND</small><h2>逐日趋势</h2></div></div><div className="daily-bars">{rows.map((user, index) => <div className="daily-user" key={user.user_id}><strong>{user.user_name}</strong><div>{(data?.daily_points || []).map((point) => { const count = point.users?.[user.user_id]?.[metric] || 0; const peak = Math.max(1, ...(data?.daily_points || []).flatMap((item) => Object.values(item.users || {}).map((value) => Number(value[metric] || 0)))); return <i key={point.day} title={point.day + ' · ' + count} style={{ height: Math.max(count ? 3 : 1, Number(count) / peak * 100) + '%', background: 'hsl(' + ((index * 67 + 144) % 360) + ' 58% 58%)' }} />; })}</div></div>)}</div></div>}
    </section>
  </>;
}
