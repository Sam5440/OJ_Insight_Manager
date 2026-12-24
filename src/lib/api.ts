export interface StorageInfo {
  rootDir: string;
  dataDir: string;
  databasePath: string;
  exportDir: string;
  webviewDir: string;
}

export interface HealthInfo {
  ok: boolean;
  scheduler: { running: boolean; enabled: boolean; sync_all_remaining: number };
}

import { invoke } from '@tauri-apps/api/core';
import type {
  AdminOverview, BackupInfo, CardPeriod, CountMode, DayDetail, GroupInfo, LeaderboardData, Metric, MonitorData, NotifySettings,
  Platform, RatingData, RecordItem, ShareInfo, ShareView, Snapshot, SummaryCards, SummaryItem, SyncResult, SyncStatus, BucketActivity,
  TeamFeedItem, ThemeName, TrendData, UpdateInfo, UserLite, WeeklyReport,
  CustomRange, PlatformCompareData, UserPlatformData, SubmissionCode, ProxySettings,
  PublicSettings, DifficultyScheme, DifficultyTrendData, ClistStatus, HallOfFameData,
} from '../types';
import { groupLocalSubmissions, type SubmissionLike } from './submissions';
import { toDay, today as todayUtc8 } from './date';
import { PLATFORM_ORDER } from './platforms';
import { addDays as addDaysUtil } from './range';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

// 网络层失败时 fetch 只会抛一个干巴巴的「Failed to fetch」，看不出到底是后端没启动、
// 端口写错还是网络断开。这里统一换成能指导用户下一步的提示，其余错误原样上抛。
const OFFLINE_HINT = isTauri
  ? '连不上本地服务，请重启应用后重试'
  : `连不上后端服务（${typeof location !== 'undefined' ? location.origin : ''} 无响应）：请确认服务已启动（npm run server），并检查端口与防火墙`;

async function safeFetch(input: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (error) {
    // 主动中断（AbortError）保留原样，避免把取消误报成掉线
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new Error(OFFLINE_HINT);
  }
}

