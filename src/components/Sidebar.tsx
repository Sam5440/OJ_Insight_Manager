import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Select as BaseSelect } from '@base-ui/react/select';
import {
  ActivityIcon,
  BarChartIcon,
  ChartCombinedIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  DashboardIcon,
  DatabaseIcon,
  DownloadIcon,
  FileTextIcon,
  HelpIcon,
  LayersIcon,
  LockIcon,
  MoonIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PinIcon,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
  SearchIcon,
  SettingsIcon,
  ShieldCheckIcon,
  SlidersIcon,
  SunIcon,
  Tooltip,
  TrendingUpIcon,
  TrophyIcon,
  UserIcon,
  XIcon,
} from '@/components/ui';
import { isTauri } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { getPlatformName, PLATFORM_META, PLATFORM_ORDER } from '@/lib/platforms';
import { userHue } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { PlatformDot } from './AnalyticsPrimitives';
import type { GroupInfo, Platform, ThemeName, UserLite } from '@/types';

export type Page =
  | 'overview'
  | 'insights'
  | 'hall'
  | 'feed'
  | 'monitor'
  | 'submissions'
  | 'compare'
  | 'export'
  | 'report'
  | 'data'
  | 'settings'
  | 'about'
  | Platform;

const COLLAPSE_KEY = 'oj_sidebar_collapsed';
const EMPTY_USER_VALUE = '__oj_empty_user__';

export function BrandMark({ className }: { className?: string }) {
  const cells = [0, 2, 1, 1, 3, 2, 0, 2, 3];
  return (
    <div
      className={cn(
        'grid h-9 w-9 shrink-0 grid-cols-3 gap-[2.5px] rounded-[var(--radius-sm)] bg-[#18181b] dark:bg-[#1e1e24] p-[6.5px]',
        'ring-1 ring-inset ring-white/12 shadow-[var(--shadow-xs)]',
        className,
      )}
      aria-hidden="true"
    >
      {cells.map((tier, i) => (
        <span
          key={i}
          className={cn(
            'rounded-[2px]',
            tier === 3
              ? 'bg-[#22c55e] shadow-[0_0_5px_rgba(34,197,94,0.45)]'
              : tier === 2
                ? 'bg-[#4ade80]/75'
                : tier === 1
                  ? 'bg-[#22c55e]/35'
                  : 'bg-white/14',
          )}
        />
      ))}
    </div>
  );
}

function userInitial(name?: string): string {
  const ch = Array.from((name || '').trim())[0];
  return ch ? ch.toUpperCase() : '?';
}

function UserAvatar({
  id,
  name,
  className,
}: {
  id: string;
  name: string;
  className?: string;
}) {
  return (
    <span
      className={cn('user-avatar h-6 w-6 text-[0.75rem]', className)}
      style={{ '--chip-h': userHue(id) } as CSSProperties}
      aria-hidden="true"
    >
      {userInitial(name)}
    </span>
  );
}

function SectionHeader({
  icon: Icon,
  label,
  rail,
}: {
  icon: typeof LayersIcon;
  label: string;
  rail: boolean;
}) {
  if (rail) return null;
  return (
    <div className="flex items-center gap-2 px-1.5">
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border border-border/80 bg-card text-muted-foreground shadow-[0_1px_1px_rgba(9,9,11,0.03)]">
        <Icon size={12} trigger="none" />
      </span>
      <span className="truncate text-xs font-semibold tracking-wide text-muted-foreground leading-none">
        {label}
      </span>
    </div>
  );
}

function SectionCard({
  rail,
  children,
}: {
  rail: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex flex-col',
        rail
          ? 'items-center gap-1'
          : 'gap-0.5 rounded-[var(--radius-lg)] border border-border/85 bg-card p-2 shadow-[var(--shadow-xs)]',
      )}
    >
      {children}
    </div>
  );
}

