import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { BarChart3, Check, Layers3, LineChart as LineChartIcon, RefreshCw, Rows3 } from 'lucide-react';
import { api } from '../lib/api';
import { today } from '../lib/date';
import { PLATFORM_META, PLATFORM_ORDER, ratingTone } from '../lib/platforms';
import { errText } from '../lib/errors';
import { SERIES_PALETTE } from '../lib/theme';
import type { ComparePlatformSlice, DifficultyBucket, GroupInfo, Platform, PlatformCompareData, PlatformCompareUser, UserLite } from '../types';
import { Select } from './ui/select';

/** 对比维度：AC 口径 3 种 + 提交总数 + 活动量 + 活跃天 + 平均难度 */
type CompareMetric = 'first_ac' | 'unique_ac' | 'accepted_submissions' | 'submission_total' | 'activity' | 'active_days' | 'avg_difficulty';
type CompareChart = 'grouped' | 'merged' | 'line';

const METRIC_OPTIONS: Array<{ value: CompareMetric; label: string; unit: string }> = [
  { value: 'first_ac', label: '全期去重 AC', unit: '题' },
  { value: 'unique_ac', label: '区间去重 AC', unit: '题' },
  { value: 'accepted_submissions', label: 'AC 提交', unit: '次' },
  { value: 'submission_total', label: '提交总数', unit: '次' },
  { value: 'activity', label: '平台活动', unit: '' },
  { value: 'active_days', label: '活跃天数', unit: '天' },
  { value: 'avg_difficulty', label: '平均难度', unit: '' },
];

const CHART_OPTIONS: Array<{ value: CompareChart; label: string; icon: typeof BarChart3 }> = [
  { value: 'grouped', label: '分组柱状', icon: Rows3 },
  { value: 'merged', label: '合并堆叠', icon: Layers3 },
  { value: 'line', label: '折线', icon: LineChartIcon },
];

const seriesColor = (index: number) => SERIES_PALETTE[index % SERIES_PALETTE.length];

/** 取某用户某平台在某维度上的数值；无该平台数据时回落到 0 */
function metricValue(user: PlatformCompareUser, platform: Platform, metric: CompareMetric): number {
  const slice: ComparePlatformSlice | undefined = user.by_platform?.[platform];
  if (slice) return Number((slice as unknown as Record<string, unknown>)[metric]) || 0;
  return Number((user as unknown as Record<string, unknown>)[metric]) || 0;
}

const shortName = (name: string) => (name.length > 7 ? name.slice(0, 6) + '…' : name);

interface HoverTip { xPct: number; label: string; value: string; color: string }

