import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangleIcon,
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitleGroup,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClipboardCopyIcon,
  DownloadIcon,
  EmptyState,
  ExternalLinkIcon,
  Field,
  FileSpreadsheetIcon,
  GithubBrandIcon,
  InlineNotice,
  Input,
  MenuIcon,
  PrinterIcon,
  Progress,
  RefreshIcon,
  Segmented,
  Select,
  ShieldCheckIcon,
  showToast,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  TrashIcon,
  useConfirm,
} from '@/components/ui';
import Sidebar, { MobileBottomNav, type Page } from './components/Sidebar';
import MonitorBoard from './components/MonitorBoard';
import UserDetailModal from './components/UserDetailModal';
import Heatmap from './components/Heatmap';
import StatCards from './components/StatCards';
import DayDrawer from './components/DayDrawer';
import SubmissionExplorer from './components/SubmissionExplorer';
import PlatformCompare from './components/PlatformCompare';
import ProgressRangeControls from './components/ProgressRangeControls';
import {
  CountModeSwitch,
  CountValue,
  DifficultyDistribution,
  LeaderboardList,
  PlatformSummaryList,
  UserChip,
  countCellValue,
  useCountMode,
} from './components/AnalyticsPrimitives';
import { PlatformBadge, ProblemTitle } from './components/SubmissionPrimitives';
import { adminApi, api, isTauri } from './lib/api';
import { exportHeatmap, exportSubmissionsCsv } from './lib/export';
import { errText } from './lib/errors';
import { preferredRecordUrl } from './lib/submissions';
import { currentYear, today } from './lib/date';
import { LanguageSwitcher, useI18n } from './lib/i18n';
import { customDays, insightPresets, isDayStr, PERIODS, queryFromRange, rangeFromQuery, type InsightRange } from './lib/range';
import {
  getCountModeLabel,
  getCountModeNote,
  getMetricLabel,
  getPlatformName,
  METRICS,
  PLATFORM_META,
  PLATFORM_ORDER,
  ratingTone,
} from './lib/platforms';
import { ThemeSwitcher, useTheme } from './lib/theme';
import { cn } from './lib/utils';
import type {
  CardPeriod,
  CustomRange,
  DayDetail,
  GroupInfo,
  LeaderboardData,
  Metric,
  Platform,
  RatingData,
  Snapshot,
  SummaryCards,
  SummaryItem,
  SyncStatus,
  TeamFeedItem,
  UserLite,
} from './types';

type TimeKind = 'until' | 'year' | 'custom';

const HASH_PAGES: Page[] = ['overview', 'insights', 'feed', 'monitor', 'submissions', 'compare', 'export', 'report', 'data', 'settings', 'about', ...PLATFORM_ORDER];
const LEGACY_HASH: Record<string, Page> = { summary: 'insights', customstats: 'insights', leaderboard: 'insights' };
const isStandaloneHash = (hash: string) => /^#\/(admin|share\/)/.test(hash);

function hashParts(): { page: string; query: URLSearchParams } {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const at = raw.indexOf('?');
  if (at < 0) return { page: raw.trim(), query: new URLSearchParams() };
  return { page: raw.slice(0, at).trim(), query: new URLSearchParams(raw.slice(at + 1)) };
}

function pageFromHash(): Page {
  const h = hashParts().page;
  if (!h) return 'insights';
  if (LEGACY_HASH[h]) return LEGACY_HASH[h];
  return (HASH_PAGES as string[]).includes(h) ? (h as Page) : 'insights';
}

function hashFromPage(p: Page): string {
  if (p === 'overview') return '#/overview';
  if (p === 'insights') return '#/';
  return `#/${p}`;
}

function replaceHash(hash: string) {
  if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
}

const emptySnapshot: Snapshot = {
  stats: { solved: 0, accepted_submissions: 0, active_days: 0, longest_streak: 0, current_streak: 0, peak_day: null, peak_count: 0 },
  career: { solved: 0, accepted_submissions: 0, active_days: 0, longest_streak: 0, current_streak: 0, peak_day: null, peak_count: 0 },
  daily: [],
  platforms: [],
  difficulty: [],
  recent: [],
  metric_available: true,
  warnings: [],
};

function scopeRange(kind: TimeKind, year: number, customStart: string, customEnd: string) {
  if (kind === 'year') return { start: `${year}-01-01`, end: `${year}-12-31` };
  if (kind === 'custom') return { start: customStart || '2010-01-01', end: customEnd || today() };
  const end = new Date(`${today()}T00:00:00Z`);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 364);
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

