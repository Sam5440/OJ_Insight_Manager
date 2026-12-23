import { useEffect, useState } from 'react';
import { AlertTriangle, Link as LinkIcon, ShieldCheck } from 'lucide-react';
import Heatmap from './Heatmap';
import StatCards from './StatCards';
import { api } from '../lib/api';
import { PLATFORM_META, PLATFORM_ORDER } from '../lib/platforms';
import { ThemeSwitcher, useTheme } from '../lib/theme';
import type { ShareView } from '../types';

export default function SharePage({ token }: { token: string }) {
  const [view, setView] = useState<ShareView | null>(null);
  const [error, setError] = useState('');
  const [theme, setTheme] = useTheme();
  useEffect(() => {
    api.share(token).then(setView).catch((e) => setError(String((e as Error)?.message || e)));
  }, [token]);

  return <div className="share-shell">
    <header className="topbar"><div>
      <small>PUBLIC SHARE · READ ONLY</small>
      <h1>{view ? (view.type === 'user' ? `${view.name} 的刷题数据` : `${view.name} · 分组周榜`) : '公开分享'}</h1>
      <p>只读分享页面 · 不包含任何账号凭据 · 由 OJ Insight Manager 生成</p>
    </div>
    <div className="topbar-actions">
      <ThemeSwitcher theme={theme} onChange={setTheme} compact />
      <div className="brand-mark share-mark" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <span key={i} />)}</div>
    </div></header>
    {error && <div className="warning"><AlertTriangle size={16} />{error}</div>}
    {!view && !error && <div className="loading-block">读取中…</div>}
    {view?.type === 'user' && view.snapshot && <>
      <section className="panel" style={{ marginBottom: 12 }}>
        <div className="panel-head"><div><small>OVERVIEW</small><h2>生涯与近一年统计</h2></div>
          <small className="muted">共解 {view.total_solved?.toLocaleString()} 题 · 数据截至 {new Date(view.generated_at * 1000).toLocaleString('zh-CN', { hour12: false })}</small></div>
        <div className="section-title"><small>CAREER</small><h2>生涯统计</h2></div>
        <StatCards stats={view.snapshot.career} />
        <div className="section-title"><small>LAST 365 DAYS</small><h2>近一年统计</h2></div>
        <StatCards stats={view.snapshot.stats} />
      </section>
      <section className="panel" style={{ marginBottom: 12 }}>
        <div className="panel-head"><div><small>ACTIVITY · {view.range?.start} — {view.range?.end}</small><h2>活动图（最近一年）</h2></div></div>
        <Heatmap startDay={view.range!.start} endDay={view.range!.end} daily={view.snapshot.daily} />
      </section>
      <div className="two-col">
        <section className="panel"><div className="panel-head"><div><small>PLATFORMS</small><h2>平台概况</h2></div></div>
          <div className="platform-table">
            {view.snapshot.platforms.filter((x) => (x.solved ?? 0) > 0 || x.cached_records > 0).map((x) => (
              <a key={x.platform} href="#" onClick={(e) => e.preventDefault()}>
                <span className="oj-dot" style={{ background: PLATFORM_META[x.platform].accent }} />
                <strong>{PLATFORM_META[x.platform].name}</strong>
                <span>{`已解 ${(x.solved || 0).toLocaleString()} 题`}</span>
                <small>缓存 {x.cached_records} 条</small>
              </a>
            ))}
            {!view.snapshot.platforms.some((x) => (x.solved ?? 0) > 0 || x.cached_records > 0) && <div className="empty">暂无数据</div>}
          </div>
        </section>
        <section className="panel"><div className="panel-head"><div><small>DIFFICULTY</small><h2>难度分布</h2></div></div>
          <Histogram data={view.snapshot.difficulty} />
        </section>
      </div>
    </>}
    {view?.type === 'group' && view.board && <>
      <section className="panel">
        <div className="panel-head"><div><small>WEEKLY LEADERBOARD</small><h2>本周排行 · 唯一 AC 数</h2></div>
          <small className="muted">区间 {view.board.ranges.cur?.[0]} ~ {view.board.ranges.cur?.[1]}</small></div>
        <LeaderTable rows={view.board.rows} />
      </section>
    </>}
    <footer className="share-foot">
      <span><ShieldCheck size={13} /> 公开只读分享 · OJ Insight Manager</span>
      <a href="#/" target="_top" rel="noreferrer"><LinkIcon size={13} /> 访问完整面板</a>
    </footer>
  </div>;
}

function Histogram({ data }: { data: Array<{ platform: string; label: string; count: number; order: number }> }) {
  const available = PLATFORM_ORDER.filter((p) => data.some((x) => x.platform === p));
  const [selected, setSelected] = useState(available[0]);
  useEffect(() => { if (!available.includes(selected!)) setSelected(available[0]); }, [available.join('|')]);
  const shown = data.filter((x) => x.platform === selected);
  if (!shown.length) return <div className="empty">暂无难度数据</div>;
  const max = Math.max(...shown.map((x) => x.count), 1);
  return <>
    <div className="difficulty-tabs">{available.map((p) => <button className={p === selected ? 'active' : ''} onClick={() => setSelected(p)} key={p}>{PLATFORM_META[p].short}</button>)}</div>
    <div className="histogram">{shown.map((x, i) => <div key={i} title={`${x.label}：${x.count}`}><strong>{x.count}</strong><i style={{ height: `${Math.max(8, (x.count / max) * 70)}%` }} /><span>{x.label}</span></div>)}</div>
  </>;
}

function LeaderTable({ rows }: { rows: ShareView['board'] extends null ? never : NonNullable<ShareView['board']>['rows'] }) {
  if (!rows?.length) return <div className="empty">本周暂无数据</div>;
  return <div className="leader-table">
    {rows.map((r) => (
      <div className="leader-row share-leader-row" key={r.userId}>
        <em className={`leader-rank${r.rank <= 3 ? ` r${r.rank}` : ''}`}>{r.rank}</em>
        <strong>{r.userName}</strong>
        <small>{r.groupName}</small>
        <b>{r.cur.toLocaleString()}<i> 题</i></b>
        <span>活跃 {r.active_days} 天</span>
      </div>
    ))}
  </div>;
}
