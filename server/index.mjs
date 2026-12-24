import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { Store } from './store.mjs';
import { Auth, bearerToken } from './auth.mjs';
import { Scheduler } from './scheduler.mjs';
import { Monitor, monitor, monitorSnapshot } from './monitor.mjs';
import { ClistBackfill, clistErrorMessage } from './clist.mjs';
import { fetchPlatform, fetchRatingHistory, fetchSubmissionCode, testClistKey, testLuoguCookie, withOutbound, SyncError } from './sync.mjs';
import { describeProxy } from './proxy.mjs';
import { gate } from './gate.mjs';
import { PLATFORMS, nowEpoch } from './util.mjs';
import { generateWeeklyReport, reportToText, pushWebhook, weekStartUtc8 } from './report.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const PORT = Number(flag('--port', process.env.PORT || '36315'));
const HOST = flag('--host', process.env.HOST || '');
const STATIC_DIR = path.resolve(ROOT, flag('--static', 'dist'));
const OPEN_BROWSER = args.includes('--open') || process.env.OJ_OPEN === '1';

const store = new Store({ rootDir: process.env.OJ_DATA_ROOT || path.join(__dirname, 'data-root') });
const auth = new Auth(store);
const clistBackfill = new ClistBackfill(store);

async function syncOne(userId, platform, full, tag = '') {
  if (!PLATFORMS.includes(platform)) throw new Error('不支持的平台');
  const user = store.getUser(userId);
  let account;
  try {
    account = store.getAccount(userId, platform);
  } catch {
    throw new Error(`${user.name} 的 ${platform} 尚未绑定账号`);
  }
  // 出口线路：平台级覆盖优先，默认本机直连；整条抓取链路（含 Rating）共用同一条线路
  const proxy = store.proxyForPlatform(platform);
  const route = describeProxy(proxy);
  const trace = { samples: [] };
  let outcome = null;
  monitor.enter(userId, user.name, platform, tag || 'manual');
  monitor.note(userId, platform, `出口 ${route.label}`);
  try {
    monitor.markRunning(userId, platform);
    monitor.stage(userId, platform, full ? '准备全量重建' : '准备增量同步', 5);
    const cursor = full ? 0 : store.getCursor(userId, platform);
    monitor.note(userId, platform, full ? '游标：0（全量）' : `游标：${cursor}`);
    store.markSyncing(userId, platform, account.account);
    store.logEvent(platform, full ? 'full rebuild started' : 'incremental sync started', account.secret, tag);
    try {
      monitor.stage(userId, platform, full ? '抓取全量提交' : '抓取增量提交', 15);
      const outboundExtra = platform === 'luogu'
        ? {
            luoguCookie: store.luoguCookie(),
            luoguHasRealSubs: store.data.submissions.some(
              (s) => s.userId === userId && s.platform === 'luogu' && !String(s.submission_id).startsWith('lg-'),
            ),
          }
        : {};
      const remote = await withOutbound(proxy, trace, () => fetchPlatform(platform, account, full, cursor), outboundExtra);
      monitor.note(userId, platform, `上游返回：提交 ${remote.submissions.length} 条 · 聚合 ${remote.aggregates.length} 条 · 尝试 ${(remote.attempts || []).length} 条`);
      monitor.stage(userId, platform, '写入本地数据', 70);
      const { inserted, updated } = store.applyRemote(remote, userId);
      clistBackfill.kick();
      store.logEvent(platform, `sync completed inserted=${inserted} updated=${updated}`, account.secret, tag);
      monitor.note(userId, platform, `写入完成：新增 ${inserted} · 更新 ${updated}`);
      // Rating 历史独立抓取：失败只记日志，不阻塞主同步
      monitor.stage(userId, platform, '抓取 Rating 历史', 85);
      try {
        const rh = await withOutbound(proxy, trace, () => fetchRatingHistory(platform, account));
        store.applyRatings(rh, userId);
        store.logEvent(platform, `rating history updated rows=${rh.rows.length}`, account.secret, tag);
        monitor.note(userId, platform, `Rating 记录 ${rh.rows.length} 条`);
      } catch (re) {
        store.logEvent(platform, `rating fetch skipped: ${re.message}`, account.secret, tag);
        monitor.note(userId, platform, `Rating 跳过：${re.message}`);
      }
      monitor.stage(userId, platform, '完成', 100);
      // 与上一次抓取对比：本地总量变化 + 本次上游题目数
      const changes = monitor.diffDigest(userId, platform, {
        submissions: store.data.submissions.filter((s) => s.userId === userId && s.platform === platform).length,
        attempts: (store.data.attempts || []).filter((s) => s.userId === userId && s.platform === platform).length,
        activities: store.data.dailyAggregates.filter((a) => a.userId === userId && a.platform === platform).length,
        problems: new Set(remote.submissions.map((s) => s.problemKey)).size,
      });
      outcome = {
        ok: true,
        summary: `新增 ${inserted} · 更新 ${updated}`,
        counts: { inserted, updated, received: remote.submissions.length, aggregates: remote.aggregates.length },
        changes,
        samples: trace.samples,
      };
      return {
        platform,
        inserted,
        updated,
        message: `同步成功 · 新增 ${inserted}，更新 ${updated}`,
        status: 'ok',
        proxy: route.label,
      };
    } catch (e) {
      const err = e instanceof SyncError ? e : new SyncError('error', String(e && e.message ? e.message : e));
      store.markFailed(userId, platform, account.account, err.status, err.message);
      store.logEvent(platform, `sync failed status=${err.status} message=${err.message}`, account.secret, tag);
      monitor.stage(userId, platform, '失败', 100);
      monitor.note(userId, platform, err.message);
      outcome = { ok: false, summary: err.message, samples: trace.samples };
      throw err;
    }
  } finally {
    monitor.exit(userId, platform, outcome || { ok: false });
  }
}

