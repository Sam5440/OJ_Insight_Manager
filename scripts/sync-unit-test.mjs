// 同步链路单元测试（无网络）：调度器槽位/错峰、限流网关释放、LeetCode rating 请求体、重启状态恢复
import { Scheduler } from '../server/scheduler.mjs';
import { gate } from '../server/gate.mjs';
import { fetchRatingHistory, fetchPlatform } from '../server/sync.mjs';
import { atcoderRatingColor } from '../server/platforms.mjs';
import { Store } from '../server/store.mjs';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let pass = 0, fail = 0;
const ok = (cond, name, detail = '') => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
};

// ---------- 日期假时钟：让 new Date()/Date.now() 都锚定到 FAKE_NOW ----------
const RealDate = Date;
let FAKE_NOW = 0;
class FakeDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(FAKE_NOW);
    else super(...args);
  }
  static now() { return FAKE_NOW; }
}
function withFakeDate(fn) {
  globalThis.Date = FakeDate;
  try { return fn(); } finally { globalThis.Date = RealDate; }
}
// 异步版本：补跑完调度器 Promise 队列后再恢复时钟
async function withFakeDateAsync(fn) {
  globalThis.Date = FakeDate;
  try { return await fn(); } finally { globalThis.Date = RealDate; }
}

// 可控的 Store 桩：只提供调度器用到的接口
function stubStore(schedule, users) {
  return {
    data: { accounts: Object.fromEntries(users.map((u) => [u.id, { codeforces: { account: 'x' } }])) },
    scheduleSettings: () => schedule,
    listUsers: () => users,
    notifySettings: () => ({ weekly_report: false }),
    lastReportWeekStart: () => '2026-01-01',
    setLastReportWeekStart: () => {},
    maybeAutoBackup: () => {},
    persist: () => {},
  };
}

// 以「今天的 H:00」为槽位锚点构造 FAKE_NOW（H = startHour），返回相对于槽位的分钟偏移工具
function makeFakeNowAt(startHour, minutePastSlot) {
  const base = new RealDate();
  base.setHours(startHour, 0, 0, 0);
  FAKE_NOW = base.getTime() + minutePastSlot * 60 * 1000;
  return FAKE_NOW;
}

const makeUsers = (n) => Array.from({ length: n }, (_, i) => ({ id: `u${i}`, name: `U${i}` }));

// ===========================================================================
console.log('\n== T1 调度器：错峰用户在 MAX_LAG(30min) 后是否被截断 ==');
{
  const users = makeUsers(13); // 与生产一致：13 用户
  const calls = [];
  const sched = new Scheduler(stubStore({ enabled: true, startHour: 10, intervalHours: 4, userStaggerMinutes: 10 }, users),
    async (uid, p) => { calls.push([uid, p]); });

  const firedUsers = await withFakeDateAsync(async () => {
    makeFakeNowAt(10, 2); // 槽位后 2 分钟开始，每 30s 一次 tick，推进 130 分钟
    for (let t = 0; t < 130 * 2; t++) {
      sched.tick().catch(() => {});
      FAKE_NOW += 30 * 1000;
    }
    await sched.queue; // 等队列跑完（含串行微任务）
    return [...new Set(calls.map(([uid]) => uid))].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  });

  console.log(`   实际触发用户: ${firedUsers.join(', ') || '（无）'}（共 ${firedUsers.length}/13）`);
  ok(firedUsers.length === 13, 'T1.1 全部 13 个用户都应被调度（错峰 10min × 13 人 = 120min > MAX_LAG 30min）',
    `仅 ${firedUsers.length} 个触发`);
}

console.log('\n== T1b 调度器：错峰 1min 时全部用户可触发 ==');
{
  const users = makeUsers(13);
  const calls = [];
  const sched = new Scheduler(stubStore({ enabled: true, startHour: 10, intervalHours: 4, userStaggerMinutes: 1 }, users),
    async (uid, p) => { calls.push([uid, p]); });
  const n = await withFakeDateAsync(async () => {
    makeFakeNowAt(10, 2);
    for (let t = 0; t < 40 * 2; t++) { sched.tick().catch(() => {}); FAKE_NOW += 30 * 1000; }
    await sched.queue;
    return [...new Set(calls.map(([uid]) => uid))].length;
  });
  ok(n === 13, 'T1b.1 错峰 1min 时 13 个用户全部触发', `实际 ${n}`);
}

