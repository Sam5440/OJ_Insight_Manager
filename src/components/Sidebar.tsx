import type { CSSProperties } from 'react';
import { Activity, BarChart3, CalendarRange, ChartNoAxesCombined, CircleHelp, Component, Database, Download, FileText, LayoutDashboard, ListOrdered, Moon, Settings2, ShieldCheck, Sun, Sunset, TrendingUp, Users } from 'lucide-react';
import { PLATFORM_META, PLATFORM_ORDER } from '../lib/platforms';
import type { GroupInfo, Platform, ThemeName, UserLite } from '../types';
import { Select } from './ui/select';

export type Page = 'overview' | 'summary' | 'customstats' | 'leaderboard' | 'feed' | 'monitor' | 'submissions' | 'compare' | 'export' | 'report' | 'data' | 'settings' | 'about' | Platform;

const THEME_ICONS: Record<ThemeName, typeof Moon> = { dark: Moon, light: Sun, gray: Sunset, shadcn: Component };
const THEME_ORDER: ThemeName[] = ['dark', 'light', 'gray', 'shadcn'];
const THEME_LABEL: Record<ThemeName, string> = { dark: '深色', light: '浅色', gray: '灰色', shadcn: 'shadcn' };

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
  return (
    <>
      {open && <button className="sidebar-backdrop" onClick={onClose} aria-label="关闭导航" />}
      <aside className={`sidebar${open ? ' open' : ''}`}>
        <div className="brand" onClick={() => go('overview')}>
          <div className="brand-mark" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <span key={i} />)}</div>
          <div><strong>OJ Insight</strong><small>competitive programming analytics</small></div>
        </div>
        <div className="user-switcher">
          <Users size={14} />
          <Select ariaLabel="当前用户" value={currentUserId} onValueChange={pick} options={users.map((user) => ({ value: user.id, label: user.name + (user.adminOnly ? ' 🔒' : '') }))} />
        </div>
        <nav>
          <button className={page === 'overview' ? 'active' : ''} onClick={() => go('overview')}><LayoutDashboard size={16} />总览</button>
          <button className={page === 'summary' ? 'active' : ''} onClick={() => go('summary')}><Users size={16} />全站汇总</button>
          <button className={page === 'customstats' ? 'active' : ''} onClick={() => go('customstats')}><CalendarRange size={16} />自定义统计</button>
          <button className={page === 'leaderboard' ? 'active' : ''} onClick={() => go('leaderboard')}><ListOrdered size={16} />排行榜</button>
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
          {onChangeTheme && (
            <div className="theme-seg" role="group" aria-label="界面主题">
              {THEME_ORDER.map((t) => {
                const Icon = THEME_ICONS[t];
                return (
                  <button key={t} className={curTheme === t ? 'active' : ''} title={`主题：${THEME_LABEL[t]}`} aria-label={`主题：${THEME_LABEL[t]}`} onClick={() => onChangeTheme(t)}>
                    <Icon size={13} />
                  </button>
                );
              })}
            </div>
          )}
          <span className="foot-note"><BarChart3 size={12} /> local-first · sqlite</span>
        </div>
      </aside>
    </>
  );
}