/** 用户 × 平台 的指标图：分组柱状 / 合并堆叠 / 折线三种形态共用一份刻度 */
function MetricChart({ users, platforms, metric, chartType }: {
  users: PlatformCompareUser[]; platforms: Platform[]; metric: CompareMetric; chartType: CompareChart;
}) {
  const [tip, setTip] = useState<HoverTip | null>(null);
  const W = 860; const H = 300;
  const pad = { l: 48, r: 16, t: 18, b: 56 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const valueOf = (u: PlatformCompareUser, p: Platform) => metricValue(u, p, metric);
  const totals = users.map((u) => platforms.reduce((sum, p) => sum + valueOf(u, p), 0));
  const max = Math.max(1, ...users.flatMap((u) => platforms.map((p) => valueOf(u, p))), ...totals);
  const slot = iw / Math.max(1, users.length);
  const y = (v: number) => pad.t + (1 - v / max) * ih;
  const unit = METRIC_OPTIONS.find((m) => m.value === metric)?.unit ?? '';
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const barW = chartType === 'merged' ? Math.min(46, slot * 0.5) : Math.min(26, (slot * 0.74) / Math.max(1, platforms.length));
  const showTip = (cxSvg: number, label: string, v: number, color: string) => {
    setTip({ xPct: Math.min(84, Math.max(16, (cxSvg / W) * 100)), label, value: `${v.toLocaleString()}${unit}`, color });
  };
  return <div className="cmp-chart-wrap" onMouseLeave={() => setTip(null)}>
    {tip && (
      <div className="cmp-tip" style={{ left: `${tip.xPct}%` }}>
        <i style={{ background: tip.color }} />
        <span>{tip.label}</span>
        <b>{tip.value}</b>
      </div>
    )}
    <svg viewBox={`0 0 ${W} ${H}`} className="cmp-chart">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} y1={pad.t + t * ih} x2={W - pad.r} y2={pad.t + t * ih} className="cmp-grid" />
          <text x={pad.l - 8} y={pad.t + t * ih + 4} textAnchor="end" className="rating-tick">{Math.round(max * (1 - t)).toLocaleString()}</text>
        </g>
      ))}
      {users.map((user, ui) => {
        const cx = pad.l + slot * ui + slot / 2;
        const values = platforms.map((p) => valueOf(user, p));
        return <g key={user.user_id}>
          {chartType === 'grouped' && values.map((v, pi) => {
            const x = cx - (platforms.length * barW) / 2 + pi * barW;
            const bw = Math.max(1, barW - 2);
            return <rect key={platforms[pi]} x={x} y={y(v)} width={bw} height={Math.max(0, pad.t + ih - y(v))}
              fill={PLATFORM_META[platforms[pi]].accent} rx="2" style={{ cursor: 'pointer' }}
              onMouseEnter={() => showTip(x + bw / 2, `${user.user_name} · ${PLATFORM_META[platforms[pi]].name}`, v, PLATFORM_META[platforms[pi]].accent)}
            />;
          })}
          {chartType === 'merged' && (() => {
            let base = 0;
            return values.map((v, pi) => {
              const y0 = y(base + v);
              const height = Math.max(0, y(base) - y0);
              base += v;
              return <rect key={platforms[pi]} x={cx - barW / 2} y={y0} width={barW} height={height}
                fill={PLATFORM_META[platforms[pi]].accent} rx="1.5" style={{ cursor: 'pointer' }}
                onMouseEnter={() => showTip(cx, `${user.user_name} · ${PLATFORM_META[platforms[pi]].name}`, v, PLATFORM_META[platforms[pi]].accent)}
              />;
            });
          })()}
          <text x={cx} y={H - pad.b + 18} textAnchor="middle" className="cmp-axis-label">{shortName(user.user_name)}</text>
          {chartType === 'merged' && <text x={cx} y={y(totals[ui]) - 5} textAnchor="middle" className="cmp-bar-total">{totals[ui].toLocaleString()}</text>}
        </g>;
      })}
      {chartType === 'line' && platforms.map((p) => {
        const points = users.map((user, ui) => `${(pad.l + slot * ui + slot / 2).toFixed(1)},${y(valueOf(user, p)).toFixed(1)}`).join(' ');
        return <g key={p}>
          <polyline points={points} fill="none" stroke={PLATFORM_META[p].accent} strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" />
          {users.map((user, ui) => {
            const cx = pad.l + slot * ui + slot / 2;
            const v = valueOf(user, p);
            return <circle key={user.user_id} cx={cx} cy={y(v)} r="4" fill={PLATFORM_META[p].accent} style={{ cursor: 'pointer' }}
              onMouseEnter={() => showTip(cx, `${user.user_name} · ${PLATFORM_META[p].name}`, v, PLATFORM_META[p].accent)}
            />;
          })}
        </g>;
      })}
    </svg>
    <div className="cmp-legend">
      {platforms.map((p) => <span key={p}><i style={{ background: PLATFORM_META[p].accent }} />{PLATFORM_META[p].name}</span>)}
    </div>
  </div>;
}

