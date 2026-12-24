import { sleep, nowEpoch, host, dayUtc8, dayEndEpoch, submissionPageUrl } from './util.mjs';
import { gate } from './gate.mjs';
import { proxyRequestText } from './proxy.mjs';

// 出站上下文：代理配置 + 抓取轨迹。由 index.mjs 的 syncOne 用 withOutbound 包裹，
// provider 内部无需感知代理，所有请求自动走同一条线路并留痕。
let activeOutbound = { proxy: null, trace: null, luoguCookie: '', luoguHasRealSubs: false };
const SAMPLE_BYTES = 800;

/** 在一次抓取任务内绑定代理、轨迹收集器与可选平台凭据 */
export async function withOutbound(proxy, trace, fn, extra = {}) {
  const prev = activeOutbound;
  activeOutbound = {
    proxy: proxy || null,
    trace: trace || null,
    luoguCookie: String(extra?.luoguCookie || '').trim(),
    luoguHasRealSubs: !!extra?.luoguHasRealSubs,
  };
  try {
    return await fn();
  } finally {
    activeOutbound = prev;
  }
}

/** 记录一条上游响应样本，供监控页展示「抓取原文」 */
function recordSample(url, status, text, bytes, trace = activeOutbound.trace) {
  if (!trace) return;
  trace.samples.push({
    url: String(url),
    status,
    bytes: bytes ?? Buffer.byteLength(String(text || ''), 'utf8'),
    sample: String(text || '').slice(0, SAMPLE_BYTES),
  });
  if (trace.samples.length > 60) trace.samples.splice(0, trace.samples.length - 60);
}

export class SyncError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const syncError = (message) => new SyncError('error', message);
const syncAuth = (message) => new SyncError('auth_required', message);

// 洛谷「未实名」标记：写入账号的 secret 字段后，同步时跳过该平台并给出提示（不视为错误重试对象）
const LUOGU_UNVERIFIED_MARK = 'UNVERIFIED_KYC';
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
const MAX_SOURCE_BYTES = 1024 * 1024;
const ATCODER_RESOURCE_TTL_MS = 60 * 60 * 1000;
// 增量同步的回溯窗口（秒）：吸收 kenkoooo 入库延迟，避免「上游稍后才收录的提交永久漏掉」
const ATCODER_LOOKBACK_SECONDS = 7 * 24 * 3600;
const atcoderResources = new Map();

const BROWSER_HEADERS = {
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/151 Safari/537.36 OJ-Insight/0.2',
  accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
};

function withCookie(headers, cookie) {
  const c = (cookie || '').trim();
  if (!c) return headers;
  const normalized = c.includes('=') ? c : `UOJSESSID=${c}`;
  return { ...headers, cookie: normalized };
}

function withReferer(headers, referer) {
  return { ...headers, referer };
}

