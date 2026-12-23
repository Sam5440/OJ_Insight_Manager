import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Code2, ExternalLink, RefreshCw, Search } from 'lucide-react';
import { api, isTauri } from '../lib/api';
import { PLATFORM_META, PLATFORM_ORDER } from '../lib/platforms';
import { errText } from '../lib/errors';
import type { Platform, ProblemSubmissionEntry, ProblemSubmissionGroup, RecordItem, SubmissionCode, UserLite } from '../types';
import { Select } from './ui/select';

/** 时间线里的一行：后端内联的 Entry 或回退接口返回的完整记录，字段名一致可统一渲染 */
type TimelineRow = ProblemSubmissionEntry | RecordItem;

const stamp = (epoch: number) =>
  new Date((epoch + 8 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' ');

const isAC = (row: TimelineRow) =>
  ['AC', 'OK', 'ACCEPTED'].includes(String(row.verdict || '').toUpperCase());

/** 题头摘要：首次 AC 时间 + AC 前提交次数；从未 AC 时给出总提交数 */
function groupMeta(group: ProblemSubmissionGroup) {
  const before = group.attempts_before_first_ac ?? 0;
  if (group.first_ac_at == null) return `尚未 AC · 共 ${group.submission_count} 次提交`;
  return `首次 AC ${stamp(group.first_ac_at)} · AC 前 ${before} 次提交`;
}

export default function SubmissionExplorer({ userId, users }: { userId: string; users: UserLite[] }) {
  const [selectedUser, setSelectedUser] = useState(userId);
  const [platform, setPlatform] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [query, setQuery] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [groups, setGroups] = useState<ProblemSubmissionGroup[]>([]);
  const [attempts, setAttempts] = useState<Record<string, TimelineRow[]>>({});
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [code, setCode] = useState<SubmissionCode | null>(null);
  const [codeError, setCodeError] = useState('');
  const [codeLoading, setCodeLoading] = useState(false);
  const isAdmin = !!localStorage.getItem('oj_admin_token') && !isTauri;

  useEffect(() => setSelectedUser(userId), [userId]);

  useEffect(() => {
    if (!selectedUser) { setGroups([]); setTotal(0); setOffset(0); return; }
    let alive = true;
    setLoading(true);
    setExpanded(null);
    api.userPlatforms(selectedUser, platform ? [platform as Platform] : [], start || null, end || null, { grouped: true, limit: 100, offset: 0, q: query || undefined })
      .then((data) => { if (alive) { setGroups(data.problem_groups || []); setTotal(data.total || 0); setOffset(data.offset || 0); setAttempts({}); setError(''); } })
      .catch((e) => { if (alive) setError(errText(e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [selectedUser, platform, start, end, query, refreshKey]);

  useEffect(() => {
    if (!code && !codeError && !codeLoading) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setCode(null); setCodeError(''); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [code, codeError, codeLoading]);

  const userOptions = users.map((user) => ({ value: user.id, label: user.name + (user.adminOnly ? ' 🔒' : '') }));
  const platformOptions = [{ value: '', label: '全部平台' }, ...PLATFORM_ORDER.map((p) => ({ value: p, label: PLATFORM_META[p].name }))];

  const openCode = async (platformId: Platform, submissionId: string) => {
    setCode(null); setCodeError(''); setCodeLoading(true);
    try { setCode(await api.submissionCode(selectedUser, platformId, submissionId)); }
    catch (e) { setCodeError(errText(e)); }
    finally { setCodeLoading(false); }
  };

  // 展开优先用列表接口已返回的 submissions；仅当缺失时才回退到再请求一次（兼容桌面分支与旧接口）
  const toggleGroup = async (group: ProblemSubmissionGroup) => {
    const key = group.platform + ':' + group.problem_key;
    if (expanded === key) { setExpanded(null); return; }
    setExpanded(key);
    if (attempts[key]) return;
    if (group.submissions?.length) {
      setAttempts((current) => ({ ...current, [key]: group.submissions as TimelineRow[] }));
      return;
    }
    try {
      const data = await api.userPlatforms(selectedUser, [group.platform as Platform], start || null, end || null, { problemKey: group.problem_key, limit: 5000, offset: 0 });
      setAttempts((current) => ({ ...current, [key]: data.records || [] }));
    } catch (reason) { setError(errText(reason)); }
  };

  return <>
    <header className="topbar">
      <div><small>SUBMISSIONS · UTC+8</small><h1>提交记录</h1><p>按成员、平台与日期筛选；每题默认显示首次 AC 时间与 AC 前提交次数，展开可看每一次提交。</p></div>
      <div className="topbar-actions">
        <button className="primary" onClick={() => setRefreshKey((v) => v + 1)} disabled={loading}>
          <RefreshCw size={15} className={loading ? 'spin' : ''} />刷新
        </button>
      </div>
    </header>
    <section className="panel submission-explorer">
      <div className="submission-filters">
        {users.length > 1 && <label>用户<Select ariaLabel="筛选用户" value={selectedUser} onValueChange={setSelectedUser} options={userOptions} /></label>}
        <label>平台<Select ariaLabel="筛选平台" value={platform} onValueChange={setPlatform} options={platformOptions} /></label>
        <label>开始日期<input type="date" value={start} max={end || undefined} onChange={(e) => setStart(e.target.value)} /></label>
        <label>结束日期<input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} /></label>
        <label className="submission-search"><span>搜索题目 / 语言</span><div><Search size={14} /><input placeholder="题目名称、编号或语言" value={query} onChange={(e) => setQuery(e.target.value)} /></div></label>
      </div>
      {error && <div className="warning">{error}</div>}
      <div className="submission-count">{loading ? '正在读取…' : `找到 ${total} 道题`}</div>
      {!loading && groups.length === 0 && <div className="empty">当前筛选下没有提交记录。</div>}
      <div className="submission-groups">{groups.map((group) => {
        const key = group.platform + ':' + group.problem_key;
        const platformId = group.platform as Platform;
        const rows = attempts[key] || [];
        const isOpen = expanded === key;
        const canFetchCode = isAdmin && ['codeforces', 'atcoder', 'qoj'].includes(platformId);
        const title = group.problem_id || group.problem_name || '未知题目';
        const showSub = !!group.problem_id && !!group.problem_name && group.problem_id !== group.problem_name;
        return <article className="submission-group" key={key}>
          <button type="button" className="submission-group-head" aria-expanded={isOpen} onClick={() => toggleGroup(group)}>
            <span className="submission-chevron" aria-hidden="true">{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</span>
            <span className="oj-badge" style={{ color: PLATFORM_META[platformId].accent, borderColor: PLATFORM_META[platformId].accent }}>{PLATFORM_META[platformId].short}</span>
            <span className="submission-problem"><strong>{title}</strong>{showSub && <small>{group.problem_name}</small>}</span>
            {group.difficulty && <span className="pill">难度 {group.difficulty}</span>}
            <span className="submission-group-meta" title="默认展示首次 AC 时间与 AC 前总提交次数">{groupMeta(group)}</span>
            <span className="submission-attempt-count">{group.submission_count} 条</span>
            <span className="submission-group-date">最近 {new Date(((group.latest_epoch_second || 0) + 8 * 3600) * 1000).toISOString().slice(0, 10)}</span>
          </button>
          {isOpen && <div className="submission-timeline">
            {!rows.length && <div className="submission-timeline-empty">正在读取该题的提交明细…</div>}
            {rows.map((row) => {
              const ac = isAC(row);
              const firstAc = !!group.first_ac_submission_id && String(row.submission_id) === String(group.first_ac_submission_id);
              return <div className={`submission-timeline-row${ac ? ' ac' : ''}`} key={String(row.submission_id)}>
                <span>{stamp(row.epoch_second)}</span>
                <span className="hide-sm">{row.language || '语言未知'}</span>
                <span className="verdict">{row.verdict || 'AC'}</span>
                {firstAc && <span className="submission-firstac">首个 AC</span>}
                {row.score != null && <span className="hide-sm">得分 {row.score}</span>}
                <code className="hide-sm">#{row.submission_id}</code>
                <span className="submission-timeline-actions">
                  {canFetchCode
                    ? <button className="btn-ghost" onClick={() => openCode(platformId, String(row.submission_id))}><Code2 size={13} />查看代码</button>
                    : row.problem_url && <a className="btn-ghost" href={row.problem_url} target="_blank" rel="noreferrer"><ExternalLink size={13} />站外提交</a>}
                </span>
              </div>;
            })}
          </div>}
        </article>;
      })}</div>
      {offset + groups.length < total && (
        <button className="btn-ghost submission-load-more" disabled={loading} onClick={async () => {
          const next = offset + 100;
          setLoading(true);
          try {
            const page = await api.userPlatforms(selectedUser, platform ? [platform as Platform] : [], start || null, end || null, { grouped: true, limit: 100, offset: next, q: query || undefined });
            setGroups((current) => [...current, ...(page.problem_groups || [])]);
            setTotal(page.total || 0);
            setOffset(next);
          } catch (reason) { setError(errText(reason)); }
          finally { setLoading(false); }
        }}>
          加载更多题目（{groups.length} / {total}）
        </button>
      )}
    </section>
    {(code || codeError || codeLoading) && (
      <div className="code-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) { setCode(null); setCodeError(''); } }}>
        <section className="panel code-modal" role="dialog" aria-modal="true">
          <div className="panel-head">
            <div><small>PUBLIC SUBMISSION SOURCE</small><h2>{code ? PLATFORM_META[code.platform].name + ' · #' + code.submission_id : '读取提交源码'}</h2></div>
            <button className="btn-ghost" onClick={() => { setCode(null); setCodeError(''); }}>关闭</button>
          </div>
          {codeLoading && <div className="loading-block">正在从平台读取公开代码…</div>}
          {codeError && <div className="warning">{codeError}</div>}
          {code && <><p className="muted">{code.language || '语言未知'}{code.truncated ? ' · 内容已截取至 1 MiB' : ''}</p><pre className="source-code">{code.code}</pre></>}
        </section>
      </div>
    )}
  </>;
}