export default function App() {
  const { t, locale } = useI18n();
  const [timeKind, setTimeKind] = useState<TimeKind>('until');
  const [year, setYear] = useState(currentYear());
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState(today());
  const [metric, setMetric] = useState<Metric>('activity');
  const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot);
  const [users, setUsers] = useState<UserLite[]>([]);
  const [groups, setGroups] = useState<GroupInfo[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string>('');
  const [statuses, setStatuses] = useState<SyncStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [syncProgress, setSyncProgress] = useState<{ done: number; total: number; added: number; failed: number } | null>(null);
  const [dayDetail, setDayDetail] = useState<DayDetail | null>(null);
  const [dayLoading, setDayLoading] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(isTauri);
  const [page, setPage] = useState<Page>(pageFromHash);
  const [theme, setTheme] = useTheme();
  const snapSeq = useRef(0);

  // Single centralized admin check
  useEffect(() => {
    if (isTauri) { setIsAdmin(true); return; }
    api.verifyAdmin().then((r) => setIsAdmin(r.admin)).catch(() => setIsAdmin(false));
  }, []);

  useEffect(() => {
    const onHash = () => {
      if (isStandaloneHash(window.location.hash)) return;
      setPage(pageFromHash());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => { setDayDetail(null); }, [page, currentUserId]);

  const currentUser = users.find((u) => u.id === currentUserId) || null;
  const selectedPlatform: Platform | null = PLATFORM_ORDER.includes(page as Platform) ? (page as Platform) : null;

  const changePage = (p: Page) => {
    setPage(p);
    const want = hashFromPage(p);
    if (window.location.hash !== want) window.location.hash = want;
    setNavOpen(false);
  };

  const range = useMemo(() => scopeRange(timeKind, year, customStart, customEnd), [timeKind, year, customStart, customEnd]);
  const accountMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of statuses) map[s.platform] = s.account;
    return map;
  }, [statuses]);

  const notify = useCallback((message: string, tone: 'info' | 'success' | 'warning' | 'error' = 'info') => {
    showToast(message, { tone });
  }, []);

  const loadUsers = useCallback(() => {
    api.users().then(({ groups: g, users: us }) => {
      setGroups(g);
      setUsers(us);
      const saved = localStorage.getItem('oj_current_user');
      setCurrentUserId((prev) => {
        if (prev && us.some((u) => u.id === prev)) return prev;
        if (saved && us.some((u) => u.id === saved)) return saved;
        return us[0]?.id || '';
      });
    }).catch((e) => notify(errText(e), 'error'));
  }, [notify]);

  useEffect(() => { loadUsers(); }, [loadUsers, isAdmin]);
  useEffect(() => { if (currentUserId) localStorage.setItem('oj_current_user', currentUserId); }, [currentUserId]);

  const loadStatuses = useCallback(async () => {
    if (!currentUserId) return;
    try { setStatuses(await api.getStatuses(currentUserId)); }
    catch (e) { notify(errText(e), 'error'); }
  }, [currentUserId, notify]);

  const loadSnapshot = useCallback(async () => {
    if (!currentUserId) return;
    const seq = ++snapSeq.current;
    setLoading(true);
    try {
      const data = await api.snapshot(currentUserId, selectedPlatform, range.start, range.end, metric);
      if (seq === snapSeq.current) setSnapshot(data);
    } catch (e) {
      if (seq === snapSeq.current) notify(errText(e), 'error');
    } finally {
      if (seq === snapSeq.current) setLoading(false);
    }
  }, [currentUserId, selectedPlatform, range.start, range.end, metric, notify]);

  useEffect(() => { void loadStatuses(); }, [loadStatuses]);
  useEffect(() => { void loadSnapshot(); }, [loadSnapshot]);

  const syncOne = async (platform: Platform, full = false) => {
    if (!currentUserId) return;
    setSyncing(platform);
    try {
      const result = await api.syncPlatform(currentUserId, platform, full);
      notify(`${getPlatformName(platform, locale)}: ${result.message}`, 'success');
      await Promise.all([loadSnapshot(), loadStatuses()]);
    } catch (e) {
      notify(`${getPlatformName(platform, locale)}: ${errText(e)}`, 'error');
      await loadStatuses();
    } finally {
      setSyncing(null);
    }
  };

  // Only count linked platforms in sync progress total
  const syncAll = async () => {
    if (!currentUserId) return;
    const bound = PLATFORM_ORDER.filter((p) => !!accountMap[p]?.trim());
    if (!bound.length) {
      notify(t('dash.syncNoBound'), 'warning');
      return;
    }
    setSyncing('all');
    try {
      let done = 0;
      let added = 0;
      let failed = 0;
      setSyncProgress({ done, total: bound.length, added, failed });
      for (const platform of bound) {
        try {
          const result = await api.syncPlatform(currentUserId, platform);
          added += result.inserted;
        } catch {
          failed += 1;
        }
        done += 1;
        setSyncProgress({ done, total: bound.length, added, failed });
        await loadStatuses();
      }
      notify(t('dash.syncDone', { ins: added, upd: failed ? `0 (${failed} err)` : '0' }), failed ? 'warning' : 'success');
      await Promise.all([loadSnapshot(), loadStatuses()]);
    } catch (e) {
      notify(errText(e), 'error');
    } finally {
      setSyncing(null);
      window.setTimeout(() => setSyncProgress(null), 2500);
    }
  };

  const openDay = async (day: string) => {
    if (!currentUserId) return;
    setDayLoading(true);
    setDayDetail({ day, items: [], aggregates: [] });
    try {
      setDayDetail(await api.dayDetail(day, currentUserId, selectedPlatform));
    } catch (e) {
      notify(errText(e), 'error');
    } finally {
      setDayLoading(false);
    }
  };

  const pageTitle = PLATFORM_ORDER.includes(page as Platform)
    ? getPlatformName(page as Platform, locale)
    : t(`nav.${page}` as Parameters<typeof t>[0]);

  return (
    <div className="flex min-h-dvh w-full bg-background text-foreground">
      <Sidebar
        page={page}
        onChange={changePage}
        users={users}
        groups={groups}
        currentUserId={currentUserId}
        onChangeUser={setCurrentUserId}
        open={navOpen}
        onClose={() => setNavOpen(false)}
        isAdmin={isAdmin}
        theme={theme}
        onChangeTheme={setTheme}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Enhanced mobile sticky header: menu + current page title + lang & theme */}
        <header className="mobile-topbar sticky top-0 z-[var(--z-topbar)] flex h-14 items-center justify-between gap-2 border-b border-border bg-background/90 px-4 pt-[var(--safe-top)] backdrop-blur-md lg:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <Button variant="ghost" size="icon-sm" onClick={() => setNavOpen(true)} aria-label={t('common.openNav')}>
              <MenuIcon size={18} trigger="parent" />
            </Button>
            <strong className="truncate text-sm font-semibold text-foreground">{pageTitle}</strong>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher compact />
            <ThemeSwitcher theme={theme} onChange={setTheme} compact />
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 p-4 pb-[calc(var(--bottom-nav-h)+var(--safe-bottom)+32px)] lg:p-6 lg:pb-12 min-w-0">
          {!isAdmin && (page === 'export' || page === 'data' || page === 'settings' || page === 'report') ? (
            <AdminRequired />
          ) : page === 'insights' ? (
            <InsightsPage groups={groups} users={users} isAdmin={isAdmin} />
          ) : page === 'feed' ? (
            <TeamFeedPage groups={groups} users={users} />
          ) : page === 'monitor' ? (
            <MonitorPage />
          ) : page === 'submissions' ? (
            <SubmissionExplorer userId={currentUserId} users={users} isAdmin={isAdmin} />
          ) : page === 'compare' ? (
            <PlatformCompare users={users} groups={groups} />
          ) : page === 'report' ? (
            <ReportPage userId={currentUserId} userName={currentUser?.name || ''} metric={metric} />
          ) : page === 'settings' ? (
            <SettingsPage statuses={statuses} notify={notify} />
          ) : page === 'data' ? (
            <DataPage
              statuses={statuses}
              syncing={syncing}
              onSync={syncOne}
              onSyncAll={syncAll}
              onReload={async () => { await Promise.all([loadSnapshot(), loadStatuses()]); }}
              notify={notify}
            />
          ) : page === 'export' ? (
            <ExportPage accountMap={accountMap} metric={metric} userId={currentUserId} userName={currentUser?.name || ''} theme={theme} />
          ) : page === 'about' ? (
            <AboutPage />
          ) : (
            <DashboardPage
              platform={selectedPlatform}
              timeKind={timeKind}
              setTimeKind={setTimeKind}
              year={year}
              setYear={setYear}
              customStart={customStart}
              setCustomStart={setCustomStart}
              customEnd={customEnd}
              setCustomEnd={setCustomEnd}
              range={range}
              metric={metric}
              setMetric={setMetric}
              snapshot={snapshot}
              loading={loading}
              syncing={syncing}
              syncProgress={syncProgress}
              onSync={() => (selectedPlatform ? syncOne(selectedPlatform) : syncAll())}
              onDay={openDay}
              onPlatform={changePage}
              userName={currentUser?.name || ''}
              userId={currentUserId}
            />
          )}
        </main>
      </div>

      <MobileBottomNav page={page} onChange={changePage} />
      <DayDrawer detail={dayDetail} loading={dayLoading} onClose={() => setDayDetail(null)} />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Insights Page (Default Home)
// ─────────────────────────────────────────────────────────────────────────────

type InsightTab = 'cards' | 'rank' | 'recent';
type InsightBase = 'period' | 'range';
type InsightSort = 'total' | 'name';

function localizeServerLabel(label: string | null | undefined, locale: string): string {
  if (!label) return '';
  if (locale === 'zh-CN') return label;
  const map: Record<string, string> = {
    '统计区间': 'Current',
    '对照区间': 'Previous',
    '本周': 'This week',
    '上周': 'Last week',
    '本月': 'This month',
    '上月': 'Last month',
    '本年': 'This year',
    '去年': 'Last year',
    '总计': 'Total',
    '全部历史': 'All time',
    '未分组': 'Ungrouped',
    '默认分组': 'Default',
  };
  return map[label] || label;
}