const scheduler = new Scheduler(store, (userId, platform, full, tag) => syncOne(userId, platform, full, tag));
scheduler.start();
clistBackfill.kick();

const NO_STORE = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

const ok = (res, data) => {
  res.writeHead(200, NO_STORE);
  res.end(JSON.stringify(data === undefined ? null : data));
};

const fail = (res, status, message) => {
  res.writeHead(status, NO_STORE);
  res.end(JSON.stringify({ error: message }));
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 20 * 1024 * 1024) {
        reject(new Error('请求体过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error('请求体不是有效 JSON'));
      }
    });
    req.on('error', reject);
  });
}

function versionTuple(v) {
  const parts = String(v)
    .split('.')
    .map((x) => parseInt(x.split('-')[0], 10) || 0);
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

async function checkUpdates(res) {
  try {
    const resp = await fetch('https://api.github.com/repos/sam5440/OJ_Insight_Manager/releases/latest', {
      headers: { accept: 'application/vnd.github+json' },
    });
    if (!resp.ok) throw new Error(`GitHub Releases：HTTP ${resp.status}`);
    const value = await resp.json();
    const latest = String(value.tag_name || '').replace(/^v/, '');
    if (!latest) throw new Error('GitHub Releases 没有可用版本');
    const currentT = versionTuple('0.2.0');
    const latestT = versionTuple(latest);
    const updateAvailable =
      latestT[0] > currentT[0] ||
      (latestT[0] === currentT[0] && latestT[1] > currentT[1]) ||
      (latestT[0] === currentT[0] && latestT[1] === currentT[1] && latestT[2] > currentT[2]);
    return ok(res, {
      currentVersion: '0.2.0',
      latestVersion: latest,
      releaseUrl: value.html_url || 'https://github.com/sam5440/OJ_Insight_Manager/releases',
      updateAvailable,
    });
  } catch (e) {
    return fail(res, 500, e.message);
  }
}

// ------------------------------------------------------------------ routing

// 公开接口在携带有效管理员 Bearer token 时返回完整数据（含 adminOnly 用户），否则按访客视角过滤
const isAdminReq = (req) => auth.verify(bearerToken(req));

/** 取用户并在「仅管理员可见」用户上对访客统一按不存在处理（不泄露该用户存在与否） */
function requireVisibleUser(userId, adminView) {
  const u = store.getUser(String(userId || ''));
  if (u.adminOnly && !adminView) throw new Error('用户不存在');
  return u;
}

async function handlePublic(req, res, urlPath, query, body) {
  const adminView = isAdminReq(req);
  switch (`${req.method} ${urlPath}`) {
    case 'GET /api/health':
      return ok(res, { ok: true, scheduler: { running: true, enabled: store.scheduleSettings().enabled, sync_all_remaining: scheduler.syncAllRemaining } });
    case 'GET /api/storage_info':
      return ok(res, store.storageInfo());
    case 'GET /api/users':
      return ok(res, store.publicUsers(adminView));
    case 'GET /api/statuses': {
      try {
        requireVisibleUser(query.get('userId'), adminView);
        return ok(res, store.statuses(String(query.get('userId') || '')));
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }
    case 'POST /api/snapshot': {
      try {
        requireVisibleUser(body.userId, adminView);
        return ok(res, store.snapshot(String(body.userId || ''), body.platform || null, body.startDay || null, body.endDay || null, body.metric));
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }
    case 'POST /api/day_detail': {
      try {
        requireVisibleUser(body.userId, adminView);
        return ok(res, store.dayDetail(body.day, String(body.userId || ''), body.platform || null));
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }
    case 'GET /api/records': {
      try {
        return ok(res, store.recordsWithUser(query.get('userId') || null, query.get('start') || null, query.get('end') || null, adminView, query.get('platform') || null));
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }
    case 'GET /api/bucket_activity': {
      try {
        const userId = String(query.get('userId') || '');
        requireVisibleUser(userId, adminView);
        return ok(res, store.bucketActivity(
          userId,
          String(query.get('platform') || ''),
          query.get('order'),
          query.get('label') || '',
          query.get('start') || null,
          query.get('end') || null,
          adminView,
          Number(query.get('span')) || 100,
        ));
      } catch (e) {
        return fail(res, 400, e.message);
      }
    }
    case 'GET /api/submission_code': {
      try {
        if (!adminView) return fail(res, 401, '查看提交源码需要管理员登录');
        const userId = String(query.get('userId') || '');
        const platform = String(query.get('platform') || '');
        const submissionId = String(query.get('submissionId') || '');
        const user = requireVisibleUser(userId, adminView);
        const record = store.submissionById(userId, platform, submissionId, adminView);
        const account = store.getAccount(userId, platform);
        const code = await fetchSubmissionCode(platform, account, record);
        return ok(res, { ...code, user_id: user.id, user_name: user.name });
      } catch (e) {
        const status = e instanceof SyncError && e.status === 'auth_required' ? 401 : 400;
        return fail(res, status, e.message);
      }
    }
    case 'GET /api/custom_ranges':
      return ok(res, store.publicCustomRanges());
    case 'GET /api/user_platforms': {
      try {
        const userId = String(query.get('userId') || '');
        requireVisibleUser(userId, adminView);
        const raw = String(query.get('platforms') || query.get('platform') || '').split(',').map((x) => x.trim()).filter(Boolean);
        return ok(res, store.userPlatforms(userId, raw.length ? raw : null, query.get('start') || null, query.get('end') || null, adminView, {
          limit: query.get('limit'), offset: query.get('offset'), problemKey: query.get('problemKey') || query.get('problem_key'),
          q: query.get('q'), grouped: query.get('grouped'),
          acceptedOnly: query.get('acceptedOnly') || query.get('accepted_only'),
        }));
      } catch (e) { return fail(res, 400, e.message); }
    }
    case 'GET /api/platform_compare': {
      try {
        // platforms=cf,atcoder（多平台）或 platform=cf（单平台，兼容旧调用）
        const rawPlatforms = String(query.get('platforms') || query.get('platform') || '')
          .split(',').map((x) => x.trim()).filter(Boolean);
        const rawIds = String(query.get('userIds') || query.get('user_ids') || '').split(',').map((x) => x.trim()).filter(Boolean);
        return ok(res, store.platformCompare(rawPlatforms, rawIds, query.get('start') || null, query.get('end') || null, adminView));
      } catch (e) { return fail(res, 400, e.message); }
    }
    case 'GET /api/submission': {
      try {
        return ok(res, store.submissionById(String(query.get('userId') || ''), String(query.get('platform') || ''), String(query.get('submissionId') || ''), adminView));
      } catch (e) { return fail(res, 404, e.message); }
    }
    case 'GET /api/summary':
      return ok(res, store.summary(Math.min(Number(query.get('limit')) || 200, 1000), adminView, query.get('start') || null, query.get('end') || null));
    case 'GET /api/leaderboard':
      try {
        // mode：period=本期去重（默认）/ global=全期去重 / both=一并显示（排名按全期去重）
        const rawMode = String(query.get('mode') || 'period');
        const mode = ['period', 'global', 'both'].includes(rawMode) ? rawMode : 'period';
        return ok(res, store.leaderboard(String(query.get('period') || 'week'), query.get('groupId') || null, adminView, mode, {
          anchor: query.get('anchor') || null,
          startDay: query.get('start') || null,
          endDay: query.get('end') || null,
        }));
      } catch (e) {
        return fail(res, 400, e.message);
      }
    case 'GET /api/hall_of_fame':
      try {
        return ok(res, store.hallOfFame({
          startDay: query.get('start') || null,
          endDay: query.get('end') || null,
          groupId: query.get('groupId') || null,
          platform: query.get('platform') || null,
          adminView,
          limit: Number(query.get('limit')) || 10,
        }));
      } catch (e) {
        return fail(res, 400, e.message);
      }
    case 'GET /api/team_feed':
      try {
        return ok(res, store.teamFeed(Number(query.get('limit')) || 100, query.get('userId') || null, query.get('groupId') || null, adminView, query.get('start') || null, query.get('end') || null));
      } catch (e) {
        return fail(res, 400, e.message);
      }
    case 'GET /api/ratings':
      try {
        requireVisibleUser(query.get('userId'), adminView);
        return ok(res, store.ratingHistory(String(query.get('userId') || ''), query.get('platform') || null));
      } catch (e) {
        return fail(res, 400, e.message);
      }
    case 'GET /api/public_settings':
      return ok(res, {
        summaryDefaultPeriod: store.summarySettings().defaultPeriod,
        theme: store.themeSettings(),
        difficulty_scheme: store.difficultySettings().scheme,
        clist_configured: !!store.clistKey(),
      });
    case 'GET /api/cards':
      try {
        // 传 start/end 时为自定义区间统计；否则按 period（可带 anchor 回溯历史周/月/年）
        const startDay = query.get('start') || '';
        const endDay = query.get('end') || '';
        if (startDay || endDay) {
          const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
          if (!isDay(startDay) || !isDay(endDay)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
          if (startDay > endDay) return fail(res, 400, '开始日期不能晚于结束日期');
          return ok(res, store.customCards(startDay, endDay, adminView));
        }
        return ok(res, store.cards(String(query.get('period') || 'week'), adminView, { anchor: query.get('anchor') || undefined }));
      } catch (e) {
        return fail(res, 400, e.message);
      }
    case 'GET /api/user_trend':
      try {
        requireVisibleUser(query.get('userId'), adminView);
        return ok(res, store.userTrend(String(query.get('userId') || ''), Number(query.get('days')) || 30, query.get('start') || null, query.get('end') || null));
      } catch (e) {
        return fail(res, 400, e.message);
      }
    case 'GET /api/difficulty_trend':
      try {
        requireVisibleUser(query.get('userId'), adminView);
        const rawPlatform = (query.get('platform') || '').trim();
        return ok(res, store.difficultyTrend(String(query.get('userId') || ''), {
          platform: rawPlatform || null,
          start: query.get('start') || null,
          end: query.get('end') || null,
        }));
      } catch (e) {
        return fail(res, 400, e.message);
      }
    case 'GET /api/monitor':
      return ok(res, monitorSnapshot(store, gate, scheduler, adminView));
    case 'POST /api/sync': {
      try {
        requireVisibleUser(body.userId, adminView);
        return ok(res, await syncOne(String(body.userId || ''), String(body.platform || ''), !!body.full));
      } catch (e) {
        return fail(res, 500, e.message);
      }
    }
    case 'GET /api/check_updates':
      return checkUpdates(res);
    case 'POST /api/open_external': {
      const allowed = [
        'https://github.com/sam5440/OJ_Insight_Manager',
        'https://github.com/sam5440/OJ_Insight_Manager/issues',
        'https://github.com/sam5440/OJ_Insight_Manager/releases',
        'https://github.com/Whalica/OJ_Insight',
      ];
      if (!allowed.some((prefix) => String(body.url || '').startsWith(prefix))) {
        return fail(res, 400, '不允许打开该链接');
      }
      return ok(res, null);
    }
    default:
      break;
  }
  // 公开分享（只读、脱敏、带过期时间）
  const shareMatch = /^\/api\/share\/([\w-]+)$/.exec(urlPath);
  if (req.method === 'GET' && shareMatch) {
    const resolved = store.resolveShare(shareMatch[1]);
    if (!resolved) return fail(res, 404, '分享不存在或已被删除');
    if (resolved.expired) return fail(res, 410, '分享链接已过期');
    try {
      return ok(res, store.shareView(resolved.share, adminView));
    } catch (e) {
      return fail(res, 400, e.message);
    }
  }
  return fail(res, 404, `未知接口：${req.method} ${urlPath}`);
}

async function handleAdmin(req, res, urlPath, query, body) {
  // 登录接口无需 token（内置失败锁定，见 auth.mjs）
  if (req.method === 'POST' && urlPath === '/api/admin/login') {
    const r = auth.login(String(body.username || ''), String(body.password || ''));
    if (!r.ok) {
      if (r.lockedForMs) return fail(res, 429, `${r.error}，请 ${Math.max(1, Math.ceil(r.lockedForMs / 60000))} 分钟后再试`);
      return fail(res, 401, r.remaining != null && r.remaining <= 2 ? `${r.error}（剩余 ${r.remaining} 次尝试机会）` : r.error);
    }
    return ok(res, { token: r.token, username: body.username });
  }

  const token = bearerToken(req);
  if (!auth.verify(token)) return fail(res, 401, '未登录或登录已过期');

  switch (`${req.method} ${urlPath}`) {
    case 'POST /api/admin/logout':
      auth.logout(token);
      return ok(res, null);
    case 'GET /api/admin/verify':
      return ok(res, { username: store.data.auth.username });
    case 'GET /api/admin/overview':
      return ok(res, {
        username: store.data.auth.username,
        groups: store.listGroups(),
        users: store.listUsers().map((u) => store.adminUser(u)),
        settings: {
          schedule: store.scheduleSettings(),
          summary: store.summarySettings(),
          notify: store.notifySettings(),
          theme: store.themeSettings(),
          proxy: store.proxySettings(),
          difficulty: store.difficultySettings(),
          query: store.querySettings(),
          clist: store.clistConfig(),
          luogu: store.luoguConfig(),
        },
        clist: clistBackfill.status(),
        idle: store.idleUsers(),
        backups_count: store.listBackups().length,
      });
    default:
      break;
  }

  try {
    let m;
    if (req.method === 'GET' && urlPath === '/api/admin/custom_ranges') {
      return ok(res, store.customRanges());
    }
    if (req.method === 'PUT' && urlPath === '/api/admin/groups') {
      store.upsertGroup(body);
      return ok(res, store.listGroups());
    }
    if ((m = /^\/api\/admin\/groups\/([\w-]+)$/.exec(urlPath)) && req.method === 'DELETE') {
      store.deleteGroup(m[1]);
      return ok(res, store.listGroups());
    }
    if (req.method === 'PUT' && urlPath === '/api/admin/users') {
      store.upsertUser(body);
      return ok(res, store.listUsers().map((u) => store.adminUser(u)));
    }
    if (req.method === 'PUT' && urlPath === '/api/admin/users/reorder') {
      store.reorderUsers(body.ids);
      return ok(res, store.listUsers().map((u) => store.adminUser(u)));
    }
    if ((m = /^\/api\/admin\/users\/([\w-]+)\/pin$/.exec(urlPath)) && req.method === 'PUT') {
      store.setUserPinned(m[1], body.pinned);
      return ok(res, store.listUsers().map((u) => store.adminUser(u)));
    }
    if ((m = /^\/api\/admin\/users\/([\w-]+)$/.exec(urlPath)) && req.method === 'DELETE') {
      store.deleteUser(m[1]);
      return ok(res, store.listUsers().map((u) => store.adminUser(u)));
    }
    if ((m = /^\/api\/admin\/users\/([\w-]+)\/accounts$/.exec(urlPath)) && req.method === 'PUT') {
      store.setUserAccount(m[1], body.platform, body.account, body.secret);
      return ok(res, store.adminUser(store.getUser(m[1])));
    }
    if (req.method === 'POST' && urlPath === '/api/admin/clear') {
      if (body.platform) store.clearPlatform(String(body.userId), String(body.platform));
      else store.clearAll(String(body.userId));
      return ok(res, null);
    }
    if (req.method === 'PUT' && urlPath === '/api/admin/settings') {
      const out = {};
      if (body.schedule) out.schedule = store.setScheduleSettings(body.schedule);
      if (body.summary) out.summary = store.setSummarySettings(body.summary);
      if (body.notify) out.notify = store.setNotifySettings(body.notify);
      if (body.theme) out.theme = store.setThemeSettings(body.theme);
      if (body.proxy) out.proxy = store.setProxySettings(body.proxy);
      if (body.difficulty) out.difficulty = store.setDifficultySettings(body.difficulty);
      if (body.query) out.query = store.setQuerySettings(body.query);
      if (body.clist) out.clist = store.setClistSettings(body.clist);
      if (body.luogu) out.luogu = store.setLuoguSettings(body.luogu);
      if (body.difficulty || body.clist) {
        if (store.difficultySettings().scheme === 'clist' && store.clistKey()) clistBackfill.kick();
        else clistBackfill.stop();
      }
      return ok(res, out);
    }
    if (req.method === 'POST' && urlPath === '/api/admin/clist_test') {
      const key = store.clistKey();
      if (!key) return fail(res, 400, '请先配置 Clist API Key');
      try {
        const result = await testClistKey(key, store.proxySettings());
        store.setClistRuntime({ last_error: null, last_error_at: null, last_success_at: nowEpoch() });
        return ok(res, result);
      } catch (e) {
        const message = clistErrorMessage(e);
        store.setClistRuntime({ last_error: message, last_error_at: nowEpoch() });
        return fail(res, 400, message);
      }
    }
    if (req.method === 'POST' && urlPath === '/api/admin/luogu_test') {
      const cookie = store.luoguCookie();
      if (!cookie) return fail(res, 400, '请先配置洛谷 Cookie');
      try {
        const result = await testLuoguCookie(cookie, store.proxyForPlatform('luogu'));
        store.setLuoguRuntime({ last_error: null, last_error_at: null, last_success_at: nowEpoch() });
        return ok(res, result);
      } catch (e) {
        const message = String(e?.message || e);
        store.setLuoguRuntime({ last_error: message, last_error_at: nowEpoch() });
        return fail(res, 400, message);
      }
    }
    if (req.method === 'POST' && urlPath === '/api/admin/clist_refresh') {
      if (!store.clistKey()) return fail(res, 400, '请先配置 Clist API Key');
      if (store.difficultySettings().scheme !== 'clist') return fail(res, 400, '当前不是方案 B（Clist Rating）');
      if (clistBackfill.status().running) return fail(res, 409, 'Clist 补全队列正在运行中');
      return ok(res, clistBackfill.kick({ force: body.force !== false }));
    }
    if (req.method === 'POST' && urlPath === '/api/admin/custom_ranges') {
      return ok(res, store.saveCustomRange(body));
    }
    if (req.method === 'PUT' && urlPath === '/api/admin/custom_ranges') {
      return ok(res, store.saveCustomRange(body));
    }
    if ((m = /^\/api\/admin\/custom_ranges\/([\w-]+)$/.exec(urlPath)) && req.method === 'DELETE') {
      return ok(res, store.deleteCustomRange(m[1]));
    }
    if (req.method === 'GET' && urlPath === '/api/admin/backups') {
      return ok(res, { backups: store.listBackups(), max: 20 });
    }
    if (req.method === 'POST' && urlPath === '/api/admin/backups') {
      return ok(res, store.createBackup('manual'));
    }
    if ((m = /^\/api\/admin\/backups\/([\w.-]+)\/restore$/.exec(urlPath)) && req.method === 'POST') {
      const count = store.restoreBackup(decodeURIComponent(m[1]));
      return ok(res, { restored: true, backups: count });
    }
    if ((m = /^\/api\/admin\/backups\/([\w.-]+)$/.exec(urlPath)) && req.method === 'DELETE') {
      const count = store.deleteBackup(decodeURIComponent(m[1]));
      return ok(res, { deleted: true, backups: count });
    }
    if (req.method === 'GET' && urlPath === '/api/admin/reports') {
      return ok(res, store.listReports(Number(query.get('limit')) || 20));
    }
    if (req.method === 'POST' && urlPath === '/api/admin/reports/generate') {
      const report = generateWeeklyReport(store);
      store.saveReport(report);
      // 标记本周已生成，避免自动任务本周一重复生成
      store.setLastReportWeekStart(weekStartUtc8());
      return ok(res, report);
    }
    if ((m = /^\/api\/admin\/reports\/([\w-]+)\/push$/.exec(urlPath)) && req.method === 'POST') {
      const report = store.getReport(m[1]);
      if (!report) return fail(res, 404, '周报不存在');
      await pushWebhook(store, reportToText(report));
      return ok(res, { pushed: true });
    }
    if (req.method === 'POST' && urlPath === '/api/admin/webhook_test') {
      await pushWebhook(store, `OJ Insight 测试消息 · ${new Date().toLocaleString('zh-CN', { hour12: false })}`);
      return ok(res, { pushed: true });
    }
    if (req.method === 'GET' && urlPath === '/api/admin/shares') {
      return ok(res, store.listShares());
    }
    if (req.method === 'POST' && urlPath === '/api/admin/shares') {
      const share = store.createShare({
        scope: String(body.scope || ''),
        targetId: String(body.target_id || ''),
        expiresDays: body.expires_days,
        note: body.note,
      });
      return ok(res, share);
    }
    if ((m = /^\/api\/admin\/shares\/([\w-]+)$/.exec(urlPath)) && req.method === 'DELETE') {
      store.deleteShare(m[1]);
      return ok(res, store.listShares());
    }
    if (req.method === 'POST' && urlPath === '/api/admin/password') {
      store.changePassword(String(body.oldPassword || ''), String(body.newPassword || ''));
      return ok(res, null);
    }
    if (req.method === 'POST' && urlPath === '/api/admin/sync') {
      const userId = String(body.userId || '');
      const user = store.getUser(userId);
      const results = [];
      const targets = body.platform ? [String(body.platform)] : PLATFORMS;
      for (const p of targets) {
        try {
          results.push(await syncOne(userId, p, !!body.full, 'manual'));
        } catch (e) {
          results.push({ platform: p, inserted: 0, updated: 0, message: e.message, status: 'error' });
        }
      }
      return ok(res, { user: user.name, results });
    }
    if (req.method === 'POST' && urlPath === '/api/admin/sync_all') {
      const full = !!body.full;
      // 立即入队返回，进度通过 /api/health 的 sync_all_remaining 与监控页跟踪
      const r = scheduler.enqueueAll(full, 'manual');
      if (!r) return fail(res, 409, '已有「全部用户」刷新在进行中，请等当前一轮完成');
      return ok(res, { ...r, full });
    }
  } catch (e) {
    return fail(res, 400, e.message);
  }
  return fail(res, 404, `未知管理接口：${req.method} ${urlPath}`);
}

// ------------------------------------------------------------------- static

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json',
};

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  const filePath = path.normalize(path.join(STATIC_DIR, rel));
  if (!filePath.startsWith(STATIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.stat(filePath, (err, stat) => {
    const isHtml = filePath.endsWith('.html');
    const isUserScript = filePath.endsWith('.user.js');
    // index.html 与油猴脚本不长缓存（保证发新版后立即生效）；带 hash 的静态资源可长缓存
    const cacheControl = (isHtml || isUserScript) ? 'no-cache' : 'public, max-age=31536000, immutable';
    if (!err && stat.isFile()) {
      res.writeHead(200, { 'content-type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream', 'cache-control': cacheControl });
      fs.createReadStream(filePath).pipe(res);
      return;
    }
    const index = path.join(STATIC_DIR, 'index.html');
    fs.stat(index, (err2) => {
      if (err2) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Not Found. 请先运行 npm run build 生成前端产物。');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      fs.createReadStream(index).pipe(res);
    });
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('access-control-allow-headers', 'content-type,authorization');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const urlPath = url.pathname;
  try {
    if (urlPath.startsWith('/api/admin/') || urlPath === '/api/admin') {
      const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : {};
      return await handleAdmin(req, res, urlPath, url.searchParams, body);
    }
    if (urlPath.startsWith('/api/')) {
      const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : {};
      return await handlePublic(req, res, urlPath, url.searchParams, body);
    }
    return serveStatic(req, res, urlPath);
  } catch (e) {
    return fail(res, 400, e.message);
  }
});

function openBrowser(target) {
  if (process.platform !== 'win32' && process.platform !== 'darwin' &&
      !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    return; // 无桌面环境（部署服务器）直接跳过，避免 xdg-open 不存在导致服务异常
  }
  let command;
  let args;
  if (process.platform === 'win32') {
    command = 'cmd';
    args = ['/c', 'start', '', target];
  } else if (process.platform === 'darwin') {
    command = 'open';
    args = [target];
  } else {
    command = 'xdg-open';
    args = [target];
  }
  try {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => { /* 忽略无法打开浏览器的情况 */ });
    child.unref();
  } catch {
    /* 浏览器打开失败不应影响 Web 服务 */
  }
}

const onListening = () => {
  const staticDir = fs.existsSync(path.join(STATIC_DIR, 'index.html')) ? STATIC_DIR : null;
  const address = server.address();
  const bindHost = HOST || (address && typeof address === 'object' ? address.address : '0.0.0.0');
  const shownHost = bindHost === '::' ? '[::]（IPv4/IPv6 双栈）' : bindHost;
  const target = `http://localhost:${PORT}`;
  const lanTargets = Object.values(os.networkInterfaces())
    .flat()
    .filter((iface) => iface && iface.family === 'IPv4' && !iface.internal)
    .map((iface) => `http://${iface.address}:${PORT}`);
  console.log('OJ Insight Web 服务已启动：');
  console.log(`  URL        ${target}（监听 ${shownHost}:${PORT}）`);
  if (lanTargets.length) console.log(`  局域网     ${lanTargets.join(' | ')}`);
  console.log(`  管理后台   ${target}/#/admin（默认账号 admin / qwe123）`);
  console.log(`  静态目录   ${staticDir || STATIC_DIR + '（尚未构建，请运行 npm run build）'}`);
  console.log(`  数据目录   ${store.dataDir}`);
  const s = store.scheduleSettings();
  console.log(`  自动同步   ${s.enabled ? `每天 ${String(s.startHour).padStart(2, '0')}:00 起、每 ${s.intervalHours} 小时、用户间隔 ${s.userStaggerMinutes} 分钟` : '已停用'}`);
  if (OPEN_BROWSER) openBrowser(target);
};

server.on('error', (error) => {
  if (error?.code === 'EADDRINUSE') {
    console.error(`[ERROR] 端口 ${PORT} 已被占用：请关闭占用该端口的程序，或通过 --port / PORT 指定其他端口。`);
  } else if (error?.code === 'EACCES') {
    console.error(`[ERROR] 无权监听端口 ${PORT}：请更换高位端口，或以具备权限的用户运行。`);
  } else {
    console.error(`[ERROR] Web 服务启动失败：${error?.message || error}`);
  }
  process.exit(1);
});

if (HOST) server.listen(PORT, HOST, onListening);
else server.listen(PORT, onListening);

process.on('SIGINT', () => {
  scheduler.stop();
  server.close(() => process.exit(0));
});
process.on('SIGTERM', () => {
  scheduler.stop();
  server.close(() => process.exit(0));
});
