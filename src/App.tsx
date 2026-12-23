import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AlertTriangle, Check, ChevronLeft, ChevronRight, ClipboardCopy, Download, ExternalLink, FileSpreadsheet, Github, Menu, Printer, RefreshCw, ShieldCheck, TrendingUp } from 'lucide-react';
import Sidebar, { type Page } from './components/Sidebar';
import MonitorBoard from './components/MonitorBoard';
import TrendModal from './components/TrendModal';
import Heatmap from './components/Heatmap';
import StatCards from './components/StatCards';
import DayDrawer from './components/DayDrawer';
import SubmissionExplorer from './components/SubmissionExplorer';
import PlatformCompare from './components/PlatformCompare';
import { adminApi, api, isTauri } from './lib/api';
import { Select } from './components/ui/select';
import { exportHeatmap, exportSubmissionsCsv } from './lib/export';
import { errText } from './lib/errors';
import { currentYear, formatDateTime, today } from './lib/date';
import { COUNT_MODES, METRICS, PLATFORM_META, PLATFORM_ORDER, ratingTone } from './lib/platforms';
import { useTheme, userHue } from './lib/theme';
import type { CardCell, CardPeriod, CountMode, CustomRange, DayDetail, GroupInfo, LeaderboardData, Metric, Platform, RatingData, RecordItem, Snapshot, SummaryCards, SummaryItem, SyncStatus, TeamFeedItem, TrendData, UserLite } from './types';

type TimeKind = 'until' | 'year' | 'custom';

const HASH_PAGES: Page[] = ['overview', 'insights', 'feed', 'monitor', 'submissions', 'compare', 'export', 'report', 'data', 'settings', 'about', ...PLATFORM_ORDER];

/** 旧入口已合并进「进度总览」：保留旧 hash 以兼容历史链接与书签 */
const LEGACY_HASH: Record<string, Page> = { summary: 'insights', customstats: 'insights', leaderboard: 'insights' };

// AC 数量口径切换

const COUNT_MODE_KEY = 'oj_count_mode';
/** 口径偏好存 localStorage，与主题同款模式；未手动切换过时默认「一并显示」（主值全期去重 + 括号本期去重） */
function useCountMode(): [CountMode, (m: CountMode) => void] {
  const [mode, setMode] = useState<CountMode>(() => {
    const saved = localStorage.getItem(COUNT_MODE_KEY);
    return saved === 'global' || saved === 'both' || saved === 'period' ? saved : 'both';
  });
  useEffect(() => { localStorage.setItem(COUNT_MODE_KEY, mode); }, [mode]);
  return [mode, setMode];
}

/** 按口径取 cell 显示值：global/both 取 cur_first/prev_first（旧数据兜底回本期值） */
function cellValue(cell: CardCell | undefined, mode: CountMode, key: 'cur' | 'prev'): number {
  if (!cell) return 0;
  if (mode === 'period') return cell[key];
  return cell[key === 'cur' ? 'cur_first' : 'prev_first'] ?? cell[key];
}

/** 一并显示模式：主值右下角括号附注本期值；两值相等（含 total 周期、活动量平台、旧数据）时省略括号 */
function CountNum({ value, sub }: { value: number; sub?: number }) {
  const showSub = sub !== undefined && sub !== value;
  return <>{value.toLocaleString()}{showSub && <em className="count-sub">({sub!.toLocaleString()})</em>}</>;
}

const isStandaloneHash = (hash: string) => /^#\/(admin|share\/)/.test(hash);

function userChipStyle(id: string): CSSProperties {
  return { '--chip-h': userHue(id) } as CSSProperties;
}

// 默认首页是「进度总览」：空 hash / 未知 hash 都落在 insights；overview 改用 #/overview 深链接
// hash 支持带查询串（#/customstats?start=…&end=…），查询串只影响页面内部的筛选参数
function hashParts(): { page: string; query: URLSearchParams } {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const at = raw.indexOf('?');
  if (at < 0) return { page: raw.trim(), query: new URLSearchParams() };
  return { page: raw.slice(0, at).trim(), query: new URLSearchParams(raw.slice(at + 1)) };
}

function pageFromHash(): Page {
  const h = hashParts().page;
  if (!h) return 'insights';
  if (LEGACY_HASH[h]) return LEGACY_HASH[h];
  return (HASH_PAGES as string[]).includes(h) ? (h as Page) : 'insights';
}

function hashFromPage(p: Page): string {
  if (p === 'overview') return '#/overview';
  if (p === 'insights') return '#/';
  return `#/${p}`;
}

/** 只替换 hash，不写入历史记录，避免日期变化时堆出一串浏览历史 */
function replaceHash(hash: string) {
  if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
}

const emptySnapshot: Snapshot = {
  stats: { solved: 0, accepted_submissions: 0, active_days: 0, longest_streak: 0, current_streak: 0, peak_day: null, peak_count: 0 },
  career: { solved: 0, accepted_submissions: 0, active_days: 0, longest_streak: 0, current_streak: 0, peak_day: null, peak_count: 0 },
  daily: [], platforms: [], difficulty: [], recent: [], metric_available: true, warnings: [],
};

function yearRange(year: number) { return { start: `${year}-01-01`, end: `${year}-12-31` }; }
function scopeRange(kind: TimeKind, year: number, customStart: string, customEnd: string) {
  if (kind === 'year') return yearRange(year);
  if (kind === 'custom') return { start: customStart || '2010-01-01', end: customEnd || today() };
  const end = new Date(`${today()}T00:00:00Z`); const start = new Date(end); start.setUTCDate(start.getUTCDate() - 364);
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

export default function App() {
  const [timeKind, setTimeKind] = useState<TimeKind>('until');
  const [year, setYear] = useState(currentYear());
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState(today());
  const [metric, setMetric] = useState<Metric>('activity');
  const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot);
  const [users, setUsers] = useState<UserLite[]>([]);
  const [groups, setGroups] = useState<GroupInfo[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string>('');
  const [statuses, setStatuses] = useState<SyncStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [syncProgress, setSyncProgress] = useState<{ done: number; total: number; added: number; failed: number } | null>(null);
  const [toast, setToast] = useState<string>('');
  const [dayDetail, setDayDetail] = useState<DayDetail | null>(null);
  const [dayLoading, setDayLoading] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [page, setPage] = useState<Page>(pageFromHash);
  const [theme, setTheme] = useTheme();

  // TOOLS 区（导出/报告/数据源/账号绑定）仅管理员登录后可见
  useEffect(() => {
    if (isTauri) { setIsAdmin(true); return; }
    api.verifyAdmin().then((r) => setIsAdmin(r.admin)).catch(() => setIsAdmin(false));
  }, []);

  // hash 与页面状态保持同步（支持深链接与浏览器前进后退），忽略独立路由 #/admin、#/share/*
  useEffect(() => {
    const onHash = () => {
      if (isStandaloneHash(window.location.hash)) return;
      setPage(pageFromHash());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => { setDayDetail(null); }, [page, currentUserId]);

  const currentUser = users.find((u) => u.id === currentUserId) || null;
  const selectedPlatform: Platform | null = PLATFORM_ORDER.includes(page as Platform) ? page as Platform : null;
  const changePage = (p: Page) => {
    setPage(p);
    const want = hashFromPage(p);
    if (window.location.hash !== want) window.location.hash = want;
    setNavOpen(false);
  };
  const range = useMemo(() => scopeRange(timeKind, year, customStart, customEnd), [timeKind, year, customStart, customEnd]);
  const accountMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of statuses) map[s.platform] = s.account;
    return map;
  }, [statuses]);

  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 3200); };

  // 用户列表跟随管理员登录状态重新拉取：登录后 adminOnly 用户出现，登出后隐藏
  const loadUsers = useCallback(() => {
    api.users().then(({ groups: g, users: us }) => {
      setGroups(g);
      setUsers(us);
      const saved = localStorage.getItem('oj_current_user');
      setCurrentUserId((prev) => {
        if (prev && us.some((u) => u.id === prev)) return prev;
        if (saved && us.some((u) => u.id === saved)) return saved;
        return us[0]?.id || '';
      });
    }).catch((e) => notify(errText(e)));
  }, []);

  useEffect(() => { loadUsers(); }, [loadUsers, isAdmin]);

  useEffect(() => { if (currentUserId) localStorage.setItem('oj_current_user', currentUserId); }, [currentUserId]);

  const loadStatuses = useCallback(async () => {
    if (!currentUserId) return;
    try { setStatuses(await api.getStatuses(currentUserId)); } catch (e) { notify(errText(e)); }
  }, [currentUserId]);

  const loadSnapshot = useCallback(async () => {
    if (!currentUserId) return;
    setLoading(true);
    try {
      const data = await api.snapshot(currentUserId, selectedPlatform, range.start, range.end, metric);
      setSnapshot(data);
    } catch (e) { notify(errText(e)); }
    finally { setLoading(false); }
  }, [currentUserId, selectedPlatform, range.start, range.end, metric]);

  useEffect(() => { loadStatuses(); }, [loadStatuses]);
  useEffect(() => { loadSnapshot(); }, [loadSnapshot]);

  const syncOne = async (platform: Platform, full = false) => {
    if (!currentUserId) return;
    setSyncing(platform);
    try {
      const result = await api.syncPlatform(currentUserId, platform, full);
      notify(`${PLATFORM_META[platform].name}: ${result.message}`);
      await Promise.all([loadSnapshot(), loadStatuses()]);
    } catch (e) { notify(`${PLATFORM_META[platform].name}: ${errText(e)}`); await loadStatuses(); }
    finally { setSyncing(null); }
  };

  const syncAll = async () => {
    if (!currentUserId) return;
    setSyncing('all');
    try {
      let done=0,added=0,failed=0;setSyncProgress({done,total:PLATFORM_ORDER.length,added,failed});
      for (const platform of PLATFORM_ORDER) {
        if (accountMap[platform]?.trim()) {
          try { const result=await api.syncPlatform(currentUserId, platform); added+=result.inserted; } catch { failed+=1; }
        }
        done+=1;setSyncProgress({done,total:PLATFORM_ORDER.length,added,failed});await loadStatuses();
      }
      notify(`同步检查完成：${done}/${done} · 新增 ${added} · 失败 ${failed}`);
      await Promise.all([loadSnapshot(), loadStatuses()]);
    } catch (e) { notify(errText(e)); }
    finally { setSyncing(null); window.setTimeout(()=>setSyncProgress(null),2500); }
  };

  const openDay = async (day: string) => {
    if (!currentUserId) return;
    setDayLoading(true); setDayDetail({ day, items: [], aggregates: [] });
    try { setDayDetail(await api.dayDetail(day, currentUserId, selectedPlatform)); }
    catch (e) { notify(errText(e)); }
    finally { setDayLoading(false); }
  };

  return <div className="app-shell">
    <Sidebar page={page} onChange={changePage} users={users} groups={groups} currentUserId={currentUserId} onChangeUser={setCurrentUserId} open={navOpen} onClose={() => setNavOpen(false)} isAdmin={isAdmin} theme={theme} onChangeTheme={setTheme} />
    <main className="main">
      <div className="mobile-topbar">
        <button className="icon-btn" onClick={() => setNavOpen(true)} aria-label="打开菜单"><Menu size={18} /></button>
        <strong>OJ Insight</strong>
      </div>
      {!isAdmin && (page === 'export' || page === 'data' || page === 'settings' || page === 'report') ? <AdminRequired /> :
      <>
      {page === 'insights' ? <InsightsPage groups={groups} users={users} /> :
       page === 'feed' ? <TeamFeedPage groups={groups} users={users} /> :
       page === 'monitor' ? <MonitorPage /> :
       page === 'submissions' ? <SubmissionExplorer userId={currentUserId} users={users} /> :
       page === 'compare' ? <PlatformCompare users={users} groups={groups} /> :
       page === 'report' ? <ReportPage userId={currentUserId} userName={currentUser?.name || ''} metric={metric} /> :
       page === 'settings' ? <SettingsPage statuses={statuses} notify={notify} /> :
       page === 'data' ? <DataPage statuses={statuses} syncing={syncing} onSync={syncOne} onSyncAll={syncAll} onReload={async () => { await Promise.all([loadSnapshot(), loadStatuses()]); }} notify={notify} /> :
       page === 'export' ? <ExportPage accountMap={accountMap} metric={metric} userId={currentUserId} userName={currentUser?.name || ''} /> :
       page === 'about' ? <AboutPage /> :
       <DashboardPage platform={selectedPlatform} timeKind={timeKind} setTimeKind={setTimeKind} year={year} setYear={setYear} customStart={customStart} setCustomStart={setCustomStart} customEnd={customEnd} setCustomEnd={setCustomEnd} range={range} metric={metric} setMetric={setMetric} snapshot={snapshot} loading={loading} syncing={syncing} syncProgress={syncProgress} onSync={() => selectedPlatform ? syncOne(selectedPlatform) : syncAll()} onDay={openDay} onPlatform={changePage} userName={currentUser?.name || ''} userId={currentUserId} />}
      </>}
    </main>
    <DayDrawer detail={dayDetail} loading={dayLoading} onClose={() => setDayDetail(null)} />
    {toast && <div className="toast">{toast}</div>}
  </div>;
}

