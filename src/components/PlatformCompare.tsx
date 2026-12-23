import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  BarChart3, Check, ChevronLeft, ChevronRight, ExternalLink, Layers3, LineChart as LineChartIcon, RefreshCw, Rows3, Users, X,
} from 'lucide-react';
import { api } from '../lib/api';
import { toDay, today } from '../lib/date';
import { PLATFORM_META, PLATFORM_ORDER, ratingTone } from '../lib/platforms';
import { errText } from '../lib/errors';
import { SERIES_PALETTE } from '../lib/theme';
import {
  applyScheme, applySchemeToBuckets, defaultScheme, hasSchemeChoice, schemeOf, schemesOf, type BucketRow, type SchemeKey,
} from '../lib/difficulty';
import {
  PERIODS, customDays, insightPresets, isDayStr, periodSpan, shiftAnchor, spanLabel, type InsightRange,
} from '../lib/range';
import type {
  BucketActivity, CardPeriod, ComparePlatformSlice, DifficultyBucket, GroupInfo, Platform, PlatformCompareData, PlatformCompareUser, UserLite,
} from '../types';
import { Select } from './ui/select';

// ─────────────────────────────────────────────────────────────────────────────
// 指标与图表形态
// ─────────────────────────────────────────────────────────────────────────────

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

/** 默认三张难度卡片：ABC（数值分档）、Codeforces（数值分档）、洛谷（官方标签） */
const DEFAULT_DIFFICULTY_PLATFORMS: Platform[] = ['atcoder', 'codeforces', 'luogu'];

const seriesColor = (index: number) => SERIES_PALETTE[index % SERIES_PALETTE.length];

/** 取某用户某平台在某维度上的数值；无该平台数据时回落到 0 */
function metricValue(user: PlatformCompareUser, platform: Platform, metric: CompareMetric): number {
  const slice: ComparePlatformSlice | undefined = user.by_platform?.[platform];
  if (slice) return Number((slice as unknown as Record<string, unknown>)[metric]) || 0;
  return Number((user as unknown as Record<string, unknown>)[metric]) || 0;
}

/** 取原始值（保留 null）：区分「真实的 0」与「该平台没有这个指标」 */
function metricRaw(user: PlatformCompareUser, platform: Platform, metric: CompareMetric): number | null {
  const slice: ComparePlatformSlice | undefined = user.by_platform?.[platform];
  const raw = slice
    ? (slice as unknown as Record<string, unknown>)[metric]
    : (user as unknown as Record<string, unknown>)[metric];
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

const shortName = (name: string) => (name.length > 7 ? name.slice(0, 6) + '…' : name);

/** 柱顶标签用短名：中文名字超过 4 字才省略，保证柱顶名字可读 */
const barName = (name: string) => (name.length > 4 ? name.slice(0, 3) + '…' : name);

/** 取整刻度：避免 Math.round 造成重复刻度（0/1/2/2/3），只使用 1 / 2 / 5 × 10ⁿ 这类友好步长 */
function niceScale(max: number): { top: number; ticks: number[] } {
  const raw = Math.max(1, max) / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(Math.max(1, raw))));
  const candidates = [1, 2, 5, 10].map((m) => m * pow);
  const step = Math.max(1, candidates.find((c) => c >= raw) ?? pow * 10);
  const top = Math.ceil(Math.max(1, max) / step) * step;
  const ticks: number[] = [];
  for (let v = top; v >= 0; v -= step) ticks.push(v);
  return { top, ticks };
}

/** 对数刻度：1 / 2 / 5 × 10ⁿ 序列（用于把「少数几根很长的柱子」压平，看清小档位差异） */
function logTicks(max: number): number[] {
  const out: number[] = [];
  for (let e = 0; e < 9; e++) {
    for (const m of [1, 2, 5]) {
      const v = m * Math.pow(10, e);
      if (v > max) return out;
      out.push(v);
    }
  }
  return out;
}

/**
 * 设计宽度：SVG 以 width:100% 渲染，viewBox 宽度决定字号的视觉缩放。
 * 全宽面板用 860，卡片内的图用 480，保证两种容器下字号都可读。
 */
const PANEL_WIDTH = 860;
const CARD_WIDTH = 480;

interface HoverTip { xPct: number; label: string; value: string; color: string }

// ─────────────────────────────────────────────────────────────────────────────
// 时间筛选：与「进度总览」完全一致的两段式（周期进度 / 区间进度）
// ─────────────────────────────────────────────────────────────────────────────

type RangeBase = 'period' | 'range';

