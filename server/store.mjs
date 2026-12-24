import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  PLATFORMS,
  PLATFORM_ORDER_IDX,
  dayUtc8,
  dayStartEpoch,
  dayEndEpoch,
  submissionPageUrl,
  nowEpoch,
  todayUtc8,
  dayDiff,
} from './util.mjs';
import { atcoderRatingColor } from './platforms.mjs';
import { computeHallOfFame } from './hall.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULT_SCHEDULE = { enabled: true, startHour: 0, intervalHours: 4, userStaggerMinutes: 10 };
export const DEFAULT_NOTIFY = { webhook_url: '', webhook_type: 'generic', weekly_report: false, idle_days: 7 };
// 出站代理：默认直连（本机网络），可切到 HTTP / HTTPS / SOCKS5，并支持按平台覆盖。
export const PROXY_MODES = ['direct', 'http', 'https', 'socks5'];
export const DEFAULT_PROXY = { mode: 'direct', host: '', port: 0, username: '', password: '' };
export const DEFAULT_PROXY_SETTINGS = { ...DEFAULT_PROXY, by_platform: {} };
export const THEMES = ['light', 'dark'];
export const DIFFICULTY_SCHEMES = ['native', 'clist'];
export const DEFAULT_DIFFICULTY = { scheme: 'clist' };
export const DEFAULT_QUERY = { maxRangeDays: 0 }; // 0 = 无限制
export const MAX_RANGE_DAYS_LIMIT = 36500;
const TOTAL_RANGE_START_DAY = '2000-01-01'; // 前端「总计」周期用于全量查询的起始日期
const CLIST_PLATFORMS = new Set(['codeforces', 'atcoder', 'nowcoder']);
const CLIST_UNRESOLVED_TTL_SECONDS = 7 * 86400;
export const MAX_BACKUPS = 20;

function maskSecret(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  return s.length <= 4 ? '••••' : `••••${s.slice(-4)}`;
}
/** 支持保留非 AC 尝试记录的平台：可逐条还原每一次提交 */
export const ATTEMPT_PLATFORMS = new Set(['codeforces', 'atcoder', 'nowcoder', 'luogu']);

/**
 * 洛谷官方 8 级难度（API difficulty 0..7）：
 * - 0 暂无评定（灰） → 不参与均分计算
 * - 1 入门（红）     → 600
 * - 2 普及-（橙）    → 900
 * - 3 普及/提高-（黄）→ 1200
 * - 4 普及+/提高（绿）→ 1600
 * - 5 提高+/省选-（蓝）→ 2000
 * - 6 省选/NOI-（紫） → 2400
 * - 7 NOI/NOI+/CTSC（黑）→ 2900
 */
export const LUOGU_DIFFICULTY_LABELS = Object.freeze({
  0: '暂无评定',
  1: '入门',
  2: '普及-',
  3: '普及/提高-',
  4: '普及+/提高',
  5: '提高+/省选-',
  6: '省选/NOI-',
  7: 'NOI/NOI+/CTSC',
});

export const LUOGU_DIFFICULTY_SCORE = Object.freeze({
  1: 600,
  2: 900,
  3: 1200,
  4: 1600,
  5: 2000,
  6: 2400,
  7: 2900,
});

export const LUOGU_LABEL_TO_ORDER = Object.freeze(
  Object.fromEntries(Object.entries(LUOGU_DIFFICULTY_LABELS).map(([k, v]) => [v, Number(k)]))
);

function scoreForBucket(platform, bucket) {
  if (!bucket || bucket.order >= 9999) return null;
  if (platform === 'luogu') {
    const labelOrder = LUOGU_LABEL_TO_ORDER[String(bucket.label || '').trim()];
    const order = labelOrder !== undefined ? labelOrder : Number(bucket.order);
    return LUOGU_DIFFICULTY_SCORE[order] ?? null;
  }
  if (platform === 'codeforces' || platform === 'atcoder' || platform === 'nowcoder') {
    const val = Number(bucket.order);
    return Number.isFinite(val) ? val : null;
  }
  return null;
}

/** 把任意输入收敛为合法代理配置；字段缺失或非法时回落到直连 */
function normalizeProxyEntry(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const mode = PROXY_MODES.includes(String(raw.mode)) ? String(raw.mode) : 'direct';
  if (mode === 'direct') return { ...DEFAULT_PROXY };
  const host = String(raw.host || '').trim();
  const port = Math.trunc(Number(raw.port) || 0);
  if (!host || port <= 0 || port > 65535) return { ...DEFAULT_PROXY };
  return { mode, host, port, username: String(raw.username || ''), password: String(raw.password || '') };
}

function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), String(salt), 32).toString('hex');
}

export class Store {
  constructor({ rootDir } = {}) {
    this.rootDir = rootDir || path.join(__dirname, 'data');
    this.dataDir = path.join(this.rootDir, 'data');
    this.exportDir = path.join(this.rootDir, 'exports');
    this.webviewDir = path.join(this.rootDir, 'webview');
    this.logDir = path.join(this.rootDir, 'logs');
    this.file = path.join(this.dataDir, 'oj-insight.json');
    this.backupDir = path.join(this.rootDir, 'backups');
    this.data = null;
    for (const dir of [this.dataDir, this.exportDir, this.webviewDir, this.logDir, this.backupDir]) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this._load();
  }

  // ---------------------------------------------------------------- storage

  _load() {
    if (fs.existsSync(this.file)) {
      try {
        this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      } catch {
        this.data = null;
      }
    }
    if (!this.data || typeof this.data !== 'object') this.data = {};
    const d = this.data;
    if (!Array.isArray(d.groups)) d.groups = [];
    if (!Array.isArray(d.users)) d.users = [];
    if (!d.accounts) d.accounts = {};
    if (!Array.isArray(d.submissions)) d.submissions = [];
    if (!Array.isArray(d.attempts)) d.attempts = [];
    if (!Array.isArray(d.dailyCounts)) d.dailyCounts = [];
    if (!Array.isArray(d.dailyAggregates)) d.dailyAggregates = [];
    if (!d.platformStats) d.platformStats = {};
    if (!Array.isArray(d.difficultyStats)) d.difficultyStats = [];
    if (!d.syncState) d.syncState = {};
    if (!d.settings) d.settings = {};
    if (!d.settings.schedule) d.settings.schedule = { ...DEFAULT_SCHEDULE };
    const VALID_PERIODS = ['week', 'month', 'year', 'total'];
    if (!VALID_PERIODS.includes(d.settings.summary?.defaultPeriod)) {
      d.settings.summary = { defaultPeriod: 'week' };
    }
    if (!d.settings.notify) d.settings.notify = { ...DEFAULT_NOTIFY };
    else d.settings.notify = { ...DEFAULT_NOTIFY, ...d.settings.notify };
    if (!Array.isArray(d.settings.custom_ranges)) d.settings.custom_ranges = [];
    if (!d.settings.proxy) d.settings.proxy = { ...DEFAULT_PROXY_SETTINGS };
    else d.settings.proxy = { ...DEFAULT_PROXY_SETTINGS, ...d.settings.proxy };
    if (!THEMES.includes(d.settings.theme)) d.settings.theme = 'light';
    if (!d.settings.difficulty || !DIFFICULTY_SCHEMES.includes(d.settings.difficulty.scheme)) {
      d.settings.difficulty = { ...DEFAULT_DIFFICULTY };
    }
    const q = d.settings.query;
    const maxRangeDays = Number(q?.maxRangeDays);
    // 兼容上一版默认值 1800：未显式设置过时迁移为无限制（0）
    const legacyDefault = maxRangeDays === 1800 && q?.explicit !== true;
    d.settings.query = Number.isInteger(maxRangeDays) && maxRangeDays >= 0 && maxRangeDays <= MAX_RANGE_DAYS_LIMIT && !legacyDefault
      ? { maxRangeDays, ...(q?.explicit === true ? { explicit: true } : {}) }
      : { ...DEFAULT_QUERY };
    if (!d.settings.clist || typeof d.settings.clist !== 'object') {
      d.settings.clist = { api_key: '', last_error: null, last_error_at: null, last_success_at: null };
    }
    if (!d.settings.luogu || typeof d.settings.luogu !== 'object') {
      d.settings.luogu = { cookie: '', last_error: null, last_error_at: null, last_success_at: null };
    }
    if (!d.clistRatings || typeof d.clistRatings !== 'object' || Array.isArray(d.clistRatings)) d.clistRatings = {};
    if (!Array.isArray(d.ratings)) d.ratings = [];
    if (!Array.isArray(d.reports)) d.reports = [];
    if (!Array.isArray(d.shares)) d.shares = [];
    if (!d.auth) d.auth = null;

    // v1 → v2 迁移：把全局单账号结构迁移为「默认分组 + 默认用户」。
    if (d.users.length === 0 && d.accounts.platforms !== 'v2') {
      const legacy = d.accounts;
      const hasLegacyAccounts = Object.keys(legacy).some(
        (k) => ['codeforces', 'atcoder', 'luogu', 'nowcoder', 'qoj', 'leetcode'].includes(k)
      );
      const groupId = newId('g');
      const userId = newId('u');
      d.groups.push({ id: groupId, name: '默认分组', createdAt: nowEpoch() });
      d.users.push({ id: userId, name: '默认用户', groupId, createdAt: nowEpoch() });
      const migrated = {};
      for (const p of PLATFORMS) {
        if (legacy[p] && typeof legacy[p] === 'object') {
          migrated[p] = { account: legacy[p].account || '', secret: legacy[p].secret || '' };
        }
      }
      d.accounts = { platforms: 'v2' };
      d.accounts[userId] = migrated;
      for (const s of d.submissions) s.userId = userId;
      for (const c of d.dailyCounts) c.userId = userId;
      for (const a of d.dailyAggregates) a.userId = userId;
      for (const x of d.difficultyStats) x.userId = userId;
      const newState = {};
      for (const [key, value] of Object.entries(d.syncState)) {
        newState[`${userId}:${key}`] = value;
      }
      d.syncState = newState;
      const oldStats = d.platformStats;
      d.platformStats = {};
      for (const [p, value] of Object.entries(oldStats)) {
        d.platformStats[`${userId}:${p}`] = value;
      }
      this.persist();
    }

    for (const p of PLATFORMS) {
      for (const u of d.users) {
        const key = `${u.id}:${p}`;
        if (!d.syncState[key]) {
          d.syncState[key] = { account: '', status: 'idle', message: '', last_attempt: null, last_success: null, cursor_epoch: 0 };
        }
      }
    }
    // 重启恢复：上一进程可能在同步中途退出，残留的 syncing 状态永远不会被标记完成，
    // 这里统一改为可感知的中断态（用户重新同步后自然覆盖）。
    for (const s of Object.values(d.syncState)) {
      if (s && s.status === 'syncing') {
        s.status = 'error';
        s.message = '服务重启，同步中断；请重新同步';
      }
    }
    // 默认管理员 admin / qwe123
    if (!d.auth) {
      const salt = crypto.randomBytes(12).toString('hex');
      d.auth = { username: 'admin', salt, hash: hashPassword('qwe123', salt) };
      this.persist();
    }
  }

  persist() {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }

  storageInfo() {
    return {
      rootDir: this.rootDir,
      dataDir: this.dataDir,
      databasePath: this.file,
      exportDir: this.exportDir,
      webviewDir: this.webviewDir,
      logDir: this.logDir,
    };
  }

  // ------------------------------------------------------------------- auth

