// 记录浏览器（Store.userPlatforms）与周期卡片（Store.cards）的专项回归测试。
// 约束：只使用临时目录中的 Store，无网络、无真实数据、无第三方依赖。
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../server/store.mjs';
import { dayStartEpoch, todayUtc8 } from '../server/util.mjs';

// ---------- 时间基准（全部按 UTC+8 日界） ----------
const today = todayUtc8();
const addDays = (day, n) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const hour = (day, h) => dayStartEpoch(day) + h * 3600;
const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0=周日
const monday = addDays(today, -((dow + 6) % 7));
const lastMonday = addDays(monday, -7);
const lastTuesday = addDays(lastMonday, 1);
const lastWednesday = addDays(lastMonday, 2);
const yesterday = addDays(today, -1);

// ---------- 临时 Store 工具 ----------
const dirs = [];
let seq = 0;
let stamp = 1;

function makeStore() {
  const dir = mkdtempSync(join(tmpdir(), 'oj-records-test-'));
  dirs.push(dir);
  const store = new Store({ rootDir: dir });
  // 清空默认迁移生成的骨架，只保留测试数据。
  store.data.groups = [];
  store.data.users = [];
  store.data.accounts = {};
  store.data.submissions = [];
  store.data.attempts = [];
  store.data.dailyCounts = [];
  store.data.dailyAggregates = [];
  store.data.platformStats = {};
  store.data.difficultyStats = [];
  store.data.syncState = {};
  store.data.ratings = [];
  return store;
}

function addGroup(store, id, name) {
  store.data.groups.push({ id, name, createdAt: stamp++ });
}

function addUser(store, id, name, groupId = null, adminOnly = false) {
  store.data.users.push({ id, name, groupId, createdAt: stamp++, adminOnly });
  store.data.accounts[id] = {};
  return id;
}

function row(userId, platform, pid, epoch, opts = {}) {
  seq += 1;
  return {
    userId,
    platform,
    submission_id: opts.id || `s${seq}`,
    problem_key: opts.key || `${platform}:${pid}`,
    problem_id: pid,
    problem_name: opts.name || `Problem ${pid}`,
    problem_url: '',
    epoch_second: epoch,
    language: opts.language ?? 'C++17',
    difficulty: null,
    verdict: opts.verdict || 'AC',
  };
}

const accepted = (store, r) => store.data.submissions.push(r);
const attempt = (store, r) => store.data.attempts.push(r);

function markAttempts(store, userId, platform) {
  const key = `${userId}:${platform}`;
  store.data.platformStats[key] = { ...(store.data.platformStats[key] || {}), attempts_available: '1' };
}

// 与线上同步一致：写入 AC 后重算按天口径（含 activity 行），避免测试数据偏离真实形态。
function recompute(store, userId, platform) {
  store._recomputeRawDaily(userId, platform);
}

