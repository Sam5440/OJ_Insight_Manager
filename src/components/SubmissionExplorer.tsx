import { useEffect, useMemo, useState } from 'react';
import { Code2, ExternalLink, RefreshCw, Search } from 'lucide-react';
import { api, isTauri } from '../lib/api';
import { PLATFORM_META, PLATFORM_ORDER } from '../lib/platforms';
import { errText } from '../lib/errors';
import type { Platform, ProblemSubmissionGroup, RecordItem, SubmissionCode, UserLite } from '../types';
import { Select } from './ui/select';

export default function SubmissionExplorer({ userId, users }: { userId: string; users: UserLite[] }) {
  const [selectedUser, setSelectedUser] = useState(userId);
  const [platform, setPlatform] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [query, setQuery] = useState('');
  const [groups, setGroups] = useState<ProblemSubmissionGroup[]>([]);
  const [attempts, setAttempts] = useState<Record<string, RecordItem[]>>({});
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
    let alive = true;
    setLoading(true);
    api.userPlatforms(selectedUser, platform ? [platform as Platform] : [], start || null, end || null, { grouped: true, limit: 100, offset: 0, q: query || undefined })
      .then((data) => { if (alive) { setGroups(data.problem_groups || []); setTotal(data.total || 0); setOffset(data.offset || 0); setAttempts({}); setError(''); } })
      .catch((e) => { if (alive) setError(errText(e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [selectedUser, platform, start, end, query]);
  const userOptions = users.map((user) => ({ value: user.id, label: user.name + (user.adminOnly ? ' 🔒' : '') }));
  const platformOptions = [{ value: '', label: '全部平台' }, ...PLATFORM_ORDER.map((p) => ({ value: p, label: PLATFORM_META[p].name }))];
  const openCode = async (row: RecordItem) => {
    setCode(null); setCodeError(''); setCodeLoading(true);
    try { setCode(await api.submissionCode(row.userId || selectedUser, row.platform, row.submission_id)); }
    catch (e) { setCodeError(errText(e)); }
    finally { setCodeLoading(false); }
  };
  const toggleGroup = async (group: ProblemSubmissionGroup) => {
    const key = group.platform + ':' + group.problem_key;
    if (expanded === key) { setExpanded(null); return; }
    setExpanded(key);
    if (attempts[key]) return;
    try {
      const data = await api.userPlatforms(selectedUser, [group.platform as Platform], start || null, end || null, { problemKey: group.problem_key, limit: 5000, offset: 0 });
      setAttempts((current) => ({ ...current, [key]: data.records || [] }));
    } catch (reason) { setError(errText(reason)); }
  };
  return <>
    <header className="topbar"><div><small>SUBMISSIONS · UTC+8</small><h1>提交记录</h1><p>按成员、平台与日期筛选，展开题目查看每一条已同步提交和可用的判题结果。</p></div>
      <button className="primary" onClick={() => { setQuery((value) => value); setOffset(0); }} disabled={loading}><RefreshCw size={15} className={loading ? 'spin' : ''}/>刷新</button></header>
    <section className="panel submission-explorer">
      <div className="submission-filters">
        {users.length > 1 && <label>用户<Select ariaLabel="筛选用户" value={selectedUser} onValueChange={setSelectedUser} options={userOptions} /></label>}
        <label>平台<Select ariaLabel="筛选平台" value={platform} onValueChange={setPlatform} options={platformOptions} /></label>
        <label>开始日期<input type="date" value={start} max={end || undefined} onChange={(e) => setStart(e.target.value)} /></label>
        <label>结束日期<input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} /></label>
        <label className="submission-search"><span>搜索题目 / 语言</span><div><Search size={14}/><input placeholder="题目名称、编号或语言" value={query} onChange={(e) => setQuery(e.target.value)}/></div></label>
      </div>
      {error && <div className="warning">{error}</div>}
      <div className="submission-count">{loading ? '正在读取…' : '找到 ' + total + ' 道题'}</div>
      {!loading && groups.length === 0 && <div className="empty">当前筛选下没有提交记录。</div>}
      <div className="submission-groups">{groups.map((group) => {
        const key = group.platform + ':' + group.problem_key;
        const platformId = group.platform as Platform;
        return <article className="submission-group" key={key}>
          <button className="submission-group-head" onClick={() => toggleGroup(group)}>
            <span className="oj-badge" style={{ color: PLATFORM_META[platformId].accent, borderColor: PLATFORM_META[platformId].accent }}>{PLATFORM_META[platformId].short}</span>
            <span className="submission-problem"><strong>{group.problem_id || group.problem_name || '未知题目'}</strong><small>{group.problem_name}</small></span>
            {group.difficulty && <span className="pill">难度 {group.difficulty}</span>}
            <span className="submission-attempt-count">{group.submission_count} 条记录 · {group.platform === 'luogu' || group.platform === 'leetcode' ? '活动量' : 'AC/尝试'}</span>
            <span className="submission-group-date">最近 {new Date(((group.latest_epoch_second || 0) + 8 * 3600) * 1000).toISOString().slice(0, 10)}</span>
          </button>
          {expanded === key && <div className="submission-attempts">{(attempts[key] || []).map((attempt) => <div className="submission-attempt" key={attempt.submission_id}>
            <span>{new Date((attempt.epoch_second + 8 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' ')}</span>
            <span>{attempt.language || '语言未知'}</span><span className="submission-verdict">{attempt.verdict || 'AC'}</span>{attempt.score != null && <span>得分 {attempt.score}</span>}<code>#{attempt.submission_id}</code>
            {attempt.problem_url && <a href={attempt.problem_url} target="_blank" rel="noreferrer" aria-label="打开题目"><ExternalLink size={14}/></a>}
            {isAdmin && ['codeforces', 'atcoder', 'qoj'].includes(attempt.platform) && <button className="btn-ghost" onClick={() => openCode(attempt)}><Code2 size={14}/>查看代码</button>}
          </div>)}</div>}
        </article>;
      })}</div>
      {offset + groups.length < total && <button className="btn-ghost" onClick={async () => { const next = offset + 100; setLoading(true); try { const page = await api.userPlatforms(selectedUser, platform ? [platform as Platform] : [], start || null, end || null, { grouped: true, limit: 100, offset: next, q: query || undefined }); setGroups((current) => [...current, ...(page.problem_groups || [])]); setTotal(page.total || 0); setOffset(next); } catch (reason) { setError(errText(reason)); } finally { setLoading(false); } }}>加载更多题目</button>}
    </section>
    {(code || codeError || codeLoading) && <div className="code-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) { setCode(null); setCodeError(''); } }}>
      <section className="panel code-modal"><div className="panel-head"><div><small>PUBLIC SUBMISSION SOURCE</small><h2>{code ? PLATFORM_META[code.platform].name + ' · #' + code.submission_id : '读取提交源码'}</h2></div><button className="btn-ghost" onClick={() => { setCode(null); setCodeError(''); }}>关闭</button></div>
        {codeLoading && <div className="loading-block">正在从平台读取公开代码…</div>}{codeError && <div className="warning">{codeError}</div>}
        {code && <><p className="muted">{code.language || '语言未知'}{code.truncated ? ' · 内容已截取至 1 MiB' : ''}</p><pre className="source-code">{code.code}</pre></>}
      </section>
    </div>}
  </>;
}
