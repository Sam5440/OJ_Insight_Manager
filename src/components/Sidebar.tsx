import { Activity, BarChart3, CircleHelp, Database, Download, FileText, LayoutDashboard, ListOrdered, Moon, Settings2, ShieldCheck, Sun, Sunset, TrendingUp, Users } from 'lucide-react';
import { PLATFORM_META, PLATFORM_ORDER } from '../lib/platforms';
import type { GroupInfo, Platform, ThemeName, UserLite } from '../types';

export type Page = 'overview' | 'summary' | 'leaderboard' | 'feed' | 'monitor' | 'export' | 'report' | 'data' | 'settings' | 'about' | Platform;

const THEME_ICONS: Record<ThemeName, typeof Moon> = { dark: Moon, light: Sun, gray: Sunset };
const THEME_ORDER: ThemeName[] = ['dark', 'light', 'gray'];
const THEME_LABEL: Record<ThemeName, string> = { dark: '深色', light: '浅色', gray: '灰色' };

export default function Sidebar({ page, onChange, users, groups, currentUserId, onChangeUser, open, onClose, isAdmin, theme, onChangeTheme }: {
  page: Page;
  onChange: (page: Page) => void;
  users: UserLite[];
  groups: GroupInfo[];
  currentUserId: string;
  onChangeUser: (id: string) => void;
  open?: boolean;
  onClose?: () => void;
  isAdmin?: boolean;
  theme?: ThemeName;
  onChangeTheme?: (t: ThemeName) => void;
}) {
  const ordered = [...groups.map((g) => ({ id: g.id as string | null, name: g.name })), { id: null, name: '未分组' }];
  const go = (p: Page) => { onChange(p); onClose?.(); };
  const pick = (id: string) => { onChangeUser(id); onClose?.(); };
  const curTheme: ThemeName = theme && THEME_ORDER.includes(theme) ? theme : 'dark';
  const ThemeIcon = THEME_ICONS[curTheme];
  const cycleTheme = () => {
    const next = THEME_ORDER[(THEME_ORDER.indexOf(curTheme) + 1) % THEME_ORDER.length];
    onChangeTheme?.(next);
  };
  return (
    <>
      {open && <button className="sidebar-backdrop" onClick={onClose} aria-label="关闭导航" />}
      <aside className={`sidebar${open ? ' open' : ''}`}>
        <div className="brand" onClick={() => go('overview')}>
          <div className="brand-mark"><span /><span /><span /><span /></div>
          <div><strong>OJ Insight</strong><small>Competitive Programming Analytics</small></div>
        </div>
        <div className="user-switcher">
          <Users size={14} />
          <select value={currentUserId} onChange={(e) => pick(e.target.value)}>
            {ordered.map((g) => {
              const members = users.filter((u) => (u.groupId ?? null) === g.id);
              if (!members.length) return null;
              return (
                <optgroup key={g.name} label={g.name}>
                  {members.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </optgroup>
              );
            })}
          </select>
        </div>
        <nav>
          <button className={page === 'overview' ? 'active' : ''} onClick={() => go('overview')}><LayoutDashboard size={17} />总览</button>
          <button className={page === 'summary' ? 'active' : ''} onClick={() => go('summary')}><Users size={17} />全站汇总</button>
          <button className={page === 'leaderboard' ? 'active' : ''} onClick={() => go('leaderboard')}><ListOrdered size={17} />排行榜</button>
          <button className={page === 'feed' ? 'active' : ''} onClick={() => go('feed')}><TrendingUp size={17} />团队动态</button>
          <button className={page === 'monitor' ? 'active' : ''} onClick={() => go('monitor')}><Activity size={17} />监控队列</button>
          <div className="nav-title">PLATFORMS</div>
          {PLATFORM_ORDER.map((p) => (
            <button key={p} className={page === p ? 'active' : ''} onClick={() => go(p)}>
              <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />{PLATFORM_META[p].name}
            </button>
          ))}
          <div className="nav-title">TOOLS</div>
          <button className={page === 'about' ? 'active' : ''} onClick={() => go('about')}><CircleHelp size={17} />关于</button>
          {isAdmin && <>
            <button className={page === 'export' ? 'active' : ''} onClick={() => go('export')}><Download size={17} />导出</button>
            <button className={page === 'report' ? 'active' : ''} onClick={() => go('report')}><FileText size={17} />报告</button>
            <button className={page === 'data' ? 'active' : ''} onClick={() => go('data')}><Database size={17} />数据源</button>
            <button className={page === 'settings' ? 'active' : ''} onClick={() => go('settings')}><Settings2 size={17} />账号绑定</button>
          </>}
        </nav>
        <div className="sidebar-foot">
          <a href="#/admin" onClick={onClose}><ShieldCheck size={13} /> 管理后台</a>
          {onChangeTheme && <button className="theme-toggle" onClick={cycleTheme} title={`主题：${THEME_LABEL[curTheme]}（点击切换）`}>
            <ThemeIcon size={13} /> {THEME_LABEL[curTheme]}
          </button>}
          <span><BarChart3 size={14} /> Local-first · SQLite</span>
        </div>
      </aside>
    </>
  );
}
