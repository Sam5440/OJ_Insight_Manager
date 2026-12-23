import { useEffect, useState } from 'react';
import { Code2, ExternalLink, RefreshCw, Search } from 'lucide-react';
import { api, isTauri } from '../lib/api';
import { PLATFORM_META, PLATFORM_ORDER } from '../lib/platforms';
import { errText } from '../lib/errors';
import type { Platform, ProblemSubmissionGroup, SubmissionCode, UserLite } from '../types';
import { Select } from './ui/select';
import { ProblemGroupCard, type TimelineItem } from './RecordsSurface';

type TimelineRow = TimelineItem;

export default function SubmissionExplorer({ userId, users }: { userId: string; users: UserLite[] }) {
  const [selectedUser, setSelectedUser] = useState(userId);
  const [platform, setPlatform] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [query, setQuery] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [groups, setGroups] = useState<ProblemSubmissionGroup[]>([]);
  const [attempts, setAttempts] = useState<Record<string, TimelineRow[]>>({});
  const [attemptErrors, setAttemptErrors] = useState<Record<string, string>>({});
  const [loadingGroup, setLoadingGroup] = useState<string | null>(null);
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
      .then((data) => { if (alive) { setGroups(data.problem_groups || []); setTotal(data.total || 0); setOffset((data.offset || 0) + (data.problem_groups?.length || 0)); setAttempts({}); setAttemptErrors({}); setError(''); } })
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
    setAttemptErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    if (group.submissions?.length) {
      setAttempts((current) => ({ ...current, [key]: group.submissions as TimelineRow[] }));
      return;
    }
    setLoadingGroup(key);
    try {
      if (!group.platform) { setAttempts((current) => ({ ...current, [key]: [] })); return; }
      const data = await api.userPlatforms(selectedUser, [group.platform], start || null, end || null, { problemKey: group.problem_key, limit: 5000, offset: 0 });
      setAttempts((current) => ({ ...current, [key]: data.records || [] }));
    } catch (reason) {
      const msg = errText(reason);
      setAttemptErrors((current) => ({ ...current, [key]: msg }));
      setError(msg);
    } finally {
      setLoadingGroup((current) => (current === key ? null : current));
    }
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
        const key = `${group.platform || ''}:${group.problem_key}`;
        const platformId = group.platform;
        const canFetchCode = !!platformId && isAdmin && ['codeforces', 'atcoder', 'qoj'].includes(platformId);
        const actionRow = (row: TimelineItem) => canFetchCode && platformId
          ? <button type="button" className="btn-ghost" onClick={() => openCode(platformId, String(row.submission_id))}><Code2 size={13} />查看代码</button>
          : row.problem_url && <a className="btn-ghost" href={row.problem_url} target="_blank" rel="noreferrer"><ExternalLink size={13} />打开题目</a>;
        return <ProblemGroupCard key={key} group={group} open={expanded === key} rows={attempts[key] || []} loading={loadingGroup === key && !attemptErrors[key]} onToggle={() => void toggleGroup(group)} renderActions={actionRow} />;
      })}</div>
      {offset < total && <button type="button" className="btn-ghost submission-load-more" disabled={loading} onClick={async () => {
        const next = offset;
        setLoading(true);
        try {
          const page = await api.userPlatforms(selectedUser, platform ? [platform as Platform] : [], start || null, end || null, { grouped: true, limit: 100, offset: next, q: query || undefined });
          setGroups((current) => [...current, ...(page.problem_groups || [])]);
          setTotal(page.total || 0);
          setOffset((page.offset || next) + (page.problem_groups?.length || 0));
        } catch (reason) { setError(errText(reason)); }
        finally { setLoading(false); }
      }}>加载更多题目（{groups.length} / {total}）</button>}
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
