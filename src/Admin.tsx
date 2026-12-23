import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowLeft, Archive, Bell, Check, Copy, FileText, KeyRound, Layers, Link2, LogOut, Plus,
  RefreshCw, RotateCcw, Save, Settings2, Trash2, UsersRound,
} from 'lucide-react';
import MonitorBoard from './components/MonitorBoard';
import { adminApi, api } from './lib/api';
import { errText } from './lib/errors';
import { Select } from './components/ui/select';
import { PLATFORM_META, PLATFORM_ORDER } from './lib/platforms';
import { ThemeSwitcher, useTheme } from './lib/theme';
import type { AdminOverview, BackupInfo, NotifySettings, Platform, ProxyEntry, ProxyMode, ProxySettings, ScheduleSettings, ShareInfo, ThemeName, WeeklyReport } from './types';

const PROXY_MODES: Array<{ value: ProxyMode; label: string }> = [
  { value: 'direct', label: '本机直连' },
  { value: 'http', label: 'HTTP 代理' },
  { value: 'https', label: 'HTTPS 代理' },
  { value: 'socks5', label: 'SOCKS5 代理' },
];

const emptyProxy = (): ProxySettings => ({ mode: 'direct', host: '', port: 0, username: '', password: '', by_platform: {} });

type Tab = 'users' | 'groups' | 'schedule' | 'monitor' | 'security';

export default function AdminPage() {
  const [hasToken, setHasToken] = useState(() => !!localStorage.getItem('oj_admin_token'));
  const [theme, setTheme] = useTheme();
  if (!hasToken) return <Login onOk={() => setHasToken(true)} theme={theme} onChangeTheme={setTheme} />;
  return <Panel onLogout={() => setHasToken(false)} theme={theme} onChangeTheme={setTheme} />;
}

// ------------------------------------------------------------------- login

function Login({ onOk, theme, onChangeTheme }: { onOk: () => void; theme: ThemeName; onChangeTheme: (t: ThemeName) => void }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setError('');
    try { await adminApi.login(username, password); onOk(); }
    catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  };
  return (
    <div className="admin-shell">
      <div className="admin-login">
        <div className="admin-login-top">
          <div className="admin-login-mark" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <span key={i} />)}</div>
          <ThemeSwitcher theme={theme} onChange={onChangeTheme} compact />
        </div>
        <h1>OJ Insight 管理后台</h1>
        <p className="muted">登录后可管理用户组、用户与平台绑定、自动同步计划。</p>
        <label>用户名<input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" /></label>
        <label>密码<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} autoComplete="current-password" /></label>
        {error && <div className="admin-error"><AlertTriangle size={14} />{error}</div>}
        <button className="primary" onClick={submit} disabled={busy || !password}>{busy ? '登录中…' : '登录'}</button>
        <small className="muted">默认账号 admin / qwe123，登录后可在「安全设置」修改密码。</small>
        <a href="#/" className="admin-back"><ArrowLeft size={13} />返回前台</a>
      </div>
    </div>
  );
}

// -------------------------------------------------------------------- panel

function Panel({ onLogout, theme, onChangeTheme }: { onLogout: () => void; theme: ThemeName; onChangeTheme: (t: ThemeName) => void }) {
  const [tab, setTab] = useState<Tab>('users');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    try {
      setError('');
      setOverview(await adminApi.overview());
    } catch (e) {
      const msg = errText(e);
      if (msg.includes('未登录')) onLogout();
      else setError(msg);
    }
  }, [onLogout]);
  useEffect(() => { reload(); }, [reload]);
  return (
    <div className="admin-shell">
      <header className="admin-topbar">
        <div><small>OJ INSIGHT ADMIN</small><h1>管理后台</h1></div>
        <div className="topbar-actions">
          <ThemeSwitcher theme={theme} onChange={onChangeTheme} compact />
          <a className="btn-ghost" href="#/"><ArrowLeft size={14} />返回前台</a>
          <button className="btn-ghost" onClick={async () => { await adminApi.logout(); onLogout(); }}><LogOut size={14} />退出登录</button>
        </div>
      </header>
      <nav className="admin-tabs">
        <button className={tab === 'users' ? 'active' : ''} onClick={() => setTab('users')}><UsersRound size={15} />用户与绑定</button>
        <button className={tab === 'groups' ? 'active' : ''} onClick={() => setTab('groups')}><Layers size={15} />用户组</button>
        <button className={tab === 'schedule' ? 'active' : ''} onClick={() => setTab('schedule')}><Settings2 size={15} />同步计划</button>
        <button className={tab === 'monitor' ? 'active' : ''} onClick={() => setTab('monitor')}><Activity size={15} />监控队列</button>
        <button className={tab === 'security' ? 'active' : ''} onClick={() => setTab('security')}><KeyRound size={15} />安全设置</button>
      </nav>
      {error && <div className="warning"><AlertTriangle size={16} />{error}</div>}
      {!overview && !error && <div className="loading-block">读取中…</div>}
      {overview && tab === 'users' && <UsersTab overview={overview} reload={reload} />}
      {overview && tab === 'groups' && <GroupsTab overview={overview} reload={reload} />}
      {overview && tab === 'schedule' && <ScheduleTab settings={overview.settings} reload={reload} onGoMonitor={() => setTab('monitor')} />}
      {tab === 'monitor' && <MonitorTab />}
      {overview && tab === 'security' && <SecurityTab overview={overview} username={overview.username} onLogout={onLogout} reload={reload} />}
      {overview && <p className="muted admin-foot">当前登录：{overview.username} · 用户 {overview.users.length} 个 / 分组 {overview.groups.length} 个</p>}
    </div>
  );
}

function groupNameOf(overview: AdminOverview, id: string | null) {
  return overview.groups.find((g) => g.id === id)?.name || '未分组';
}