/** 难度分档图：单平台时按用户分列（复用全局 SERIES_PALETTE 与成员卡片、逐日趋势同色），多平台时按平台分列 */
function DifficultyChart({ matrix, platforms, users, chartType }: {
  matrix: Record<string, Array<{ order: number; label: string; byUser: Record<string, number>; total: number }>>;
  platforms: Platform[]; users: PlatformCompareUser[]; chartType: CompareChart;
}) {
  const [tip, setTip] = useState<HoverTip | null>(null);
  const buckets = useMemo(() => {
    const map = new Map<string, { order: number; label: string }>();
    for (const p of platforms) for (const b of (matrix[p] || [])) map.set(`${b.order}\u0000${b.label}`, { order: b.order, label: b.label });
    return [...map.values()].sort((a, b) => a.order - b.order);
  }, [matrix, platforms]);
  const bucketKey = (b: { order: number; label: string }) => `${b.order}\u0000${b.label}`;
  const keyOf = chartType === 'grouped' ? 'grouped' : 'merged';
  const series = platforms.length > 1
    ? platforms.map((p) => ({ key: p as string, label: PLATFORM_META[p].name, color: PLATFORM_META[p].accent }))
    : users.map((u, idx) => ({ key: u.user_id, label: u.user_name, color: seriesColor(idx) }));
  const value = (bucket: { order: number; label: string }, sKey: string) => {
    let sum = 0;
    for (const p of platforms) {
      const row = (matrix[p] || []).find((b) => bucketKey(b) === bucketKey(bucket));
      if (!row) continue;
      sum += platforms.length > 1 ? (row.total || 0) : (row.byUser[sKey] || 0);
    }
    return sum;
  };
  const W = 860; const H = 300;
  const pad = { l: 44, r: 16, t: 18, b: 60 };
  const iw = W - pad.l - pad.r; const ih = H - pad.t - pad.b;
  const totals = buckets.map((b) => series.reduce((sum, s) => sum + value(b, s.key), 0));
  const max = Math.max(1, ...buckets.flatMap((b) => series.map((s) => value(b, s.key))), ...totals);
  const y = (v: number) => pad.t + (1 - v / max) * ih;
  const slot = iw / Math.max(1, buckets.length);
  const barW = keyOf === 'merged' ? Math.min(46, slot * 0.45) : Math.min(24, (slot * 0.7) / Math.max(1, series.length));
  const showTip = (cxSvg: number, label: string, v: number, color: string) => {
    setTip({ xPct: Math.min(84, Math.max(16, (cxSvg / W) * 100)), label, value: `${v} 题`, color });
  };
  if (!buckets.length) return <div className="empty">当前区间没有可用的难度分档数据。</div>;
  return <div className="cmp-chart-wrap" onMouseLeave={() => setTip(null)}>
    {tip && (
      <div className="cmp-tip" style={{ left: `${tip.xPct}%` }}>
        <i style={{ background: tip.color }} />
        <span>{tip.label}</span>
        <b>{tip.value}</b>
      </div>
    )}
    <svg viewBox={`0 0 ${W} ${H}`} className="cmp-chart">
      {[0, 0.25, 0.5, 0.75, 1].map((t) => (
        <g key={t}>
          <line x1={pad.l} y1={pad.t + t * ih} x2={W - pad.r} y2={pad.t + t * ih} className="cmp-grid" />
          <text x={pad.l - 8} y={pad.t + t * ih + 4} textAnchor="end" className="rating-tick">{Math.round(max * (1 - t)).toLocaleString()}</text>
        </g>
      ))}
      {buckets.map((bucket, bi) => {
        const cx = pad.l + slot * bi + slot / 2;
        const values = series.map((s) => value(bucket, s.key));
        return <g key={bucketKey(bucket)}>
          {keyOf === 'grouped' && values.map((v, si) => {
            const x = cx - (series.length * barW) / 2 + si * barW;
            const bw = Math.max(1, barW - 2);
            return <rect key={series[si].key} x={x} y={y(v)} width={bw} height={Math.max(0, pad.t + ih - y(v))} fill={series[si].color} rx="2" style={{ cursor: 'pointer' }}
              onMouseEnter={() => showTip(x + bw / 2, `${bucket.label} · ${series[si].label}`, v, series[si].color)}
            />;
          })}
          {keyOf === 'merged' && (() => {
            let base = 0;
            return values.map((v, si) => {
              const y0 = y(base + v);
              const height = Math.max(0, y(base) - y0);
              base += v;
              return <rect key={series[si].key} x={cx - barW / 2} y={y0} width={barW} height={height} fill={series[si].color} rx="1.5" style={{ cursor: 'pointer' }}
                onMouseEnter={() => showTip(cx, `${bucket.label} · ${series[si].label}`, v, series[si].color)}
              />;
            });
          })()}
          <text x={cx} y={H - pad.b + 18} textAnchor="middle" className="cmp-axis-label">{bucket.label}</text>
        </g>;
      })}
    </svg>
    <div className="cmp-legend">
      {series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}
    </div>
  </div>;
}