console.log('\n== T1c 调度器：错过槽位超过 30 分钟不补跑 ==');
{
  const users = makeUsers(2);
  const calls = [];
  const sched = new Scheduler(stubStore({ enabled: true, startHour: 10, intervalHours: 4, userStaggerMinutes: 0 }, users),
    async (uid, p) => { calls.push([uid, p]); });
  const n = await withFakeDateAsync(async () => {
    makeFakeNowAt(10, 47); // 已错过 47 分钟（>30）
    sched.tick().catch(() => {});
    FAKE_NOW += 60 * 1000;
    sched.tick().catch(() => {});
    await sched.queue;
    return calls.length;
  });
  ok(n === 0, 'T1c.1 错过 47min 的槽位不补跑', `实际触发 ${n} 次`);
}

console.log('\n== T1d 调度器：停用时完全不触发 ==');
{
  const users = makeUsers(3);
  const calls = [];
  const sched = new Scheduler(stubStore({ enabled: false, startHour: 10, intervalHours: 4, userStaggerMinutes: 1 }, users),
    async (uid, p) => { calls.push([uid, p]); });
  await withFakeDateAsync(async () => {
    makeFakeNowAt(10, 2);
    for (let t = 0; t < 20; t++) { sched.tick().catch(() => {}); FAKE_NOW += 30 * 1000; }
    await sched.queue;
  });
  ok(calls.length === 0, 'T1d.1 enabled=false 时零触发');
}

console.log('\n== T1e 调度器：同一槽位不重复触发 ==');
{
  const users = makeUsers(2);
  const calls = [];
  const sched = new Scheduler(stubStore({ enabled: true, startHour: 10, intervalHours: 4, userStaggerMinutes: 0 }, users),
    async (uid, p) => { calls.push([uid, p]); });
  await withFakeDateAsync(async () => {
    makeFakeNowAt(10, 5);
    for (let t = 0; t < 10; t++) { sched.tick().catch(() => {}); FAKE_NOW += 30 * 1000; }
    await sched.queue;
  });
  ok(calls.length === 12, 'T1e.1 两个用户各触发一次不重复（2 用户 × 6 平台 = 12 次平台级调用）', `实际 ${calls.length}`);
}

console.log('\n== T1f sync_all 并发防护 ==');
{
  const users = makeUsers(3);
  let resolveFirst;
  const gate = new Promise((r) => { resolveFirst = r; });
  const sched = new Scheduler(stubStore({ enabled: false, startHour: 10, intervalHours: 4, userStaggerMinutes: 0 }, users),
    async (uid, p) => { await gate; });
  const r1 = sched.enqueueAll(false, 'manual');
  const r2 = sched.enqueueAll(false, 'manual'); // 一轮未完成 → 应为 null
  resolveFirst();
  await new Promise((r) => setTimeout(r, 50));
  ok(r1 && r1.enqueued === 3, 'T1f.1 首次 sync_all 入队 3 个用户');
  ok(r2 === null, 'T1f.2 一轮未完成时第二次 sync_all 返回 null（409）');
}

// ===========================================================================
console.log('\n== T2 LeetCode rating 历史：GraphQL 请求体是否双重编码 ==');
{
  let captured = null;
  globalThis.fetch = async (url, opts) => {
    captured = { url, body: opts.body };
    return { ok: true, status: 200, text: async () => JSON.stringify({ data: { userContestRankingHistory: [] } }) };
  };
  try {
    await fetchRatingHistory('leetcode', { account: 'someuser' });
    const b = captured && captured.body;
    const doubleEncoded = typeof b === 'string' && b.trimStart().startsWith('"');
    console.log(`   实际请求体前 60 字符: ${String(b).slice(0, 60)}`);
    ok(!doubleEncoded, 'T2.1 请求体应是 JSON 对象而非双重编码字符串',
      doubleEncoded ? 'JSON.stringify 被执行了两次（双重编码）' : '');
  } finally {
    delete globalThis.fetch;
  }
}

// ===========================================================================
console.log('\n== T3 gate：响应体读取抛异常时是否释放占位 ==');
{
  globalThis.fetch = async () => ({
    ok: true, status: 200,
    text: async () => { throw new Error('mid-body network boom'); },
  });
  try {
    let threw = false;
    try { await fetchPlatform('atcoder', { account: 'someuser' }, true, 0); } catch { threw = true; }
    const stat = gate.snapshotHosts().find((h) => h.platform === 'atcoder.jp');
    const running = stat ? stat.running : 0;
    ok(threw, 'T3.1 响应体读取失败抛出异常');
    ok(running === 0, 'T3.2 gate 占位被释放（running 回到 0）', `running=${running}（泄漏）`);
  } finally {
    delete globalThis.fetch;
  }
}

