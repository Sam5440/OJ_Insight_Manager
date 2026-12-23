import type { CSSProperties } from 'react';
import { Activity, BarChart3, ChartNoAxesCombined, CircleHelp, Database, Download, FileText, LayoutDashboard, Settings2, ShieldCheck, TrendingUp, Users } from 'lucide-react';
import { isTauri } from '../lib/api';
import { PLATFORM_META, PLATFORM_ORDER } from '../lib/platforms';
import { ThemeSwitcher } from '../lib/theme';
import type { GroupInfo, Platform, ThemeName, UserLite } from '../types';
import { Select, type SelectOption } from './ui/select';

export type Page = 'overview' | 'insights' | 'feed' | 'monitor' | 'submissions' | 'compare' | 'export' | 'report' | 'data' | 'settings' | 'about' | Platform;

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
  const groupNameMap = new Map(groups.map((g) => [g.id, g.name]));
  const orderedGroups = [...groups.map((g) => g.id as string | null), null];
  const userOptions: SelectOption[] = [];
  for (const gid of orderedGroups) {
    const label = gid ? (groupNameMap.get(gid) || '未分组') : '未分组';
    for (const user of users) {
      if ((user.groupId ?? null) === gid) {
        userOptions.push({
          value: user.id,
          label: user.name + (user.adminOnly ? ' 🔒' : ''),
          group: groups.length > 0 ? label : undefined,
        });
      }
    }
  }
  const go = (p: Page) => { onChange(p); onClose?.(); };
  const pick = (id: string) => { onChangeUser(id); onClose?.(); };
  return (
    <>
      {open && <button className="sidebar-backdrop" onClick={onClose} aria-label="关闭导航" />}
      <aside className={`sidebar${open ? ' open' : ''}`}>
        <div className="brand" onClick={() => go('insights')}>
          <div className="brand-mark" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <span key={i} />)}</div>
          <div><strong>OJ Insight</strong><small>competitive programming analytics</small></div>
        </div>
        <div className="user-switcher">
          <Users size={14} />
          <Select ariaLabel="当前用户" value={currentUserId} onValueChange={pick} options={userOptions} placeholder="选择用户" />
        </div>
        <nav>
          <button className={page === 'insights' ? 'active' : ''} onClick={() => go('insights')}><BarChart3 size={16} />进度总览</button>
          <button className={page === 'overview' ? 'active' : ''} onClick={() => go('overview')}><LayoutDashboard size={16} />个人总览</button>
          <button className={page === 'feed' ? 'active' : ''} onClick={() => go('feed')}><TrendingUp size={16} />团队动态</button>
          <button className={page === 'monitor' ? 'active' : ''} onClick={() => go('monitor')}><Activity size={16} />监控队列</button>
          <button className={page === 'submissions' ? 'active' : ''} onClick={() => go('submissions')}><FileText size={16} />提交记录</button>
          <button className={page === 'compare' ? 'active' : ''} onClick={() => go('compare')}><ChartNoAxesCombined size={16} />跨用户比较</button>
          <div className="nav-title">platforms</div>
          {PLATFORM_ORDER.map((p) => (
            <button key={p} className={page === p ? 'active' : ''} style={{ '--marker': PLATFORM_META[p].accent } as CSSProperties} onClick={() => go(p)}>
              <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />{PLATFORM_META[p].name}
            </button>
          ))}
          <div className="nav-title">public tools</div>
          <button className={page === 'about' ? 'active' : ''} onClick={() => go('about')}><CircleHelp size={16} />关于</button>
          {isAdmin && <>
            <button className={page === 'export' ? 'active' : ''} onClick={() => go('export')}><Download size={16} />导出</button>
            <button className={page === 'report' ? 'active' : ''} onClick={() => go('report')}><FileText size={16} />报告</button>
            <button className={page === 'data' ? 'active' : ''} onClick={() => go('data')}><Database size={16} />数据源</button>
            <button className={page === 'settings' ? 'active' : ''} onClick={() => go('settings')}><Settings2 size={16} />账号绑定</button>
          </>}
        </nav>
        <div className="sidebar-foot">
          <a href="#/admin" onClick={onClose} aria-label="打开独立管理后台"><ShieldCheck size={13} /> 管理后台（独立）</a>
          {onChangeTheme && <ThemeSwitcher theme={theme || 'light'} onChange={onChangeTheme} />}
          <span className="foot-note"><BarChart3 size={12} /> {isTauri ? 'local-first · sqlite' : 'web multi-user · utc+8'}</span>
        </div>
      </aside>
    </>
  );
}