// ---------- 主数据：多成员 × 多平台 + 洛谷合成行 + adminOnly ----------
function buildMainStore() {
  const store = makeStore();
  addGroup(store, 'g1', 'A 组');
  addGroup(store, 'g2', 'B 组');
  const u1 = addUser(store, 'u1', 'Alice', 'g1');
  const u2 = addUser(store, 'u2', 'Bob', 'g2');
  const u3 = addUser(store, 'u3', 'Carol', 'g2');
  const u5 = addUser(store, 'u5', 'Hidden', null, true);

  // u1：同一题上周失败 2 次后 AC；本周 WA→AC→WA→AC
  const p1 = 'P1';
  attempt(store, row(u1, 'codeforces', p1, hour(lastMonday, 10), { verdict: 'WRONG_ANSWER' }));
  attempt(store, row(u1, 'codeforces', p1, hour(lastTuesday, 10), { verdict: 'WRONG_ANSWER' }));
  accepted(store, row(u1, 'codeforces', p1, hour(lastWednesday, 10), { verdict: 'OK' }));
  attempt(store, row(u1, 'codeforces', p1, hour(monday, 10), { verdict: 'WRONG_ANSWER' }));
  accepted(store, row(u1, 'codeforces', p1, hour(monday, 11), { verdict: 'OK' }));
  attempt(store, row(u1, 'codeforces', p1, hour(monday, 12), { verdict: 'WRONG_ANSWER' }));
  accepted(store, row(u1, 'codeforces', p1, hour(monday, 13), { verdict: 'OK' }));
  markAttempts(store, u1, 'codeforces');
  recompute(store, u1, 'codeforces');

  accepted(store, row(u1, 'atcoder', 'A1', hour(lastMonday, 15)));
  recompute(store, u1, 'atcoder');

  // u2：多平台、仅 AC（没有任何 attempts 数据）
  accepted(store, row(u2, 'atcoder', 'B1', hour(monday, 9)));
  accepted(store, row(u2, 'codeforces', 'B2', hour(monday, 8)));
  accepted(store, row(u2, 'qoj', 'B3', hour(lastWednesday, 9)));
  recompute(store, u2, 'atcoder');
  recompute(store, u2, 'codeforces');
  recompute(store, u2, 'qoj');

  // u3：洛谷只有合成行（lg-*）与活动量，逐条提交不可得
  const luoguRow = (day) =>
    accepted(
      store,
      row(u3, 'luogu', `luogu-${day}`, dayStartEpoch(day) + 23 * 3600 + 59 * 60 + 59, {
        verdict: 'ACTIVITY',
        language: '',
        id: `lg-${day}`,
        key: `luogu-${day}`,
      }),
    );
  luoguRow(today);
  luoguRow(yesterday);
  store.data.dailyCounts.push({ userId: u3, platform: 'luogu', day: today, metric: 'activity', count: 5 });
  store.data.dailyAggregates.push({
    userId: u3,
    platform: 'luogu',
    day: today,
    metric: 'activity',
    count: 5,
    note: '平台限制',
  });
  store.data.platformStats[`${u3}:luogu`] = {
    activity_only: '1',
    notes: JSON.stringify(['23:59 仅为当日汇总提交时间，不代表洛谷正式提交日期']),
  };

  // u5：adminOnly，仅管理员可见
  accepted(store, row(u5, 'codeforces', 'E1', hour(monday, 7), { verdict: 'OK' }));
  recompute(store, u5, 'codeforces');

  return { store, u1, u2, u3, u5 };
}

// ---------- 搜索/分页数据 ----------
function buildSearchStore() {
  const store = makeStore();
  const u6 = addUser(store, 'u6', 'Dave');
  const py = 'Python 3';
  const cpp = 'C++17';
  accepted(store, row(u6, 'codeforces', 'A', hour(monday, 9), { verdict: 'OK', language: py }));
  accepted(store, row(u6, 'codeforces', 'C', hour(monday, 10), { verdict: 'OK', language: py }));
  accepted(store, row(u6, 'codeforces', 'B', hour(monday, 11), { verdict: 'OK', language: cpp }));
  attempt(store, row(u6, 'codeforces', 'A', hour(monday, 12), { verdict: 'WRONG_ANSWER', language: py }));
  attempt(store, row(u6, 'codeforces', 'D', hour(monday, 13), { verdict: 'WRONG_ANSWER', language: cpp }));
  markAttempts(store, u6, 'codeforces');
  recompute(store, u6, 'codeforces');
  accepted(store, row(u6, 'qoj', 'E', hour(monday, 8), { language: py }));
  accepted(store, row(u6, 'qoj', 'F', hour(monday, 7), { language: cpp }));
  recompute(store, u6, 'qoj');
  return { store, u6 };
}

function buildPaginationStore() {
  const store = makeStore();
  const u7 = addUser(store, 'u7', 'Pager');
  const base = dayStartEpoch(today);
  for (let i = 0; i < 6001; i += 1) {
    accepted(store, row(u7, 'qoj', `Q${i + 1}`, base + i, { id: `p${i + 1}` }));
  }
  return { store, u7 };
}

// ---------- 测试运行器 ----------
const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, err });
  }
}

const main = buildMainStore();
const search = buildSearchStore();
const pager = buildPaginationStore();

// ===== A. 同题跨周重刷：unique / first / attempts_before / 分组口径 =====
test('userPlatforms 全期：上周 AC 计入首次，提交总数含历史非 AC', () => {
  const out = main.store.userPlatforms(main.u1, ['codeforces']);
  const cf = out.platforms.find((p) => p.platform === 'codeforces');
  assert.equal(cf.unique_ac, 1);
  assert.equal(cf.first_ac, 1);
  assert.equal(cf.accepted_submissions, 3);
  assert.equal(cf.submission_total, 7); // 3 次 AC + 4 次非 AC
  assert.equal(cf.coverage, 'attempts');
  assert.equal(out.record_summary.coverage, 'complete');
});

