import { nowEpoch } from './util.mjs';
import { fetchClistProblemPayload } from './sync.mjs';

// clist.by 的题目 Rating 数据源（参考 Codeforces Better! / AtCoder Better!）。
// 仅这三个平台拥有可定位到单题的提交记录；洛谷 / LeetCode 仍沿用平台聚合难度标签。
export const CLIST_PLATFORMS = ['codeforces', 'atcoder', 'nowcoder'];
export const CLIST_UNRESOLVED_TTL_SECONDS = 7 * 86400;

/** 统一题目链接：忽略协议、www/m 前缀、尾斜杠与 query；CF 题目集链接改写为 contest 链接 */
export function normalizeClistUrl(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    const host = u.hostname.toLowerCase().replace(/^(?:www|m)\./, '');
    let path = u.pathname.replace(/\/+/g, '/').replace(/\/+$/, '');
    if (host === 'codeforces.com') {
      const m = /^\/problemset\/problem\/(\d+)\/([^/]+)/i.exec(path);
      if (m) path = `/contest/${m[1]}/problem/${m[2]}`;
    }
    return `${host}${path}`;
  } catch {
    return '';
  }
}

function normalizedName(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function looseName(value) {
  return normalizedName(value).replace(/\([\s\S]*?\)/g, '').trim();
}

/**
 * 从 clist 返回的候选题目中选出本行题目的评分：
 * 1. 优先严格匹配归一化后的题目 URL（同名不同题在 clist 上很常见）；
 * 2. 仅在「题目名唯一对应一个 URL」时用题目名兜底；
 * 3. 无法唯一确定时返回空，绝不猜一个别人的分数。
 */
export function pickClistRating(platform, problem, payload) {
  const objects = Array.isArray(payload?.objects) ? payload.objects : [];
  const rated = objects.filter((o) => Number.isFinite(Number(o?.rating)) && Number(o.rating) > 0);
  const wantUrl = normalizeClistUrl(problem?.problemUrl);
  let matches = wantUrl ? rated.filter((o) => normalizeClistUrl(o.url) === wantUrl) : [];
  if (!matches.length) {
    const wantName = normalizedName(problem?.problemName);
    let named = wantName ? rated.filter((o) => normalizedName(o.name) === wantName) : [];
    if (!named.length) {
      const loose = looseName(problem?.problemName);
      if (loose) named = rated.filter((o) => looseName(o.name) === loose);
    }
    const urls = new Set(named.map((o) => normalizeClistUrl(o.url)));
    if (named.length && urls.size === 1) matches = named;
  }
  if (!matches.length) return { rating: null, matched_url: null };
  const first = matches[0];
  const rating = Math.round(Number(first.rating));
  if (!Number.isFinite(rating) || rating <= 0) return { rating: null, matched_url: null };
  return { rating, matched_url: first.url || null };
}

export function clistErrorMessage(error) {
  const message = String(error?.message || error || '');
  if (/HTTP 401|unauthorized|鉴权/i.test(message)) return 'Clist API 鉴权失败：请检查 API Key（格式 ApiKey 用户名:密钥）';
  if (/HTTP 429|too many|rate limit/i.test(message)) return 'Clist API 触发频率限制（HTTP 429）：请稍后重试';
  if (/HTTP 403|阻止访问|拒绝访问/i.test(message)) return 'Clist API 拒绝访问（HTTP 403）：请检查 API Key 或代理设置';
  return message || 'Clist 请求失败';
}

function isFatalClistError(message) {
  return /鉴权失败|HTTP 401|HTTP 403|拒绝访问|频率限制|HTTP 429/.test(String(message || ''));
}

/**
 * 后台串行补全队列。每次只向 clist.by 发一个请求（gate 固定 6.5s 间隔，约等于
 * 官方 10 次/分钟上限），结果按题目粒度缓存在 Store.clistRatings 中，所有成员共享。
 */
export class ClistBackfill {
  constructor(store) {
    this.store = store;
    this.queue = [];
    this.running = false;
    this.processed = 0;
    this.sessionTotal = 0;
    this.current = null;
    this.error = null;
    this.pending = false;
    this.pendingForce = false;
    this.stopRequested = false;
  }

  status() {
    const status = this.store.clistStatus();
    return {
      ...status,
      running: this.running,
      queued: this.queue.length,
      processed: this.processed,
      session_total: this.sessionTotal,
      current: this.current,
      error: this.error || status.last_error || null,
    };
  }

  stop() {
    this.stopRequested = true;
  }

  kick({ force = false } = {}) {
    const scheme = this.store.difficultySettings().scheme;
    const apiKey = this.store.clistKey();
    if (scheme !== 'clist' || !apiKey) {
      if (!this.running) this.queue = [];
      return this.status();
    }
    if (this.running) {
      this.pending = true;
      this.pendingForce = this.pendingForce || !!force;
      return this.status();
    }
    const runtime = this.store.clistRuntime();
    if (!force && isFatalClistError(runtime.last_error)) return this.status();
    this.queue = this.store.clistPendingProblems({ force });
    this.processed = 0;
    this.sessionTotal = this.queue.length;
    this.current = null;
    this.error = null;
    this.stopRequested = false;
    this.pending = false;
    this.pendingForce = false;
    if (!this.queue.length) return this.status();
    this.running = true;
    void this._loop();
    return this.status();
  }

  async _loop() {
    let dirty = false;
    try {
      while (this.queue.length && !this.stopRequested) {
        if (this.store.difficultySettings().scheme !== 'clist') break;
        const apiKey = this.store.clistKey();
        if (!apiKey) break;
        const job = this.queue.shift();
        this.current = { platform: job.platform, problem_key: job.problemKey, problem_name: job.problemName };
        const proxy = this.store.proxySettings();
        try {
          const payload = await fetchClistProblemPayload(job.platform, job, apiKey, proxy);
          const picked = pickClistRating(job.platform, job, payload);
          const entry = {
            rating: picked.rating,
            checked_at: nowEpoch(),
            platform: job.platform,
            problem_key: job.problemKey,
            problem_name: job.problemName,
            problem_url: job.problemUrl,
            matched_url: picked.matched_url || null,
          };
          this.store.setClistRating(job.platform, job.problemKey, entry, false);
          this.store.setClistRuntime({ last_error: null, last_error_at: null, last_success_at: nowEpoch() }, false);
          this.error = null;
          this.processed += 1;
          dirty = true;
          if (this.processed % 10 === 0) {
            this.store.persist();
            dirty = false;
          }
        } catch (error) {
          const message = clistErrorMessage(error);
          this.error = message;
          this.store.setClistRuntime({ last_error: message, last_error_at: nowEpoch() }, true);
          this.store.logEvent('clist', `clist lookup failed: ${message}`, '', 'clist');
          break;
        }
      }
    } finally {
      if (dirty) this.store.persist();
      this.current = null;
      this.running = false;
      if (this.pending && !this.stopRequested) {
        const force = !!this.pendingForce;
        this.pending = false;
        this.pendingForce = false;
        this.kick({ force });
      }
    }
  }
}

/** 供单测使用：按平台选择 clist 查询所需的题目字段 */
export function clistProblemOf(row) {
  return {
    platform: row.platform,
    problemKey: row.problem_key,
    problemId: row.problem_id,
    problemName: row.problem_name,
    problemUrl: row.problem_url,
  };
}

export function isClistPlatform(platform) {
  return CLIST_PLATFORMS.includes(platform);
}