export default function PlatformCompare({ users, groups }: { users: UserLite[]; groups: GroupInfo[] }) {
  const [platforms, setPlatforms] = useState<Platform[]>(['codeforces']);
  const [group, setGroup] = useState('');
  const [selected, setSelected] = useState<string[]>(users.slice(0, Math.min(4, users.length)).map((user) => user.id));
  const [start, setStart] = useState(() => new Date(Date.now() + 8 * 3600e3 - 29 * 86400000).toISOString().slice(0, 10));
  const [end, setEnd] = useState(() => today());
  const [metric, setMetric] = useState<CompareMetric>('unique_ac');
  const [chartType, setChartType] = useState<CompareChart>('grouped');
  const [data, setData] = useState<PlatformCompareData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => setSelected((prev) => {
    const kept = prev.filter((id) => users.some((user) => user.id === id));
    return kept.length ? kept : users.slice(0, Math.min(4, users.length)).map((user) => user.id);
  }), [users]);

  useEffect(() => {
    if (!selected.length) { setData(null); return; }
    let alive = true;
    setLoading(true);
    api.platformCompare(platforms, selected, start || null, end || null)
      .then((value) => { if (alive) { setData(value); setError(''); } })
      .catch((reason) => { if (alive) setError(errText(reason)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [platforms, selected, start, end, refreshKey]);

  const visibleUsers = users.filter((user) => !group || user.groupId === group);
  const rows = data?.users || [];
  const activePlatforms = data?.platforms?.length ? data.platforms : platforms;
  const toggleUser = (id: string) => setSelected((prev) => prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]);
  const togglePlatform = (p: Platform) => setPlatforms((prev) => {
    const next = prev.includes(p) ? prev.filter((value) => value !== p) : [...prev, p];
    return next.length ? next : prev;
  });
  const metricInfo = METRIC_OPTIONS.find((item) => item.value === metric);
  const difficultyChartType: CompareChart = chartType === 'line' ? 'grouped' : chartType;
  const dailyKey: 'first_ac' | 'unique_ac' | 'accepted_submissions' | 'activity' | 'active_days' =
    metric === 'first_ac' || metric === 'unique_ac' || metric === 'accepted_submissions' || metric === 'activity' || metric === 'active_days' ? metric : 'unique_ac';
  const dailyPoints = data?.daily_points || [];
  const dailyPeak = useMemo(() => Math.max(1, ...dailyPoints.flatMap((item) => Object.values(item.users || {}).map((value) => Number(value[dailyKey] || 0)))), [dailyPoints, dailyKey]);
  const rowColorMap = useMemo(() => {
    const map = new Map<string, string>();
    rows.forEach((r, idx) => map.set(r.user_id, seriesColor(idx)));
    return map;
  }, [rows]);

  return <>
    <header className="topbar">
      <div><small>PLATFORM COMPARISON · UTC+8</small><h1>跨用户比较</h1><p>可同时选定多个平台，在同一时间范围内比较成员训练量、提交量与做题难度分布。</p></div>
      <div className="topbar-actions">
        <button className="primary" onClick={() => setRefreshKey((value) => value + 1)} disabled={loading}><RefreshCw size={15} className={loading ? 'spin' : ''} />刷新</button>
      </div>
    </header>
    <section className="panel compare-controls">
      <div className="compare-filter-row">
        <label>分组<Select ariaLabel="按分组筛选成员" value={group} onValueChange={(value) => { setGroup(value); setSelected(users.filter((user) => !value || user.groupId === value).slice(0, 4).map((user) => user.id)); }} options={[{ value: '', label: '全部分组' }, ...groups.map((item) => ({ value: item.id, label: item.name }))]} /></label>
        <label>开始日期<input type="date" value={start} max={end || undefined} onChange={(event) => setStart(event.target.value)} /></label>
        <label>结束日期<input type="date" value={end} min={start || undefined} onChange={(event) => setEnd(event.target.value)} /></label>
      </div>
      <div className="compare-platform-row">
        <strong>比较平台</strong>
        <div>{PLATFORM_ORDER.map((p) => (
          <button key={p} type="button" className={`compare-platform-chip${platforms.includes(p) ? ' active' : ''}`}
            style={platforms.includes(p) ? { borderColor: PLATFORM_META[p].accent, color: PLATFORM_META[p].accent } : undefined}
            aria-pressed={platforms.includes(p)}
            onClick={() => togglePlatform(p)}>
            <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />{PLATFORM_META[p].name}
          </button>
        ))}</div>
        <small>已选 {platforms.length} 个平台 · 单平台看成员差距，多平台看平台难度差异</small>
      </div>
      <div className="compare-members">
        <div className="compare-members-head">
          <strong>比较成员（已选 {selected.length} 位）</strong>
          <div className="compare-quick-actions">
            <button type="button" onClick={() => setSelected(visibleUsers.map((u) => u.id))}>全选</button>
            <button type="button" onClick={() => setSelected(visibleUsers.slice(0, 4).map((u) => u.id))}>前 4 位</button>
            <button type="button" onClick={() => setSelected([])}>清空</button>
          </div>
        </div>
        <div className="compare-member-list">
          {visibleUsers.map((user) => {
            const active = selected.includes(user.id);
            const mc = rowColorMap.get(user.id) || 'var(--ok)';
            return (
              <button
                key={user.id}
                type="button"
                className={`compare-member${active ? ' active' : ''}`}
                style={{ '--member-color': mc } as CSSProperties}
                aria-pressed={active}
                onClick={() => toggleUser(user.id)}
              >
                <span className="compare-check" aria-hidden="true">{active && <Check size={10} strokeWidth={3} />}</span>
                <span>{user.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
    {error && <div className="warning">{error}</div>}
    <section className="panel compare-chart-panel">
      <div className="panel-head">
        <div><small>{activePlatforms.map((p) => PLATFORM_META[p].short).join(' / ')} · {start || '全部'} — {end || '至今'}</small><h2>成员指标比较 · {metricInfo?.label}</h2></div>
        <div className="compare-metric-tabs">{METRIC_OPTIONS.map((item) => <button key={item.value} className={metric === item.value ? 'active' : ''} onClick={() => setMetric(item.value)}>{item.label}</button>)}</div>
      </div>
      <div className="compare-chart-tabs">{CHART_OPTIONS.map((item) => { const Icon = item.icon; return <button key={item.value} className={chartType === item.value ? 'active' : ''} onClick={() => setChartType(item.value)}><Icon size={13} />{item.label}</button>; })}</div>
      {loading && <div className="loading-block">读取平台数据…</div>}
      {!loading && rows.length === 0 && <div className="empty">选择至少一位成员后查看比较结果。</div>}
      {!loading && rows.length > 0 && <MetricChart users={rows} platforms={activePlatforms} metric={metric} chartType={chartType} />}
      {!!rows.length && <div className="compare-summary-grid">{rows.map((user, index) => {
        const isSingleAtCoder = activePlatforms.length === 1 && activePlatforms[0] === 'atcoder';
        const tone = isSingleAtCoder ? (user.rating?.tone ?? ratingTone('atcoder', user.rating?.rating)) : null;
        const uc = seriesColor(index);
        return <article key={user.user_id}>
          <div className="compare-summary-head">
            <strong><span className="oj-dot" style={{ background: uc }} />{user.user_name}</strong>
            <span style={tone ? { color: tone.color, borderColor: tone.color } : undefined}>
              {user.rating?.rating == null || user.rating.rating <= 0 ? (isSingleAtCoder ? 'Rating 未定级' : 'Rating —') : 'Rating ' + user.rating.rating.toLocaleString()}{tone ? ` · ${tone.label}` : ''}
            </span>
          </div>
          <div className="compare-stats">
            <span>全期去重 AC <b>{user.first_ac ?? '—'}</b></span>
            <span>区间去重 <b>{user.unique_ac ?? '—'}</b></span>
            <span>AC 提交 <b>{user.accepted_submissions ?? '—'}</b></span>
            <span>提交总数 <b>{user.submission_total ?? '—'}</b></span>
            <span>活跃天 <b>{user.active_days}</b></span>
            <span>平台活动 <b>{user.activity}</b></span>
            <span>平均难度 <b>{user.avg_difficulty ?? '—'}</b></span>
            <span>最难题 <b>{user.max_difficulty ?? '—'}</b></span>
          </div>
          <div className="compare-difficulty">{user.difficulty.length ? user.difficulty.map((item: DifficultyBucket) => <span key={item.label}>{item.label}<b>{item.count}</b></span>) : <small>暂无难度分布</small>}</div>
        </article>;
      })}</div>}
      {!!rows.length && data?.difficulty_matrix && <div className="compare-daily">
        <div className="panel-head"><div><small>DIFFICULTY PROFILE</small><h2>做题难度对比</h2><p>{activePlatforms.length > 1 ? '按平台分列：同一条柱子对比不同平台的难度分布' : '按成员分列：同一条柱子对比成员的难度分布'} · 分档依据各平台官方难度</p></div></div>
        <DifficultyChart matrix={data.difficulty_matrix} platforms={activePlatforms} users={rows} chartType={difficultyChartType} />
      </div>}
      {!!rows.length && dailyPoints.length ? <div className="compare-daily">
        <div className="panel-head"><div><small>DAILY TREND</small><h2>逐日趋势</h2></div></div>
        <div className="daily-bars">
          {rows.map((user, index) => (
            <div className="daily-user" key={user.user_id}>
              <strong title={user.user_name}><span className="oj-dot" style={{ background: seriesColor(index) }} />{user.user_name}</strong>
              <div>
                {dailyPoints.map((point) => {
                  const count = point.users?.[user.user_id]?.[dailyKey] || 0;
                  return <i key={point.day} title={`${point.day} · ${count}`} style={{ height: `${Math.max(count ? 4 : 1, (Number(count) / dailyPeak) * 100)}%`, background: seriesColor(index) }} />;
                })}
              </div>
            </div>
          ))}
          <div className="daily-axis">
            <span />
            <div>
              <span>{dailyPoints[0]?.day.slice(5)}</span>
              {dailyPoints.length > 2 && <span>{dailyPoints[Math.floor(dailyPoints.length / 2)]?.day.slice(5)}</span>}
              <span>{dailyPoints[dailyPoints.length - 1]?.day.slice(5)}</span>
            </div>
          </div>
        </div>
      </div> : null}
    </section>
  </>;
}