function DashboardPage({ platform, timeKind, setTimeKind, year, setYear, customStart, setCustomStart, customEnd, setCustomEnd, range, metric, setMetric, snapshot, loading, syncing, syncProgress, onSync, onDay, onPlatform, userName, userId }: {
  platform: Platform | null; timeKind: TimeKind; setTimeKind: (k: TimeKind) => void; year: number; setYear: (y: number) => void;
  customStart: string; setCustomStart: (v: string) => void; customEnd: string; setCustomEnd: (v: string) => void;
  range:{start:string;end:string}; metric: Metric; setMetric: (m: Metric) => void; snapshot: Snapshot; loading: boolean; syncing: string | null; syncProgress:{done:number;total:number;added:number;failed:number}|null; onSync: () => void; onDay: (day: string) => void; onPlatform:(p:Platform)=>void; userName: string; userId: string;
}) {
  const title = platform ? PLATFORM_META[platform].name : '个人总览';
  const years = Array.from({ length: currentYear() - 2009 }, (_, i) => currentYear()-i);
  const label = timeKind==='until'?'至今（最近一年）': timeKind==='year'? String(year):`${customStart||'…'} — ${customEnd||'…'}`;
  const move=(delta:number)=>{if(timeKind==='year')setYear(Math.min(currentYear(),Math.max(2010,year+delta)));};
  return <>
    <header className="topbar"><div><small>{platform ? 'PLATFORM ANALYTICS' : 'UNIFIED ANALYTICS'}{userName ? ` · ${userName}` : ''}</small><h1>{title}</h1><p>{platform ? '查看单平台生涯、当前范围、活动图与难度数据' : '将多个 Online Judge 的训练轨迹汇总为一套统计。'}</p></div><div className="topbar-actions"><button className="primary" onClick={onSync} disabled={!!syncing}><RefreshCw size={16} className={syncing ? 'spin' : ''} />{syncProgress?`${syncProgress.done}/${syncProgress.total}`:syncing?'同步中':'同步'}</button></div></header>
    {syncProgress&&<div className="sync-banner"><strong>正在同步 {syncProgress.done} / {syncProgress.total}</strong><span>新增 {syncProgress.added} 条 · {syncProgress.failed} 个平台失败</span><i><b style={{width:`${syncProgress.total?syncProgress.done/syncProgress.total*100:0}%`}}/></i></div>}
    <div className="toolbar">
      <label>时间范围
        <div className="range-controls">
          <div className="segmented seg-inline"><button className={timeKind==='until'?'active':''} onClick={()=>setTimeKind('until')}>至今</button><button className={timeKind==='year'?'active':''} onClick={()=>setTimeKind('year')}>按年</button><button className={timeKind==='custom'?'active':''} onClick={()=>setTimeKind('custom')}>自定义</button></div>
          {timeKind==='year'&&<div className="year-control"><button onClick={()=>move(-1)} disabled={year<=2010}><ChevronLeft size={15}/></button><Select ariaLabel="统计年份" value={String(year)} onValueChange={(value)=>setYear(Number(value))} options={years.map(y=>({value:String(y),label:String(y)}))}/><button onClick={()=>move(1)} disabled={year>=currentYear()}><ChevronRight size={15}/></button></div>}
          {timeKind==='custom'&&<div className="custom-range"><input type="date" value={customStart} onChange={(e)=>setCustomStart(e.target.value)} /><span>—</span><input type="date" value={customEnd} onChange={(e)=>setCustomEnd(e.target.value)} /></div>}
        </div>
      </label>
      <label>Activity 口径<Select ariaLabel="Activity 统计口径" value={metric} onValueChange={(value) => setMetric(value as Metric)} options={METRICS.map((m) => ({ value: m.value, label: m.label }))} /></label>
      <span className="toolbar-note">日期统计基准：UTC+8</span>
    </div>
    {!snapshot.metric_available && <div className="warning"><AlertTriangle size={16} />当前平台没有该口径的逐日数据，已显示可用数据为空。</div>}
    {snapshot.warnings.map((w) => <div className="warning" key={w}><AlertTriangle size={16} />{w}</div>)}
    <div className="section-title"><small>CAREER · 不随时间范围变化</small><h2>{platform?`${title} 生涯统计`:'生涯统计'}</h2></div><StatCards stats={snapshot.career} />
    <div className="section-title"><small>CURRENT RANGE</small><h2>当前范围 · {label}</h2></div><StatCards stats={snapshot.stats} />
    <section className="panel heat-panel"><div className="panel-head"><div><small>ACTIVITY · {range.start} — {range.end}</small><h2>活动图 · {label}</h2></div>{loading && <span className="muted">读取中…</span>}</div><Heatmap startDay={range.start} endDay={range.end} daily={snapshot.daily} onDay={onDay} /></section>
    <div className="two-col">
      <section className="panel"><div className="panel-head"><div><small>PLATFORM SUMMARY</small><h2>{platform ? '本平台概况' : '平台概览'}</h2></div></div><PlatformTable rows={snapshot.platforms} onSelect={onPlatform} /></section>
      <section className="panel"><div className="panel-head"><div><small>DIFFICULTY PROFILE</small><h2>难度分布</h2></div></div><DifficultyProfile data={snapshot.difficulty} /></section>
    </div>
    <section className="panel"><div className="panel-head"><div><small>RECENT</small><h2>最近 AC</h2></div></div><RecentList items={snapshot.recent} /></section>
    {platform ? <PlatformRatingPanel userId={userId} platform={platform} /> : <RatingPanel userId={userId} />}
  </>;
}

// ---------------------------------------------------------------- Rating 曲线

