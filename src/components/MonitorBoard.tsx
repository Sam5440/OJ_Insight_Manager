import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Network } from 'lucide-react';
import { api } from '../lib/api';
import { PLATFORM_META, PLATFORM_ORDER } from '../lib/platforms';
import type { MonitorData, MonitorEntry, MonitorRecent } from '../types';

const fmtTime = (ts: number | null | undefined) =>
  ts ? new Date(ts).toLocaleTimeString('zh-CN', { hour12: false }) : '—';

const fmtFull = (ts: number | undefined | null) =>
  ts
    ? new Date(ts).toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '—';

/** 出口线路描述：默认本机直连，其余显示协议与地址 */
function proxyLabel(proxy: MonitorData['proxy'] | undefined | null) {
  if (!proxy || proxy.mode === 'direct') return '本机直连';
  const auth = proxy.username ? `${proxy.username}@` : '';
  return `${proxy.mode}://${auth}${proxy.host}:${proxy.port}`;
}

export default function MonitorBoard() {
  const [data, setData] = useState<MonitorData | null>(null);
  const [error, setError] = useState('');
  const [nowTick, setNowTick] = useState(Date.now());
  const load = useCallback(async () => {
    try { setData(await api.monitor()); setError(''); }
    catch (e) { setError(String((e as Error)?.message || e)); }
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, 2000);
    const tick = setInterval(() => setNowTick(Date.now()), 250);
    return () => { clearInterval(timer); clearInterval(tick); };
  }, [load]);

  return (
    <>
      <section className="panel mq-board">
        <div className="panel-head"><div><small>SYNC QUEUE MONITOR</small><h2>监控队列</h2>
          <p>横轴为各做题平台；每个用户展示抓取阶段、百分比进度与下次计划刷新。底层所有出站请求共用一个限流计时器。</p></div>
          <div className="mq-head-right">
            <span className="mq-proxy" title="抓取默认走电脑本机网络，可在管理后台按平台切换代理">
              <Network size={12} />出口 {proxyLabel(data?.proxy)}
            </span>
            <small className="muted">{data ? `刷新于 ${new Date(data.generatedAt).toLocaleTimeString('zh-CN', { hour12: false })} · 每 2 秒轮询` : '读取中…'}</small>
          </div>
        </div>
        {error && <div className="admin-error"><AlertTriangle size={14} />{error}</div>}
        <GateStrip hosts={data?.hosts || []} nowTick={nowTick} />
        <div className="mq-grid">
          {PLATFORM_ORDER.map((p) => {
            const col = data?.platforms.find((x) => x.platform === p);
            const entries = (col?.entries || []).slice().sort((a, b) => (b.kind === 'active' ? 1 : 0) - (a.kind === 'active' ? 1 : 0));
            const rolling = entries.length > 6;
            return (
              <div className="mq-col" key={p}>
                <header>
                  <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />
                  <strong>{PLATFORM_META[p].name}</strong>
                  <small>{entries.length} 人</small>
                </header>
                <div className={`mq-col-list${rolling ? ' rolling' : ''}`}>
                  <div className="mq-roll">
                    {(rolling ? [...entries, ...entries] : entries).map((e, i) => (
                      <EntryCard key={`${e.userId}-${i}`} entry={e} />
                    ))}
                    {!entries.length && <div className="mq-empty">暂无绑定用户</div>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <RecentPanel items={data?.recent || []} />

      <section className="panel">
        <div className="panel-head"><div><small>REQUEST LOG · 最近 200 条</small><h2>请求日志</h2>
          <p>所有经过共享限流计时器的平台请求（含状态码与耗时），最新在最上。</p></div></div>
        <div className="mq-logs">
          <table>
            <thead><tr><th>时间</th><th>平台</th><th>方法</th><th>路径</th><th>状态</th><th>耗时</th><th>错误</th></tr></thead>
            <tbody>
              {(data?.logs || []).map((l, i) => (
                <tr key={i} className={l.error || (l.status && l.status >= 400) ? 'bad' : ''}>
                  <td>{new Date(l.ts).toLocaleTimeString('zh-CN', { hour12: false })}.{String(l.ts % 1000).padStart(3, '0')}</td>
                  <td>{l.platform}</td>
                  <td>{l.method}</td>
                  <td className="mq-path">{l.path}</td>
                  <td>{l.status ?? '—'}</td>
                  <td>{l.ms != null ? `${l.ms}ms` : '—'}</td>
                  <td>{l.error || ''}</td>
                </tr>
              ))}
              {!data?.logs.length && <tr><td colSpan={7} className="mq-empty">暂无请求记录，触发一次同步后即可看到。</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

/** 队列里的单个用户：运行中显示阶段与进度条，空闲显示下次计划 */
function EntryCard({ entry }: { entry: MonitorEntry }) {
  return (
    <div className={`mq-item${entry.state ? ' active' : ''}`}>
      <div className="mq-id">
        {entry.state === 'running' ? <em className="mq-chip running">运行中</em>
          : entry.state === 'waiting' ? <em className="mq-chip waiting">排队中</em> : null}
        <strong>{entry.userName}</strong>
        <code>{entry.userId.slice(0, 9)}</code>
      </div>
      {entry.state ? (
        <>
          <small>来源 {entry.source === 'auto' ? '自动计划' : '手动'} · 排队 {fmtTime(entry.enqueuedAt)}</small>
          {entry.stage && (
            <div className="mq-stage">
              <span>{entry.stage}</span>
              <span className="mq-stage-status">{Math.round(entry.progress ?? 0)}%</span>
            </div>
          )}
          <div className="mq-progress" aria-label={`进度 ${Math.round(entry.progress ?? 0)}%`}>
            <i style={{ width: `${Math.max(2, Math.min(100, entry.progress ?? 0))}%` }} />
          </div>
        </>
      ) : (
        <small>
          {entry.nextAt
            ? <>下次刷新 {new Date(entry.nextAt).toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</>
            : <>未排入自动计划</>}
        </small>
      )}
      <small>上次成功 {fmtTime(entry.lastSuccessAt)}</small>
    </div>
  );
}

/** 最近结束的抓取任务：阶段轨迹 + 与上次的变化 + 上游原文样本 */
function RecentPanel({ items }: { items: MonitorRecent[] }) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [rawKey, setRawKey] = useState<string | null>(null);
  return (
    <section className="panel">
      <div className="panel-head"><div><small>RECENT FETCHES · {items.length}</small><h2>抓取原文与变化</h2>
        <p>每次同步结束记录抓取阶段、上游返回原文片段，并与上一次抓取对比提交量与题量的变化（含原文样本，仅管理员可见）。</p></div></div>
      {!items.length && <div className="empty">还没有已结束的抓取任务，触发一次同步后即可在这里看到原文与变化。</div>}
      <div className="mq-recent">
        {items.map((item) => {
          const key = `${item.key}-${item.finishedAt}`;
          const delta = item.changes?.delta_submissions;
          const tone = delta == null ? 'var(--faint)' : delta > 0 ? 'var(--ok)' : delta < 0 ? 'var(--bad)' : 'var(--faint)';
          const expanded = openKey === key;
          const showRaw = rawKey === key;
          return (
            <article className={`mq-recent-item${item.ok ? '' : ' bad'}`} key={key}>
              <button className="mq-recent-head" onClick={() => setOpenKey(expanded ? null : key)}>
                {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <span className="oj-badge" style={{ color: PLATFORM_META[item.platform]?.accent, borderColor: PLATFORM_META[item.platform]?.accent }}>
                  {PLATFORM_META[item.platform]?.short || item.platform}
                </span>
                <strong>{item.userName}</strong>
                <span className={`mq-recent-sum${item.ok ? '' : ' bad'}`}>{item.summary || (item.ok ? '成功' : '失败')}</span>
                {delta != null && <span className="mq-delta" style={{ color: tone }}>{delta > 0 ? '+' : ''}{delta} 条</span>}
                <small>{fmtFull(item.finishedAt)}</small>
                <small>{item.durationMs != null ? `${(item.durationMs / 1000).toFixed(1)}s` : ''}</small>
              </button>
              {expanded && (
                <div className="mq-recent-body">
                  <div className="mq-recent-grid">
                    <div>
                      <small className="mq-sub">抓取阶段</small>
                      <div className="mq-trace">
                        {(item.steps || []).map((step, i) => (
                          <div className="mq-trace-line" key={i}>
                            <span>{new Date(step.ts).toLocaleTimeString('zh-CN', { hour12: false })}</span>
                            <span>{step.label}{step.note ? ` · ${step.note}` : ''}</span>
                          </div>
                        ))}
                        {!(item.steps || []).length && <small className="muted">未记录阶段</small>}
                      </div>
                    </div>
                    <div>
                      <small className="mq-sub">与上次相比</small>
                      {item.changes ? (
                        <div className="mq-change-list">
                          <span>提交总数 <b>{item.changes.submissions ?? '—'}</b>{item.changes.previous_submissions != null ? `（上次 ${item.changes.previous_submissions}）` : '（首次抓取）'}</span>
                          <span>涉及题目 <b>{item.changes.problems ?? '—'}</b>{item.changes.previous_problems != null ? `（上次 ${item.changes.previous_problems}）` : ''}</span>
                          <span>活动量条目 <b>{item.changes.activities ?? '—'}</b>{item.changes.previous_activities != null ? `（上次 ${item.changes.previous_activities}）` : ''}</span>
                          {item.changes.prev_at && <small className="muted">上次抓取 {fmtFull(item.changes.prev_at)}</small>}
                        </div>
                      ) : <small className="muted">无对比数据</small>}
                    </div>
                  </div>
                  <div className="mq-raw-head">
                    <span>上游原文样本 · {(item.samples || []).length} 条</span>
                    <button className="mq-trace-toggle" onClick={() => setRawKey(showRaw ? null : key)}>{showRaw ? '收起原文' : '查看原文'}</button>
                  </div>
                  {showRaw && (item.samples || []).map((sample, i) => (
                    <div key={i}>
                      <div className="mq-raw-head">
                        <span className="mq-path" title={sample.url}>{sample.url}</span>
                        <span>HTTP {sample.status ?? '—'}{sample.bytes != null ? ` · ${sample.bytes} B` : ''}</span>
                      </div>
                      <pre className="mq-raw">{sample.sample}</pre>
                    </div>
                  ))}
                  {!showRaw && <small className="muted">原文默认折叠，点击「查看原文」可核对平台实际返回内容。</small>}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function GateStrip({ hosts, nowTick }: { hosts: MonitorData['hosts']; nowTick: number }) {
  if (!hosts.length) return null;
  const fmtCountdown = (nextAt: number | null) => {
    if (nextAt == null) return '空闲';
    const remain = nextAt - nowTick;
    if (remain <= 0) return '即将放行';
    return `${(remain / 1000).toFixed(1)}s`;
  };
  return <div className="gate-strip">
    {hosts.map((h) => (
      <div className="gate-host" key={h.platform} title={`累计 ${h.total} 次 · 运行中 ${h.running} · 排队 ${h.queued}`}>
        <strong>{h.platform}</strong>
        <span className={`gate-countdown${h.nextAt != null && h.nextAt - nowTick > 0 ? ' wait' : ' ready'}`}>{fmtCountdown(h.nextAt)}</span>
        <small>{h.running > 0 ? `${h.running} 在途` : ''}{h.queued > 0 ? ` · ${h.queued} 排队` : ''}{h.running === 0 && h.queued === 0 ? `累计 ${h.total}` : ''}</small>
      </div>
    ))}
  </div>;
}
