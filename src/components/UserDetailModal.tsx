import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ExternalLink, X } from 'lucide-react';
import { api, isTauri } from '../lib/api';
import { PLATFORM_META, PLATFORM_ORDER } from '../lib/platforms';
import { toDay, today } from '../lib/date';
import { CountModeSwitch } from './AnalyticsPrimitives';
import { isAcceptedSubmission } from '../lib/submissions';
import { SubmissionRecordRow } from './SubmissionPrimitives';
import type { CountMode, RecordItem, TrendData, TrendPoint, UserPlatformData, UserPlatformSummary } from '../types';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const wd = (d: string) => WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()];
const shiftDay = (day: string, delta: number) => new Date(Date.parse(`${day}T00:00:00Z`) + delta * 86400000).toISOString().slice(0, 10);
/** tooltip 内的数值文本：一并显示时输出「主值 (本期值)」，相等时省略括号 */
const cnt = (v: number, sub?: number) => (sub !== undefined && sub !== v ? `${v.toLocaleString()} (${sub.toLocaleString()})` : v.toLocaleString());

/**
 * 用户详情弹窗：做题曲线 + 最近 N 天全部提交明细（含未通过）。
 * 点击曲线某天会滚动到该日并高亮 3 秒。
 */
export default function UserDetailModal({ userId, userName, initialMode = 'both', onClose }: {
  userId: string;
  userName: string;
  initialMode?: CountMode;
  onClose: () => void;
}) {
  // 默认最近 180 天
  const [days, setDays] = useState<30 | 180>(180);
  const [mode, setMode] = useState<CountMode>(initialMode);
  const [data, setData] = useState<TrendData | null>(null);
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [platforms, setPlatforms] = useState<UserPlatformSummary[]>([]);
  const [recordOffset, setRecordOffset] = useState(0);
  const [recordTotal, setRecordTotal] = useState(0);
  const [recordSummary, setRecordSummary] = useState<UserPlatformData['record_summary']>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);
  const [trendError, setTrendError] = useState('');
  const [recordError, setRecordError] = useState('');
  const [loadingRecords, setLoadingRecords] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [flashDay, setFlashDay] = useState<string | null>(null);
  const dayRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const flashTimer = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null); setSelectedDay(null); setTrendError('');
    api.userTrend(userId, days)
      .then((d) => {
        if (!alive) return;
        setData(d);
        const lastActive = [...d.points].reverse().find((p) => p.count > 0) || d.points[d.points.length - 1];
        setSelectedDay(lastActive?.day ?? null);
      })
      .catch((e) => { if (alive) setTrendError(String((e as Error)?.message || e)); });
    return () => { alive = false; };
  }, [userId, days]);

  useEffect(() => {
    let alive = true;
    setLoadingRecords(true);
    setLoadingMore(false);
    setRecordError('');
    setRecords([]);
    setRecordOffset(0);
    setRecordTotal(0);
    setRecordSummary(undefined);
    const end = today();
    const start = shiftDay(end, -(days - 1));
    api.userPlatforms(userId, [], start, end, { limit: 500, offset: 0 })
      .then((d) => {
        if (!alive) return;
        setRecords(d.records || []);
        setPlatforms(d.platforms || []);
        setRecordOffset((d.offset || 0) + (d.records?.length || 0));
        setRecordTotal(d.total || 0);
        setRecordSummary(d.record_summary);
      })
      .catch((e) => {
        if (!alive) return;
        setRecords([]);
        setPlatforms([]);
        setRecordError(String((e as Error)?.message || e));
      })
      .finally(() => { if (alive) setLoadingRecords(false); });
    return () => { alive = false; };
  }, [userId, days]);

  useEffect(() => () => { if (flashTimer.current) window.clearTimeout(flashTimer.current); }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  /** 仅活动量口径的平台（如洛谷）无法抓取逐条提交，回退为平台原始提交页链接，不混入明细列表 */
  const activityPlatforms = useMemo(
    () => new Set(platforms.filter((p) => p.coverage === 'activity').map((p) => p.platform)),
    [platforms],
  );
  const visibleRecords = useMemo(
    () => records.filter((r) => !activityPlatforms.has(r.platform)),
    [records, activityPlatforms],
  );

  /** 按 UTC+8 日期分组，新日期在前；每组内按时间倒序 */
  const groups = useMemo(() => {
    const map = new Map<string, RecordItem[]>();
    for (const row of visibleRecords) {
      const day = toDay(row.epoch_second);
      const list = map.get(day);
      if (list) list.push(row); else map.set(day, [row]);
    }
    return [...map.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([day, list]) => {
        const items = [...list].sort((a, b) => b.epoch_second - a.epoch_second);
        return { day, items, total: items.length, ac: items.filter(isAcceptedSubmission).length };
      });
  }, [visibleRecords]);

  const stats = useMemo(() => {
    const accepted = visibleRecords.filter((row) => row.record_kind === 'accepted' || (!row.record_kind && ['AC', 'OK', 'ACCEPTED', 'ACTIVITY'].includes(String(row.verdict || 'AC').toUpperCase()))).length;
    const complete = recordSummary?.coverage === 'complete';
    const allAttempts = platforms.filter((platform) => platform.coverage !== 'activity');
    const loaded = visibleRecords.length;
    const failed = complete ? recordSummary.attempts : recordOffset >= recordTotal && loaded > accepted && allAttempts.length > 0 && allAttempts.every((platform) => platform.coverage === 'attempts') ? loaded - accepted : null;
    return { total: complete ? recordSummary.total : loaded, accepted: complete ? recordSummary.accepted : accepted, failed, activeDays: complete ? recordSummary.active_days : groups.length, complete };
  }, [visibleRecords, recordSummary, platforms, groups.length, recordOffset, recordTotal]);

  /** 点击曲线某天：选中 + 滚动到该日 + 高亮 3 秒 */
  const jumpToDay = (day: string) => {
    setSelectedDay(day);
    const node = dayRefs.current[day];
    if (node) node.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setFlashDay(day);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlashDay(null), 3000);
  };

  return (
    <div className="trend-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="trend-card">
        <button className="icon-btn trend-close" onClick={onClose} aria-label="关闭"><X size={17} /></button>
        <header className="trend-card-head">
          <small>USER INSIGHT · {days} DAYS</small>
          <h3>{userName} · 提交明细与做题曲线</h3>
          <p className="muted">默认最近 180 天；Codeforces / AtCoder / 牛客可逐条抓取全部提交（含未通过）并标注该题此前错误次数，洛谷无法逐条抓取时回退到平台原始提交页 · 点击曲线某天跳转并高亮该日 3 秒（UTC+8）</p>
          <div className="trend-toggles">
            <div className="segmented seg-inline seg-mini trend-toggle"><button type="button" aria-pressed={days === 30} className={days === 30 ? 'active' : ''} onClick={() => setDays(30)}>30 天</button><button type="button" aria-pressed={days === 180} className={days === 180 ? 'active' : ''} onClick={() => setDays(180)}>180 天</button></div>
            {!isTauri && <div className="trend-toggle"><CountModeSwitch mode={mode} onChange={setMode} compact /></div>}
          </div>
        </header>
        {trendError && <div className="admin-error"><AlertTriangle size={14} />{trendError}</div>}
        <div className="trend-grid ud-grid">
          <div className="trend-left">
            {data && <TrendChart
              points={data.points}
              mode={mode}
              hoverIdx={hoverIdx}
              selectedDay={selectedDay}
              onHover={setHoverIdx}
              onSelect={jumpToDay}
            />}
            {!data && !trendError && <div className="loading-block">读取中…</div>}
          </div>
          <aside className="ud-right">
            {platforms.some((p) => p.submission_url) && (
              <div className="ud-platform-links">
                {platforms.filter((p) => p.submission_url).map((p) => (
                  <a
                    key={p.platform}
                    href={p.submission_url}
                    target="_blank"
                    rel="noreferrer"
                    title={`在 ${PLATFORM_META[p.platform].name} 查看该用户的全部提交记录`}
                  >
                    <span className="oj-dot" style={{ background: PLATFORM_META[p.platform].accent }} />
                    {PLATFORM_META[p.platform].name}
                    <ExternalLink size={10} />
                  </a>
                ))}
              </div>
            )}
            {platforms.some((p) => p.submission_url && p.coverage !== 'attempts' && (p.coverage === 'activity' || p.coverage === 'accepted')) && (
              <div className="ud-fallback">
                <AlertTriangle size={13} />
                <span>
                  {platforms
                    .filter((p) => p.submission_url && (p.coverage === 'activity' || p.coverage === 'accepted'))
                    .map((p) => PLATFORM_META[p.platform].name)
                    .join('、')}
                  无法抓取逐条提交，已回退到平台原始提交记录页。
                </span>
              </div>
            )}
            <div className="ud-summary">
              <span>{stats.complete ? '提交' : '已载入记录'} <strong>{stats.total.toLocaleString()}</strong> 条{!stats.complete && recordTotal > recordOffset && <small> / {recordTotal.toLocaleString()}</small>}</span>
              <span>AC <strong className="ok">{stats.accepted.toLocaleString()}</strong> 条</span>
              <span>{stats.failed == null ? '非 AC 未完整采集' : <>非 AC <strong className="no">{stats.failed.toLocaleString()}</strong> 条</>}</span>
              <span>{stats.activeDays} 个活跃日</span>
            </div>
            {!isTauri && recordSummary?.coverage === 'partial' && <p className="record-coverage-note">部分平台仅提供 AC 记录；失败提交和真实总提交数无法完整统计，下面只显示当前可获取的数据。</p>}
            {recordError && <div className="warning"><AlertTriangle size={14} />{recordError}</div>}
            <div className="ud-list">
              {loadingRecords && <div className="loading-block">读取提交记录…</div>}
              {!loadingRecords && !recordError && !groups.length && <div className="empty">最近 {days} 天没有提交记录。</div>}
              {groups.map((group) => (
                <div
                  className={`ud-day${selectedDay === group.day ? ' sel' : ''}${flashDay === group.day ? ' flash' : ''}`}
                  key={group.day}
                  ref={(node) => { dayRefs.current[group.day] = node; }}
                >
                  <div className="ud-day-head">
                    <strong>{group.day} {wd(group.day)}</strong>
                    <span>{group.total} 条 · 通过 {group.ac}</span>
                  </div>
                  {group.items.map((row) => <SubmissionRecordRow key={`${row.platform}-${row.submission_id}`} row={row} />)}
                </div>
              ))}
              {!loadingRecords && !recordError && recordOffset < recordTotal && <button type="button" className="btn-ghost ud-load-more" disabled={loadingMore} onClick={async () => {
                setLoadingMore(true);
                try {
                  const end = today();
                  const start = shiftDay(end, -(days - 1));
                  const next = await api.userPlatforms(userId, [], start, end, { limit: 500, offset: recordOffset });
                  setRecords((current) => [...current, ...(next.records || [])]);
                  setRecordOffset((next.offset || recordOffset) + (next.records?.length || 0));
                  setRecordTotal(next.total || recordTotal);
                  setRecordSummary(next.record_summary || recordSummary);
                } catch (reason) { setRecordError(String((reason as Error)?.message || reason)); }
                finally { setLoadingMore(false); }
              }}>{loadingMore ? '正在加载…' : `加载更多提交（${recordOffset.toLocaleString()} / ${recordTotal.toLocaleString()}）`}</button>}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

function TrendChart({ points, mode, hoverIdx, selectedDay, onHover, onSelect }: {
  points: TrendPoint[];
  mode: CountMode;
  hoverIdx: number | null;
  selectedDay: string | null;
  onHover: (i: number | null) => void;
  onSelect: (day: string) => void;
}) {
  const W = 640; const H = 265;
  const pad = { l: 36, r: 16, t: 22, b: 28 };
  // 曲线数值：本期去重用 count；全期去重/一并显示用 count_first（旧数据兜底回 count）
  const pointMain = (p: TrendPoint) => (mode === 'period' ? p.count : (p.count_first ?? p.count));
  const pointSub = (p: TrendPoint) => (mode === 'both' ? p.count : undefined);
  const max = Math.max(1, ...points.map(pointMain));
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const step = iw / Math.max(1, points.length);
  const x = (i: number) => pad.l + step * (i + 0.5);
  const y = (v: number) => pad.t + (1 - v / max) * ih;
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(pointMain(p)).toFixed(1)}`).join(' ');
  const area = `${line} L${x(points.length - 1).toFixed(1)},${(pad.t + ih).toFixed(1)} L${x(0).toFixed(1)},${(pad.t + ih).toFixed(1)} Z`;
  const ticks = [0, Math.floor(points.length / 2), points.length - 1];
  const dotEvery = points.length > 90 ? 5 : points.length > 40 ? 2 : 1;
  const hp = hoverIdx != null ? points[hoverIdx] : null;
  const tipMain = hp ? pointMain(hp) : 0;
  const tipSub = hp ? pointSub(hp) : undefined;
  return (
    <div className="chart-wrap" onMouseLeave={() => onHover(null)}>
      {hp && (
        <div
          className="chart-tip"
          style={{ left: `${Math.min(80, Math.max(20, ((hoverIdx! + 0.5) / points.length) * 100))}%` }}
        >
          <div className="tip-date">{hp.day} {wd(hp.day)}</div>
          <div className="tip-total">合计 {cnt(tipMain, tipSub)} 题</div>
          {PLATFORM_ORDER.filter((p) => {
            const by = hp.by[p];
            if (!by) return false;
            const v = mode === 'period' ? by.n : (by.n_first ?? by.n);
            return v > 0 || (mode === 'both' && by.n > 0);
          }).map((p) => {
            const by = hp.by[p]!;
            const v = mode === 'period' ? by.n : (by.n_first ?? by.n);
            const sub = mode === 'both' ? by.n : undefined;
            return (
              <div className="tip-row" key={p}>
                <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />
                {PLATFORM_META[p].name}
                <b>{cnt(v, sub)}</b>
                {by.approx && <i title="活动量口径">＊</i>}
              </div>
            );
          })}
          {tipMain === 0 && tipSub === undefined && <div className="tip-row muted">当日无记录</div>}
          <div className="tip-hint">点击跳转到该日明细 →</div>
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="trend-svg">
        <line x1={pad.l} y1={pad.t + ih} x2={W - pad.r} y2={pad.t + ih} className="trend-axis" />
        <line x1={pad.l} y1={pad.t} x2={pad.l} y2={pad.t + ih} className="trend-axis" />
        {[0.5, 1].map((f) => (
          <line key={f} x1={pad.l} y1={pad.t + f * ih} x2={W - pad.r} y2={pad.t + f * ih} className="trend-gline" />
        ))}
        <text x={4} y={pad.t + 9} className="rating-tick">{max}</text>
        <text x={4} y={pad.t + ih / 2} className="rating-tick">{Math.round(max / 2)}</text>
        <text x={4} y={pad.t + ih} className="rating-tick">0</text>
        <path d={area} className="trend-area" />
        <path d={line} className="trend-line" />
        {/* 每天的热区：悬停显示 tooltip、点击跳转到该日明细 */}
        {points.map((p, i) => (
          <rect
            key={p.day}
            x={pad.l + step * i} y={pad.t} width={step} height={ih}
            fill={p.day === selectedDay ? 'currentColor' : 'transparent'}
            className={p.day === selectedDay ? 'trend-selrect' : undefined}
            onMouseEnter={() => onHover(i)}
            onClick={() => onSelect(p.day)}
            style={{ cursor: 'pointer' }}
          />
        ))}
        {points.map((p, i) =>
          i % dotEvery === 0 || p.day === selectedDay ? (
            <circle key={p.day} cx={x(i)} cy={y(pointMain(p))} r={p.day === selectedDay ? 3.6 : 2.3}
              className={p.day === selectedDay ? 'trend-dot sel' : 'trend-dot'} style={{ pointerEvents: 'none' }} />
          ) : null
        )}
        {hoverIdx != null && (
          <line x1={x(hoverIdx)} y1={pad.t} x2={x(hoverIdx)} y2={pad.t + ih} className="trend-hoverline" style={{ pointerEvents: 'none' }} />
        )}
        {ticks.map((i) => (
          <text key={i} x={Math.min(W - 20, Math.max(pad.l, x(i)))} y={H - 7} className="rating-tick"
            textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}>
            {points[i]?.day.slice(5)}
          </text>
        ))}
      </svg>
    </div>
  );
}