// ===========================================================================
console.log('\n== T4 重启后残留 syncing 状态的恢复 ==');
{
  const dir = mkdtempSync(join(tmpdir(), 'oj-store-test-'));
  try {
    const dataPath = join(dir, 'data', 'oj-insight.json');
    mkdirSync(join(dir, 'data'), { recursive: true });
    writeFileSync(dataPath, JSON.stringify({
      groups: [], users: [{ id: 'u1', name: 'A', createdAt: 0 }],
      accounts: {}, submissions: [], dailyCounts: [], dailyAggregates: [],
      platformStats: {}, difficultyStats: [], ratings: [], reports: [], shares: [],
      auth: null,
      syncState: { 'u1:codeforces': { account: 'x', status: 'syncing', message: '正在同步', last_attempt: 1, last_success: null, cursor_epoch: 0 } },
    }));
    const store = new Store({ rootDir: dir });
    const st = store.data.syncState['u1:codeforces'];
    console.log(`   重启后状态: ${st.status} / ${st.message}`);
    ok(st.status !== 'syncing', 'T4.1 重启后 syncing 状态应被纠正（不得永远显示正在同步）');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ===========================================================================
console.log('\n== T5 AtCoder 段位色标 ==');
{
  const band = atcoderRatingColor(2600);
  ok(band?.key === 'orange', 'T5.1 2600 属于橙段', String(band?.key));
  ok(atcoderRatingColor(399)?.key === 'gray', 'T5.2 399 属于灰段');
  ok(atcoderRatingColor(400)?.key === 'brown', 'T5.3 400 进入茶段');
  ok(atcoderRatingColor(3000)?.key === 'red', 'T5.4 超出上限归红段');
  ok(atcoderRatingColor(0) === null, 'T5.5 未定级（0 分）不归入任何段位');
  ok(atcoderRatingColor(null) === null, 'T5.6 空值不归入任何段位');
}

// ===========================================================================
// T6：增量同步游标不得越过上游尚未收录的提交
console.log('\n== T6 AtCoder 增量同步回溯窗口 ==');
{
  // 游标｜本地已同步到的最后一条（2026-12-05）
  const CURSOR = 1796477786;
  const seen = [];
  // 用最少的桩替代网络：kenkoooo 在 from_second 之后返回一条「迟到的」旧提交
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    if (u.host.endsWith('kenkoooo.com')) {
      // 题库 / 难度表资源：给出最小可用形态，让 provider 能继续走到提交接口
      if (u.pathname.endsWith('/problems.json')) {
        return new Response(JSON.stringify([{ id: 'abc999_a', title: 'A', contest_id: 'abc999' }]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (u.pathname.endsWith('/problem-models.json')) {
        return new Response(JSON.stringify({ abc999_a: { difficulty: 100 } }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      seen.push(Number(u.searchParams.get('from_second')));
      // 该用户此刻「上游才收录」的一条提交，时间早于游标之后的同步时刻
      const late = { id: 1, epoch_second: CURSOR + 3600, problem_id: 'abc999_a', contest_id: 'abc999', user_id: 'u', language: 'C++', point: 100, length: 10, result: 'AC', execution_time: 5 };
      return new Response(JSON.stringify(seen.length === 1 ? [late] : []), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  // gate 的放行定时器是 unref 的，测试进程里需要自己握住事件循环，否则会提前退出
  const keep = setInterval(() => {}, 200);
  try {
    const remote = await fetchPlatform('atcoder', { account: 'u', secret: '' }, false, CURSOR);
    const from = seen[0];
    ok(from < CURSOR, 'T6.1 增量同步从游标之前开始（保留回溯窗口）', String(from));
    ok(remote.submissions.length === 1, 'T6.2 回溯窗口内的迟到提交被拉取到', String(remote.submissions.length));
    ok(remote.cursorEpoch >= CURSOR + 3600, 'T6.3 游标推进到已拉到的最新提交', String(remote.cursorEpoch));
  } finally {
    clearInterval(keep);
    globalThis.fetch = realFetch;
  }
}

console.log(`\n===== 单元测试完成：${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail ? 1 : 0);