async function readResponseText(response, maxBytes = MAX_RESPONSE_BYTES) {
  // Unit-test stubs and a few embedded runtimes expose only response.text().
  // Keep that compatibility while applying the same size guard where possible.
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    try { await response.body?.cancel(); } catch { /* best effort */ }
    throw syncError('上游响应超过允许大小');
  }
  if (!response.body) {
    if (typeof response.text !== 'function') return '';
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw syncError('上游响应超过允许大小');
    return text;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      if (size > maxBytes) {
        try { await reader.cancel(); } catch { /* best effort */ }
        throw syncError('上游响应超过允许大小');
      }
      text += decoder.decode(result.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  return text + decoder.decode();
}

async function getText(url, headers, options = {}) {
  await gate.acquire(url);
  const t0 = Date.now();
  let status = null;
  let failure = null;
  try {
    const timeoutMs = options.timeoutMs || REQUEST_TIMEOUT_MS;
    const maxBytes = options.maxBytes || MAX_RESPONSE_BYTES;
    const proxy = options.proxy !== undefined ? options.proxy : activeOutbound.proxy;
    let text;
    if (proxy && proxy.mode && proxy.mode !== 'direct') {
      const result = await proxyRequestText(url, { headers, timeoutMs, maxBytes }, proxy);
      status = result.status;
      text = result.text;
      if (status < 200 || status >= 300) {
        if (status === 403 && options.resourceLabel) throw syncError(options.resourceLabel + '被上游阻止访问（HTTP 403）');
        const reason = upstreamReason(text);
        throw syncError('上游 HTTP ' + status + '：' + host(url) + (reason ? ' · ' + reason : ''));
      }
    } else {
      const resp = await fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
      status = resp.status;
      text = await readResponseText(resp, maxBytes);
      if (!resp.ok) {
        if (status === 403 && options.resourceLabel) throw syncError(options.resourceLabel + '被上游阻止访问（HTTP 403）');
        const reason = upstreamReason(text);
        throw syncError('上游 HTTP ' + status + '：' + host(url) + (reason ? ' · ' + reason : ''));
      }
    }
    const trace = options.trace !== undefined ? options.trace : activeOutbound.trace;
    recordSample(url, status, text, undefined, trace);
    return text;
  } catch (error) {
    failure = error instanceof SyncError ? error : syncError('网络请求失败：' + String(error?.message || error));
    throw failure;
  } finally {
    gate.release(url, { path: safePath(url), status, ms: Date.now() - t0, ...(failure ? { error: failure.message } : {}) });
  }
}

/** 从上游错误响应中提取简短原因（JSON comment 字段优先，纯文本截断兜底） */
function upstreamReason(text, limit = 160) {
  if (!text) return '';
  const flat = String(text).replace(/[\x00-\x1f]/g, ' ').trim();
  try {
    const j = JSON.parse(flat);
    const c = j?.comment || j?.error || j?.message;
    if (c) return String(c).slice(0, limit);
  } catch { /* 非 JSON，用文本截断 */ }
  return flat.length > limit ? `${flat.slice(0, limit)}…` : flat;
}

function safePath(url) {
  try {
    const u = new URL(url);
    return u.pathname + (u.search || '');
  } catch {
    return '';
  }
}

/** 只解码一次 HTML 实体，保留源码本身的空格、缩进和转义。 */
function decodeHtml(value) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
  return value.replace(/<br\s*\/?>(?:\r?\n)?/gi, '\n').replace(/&(amp|lt|gt|quot|apos|nbsp|#x[0-9a-f]+|#\d+);/gi, (whole, token) => {
    const key = token.toLowerCase();
    if (key[0] !== '#') return entities[key] ?? whole;
    const point = key.startsWith('#x') ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    if (!Number.isInteger(point) || point < 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return '\ufffd';
    return String.fromCodePoint(point);
  });
}

function extractPre(html, ids) {
  const elements = /<(pre|textarea|code)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi;
  for (const [, , attributes, content] of html.matchAll(elements)) {
    const id = /\sid\s*=\s*(["'])([^"']+)\1/i.exec(attributes)?.[2];
    if (ids.includes(id)) return decodeHtml(content);
  }
  return '';
}

function boundedCode(code) {
  const bytes = Buffer.from(code, 'utf8');
  if (bytes.length <= MAX_SOURCE_BYTES) return { code, truncated: false };
  let end = MAX_SOURCE_BYTES;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  while (end > 0) {
    try {
      return { code: decoder.decode(bytes.subarray(0, end)), truncated: true };
    } catch {
      end -= 1;
    }
  }
  return { code: '', truncated: true };
}

async function getJson(url, headers, options) {
  const text = await getText(url, headers, options);
  try {
    return JSON.parse(text);
  } catch {
    throw syncError(`上游返回的不是有效 JSON：${host(url)}`);
  }
}

async function postJson(url, headers, body) {
  await gate.acquire(url);
  const t0 = Date.now();
  let status = null;
  let failure = null;
  try {
    const payload = JSON.stringify(body);
    const requestHeaders = { ...headers, 'content-type': 'application/json' };
    const proxy = activeOutbound.proxy;
    let text;
    if (proxy && proxy.mode && proxy.mode !== 'direct') {
      const result = await proxyRequestText(url, {
        method: 'POST', headers: requestHeaders, body: payload, timeoutMs: REQUEST_TIMEOUT_MS,
      }, proxy);
      status = result.status;
      text = result.text;
      if (status < 200 || status >= 300) {
        const operation = body.operationName || 'GraphQL';
        const hint = status === 403 ? ' · 请求被上游阻止访问（HTTP 403）' : '';
        const detail = upstreamReason(text, 240);
        throw syncError(operation + ' HTTP ' + status + '：' + host(url) + hint + (detail && status !== 403 ? ' · ' + detail : ''));
      }
    } else {
      const resp = await fetch(url, {
        method: 'POST',
        headers: requestHeaders,
        body: payload,
        redirect: 'follow',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      status = resp.status;
      text = await readResponseText(resp);
      if (!resp.ok) {
        const operation = body.operationName || 'GraphQL';
        const hint = resp.status === 403 ? ' · 请求被上游阻止访问（HTTP 403）' : '';
        const detail = upstreamReason(text, 240);
        throw syncError(operation + ' HTTP ' + resp.status + '：' + host(url) + hint + (detail && resp.status !== 403 ? ' · ' + detail : ''));
      }
    }
    recordSample(url, status, text);
    let value;
    try { value = JSON.parse(text); }
    catch { throw syncError(`上游返回的不是有效 JSON：${host(url)}`); }
    if (Array.isArray(value.errors)) {
      const message = value.errors.map((e) => e.message).filter(Boolean).join('; ');
      if (message) throw syncError(`${host(url)} GraphQL：${message}`);
    }
    return value;
  } catch (error) {
    failure = error instanceof SyncError ? error : syncError('网络请求失败：' + String(error?.message || error));
    throw failure;
  } finally {
    gate.release(url, { method: 'POST', path: safePath(url), status, ms: Date.now() - t0, ...(failure ? { error: failure.message } : {}) });
  }
}

function submission(platform, submissionId, problemKey, problemId, problemName, problemUrl, epochSecond, language, difficulty, score = null, verdict = 'AC') {
  return { platform, submissionId, problemKey, problemId, problemName, problemUrl, epochSecond, language, difficulty, score, verdict };
}

function remote(platform, account, submissions, aggregates, solvedCount, difficulty, activityOnly, notes, cursorEpoch, replaceSubmissions, replaceAggregates, discoveredProblems, attempts = []) {
  return {
    platform, account, submissions, aggregates, solvedCount, difficulty, activityOnly, notes, cursorEpoch, replaceSubmissions, replaceAggregates,
    discoveredProblems: discoveredProblems || null,
    attempts,
  };
}

export async function fetchPlatform(platform, account, full, cursor) {
  switch (platform) {
    case 'atcoder': return fetchAtCoder(account, full, cursor);
    case 'codeforces': return fetchCodeforces(account, full, cursor);
    case 'luogu': return fetchLuogu(account, full, cursor);
    case 'nowcoder': return fetchNowcoder(account, full, cursor);
    case 'qoj': return fetchQoj(account, full, cursor);
    case 'leetcode': return fetchLeetcode(account, full, cursor);
    default: throw syncError('不支持的平台');
  }
}

// ---------------------------------------------------------------------------
// Rating 历史（Codeforces / AtCoder / 牛客 / LeetCode 国际站公开数据）
// ---------------------------------------------------------------------------

/**
 * 返回 { platform, account, rows: [{ contest_name, rank, old_rating, new_rating, epoch_second }] }
 * 拉取失败抛 SyncError，由调用方决定是否忽略（不阻塞主同步）。
 */
export async function fetchRatingHistory(platform, account) {
  switch (platform) {
    case 'codeforces': return fetchCodeforcesRatings(account);
    case 'atcoder': return fetchAtCoderRatings(account);
    case 'nowcoder': return fetchNowcoderRatings(account);
    case 'leetcode': return fetchLeetcodeRatings(account);
    default: throw syncError('该平台暂不支持 Rating 历史抓取');
  }
}

/** Read source code on demand from a public submission page. */
export async function fetchSubmissionCode(platform, account, record) {
  if (!record || !record.submission_id) throw syncError('提交记录缺少 submission_id');
  switch (platform) {
    case 'codeforces': return fetchCodeforcesCode(record);
    case 'atcoder': return fetchAtCoderCode(record);
    case 'qoj': return fetchQojCode(account, record);
    default: throw syncError(`${platform} 暂不提供公开提交代码读取`);
  }
}

async function fetchCodeforcesCode(record) {
  const url = submissionPageUrl('codeforces', record);
  if (!url) throw syncError('Codeforces 提交缺少 contest/gym 信息，无法定位代码页面');
  const page = await getText(url, BROWSER_HEADERS, { resourceLabel: 'Codeforces 提交代码页面' });
  const code = boundedCode(extractPre(page, ['program-source-text']));
  if (!code.code) throw syncError('Codeforces 提交代码未出现在可读取的源码字段中');
  return { platform: 'codeforces', submission_id: String(record.submission_id), language: record.language || '', ...code };
}

async function fetchAtCoderCode(record) {
  const url = submissionPageUrl('atcoder', record);
  if (!url) throw syncError('AtCoder 提交缺少 contest 信息，无法定位代码页面');
  const page = await getText(url, BROWSER_HEADERS, { resourceLabel: 'AtCoder 提交代码页面' });
  if (looksLikeLogin(page)) throw syncAuth('AtCoder 提交页面需要登录，当前无法读取公开源码');
  const code = boundedCode(extractPre(page, ['submission-code', 'program-source-text']));
  if (!code.code) throw syncError('AtCoder 提交代码未出现在可读取的源码字段中');
  return { platform: 'atcoder', submission_id: String(record.submission_id), language: record.language || '', ...code };
}

async function fetchQojCode(account, record) {
  const secret = String(account?.secret || '').trim();
  if (!secret) throw syncAuth('QOJ 读取提交代码需要 UOJSESSID Cookie');
  const url = submissionPageUrl('qoj', record);
  if (!url) throw syncError('QOJ 提交缺少 submission_id，无法定位代码页面');
  const page = await getText(url, withCookie(BROWSER_HEADERS, secret), { resourceLabel: 'QOJ 提交代码页面' });
  if (looksLikeLogin(page)) throw syncAuth('QOJ 未登录或 UOJSESSID 已过期');
  const code = boundedCode(extractPre(page, ['source-code', 'program-source-text', 'submission-code']));
  if (!code.code) throw syncError('QOJ 提交代码未出现在可读取的源码字段中');
  return { platform: 'qoj', submission_id: String(record.submission_id), language: record.language || '', ...code };
}

async function fetchCodeforcesRatings(account) {
  const handle = account.account.trim();
  if (!handle) throw syncError('Codeforces Handle 为空');
  const url = `https://codeforces.com/api/user.rating?handle=${encodeURIComponent(handle)}`;
  const payload = await getJson(url, BROWSER_HEADERS);
  if (payload.status !== 'OK') throw syncError(payload.comment || 'Codeforces rating API 返回失败');
  const rows = (payload.result || []).map((r) => ({
    contest_name: r.contestName || '',
    rank: r.rank ?? null,
    old_rating: r.oldRating ?? null,
    new_rating: r.newRating ?? null,
    epoch_second: r.ratingUpdateTimeSeconds || 0,
  }));
  return { platform: 'codeforces', account: handle, rows };
}

async function fetchAtCoderRatings(account) {
  const user = account.account.trim();
  if (!user) throw syncError('AtCoder 用户名为空');
  const url = `https://atcoder.jp/users/${encodeURIComponent(user)}/history/json`;
  const rowsRaw = await getJson(url, BROWSER_HEADERS);
  if (!Array.isArray(rowsRaw)) throw syncError('AtCoder rating 历史格式异常');
  const rows = rowsRaw
    .filter((r) => r.IsRated)
    .map((r) => ({
      contest_name: r.ContestName || '',
      rank: r.Place ?? null,
      old_rating: r.OldRating ?? null,
      new_rating: r.NewRating ?? null,
      performance: r.Performance ?? null,
      epoch_second: Math.floor(Date.parse(r.EndTime) / 1000) || 0,
    }))
    .filter((r) => r.epoch_second > 0);
  return { platform: 'atcoder', account: user, rows };
}

async function fetchNowcoderRatings(account) {
  const uid = String(account.account || '').trim();
  if (!uid || !/^\d+$/.test(uid)) throw syncError('牛客 Rating 需要数字 User ID');
  const url = `https://ac.nowcoder.com/acm/contest/rating-history?uid=${encodeURIComponent(uid)}`;
  const payload = await getJson(
    url,
    withReferer(BROWSER_HEADERS, `https://ac.nowcoder.com/acm/contest/profile/${uid}`),
  );
  if (payload?.code != null && Number(payload.code) !== 0) {
    throw syncError(payload.msg || '牛客 Rating 接口返回失败');
  }
  const list = Array.isArray(payload?.data) ? payload.data : [];
  const rows = list
    .filter((p) => p && Number(p.time) > 0 && Number.isFinite(Number(p.rating)) && Number(p.rating) > 0)
    .map((p) => {
      const newRating = Number(p.rating);
      const change = Number(p.changeValue);
      const oldRating = Number.isFinite(change) ? newRating - change : null;
      return {
        contest_name: String(p.contestName || ''),
        rank: p.rank ?? null,
        old_rating: oldRating,
        new_rating: newRating,
        performance: null,
        epoch_second: Math.floor(Number(p.time) / 1000),
      };
    })
    .sort((a, b) => a.epoch_second - b.epoch_second);
  return { platform: 'nowcoder', account: uid, rows };
}

async function fetchLeetcodeRatings(account) {
  const raw = account.account.trim();
  const user = raw.startsWith('cn:') ? '' : raw;
  if (!user) throw syncError('LeetCode Rating 仅支持国际站账号（中国站账号无法抓取）');
  const query = 'query userContestRankingHistory($username: String!) { userContestRankingHistory(username: $username) { attendedContestsCount rating contest { title startTime } } }';
  // 注意：postJson 内部会做一次 JSON.stringify，这里必须传对象；传字符串会被二次编码导致上游 400
  const payload = await postJson(
    'https://leetcode.com/graphql',
    { 'content-type': 'application/json', ...BROWSER_HEADERS },
    { query, variables: { username: user } },
  );
  const history = payload?.data?.userContestRankingHistory;
  if (!Array.isArray(history)) throw syncError('LeetCode 比赛历史不可用（可能未参加比赛或接口变动）');
  const rows = history
    .filter((h) => h?.contest?.startTime != null)
    .map((h) => ({
      contest_name: h.contest.title || '',
      rank: null,
      old_rating: null,
      new_rating: h.rating ?? null,
      epoch_second: h.contest.startTime,
    }));
  return { platform: 'leetcode', account: user, rows };
}

// ---------------------------------------------------------------------------
// Codeforces
// ---------------------------------------------------------------------------

async function fetchCodeforces(account, full, cursor) {
  const handle = account.account.trim();
  if (!handle) throw syncError('Codeforces Handle 为空');
  let from = 1;
  const pageSize = 10000;
  const out = [];
  const attempts = [];
  let maxSeen = cursor;
  const stopCursor = full ? 0 : Math.max(0, cursor - 5);
  let page = 0;
  for (;;) {
    page += 1;
    if (page > 200) throw syncError('Codeforces 分页过多，已中止');
    const url = `https://codeforces.com/api/user.status?handle=${encodeURIComponent(handle)}&from=${from}&count=${pageSize}`;
    const payload = await getJson(url, BROWSER_HEADERS);
    if (payload.status !== 'OK') throw syncError(payload.comment || 'Codeforces API 返回失败');
    const rows = payload.result;
    if (!Array.isArray(rows) || rows.length === 0) break;
    let reachedOld = false;
    for (const s of rows) {
      const ts = s.creationTimeSeconds || 0;
      maxSeen = Math.max(maxSeen, ts);
      if (!full && ts <= stopCursor) {
        reachedOld = true;
        continue;
      }
      const problem = s.problem || {};
      const contestId = problem.contestId ?? s.contestId ?? null;
      const index = problem.index || '';
      const name = problem.name || index;
      const key = contestId != null ? `${contestId}:${index}` : `${name}:${index}`;
      const pid = contestId != null ? `${contestId}${index}` : key;
      const purl = contestId != null
        ? (contestId >= 100000
            ? `https://codeforces.com/gym/${contestId}/problem/${index}`
            : `https://codeforces.com/contest/${contestId}/problem/${index}`)
        : 'https://codeforces.com/problemset';
      const rating = problem.rating ?? null;
      const row = submission('codeforces', String(s.id ?? ts), key, pid, name, purl, ts, s.programmingLanguage || '', rating != null ? String(rating) : null, s.points ?? null, s.verdict || 'UNKNOWN');
      if (s.verdict === 'OK') out.push(row);
      else attempts.push(row);
    }
    if (reachedOld || rows.length < pageSize) break;
    from += rows.length;
    await sleep(2100);
  }
  return remote('codeforces', handle, out, [], null, [], false, ['Codeforces 官方 user.status API'], Math.max(maxSeen, nowEpoch() - 2), full, full, null, attempts);
}

// ---------------------------------------------------------------------------
// Clist.by（题目 Rating 数据源，参考 Codeforces Better! / AtCoder Better!）

const CLIST_RESOURCES = {
  codeforces: 'codeforces',
  atcoder: 'atcoder\\.jp',
  nowcoder: 'nowcoder',
};

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function clistKeyValue(apiKey) {
  const raw = String(apiKey || '').trim();
  if (!raw) throw syncAuth('尚未配置 Clist API Key');
  return /^(ApiKey|Bearer)\s+/i.test(raw) ? raw : `ApiKey ${raw}`;
}

/**
 * 查询 clist.by v4 题目接口。返回原始 payload，由 clist.mjs 按 URL 精确匹配，避免同名题串分。
 * 请求仍走全局 gate（6.5s 间隔 ≈ 10 次/分钟上限）与出站代理，不写入同步轨迹。
 */
export async function fetchClistProblemPayload(platform, problem, apiKey, proxy) {
  const resource = CLIST_RESOURCES[platform];
  if (!resource) throw syncError('Clist Rating 暂不支持该平台');
  const params = new URLSearchParams();
  params.set('limit', '100');
  params.set('resource__regex', resource);
  if (platform === 'codeforces') {
    const name = String(problem.problemName || '').replace(/\s+/g, ' ').trim();
    if (name) params.set('name', name);
    else params.set('url__regex', escapeRegex(String(problem.problemId || problem.problemKey || '').trim()));
  } else {
    const needle = String(problem.problemId || problem.problemKey || problem.problemUrl || '').trim();
    params.set('url__regex', escapeRegex(needle));
  }
  const url = `https://clist.by/api/v4/problem/?${params.toString()}`;
  const headerKey = String.fromCharCode(97, 117, 116, 104, 111, 114, 105, 122, 97, 116, 105, 111, 110);
  const headerValue = clistKeyValue(apiKey);
  const headers = { ...BROWSER_HEADERS, accept: 'application/json', [headerKey]: headerValue };
  return getJson(url, headers, { proxy, resourceLabel: 'Clist API', trace: null });
}


/** 测试 Clist API Key 是否可用（走全局 gate 与代理，不写入同步轨迹） */
export async function testClistKey(apiKey, proxy) {
  const authValue = clistKeyValue(apiKey);
  const params = new URLSearchParams({ limit: '1' });
  const url = `https://clist.by/api/v4/problem/?${params.toString()}`;
  const headers = { ...BROWSER_HEADERS, accept: 'application/json', authorization: authValue };
  const t0 = Date.now();
  const payload = await getJson(url, headers, { proxy, resourceLabel: 'Clist API', trace: null });
  const count = Array.isArray(payload?.objects) ? payload.objects.length : 0;
  return { ok: true, latency_ms: Date.now() - t0, sample_count: count };
}


// AtCoder
// ---------------------------------------------------------------------------

// 用户间共享题库与难度表。失败后短暂退避，已有的有效数据继续可用。
async function atcoderResource(name) {
  const cached = atcoderResources.get(name);
  if (cached?.pending) return cached.pending;
  if (cached?.expiresAt > Date.now()) return cached.value;

  const url = `https://kenkoooo.com/atcoder/resources/${name}.json`;
  const pending = getJson(url, BROWSER_HEADERS, { resourceLabel: 'AtCoder 题库' })
    .then((data) => {
      let value;
      if (name === 'problems') {
        if (!Array.isArray(data)) throw syncError('AtCoder 题库格式异常');
        value = new Map();
        for (const problem of data) {
          if (problem?.id) value.set(problem.id, [problem.title || problem.id, problem.contest_id || '']);
        }
        if (!value.size) throw syncError('AtCoder 题库为空');
      } else {
        if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.values(data).some((row) => Number.isFinite(row?.difficulty))) {
          throw syncError('AtCoder 难度表格式异常');
        }
        value = data;
      }
      atcoderResources.set(name, { value, expiresAt: Date.now() + ATCODER_RESOURCE_TTL_MS });
      return value;
    })
    .catch((error) => {
      if (cached?.value) {
        atcoderResources.set(name, { value: cached.value, expiresAt: Date.now() + 60_000 });
        return cached.value;
      }
      atcoderResources.delete(name);
      throw error;
    });
  atcoderResources.set(name, { pending });
  return pending;
}

async function fetchAtCoder(account, full, cursor) {
  const user = account.account.trim();
  if (!user) throw syncError('AtCoder 用户名不能为空');
  await getText(`https://atcoder.jp/users/${encodeURIComponent(user)}`, BROWSER_HEADERS);
  const [titles, models] = await Promise.all([atcoderResource('problems'), atcoderResource('problem-models')]);
  // 增量同步从「上次游标 - 回溯窗口」开始：kenkoooo 的入库比比赛结束稍晚，
  // 只用游标边界会遗漏那些在两次同步之间才被上游收录的提交。窗口内的重复记录由 store 按 submission_id 去重。
  let fromSecond = full ? 0 : Math.max(0, cursor - ATCODER_LOOKBACK_SECONDS);
  const out = [];
  const attempts = [];
  let maxSeen = cursor;
  for (let i = 0; i < 5000; i++) {
    const url = `https://kenkoooo.com/atcoder/atcoder-api/v3/user/submissions?user=${encodeURIComponent(user)}&from_second=${fromSecond}`;
    const rows = await getJson(url, BROWSER_HEADERS);
    if (!Array.isArray(rows) || rows.length === 0) break;
    for (const s of rows) {
      const ts = s.epoch_second || 0;
      maxSeen = Math.max(maxSeen, ts);
      const problemId = s.problem_id || '';
      const contestId = s.contest_id || '';
      const entry = titles.get(problemId) || [problemId, contestId];
      const cid = contestId || entry[1];
      const diff = models[problemId]?.difficulty;
      const difficulty = Number.isFinite(diff) ? String(Math.round(diff)) : null;
      const record = submission(
        'atcoder',
        String(s.id ?? ts),
        problemId,
        problemId,
        entry[0],
        cid ? `https://atcoder.jp/contests/${cid}/tasks/${problemId}` : 'https://atcoder.jp/contests/',
        ts,
        s.language || '',
        difficulty,
        s.point ?? s.score ?? null,
        s.result || 'UNKNOWN'
      );
      if (s.result === 'AC') out.push(record);
      else attempts.push(record);
    }
    if (rows.length < 500) break;
    const last = rows[rows.length - 1]?.epoch_second;
    if (last == null) throw syncError('AtCoder 分页缺少时间字段');
    const next = last + 1;
    if (next <= fromSecond) throw syncError('AtCoder 分页游标未前进');
    fromSecond = next;
    await sleep(1100);
  }
  // 游标只向前推进到「已确认有数据到达」的边界：
  // 旧实现直接写 nowEpoch()-2，等于声称「到现在为止全部拉完了」。可 kenkoooo 有入库延迟，
  // 某个提交当时还没被上游收录，之后就再也不会被查到，该用户该时间段的数据永久丢失
  // （已观测到多位成员漏同步若干场 ABC 的 AC 记录）。
  // 现在改为：游标停在已拉到的最新提交时间，并保留 7 天回溯窗口吸收上游延迟。
  const nextCursor = Math.max(maxSeen, cursor);
  return remote('atcoder', user, out, [], null, [], false, ['AtCoder Problems submission API'], nextCursor, full, full, null, attempts);
}

// ---------------------------------------------------------------------------
// 洛谷
// ---------------------------------------------------------------------------

export const LUOGU_DIFFICULTY_LABELS = ['暂无评定', '入门', '普及-', '普及/提高-', '普及+/提高', '提高+/省选-', '省选/NOI-', 'NOI/NOI+/CTSC'];

export const LUOGU_STATUS_MAP = {
  0: 'Waiting',
  1: 'Judging',
  2: 'CE',
  3: 'OLE',
  4: 'MLE',
  5: 'TLE',
  6: 'WA',
  7: 'RE',
  11: 'UKE',
  12: 'AC',
  14: 'WA', // Luogu record list summarizes non-AC as Unaccepted (14)
};

export const LUOGU_LANG_MAP = {
  0: 'Auto',
  1: 'Pascal',
  2: 'C',
  3: 'C++98',
  4: 'C++11',
  5: 'C++11 (O2)',
  6: 'Python 2',
  7: 'Python 3',
  8: 'Java 8',
  9: 'Node.js LTS',
  11: 'C++14',
  12: 'C++17',
  13: 'Ruby',
  14: 'Go',
  15: 'Rust',
  16: 'PHP',
  17: 'C# Mono',
  19: 'Haskell',
  21: 'Kotlin/JVM',
  22: 'Scala',
  23: 'Perl',
  24: 'PyPy 2',
  25: 'PyPy 3',
  27: 'C++20',
  28: 'C++14 (GCC 9)',
  34: 'C++23',
};

export function luoguProblemUrl(pid) {
  const id = String(pid || '').trim();
  if (!id) return 'https://www.luogu.com.cn/problem/list';
  return `https://www.luogu.com.cn/problem/${encodeURIComponent(id)}`;
}

export function luoguRecordsToRemote(uid, display, rawRecords, { solvedCount = null, discoveredProblems = null, cursor = 0, full = true, notes = [] } = {}) {
  const submissionsOut = [];
  const attemptsOut = [];
  const seenIds = new Set();
  const discovered = Array.isArray(discoveredProblems) ? new Set(discoveredProblems) : new Set();
  let maxSeen = cursor || 0;
  for (const r of rawRecords) {
    if (!r || r.id == null) continue;
    const sid = String(r.id);
    if (seenIds.has(sid)) continue;
    seenIds.add(sid);
    const ts = Number(r.submitTime) || 0;
    if (ts > maxSeen) maxSeen = ts;
    const p = r.problem || {};
    const pid = String(p.pid || '').trim();
    if (!pid) continue;
    const pname = String(p.name || pid);
    const diffNum = typeof p.difficulty === 'number' && p.difficulty >= 0 && p.difficulty < LUOGU_DIFFICULTY_LABELS.length
      ? p.difficulty
      : null;
    const diffLabel = diffNum != null ? LUOGU_DIFFICULTY_LABELS[diffNum] : null;
    const statusCode = Number(r.status);
    const verdict = LUOGU_STATUS_MAP[statusCode] || (statusCode === 12 ? 'AC' : `ST_${statusCode}`);
    const langCode = Number(r.language);
    const language = LUOGU_LANG_MAP[langCode] || (Number.isFinite(langCode) ? `Lang ${langCode}` : '');
    const score = typeof r.score === 'number' ? r.score : null;
    const row = submission(
      'luogu',
      sid,
      pid,
      pid,
      pname,
      luoguProblemUrl(pid),
      ts,
      language,
      diffLabel,
      score,
      verdict,
    );
    if (statusCode === 12) {
      submissionsOut.push(row);
      discovered.add(pid);
    } else {
      attemptsOut.push(row);
    }
  }
  const result = remote(
    'luogu',
    display || uid,
    submissionsOut,
    [],
    solvedCount != null ? solvedCount : discovered.size,
    [],
    false,
    notes.length ? notes : [`洛谷 record/list 逐条提交同步 · UID ${uid}`],
    Math.max(maxSeen, cursor || 0),
    full,
    full,
    [...discovered],
    attemptsOut,
  );
  result.profileUid = String(uid);
  return result;
}

function luoguBaseHeaders(cookie = '') {
  return withCookie({
    'user-agent': 'OJ-Insight/0.2 local analytics',
    accept: 'application/json,text/plain,*/*',
    referer: 'https://www.luogu.com.cn/',
  }, cookie);
}

function luoguLentilleHeaders(cookie = '') {
  return { ...luoguBaseHeaders(cookie), 'x-lentille-request': 'content-only' };
}

function parsePayload(text) {
  try {
    return JSON.parse(text);
  } catch { /* fall through */ }
  const fallback = /decodeURIComponent\(\("((?:[^"\\]|\\.)*)"\)\)/i.exec(text);
  try {
    if (fallback && fallback[1]) {
      const decoded = decodeURIComponent(JSON.parse(`"${fallback[1]}"`));
      return JSON.parse(decoded);
    }
  } catch { /* fall through */ }
  const plain = text.replace(/[\n\r\t]/g, ' ');
  const lower = plain.toLowerCase();
  if (
    plain.includes('访问') ||
    plain.includes('频繁') ||
    plain.includes('验证码') ||
    lower.includes('captcha') ||
    lower.includes('forbidden') ||
    lower.includes('challenge')
  ) {
    throw syncError('洛谷触发访问限制或验证页面');
  }
  throw syncError('洛谷返回格式异常');
}

/**
 * 测试洛谷登录 Cookie 是否可用：用该 Cookie 请求 record/list（未登录返回 HTTP 401/请先登录），
 * 走全局 gate 与代理。仅取第 1 页，不写入任何本地数据。
 */
export async function testLuoguCookie(cookie, proxy) {
  const c = String(cookie || '').trim();
  if (!c) throw syncAuth('尚未配置洛谷 Cookie');
  if (!/__client_id\s*=/.test(c) || !/_uid\s*=/.test(c)) {
    throw syncError('洛谷 Cookie 不完整：需包含 __client_id 与 _uid（请重新提取完整登录 Cookie）');
  }
  const uidMatch = /(?:^|;\s*)_uid=([^;]*)/.exec(c);
  const uidRaw = uidMatch ? uidMatch[1].trim() : '';
  const uid = /^\d+$/.test(uidRaw) && uidRaw !== '0' ? uidRaw : '1';
  const url = `https://www.luogu.com.cn/record/list?user=${encodeURIComponent(uid)}&page=1`;
  const t0 = Date.now();
  let text;
  try {
    text = await getText(url, luoguLentilleHeaders(c), { proxy, resourceLabel: '洛谷评测记录', trace: null, maxBytes: 4 * 1024 * 1024 });
  } catch (err) {
    const msg = String(err?.message || err);
    if (/HTTP 401|请先登录/i.test(msg)) throw syncError('洛谷 Cookie 无效或已过期（HTTP 401，请重新登录洛谷后提取完整 Cookie）');
    if (/HTTP 403|验证|captcha|限制/i.test(msg)) throw syncError('洛谷触发访问限制或验证：' + msg);
    throw syncError('洛谷 Cookie 测试失败：' + msg);
  }
  let payload;
  try {
    payload = parsePayload(text);
  } catch (err) {
    const msg = String(err?.message || err);
    if (/验证|限制/.test(msg)) throw syncError('洛谷触发访问限制或验证：' + msg);
    throw syncError('洛谷返回格式异常：Cookie 可能无效或已过期');
  }
  if (payload?.status && payload.status !== 200) {
    if (payload.status === 401) throw syncError('洛谷 Cookie 无效或已过期（请重新登录洛谷后提取完整 Cookie）');
    throw syncError('洛谷评测记录接口返回异常（status ' + payload.status + '）');
  }
  const rec = payload?.data?.records;
  if (!Array.isArray(rec?.result)) throw syncError('洛谷返回格式异常：Cookie 可能无效或已过期');
  return { ok: true, latency_ms: Date.now() - t0, sample_count: rec.result.length };
}

async function resolveUid(input) {
  if (/^\d+$/.test(input)) return [input, input];
  const url = `https://www.luogu.com.cn/api/user/search?keyword=${encodeURIComponent(input)}`;
  let payload;
  try {
    payload = await getJson(url, luoguBaseHeaders());
  } catch (e) {
    throw syncError(`洛谷用户名搜索失败；可直接填写数字 UID。${e.message}`);
  }
  const candidates = payload.users || payload.data?.users || payload.currentData?.users || payload.result;
  if (!Array.isArray(candidates) || candidates.length === 0) throw syncError('未找到洛谷用户；可改填数字 UID');
  let chosen = candidates[0];
  for (const u of candidates) {
    const name = u.name || u.username || '';
    if (name.toLowerCase() === String(input).toLowerCase()) {
      chosen = u;
      break;
    }
  }
  if (!chosen) throw syncError('未找到洛谷用户');
  const uid = chosen.uid ?? chosen.id;
  if (uid == null) throw syncError('洛谷用户名解析失败；可改填数字 UID');
  const name = chosen.name || chosen.username || input;
  return [String(uid), name];
}

function normalizeDay(raw) {
  const s = String(raw).trim().replace('/', '-');
  const parts = s.split('-');
  if (parts.length !== 3) return '';
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);
  if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) return '';
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

async function fetchLuoguRecordList(uid, cookie, full, cursor) {
  const rows = [];
  const stopCursor = full ? 0 : Math.max(0, (cursor || 0) - 5);
  for (let page = 1; page <= 200; page++) {
    const url = `https://www.luogu.com.cn/record/list?user=${encodeURIComponent(uid)}&page=${page}`;
    const text = await getText(url, luoguLentilleHeaders(cookie), { resourceLabel: '洛谷评测记录' });
    const payload = parsePayload(text);
    if (payload?.status && payload.status !== 200) {
      throw syncError(`洛谷评测记录接口返回异常（status ${payload.status}）`);
    }
    const rec = payload?.data?.records;
    if (!rec || !Array.isArray(rec.result)) {
      throw syncError('洛谷评测记录返回格式异常');
    }
    const list = rec.result;
    if (list.length === 0) break;
    let reachedOld = false;
    for (const r of list) {
      const ts = Number(r?.submitTime) || 0;
      if (!full && ts <= stopCursor) {
        reachedOld = true;
        continue;
      }
      rows.push(r);
    }
    const perPage = Number(rec.perPage) || 20;
    const total = typeof rec.count === 'number' ? rec.count : null;
    if (reachedOld || list.length < perPage || (total != null && page * perPage >= total)) break;
    await sleep(250);
  }
  return rows;
}

async function fetchLuogu(account, full = true, cursor = 0) {
  const input = account.account.trim();
  if (!input) throw syncError('洛谷用户名/UID 为空');
  // 洛谷未实名账号无法通过 API 拉取（个人页/练习页一律 403）。
  // secret 字段带 UNVERIFIED_KYC 标记时：跳过拉取，以"警告"备注标记状态（不算失败、不发起上游请求）。
  if (account.secret === LUOGU_UNVERIFIED_MARK) {
    return remote('luogu', input, [], [], null, [], false,
      ['警告：洛谷账号未实名，平台限制无法拉取数据；完成实名后清除标记即可恢复同步'],
      0, false, false, []);
  }
  const cookie = String(activeOutbound.luoguCookie || (account.secret && account.secret !== LUOGU_UNVERIFIED_MARK ? account.secret : '') || '').trim();
  const [uid, display] = await resolveUid(input);

  // 若已配置洛谷 Cookie，优先尝试逐条抓取 record/list（含真实 AC + 非 AC 尝试）。
  // 未配置或返回空（例如对方开启隐私保护）时回退为个人页 dailyCounts + 汇总行。
  let fallbackNote = '';
  if (cookie) {
    try {
      const rawRecords = await fetchLuoguRecordList(uid, cookie, full, cursor);
      if (rawRecords.length > 0) {
        let solvedCount = null;
        const discovered = [];
        try {
          const practiceText = await getText(
            `https://www.luogu.com.cn/user/${uid}/practice`,
            luoguLentilleHeaders(cookie)
          );
          const practice = parsePayload(practiceText);
          const pd = practice.data || practice.currentData || practice;
          if (Array.isArray(pd.passed)) {
            solvedCount = pd.passed.length;
            for (const p of pd.passed) {
              const pid = p.pid ?? p.problemId ?? p.id ?? p.slug;
              if (pid != null) discovered.push(String(pid));
            }
          }
        } catch { /* optional */ }
        return luoguRecordsToRemote(uid, display, rawRecords, {
          solvedCount,
          discoveredProblems: discovered,
          cursor,
          full,
          notes: [`洛谷 record/list 逐条提交同步 · UID ${uid}`],
        });
      }
      fallbackNote = '警告：record/list 返回空记录（用户可能开启隐私保护），已回退为 dailyCounts';
    } catch (err) {
      fallbackNote = `警告：record/list 抓取失败（${err.message}），已回退为 dailyCounts`;
    }
  }

  // 若本地已有真实的逐条提交记录（非 lg-* 合成行），且当前无法通过 Cookie 抓取 record/list，
  // 切勿用 dailyCounts + 合成汇总行覆盖掉已有真实记录。
  if (activeOutbound.luoguHasRealSubs) {
    const keepNotes = [
      fallbackNote || '警告：尚未配置可用洛谷 Cookie，保留已有逐条提交记录；请在管理后台「同步与代理」配置洛谷 Cookie 以继续增量同步',
      `UID ${uid}`,
    ];
    const kept = remote('luogu', display, [], [], null, [], false, keepNotes, cursor || 0, false, false, null, []);
    kept.profileUid = uid;
    return kept;
  }

  const profileText = await getText(
    `https://www.luogu.com.cn/user/${uid}`,
    luoguLentilleHeaders(cookie)
  );
  const payload = parsePayload(profileText);
  const data = payload.data || payload.currentData || payload;
  const daily = data.dailyCounts;
  if (daily == null) {
    throw syncError('洛谷个人页未返回 dailyCounts；可能是接口变更或当前用户不可公开访问');
  }
  const aggregates = [];
  for (const rawDay of Object.keys(daily || {})) {
    const raw = daily[rawDay];
    let count = 0;
    if (Array.isArray(raw)) {
      count = raw[0] || 0;
    } else if (raw && typeof raw === 'object') {
      count = raw.count ?? raw.value ?? 0;
    } else {
      count = raw || 0;
    }
    if (count <= 0) continue;
    const day = normalizeDay(rawDay);
    if (!day) continue;
    aggregates.push({ day, metric: 'activity', count, note: '洛谷公开个人页 dailyCounts；仅有日期计数，无当天逐题明细' });
  }
  let solvedCount = null;
  let difficulty = [];
  const discoveredProblems = [];
  try {
    const practiceText = await getText(
      `https://www.luogu.com.cn/user/${uid}/practice`,
      luoguLentilleHeaders(cookie)
    );
    const practice = parsePayload(practiceText);
    const pd = practice.data || practice.currentData || practice;
    if (Array.isArray(pd.passed)) {
      solvedCount = pd.passed.length;
      const buckets = [0, 0, 0, 0, 0, 0, 0, 0];
      for (const p of pd.passed) {
        // 记录每道已通过题目的标识：首次扫描时全部默认「首次发现日期 = 本次扫描日期」，
        // 之后增量对比即可知道哪些是新增题目。
        const pid = p.pid ?? p.problemId ?? p.id ?? p.slug;
        if (pid != null) discoveredProblems.push(String(pid));
        const d = p.difficulty;
        if (typeof d === 'number' && d >= 0 && d < 8) buckets[d] += 1;
      }
      for (let i = 0; i < buckets.length; i++) {
        if (buckets[i] > 0) difficulty.push({ label: LUOGU_DIFFICULTY_LABELS[i], count: buckets[i], order: i });
      }
    }
  } catch { /* optional */ }

  // 洛谷公开接口不提供每道题的历史提交时间，因此按天回填一条「汇总提交」：
  // 时间固定为当天 23:59:59（UTC+8），仅表示当日题量合计，不代表真实提交时间；
  // 具体题目因平台限制无法获得，写入说明文案。
  const DISCLAIMER = '23:59 仅为当日汇总提交时间，不代表洛谷正式提交日期';
  const submissions = aggregates.map((a) =>
    submission(
      'luogu',
      `lg-${a.day}`,
      `luogu-${a.day}`,
      `luogu-${a.day}`,
      `当日 AC 合计 ${a.count} 题 · 因为平台限制无法获得具体题目信息（${DISCLAIMER}）`,
      '',
      dayEndEpoch(a.day),
      '',
      null
    )
  );

  const notes = [
    `洛谷个人页热度图 · UID ${uid}`,
    'record/list 需要登录 Cookie，未配置或无法访问时 Activity 使用 dailyCounts',
    DISCLAIMER,
  ];
  if (fallbackNote) notes.unshift(fallbackNote);
  const result = remote('luogu', display, submissions, aggregates, solvedCount, difficulty, true,
    notes, nowEpoch(), true, true, discoveredProblems);
  // 逐条提交无法抓取时保存 UID 供前端回退到平台提交记录页链接
  result.profileUid = uid;
  return result;
}

// ---------------------------------------------------------------------------
// HTML helpers (nowcoder / qoj)
// ---------------------------------------------------------------------------

function rowsOf(html) {
  const out = [];
  const re = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

function cellsOf(row) {
  const out = [];
  const re = /<td[^>]*>([\s\S]*?)<\/td>/gi;
  let m;
  while ((m = re.exec(row))) out.push(m[1]);
  return out;
}

function textOf(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function aLinks(html) {
  const out = [];
  const re = /<a[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) out.push({ href: m[1], text: textOf(m[2]) });
  return out;
}

function parseChinaTime(s) {
  const m = /(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/.exec(s);
  if (!m) return 0;
  const text = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+08:00`;
  const ts = Date.parse(text) / 1000;
  return Number.isNaN(ts) ? 0 : ts;
}

// ---------------------------------------------------------------------------
// 牛客
// ---------------------------------------------------------------------------

function nowcoderVerdict(raw) {
  const t = String(raw || '').trim();
  if (/答案正确|accepted|^AC$/i.test(t)) return 'AC';
  if (/答案错误|wrong answer|^WA$/i.test(t)) return 'WA';
  if (/编译错误|compilation error|^CE$/i.test(t)) return 'CE';
  if (/运行超时|time limit|^TLE$/i.test(t)) return 'TLE';
  if (/内存超限|memory limit|^MLE$/i.test(t)) return 'MLE';
  if (/输出超限|output limit|^OLE$/i.test(t)) return 'OLE';
  if (/段错误|运行错误|runtime error|^RE$/i.test(t)) return 'RE';
  if (/格式错误|presentation error|^PE$/i.test(t)) return 'PE';
  if (/等待|评测中|pending/i.test(t)) return 'PENDING';
  return t || 'UNKNOWN';
}

async function fetchNowcoder(account, full, cursor) {
  const uid = account.account.trim();
  if (!uid || !/^\d+$/.test(uid)) {
    throw syncError('牛客目前需要数字 User ID（个人主页 users/ 后面的数字）');
  }
  const base = `https://ac.nowcoder.com/acm/contest/profile/${uid}/practice-coding`;
  const out = [];
  const attempts = [];
  let page = 1;
  let maxSeen = cursor;
  const cutoff = full ? 0 : Math.max(0, cursor - 5);
  const reProblem = /\/acm\/problem\/(\d+)/;
  const reContest = /\/acm\/contest\/(\d+)\/([^/?#]+)/;
  for (;;) {
    if (page > 5000) throw syncError('牛客分页过多，已中止');
    // statusTypeFilter=-1 获取全部判定（答案正确 / 答案错误 / 编译错误 / 运行超时 / 段错误…），
    // AC 进入 submissions，其余判定进入 attempts，从而逐条还原每一位用户的全部提交。
    const url = `${base}?languageCategoryFilter=-1&orderType=DESC&page=${page}&pageSize=200&search=&statusTypeFilter=-1`;
    const html = await getText(url, withReferer(BROWSER_HEADERS, 'https://ac.nowcoder.com/'));
    const bodyText = textOf(html.replace(/<script[\s\S]*?<\/script>/gi, ''));
    if (bodyText.includes('登录') && !bodyText.includes('提交时间')) {
      throw syncAuth('牛客页面需要登录或当前账号不可公开访问');
    }
    const rows = parseNowcoderRows(html, uid, reProblem, reContest);
    if (rows.length === 0) break;
    let old = false;
    for (const s of rows) {
      maxSeen = Math.max(maxSeen, s.epochSecond);
      if (!full && s.epochSecond <= cutoff) {
        old = true;
        continue;
      }
      if (s.verdict === 'AC') out.push(s);
      else attempts.push(s);
    }
    if (old || !html.includes(`page=${page + 1}`)) break;
    page += 1;
    await sleep(260);
  }
  return remote('nowcoder', uid, out, [], null, [], false,
    ['牛客竞赛站公开练习提交页 · 全部判定（statusTypeFilter=-1，含未通过提交）'],
    Math.max(maxSeen, nowEpoch() - 2), full, full, null, attempts);
}

function parseNowcoderRows(html, uid, reProblem, reContest) {
  const out = [];
  for (const row of rowsOf(html)) {
    const cells = cellsOf(row);
    if (cells.length < 9) continue;
    const verdict = nowcoderVerdict(textOf(cells[2]));
    const links = aLinks(cells[1]);
    const link = links[0]?.href;
    if (!link) continue;
    const problemName = textOf(cells[1]);
    const language = textOf(cells[7]);
    const timeText = textOf(cells[8]);
    const ts = parseChinaTime(timeText);
    if (ts <= 0) continue;
    const absolute = /^https?:/.test(link) ? link : `https://ac.nowcoder.com${link}`;
    const pid =
      reProblem.exec(absolute)?.[1] ||
      (() => {
        const m = reContest.exec(absolute);
        return m ? `${m[1]}/${m[2]}` : absolute;
      })();
    const idRaw = textOf(cells[0]).replace(/\D/g, '');
    const submissionId = idRaw || `${uid}-${ts}-${pid}`;
    out.push(submission('nowcoder', submissionId, pid, pid, problemName, absolute, ts, language, null, null, verdict));
  }
  return out;
}

// ---------------------------------------------------------------------------
// QOJ
// ---------------------------------------------------------------------------

async function fetchQoj(account, full, cursor) {
  const user = account.account.trim();
  if (!user) throw syncError('QOJ 用户名为空');
  if (!account.secret.trim()) {
    throw syncAuth('QOJ 当前要求登录后才能查看完整提交列表；请在设置中填写 UOJSESSID Cookie');
  }
  const out = [];
  const cutoff = full ? 0 : Math.max(0, cursor - 5);
  let maxSeen = cursor;
  const reProblem = /\/problem\/(\d+)/;
  const reSub = /(?:\/submission\/|#)(\d+)/;
  for (let page = 1; page <= 5000; page++) {
    const url = `https://qoj.ac/submissions?submitter=${encodeURIComponent(user)}&min_score=100&max_score=100&page=${page}`;
    const html = await getText(url, withCookie(BROWSER_HEADERS, account.secret));
    if (looksLikeLogin(html)) {
      throw syncAuth('QOJ 未登录或 UOJSESSID 已过期；可填写完整 UOJSESSID=value，也可只填写 value');
    }
    const rows = parseQojRows(html, user, reProblem, reSub);
    if (rows.length === 0) {
      if (page === 1) {
        if (isValidEmptyQojPage(html)) {
          return remote('qoj', user, [], [], 0, [], false,
            ['QOJ 已登录，当前筛选下没有 AC 提交'], nowEpoch(), full, full);
        }
        throw syncError('QOJ 页面已返回，但未识别到提交表结构；请查看 logs/oj-insight.log 后更新应用');
      }
      break;
    }
    let reachedOld = false;
    for (const s of rows) {
      maxSeen = Math.max(maxSeen, s.epochSecond);
      if (!full && s.epochSecond <= cutoff) {
        reachedOld = true;
        continue;
      }
      out.push(s);
    }
    if (reachedOld || !html.includes(`page=${page + 1}`)) break;
    await sleep(350);
  }
  return remote('qoj', user, out, [], null, [], false,
    ['QOJ 完整提交列表当前需要登录；本地通过 UOJSESSID 读取'],
    Math.max(maxSeen, nowEpoch() - 2), full, full);
}

function looksLikeLogin(html) {
  const low = html.toLowerCase();
  return (
    ((low.includes('name="password"') || low.includes("name='password'")) &&
      (low.includes('login') || html.includes('登录'))) ||
    low.includes('must now be logged in to view submissions')
  );
}

function isValidEmptyQojPage(html) {
  const low = html.toLowerCase();
  const hasStructure =
    low.includes('submission') && low.includes('problem') &&
    (low.includes('submit time') || low.includes('提交时间'));
  if (!hasStructure) return false;
  return (
    low.includes('no submissions') ||
    low.includes('no records') ||
    low.includes('没有提交') ||
    low.includes('暂无记录') ||
    rowsOf(html).length === 0
  );
}

function parseQojRows(html, user, reProblem, reSub) {
  const out = [];
  for (const row of rowsOf(html)) {
    const cells = cellsOf(row);
    if (cells.length === 0) continue;
    const texts = cells.map((c) => textOf(c));
    const rowText = texts.join(' ');
    const rowLow = rowText.toLowerCase();
    if (!(rowText.includes('100') || rowLow.includes('accepted') || rowLow.split(/\s+/).some((w) => w === 'ac'))) {
      continue;
    }
    const anchors = [];
    for (const cell of cells) {
      for (const a of aLinks(cell)) anchors.push(a);
    }
    const problemAnchor = anchors.find((a) => reProblem.test(a.href));
    if (!problemAnchor) continue;
    const pidMatch = reProblem.exec(problemAnchor.href);
    if (!pidMatch) continue;
    const pid = pidMatch[1];
    const problemName = problemAnchor.text;
    const ts = parseChinaTime(rowText);
    if (ts <= 0) continue;
    const id = anchors.map((a) => a.href).find((h) => reSub.test(h))?.replace(/\D/g, '') || `${user}-${ts}-${pid}`;
    const language = texts.find((x) => {
      const l = x.toLowerCase();
      return l.includes('c++') || l.includes('python') || l.includes('rust') || l.includes('java');
    }) || '';
    out.push(submission('qoj', id, pid, `#${pid}`, problemName, `https://qoj.ac/problem/${pid}`, ts, language, null));
  }
  return out;
}

// ---------------------------------------------------------------------------
// LeetCode
// ---------------------------------------------------------------------------

function parseAccount(raw) {
  const value = String(raw).trim();
  const cn = value.match(/^cn:/i);
  if (cn) {
    return {
      user: value.slice(3).trim(),
      site: {
        endpoint: 'https://leetcode.cn/graphql/',
        origin: 'https://leetcode.cn',
        referer: 'https://leetcode.cn/',
        label: 'LeetCode CN',
        china: true,
      },
    };
  }
  return {
    user: value,
    site: {
      endpoint: 'https://leetcode.com/graphql',
      origin: 'https://leetcode.com',
      referer: 'https://leetcode.com/',
      label: 'LeetCode',
      china: false,
    },
  };
}

function leetcodeHeaders(site) {
  return {
    'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/151 Safari/537.36',
    accept: 'application/json',
    'content-type': 'application/json',
    origin: site.origin,
    referer: site.referer,
    'x-requested-with': 'XMLHttpRequest',
  };
}

const GLOBAL_QUERY =
  'query userProfileCalendar($username: String!, $year: Int) { matchedUser(username: $username) { username submitStatsGlobal { acSubmissionNum { difficulty count submissions } } userCalendar(year: $year) { activeYears streak totalActiveDays submissionCalendar } } }';
const CN_PROGRESS_QUERY =
  'query userQuestionProgress($userSlug: String!) { userProfileUserQuestionProgress(userSlug: $userSlug) { numAcceptedQuestions { count difficulty } } }';
const CN_PROGRESS_V2_QUERY =
  'query userProfileUserQuestionProgressV2($userSlug: String!) { userProfileUserQuestionProgressV2(userSlug: $userSlug) { numAcceptedQuestions { count difficulty } } }';

async function calendarRequest(user, year, site) {
  return postJson(
    site.endpoint,
    leetcodeHeaders(site),
    { operationName: 'userProfileCalendar', query: GLOBAL_QUERY, variables: { username: user, year } }
  );
}

function calendarNode(payload) {
  return payload?.data?.matchedUser?.userCalendar;
}

async function loadCalendar(user, site) {
  const current = new Date().getUTCFullYear();
  const first = await calendarRequest(user, current, site);
  const initialCalendar = calendarNode(first);
  if (!initialCalendar) {
    throw syncError(`${site.label} 用户不存在，或 userCalendar 未返回数据`);
  }
  const years = new Set([current]);
  if (Array.isArray(initialCalendar.activeYears)) {
    for (const y of initialCalendar.activeYears) {
      if (typeof y === 'number') years.add(y);
    }
  }
  const calendar = {};
  for (const year of years) {
    const payload = year === current ? first : await calendarRequest(user, year, site);
    const s = calendarNode(payload)?.submissionCalendar;
    if (typeof s === 'string') {
      try {
        const map = JSON.parse(s);
        for (const [epoch, count] of Object.entries(map)) {
          if (count > 0) calendar[epoch] = count;
        }
      } catch { /* ignore malformed year */ }
    }
    await sleep(160);
  }
  const aggregates = Object.entries(calendar)
    .map(([epoch, count]) => {
      const ts = parseInt(epoch, 10);
      if (Number.isNaN(ts)) return null;
      return {
        day: dayUtc8(ts),
        metric: 'activity',
        count,
        note: `${site.label} submissionCalendar：提交活动计数，不等同于首次 AC`,
      };
    })
    .filter(Boolean);
  return { first, aggregates };
}

function parseProfileStats(rows) {
  let solved = null;
  const difficulty = [];
  let sum = 0;
  rows.forEach((row, i) => {
    const label = row.difficulty || '';
    const count = row.count || 0;
    if (label.toLowerCase() === 'all') {
      solved = count;
    } else if (label) {
      sum += count;
      difficulty.push({ label, count, order: i });
    }
  });
  if (solved === null && difficulty.length > 0) solved = sum;
  return { solved, difficulty };
}

async function fetchLeetcode(account) {
  const { user, site } = parseAccount(account.account);
  if (!user) throw syncError('LeetCode 用户名为空');
  if (site.china) {
    const { solved, difficulty } = await chinaProfileStats(user, site);
    return remote('leetcode', `cn:${user}`, [], [], solved, difficulty, true,
      ['LeetCode 中国站公开个人资料使用独立 GraphQL schema',
        '中国站目前没有稳定可用的公开 Activity 日历接口；解题总数与难度正常同步，已有日期缓存不会被清空。'],
      nowEpoch(), false, false);
  }
  const { first, aggregates } = await loadCalendar(user, site);
  const rows = first?.data?.matchedUser?.submitStatsGlobal?.acSubmissionNum || [];
  const stats = parseProfileStats(rows);
  return remote('leetcode', user, [], aggregates, stats.solved, stats.difficulty, true,
    [`${site.label} 独立 GraphQL provider`, '逐日 calendar 是提交活动，不提供完整历史逐题 AC 明细'],
    nowEpoch(), true, true);
}

async function chinaProfileStats(user, site) {
  const v1 = { operationName: 'userQuestionProgress', query: CN_PROGRESS_QUERY, variables: { userSlug: user } };
  let value;
  try {
    value = await postJson(site.endpoint, leetcodeHeaders(site), v1);
  } catch (v1Error) {
    try {
      const v2 = { operationName: 'userProfileUserQuestionProgressV2', query: CN_PROGRESS_V2_QUERY, variables: { userSlug: user } };
      value = await postJson(site.endpoint, leetcodeHeaders(site), v2);
    } catch (v2Error) {
      throw syncError(`LeetCode CN 难度统计请求失败（V1：${v1Error.message}；V2：${v2Error.message}）`);
    }
  }
  const rows =
    value?.data?.userProfileUserQuestionProgress?.numAcceptedQuestions ||
    value?.data?.userProfileUserQuestionProgressV2?.numAcceptedQuestions ||
    [];
  return parseProfileStats(rows);
}