test('userPlatforms 本周：unique=1、first=0，attempts_before 依次 3/4', () => {
  const out = main.store.userPlatforms(main.u1, ['codeforces'], monday, today);
  const cf = out.platforms.find((p) => p.platform === 'codeforces');
  assert.equal(cf.unique_ac, 1);
  assert.equal(cf.first_ac, 0);
  assert.equal(cf.accepted_submissions, 2);
  assert.equal(cf.submission_total, 4); // 本周 2 AC + 2 WA

  assert.equal(out.records.length, 4);
  const acceptedRows = out.records.filter((r) => r.record_kind === 'accepted');
  assert.equal(acceptedRows.length, 2);
  // 返回按时间倒序：最新 AC 的 attempts_before=4，较早 AC=3（含上周 2 次失败）
  assert.deepEqual(acceptedRows.map((r) => r.attempts_before), [4, 3]);
  const byTime = acceptedRows.slice().sort((a, b) => a.epoch_second - b.epoch_second);
  assert.deepEqual(byTime.map((r) => r.attempts_before), [3, 4]);
  // 非 AC 行不应带 attempts_before
  const attempts = out.records.filter((r) => r.record_kind === 'attempt');
  assert.equal(attempts.length, 2);
  assert.ok(attempts.every((r) => !Object.hasOwn(r, 'attempts_before')));
});

test('userPlatforms 分组（本周）：accepted_count=2、attempts_before_first_ac=1、attempts_known=true', () => {
  const out = main.store.userPlatforms(main.u1, ['codeforces'], monday, today, false, { grouped: true });
  assert.equal(out.total, 1);
  const g = out.problem_groups[0];
  assert.equal(g.platform, 'codeforces');
  assert.equal(g.accepted_count, 2);
  assert.equal(g.attempts_total, 2);
  assert.equal(g.submission_count, 4);
  assert.equal(g.attempts_before_first_ac, 1);
  assert.equal(g.attempts_known, true);
  assert.equal(g.search_scoped, false);
});

test('cards 周口径：本周 unique=1/first=0，上周 unique=1/first=1，不标 approx', () => {
  const res = main.store.cards('week', false);
  const card = res.cards.find((c) => c.userId === main.u1);
  assert.ok(card, 'u1 应出现在周卡片中');
  const cell = card.cells.codeforces;
  assert.equal(cell.cur, 1);
  assert.equal(cell.cur_first, 0);
  assert.equal(cell.prev, 1);
  assert.equal(cell.prev_first, 1);
  assert.equal(cell.approx, false);
  assert.equal(card.totalCur, 1); // 本周只有 codeforces 的 1 道唯一 AC
});

// ===== B. 只有失败的区间：口径是 attempts，不是 activity =====
test('只有失败的区间 coverage=attempts，record_summary 仍统计该次尝试', () => {
  const out = main.store.userPlatforms(main.u1, ['codeforces'], lastTuesday, lastTuesday);
  const cf = out.platforms.find((p) => p.platform === 'codeforces');
  assert.equal(cf.coverage, 'attempts');
  assert.equal(cf.accepted_submissions, 0);
  assert.equal(cf.submission_total, 1);
  assert.equal(out.records.length, 1);
  assert.equal(out.records[0].record_kind, 'attempt');
  assert.equal(out.record_summary.total, 1);
  assert.equal(out.record_summary.accepted, 0);
  assert.equal(out.record_summary.attempts, 1);
  assert.equal(out.record_summary.coverage, 'complete');
});

test('cards 自定义区间（只有失败）不把 codeforces 标成 approx', () => {
  const res = main.store.customCards(lastTuesday, lastTuesday, false);
  const cell = res.cards.find((c) => c.userId === main.u1).cells.codeforces;
  assert.equal(cell.cur, 0);
  assert.equal(cell.approx, false);
});

// ===== C. 多成员 × 多平台；仅 AC 平台无 attempts 元信息 =====
test('仅 AC 平台：coverage=accepted、attempts_known=false、行上无 attempts_before', () => {
  const out = main.store.userPlatforms(main.u2, ['codeforces', 'atcoder', 'qoj']);
  assert.deepEqual(out.platforms.map((p) => p.platform).sort(), ['atcoder', 'codeforces', 'qoj']);
  for (const p of out.platforms) assert.equal(p.coverage, 'accepted');
  assert.equal(out.record_summary.coverage, 'partial');
  assert.ok(out.records.length >= 3);
  assert.ok(out.records.every((r) => !Object.hasOwn(r, 'attempts_before')));

  const grouped = main.store.userPlatforms(main.u2, ['codeforces', 'atcoder', 'qoj'], null, null, false, { grouped: true });
  assert.ok(grouped.problem_groups.length >= 3);
  assert.ok(grouped.problem_groups.every((g) => g.attempts_known === false));
  assert.equal(grouped.record_summary.coverage, 'partial');
});