function InsightsPage({ groups, users, isAdmin }: { groups: GroupInfo[]; users: UserLite[]; isAdmin: boolean }) {
  const { t, locale, formatNumber, formatDateTime } = useI18n();
  const confirm = useConfirm();
  const boot = useMemo(() => hashParts().query, []);
  const presets = useMemo(() => insightPresets(locale), [locale]);
  const bootPeriod = PERIODS.find((p) => p.value === boot.get('period'))?.value ?? null;
  const bootRange = rangeFromQuery(boot);

  const [tab, setTab] = useState<InsightTab>('cards');
  const [base, setBase] = useState<InsightBase>(bootPeriod ? 'period' : 'range');
  const [period, setPeriod] = useState<CardPeriod>(bootPeriod ?? 'week');
  const [anchor, setAnchor] = useState(() => (isDayStr(boot.get('anchor')) ? String(boot.get('anchor')) : today()));
  const [rangeSel, setRangeSel] = useState<InsightRange>(() => {
    if (bootRange) {
      const hit = presets.find((p) => p.start === bootRange.start && p.end === bootRange.end);
      return { key: hit ? hit.key : 'custom', start: bootRange.start, end: bootRange.end };
    }
    return { key: presets[0].key, start: presets[0].start, end: presets[0].end };
  });
  const [draftStart, setDraftStart] = useState(rangeSel.start);
  const [draftEnd, setDraftEnd] = useState(rangeSel.end);
  const [groupId, setGroupId] = useState('');
  const [memberId, setMemberId] = useState('');
  const [sortBy, setSortBy] = useState<InsightSort>('total');
  const [mode, setMode] = useCountMode();

  const [cards, setCards] = useState<SummaryCards | null>(null);
  const [board, setBoard] = useState<LeaderboardData | null>(null);
  const [recent, setRecent] = useState<SummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pick, setPick] = useState<{ id: string; name: string } | null>(null);
  const [savedRanges, setSavedRanges] = useState<CustomRange[]>([]);
  const [rangeName, setRangeName] = useState('');
  const [rangeFeedback, setRangeFeedback] = useState<{ text: string; tone: 'success' | 'error' | 'warning' } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const loadSeq = useRef(0);

  // Respect Admin default period setting when no deep-link query is provided
  useEffect(() => {
    if (isTauri) return;
    api.customRanges().then(setSavedRanges).catch(() => setSavedRanges([]));
    if (!bootPeriod && !bootRange) {
      api.publicSettings().then((s) => {
        if (s.summaryDefaultPeriod && PERIODS.some((p) => p.value === s.summaryDefaultPeriod)) {
          setPeriod(s.summaryDefaultPeriod as CardPeriod);
        }
      }).catch(() => { /* ignore */ });
    }
  }, []);

  // Sync filter state back to hash cleanly
  useEffect(() => {
    if (isStandaloneHash(window.location.hash)) return;
    const curPage = hashParts().page;
    if (curPage && curPage !== 'insights' && !LEGACY_HASH[curPage]) return;
    if (base === 'period') {
      const q = new URLSearchParams({ period });
      if (period !== 'total') q.set('anchor', anchor);
      replaceHash(`#/?${q}`);
    } else {
      replaceHash(`#/?${queryFromRange(rangeSel.start, rangeSel.end)}`);
    }
  }, [base, period, anchor, rangeSel]);

  // Fetch only the active tab's data with race-condition sequence protection
  const load = useCallback(async (silent = false) => {
    const seq = ++loadSeq.current;
    if (!silent) setLoading(true);
    try {
      const custom = base === 'range';
      if (tab === 'cards') {
        const cardData = custom
          ? await api.cardsRange(rangeSel.start, rangeSel.end)
          : await api.cards(period, period === 'total' ? undefined : anchor);
        if (seq === loadSeq.current) setCards(cardData);
      } else if (tab === 'rank') {
        const boardData = await api.leaderboard(
          period,
          groupId || null,
          mode,
          custom ? { startDay: rangeSel.start, endDay: rangeSel.end } : period === 'total' ? {} : { anchor },
        );
        if (seq === loadSeq.current) setBoard(boardData);
      } else {
        const rows = await api.summary(300);
        if (seq === loadSeq.current) setRecent(rows);
      }
      if (seq === loadSeq.current) setError('');
    } catch (e) {
      if (seq === loadSeq.current) setError(errText(e));
    } finally {
      if (seq === loadSeq.current && !silent) setLoading(false);
    }
  }, [tab, base, period, anchor, rangeSel, groupId, mode, refreshKey]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) void load(true); }, 60000);
    return () => clearInterval(timer);
  }, [load]);

  const groupOf = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const u of users) map.set(u.id, u.groupId ?? null);
    return map;
  }, [users]);

  const shownCards = useMemo(() => {
    if (!cards) return null;
    let list = cards.cards;
    if (groupId) list = list.filter((c) => groupOf.get(c.userId) === groupId);
    if (memberId) list = list.filter((c) => c.userId === memberId);
    const primaryOf = (c: SummaryCards['cards'][number]) =>
      PLATFORM_ORDER.reduce((sum, p) => sum + countCellValue(c.cells[p], mode, 'cur'), 0);
    const sorted = list.slice();
    if (sortBy === 'name') sorted.sort((a, b) => a.userName.localeCompare(b.userName, locale));
    else sorted.sort((a, b) => primaryOf(b) - primaryOf(a) || b.totalCur - a.totalCur || a.userName.localeCompare(b.userName, locale));
    return { ...cards, cards: sorted };
  }, [cards, groupId, memberId, sortBy, groupOf, mode, locale]);

  const shownBoard = useMemo(() => {
    if (!board) return null;
    return memberId ? { ...board, rows: board.rows.filter((r) => r.userId === memberId) } : board;
  }, [board, memberId]);

  const shownRecent = useMemo(() => {
    let list = recent;
    if (groupId) list = list.filter((x) => groupOf.get(x.userId) === groupId);
    if (memberId) list = list.filter((x) => x.userId === memberId);
    return list;
  }, [recent, groupId, memberId, groupOf]);

  const memberOptions = useMemo(() => users.filter((u) => !groupId || u.groupId === groupId), [users, groupId]);

  const applyRange = (next: InsightRange) => {
    setBase('range');
    setRangeSel(next);
    setDraftStart(next.start);
    setDraftEnd(next.end);
    setRangeFeedback(null);
  };

  const saveRange = async (isDefault: boolean) => {
    if (!isDayStr(draftStart) || !isDayStr(draftEnd) || draftStart > draftEnd) {
      setRangeFeedback({ text: t('common.invalidDateRange'), tone: 'warning' });
      return;
    }
    try {
      const row = await adminApi.saveCustomRange({
        id: null,
        name: rangeName.trim() || `${draftStart} — ${draftEnd}`,
        start_day: draftStart,
        end_day: draftEnd,
        is_default: isDefault,
      });
      setSavedRanges((curr) => [...curr.filter((item) => item.id !== row.id), row]);
      setRangeName('');
      showToast(t(isDefault ? 'range.savedDefault' : 'range.saved'), { tone: 'success' });
      setRangeFeedback(null);
    } catch (e) {
      setRangeFeedback({ text: errText(e), tone: 'error' });
    }
  };

  const removeRange = async (row: CustomRange) => {
    const ok = await confirm({
      title: t('range.deleteConfirmTitle'),
      description: t('range.deleteConfirmDesc', { name: row.name }),
      confirmLabel: t('common.delete'),
      destructive: true,
    });
    if (!ok) return;
    try {
      setSavedRanges(await adminApi.deleteCustomRange(row.id));
      showToast(t('range.deleted'), { tone: 'success' });
    } catch (e) {
      setRangeFeedback({ text: errText(e), tone: 'error' });
    }
  };

  const statsRange = cards?.ranges.cur ?? null;
  const atCurrent = !cards || cards.ranges.cur?.[1] === today();
  const mainTotal = shownCards
    ? shownCards.cards.reduce((sum, c) => sum + PLATFORM_ORDER.reduce((acc, p) => acc + countCellValue(c.cells[p], mode, 'cur'), 0), 0)
    : 0;
  const subTotal = shownCards && mode === 'both' ? shownCards.cards.reduce((sum, c) => sum + c.totalCur, 0) : undefined;
  const activeUsers = shownCards ? shownCards.cards.filter((c) => PLATFORM_ORDER.some((p) => (c.cells[p]?.cur ?? 0) > 0)).length : 0;
  const dayCount = statsRange ? customDays(statsRange[0], statsRange[1]) : null;
  const savedHit = savedRanges.find((r) => r.start_day === rangeSel.start && r.end_day === rangeSel.end)?.id || '';

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <header className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1 sm:flex-1 sm:basis-[220px]">
          <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">
            {t('insights.eyebrow')}
          </span>
          <h1 className="text-2xl font-bold leading-tight text-foreground">{t('insights.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('insights.desc')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isTauri && <CountModeSwitch mode={mode} onChange={setMode} compact />}
          <Button variant="default" size="sm" loading={loading} onClick={() => setRefreshKey((v) => v + 1)}>
            <RefreshIcon size={14} trigger="parent" />
            <span>{t('insights.refreshAll')}</span>
          </Button>
        </div>
      </header>

      {error && <InlineNotice tone="error">{error}</InlineNotice>}

      {/* Filters */}
      <Card>
        <ProgressRangeControls
          base={base}
          period={period}
          anchor={anchor}
          rangeSel={rangeSel}
          draftStart={draftStart}
          draftEnd={draftEnd}
          atCurrent={atCurrent}
          onPeriod={(next) => { setBase('period'); setPeriod(next); if (next !== 'total') setAnchor(today()); }}
          onAnchor={setAnchor}
          onRange={applyRange}
          onDraftStart={setDraftStart}
          onDraftEnd={setDraftEnd}
          onInvalid={(msg) => setRangeFeedback({ text: msg, tone: 'warning' })}
        />

        <div className="grid gap-3 border-t border-border-soft pt-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={t('insights.groupFilter')}>
            <Select
              size="sm"
              ariaLabel={t('insights.groupFilter')}
              value={groupId}
              onValueChange={(v) => { setGroupId(v); setMemberId(''); }}
              options={[{ value: '', label: t('insights.allGroups') }, ...groups.map((g) => ({ value: g.id, label: g.name }))]}
            />
          </Field>
          <Field label={t('feed.filterUser')}>
            <Select
              size="sm"
              ariaLabel={t('feed.filterUser')}
              value={memberId}
              onValueChange={setMemberId}
              options={[{ value: '', label: t('feed.allUsers') }, ...memberOptions.map((u) => ({ value: u.id, label: u.name }))]}
            />
          </Field>
          <Field label={t('insights.sort.label')}>
            <Select
              size="sm"
              ariaLabel={t('insights.sort.label')}
              value={sortBy}
              onValueChange={(v) => setSortBy(v === 'name' ? 'name' : 'total')}
              options={[
                { value: 'total', label: t('insights.sort.total') },
                { value: 'name', label: t('insights.sort.name') },
              ]}
            />
          </Field>
          {savedRanges.length > 0 && (
            <Field label={t('insights.savedRanges')}>
              <Select
                size="sm"
                ariaLabel={t('insights.savedRanges')}
                value={savedHit}
                onValueChange={(id) => {
                  const row = savedRanges.find((r) => r.id === id);
                  if (row) applyRange({ key: 'saved', start: row.start_day, end: row.end_day });
                }}
                options={[
                  { value: '', label: '—' },
                  ...savedRanges.map((r) => ({ value: r.id, label: r.name })),
                ]}
              />
            </Field>
          )}
        </div>

        {!isTauri && isAdmin && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border-soft pt-3">
            <Input
              placeholder={t('range.savedNamePlaceholder')}
              value={rangeName}
              onChange={(e) => setRangeName(e.target.value)}
              className="h-8 max-w-[220px] text-xs"
            />
            <Button variant="secondary" size="xs" onClick={() => void saveRange(false)}>
              {t('range.save')}
            </Button>
            <Button variant="ghost" size="xs" onClick={() => void saveRange(true)}>
              {t('range.saveDefault')}
            </Button>
            {savedRanges.map((row) => (
              <Badge key={row.id} variant="outline" className="gap-1.5 pr-1">
                <span>{row.name}</span>
                <button
                  type="button"
                  onClick={() => void removeRange(row)}
                  aria-label={`${t('common.delete')} ${row.name}`}
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full text-subtle hover:bg-[var(--bad-bg)] hover:text-[var(--bad)] cursor-pointer"
                >
                  <TrashIcon size={10} trigger="none" />
                </button>
              </Badge>
            ))}
          </div>
        )}

        {rangeFeedback && <InlineNotice tone={rangeFeedback.tone}>{rangeFeedback.text}</InlineNotice>}
      </Card>

      {/* Main Views with continuous sliding TabsIndicator */}
      <Tabs value={tab} onValueChange={(v) => setTab(v as InsightTab)}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="cards">{t('insights.tab.cards')}</TabsTrigger>
            <TabsTrigger value="rank">{t('insights.tab.rank')}</TabsTrigger>
            <TabsTrigger value="recent">{t('insights.tab.recent')}</TabsTrigger>
          </TabsList>
          <span className="text-xs text-subtle">{getCountModeNote(mode, locale)}</span>
        </div>

        <TabsContent value="cards">
          <Card>
            <CardHeader>
              <CardTitleGroup
                eyebrow={cards
                  ? (cards.ranges.cur && !cards.label.includes(cards.ranges.cur[0])
                      ? `${localizeServerLabel(cards.label, locale)} · ${cards.ranges.cur[0]} ~ ${cards.ranges.cur[1]}`
                      : localizeServerLabel(cards.label, locale))
                  : undefined}
                title={shownCards ? t('insights.totalMembers', { n: shownCards.cards.length }) : t('insights.tab.cards')}
                description={t('insights.cardHint')}
              />
              {shownCards && (
                <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-md)] bg-secondary/60 px-3 py-2 font-mono text-xs tabular-nums">
                  <span>
                    <strong className="text-foreground"><CountValue value={mainTotal} sub={subTotal} /></strong> {t('common.problemsUnit')}
                  </span>
                  <span className="text-subtle">·</span>
                  <span>
                    <strong className="text-foreground">{activeUsers}</strong> {t('common.usersUnit')}
                  </span>
                  {dayCount != null && (
                    <>
                      <span className="text-subtle">·</span>
                      <span>
                        <strong className="text-foreground">{dayCount}</strong> {t('common.daysUnit')}
                      </span>
                    </>
                  )}
                </div>
              )}
            </CardHeader>

            {loading && !shownCards ? (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {[0, 1, 2].map((i) => <Skeleton key={i} className="h-52 w-full rounded-[var(--radius-lg)]" />)}
              </div>
            ) : !shownCards?.cards.length ? (
              <EmptyState icon="inbox" size="md" title={t('insights.emptyCards')} />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {shownCards.cards.map((c) => {
                  const totalMain = PLATFORM_ORDER.reduce((a, p) => a + countCellValue(c.cells[p], mode, 'cur'), 0);
                  const totalSub = mode === 'both' ? c.totalCur : undefined;
                  const showPrev = base === 'range' || period !== 'total';
                  return (
                    <article
                      key={c.userId}
                      className={cn(
                        'flex flex-col overflow-hidden rounded-[var(--radius-lg)] border bg-card transition-colors',
                        pick?.id === c.userId ? 'border-[var(--ok)]' : 'border-border hover:border-[var(--line-strong)]',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setPick({ id: c.userId, name: c.userName })}
                        className="flex w-full items-center gap-2 border-b border-border-soft p-3 text-left transition-colors hover:bg-secondary/40 cursor-pointer"
                      >
                        <UserChip id={c.userId} className="max-w-[44%]">{c.userName}</UserChip>
                        <span className="min-w-0 flex-1 truncate text-xs text-subtle">{localizeServerLabel(c.groupName, locale)}</span>
                        <strong className="shrink-0 font-mono text-lg font-bold tabular-nums text-foreground">
                          <CountValue value={totalMain} sub={totalSub} />
                        </strong>
                      </button>

                      <div className="flex flex-col px-3 pb-3 pt-2">
                        <div className="grid grid-cols-[12px_minmax(0,1fr)_auto_auto] items-center gap-2 pb-1 text-[0.6875rem] font-medium text-subtle">
                          <span />
                          <span />
                          <span className="min-w-[52px] text-right">{localizeServerLabel(shownCards.curLabel, locale)}</span>
                          {showPrev ? <span className="min-w-[52px] text-right">{localizeServerLabel(shownCards.prevLabel, locale)}</span> : <span />}
                        </div>
                        <div className="flex flex-col divide-y divide-dashed divide-border-soft">
                          {PLATFORM_ORDER.map((p) => {
                            const cell = c.cells[p];
                            if (!cell) return null;
                            const isZero = cell.cur === 0 && cell.prev === 0;
                            return (
                              <div
                                key={p}
                                className={cn(
                                  'grid grid-cols-[12px_minmax(0,1fr)_auto_auto] items-center gap-2 py-1.5 text-xs',
                                  isZero && 'opacity-45',
                                )}
                              >
                                <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />
                                <span className="truncate font-medium text-foreground">
                                  {getPlatformName(p, locale)}
                                  {cell.approx && (
                                    <span title={t('insights.approxNote')} className="ml-0.5 text-[var(--warn)]">*</span>
                                  )}
                                </span>
                                <span className="min-w-[52px] text-right font-semibold text-foreground">
                                  <CountValue value={countCellValue(cell, mode, 'cur')} sub={mode === 'both' ? cell.cur : undefined} />
                                </span>
                                {showPrev ? (
                                  <span className="min-w-[52px] text-right text-subtle">
                                    <CountValue value={countCellValue(cell, mode, 'prev')} sub={mode === 'both' ? cell.prev : undefined} />
                                  </span>
                                ) : <span />}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="rank">
          <Card>
            <CardHeader>
              <CardTitleGroup
                eyebrow={shownBoard ? `${shownBoard.label} · ${getCountModeLabel(mode, locale)}` : undefined}
                title={shownBoard ? `${t('insights.tab.rank')} · ${formatNumber(shownBoard.rows.length)}` : t('insights.tab.rank')}
              />
            </CardHeader>
            {loading && !shownBoard ? (
              <Skeleton className="h-64 w-full" />
            ) : shownBoard ? (
              <LeaderboardList
                rows={shownBoard.rows}
                mode={mode}
                previousLabel={shownBoard.period === 'total' ? null : shownBoard.prevLabel}
                onPick={setPick}
                getCell={countCellValue}
              />
            ) : null}
          </Card>
        </TabsContent>

        <TabsContent value="recent">
          <Card>
            <CardHeader>
              <CardTitleGroup
                eyebrow={`RECENT · ${shownRecent.length}`}
                title={t('insights.tab.recent')}
                description={t('insights.recentLimitNote', { n: 300 })}
              />
            </CardHeader>
            {loading && !shownRecent.length ? (
              <Skeleton className="h-64 w-full" />
            ) : !shownRecent.length ? (
              <EmptyState icon="inbox" size="md" title={t('insights.emptyRecent')} />
            ) : (
              <div className="flex flex-col divide-y divide-border-soft">
                {shownRecent.map((x) => {
                  const row = (
                    <>
                      <time className="hidden sm:inline w-[124px] shrink-0 font-mono text-[0.6875rem] tabular-nums text-subtle">
                        {formatDateTime(x.epoch_second)}
                      </time>
                      <UserChip id={x.userId} className="max-w-[120px] shrink-0">{x.userName}</UserChip>
                      <PlatformBadge platform={x.platform} />
                      <div className="min-w-0 flex-1">
                        <ProblemTitle problemId={x.problem_id} problemName={x.problem_name} />
                      </div>
                      <span className="hidden md:inline shrink-0 font-mono text-[0.6875rem] text-subtle">
                        {x.language}{x.difficulty ? ` · ${x.difficulty}` : ''}
                      </span>
                    </>
                  );
                  const targetUrl = preferredRecordUrl(x);
                  return targetUrl ? (
                    <a
                      key={`${x.userId}-${x.platform}-${x.submission_id}`}
                      href={targetUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex min-h-11 items-center gap-3 rounded-[var(--radius-sm)] px-2 py-2 hover:bg-secondary/50 transition-colors"
                    >
                      {row}
                    </a>
                  ) : (
                    <div
                      key={`${x.userId}-${x.platform}-${x.submission_id}`}
                      className="flex min-h-11 items-center gap-3 px-2 py-2"
                    >
                      {row}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </TabsContent>
      </Tabs>

      {pick && <UserDetailModal userId={pick.id} userName={pick.name} initialMode={mode} onClose={() => setPick(null)} />}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Personal Dashboard / Single Platform Page
// ─────────────────────────────────────────────────────────────────────────────

function DashboardPage({
  platform,
  timeKind,
  setTimeKind,
  year,
  setYear,
  customStart,
  setCustomStart,
  customEnd,
  setCustomEnd,
  range,
  metric,
  setMetric,
  snapshot,
  loading,
  syncing,
  syncProgress,
  onSync,
  onDay,
  onPlatform,
  userName,
  userId,
}: {
  platform: Platform | null;
  timeKind: TimeKind;
  setTimeKind: (k: TimeKind) => void;
  year: number;
  setYear: (y: number) => void;
  customStart: string;
  setCustomStart: (v: string) => void;
  customEnd: string;
  setCustomEnd: (v: string) => void;
  range: { start: string; end: string };
  metric: Metric;
  setMetric: (m: Metric) => void;
  snapshot: Snapshot;
  loading: boolean;
  syncing: string | null;
  syncProgress: { done: number; total: number; added: number; failed: number } | null;
  onSync: () => void;
  onDay: (day: string) => void;
  onPlatform: (p: Platform) => void;
  userName: string;
  userId: string;
}) {
  const { t, locale, formatNumber } = useI18n();
  const title = platform ? getPlatformName(platform, locale) : t('dash.overviewTitle', { name: userName || '—' });
  const years = Array.from({ length: currentYear() - 2009 }, (_, i) => currentYear() - i);

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <header className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1 sm:flex-1 sm:basis-[220px]">
          <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">
            {t(platform ? 'dash.platformEyebrow' : 'dash.overviewEyebrow')}
          </span>
          <h1 className="text-2xl font-bold leading-tight text-foreground">{title}</h1>
        </div>
        <Button variant="default" size="sm" loading={!!syncing} onClick={onSync}>
          <RefreshIcon size={14} trigger="parent" />
          <span>{syncProgress ? `${syncProgress.done}/${syncProgress.total}` : t(platform ? 'dash.syncInc' : 'dash.syncAll')}</span>
        </Button>
      </header>

      {syncProgress && (
        <Card className="gap-2 bg-surface">
          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
            <strong>{t('dash.syncProgress', { done: syncProgress.done, total: syncProgress.total })}</strong>
            <span className="text-muted-foreground">+{syncProgress.added} · {syncProgress.failed} err</span>
          </div>
          <Progress value={syncProgress.done} max={syncProgress.total} />
        </Card>
      )}

      <Card>
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">{t('dash.timeRange')}</span>
            <div className="flex flex-wrap items-center gap-2">
              <Segmented
                size="sm"
                value={timeKind}
                onValueChange={(v) => setTimeKind(v as TimeKind)}
                options={[
                  { value: 'until', label: t('dash.time.until') },
                  { value: 'year', label: t('dash.time.year') },
                  { value: 'custom', label: t('dash.time.custom') },
                ]}
              />
              {timeKind === 'year' && (
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="icon-sm" disabled={year <= 2010} onClick={() => setYear(year - 1)} aria-label={t('period.prev')}>
                    <ChevronLeftIcon size={14} trigger="parent" />
                  </Button>
                  <div className="w-24">
                    <Select size="sm" value={String(year)} onValueChange={(v) => setYear(Number(v))} options={years.map((y) => ({ value: String(y), label: String(y) }))} />
                  </div>
                  <Button variant="outline" size="icon-sm" disabled={year >= currentYear()} onClick={() => setYear(year + 1)} aria-label={t('period.next')}>
                    <ChevronRightIcon size={14} trigger="parent" />
                  </Button>
                </div>
              )}
              {timeKind === 'custom' && (
                <div className="flex items-center gap-2">
                  <Input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className="h-8 w-36 font-mono text-xs" />
                  <span className="text-subtle">—</span>
                  <Input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className="h-8 w-36 font-mono text-xs" />
                </div>
              )}
            </div>
          </div>

          <Field label={t('cmp.metric')} className="w-44">
            <Select
              size="sm"
              ariaLabel="Activity metric"
              value={metric}
              onValueChange={(v) => setMetric(v as Metric)}
              options={METRICS.map((m) => ({ value: m.value, label: getMetricLabel(m.value, locale) }))}
            />
          </Field>
        </div>
      </Card>

      {!snapshot.metric_available && <InlineNotice tone="warning">{t('dash.metricUnavailable')}</InlineNotice>}
      {snapshot.warnings.map((w) => <InlineNotice key={w} tone="warning">{w}</InlineNotice>)}

      <div className="flex flex-col gap-2">
        <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">{t('dash.career')}</span>
        <StatCards stats={snapshot.career} />
      </div>

      <div className="flex flex-col gap-2">
        <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">
          {range.start} — {range.end}
        </span>
        <StatCards stats={snapshot.stats} />
      </div>

      <Card>
        <CardHeader>
          <CardTitleGroup eyebrow={`${range.start} — ${range.end}`} title={t('dash.heatmapTitle')} description={t('dash.heatmapRange')} />
          {loading && <span className="text-xs text-subtle">{t('common.loading')}</span>}
        </CardHeader>
        <Heatmap startDay={range.start} endDay={range.end} daily={snapshot.daily} onDay={onDay} />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitleGroup eyebrow="PLATFORMS" title={t('dash.platforms')} /></CardHeader>
          <PlatformSummaryList rows={snapshot.platforms} onSelect={onPlatform} />
        </Card>
        <Card>
          <CardHeader><CardTitleGroup eyebrow="DIFFICULTY" title={t('dash.difficulty')} /></CardHeader>
          <DifficultyDistribution data={snapshot.difficulty} showSummary />
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitleGroup eyebrow="RECENT" title={t('dash.recent')} /></CardHeader>
        {!snapshot.recent.length ? (
          <EmptyState icon="inbox" size="sm" title={t('dash.recentEmpty')} />
        ) : (
          <div className="flex flex-col divide-y divide-border-soft">
            {snapshot.recent.map((item) => {
              const inner = (
                <>
                  <PlatformBadge platform={item.platform} />
                  <div className="min-w-0 flex-1">
                    <ProblemTitle problemId={item.problem_id} problemName={item.problem_name} />
                  </div>
                  <span className="shrink-0 font-mono text-[0.6875rem] tabular-nums text-subtle">
                    {new Date(item.epoch_second * 1000).toLocaleDateString(locale)}
                    {item.difficulty ? ` · ${item.difficulty}` : ''}
                  </span>
                </>
              );
              const targetUrl = preferredRecordUrl(item);
              return targetUrl ? (
                <a
                  key={`${item.platform}-${item.submission_id}`}
                  href={targetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-10 items-center gap-3 rounded-[var(--radius-sm)] px-2 py-2 hover:bg-secondary/50 transition-colors"
                >
                  {inner}
                </a>
              ) : (
                <div key={`${item.platform}-${item.submission_id}`} className="flex min-h-10 items-center gap-3 px-2 py-2">
                  {inner}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <RatingPanel userId={userId} lockPlatform={platform} formatNumber={formatNumber} />
    </div>
  );
}

/** Shared Rating Curve panel (now renders chart on both Overview and single-platform pages!) */
function RatingPanel({
  userId,
  lockPlatform,
  formatNumber,
}: {
  userId: string;
  lockPlatform?: Platform | null;
  formatNumber: (n: number) => string;
}) {
  const { t, locale } = useI18n();
  const [data, setData] = useState<RatingData | null>(null);
  const [selected, setSelected] = useState<Platform | undefined>(undefined);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    if (!userId) return;
    api.ratings(userId)
      .then((d) => { if (alive) setData(d); })
      .catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, [userId]);

  const platforms = useMemo(() => {
    if (!data) return [];
    if (lockPlatform) {
      return data.latest[lockPlatform] || data.rows.some((r) => r.platform === lockPlatform) ? [lockPlatform] : [];
    }
    return (Object.keys(data.latest) as Platform[]).filter((p) => data.rows.filter((r) => r.platform === p).length >= 2);
  }, [data, lockPlatform]);

  if (!data || !platforms.length) return null;
  const activePlatform = lockPlatform || (selected && platforms.includes(selected) ? selected : platforms[0]);
  const rows = data.rows.filter((r) => r.platform === activePlatform && r.new_rating != null && r.new_rating > 0);
  const latest = data.latest[activePlatform];
  const latestTone = activePlatform === 'atcoder' ? (latest?.tone ?? ratingTone('atcoder', latest?.rating, locale)) : null;
  const color = latestTone?.color ?? PLATFORM_META[activePlatform].accent;
  const delta = rows.length >= 2 ? rows[rows.length - 1].new_rating! - rows[rows.length - 2].new_rating! : null;

  const W = 640;
  const H = 192;
  const PAD_X = 48;
  const PAD_Y = 24;
  const min = rows.length ? Math.min(...rows.map((r) => r.new_rating!)) - 60 : 0;
  const max = rows.length ? Math.max(...rows.map((r) => r.new_rating!)) + 60 : 100;
  const x = (i: number) => PAD_X + (i / Math.max(1, rows.length - 1)) * (W - PAD_X * 2);
  const y = (v: number) => PAD_Y + (1 - (v - min) / Math.max(1, max - min)) * (H - PAD_Y * 2);
  const pts = rows.map((r, i) => `${x(i)},${y(r.new_rating!)}`).join(' ');
  const hp = hoverIdx != null && hoverIdx < rows.length ? rows[hoverIdx] : null;

  return (
    <Card>
      <CardHeader>
        <CardTitleGroup eyebrow={`RATING · ${getPlatformName(activePlatform, locale)}`} title={t('dash.rating')} />
        <div className="flex flex-wrap items-center gap-2">
          {!lockPlatform && platforms.length > 1 && (
            <Segmented
              size="sm"
              value={activePlatform}
              onValueChange={(v) => { setSelected(v as Platform); setHoverIdx(null); }}
              options={platforms.map((p) => ({ value: p, label: PLATFORM_META[p].short }))}
            />
          )}
          {latest && (
            <Badge
              variant="outline"
              className="gap-1.5 font-mono text-xs font-bold tabular-nums"
              style={{ borderColor: color, color: latestTone ? latestTone.color : PLATFORM_META[activePlatform].inkVar }}
            >
              <span>{latest.rating && latest.rating > 0 ? formatNumber(latest.rating) : t('dash.ratingUnrated')}</span>
              {latestTone && <span className="text-[0.6875rem]">{latestTone.label}</span>}
              {delta != null && (
                <span className={delta >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}>
                  {delta >= 0 ? `+${delta}` : delta}
                </span>
              )}
            </Badge>
          )}
        </div>
      </CardHeader>

      {!rows.length ? (
        <EmptyState icon="chart" size="sm" title={t('dash.ratingEmpty')} />
      ) : (
        <div className="relative" onMouseLeave={() => setHoverIdx(null)}>
          {hp && hoverIdx != null && (
            <div
              className="pointer-events-none absolute top-0 z-10 flex -translate-x-1/2 flex-col gap-0.5 rounded-[var(--radius-sm)] border border-border bg-popover p-2 text-xs shadow-[var(--shadow-md)]"
              style={{ left: `${Math.min(82, Math.max(18, (x(hoverIdx) / W) * 100))}%` }}
            >
              <strong className="max-w-[220px] truncate text-foreground">{hp.contest_name}</strong>
              <span className="font-mono tabular-nums text-muted-foreground">
                {hp.old_rating ?? '—'} → <strong className="text-foreground">{hp.new_rating ?? '—'}</strong>
              </span>
              <span className="font-mono text-[0.6875rem] text-subtle">
                {new Date(hp.epoch_second * 1000).toLocaleDateString(locale)}
                {hp.rank != null ? ` · ${t('dash.ratingRank', { n: hp.rank })}` : ''}
              </span>
            </div>
          )}
          <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full">
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <g key={f}>
                <line x1={PAD_X} x2={W - PAD_X} y1={PAD_Y + f * (H - PAD_Y * 2)} y2={PAD_Y + f * (H - PAD_Y * 2)} stroke="var(--line-soft)" strokeWidth="1" />
                <text x={PAD_X - 8} y={PAD_Y + f * (H - PAD_Y * 2) + 4} textAnchor="end" fill="var(--faint)" fontSize="11" fontFamily="var(--font-mono)">
                  {Math.round(max - f * (max - min))}
                </text>
              </g>
            ))}
            <polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {rows.map((r, i) => (
              <circle
                key={`${r.platform}-${r.epoch_second}-${i}`}
                cx={x(i)}
                cy={y(r.new_rating!)}
                r={hoverIdx === i ? 5 : 3.2}
                tabIndex={0}
                fill={ratingTone(activePlatform, r.new_rating, locale)?.color ?? color}
                style={{ cursor: 'pointer', outline: 'none' }}
                onMouseEnter={() => setHoverIdx(i)}
                onFocus={() => setHoverIdx(i)}
              />
            ))}
          </svg>
        </div>
      )}

      {lockPlatform && rows.length > 0 && (
        <div className="flex flex-col divide-y divide-border-soft border-t border-border-soft pt-2">
          {rows.slice(-8).reverse().map((row, i) => (
            <div key={`${row.platform}-${row.epoch_second}-${i}`} className="flex items-center gap-3 py-2 text-xs">
              <span className="min-w-0 flex-1 truncate text-foreground">{row.contest_name}</span>
              <strong
                className="font-mono font-semibold tabular-nums"
                style={{ color: activePlatform === 'atcoder' ? ratingTone('atcoder', row.new_rating, locale)?.color : undefined }}
              >
                {row.new_rating}
              </strong>
              <span className="shrink-0 font-mono text-[0.6875rem] text-subtle">
                {new Date(row.epoch_second * 1000).toLocaleDateString(locale)}
                {row.performance != null ? ` · ${t('dash.ratingPerf', { n: row.performance })}` : ''}
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Team Feed
// ─────────────────────────────────────────────────────────────────────────────

function TeamFeedPage({ groups, users }: { groups: GroupInfo[]; users: UserLite[] }) {
  const { t, formatDateTime } = useI18n();
  const [items, setItems] = useState<TeamFeedItem[]>([]);
  const [groupId, setGroupId] = useState('');
  const [userId, setUserId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const seqRef = useRef(0);

  const load = useCallback(async (silent = false) => {
    const seq = ++seqRef.current;
    if (!silent) setLoading(true);
    try {
      const list = await api.teamFeed(200, userId || null, groupId || null);
      if (seq === seqRef.current) { setItems(list); setError(''); }
    } catch (e) {
      if (seq === seqRef.current) setError(errText(e));
    } finally {
      if (seq === seqRef.current && !silent) setLoading(false);
    }
  }, [groupId, userId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) void load(true); }, 60000);
    return () => clearInterval(timer);
  }, [load]);

  const filteredUsers = users.filter((u) => !groupId || u.groupId === groupId);

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <header className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1 sm:flex-1 sm:basis-[220px]">
          <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">{t('feed.eyebrow')}</span>
          <h1 className="text-2xl font-bold leading-tight text-foreground">{t('feed.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('feed.desc')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-36">
            <Select size="sm" value={groupId} onValueChange={(v) => { setGroupId(v); setUserId(''); }} options={[{ value: '', label: t('insights.allGroups') }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} />
          </div>
          <div className="w-36">
            <Select size="sm" value={userId} onValueChange={setUserId} options={[{ value: '', label: t('feed.allUsers') }, ...filteredUsers.map((u) => ({ value: u.id, label: u.name }))]} />
          </div>
          <Button variant="default" size="sm" loading={loading} onClick={() => void load()}>
            <RefreshIcon size={14} trigger="parent" />
            <span>{t('common.refresh')}</span>
          </Button>
        </div>
      </header>

      {error && <InlineNotice tone="error">{error}</InlineNotice>}

      <Card>
        {loading && !items.length ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : !items.length ? (
          <EmptyState icon="inbox" size="md" title={t('feed.empty')} />
        ) : (
          <div className="flex flex-col divide-y divide-border-soft">
            {items.map((x) => {
              const row = (
                <>
                  <time className="hidden sm:inline w-[124px] shrink-0 font-mono text-[0.6875rem] tabular-nums text-subtle">
                    {formatDateTime(x.epoch_second)}
                  </time>
                  <UserChip id={x.userId} className="max-w-[120px] shrink-0">{x.userName}</UserChip>
                  <PlatformBadge platform={x.platform} />
                  <div className="min-w-0 flex-1">
                    <ProblemTitle problemId={x.problem_id} problemName={x.problem_name} />
                  </div>
                  {x.difficulty && <Badge variant="pill">{x.difficulty}</Badge>}
                </>
              );
              const targetUrl = preferredRecordUrl(x);
              return targetUrl ? (
                <a
                  key={`${x.userId}-${x.platform}-${x.problem_key}`}
                  href={targetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-11 items-center gap-3 rounded-[var(--radius-sm)] px-2 py-2 hover:bg-secondary/50 transition-colors"
                >
                  {row}
                </a>
              ) : (
                <div key={`${x.userId}-${x.platform}-${x.problem_key}`} className="flex min-h-11 items-center gap-3 px-2 py-2">
                  {row}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin Gate / Monitor / Report / Settings / Data / Export / About
// ─────────────────────────────────────────────────────────────────────────────

function AdminRequired() {
  const { t } = useI18n();
  return (
    <EmptyState
      icon="lock"
      size="lg"
      title={t('common.adminRequired')}
      description={t('common.adminRequiredDesc')}
      actions={
        <Button variant="default" size="md" nativeButton={false} render={<a href="#/admin" />}>
          <ShieldCheckIcon size={15} trigger="parent" />
          <span>{t('common.openAdmin')}</span>
        </Button>
      }
    />
  );
}

function MonitorPage() {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-4 min-w-0">
      <header className="flex flex-col gap-1">
        <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">{t('monitor.eyebrow')}</span>
        <h1 className="text-2xl font-bold leading-tight text-foreground">{t('monitor.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('monitor.desc')}</p>
      </header>
      <MonitorBoard />
    </div>
  );
}

function ReportPage({ userId, userName, metric }: { userId: string; userName: string; metric: Metric }) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      setSnapshot(await api.snapshot(userId, null, `${currentYear()}-01-01`, today(), metric));
      setError('');
    } catch (e) { setError(errText(e)); }
    finally { setLoading(false); }
  }, [userId, metric]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <header className="flex flex-wrap items-end justify-between gap-4 no-print">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">{t('report.eyebrow')}</span>
          <h1 className="text-2xl font-bold leading-tight text-foreground">{t('report.title')} · {userName}</h1>
          <p className="text-sm text-muted-foreground">{t('report.desc')}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="default" size="sm" onClick={() => window.print()}>
            <PrinterIcon size={14} trigger="parent" />
            <span>{t('report.print')}</span>
          </Button>
          <Button variant="outline" size="sm" loading={loading} onClick={() => void load()}>
            <RefreshIcon size={14} trigger="parent" />
            <span>{t('common.refresh')}</span>
          </Button>
        </div>
      </header>
      {error && <InlineNotice tone="error">{error}</InlineNotice>}
      {loading && !snapshot && <Skeleton className="h-64 w-full" />}
      {snapshot && (
        <div className="flex flex-col gap-4">
          <Card className="print-card">
            <CardHeader><CardTitleGroup eyebrow={`${currentYear()}-01-01 — ${today()}`} title={userName} /></CardHeader>
            <StatCards stats={snapshot.stats} />
            <StatCards stats={snapshot.career} />
          </Card>
          <Card className="print-card">
            <CardHeader><CardTitleGroup title={t('dash.heatmapTitle')} /></CardHeader>
            <Heatmap startDay={`${currentYear()}-01-01`} endDay={today()} daily={snapshot.daily} />
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="print-card">
              <CardHeader><CardTitleGroup title={t('dash.platforms')} /></CardHeader>
              <PlatformSummaryList rows={snapshot.platforms} />
            </Card>
            <Card className="print-card">
              <CardHeader><CardTitleGroup title={t('dash.difficulty')} /></CardHeader>
              <DifficultyDistribution data={snapshot.difficulty} showSummary />
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function SettingsPage({ statuses, notify }: { statuses: SyncStatus[]; notify: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void }) {
  const { t, locale, formatDateTime } = useI18n();
  const copyJson = async () => {
    const payload = statuses.filter((s) => s.account).map((s) => ({ platform: s.platform, account: s.account }));
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      notify(t('common.copied'), 'success');
    } catch (e) {
      notify(`${t('common.copyFailed')}: ${errText(e)}`, 'error');
    }
  };
  return (
    <div className="flex flex-col gap-4 min-w-0">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">{t('settings.eyebrow')}</span>
          <h1 className="text-2xl font-bold leading-tight text-foreground">{t('settings.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('settings.desc')}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void copyJson()}>
            <ClipboardCopyIcon size={14} trigger="parent" />
            <span>{t('admin.users.jsonCopy')}</span>
          </Button>
          <Button variant="default" size="sm" nativeButton={false} render={<a href="#/admin" />}>
            <ShieldCheckIcon size={14} trigger="parent" />
            <span>{t('settings.editInAdmin')}</span>
          </Button>
        </div>
      </header>
      <Card>
        <div className="flex flex-col divide-y divide-border-soft">
          {PLATFORM_ORDER.map((p) => {
            const s = statuses.find((x) => x.platform === p);
            return (
              <div key={p} className="grid grid-cols-1 gap-2 py-3 sm:grid-cols-2 sm:items-center">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />
                  <div className="min-w-0">
                    <strong className="block truncate text-sm font-semibold text-foreground">{getPlatformName(p, locale)}</strong>
                    <span className="block truncate font-mono text-xs text-subtle">
                      {s?.account || t('settings.unbound')}
                    </span>
                  </div>
                </div>
                <div className="flex flex-col sm:items-end gap-0.5">
                  <Badge variant={s?.status === 'ok' ? 'ok' : s?.status === 'error' ? 'bad' : 'neutral'}>
                    {s?.status || 'idle'}
                  </Badge>
                  <span className="font-mono text-[0.6875rem] text-subtle">
                    {t('data.lastSuccess')}: {formatDateTime(s?.last_success)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

function DataPage({
  statuses,
  syncing,
  onSync,
  onSyncAll,
  onReload,
  notify,
}: {
  statuses: SyncStatus[];
  syncing: string | null;
  onSync: (p: Platform, full?: boolean) => void;
  onSyncAll: () => void;
  onReload: () => Promise<void>;
  notify: (s: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}) {
  const { t, locale, formatDateTime, formatNumber } = useI18n();
  const confirm = useConfirm();

  const triggerRebuild = async (p: Platform) => {
    const ok = await confirm({
      title: t('data.rebuildConfirmTitle', { platform: getPlatformName(p, locale) }),
      description: t('data.rebuildConfirmDesc'),
      confirmLabel: t('data.fullRebuild'),
      destructive: true,
    });
    if (ok) onSync(p, true);
  };

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">{t('data.eyebrow')}</span>
          <h1 className="text-2xl font-bold leading-tight text-foreground">{t('data.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('data.desc')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={async () => { await onReload(); notify(t('data.reloaded'), 'success'); }}>
            {t('data.reloadLocal')}
          </Button>
          <Button variant="default" size="sm" loading={syncing === 'all'} disabled={!!syncing && syncing !== 'all'} onClick={onSyncAll}>
            <RefreshIcon size={14} trigger="parent" />
            <span>{t('dash.syncAll')}</span>
          </Button>
        </div>
      </header>

      <Card>
        <div className="flex flex-col divide-y divide-border-soft">
          {PLATFORM_ORDER.map((p) => {
            const s = statuses.find((x) => x.platform === p);
            const rowBusy = syncing === p;
            return (
              <div key={p} className="grid grid-cols-1 gap-3 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-center">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />
                  <div className="min-w-0">
                    <strong className="block truncate text-sm font-semibold text-foreground">{getPlatformName(p, locale)}</strong>
                    <span className="block truncate font-mono text-xs text-subtle">
                      {s?.account || t('settings.unbound')} · {t('dash.cachedRecords', { n: formatNumber(s?.cached_records || 0) })}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
                  {s?.status === 'ok' && <CheckIcon size={14} className="text-[var(--ok)] shrink-0" trigger="none" />}
                  {(s?.status === 'error' || s?.status === 'auth_required') && <AlertTriangleIcon size={14} className="text-[var(--bad)] shrink-0" trigger="none" />}
                  <span className="truncate">{s?.message || t('dash.notSynced')} · {formatDateTime(s?.last_success)}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="xs" loading={rowBusy} disabled={!!syncing && !rowBusy} onClick={() => onSync(p)}>
                    <RefreshIcon size={12} trigger="parent" />
                    <span>{t('data.incSync')}</span>
                  </Button>
                  <Button variant="outline" size="xs" disabled={!!syncing} onClick={() => void triggerRebuild(p)}>
                    {t('data.fullRebuild')}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

function ExportPage({
  accountMap,
  metric,
  userId,
  userName,
  theme,
}: {
  accountMap: Record<string, string>;
  metric: Metric;
  userId: string;
  userName: string;
  theme: 'light' | 'dark';
}) {
  const { t, locale } = useI18n();
  const [until, setUntil] = useState(true);
  const [imgStart, setImgStart] = useState(`${currentYear()}-01-01`);
  const [imgEnd, setImgEnd] = useState(today());
  const [scope, setScope] = useState<'all' | Platform>('all');
  const [format, setFormat] = useState<'png' | 'svg'>('png');
  const [imgBusy, setImgBusy] = useState(false);
  const [imgMsg, setImgMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  const [csvUserScope, setCsvUserScope] = useState<'current' | 'all'>('current');
  const [csvTimeScope, setCsvTimeScope] = useState<'all' | 'custom'>('all');
  const [csvStart, setCsvStart] = useState(`${currentYear()}-01-01`);
  const [csvEnd, setCsvEnd] = useState(today());
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvMsg, setCsvMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  const runImg = async () => {
    setImgBusy(true);
    setImgMsg(null);
    try {
      const r = until ? scopeRange('until', currentYear(), '', '') : { start: imgStart, end: imgEnd };
      const snap = await api.snapshot(userId, scope === 'all' ? null : scope, r.start, r.end, metric);
      const name = await exportHeatmap(
        `OJ Insight · ${scope === 'all' ? t('common.all') : getPlatformName(scope, locale)}${userName ? ` · ${userName}` : ''} · ${r.start} — ${r.end}`,
        snap.daily,
        Number(r.start.slice(0, 4)),
        Number(r.end.slice(0, 4)),
        format,
        r.start,
        r.end,
        theme,
      );
      if (name) setImgMsg({ text: t('export.done', { file: name }), tone: 'success' });
    } catch (e) {
      setImgMsg({ text: errText(e), tone: 'error' });
    } finally {
      setImgBusy(false);
    }
  };

  const runCsv = async () => {
    setCsvBusy(true);
    setCsvMsg(null);
    try {
      const rows = await api.records(
        csvUserScope === 'all' ? null : userId,
        csvTimeScope === 'custom' ? (csvStart || null) : null,
        csvTimeScope === 'custom' ? (csvEnd || null) : null,
      );
      rows.sort((a, b) => a.epoch_second - b.epoch_second);
      const file = `OJ-Insight-records-${csvUserScope === 'all' ? 'all-users' : (userId || 'user')}.csv`;
      await exportSubmissionsCsv(rows, file, locale);
      setCsvMsg({ text: t('export.done', { file: `${file} (${rows.length})` }), tone: 'success' });
    } catch (e) {
      setCsvMsg({ text: errText(e), tone: 'error' });
    } finally {
      setCsvBusy(false);
    }
  };

  const previewLevels = theme === 'dark'
    ? ['#1e1e24', '#14532d', '#166534', '#22c55e', '#4ade80']
    : ['#f4f4f5', '#bbf7d0', '#4ade80', '#16a34a', '#166534'];

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <header className="flex flex-col gap-1">
        <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">{t('export.eyebrow')}</span>
        <h1 className="text-2xl font-bold leading-tight text-foreground">{t('export.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('export.desc')}</p>
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitleGroup eyebrow="IMAGE" title={t('export.heatmapCard')} description={t('export.heatmapDesc')} />
            <Badge variant="outline">{t('export.themeHint', { theme: t(theme === 'dark' ? 'common.theme.dark' : 'common.theme.light') })}</Badge>
          </CardHeader>

          <Field label={t('dash.time.until')}>
            <Segmented
              size="sm"
              value={until ? 'until' : 'custom'}
              onValueChange={(v) => setUntil(v === 'until')}
              options={[
                { value: 'until', label: t('dash.time.until') },
                { value: 'custom', label: t('dash.time.custom') },
              ]}
            />
          </Field>
          {!until && (
            <div className="flex items-center gap-2">
              <Input type="date" value={imgStart} onChange={(e) => setImgStart(e.target.value)} className="font-mono text-xs" />
              <span className="text-subtle">—</span>
              <Input type="date" value={imgEnd} onChange={(e) => setImgEnd(e.target.value)} className="font-mono text-xs" />
            </div>
          )}
          <Field label={t('sub.filterPlatform')}>
            <Select
              value={scope}
              onValueChange={(v) => setScope(v as 'all' | Platform)}
              options={[
                { value: 'all', label: t('feed.allPlatforms') },
                ...PLATFORM_ORDER.map((p) => ({ value: p, label: getPlatformName(p, locale), disabled: !accountMap[p] })),
              ]}
            />
          </Field>
          <Field label={t('export.format')}>
            <Segmented
              size="sm"
              value={format}
              onValueChange={(v) => setFormat(v as 'png' | 'svg')}
              options={[{ value: 'png', label: 'PNG 2×' }, { value: 'svg', label: 'SVG' }]}
            />
          </Field>
          <div className="flex flex-col gap-2">
            <Button variant="default" loading={imgBusy} disabled={!userId || (!until && imgStart > imgEnd)} onClick={() => void runImg()}>
              <DownloadIcon size={15} trigger="parent" />
              <span>{t(format === 'png' ? 'export.downloadPng' : 'export.downloadSvg')}</span>
            </Button>
            {imgMsg && <InlineNotice tone={imgMsg.tone}>{imgMsg.text}</InlineNotice>}
          </div>
        </Card>

        <Card className="items-center justify-center bg-surface">
          <div className="flex w-full max-w-md flex-col gap-3 rounded-[var(--radius-md)] border border-border bg-card p-4 shadow-[var(--shadow-sm)]">
            <div className="flex items-center justify-between text-xs">
              <strong className="text-foreground">OJ Insight · {t('export.preview')}</strong>
              <span className="font-mono text-subtle">{until ? t('dash.time.until') : `${imgStart} — ${imgEnd}`}</span>
            </div>
            <div className="grid grid-cols-[repeat(20,minmax(0,1fr))] gap-1">
              {Array.from({ length: 140 }).map((_, i) => (
                <i
                  key={i}
                  className="aspect-square rounded-[2px]"
                  style={{ backgroundColor: previewLevels[(i * 17 + i * i) % 5] }}
                />
              ))}
            </div>
            <span className="font-mono text-[0.6875rem] text-subtle">
              {scope === 'all' ? t('feed.allPlatforms') : getPlatformName(scope, locale)}{userName ? ` · ${userName}` : ''}
            </span>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitleGroup eyebrow="CSV" title={t('export.csvCard')} description={t('export.csvDesc')} />
        </CardHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('sub.filterUser')}>
            <Select
              value={csvUserScope}
              onValueChange={(v) => setCsvUserScope(v as 'current' | 'all')}
              options={[
                { value: 'current', label: userName || t('nav.currentUser') },
                { value: 'all', label: t('export.allUsers') },
              ]}
            />
          </Field>
          <Field label={t('dash.time.until')}>
            <Segmented
              size="sm"
              value={csvTimeScope}
              onValueChange={(v) => setCsvTimeScope(v as 'all' | 'custom')}
              options={[
                { value: 'all', label: t('common.allHistory') },
                { value: 'custom', label: t('dash.time.custom') },
              ]}
            />
          </Field>
          {csvTimeScope === 'custom' && (
            <div className="flex items-end gap-2">
              <Input type="date" value={csvStart} onChange={(e) => setCsvStart(e.target.value)} className="h-9 font-mono text-xs" />
              <span className="pb-2 text-subtle">—</span>
              <Input type="date" value={csvEnd} onChange={(e) => setCsvEnd(e.target.value)} className="h-9 font-mono text-xs" />
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="default" loading={csvBusy} disabled={csvUserScope === 'current' && !userId} onClick={() => void runCsv()}>
            <FileSpreadsheetIcon size={15} trigger="parent" />
            <span>{t('export.downloadCsv')}</span>
          </Button>
          {csvMsg && <InlineNotice tone={csvMsg.tone} className="flex-1">{csvMsg.text}</InlineNotice>}
        </div>
      </Card>
    </div>
  );
}

function AboutPage() {
  const { t, locale } = useI18n();
  const [update, setUpdate] = useState<Awaited<ReturnType<typeof api.checkForUpdates>> | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');

  const check = async () => {
    setChecking(true);
    setError('');
    try { setUpdate(await api.checkForUpdates()); }
    catch (e) { setError(errText(e)); }
    finally { setChecking(false); }
  };

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <header className="flex flex-col gap-1">
        <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">{t('about.eyebrow')}</span>
        <h1 className="text-2xl font-bold leading-tight text-foreground">{t('about.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('about.desc')}</p>
      </header>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-bold text-foreground">OJ Insight Manager</h2>
            <p className="font-mono text-xs text-subtle">{t('about.version')} 0.2.0</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {update ? (
              <Badge variant={update.updateAvailable ? 'warn' : 'ok'}>
                {update.updateAvailable ? t('about.updateAvailable', { v: update.latestVersion }) : t('about.upToDate')}
              </Badge>
            ) : (
              <Button variant="default" size="sm" loading={checking} onClick={() => void check()}>
                <RefreshIcon size={14} trigger="parent" />
                <span>{t('about.checkUpdate')}</span>
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => api.openExternal('https://github.com/sam5440/OJ_Insight_Manager')}>
              <GithubBrandIcon size={14} />
              <span>{t('about.repo')}</span>
              <ExternalLinkIcon size={12} trigger="parent" />
            </Button>
            <Button variant="outline" size="sm" nativeButton={false} render={<a href="#/admin" />}>
              <ShieldCheckIcon size={14} trigger="parent" />
              <span>{t('nav.adminPortal')}</span>
            </Button>
          </div>
        </div>
        {error && <InlineNotice tone="error">{error}</InlineNotice>}
      </Card>

      <Card>
        <CardHeader><CardTitleGroup eyebrow="CAPABILITIES" title={t('about.metricsTitle')} /></CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border text-[0.6875rem] uppercase tracking-wider text-subtle">
                <th className="py-2 pr-4 font-medium">{t('about.col.platform')}</th>
                <th className="py-2 pr-4 font-medium">{t('about.col.capability')}</th>
                <th className="py-2 font-medium">{t('about.col.notes')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-soft">
              {PLATFORM_ORDER.map((p) => (
                <tr key={p}>
                  <td className="whitespace-nowrap py-3 pr-4">
                    <span className="inline-flex items-center gap-2 font-medium text-foreground">
                      <span className="oj-dot" style={{ background: PLATFORM_META[p].accent }} />
                      {getPlatformName(p, locale)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap py-3 pr-4 text-foreground">{t(`about.cap.${p}` as Parameters<typeof t>[0])}</td>
                  <td className="py-3 text-muted-foreground">{t(`about.note.${p}` as Parameters<typeof t>[0])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