// -------------------------------------------------------------------- users

function UsersTab({ overview, reload }: { overview: AdminOverview; reload: () => Promise<void> }) {
  const [selectedId, setSelectedId] = useState<string>(overview.users[0]?.id || '');
  const selected = overview.users.find((u) => u.id === selectedId) || overview.users[0] || null;
  const idleMap = new Map((overview.idle || []).map((x) => [x.userId, x]));
  return (
    <div className="admin-users">
      <section className="panel admin-user-list">
        <div className="panel-head"><div><small>USERS</small><h2>用户列表</h2>
          <p>红点表示该用户已连续多日无任何活动（掉队预警，阈值见「同步计划 → 周报与通知」）。</p></div></div>
        <NewUserForm overview={overview} reload={reload} />
        <div className="admin-user-items">
          {overview.users.map((u) => {
            const idle = idleMap.get(u.id);
            return (
              <button key={u.id} className={selected?.id === u.id ? 'active' : ''} onClick={() => setSelectedId(u.id)}>
                <strong>{u.name}{u.adminOnly && <em className="private-badge" title="仅管理员登录后可见">仅管理员</em>}{idle && <em className="idle-badge" title={idle.idle_days === null ? '从未同步过数据' : `已 ${idle.idle_days} 天无活动`}>{idle.idle_days === null ? '从未同步' : `${idle.idle_days} 天未活跃`}</em>}</strong>
                <small>{groupNameOf(overview, u.groupId)} · {Object.values(u.accounts || {}).filter((a) => a.account).length} 个平台</small>
              </button>
            );
          })}
          {!overview.users.length && <div className="empty">还没有用户，先在上方新建。</div>}
        </div>
      </section>
      {selected && <UserEditor key={selected.id} user={selected} overview={overview} reload={reload} />}
    </div>
  );
}