function RatingPanel({ userId }: { userId: string }) {
  const [data, setData] = useState<RatingData | null>(null);
  const [selected, setSelected] = useState<Platform | undefined>(undefined);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  useEffect(() => {
    if (!userId) return;
    api.ratings(userId).then((d) => {
      setData(d);
    }).catch(() => { /* Rating 不可用时静默隐藏面板 */ });
  }, [userId]);
  const platforms = data ? (Object.keys(data.latest) as Platform[]).filter((p) => (data.rows.filter((r) => r.platform === p).length) >= 2) : [];
  if (!data || platforms.length === 0) return null;
  const activePlatform = selected && platforms.includes(selected) ? selected : platforms[0];
  const rows = data.rows.filter((r) => r.platform === activePlatform && r.new_rating != null && r.new_rating > 0);
  // 未定级（0 分 / 无 Rated 记录）时曲线为空：此时用一段占位文案代替「min/max 为 Infinity」的崩溃或负刻度
  if (rows.length === 0) return <section className="panel rating-panel">
    <div className="panel-head"><div><small>RATING HISTORY · {PLATFORM_META[activePlatform].name}</small><h2>Rating 曲线</h2></div>
      <div className="topbar-actions"><div className="difficulty-tabs" style={{ marginBottom: 0 }}>
        {platforms.map((p) => <button className={p === activePlatform ? 'active' : ''} onClick={() => { setSelected(p); setHoverIdx(null); }} key={p}>{PLATFORM_META[p].short}</button>)}
      </div><span className="rating-latest">未定级</span></div>
    </div>
    <div className="empty">{PLATFORM_META[activePlatform].name} 还没有计入 Rating 的比赛，完成一场 Rated 比赛后这里会出现分数曲线。</div>
  </section>;
  const latest = data.latest[activePlatform];
  const latestTone = activePlatform === 'atcoder' ? (latest?.tone ?? ratingTone('atcoder', latest?.rating)) : null;
  const W = 640, H = 190, PAD_X = 46, PAD_Y = 24;
  const min = Math.min(...rows.map((r) => r.new_rating!)) - 60;
  const max = Math.max(...rows.map((r) => r.new_rating!)) + 60;
  const x = (i: number) => PAD_X + (i / Math.max(1, rows.length - 1)) * (W - PAD_X * 2);
  const y = (v: number) => PAD_Y + (1 - (v - min) / Math.max(1, max - min)) * (H - PAD_Y * 2);
  const points = rows.map((r, i) => `${x(i)},${y(r.new_rating!)}`).join(' ');
  const delta = rows.length >= 2 ? rows[rows.length - 1].new_rating! - rows[rows.length - 2].new_rating! : null;
  const color = latestTone?.color ?? PLATFORM_META[activePlatform].accent;
  const hp = hoverIdx != null && hoverIdx < rows.length ? rows[hoverIdx] : null;
  return <section className="panel rating-panel">
    <div className="panel-head"><div><small>RATING HISTORY · {PLATFORM_META[activePlatform].name}</small><h2>Rating 曲线</h2></div>
      <div className="topbar-actions">
        <div className="difficulty-tabs" style={{ marginBottom: 0 }}>
          {platforms.map((p) => <button className={p === activePlatform ? 'active' : ''} onClick={() => { setSelected(p); setHoverIdx(null); }} key={p}>{PLATFORM_META[p].short}</button>)}
        </div>
        {latest && <span className="rating-latest" style={{ borderColor: color, color }}>
          {latest.rating != null && latest.rating > 0 ? latest.rating.toLocaleString() : '未定级'}
          {latestTone && <b className="rating-stage">{latestTone.label}</b>}
          {delta != null && <em className={delta >= 0 ? 'up' : 'down'}>{delta >= 0 ? `+${delta}` : delta}</em>}
        </span>}
      </div>
    </div>
    <div className="rating-chart" onMouseLeave={() => setHoverIdx(null)}>
      {hp && hoverIdx != null && (
        <div className="chart-tip" style={{ left: `${Math.min(82, Math.max(18, (x(hoverIdx) / W) * 100))}%` }}>
          <div className="tip-date">{hp.contest_name}</div>
          <div className="tip-total">{hp.old_rating ?? '—'} → {hp.new_rating ?? '—'}</div>
          <div className="tip-row">{new Date(hp.epoch_second * 1000).toLocaleDateString('zh-CN')}{hp.rank != null ? ` · 排名 ${hp.rank}` : ''}</div>
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="trend-svg">
        {[0, .25, .5, .75, 1].map((t) => (
          <g key={t}>
            <line x1={PAD_X} x2={W - PAD_X} y1={PAD_Y + t * (H - PAD_Y * 2)} y2={PAD_Y + t * (H - PAD_Y * 2)} className="rating-grid" />
            <text x={PAD_X - 6} y={PAD_Y + t * (H - PAD_Y * 2) + 3} textAnchor="end" className="rating-tick">{Math.round(max - t * (max - min))}</text>
          </g>
        ))}
        <polyline points={points} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" opacity=".88" />
        {rows.map((r, i) => (
          <circle
            key={i}
            cx={x(i)}
            cy={y(r.new_rating!)}
            r={hoverIdx === i ? 5 : 3.2}
            fill={ratingTone(activePlatform, r.new_rating)?.color ?? color}
            opacity={hoverIdx === i ? 1 : 0.9}
            style={{ cursor: 'pointer' }}
            onMouseEnter={() => setHoverIdx(i)}
          />
        ))}
        <text x={PAD_X} y={H - 5} className="rating-tick">{new Date(rows[0].epoch_second * 1000).toLocaleDateString('zh-CN')}</text>
        <text x={W - PAD_X} y={H - 5} textAnchor="end" className="rating-tick">{new Date(rows[rows.length - 1].epoch_second * 1000).toLocaleDateString('zh-CN')}</text>
      </svg>
    </div>
    <small className="muted">共 {rows.length} 场 Rated 比赛 · 悬停数据点查看比赛名与变化 · 数据在每次同步时自动更新</small>
  </section>;
}

function PlatformRatingPanel({ userId, platform }: { userId: string; platform: Platform }) {
  const [data, setData] = useState<RatingData | null>(null);
  useEffect(() => {
    let alive = true;
    if (!userId) return () => { alive = false; };
    api.ratings(userId).then((value) => { if (alive) setData(value); }).catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, [userId, platform]);
  const latest = data?.latest[platform];
  const rows = data?.rows.filter((row) => row.platform === platform && row.new_rating != null) || [];
  if (!data || (!latest && rows.length === 0)) return null;
  const scored = rows.filter((row) => (row.new_rating ?? 0) > 0);
  const min = scored.length ? Math.min(...scored.map((row) => row.new_rating!)) : null;
  const max = scored.length ? Math.max(...scored.map((row) => row.new_rating!)) : null;
  const delta = rows.length > 1 ? rows[rows.length - 1].new_rating! - rows[rows.length - 2].new_rating! : null;
  const tone = platform === 'atcoder' ? (latest?.tone ?? ratingTone('atcoder', latest?.rating)) : null;
  return <section className="panel platform-rating-panel"><div className="panel-head"><div><small>{PLATFORM_META[platform].name} · RATING HISTORY</small><h2>竞赛分数</h2></div>{latest && <strong className="rating-latest" style={tone ? { color: tone.color, borderColor: tone.color } : undefined}>{latest.rating != null && latest.rating > 0 ? latest.rating.toLocaleString() : '未定级'}{tone && <b className="rating-stage">{tone.label}</b>}{delta !== null && <em className={delta >= 0 ? 'up' : 'down'}>{delta >= 0 ? '+' : ''}{delta}</em>}</strong>}</div>
    {rows.length > 1 && <div className="rating-history-list">{rows.slice(-8).reverse().map((row) => <div key={row.epoch_second}><span>{row.contest_name}</span><strong style={platform === 'atcoder' ? { color: ratingTone('atcoder', row.new_rating)?.color } : undefined}>{row.new_rating}</strong><small>{new Date(row.epoch_second * 1000).toLocaleDateString('zh-CN')}{row.performance == null ? '' : ' · Performance ' + row.performance}</small></div>)}</div>}
    <small className="muted">{rows.length} 场 Rating 记录{min != null && max != null ? ' · 区间 ' + min + '–' + max : ' · 尚未定级'}</small>
  </section>;
}

function LeaderTable({ data, mode, onPick }: { data: LeaderboardData; mode: CountMode; onPick?: (u: { id: string; name: string }) => void }) {
  return <div className="leader-table">
    {data.rows.map((r) => {
      const move = r.prev_rank != null ? r.prev_rank - r.rank : null;
      const mainCur = mode === 'period' ? r.cur : (r.cur_first ?? r.cur);
      const subCur = mode === 'both' ? r.cur : undefined;
      const mainPrev = mode === 'period' ? r.prev : (r.prev_first ?? r.prev);
      const subPrev = mode === 'both' ? r.prev : undefined;
      return <div className={`leader-row${onPick ? ' clickable' : ''}`} key={r.userId} onClick={onPick ? () => onPick({ id: r.userId, name: r.userName }) : undefined} title={onPick ? '点击查看该用户全部提交' : undefined}>
        <em className={`leader-rank${r.rank <= 3 ? ` r${r.rank}` : ''}`}>{r.rank}</em>
        <strong>{r.userName}</strong>
        <small>{r.groupName}</small>
        {move != null && move !== 0 && <em className={`leader-move${move > 0 ? ' up' : ' down'}`}>{move > 0 ? `▲${move}` : `▼${-move}`}</em>}
        {move === 0 && <em className="leader-move">—</em>}
        {r.prev_rank == null && <em className="leader-move" />}
        <b><CountNum value={mainCur} sub={subCur} /><i> 题</i></b>
        {data.period !== 'total' && <span>上期 <CountNum value={mainPrev} sub={subPrev} /></span>}
        {data.period === 'total' && <span />}
        <span>活跃 {r.active_days} 天</span>
        <div className="leader-cells">
          {PLATFORM_ORDER.map((p) => {
            const cell = r.cells[p];
            if (!cell) return null;
            const v = cellValue(cell, mode, 'cur');
            const sub = mode === 'both' ? cell.cur : undefined;
            if (v === 0 && (sub === undefined || sub === 0)) return null;
            return <span key={p} className="leader-cell" title={`${PLATFORM_META[p].name}：${v.toLocaleString()}${sub !== undefined && sub !== v ? `（本期去重 ${sub.toLocaleString()}）` : ''}${cell.approx ? ' · 活动量口径' : ''}`}>
              <i style={{ background: PLATFORM_META[p].accent }} /><CountNum value={v} sub={sub} />
            </span>;
          })}
        </div>
      </div>;
    })}
  </div>;
}

// ---------------------------------------------------------------- 团队动态页面

function TeamFeedPage({ groups, users }: { groups: GroupInfo[]; users: UserLite[] }) {
  const [items, setItems] = useState<TeamFeedItem[]>([]);
  const [groupId, setGroupId] = useState('');
  const [userId, setUserId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try { setItems(await api.teamFeed(200, userId || null, groupId || null)); setError(''); }
    catch (e) { setError(errText(e)); }
    finally { if (!silent) setLoading(false); }
  }, [groupId, userId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const timer = setInterval(() => load(true), 60000);
    return () => clearInterval(timer);
  }, [load]);
  const filteredUsers = users.filter((u) => !groupId || u.groupId === groupId);
  const compactTime = (ts: number) => {
    const iso = new Date((ts + 8 * 3600) * 1000).toISOString();
    const day = iso.slice(0, 10);
    const hm = iso.slice(11, 16);
    const todayStr = today();
    const yestStr = new Date(Date.now() + 8 * 3600e3 - 86400e3).toISOString().slice(0, 10);
    if (day === todayStr) return `今天 ${hm}`;
    if (day === yestStr) return `昨天 ${hm}`;
    return `${day.slice(5)} ${hm}`;
  };
  return <>
    <header className="topbar">
      <div><small>TEAM ACTIVITY</small><h1>团队动态</h1><p>全部成员的「新解题」时间流：同一题多次 AC 仅展示首次。每 60 秒自动刷新。</p></div>
      <div className="topbar-actions">
        <Select ariaLabel="团队动态分组" value={groupId} onValueChange={(value) => { setGroupId(value); setUserId(''); }} options={[{ value: '', label: '全部分组' }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} />
        <Select ariaLabel="团队动态成员" value={userId} onValueChange={setUserId} options={[{ value: '', label: '全部成员' }, ...filteredUsers.map((u) => ({ value: u.id, label: u.name }))]} />
        <button className="primary" onClick={() => load()} disabled={loading}><RefreshCw size={16} className={loading ? 'spin' : ''} />刷新</button>
      </div>
    </header>
    {error && <div className="warning"><AlertTriangle size={16} />{error}</div>}
    <section className="panel">
      <div className="panel-head"><div><small>NEWLY SOLVED · {items.length}</small><h2>新解题流</h2></div></div>
      {!items.length && !loading && <div className="empty">还没有任何新解题记录。管理员在后台绑定账号并同步后即可查看。</div>}
      <div className="summary-list">
        {items.map((x) => {
          const title = x.problem_id || x.problem_name;
          const showSub = !!x.problem_id && !!x.problem_name && x.problem_id !== x.problem_name;
          return (
            <a href={x.problem_url || '#'} target={x.problem_url ? '_blank' : undefined} rel="noreferrer" key={`${x.userId}-${x.platform}-${x.problem_key}`}>
              <small className="summary-time" title={formatDateTime(x.epoch_second)}>{compactTime(x.epoch_second)}</small>
              <span className="user-chip" style={userChipStyle(x.userId)}>{x.userName}</span>
              <span className="oj-badge" style={{ borderColor: PLATFORM_META[x.platform].accent, color: PLATFORM_META[x.platform].accent }}>{PLATFORM_META[x.platform].short}</span>
              <div><strong>{title}</strong>{showSub && <span>{x.problem_name}</span>}</div>
              <small>{x.difficulty ? `难度 ${x.difficulty}` : ''}</small>
            </a>
          );
        })}
      </div>
    </section>
  </>;
}

// ---------------------------------------------------------------- 单用户报告页（打印视图）

function ReportPage({ userId, userName, metric }: { userId: string; userName: string; metric: Metric }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    const start = `${currentYear()}-01-01`;
    const end = today();
    try {
      const data = await api.snapshot(userId, null, start, end, metric);
      setSnapshot(data);
      setError('');
    } catch (e) { setError(errText(e)); }
    finally { setLoading(false); }
  }, [userId, metric]);
  useEffect(() => { load(); }, [load]);
  return <>
    <header className="topbar print-hide">
      <div><small>USER REPORT</small><h1>个人报告 · {userName}</h1><p>本年度训练报告，使用浏览器「打印 → 另存为 PDF」即可导出为文件。</p></div>
      <div className="topbar-actions">
        <button className="primary" onClick={() => window.print()}><Printer size={16} />打印 / 存为 PDF</button>
        <button className="btn-ghost" onClick={load} disabled={loading}><RefreshCw size={15} className={loading ? 'spin' : ''} />刷新数据</button>
      </div>
    </header>
    {error && <div className="warning print-hide"><AlertTriangle size={16} />{error}</div>}
    {snapshot && <div className="report-doc">
      <h2 className="report-title">OJ Insight 训练报告 · {userName}</h2>
      <p className="report-sub">统计区间 {currentYear()}-01-01 ~ {today()} · 生成于 {new Date().toLocaleString('zh-CN', { hour12: false })} · 基准 UTC+8</p>
      <div className="section-title"><small>ANNUAL</small><h2>年度统计</h2></div>
      <StatCards stats={snapshot.stats} />
      <div className="section-title"><small>CAREER</small><h2>生涯统计</h2></div>
      <StatCards stats={snapshot.career} />
      <div className="section-title"><small>ACTIVITY</small><h2>活动图</h2></div>
      <section className="panel heat-panel"><Heatmap startDay={`${currentYear()}-01-01`} endDay={today()} daily={snapshot.daily} /></section>
      <div className="section-title"><small>PLATFORMS</small><h2>平台概况</h2></div>
      <section className="panel"><PlatformTable rows={snapshot.platforms} onSelect={() => { /* 打印视图不跳转 */ }} /></section>
      <div className="section-title"><small>DIFFICULTY</small><h2>难度分布</h2></div>
      <section className="panel"><DifficultyProfile data={snapshot.difficulty} /></section>
      <div className="section-title"><small>RECENT</small><h2>最近 AC</h2></div>
      <section className="panel"><RecentList items={snapshot.recent} /></section>
    </div>}
    {loading && !snapshot && <div className="loading-block print-hide">读取中…</div>}
  </>;
}

function PlatformTable({ rows,onSelect }: { rows: Snapshot['platforms'];onSelect:(p:Platform)=>void }) {
  if (!rows.length) return <div className="empty">该用户还没有本地数据。管理员可在后台绑定账号并同步。</div>;
  return <div className="platform-table">{rows.map((x) => <button key={x.platform} onClick={()=>onSelect(x.platform)}><span className="oj-dot" style={{ background: PLATFORM_META[x.platform].accent }} /><strong>{PLATFORM_META[x.platform].name}</strong><span>{x.solved == null ? '暂无解题数' : `已解 ${x.solved.toLocaleString()} 题`}</span><small>缓存 {x.cached_records} 条 · {syncStatusLabel(x.status)}</small></button>)}</div>;
}

function DifficultyProfile({ data }: { data: Snapshot['difficulty'] }) {
  const available=PLATFORM_ORDER.filter(p=>data.some(x=>x.platform===p));const[first]=available;const[selected,setSelected]=useState<Platform|undefined>(first);
  useEffect(()=>{if(!selected||!available.includes(selected))setSelected(first);},[first,selected,available.join('|')]);
  const active = selected && available.includes(selected) ? selected : first;
  if (!data.length || !active) return <div className="empty">当前范围没有可靠的难度数据。</div>;
  const shown=data.filter(x=>x.platform===active);
  if (!shown.length) return <div className="empty">当前范围没有可靠的难度数据。</div>;
  const max=Math.max(...shown.map(x=>x.count),1);const total=shown.reduce((a,b)=>a+b.count,0);
  const peak=shown.reduce((a,b)=>a.count>b.count?a:b);
  let accumulated=0;const median=shown.find(x=>(accumulated+=x.count)>=Math.ceil(total/2))?.label||'暂无';
  const highest=[...shown].reverse().find(x=>x.count>0)?.label||'暂无';
  return <><div className="difficulty-tabs">{available.map(p=><button className={p===active?'active':''} onClick={()=>setSelected(p)} key={p}>{PLATFORM_META[p].short}</button>)}</div><div className="histogram">{shown.map((x,i)=><div key={`${x.platform}-${x.label}-${i}`} title={`${x.label}：${x.count}`}><strong>{x.count}</strong><i style={{height:`${Math.max(8,x.count/max*70)}%`}}/><span>{x.label}</span></div>)}</div><div className="difficulty-summary"><span>中位难度<strong>{median}</strong></span><span>峰值区间<strong>{peak.label}</strong></span><span>最高难度<strong>{highest}</strong></span><span>有难度题目<strong>{total}</strong></span></div></>;
}

function RecentList({ items }: { items: Snapshot['recent'] }) {
  if (!items.length) return <div className="empty">没有逐题记录。</div>;
  return <div className="recent-list">{items.map((x) => <a href={x.problem_url || '#'} target={x.problem_url ? '_blank' : undefined} rel="noreferrer" key={`${x.platform}-${x.submission_id}`}><span className="oj-badge" style={{ borderColor: PLATFORM_META[x.platform].accent, color: PLATFORM_META[x.platform].accent }}>{PLATFORM_META[x.platform].short}</span><div><strong>{x.problem_id || x.problem_name}</strong><span>{x.problem_name}</span></div><small>{new Date(x.epoch_second * 1000).toLocaleDateString('zh-CN')}{x.difficulty ? ` · ${x.difficulty}` : ''}</small></a>)}</div>;
}

// ---------------------------------------------------------------- 汇总界面

const PERIODS: Array<{ value: CardPeriod; label: string }> = [
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'year', label: '本年' },
  { value: 'total', label: '总计' },
];

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const wd = (d: string) => WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()];
// 短日期：同年省略年份
const fmtDay = (d: string, baseYear?: string) =>
  baseYear && d.slice(0, 4) === baseYear ? `${d.slice(5)} ${wd(d)}` : `${d} ${wd(d)}`;

