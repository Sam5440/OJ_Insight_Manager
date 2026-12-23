import { PLATFORMS } from './util.mjs';

// 监控队列：记录正在排队/执行中的同步任务，以及刚刚结束的任务的完整抓取轨迹，
// 供管理后台展示「抓取进度 / 抓取原文 / 与上次相比的变化」。
const RECENT_LIMIT = 40;
const SAMPLE_LIMIT = 800;

export class Monitor {
  constructor() {
    this.active = new Map(); // `${userId}:${platform}` -> entry
    this.recent = [];       // 最近结束的任务（环形，最新在前）
    this.lastDigest = new Map(); // `${userId}:${platform}` -> 上次抓取摘要
  }

  enter(userId, userName, platform, source = 'manual') {
    const key = `${userId}:${platform}`;
    this.active.set(key, {
      key,
      userId,
      userName,
      platform,
      state: 'waiting',
      source,
      enqueuedAt: Date.now(),
      startedAt: null,
      stage: '排队中',
      progress: 0,
      steps: [],
    });
  }

  markRunning(userId, platform) {
    const e = this.active.get(`${userId}:${platform}`);
    if (e && !e.startedAt) {
      e.state = 'running';
      e.startedAt = Date.now();
      e.stage = '开始抓取';
    }
  }

  /** 推进阶段（0-100），前端据此画进度条 */
  stage(userId, platform, label, progress) {
    const e = this.active.get(`${userId}:${platform}`);
    if (!e) return;
    e.stage = label;
    if (Number.isFinite(progress)) e.progress = Math.max(0, Math.min(100, Number(progress)));
    e.steps.push({ ts: Date.now(), label, note: '' });
    this._trim(e);
  }

  /** 追加一条明细（请求 URL、条数统计、上游提示等） */
  note(userId, platform, note) {
    const e = this.active.get(`${userId}:${platform}`);
    if (!e) return;
    if (!e.steps.length) e.steps.push({ ts: Date.now(), label: e.stage, note: '' });
    e.steps[e.steps.length - 1].note = note;
  }

  _trim(e) {
    if (e.steps.length > 40) e.steps.splice(0, e.steps.length - 40);
  }

  exit(userId, platform, result = {}) {
    const key = `${userId}:${platform}`;
    const entry = this.active.get(key);
    this.active.delete(key);
    if (!entry) return { ok: result.ok !== false };
    const finished = {
      ...entry,
      state: 'done',
      ok: result.ok !== false,
      finishedAt: Date.now(),
      durationMs: entry.startedAt ? Date.now() - entry.startedAt : null,
      summary: result.summary || '',
      counts: result.counts || null,
      changes: result.changes || null,
      samples: (result.samples || []).slice(0, 8).map((s) => ({
        url: String(s.url || '').slice(0, 300),
        status: s.status ?? null,
        bytes: s.bytes ?? null,
        sample: String(s.sample || '').slice(0, SAMPLE_LIMIT),
      })),
    };
    this.recent.unshift(finished);
    if (this.recent.length > RECENT_LIMIT) this.recent.length = RECENT_LIMIT;
    return { ok: result.ok !== false, entry: finished };
  }

  /** 与上次抓取对比，得出「新增 / 更新 / 消失」三组数量 */
  diffDigest(userId, platform, digest) {
    const key = `${userId}:${platform}`;
    const prev = this.lastDigest.get(key) || null;
    this.lastDigest.set(key, { ...digest, at: Date.now() });
    if (!prev) return { first: true, prev_at: null, submissions: digest.submissions ?? null, previous_submissions: null, delta_submissions: null };
    return {
      first: false,
      prev_at: prev.at,
      submissions: digest.submissions ?? null,
      previous_submissions: prev.submissions ?? null,
      delta_submissions: (digest.submissions ?? 0) - (prev.submissions ?? 0),
      activities: digest.activities ?? null,
      previous_activities: prev.activities ?? null,
      problems: digest.problems ?? null,
      previous_problems: prev.problems ?? null,
    };
  }

  list() {
    return [...this.active.values()].sort((a, b) => a.enqueuedAt - b.enqueuedAt);
  }

  recentList(limit = RECENT_LIMIT) {
    return this.recent.slice(0, limit);
  }
}

export const monitor = new Monitor();

// 计算某个用户（按创建顺序 index）在自动同步计划下的下一次刷新时间。
export function nextRunFor(schedule, userIndex, now = Date.now()) {
  if (!schedule.enabled) return null;
  const { startHour, intervalHours, userStaggerMinutes } = schedule;
  const candidates = [];
  const utc8Now = now + 8 * 3600 * 1000;
  const localMidnightUtc = Math.floor(utc8Now / 86400000) * 86400000;
  for (let d = -1; d <= 2; d++) {
    const dayStartUtc = localMidnightUtc + d * 86400000 - 8 * 3600 * 1000;
    for (let hour = startHour; hour < 24; hour += intervalHours) {
      candidates.push(dayStartUtc + hour * 3600 * 1000 + userIndex * userStaggerMinutes * 60 * 1000);
    }
  }
  candidates.sort((a, b) => a - b);
  return candidates.find((t) => t > now) || null;
}

export function monitorSnapshot(store, gate, scheduler, adminView = false) {
  // 访客视角隐藏「仅管理员可见」用户的队列条目与计划信息
  const users = store.listUsers().filter((u) => adminView || !u.adminOnly);
  const visibleIds = new Set(users.map((u) => u.id));
  const schedule = store.scheduleSettings();
  const activeList = monitor
    .list()
    .filter((e) => visibleIds.has(e.userId))
    .map((e) => ({
      ...e,
      lastSuccessAt: store.data.syncState[`${e.userId}:${e.platform}`]?.last_success ?? null,
    }));
  // 每个平台的等待/运行列表 + 空闲用户的下次计划刷新
  const byPlatform = {};
  for (const p of PLATFORMS) byPlatform[p] = [];
  for (const e of activeList) byPlatform[e.platform]?.push({ ...e, kind: 'active' });
  users.forEach((u, idx) => {
    const nextAt = nextRunFor(schedule, idx);
    for (const p of PLATFORMS) {
      if (activeList.some((e) => e.userId === u.id && e.platform === p)) continue;
      const lastSuccessAt = store.data.syncState[`${u.id}:${p}`]?.last_success ?? null;
      if (!store.data.accounts[u.id]?.[p]?.account) continue;
      byPlatform[p].push({ kind: 'idle', userId: u.id, userName: u.name, platform: p, nextAt, lastSuccessAt });
    }
  });
  // 抓取轨迹含上游原文样本，只对管理员开放
  const recent = adminView
    ? monitor.recentList().filter((e) => visibleIds.has(e.userId))
    : [];
  return {
    generatedAt: Date.now(),
    schedule,
    proxy: store.proxySettings ? store.proxySettings() : null,
    hosts: gate.snapshotHosts(),
    platforms: PLATFORMS.map((p) => ({ platform: p, entries: byPlatform[p] })),
    recent,
    logs: gate.recentLogs(200),
  };
}