  verifyLogin(username, password) {
    const a = this.data.auth;
    if (!a || username !== a.username) return false;
    const candidate = hashPassword(password, a.salt);
    const okLen = candidate.length === a.hash.length;
    return okLen && crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(a.hash));
  }

  changePassword(oldPassword, newPassword) {
    if (!this.verifyLogin(this.data.auth.username, oldPassword)) throw new Error('原密码不正确');
    if (!newPassword || String(newPassword).length < 6) throw new Error('新密码至少 6 位');
    const salt = crypto.randomBytes(12).toString('hex');
    this.data.auth.salt = salt;
    this.data.auth.hash = hashPassword(newPassword, salt);
    this.persist();
  }

  // ------------------------------------------------------------ users/groups

  listGroups() {
    return this.data.groups.slice().sort((a, b) => a.createdAt - b.createdAt);
  }

  listUsers() {
    return this.data.users.slice().sort((a, b) => {
      const pa = a.pinned ? 1 : 0;
      const pb = b.pinned ? 1 : 0;
      if (pa !== pb) return pb - pa;
      const oa = typeof a.sortOrder === 'number' ? a.sortOrder : Number.MAX_SAFE_INTEGER;
      const ob = typeof b.sortOrder === 'number' ? b.sortOrder : Number.MAX_SAFE_INTEGER;
      if (oa !== ob) return oa - ob;
      return a.createdAt - b.createdAt;
    });
  }

  /** adminView=false（访客视角）时隐藏 adminOnly 用户 */
  visibleUsers(adminView = false) {
    return adminView ? this.listUsers() : this.listUsers().filter((u) => !u.adminOnly);
  }

  /** 每位用户最早一条有记录数据的 UTC+8 日期（提交/尝试/活动计数综合） */
  _firstRecordDays(userIds = null) {
    const allow = userIds ? new Set(userIds) : null;
    const out = new Map();
    const bumpEpoch = (userId, epoch) => {
      if (allow && !allow.has(userId)) return;
      const ts = Number(epoch);
      if (!Number.isFinite(ts) || ts <= 0) return;
      const day = dayUtc8(ts);
      const cur = out.get(userId);
      if (cur == null || day < cur) out.set(userId, day);
    };
    const bumpDay = (userId, day) => {
      if (allow && !allow.has(userId)) return;
      const value = String(day || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
      const cur = out.get(userId);
      if (cur == null || value < cur) out.set(userId, value);
    };
    for (const row of this.data.submissions || []) bumpEpoch(row.userId, row.epoch_second);
    for (const row of this.data.attempts || []) bumpEpoch(row.userId, row.epoch_second);
    for (const row of this.data.dailyCounts || []) {
      if (Number(row.count) > 0) bumpDay(row.userId, row.day);
    }
    for (const row of this.data.dailyAggregates || []) {
      if (Number(row.count) > 0) bumpDay(row.userId, row.day);
    }
    return out;
  }

  _firstRecordDay(userId) {
    return this._firstRecordDays([userId]).get(userId) || null;
  }

  publicUsers(adminView = false) {
    const firstDays = this._firstRecordDays(this.visibleUsers(adminView).map((u) => u.id));
    return {
      groups: this.listGroups().map((g) => ({ id: g.id, name: g.name })),
      users: this.visibleUsers(adminView).map((u) => ({
        id: u.id,
        name: u.name,
        groupId: u.groupId,
        adminOnly: !!u.adminOnly,
        pinned: !!u.pinned,
        first_day: firstDays.get(u.id) || null,
      })),
    };
  }

  getUser(userId) {
    const u = this.data.users.find((x) => x.id === userId);
    if (!u) throw new Error('用户不存在');
    return u;
  }

  upsertGroup({ id, name }) {
    const trimmed = String(name || '').trim();
    if (!trimmed) throw new Error('分组名称不能为空');
    if (id) {
      const g = this.data.groups.find((x) => x.id === id);
      if (!g) throw new Error('分组不存在');
      g.name = trimmed;
    } else {
      this.data.groups.push({ id: newId('g'), name: trimmed, createdAt: nowEpoch() });
    }
    this.persist();
  }

  deleteGroup(id) {
    const idx = this.data.groups.findIndex((x) => x.id === id);
    if (idx < 0) throw new Error('分组不存在');
    this.data.groups.splice(idx, 1);
    for (const u of this.data.users) {
      if (u.groupId === id) u.groupId = null;
    }
    this.persist();
  }

  adminUser(u) {
    return {
      id: u.id,
      name: u.name,
      groupId: u.groupId ?? null,
      createdAt: u.createdAt,
      adminOnly: !!u.adminOnly,
      pinned: !!u.pinned,
      sortOrder: typeof u.sortOrder === 'number' ? u.sortOrder : null,
      accounts: this.data.accounts[u.id] || {},
    };
  }

  upsertUser({ id, name, groupId, adminOnly, pinned }) {
    const trimmed = String(name || '').trim();
    if (!trimmed) throw new Error('用户名不能为空');
    if (groupId && !this.data.groups.some((g) => g.id === groupId)) throw new Error('分组不存在');
    if (id) {
      const u = this.getUser(id);
      u.name = trimmed;
      u.groupId = groupId || null;
      if (adminOnly !== undefined) u.adminOnly = !!adminOnly;
      if (pinned !== undefined) u.pinned = !!pinned;
    } else {
      const existing = this.listUsers();
      existing.forEach((x, idx) => {
        if (typeof x.sortOrder !== 'number') x.sortOrder = idx;
      });
      const maxOrder = existing.reduce((m, x) => (x.sortOrder > m ? x.sortOrder : m), -1);
      this.data.users.push({
        id: newId('u'),
        name: trimmed,
        groupId: groupId || null,
        adminOnly: !!adminOnly,
        pinned: !!pinned,
        sortOrder: maxOrder + 1,
        createdAt: nowEpoch(),
      });
    }
    this.persist();
  }

  setUserPinned(id, pinned) {
    const u = this.getUser(id);
    const nextPinned = !!pinned;
    if (!!u.pinned === nextPinned) return;
    const ordered = this.listUsers().filter((x) => x.id !== id);
    u.pinned = nextPinned;
    // Newly pinned user goes to the end of pinned group; unpinned goes to top of normal group
    const firstUnpinned = ordered.findIndex((x) => !x.pinned);
    const insertAt = firstUnpinned < 0 ? ordered.length : firstUnpinned;
    ordered.splice(insertAt, 0, u);
    ordered.forEach((x, idx) => { x.sortOrder = idx; });
    this.data.users = ordered;
    this.persist();
  }

  reorderUsers(orderedIds) {
    if (!Array.isArray(orderedIds)) throw new Error('排序参数必须为数组');
    const byId = new Map(this.data.users.map((u) => [u.id, u]));
    const seen = new Set();
    const next = [];
    for (const rawId of orderedIds) {
      const id = String(rawId || '');
      if (seen.has(id)) continue;
      const u = byId.get(id);
      if (!u) continue;
      seen.add(id);
      next.push(u);
    }
    for (const u of this.listUsers()) {
      if (!seen.has(u.id)) next.push(u);
    }
    // Keep pinned users grouped ahead of unpinned users while honoring relative order inside each group
    const pinnedList = next.filter((u) => u.pinned);
    const normalList = next.filter((u) => !u.pinned);
    const merged = [...pinnedList, ...normalList];
    merged.forEach((u, idx) => { u.sortOrder = idx; });
    this.data.users = merged;
    this.persist();
  }

  deleteUser(id) {
    const idx = this.data.users.findIndex((x) => x.id === id);
    if (idx < 0) throw new Error('用户不存在');
    this.data.users.splice(idx, 1);
    delete this.data.accounts[id];
    this.data.submissions = this.data.submissions.filter((x) => x.userId !== id);
    this.data.attempts = this.data.attempts.filter((x) => x.userId !== id);
    this.data.dailyCounts = this.data.dailyCounts.filter((x) => x.userId !== id);
    this.data.dailyAggregates = this.data.dailyAggregates.filter((x) => x.userId !== id);
    this.data.difficultyStats = this.data.difficultyStats.filter((x) => x.userId !== id);
    this.data.ratings = this.data.ratings.filter((x) => x.userId !== id);
    this.data.shares = this.data.shares.filter((x) => !(x.scope === 'user' && x.target_id === id));
    for (const key of Object.keys(this.data.syncState)) {
      if (key.startsWith(`${id}:`)) delete this.data.syncState[key];
    }
    for (const key of Object.keys(this.data.platformStats)) {
      if (key.startsWith(`${id}:`)) delete this.data.platformStats[key];
    }
    this.persist();
  }

  setUserAccount(userId, platform, account, secret) {
    if (!PLATFORMS.includes(platform)) throw new Error('不支持的平台');
    this.getUser(userId);
    this.data.accounts[userId] = this.data.accounts[userId] || {};
    this.data.accounts[userId][platform] = {
      account: String(account || '').trim(),
      secret: String(secret || '').trim(),
    };
    const key = `${userId}:${platform}`;
    if (this.data.syncState[key]) this.data.syncState[key].account = String(account || '').trim();
    this.persist();
  }

  getAccount(userId, platform) {
    const entry = this.data.accounts[userId]?.[platform];
    if (!entry || !String(entry.account || '').trim()) throw new Error(`${platform} 尚未绑定账号`);
    return { platform, account: entry.account, secret: entry.secret || '' };
  }

  userAccountView(userId) {
    const out = {};
    for (const p of PLATFORMS) {
      const e = this.data.accounts[userId]?.[p];
      if (e && e.account) out[p] = { account: e.account, secret: e.secret || '' };
    }
    return out;
  }

  // -------------------------------------------------------------- sync state

  getCursor(userId, platform) {
    return this.data.syncState[`${userId}:${platform}`]?.cursor_epoch || 0;
  }

  markSyncing(userId, platform, account) {
    const key = `${userId}:${platform}`;
    this.data.syncState[key] = {
      ...(this.data.syncState[key] || {}),
      account,
      status: 'syncing',
      message: '正在同步',
      last_attempt: nowEpoch(),
    };
    this.persist();
  }

  markFailed(userId, platform, account, status, message) {
    const key = `${userId}:${platform}`;
    this.data.syncState[key] = {
      ...(this.data.syncState[key] || {}),
      account,
      status,
      message,
      last_attempt: nowEpoch(),
    };
    this.persist();
  }

  markOk(userId, platform, account, message, cursorEpoch) {
    const now = nowEpoch();
    const key = `${userId}:${platform}`;
    this.data.syncState[key] = {
      account,
      status: 'ok',
      message,
      last_attempt: now,
      last_success: now,
      cursor_epoch: Math.max(this.getCursor(userId, platform), cursorEpoch),
    };
  }

  statuses(userId) {
    const out = [];
    for (const p of PLATFORMS) {
      const key = `${userId}:${p}`;
      const s = this.data.syncState[key];
      const account = s?.account || this.data.accounts[userId]?.[p]?.account || '';
      const cachedRecords =
        this.data.submissions.filter((x) => x.userId === userId && x.platform === p).length +
        this.data.dailyAggregates.filter((x) => x.userId === userId && x.platform === p).length;
      out.push({
        platform: p,
        account,
        status: s?.status || 'idle',
        message: s?.message || '',
        last_attempt: s?.last_attempt ?? null,
        last_success: s?.last_success ?? null,
        cached_records: cachedRecords,
      });
    }
    out.sort((a, b) => PLATFORM_ORDER_IDX[a.platform] - PLATFORM_ORDER_IDX[b.platform]);
    return out;
  }

  clearPlatform(userId, platform) {
    this.getUser(userId);
    const d = this.data;
    d.submissions = d.submissions.filter((x) => !(x.userId === userId && x.platform === platform));
    d.attempts = d.attempts.filter((x) => !(x.userId === userId && x.platform === platform));
    d.dailyCounts = d.dailyCounts.filter((x) => !(x.userId === userId && x.platform === platform));
    d.dailyAggregates = d.dailyAggregates.filter((x) => !(x.userId === userId && x.platform === platform));
    delete d.platformStats[`${userId}:${platform}`];
    d.difficultyStats = d.difficultyStats.filter((x) => !(x.userId === userId && x.platform === platform));
    d.ratings = d.ratings.filter((x) => !(x.userId === userId && x.platform === platform));
    const key = `${userId}:${platform}`;
    if (d.syncState[key]) {
      d.syncState[key] = {
        account: d.syncState[key].account,
        status: 'idle',
        message: '本地记录已清空',
        last_attempt: null,
        last_success: null,
        cursor_epoch: 0,
      };
    }
    this.persist();
  }

  clearAll(userId) {
    for (const p of PLATFORMS) this.clearPlatform(userId, p);
  }

  // ----------------------------------------------------------------- logging

  logEvent(platform, message, secret, tag = '') {
    const safe = this._redact(message, secret);
    const prefix = tag ? `[${tag}] ` : '';
    const line = `${new Date().toISOString()} ${prefix}[${platform}] ${safe}\n`;
    try {
      fs.appendFileSync(path.join(this.logDir, 'oj-insight.log'), line);
    } catch { /* ignore */ }
  }

  _redact(input, secret) {
    let value = String(input);
    if (secret && secret.trim()) value = value.split(secret.trim()).join('[REDACTED]');
    return value
      .replace(/UOJSESSID=[^;\s]+/gi, 'UOJSESSID=[REDACTED]')
      .replace(/__client_id=[^;\s]+/gi, '__client_id=[REDACTED]')
      .replace(/(_uid)=[^;\s]+/gi, '$1=[REDACTED]')
      .replace(/C3VK=[^;\s]+/gi, 'C3VK=[REDACTED]');
  }

  // ------------------------------------------------------------- apply remote

  applyRemote(remote, userId) {
    const d = this.data;
    let inserted = 0;
    let updated = 0;
    if (remote.replaceSubmissions) {
      d.submissions = d.submissions.filter((s) => !(s.userId === userId && s.platform === remote.platform));
      if (Array.isArray(d.attempts)) {
        d.attempts = d.attempts.filter((s) => !(s.userId === userId && s.platform === remote.platform));
      }
    }
    if (remote.replaceAggregates) {
      d.dailyAggregates = d.dailyAggregates.filter((a) => !(a.userId === userId && a.platform === remote.platform));
      d.dailyCounts = d.dailyCounts.filter((c) => !(c.userId === userId && c.platform === remote.platform));
    }
    for (const s of remote.submissions) {
      const stored = {
        userId,
        platform: s.platform,
        submission_id: s.submissionId,
        problem_key: s.problemKey,
        problem_id: s.problemId,
        problem_name: s.problemName,
        problem_url: s.problemUrl,
        epoch_second: s.epochSecond,
        language: s.language,
        difficulty: s.difficulty,
        score: s.score ?? null,
        verdict: s.verdict || (remote.activityOnly ? 'activity' : 'AC'),
      };
      if (Array.isArray(d.attempts)) {
        d.attempts = d.attempts.filter((attempt) => !(attempt.userId === userId && attempt.platform === stored.platform && String(attempt.submission_id) === String(stored.submission_id)));
      }
      const idx = d.submissions.findIndex(
        (x) => x.userId === userId && x.platform === stored.platform && x.submission_id === stored.submission_id
      );
      if (idx >= 0) {
        d.submissions[idx] = stored;
        updated += 1;
      } else {
        d.submissions.push(stored);
        inserted += 1;
      }
    }
    // Non-AC attempts are retained separately for the per-user explorer. They
    // never enter summary counts, first-AC calculations, or leaderboards.
    if (Array.isArray(remote.attempts) && ATTEMPT_PLATFORMS.has(remote.platform)) {
      const attempts = Array.isArray(d.attempts) ? d.attempts : (d.attempts = []);
      for (const s of remote.attempts) {
        const stored = {
          userId,
          platform: s.platform,
          submission_id: s.submissionId,
          problem_key: s.problemKey,
          problem_id: s.problemId,
          problem_name: s.problemName,
          problem_url: s.problemUrl,
          epoch_second: s.epochSecond,
          language: s.language,
          difficulty: s.difficulty,
          score: s.score ?? null,
          verdict: s.verdict || 'UNKNOWN',
        };
        d.submissions = d.submissions.filter((accepted) => !(accepted.userId === userId && accepted.platform === stored.platform && String(accepted.submission_id) === String(stored.submission_id)));
        const idx = attempts.findIndex((x) => x.userId === userId && x.platform === stored.platform && String(x.submission_id) === String(stored.submission_id));
        if (idx >= 0) attempts[idx] = stored;
        else attempts.push(stored);
      }
      const statKey = `${userId}:${remote.platform}`;
      this._setStat(statKey, 'attempts_available', '1');
      this._setStat(statKey, 'attempts_count', String(attempts.filter((x) => x.userId === userId && x.platform === remote.platform).length));
    }
    for (const a of remote.aggregates) {
      const agg = { userId, platform: remote.platform, day: a.day, metric: a.metric, count: a.count, note: a.note };
      const match = (x) => x.userId === userId && x.platform === agg.platform && x.day === agg.day && x.metric === agg.metric;
      let idx = d.dailyAggregates.findIndex(match);
      if (idx >= 0) d.dailyAggregates[idx] = agg;
      else d.dailyAggregates.push(agg);
      idx = d.dailyCounts.findIndex(match);
      const point = { userId, platform: agg.platform, day: agg.day, metric: agg.metric, count: agg.count };
      if (idx >= 0) d.dailyCounts[idx] = point;
      else d.dailyCounts.push(point);
    }
    d.difficultyStats = d.difficultyStats.filter((x) => !(x.userId === userId && x.platform === remote.platform));
    for (const df of remote.difficulty) {
      d.difficultyStats.push({ userId, platform: remote.platform, label: df.label, count: df.count, order: df.order });
    }
    const statKey = `${userId}:${remote.platform}`;
    this._setStat(statKey, 'activity_only', remote.activityOnly ? '1' : '0');
    if (remote.profileUid) this._setStat(statKey, 'profile_uid', String(remote.profileUid));
    this._setStat(statKey, 'notes', JSON.stringify(remote.notes || []));
    if (remote.solvedCount != null) {
      this._setStat(statKey, 'solved_count', String(remote.solvedCount));
    } else if (!remote.activityOnly) {
      this._deleteStat(statKey, 'solved_count');
    }
    if (!remote.activityOnly) this._recomputeRawDaily(userId, remote.platform);

    // 记录每道题「首次发现日期」：首次扫描时全部默认为本次扫描日期；
    // 之后扫描新出现的题目以发现当日为准（可用于增量识别新题）。
    if (Array.isArray(remote.discoveredProblems) && remote.discoveredProblems.length > 0) {
      const key = `${userId}:${remote.platform}:first_seen`;
      let map = {};
      try { map = JSON.parse(this._getStat(key, 'map') || '{}'); } catch { map = {}; }
      const today = dayUtc8(nowEpoch());
      for (const pid of remote.discoveredProblems) {
        if (!(pid in map)) map[pid] = today;
      }
      this._setStat(key, 'map', JSON.stringify(map));
      this._setStat(key, 'count', String(Object.keys(map).length));
    }

    const warning = (remote.notes || []).find((n) => n.startsWith('警告：'));
    const base = `同步成功 · 新增 ${inserted}，更新 ${updated}`;
    this.markOk(userId, remote.platform, remote.account, warning ? `${base} · ${warning}` : base, remote.cursorEpoch);
    this.persist();
    return { inserted, updated };
  }

  _setStat(key, k, value) {
    this.data.platformStats[key] = this.data.platformStats[key] || {};
    this.data.platformStats[key][k] = value;
  }

  _deleteStat(key, k) {
    if (this.data.platformStats[key]) delete this.data.platformStats[key][k];
  }

  _getStat(key, k) {
    return this.data.platformStats[key]?.[k];
  }

  _recomputeRawDaily(userId, platform) {
    const d = this.data;
    d.dailyCounts = d.dailyCounts.filter((c) => !(c.userId === userId && c.platform === platform));
    const subs = d.submissions
      .filter((s) => s.userId === userId && s.platform === platform)
      .slice()
      .sort((a, b) => a.epoch_second - b.epoch_second || (a.submission_id < b.submission_id ? -1 : a.submission_id > b.submission_id ? 1 : 0));
    const firstSeen = new Set();
    const dailySeen = new Set();
    const first = {};
    const unique = {};
    const counts = {};
    for (const s of subs) {
      const day = dayUtc8(s.epoch_second);
      counts[day] = (counts[day] || 0) + 1;
      const uk = `${day}\0${s.problem_key}`;
      if (!dailySeen.has(uk)) {
        dailySeen.add(uk);
        unique[day] = (unique[day] || 0) + 1;
      }
      if (!firstSeen.has(s.problem_key)) {
        firstSeen.add(s.problem_key);
        first[day] = (first[day] || 0) + 1;
      }
    }
    this._insertCounts(userId, platform, 'accepted_submissions', counts);
    this._insertCounts(userId, platform, 'activity', counts);
    this._insertCounts(userId, platform, 'daily_unique', unique);
    this._insertCounts(userId, platform, 'first_ac', first);
  }

  _insertCounts(userId, platform, metric, map) {
    for (const [day, count] of Object.entries(map)) {
      this.data.dailyCounts.push({ userId, platform, day, metric, count });
    }
  }

  // ------------------------------------------------------------------ queries

  getAllSubmissions(userId /* string | null */) {
    return this.data.submissions
      .filter((s) => !userId || s.userId === userId)
      .slice()
      .sort(
        (a, b) =>
          a.epoch_second - b.epoch_second ||
          (a.platform < b.platform ? -1 : a.platform > b.platform ? 1 : 0) ||
          (a.submission_id < b.submission_id ? -1 : a.submission_id > b.submission_id ? 1 : 0)
      )
      .map((row) => this._withDifficulty(row));
  }

  submissionById(userId, platform, submissionId, adminView = false) {
    const user = this.getUser(userId);
    if (user.adminOnly && !adminView) throw new Error('用户不存在');
    if (!PLATFORMS.includes(platform)) throw new Error('不支持的平台');
    const row = this.data.submissions.find((s) =>
      s.userId === userId && s.platform === platform && String(s.submission_id) === String(submissionId)
    ) || this.data.attempts.find((s) =>
      s.userId === userId && s.platform === platform && String(s.submission_id) === String(submissionId)
    );
    if (!row) throw new Error('提交记录不存在');
    return { ...this._withDifficulty(row) };
  }

  recordsWithUser(userId, startDay, endDay, adminView = false, platform = null) {
    if (platform && !PLATFORMS.includes(platform)) throw new Error('不支持的平台');
    const rows = this.getAllSubmissions(userId || null).filter((s) => {
      const day = dayUtc8(s.epoch_second);
      return (!platform || s.platform === platform) && (!startDay || day >= startDay) && (!endDay || day <= endDay);
    });
    const users = new Map(this.listUsers().map((u) => [u.id, u]));
    const names = new Map([...users.values()].map((u) => [u.id, u.name]));
    return rows
      .filter((r) => adminView || users.get(r.userId)?.adminOnly !== true)
      .map((r) => ({ ...r, userName: names.get(r.userId) || r.userId }));
  }

  summary(limit, adminView = false, startDay = null, endDay = null) {
    const users = new Map(this.listUsers().map((u) => [u.id, u]));
    const names = new Map([...users.values()].map((u) => [u.id, u.name]));
    const startTs = startDay ? dayStartEpoch(startDay) : null;
    const endTs = endDay ? dayEndEpoch(endDay) : null;
    return this.data.submissions
      .filter((r) => (adminView || users.get(r.userId)?.adminOnly !== true) &&
        (startTs == null || r.epoch_second >= startTs) && (endTs == null || r.epoch_second <= endTs))
      .slice()
      .sort((a, b) => b.epoch_second - a.epoch_second)
      .slice(0, limit)
      .map((r) => ({ ...this._withDifficulty(r), userName: names.get(r.userId) || r.userId }));
  }

  // ---------------------------------------------------------------- 周期卡片

  /** 周期内「唯一 AC 题数」：同一 problem_key 多次 AC 仅计一次 */
  _countUniqueInRange(userId, platform, startDay, endDay) {
    const seen = new Set();
    let hasRange = !!(startDay && endDay);
    const startTs = hasRange ? dayStartEpoch(startDay) : null;
    const endTs = hasRange ? dayEndEpoch(endDay) : null;
    if (hasRange && (startTs === null || endTs === null)) return 0;
    for (const s of this.data.submissions) {
      if (s.userId !== userId || s.platform !== platform) continue;
      if (hasRange && (s.epoch_second < startTs || s.epoch_second > endTs)) continue;
      seen.add(s.problem_key);
    }
    return seen.size;
  }

  /** 全历史「首次 AC」表：platform -> Map(problem_key -> 最早 epoch_second)，供「全期去重」口径 */
  _firstSolveMap(userId) {
    const byPlatform = new Map();
    for (const s of this.data.submissions) {
      if (s.userId !== userId) continue;
      let m = byPlatform.get(s.platform);
      if (!m) { m = new Map(); byPlatform.set(s.platform, m); }
      const prev = m.get(s.problem_key);
      if (prev === undefined || s.epoch_second < prev) m.set(s.problem_key, s.epoch_second);
    }
    return byPlatform;
  }

  /** 全期去重口径：仅统计「首次 AC 落在区间内」的题目数（旧题重刷不计）；无区间时返回全历史去重总数 */
  _countFirstInRange(userId, platform, startDay, endDay, firstMap) {
    const m = firstMap?.get(platform);
    if (!m) return 0;
    if (!startDay || !endDay) return m.size;
    const startTs = dayStartEpoch(startDay);
    const endTs = dayEndEpoch(endDay);
    if (startTs === null || endTs === null) return 0;
    let n = 0;
    for (const ts of m.values()) {
      if (ts >= startTs && ts <= endTs) n++;
    }
    return n;
  }

  _activitySumInRange(userId, platform, startDay, endDay) {
    if (!startDay || !endDay) {
      // 全期：活动总和
      let total = 0;
      for (const c of this.data.dailyCounts) {
        if (c.userId === userId && c.platform === platform && c.metric === 'activity') total += c.count;
      }
      return total;
    }
    let total = 0;
    for (const c of this.data.dailyCounts) {
      if (c.userId === userId && c.platform === platform && c.metric === 'activity' && c.day >= startDay && c.day <= endDay) {
        total += c.count;
      }
    }
    return total;
  }

  /**
   * 通用卡片构建：给定本期/上期区间与说明文案，输出与 cards() 相同的结构。
   * curRange / prevRange 为 null 时代表「全历史」口径（period=total）。
   */
  _buildCards(period, curRange, prevRange, label, curLabel, prevLabel, adminView, anchor = null) {
    const users = this.visibleUsers(adminView);
    const groups = new Map(this.listGroups().map((g) => [g.id, g.name]));
    const cards = users.map((u) => {
      const cells = {};
      let totalCur = 0;
      let totalPrev = 0;
      let totalCurFirst = 0;
      let totalPrevFirst = 0;
      // 全历史首次 AC 表一次扫描，供各平台的「全期去重」口径复用
      const firstMap = this._firstSolveMap(u.id);
      for (const p of PLATFORMS) {
        let cur = 0;
        let prev = 0;
        let curFirst = 0;
        let prevFirst = 0;
        const hasSubs = this.data.submissions.some((s) => s.userId === u.id && s.platform === p);
        const activityOnly = this._platformActivityOnly(`${u.id}:${p}`);
        const useActivity = activityOnly || (!hasSubs && !!this.data.dailyCounts.some((c) => c.userId === u.id && c.platform === p));
        if (useActivity) {
          cur = curRange ? this._activitySumInRange(u.id, p, curRange[0], curRange[1]) : this._activitySumInRange(u.id, p, null, null);
          prev = prevRange ? this._activitySumInRange(u.id, p, prevRange[0], prevRange[1]) : 0;
          // 活动量平台没有逐题历史，无「全期去重」口径，沿用活动量并标 approx
          curFirst = cur;
          prevFirst = prev;
        } else {
          // 按题目去重：同一题在周期内多次 AC 仅计一次
          cur = this._countUniqueInRange(u.id, p, curRange?.[0] ?? null, curRange?.[1] ?? null);
          prev = prevRange ? this._countUniqueInRange(u.id, p, prevRange[0], prevRange[1]) : 0;
          // 全期去重：仅统计历史上首次 AC 落在区间内的题目（旧题重刷/补题不计）
          curFirst = this._countFirstInRange(u.id, p, curRange?.[0] ?? null, curRange?.[1] ?? null, firstMap);
          prevFirst = prevRange ? this._countFirstInRange(u.id, p, prevRange[0], prevRange[1], firstMap) : 0;
        }
        cells[p] = { cur, prev, cur_first: curFirst, prev_first: prevFirst, approx: useActivity };
        totalCur += cur;
        totalCurFirst += curFirst;
        if (period !== 'total') {
          totalPrev += prev;
          totalPrevFirst += prevFirst;
        }
      }
      return {
        userId: u.id,
        userName: u.name,
        groupName: u.groupId ? groups.get(u.groupId) || '未分组' : '未分组',
        cells,
        totalCur,
        totalPrev,
        totalCurFirst,
        totalPrevFirst,
      };
    });
    cards.sort((a, b) => b.totalCur - a.totalCur);
    return {
      period, label, curLabel, prevLabel, generatedAt: nowEpoch(), anchor,
      ranges: { cur: curRange, prev: prevRange }, cards,
    };
  }

  /**
   * 周期卡片。period=week|month|year 时支持 opts.anchor（YYYY-MM-DD）回溯历史周期：
   * 落在当前周期则区间截止到今天，历史周期取完整周期；opts.anchor 缺省为今天。
   */
  cards(period = 'week', adminView = false, opts = {}) {
    const today = todayUtc8();
    const anchor = /^\d{4}-\d{2}-\d{2}$/.test(String(opts?.anchor || '')) ? String(opts.anchor) : today;
    const dowUtc8 = (dayStr) => new Date(`${dayStr}T00:00:00Z`).getUTCDay(); // 0=周日
    const addDays = (dayStr, n) => {
      const t = Date.parse(`${dayStr}T00:00:00Z`) / 1000 + n * 86400;
      return new Date(t * 1000).toISOString().slice(0, 10);
    };
    const monthLastDay = (dayStr) =>
      new Date(Date.UTC(Number(dayStr.slice(0, 4)), Number(dayStr.slice(5, 7)), 0)).toISOString().slice(0, 10);

    let curRange = null;
    let prevRange = null;
    let label = '';
    let curLabel = '本期';
    let prevLabel = '上期';
    if (period === 'week') {
      const monday = addDays(anchor, -((dowUtc8(anchor) + 6) % 7));
      const sunday = addDays(monday, 6);
      const end = sunday > today ? today : sunday;
      const prevMonday = addDays(monday, -7);
      const prevMondayEnd = addDays(monday, -1);
      const isCurrent = monday === addDays(today, -((dowUtc8(today) + 6) % 7));
      curRange = [monday, end];
      prevRange = [prevMonday, prevMondayEnd];
      label = `${monday} ~ ${end}`;
      curLabel = isCurrent ? '本周' : '本期';
      prevLabel = isCurrent ? '上一周' : '上期';
    } else if (period === 'month') {
      const first = `${anchor.slice(0, 7)}-01`;
      const last = monthLastDay(anchor);
      const end = last > today ? today : last;
      const prevLast = addDays(first, -1);
      const prevFirst = `${prevLast.slice(0, 7)}-01`;
      const isCurrent = anchor.slice(0, 7) === today.slice(0, 7);
      curRange = [first, end];
      prevRange = [prevFirst, prevLast];
      label = `${anchor.slice(0, 4)} 年 ${Number(anchor.slice(5, 7))} 月`;
      curLabel = isCurrent ? '本月' : '本期';
      prevLabel = isCurrent ? '上月' : '上期';
    } else if (period === 'year') {
      const y = Number(anchor.slice(0, 4));
      const yearEnd = `${y}-12-31`;
      const end = yearEnd > today ? today : yearEnd;
      const isCurrent = y === Number(today.slice(0, 4));
      curRange = [`${y}-01-01`, end];
      prevRange = [`${y - 1}-01-01`, `${y - 1}-12-31`];
      label = `${y} 年`;
      curLabel = isCurrent ? '本年' : '本期';
      prevLabel = isCurrent ? '去年' : '上期';
    } else {
      label = '总计';
      curLabel = '总计';
      prevLabel = null;
    }
    return this._buildCards(period, curRange, prevRange, label, curLabel, prevLabel, adminView, period === 'total' ? null : anchor);
  }

  /**
   * 自定义区间卡片：本期 = [startDay, endDay]，上期 = 紧邻其前的等长区间，
   * 以便在同一张卡片里对比任意时间段。
   */
  customCards(startDay, endDay, adminView = false) {
    const start = String(startDay);
    const end = String(endDay);
    const span = Math.max(1, Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1);
    const prevEnd = new Date(Date.parse(`${start}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
    const prevStart = new Date(Date.parse(`${prevEnd}T00:00:00Z`) - (span - 1) * 86400000).toISOString().slice(0, 10);
    return this._buildCards(
      'custom', [start, end], [prevStart, prevEnd],
      `${start} ~ ${end}`, '统计区间', '对照区间', adminView, null,
    );
  }

  /**
   * 个人做题难度变化明细（按当前全局难度方案解析，洛谷按官方难度档折算分值）。
   * 返回去重后的首次 AC 有难度题目列表，供前端零延迟切换按周/月、最高分/均分/去低分均分及趋势线。
   */
  difficultyTrend(userId, { platform = null, start = null, end = null } = {}) {
    this.getUser(userId);
    const selected = platform ? [platform] : PLATFORMS;
    const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
    const s = isDay(start) ? String(start) : null;
    const e = isDay(end) ? String(end) : null;
    if (s && e && s > e) throw new Error('开始日期不能晚于结束日期');
    const lo = s || '0000-00-00';
    const hi = e || '9999-99-99';
    const scheme = this.difficultySettings().scheme;
    const platforms = [];
    for (const p of selected) {
      if (platform && !PLATFORMS.includes(p)) continue;
      const rows = this.data.submissions
        .filter((x) => x.userId === userId && x.platform === p)
        .sort((a, b) => a.epoch_second - b.epoch_second || (a.submission_id < b.submission_id ? -1 : a.submission_id > b.submission_id ? 1 : 0));
      const seen = new Set();
      const items = [];
      let minScore = Infinity;
      let maxScore = -Infinity;
      let sum = 0;
      for (const r of rows) {
        if (seen.has(r.problem_key)) continue;
        seen.add(r.problem_key);
        const day = dayUtc8(r.epoch_second);
        if (day < lo || day > hi) continue;
        const effective = this._effectiveDifficulty(r, scheme);
        if (effective == null || effective === '') continue;
        let score = null;
        let label = String(effective).trim();
        if (p === 'luogu') {
          const order = LUOGU_LABEL_TO_ORDER[label] ?? (label !== '' && Number.isInteger(Number(label)) ? Number(label) : null);
          if (order != null && LUOGU_DIFFICULTY_SCORE[order] != null) {
            score = LUOGU_DIFFICULTY_SCORE[order];
            label = LUOGU_DIFFICULTY_LABELS[order] || label;
          }
        } else {
          const num = Number(label);
          if (label !== '' && Number.isFinite(num)) score = Math.round(num);
        }
        if (score == null || !Number.isFinite(score)) continue;
        if (score < minScore) minScore = score;
        if (score > maxScore) maxScore = score;
        sum += score;
        items.push({
          day,
          score,
          label,
          problem_id: r.problem_id || r.problem_key,
          problem_name: r.problem_name || '',
        });
      }
      if (!items.length) continue;
      platforms.push({
        platform: p,
        total_problems: items.length,
        min_score: minScore,
        max_score: maxScore,
        avg_score: Math.round(sum / items.length),
        is_estimated: p === 'luogu',
        items,
      });
    }
    return {
      user_id: userId,
      scheme,
      start: s,
      end: e,
      platforms,
    };
  }

  /** 用户最近 N 天的每日做题曲线：总数 + 分平台唯一 AC 题数（洛谷等活动量平台标记 approx） */
  userTrend(userId, days = 30, startDay = null, endDay = null) {
    const user = this.getUser(userId);
    let n, start, end, startTs, endTs;
    if (startDay || endDay) {
      const s = String(startDay || '');
      const e = String(endDay || '');
      const valid = (v) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
        const [y, m, d] = v.split('-').map(Number);
        const probe = new Date(Date.UTC(y, m - 1, d));
        return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
      };
      if (!valid(s) || !valid(e) || s > e) throw new Error('日期格式错误');
      start = s;
      end = e;
      startTs = dayStartEpoch(start);
      endTs = dayEndEpoch(end);
      n = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
    } else {
      n = Number(days) === 180 ? 180 : 30;
      end = todayUtc8();
      start = dayUtc8(nowEpoch() - (n - 1) * 86400);
      startTs = dayStartEpoch(start);
      endTs = dayEndEpoch(end);
    }

    // 各平台是否为「仅活动量」口径
    const approxPlatform = {};
    for (const p of PLATFORMS) {
      approxPlatform[p] =
        this._platformActivityOnly(`${userId}:${p}`) ||
        (!this.data.submissions.some((s) => s.userId === userId && s.platform === p) &&
          !!this.data.dailyCounts.some((c) => c.userId === userId && c.platform === p));
    }

    // 提交类平台：按天按平台唯一题目数
    const seen = new Map(); // `${day}\0${platform}` -> Set(problem_key)
    for (const s of this.data.submissions) {
      if (s.userId !== userId || s.epoch_second < startTs || s.epoch_second > endTs) continue;
      if (approxPlatform[s.platform]) continue;
      const day = dayUtc8(s.epoch_second);
      const key = `${day}\0${s.platform}`;
      let set = seen.get(key);
      if (!set) { set = new Set(); seen.set(key, set); }
      set.add(s.problem_key);
    }

    // 活动量平台：dailyCounts(activity) 按天求和
    const act = {};
    for (const c of this.data.dailyCounts) {
      if (c.userId !== userId || c.metric !== 'activity' || c.day < start || c.day > end) continue;
      if (!approxPlatform[c.platform]) continue;
      act[`${c.day}\0${c.platform}`] = (act[`${c.day}\0${c.platform}`] || 0) + c.count;
    }

    // 全期去重口径：每日「首次 AC」题数（该题历史上第一次 AC 落在当天才计入）
    const firstByDay = new Map(); // `${day}\0${platform}` -> count
    for (const [p, m] of this._firstSolveMap(userId)) {
      if (approxPlatform[p]) continue;
      for (const ts of m.values()) {
        if (ts < startTs || ts > endTs) continue;
        const key = `${dayUtc8(ts)}\0${p}`;
        firstByDay.set(key, (firstByDay.get(key) || 0) + 1);
      }
    }

    const points = [];
    for (let i = 0; i < n; i++) {
      const day = new Date(Date.parse(`${start}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10);
      const by = {};
      let total = 0;
      let totalFirst = 0;
      for (const p of PLATFORMS) {
        let v = 0;
        let vFirst = 0;
        if (approxPlatform[p]) {
          v = act[`${day}\0${p}`] || 0;
          vFirst = v;
        } else {
          const set = seen.get(`${day}\0${p}`);
          v = set ? set.size : 0;
          vFirst = firstByDay.get(`${day}\0${p}`) || 0;
        }
        by[p] = { n: v, n_first: vFirst, approx: !!approxPlatform[p] && v > 0 };
        total += v;
        totalFirst += vFirst;
      }
      points.push({ day, count: total, count_first: totalFirst, by });
    }
    return { userId, userName: user.name, days: n, start, end, points };
  }

  _platformActivityOnly(key) {
    return this._getStat(key, 'activity_only') === '1';
  }

  /** 该用户在该平台的「原始提交记录页」链接（无法抓取逐条提交时回退给用户点击） */
  _submissionListUrl(userId, platform) {
    const key = `${userId}:${platform}`;
    const account = String(this.data.accounts[userId]?.[platform]?.account || this.data.syncState[key]?.account || '').trim();
    if (!account) return '';
    if (platform === 'codeforces') return `https://codeforces.com/submissions/${encodeURIComponent(account)}`;
    if (platform === 'atcoder') return `https://atcoder.jp/users/${encodeURIComponent(account)}/history`;
    if (platform === 'nowcoder') return `https://ac.nowcoder.com/acm/contest/profile/${encodeURIComponent(account)}/practice-coding`;
    if (platform === 'qoj') return `https://qoj.ac/user/profile/${encodeURIComponent(account)}`;
    if (platform === 'leetcode') return `https://leetcode.cn/u/${encodeURIComponent(account)}/`;
    if (platform === 'luogu') {
      let uid = this._getStat(key, 'profile_uid');
      if (!uid) {
        try {
          const notes = JSON.parse(this._getStat(key, 'notes') || '[]').map(String).join(' ');
          const m = notes.match(/UID\s+(\d+)/);
          if (m) uid = m[1];
        } catch { /* ignore */ }
      }
      return `https://www.luogu.com.cn/record/list?user=${encodeURIComponent(uid || account)}`;
    }
    return '';
  }

  /** 单条提交对应的平台详情页；不能精确定位时回退到该用户在该平台的提交记录页 */
  _recordSubmissionUrl(row) {
    if (!row || !row.platform) return '';
    const userId = String(row.userId || '');
    const account = String(
      this.data.accounts[userId]?.[row.platform]?.account ||
      this.data.syncState[`${userId}:${row.platform}`]?.account || ''
    ).trim();
    return submissionPageUrl(row.platform, row, account) || this._submissionListUrl(userId, row.platform);
  }

  _platformSolvedLifetime(userId, platform) {
    const v = this._getStat(`${userId}:${platform}`, 'solved_count');
    if (v != null && !Number.isNaN(Number(v))) return Number(v);
    const seen = new Set();
    let n = 0;
    for (const s of this.data.submissions) {
      if (s.userId === userId && s.platform === platform && !seen.has(s.problem_key)) {
        seen.add(s.problem_key);
        n += 1;
      }
    }
    return n;
  }

  _loadDaily(userId, platform, metric, start, end) {
    const s = start || '0000-00-00';
    const e = end || '9999-99-99';
    return this.data.dailyCounts
      .filter((c) => c.userId === userId && c.platform === platform && c.metric === metric && c.day >= s && c.day <= e)
      .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
      .map((c) => [c.day, c.count]);
  }

  _loadRecent(userId, platform, start, end, limitN) {
    const startTs = dayStartEpoch(start || '1970-01-01') ?? 0;
    const endTs = dayEndEpoch(end || '2999-12-31') ?? Math.floor(Number.MAX_SAFE_INTEGER / 2);
    return this.data.submissions
      .filter((s) => s.userId === userId && s.platform === platform && s.epoch_second >= startTs && s.epoch_second <= endTs)
      .sort((a, b) => b.epoch_second - a.epoch_second)
      .slice(0, limitN)
      .map((row) => this._withDifficulty(row));
  }

  _clistEntry(platform, problemKey) {
    if (!CLIST_PLATFORMS.has(platform)) return null;
    const entry = this.data.clistRatings?.[`${platform}:${problemKey}`];
    const rating = Number(entry?.rating);
    return Number.isFinite(rating) && rating > 0 ? rating : null;
  }

  /** AtCoder Problems 网页端非负换算（Clist Rating 未命中时的回退显示，不改变原生存储） */
  _clipAtCoderDifficulty(raw) {
    const x = Number(raw);
    if (!Number.isFinite(x)) return null;
    const value = x >= 400 ? x : 400 / Math.exp((400 - x) / 400);
    return String(Math.round(value));
  }

  /**
   * 按当前全局难度方案解析一条记录的 difficulty 显示值：
   * - native（方案 A）：平台原生存储值（AtCoder 可能为负数）
   * - clist（方案 B，默认）：clist.by 题目 Rating；未收录时回落平台可用值
   *   （AtCoder 做非负换算，CF 保留官方 rating，其余为 null）。
   */
  _effectiveDifficulty(row, scheme = this.difficultySettings().scheme) {
    const native = row?.difficulty ?? null;
    if (scheme !== 'clist') return native;
    if (!row?.platform || !CLIST_PLATFORMS.has(row.platform)) return native;
    const clist = this._clistEntry(row.platform, row.problem_key);
    if (clist != null) return String(clist);
    if (row.platform === 'atcoder' && native != null) return this._clipAtCoderDifficulty(native) ?? native;
    return native;
  }

  _withDifficulty(row) {
    return { ...row, difficulty: this._effectiveDifficulty(row), submission_url: this._recordSubmissionUrl(row) };
  }

  _difficultyForPlatform(userId, platform, start, end, step = 400) {
    const explicit = this.data.difficultyStats.filter((x) => x.userId === userId && x.platform === platform);
    if (explicit.length > 0) {
      return explicit
        .slice()
        .sort((a, b) => a.order - b.order || (a.label < b.label ? -1 : 1))
        .map((x) => ({ platform: x.platform, label: x.label, count: x.count, order: x.order }));
    }
    const s = start || '0000-00-00';
    const e = end || '9999-99-99';
    const seen = new Set();
    const bucket = new Map();
    const rows = this.data.submissions
      .filter((x) => x.userId === userId && x.platform === platform)
      .sort((a, b) => a.epoch_second - b.epoch_second || (a.submission_id < b.submission_id ? -1 : a.submission_id > b.submission_id ? 1 : 0));
    for (const r of rows) {
      if (seen.has(r.problem_key)) continue;
      seen.add(r.problem_key);
      const day = dayUtc8(r.epoch_second);
      if (day < s || day > e) continue;
      const effective = this._effectiveDifficulty(r);
      if (effective == null) continue;
      const [order, label] = this._bucketLabel(platform, effective, step);
      const key = `${order}\0${label}`;
      bucket.set(key, (bucket.get(key) || 0) + 1);
    }
    return [...bucket.entries()]
      .map(([k, count]) => {
        const [order, label] = k.split('\0');
        return { platform, label, count, order: Number(order) };
      })
      .sort((a, b) => a.order - b.order);
  }

  /**
   * 数值难度 → 档位。step 决定分档粒度：默认 400（官方档），
   * 跨用户比较用 100 以便前端再聚合成 400 / 200 / 100 三套方案。
   */
  _bucketLabel(platform, diff, step = 400) {
    const text = String(diff ?? '').trim();
    if (platform === 'luogu') {
      if (text in LUOGU_LABEL_TO_ORDER) {
        const order = LUOGU_LABEL_TO_ORDER[text];
        return [order, text];
      }
      const x = Number(text);
      if (text !== '' && Number.isInteger(x) && x >= 0 && x <= 7) {
        return [x, LUOGU_DIFFICULTY_LABELS[x]];
      }
      if (text === '未知/特殊') return [0, '暂无评定'];
      return [9999, text];
    }
    const x = Number(text);
    if (text !== '' && Number.isFinite(x)) {
      const size = Number(step) > 0 ? Number(step) : 400;
      // 方案 A 下 AtCoder 原值可能为负；分档与前端 bucketOf 一致，从 0 档起算。
      const lo = Math.floor(Math.max(0, x) / size) * size;
      return [lo, `${lo}–${lo + size - 1}`];
    }
    return [9999, String(diff)];
  }

  _streaks(map, end) {
    const days = Object.keys(map)
      .filter((dd) => map[dd] > 0 && !Number.isNaN(Date.parse(`${dd}T00:00:00Z`)))
      .sort();
    if (days.length === 0) return [0, 0];
    let best = 1;
    let cur = 1;
    for (let i = 1; i < days.length; i++) {
      if (dayDiff(days[i], days[i - 1]) === 1) {
        cur += 1;
        best = Math.max(best, cur);
      } else {
        cur = 1;
      }
    }
    const today = todayUtc8();
    let target = today;
    if (end) {
      const parsed = Date.parse(`${end}T00:00:00Z`);
      if (!Number.isNaN(parsed)) target = end < today ? end : today;
    }
    let current = 0;
    const d = new Date(`${target}T00:00:00Z`);
    for (;;) {
      const key = d.toISOString().slice(0, 10);
      if ((map[key] || 0) > 0) {
        current += 1;
        d.setUTCDate(d.getUTCDate() - 1);
      } else {
        break;
      }
    }
    return [best, current];
  }

  _statsForMap(map, solved, acceptedSubmissions, end) {
    let activeDays = 0;
    let peakDay = null;
    let peakCount = 0;
    for (const [dd, c] of Object.entries(map)) {
      if (c > 0) activeDays += 1;
      if (c > peakCount) {
        peakCount = c;
        peakDay = dd;
      }
    }
    const [longest, current] = this._streaks(map, end);
    return {
      solved,
      accepted_submissions: acceptedSubmissions,
      active_days: activeDays,
      longest_streak: longest,
      current_streak: current,
      peak_day: peakDay,
      peak_count: peakCount,
    };
  }

  snapshot(userId, platform, startDay, endDay, metric) {
    this.getUser(userId);
    const selected = platform ? [platform] : PLATFORMS;
    const combined = {};
    const warnings = [];
    let metricAvailable = false;
    const platforms = [];
    let recent = [];
    let difficulty = [];
    let solvedRange = 0;
    let acSubRange = 0;
    let careerSolved = 0;
    let careerAcSub = 0;
    const careerDaily = {};
    const statusesMap = new Map(this.statuses(userId).map((s) => [s.platform, s]));
    const name = (p) => ({ codeforces: 'Codeforces', atcoder: 'AtCoder', luogu: '洛谷', nowcoder: '牛客', qoj: 'QOJ', leetcode: 'LeetCode' }[p] || 'OJ');
    const label = (m) => ({ first_ac: '首次 AC', daily_unique: '当日去重 AC', accepted_submissions: 'AC 提交', activity: '平台活动' }[m] || m);

    for (const p of selected) {
      const activityOnly = this._platformActivityOnly(`${userId}:${p}`);
      const account = this.data.accounts[userId]?.[p]?.account || '';
      const status = statusesMap.get(p) || { platform: p, account, status: 'idle', message: '', last_attempt: null, last_success: null, cached_records: 0 };
      const daily = this._loadDaily(userId, p, metric, startDay, endDay);
      if (daily.length > 0) metricAvailable = true;
      for (const [day, count] of daily) combined[day] = (combined[day] || 0) + count;
      const first = this._loadDaily(userId, p, 'first_ac', startDay, endDay);
      solvedRange += first.reduce((acc, x) => acc + x[1], 0);
      const acs = this._loadDaily(userId, p, 'accepted_submissions', startDay, endDay);
      acSubRange += acs.reduce((acc, x) => acc + x[1], 0);
      const activeDays = daily.filter((x) => x[1] > 0).length;
      const solvedLifetime = this._platformSolvedLifetime(userId, p);
      const acLifetime = this.data.submissions.filter((s) => s.userId === userId && s.platform === p).length;
      careerSolved += solvedLifetime;
      careerAcSub += acLifetime;
      for (const [day, count] of this._loadDaily(userId, p, 'activity', null, null)) {
        careerDaily[day] = (careerDaily[day] || 0) + count;
      }
      platforms.push({
        platform: p,
        account,
        solved: solvedLifetime,
        accepted_submissions: acLifetime,
        active_days: activeDays,
        last_success: status.last_success ?? null,
        status: status.status,
        message: status.message,
        activity_only: activityOnly,
        cached_records: status.cached_records,
        last_attempt: status.last_attempt ?? null,
      });
      if (activityOnly && metric !== 'activity') {
        warnings.push(`${name(p)} 只有平台公开的日期活动计数，无法还原"${label(metric)}"逐日口径。`);
      }
      recent = recent.concat(this._loadRecent(userId, p, startDay, endDay, 20));
      difficulty = difficulty.concat(this._difficultyForPlatform(userId, p, startDay, endDay));
    }
    recent.sort((a, b) => b.epoch_second - a.epoch_second);
    recent = recent.slice(0, 20);
    const dailyVec = Object.entries(combined)
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([day, count]) => ({ day, count }));
    return {
      stats: this._statsForMap(combined, solvedRange, acSubRange, endDay),
      career: this._statsForMap(careerDaily, careerSolved, careerAcSub, null),
      daily: dailyVec,
      platforms,
      difficulty,
      recent,
      metric_available: metricAvailable,
      warnings,
    };
  }

  dayDetail(day, userId, platform) {
    const start = dayStartEpoch(day);
    const end = dayEndEpoch(day);
    if (start === null || end === null) throw new Error('日期格式错误');
    const ps = platform ? [platform] : PLATFORMS;
    const items = [];
    const aggregates = [];
    for (const p of ps) {
      items.push(
        ...this.data.submissions
          .filter((s) => s.userId === userId && s.platform === p && s.epoch_second >= start && s.epoch_second <= end)
          .sort((a, b) => b.epoch_second - a.epoch_second)
          .map((row) => this._withDifficulty(row))
      );
      aggregates.push(
        ...this.data.dailyAggregates
          .filter((a) => a.userId === userId && a.platform === p && a.day === day)
          .sort((a, b) => (a.metric < b.metric ? -1 : 1))
          .map((a) => ({ platform: a.platform, metric: a.metric, count: a.count, note: a.note }))
      );
    }
    items.sort((a, b) => b.epoch_second - a.epoch_second);
    return { day, items, aggregates };
  }

  // ---------------------------------------------------------------- settings

  scheduleSettings() {
    return { ...DEFAULT_SCHEDULE, ...(this.data.settings.schedule || {}) };
  }

  summarySettings() {
    const p = this.data.settings.summary?.defaultPeriod;
    return { defaultPeriod: ['week', 'month', 'year', 'total'].includes(p) ? p : 'week' };
  }

  setSummarySettings(summary) {
    const p = String(summary?.defaultPeriod || '');
    this.data.settings.summary = {
      defaultPeriod: ['week', 'month', 'year', 'total'].includes(p) ? p : 'week',
    };
    this.persist();
    return this.summarySettings();
  }

  // 难度分数方案与 Clist Rating（Codeforces Better! / AtCoder Better! 同源）

  querySettings() {
    const days = Number(this.data.settings.query?.maxRangeDays);
    return {
      maxRangeDays: Number.isInteger(days) && days >= 0 && days <= MAX_RANGE_DAYS_LIMIT
        ? days
        : DEFAULT_QUERY.maxRangeDays,
    };
  }

  setQuerySettings(input) {
    const days = Number(input?.maxRangeDays);
    if (!Number.isInteger(days) || days < 0 || days > MAX_RANGE_DAYS_LIMIT) {
      throw new Error('查询范围上限必须是 0–' + MAX_RANGE_DAYS_LIMIT + ' 之间的整数（0 表示无限制）');
    }
    this.data.settings.query = { maxRangeDays: days, explicit: true };
    this.persist();
    return this.querySettings();
  }

  difficultySettings() {
    const scheme = this.data.settings.difficulty?.scheme;
    return { scheme: DIFFICULTY_SCHEMES.includes(scheme) ? scheme : DEFAULT_DIFFICULTY.scheme };
  }

  setDifficultySettings(input) {
    const scheme = String(input?.scheme || '');
    if (!DIFFICULTY_SCHEMES.includes(scheme)) throw new Error('难度方案只能是 native（方案 A）或 clist（方案 B）');
    this.data.settings.difficulty = { scheme };
    this.persist();
    return this.difficultySettings();
  }

  clistKey() {
    const stored = String(this.data.settings.clist?.api_key || '').trim();
    if (stored) return stored;
    return String(process.env.CLIST_API_KEY || '').trim();
  }

  luoguCookie() {
    const stored = String(this.data.settings.luogu?.cookie || '').trim();
    if (stored) return stored;
    return String(process.env.LUOGU_COOKIE || '').trim();
  }

  luoguRuntime() {
    const c = this.data.settings.luogu || {};
    return {
      last_error: c.last_error || null,
      last_error_at: c.last_error_at ?? null,
      last_success_at: c.last_success_at ?? null,
    };
  }

  luoguConfig() {
    const stored = String(this.data.settings.luogu?.cookie || '').trim();
    const env = String(process.env.LUOGU_COOKIE || '').trim();
    const raw = stored || env;
    const hasAuth = /__client_id\s*=/.test(raw) && /_uid\s*=/.test(raw);
    return {
      cookie_set: !!raw,
      cookie_hint: maskSecret(raw),
      has_auth_pair: hasAuth,
      source: stored ? 'settings' : (env ? 'env' : 'none'),
      ...this.luoguRuntime(),
    };
  }

  setLuoguSettings(input) {
    const cur = this.data.settings.luogu || (this.data.settings.luogu = { cookie: '', last_error: null, last_error_at: null, last_success_at: null });
    const before = String(cur.cookie || '');
    if (input?.clear_cookie) cur.cookie = '';
    else if (typeof input?.cookie === 'string' && input.cookie.trim()) {
      cur.cookie = input.cookie.trim().replace(/^cookie\s*:\s*/i, '');
    }
    if (String(cur.cookie || '') !== before) {
      cur.last_error = null;
      cur.last_error_at = null;
      cur.last_success_at = null;
    }
    this.persist();
    return this.luoguConfig();
  }

  setLuoguRuntime(patch, persistNow = true) {
    const cur = this.data.settings.luogu || (this.data.settings.luogu = { cookie: '', last_error: null, last_error_at: null, last_success_at: null });
    for (const key of ['last_error', 'last_error_at', 'last_success_at']) {
      if (patch && key in patch) cur[key] = patch[key];
    }
    if (persistNow) this.persist();
  }

  clistRuntime() {
    const c = this.data.settings.clist || {};
    return {
      last_error: c.last_error || null,
      last_error_at: c.last_error_at ?? null,
      last_success_at: c.last_success_at ?? null,
    };
  }

  clistConfig() {
    const stored = String(this.data.settings.clist?.api_key || '').trim();
    const env = String(process.env.CLIST_API_KEY || '').trim();
    const runtime = this.clistRuntime();
    return {
      api_key_set: !!(stored || env),
      api_key_hint: maskSecret(stored || env),
      source: stored ? 'settings' : (env ? 'env' : 'none'),
      ...runtime,
    };
  }

  setClistSettings(input) {
    const cur = this.data.settings.clist || (this.data.settings.clist = { api_key: '', last_error: null, last_error_at: null, last_success_at: null });
    const before = String(cur.api_key || '');
    if (input?.clear_api_key) cur.api_key = '';
    else if (typeof input?.api_key === 'string' && input.api_key.trim()) cur.api_key = input.api_key.trim();
    if (String(cur.api_key || '') !== before) {
      cur.last_error = null;
      cur.last_error_at = null;
      cur.last_success_at = null;
    }
    this.persist();
    return this.clistConfig();
  }

  setClistRuntime(patch, persistNow = true) {
    const cur = this.data.settings.clist || (this.data.settings.clist = { api_key: '', last_error: null, last_error_at: null, last_success_at: null });
    for (const key of ['last_error', 'last_error_at', 'last_success_at']) {
      if (patch && key in patch) cur[key] = patch[key];
    }
    if (persistNow) this.persist();
  }

  setClistRating(platform, problemKey, entry, persistNow = true) {
    if (!this.data.clistRatings) this.data.clistRatings = {};
    this.data.clistRatings[`${platform}:${problemKey}`] = entry;
    if (persistNow) this.persist();
  }

  /** 待向 clist.by 查询的题目（按最近提交优先）；已评分的永久跳过，未命中的默认 7 天后再试 */
  clistPendingProblems({ force = false } = {}) {
    const ratings = this.data.clistRatings || {};
    const now = nowEpoch();
    const seen = new Map();
    const rows = [...this.data.submissions, ...(this.data.attempts || [])];
    for (const row of rows) {
      if (!CLIST_PLATFORMS.has(row.platform)) continue;
      const key = `${row.platform}:${row.problem_key}`;
      if (seen.has(key)) continue;
      const cached = ratings[key];
      if (cached) {
        const rated = Number(cached.rating);
        if (Number.isFinite(rated) && rated > 0) { seen.set(key, null); continue; }
        const age = now - Number(cached.checked_at || 0);
        if (!force && age < CLIST_UNRESOLVED_TTL_SECONDS) { seen.set(key, null); continue; }
      }
      seen.set(key, {
        platform: row.platform,
        problemKey: row.problem_key,
        problemId: row.problem_id || row.problem_key,
        problemName: row.problem_name || row.problem_id || row.problem_key,
        problemUrl: row.problem_url || '',
        _epoch: row.epoch_second || 0,
      });
    }
    return [...seen.values()]
      .filter(Boolean)
      .sort((a, b) => b._epoch - a._epoch)
      .map(({ _epoch, ...job }) => job);
  }

  clistStatus() {
    const ratings = this.data.clistRatings || {};
    const entries = Object.values(ratings);
    const rated = entries.filter((e) => Number.isFinite(Number(e.rating)) && Number(e.rating) > 0).length;
    const seen = new Set();
    let total = 0;
    let covered = 0;
    for (const row of [...this.data.submissions, ...(this.data.attempts || [])]) {
      if (!CLIST_PLATFORMS.has(row.platform)) continue;
      const key = `${row.platform}:${row.problem_key}`;
      if (seen.has(key)) continue;
      seen.add(key);
      total += 1;
      const entry = ratings[key];
      const value = Number(entry?.rating);
      if (Number.isFinite(value) && value > 0) covered += 1;
    }
    const runtime = this.clistRuntime();
    return {
      supported_platforms: [...CLIST_PLATFORMS],
      scheme: this.difficultySettings().scheme,
      api_key_set: !!this.clistKey(),
      cached: entries.length,
      rated,
      unresolved: entries.length - rated,
      total_problems: total,
      covered_problems: covered,
      pending_problems: Math.max(0, total - covered),
      ...runtime,
    };
  }

  setScheduleSettings(schedule) {
    const s = this.data.settings.schedule;
    const num = (v, min, max, fb) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < min || n > max) return fb;
      return Math.trunc(n);
    };
    s.enabled = !!schedule.enabled;
    s.startHour = num(schedule.startHour, 0, 23, DEFAULT_SCHEDULE.startHour);
    s.intervalHours = num(schedule.intervalHours, 1, 24, DEFAULT_SCHEDULE.intervalHours);
    s.userStaggerMinutes = num(schedule.userStaggerMinutes, 0, 720, DEFAULT_SCHEDULE.userStaggerMinutes);
    this.persist();
    return this.scheduleSettings();
  }

  notifySettings() {
    const n = this.data.settings.notify || {};
    return {
      webhook_url: String(n.webhook_url || ''),
      webhook_type: ['generic', 'wecom', 'dingtalk', 'feishu'].includes(n.webhook_type) ? n.webhook_type : 'generic',
      weekly_report: !!n.weekly_report,
      idle_days: Number.isFinite(Number(n.idle_days)) && Number(n.idle_days) >= 1 ? Math.trunc(Number(n.idle_days)) : DEFAULT_NOTIFY.idle_days,
    };
  }

  setNotifySettings(notify) {
    const cur = this.notifySettings();
    const num = (v, min, max, fb) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < min || n > max) return fb;
      return Math.trunc(n);
    };
    const next = {
      webhook_url: notify?.webhook_url != null ? String(notify.webhook_url).trim() : cur.webhook_url,
      webhook_type: notify?.webhook_type != null && ['generic', 'wecom', 'dingtalk', 'feishu'].includes(notify.webhook_type)
        ? notify.webhook_type : cur.webhook_type,
      weekly_report: notify?.weekly_report != null ? !!notify.weekly_report : cur.weekly_report,
      idle_days: notify?.idle_days != null ? num(notify.idle_days, 1, 365, cur.idle_days) : cur.idle_days,
    };
    this.data.settings.notify = next;
    this.persist();
    return next;
  }

  themeSettings() {
    return THEMES.includes(this.data.settings.theme) ? this.data.settings.theme : 'light';
  }

  setThemeSettings(theme) {
    this.data.settings.theme = THEMES.includes(theme) ? theme : 'light';
    this.persist();
    return this.themeSettings();
  }

  // 抓取网络（代理）

  proxySettings() {
    const raw = this.data.settings.proxy || {};
    const base = normalizeProxyEntry(raw);
    const byPlatform = {};
    const input = raw.by_platform && typeof raw.by_platform === 'object' ? raw.by_platform : {};
    for (const p of PLATFORMS) {
      if (!input[p]) continue;
      const entry = normalizeProxyEntry(input[p]);
      if (entry.mode !== 'direct') byPlatform[p] = entry;
    }
    return { ...base, by_platform: byPlatform };
  }

  /** 某平台实际使用的代理：平台覆盖优先，否则回落全局配置（默认直连） */
  proxyForPlatform(platform) {
    const settings = this.proxySettings();
    return settings.by_platform[platform] || {
      mode: settings.mode, host: settings.host, port: settings.port, username: settings.username, password: settings.password,
    };
  }

  setProxySettings(proxy) {
    const raw = proxy && typeof proxy === 'object' ? proxy : {};
    const base = normalizeProxyEntry(raw);
    const byPlatform = {};
    const input = raw.by_platform && typeof raw.by_platform === 'object' ? raw.by_platform : {};
    for (const p of PLATFORMS) {
      if (!input[p]) continue;
      const entry = normalizeProxyEntry(input[p]);
      if (entry.mode !== 'direct') byPlatform[p] = entry;
    }
    this.data.settings.proxy = { ...base, by_platform: byPlatform };
    this.persist();
    return this.proxySettings();
  }

  // 自定义统计区间

  customRanges() {
    return (this.data.settings.custom_ranges || [])
      .map((r) => ({
        id: String(r.id),
        name: String(r.name || ''),
        start_day: r.start_day,
        end_day: r.end_day,
        is_default: !!r.is_default,
        created_at: r.created_at || null,
        updated_at: r.updated_at || null,
      }))
      .sort((a, b) => Number(b.is_default) - Number(a.is_default) || String(a.name).localeCompare(String(b.name), 'zh-CN'));
  }

  publicCustomRanges() {
    return this.customRanges().map(({ id, name, start_day, end_day, is_default }) => ({ id, name, start_day, end_day, is_default }));
  }

  saveCustomRange({ id = null, name, start_day, end_day, is_default = false } = {}) {
    const title = String(name || '').trim();
    const start = String(start_day || '');
    const end = String(end_day || '');
    const validDay = (value) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const [y, m, d] = value.split('-').map(Number);
      const probe = new Date(Date.UTC(y, m - 1, d));
      return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
    };
    if (!title || title.length > 80) throw new Error('区间名称不能为空且不能超过 80 个字符');
    if (!validDay(start) || !validDay(end)) throw new Error('区间日期格式错误');
    if (start > end) throw new Error('开始日期不能晚于结束日期');
    const now = nowEpoch();
    const rows = this.data.settings.custom_ranges || (this.data.settings.custom_ranges = []);
    let row = id ? rows.find((x) => String(x.id) === String(id)) : null;
    if (id && !row) throw new Error('自定义区间不存在');
    if (!row) {
      row = { id: newId('range'), created_at: now };
      rows.push(row);
    }
    row.name = title;
    row.start_day = start;
    row.end_day = end;
    row.is_default = !!is_default;
    row.updated_at = now;
    this.persist();
    return this.customRanges().find((x) => x.id === row.id);
  }

  deleteCustomRange(id) {
    const rows = this.data.settings.custom_ranges || [];
    const index = rows.findIndex((x) => String(x.id) === String(id));
    if (index < 0) throw new Error('自定义区间不存在');
    rows.splice(index, 1);
    this.persist();
    return this.customRanges();
  }

  _rangeRows(userId, platform, startDay, endDay) {
    const start = startDay ? dayStartEpoch(startDay) : null;
    const end = endDay ? dayEndEpoch(endDay) : null;
    const out = [];
    for (const row of this.data.submissions) {
      if (row.userId !== userId || (platform && row.platform !== platform)) continue;
      if (start != null && row.epoch_second < start) continue;
      if (end != null && row.epoch_second > end) continue;
      out.push(row);
    }
    return out.map((row) => this._withDifficulty(row));
  }

  _recordMatchesQuery(row, query) {
    if (query.problemKey && String(row.problem_key || '') !== query.problemKey) return false;
    if (!query.q) return true;
    const needle = query.q.toLocaleLowerCase();
    return [row.problem_id, row.problem_name, row.language, row.verdict]
      .some((value) => String(value || '').toLocaleLowerCase().includes(needle));
  }

  _recordGroups(rows) {
    const groups = new Map();
    for (const row of rows) {
      const problemKey = String(row.problem_key || row.problem_id || row.submission_id);
      const key = row.platform + '\0' + problemKey;
      let group = groups.get(key);
      if (!group) {
        group = {
          platform: row.platform,
          problem_key: problemKey,
          problem_id: row.problem_id || '',
          problem_name: row.problem_name || row.problem_id || problemKey,
          problem_url: row.problem_url || '',
          difficulty: row.difficulty ?? null,
          submission_count: 0,
          accepted_count: 0,
          latest_epoch_second: row.epoch_second,
          // 题目维度明细：默认展示「首次 AC 时间 + AC 前总提交次数」，
          // 展开后按时间顺序列出每一次提交（含判定结果与提交号）。
          first_ac_at: null,
          first_ac_submission_id: null,
          attempts_before_first_ac: 0,
          attempts_total: 0,
          attempts_known: ATTEMPT_PLATFORMS.has(row.platform) && this._getStat(row.userId + ':' + row.platform, 'attempts_available') === '1',
          submissions: [],
        };
        groups.set(key, group);
      }
      const verdict = String(row.verdict || 'AC');
      // 各平台「通过」的写法不同：CF 用 OK，AtCoder/洛谷用 AC，聚合型平台记 activity
      const isAccepted = ['AC', 'OK', 'ACCEPTED', 'ACTIVITY'].includes(verdict.toUpperCase());
      group.submission_count += 1;
      group.latest_epoch_second = Math.max(group.latest_epoch_second, row.epoch_second);
      if (isAccepted) group.accepted_count += 1;
      else group.attempts_total += 1;
      if (isAccepted && (group.first_ac_at === null || row.epoch_second < group.first_ac_at)) {
        group.first_ac_at = row.epoch_second;
        group.first_ac_submission_id = String(row.submission_id ?? '');
      }
      group.submissions.push({
        submission_id: String(row.submission_id ?? ''),
        epoch_second: row.epoch_second,
        verdict,
        record_kind: row.record_kind || (isAccepted ? 'accepted' : 'attempt'),
        language: row.language || '',
        score: row.score ?? null,
        problem_url: row.problem_url || '',
        submission_url: row.submission_url || this._recordSubmissionUrl(row) || '',
      });
    }
    for (const group of groups.values()) {
      // 按时间升序：第一条 AC 之前的所有提交就是「AC 前提交次数」
      group.submissions.sort((a, b) => a.epoch_second - b.epoch_second);
      if (group.first_ac_at !== null) {
        group.attempts_before_first_ac = group.submissions.filter((s) => s.epoch_second < group.first_ac_at).length;
      } else {
        group.attempts_before_first_ac = group.attempts_total;
      }
    }
    return [...groups.values()].sort((a, b) => b.latest_epoch_second - a.latest_epoch_second);
  }

  _latestRating(userId, platform) {
    let row = null;
    for (const rating of this.data.ratings) {
      if (rating.userId === userId && rating.platform === platform && (!row || rating.epoch_second > row.epoch_second)) row = rating;
    }
    if (!row) return null;
    const value = row.new_rating ?? row.old_rating ?? null;
    // AtCoder 分数只是数字时看不出水平，带上官方等级色标（CF/LC 保持原样）。
    const tone = platform === 'atcoder' ? atcoderRatingColor(value) : null;
    return { rating: value, contest_name: row.contest_name || '', epoch_second: row.epoch_second || null, tone };
  }

  /** 日序列跨度：0 = 无限制；「总计」全量区间不受上限截断 */
  _rangeSpanDays(startDay, endDay) {
    const span = Math.max(0, Math.floor((dayStartEpoch(endDay) - dayStartEpoch(startDay)) / 86400) + 1);
    const limit = this.querySettings().maxRangeDays;
    if (limit <= 0 || String(startDay) === TOTAL_RANGE_START_DAY) return span;
    return Math.min(limit, span);
  }

  _dailySubmissionPoints(rows, startDay, endDay, userId) {
    const map = new Map();
    for (const row of rows) {
      const day = dayUtc8(row.epoch_second);
      map.set(day, (map.get(day) || 0) + 1);
    }
    if (startDay && endDay) {
      const start = dayStartEpoch(startDay);
      const end = dayStartEpoch(endDay);
      const span = this._rangeSpanDays(startDay, endDay);
      const points = [];
      for (let i = 0; i < span; i++) {
        const day = dayUtc8(start + i * 86400);
        points.push({ day, count: map.get(day) || 0 });
      }
      return points;
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, count]) => ({ day, count }));
  }

  _dailyActivityPoints(userId, platform, startDay, endDay) {
    const map = new Map();
    for (const row of this.data.dailyCounts) {
      if (row.userId !== userId || row.platform !== platform || row.metric !== 'activity') continue;
      if (startDay && row.day < startDay) continue;
      if (endDay && row.day > endDay) continue;
      map.set(row.day, (map.get(row.day) || 0) + Number(row.count || 0));
    }
    if (startDay && endDay) {
      const start = dayStartEpoch(startDay);
      const end = dayStartEpoch(endDay);
      const span = this._rangeSpanDays(startDay, endDay);
      const points = [];
      for (let i = 0; i < span; i++) {
        const day = dayUtc8(start + i * 86400);
        points.push({ day, count: map.get(day) || 0 });
      }
      return points;
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, count]) => ({ day, count }));
  }

  _activeDaysForPlatform(userId, platform, startDay, endDay) {
    const days = new Set();
    const inRange = (day) => (!startDay || day >= startDay) && (!endDay || day <= endDay);
    for (const row of this.data.dailyCounts) {
      if (row.userId === userId && row.platform === platform && row.metric === 'activity' && Number(row.count || 0) > 0 && inRange(row.day)) days.add(row.day);
    }
    for (const row of this.data.submissions) {
      if (row.userId === userId && row.platform === platform) {
        const day = dayUtc8(row.epoch_second);
        if (inRange(day)) days.add(day);
      }
    }
    return days.size;
  }

  _validateQueryRange(startDay, endDay, limitDays = this.querySettings().maxRangeDays) {
    const valid = (value) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const [year, month, day] = value.split('-').map(Number);
      const date = new Date(Date.UTC(year, month - 1, day));
      return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
    };
    if (startDay != null && !valid(String(startDay))) throw new Error('开始日期格式错误');
    if (endDay != null && !valid(String(endDay))) throw new Error('结束日期格式错误');
    if (startDay != null && endDay != null) {
      if (startDay > endDay) throw new Error('开始日期不能晚于结束日期');
      // 「总计」区间直接拉取全部数据，不受自定义上限约束
      if (String(startDay) === TOTAL_RANGE_START_DAY) return;
      if (limitDays > 0) {
        const span = Math.floor((Date.parse(String(endDay) + 'T00:00:00Z') - Date.parse(String(startDay) + 'T00:00:00Z')) / 86400000) + 1;
        if (span > limitDays) throw new Error('查询范围不能超过 ' + limitDays + ' 天');
      }
    }
  }

  /** 总计区间（从最早记录日到今日）直接全量读取，不受后台查询范围上限约束 */
  _isFullHistoryRange(startDay, endDay, userIds = null) {
    if (!startDay || !endDay) return true;
    if (String(startDay) === TOTAL_RANGE_START_DAY) return true;
    if (String(endDay) < todayUtc8()) return false;
    const firstDays = this._firstRecordDays(userIds);
    if (!firstDays.size) return true;
    const earliest = [...firstDays.values()].sort()[0];
    return String(startDay) <= earliest;
  }

  _validateScopedQueryRange(startDay, endDay, userIds = null) {
    if (!startDay && !endDay) return;
    const limit = this._isFullHistoryRange(startDay, endDay, userIds)
      ? 0
      : this.querySettings().maxRangeDays;
    this._validateQueryRange(startDay, endDay, limit);
  }

  _dailyComparisonPoints(platform, users, startDay, endDay) {
    const days = [];
    if (startDay && endDay) {
      const start = dayStartEpoch(startDay);
      const span = Math.floor((dayStartEpoch(endDay) - start) / 86400) + 1;
      for (let i = 0; i < span; i++) days.push(dayUtc8(start + i * 86400));
    } else {
      const found = new Set();
      const ids = new Set(users.map((u) => u.id));
      for (const row of this.data.submissions) if (ids.has(row.userId) && row.platform === platform) found.add(dayUtc8(row.epoch_second));
      for (const row of this.data.dailyAggregates) if (ids.has(row.userId) && row.platform === platform && row.metric === 'activity') found.add(row.day);
      days.push(...found);
      days.sort();
    }
    const byDay = new Map(days.map((day) => [day, new Map(users.map((u) => [u.id, { first_ac: 0, unique_ac: 0, accepted_submissions: 0, activity: 0, active_days: 0 }]))]));
    const dailyProblems = new Map();
    const activityOnlyUsers = new Set(users.filter((user) => this._platformActivityOnly(user.id + ':' + platform)).map((user) => user.id));
    for (const row of this.data.submissions) {
      if (row.platform !== platform || !byDay.has(dayUtc8(row.epoch_second))) continue;
      const point = byDay.get(dayUtc8(row.epoch_second)).get(row.userId);
      if (!point || activityOnlyUsers.has(row.userId)) continue;
      point.accepted_submissions += 1;
      point.active_days = 1;
      const key = dayUtc8(row.epoch_second) + '\0' + row.userId;
      let seen = dailyProblems.get(key);
      if (!seen) { seen = new Set(); dailyProblems.set(key, seen); }
      seen.add(row.problem_key);
    }
    for (const user of users) {
      if (activityOnlyUsers.has(user.id)) {
        for (const point of byDay.values()) { const item = point.get(user.id); item.first_ac = null; item.unique_ac = null; }
        continue;
      }
      const firsts = this._firstSolveMap(user.id).get(platform) || new Map();
      for (const epoch of firsts.values()) {
        const day = dayUtc8(epoch);
        if (byDay.has(day)) byDay.get(day).get(user.id).first_ac += 1;
      }
    }
    for (const [key, seen] of dailyProblems) {
      const split = key.indexOf('\0');
      const day = key.slice(0, split);
      const userId = key.slice(split + 1);
      byDay.get(day).get(userId).unique_ac = seen.size;
    }
    for (const aggregate of this.data.dailyAggregates) {
      if (aggregate.platform !== platform || aggregate.metric !== 'activity' || !byDay.has(aggregate.day)) continue;
      const point = byDay.get(aggregate.day).get(aggregate.userId);
      if (point) point.activity += Number(aggregate.count || 0);
      if (point && Number(aggregate.count || 0) > 0) point.active_days = 1;
    }
    return days.map((day) => ({ day, users: Object.fromEntries(byDay.get(day)) }));
  }

  userPlatforms(userId, platforms = null, startDay = null, endDay = null, adminView = false, options = {}) {
    const user = this.getUser(userId);
    if (user.adminOnly && !adminView) throw new Error('用户不存在');
    const selected = platforms && platforms.length ? [...new Set(platforms)] : PLATFORMS;
    if (selected.some((p) => !PLATFORMS.includes(p))) throw new Error('包含不支持的平台');
    this._validateScopedQueryRange(startDay, endDay, [userId]);
    const limit = Math.min(5000, Math.max(1, Number(options.limit) || 500));
    const offset = Math.max(0, Number(options.offset) || 0);
    const query = { problemKey: String(options.problemKey || ''), q: String(options.q || '').trim() };
    const grouped = options.grouped === true || String(options.grouped || '') === 'true';
    const acceptedOnly = options.acceptedOnly === true || String(options.acceptedOnly || '') === 'true' || String(options.acceptedOnly || '') === '1';
    const allRows = [];
    const rows = selected.map((platform) => {
      const accepted = this._rangeRows(userId, platform, startDay, endDay);
      const attemptRows = ATTEMPT_PLATFORMS.has(platform)
        ? (this.data.attempts || []).filter((s) => s.userId === userId && s.platform === platform &&
          (!startDay || dayUtc8(s.epoch_second) >= startDay) && (!endDay || dayUtc8(s.epoch_second) <= endDay))
          .map((row) => this._withDifficulty(row))
        : [];
      allRows.push(
        ...accepted.map((s) => ({ ...s, record_kind: 'accepted' })),
        ...attemptRows.map((s) => ({ ...s, record_kind: 'attempt' })),
      );
      const firstMap = this._firstSolveMap(userId).get(platform) || new Map();
      const first = [...firstMap.values()].filter((ts) => (!startDay || dayUtc8(ts) >= startDay) && (!endDay || dayUtc8(ts) <= endDay)).length;
      const unique = new Set(accepted.map((s) => s.problem_key)).size;
      const activityOnly = this._platformActivityOnly(userId + ':' + platform) ||
        (accepted.length === 0 && this.data.dailyCounts.some((c) => c.userId === userId && c.platform === platform && c.metric === 'activity'));
      const activity = this._activitySumInRange(userId, platform, startDay, endDay);
      const coverage = activityOnly ? 'activity' : (this._getStat(userId + ':' + platform, 'attempts_available') === '1' ? 'attempts' : 'accepted');
      return { platform, account: this.data.accounts[userId]?.[platform]?.account || '',
        submission_url: this._submissionListUrl(userId, platform),
        first_ac: activityOnly ? null : first, unique_ac: activityOnly ? null : unique, accepted_submissions: activityOnly ? null : accepted.length,
        activity, active_days: this._activeDaysForPlatform(userId, platform, startDay, endDay), coverage,
        submission_total: activityOnly ? 0 : accepted.length + attemptRows.length,
        rating: this._latestRating(userId, platform), difficulty: this._difficultyForPlatform(userId, platform, startDay, endDay),
        daily_points: activityOnly ? this._dailyActivityPoints(userId, platform, startDay, endDay) : this._dailySubmissionPoints(accepted, startDay, endDay, userId),
        submissions: [], problem_groups: [] };
    });
    const filtered = allRows
      .filter((row) => (!acceptedOnly || row.record_kind === 'accepted') && this._recordMatchesQuery(row, query))
      .sort((a, b) => b.epoch_second - a.epoch_second);
    const recordGroups = this._recordGroups(filtered);
    const scopedPlatforms = new Set(filtered.map((row) => row.platform));
    for (const group of recordGroups) {
      group.search_scoped = !!query.q;
      const platformRows = rows.find((row) => row.platform === group.platform);
      if (group.search_scoped) {
        group.accepted_count = filtered.filter((row) => row.platform === group.platform && row.problem_key === group.problem_key && row.record_kind === 'accepted').length;
        group.attempts_total = filtered.filter((row) => row.platform === group.platform && row.problem_key === group.problem_key && row.record_kind === 'attempt').length;
        group.attempts_known = !!platformRows && platformRows.coverage === 'attempts';
      }
    }
    // 「通过前错误次数」：同一题目在该次 AC 之前的所有非 AC 尝试（含区间之外的历史尝试；
    // CF / AtCoder / 牛客保留 attempts，其余平台恒为 0）。
    const attemptTimes = new Map();
    for (const a of (this.data.attempts || [])) {
      if (a.userId !== userId) continue;
      const key = a.platform + '\u0000' + a.problem_key;
      const list = attemptTimes.get(key);
      if (list) list.push(a.epoch_second); else attemptTimes.set(key, [a.epoch_second]);
    }
    const annotated = filtered.map((row) => {
      if (row.record_kind !== 'accepted') return row;
      const times = attemptTimes.get(row.platform + '\u0000' + row.problem_key) || [];
      return { ...row, attempts_before: times.filter((ts) => ts < row.epoch_second).length };
    });
    const output = { userId, user_id: userId, userName: user.name, start_day: startDay, end_day: endDay, platforms: rows,
      total: grouped ? recordGroups.length : filtered.length, submission_total: filtered.length, limit, offset,
      record_summary: {
        total: allRows.filter((row) => rows.find((summary) => summary.platform === row.platform)?.coverage !== 'activity').length,
        accepted: allRows.filter((row) => row.record_kind === 'accepted' && rows.find((summary) => summary.platform === row.platform)?.coverage !== 'activity').length,
        attempts: allRows.filter((row) => row.record_kind === 'attempt' && rows.find((summary) => summary.platform === row.platform)?.coverage !== 'activity').length,
        coverage: selected.every((platform) => {
          const summary = rows.find((row) => row.platform === platform);
          return !!summary && (summary.coverage === 'attempts' || summary.coverage === 'activity');
        }) ? 'complete' : 'partial',
        active_days: new Set(allRows.filter((row) => rows.find((summary) => summary.platform === row.platform)?.coverage !== 'activity').map((row) => dayUtc8(row.epoch_second))).size,
      } };
    if (grouped) output.problem_groups = recordGroups.slice(offset, offset + limit);
    else output.records = annotated.slice(offset, offset + limit).map((s) => ({ ...s, userName: user.name }));
    return output;
  }

  /**
   * 多平台 × 多用户对比。
   *
   * platforms 可以是单个平台或数组（空数组 = 全部平台），用于：
   * - 单平台横向比较：用户 × 指标
   * - 多平台纵向比较：平台 × 指标（每个用户一组）
   * - 难度分布：按 _bucketLabel 分档，供分组柱状图 / 堆叠图使用
   *
   * 返回结构保持向后兼容（platform / users / daily_points），
   * 新增 platforms 数组与 difficulty 交叉表供新图表消费。
   */
  platformCompare(platform, userIds = [], startDay = null, endDay = null, adminView = false) {
    // 允许传数组以一次比较多平台；保持旧的单字符串入参可用
    const requested = (Array.isArray(platform) ? platform : [platform])
      .flatMap((p) => String(p || '').split(','))
      .map((p) => p.trim())
      .filter(Boolean);
    const selected = requested.length ? [...new Set(requested)] : [...PLATFORMS];
    if (selected.some((p) => !PLATFORMS.includes(p))) throw new Error('不支持的平台');
    const ids = [...new Set(userIds)].filter(Boolean);
    if (ids.length > 50) throw new Error('一次最多比较 50 名用户');
    const visible = this.visibleUsers(adminView);
    if (ids.some((id) => !visible.some((u) => u.id === id))) throw new Error('用户不存在');
    const users = visible.filter((u) => ids.length === 0 || ids.includes(u.id));
    this._validateScopedQueryRange(startDay, endDay, users.map((u) => u.id));
    const resultUsers = users.map((u) => {
      const perPlatform = {};
      const difficultyByPlatform = {};
      let firstAc = 0;
      let uniqueAc = 0;
      let acceptedSubmissions = 0;
      let submissionTotal = 0;
      let activeDays = 0;
      let activity = 0;
      for (const p of selected) {
        const rows = this._rangeRows(u.id, p, startDay, endDay).sort((a, b) => b.epoch_second - a.epoch_second);
        const keys = new Set(rows.map((s) => s.problem_key));
        const firstMap = this._firstSolveMap(u.id).get(p) || new Map();
        const first = [...firstMap.values()].filter((ts) => (!startDay || dayUtc8(ts) >= startDay) && (!endDay || dayUtc8(ts) <= endDay)).length;
        const activityOnly = this._platformActivityOnly(u.id + ':' + p);
        const days = this._activeDaysForPlatform(u.id, p, startDay, endDay);
        const act = this._activitySumInRange(u.id, p, startDay, endDay);
        // 100 分细档：前端按平台各自的分档方案（400 / 200 / 100）再聚合
        const buckets = this._difficultyForPlatform(u.id, p, startDay, endDay, 100);
        // 非 AC 尝试记录：CF / AtCoder / 牛客可获取，用于「提交总数」「平均难度」等维度
        const attemptRows = ATTEMPT_PLATFORMS.has(p)
          ? (this.data.attempts || []).filter((s) => s.userId === u.id && s.platform === p &&
            (!startDay || dayUtc8(s.epoch_second) >= startDay) && (!endDay || dayUtc8(s.epoch_second) <= endDay))
            .map((row) => this._withDifficulty(row))
          : [];
        const scoredEntries = buckets
          .map((b) => ({ b, score: scoreForBucket(p, b) }))
          .filter((x) => x.score != null);
        const gradedCount = scoredEntries.reduce((sum, x) => sum + x.b.count, 0);
        const gradedSum = scoredEntries.reduce((sum, x) => sum + x.score * x.b.count, 0);
        const avgDifficulty = gradedCount ? Math.round(gradedSum / gradedCount) : null;
        const hardest = scoredEntries.slice().sort((a, b) => b.score - a.score)[0]?.b || null;
        const avgEstimated = p === 'luogu' && avgDifficulty != null;
        perPlatform[p] = {
          platform: p,
          first_ac: activityOnly ? null : first,
          unique_ac: activityOnly ? null : keys.size,
          accepted_submissions: activityOnly ? null : rows.length,
          submission_total: activityOnly ? act : rows.length + attemptRows.length,
          active_days: days,
          activity: act,
          difficulty: buckets,
          avg_difficulty: avgDifficulty,
          avg_difficulty_estimated: avgEstimated,
          avg_difficulty_scope: p === 'luogu' ? (activityOnly ? 'lifetime' : 'range') : 'range',
          max_difficulty: hardest ? hardest.label : null,
          rating: this._latestRating(u.id, p),
          coverage: activityOnly ? 'activity' : (this._getStat(u.id + ':' + p, 'attempts_available') === '1' ? 'attempts' : 'accepted'),
          daily_points: activityOnly ? this._dailyActivityPoints(u.id, p, startDay, endDay) : this._dailySubmissionPoints(rows, startDay, endDay, u.id),
        };
        difficultyByPlatform[p] = buckets;
        firstAc += perPlatform[p].first_ac || 0;
        uniqueAc += perPlatform[p].unique_ac || 0;
        acceptedSubmissions += perPlatform[p].accepted_submissions || 0;
        submissionTotal += perPlatform[p].submission_total || 0;
        activeDays += days;
        activity += act;
      }
      // 单平台时直接平铺字段（旧界面兼容）；多平台时按各平台有效分值加权平均，避免混入原始标签序号
      const aggregateBuckets = selected.length === 1
        ? perPlatform[selected[0]].difficulty
        : this._mergeDifficulty(Object.values(difficultyByPlatform));
      let aggGradedSum = 0;
      let aggGradedCount = 0;
      let aggHardest = null;
      let aggHardestScore = -Infinity;
      for (const p of selected) {
        for (const b of (difficultyByPlatform[p] || [])) {
          const score = scoreForBucket(p, b);
          if (score == null) continue;
          aggGradedSum += score * b.count;
          aggGradedCount += b.count;
          if (score > aggHardestScore) { aggHardestScore = score; aggHardest = b; }
        }
      }
      const flat = selected.length === 1 ? perPlatform[selected[0]] : null;
      return {
        user_id: u.id, user_name: u.name, group_id: u.groupId || null,
        first_ac: flat ? flat.first_ac : firstAc,
        unique_ac: flat ? flat.unique_ac : uniqueAc,
        accepted_submissions: flat ? flat.accepted_submissions : acceptedSubmissions,
        submission_total: flat ? flat.submission_total : submissionTotal,
        active_days: flat ? flat.active_days : activeDays,
        activity: flat ? flat.activity : activity,
        avg_difficulty: flat ? flat.avg_difficulty : (aggGradedCount ? Math.round(aggGradedSum / aggGradedCount) : null),
        max_difficulty: flat ? flat.max_difficulty : (aggHardest?.label ?? null),
        coverage: flat ? flat.coverage : 'accepted',
        rating: flat ? flat.rating : null,
        difficulty: aggregateBuckets,
        daily_points: flat ? flat.daily_points : this._mergeDailyPoints(Object.values(perPlatform).map((x) => x.daily_points)),
        by_platform: perPlatform,
        difficulty_by_platform: difficultyByPlatform,
      };
    });
    // 难度交叉表：平台 × 难度档 → 各用户的计数，供分组柱状图 / 堆叠图直接消费
    const difficultyMatrix = {};
    for (const p of selected) {
      const buckets = new Map();
      for (const u of resultUsers) {
        for (const b of (u.difficulty_by_platform[p] || [])) {
          const key = `${b.order}\u0000${b.label}`;
          if (!buckets.has(key)) buckets.set(key, { order: b.order, label: b.label, byUser: {}, total: 0 });
          const slot = buckets.get(key);
          slot.byUser[u.user_id] = b.count;
          slot.total += b.count;
        }
      }
      difficultyMatrix[p] = [...buckets.values()].sort((a, b) => a.order - b.order);
    }
    return {
      platform: selected[0], platforms: selected,
      start_day: startDay, end_day: endDay,
      users: resultUsers,
      difficulty_matrix: difficultyMatrix,
      daily_points: selected.length === 1 ? this._dailyComparisonPoints(selected[0], users, startDay, endDay) : [],
    };
  }

  /**
   * 某成员在某个难度档内的全部活动：区间内「首次 AC 落在该档」的题目对应的 AC 提交，
   * 加上同档题目的非 AC 尝试（仅 CF / AtCoder 有尝试记录）。
   *
   * order = null 时表示该平台只有官方标签档（洛谷 / 牛客等），无法按分数细分，
   * 此时返回该平台在该区间的全部可定位活动，并在 metric_note 里说明。
   */
  bucketActivity(userId, platform, order, label, startDay = null, endDay = null, adminView = false, span = 100) {
    if (!PLATFORMS.includes(platform)) throw new Error('不支持的平台');
    const user = this.getUser(userId);
    if (!user || (user.adminOnly && !adminView)) throw new Error('用户不存在');
    this._validateScopedQueryRange(startDay, endDay, [userId]);
    const numeric = platform === 'codeforces' || platform === 'atcoder';
    const luoguExact = platform === 'luogu' && !this._platformActivityOnly(userId + ':' + platform);
    const target = order === null || order === undefined || order === '' ? null : Number(order);
    if (target !== null && !Number.isFinite(target)) throw new Error('无效的难度档');

    // 区间内「首次 AC 落在该区间」的题目 → 难度（与 _difficultyForPlatform 同一口径）
    const firstMap = this._firstSolveMap(userId).get(platform) || new Map();
    const inRangeFirst = [...firstMap.entries()].filter(([, ts]) =>
      (!startDay || dayUtc8(ts) >= startDay) && (!endDay || dayUtc8(ts) <= endDay));
    // 该平台的逐题难度（取任意一次出现过难度的记录）
    const diffOf = new Map();
    const rememberDifficulty = (row) => {
      const effective = this._effectiveDifficulty(row);
      if (effective == null) return;
      if (!diffOf.has(row.problem_key)) diffOf.set(row.problem_key, effective);
    };
    for (const s of this.data.submissions) {
      if (s.userId !== userId || s.platform !== platform) continue;
      rememberDifficulty(s);
    }
    for (const a of (this.data.attempts || [])) {
      if (a.userId !== userId || a.platform !== platform) continue;
      rememberDifficulty(a);
    }

    // 目标档下限 + 方案步长：前端把 100 分细档聚合成 400 / 200 / 100 档后回传档位下限，
    // 因此 [target, target + span) 内的细档都属于该档；target 为 null 时取全部活动。
    const width = Number(span) > 0 ? Number(span) : 100;
    const enforce = (numeric || luoguExact) && target !== null;
    const inBucket = (raw) => {
      if (!enforce) return true;
      if (raw == null) return false;
      if (luoguExact) {
        const [bucketOrder, bucketLabel] = this._bucketLabel(platform, raw);
        if (label) return bucketLabel === label;
        return bucketOrder === target;
      }
      const [bucketOrder] = this._bucketLabel(platform, raw, 100);
      if (bucketOrder >= 9999) return false;
      return bucketOrder >= target && bucketOrder < target + width;
    };
    // 逐条记录判定：优先用题目首次出现的难度，回落到记录自带的难度
    const pick = (row) => inBucket(diffOf.get(row.problem_key) ?? this._effectiveDifficulty(row));
    // 首次 AC 落在本区间、且题目难度属于目标档的题目
    const firstKeys = new Set(inRangeFirst.filter(([key]) => inBucket(diffOf.get(key))).map(([key]) => key));

    const accepted = this._rangeRows(userId, platform, startDay, endDay)
      .filter((s) => (enforce ? firstKeys.has(s.problem_key) : true))
      .map((s) => ({ ...s, record_kind: 'accepted' }));
    const attemptRows = ATTEMPT_PLATFORMS.has(platform)
      ? (this.data.attempts || [])
        .filter((s) => s.userId === userId && s.platform === platform &&
          (!startDay || dayUtc8(s.epoch_second) >= startDay) && (!endDay || dayUtc8(s.epoch_second) <= endDay) &&
          pick(s))
        .map((s) => ({ ...this._withDifficulty(s), record_kind: 'attempt' }))
      : [];

    const items = [...accepted, ...attemptRows].sort((a, b) => b.epoch_second - a.epoch_second);
    const note = numeric
      ? '按区间内首次 AC 落在该难度档的题目统计；含 CF / AtCoder 可获取的非 AC 尝试'
      : '该平台只有官方难度标签、无逐题分数，无法只筛选这一档；下面是本区间内该平台的全部可定位活动';
    return {
      userId, userName: user.name, platform,
      start_day: startDay, end_day: endDay,
      bucket: target === null ? null : { order: target, label: label || `${target}–${target + width - 1}` },
      metric_note: note,
      items,
      total: items.length,
    };
  }

  /** 多平台难度合并：同档位求和，保留 order 排序 */
  _mergeDifficulty(lists) {
    const map = new Map();
    for (const list of lists) {
      for (const b of (list || [])) {
        const key = `${b.order}\u0000${b.label}`;
        const cur = map.get(key);
        if (cur) cur.count += b.count;
        else map.set(key, { platform: b.platform, label: b.label, count: b.count, order: b.order });
      }
    }
    return [...map.values()].sort((a, b) => a.order - b.order);
  }

  /** 多平台逐日合并：按 day 求和，保持日期升序 */
  _mergeDailyPoints(lists) {
    const map = new Map();
    for (const list of lists) {
      for (const point of (list || [])) {
        map.set(point.day, (map.get(point.day) || 0) + Number(point.count || 0));
      }
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, count]) => ({ day, count }));
  }

  // ---------------------------------------------------------------- 排行榜

  /** 周期内活跃天数：该用户在区间内 dailyCounts 有任意 >0 记录的天数 */
  _activeDaysInRange(userId, startDay, endDay) {
    const days = new Set();
    for (const c of this.data.dailyCounts) {
      if (c.userId !== userId || c.count <= 0) continue;
      if (startDay && endDay && (c.day < startDay || c.day > endDay)) continue;
      days.add(c.day);
    }
    return days.size;
  }

  leaderboard(period = 'week', groupId = null, adminView = false, mode = 'period', opts = {}) {
    // 传 startDay/endDay 时按任意区间排名（与自定义统计同源），否则按周期（可带 anchor 回溯）
    if (opts.startDay || opts.endDay) {
      const okDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
      if (!okDay(opts.startDay) || !okDay(opts.endDay)) throw new Error('日期格式应为 YYYY-MM-DD');
      if (opts.startDay > opts.endDay) throw new Error('开始日期不能晚于结束日期');
    }
    const data = (opts.startDay && opts.endDay)
      ? this.customCards(opts.startDay, opts.endDay, adminView)
      : this.cards(period, adminView, opts.anchor ? { anchor: opts.anchor } : {});
    // mode：'period'=按本期去重排名（默认，同现状）；'global'/'both'=按全期去重（期内首次 AC）排名
    const rankKey = mode === 'period' ? 'totalCur' : 'totalCurFirst';
    const prevKey = mode === 'period' ? 'totalPrev' : 'totalPrevFirst';
    const users = new Map(this.listUsers().map((u) => [u.id, u]));
    let rows = data.cards;
    if (groupId) rows = rows.filter((c) => users.get(c.userId)?.groupId === groupId);
    const ranked = rows.slice().sort((a, b) => b[rankKey] - a[rankKey] || a.userName.localeCompare(b.userName, 'zh-CN'));
    const prevOrder = data.period === 'total'
      ? []
      : rows.slice().sort((a, b) => b[prevKey] - a[prevKey] || a.userName.localeCompare(b.userName, 'zh-CN')).map((c) => c.userId);
    const range = data.ranges.cur;
    return {
      period: data.period,
      label: data.label,
      curLabel: data.curLabel,
      prevLabel: data.prevLabel,
      ranges: data.ranges,
      generated_at: nowEpoch(),
      mode,
      rows: ranked.map((c, i) => ({
        userId: c.userId,
        userName: c.userName,
        groupName: c.groupName,
        rank: i + 1,
        prev_rank: prevOrder.length ? prevOrder.indexOf(c.userId) + 1 : null,
        cur: c.totalCur,
        prev: c.totalPrev,
        cur_first: c.totalCurFirst,
        prev_first: c.totalPrevFirst,
        active_days: this._activeDaysInRange(c.userId, range?.[0] ?? null, range?.[1] ?? null),
        cells: c.cells,
      })),
    };
  }

  hallOfFame(opts = {}) {
    return computeHallOfFame(this, opts);
  }

  // ---------------------------------------------------------------- 团队动态

  /**
   * 团队动态流：全站「新解题」事件（同一用户同一题仅保留首次 AC）。
   * 从 submissions 派生，无需持久化。可按用户/分组过滤。
   */
  teamFeed(limit = 100, userId = null, groupId = null, adminView = false, startDay = null, endDay = null) {
    const users = new Map(this.listUsers().map((u) => [u.id, u]));
    const first = new Map(); // `${userId}\0${problem_key}` -> row
    for (const s of this.data.submissions) {
      const u = users.get(s.userId);
      if (!u) continue;
      if (!adminView && u.adminOnly) continue;
      if (userId && s.userId !== userId) continue;
      if (groupId && u.groupId !== groupId) continue;
      const key = `${s.userId}\0${s.problem_key}`;
      const cur = first.get(key);
      if (!cur || s.epoch_second < cur.epoch_second) first.set(key, s);
    }
    const names = new Map([...users.values()].map((u) => [u.id, u.name]));
    const groups = new Map(this.listGroups().map((g) => [g.id, g.name]));
    return [...first.values()]
      .filter((r) => {
        const day = dayUtc8(r.epoch_second);
        return (!startDay || day >= startDay) && (!endDay || day <= endDay);
      })
      .sort((a, b) => b.epoch_second - a.epoch_second)
      .slice(0, Math.min(Math.max(1, Number(limit) || 100), 500))
      .map((r) => ({
        ...this._withDifficulty(r),
        userName: names.get(r.userId) || r.userId,
        groupName: users.get(r.userId)?.groupId ? groups.get(users.get(r.userId).groupId) || '未分组' : '未分组',
      }));
  }

  // ---------------------------------------------------------------- 掉队预警

  /** 连续 idle_days 天无任何活动的用户（仅统计已绑定账号的用户） */
  idleUsers() {
    const cfg = this.notifySettings();
    const days = cfg.idle_days;
    const today = todayUtc8();
    const lastActive = new Map(); // userId -> max day
    for (const c of this.data.dailyCounts) {
      if (c.count <= 0) continue;
      const cur = lastActive.get(c.userId);
      if (!cur || c.day > cur) lastActive.set(c.userId, c.day);
    }
    for (const s of this.data.submissions) {
      const day = dayUtc8(s.epoch_second);
      const cur = lastActive.get(s.userId);
      if (!cur || day > cur) lastActive.set(s.userId, day);
    }
    const groups = new Map(this.listGroups().map((g) => [g.id, g.name]));
    const out = [];
    for (const u of this.listUsers()) {
      const bound = Object.values(this.data.accounts[u.id] || {}).some((a) => a && a.account);
      if (!bound) continue;
      const last = lastActive.get(u.id) || null;
      const idleDays = last ? Math.max(0, dayDiff(today, last)) : null;
      if (idleDays === null || idleDays >= days) {
        out.push({
          userId: u.id,
          userName: u.name,
          groupName: u.groupId ? groups.get(u.groupId) || '未分组' : '未分组',
          last_active_day: last,
          idle_days: idleDays === null ? null : idleDays,
          threshold_days: days,
        });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- Rating

  applyRatings(remote, userId) {
    const d = this.data;
    d.ratings = d.ratings.filter((r) => !(r.userId === userId && r.platform === remote.platform));
    for (const r of remote.rows) {
      d.ratings.push({
        userId,
        platform: remote.platform,
        contest_name: String(r.contest_name || ''),
        rank: r.rank ?? null,
        old_rating: r.old_rating ?? null,
        new_rating: r.new_rating ?? null,
        performance: r.performance ?? null,
        epoch_second: r.epoch_second,
      });
    }
    this.persist();
    return remote.rows.length;
  }

  ratingHistory(userId, platform = null) {
    this.getUser(userId);
    const rows = this.data.ratings
      .filter((r) => r.userId === userId && (!platform || r.platform === platform))
      .sort((a, b) => a.epoch_second - b.epoch_second);
    const latest = {};
    for (const r of rows) {
      const value = r.new_rating ?? r.old_rating ?? null;
      latest[r.platform] = {
        rating: value,
        contest_name: r.contest_name,
        epoch_second: r.epoch_second,
        tone: r.platform === 'atcoder' ? atcoderRatingColor(value) : null,
      };
    }
    return { userId, latest, rows };
  }

  // ---------------------------------------------------------------- 备份

  _backupFiles() {
    return fs.readdirSync(this.backupDir)
      .filter((f) => /^oj-insight-[\w.-]+\.json$/.test(f))
      .sort();
  }

  createBackup(label = 'manual') {
    const safeLabel = String(label || 'manual').replace(/[^\w-]/g, '').slice(0, 24) || 'manual';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const name = `oj-insight-${stamp}-${safeLabel}.json`;
    const json = JSON.stringify(this.data);
    JSON.parse(json); // 落盘前校验可解析
    fs.writeFileSync(path.join(this.backupDir, name), json);
    const files = this._backupFiles();
    while (files.length > MAX_BACKUPS) {
      const oldest = files.shift();
      try { fs.unlinkSync(path.join(this.backupDir, oldest)); } catch { /* ignore */ }
    }
    this.data.settings.last_backup_day = todayUtc8();
    this.persist();
    return { name, size: Buffer.byteLength(json), files: files.length };
  }

  maybeAutoBackup() {
    const today = todayUtc8();
    if (this.data.settings.last_backup_day === today) return null;
    return this.createBackup('auto');
  }

  listBackups() {
    return this._backupFiles().map((name) => {
      let size = 0;
      let createdAt = null;
      try {
        size = fs.statSync(path.join(this.backupDir, name)).size;
        createdAt = Math.floor(fs.statSync(path.join(this.backupDir, name)).mtimeMs / 1000);
      } catch { /* ignore */ }
      return { name, size, createdAt };
    }).sort((a, b) => (a.name < b.name ? 1 : -1));
  }

  _backupPath(name) {
    if (!/^oj-insight-[\w.-]+\.json$/.test(String(name))) throw new Error('备份文件名不合法');
    const p = path.join(this.backupDir, name);
    if (!fs.existsSync(p)) throw new Error('备份不存在');
    return p;
  }

  restoreBackup(name) {
    const p = this._backupPath(name);
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.users)) throw new Error('备份文件格式不正确');
    this.data = parsed;
    // 补全新版本引入的字段（旧备份可能缺失）
    if (!Array.isArray(this.data.ratings)) this.data.ratings = [];
    if (!Array.isArray(this.data.attempts)) this.data.attempts = [];
    if (!Array.isArray(this.data.reports)) this.data.reports = [];
    if (!Array.isArray(this.data.shares)) this.data.shares = [];
    if (!this.data.settings) this.data.settings = {};
    if (!this.data.settings.schedule) this.data.settings.schedule = { ...DEFAULT_SCHEDULE };
    if (!this.data.settings.notify) this.data.settings.notify = { ...DEFAULT_NOTIFY };
    if (!Array.isArray(this.data.settings.custom_ranges)) this.data.settings.custom_ranges = [];
    if (!THEMES.includes(this.data.settings.theme)) this.data.settings.theme = 'dark';
    if (!this.data.settings.difficulty || !DIFFICULTY_SCHEMES.includes(this.data.settings.difficulty.scheme)) {
      this.data.settings.difficulty = { ...DEFAULT_DIFFICULTY };
    }
    if (!this.data.settings.clist || typeof this.data.settings.clist !== 'object') {
      this.data.settings.clist = { api_key: '', last_error: null, last_error_at: null, last_success_at: null };
    }
    if (!this.data.settings.luogu || typeof this.data.settings.luogu !== 'object') {
      this.data.settings.luogu = { cookie: '', last_error: null, last_error_at: null, last_success_at: null };
    }
    if (!this.data.clistRatings || typeof this.data.clistRatings !== 'object' || Array.isArray(this.data.clistRatings)) this.data.clistRatings = {};
    this.persist();
    return this.listBackups().length;
  }

  deleteBackup(name) {
    const p = this._backupPath(name);
    fs.unlinkSync(p);
    return this.listBackups().length;
  }

  // ---------------------------------------------------------------- 周报

  saveReport(report) {
    this.data.reports = this.data.reports || [];
    this.data.reports.push(report);
    if (this.data.reports.length > 60) this.data.reports.splice(0, this.data.reports.length - 60);
    this.persist();
  }

  lastReportWeekStart() {
    return this.data.settings.last_report_week_start || null;
  }

  setLastReportWeekStart(weekStart) {
    this.data.settings.last_report_week_start = weekStart;
    this.persist();
  }

  listReports(limit = 20) {
    return (this.data.reports || []).slice(-Math.min(Math.max(1, limit), 60)).reverse();
  }

  getReport(id) {
    return (this.data.reports || []).find((r) => r.id === id) || null;
  }

  // ---------------------------------------------------------------- 公开分享

  createShare({ scope, targetId, expiresDays, note }) {
    if (!['user', 'group'].includes(scope)) throw new Error('scope 必须是 user 或 group');
    if (scope === 'user') this.getUser(targetId);
    else if (!this.data.groups.some((g) => g.id === targetId)) throw new Error('分组不存在');
    const token = crypto.randomBytes(12).toString('hex');
    const days = Number(expiresDays);
    this.data.shares.push({
      token,
      scope,
      target_id: targetId,
      note: String(note || '').slice(0, 60),
      created_at: nowEpoch(),
      expires_at: Number.isFinite(days) && days > 0 ? nowEpoch() + Math.trunc(days) * 86400 : null,
    });
    this.persist();
    return this.data.shares[this.data.shares.length - 1];
  }

  listShares() {
    return (this.data.shares || []).slice().sort((a, b) => b.created_at - a.created_at);
  }

  deleteShare(token) {
    const before = this.data.shares.length;
    this.data.shares = this.data.shares.filter((s) => s.token !== token);
    if (this.data.shares.length === before) throw new Error('分享不存在');
    this.persist();
  }

  resolveShare(token) {
    const s = (this.data.shares || []).find((x) => x.token === token);
    if (!s) return null;
    if (s.expires_at && nowEpoch() > s.expires_at) return { expired: true, share: s };
    return { expired: false, share: s };
  }

  /** 组装分享视图数据（脱敏：不含账号凭据）。访客视角下仅管理员可见用户的分享按不存在处理 */
  shareView(share, adminView = false) {
    const groups = new Map(this.listGroups().map((g) => [g.id, g.name]));
    if (share.scope === 'user') {
      const u = this.getUser(share.target_id);
      if (u.adminOnly && !adminView) throw new Error('分享不存在或已被删除');
      const start = dayUtc8(nowEpoch() - 364 * 86400);
      const end = todayUtc8();
      const snap = this.snapshot(u.id, null, start, end, 'activity');
      const totalSolved = PLATFORMS.reduce((acc, p) => acc + this._platformSolvedLifetime(u.id, p), 0);
      return {
        type: 'user',
        name: u.name,
        groupName: u.groupId ? groups.get(u.groupId) || '未分组' : '未分组',
        generated_at: nowEpoch(),
        range: { start, end },
        total_solved: totalSolved,
        snapshot: snap,
      };
    }
    const g = this.data.groups.find((x) => x.id === share.target_id);
    if (!g) throw new Error('分组不存在');
    const board = this.leaderboard('week', g.id, adminView);
    return {
      type: 'group',
      name: g.name,
      generated_at: board.generated_at,
      board,
    };
  }
}