function rangeLine(cards: SummaryCards): string {
  const y = cards.ranges.cur?.[0].slice(0, 4);
  if (!cards.ranges.cur) return '统计区间：全部历史 · 基准 UTC+8';
  const parts = [`${cards.curLabel} ${fmtDay(cards.ranges.cur[0], y)} ~ ${fmtDay(cards.ranges.cur[1], y)}`];
  if (cards.ranges.prev && cards.prevLabel) {
    parts.push(`${cards.prevLabel} ${fmtDay(cards.ranges.prev[0], y)} ~ ${fmtDay(cards.ranges.prev[1], y)}`);
  }
  return `${parts.join(' · ')} · 基准 UTC+8`;
}

/** 用户做题卡片网格：全站汇总与自定义统计共用。showPrev=false 时隐藏对照列（总计口径） */
function UserCards({ data, mode, showPrev, selectedUserId, onPick, onTrend }: {
  data: SummaryCards;
  mode: CountMode;
  showPrev: boolean;
  selectedUserId?: string;
  onPick: (u: { id: string; name: string }) => void;
  onTrend?: (u: { id: string; name: string }) => void;
}) {
  return <div className="sum-cards">
    {data.cards.map((c) => {
      // 全期去重总计：cells 的 cur_first 求和（旧数据无该字段时兜底回 cur）
      const totalMain = PLATFORM_ORDER.reduce((a, p) => a + cellValue(c.cells[p], mode, 'cur'), 0);
      const totalSub = mode === 'both' ? c.totalCur : undefined;
      const isSelected = selectedUserId === c.userId;
      return (
        <article className={`sum-card${isSelected ? ' selected' : ''}`} key={c.userId}>
          <header className="sum-card-head" onClick={() => onPick({ id: c.userId, name: c.userName })} title="点击展开该用户在当前区间内的全部提交">
            <span className="user-chip" style={userChipStyle(c.userId)}>{c.userName}</span>
            <small>{c.groupName} · 查看提交</small>
            <strong><CountNum value={totalMain} sub={totalSub} /><small> {data.curLabel}</small></strong>
            {onTrend && (
              <button
                type="button"
                className="icon-btn card-trend-btn"
                title="查看 30 / 180 天曲线"
                aria-label={`查看 ${c.userName} 做题曲线`}
                onClick={(e) => { e.stopPropagation(); onTrend({ id: c.userId, name: c.userName }); }}
              >
                <TrendingUp size={13} />
              </button>
            )}
          </header>
          <div className="sum-card-cols">
            <span />
            <span className="sum-pname" />
            <span className="sum-cur sum-colhead">{data.curLabel}</span>
            <span className="sum-prev sum-colhead">{showPrev ? data.prevLabel ?? '' : ''}</span>
          </div>
          <div className="sum-card-rows">
            {PLATFORM_ORDER.map((p) => {
              const cell = c.cells[p];
              if (!cell) return null;
              return (
                <div className={`sum-card-row${cell.cur > 0 || cell.prev > 0 ? '' : ' zero'}`} key={p}>
                  <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />
                  <span className="sum-pname">{PLATFORM_META[p].name}{cell.approx && <em className="sum-ast" title="该平台仅有活动量数据，此数值为平台活动量而非去重题数">＊</em>}</span>
                  <span className="sum-cur"><CountNum value={cellValue(cell, mode, 'cur')} sub={mode === 'both' ? cell.cur : undefined} /></span>
                  <span className="sum-prev">{showPrev ? <CountNum value={cellValue(cell, mode, 'prev')} sub={mode === 'both' ? cell.prev : undefined} /> : ''}</span>
                </div>
              );
            })}
          </div>
        </article>
      );
    })}
  </div>;
}