function TimeFilter({ base, period, anchor, rangeSel, span, onPeriod, onAnchor, onRange }: {
  base: RangeBase;
  period: CardPeriod;
  anchor: string;
  rangeSel: InsightRange;
  span: { start: string; end: string } | null;
  onPeriod: (p: CardPeriod) => void;
  onAnchor: (anchor: string) => void;
  onRange: (r: InsightRange) => void;
}) {
  const presets = useMemo(insightPresets, []);
  const [draftStart, setDraftStart] = useState(rangeSel.start);
  const [draftEnd, setDraftEnd] = useState(rangeSel.end);
  useEffect(() => { setDraftStart(rangeSel.start); setDraftEnd(rangeSel.end); }, [rangeSel.start, rangeSel.end]);
  const atCurrent = !span || span.end >= today();
  const applyCustom = () => {
    if (!isDayStr(draftStart) || !isDayStr(draftEnd) || draftStart > draftEnd) return;
    onRange({ key: 'custom', start: draftStart, end: draftEnd });
  };
  return <>
    <div className={`insight-filter-block${base !== 'period' ? ' inactive' : ''}`}>
      <div className="insight-filter-head">
        <span className="insight-filter-label">1 · 周期进度</span>
        <span className={`filter-status-tag${base === 'period' ? ' active' : ''}`}>{base === 'period' ? '当前生效' : '点击切换'}</span>
      </div>
      <div className="insight-filter-line">
        <div className="segmented seg-inline">
          {PERIODS.map((p) => <button key={p.value} className={base === 'period' && period === p.value ? 'active' : base === 'range' && period === p.value ? 'preset' : ''} onClick={() => onPeriod(p.value)}>{p.label}进度</button>)}
        </div>
        {base === 'period' && period !== 'total' && <div className="range-nav">
          <button className="nav-arrow" aria-label="上一周期" title="查看上一周期" onClick={() => onAnchor(shiftAnchor(period, anchor, -1))}><ChevronLeft size={15} /></button>
          <small title={spanLabel(span)}>{spanLabel(span)}</small>
          <button className="nav-arrow" aria-label="下一周期" title="查看下一周期" disabled={atCurrent} onClick={() => onAnchor(shiftAnchor(period, anchor, 1))}><ChevronRight size={15} /></button>
          {!atCurrent && <button className="nav-today" title="回到当前周期" onClick={() => onAnchor(today())}>今天</button>}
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
          {presets.map((p) => <button key={p.key} className={base === 'range' && rangeSel.key === p.key ? 'active' : base === 'period' && rangeSel.key === p.key ? 'preset' : ''} title={p.hint} onClick={() => onRange(p)}>{p.label}</button>)}
          <button className={base === 'range' && rangeSel.key === 'custom' ? 'active' : base === 'period' && rangeSel.key === 'custom' ? 'preset' : ''} onClick={() => onRange({ key: 'custom', start: draftStart, end: draftEnd })}>自定义</button>
        </div>
        <div className="range-row">
          <input type="date" aria-label="开始日期" value={draftStart} max={draftEnd || undefined} onChange={(e) => setDraftStart(e.target.value)} onBlur={applyCustom} />
          <span>—</span>
          <input type="date" aria-label="结束日期" value={draftEnd} min={draftStart || undefined} onChange={(e) => setDraftEnd(e.target.value)} onBlur={applyCustom} />
        </div>
      </div>
    </div>
  </>;
}

// ─────────────────────────────────────────────────────────────────────────────
// 用户选择卡片
// ─────────────────────────────────────────────────────────────────────────────

function MemberPicker({ users, groups, group, selected, colorOf, onGroup, onToggle, onSelect }: {
  users: UserLite[];
  groups: GroupInfo[];
  group: string;
  selected: string[];
  colorOf: (id: string) => string;
  onGroup: (groupId: string) => void;
  onToggle: (id: string) => void;
  onSelect: (ids: string[]) => void;
}) {
  const visible = users.filter((user) => !group || user.groupId === group);
  return <div className="compare-members">
    <div className="compare-members-head">
      <div className="compare-members-title">
        <Users size={13} />
        <strong>比较成员</strong>
        <span className="compare-count">已选 {selected.length} / {visible.length}</span>
      </div>
      <div className="compare-quick-actions">
        <label className="compare-group-select">分组<Select ariaLabel="按分组筛选成员" value={group} onValueChange={(value) => { onGroup(value); onSelect(users.filter((user) => !value || user.groupId === value).slice(0, 4).map((user) => user.id)); }} options={[{ value: '', label: '全部分组' }, ...groups.map((item) => ({ value: item.id, label: item.name }))]} /></label>
        <button type="button" onClick={() => onSelect(visible.map((u) => u.id))}>全选</button>
        <button type="button" onClick={() => onSelect(visible.slice(0, 4).map((u) => u.id))}>前 4 位</button>
        <button type="button" onClick={() => onSelect([])}>清空</button>
      </div>
    </div>
    <div className="compare-member-list">
      {visible.map((user) => {
        const active = selected.includes(user.id);
        return (
          <button
            key={user.id}
            type="button"
            className={`compare-member${active ? ' active' : ''}`}
            style={{ '--member-color': colorOf(user.id) } as CSSProperties}
            aria-pressed={active}
            onClick={() => onToggle(user.id)}
          >
            <span className="compare-check" aria-hidden="true">{active && <Check size={10} strokeWidth={3} />}</span>
            <span>{user.name}</span>
          </button>
        );
      })}
      {!visible.length && <span className="compare-members-empty">该分组下没有成员。</span>}
    </div>
  </div>;
}

// ─────────────────────────────────────────────────────────────────────────────
// 图表：指标柱 / 难度柱
// ─────────────────────────────────────────────────────────────────────────────

/** 用户 × 平台 的指标图：分组柱状 / 合并堆叠 / 折线三种形态共用一份刻度 */
function MetricChart({ users, platforms, metric, chartType }: {
  users: PlatformCompareUser[]; platforms: Platform[]; metric: CompareMetric; chartType: CompareChart;
}) {
  const [tip, setTip] = useState<HoverTip | null>(null);
  const W = PANEL_WIDTH; const H = 300;
  const pad = { l: 48, r: 16, t: 26, b: 56 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const valueOf = (u: PlatformCompareUser, p: Platform) => metricValue(u, p, metric);
  const totals = users.map((u) => platforms.reduce((sum, p) => sum + valueOf(u, p), 0));
  const rawMax = Math.max(1, ...users.flatMap((u) => platforms.map((p) => valueOf(u, p))), ...totals);
  const { top: max, ticks } = niceScale(rawMax);
  const slot = iw / Math.max(1, users.length);
  const y = (v: number) => pad.t + (1 - v / max) * ih;
  const unit = METRIC_OPTIONS.find((m) => m.value === metric)?.unit ?? '';
  const barW = chartType === 'merged' ? Math.min(46, slot * 0.5) : Math.min(44, (slot * 0.74) / Math.max(1, platforms.length));
  // 柱顶数值：柱子太密时只保留 tooltip，避免文字互相压叠
  const showBarValue = slot * 0.74 / Math.max(1, platforms.length) >= 20;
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
      {ticks.map((tick) => {
        const ty = y(tick);
        return (
          <g key={tick}>
            <line x1={pad.l} y1={ty} x2={W - pad.r} y2={ty} className="cmp-grid" />
            <text x={pad.l - 8} y={ty + 4} textAnchor="end" className="rating-tick">{tick.toLocaleString()}</text>
          </g>
        );
      })}
      {users.map((user, ui) => {
        const cx = pad.l + slot * ui + slot / 2;
        const values = platforms.map((p) => valueOf(user, p));
        return <g key={user.user_id}>
          {chartType === 'grouped' && values.map((v, pi) => {
            const x = cx - (platforms.length * barW) / 2 + pi * barW;
            const bw = Math.max(1, barW - 2);
            return <g key={platforms[pi]}>
              <rect x={x} y={y(v)} width={bw} height={Math.max(0, pad.t + ih - y(v))}
                fill={PLATFORM_META[platforms[pi]].accent} rx="2" style={{ cursor: 'pointer' }}
                onMouseEnter={() => showTip(x + bw / 2, `${user.user_name} · ${PLATFORM_META[platforms[pi]].name}`, v, PLATFORM_META[platforms[pi]].accent)}
              />
              {showBarValue && (() => {
                const raw = metricRaw(user, platforms[pi], metric);
                return <text x={x + bw / 2} y={Math.max(pad.t + 9, y(v) - 4)} textAnchor="middle" className={`cmp-bar-value${raw == null ? ' is-empty' : ''}`}>{raw == null ? '—' : raw.toLocaleString()}</text>;
              })()}
            </g>;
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

/** 横向柱长比例：普通（线性） / 对数 */
type BarScale = 'linear' | 'log';
/** 每个难度档内的成员排序：按名字（默认） / 按数量从多到少 */
type BarOrder = 'name' | 'count';

const byName = (a: PlatformCompareUser, b: PlatformCompareUser) => a.user_name.localeCompare(b.user_name, 'zh-Hans-CN');

/** 柱内标签所需宽度（px 估算）：内边距 + 数量数字 + 成员名 */
const tagNeedPx = (value: number, name: string) => 16 + String(value).length * 6 + name.length * 9.5;

/**
 * 横向柱状图：Y 轴为难度档，每档内每个成员一条横向柱子（绝不堆叠）。
 * 数量与成员名默认贴在柱条内部右端（反色）；柱条太短放不下时才落到柱子外侧。
 * 单击柱条：高亮该成员的全部柱条、其余变灰，并弹出「查看详细」入口。
 */
function DifficultyBarChart({ buckets, users, scale, order, showZero, picked, onPick, onDetail }: {
  buckets: BucketRow[];
  users: PlatformCompareUser[];
  scale: BarScale;
  order: BarOrder;
  /** 是否显示该档 0 题的成员（可选，默认关闭） */
  showZero: boolean;
  /** 被高亮的成员（柱条或图例点击设置，卡片级共享） */
  picked: string | null;
  onPick: (userId: string | null) => void;
  onDetail: (user: PlatformCompareUser, bucket: BucketRow) => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  /** 柱条轨道实际像素宽度：用于判断名字能否放进柱条内部 */
  const [trackW, setTrackW] = useState(0);
  /** 「查看详细」浮层的锚点（仅点击柱条时出现） */
  const [tip, setTip] = useState<{ key: string } | null>(null);
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const update = () => setTrackW(el.clientWidth);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const colorOf = (userId: string) => seriesColor(Math.max(0, users.findIndex((u) => u.user_id === userId)));
  /** 被选中的成员在本卡片是否有可见柱条；没有则不灰化其他成员，避免「选了却无高亮」 */
  const pickedVisible = !!picked && buckets.some((b) => showZero || Number(b.byUser[picked] || 0) > 0);
  const max = Math.max(1, ...buckets.flatMap((b) => users.map((u) => Number(b.byUser[u.user_id] || 0))));
  const valueAt = (v: number) => (scale === 'log' ? Math.log1p(v) : v);
  const scaledMax = Math.max(1e-9, valueAt(max));
  const axisTicks = (scale === 'log' ? [0, ...logTicks(max)] : niceScale(max).ticks.slice().reverse());
  const posOf = (v: number) => Math.min(100, (valueAt(v) / scaledMax) * 100);
  // 刻度去重：对数刻度下 0/1/2/5 容易挤在左侧，间距不足 7% 的标签直接不画
  const tickPos: Array<{ t: number; pct: number }> = [];
  for (const t of axisTicks) {
    const pct = posOf(t);
    if (tickPos.length && pct - tickPos[tickPos.length - 1].pct < 7) continue;
    tickPos.push({ t, pct });
  }
  return <div className="hcmp">
    <div className="hcmp-head">
      <span className="hcmp-corner">难度档</span>
      <div className="hcmp-scale">{tickPos.map(({ t, pct }) => <span key={t} style={{ left: `${pct}%` }}>{t}</span>)}</div>
    </div>
    <div className="hcmp-body">
      {buckets.map((bucket, gi) => {
        // 默认只画该档有数据的成员；勾选「显示零题成员」后保留全部已选成员（含 0 题）
        const bars = users
          .filter((user) => showZero || Number(bucket.byUser[user.user_id] || 0) > 0)
          .sort((a, b) => order === 'count'
            ? Number(bucket.byUser[b.user_id] || 0) - Number(bucket.byUser[a.user_id] || 0) || byName(a, b)
            : byName(a, b));
        return <div className="hcmp-group" key={`${bucket.order}\u0000${bucket.label}`}>
          <span className="hcmp-label" title={bucket.label}>{bucket.label}</span>
          <div className="hcmp-lines" ref={gi === 0 ? trackRef : undefined}>
            <div className="hcmp-gridlayer" aria-hidden="true">{tickPos.map(({ t, pct }) => <i key={t} style={{ left: `${pct}%` }} />)}</div>
            <div className="hcmp-bars">
              {bars.map((user) => {
                const value = Number(bucket.byUser[user.user_id] || 0);
                const pct = posOf(value);
                const width = value > 0 ? Math.max(1.2, pct) : 0;
                const name = barName(user.user_name);
                // 柱条像素宽度：够放下「数量 + 名字」就贴在柱条内部右端（反色），否则落到柱子外侧
                const barPx = (width / 100) * (trackW || 640);
                const inside = barPx >= tagNeedPx(value, name);
                const selected = picked === user.user_id;
                const dim = pickedVisible && !selected;
                const key = `${bucket.order}\u0000${user.user_id}`;
                return <div
                  className={`hcmp-line${selected ? ' sel' : ''}${dim ? ' dim' : ''}`}
                  key={user.user_id}
                  style={{ zIndex: tip?.key === key ? 6 : undefined }}
                  title={`${bucket.label} · ${user.user_name}：${value} 题（单击查看该成员与档内明细）`}
                  onClick={() => {
                    if (selected) { onPick(null); setTip(null); return; }
                    onPick(user.user_id);
                    setTip({ key });
                  }}
                >
                  <i style={{ width: `${width}%`, background: colorOf(user.user_id) }} />
                  <span className={`hcmp-tag${inside ? ' inside' : ''}`} style={{ left: `${width}%` }}>
                    <b>{value}</b><em>{name}</em>
                  </span>
                  {selected && tip?.key === key && <div className="hcmp-pop" style={{ left: `${Math.min(width, 58)}%` }} onClick={(event) => event.stopPropagation()}>
                    <strong>{user.user_name} · {bucket.label}</strong>
                    <small>{value} 题 · 再点柱子可取消高亮</small>
                    <button type="button" onClick={() => { onDetail(user, bucket); setTip(null); }}><ExternalLink size={12} />查看详细</button>
                  </div>}
                </div>;
              })}
            </div>
          </div>
        </div>;
      })}
    </div>
  </div>;
}

// ─────────────────────────────────────────────────────────────────────────────
// 右侧浮动导航：快速跳到页面各模块
// ─────────────────────────────────────────────────────────────────────────────

const SECTION_NAV: Array<{ id: string; label: string }> = [
  { id: 'cmp-time', label: '时间筛选' },
  { id: 'cmp-members', label: '比较成员' },
  { id: 'cmp-platforms', label: '平台筛选' },
  { id: 'cmp-display', label: '分档设置' },
  { id: 'cmp-difficulty', label: '难度对比' },
  { id: 'cmp-metrics', label: '成员指标' },
];

function SectionRail({ ready }: { ready: boolean }) {
  const [active, setActive] = useState<string>('cmp-time');
  /** 点击跳转后的临时高亮（3 秒）：期间锁定该项，且目标模块闪一次高亮 */
  const [flash, setFlash] = useState<string | null>(null);
  const flashRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);
  useEffect(() => () => { if (timerRef.current) window.clearTimeout(timerRef.current); }, []);
  useEffect(() => {
    const targets = SECTION_NAV.map((item) => document.getElementById(item.id)).filter((el): el is HTMLElement => !!el);
    if (!targets.length) return;
    const onScroll = () => {
      // 临时高亮期间不让滚动改写选中项，避免跳转途中闪烁
      if (flashRef.current) return;
      // 取第一个「顶边已进入视口上方 1/3」的模块作为当前模块
      const line = window.innerHeight / 3;
      let current = targets[0].id;
      for (const el of targets) if (el.getBoundingClientRect().top <= line) current = el.id;
      setActive(current);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); };
    // ready 变化时模块才真正渲染出来，需要重新绑定并重算当前模块
  }, [ready]);
  const jump = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    setActive(id);
    setFlash(id);
    flashRef.current = id;
    el.classList.remove('cmp-flash');
    // 强制重排后再加类，保证连续点击同一条也能重放动画
    void el.offsetWidth;
    el.classList.add('cmp-flash');
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      flashRef.current = null;
      setFlash(null);
      el.classList.remove('cmp-flash');
    }, 3000);
    const top = el.getBoundingClientRect().top + window.scrollY - 12;
    window.scrollTo({ top, behavior: 'smooth' });
  };
  return <nav className="cmp-rail" aria-label="页面模块快速跳转">
    {SECTION_NAV.map((item) => (
      <button
        key={item.id}
        type="button"
        className={[active === item.id ? 'active' : '', flash === item.id ? 'flash' : ''].filter(Boolean).join(' ')}
        title={`跳到「${item.label}」`}
        onClick={() => jump(item.id)}
      >
        <span>{item.label}</span>
      </button>
    ))}
  </nav>;
}

// ─────────────────────────────────────────────────────────────────────────────
// 档内活动抽屉：只展示该成员在该平台该难度档内的活动
// ─────────────────────────────────────────────────────────────────────────────

function BucketDrawer({ target, start, end, step, onClose }: {
  target: { user: PlatformCompareUser; platform: Platform; bucket: BucketRow };
  start: string | null;
  end: string | null;
  step: number | null;
  onClose: () => void;
}) {
  const [activity, setActivity] = useState<BucketActivity | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    setLoading(true); setError(''); setActivity(null);
    api.bucketActivity(target.user.user_id, target.platform, target.bucket.order, target.bucket.label, start, end, step)
      .then((value) => { if (alive) setActivity(value); })
      .catch((reason) => { if (alive) setError(errText(reason)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [target, start, end, step]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const meta = PLATFORM_META[target.platform];
  return <div className="drawer-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <aside className="drawer" role="dialog" aria-modal="true" aria-label={`${target.user.user_name} 在 ${target.bucket.label} 档的活动`}>
      <div className="drawer-head">
        <div>
          <small>BUCKET ACTIVITY · {meta.name}</small>
          <h3>{target.bucket.label}</h3>
          <span className="drawer-sub">{target.user.user_name} · 仅与该难度柱条相关的活动</span>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
      </div>
      {loading && <div className="loading-block">正在读取档内活动…</div>}
      {error && <div className="warning">{error}</div>}
      {activity && <>
        <div className="aggregate-note">
          <strong>{activity.total} 条记录</strong>
          <span>{activity.metric_note}</span>
        </div>
        <div className="submission-list">
          {!activity.items.length && <div className="empty">该难度档在当前区间没有活动。</div>}
          {activity.items.map((item) => {
            const title = item.problem_id || item.problem_name;
            const showSub = !!item.problem_id && !!item.problem_name && item.problem_id !== item.problem_name;
            const kind = item.record_kind === 'attempt' ? (item.verdict || '未通过') : 'AC';
            return <article key={`${item.record_kind || 'accepted'}-${item.submission_id}`}>
              <span className="oj-badge" style={{ borderColor: meta.accent, color: meta.accent }}>{meta.short}</span>
              <div className="submission-main">
                <strong>{title}</strong>
                {showSub && <span>{item.problem_name}</span>}
                <small>{toDay(item.epoch_second)} · {kind}{item.difficulty ? ` · ${item.difficulty}` : ''}{item.language ? ` · ${item.language}` : ''}</small>
              </div>
              {item.problem_url && <a href={item.problem_url} target="_blank" rel="noreferrer" aria-label={`打开题目 ${title}`}><ExternalLink size={16} /></a>}
            </article>;
          })}
        </div>
      </>}
    </aside>
  </div>;
}

// ─────────────────────────────────────────────────────────────────────────────
// 页面
// ─────────────────────────────────────────────────────────────────────────────

export default function PlatformCompare({ users, groups }: { users: UserLite[]; groups: GroupInfo[] }) {
  const presets = useMemo(insightPresets, []);
  // 默认落在「区间进度 · 本学期进度」，成员默认全选
  const [base, setBase] = useState<RangeBase>('range');
  const [period, setPeriod] = useState<CardPeriod>('week');
  const [anchor, setAnchor] = useState(() => today());
  const [rangeSel, setRangeSel] = useState<InsightRange>(() => ({ key: presets[0].key, start: presets[0].start, end: presets[0].end }));
  const [platforms, setPlatforms] = useState<Platform[]>(['codeforces']);
  const [group, setGroup] = useState('');
  const [selected, setSelected] = useState<string[]>(users.map((user) => user.id));
  const [metric, setMetric] = useState<CompareMetric>('unique_ac');
  const [chartType, setChartType] = useState<CompareChart>('grouped');
  const [diffPlatforms, setDiffPlatforms] = useState<Platform[]>(DEFAULT_DIFFICULTY_PLATFORMS);
  /** 分档方案按平台各自独立保存：CF 选 100 档不影响 ABC */
  const [schemes, setSchemes] = useState<Record<string, SchemeKey>>(() => {
    const init: Record<string, SchemeKey> = {};
    for (const p of DEFAULT_DIFFICULTY_PLATFORMS) init[p] = defaultScheme(p);
    return init;
  });
  /** 柱长比例：普通（线性）/ 对数 */
  const [barScale, setBarScale] = useState<BarScale>('log');
  /** 每档内成员排序：按名字（默认）/ 按数量 */
  const [barOrder, setBarOrder] = useState<BarOrder>('name');
  /** 是否显示该档 0 题的成员：默认不显示 */
  const [showZero, setShowZero] = useState(false);
  /** 每张难度卡片当前高亮的成员（点击柱条或图例名字均可切换） */
  const [pickedByPlatform, setPickedByPlatform] = useState<Record<string, string | null>>({});
  const [data, setData] = useState<PlatformCompareData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  // 时间区间：周期进度 → 具体起止；区间进度 → 预设/自定义区间；总计 → 全部历史
  const span = base === 'period' ? periodSpan(period, anchor) : { start: rangeSel.start, end: rangeSel.end };
  const start = span?.start ?? null;
  const end = span?.end ?? null;

  // 成员列表变化时保留仍然存在的选择；首次加载（初始为空）时全选
  useEffect(() => setSelected((prev) => {
    const kept = prev.filter((id) => users.some((user) => user.id === id));
    return kept.length ? kept : users.map((user) => user.id);
  }), [users]);

  // 一次请求同时覆盖指标与难度：并集平台，前端各自筛选
  const queryPlatforms = useMemo(
    () => PLATFORM_ORDER.filter((p) => platforms.includes(p) || diffPlatforms.includes(p)),
    [platforms, diffPlatforms],
  );

  useEffect(() => {
    if (!selected.length) { setData(null); return; }
    let alive = true;
    setLoading(true);
    api.platformCompare(queryPlatforms, selected, start, end)
      .then((value) => { if (alive) { setData(value); setError(''); } })
      .catch((reason) => { if (alive) setError(errText(reason)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [queryPlatforms, selected, start, end, refreshKey]);

  const rows = data?.users || [];
  const metricPlatforms = queryPlatforms.filter((p) => platforms.includes(p));
  /** 难度卡片按 ABC → Codeforces → 洛谷 的顺序展示（其余平台跟在后面） */
  const activeDiffPlatforms = useMemo(() => {
    const order: Platform[] = [...DEFAULT_DIFFICULTY_PLATFORMS];
    return PLATFORM_ORDER.filter((p) => diffPlatforms.includes(p))
      .sort((a, b) => {
        const ia = order.indexOf(a); const ib = order.indexOf(b);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
  }, [diffPlatforms]);
  const toggleUser = (id: string) => setSelected((prev) => prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]);
  const togglePlatform = (p: Platform) => setPlatforms((prev) => {
    const next = prev.includes(p) ? prev.filter((value) => value !== p) : [...prev, p];
    return next.length ? next : prev;
  });
  const toggleDiffPlatform = (p: Platform) => setDiffPlatforms((prev) => {
    const next = prev.includes(p) ? prev.filter((value) => value !== p) : [...prev, p];
    return next.length ? next : prev;
  });

  const metricInfo = METRIC_OPTIONS.find((item) => item.value === metric);
  const schemeKeyOf = (p: Platform): SchemeKey => schemes[p] ?? defaultScheme(p);
  const dailyKey: 'first_ac' | 'unique_ac' | 'accepted_submissions' | 'activity' | 'active_days' =
    metric === 'first_ac' || metric === 'unique_ac' || metric === 'accepted_submissions' || metric === 'activity' || metric === 'active_days' ? metric : 'unique_ac';
  const dailyPoints = data?.daily_points || [];
  const dailyPeak = useMemo(() => Math.max(1, ...dailyPoints.flatMap((item) => Object.values(item.users || {}).map((value) => Number(value[dailyKey] || 0)))), [dailyPoints, dailyKey]);
  const rowColorMap = useMemo(() => {
    const map = new Map<string, string>();
    rows.forEach((r, idx) => map.set(r.user_id, seriesColor(idx)));
    return map;
  }, [rows]);

  /** 按每个平台自己的分档方案重算难度矩阵；后端未提供矩阵（桌面版）时每张卡片空态提示 */
  const diffMatrix = useMemo(() => {
    if (!data) return null;
    const out: Record<string, BucketRow[]> = {};
    for (const p of activeDiffPlatforms) {
      out[p] = applyScheme(p, data.difficulty_matrix?.[p] || [], schemeKeyOf(p));
    }
    return out;
  }, [data, activeDiffPlatforms, schemes]);

  /** 成员明细里的难度分布：按平台自己的方案合并 */
  const memberDifficulty = useMemo(() => {
    const map = new Map<string, DifficultyBucket[]>();
    for (const user of rows) {
      const merged = new Map<string, DifficultyBucket>();
      for (const p of metricPlatforms) {
        const list = user.difficulty_by_platform?.[p] || (metricPlatforms.length === 1 ? user.difficulty : []);
        for (const bucket of applySchemeToBuckets(p, list, schemeKeyOf(p))) {
          const key = `${bucket.order}\u0000${bucket.label}`;
          const cur = merged.get(key);
          if (cur) cur.count += bucket.count;
          else merged.set(key, { platform: p, label: bucket.label, count: bucket.count, order: bucket.order });
        }
      }
      map.set(user.user_id, [...merged.values()].sort((a, b) => a.order - b.order));
    }
    return map;
  }, [rows, metricPlatforms, schemes]);

  const applyPeriod = (next: CardPeriod) => { setBase('period'); setPeriod(next); if (next !== 'total') setAnchor(today()); };
  const applyRange = (next: InsightRange) => { setBase('range'); setRangeSel(next); };
  const colorOf = (id: string) => rowColorMap.get(id) || 'var(--ok)';
  const difficultyReady = !!rows.length && !!diffMatrix;
  /** 柱条「查看详细」：成员 + 平台 + 档位 */
  const [detail, setDetail] = useState<{ user: PlatformCompareUser; platform: Platform; bucket: BucketRow } | null>(null);

  return <>
    <SectionRail ready={difficultyReady} />
    <header className="topbar">
      <div><small>PLATFORM COMPARISON · UTC+8</small><h1>跨用户比较</h1><p>可同时选定多个平台，在同一时间范围内比较成员训练量、提交量与做题难度分布。</p></div>
      <div className="topbar-actions">
        <button className="primary" onClick={() => setRefreshKey((value) => value + 1)} disabled={loading}><RefreshCw size={15} className={loading ? 'spin' : ''} />刷新</button>
      </div>
    </header>

    {/* ① 时间筛选（与进度总览同一套控件）*/}
    <section className="panel insight-filters compare-time-panel" id="cmp-time">
      <TimeFilter
        base={base} period={period} anchor={anchor} rangeSel={rangeSel} span={span}
        onPeriod={applyPeriod} onAnchor={setAnchor} onRange={applyRange}
      />
    </section>

    {/* ② 用户选择卡片 */}
    <section className="panel compare-controls" id="cmp-members">
      <MemberPicker
        users={users} groups={groups} group={group} selected={selected} colorOf={colorOf}
        onGroup={setGroup} onToggle={toggleUser} onSelect={setSelected}
      />
    </section>

    {/* ③ 平台分类筛选 + 分档与显示设置：宽屏并排，窄屏上下堆叠 */}
    <div className="compare-config-grid">
      <section className="panel compare-platform-panel" id="cmp-platforms">
        <div className="panel-head">
          <div><small>PLATFORM FILTER</small><h2>平台分类筛选</h2><p>上方为指标图使用的平台，下方为难度对比卡片使用的平台；各自独立勾选。</p></div>
        </div>
        <div className="compare-platform-row">
          <strong>指标比较平台</strong>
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
        <div className="compare-platform-row">
          <strong>难度对比卡片平台</strong>
          <div>{PLATFORM_ORDER.map((p) => (
            <button key={p} type="button" className={`compare-platform-chip${diffPlatforms.includes(p) ? ' active' : ''}`}
              style={diffPlatforms.includes(p) ? { borderColor: PLATFORM_META[p].accent, color: PLATFORM_META[p].accent } : undefined}
              aria-pressed={diffPlatforms.includes(p)}
              onClick={() => toggleDiffPlatform(p)}>
              <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />{PLATFORM_META[p].name}
              {hasSchemeChoice(p) ? null : <em className="compare-chip-note" title={schemesOf(p)[0].note}>标签</em>}
            </button>
          ))}</div>
          <small>已选 {diffPlatforms.length} 个平台 · 每个平台一张独立卡片，各自独立选择分档方案</small>
        </div>
      </section>

      {/* 分档与显示设置：紧跟在平台筛选下方，宽屏时与它并排 */}
      {rows.length > 0 && !loading && difficultyReady && <section className="panel compare-cards-controls" id="cmp-display">
        <div className="ccc-head">
          <div><small>DISPLAY OPTIONS</small><h2>分档与显示设置</h2></div>
          <span className="compare-cards-hint">分档方案按平台各自生效</span>
        </div>
        <div className="ccc-schemes">
          {activeDiffPlatforms.map((p) => {
            const current = schemeKeyOf(p);
            const options = schemesOf(p);
            return <div className="ccc-row" key={p}>
              <strong><span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />{PLATFORM_META[p].name}</strong>
              {options.length > 1
                ? <div className="segmented seg-inline">
                    {options.map((item) => <button key={item.key} className={current === item.key ? 'active' : ''} title={item.note} onClick={() => setSchemes((prev) => ({ ...prev, [p]: item.key }))}>{item.label}</button>)}
                  </div>
                : <span className="compare-card-fixed" title={options[0].note}>{options[0].label}</span>}
            </div>;
          })}
          {!activeDiffPlatforms.length && <small className="compare-cards-hint">请先选择难度对比卡片平台。</small>}
        </div>
        <div className="ccc-toggles">
          <div className="ccc-row">
            <strong>柱长比例</strong>
            <div className="segmented seg-inline">
              <button className={barScale === 'linear' ? 'active' : ''} title="按数量等比缩放，直观反映绝对差距" onClick={() => setBarScale('linear')}>普通长度</button>
              <button className={barScale === 'log' ? 'active' : ''} title="对数刻度，把少数极长的柱子压平，看清小档位之间的差异" onClick={() => setBarScale('log')}>对数长度</button>
            </div>
          </div>
          <div className="ccc-row">
            <strong>档内排序</strong>
            <div className="segmented seg-inline">
              <button className={barOrder === 'name' ? 'active' : ''} title="每档内按成员姓名排序，成员颜色位置固定便于对照" onClick={() => setBarOrder('name')}>按名字</button>
              <button className={barOrder === 'count' ? 'active' : ''} title="每档内按数量从多到少排序，一眼看出该档领先者" onClick={() => setBarOrder('count')}>按数量从多到少</button>
            </div>
          </div>
          <div className="ccc-row">
            <strong>零题成员</strong>
            <div className="segmented seg-inline">
              <button className={!showZero ? 'active' : ''} title="该难度档没有做题的成员不显示，图表更紧凑" onClick={() => setShowZero(false)}>不显示</button>
              <button className={showZero ? 'active' : ''} title="该难度档 0 题的成员也保留一行（数量为 0），可核对全部成员" onClick={() => setShowZero(true)}>显示</button>
            </div>
          </div>
          <small className="compare-cards-hint">默认：官方分档 + 按名字排序 + 对数长度 + 不显示零题成员</small>
        </div>
      </section>}
    </div>

    {error && <div className="warning">{error}</div>}

    {/* ④ 做题难度对比卡片：默认 ABC / CF / 洛谷，上下排列；分档方案统一在卡片下方的控件里选 */}
    {rows.length > 0 && <section className="compare-cards" id="cmp-difficulty">
      <div className="compare-cards-head">
        <div><small>DIFFICULTY COMPARISON · {spanLabel(span)}</small><h2>做题难度对比 · {activeDiffPlatforms.length} 张卡片</h2></div>
        <small className="compare-cards-hint">横向柱状图 · 每档每成员一条，不堆叠</small>
      </div>
      {loading && <div className="loading-block">读取难度数据…</div>}
      {!loading && difficultyReady && <div className="compare-card-stack">
        {activeDiffPlatforms.map((p) => {
          const rowsOf = (diffMatrix?.[p] || []).filter((b) => b.order < 9999);
          const total = rowsOf.reduce((sum, b) => sum + b.total, 0);
          const active = schemeOf(p, schemeKeyOf(p));
          return <article className="panel compare-card" key={p} id={`cmp-card-${p}`}>
            <div className="compare-card-head">
              <div className="compare-card-title">
                <strong><span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />{PLATFORM_META[p].name}{p === 'atcoder' ? ' / ABC' : ''} 做题难度对比</strong>
                <span className="compare-card-meta">{total} 题 · {rowsOf.length} 档 · {active.label}</span>
              </div>
            </div>
            <p className="compare-card-sub">{active.note} · 数量与成员名贴在柱条右侧内部（柱条放不下时才移到柱外）· 单击柱条高亮该成员并弹出「查看详细」，点击下方图例名字也可单独凸显该成员</p>
            {rowsOf.length
              ? <DifficultyBarChart
                  buckets={rowsOf} users={rows} scale={barScale} order={barOrder} showZero={showZero}
                  picked={pickedByPlatform[p] ?? null}
                  onPick={(userId) => setPickedByPlatform((prev) => ({ ...prev, [p]: userId }))}
                  onDetail={(user, bucket) => setDetail({ user, platform: p, bucket })}
                />
              : <div className="empty">当前区间没有带难度数据的题目。</div>}
            <div className="cmp-legend">
              {rows.map((user, index) => {
                const current = pickedByPlatform[p] ?? null;
                const active = current === user.user_id;
                const dim = !!current && !active;
                return <button
                  key={user.user_id}
                  type="button"
                  className={`cmp-legend-btn${active ? ' active' : ''}${dim ? ' dim' : ''}`}
                  aria-pressed={active}
                  title={active ? '再次点击取消高亮' : `点击高亮 ${user.user_name} 的柱条`}
                  onClick={() => setPickedByPlatform((prev) => ({ ...prev, [p]: prev[p] === user.user_id ? null : user.user_id }))}
                ><i style={{ background: seriesColor(index) }} />{user.user_name}</button>;
              })}
            </div>
          </article>;
        })}
        {!activeDiffPlatforms.length && <div className="empty">请至少选择一个难度对比平台。</div>}
      </div>}
    </section>}

    {/* ⑤ 成员指标比较（含逐日趋势与成员明细）：放在页面最下方 */}
    <section className="panel compare-chart-panel" id="cmp-metrics">
      <div className="panel-head">
        <div><small>{metricPlatforms.map((p) => PLATFORM_META[p].short).join(' / ') || '—'} · {spanLabel(span)}</small><h2>成员指标比较 · {metricInfo?.label}</h2></div>
        <div className="compare-metric-tabs">{METRIC_OPTIONS.map((item) => <button key={item.value} className={metric === item.value ? 'active' : ''} onClick={() => setMetric(item.value)}>{item.label}</button>)}</div>
      </div>
      <div className="compare-chart-tabs">{CHART_OPTIONS.map((item) => { const Icon = item.icon; return <button key={item.value} className={chartType === item.value ? 'active' : ''} onClick={() => setChartType(item.value)}><Icon size={13} />{item.label}</button>; })}</div>
      {loading && <div className="loading-block">读取平台数据…</div>}
      {!loading && rows.length === 0 && <div className="empty">选择至少一位成员后查看比较结果。</div>}
      {!loading && rows.length > 0 && <MetricChart users={rows} platforms={metricPlatforms} metric={metric} chartType={chartType} />}
      {!!rows.length && <div className="compare-summary-grid">{rows.map((user, index) => {
        const isSingleAtCoder = metricPlatforms.length === 1 && metricPlatforms[0] === 'atcoder';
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
          <div className="compare-difficulty">{(memberDifficulty.get(user.user_id) ?? []).length ? (memberDifficulty.get(user.user_id) ?? []).map((item: DifficultyBucket) => <span key={item.label}>{item.label}<b>{item.count}</b></span>) : <small>暂无难度分布</small>}</div>
        </article>;
      })}</div>}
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

    {detail && <BucketDrawer
      target={detail} start={start} end={end}
      step={schemeOf(detail.platform, schemeKeyOf(detail.platform)).step}
      onClose={() => setDetail(null)}
    />}
  </>;
}
