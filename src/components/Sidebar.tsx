import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIcon,
  BarChartIcon,
  ChartCombinedIcon,
  ChevronRightIcon,
  DashboardIcon,
  DatabaseIcon,
  DownloadIcon,
  FileTextIcon,
  HelpIcon,
  LayersIcon,
  LockIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PinIcon,
  SettingsIcon,
  ShieldCheckIcon,
  TrendingUpIcon,
  UserIcon,
  XIcon,
  Select,
  Tooltip,
  type SelectOption,
} from '@/components/ui';
import { isTauri } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { getPlatformName, PLATFORM_ORDER } from '@/lib/platforms';
import { cn } from '@/lib/utils';
import { PlatformDot } from './AnalyticsPrimitives';
import { ThemeLangControls } from './PageChrome';
import type { GroupInfo, Platform, ThemeName, UserLite } from '@/types';

export type Page =
  | 'overview'
  | 'insights'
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

export function BrandMark({ className }: { className?: string }) {
  return (
    <div
      className={cn('grid h-8 w-8 shrink-0 grid-cols-3 gap-[3px] rounded-[var(--radius-sm)] bg-secondary p-1.5', className)}
      aria-hidden="true"
    >
      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
        <span
          key={i}
          className={cn(
            'rounded-[2px]',
            i === 4 || i === 8
              ? 'bg-[var(--ok)]'
              : i === 2 || i === 5 || i === 7
                ? 'bg-[var(--ok)]/60'
                : 'bg-[var(--line-strong)]',
          )}
        />
      ))}
    </div>
  );
}