/** 周期基准日后移（delta 可为负）：用于全站汇总回溯历史周/月/年 */
function shiftAnchor(period: CardPeriod, anchor: string, delta: number): string {
  if (period === 'year') return `${Number(anchor.slice(0, 4)) + delta}-01-01`;
  if (period === 'month') {
    const y = Number(anchor.slice(0, 4));
    const m = Number(anchor.slice(5, 7)) - 1 + delta;
    return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  }
  if (period === 'week') return new Date(Date.parse(`${anchor}T00:00:00Z`) + delta * 7 * 86400000).toISOString().slice(0, 10);
  return anchor;
}

// ---------------------------------------------------------------- 时间段助手（学期 / 年 / 月 / 日）

const isDayStr = (v: string | null | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
const clampToToday = (end: string) => (end > today() ? today() : end);

/** 某天所属学期年份：9 月 1 日之后算当年秋季学期，之前算上一年秋季学期 */
function semesterYear(day = today()): number {
  const y = Number(day.slice(0, 4));
  return day >= `${y}-09-01` ? y : y - 1;
}

/** 学期区间：[Y-09-01, Y+1-01-31]，未结束的学期截止今天 */
function semesterSpan(y: number): { start: string; end: string } {
  return { start: `${y}-09-01`, end: clampToToday(`${y + 1}-01-31`) };
}

function yearSpan(y: number): { start: string; end: string } {
  return { start: `${y}-01-01`, end: clampToToday(`${y}-12-31`) };
}

/** ym 形如 2026-09 */
function monthSpan(ym: string): { start: string; end: string } {
  const last = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);
  return { start: `${ym}-01`, end: clampToToday(last) };
}

/** 最近的 9 月 1 日：若今年尚未到 9 月，则回退到上一年 9 月 1 日（即本学期起点） */
function lastSeptemberFirst(): string {
  return `${semesterYear()}-09-01`;
}

/** 从 URL 查询参数解析统计区间：start/end > day > semester > month > year */
function rangeFromQuery(q: URLSearchParams): { start: string; end: string } | null {
  const start = q.get('start');
  const end = q.get('end');
  if (isDayStr(start) && isDayStr(end) && start <= end) return { start, end };
  const day = q.get('day');
  if (isDayStr(day)) return { start: day, end: day };
  const sem = q.get('semester');
  if (sem && /^\d{4}$/.test(sem)) return semesterSpan(Number(sem));
  const month = q.get('month');
  if (month && /^\d{4}-\d{2}$/.test(month)) return monthSpan(month);
  const year = q.get('year');
  if (year && /^\d{4}$/.test(year)) return yearSpan(Number(year));
  return null;
}

/** 反向：把区间写成最简洁的 URL 查询参数（学期 / 年 / 月 / 日 / 任意起止） */
function queryFromRange(start: string, end: string): string {
  const semi = semesterYear(start);
  if (start === `${semi}-09-01` && end === semesterSpan(semi).end) return `semester=${semi}`;
  const y = Number(start.slice(0, 4));
  if (start === `${y}-01-01` && end === yearSpan(y).end) return `year=${y}`;
  const mon = monthSpan(start.slice(0, 7));
  if (start === mon.start && end === mon.end) return `month=${start.slice(0, 7)}`;
  if (start === end) return `day=${start}`;
  return `start=${start}&end=${end}`;
}

