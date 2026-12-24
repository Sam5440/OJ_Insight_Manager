import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangleIcon,
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitleGroup,
  CheckIcon,
  ClipboardCopyIcon,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DownloadIcon,
  EmptyState,
  ExternalLinkIcon,
  Field,
  FileSpreadsheetIcon,
  GithubBrandIcon,
  InfoIcon,
  InlineNotice,
  Input,
  MaximizeIcon,
  MenuIcon,
  PinIcon,
  PrinterIcon,
  Progress,
  RefreshIcon,
  SearchIcon,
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
  XIcon,
} from '@/components/ui';
import Sidebar, { MobileBottomNav, type Page } from './components/Sidebar';
import MonitorBoard from './components/MonitorBoard';
import HallOfFamePage from './components/HallOfFame';
import UserDetailModal from './components/UserDetailModal';
import DifficultyTrendPanel from './components/DifficultyTrendPanel';
import Heatmap from './components/Heatmap';
import StatCards from './components/StatCards';
import DayDrawer from './components/DayDrawer';
import SubmissionExplorer from './components/SubmissionExplorer';
import PlatformCompare from './components/PlatformCompare';
import ProgressRangeControls, { type TimeFilterControls } from './components/ProgressRangeControls';
import {
  CountModeSwitch,
  CountValue,
  DifficultyDistribution,
  LeaderboardList,
  PlatformDot,
  PlatformSummaryList,
  UserChip,
  countCellValue,
  useCountMode,
} from './components/AnalyticsPrimitives';
import { PageHeader, RecordListRow, ThemeLangControls } from './components/PageChrome';
import { SubmissionRecordRow } from './components/SubmissionPrimitives';
import { adminApi, api, isTauri } from './lib/api';
import { exportHeatmap, exportSubmissionsCsv } from './lib/export';
import { errText } from './lib/errors';
import { preferredRecordUrl } from './lib/submissions';
import { today } from './lib/date';
import { useI18n } from './lib/i18n';
import {
  customDays,
  ensureMinSpanDays,
  insightPresets,
  isDayStr,
  PERIODS,
  queryFromRange,
  rangeFromQuery,
  resolveTimeFilter,
  type InsightRange,
  type RangeBase,
  type TimeFilter,
} from './lib/range';
import {
  getCountModeLabel,
  getCountModeNote,
  getMetricLabel,
  getPlatformName,
  METRICS,
  PLATFORM_META,
  PLATFORM_ORDER,
} from './lib/platforms';
import { useTheme } from './lib/theme';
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
  RecordItem,
  Snapshot,
  SummaryCards,
  SummaryItem,
  SyncStatus,
  TeamFeedItem,
  UserLite,
  UserPlatformData,
} from './types';

type TimeState = {
  base: RangeBase;
  period: CardPeriod;
  anchor: string;
  rangeSel: InsightRange;
  draftStart: string;
  draftEnd: string;
};

const HASH_PAGES: Page[] = ['overview', 'insights', 'hall', 'feed', 'monitor', 'submissions', 'compare', 'export', 'report', 'data', 'settings', 'about', ...PLATFORM_ORDER];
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

function defaultRangeSelection(): InsightRange {
  const preset = insightPresets('zh-CN')[0];
  return { key: preset.key, start: preset.start, end: preset.end };
}

/** 从 hash 查询串恢复统一时间筛选；支持 period+anchor 与区间深链接 */
function readTimeStateFromQuery(q: URLSearchParams): TimeState {
  const periods = insightPresets('zh-CN');
  const presetRange = defaultRangeSelection();
  const defaultPeriod: CardPeriod = 'week';
  const defaultAnchor = isDayStr(q.get('anchor')) ? String(q.get('anchor')) : today();

  const period = PERIODS.find((p) => p.value === q.get('period'))?.value;
  if (period) {
    return {
      base: 'period', period, anchor: defaultAnchor, rangeSel: presetRange,
      draftStart: presetRange.start, draftEnd: presetRange.end,
    };
  }
  const range = rangeFromQuery(q);
  if (range) {
    const hit = periods.find((p) => p.start === range.start && p.end === range.end);
    const rangeSel: InsightRange = hit
      ? { key: hit.key, start: hit.start, end: hit.end }
      : { key: 'custom', start: range.start, end: range.end };
    return {
      base: 'range', period: defaultPeriod, anchor: today(), rangeSel,
      draftStart: rangeSel.start, draftEnd: rangeSel.end,
    };
  }
  return {
    base: 'period', period: defaultPeriod, anchor: today(), rangeSel: presetRange,
    draftStart: presetRange.start, draftEnd: presetRange.end,
  };
}

function timeStateQuery(state: Pick<TimeState, 'base' | 'period' | 'anchor' | 'rangeSel'>): string {
  if (state.base === 'period') {
    const q = new URLSearchParams({ period: state.period });
    if (state.period !== 'total') q.set('anchor', state.anchor);
    return q.toString();
  }
  return queryFromRange(state.rangeSel.start, state.rangeSel.end);
}

