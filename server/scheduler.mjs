import { sleep, todayUtc8 } from './util.mjs';
import { generateWeeklyReport, reportToText, pushWebhook } from './report.mjs';

const TICK_MS = 30 * 1000;
const MAX_LAG_MS = 30 * 60 * 1000;

// 每天从 startHour 点开始，每隔 intervalHours 小时一个刷新槽（含 startHour 本身），
// 同一槽内按用户创建顺序依次错开 userStaggerMinutes 分钟。
export class Scheduler {
  constructor(store, syncUserPlatform) {
    this.store = store;
    this.sync = syncUserPlatform;
    this.timer = null;
    this.executed = new Set();
    this.queue = Promise.resolve();
    this.running = false;
    this.syncAllRemaining = 0; // 「全部用户」一轮刷新中尚未执行完的用户数
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick().catch(() => {}), TICK_MS);
    this.tick().catch(() => {});
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  slotTimes(now = Date.now()) {
    const s = this.store.scheduleSettings();
    if (!s.enabled) return [];
    const out = new Set();
    const base = new Date();
    base.setHours(s.startHour, 0, 0, 0);
    for (let dayOffset = -1; dayOffset <= 1; dayOffset++) {
      for (let k = -1; k * s.intervalHours < 48; k++) {
        const t = new Date(base);
        t.setDate(t.getDate() + dayOffset);
        t.setHours(s.startHour + k * s.intervalHours);
        const ms = t.getTime();
        if (Number.isFinite(ms)) out.add(ms);
      }
    }
    return [...out].sort((a, b) => a - b);
  }

  async tick() {
    const now = Date.now();
    const s = this.store.scheduleSettings();
    if (!s.enabled) return;
    const users = this.store.listUsers();
    if (users.length === 0) return;
    for (const slot of this.slotTimes(now)) {
      users.forEach((u, i) => {
        const due = slot + i * s.userStaggerMinutes * 60 * 1000;
        const lag = now - due;
        // 未到期，或错过该用户计划时刻超过 MAX_LAG 的不补跑；
        // MAX_LAG 按「每个用户的计划时刻」判断而不是槽位起点——否则错峰
        // 延迟一旦超过 MAX_LAG（如 13 用户 × 10min），排在后面的用户永远不会被调度。
        if (lag < 0 || lag > MAX_LAG_MS) return;
        const key = `${slot}:${u.id}`;
        if (!this.executed.has(key)) {
          this.executed.add(key);
          this.enqueue(async () => {
            await this.syncUser(u.id, false);
          });
        }
      });
    }
    // 清理两天前的执行标记，避免集合无限增长
    for (const key of this.executed) {
      const slotMs = Number(key.split(':')[0]);
      if (Number.isFinite(slotMs) && now - slotMs > 48 * 3600 * 1000) this.executed.delete(key);
    }
    this.maintenance(now).catch(() => {});
  }

  /** 每日自动备份 + 每周周报生成/推送（周一第一次 tick 且过了起始槽位后触发） */
  async maintenance(now = Date.now()) {
    // 每日自动备份（滚动保留最近 20 份）
    try {
      this.store.maybeAutoBackup();
    } catch { /* 备份失败不影响主流程 */ }

    // 每周周报：周一、已过当日起始槽位小时，且本周尚未生成
    const cfg = this.store.notifySettings();
    if (!cfg.weekly_report) return;
    const today = todayUtc8();
    const weekStart = weekStartUtc8(now);
    if (this.store.lastReportWeekStart() === weekStart) return;
    if (utc8Weekday(today) !== 1) return; // 周一
    const hourUtc8 = Math.floor((now / 1000 + 8 * 3600) % 86400 / 3600);
    if (hourUtc8 < this.store.scheduleSettings().startHour) return;
    try {
      const report = generateWeeklyReport(this.store, now);
      this.store.saveReport(report);
      this.store.setLastReportWeekStart(weekStart);
      if (cfg.webhook_url) {
        await pushWebhook(this.store, reportToText(report));
      }
    } catch { /* 周报失败不影响主流程 */ }
  }

  enqueue(job) {
    this.queue = this.queue.then(job).catch((e) => console.error('[scheduler]', e.message));
  }

  // 把所有已绑定至少一个账号的用户依次入队（与自动计划共用同一条串行队列）。
  // 返回 { enqueued, skipped }；一轮尚未跑完时返回 null，拒绝重复入队。
  enqueueAll(full, tag = 'manual') {
    if (this.syncAllRemaining > 0) return null;
    const users = this.store.listUsers();
    const bound = users.filter((u) =>
      Object.values(this.store.data.accounts[u.id] || {}).some((a) => a && a.account));
    if (!bound.length) return { enqueued: 0, skipped: users.length };
    this.syncAllRemaining = bound.length;
    for (const u of bound) {
      this.enqueue(async () => {
        try {
          await this.syncUser(u.id, !!full, tag);
        } finally {
          this.syncAllRemaining = Math.max(0, this.syncAllRemaining - 1);
        }
      });
    }
    return { enqueued: bound.length, skipped: users.length - bound.length };
  }

  async syncUser(userId, full, tag = 'auto') {
    this.running = true;
    try {
      const results = [];
      for (const p of ['codeforces', 'atcoder', 'luogu', 'nowcoder', 'qoj', 'leetcode']) {
        try {
          results.push(await this.sync(userId, p, !!full, tag));
        } catch (e) {
          results.push({ platform: p, ok: false, message: e.message });
        }
      }
      return results;
    } finally {
      this.running = false;
    }
  }
}

export { sleep };

/** UTC+8 下的星期几（1=周一） */
function utc8Weekday(day) {
  return new Date(`${day}T00:00:00Z`).getUTCDay() === 0 ? 7 : new Date(`${day}T00:00:00Z`).getUTCDay();
}

/** 本周一（UTC+8）日期串 */
function weekStartUtc8(now = Date.now()) {
  const d = new Date((now / 1000 + 8 * 3600) * 1000);
  const dow = d.getUTCDay();
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() - ((dow + 6) % 7));
  return monday.toISOString().slice(0, 10);
}