function MemberSwitcher({
  users,
  groups,
  currentUserId,
  onSelect,
  rail,
}: {
  users: UserLite[];
  groups: GroupInfo[];
  currentUserId: string;
  onSelect: (id: string) => void;
  rail: boolean;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');

  const groupNameMap = useMemo(() => new Map(groups.map((g) => [g.id, g.name])), [groups]);
  const currentUser = useMemo(() => users.find((u) => u.id === currentUserId), [users, currentUserId]);
  const currentGroupName = currentUser?.groupId ? groupNameMap.get(currentUser.groupId) : undefined;

  const orderedUsers = useMemo(() => {
    const orderedGroups = [...groups.map((g) => g.id as string | null), null];
    const out: Array<{ user: UserLite; groupLabel?: string }> = [];
    for (const gid of orderedGroups) {
      const label = gid ? (groupNameMap.get(gid) || t('common.ungrouped')) : t('common.ungrouped');
      for (const user of users) {
        if ((user.groupId ?? null) === gid) {
          out.push({
            user,
            groupLabel: groups.length > 0 ? label : undefined,
          });
        }
      }
    }
    return out;
  }, [groups, groupNameMap, users, t]);

  const autoSearch = orderedUsers.length >= 8;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!autoSearch || !q) return orderedUsers;
    return orderedUsers.filter(
      ({ user, groupLabel }) =>
        user.name.toLowerCase().includes(q) || (groupLabel?.toLowerCase().includes(q) ?? false),
    );
  }, [orderedUsers, query, autoSearch]);

  const hasGroups = filtered.some((item) => item.groupLabel);
  const grouped = useMemo(() => {
    if (!hasGroups) return [];
    const map = new Map<string, UserLite[]>();
    const out: Array<{ name: string; items: UserLite[] }> = [];
    for (const { user, groupLabel } of filtered) {
      const name = groupLabel || t('common.other');
      let list = map.get(name);
      if (!list) {
        list = [];
        map.set(name, list);
        out.push({ name, items: list });
      }
      list.push(user);
    }
    return out;
  }, [filtered, hasGroups, t]);

  const encoded = users.some((u) => u.id === currentUserId)
    ? (currentUserId || EMPTY_USER_VALUE)
    : EMPTY_USER_VALUE;

  const renderUserItem = (user: UserLite) => (
    <BaseSelect.Item
      key={user.id}
      value={user.id}
      className={cn(
        'flex min-h-9 cursor-pointer select-none items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2 py-1 text-sm outline-none',
        'transition-colors duration-100',
        'data-[highlighted]:bg-secondary data-[highlighted]:text-foreground',
        'data-[selected]:font-semibold',
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <UserAvatar id={user.id} name={user.name} className="h-5 w-5 text-[0.6875rem]" />
        <BaseSelect.ItemText className="min-w-0 truncate">{user.name}</BaseSelect.ItemText>
        {user.pinned && (
          <PinIcon size={11} className="shrink-0 text-[var(--ok)]" trigger="none" />
        )}
        {user.adminOnly && (
          <LockIcon size={11} className="shrink-0 text-[var(--warn)]" trigger="none" />
        )}
      </div>
      <BaseSelect.ItemIndicator className="inline-flex shrink-0 text-[var(--ok)]">
        <CheckIcon size={14} trigger="none" />
      </BaseSelect.ItemIndicator>
    </BaseSelect.Item>
  );

  return (
    <BaseSelect.Root
      value={encoded}
      onOpenChange={(open) => { if (!open) setQuery(''); }}
      onValueChange={(next) => {
        if (next == null || next === EMPTY_USER_VALUE) return;
        onSelect(String(next));
      }}
    >
      {rail ? (
        <BaseSelect.Trigger
          aria-label={currentUser ? `${t('nav.currentUser')}: ${currentUser.name}` : t('nav.selectUser')}
          title={currentUser?.name || t('nav.selectUser')}
          className={cn(
            'relative flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] border border-border/80 bg-card shadow-[var(--shadow-xs)]',
            'hover:border-[var(--line-strong)] hover:bg-secondary/70 transition-colors cursor-pointer select-none',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25',
          )}
        >
          {currentUser ? (
            <UserAvatar id={currentUser.id} name={currentUser.name} className="h-6 w-6 text-xs" />
          ) : (
            <UserIcon size={15} className="text-muted-foreground" trigger="none" />
          )}
          {currentUser?.pinned && (
            <span
              aria-hidden="true"
              className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[var(--ok)] ring-2 ring-sidebar"
            />
          )}
        </BaseSelect.Trigger>
      ) : (
        <BaseSelect.Trigger
          aria-label={t('nav.currentUser')}
          className={cn(
            'flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-[var(--radius-sm)] border border-border/80 bg-sidebar/75 px-2.5 py-1.5 text-left',
            'transition-[background-color,border-color,box-shadow] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
            'hover:border-[var(--line-strong)] hover:bg-secondary/75 cursor-pointer select-none',
            'focus-visible:outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25',
          )}
        >
          {currentUser ? (
            <UserAvatar id={currentUser.id} name={currentUser.name} className="h-7 w-7 text-[0.8125rem]" />
          ) : (
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground">
              <UserIcon size={14} trigger="none" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className={cn('truncate text-[0.8125rem] font-semibold leading-tight', currentUser ? 'text-foreground' : 'text-subtle')}>
              <BaseSelect.Value placeholder={t('nav.selectUser')}>
                {currentUser?.name ?? t('nav.selectUser')}
              </BaseSelect.Value>
            </div>
            {currentGroupName && (
              <div className="truncate text-[0.6875rem] leading-tight text-subtle mt-0.5">
                {currentGroupName}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {currentUser?.pinned && (
              <span
                className="inline-flex h-5 w-5 items-center justify-center rounded-[var(--radius-xs)] bg-[var(--ok-bg)] text-[var(--ok)]"
                title={t('admin.users.pinnedLabel')}
              >
                <PinIcon size={11} trigger="none" />
              </span>
            )}
            {currentUser?.adminOnly && (
              <span
                className="inline-flex h-5 w-5 items-center justify-center rounded-[var(--radius-xs)] bg-[var(--warn-bg)] text-[var(--warn)]"
                title={t('common.adminOnly')}
              >
                <LockIcon size={11} trigger="none" />
              </span>
            )}
            <BaseSelect.Icon className="inline-flex shrink-0 text-muted-foreground transition-transform duration-[var(--dur-fast)] ease-[var(--ease-out)] data-[popup-open]:rotate-180">
              <ChevronDownIcon size={14} trigger="none" />
            </BaseSelect.Icon>
          </div>
        </BaseSelect.Trigger>
      )}

      <BaseSelect.Portal>
        <BaseSelect.Positioner
          side={rail ? 'right' : 'bottom'}
          align="start"
          sideOffset={8}
          collisionPadding={16}
          alignItemWithTrigger={false}
          className="z-[var(--z-popover)] outline-none"
        >
          <BaseSelect.Popup
            className={cn(
              'min-w-[max(var(--anchor-width),224px)] max-w-[min(320px,calc(100vw-32px))] max-h-[min(360px,var(--available-height))]',
              'flex flex-col overflow-hidden rounded-[var(--radius-lg)] border border-border bg-popover text-popover-foreground shadow-[var(--shadow-md)]',
              'origin-[var(--transform-origin)]',
              'data-[starting-style]:opacity-0 data-[starting-style]:scale-95',
              'data-[ending-style]:opacity-0 data-[ending-style]:scale-95',
              'transition-[opacity,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
            )}
          >
            {autoSearch && (
              <div className="flex items-center gap-2 border-b border-border-soft p-2 focus-within:bg-secondary/40 transition-colors">
                <SearchIcon size={14} className="shrink-0 text-subtle" trigger="none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder={t('common.search')}
                  aria-label={t('common.search')}
                  className="h-7 w-full min-w-0 bg-transparent text-sm text-foreground placeholder:text-subtle outline-none focus-visible:outline-none"
                />
              </div>
            )}
            <BaseSelect.List className="flex flex-col gap-0.5 overflow-y-auto p-2 outline-none">
              {filtered.length === 0 ? (
                <div className="px-2 py-4 text-center text-xs text-subtle">
                  {t('common.searchNoResults', { q: query })}
                </div>
              ) : hasGroups ? (
                grouped.map((g) => (
                  <BaseSelect.Group key={g.name} className="flex flex-col gap-0.5">
                    <BaseSelect.GroupLabel className="px-2 pt-2 pb-1 text-[0.6875rem] font-semibold uppercase tracking-wider text-subtle">
                      {g.name}
                    </BaseSelect.GroupLabel>
                    {g.items.map(renderUserItem)}
                  </BaseSelect.Group>
                ))
              ) : (
                filtered.map(({ user }) => renderUserItem(user))
              )}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}

/**
 * Sculpted Modular Sidebar (vibedesign No.036 · Nova Concentric System):
 * - Desktop (>= 1024px): collapsible 256px <-> 64px icon rail.
 * - Mobile & square foldables (< 1024px): slide-in overlay drawer with Escape close & inert hidden state.
 */
export default function Sidebar({
  page,
  onChange,
  users,
  groups,
  currentUserId,
  onChangeUser,
  open,
  onClose,
  isAdmin,
  theme = 'light',
  onChangeTheme,
}: {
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
  const { t, locale, setLocale } = useI18n();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
  });
  const [platformsOpen, setPlatformsOpen] = useState<boolean>(() =>
    PLATFORM_ORDER.includes(page as Platform),
  );

  useEffect(() => {
    if (PLATFORM_ORDER.includes(page as Platform)) setPlatformsOpen(true);
  }, [page]);

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try { localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0'); } catch { /* ignore */ }
      return next;
    });
  };

  const asideRef = useRef<HTMLElement | null>(null);
  const [isDesktop, setIsDesktop] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true));

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const node = asideRef.current;
    if (!node) return;
    if (!isDesktop && !open) {
      node.setAttribute('inert', '');
    } else {
      node.removeAttribute('inert');
    }
  }, [isDesktop, open]);

  useEffect(() => {
    if (!open || isDesktop) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isDesktop, onClose]);

  const rail = collapsed && isDesktop;
  const platformActive = PLATFORM_ORDER.includes(page as Platform);

  const go = (p: Page) => { onChange(p); onClose?.(); };
  const pick = (id: string) => { onChangeUser(id); onClose?.(); };

  const globalItems: Array<{ page: Page; label: string; icon: typeof BarChartIcon }> = [
    { page: 'insights', label: t('nav.insights'), icon: BarChartIcon },
    { page: 'hall', label: t('nav.hall'), icon: TrophyIcon },
    { page: 'compare', label: t('nav.compare'), icon: ChartCombinedIcon },
    { page: 'feed', label: t('nav.feed'), icon: TrendingUpIcon },
    { page: 'monitor', label: t('nav.monitor'), icon: ActivityIcon },
  ];

  const personalItems: Array<{ page: Page; label: string; icon: typeof BarChartIcon }> = [
    { page: 'overview', label: t('nav.overview'), icon: DashboardIcon },
    { page: 'submissions', label: t('nav.submissions'), icon: FileTextIcon },
  ];

  const adminItems: Array<{ page: Page; label: string; icon: typeof DownloadIcon }> = [
    { page: 'export', label: t('nav.export'), icon: DownloadIcon },
    { page: 'report', label: t('nav.report'), icon: FileTextIcon },
    { page: 'data', label: t('nav.data'), icon: DatabaseIcon },
    { page: 'settings', label: t('nav.settings'), icon: SettingsIcon },
  ];

  const renderNavBtn = (item: { page: Page; label: string; icon: typeof BarChartIcon }) => {
    const Icon = item.icon;
    const active = page === item.page;
    const btn = (
      <button
        key={item.page}
        type="button"
        data-kubai-trigger=""
        aria-label={rail ? item.label : undefined}
        aria-current={active ? 'page' : undefined}
        onClick={() => go(item.page)}
        className={cn(
          'group relative flex items-center rounded-[var(--radius-sm)] text-[0.8125rem] transition-[background-color,color,box-shadow] duration-[var(--dur-fast)] ease-[var(--ease-out)] cursor-pointer',
          rail ? 'h-9 w-9 justify-center px-0' : 'h-9 w-full gap-3 px-3',
          active
            ? rail
              ? 'bg-card text-foreground font-semibold ring-1 ring-border shadow-[var(--shadow-xs)]'
              : 'bg-secondary/90 dark:bg-secondary text-foreground font-semibold ring-1 ring-inset ring-border/80 shadow-[0_1px_2px_rgba(9,9,11,0.03)]'
            : 'font-medium text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
        )}
      >
        {active && (
          <span
            aria-hidden="true"
            className={cn(
              'absolute top-1/2 -translate-y-1/2 rounded-full bg-[var(--ok)]',
              rail ? 'left-0.5 h-3.5 w-[2.5px]' : 'left-1 h-4 w-[3px]',
            )}
          />
        )}
        <Icon
          size={16}
          trigger="parent"
          className={cn(
            'shrink-0 transition-colors duration-[var(--dur-fast)]',
            active ? 'text-[var(--ok)]' : 'text-muted-foreground group-hover:text-foreground',
          )}
        />
        {!rail && <span className="truncate leading-none">{item.label}</span>}
      </button>
    );
    return rail ? (
      <Tooltip key={item.page} content={item.label} side="right">
        {btn}
      </Tooltip>
    ) : btn;
  };

  const runtimeFullLabel = isTauri ? t('nav.footer.local') : t('nav.footer.web');
  const runtimeShortLabel = isTauri ? 'SQLite' : t('common.utc8');

  return (
    <>
      {/* Mobile backdrop — hidden when closed (visibility:hidden for Safari bar sampling, No.023) */}
      <button
        type="button"
        aria-label={t('common.closeNav')}
        onClick={onClose}
        className={cn(
          'fixed inset-0 z-[var(--z-sidebar-backdrop)] border-0 bg-[var(--overlay)] backdrop-blur-[2px] lg:hidden cursor-pointer',
          'transition-opacity duration-[var(--dur-base)] ease-[var(--ease-out)]',
          open ? 'visible opacity-100' : 'invisible opacity-0 pointer-events-none',
        )}
      />

      <aside
        ref={asideRef}
        aria-hidden={!isDesktop && !open ? true : undefined}
        className={cn(
          'fixed inset-y-0 left-0 z-[var(--z-sidebar)] flex flex-col border-r border-border bg-sidebar text-foreground',
          'transition-[width,transform] duration-[var(--dur-base)] ease-[var(--ease-out)]',
          'lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0',
          rail ? 'lg:w-[var(--sidebar-w-collapsed)]' : 'lg:w-[var(--sidebar-w)]',
          'w-[min(82vw,288px)]',
          open ? 'translate-x-0 shadow-[var(--shadow)]' : '-translate-x-full lg:shadow-none',
          'pt-[var(--safe-top)] pb-[var(--safe-bottom)] pl-[var(--safe-left)]',
        )}
      >
        {/* Top Brand Header (seamless canvas, no harsh full-bleed bottom border) */}
        {rail ? (
          <div className="flex shrink-0 flex-col items-center gap-1.5 px-2 pt-3 pb-1">
            <Tooltip content={`${t('common.appName')} · ${t('common.appSubtitle')}`} side="right">
              <button
                type="button"
                onClick={() => go('insights')}
                aria-label={t('common.appName')}
                className="inline-flex rounded-[var(--radius-sm)] p-0.5 hover:opacity-90 transition-opacity cursor-pointer"
              >
                <BrandMark />
              </button>
            </Tooltip>
            <Tooltip content={t('common.expandSidebar')} side="right">
              <button
                type="button"
                data-kubai-trigger=""
                onClick={toggleCollapse}
                aria-label={t('common.expandSidebar')}
                className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-card hover:text-foreground hover:shadow-[var(--shadow-xs)] transition-all cursor-pointer"
              >
                <PanelLeftOpenIcon size={15} trigger="parent" />
              </button>
            </Tooltip>
          </div>
        ) : (
          <div className="flex shrink-0 items-center justify-between gap-2 px-3 pt-4 pb-1">
            <button
              type="button"
              onClick={() => go('insights')}
              className="group flex min-w-0 items-center gap-2.5 rounded-[var(--radius-md)] p-1.5 text-left cursor-pointer hover:bg-card/80 transition-colors"
            >
              <BrandMark />
              <div className="min-w-0">
                <div className="truncate text-[0.9375rem] font-bold tracking-tight leading-none text-foreground">
                  {t('common.appName')}
                </div>
                <div className="mt-1.5 truncate text-[0.6875rem] font-medium leading-none text-subtle">
                  {t('common.appSubtitle')}
                </div>
              </div>
            </button>

            {/* Desktop collapse toggle */}
            <Tooltip content={t('common.collapseSidebar')} side="right">
              <button
                type="button"
                data-kubai-trigger=""
                onClick={toggleCollapse}
                aria-label={t('common.collapseSidebar')}
                className="hidden lg:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-subtle hover:bg-card hover:text-foreground hover:shadow-[var(--shadow-xs)] transition-all cursor-pointer"
              >
                <PanelLeftCloseIcon size={16} trigger="parent" />
              </button>
            </Tooltip>

            {/* Mobile close button */}
            <button
              type="button"
              data-kubai-trigger=""
              onClick={onClose}
              aria-label={t('common.closeNav')}
              className="inline-flex lg:hidden h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-card hover:text-foreground transition-colors cursor-pointer touch-target"
            >
              <XIcon size={18} trigger="parent" />
            </button>
          </div>
        )}

        {/* Top-aligned Modular Navigation */}
        <nav
          className={cn('flex flex-1 flex-col overflow-y-auto', rail ? 'px-2 pt-3 pb-2' : 'px-3 pt-3 pb-2')}
          aria-label={t('nav.section.global')}
        >
          <div className={cn('flex w-full flex-col', rail ? 'items-center gap-2.5' : 'gap-4')}>
            {/* Section 1: Global Multi-User Overview */}
            <div className={cn('flex w-full flex-col', rail ? 'items-center' : 'gap-1.5')}>
              <SectionHeader icon={LayersIcon} label={t('nav.section.global')} rail={rail} />
              <SectionCard rail={rail}>
                {globalItems.map(renderNavBtn)}
              </SectionCard>
            </div>

            {rail && <div className="h-px w-5 rounded-full bg-border" />}

            {/* Section 2: Personal Data (Member Switcher + Overview + Submissions + Collapsible Platforms) */}
            <div className={cn('flex w-full flex-col', rail ? 'items-center' : 'gap-1.5')}>
              <SectionHeader icon={UserIcon} label={t('nav.section.personal')} rail={rail} />
              <SectionCard rail={rail}>
                <MemberSwitcher
                  users={users}
                  groups={groups}
                  currentUserId={currentUserId}
                  onSelect={pick}
                  rail={rail}
                />

                {!rail && <div className="mx-1 my-1 h-px bg-border-soft" />}

                {personalItems.map(renderNavBtn)}

                {/* Secondary Directory: Platforms (Popover in rail mode, smooth animated tree in expanded mode) */}
                {rail ? (
                  <Popover>
                    <PopoverTrigger
                      aria-label={t('nav.section.platforms')}
                      title={t('nav.section.platforms')}
                      className={cn(
                        'group relative flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] transition-colors cursor-pointer',
                        platformActive
                          ? 'bg-card text-foreground ring-1 ring-border shadow-[var(--shadow-xs)]'
                          : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
                      )}
                    >
                      {platformActive && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0.5 top-1/2 h-3.5 w-[2.5px] -translate-y-1/2 rounded-full"
                          style={{ backgroundColor: PLATFORM_META[page as Platform].accent }}
                        />
                      )}
                      <DatabaseIcon
                        size={16}
                        trigger="none"
                        className={cn(platformActive ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground')}
                      />
                      {platformActive && (
                        <span className="absolute right-1 top-1">
                          <PlatformDot platform={page as Platform} />
                        </span>
                      )}
                    </PopoverTrigger>
                    <PopoverContent side="right" align="center" className="w-48 rounded-[var(--radius-md)] p-1.5">
                      <div className="px-2 py-1 text-[0.6875rem] font-semibold uppercase tracking-wider text-subtle">
                        {t('nav.section.platforms')}
                      </div>
                      <div className="flex flex-col gap-0.5">
                        {PLATFORM_ORDER.map((p) => {
                          const active = page === p;
                          const label = getPlatformName(p, locale);
                          return (
                            <PopoverClose
                              key={p}
                              onClick={() => go(p)}
                              aria-current={active ? 'page' : undefined}
                              className={cn(
                                'flex h-8 w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 text-[0.8125rem] transition-colors cursor-pointer',
                                active
                                  ? 'bg-secondary font-semibold text-foreground'
                                  : 'font-medium text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
                              )}
                            >
                              <PlatformDot platform={p} />
                              <span className="truncate leading-none">{label}</span>
                            </PopoverClose>
                          );
                        })}
                      </div>
                    </PopoverContent>
                  </Popover>
                ) : (
                  <>
                    <button
                      type="button"
                      aria-expanded={platformsOpen}
                      onClick={() => setPlatformsOpen((v) => !v)}
                      className={cn(
                        'group relative flex h-9 w-full items-center gap-3 rounded-[var(--radius-sm)] px-3 text-[0.8125rem] transition-[background-color,color,box-shadow] duration-[var(--dur-fast)] ease-[var(--ease-out)] cursor-pointer',
                        platformActive && !platformsOpen
                          ? 'bg-secondary/90 dark:bg-secondary text-foreground font-semibold ring-1 ring-inset ring-border/80'
                          : 'font-medium text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
                      )}
                    >
                      {platformActive && !platformsOpen && (
                        <span
                          aria-hidden="true"
                          className="absolute left-1 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-full"
                          style={{ backgroundColor: PLATFORM_META[page as Platform].accent }}
                        />
                      )}
                      <DatabaseIcon
                        size={16}
                        trigger="none"
                        className={cn(
                          'shrink-0 transition-colors',
                          platformActive ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground',
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate text-left leading-none">
                        {t('nav.section.platforms')}
                      </span>
                      {platformActive && !platformsOpen ? (
                        <PlatformDot platform={page as Platform} />
                      ) : (
                        <span className="rounded-[var(--radius-xs)] bg-secondary/80 px-1.5 py-0.5 font-mono text-[0.625rem] font-medium leading-none text-subtle">
                          {PLATFORM_ORDER.length}
                        </span>
                      )}
                      <ChevronRightIcon
                        size={14}
                        trigger="none"
                        className={cn(
                          'shrink-0 text-subtle transition-transform duration-[var(--dur-base)] ease-[var(--ease-out)]',
                          platformsOpen && 'rotate-90 text-foreground',
                        )}
                      />
                    </button>

                    <div
                      aria-hidden={!platformsOpen}
                      className={cn(
                        'grid transition-[grid-template-rows,opacity] duration-[var(--dur-base)] ease-[var(--ease-out)]',
                        platformsOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none',
                      )}
                    >
                      <div className="min-h-0 overflow-hidden">
                        <div className="ml-5 mt-1 mb-0.5 flex flex-col gap-0.5 border-l border-border pl-2">
                          {PLATFORM_ORDER.map((p) => {
                            const active = page === p;
                            const label = getPlatformName(p, locale);
                            return (
                              <button
                                key={p}
                                type="button"
                                tabIndex={platformsOpen ? 0 : -1}
                                aria-current={active ? 'page' : undefined}
                                onClick={() => go(p)}
                                className={cn(
                                  'relative flex h-8 w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 text-xs transition-[background-color,color] duration-[var(--dur-fast)] cursor-pointer',
                                  active
                                    ? 'bg-secondary/90 dark:bg-secondary font-semibold text-foreground ring-1 ring-inset ring-border/80'
                                    : 'font-medium text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
                                )}
                              >
                                {active && (
                                  <span
                                    aria-hidden="true"
                                    className="absolute left-0.5 top-1/2 h-3.5 w-[2.5px] -translate-y-1/2 rounded-full"
                                    style={{ backgroundColor: PLATFORM_META[p].accent }}
                                  />
                                )}
                                <PlatformDot platform={p} />
                                <span className="truncate leading-none">{label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </SectionCard>
            </div>

            {/* Section 3: Admin Tools (Only when logged in as admin) */}
            {isAdmin && (
              <>
                {rail && <div className="h-px w-5 rounded-full bg-border" />}
                <div className={cn('flex w-full flex-col', rail ? 'items-center' : 'gap-1.5')}>
                  <SectionHeader icon={SlidersIcon} label={t('nav.section.admin')} rail={rail} />
                  <SectionCard rail={rail}>
                    {adminItems.map(renderNavBtn)}
                  </SectionCard>
                </div>
              </>
            )}
          </div>
        </nav>

        {/* Pinned Bottom Utility Dock */}
        {rail ? (
          <div className="flex shrink-0 flex-col items-center gap-1 px-2 pt-1 pb-3">
            <Tooltip content={t('nav.about')} side="right">
              <button
                type="button"
                data-kubai-trigger=""
                aria-label={t('nav.about')}
                aria-current={page === 'about' ? 'page' : undefined}
                onClick={() => go('about')}
                className={cn(
                  'relative flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] transition-colors cursor-pointer',
                  page === 'about'
                    ? 'bg-card text-[var(--ok)] ring-1 ring-border shadow-[var(--shadow-xs)]'
                    : 'text-muted-foreground hover:bg-card hover:text-foreground',
                )}
              >
                <HelpIcon size={16} trigger="parent" />
              </button>
            </Tooltip>

            <Tooltip content={t('nav.adminPortal')} side="right">
              <a
                href="#/admin"
                onClick={onClose}
                data-kubai-trigger=""
                aria-label={t('nav.adminPortal')}
                className="relative flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-card hover:text-foreground transition-colors no-underline"
              >
                <ShieldCheckIcon size={16} trigger="parent" />
                {isAdmin && (
                  <span
                    aria-hidden="true"
                    className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--ok)]"
                  />
                )}
              </a>
            </Tooltip>

            {onChangeTheme && (
              <Tooltip
                content={`${t('common.theme')}: ${t(theme === 'dark' ? 'common.theme.dark' : 'common.theme.light')}`}
                side="right"
              >
                <button
                  type="button"
                  data-kubai-trigger=""
                  aria-label={t('common.theme')}
                  onClick={() => onChangeTheme(theme === 'dark' ? 'light' : 'dark')}
                  className="flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-card hover:text-foreground transition-colors cursor-pointer"
                >
                  {theme === 'dark' ? <MoonIcon size={15} trigger="parent" /> : <SunIcon size={15} trigger="parent" />}
                </button>
              </Tooltip>
            )}
          </div>
        ) : (
          <div className="flex shrink-0 flex-col gap-2 px-3 pt-1 pb-3">
            {/* Balanced Utility Row: About & Admin Console */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-kubai-trigger=""
                aria-current={page === 'about' ? 'page' : undefined}
                onClick={() => go('about')}
                className={cn(
                  'flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 text-xs transition-colors cursor-pointer',
                  page === 'about'
                    ? 'border-border bg-card font-semibold text-foreground shadow-[var(--shadow-xs)]'
                    : 'border-border/75 bg-card/75 font-medium text-muted-foreground hover:border-border hover:bg-card hover:text-foreground',
                )}
              >
                <HelpIcon size={13} trigger="parent" className={cn(page === 'about' && 'text-[var(--ok)]')} />
                <span className="truncate leading-none">{t('nav.about')}</span>
              </button>

              <a
                href="#/admin"
                onClick={onClose}
                data-kubai-trigger=""
                className={cn(
                  'flex h-8 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-border/75 bg-card/75 px-2.5 text-xs font-medium text-muted-foreground',
                  'hover:border-border hover:bg-card hover:text-foreground transition-colors no-underline',
                )}
              >
                <ShieldCheckIcon size={13} trigger="parent" className={cn(isAdmin && 'text-[var(--ok)]')} />
                <span className="truncate leading-none">{t('nav.adminPortal')}</span>
                {isAdmin && (
                  <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ok)]" />
                )}
              </a>
            </div>

            {/* Unified Concentric Preferences & Runtime Bar */}
            <div className="flex items-center justify-between gap-1 rounded-[var(--radius-md)] border border-border/85 bg-card p-1 shadow-[var(--shadow-xs)]">
              <div className="flex items-center gap-1">
                <div className="inline-flex items-center gap-0.5" role="group" aria-label={t('common.language')}>
                  {(['zh-CN', 'en-US'] as const).map((code) => {
                    const active = locale === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setLocale(code)}
                        className={cn(
                          'inline-flex h-7 items-center justify-center rounded-[var(--radius-sm)] px-2 text-xs transition-colors cursor-pointer',
                          active
                            ? 'bg-secondary font-semibold text-foreground'
                            : 'font-medium text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {code === 'zh-CN' ? '中' : 'EN'}
                      </button>
                    );
                  })}
                </div>

                {onChangeTheme && (
                  <>
                    <div className="mx-0.5 h-3.5 w-px bg-border-soft" aria-hidden="true" />
                    <div className="inline-flex items-center gap-0.5" role="group" aria-label={t('common.theme')}>
                      {(['light', 'dark'] as const).map((mode) => {
                        const active = theme === mode;
                        const Icon = mode === 'light' ? SunIcon : MoonIcon;
                        const label = t(mode === 'light' ? 'common.theme.light' : 'common.theme.dark');
                        return (
                          <button
                            key={mode}
                            type="button"
                            data-kubai-trigger=""
                            aria-pressed={active}
                            aria-label={`${t('common.theme')}: ${label}`}
                            title={`${t('common.theme')}: ${label}`}
                            onClick={() => onChangeTheme(mode)}
                            className={cn(
                              'inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] transition-colors cursor-pointer',
                              active
                                ? 'bg-secondary text-foreground'
                                : 'text-muted-foreground hover:text-foreground',
                            )}
                          >
                            <Icon size={13} trigger="parent" />
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              <Tooltip content={runtimeFullLabel} side="top">
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] px-2 py-1 font-mono text-[0.6875rem] text-subtle select-none">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--ok)]" />
                  <span>{runtimeShortLabel}</span>
                </span>
              </Tooltip>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}

/**
 * Mobile Bottom Navigation with scroll-collapse pill (vibedesign No.023):
 * Collapses into a compact active pill when scrolling down > 8px, expands on scroll up or tap.
 */
export function MobileBottomNav({
  page,
  onChange,
  activeLabel,
}: {
  page: Page;
  onChange: (page: Page) => void;
  activeLabel?: string;
}) {
  const { t } = useI18n();
  const [compact, setCompact] = useState(false);
  const compactRef = useRef(false);
  compactRef.current = compact;

  useEffect(() => {
    let lastY = window.scrollY;
    let lockedUntil = 0;
    const onScroll = () => {
      const now = Date.now();
      if (now < lockedUntil) return;
      const y = window.scrollY;
      const delta = y - lastY;
      if (y < 48) {
        if (compactRef.current) {
          setCompact(false);
          lockedUntil = now + 260;
        }
      } else if (delta > 10 && !compactRef.current) {
        setCompact(true);
        lockedUntil = now + 260;
      } else if (delta < -10 && compactRef.current) {
        setCompact(false);
        lockedUntil = now + 260;
      }
      lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const items: Array<{ page: Page; label: string; icon: typeof BarChartIcon }> = [
    { page: 'insights', label: t('nav.insights'), icon: BarChartIcon },
    { page: 'overview', label: t('nav.overview'), icon: DashboardIcon },
    { page: 'submissions', label: t('nav.submissions'), icon: FileTextIcon },
    { page: 'compare', label: t('nav.compare'), icon: ChartCombinedIcon },
  ];

  const matchedItem = items.find((i) => i.page === page);
  const fallbackIcon = page === 'hall' ? TrophyIcon
    : page === 'feed' ? TrendingUpIcon
    : page === 'monitor' ? ActivityIcon
      : page === 'export' ? DownloadIcon
        : page === 'data' ? DatabaseIcon
          : page === 'settings' ? SettingsIcon
            : page === 'about' ? HelpIcon
              : FileTextIcon;
  const PillIcon = matchedItem?.icon ?? fallbackIcon;
  const pillLabel = matchedItem?.label ?? activeLabel ?? page;

  return (
    <div
      className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-[var(--z-bottom-nav)] flex justify-center px-3 pl-[max(12px,var(--safe-left))] pr-[max(12px,var(--safe-right))] pb-[max(12px,var(--safe-bottom))] pointer-events-none lg:hidden"
    >
      <nav
        aria-label="Quick navigation"
        onClick={compact ? () => setCompact(false) : undefined}
        className={cn(
          'pointer-events-auto flex max-w-full items-center gap-0.5 sm:gap-1 rounded-full border border-border bg-card/94 p-1.5 backdrop-blur-md shadow-[var(--shadow-md)]',
          'transition-all duration-[var(--dur-base)] ease-[var(--ease-out)]',
          compact ? 'px-3 cursor-pointer' : 'w-full max-w-[380px]',
        )}
      >
        {compact ? (
          <div className="flex h-9 items-center gap-2 px-1 text-xs font-semibold text-foreground">
            <PillIcon size={16} trigger="none" />
            <span className="max-w-[180px] truncate">{pillLabel}</span>
          </div>
        ) : (
          items.map((item) => {
            const Icon = item.icon;
            const active = page === item.page;
            return (
              <button
                key={item.page}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onChange(item.page)}
                className={cn(
                  'flex h-10 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-1.5 sm:px-3 text-[0.6875rem] font-medium transition-colors cursor-pointer',
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon size={15} trigger="none" />
                <span className="max-w-full truncate leading-none">{item.label}</span>
              </button>
            );
          })
        )}
      </nav>
    </div>
  );
}