export default function App() {
  const { t, locale } = useI18n();
  const [time, setTime] = useState<TimeState>(() => readTimeStateFromQuery(hashParts().query));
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
  const [dayError, setDayError] = useState<string | null>(null);
  const [modalPlatform, setModalPlatform] = useState<Platform | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(isTauri);
  const [adminChecked, setAdminChecked] = useState(isTauri);
  const [page, setPage] = useState<Page>(pageFromHash);
  const [theme, setTheme] = useTheme();
  const snapSeq = useRef(0);
  const statusSeq = useRef(0);
  const bootHasTimeQuery = useMemo(() => {
    const q = hashParts().query;
    return !!PERIODS.find((p) => p.value === q.get('period')) || !!rangeFromQuery(q);
  }, []);

  const onPeriod = useCallback((next: CardPeriod) => {
    setTime((prev) => ({
      ...prev,
      base: 'period',
      period: next,
      anchor: next !== 'total' ? today() : prev.anchor,
    }));
  }, []);
  const onAnchor = useCallback((anchor: string) => {
    setTime((prev) => ({ ...prev, base: 'period', anchor }));
  }, []);
  const onRange = useCallback((next: InsightRange) => {
    setTime((prev) => ({
      ...prev,
      base: 'range',
      rangeSel: next,
      draftStart: next.start,
      draftEnd: next.end,
    }));
  }, []);
  const onDraftStart = useCallback((day: string) => {
    setTime((prev) => ({ ...prev, draftStart: day }));
  }, []);
  const onDraftEnd = useCallback((day: string) => {
    setTime((prev) => ({ ...prev, draftEnd: day }));
  }, []);

  const totalStart = useMemo(() => {
    const personalPage = page === 'overview' || page === 'report' || page === 'export' ||
      PLATFORM_ORDER.includes(page as Platform);
    const source = personalPage
      ? users.filter((u) => u.id === currentUserId)
      : users;
    const days = source
      .map((u) => u.first_day)
      .filter((day): day is string => isDayStr(day));
    return days.length ? days.sort()[0] : today();
  }, [page, currentUserId, users]);
  const resolved = useMemo(() => resolveTimeFilter(time, totalStart), [time, totalStart]);
  const filter = useMemo<TimeFilter>(() => ({ ...time, ...resolved }), [time, resolved]);
  const range = useMemo(() => ({ start: filter.start, end: filter.end }), [filter.start, filter.end]);
  const timeControls = useMemo<TimeFilterControls>(() => ({
    filter, onPeriod, onAnchor, onRange, onDraftStart, onDraftEnd,
  }), [filter, onPeriod, onAnchor, onRange, onDraftStart, onDraftEnd]);
  const hashQuery = useMemo(
    () => timeStateQuery(time),
    [time.base, time.period, time.anchor, time.rangeSel.start, time.rangeSel.end],
  );

  // Single centralized admin check
  useEffect(() => {
    if (isTauri) { setIsAdmin(true); setAdminChecked(true); return; }
    api.verifyAdmin()
      .then((r) => setIsAdmin(r.admin))
      .catch(() => setIsAdmin(false))
      .finally(() => setAdminChecked(true));
  }, []);

  useEffect(() => {
    const onHash = () => {
      if (isStandaloneHash(window.location.hash)) return;
      setPage(pageFromHash());
      const q = hashParts().query;
      if (PERIODS.find((p) => p.value === q.get('period')) || rangeFromQuery(q)) {
        const next = readTimeStateFromQuery(q);
        setTime((prev) => {
          if (
            prev.base === next.base && prev.period === next.period && prev.anchor === next.anchor &&
            prev.rangeSel.key === next.rangeSel.key &&
            prev.rangeSel.start === next.rangeSel.start && prev.rangeSel.end === next.rangeSel.end
          ) return prev;
          return next;
        });
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (isTauri || bootHasTimeQuery) return;
    api.publicSettings().then((s) => {
      if (s.summaryDefaultPeriod && PERIODS.some((p) => p.value === s.summaryDefaultPeriod)) {
        setTime((prev) => (prev.base === 'period' && prev.period === 'week'
          ? { ...prev, period: s.summaryDefaultPeriod as CardPeriod }
          : prev));
      }
    }).catch(() => { /* ignore */ });
  }, [bootHasTimeQuery]);

  useEffect(() => { setDayDetail(null); setDayError(null); setModalPlatform(null); }, [page, currentUserId]);

  useEffect(() => {
    if (isStandaloneHash(window.location.hash)) return;
    const want = `${hashFromPage(page)}?${hashQuery}`;
    replaceHash(want);
  }, [page, hashQuery]);

  const currentUser = useMemo(() => users.find((u) => u.id === currentUserId) || null, [users, currentUserId]);
  const selectedPlatform: Platform | null = PLATFORM_ORDER.includes(page as Platform) ? (page as Platform) : null;
  const pageNeedsSnapshot = page === 'overview' || selectedPlatform !== null;
  const pageNeedsStatuses = pageNeedsSnapshot || page === 'data' || page === 'settings' || page === 'export';

  const changePage = useCallback((p: Page) => {
    setPage(p);
    const want = `${hashFromPage(p)}?${hashQuery}`;
    if (window.location.hash !== want) window.location.hash = want;
    setNavOpen(false);
  }, [hashQuery]);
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

  useEffect(() => {
    if (!adminChecked) return;
    loadUsers();
  }, [loadUsers, adminChecked, isAdmin]);
  useEffect(() => { if (currentUserId) localStorage.setItem('oj_current_user', currentUserId); }, [currentUserId]);

  const loadStatuses = useCallback(async () => {
    if (!currentUserId) return false;
    const seq = ++statusSeq.current;
    try {
      const next = await api.getStatuses(currentUserId);
      if (seq === statusSeq.current) setStatuses(next);
      return true;
    } catch (e) {
      if (seq === statusSeq.current) notify(errText(e), 'error');
      return false;
    }
  }, [currentUserId, notify]);

  const loadSnapshot = useCallback(async () => {
    if (!currentUserId) return false;
    const seq = ++snapSeq.current;
    setLoading(true);
    try {
      const data = await api.snapshot(currentUserId, selectedPlatform, range.start, range.end, metric);
      if (seq === snapSeq.current) setSnapshot(data);
      return true;
    } catch (e) {
      if (seq === snapSeq.current) notify(errText(e), 'error');
      return false;
    } finally {
      if (seq === snapSeq.current) setLoading(false);
    }
  }, [currentUserId, selectedPlatform, range.start, range.end, metric, notify]);

  useEffect(() => {
    if (!pageNeedsStatuses) return;
    void loadStatuses();
  }, [loadStatuses, pageNeedsStatuses]);
  useEffect(() => {
    if (!pageNeedsSnapshot) return;
    void loadSnapshot();
  }, [loadSnapshot, pageNeedsSnapshot]);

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

  const openDay = async (day: string, platformOverride?: Platform | null) => {
    if (!currentUserId) return;
    const targetPlatform = platformOverride !== undefined ? platformOverride : selectedPlatform;
    setDayLoading(true);
    setDayError(null);
    setDayDetail({ day, items: [], aggregates: [] });
    try {
      setDayDetail(await api.dayDetail(day, currentUserId, targetPlatform));
    } catch (e) {
      const msg = errText(e);
      setDayError(msg);
      setDayDetail(null);
      notify(msg, 'error');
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
        <header className="mobile-topbar sticky top-0 z-[var(--z-topbar)] flex min-h-[calc(var(--topbar-mobile-h)+var(--safe-top))] items-center justify-between gap-2 border-b border-border bg-background/92 px-3 pl-[max(12px,var(--safe-left))] pr-[max(12px,var(--safe-right))] pt-[var(--safe-top)] backdrop-blur-md lg:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <Button variant="ghost" size="icon-sm" onClick={() => setNavOpen(true)} aria-label={t('common.openNav')}>
              <MenuIcon size={18} trigger="parent" />
            </Button>
            <strong className="truncate text-sm font-semibold text-foreground">{pageTitle}</strong>
            {currentUser && (page === 'overview' || selectedPlatform !== null || page === 'report' || page === 'export') && (
              <UserChip id={currentUser.id} className="hidden min-[420px]:inline-flex max-w-[96px] shrink-0">
                {currentUser.name}
              </UserChip>
            )}
          </div>
          <ThemeLangControls theme={theme} onChangeTheme={setTheme} compact />
        </header>

        <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-5 p-4 pl-[max(16px,var(--safe-left))] pr-[max(16px,var(--safe-right))] pb-[calc(var(--bottom-nav-h)+var(--safe-bottom)+32px)] lg:gap-6 lg:p-6 lg:pb-12 min-w-0">
          {!adminChecked && (page === 'export' || page === 'data' || page === 'settings' || page === 'report') ? (
            <Skeleton className="h-64 w-full rounded-[var(--radius-lg)]" />
          ) : !isAdmin && (page === 'export' || page === 'data' || page === 'settings' || page === 'report') ? (
            <AdminRequired />
          ) : page === 'insights' ? (
            <InsightsPage groups={groups} users={users} isAdmin={isAdmin} time={timeControls} />
          ) : page === 'hall' ? (
            <HallOfFamePage groups={groups} users={users} time={timeControls} />
          ) : page === 'feed' ? (
            <TeamFeedPage groups={groups} users={users} time={timeControls} />
          ) : page === 'monitor' ? (
            <MonitorPage />
          ) : page === 'submissions' ? (
            <SubmissionExplorer userId={currentUserId} users={users} isAdmin={isAdmin} time={timeControls} />
          ) : page === 'compare' ? (
            <PlatformCompare users={users} groups={groups} time={timeControls} />
          ) : page === 'report' ? (
            <ReportPage userId={currentUserId} userName={currentUser?.name || ''} metric={metric} time={timeControls} />
          ) : page === 'settings' ? (
            <SettingsPage statuses={statuses} notify={notify} />
          ) : page === 'data' ? (
            <DataPage
              statuses={statuses}
              syncing={syncing}
              onSync={syncOne}
              onSyncAll={syncAll}
              onReload={async () => {
                const [ok1, ok2] = await Promise.all([loadSnapshot(), loadStatuses()]);
                return ok1 && ok2;
              }}
              notify={notify}
            />
          ) : page === 'export' ? (
            <ExportPage accountMap={accountMap} metric={metric} userId={currentUserId} userName={currentUser?.name || ''} theme={theme} time={timeControls} />
          ) : page === 'about' ? (
            <AboutPage />
          ) : (
            <DashboardPage
              platform={selectedPlatform}
              time={timeControls}
              metric={metric}
              setMetric={setMetric}
              snapshot={snapshot}
              loading={loading}
              syncing={syncing}
              syncProgress={syncProgress}
              onSync={() => (selectedPlatform ? syncOne(selectedPlatform) : syncAll())}
              onDay={(day) => openDay(day)}
              onPlatform={(p) => setModalPlatform(p)}
              userName={currentUser?.name || ''}
              userId={currentUserId}
            />
          )}
        </main>
      </div>

      <MobileBottomNav page={page} onChange={changePage} activeLabel={pageTitle} />
      {modalPlatform && (
        <PlatformDetailModal
          platform={modalPlatform}
          userId={currentUserId}
          userName={currentUser?.name || ''}
          time={timeControls}
          metric={metric}
          setMetric={setMetric}
          syncing={syncing}
          onSync={syncOne}
          onDay={(day) => openDay(day, modalPlatform)}
          onOpenFull={(p) => {
            setModalPlatform(null);
            changePage(p);
          }}
          onClose={() => setModalPlatform(null)}
          notify={notify}
        />
      )}
      <DayDrawer
        detail={dayDetail}
        loading={dayLoading}
        error={dayError}
        aboveModal={modalPlatform !== null}
        onClose={() => { setDayDetail(null); setDayError(null); }}
      />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Insights Page (Default Home)
// ─────────────────────────────────────────────────────────────────────────────

type InsightTab = 'cards' | 'rank' | 'recent';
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

function InsightsPage({ groups, users, isAdmin, time }: { groups: GroupInfo[]; users: UserLite[]; isAdmin: boolean; time: TimeFilterControls }) {
  const { t, locale, formatNumber, formatDateTime } = useI18n();
  const confirm = useConfirm();
  const { filter } = time;
  const { base, period, anchor, rangeSel, draftStart, draftEnd } = filter;
  const [tab, setTab] = useState<InsightTab>('cards');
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

  useEffect(() => {
    if (isTauri) return;
    api.customRanges().then(setSavedRanges).catch(() => setSavedRanges([]));
  }, []);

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
        const rows = await api.summary(300, filter.start, filter.end);
        if (seq === loadSeq.current) setRecent(rows);
      }
      if (seq === loadSeq.current) setError('');
    } catch (e) {
      if (seq === loadSeq.current) setError(errText(e));
    } finally {
      if (seq === loadSeq.current && !silent) setLoading(false);
    }
  }, [tab, base, period, anchor, rangeSel.start, rangeSel.end, filter.start, filter.end, groupId, mode, refreshKey]);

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

  const userMetaOf = useMemo(() => {
    const map = new Map<string, { idx: number; pinned: boolean }>();
    users.forEach((u, idx) => map.set(u.id, { idx, pinned: !!u.pinned }));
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
    sorted.sort((a, b) => {
      const ma = userMetaOf.get(a.userId) || { idx: Number.MAX_SAFE_INTEGER, pinned: false };
      const mb = userMetaOf.get(b.userId) || { idx: Number.MAX_SAFE_INTEGER, pinned: false };
      if (ma.pinned !== mb.pinned) return mb.pinned ? 1 : -1;
      if (ma.pinned && mb.pinned) return ma.idx - mb.idx;
      if (sortBy === 'name') return a.userName.localeCompare(b.userName, locale);
      return primaryOf(b) - primaryOf(a) || b.totalCur - a.totalCur || a.userName.localeCompare(b.userName, locale);
    });
    return { ...cards, cards: sorted };
  }, [cards, groupId, memberId, sortBy, groupOf, userMetaOf, mode, locale]);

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
    time.onRange(next);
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
  const { mainTotal, subTotal, activeUsers, dayCount } = useMemo(() => {
    const main = shownCards
      ? shownCards.cards.reduce((sum, c) => sum + PLATFORM_ORDER.reduce((acc, p) => acc + countCellValue(c.cells[p], mode, 'cur'), 0), 0)
      : 0;
    const sub = shownCards && mode === 'both' ? shownCards.cards.reduce((sum, c) => sum + c.totalCur, 0) : undefined;
    const active = shownCards ? shownCards.cards.filter((c) => PLATFORM_ORDER.some((p) => (c.cells[p]?.cur ?? 0) > 0)).length : 0;
    const dc = statsRange ? customDays(statsRange[0], statsRange[1]) : null;
    return { mainTotal: main, subTotal: sub, activeUsers: active, dayCount: dc };
  }, [shownCards, mode, statsRange]);
  const savedHit = savedRanges.find((r) => r.start_day === rangeSel.start && r.end_day === rangeSel.end)?.id || '';

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <PageHeader
        eyebrow={t('insights.eyebrow')}
        title={t('insights.title')}
        description={t('insights.desc')}
        actions={
          <>
            {!isTauri && <CountModeSwitch mode={mode} onChange={setMode} compact />}
            <Button variant="outline" size="sm" loading={loading} onClick={() => setRefreshKey((v) => v + 1)}>
              <RefreshIcon size={14} trigger="parent" />
              <span>{t('insights.refreshAll')}</span>
            </Button>
          </>
        }
      />

      {error && (
        <InlineNotice tone="error" action={<Button variant="outline" size="xs" onClick={() => setRefreshKey((v) => v + 1)}>{t('common.retry')}</Button>}>
          {error}
        </InlineNotice>
      )}

      {/* Filters */}
      <Card>
        <ProgressRangeControls
          {...time}
          onRange={applyRange}
          onInvalid={(msg) => setRangeFeedback({ text: msg, tone: 'warning' })}
        />

        <div className={cn('grid gap-3 border-t border-border-soft pt-3', savedRanges.length > 0 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3')}>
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
              onKeyDown={(e) => { if (e.key === 'Enter') void saveRange(false); }}
              className="h-8 max-w-[220px] text-xs"
            />
            <Button variant="secondary" size="xs" onClick={() => void saveRange(false)}>
              {t('range.save')}
            </Button>
            <Button variant="ghost" size="xs" onClick={() => void saveRange(true)}>
              {t('range.saveDefault')}
            </Button>
            {savedRanges.map((row) => (
              <Badge key={row.id} variant={savedHit === row.id ? 'ok' : 'outline'} className="gap-1 py-0.5 pr-0.5">
                <button
                  type="button"
                  onClick={() => applyRange({ key: 'saved', start: row.start_day, end: row.end_day })}
                  className="cursor-pointer px-1 py-0.5 text-left hover:underline"
                >
                  {row.name}
                </button>
                <button
                  type="button"
                  onClick={() => void removeRange(row)}
                  aria-label={`${t('common.delete')} ${row.name}`}
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full text-subtle hover:bg-[var(--bad-bg)] hover:text-[var(--bad)] cursor-pointer touch-target"
                >
                  <TrashIcon size={11} trigger="none" />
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
                        {userMetaOf.get(c.userId)?.pinned && (
                          <PinIcon size={12} trigger="none" className="shrink-0 text-[var(--ok)]" />
                        )}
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
                                <PlatformDot platform={p} />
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
                {shownRecent.map((x) => (
                  <RecordListRow
                    key={`${x.userId}-${x.platform}-${x.submission_id}`}
                    item={x}
                    showUser
                  />
                ))}
              </div>
            )}
          </Card>
        </TabsContent>
      </Tabs>

      {pick && (
        <UserDetailModal
          userId={pick.id}
          userName={pick.name}
          start={filter.start}
          end={filter.end}
          initialMode={mode}
          onClose={() => setPick(null)}
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Personal Dashboard / Single Platform Page
// ─────────────────────────────────────────────────────────────────────────────

function DashboardPage({
  platform,
  time,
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
  embedded = false,
}: {
  platform: Platform | null;
  time: TimeFilterControls;
  metric: Metric;
  setMetric: (m: Metric) => void;
  snapshot: Snapshot;
  loading: boolean;
  syncing: string | null;
  syncProgress: { done: number; total: number; added: number; failed: number } | null;
  onSync: () => void;
  onDay: (day: string) => void;
  onPlatform?: (p: Platform) => void;
  userName: string;
  userId: string;
  embedded?: boolean;
}) {
  const { t, locale, formatNumber } = useI18n();
  const title = platform ? getPlatformName(platform, locale) : t('dash.overviewTitle', { name: userName || '—' });
  const range = { start: time.filter.start, end: time.filter.end };
  const heatmapSpan = useMemo(() => ensureMinSpanDays(range.start, range.end, 365), [range.start, range.end]);
  const [paddedDaily, setPaddedDaily] = useState<Snapshot['daily'] | null>(null);
  const [heatmapLoading, setHeatmapLoading] = useState(false);

  useEffect(() => {
    if (!heatmapSpan.padded || !userId) {
      setPaddedDaily(null);
      setHeatmapLoading(false);
      return;
    }
    let alive = true;
    setHeatmapLoading(true);
    api.snapshot(userId, platform, heatmapSpan.start, heatmapSpan.end, metric)
      .then((d) => { if (alive) setPaddedDaily(d.daily); })
      .catch(() => { if (alive) setPaddedDaily(null); })
      .finally(() => { if (alive) setHeatmapLoading(false); });
    return () => { alive = false; };
  }, [heatmapSpan.padded, heatmapSpan.start, heatmapSpan.end, userId, platform, metric]);

  const heatmapDaily = heatmapSpan.padded ? (paddedDaily ?? snapshot.daily) : snapshot.daily;

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <PageHeader
        eyebrow={t(platform ? 'dash.platformEyebrow' : 'dash.overviewEyebrow')}
        title={title}
        actions={
          <Button variant="default" size="sm" loading={!!syncing} onClick={onSync}>
            <RefreshIcon size={14} trigger="parent" />
            <span>{syncProgress ? `${syncProgress.done}/${syncProgress.total}` : t(platform ? 'dash.syncInc' : 'dash.syncAll')}</span>
          </Button>
        }
      />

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
        <ProgressRangeControls
          {...time}
          onInvalid={(msg) => showToast(msg, { tone: 'warning' })}
        />
        <div className="flex flex-wrap items-end gap-4 border-t border-border-soft pt-3">
          <Field label={t('cmp.metric')} className="w-44">
            <Select
              size="sm"
              ariaLabel={t('cmp.metric')}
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
          <CardTitleGroup
            eyebrow={`${heatmapSpan.start} — ${heatmapSpan.end}`}
            title={t('dash.heatmapTitle')}
            description={heatmapSpan.padded ? t('dash.heatmapPadded') : t('dash.heatmapRange')}
          />
          {(loading || heatmapLoading) && <span className="text-xs text-subtle">{t('common.loading')}</span>}
        </CardHeader>
        <Heatmap startDay={heatmapSpan.start} endDay={heatmapSpan.end} daily={heatmapDaily} onDay={onDay} />
      </Card>

      <Card>
        <CardHeader>
          <CardTitleGroup
            eyebrow="PLATFORMS"
            title={t('dash.platforms')}
            description={!embedded && platform === null && onPlatform ? t('dash.platformsHint') : undefined}
          />
        </CardHeader>
        <PlatformSummaryList
          rows={snapshot.platforms}
          onSelect={!embedded && platform === null ? onPlatform : undefined}
        />
      </Card>

      <Card>
        <CardHeader><CardTitleGroup eyebrow="DIFFICULTY" title={t('dash.difficulty')} /></CardHeader>
        <DifficultyDistribution data={snapshot.difficulty} showSummary />
      </Card>

      <DifficultyTrendPanel
        userId={userId}
        lockPlatform={platform}
        rangeStart={range.start}
        rangeEnd={range.end}
      />

      <RatingPanel userId={userId} lockPlatform={platform} formatNumber={formatNumber} />

      <UserSubmissionsPanel userId={userId} lockPlatform={platform} rangeStart={range.start} rangeEnd={range.end} />
    </div>
  );
}

/** 90% viewport floating modal for previewing a single platform sub-page from Personal Overview */
function PlatformDetailModal({
  platform,
  userId,
  userName,
  time,
  metric,
  setMetric,
  syncing,
  onSync,
  onDay,
  onOpenFull,
  onClose,
  notify,
}: {
  platform: Platform;
  userId: string;
  userName: string;
  time: TimeFilterControls;
  metric: Metric;
  setMetric: (m: Metric) => void;
  syncing: string | null;
  onSync: (p: Platform) => Promise<void>;
  onDay: (day: string) => void;
  onOpenFull: (p: Platform) => void;
  onClose: () => void;
  notify: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}) {
  const { t, locale } = useI18n();
  const [modalSnapshot, setModalSnapshot] = useState<Snapshot>(emptySnapshot);
  const [modalLoading, setModalLoading] = useState(true);
  const [scrolled, setScrolled] = useState(false);
  const seqRef = useRef(0);

  const loadModalSnapshot = useCallback(async () => {
    if (!userId) return;
    const seq = ++seqRef.current;
    setModalLoading(true);
    try {
      const data = await api.snapshot(userId, platform, time.filter.start, time.filter.end, metric);
      if (seq === seqRef.current) setModalSnapshot(data);
    } catch (e) {
      if (seq === seqRef.current) notify(errText(e), 'error');
    } finally {
      if (seq === seqRef.current) setModalLoading(false);
    }
  }, [userId, platform, time.filter.start, time.filter.end, metric, notify]);

  useEffect(() => {
    void loadModalSnapshot();
  }, [loadModalSnapshot]);

  const handleSync = async () => {
    await onSync(platform);
    await loadModalSnapshot();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        showClose={false}
        className={cn(
          'h-[90dvh] max-h-[90dvh] w-[90vw] max-w-[90vw]',
          'max-sm:my-auto max-sm:h-[90dvh] max-sm:max-h-[90dvh] max-sm:w-[90vw] max-sm:max-w-[90vw] max-sm:rounded-[var(--radius-2xl)] max-sm:border-b max-sm:pb-0',
        )}
      >
        {/* Pinned Top Bar: Left (Open Full Page) · Center (Return Hint) · Right (Close ×) */}
        <div
          className={cn(
            'flex shrink-0 flex-col gap-1.5 border-b border-border bg-surface/90 px-4 py-2.5 backdrop-blur-sm transition-shadow duration-[var(--dur-fast)]',
            scrolled && 'shadow-[var(--shadow-xs)]',
          )}
        >
          <div className="flex items-center justify-between gap-2 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:gap-3">
            <Button
              variant="outline"
              size="sm"
              className="justify-self-start"
              onClick={() => onOpenFull(platform)}
            >
              <MaximizeIcon size={14} trigger="parent" />
              <span>{t('dash.platformModal.openFull')}</span>
            </Button>

            <div className="hidden sm:inline-flex items-center justify-center gap-1.5 justify-self-center rounded-full border border-border-soft bg-secondary/80 px-3 py-1 text-xs text-muted-foreground select-none whitespace-nowrap">
              <InfoIcon size={13} trigger="none" className="shrink-0 text-subtle" />
              <span>{t('dash.platformModal.returnHintBefore')}</span>
              <kbd className="rounded-[var(--radius-xs)] border border-border bg-card px-1.5 py-0.5 font-mono text-[0.6875rem] font-medium leading-none text-foreground shadow-[0_1px_0_var(--line)]">
                Esc
              </kbd>
              <span>{t('dash.platformModal.returnHintAfter')}</span>
            </div>

            <DialogClose
              aria-label={t('common.close')}
              data-kubai-trigger=""
              className={cn(
                'inline-flex h-8 w-8 shrink-0 items-center justify-center justify-self-end rounded-[var(--radius-sm)]',
                'text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer touch-target',
              )}
            >
              <XIcon size={16} trigger="parent" />
            </DialogClose>
          </div>

          <div className="flex sm:hidden items-center justify-center gap-1 text-[0.6875rem] text-muted-foreground select-none">
            <InfoIcon size={12} trigger="none" className="shrink-0 text-subtle" />
            <span className="truncate">{t('dash.platformModal.returnHintMobile')}</span>
          </div>

          <DialogTitle className="sr-only">
            {t('dash.platformModal.title', { platform: getPlatformName(platform, locale) })}
          </DialogTitle>
        </div>

        {/* Scrollable platform detail sub-page body */}
        <div
          className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5"
          onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 4)}
        >
          <DashboardPage
            embedded
            platform={platform}
            time={time}
            metric={metric}
            setMetric={setMetric}
            snapshot={modalSnapshot}
            loading={modalLoading}
            syncing={syncing}
            syncProgress={null}
            onSync={handleSync}
            onDay={onDay}
            userName={userName}
            userId={userId}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

const SUBMISSIONS_PAGE_SIZE = 50;

/** Complete submission log panel placed below Rating History on personal overview & single-platform pages */
function UserSubmissionsPanel({
  userId,
  lockPlatform,
  rangeStart,
  rangeEnd,
}: {
  userId: string;
  lockPlatform: Platform | null;
  rangeStart: string;
  rangeEnd: string;
}) {
  const { t, locale, formatNumber } = useI18n();
  const [acceptedOnly, setAcceptedOnly] = useState(false);
  const [scope, setScope] = useState<'all' | 'range'>('all');
  const [platformFilter, setPlatformFilter] = useState<string>('');
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  const [records, setRecords] = useState<RecordItem[]>([]);
  const [summary, setSummary] = useState<UserPlatformData['record_summary']>(undefined);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const reqSeqRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(queryInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [queryInput]);

  const effectivePlatforms = useMemo<Platform[]>(
    () => (lockPlatform ? [lockPlatform] : platformFilter ? [platformFilter as Platform] : []),
    [lockPlatform, platformFilter],
  );
  const effectiveStart = scope === 'range' ? rangeStart : null;
  const effectiveEnd = scope === 'range' ? rangeEnd : null;

  useEffect(() => {
    if (!userId) {
      setRecords([]);
      setSummary(undefined);
      setTotal(0);
      setOffset(0);
      return;
    }
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError('');
    api.userPlatforms(userId, effectivePlatforms, effectiveStart, effectiveEnd, {
      limit: SUBMISSIONS_PAGE_SIZE,
      offset: 0,
      q: query || undefined,
      acceptedOnly,
    })
      .then((data) => {
        if (reqSeqRef.current !== seq) return;
        const rows = data.records || [];
        setRecords(rows);
        setSummary(data.record_summary);
        setTotal(data.total ?? rows.length);
        setOffset((data.offset || 0) + rows.length);
      })
      .catch((e) => {
        if (reqSeqRef.current !== seq) return;
        setError(errText(e));
      })
      .finally(() => {
        if (reqSeqRef.current === seq) setLoading(false);
      });
  }, [userId, effectivePlatforms, effectiveStart, effectiveEnd, query, acceptedOnly, refreshKey]);

  const loadMore = async () => {
    if (!userId || loadingMore) return;
    const seq = ++reqSeqRef.current;
    setLoadingMore(true);
    try {
      const data = await api.userPlatforms(userId, effectivePlatforms, effectiveStart, effectiveEnd, {
        limit: SUBMISSIONS_PAGE_SIZE,
        offset,
        q: query || undefined,
        acceptedOnly,
      });
      if (reqSeqRef.current !== seq) return;
      const rows = data.records || [];
      setRecords((prev) => [...prev, ...rows]);
      setSummary(data.record_summary);
      setTotal(data.total ?? (offset + rows.length));
      setOffset((data.offset || offset) + rows.length);
    } catch (e) {
      if (reqSeqRef.current !== seq) return;
      setError(errText(e));
    } finally {
      if (reqSeqRef.current === seq) setLoadingMore(false);
    }
  };

  const platformOptions = useMemo(() => [
    { value: '', label: t('feed.allPlatforms') },
    ...PLATFORM_ORDER.map((p) => ({ value: p, label: getPlatformName(p, locale) })),
  ], [t, locale]);

  return (
    <Card>
      <CardHeader>
        <CardTitleGroup
          eyebrow="SUBMISSIONS"
          title={t('dash.allSubmissions')}
          description={t('dash.allSubmissionsDesc')}
        />
        <div className="flex flex-wrap items-center gap-2">
          {summary && (
            <Badge variant="outline" className="font-mono text-[0.6875rem] tabular-nums">
              {t('dash.submissionsSummary', {
                total: formatNumber(summary.total),
                ac: formatNumber(summary.accepted),
                failed: formatNumber(summary.attempts),
              })}
            </Badge>
          )}
          <Button variant="outline" size="xs" loading={loading} onClick={() => setRefreshKey((v) => v + 1)}>
            <RefreshIcon size={13} trigger="parent" />
            <span>{t('common.refresh')}</span>
          </Button>
        </div>
      </CardHeader>

      <div className="flex flex-col gap-3 border-t border-border-soft pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            size="sm"
            ariaLabel={t('dash.allSubmissions')}
            value={acceptedOnly ? 'ac' : 'all'}
            onValueChange={(v) => setAcceptedOnly(v === 'ac')}
            options={[
              { value: 'all', label: t('dash.filterAll') },
              { value: 'ac', label: t('dash.filterAcceptedOnly') },
            ]}
          />
          <Segmented
            size="sm"
            ariaLabel={t('dash.timeRange')}
            value={scope}
            onValueChange={(v) => setScope(v === 'range' ? 'range' : 'all')}
            options={[
              { value: 'all', label: t('dash.scopeAllTime') },
              { value: 'range', label: t('dash.scopeCurrentRange') },
            ]}
          />
          {!lockPlatform && (
            <div className="w-36">
              <Select
                size="sm"
                ariaLabel={t('sub.filterPlatform')}
                value={platformFilter}
                onValueChange={setPlatformFilter}
                options={platformOptions}
              />
            </div>
          )}
          <div className="relative flex min-w-[180px] flex-1 items-center">
            <SearchIcon size={14} className="pointer-events-none absolute left-3 text-subtle" trigger="none" />
            <Input
              placeholder={t('dash.submissionsSearchPlaceholder')}
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              className="h-8 pl-9 text-xs"
            />
          </div>
        </div>

        {error && <InlineNotice tone="error">{error}</InlineNotice>}

        {loading && !records.length ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : !records.length ? (
          <EmptyState icon="inbox" size="sm" title={t('dash.allSubmissionsEmpty')} />
        ) : (
          <div className="flex flex-col">
            {records.map((row) => (
              <SubmissionRecordRow
                key={`${row.platform}-${row.submission_id}-${row.record_kind || ''}`}
                row={row}
                showDate
              />
            ))}
          </div>
        )}

        {offset < total && (
          <div className="flex justify-center pt-1">
            <Button variant="outline" size="sm" loading={loadingMore} onClick={() => void loadMore()}>
              {t('dash.submissionsLoadMore', { shown: formatNumber(records.length), total: formatNumber(total) })}
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

/** Shared Rating Curve panel: combines ratings from all platforms on one chart. */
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
  const [hover, setHover] = useState<{ platform: Platform; idx: number; key: string } | null>(null);
  const [selectedPlatform, setSelectedPlatform] = useState<Platform | null>(lockPlatform || null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    setHover(null);
    setSelectedKey(null);
    setSelectedPlatform(lockPlatform || null);
    if (!userId) return;
    api.ratings(userId)
      .then((d) => { if (alive) setData(d); })
      .catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, [userId, lockPlatform]);

  const allRows = useMemo(
    () => (data ? data.rows.filter((r) => r.new_rating != null && r.new_rating > 0) : []),
    [data],
  );

  const series = useMemo(() => {
    const present = new Set(allRows.map((r) => r.platform));
    const list = lockPlatform
      ? (present.has(lockPlatform) ? [lockPlatform] : [])
      : PLATFORM_ORDER.filter((p) => present.has(p));
    return list
      .map((platform) => ({
        platform,
        rows: allRows
          .filter((r) => r.platform === platform)
          .slice()
          .sort((a, b) => a.epoch_second - b.epoch_second),
      }))
      .filter((s) => s.rows.length > 0);
  }, [allRows, lockPlatform]);

  const W = 760;
  const H = 300;
  const PAD = { l: 56, r: 32, t: 38, b: 36 };

  const chart = useMemo(() => {
    const tsAll = series.flatMap((s) => s.rows.map((r) => r.epoch_second));
    const ratings = series.flatMap((s) => s.rows.map((r) => r.new_rating!));
    if (!tsAll.length) return null;
    const minTs = Math.min(...tsAll);
    const maxTs = Math.max(...tsAll);
    const lo = Math.min(...ratings);
    const hi = Math.max(...ratings);
    const padR = Math.max(40, Math.round(Math.max(1, hi - lo) * 0.12));
    const mn = Math.max(0, lo - padR);
    const mx = Math.max(mn + 1, hi + padR);
    const innerW = W - PAD.l - PAD.r;
    const innerH = H - PAD.t - PAD.b;
    const px = (ts: number) =>
      minTs === maxTs ? PAD.l + innerW / 2 : PAD.l + ((ts - minTs) / (maxTs - minTs)) * innerW;
    const py = (v: number) => PAD.t + (1 - (v - mn) / (mx - mn)) * innerH;
    const xTicks =
      minTs === maxTs
        ? [{ ts: minTs, x: px(minTs), anchor: 'middle' as const }]
        : [0, 1, 2, 3].map((i) => {
            const ts = minTs + ((maxTs - minTs) * i) / 3;
            return {
              ts,
              x: px(ts),
              anchor: (i === 0 ? 'start' : i === 3 ? 'end' : 'middle') as 'start' | 'middle' | 'end',
            };
          });
    return { minTs, maxTs, mn, mx, innerW, innerH, px, py, xTicks };
  }, [series]);

  const changeOf = (row: RatingData['rows'][number]) =>
    row.old_rating != null && row.new_rating != null ? row.new_rating - row.old_rating : null;
  const fmtDate = (ts: number) => new Date(ts * 1000).toLocaleDateString(locale);
  const fmtTick = (ts: number) =>
    new Date(ts * 1000).toLocaleDateString(locale, { year: '2-digit', month: '2-digit', day: '2-digit' });

  const legend = useMemo(
    () =>
      series.map((s) => {
        const last = s.rows[s.rows.length - 1];
        const prev = s.rows[s.rows.length - 2];
        const delta = prev
          ? last.new_rating! - prev.new_rating!
          : (last.old_rating != null ? last.new_rating! - last.old_rating : null);
        return { platform: s.platform, latest: last, delta };
      }),
    [series],
  );

  const selectNode = (platform: Platform, idx: number, key: string) => {
    setHover({ platform, idx, key });
    setSelectedPlatform(platform);
    setSelectedKey(key);
  };

  if (!data || !series.length || !chart) return null;

  const hoverSeries = hover ? series.find((s) => s.platform === hover.platform) : null;
  const hoverRow = hover && hoverSeries ? hoverSeries.rows[hover.idx] || null : null;
  const selectedSeries = selectedPlatform ? series.find((s) => s.platform === selectedPlatform) : null;
  const selectedRowsDesc = selectedSeries ? selectedSeries.rows.slice().reverse() : [];

  return (
    <Card>
      <CardHeader>
        <CardTitleGroup
          eyebrow={lockPlatform ? `RATING · ${getPlatformName(lockPlatform, locale)}` : 'RATING'}
          title={t('dash.rating')}
        />
        <div className="flex flex-wrap items-center gap-2">
          {legend.map((item) => {
            const p = item.platform;
            const meta = PLATFORM_META[p];
            const active = selectedPlatform === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => { setSelectedPlatform(p); setSelectedKey(null); setHover(null); }}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-sm)] border px-2 font-mono text-xs tabular-nums transition-colors cursor-pointer',
                  active
                    ? 'border-border-strong bg-secondary text-foreground'
                    : 'border-border-soft bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                <span className="oj-dot" style={{ background: meta.accent }} />
                <span className="font-sans font-medium">{getPlatformName(p, locale)}</span>
                <strong className="text-foreground">{formatNumber(item.latest.new_rating!)}</strong>
                {item.delta != null && (
                  <span className={item.delta >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}>
                    {item.delta >= 0 ? `+${item.delta}` : item.delta}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </CardHeader>

      <div className="relative select-none" onMouseLeave={() => setHover(null)}>
        {hoverRow && hover && (
          <div
            className="pointer-events-none absolute top-0 z-10 flex w-[min(230px,85%)] -translate-x-1/2 flex-col gap-0.5 rounded-[var(--radius-sm)] border border-border bg-popover p-2 text-xs shadow-[var(--shadow-md)]"
            style={{ left: `${Math.min(82, Math.max(18, (chart.px(hoverRow.epoch_second) / W) * 100))}%` }}
          >
            <div className="flex items-center gap-1.5 font-mono text-[0.6875rem] font-semibold" style={{ color: PLATFORM_META[hover.platform].inkVar }}>
              <span className="oj-dot" style={{ background: PLATFORM_META[hover.platform].accent }} />
              <span className="font-sans">{getPlatformName(hover.platform, locale)}</span>
            </div>
            <strong className="max-w-[220px] truncate text-foreground">{hoverRow.contest_name || '—'}</strong>
            <span className="font-mono tabular-nums text-muted-foreground">
              {hoverRow.old_rating != null ? `${hoverRow.old_rating} → ` : ''}
              <strong className="text-foreground">{hoverRow.new_rating}</strong>
              {changeOf(hoverRow) != null && (
                <span className={cn('ml-1', changeOf(hoverRow)! >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]')}>
                  ({changeOf(hoverRow)! >= 0 ? '+' : ''}{changeOf(hoverRow)})
                </span>
              )}
            </span>
            <span className="font-mono text-[0.6875rem] text-subtle">
              {fmtDate(hoverRow.epoch_second)}
              {hoverRow.rank != null ? ` · ${t('dash.ratingRank', { n: hoverRow.rank })}` : ''}
              {hoverRow.performance != null ? ` · ${t('dash.ratingPerf', { n: hoverRow.performance })}` : ''}
            </span>
          </div>
        )}
        <div className="overflow-x-auto pb-1">
          <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full min-w-[560px]">
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <g key={f}>
                <line x1={PAD.l} x2={W - PAD.r} y1={PAD.t + f * chart.innerH} y2={PAD.t + f * chart.innerH} stroke="var(--line-soft)" strokeWidth="1" />
                <text x={PAD.l - 8} y={PAD.t + f * chart.innerH + 4} textAnchor="end" fill="var(--faint)" fontSize="11" fontFamily="var(--font-mono)">
                  {formatNumber(Math.round(chart.mx - f * (chart.mx - chart.mn)))}
                </text>
              </g>
            ))}
            <line x1={PAD.l} y1={PAD.t + chart.innerH} x2={W - PAD.r} y2={PAD.t + chart.innerH} stroke="var(--line)" strokeWidth="1" />
            <line x1={PAD.l} y1={PAD.t} x2={PAD.l} y2={PAD.t + chart.innerH} stroke="var(--line)" strokeWidth="1" />
            {chart.xTicks.map((tick) => (
              <text
                key={tick.ts}
                x={Math.min(W - 16, Math.max(PAD.l, tick.x))}
                y={H - 10}
                fill="var(--faint)"
                fontSize="10"
                fontFamily="var(--font-mono)"
                textAnchor={tick.anchor}
              >
                {fmtTick(tick.ts)}
              </text>
            ))}

            {series.map((s) => {
              const p = s.platform;
              const meta = PLATFORM_META[p];
              const pts = s.rows.map((r) => `${chart.px(r.epoch_second).toFixed(1)},${chart.py(r.new_rating!).toFixed(1)}`).join(' ');
              return (
                <g key={p}>
                  <polyline points={pts} fill="none" stroke={meta.accent} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                  {s.rows.map((r, i) => {
                    const key = `${p}-${r.epoch_second}-${i}`;
                    const cx = chart.px(r.epoch_second);
                    const cy = chart.py(r.new_rating!);
                    const active = hover?.key === key;
                    const chosen = selectedKey === key;
                    const labelDy = i % 2 === 0 ? -8 : 15;
                    return (
                      <g key={key}>
                        <circle
                          cx={cx}
                          cy={cy}
                          r={chosen ? 5.5 : active ? 5 : 3.2}
                          tabIndex={0}
                          role="button"
                          fill={meta.accent}
                          fillOpacity={chosen || active ? 1 : 0.82}
                          stroke="var(--panel)"
                          strokeWidth={chosen ? 2.4 : 1.4}
                          style={{ cursor: 'pointer', outline: 'none' }}
                          aria-label={`${getPlatformName(p, locale)} · ${r.contest_name}: ${r.new_rating}`}
                          onMouseEnter={() => setHover({ platform: p, idx: i, key })}
                          onFocus={() => setHover({ platform: p, idx: i, key })}
                          onBlur={() => setHover((cur) => (cur?.key === key ? null : cur))}
                          onClick={() => selectNode(p, i, key)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              selectNode(p, i, key);
                            }
                          }}
                        />
                        <text
                          x={cx}
                          y={cy + labelDy}
                          textAnchor="middle"
                          fontSize="9"
                          fontFamily="var(--font-mono)"
                          fill={meta.inkVar}
                          stroke="var(--panel)"
                          strokeWidth="2.5"
                          style={{ paintOrder: 'stroke', pointerEvents: 'none' }}
                        >
                          {r.new_rating}
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      <p className="mt-1 text-[0.6875rem] text-subtle">{t('dash.ratingHint')}</p>

      {selectedPlatform && selectedRowsDesc.length > 0 && (
        <div className="mt-4 flex flex-col gap-2 border-t border-border-soft pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
              <span className="oj-dot" style={{ background: PLATFORM_META[selectedPlatform].accent }} />
              <span>{getPlatformName(selectedPlatform, locale)} · {t('dash.ratingAllContests')}</span>
            </h3>
            <Badge variant="outline" className="font-mono tabular-nums">{selectedRowsDesc.length}</Badge>
          </div>
          <div className="flex max-h-72 flex-col divide-y divide-border-soft overflow-y-auto rounded-[var(--radius-sm)] border border-border-soft bg-surface/50">
            {selectedRowsDesc.map((row) => {
              const change = changeOf(row);
              return (
                <div
                  key={`${row.platform}-${row.epoch_second}-${row.contest_name}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-xs"
                >
                  <span className="min-w-0 flex-1 truncate text-foreground">{row.contest_name || '—'}</span>
                  <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                    {row.old_rating != null ? `${row.old_rating} → ` : ''}
                    <strong className="text-foreground">{row.new_rating}</strong>
                  </span>
                  {change != null && (
                    <span className={cn('shrink-0 font-mono text-[0.6875rem] font-semibold tabular-nums', change >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]')}>
                      {change >= 0 ? `+${change}` : change}
                    </span>
                  )}
                  {row.rank != null && (
                    <span className="shrink-0 font-mono text-[0.6875rem] text-subtle">{t('dash.ratingRank', { n: row.rank })}</span>
                  )}
                  {row.performance != null && (
                    <span className="shrink-0 font-mono text-[0.6875rem] text-subtle">{t('dash.ratingPerf', { n: row.performance })}</span>
                  )}
                  <span className="shrink-0 font-mono text-[0.6875rem] text-subtle">{fmtDate(row.epoch_second)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Team Feed
// ─────────────────────────────────────────────────────────────────────────────

function TeamFeedPage({ groups, users, time }: { groups: GroupInfo[]; users: UserLite[]; time: TimeFilterControls }) {
  const { t, formatDateTime } = useI18n();
  const [items, setItems] = useState<TeamFeedItem[]>([]);
  const [groupId, setGroupId] = useState('');
  const [userId, setUserId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const seqRef = useRef(0);
  const rangeStart = time.filter.start;
  const rangeEnd = time.filter.end;

  const load = useCallback(async (silent = false) => {
    const seq = ++seqRef.current;
    if (!silent) setLoading(true);
    try {
      const list = await api.teamFeed(200, userId || null, groupId || null, rangeStart, rangeEnd);
      if (seq === seqRef.current) { setItems(list); setError(''); }
    } catch (e) {
      if (seq === seqRef.current) setError(errText(e));
    } finally {
      if (seq === seqRef.current && !silent) setLoading(false);
    }
  }, [groupId, userId, rangeStart, rangeEnd]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) void load(true); }, 60000);
    return () => clearInterval(timer);
  }, [load]);

  const filteredUsers = useMemo(
    () => users.filter((u) => !groupId || u.groupId === groupId),
    [users, groupId],
  );

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <PageHeader
        eyebrow={t('feed.eyebrow')}
        title={t('feed.title')}
        description={t('feed.desc')}
        actions={
          <>
            <div className="w-36">
              <Select ariaLabel={t('insights.groupFilter')} size="sm" value={groupId} onValueChange={(v) => { setGroupId(v); setUserId(''); }} options={[{ value: '', label: t('insights.allGroups') }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} />
            </div>
            <div className="w-36">
              <Select ariaLabel={t('feed.filterUser')} size="sm" value={userId} onValueChange={setUserId} options={[{ value: '', label: t('feed.allUsers') }, ...filteredUsers.map((u) => ({ value: u.id, label: u.name }))]} />
            </div>
            <Button variant="outline" size="sm" loading={loading} onClick={() => void load()}>
              <RefreshIcon size={14} trigger="parent" />
              <span>{t('common.refresh')}</span>
            </Button>
          </>
        }
      />

      {error && (
        <InlineNotice tone="error" action={<Button variant="outline" size="xs" onClick={() => void load()}>{t('common.retry')}</Button>}>
          {error}
        </InlineNotice>
      )}

      <Card>
        <ProgressRangeControls {...time} onInvalid={(msg) => showToast(msg, { tone: 'warning' })} />
      </Card>

      <Card>
        {loading && !items.length ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : !items.length ? (
          <EmptyState icon="inbox" size="md" title={t('feed.empty')} />
        ) : (
          <div className="flex flex-col divide-y divide-border-soft">
            {items.map((x) => (
              <RecordListRow
                key={`${x.userId}-${x.platform}-${x.problem_key}`}
                item={x}
                showUser
              />
            ))}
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
      <PageHeader
        eyebrow={t('monitor.eyebrow')}
        title={t('monitor.title')}
        description={t('monitor.desc')}
      />
      <MonitorBoard embedded />
    </div>
  );
}

function ReportPage({ userId, userName, metric, time }: { userId: string; userName: string; metric: Metric; time: TimeFilterControls }) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const rangeStart = time.filter.start;
  const rangeEnd = time.filter.end;

  const load = useCallback(async () => {
    if (!userId) { setSnapshot(null); setLoading(false); return; }
    setLoading(true);
    try {
      setSnapshot(await api.snapshot(userId, null, rangeStart, rangeEnd, metric));
      setError('');
    } catch (e) { setError(errText(e)); }
    finally { setLoading(false); }
  }, [userId, metric, rangeStart, rangeEnd]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <PageHeader
        className="no-print"
        eyebrow={t('report.eyebrow')}
        title={`${t('report.title')} · ${userName}`}
        description={t('report.desc')}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <PrinterIcon size={14} trigger="parent" />
              <span>{t('report.print')}</span>
            </Button>
            <Button variant="outline" size="sm" loading={loading} onClick={() => void load()}>
              <RefreshIcon size={14} trigger="parent" />
              <span>{t('common.refresh')}</span>
            </Button>
          </>
        }
      />
      <Card className="no-print">
        <ProgressRangeControls {...time} onInvalid={(msg) => showToast(msg, { tone: 'warning' })} />
      </Card>
      {error && <InlineNotice tone="error">{error}</InlineNotice>}
      {loading && !snapshot && <Skeleton className="h-64 w-full" />}
      {!loading && !userId && <EmptyState icon="inbox" size="md" title={t('common.noData')} />}
      {snapshot && (
        <div className="flex flex-col gap-4">
          <Card className="print-card">
            <CardHeader><CardTitleGroup eyebrow={`${rangeStart} — ${rangeEnd}`} title={userName} /></CardHeader>
            <div className="flex flex-col gap-2">
              <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">{t('dash.career')}</span>
              <StatCards stats={snapshot.career} />
            </div>
            <div className="flex flex-col gap-2">
              <span className="font-mono text-[0.6875rem] font-medium uppercase tracking-wider text-subtle">{rangeStart} — {rangeEnd}</span>
              <StatCards stats={snapshot.stats} />
            </div>
          </Card>
          <Card className="print-card">
            <CardHeader><CardTitleGroup title={t('dash.heatmapTitle')} /></CardHeader>
            <Heatmap startDay={rangeStart} endDay={rangeEnd} daily={snapshot.daily} />
          </Card>
          <Card className="print-card">
            <CardHeader><CardTitleGroup title={t('dash.platforms')} /></CardHeader>
            <PlatformSummaryList rows={snapshot.platforms} />
          </Card>
          <Card className="print-card">
            <CardHeader><CardTitleGroup title={t('dash.difficulty')} /></CardHeader>
            <DifficultyDistribution data={snapshot.difficulty} showSummary />
          </Card>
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
      <PageHeader
        eyebrow={t('settings.eyebrow')}
        title={t('settings.title')}
        description={t('settings.desc')}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void copyJson()}>
              <ClipboardCopyIcon size={14} trigger="parent" />
              <span>{t('admin.users.jsonCopy')}</span>
            </Button>
            <Button variant="default" size="sm" nativeButton={false} render={<a href="#/admin" />}>
              <ShieldCheckIcon size={14} trigger="parent" />
              <span>{t('settings.editInAdmin')}</span>
            </Button>
          </>
        }
      />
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
  onReload: () => Promise<boolean>;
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
      <PageHeader
        eyebrow={t('data.eyebrow')}
        title={t('data.title')}
        description={t('data.desc')}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={async () => { const ok = await onReload(); if (ok) notify(t('data.reloaded'), 'success'); }}>
              {t('data.reloadLocal')}
            </Button>
            <Button variant="default" size="sm" loading={syncing === 'all'} disabled={!!syncing && syncing !== 'all'} onClick={onSyncAll}>
              <RefreshIcon size={14} trigger="parent" />
              <span>{t('dash.syncAll')}</span>
            </Button>
          </>
        }
      />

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
  time,
}: {
  accountMap: Record<string, string>;
  metric: Metric;
  userId: string;
  userName: string;
  theme: 'light' | 'dark';
  time: TimeFilterControls;
}) {
  const { t, locale } = useI18n();
  const rangeStart = time.filter.start;
  const rangeEnd = time.filter.end;
  const [scope, setScope] = useState<'all' | Platform>('all');
  const [format, setFormat] = useState<'png' | 'svg'>('png');
  const [imgBusy, setImgBusy] = useState(false);
  const [imgMsg, setImgMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);
  const [csvUserScope, setCsvUserScope] = useState<'current' | 'all'>('current');
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvMsg, setCsvMsg] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  const runImg = async () => {
    setImgBusy(true);
    setImgMsg(null);
    try {
      const snap = await api.snapshot(userId, scope === 'all' ? null : scope, rangeStart, rangeEnd, metric);
      const name = await exportHeatmap(
        `OJ Insight · ${scope === 'all' ? t('common.all') : getPlatformName(scope, locale)}${userName ? ` · ${userName}` : ''} · ${rangeStart} — ${rangeEnd}`,
        snap.daily,
        Number(rangeStart.slice(0, 4)),
        Number(rangeEnd.slice(0, 4)),
        format,
        rangeStart,
        rangeEnd,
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
        rangeStart,
        rangeEnd,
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

  const previewCells = useMemo(() => {
    const levels = theme === 'dark'
      ? ['#1e1e24', '#14532d', '#166534', '#22c55e', '#4ade80']
      : ['#f4f4f5', '#bbf7d0', '#4ade80', '#16a34a', '#166534'];
    return Array.from({ length: 140 }, (_, i) => levels[(i * 17 + i * i) % 5]);
  }, [theme]);

  return (
    <div className="flex flex-col gap-4 min-w-0">
      <PageHeader
        eyebrow={t('export.eyebrow')}
        title={t('export.title')}
        description={t('export.desc')}
      />

      <Card>
        <ProgressRangeControls {...time} onInvalid={(msg) => showToast(msg, { tone: 'warning' })} />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitleGroup eyebrow="IMAGE" title={t('export.heatmapCard')} description={t('export.heatmapDesc')} />
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="font-mono tabular-nums">{rangeStart} — {rangeEnd}</Badge>
              <Badge variant="outline">{t('export.themeHint', { theme: t(theme === 'dark' ? 'common.theme.dark' : 'common.theme.light') })}</Badge>
            </div>
          </CardHeader>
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
            <Button variant="default" loading={imgBusy} disabled={!userId || rangeStart > rangeEnd} onClick={() => void runImg()}>
              <DownloadIcon size={15} trigger="parent" />
              <span>{t(format === 'png' ? 'export.downloadPng' : 'export.downloadSvg')}</span>
            </Button>
            {imgMsg && <InlineNotice tone={imgMsg.tone}>{imgMsg.text}</InlineNotice>}
          </div>
        </Card>

        <Card className="items-center justify-center bg-surface">
          <div className="flex w-full max-w-md flex-col gap-3 rounded-[var(--radius-md)] border border-border bg-card p-4 shadow-[var(--shadow-sm)]">
            <div className="flex items-center justify-between gap-2 text-xs">
              <strong className="text-foreground">OJ Insight · {t('export.preview')}</strong>
              <span className="truncate font-mono text-subtle">{rangeStart} — {rangeEnd}</span>
            </div>
            <div className="grid grid-cols-[repeat(20,minmax(0,1fr))] gap-1" aria-hidden="true">
              {previewCells.map((bg, i) => (
                <i
                  key={i}
                  className="aspect-square rounded-[2px]"
                  style={{ backgroundColor: bg }}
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
          <Badge variant="outline" className="font-mono tabular-nums">{rangeStart} — {rangeEnd}</Badge>
        </CardHeader>
        <div className="grid gap-3 sm:grid-cols-2">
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
      <PageHeader
        eyebrow={t('about.eyebrow')}
        title={t('about.title')}
        description={t('about.desc')}
      />

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-bold text-foreground">OJ Insight Manager</h2>
            <p className="font-mono text-xs text-subtle">{t('about.version')} 0.2.0</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {update && (
              <Badge variant={update.updateAvailable ? 'warn' : 'ok'}>
                {update.updateAvailable ? t('about.updateAvailable', { v: update.latestVersion }) : t('about.upToDate')}
              </Badge>
            )}
            <Button variant="outline" size="sm" loading={checking} onClick={() => void check()}>
              <RefreshIcon size={14} trigger="parent" />
              <span>{t('about.checkUpdate')}</span>
            </Button>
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
            <caption className="sr-only">{t('about.metricsTitle')}</caption>
            <thead>
              <tr className="border-b border-border text-[0.6875rem] uppercase tracking-wider text-subtle">
                <th scope="col" className="py-2 pr-4 font-medium">{t('about.col.platform')}</th>
                <th scope="col" className="py-2 pr-4 font-medium">{t('about.col.capability')}</th>
                <th scope="col" className="py-2 font-medium">{t('about.col.notes')}</th>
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