test('cards 多成员多平台：每张卡片覆盖全部平台，u2 本期首次 AC 计数正确', () => {
  const res = main.store.cards('week', false);
  const ids = res.cards.map((c) => c.userId).sort();
  assert.deepEqual(ids, [main.u1, main.u2, main.u3].sort());
  for (const card of res.cards) assert.equal(Object.keys(card.cells).length, 6);
  const u2 = res.cards.find((c) => c.userId === main.u2);
  assert.equal(u2.cells.atcoder.cur, 1);
  assert.equal(u2.cells.atcoder.cur_first, 1);
  assert.equal(u2.cells.codeforces.cur, 1);
  assert.equal(u2.cells.qoj.prev, 1);
});

// ===== D. 洛谷合成行：不进提交记录，但保留当日明细 =====
test('洛谷合成行不出现在 userPlatforms，活动量口径为 activity', () => {
  const out = main.store.userPlatforms(main.u3, ['luogu']);
  const lg = out.platforms.find((p) => p.platform === 'luogu');
  assert.equal(lg.coverage, 'activity');
  assert.equal(lg.activity, 5);
  assert.equal(lg.first_ac, null);
  assert.equal(lg.unique_ac, null);
  assert.equal(lg.accepted_submissions, null);
  assert.equal(lg.submission_total, 0);
  assert.equal(out.records.length, 0);
  assert.equal(out.total, 0);
  assert.ok(!out.records.some((r) => String(r.submission_id).startsWith('lg-')));
  assert.equal(out.record_summary.total, 0);
  assert.equal(out.record_summary.coverage, 'complete'); // 活动量平台也算完整覆盖

  const grouped = main.store.userPlatforms(main.u3, ['luogu'], null, null, false, { grouped: true });
  assert.equal(grouped.problem_groups.length, 0);
});

test('洛谷合成行保留在 dayDetail，cards 按活动量并标 approx', () => {
  const detail = main.store.dayDetail(today, main.u3, 'luogu');
  assert.equal(detail.items.length, 1);
  assert.equal(detail.items[0].submission_id, `lg-${today}`);
  assert.ok(detail.aggregates.some((a) => a.metric === 'activity' && a.count === 5));

  const res = main.store.cards('week', false);
  const cell = res.cards.find((c) => c.userId === main.u3).cells.luogu;
  assert.equal(cell.approx, true);
  assert.equal(cell.cur, 5);
  assert.equal(cell.cur_first, 5);
});

// ===== E. 语言搜索、分组 search_scoped、summary 统计全部匹配、coverage =====
test('按语言搜索：分组 search_scoped=true，record_summary 统计全部匹配而非单页', () => {
  const out = search.store.userPlatforms(search.u6, ['codeforces', 'qoj'], null, null, false, {
    q: 'python',
    limit: 2,
    offset: 0,
  });
  assert.equal(out.total, 4); // 全部匹配，不受 limit 影响
  assert.equal(out.records.length, 2); // 单页
  assert.equal(out.record_summary.total, 4);
  assert.equal(out.record_summary.accepted, 3);
  assert.equal(out.record_summary.attempts, 1);
  assert.equal(out.record_summary.coverage, 'partial');
  assert.ok(out.records.every((r) => String(r.language).toLocaleLowerCase().includes('python')));

  const page2 = search.store.userPlatforms(search.u6, ['codeforces', 'qoj'], null, null, false, {
    q: 'python',
    limit: 2,
    offset: 2,
  });
  const ids = [...out.records, ...page2.records].map((r) => r.submission_id);
  assert.equal(ids.length, 4);
  assert.equal(new Set(ids).size, 4);

  const grouped = search.store.userPlatforms(search.u6, ['codeforces', 'qoj'], null, null, false, {
    q: 'python',
    limit: 2,
    grouped: true,
  });
  assert.equal(grouped.total, 3); // 3 个匹配题目，不受 limit=2 截断
  assert.equal(grouped.problem_groups.length, 2);
  assert.ok(grouped.problem_groups.every((g) => g.search_scoped === true));
  const gA = grouped.problem_groups.find((g) => g.problem_id === 'A');
  const gE = grouped.problem_groups.find((g) => g.problem_id === 'E');
  assert.ok(gA && gE);
  assert.equal(gA.accepted_count, 1);
  assert.equal(gA.attempts_total, 1);
  assert.equal(gA.attempts_known, true);
  assert.equal(gE.accepted_count, 1);
  assert.equal(gE.attempts_total, 0);
  assert.equal(gE.attempts_known, false);
});