/**
 * Divided Sidebar (vibedesign No.036):
 * - Desktop (>= 1024px): collapsible 240px <-> 64px icon rail.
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
  theme,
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
  const { t, locale } = useI18n();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
  });
  const [platformsOpen, setPlatformsOpen] = useState<boolean>(false);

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

  const userOptions = useMemo<SelectOption[]>(() => {
    const groupNameMap = new Map(groups.map((g) => [g.id, g.name]));
    const orderedGroups = [...groups.map((g) => g.id as string | null), null];
    const out: SelectOption[] = [];
    for (const gid of orderedGroups) {
      const label = gid ? (groupNameMap.get(gid) || t('common.ungrouped')) : t('common.ungrouped');
      for (const user of users) {
        if ((user.groupId ?? null) === gid) {
          out.push({
            value: user.id,
            label: user.adminOnly ? `${user.name} (${t('common.adminOnly')})` : user.name,
            group: groups.length > 0 ? label : undefined,
          });
        }
      }
    }
    return out;
  }, [groups, users, t]);

  const currentUser = useMemo(() => users.find((u) => u.id === currentUserId), [users, currentUserId]);

  const go = (p: Page) => { onChange(p); onClose?.(); };
  const pick = (id: string) => { onChangeUser(id); onClose?.(); };

  const globalItems: Array<{ page: Page; label: string; icon: typeof BarChartIcon }> = [
    { page: 'insights', label: t('nav.insights'), icon: BarChartIcon },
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
        aria-current={active ? 'page' : undefined}
        onClick={() => go(item.page)}
        className={cn(
          'flex h-9 w-full items-center gap-3 rounded-[var(--radius-sm)] px-3 text-sm font-medium transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] cursor-pointer',
          active
            ? 'bg-secondary text-foreground shadow-[var(--shadow-xs)]'
            : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
          collapsed && 'lg:justify-center lg:px-0',
        )}
      >
        <Icon size={16} trigger="parent" className={cn('shrink-0', active ? 'text-foreground' : 'text-muted-foreground')} />
        <span className={cn('truncate leading-none transition-opacity duration-[var(--dur-fast)]', collapsed && 'lg:sr-only')}>
          {item.label}
        </span>
      </button>
    );
    return collapsed ? (
      <Tooltip key={item.page} content={item.label} side="right">
        {btn}
      </Tooltip>
    ) : btn;
  };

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
          'fixed inset-y-0 left-0 z-[var(--z-sidebar)] flex flex-col border-r border-border bg-surface text-foreground',
          'transition-[width,transform] duration-[var(--dur-base)] ease-[var(--ease-out)]',
          'lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0',
          collapsed ? 'lg:w-[var(--sidebar-w-collapsed)]' : 'lg:w-[var(--sidebar-w)]',
          'w-[min(82vw,288px)]',
          open ? 'translate-x-0 shadow-[var(--shadow)]' : '-translate-x-full lg:shadow-none',
          'pt-[var(--safe-top)] pb-[var(--safe-bottom)] pl-[var(--safe-left)]',
        )}
      >
        {/* Top brand + single collapse/close toggle */}
        <div className={cn('flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border-soft px-3', collapsed && 'lg:justify-center lg:px-2')}>
          <button
            type="button"
            onClick={() => go('insights')}
            className={cn('flex min-w-0 items-center gap-2 rounded-[var(--radius-sm)] p-1 text-left cursor-pointer hover:bg-secondary/60 transition-colors', collapsed && 'lg:hidden')}
          >
            <BrandMark />
            <div className="min-w-0">
              <div className="truncate text-sm font-bold leading-tight text-foreground">{t('common.appName')}</div>
              <div className="truncate text-[0.6875rem] leading-tight text-subtle">{t('common.appSubtitle')}</div>
            </div>
          </button>

          {/* Desktop collapse toggle */}
          <Tooltip content={t(collapsed ? 'common.expandSidebar' : 'common.collapseSidebar')} side="right">
            <button
              type="button"
              data-kubai-trigger=""
              onClick={toggleCollapse}
              aria-label={t(collapsed ? 'common.expandSidebar' : 'common.collapseSidebar')}
              className="hidden lg:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
            >
              {collapsed ? <PanelLeftOpenIcon size={16} trigger="parent" /> : <PanelLeftCloseIcon size={16} trigger="parent" />}
            </button>
          </Tooltip>

          {/* Mobile close button */}
          <button
            type="button"
            data-kubai-trigger=""
            onClick={onClose}
            aria-label={t('common.closeNav')}
            className="inline-flex lg:hidden h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer touch-target"
          >
            <XIcon size={18} trigger="parent" />
          </button>
        </div>

        {/* Scrollable Navigation (centered vertically via my-auto without clipping overflow) */}
        <nav className="flex flex-1 flex-col overflow-y-auto p-3" aria-label={t('nav.section.global')}>
          <div className="my-auto flex w-full flex-col gap-1">
            <div className={cn('flex h-7 items-center gap-1.5 px-3 text-[0.6875rem] font-semibold uppercase tracking-wider text-subtle', collapsed && 'lg:justify-center lg:px-0')}>
              <LayersIcon size={13} trigger="none" className="shrink-0" />
              <span className={cn('truncate leading-none', collapsed && 'lg:sr-only')}>{t('nav.section.global')}</span>
            </div>
            {globalItems.map(renderNavBtn)}

            <div className="my-2 border-t border-border-soft" />

            <div className={cn('flex h-7 items-center gap-1.5 px-3 text-[0.6875rem] font-semibold uppercase tracking-wider text-subtle', collapsed && 'lg:justify-center lg:px-0')}>
              <UserIcon size={13} trigger="none" className="shrink-0" />
              <span className={cn('truncate leading-none', collapsed && 'lg:sr-only')}>{t('nav.section.personal')}</span>
            </div>

            {/* Member switcher inside Personal Data section (compact, no label text) */}
            <div className={cn('my-1 flex items-center gap-1.5 px-1', collapsed && 'lg:hidden')}>
              <div className="min-w-0 flex-1">
                <Select
                  ariaLabel={t('nav.currentUser')}
                  value={currentUserId}
                  onValueChange={pick}
                  options={userOptions}
                  placeholder={t('nav.selectUser')}
                  size="sm"
                />
              </div>
              {currentUser?.pinned && (
                <PinIcon size={12} className="shrink-0 text-[var(--ok)]" trigger="none" />
              )}
              {currentUser?.adminOnly && (
                <LockIcon size={12} className="shrink-0 text-[var(--warn)]" trigger="none" />
              )}
            </div>

            {personalItems.map(renderNavBtn)}

            {/* Collapsible secondary directory: Platforms */}
            {(() => {
              const platformActive = PLATFORM_ORDER.includes(page as Platform);
              const trigger = (
                <button
                  type="button"
                  aria-expanded={platformsOpen}
                  onClick={() => setPlatformsOpen((v) => !v)}
                  className={cn(
                    'flex h-9 w-full items-center gap-3 rounded-[var(--radius-sm)] px-3 text-sm font-medium transition-colors duration-[var(--dur-fast)] cursor-pointer',
                    platformActive && !platformsOpen
                      ? 'bg-secondary text-foreground shadow-[var(--shadow-xs)]'
                      : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
                    collapsed && 'lg:justify-center lg:px-0',
                  )}
                >
                  <DatabaseIcon size={16} trigger="none" className={cn('shrink-0', platformActive ? 'text-foreground' : 'text-muted-foreground')} />
                  <span className={cn('min-w-0 flex-1 truncate text-left leading-none', collapsed && 'lg:sr-only')}>
                    {t('nav.section.platforms')}
                  </span>
                  <ChevronRightIcon
                    size={14}
                    trigger="none"
                    className={cn(
                      'shrink-0 text-subtle transition-transform duration-[var(--dur-fast)] ease-[var(--ease-out)]',
                      platformsOpen && 'rotate-90 text-foreground',
                      collapsed && 'lg:hidden',
                    )}
                  />
                </button>
              );
              return collapsed ? (
                <Tooltip content={t('nav.section.platforms')} side="right">{trigger}</Tooltip>
              ) : trigger;
            })()}

            {platformsOpen && (
              <div className={cn('flex flex-col gap-0.5', !collapsed && 'ml-4 border-l border-border-soft pl-2')}>
                {PLATFORM_ORDER.map((p) => {
                  const active = page === p;
                  const label = getPlatformName(p, locale);
                  const btn = (
                    <button
                      key={p}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => go(p)}
                      className={cn(
                        'flex h-8 w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 text-xs font-medium transition-colors duration-[var(--dur-fast)] cursor-pointer',
                        active
                          ? 'bg-secondary text-foreground shadow-[var(--shadow-xs)]'
                          : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
                        collapsed && 'lg:h-9 lg:justify-center lg:px-0',
                      )}
                    >
                      <PlatformDot platform={p} />
                      <span className={cn('truncate leading-none', collapsed && 'lg:sr-only')}>{label}</span>
                    </button>
                  );
                  return collapsed ? (
                    <Tooltip key={p} content={label} side="right">{btn}</Tooltip>
                  ) : btn;
                })}
              </div>
            )}

            <div className="my-2 border-t border-border-soft" />

            <div className={cn('flex h-7 items-center px-3 text-[0.6875rem] font-semibold uppercase tracking-wider text-subtle', collapsed && 'lg:h-4 lg:px-0 lg:text-transparent lg:select-none')}>
              <span className="truncate leading-none">{t('nav.section.public')}</span>
            </div>
            {renderNavBtn({ page: 'about', label: t('nav.about'), icon: HelpIcon })}

            {isAdmin && (
              <>
                <div className="my-2 border-t border-border-soft" />
                <div className={cn('flex h-7 items-center px-3 text-[0.6875rem] font-semibold uppercase tracking-wider text-subtle', collapsed && 'lg:h-4 lg:px-0 lg:text-transparent lg:select-none')}>
                  <span className="truncate leading-none">{t('nav.section.admin')}</span>
                </div>
                {adminItems.map(renderNavBtn)}
              </>
            )}
          </div>
        </nav>

        {/* Pinned Footer */}
        <div className={cn('shrink-0 border-t border-border-soft p-3 flex flex-col gap-2', collapsed && 'lg:items-center lg:px-2')}>
          {(() => {
            const link = (
              <a
                href="#/admin"
                onClick={onClose}
                data-kubai-trigger=""
                className={cn(
                  'flex h-9 w-full items-center gap-2 rounded-[var(--radius-sm)] border border-border bg-card px-3 text-xs font-medium text-foreground',
                  'hover:bg-secondary transition-colors no-underline',
                  collapsed && 'lg:w-9 lg:justify-center lg:px-0',
                )}
              >
                <ShieldCheckIcon size={14} trigger="parent" />
                <span className={cn('truncate', collapsed && 'lg:sr-only')}>{t('nav.adminPortal')}</span>
              </a>
            );
            return collapsed ? <Tooltip content={t('nav.adminPortal')} side="right">{link}</Tooltip> : link;
          })()}

          <div className={cn('flex items-center justify-between gap-2', collapsed && 'lg:hidden')}>
            {onChangeTheme ? (
              <ThemeLangControls theme={theme || 'light'} onChangeTheme={onChangeTheme} compact className="w-full justify-between" />
            ) : null}
          </div>

          <div className={cn('flex items-center gap-1.5 font-mono text-[0.6875rem] text-subtle', collapsed && 'lg:hidden')}>
            <BarChartIcon size={12} trigger="none" />
            <span className="truncate">{isTauri ? t('nav.footer.local') : t('nav.footer.web')}</span>
          </div>
        </div>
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
  const fallbackIcon = page === 'feed' ? TrendingUpIcon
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
