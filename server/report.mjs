import { gate } from './gate.mjs';
import { dayUtc8, nowEpoch } from './util.mjs';

// 周报生成与 Webhook 推送。
// 周报数据完全由 store 现有查询派生（cards + idleUsers），不引入新的持久化结构（reports[] 除外）。

function newId() {
  return `r_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** 本周一（UTC+8）日期串 */
export function weekStartUtc8(now = Date.now()) {
  const d = new Date((now / 1000 + 8 * 3600) * 1000);
  const dow = d.getUTCDay(); // 0=周日
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() - ((dow + 6) % 7));
  return monday.toISOString().slice(0, 10);
}

/**
 * 生成上周周报（在周一触发，统计区间为上周一 ~ 上周日）。
 * 复用 cards('week') 的 cur 区间正好是「本周一 ~ 今天」，因此这里显式生成上周区间：
 * 直接调用 store.leaderboard 会取「本周」，所以用 cards 的区间逻辑不适用——
 * 改为基于 store.teamFeed + cards 手工汇总上周数据。
 */
export function generateWeeklyReport(store, now = Date.now()) {
  const weekStart = weekStartUtc8(now); // 本周一 = 上周周报的统计终点 + 1 天
  const start = shiftDay(weekStart, -7);
  const end = shiftDay(weekStart, -1);

  const users = store.listUsers();
  const groups = store.listGroups();
  const groupNameOf = (u) => (u.groupId ? groups.find((g) => g.id === u.groupId)?.name || '未分组' : '未分组');

  // 上周每人唯一 AC 数（按 problem_key 去重，活动量平台用 dailyCounts）
  const startTs = dayStartOf(start);
  const endTs = dayStartOf(weekStart) - 1; // 到上周日 23:59:59 UTC+8
  const prevWeekStart = shiftDay(start, -7);
  const prevStartTs = dayStartOf(prevWeekStart);
  const prevEndTs = startTs - 1;

  const rows = users.map((u) => {
    const seen = new Set();
    const prevSeen = new Set();
    let curCount = 0;
    let prevCount = 0;
    const activeDays = new Set();
    for (const s of store.data.submissions) {
      if (s.userId !== u.id) continue;
      if (s.epoch_second >= startTs && s.epoch_second <= endTs) {
        activeDays.add(dayUtc8(s.epoch_second));
        if (!seen.has(s.problem_key)) { seen.add(s.problem_key); curCount += 1; }
      }
      if (s.epoch_second >= prevStartTs && s.epoch_second <= prevEndTs && !prevSeen.has(s.problem_key)) {
        prevSeen.add(s.problem_key); prevCount += 1;
      }
    }
    // 活动量平台（洛谷/LeetCode 等）：dailyCounts activity
    for (const c of store.data.dailyCounts) {
      if (c.userId !== u.id || c.metric !== 'activity' || c.count <= 0) continue;
      if (c.day >= start && c.day <= end) activeDays.add(c.day);
    }
    const activityCur = store.data.dailyCounts
      .filter((c) => c.userId === u.id && c.metric === 'activity' && c.day >= start && c.day <= end)
      .reduce((a, b) => a + b.count, 0);
    const activityPrev = store.data.dailyCounts
      .filter((c) => c.userId === u.id && c.metric === 'activity' && c.day >= prevWeekStart && c.day <= start)
      .reduce((a, b) => a + b.count, 0);
    const bound = Object.values(store.data.accounts[u.id] || {}).some((a) => a && a.account);
    return {
      userId: u.id,
      userName: u.name,
      groupName: groupNameOf(u),
      bound,
      cur: curCount,
      prev: prevCount,
      activity_cur: activityCur,
      activity_prev: activityPrev,
      active_days: activeDays.size,
    };
  }).filter((r) => r.bound);

  // 分组汇总
  const groupRows = new Map();
  for (const g of groups) groupRows.set(g.id, []);
  const ungrouped = [];
  for (const r of rows) {
    const u = users.find((x) => x.id === r.userId);
    if (u?.groupId && groupRows.has(u.groupId)) groupRows.get(u.groupId).push(r);
    else ungrouped.push(r);
  }
  const sortByCur = (a, b) => (b.cur + b.activity_cur) - (a.cur + a.activity_cur) || a.userName.localeCompare(b.userName, 'zh-CN');
  const groupSections = [...groups.map((g) => ({
    groupId: g.id,
    groupName: g.name,
    rows: (groupRows.get(g.id) || []).slice().sort(sortByCur),
  })).filter((s) => s.rows.length), ...(ungrouped.length ? [{ groupId: null, groupName: '未分组', rows: ungrouped.slice().sort(sortByCur) }] : [])];

  const idle = store.idleUsers();
  // 周报是管理员侧产物（推送到管理员配置的 Webhook），包含全部用户（含仅管理员可见用户）
  const feed = store.teamFeed(30, null, null, true).filter((f) => {
    const day = dayUtc8(f.epoch_second);
    return day >= start && day <= end;
  });

  const totalCur = rows.reduce((a, b) => a + b.cur + b.activity_cur, 0);
  const totalPrev = rows.reduce((a, b) => a + b.prev + b.activity_prev, 0);
  const activeUsers = rows.filter((r) => r.cur + r.activity_cur > 0).length;

  return {
    id: newId(),
    kind: 'weekly',
    generated_at: nowEpoch(),
    week_start: start,
    week_end: end,
    totals: { cur: totalCur, prev: totalPrev, active_users: activeUsers, total_users: rows.length },
    groups: groupSections,
    idle,
    highlights: feed.slice(0, 15),
  };
}

function shiftDay(day, n) {
  const t = Date.parse(`${day}T00:00:00Z`) / 1000 + n * 86400;
  return new Date(t * 1000).toISOString().slice(0, 10);
}

function dayStartOf(day) {
  return Date.parse(`${day}T00:00:00Z`) / 1000 - 8 * 3600;
}

/** 生成推送用纯文本（钉钉/飞书/企业微信均支持纯文本） */
export function reportToText(report) {
  const lines = [];
  lines.push(`OJ Insight 周报 ${report.week_start} ~ ${report.week_end}`);
  lines.push(`合计新解 ${report.totals.cur} 题（上周 ${report.totals.prev}）· 活跃 ${report.totals.active_users}/${report.totals.total_users} 人`);
  for (const g of report.groups) {
    lines.push('');
    lines.push(`【${g.groupName}】`);
    for (const r of g.rows.slice(0, 10)) {
      const cur = r.cur + r.activity_cur;
      const prev = r.prev + r.activity_prev;
      const arrow = cur > prev ? '↑' : cur < prev ? '↓' : '—';
      lines.push(`  ${r.userName}：${cur} 题（上周 ${prev}）${arrow} 活跃 ${r.active_days} 天`);
    }
  }
  if (report.idle.length) {
    lines.push('');
    lines.push(`【需要关注 · 连续 ${report.idle[0]?.threshold_days ?? 7} 天无活动】`);
    for (const u of report.idle.slice(0, 10)) {
      lines.push(`  ${u.userName}（${u.groupName}）：${u.idle_days === null ? '从未同步' : `已 ${u.idle_days} 天`}`);
    }
  }
  return lines.join('\n');
}

/** 按 webhook 类型包装消息体并出站推送（经过共享限流网关，与 OJ 请求共用日志监控） */
export async function pushWebhook(store, text) {
  const cfg = store.notifySettings();
  if (!cfg.webhook_url) throw new Error('尚未配置 Webhook 地址');
  let body;
  if (cfg.webhook_type === 'wecom') body = { msgtype: 'text', text: { content: text } };
  else if (cfg.webhook_type === 'dingtalk') body = { msgtype: 'text', text: { content: text } };
  else if (cfg.webhook_type === 'feishu') body = { msg_type: 'text', content: { text } };
  else body = { text };
  await gate.acquire(cfg.webhook_url);
  const started = Date.now();
  try {
    const res = await fetch(cfg.webhook_url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    gate.release(cfg.webhook_url, { method: 'POST', path: 'webhook', status: res.status, ms: Date.now() - started });
    if (!res.ok) throw new Error(`Webhook 返回 HTTP ${res.status}`);
    return true;
  } catch (e) {
    gate.release(cfg.webhook_url, { method: 'POST', path: 'webhook', status: null, ms: Date.now() - started, error: String(e?.message || e) });
    throw e;
  }
}