test('无搜索时分组的 search_scoped=false，attempts_known 按平台能力区分', () => {
  const grouped = search.store.userPlatforms(search.u6, ['codeforces', 'qoj'], null, null, false, { grouped: true });
  assert.equal(grouped.total, 6);
  assert.ok(grouped.problem_groups.every((g) => g.search_scoped === false));
  for (const g of grouped.problem_groups) {
    assert.equal(g.attempts_known, g.platform === 'codeforces');
  }
});

test('record_summary.coverage：全部 attempts/activity 才 complete，否则 partial', () => {
  assert.equal(search.store.userPlatforms(search.u6, ['codeforces']).record_summary.coverage, 'complete');
  assert.equal(search.store.userPlatforms(search.u6, ['qoj']).record_summary.coverage, 'partial');
  const narrow = search.store.userPlatforms(search.u6, ['codeforces'], null, null, false, { limit: 1 });
  assert.equal(narrow.total, 5);
  assert.equal(narrow.records.length, 1);
  assert.equal(narrow.record_summary.total, 5); // 仍统计全部匹配，而不是当前页
  assert.equal(narrow.record_summary.accepted, 3);
  assert.equal(narrow.record_summary.attempts, 2);
});

// ===== F. 超过 5000 条的分页 =====
test('userPlatforms 超过 5000 条：limit 上限 5000，offset 分页且 summary 为全量', () => {
  const first = pager.store.userPlatforms(pager.u7, ['qoj'], null, null, false, { limit: 9000 });
  assert.equal(first.limit, 5000);
  assert.equal(first.records.length, 5000);
  assert.equal(first.total, 6001);
  assert.equal(first.record_summary.total, 6001);
  assert.equal(first.record_summary.accepted, 6001);
  assert.equal(first.record_summary.attempts, 0);
  assert.equal(first.record_summary.coverage, 'partial');

  const second = pager.store.userPlatforms(pager.u7, ['qoj'], null, null, false, { limit: 5000, offset: 5000 });
  assert.equal(second.records.length, 1001);
  assert.equal(second.offset, 5000);
  assert.ok(first.records[first.records.length - 1].epoch_second >= second.records[0].epoch_second);

  const beyond = pager.store.userPlatforms(pager.u7, ['qoj'], null, null, false, { limit: 5000, offset: 6001 });
  assert.equal(beyond.records.length, 0);

  // 前两页拼起来必须恰好覆盖全部 6001 条且无重复（倒序分页不重不漏）
  const ids = [...first.records, ...second.records].map((r) => r.submission_id);
  assert.equal(ids.length, 6001);
  assert.equal(new Set(ids).size, 6001);
});

// ===== G. adminOnly 过滤 =====
test('adminOnly 用户：访客不可见/不可查询，管理员视角可见', () => {
  assert.throws(() => main.store.userPlatforms(main.u5), /用户不存在/);
  assert.throws(() => main.store.userPlatforms(main.u5, null, null, null, false), /用户不存在/);

  const asAdmin = main.store.userPlatforms(main.u5, ['codeforces'], null, null, true);
  assert.equal(asAdmin.userId, main.u5);
  assert.equal(asAdmin.records.length, 1);

  const guest = main.store.cards('week', false);
  assert.ok(!guest.cards.some((c) => c.userId === main.u5));

  const admin = main.store.cards('week', true);
  const hidden = admin.cards.find((c) => c.userId === main.u5);
  assert.ok(hidden, '管理员视角应包含 adminOnly 用户');
  assert.equal(hidden.cells.codeforces.cur, 1);
  assert.equal(hidden.cells.codeforces.cur_first, 1);
});

// ---------- 报告 ----------
let pass = 0;
let fail = 0;
for (const item of results) {
  if (item.ok) {
    pass += 1;
    console.log(`  PASS  ${item.name}`);
  } else {
    fail += 1;
    console.log(`  FAIL  ${item.name}`);
    const message = String(item.err && item.err.message ? item.err.message : item.err);
    for (const line of message.split('\n')) console.log(`        ${line}`);
  }
}
console.log(`\n${pass} passed, ${fail} failed, ${results.length} total`);
console.log(`基准日：today=${today} monday=${monday} lastWeek=${lastMonday}~${lastTuesday}`);

for (const dir of dirs) {
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
}

process.exitCode = fail ? 1 : 0;