const customDays = (start: string, end: string) =>
  (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000 + 1;

// ─────────────────────────────────────────────────────────────────────────────
// 进度总览：原「全站汇总 / 排行榜 / 自定义统计」三个入口合并后的统一页面
// ─────────────────────────────────────────────────────────────────────────────

type InsightTab = 'cards' | 'rank' | 'recent';
type InsightBase = 'period' | 'range';
type InsightSort = 'total' | 'name';

interface InsightRange { key: string; start: string; end: string }

const INSIGHT_TABS: Array<{ value: InsightTab; label: string }> = [
  { value: 'cards', label: '用户卡片' },
  { value: 'rank', label: '排行榜' },
  { value: 'recent', label: '最近提交' },
];

/** 第二个筛选器的预设：第一项「本学期进度」默认选中 */
function insightPresets(): Array<InsightRange & { label: string; hint: string }> {
  const sem = semesterYear();
  const cur = semesterSpan(sem);
  const prev = semesterSpan(sem - 1);
  const rolling = (days: number): { start: string; end: string } => ({
    start: new Date((Date.now() + 8 * 3600e3) - (days - 1) * 86400000).toISOString().slice(0, 10),
    end: today(),
  });
  return [
    { key: 'semester', label: '本学期进度', hint: `${sem} 学年秋季学期 · ${cur.start} ~ ${cur.end}`, ...cur },
    { key: 'semester-prev', label: '上学期进度', hint: `${sem - 1} 学年秋季学期 · ${prev.start} ~ ${prev.end}`, ...prev },
    { key: 'last30', label: '最近 30 天', hint: '滚动 30 天', ...rolling(30) },
    { key: 'last90', label: '最近 90 天', hint: '滚动 90 天', ...rolling(90) },
    { key: 'last-year', label: '去年全年', hint: `${currentYear() - 1} 年`, ...yearSpan(currentYear() - 1) },
  ];
}

/**
 * 进度总览
 * 筛选器顺序固定：① 周期进度（默认本周）② 区间进度（默认本学期）③ 范围与口径。
 * 三个视图共用同一份筛选：用户卡片 / 排行榜 / 最近提交。
 */
function InsightsPage({ groups, users }: { groups: GroupInfo[]; users: UserLite[] }) {
  const boot = useMemo(() => hashParts().query, []);
  const presets = useMemo(insightPresets, []);
  const bootPeriod = PERIODS.find((p) => p.value === boot.get('period'))?.value ?? null;
  const bootRange = rangeFromQuery(boot);
  const [tab, setTab] = useState<InsightTab>('cards');
  const [base, setBase] = useState<InsightBase>(bootPeriod ? 'period' : bootRange ? 'range' : 'period');
  const [period, setPeriod] = useState<CardPeriod>(bootPeriod ?? 'week');
  const [anchor, setAnchor] = useState(() => (isDayStr(boot.get('anchor')) ? String(boot.get('anchor')) : today()));
  const [rangeSel, setRangeSel] = useState<InsightRange>(() => {
    if (bootRange) {
      const hit = presets.find((p) => p.start === bootRange.start && p.end === bootRange.end);
      return { key: hit ? hit.key : 'custom', start: bootRange.start, end: bootRange.end };
    }
    const first = presets[0];
    return { key: first.key, start: first.start, end: first.end };
  });
  const [draftStart, setDraftStart] = useState(rangeSel.start);
  const [draftEnd, setDraftEnd] = useState(rangeSel.end);
  const [groupId, setGroupId] = useState('');
  const [memberId, setMemberId] = useState('');
  const [sortBy, setSortBy] = useState<InsightSort>('total');
  const [mode, setMode] = useCountMode();
  const [cards, setCards] = useState<SummaryCards | null>(null);
  const [board, setBoard] = useState<LeaderboardData | null>(null);
  const [recent, setRecent] = useState<SummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pick, setPick] = useState<{ id: string; name: string } | null>(null);
  const [trendUser, setTrendUser] = useState<{ id: string; name: string } | null>(null);
  const [savedRanges, setSavedRanges] = useState<CustomRange[]>([]);
  const [rangeName, setRangeName] = useState('');
  const [rangeMessage, setRangeMessage] = useState('');
  const [isAdmin, setIsAdmin] = useState(isTauri);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (isTauri) return;
    api.verifyAdmin().then((result) => setIsAdmin(result.admin)).catch(() => setIsAdmin(false));
    api.customRanges().then(setSavedRanges).catch(() => setSavedRanges([]));
  }, []);

  // 筛选写回 hash：任意组合都能直接复制分享；避免覆盖 #/admin / #/share/* 等独立路由
  useEffect(() => {
    if (isStandaloneHash(window.location.hash)) return;
    const curPage = hashParts().page;
    if (curPage && curPage !== 'insights' && !LEGACY_HASH[curPage]) return;
    if (base === 'period') {
      const q = new URLSearchParams({ period });
      if (period !== 'total') q.set('anchor', anchor);
      replaceHash(`#/?${q}`);
    } else {
      replaceHash(`#/?${queryFromRange(rangeSel.start, rangeSel.end)}`);
    }
  }, [base, period, anchor, rangeSel]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const custom = base === 'range';
      const [cardData, boardData, rows] = await Promise.all([
        custom ? api.cardsRange(rangeSel.start, rangeSel.end) : api.cards(period, period === 'total' ? undefined : anchor),
        api.leaderboard(period, groupId || null, mode, custom
          ? { startDay: rangeSel.start, endDay: rangeSel.end }
          : period === 'total' ? {} : { anchor }),
        api.summary(300),
      ]);
      setCards(cardData);
      setBoard(boardData);
      setRecent(rows);
      setError('');
    } catch (e) { setError(errText(e)); }
    finally { if (!silent) setLoading(false); }
  }, [base, period, anchor, rangeSel, groupId, mode, refreshKey]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const timer = setInterval(() => load(true), 60000);
    return () => clearInterval(timer);
  }, [load]);

  const groupOf = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const user of users) map.set(user.id, user.groupId ?? null);
    return map;
  }, [users]);

  const shownCards = useMemo(() => {
    if (!cards) return null;
    let list = cards.cards;
    if (groupId) list = list.filter((card) => groupOf.get(card.userId) === groupId);
    if (memberId) list = list.filter((card) => card.userId === memberId);
    const primaryOf = (card: SummaryCards['cards'][number]) =>
      PLATFORM_ORDER.reduce((sum, p) => sum + cellValue(card.cells[p], mode, 'cur'), 0);
    const sorted = list.slice();
    if (sortBy === 'name') sorted.sort((a, b) => a.userName.localeCompare(b.userName, 'zh-CN'));
    else sorted.sort((a, b) => primaryOf(b) - primaryOf(a) || b.totalCur - a.totalCur || a.userName.localeCompare(b.userName, 'zh-CN'));
    return { ...cards, cards: sorted };
  }, [cards, groupId, memberId, sortBy, groupOf, mode]);

  const shownBoard = useMemo(() => {
    if (!board) return null;
    if (!memberId) return board;
    return { ...board, rows: board.rows.filter((r) => r.userId === memberId) };
  }, [board, memberId]);

  const shownRecent = useMemo(() => {
    let list = recent;
    if (groupId) list = list.filter((x) => groupOf.get(x.userId) === groupId);
    if (memberId) list = list.filter((x) => x.userId === memberId);
    return list;
  }, [recent, groupId, memberId, groupOf]);

  const memberOptions = useMemo(
    () => users.filter((user) => !groupId || user.groupId === groupId),
    [users, groupId],
  );

  const applyPeriod = (next: CardPeriod) => {
    setBase('period');
    setPeriod(next);
    if (next !== 'total') setAnchor(today());
  };
  const applyRange = (next: InsightRange) => {
    setBase('range');
    setRangeSel(next);
    setDraftStart(next.start);
    setDraftEnd(next.end);
    setRangeMessage('');
  };
  const applyCustom = () => {
    if (!isDayStr(draftStart) || !isDayStr(draftEnd) || draftStart > draftEnd) {
      setRangeMessage('请填写合法的起止日期（开始不能晚于结束）');
      return;
    }
    applyRange({ key: 'custom', start: draftStart, end: draftEnd });
  };
  const saveRange = async (isDefault: boolean) => {
    if (!isDayStr(draftStart) || !isDayStr(draftEnd) || draftStart > draftEnd) return;
    try {
      const row = await adminApi.saveCustomRange({ id: null, name: rangeName.trim() || `${draftStart} — ${draftEnd}`, start_day: draftStart, end_day: draftEnd, is_default: isDefault });
      setSavedRanges((current) => [...current.filter((item) => item.id !== row.id), row]);
      setRangeName('');
      setRangeMessage(isDefault ? '区间已保存并设为全站默认' : '区间已保存');
    } catch (e) { setRangeMessage(errText(e)); }
  };
  const removeRange = async (id: string) => {
    try { setSavedRanges(await adminApi.deleteCustomRange(id)); setRangeMessage('已删除保存区间'); }
    catch (e) { setRangeMessage(errText(e)); }
  };

  const modeInfo = COUNT_MODES.find((m) => m.value === mode);
  const statsRange = cards?.ranges.cur ?? null;
  const atCurrent = !cards || cards.ranges.cur?.[1] === today();
  const mainTotal = shownCards ? shownCards.cards.reduce((sum, card) => sum + PLATFORM_ORDER.reduce((acc, p) => acc + cellValue(card.cells[p], mode, 'cur'), 0), 0) : 0;
  const subTotal = shownCards && mode === 'both' ? shownCards.cards.reduce((sum, card) => sum + card.totalCur, 0) : undefined;
  const activeUsers = shownCards ? shownCards.cards.filter((card) => PLATFORM_ORDER.some((p) => (card.cells[p]?.cur ?? 0) > 0)).length : 0;
  const dayCount = statsRange ? customDays(statsRange[0], statsRange[1]) : null;
  const savedHit = savedRanges.find((row) => row.start_day === rangeSel.start && row.end_day === rangeSel.end)?.id || '';

  return <>
    <header className="topbar">
      <div><small>INSIGHTS · ALL USERS · UTC+8</small><h1>进度总览</h1>
        <p>周期进度、区间进度、排行榜与最近提交合并在一页；点击任意用户直接展开其全部提交。</p></div>
      <div className="topbar-actions">
        {!isTauri && <div className="segmented seg-inline count-mode-seg">{COUNT_MODES.map((m) => <button key={m.value} className={mode === m.value ? 'active' : ''} title={m.note} onClick={() => setMode(m.value)}>{m.label}</button>)}</div>}
        <button className="primary" onClick={() => setRefreshKey((value) => value + 1)} disabled={loading}><RefreshCw size={16} className={loading ? 'spin' : ''} />刷新</button>
      </div>
    </header>
    {error && <div className="warning"><AlertTriangle size={16} />{error}</div>}

    <section className="panel insight-filters">
      <div className={`insight-filter-block${base !== 'period' ? ' inactive' : ''}`}>
        <div className="insight-filter-head">
          <span className="insight-filter-label">1 · 周期进度</span>
          <span className={`filter-status-tag${base === 'period' ? ' active' : ''}`}>{base === 'period' ? '当前生效' : '点击切换'}</span>
        </div>
        <div className="insight-filter-line">
          <div className="segmented seg-inline">
            {PERIODS.map((p) => <button key={p.value} className={base === 'period' && period === p.value ? 'active' : base === 'range' && period === p.value ? 'preset' : ''} onClick={() => applyPeriod(p.value)}>{p.label}进度</button>)}
          </div>
          {base === 'period' && period !== 'total' && <div className="range-nav">
            <button className="nav-arrow" aria-label="上一周期" title="查看上一周期" onClick={() => setAnchor(shiftAnchor(period, anchor, -1))}><ChevronLeft size={15} /></button>
            <small title={cards ? rangeLine(cards) : ''}>{cards?.label || anchor}</small>
            <button className="nav-arrow" aria-label="下一周期" title="查看下一周期" disabled={atCurrent} onClick={() => setAnchor(shiftAnchor(period, anchor, 1))}><ChevronRight size={15} /></button>
            {!atCurrent && <button className="nav-today" title="回到当前周期" onClick={() => setAnchor(today())}>今天</button>}
          </div>}
        </div>
      </div>
      <div className={`insight-filter-block${base !== 'range' ? ' inactive' : ''}`}>
        <div className="insight-filter-head">
          <span className="insight-filter-label">2 · 区间进度</span>
          <span className={`filter-status-tag${base === 'range' ? ' active' : ''}`}>{base === 'range' ? '当前生效' : '点击切换'}</span>
        </div>
        <div className="insight-filter-line">
          <div className="segmented seg-inline range-presets">
            {presets.map((p) => <button key={p.key} className={base === 'range' && rangeSel.key === p.key ? 'active' : base === 'period' && rangeSel.key === p.key ? 'preset' : ''} title={p.hint} onClick={() => applyRange(p)}>{p.label}</button>)}
            <button className={base === 'range' && rangeSel.key === 'custom' ? 'active' : base === 'period' && rangeSel.key === 'custom' ? 'preset' : ''} onClick={() => applyRange({ key: 'custom', start: draftStart, end: draftEnd })}>自定义</button>
          </div>
          <div className="range-row">
            <input type="date" aria-label="开始日期" value={draftStart} max={draftEnd || undefined} onChange={(e) => setDraftStart(e.target.value)} onBlur={applyCustom} />
            <span>—</span>
            <input type="date" aria-label="结束日期" value={draftEnd} min={draftStart || undefined} onChange={(e) => setDraftEnd(e.target.value)} onBlur={applyCustom} />
          </div>
        </div>
      </div>
      <div className="insight-filter-block">
        <div className="insight-filter-head">
          <span className="insight-filter-label">3 · 范围与口径</span>
        </div>
        <div className="insight-filter-line scope-line">
          <label>分组<Select ariaLabel="按分组筛选" value={groupId} onValueChange={(value) => { setGroupId(value); setMemberId(''); }} options={[{ value: '', label: '全部分组' }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} /></label>
          <label>成员<Select ariaLabel="按成员筛选" value={memberId} onValueChange={setMemberId} options={[{ value: '', label: '全部成员' }, ...memberOptions.map((user) => ({ value: user.id, label: user.name }))]} /></label>
          <label>排序<Select ariaLabel="卡片排序方式" value={sortBy} onValueChange={(value) => setSortBy(value === 'name' ? 'name' : 'total')} options={[{ value: 'total', label: '按题数' }, { value: 'name', label: '按姓名' }]} /></label>
          {savedRanges.length > 0 && <label>已保存区间<Select ariaLabel="已保存的自定义区间" value={savedHit} onValueChange={(id) => { const row = savedRanges.find((item) => item.id === id); if (row) applyRange({ key: 'saved', start: row.start_day, end: row.end_day }); }} options={[{ value: '', label: '选择保存区间…' }, ...savedRanges.map((row) => ({ value: row.id, label: row.name + (row.is_default ? ' · 默认' : '') }))]} /></label>}
          {!isTauri && isAdmin && <div className="saved-range-editor"><input aria-label="保存区间名称" placeholder="保存名称" value={rangeName} onChange={(event) => setRangeName(event.target.value)} /><button className="btn-ghost" onClick={() => saveRange(false)}>保存区间</button><button className="btn-ghost" onClick={() => saveRange(true)}>收藏为默认</button></div>}
          <span className="toolbar-note">日期统计基准：UTC+8</span>
        </div>
        {rangeMessage && <div className="account-json-msg">{rangeMessage}</div>}
        {isAdmin && savedRanges.length > 0 && <div className="saved-range-manage">{savedRanges.map((row) => <span key={row.id}>{row.name} {row.is_default ? '· 默认收藏' : ''}<button className="inline-action" title={`删除 ${row.name}`} onClick={() => removeRange(row.id)}>删除</button></span>)}</div>}
      </div>
    </section>

    <div className="insight-tabs">
      <div className="segmented seg-inline">{INSIGHT_TABS.map((item) => <button key={item.value} className={tab === item.value ? 'active' : ''} onClick={() => setTab(item.value)}>{item.label}</button>)}</div>
      <span className="insight-range-note">{cards ? rangeLine(cards) : '读取中…'} · {modeInfo?.note}</span>
    </div>

    {pick && <UserSubmissionsPanel userId={pick.id} userName={pick.name} start={statsRange?.[0] ?? null} end={statsRange?.[1] ?? null} onClose={() => setPick(null)} />}
    {trendUser && <TrendModal userId={trendUser.id} userName={trendUser.name} initialMode={mode} onClose={() => setTrendUser(null)} />}

    {tab === 'cards' && <section className="panel sum-cards-panel">
      <div className="panel-head"><div><small>PER-USER CARDS{cards ? ` · ${cards.label}` : ''}</small><h2>用户做题卡片{shownCards ? ` · ${shownCards.cards.length} 人` : ''}</h2><p>点击卡片展开该用户在当前区间内的全部提交，点击右上角图标直接查看做题曲线</p></div></div>
      {shownCards && <div className="custom-summary">
        <span>区间合计<strong><CountNum value={mainTotal} sub={subTotal} /></strong>题</span>
        <span>参与用户<strong>{activeUsers}</strong>人</span>
        <span>统计天数<strong>{dayCount ?? '全部'}</strong>{dayCount ? ' 天' : ''}</span>
      </div>}
      {!shownCards?.cards.length && !loading && <div className="empty">当前筛选下没有数据。</div>}
      {shownCards && <UserCards data={shownCards} mode={mode} showPrev={base === 'range' || period !== 'total'} selectedUserId={pick?.id} onPick={setPick} onTrend={setTrendUser} />}
    </section>}

    {tab === 'rank' && <section className="panel">
      <div className="panel-head"><div><small>{shownBoard?.label || ''} · {modeInfo?.label}</small><h2>排名{shownBoard ? ` · ${shownBoard.rows.length} 人` : ''}</h2><p>{shownBoard ? `统计区间 ${shownBoard.ranges.cur?.[0] ?? '全部历史'} ~ ${shownBoard.ranges.cur?.[1] ?? ''} · 基准 UTC+8` : ''}</p></div></div>
      {shownBoard && <LeaderTable data={shownBoard} mode={mode} onPick={setPick} />}
      {shownBoard && !shownBoard.rows.length && <div className="empty">当前筛选下没有用户。</div>}
    </section>}

    {tab === 'recent' && <section className="panel">
      <div className="panel-head"><div><small>RECENT SUBMISSIONS · {shownRecent.length}</small><h2>最近提交{groupId || memberId ? '（已按范围筛选）' : '（全部用户）'}</h2></div></div>
      {!shownRecent.length && !loading && <div className="empty">当前筛选下还没有任何提交记录。</div>}
      <div className="summary-list">
        {shownRecent.map((x) => {
          const title = x.problem_id || x.problem_name;
          const showSub = !!x.problem_id && !!x.problem_name && x.problem_id !== x.problem_name;
          return (
            <a href={x.problem_url || '#'} target={x.problem_url ? '_blank' : undefined} rel="noreferrer" key={`${x.userId}-${x.platform}-${x.submission_id}`}>
              <small className="summary-time">{formatDateTime(x.epoch_second)}</small>
              <span className="user-chip" style={userChipStyle(x.userId)}>{x.userName}</span>
              <span className="oj-badge" style={{ borderColor: PLATFORM_META[x.platform].accent, color: PLATFORM_META[x.platform].accent }}>{PLATFORM_META[x.platform].short}</span>
              <div><strong>{title}</strong>{showSub && <span>{x.problem_name}</span>}</div>
              <small>{x.language}{x.difficulty ? ` · ${x.difficulty}` : ''}</small>
            </a>
          );
        })}
      </div>
    </section>}
  </>;
}