async function req<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  // 公开接口也附带管理员 token：已登录管理员可以看到 adminOnly 用户的完整数据
  const adminToken = localStorage.getItem('oj_admin_token');
  const res = await safeFetch(path, {
    method,
    cache: 'no-store',
    signal,
    headers: {
      ...(adminToken ? { authorization: `Bearer ${adminToken}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data && typeof data.error === 'string') message = data.error;
    } catch {
      /* keep the status fallback */
    }
    throw new Error(message);
  }
  return res.json();
}

async function adminReq<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = localStorage.getItem('oj_admin_token') || '';
  const res = await safeFetch(path, {
    method,
    cache: 'no-store',
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      authorization: `Bearer ${token}`,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data && typeof data.error === 'string') message = data.error;
    } catch { /* ignore */ }
    if (res.status === 401 && !path.endsWith('/login')) {
      localStorage.removeItem('oj_admin_token');
      throw new Error('未登录或登录已过期');
    }
    throw new Error(message);
  }
  return res.json();
}

const LOCAL_USER: UserLite = { id: 'local', name: '本地账号', groupId: null };

const LOCAL_PLATFORMS: Platform[] = [...PLATFORM_ORDER];
let publicSettingsCache: { value: PublicSettings; at: number } | null = null;
let publicSettingsInFlight: Promise<PublicSettings> | null = null;

/** 桌面本地模式：按区间统计提交条数（无逐题去重表，沿用原桌面口径） */
function localRangeCards(
  rows: SubmissionLike[],
  curRange: [string, string] | null,
  prevRange: [string, string] | null,
  period: SummaryCards['period'],
  label: string,
  curLabel: string,
  prevLabel: string | null,
): SummaryCards {
  const cnt = (r: SubmissionLike[], range: [string, string] | null) => {
    if (!range) return r.length;
    const s = Date.parse(`${range[0]}T00:00:00Z`) / 1000 - 8 * 3600;
    const e = Date.parse(`${range[1]}T00:00:00Z`) / 1000 + 86399 - 8 * 3600;
    return r.filter((x) => x.epoch_second >= s && x.epoch_second <= e).length;
  };
  const cells = Object.fromEntries(
    LOCAL_PLATFORMS.map((p) => {
      const sub = rows.filter((x) => x.platform === p);
      return [p, { cur: cnt(sub, curRange), prev: prevRange ? cnt(sub, prevRange) : 0 }];
    }),
  ) as SummaryCards['cards'][number]['cells'];
  return {
    period, label, curLabel, prevLabel, generatedAt: Math.floor(Date.now() / 1000), anchor: null,
    ranges: { cur: curRange, prev: prevRange },
    cards: [{ userId: 'local', userName: '本地账号', groupName: '', cells, totalCur: cnt(rows, curRange), totalPrev: prevRange ? cnt(rows, prevRange) : 0 }],
  };
}

const localAddDays = addDaysUtil;

export const api = isTauri
  ? {
      verifyAdmin: async () => ({ admin: true as const, username: 'local' }),
      health: async (): Promise<HealthInfo> => ({ ok: true, scheduler: { running: false, enabled: false, sync_all_remaining: 0 } }),
      storageInfo: () => invoke<StorageInfo>('get_storage_info'),
      users: async () => {
        let firstDay: string | null = null;
        try {
          const rows = await invoke<SubmissionLike[]>('get_all_submissions');
          for (const row of rows) {
            const day = toDay(row.epoch_second);
            if (!firstDay || day < firstDay) firstDay = day;
          }
        } catch { /* ignore */ }
        return { groups: [] as GroupInfo[], users: [{ ...LOCAL_USER, first_day: firstDay }] };
      },
      getStatuses: (_userId: string) => invoke<SyncStatus[]>('get_sync_statuses'),
      syncPlatform: (_userId: string, platform: Platform, full = false) =>
        invoke<SyncResult>('sync_platform', { platform, full }),
      snapshot: (_userId: string, platform: Platform | null, startDay: string | null, endDay: string | null, metric: Metric) =>
        invoke<Snapshot>('get_snapshot', { platform, startDay, endDay, metric }),
      dayDetail: (day: string, _userId: string, platform: Platform | null) =>
        invoke<DayDetail>('get_day_detail', { day, platform }),
      bucketActivity: async (userId: string, platform: Platform, order: number | null, label: string,
        startDay?: string | null, endDay?: string | null, span?: number | null): Promise<BucketActivity> => {
        const rows = await invoke<SubmissionLike[]>('get_all_submissions');
        const width = span && span > 0 ? span : 100;
        const items = rows.filter((r) => r.platform === platform &&
          (!startDay || toDay(r.epoch_second) >= startDay) &&
          (!endDay || toDay(r.epoch_second) <= endDay) &&
          (order === null || order === undefined || (r.difficulty != null &&
            Math.floor(Number(r.difficulty) / 100) * 100 >= order &&
            Math.floor(Number(r.difficulty) / 100) * 100 < order + width)));
        return {
          userId, userName: '本地账号', platform,
          start_day: startDay || null, end_day: endDay || null,
          bucket: order === null || order === undefined ? null : { order, label },
          metric_note: '桌面版为单用户本地模式，按本地记录过滤',
          items: items as unknown as BucketActivity['items'],
          total: items.length,
        };
      },
      records: (_userId: string | null, startDay?: string | null, endDay?: string | null, platform?: Platform | null): Promise<(SubmissionLike & { userName: string })[]> =>
        invoke<SubmissionLike[]>('get_all_submissions').then((rows) => rows.filter((r) => (!platform || r.platform === platform) && (!startDay || toDay(r.epoch_second) >= startDay) && (!endDay || toDay(r.epoch_second) <= endDay)).map((r) => ({ ...r, userName: '本地账号' }))),
      summary: (limit: number, startDay?: string | null, endDay?: string | null) =>
        invoke<SubmissionLike[]>('get_all_submissions').then((rows) =>
          rows
            .filter((r) => {
              const day = toDay(r.epoch_second);
              return (!startDay || day >= startDay) && (!endDay || day <= endDay);
            })
            .sort((a, b) => b.epoch_second - a.epoch_second)
            .slice(0, limit)
            .map((r) => ({ ...r, userId: 'local', userName: '本地账号' })),
        ),
      cards: async (period: CardPeriod, anchor?: string): Promise<SummaryCards> => {
        const rows = await invoke<SubmissionLike[]>('get_all_submissions');
        const today = todayUtc8();
        const base = anchor && /^\d{4}-\d{2}-\d{2}$/.test(anchor) ? anchor : today;
        let cur: [string, string] | null = null;
        let prev: [string, string] | null = null;
        let label = '';
        let curLabel = '本期';
        let prevLabel: string | null = '上期';
        if (period === 'week') {
          const dow = new Date(`${base}T00:00:00Z`).getUTCDay();
          const monday = localAddDays(base, -((dow + 6) % 7));
          const sunday = localAddDays(monday, 6);
          cur = [monday, sunday > today ? today : sunday];
          prev = [localAddDays(monday, -7), localAddDays(monday, -1)];
          label = `${cur[0]} ~ ${cur[1]}`; curLabel = '本周'; prevLabel = '上一周';
        } else if (period === 'month') {
          const first = `${base.slice(0, 7)}-01`;
          const last = new Date(Date.UTC(Number(base.slice(0, 4)), Number(base.slice(5, 7)), 0)).toISOString().slice(0, 10);
          const prevLast = localAddDays(first, -1);
          cur = [first, last > today ? today : last];
          prev = [`${prevLast.slice(0, 7)}-01`, prevLast];
          label = `${base.slice(0, 4)} 年 ${Number(base.slice(5, 7))} 月`; curLabel = '本月'; prevLabel = '上月';
        } else if (period === 'year') {
          const y = Number(base.slice(0, 4));
          cur = [`${y}-01-01`, `${y}-12-31` > today ? today : `${y}-12-31`];
          prev = [`${y - 1}-01-01`, `${y - 1}-12-31`];
          label = `${y} 年`; curLabel = '本年'; prevLabel = '去年';
        } else {
          label = '总计'; curLabel = '总计'; prevLabel = null;
        }
        return localRangeCards(rows, cur, prev, period, label, curLabel, prevLabel);
      },
      cardsRange: async (start: string, end: string): Promise<SummaryCards> => {
        const rows = await invoke<SubmissionLike[]>('get_all_submissions');
        const span = Math.max(1, Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1);
        const prevEnd = localAddDays(start, -1);
        const prevStart = localAddDays(prevEnd, -(span - 1));
        return localRangeCards(rows, [start, end], [prevStart, prevEnd], 'custom', `${start} ~ ${end}`, '统计区间', '对照区间');
      },
      userTrend: async (userId: string, days: 30 | 180, startDay?: string | null, endDay?: string | null): Promise<TrendData> => {
        const rows = await invoke<SubmissionLike[]>('get_all_submissions');
        let n: number;
        let start: string;
        let end: string;
        if (startDay && endDay) {
          start = startDay;
          end = endDay;
          n = Math.max(1, Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1);
        } else {
          n = days;
          end = todayUtc8();
          start = localAddDays(end, -(n - 1));
        }
        const map: Record<string, number> = {};
        for (const r of rows) {
          const d = toDay(r.epoch_second);
          if (d < start || d > end) continue;
          map[d] = (map[d] || 0) + 1;
        }
        const points = Array.from({ length: n }, (_, i) => {
          const day = localAddDays(start, i);
          return { day, count: map[day] || 0, by: {} };
        });
        return { userId, userName: '本地账号', days: n, start, end, points };
      },
      difficultyTrend: async (userId: string, options: { platform?: Platform | null; start?: string | null; end?: string | null } = {}): Promise<DifficultyTrendData> => ({
        user_id: userId,
        scheme: 'native',
        start: options.start || null,
        end: options.end || null,
        platforms: [],
      }),
      publicSettings: async (): Promise<PublicSettings> => ({ summaryDefaultPeriod: 'week', difficulty_scheme: 'native', clist_configured: false }),
      monitor: async (): Promise<MonitorData> => ({
        generatedAt: Date.now(),
        schedule: { enabled: false, startHour: 0, intervalHours: 4, userStaggerMinutes: 10 },
        hosts: [],
        platforms: LOCAL_PLATFORMS.map((p) => ({ platform: p, entries: [] })),
        logs: [],
      }),
      checkForUpdates: () => invoke<UpdateInfo>('check_for_updates'),
      // 桌面本地模式没有「全期去重」口径，mode 参数仅为与 Web 分支签名对齐（忽略）
      leaderboard: async (period: CardPeriod, _groupId: string | null = null, _mode: CountMode = 'period', options: { anchor?: string; startDay?: string; endDay?: string } = {}): Promise<LeaderboardData> => {
        const cards = options.startDay && options.endDay
          ? await api.cardsRange(options.startDay, options.endDay)
          : await api.cards(period, options.anchor);
        const rows = cards.cards.slice().sort((a, b) => b.totalCur - a.totalCur).map((c, i) => ({
          userId: c.userId, userName: c.userName, groupName: c.groupName, rank: i + 1, prev_rank: null,
          cur: c.totalCur, prev: c.totalPrev, active_days: 0, cells: c.cells,
        }));
        return { period: period, label: cards.label, curLabel: cards.curLabel, prevLabel: cards.prevLabel, ranges: cards.ranges, generated_at: cards.generatedAt, rows };
      },
      teamFeed: async (limit = 100, _userId: string | null = null, _groupId: string | null = null, startDay: string | null = null, endDay: string | null = null): Promise<TeamFeedItem[]> => (await api.summary(limit, startDay, endDay)) as TeamFeedItem[],
      hallOfFame: async (options: { start?: string | null; end?: string | null; groupId?: string | null; platform?: Platform | null; limit?: number } = {}): Promise<HallOfFameData> => ({
        generated_at: Math.floor(Date.now() / 1000),
        start_day: options.start || null,
        end_day: options.end || null,
        group_id: options.groupId || null,
        platform: options.platform || null,
        limit: options.limit || 10,
        difficulty_scheme: 'native',
        total_awards: 0,
        medal_table: [],
        awards: [],
      }),
      ratings: async (): Promise<RatingData> => ({ userId: 'local', latest: {}, rows: [] }),
      customRanges: async (): Promise<CustomRange[]> => [],
      userPlatforms: async (userId: string, platforms: Platform[], start: string | null, end: string | null, options: { limit?: number; offset?: number; problemKey?: string; q?: string; grouped?: boolean; acceptedOnly?: boolean } = {}): Promise<UserPlatformData> => {
        const selected = platforms.length ? [...new Set(platforms)] : LOCAL_PLATFORMS;
        const allRows = await api.records(userId, start, end);
        const rows = allRows.filter((row) => selected.includes(row.platform));
        const query = (options.q || '').trim().toLocaleLowerCase();
        const filtered = rows.filter((row) => (!options.acceptedOnly || !row.verdict || ['AC', 'OK', 'ACCEPTED', 'ACTIVITY'].includes(String(row.verdict).toUpperCase())) && (!options.problemKey || row.problem_key === options.problemKey) && (!query || [row.problem_id, row.problem_name, row.language, row.verdict].some((value) => String(value || '').toLocaleLowerCase().includes(query))));
        const userRows = (items: SubmissionLike[]) => items.map((row) => ({ ...row, userName: '本地账号', record_kind: 'accepted' as const, verdict: row.verdict || 'AC' }));
        const grouped = options.grouped === true;
        const limit = Math.min(5000, Math.max(1, Number(options.limit) || 500));
        const offset = Math.max(0, Number(options.offset) || 0);
        const groups = groupLocalSubmissions(userRows(filtered), false);
        const platformRows = selected.map((platform) => {
          const submissions = userRows(rows.filter((row) => row.platform === platform));
          const unique = new Set(submissions.map((row) => row.problem_key || row.problem_id)).size;
          return { platform, first_ac: unique, unique_ac: unique, accepted_submissions: submissions.length, activity: submissions.length,
            active_days: new Set(submissions.map((row) => toDay(row.epoch_second))).size,
            rating: null, difficulty: [], submissions, problem_groups: groupLocalSubmissions(submissions, false), daily_points: [], coverage: 'accepted' as const, submission_total: submissions.length };
        });
        return { userId, userName: '本地账号', start_day: start, end_day: end, platforms: platformRows,
          records: grouped ? [] : userRows(filtered.sort((a, b) => b.epoch_second - a.epoch_second).slice(offset, offset + limit)),
          problem_groups: grouped ? groups.slice(offset, offset + limit) : [], total: grouped ? groups.length : filtered.length,
          limit, offset, record_summary: { total: rows.length, accepted: rows.length, attempts: 0, active_days: new Set(rows.map((row) => toDay(row.epoch_second))).size, coverage: 'partial' } };
      },
      platformCompare: async (platforms: Platform[], userIds: string[], start: string | null, end: string | null): Promise<PlatformCompareData> => {
        const list = platforms.length ? platforms : LOCAL_PLATFORMS;
        const one = await api.userPlatforms(userIds[0] || 'local', list, start, end);
        const slices = one.platforms;
        const sum = (pick: (row: (typeof slices)[number]) => number | null) =>
          slices.reduce((total, row) => total + (Number(pick(row)) || 0), 0);
        return {
          platform: list[0], platforms: list, start_day: start, end_day: end, daily_points: [],
          users: slices.length ? [{
            ...slices[0], user_id: 'local', user_name: '本地账号', group_id: null,
            first_ac: sum((row) => row.first_ac), unique_ac: sum((row) => row.unique_ac),
            accepted_submissions: sum((row) => row.accepted_submissions), activity: sum((row) => row.activity),
            active_days: sum((row) => row.active_days), submission_total: sum((row) => row.submission_total ?? 0),
            by_platform: Object.fromEntries(slices.map((row) => [row.platform, {
              ...row, submission_total: row.submission_total ?? 0, avg_difficulty: null, max_difficulty: null,
              daily_points: row.daily_points || [],
            }])),
          }] : [],
        };
      },
      submissionCode: async (): Promise<SubmissionCode> => { throw new Error('桌面版暂不支持按需读取平台提交代码'); },
      share: async (): Promise<ShareView> => { throw new Error('桌面版不支持公开分享'); },
      openExternal: (url: string) => invoke<void>('open_external', { url }),
    }
  : {
      verifyAdmin: async () => {
        const token = localStorage.getItem('oj_admin_token');
        if (!token) return { admin: false as const, username: '' };
        try {
          const res = await fetch('/api/admin/verify', { cache: 'no-store', headers: { authorization: `Bearer ${token}` } });
          if (!res.ok) {
            // 仅在明确未授权时清除本地凭据；网络波动不清理
            if (res.status === 401) localStorage.removeItem('oj_admin_token');
            return { admin: false as const, username: '' };
          }
          const d = await res.json();
          return { admin: true as const, username: d.username || '' };
        } catch {
          return { admin: false as const, username: '' };
        }
      },
      health: () => req<HealthInfo>('GET', '/api/health'),
      storageInfo: () => req<StorageInfo>('GET', '/api/storage_info'),
      users: () => req<{ groups: GroupInfo[]; users: UserLite[] }>('GET', '/api/users'),
      getStatuses: (userId: string) => req<SyncStatus[]>('GET', `/api/statuses?${new URLSearchParams({ userId })}`),
      syncPlatform: (userId: string, platform: Platform, full = false) =>
        req<SyncResult>('POST', '/api/sync', { userId, platform, full }),
      snapshot: (userId: string, platform: Platform | null, startDay: string | null, endDay: string | null, metric: Metric) =>
        req<Snapshot>('POST', '/api/snapshot', { userId, platform, startDay, endDay, metric }),
      dayDetail: (day: string, userId: string, platform: Platform | null) =>
        req<DayDetail>('POST', '/api/day_detail', { day, userId, platform }),
      records: (userId: string | null, startDay?: string | null, endDay?: string | null, platform?: Platform | null) => {
        const params = new URLSearchParams();
        if (userId) params.set('userId', userId);
        if (startDay) params.set('start', startDay);
        if (endDay) params.set('end', endDay);
        if (platform) params.set('platform', platform);
        return req<RecordItem[]>('GET', `/api/records?${params}`);
      },
      bucketActivity: (userId: string, platform: Platform, order: number | null, label: string,
        startDay?: string | null, endDay?: string | null, span?: number | null) => {
        const params = new URLSearchParams({ userId, platform });
        if (order !== null && order !== undefined) params.set('order', String(order));
        if (label) params.set('label', label);
        if (startDay) params.set('start', startDay);
        if (endDay) params.set('end', endDay);
        if (span) params.set('span', String(span));
        return req<BucketActivity>('GET', `/api/bucket_activity?${params}`);
      },
      summary: (limit: number, startDay?: string | null, endDay?: string | null) => {
        const params = new URLSearchParams({ limit: String(limit) });
        if (startDay) params.set('start', startDay);
        if (endDay) params.set('end', endDay);
        return req<SummaryItem[]>('GET', `/api/summary?${params}`);
      },
      cards: (period: CardPeriod, anchor?: string) => {
        const params = new URLSearchParams({ period });
        if (anchor) params.set('anchor', anchor);
        return req<SummaryCards>('GET', `/api/cards?${params}`);
      },
      cardsRange: (start: string, end: string) =>
        req<SummaryCards>('GET', `/api/cards?${new URLSearchParams({ start, end })}`),
      publicSettings: (): Promise<PublicSettings> => {
        const now = Date.now();
        if (publicSettingsCache && now - publicSettingsCache.at < 30_000) {
          return Promise.resolve(publicSettingsCache.value);
        }
        if (publicSettingsInFlight) return publicSettingsInFlight;
        publicSettingsInFlight = req<PublicSettings>('GET', '/api/public_settings')
          .then((data) => {
            publicSettingsCache = { value: data, at: Date.now() };
            return data;
          })
          .catch(() => ({ summaryDefaultPeriod: 'week' as CardPeriod, difficulty_scheme: 'clist' as DifficultyScheme }))
          .finally(() => { publicSettingsInFlight = null; });
        return publicSettingsInFlight;
      },
      userTrend: (userId: string, days: 30 | 180, startDay?: string | null, endDay?: string | null) =>
        req<TrendData>('GET', `/api/user_trend?${new URLSearchParams({ userId, days: String(days), ...(startDay ? { start: startDay } : {}), ...(endDay ? { end: endDay } : {}) })}`),
      difficultyTrend: (userId: string, options: { platform?: Platform | null; start?: string | null; end?: string | null } = {}) =>
        req<DifficultyTrendData>('GET', `/api/difficulty_trend?${new URLSearchParams({ userId, ...(options.platform ? { platform: options.platform } : {}), ...(options.start ? { start: options.start } : {}), ...(options.end ? { end: options.end } : {}) })}`),
      monitor: () => req<MonitorData>('GET', '/api/monitor'),
      checkForUpdates: () => req<UpdateInfo>('GET', '/api/check_updates'),
      customRanges: () => req<CustomRange[]>('GET', '/api/custom_ranges'),
  userPlatforms: (userId: string, platforms: Platform[], start: string | null, end: string | null, options: { limit?: number; offset?: number; problemKey?: string; q?: string; grouped?: boolean; acceptedOnly?: boolean } = {}) => req<UserPlatformData>('GET', '/api/user_platforms?' + new URLSearchParams({ userId, ...(platforms.length ? { platforms: platforms.join(',') } : {}), ...(start ? { start } : {}), ...(end ? { end } : {}), ...(options.limit !== undefined ? { limit: String(options.limit) } : {}), ...(options.offset !== undefined ? { offset: String(options.offset) } : {}), ...(options.problemKey ? { problemKey: options.problemKey } : {}), ...(options.q ? { q: options.q } : {}), ...(options.grouped ? { grouped: 'true' } : {}), ...(options.acceptedOnly ? { acceptedOnly: 'true' } : {}) })),
      platformCompare: (platforms: Platform[], userIds: string[], start: string | null, end: string | null, signal?: AbortSignal) => req<PlatformCompareData>('GET', '/api/platform_compare?' + new URLSearchParams({ platforms: platforms.join(','), userIds: userIds.join(','), ...(start ? { start } : {}), ...(end ? { end } : {}) }), undefined, signal),
      submissionCode: (userId: string, platform: Platform, submissionId: string, signal?: AbortSignal) => req<SubmissionCode>('GET', '/api/submission_code?' + new URLSearchParams({ userId, platform, submissionId }), undefined, signal),
      leaderboard: (period: CardPeriod, groupId: string | null, mode: CountMode = 'period', options: { anchor?: string; startDay?: string; endDay?: string } = {}) =>
        req<LeaderboardData>('GET', `/api/leaderboard?${new URLSearchParams({ period, ...(groupId ? { groupId } : {}), ...(mode !== 'period' ? { mode } : {}), ...(options.anchor ? { anchor: options.anchor } : {}), ...(options.startDay ? { start: options.startDay } : {}), ...(options.endDay ? { end: options.endDay } : {}) })}`),
      teamFeed: (limit = 100, userId: string | null = null, groupId: string | null = null, startDay: string | null = null, endDay: string | null = null) =>
        req<TeamFeedItem[]>('GET', `/api/team_feed?${new URLSearchParams({ limit: String(limit), ...(userId ? { userId } : {}), ...(groupId ? { groupId } : {}), ...(startDay ? { start: startDay } : {}), ...(endDay ? { end: endDay } : {}) })}`),
      hallOfFame: (
        options: { start?: string | null; end?: string | null; groupId?: string | null; platform?: Platform | null; limit?: number } = {},
        signal?: AbortSignal,
      ) => {
        const params = new URLSearchParams();
        if (options.start) params.set('start', options.start);
        if (options.end) params.set('end', options.end);
        if (options.groupId) params.set('groupId', options.groupId);
        if (options.platform) params.set('platform', options.platform);
        if (options.limit != null) params.set('limit', String(options.limit));
        const qs = params.toString();
        return req<HallOfFameData>('GET', `/api/hall_of_fame${qs ? `?${qs}` : ''}`, undefined, signal);
      },
      ratings: (userId: string) => req<RatingData>('GET', `/api/ratings?${new URLSearchParams({ userId })}`),
      share: (token: string) => req<ShareView>('GET', `/api/share/${encodeURIComponent(token)}`),
      openExternal: (url: string) => {
        window.open(url, '_blank', 'noopener,noreferrer');
        return Promise.resolve();
      },
    };

// 管理后台 API（仅 Web 模式可用）
export const adminApi = {
  available: !isTauri,
  login: async (username: string, password: string) => {
    const r = await adminReq<{ token: string }>('POST', '/api/admin/login', { username, password });
    localStorage.setItem('oj_admin_token', r.token);
    return r;
  },
  logout: async () => {
    try { await adminReq('POST', '/api/admin/logout'); } catch { /* ignore */ }
    localStorage.removeItem('oj_admin_token');
  },
  overview: () => adminReq<AdminOverview>('GET', '/api/admin/overview'),
  upsertGroup: (id: string | null, name: string) => adminReq<GroupInfo[]>('PUT', '/api/admin/groups', { id, name }),
  deleteGroup: (id: string) => adminReq<GroupInfo[]>('DELETE', `/api/admin/groups/${id}`),
  upsertUser: (id: string | null, name: string, groupId: string | null, adminOnly?: boolean, pinned?: boolean) =>
    adminReq<AdminOverview['users']>('PUT', '/api/admin/users', { id, name, groupId, ...(adminOnly !== undefined ? { adminOnly } : {}), ...(pinned !== undefined ? { pinned } : {}) }),
  setUserPinned: (id: string, pinned: boolean) =>
    adminReq<AdminOverview['users']>('PUT', `/api/admin/users/${encodeURIComponent(id)}/pin`, { pinned }),
  reorderUsers: (ids: string[]) =>
    adminReq<AdminOverview['users']>('PUT', '/api/admin/users/reorder', { ids }),
  deleteUser: (id: string) => adminReq<AdminOverview['users']>('DELETE', `/api/admin/users/${id}`),
  saveAccount: (userId: string, platform: Platform, account: string, secret: string) =>
    adminReq<unknown>('PUT', `/api/admin/users/${userId}/accounts`, { platform, account, secret }),
  clearData: (userId: string, platform: Platform | null) =>
    adminReq<void>('POST', '/api/admin/clear', { userId, platform }),
  saveSettings: (payload: {
    schedule?: { enabled: boolean; startHour: number; intervalHours: number; userStaggerMinutes: number };
    summary?: { defaultPeriod: CardPeriod };
    notify?: Partial<NotifySettings>;
    theme?: ThemeName;
    proxy?: Partial<ProxySettings>;
    difficulty?: { scheme: DifficultyScheme };
    query?: { maxRangeDays: number };
    clist?: { api_key?: string; clear_api_key?: boolean };
    luogu?: { cookie?: string; clear_cookie?: boolean };
  }) => adminReq<{ schedule?: unknown; summary?: unknown; notify?: unknown; theme?: unknown; proxy?: ProxySettings; difficulty?: { scheme: DifficultyScheme }; query?: { maxRangeDays: number }; clist?: unknown; luogu?: unknown }>('PUT', '/api/admin/settings', payload),
  clistRefresh: (force = true) =>
    adminReq<ClistStatus>('POST', '/api/admin/clist_refresh', { force }),
  testClistKey: () =>
    adminReq<{ ok: boolean; latency_ms: number; sample_count: number }>('POST', '/api/admin/clist_test', {}),
  testLuoguCookie: () =>
    adminReq<{ ok: boolean; latency_ms: number; sample_count: number }>('POST', '/api/admin/luogu_test', {}),
  listCustomRanges: () => adminReq<CustomRange[]>('GET', '/api/admin/custom_ranges'),
  saveCustomRange: (payload: Omit<CustomRange, 'created_at' | 'updated_at' | 'id'> & { id?: string | null }) =>
    adminReq<CustomRange>('POST', '/api/admin/custom_ranges', payload),
  updateCustomRange: (payload: Omit<CustomRange, 'created_at' | 'updated_at'> & { id: string }) =>
    adminReq<CustomRange>('PUT', '/api/admin/custom_ranges', payload),
  deleteCustomRange: (id: string) => adminReq<CustomRange[]>('DELETE', "/api/admin/custom_ranges/" + encodeURIComponent(id)),
  changePassword: (oldPassword: string, newPassword: string) =>
    adminReq<void>('POST', '/api/admin/password', { oldPassword, newPassword }),
  sync: (userId: string, platform: Platform | null, full: boolean) =>
    adminReq<{ user: string; results: SyncResult[] }>('POST', '/api/admin/sync', { userId, platform, full }),
  syncAll: (full: boolean) =>
    adminReq<{ enqueued: number; skipped: number; full: boolean }>('POST', '/api/admin/sync_all', { full }),
  listBackups: () => adminReq<{ backups: BackupInfo[]; max: number }>('GET', '/api/admin/backups'),
  createBackup: () => adminReq<{ name: string; size: number; files: number }>('POST', '/api/admin/backups'),
  restoreBackup: (name: string) => adminReq<{ restored: boolean; backups: number }>('POST', `/api/admin/backups/${encodeURIComponent(name)}/restore`),
  deleteBackup: (name: string) => adminReq<{ deleted: boolean; backups: number }>('DELETE', `/api/admin/backups/${encodeURIComponent(name)}`),
  listReports: (limit = 20) => adminReq<WeeklyReport[]>('GET', `/api/admin/reports?limit=${limit}`),
  generateReport: () => adminReq<WeeklyReport>('POST', '/api/admin/reports/generate'),
  pushReport: (id: string) => adminReq<{ pushed: boolean }>('POST', `/api/admin/reports/${id}/push`),
  testWebhook: () => adminReq<{ pushed: boolean }>('POST', '/api/admin/webhook_test'),
  listShares: () => adminReq<ShareInfo[]>('GET', '/api/admin/shares'),
  createShare: (payload: { scope: 'user' | 'group'; target_id: string; expires_days?: number | null; note?: string }) =>
    adminReq<ShareInfo>('POST', '/api/admin/shares', payload),
  deleteShare: (token: string) => adminReq<ShareInfo[]>('DELETE', `/api/admin/shares/${token}`),
};