function NewUserForm({ overview, reload }: { overview: AdminOverview; reload: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [groupId, setGroupId] = useState<string>('');
  const [adminOnly, setAdminOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try { await adminApi.upsertUser(null, name.trim(), groupId || null, adminOnly); setName(''); await reload(); }
    finally { setBusy(false); }
  };
  return (
    <div className="admin-inline-form">
      <input placeholder="新用户名称" value={name} onChange={(e) => setName(e.target.value)} />
      <Select ariaLabel="新用户分组" value={groupId} onValueChange={setGroupId} options={[{ value: '', label: '未分组' }, ...overview.groups.map((g) => ({ value: g.id, label: g.name }))]} />
      <label className="toggle-row admin-only-toggle" title="仅管理员登录后可见">
        <input type="checkbox" checked={adminOnly} onChange={(e) => setAdminOnly(e.target.checked)} />
        <span>仅管理员可见</span>
      </label>
      <button className="btn-ghost" onClick={add} disabled={busy || !name.trim()}><Plus size={14} />添加用户</button>
    </div>
  );
}

function UserEditor({ user, overview, reload }: { user: NonNullable<AdminOverview['users'][number]>; overview: AdminOverview; reload: () => Promise<void> }) {
  const [name, setName] = useState(user.name);
  const [groupId, setGroupId] = useState(user.groupId || '');
  const [adminOnly, setAdminOnly] = useState(!!user.adminOnly);
  const [bindings, setBindings] = useState<Record<string, { account: string; secret: string }>>(() => {
    const next: Record<string, { account: string; secret: string }> = {};
    for (const p of PLATFORM_ORDER) next[p] = { account: user.accounts?.[p]?.account || '', secret: user.accounts?.[p]?.secret || '' };
    return next;
  });
  const [jsonText, setJsonText] = useState(() => JSON.stringify(
    PLATFORM_ORDER
      .map((p) => ({ p, acc: user.accounts?.[p] }))
      .filter((x): x is { p: Platform; acc: { account: string; secret: string } } => !!x.acc?.account)
      .map(({ p, acc }) => ({ platform: p, account: acc.account, secret: acc.secret || '' })),
    null, 2,
  ));
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [syncing, setSyncing] = useState(false);

  // 某行的输入与服务器不一致时视为「未保存」，用于高亮提示。
  const profileDirty = name.trim() !== user.name || (groupId || null) !== (user.groupId ?? null) || adminOnly !== !!user.adminOnly;
  const isDirty = (p: Platform) =>
    (user.accounts?.[p]?.account || '') !== bindings[p].account ||
    (user.accounts?.[p]?.secret || '') !== bindings[p].secret;
  const hasDirty = profileDirty || PLATFORM_ORDER.some(isDirty);

  const say = (text: string, ok = true) => { setMsg({ text, ok }); window.setTimeout(() => setMsg(null), 3600); };

  const saveProfile = async () => {
    try { await adminApi.upsertUser(user.id, name.trim(), groupId || null, adminOnly); say('资料已保存'); await reload(); }
    catch (e) { say(errText(e), false); }
  };
  const saveBinding = async (platform: Platform) => {
    try {
      await adminApi.saveAccount(user.id, platform, bindings[platform].account, bindings[platform].secret);
      say(`${PLATFORM_META[platform].name} 绑定已保存`);
      // 只刷新概览数据；本地输入框状态保留，避免把其他行未保存的编辑冲掉。
      await reload();
    } catch (e) { say(errText(e), false); }
  };
  const saveAll = async () => {
    try {
      if (!name.trim()) throw new Error('用户名不能为空');
      // 先保存用户名/分组，再保存全部平台绑定——一个按钮搞定。
      if (profileDirty) await adminApi.upsertUser(user.id, name.trim(), groupId || null, adminOnly);
      for (const p of PLATFORM_ORDER) {
        await adminApi.saveAccount(user.id, p, bindings[p].account, bindings[p].secret);
      }
      say('用户资料与全部绑定已保存');
      await reload();
    } catch (e) { say(errText(e), false); }
  };
  const removeUser = async () => {
    if (!confirm(`删除用户「${user.name}」？其全部同步数据将被删除，不可恢复。`)) return;
    try { await adminApi.deleteUser(user.id); await reload(); }
    catch (e) { say(errText(e), false); }
  };
  const doSync = async (full: boolean) => {
    setSyncing(true);
    try {
      const r = await adminApi.sync(user.id, null, full);
      const fails = r.results.filter((x) => x.status !== 'ok').length;
      say(`同步完成：${r.results.length - fails} 成功 / ${fails} 失败`, fails === 0);
      await reload();
    } catch (e) { say(errText(e), false); }
    finally { setSyncing(false); }
  };
  const clearData = async () => {
    if (!confirm(`清空「${user.name}」的全部本地同步数据？账号绑定保留。`)) return;
    try { await adminApi.clearData(user.id, null); say('数据已清空'); await reload(); }
    catch (e) { say(errText(e), false); }
  };
  const importJson = async () => {
    try {
      const parsed = JSON.parse(jsonText);
      if (!Array.isArray(parsed)) throw new Error('JSON 必须是数组');
      for (const item of parsed) {
        if (!item || !PLATFORM_ORDER.includes(item.platform)) throw new Error(`未知平台：${item?.platform}`);
        await adminApi.saveAccount(user.id, item.platform, String(item.account ?? ''), String(item.secret ?? ''));
      }
      say(`已导入 ${parsed.length} 条绑定`); await reload();
    } catch (e) { say(`导入失败：${errText(e)}`, false); }
  };

  return (
    <section className="panel admin-user-editor">
      <div className="panel-head"><div><small>USER PROFILE</small><h2>编辑用户 · {user.name}{profileDirty ? '（资料未保存）' : ''}</h2></div>
        <div className="topbar-actions">
          <button className="primary" onClick={saveAll} disabled={syncing}><Save size={14} />{hasDirty ? '保存全部 *' : '保存全部'}</button>
          <button className="btn-ghost" onClick={() => doSync(false)} disabled={syncing}><RefreshCw size={14} className={syncing ? 'spin' : ''} />增量同步</button>
          <button className="btn-ghost" onClick={() => doSync(true)} disabled={syncing}>重建全部</button>
        </div>
      </div>
      {msg && <div className={`account-json-msg${msg.ok ? '' : ' error'}`}>{msg.text}</div>}
      <div className="admin-profile-row">
        <label>用户名{profileDirty && <em className="dirty-mark">未保存</em>}<input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') saveProfile(); }} /></label>
        <label>所属分组<Select value={groupId} onValueChange={setGroupId} options={[{ value: '', label: '未分组' }, ...overview.groups.map((g) => ({ value: g.id, label: g.name }))]} /></label>
        <label className="toggle-row admin-only-toggle" title="开启后：该用户不出现在排行榜、全站汇总、团队动态、提交记录等任何公开页面，只有管理员登录后可以查看其全部数据">
          <input type="checkbox" checked={adminOnly} onChange={(e) => setAdminOnly(e.target.checked)} />
          <span>仅管理员登录后可见{adminOnly ? '（已开启）' : ''}</span>
        </label>
        <div className="admin-profile-actions">
          <button className="btn-ghost" onClick={saveProfile}><Save size={14} />保存资料</button>
          <button className="btn-ghost danger" onClick={removeUser}><Trash2 size={14} />删除用户</button>
        </div>
      </div>
      <div className="admin-bindings">
        {PLATFORM_ORDER.map((p) => (
          <div className={`admin-binding-row${isDirty(p) ? ' dirty' : ''}`} key={p}>
            <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />
            <strong>{PLATFORM_META[p].name}{isDirty(p) && <em className="dirty-mark">未保存</em>}</strong>
            <input value={bindings[p].account} placeholder={PLATFORM_META[p].accountHint}
              onChange={(e) => setBindings({ ...bindings, [p]: { ...bindings[p], account: e.target.value } })}
              onKeyDown={(e) => { if (e.key === 'Enter') saveBinding(p); }} />
            {p === 'qoj'
              ? <input type="password" value={bindings[p].secret} placeholder={PLATFORM_META[p].secretHint}
                  onChange={(e) => setBindings({ ...bindings, [p]: { ...bindings[p], secret: e.target.value } })} />
              : <span />}
            <button className="btn-ghost" onClick={() => saveBinding(p)}>保存</button>
          </div>
        ))}
      </div>
      <div className="admin-json">
        <div className="panel-head"><div><small>BULK BINDING</small><h3>批量绑定 JSON</h3></div>
          <div className="topbar-actions">
            <button className="btn-ghost" onClick={() => navigator.clipboard.writeText(jsonText).then(() => say('已复制'))}><Save size={13} />复制</button>
            <button className="btn-ghost" onClick={importJson}><Check size={13} />导入</button>
          </div>
        </div>
        <textarea value={jsonText} onChange={(e) => setJsonText(e.target.value)} spellCheck={false}
          placeholder='[{ "platform": "codeforces", "account": "handle", "secret": "" }]' />
      </div>
      <div className="danger-zone">
        <div><strong>清空该用户数据</strong><p>删除此用户所有平台的提交缓存、活动统计与同步状态；账号绑定保留。</p></div>
        <button onClick={clearData}><Trash2 size={15} />清空数据</button>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------- groups

function GroupsTab({ overview, reload }: { overview: AdminOverview; reload: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const say = (text: string, ok = true) => { setMsg({ text, ok }); window.setTimeout(() => setMsg(null), 3600); };
  const membersOf = (id: string) => overview.users.filter((u) => u.groupId === id);
  const add = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try { await adminApi.upsertGroup(null, name.trim()); setName(''); say('分组已创建'); await reload(); }
    catch (e) { say(errText(e), false); }
    finally { setBusy(false); }
  };
  return (
    <section className="panel admin-groups">
      <div className="panel-head"><div><small>GROUPS</small><h2>用户组管理</h2><p>用户组用于在前台侧边栏对用户分组展示。</p></div></div>
      <div className="admin-inline-form">
        <input placeholder="新分组名称" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} />
        <button className="btn-ghost" onClick={add} disabled={busy || !name.trim()}><Plus size={14} />添加分组</button>
      </div>
      {msg && <div className={`account-json-msg${msg.ok ? '' : ' error'}`} style={{ marginBottom: 10 }}>{msg.text}</div>}
      <div className="admin-group-list">
        {overview.groups.map((g) => (
          <div className="admin-group-row" key={g.id}>
            <input value={edits[g.id] ?? g.name} onChange={(e) => setEdits({ ...edits, [g.id]: e.target.value })} />
            <small>{membersOf(g.id).length} 个成员</small>
            <button className="btn-ghost" onClick={async () => { try { await adminApi.upsertGroup(g.id, edits[g.id] ?? g.name); say('分组已保存'); await reload(); } catch (err) { say(errText(err), false); } }}>保存</button>
            <button className="btn-ghost danger" onClick={async () => {
              if (!confirm(`删除分组「${g.name}」？组内用户将移动到「未分组」。`)) return;
              try { await adminApi.deleteGroup(g.id); say('分组已删除'); await reload(); } catch (err) { say(errText(err), false); }
            }}><Trash2 size={13} />删除</button>
          </div>
        ))}
        {!overview.groups.length && <div className="empty">暂无分组。</div>}
      </div>
    </section>
  );
}

// ----------------------------------------------------------------- schedule

function slotPreview(schedule: ScheduleSettings, userNames: string[], count = 4) {
  const startHour = Math.min(23, Math.max(0, Math.floor(Number(schedule.startHour) || 0)));
  const intervalHours = Math.min(24, Math.max(1, Math.floor(Number(schedule.intervalHours) || 1)));
  const cands: number[] = [];
  const now = Date.now();
  const utc8Now = now + 8 * 3600 * 1000;
  const localMidnightUtc = Math.floor(utc8Now / 86400000) * 86400000;
  for (let d = -1; d <= 2; d++) {
    const dayStartUtc = localMidnightUtc + d * 86400000 - 8 * 3600 * 1000;
    for (let hour = startHour; hour < 24; hour += intervalHours) {
      cands.push(dayStartUtc + hour * 3600 * 1000);
    }
  }
  cands.sort((a, b) => a - b);
  return cands.filter((t) => t > now).slice(0, count).map((t) => ({ at: new Date(t), users: userNames.slice(0, 3) }));
}

const PERIOD_OPTIONS: Array<{ value: 'week' | 'month' | 'year' | 'total'; label: string }> = [
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'year', label: '本年' },
  { value: 'total', label: '总计' },
];

function ScheduleTab({ settings, reload, onGoMonitor }: { settings: AdminOverview['settings']; reload: () => Promise<void>; onGoMonitor: () => void }) {
  const [form, setForm] = useState<ScheduleSettings>(settings.schedule);
  const [defaultPeriod, setDefaultPeriod] = useState(settings.summary?.defaultPeriod || 'week');
  // 抓取出口：默认本机直连，可整体切换或按平台覆盖
  const [proxy, setProxy] = useState<ProxySettings>(() => ({ ...emptyProxy(), ...(settings.proxy || {}) }));
  const [ovPlatform, setOvPlatform] = useState<Platform | ''>('');
  const override = ovPlatform ? proxy.by_platform?.[ovPlatform] : undefined;
  const setProxyField = (key: 'host' | 'port' | 'username' | 'password', value: string | number) => {
    if (!ovPlatform) { setProxy((prev) => ({ ...prev, [key]: value })); return; }
    setProxy((prev) => {
      const byPlatform = { ...(prev.by_platform || {}) };
      const cur: ProxyEntry = byPlatform[ovPlatform] || { mode: prev.mode === 'direct' ? 'http' : prev.mode, host: prev.host, port: prev.port, username: prev.username, password: prev.password };
      byPlatform[ovPlatform] = { ...cur, [key]: value };
      return { ...prev, by_platform: byPlatform };
    });
  };
  const setProxyMode = (mode: ProxyMode) => {
    if (!ovPlatform) { setProxy((prev) => ({ ...prev, mode })); return; }
    setProxy((prev) => {
      const byPlatform = { ...(prev.by_platform || {}) };
      const cur: ProxyEntry = byPlatform[ovPlatform] || { mode, host: prev.host, port: prev.port, username: prev.username, password: prev.password };
      byPlatform[ovPlatform] = { ...cur, mode };
      return { ...prev, by_platform: byPlatform };
    });
  };
  const clearOverride = () => {
    if (!ovPlatform) return;
    setProxy((prev) => {
      const byPlatform = { ...(prev.by_platform || {}) };
      delete byPlatform[ovPlatform];
      return { ...prev, by_platform: byPlatform };
    });
  };
  const activeMode: ProxyMode = ovPlatform ? (override?.mode || 'direct') : proxy.mode;
  const activeHost = ovPlatform ? (override?.host || '') : proxy.host;
  const activePort = ovPlatform ? (override?.port || 0) : proxy.port;
  const activeUser = ovPlatform ? (override?.username || '') : proxy.username;
  const activePass = ovPlatform ? (override?.password || '') : proxy.password;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [syncAllRemaining, setSyncAllRemaining] = useState(0);
  const [syncAllBusy, setSyncAllBusy] = useState(false);
  const [syncAllMsg, setSyncAllMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const preview = useMemo(
    () => slotPreview(form, ['用户A', '用户B', '用户C']),
    [form],
  );
  // 轮询剩余待刷新用户数：入队后立即有反馈，其他会话触发的一轮也能看到
  const pollHealth = useCallback(async () => {
    try {
      const h = await api.health();
      setSyncAllRemaining(h.scheduler?.sync_all_remaining || 0);
    } catch { /* 服务暂不可达时保留上次状态 */ }
  }, []);
  useEffect(() => {
    pollHealth();
    const t = setInterval(pollHealth, 3000);
    return () => clearInterval(t);
  }, [pollHealth]);
  const save = async () => {
    setBusy(true); setMsg('');
    try {
      await adminApi.saveSettings({ schedule: form, summary: { defaultPeriod }, proxy });
      setMsg('已保存：同步计划与抓取出口立即生效，全站汇总默认周期已更新。');
      await reload();
    }
    catch (e) { setMsg(errText(e)); }
    finally { setBusy(false); }
  };
  const runSyncAll = async (full: boolean) => {
    if (full && !confirm('对全部用户执行全量重建？将重新抓取每个平台的历史数据，耗时长且对各 OJ 请求量大，确定继续？')) return;
    setSyncAllBusy(true); setSyncAllMsg(null);
    try {
      const r = await adminApi.syncAll(full);
      setSyncAllMsg({
        text: `已加入队列：${r.enqueued} 个用户将依次${full ? '全量重建' : '增量刷新'}${r.skipped ? `，跳过 ${r.skipped} 个未绑定账号的用户` : ''}。`,
        ok: true,
      });
      await pollHealth();
    } catch (e) { setSyncAllMsg({ text: errText(e), ok: false }); }
    finally { setSyncAllBusy(false); }
  };
  return (
    <div className="admin-stack">
      <section className="panel">
        <div className="panel-head"><div><small>AUTO SYNC SCHEDULE</small><h2>自动同步计划</h2><p>每天从指定小时开始，每隔固定小时数刷新一次（包含起始时刻）；同一时刻多个用户按顺序错开执行。</p></div></div>
        <div className="admin-form-grid">
          <label className="toggle-row">
            <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
            <span>启用自动同步{form.enabled ? '（已启用）' : '（已停用）'}</span>
          </label>
          <label>每日开始小时（0–23）<input type="number" min={0} max={23} value={form.startHour} onChange={(e) => setForm({ ...form, startHour: Math.min(23, Math.max(0, Math.floor(Number(e.target.value) || 0))) })} /></label>
          <label>刷新间隔（小时，1–24）<input type="number" min={1} max={24} value={form.intervalHours} onChange={(e) => setForm({ ...form, intervalHours: Math.min(24, Math.max(1, Math.floor(Number(e.target.value) || 1))) })} /></label>
          <label>用户间错开分钟（0–720）<input type="number" min={0} max={720} value={form.userStaggerMinutes} onChange={(e) => setForm({ ...form, userStaggerMinutes: Math.min(720, Math.max(0, Math.floor(Number(e.target.value) || 0))) })} /></label>
        </div>
        <div className="admin-preview">
          <small>下次执行预览（UTC+8）：</small>
          <ul>
            {preview.map(({ at }, i) => (
              <li key={i}>
                <strong>{at.toLocaleString('zh-CN', { hour12: false })}</strong>
                {form.enabled && (
                  <span>
                    {' '}→ 用户A {new Date(at.getTime()).toLocaleTimeString('zh-CN', { hour12: false })}
                    {form.userStaggerMinutes > 0 && <> · 用户B +{form.userStaggerMinutes}min · 用户C +{form.userStaggerMinutes * 2}min…</>}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <small className="muted">默认配置即需求值：从 0 点开始、每 4 小时（00:00 / 04:00 / …）、每个用户间隔 10 分钟。以上示例用户名仅作演示。</small>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><div><small>MANUAL SYNC ALL</small><h2>一键刷新全部用户</h2><p>立即把所有已绑定账号的用户加入同步队列：与自动计划共用同一条串行队列，按各平台限流依次执行；期间可随时在「监控队列」查看实时进度。</p></div></div>
        <div className="csv-actions">
          <button className="primary" onClick={() => runSyncAll(false)} disabled={syncAllBusy || syncAllRemaining > 0}>
            <RefreshCw size={15} className={syncAllRemaining > 0 ? 'spin' : ''} />
            {syncAllRemaining > 0 ? `正在刷新全部用户 · 剩余 ${syncAllRemaining} 人` : '一键刷新全部用户（增量）'}
          </button>
          <button className="btn-ghost" onClick={() => runSyncAll(true)} disabled={syncAllBusy || syncAllRemaining > 0}>全量重建全部用户</button>
          <button className="btn-ghost" onClick={onGoMonitor}><Activity size={15} />监控队列</button>
          {syncAllMsg && <span className={`account-json-msg${syncAllMsg.ok ? '' : ' error'}`}>{syncAllMsg.text}</span>}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><div><small>WEEKLY REPORT & NOTIFY</small><h2>周报与通知</h2><p>每周一自动生成上周周报（各组新解题数、排名变化、掉队名单）；配置 Webhook 后自动推送到群聊机器人。</p></div></div>
        <NotifyForm settings={settings.notify} reload={reload} />
      </section>

      <section className="panel">
        <div className="panel-head"><div><small>OUTBOUND NETWORK</small><h2>抓取网络（代理）</h2><p>默认走电脑本机网络直连；需要时可为全部平台设置同一个代理，或单独为某个平台覆盖。保存后下一次同步立即使用新线路。</p></div></div>
        <div className="proxy-chips">
          <button type="button" className={`compare-platform-chip${ovPlatform === '' ? ' active' : ''}`} onClick={() => setOvPlatform('')}>全局出口</button>
          {PLATFORM_ORDER.map((p) => {
            const hasOv = !!proxy.by_platform?.[p];
            return (
              <button key={p} type="button" className={`compare-platform-chip${ovPlatform === p ? ' active' : ''}${hasOv ? ' has-override' : ''}`} style={ovPlatform === p ? { borderColor: PLATFORM_META[p].accent, color: PLATFORM_META[p].accent } : undefined} onClick={() => setOvPlatform(p)}>
                <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />{PLATFORM_META[p].name}{hasOv ? ' · 已覆盖' : ''}
              </button>
            );
          })}
          <small className="muted">{ovPlatform ? `正在编辑 ${PLATFORM_META[ovPlatform].name} 的单独出口` : '正在编辑全部平台的默认出口'}</small>
        </div>
        <div className="admin-form-grid proxy-grid">
          <label>出口模式<Select ariaLabel="抓取出口模式" value={activeMode} onValueChange={(value) => setProxyMode(value as ProxyMode)} options={PROXY_MODES} /></label>
          {activeMode !== 'direct' && <>
            <label>代理主机<input value={activeHost} placeholder="127.0.0.1 或代理域名" onChange={(e) => setProxyField('host', e.target.value)} /></label>
            <label>端口<input type="number" min={1} max={65535} value={activePort || ''} placeholder="7890" onChange={(e) => setProxyField('port', Number(e.target.value))} /></label>
            <label>用户名（可选）<input value={activeUser} autoComplete="off" onChange={(e) => setProxyField('username', e.target.value)} /></label>
            <label>密码（可选）<input type="password" value={activePass} autoComplete="new-password" onChange={(e) => setProxyField('password', e.target.value)} /></label>
          </>}
        </div>
        <div className="csv-actions">
          <span className="muted proxy-hint">{activeMode === 'direct' ? '当前为直连：所有抓取请求直接走电脑网络。' : `当前经 ${activeMode}://${activeHost || '未填写'}:${activePort || '—'} 出站。`}</span>
          {ovPlatform && override && <button className="btn-ghost" onClick={clearOverride}>清除该平台覆盖（恢复跟随全局）</button>}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><div><small>SUMMARY DEFAULT PERIOD</small><h2>进度总览默认周期</h2><p>前台首次进入与刷新时默认选中的统计周期。</p></div></div>
        <div className="segmented seg-inline" style={{ width: 'max-content', marginBottom: 14 }}>
          {PERIOD_OPTIONS.map((p) => (
            <button key={p.value} className={defaultPeriod === p.value ? 'active' : ''} onClick={() => setDefaultPeriod(p.value)}>{p.label}</button>
          ))}
        </div>
        <div className="csv-actions">
          <button className="primary" onClick={save} disabled={busy}><Save size={15} />{busy ? '保存中…' : '保存全部设置'}</button>
          {msg && <span className={`account-json-msg${msg.includes('已保存') ? '' : ' error'}`}>{msg}</span>}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- 周报与通知

function NotifyForm({ settings, reload }: { settings: NotifySettings; reload: () => Promise<void> }) {
  const [form, setForm] = useState<NotifySettings>(settings);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [reports, setReports] = useState<WeeklyReport[] | null>(null);
  const [reportBusy, setReportBusy] = useState(false);
  const say = (text: string, ok = true) => { setMsg({ text, ok }); window.setTimeout(() => setMsg(null), 4200); };
  useEffect(() => { setForm(settings); }, [settings]);
  const save = async (extra?: Partial<NotifySettings>) => {
    setBusy(true);
    try {
      await adminApi.saveSettings({ notify: { ...form, ...extra } });
      await reload();
      return true;
    } catch (e) { say(errText(e), false); return false; }
    finally { setBusy(false); }
  };
  const loadReports = async () => {
    try { setReports(await adminApi.listReports(10)); } catch (e) { say(errText(e), false); }
  };
  const generate = async () => {
    setReportBusy(true);
    try {
      const r = await adminApi.generateReport();
      say(`已生成周报 ${r.week_start} ~ ${r.week_end}，并标记本周为已生成`);
      await loadReports();
    } catch (e) { say(errText(e), false); }
    finally { setReportBusy(false); }
  };
  const push = async (id: string) => {
    try { await adminApi.pushReport(id); say('已推送到 Webhook'); }
    catch (e) { say(errText(e), false); }
  };
  const test = async () => {
    setBusy(true);
    try { await adminApi.testWebhook(); say('测试消息已发送，请在群内确认'); }
    catch (e) { say(errText(e), false); }
    finally { setBusy(false); }
  };
  return <div className="notify-block">
    <div className="admin-form-grid">
      <label className="toggle-row">
        <input type="checkbox" checked={form.weekly_report} onChange={(e) => setForm({ ...form, weekly_report: e.target.checked })} />
        <span>每周一自动生成上周周报</span>
      </label>
      <label>掉队预警阈值（天）<input type="number" min={1} max={365} value={form.idle_days} onChange={(e) => setForm({ ...form, idle_days: Number(e.target.value) })} /></label>
      <label>Webhook 类型<Select value={form.webhook_type} onValueChange={(value) => setForm({ ...form, webhook_type: value as NotifySettings['webhook_type'] })} options={[{ value: 'generic', label: '通用（JSON text）' }, { value: 'wecom', label: '企业微信群机器人' }, { value: 'dingtalk', label: '钉钉群机器人' }, { value: 'feishu', label: '飞书群机器人' }]} /></label>
      <label className="notify-url">Webhook 地址<input value={form.webhook_url} placeholder="https://…（POST 推送地址）" onChange={(e) => setForm({ ...form, webhook_url: e.target.value })} /></label>
    </div>
    <div className="csv-actions">
      <button className="primary" onClick={() => save()} disabled={busy}><Save size={14} />保存通知设置</button>
      <button className="btn-ghost" onClick={test} disabled={busy || !form.webhook_url}><Bell size={14} />发送测试消息</button>
      <button className="btn-ghost" onClick={generate} disabled={reportBusy}><FileText size={14} />立即生成上周周报</button>
      <button className="btn-ghost" onClick={loadReports}><RefreshCw size={14} />查看历史周报</button>
      {msg && <span className={`account-json-msg${msg.ok ? '' : ' error'}`}>{msg.text}</span>}
    </div>
    {reports && <div className="report-list">
      {reports.map((r) => (
        <div className="report-row" key={r.id}>
          <FileText size={14} />
          <strong>{r.week_start} ~ {r.week_end}</strong>
          <small>{new Date(r.generated_at * 1000).toLocaleString('zh-CN', { hour12: false })} · 新解 {r.totals.cur} 题 · 活跃 {r.totals.active_users}/{r.totals.total_users} 人{r.idle.length ? ` · ${r.idle.length} 人掉队` : ''}</small>
          <button className="btn-ghost" onClick={() => push(r.id)} disabled={!form.webhook_url}>推送</button>
        </div>
      ))}
      {!reports.length && <div className="empty">还没有生成过周报。</div>}
    </div>}
  </div>;
}

// ----------------------------------------------------------------- security

const THEME_OPTIONS: Array<{ value: ThemeName; label: string }> = [
  { value: 'light', label: '亮色（默认）' },
  { value: 'dark', label: '暗色' },
];

function SecurityTab({ overview, username, onLogout, reload }: { overview: AdminOverview; username: string; onLogout: () => void; reload: () => Promise<void> }) {
  const [oldPassword, setOld] = useState('');
  const [newPassword, setNew] = useState('');
  const [repeat, setRepeat] = useState('');
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const change = async () => {
    if (newPassword !== repeat) { setMsg({ text: '两次输入的新密码不一致', ok: false }); return; }
    try {
      await adminApi.changePassword(oldPassword, newPassword);
      setMsg({ text: '密码已修改', ok: true });
      setOld(''); setNew(''); setRepeat('');
    } catch (e) { setMsg({ text: errText(e), ok: false }); }
  };
  const [theme, setTheme] = useState<ThemeName>(overview.settings.theme || 'light');
  const saveTheme = async (t: ThemeName) => {
    setTheme(t);
    document.documentElement.dataset.theme = t;
    try {
      await adminApi.saveSettings({ theme: t });
      setMsg({ text: '站点默认主题已更新（访客仍可在侧栏本地切换）', ok: true });
      await reload();
    } catch (e) { setMsg({ text: errText(e), ok: false }); }
  };
  return (
    <div className="admin-security-wide">
      <section className="panel admin-security">
        <div className="panel-head"><div><small>SECURITY</small><h2>安全设置</h2></div></div>
        <p className="muted">当前管理员：<strong>{username}</strong> · 登录连续失败 5 次将临时锁定（1 分钟起指数递增，上限 30 分钟）。</p>
        <div className="admin-form-grid">
          <label>原密码<input type="password" value={oldPassword} onChange={(e) => setOld(e.target.value)} /></label>
          <label>新密码（至少 6 位）<input type="password" value={newPassword} onChange={(e) => setNew(e.target.value)} /></label>
          <label>确认新密码<input type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} /></label>
        </div>
        {msg && <div className={`account-json-msg${msg.ok ? '' : ' error'}`}>{msg.text}</div>}
        <div className="csv-actions">
          <button className="primary" onClick={change} disabled={!oldPassword || newPassword.length < 6}>修改密码</button>
          <button className="btn-ghost" onClick={async () => { await adminApi.logout(); onLogout(); }}><LogOut size={14} />退出登录</button>
        </div>
      </section>
      <section className="panel admin-security">
        <div className="panel-head"><div><small>APPEARANCE</small><h2>站点默认主题</h2></div></div>
        <div className="segmented seg-inline" style={{ width: 'max-content' }}>
          {THEME_OPTIONS.map((t) => <button key={t.value} className={theme === t.value ? 'active' : ''} onClick={() => saveTheme(t.value)}>{t.label}</button>)}
        </div>
        <p className="muted" style={{ marginTop: 8 }}>所有访客默认使用该主题；前台侧栏底部可本地临时切换。</p>
      </section>
      <BackupPanel />
      <SharePanel overview={overview} />
    </div>
  );
}

// ---------------------------------------------------------------- 备份管理

function BackupPanel() {
  const [backups, setBackups] = useState<BackupInfo[] | null>(null);
  const [max, setMax] = useState(20);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const say = (text: string, ok = true) => { setMsg({ text, ok }); window.setTimeout(() => setMsg(null), 4200); };
  const load = async () => {
    try { const r = await adminApi.listBackups(); setBackups(r.backups); setMax(r.max); } catch (e) { say(errText(e), false); }
  };
  useEffect(() => { load(); }, []);
  const create = async () => {
    setBusy(true);
    try { const r = await adminApi.createBackup(); say(`备份完成：${r.name}（${(r.size / 1024).toFixed(1)} KB）`); await load(); }
    catch (e) { say(errText(e), false); }
    finally { setBusy(false); }
  };
  const restore = async (name: string) => {
    if (!confirm(`恢复备份「${name}」？当前数据将被覆盖（恢复前建议先手动备份一次）。`)) return;
    setBusy(true);
    try { await adminApi.restoreBackup(name); say('已恢复，页面数据将重新加载'); window.setTimeout(() => window.location.reload(), 1200); }
    catch (e) { say(errText(e), false); }
    finally { setBusy(false); }
  };
  const remove = async (name: string) => {
    if (!confirm(`删除备份「${name}」？不可恢复。`)) return;
    try { await adminApi.deleteBackup(name); await load(); }
    catch (e) { say(errText(e), false); }
  };
  const fmtSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024).toFixed(1)} KB`);
  return <section className="panel admin-security">
    <div className="panel-head"><div><small>BACKUPS</small><h2>数据备份</h2>
      <p>自动备份：每天首个同步槽位自动创建一份，滚动保留最近 {max} 份。恢复会整体覆盖当前数据。</p></div></div>
    <div className="csv-actions" style={{ marginBottom: 12 }}>
      <button className="primary" onClick={create} disabled={busy}><Archive size={14} />立即备份</button>
      <button className="btn-ghost" onClick={load}><RefreshCw size={14} />刷新列表</button>
      {msg && <span className={`account-json-msg${msg.ok ? '' : ' error'}`}>{msg.text}</span>}
    </div>
    {backups && <div className="backup-list">
      {backups.map((b) => (
        <div className="backup-row" key={b.name}>
          <Archive size={13} />
          <code>{b.name}</code>
          <small>{fmtSize(b.size)} · {b.createdAt ? new Date(b.createdAt * 1000).toLocaleString('zh-CN', { hour12: false }) : ''}</small>
          <button className="btn-ghost" onClick={() => restore(b.name)} disabled={busy}><RotateCcw size={12} />恢复</button>
          <button className="btn-ghost danger" onClick={() => remove(b.name)}><Trash2 size={12} /></button>
        </div>
      ))}
      {!backups.length && <div className="empty">暂无备份，点击「立即备份」创建第一份。</div>}
    </div>}
  </section>;
}

// ---------------------------------------------------------------- 分享管理

function SharePanel({ overview }: { overview: AdminOverview }) {
  const [shares, setShares] = useState<ShareInfo[] | null>(null);
  const [scope, setScope] = useState<'user' | 'group'>('user');
  const [targetId, setTargetId] = useState('');
  const [expiresDays, setExpiresDays] = useState('30');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const say = (text: string, ok = true) => { setMsg({ text, ok }); window.setTimeout(() => setMsg(null), 5000); };
  const load = useCallback(async () => {
    try { setShares(await adminApi.listShares()); } catch (e) { say(errText(e), false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setTargetId(''); }, [scope]);
  const create = async () => {
    if (!targetId) { say('请选择要分享的用户或分组', false); return; }
    setBusy(true);
    try {
      await adminApi.createShare({ scope, target_id: targetId, expires_days: expiresDays ? Number(expiresDays) : null, note });
      say('分享已创建，点击行内「复制」获取链接');
      setNote('');
      await load();
    } catch (e) { say(errText(e), false); }
    finally { setBusy(false); }
  };
  const remove = async (token: string) => {
    if (!confirm('删除该分享？链接将立即失效。')) return;
    try { await adminApi.deleteShare(token); await load(); }
    catch (e) { say(errText(e), false); }
  };
  const linkOf = (s: ShareInfo) => `${window.location.origin}/#/share/${s.token}`;
  const copy = async (s: ShareInfo) => {
    try { await navigator.clipboard.writeText(linkOf(s)); say('链接已复制'); }
    catch { say(`复制失败，请手动复制：${linkOf(s)}`, false); }
  };
  const nameOf = (s: ShareInfo) => s.scope === 'user'
    ? overview.users.find((u) => u.id === s.target_id)?.name || s.target_id
    : overview.groups.find((g) => g.id === s.target_id)?.name || s.target_id;
  return <section className="panel admin-security admin-share">
    <div className="panel-head"><div><small>PUBLIC SHARES</small><h2>公开分享</h2>
      <p>生成只读分享链接：成员可对外展示自己的刷题数据或分组周榜，不含任何账号凭据，可设置过期天数。</p></div></div>
    <div className="admin-inline-form">
      <Select ariaLabel="分享类型" value={scope} onValueChange={(value) => { setScope(value as 'user' | 'group'); setTargetId(''); }} options={[{ value: 'user', label: '分享用户' }, { value: 'group', label: '分享分组' }]} />
      <Select ariaLabel="分享目标" value={targetId} onValueChange={setTargetId} options={[{ value: '', label: '选择' + (scope === 'user' ? '用户' : '分组') + '…' }, ...(scope === 'user' ? overview.users.map((u) => ({ value: u.id, label: u.name + (u.adminOnly ? '（仅管理员可见，分享链接对外无效）' : '') })) : overview.groups.map((g) => ({ value: g.id, label: g.name })))]} />
      <input type="number" min={0} placeholder="有效天数（0=永久）" value={expiresDays} onChange={(e) => setExpiresDays(e.target.value)} style={{ maxWidth: 150 }} />
      <input placeholder="备注（可选）" value={note} onChange={(e) => setNote(e.target.value)} style={{ maxWidth: 160 }} />
      <button className="btn-ghost" onClick={create} disabled={busy || !targetId}><Plus size={14} />创建分享</button>
    </div>
    {msg && <div className={`account-json-msg${msg.ok ? '' : ' error'}`} style={{ marginBottom: 10 }}>{msg.text}</div>}
    {shares && <div className="share-list">
      {shares.map((s) => (
        <div className="share-row" key={s.token}>
          <Link2 size={13} />
          <strong>{nameOf(s)}</strong>
          <small>{s.scope === 'user' ? '用户' : '分组'} · {s.expires_at ? `${new Date(s.expires_at * 1000).toLocaleDateString('zh-CN')} 过期` : '永久'}{s.note ? ` · ${s.note}` : ''}</small>
          <code className="share-link">{linkOf(s)}</code>
          <button className="btn-ghost" onClick={() => copy(s)}><Copy size={12} />复制</button>
          <button className="btn-ghost danger" onClick={() => remove(s.token)}><Trash2 size={12} /></button>
        </div>
      ))}
      {!shares.length && <div className="empty">还没有创建分享链接。</div>}
    </div>}
  </section>;
}


// ---------------------------------------------------------------- 监控队列

function MonitorTab() {
  return <MonitorBoard />;
}