/** 用户全部提交面板：按日分组；点击逐日柱子滚动定位并高亮当天 */
function UserSubmissionsPanel({ userId, userName, start, end, onClose }: {
  userId: string; userName: string; start: string | null; end: string | null; onClose: () => void;
}) {
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeDay, setActiveDay] = useState<string | null>(null);
  const [trendOpen, setTrendOpen] = useState(false);
  const dayRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const panelRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [userId]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setRecords([]);
    setActiveDay(null);
    api.userPlatforms(userId, [], start, end, { limit: 5000, offset: 0 })
      .then((data) => { if (alive) { setRecords(data.records || []); setError(''); } })
      .catch((e) => { if (alive) setError(errText(e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [userId, start, end]);

  const days = useMemo(() => {
    const map = new Map<string, RecordItem[]>();
    for (const row of records) {
      const day = new Date((row.epoch_second + 8 * 3600) * 1000).toISOString().slice(0, 10);
      const list = map.get(day);
      if (list) list.push(row); else map.set(day, [row]);
    }
    return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [records]);
  const peak = useMemo(() => Math.max(1, ...days.map(([, list]) => list.length)), [days]);
  const chartDays = useMemo(() => [...days].reverse(), [days]);
  const labelEvery = chartDays.length <= 14 ? 1 : Math.ceil(chartDays.length / 10);

  useEffect(() => {
    if (!activeDay) return;
    const node = dayRefs.current[activeDay];
    if (node) node.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeDay]);

  const stamp = (epoch: number) => new Date((epoch + 8 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' ');

  return <section ref={panelRef} className="panel user-sub-panel">
    <div className="panel-head">
      <div><small>USER SUBMISSIONS · {start || '全部历史'} — {end || '至今'}</small><h2>{userName} · 全部提交</h2><p>按日分组列出区间内的全部提交；点击上方逐日柱子可定位并高亮当天</p></div>
      <div className="topbar-actions"><button className="btn-ghost" onClick={() => setTrendOpen(true)}>30 / 180 天曲线</button><button className="btn-ghost" onClick={onClose}>关闭</button></div>
    </div>
    {loading && <div className="loading-block">读取提交记录…</div>}
    {error && <div className="warning"><AlertTriangle size={16} />{error}</div>}
    {!loading && !records.length && !error && <div className="empty">该区间内没有提交记录。</div>}
    {!!records.length && <>
      <div className="user-sub-toolbar"><span>{records.length.toLocaleString()} 条提交 · {days.length} 个活跃日</span><span>点击柱子定位当天</span></div>
      <div className="user-sub-chart" role="group" aria-label="逐日提交柱状图">
        {chartDays.map(([day, list], idx) => {
          const showLabel = idx === 0 || idx === chartDays.length - 1 || idx % labelEvery === 0 || activeDay === day;
          const showCount = chartDays.length <= 18 || activeDay === day;
          return (
            <button key={day} type="button" className={`user-sub-bar${activeDay === day ? ' active' : ''}`} title={`${day} ${wd(day)} · ${list.length} 条`} onClick={() => setActiveDay(day)}>
              {showCount && <b>{list.length}</b>}
              <i style={{ height: `${Math.max(8, (list.length / peak) * 78)}%` }} />
              {showLabel && <span>{day.slice(5)}</span>}
            </button>
          );
        })}
      </div>
      <div className="user-sub-days">
        {days.map(([day, list]) => (
          <div className={`user-sub-day${activeDay === day ? ' active' : ''}`} key={day} ref={(node) => { dayRefs.current[day] = node; }}>
            <div className="user-sub-day-head"><strong>{day} {wd(day)}</strong><span>{list.length} 条</span></div>
            {list.map((row) => (
              <div className="user-sub-row" key={`${row.platform}-${row.submission_id}`}>
                <span className="oj-badge" style={{ borderColor: PLATFORM_META[row.platform].accent, color: PLATFORM_META[row.platform].accent }}>{PLATFORM_META[row.platform].short}</span>
                <a href={row.problem_url || undefined} target={row.problem_url ? '_blank' : undefined} rel="noreferrer">{row.problem_id || row.problem_name}</a>
                <span className="user-sub-name" title={row.problem_name}>{row.problem_name}</span>
                <small>{stamp(row.epoch_second)}</small>
                <small>{row.language || '—'}</small>
                <small>{row.difficulty || ''}</small>
              </div>
            ))}
          </div>
        ))}
      </div>
    </>}
    {trendOpen && <TrendModal userId={userId} userName={userName} initialMode="both" onClose={() => setTrendOpen(false)} />}
  </section>;
}


function AdminRequired() {
  return <section className="panel admin-required">
    <ShieldCheck size={30} />
    <h2>该功能区仅对管理员开放</h2>
    <p>导出、数据源与账号绑定需要登录管理员账号后使用。「关于」页面无需登录即可查看。</p>
    <a className="primary" href="#/admin"><ShieldCheck size={15} />前往管理后台登录</a>
  </section>;
}

function MonitorPage() {
  return <>
    <header className="topbar"><div><small>QUEUE MONITOR</small><h1>监控队列</h1><p>实时查看各平台同步队列与全部出站请求日志，每 2 秒自动刷新。</p></div></header>
    <MonitorBoard />
  </>;
}

function syncStatusLabel(status?: string) {
  return ({ idle:'未同步', syncing:'同步中', ok:'成功', error:'失败', auth_required:'需要重新登录' } as Record<string,string>)[status || 'idle'] || status || '未同步';
}

// ---------------------------------------------------------------- 只读账号页

function SettingsPage({ statuses, notify }: { statuses: SyncStatus[]; notify: (msg: string) => void }) {
  const copyJson = async () => {
    const payload: Array<{ platform: Platform; account: string }> = [];
    for (const s of statuses) if (s.account) payload.push({ platform: s.platform, account: s.account });
    try { await navigator.clipboard.writeText(JSON.stringify(payload, null, 2)); notify('已复制当前用户绑定的账号 JSON。'); }
    catch (e) { notify(`复制失败：${errText(e)}`); }
  };
  return <>
    <header className="topbar"><div><small>ACCOUNTS · READ ONLY</small><h1>账号绑定</h1><p>各用户的平台绑定由管理员在后台统一配置，这里仅展示当前用户的绑定情况。</p></div>
      <div className="topbar-actions">
        <button className="btn-ghost" onClick={copyJson}><ClipboardCopy size={15} />复制 JSON</button>
        <a className="btn-ghost" href="#/admin"><ShieldCheck size={15} />管理后台</a>
      </div>
    </header>
    <section className="panel account-panel">
      {PLATFORM_ORDER.map((p) => {
        const s = statuses.find((x) => x.platform === p);
        return <div className="account-row readonly" key={p}>
          <div className="account-name"><span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} /><div><strong>{PLATFORM_META[p].name}</strong><small>{s?.account ? `已绑定 · ${s.account}` : '未绑定'}</small></div></div>
          <div className={`source-state ${s?.status || 'idle'}`}><div><strong>最近同步 · {syncStatusLabel(s?.status)}</strong><small>{s?.message || '尚未同步'} · 上次成功 {formatDateTime(s?.last_success || null)}</small></div></div>
          <span />
        </div>;
      })}
    </section>
  </>;
}

// ---------------------------------------------------------------- 数据源页

function DataPage({ statuses, syncing, onSync, onSyncAll, onReload, notify }: { statuses: SyncStatus[]; syncing: string | null; onSync: (p: Platform, full?: boolean) => void; onSyncAll: () => void; onReload: () => Promise<void>; notify: (s: string) => void }) {
  return <>
    <header className="topbar"><div><small>DATA SOURCES</small><h1>同步与本地数据</h1><p>缓存数据与本次同步结果彼此独立；单站失败不会删除旧数据。清空数据与账号绑定请前往管理后台。</p></div>
      <div className="topbar-actions">
        <a className="btn-ghost" href="#/admin"><ShieldCheck size={15} />管理后台</a>
        <button className="primary" onClick={() => { onSyncAll(); }} disabled={!!syncing}><RefreshCw size={16} className={syncing ? 'spin' : ''} />同步全部</button>
      </div>
    </header>
    <section className="panel source-list">
      {PLATFORM_ORDER.map((p) => {
        const s = statuses.find((x) => x.platform === p);
        const okState = s?.status === 'ok';
        return <article key={p}>
          <div className="source-id"><span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} /><div><strong>{PLATFORM_META[p].name}</strong><small>{s?.account || '未绑定账号'} · 本地缓存 {s?.cached_records||0} 条</small></div></div>
          <div className={`source-state ${s?.status || 'idle'}`}>{okState ? <Check size={15} /> : s?.status === 'error' || s?.status === 'auth_required' ? <AlertTriangle size={15} /> : null}<div><strong>最近同步 · {syncStatusLabel(s?.status)}</strong><small>{s?.message || '尚未同步'} · 上次成功 {formatDateTime(s?.last_success || null)}</small></div></div>
          <div className="source-actions">
            <button onClick={() => onSync(p)} disabled={!!syncing}><RefreshCw size={14} />增量</button>
            <button onClick={() => onSync(p, true)} disabled={!!syncing}>重建</button>
            <button onClick={async () => { notify('已重新读取'); await onReload(); }}>刷新</button>
          </div>
        </article>;
      })}
    </section>
  </>;
}

// ---------------------------------------------------------------- 导出页

function ExportPage({ accountMap, metric, userId, userName }: { accountMap: Record<string, string>; metric: Metric; userId: string; userName: string }) {
  const [until,setUntil]=useState(true);
  const [start,setStart]=useState(`${currentYear()}-01-01`);
  const [end,setEnd]=useState(today());
  const [scope, setScope] = useState<'all' | Platform>('all');
  const [format, setFormat] = useState<'png' | 'svg'>('png');
  const [busy, setBusy] = useState(false);
  const [csvMsg, setCsvMsg] = useState('');
  const [csvUserScope, setCsvUserScope] = useState<'current' | 'all'>('current');
  const [csvTimeScope, setCsvTimeScope] = useState<'all' | 'custom'>('all');

  const run = async () => {
    setBusy(true);
    try {
      const r = until ? scopeRange('until', currentYear(), '', '') : { start, end };
      const snap = await api.snapshot(userId, scope === 'all' ? null : scope, r.start, r.end, metric);
      await exportHeatmap(
        `OJ Insight · ${scope === 'all' ? '所有 OJ' : PLATFORM_META[scope].name}${userName ? ` · ${userName}` : ''} · ${r.start} — ${r.end}`,
        snap.daily, Number(r.start.slice(0, 4)), Number(r.end.slice(0, 4)), format, r.start, r.end,
      );
    } catch (e) { setCsvMsg(`导出失败：${errText(e)}`); }
    finally { setBusy(false); }
  };

  const runCsv = async () => {
    setBusy(true); setCsvMsg('');
    try {
      const rows = await api.records(csvUserScope === 'all' ? null : userId,
        csvTimeScope === 'custom' ? (start || null) : null,
        csvTimeScope === 'custom' ? (end || null) : null);
      rows.sort((a, b) => a.epoch_second - b.epoch_second);
      await exportSubmissionsCsv(rows, `OJ-Insight-records-${csvUserScope === 'all' ? 'all-users' : (userId || 'user')}.csv`);
      setCsvMsg(`已导出 ${rows.length} 条记录（按时间升序${csvTimeScope==='custom'?'，已按日期过滤':''}）。`);
    } catch (e) { setCsvMsg(`导出失败：${errText(e)}`); }
    finally { setBusy(false); }
  };

  return <>
    <header className="topbar"><div><small>EXPORT STUDIO</small><h1>导出中心</h1><p>自定义任意时间段导出活动图与做题记录 CSV。</p></div></header>
    <div className="export-layout">
      <section className="panel export-form">
        <label>时间范围<div className="segmented"><button className={!until?'active':''} onClick={()=>setUntil(false)}>自定义区间</button><button className={until?'active':''} onClick={()=>setUntil(true)}>至今（最近一年）</button></div></label>
        {!until&&<label>起止日期<div className="range-row"><input type="date" value={start} onChange={(e)=>setStart(e.target.value)} /><span>—</span><input type="date" value={end} onChange={(e)=>setEnd(e.target.value)} /></div></label>}
        <label>平台<Select value={scope} onValueChange={(value) => setScope(value as 'all' | Platform)} options={[{ value: 'all', label: '所有 OJ 合并' }, ...PLATFORM_ORDER.map((p) => ({ value: p, label: PLATFORM_META[p].name, disabled: !accountMap[p] }))]} /></label>
        <label>格式<div className="segmented"><button className={format === 'png' ? 'active' : ''} onClick={() => setFormat('png')}>PNG</button><button className={format === 'svg' ? 'active' : ''} onClick={() => setFormat('svg')}>SVG</button></div></label>
        <button className="primary export-btn" onClick={run} disabled={busy || (!until && start > end)}><Download size={16} />{busy ? '生成中…' : '导出活动图'}</button>
      </section>
      <section className="panel export-preview">
        <div className="mock-export"><div><strong>OJ Insight · 活动图</strong><small>{until?'至今（最近一年）':`${start} — ${end}`}</small></div>
          <div className="mock-grid">{Array.from({ length: 160 }).map((_, i) => <i key={i} className={`level-${(i * 17 + i * i) % 5}`} />)}</div>
          <span>{scope === 'all' ? '所有 OJ' : PLATFORM_META[scope].name}{userName ? ` · ${userName}` : ''}</span></div>
      </section>
    </div>
    <section className="panel csv-panel">
      <div className="panel-head"><div><small>SUBMISSION RECORDS</small><h2>做题记录 CSV</h2><p>按时间顺序导出 AC 提交为 CSV 表格；支持筛选任意时间段和用户范围。</p></div></div>
      <div className="csv-filter">
        <label>用户范围<Select value={csvUserScope} onValueChange={(value) => setCsvUserScope(value as 'current' | 'all')} options={[{ value: 'current', label: '当前用户' + (userName ? '（' + userName + '）' : '') }, { value: 'all', label: '全部用户' }]} /></label>
        <label>时间范围<div className="segmented"><button className={csvTimeScope==='all'?'active':''} onClick={()=>setCsvTimeScope('all')}>全部时间</button><button className={csvTimeScope==='custom'?'active':''} onClick={()=>setCsvTimeScope('custom')}>自定义区间</button></div></label>
        {csvTimeScope==='custom'&&<label className="csv-dates"><span>起止</span><div className="range-row"><input type="date" value={start} onChange={(e)=>setStart(e.target.value)} /><span>—</span><input type="date" value={end} onChange={(e)=>setEnd(e.target.value)} /></div></label>}
      </div>
      <div className="csv-actions">
        <button className="primary" onClick={runCsv} disabled={busy || !userId}><FileSpreadsheet size={16} />导出 CSV</button>
        {csvMsg && <span className="csv-msg">{csvMsg}</span>}
      </div>
    </section>
  </>;
}

function AboutPage(){
  const[update,setUpdate]=useState<Awaited<ReturnType<typeof api.checkForUpdates>>|null>(null);const[checking,setChecking]=useState(false);const[error,setError]=useState('');
  const check=async()=>{setChecking(true);setError('');try{setUpdate(await api.checkForUpdates());}catch(e){setError(errText(e));}finally{setChecking(false);}};
  return <><header className="topbar"><div><small>ABOUT</small><h1>关于 OJ Insight</h1><p>统一整理与呈现多个 Online Judge 的训练数据。</p></div></header>
  <section className="panel about-card"><div className="about-mark" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <span key={i} />)}</div><h2>OJ Insight Manager</h2><p>版本 0.2.0 · 多用户群组管理版（基于 Whalica/OJ_Insight v0.2.0 二次开发）</p>{update?<div className={update.updateAvailable?'update-state available':'update-state'}><strong>{update.updateAvailable?`发现新版本 · v${update.latestVersion}`:'当前已是最新版本'}</strong>{update.updateAvailable&&<button onClick={()=>api.openExternal(update.releaseUrl)}>查看发布页 <ExternalLink size={14}/></button>}</div>:<button className="primary" onClick={check} disabled={checking}><RefreshCw size={15} className={checking?'spin':''}/>{checking?'正在检查…':'检查更新'}</button>}{error&&<div className="warning"><AlertTriangle size={15}/>{error}</div>}
  <div className="about-repos">
    <button className="about-repo" onClick={()=>api.openExternal('https://github.com/sam5440/OJ_Insight_Manager')}>
      <span className="repo-tag current">当前运行版本 · 本项目</span>
      <strong><Github size={15}/>OJ Insight Manager</strong>
      <code>github.com/sam5440/OJ_Insight_Manager</code>
      <small>多用户群组管理版：Web 服务端 + 浏览器访问，支持多个用户、分组管理与自动同步调度。</small>
    </button>
    <button className="about-repo" onClick={()=>api.openExternal('https://github.com/Whalica/OJ_Insight')}>
      <span className="repo-tag upstream">上游原版 · 单用户版</span>
      <strong><Github size={15}/>OJ Insight（原项目）</strong>
      <code>github.com/Whalica/OJ_Insight</code>
      <small>单用户桌面版：Tauri 桌面应用，数据存本地 SQLite，面向单人本地使用。</small>
    </button>
  </div>
  <div className="about-diff">
    <h3>单用户版 与 多用户群组管理版的区别</h3>
    <table>
      <thead><tr><th></th><th>单用户版<br/><small>Whalica/OJ_Insight（原版）</small></th><th>多用户群组管理版<br/><small>sam5440/OJ_Insight_Manager（本项目）</small></th></tr></thead>
      <tbody>
        <tr><td>使用对象</td><td>单人本地使用，无账号体系</td><td>多人共用一个部署：管理员 + 任意数量的成员用户，可按分组管理</td></tr>
        <tr><td>运行形态</td><td>Tauri v2 桌面应用，安装后离线运行</td><td>Node ≥22 内置 http 后端（零 npm 依赖），部署一次即可通过浏览器访问</td></tr>
        <tr><td>数据查看范围</td><td>仅本机录入的一个人数据</td><td>侧栏切换查看任意成员；「全站汇总」横向对比所有用户</td></tr>
        <tr><td>平台账号配置</td><td>本人在设置里自行绑定 Cookie</td><td>由管理员在管理后台为每个用户统一配置各平台的账号凭据</td></tr>
        <tr><td>自动同步</td><td>手动点击同步</td><td>内置调度器定时自动同步全部用户（槽位错开、共享限流防封禁）</td></tr>
        <tr><td>数据存储</td><td>本地 SQLite 数据库文件</td><td>服务端单文件 JSON（server/data-root/），便于集中备份与迁移</td></tr>
      </tbody>
    </table>
  </div>
  <div className="about-links"><button onClick={()=>api.openExternal('https://github.com/sam5440/OJ_Insight_Manager/issues/new')}><AlertTriangle size={16}/>报告问题<ExternalLink size={13}/></button><a className="btn-ghost" href="#/admin" style={{justifyContent:'center'}}><ShieldCheck size={16}/>管理后台</a></div><small>多用户数据目录：server/data-root/</small></section></>;
}
