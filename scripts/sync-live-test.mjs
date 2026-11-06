// 同步功能线上实测：错误路径 → 增量同步 → 幂等复跑 → 全量重建 → sync_all 并发防护与整轮刷新
// 用法（对目标实例执行，会用真实账号访问上游 OJ）：
//   OJ_BASE_URL=http://localhost:36315 OJ_TOKEN=<管理员token> OJ_TEST_USER=<userId> \n//   OJ_DATA_FILE=<数据文件路径> node scripts/sync-live-test.mjs
// 前置：自动同步轮次已结束（队列为空）；DATA_FILE 用于读取本地缓存做前后对比。
const BASE = process.env.OJ_BASE_URL || 'http://localhost:36315';
const TOKEN = process.env.OJ_TOKEN || '';
const USER = process.env.OJ_TEST_USER || '';
const PLATFORM = process.env.OJ_TEST_PLATFORM || 'codeforces';
const DATA_FILE = process.env.OJ_DATA_FILE || '';
const { readFileSync } = await import('node:fs');
const results = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};
const api = async (path, opts = {}) => {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { 'content-type': 'application/json', ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}), ...(opts.headers || {}) },
  });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// —— 基线（从沙盒数据文件读取）——
const snapshot = () => {
  const j = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
  const subs = j.submissions.filter((s) => s.userId === USER && s.platform === PLATFORM);
  const ids = new Set(subs.map((s) => s.submission_id));
  const st = j.syncState[`${USER}:${PLATFORM}`] || {};
  return {
    total: subs.length, distinct: ids.size, dup: subs.length - ids.size,
    cursor: st.cursor_epoch || 0, status: st.status, message: st.message || '',
    lastSuccess: st.last_success || 0,
  };
};

console.log('== 基线 ==');
const base = snapshot();
console.log(`徐千芊/CF: total=${base.total} distinct=${base.distinct} dup=${base.dup} cursor=${base.cursor} status=${base.status}`);

// —— L1 手动增量同步 ——
console.log('\n== L1 手动增量同步 ==');
{
  const t0 = Date.now();
  const r = await api('/api/sync', { method: 'POST', body: JSON.stringify({ userId: USER, platform: PLATFORM, full: false }) });
  const ms = Date.now() - t0;
  const after = snapshot();
  rec('L1.1 增量同步返回 ok', r.status === 200 && r.body?.status === 'ok', JSON.stringify(r.body));
  rec('L1.2 无重复 submission_id', after.dup === 0, `dup=${after.dup}`);
  rec('L1.3 cursor 未回退', after.cursor >= base.cursor, `${base.cursor} -> ${after.cursor}`);
  rec('L1.4 状态为 ok', after.status === 'ok', `message=${after.message}`);
  rec('L1.5 耗时合理(<60s)', ms < 60000, `${ms}ms`);
  console.log(`   message: ${r.body?.message}  耗时 ${ms}ms`);
}

// —— L2 幂等复跑 ——
console.log('\n== L2 增量幂等复跑 ==');
{
  const before = snapshot();
  const r = await api('/api/sync', { method: 'POST', body: JSON.stringify({ userId: USER, platform: PLATFORM, full: false }) });
  const after = snapshot();
  rec('L2.1 复跑成功', r.body?.status === 'ok', JSON.stringify(r.body));
  rec('L2.2 数据条数不变', after.total === before.total, `${before.total} -> ${after.total}`);
  rec('L2.3 无新增', /新增 0/.test(after.message), after.message);
  rec('L2.4 无重复', after.dup === 0);
}

// —— L3 全量重建 ——
console.log('\n== L3 全量重建 ==');
{
  const before = snapshot();
  const t0 = Date.now();
  const r = await api('/api/sync', { method: 'POST', body: JSON.stringify({ userId: USER, platform: PLATFORM, full: true }) });
  const ms = Date.now() - t0;
  const after = snapshot();
  rec('L3.1 全量重建成功', r.body?.status === 'ok', JSON.stringify(r.body));
  rec('L3.2 条数不少于增量前', after.total >= before.total, `${before.total} -> ${after.total}`);
  rec('L3.3 全量后无重复', after.dup === 0);
  rec('L3.4 cursor 不小于增量值', after.cursor >= before.cursor, `${before.cursor} -> ${after.cursor}`);
  rec('L3.5 耗时记录', true, `${ms}ms`);
}

// —— L4 sync_all 并发防护 + 一键刷新 ——
console.log('\n== L4 一键刷新全部用户（增量） ==');
{
  const r1 = await api('/api/admin/sync_all', { method: 'POST', body: JSON.stringify({ full: false }) });
  rec('L4.1 首次入队成功', r1.status === 200 && r1.body?.enqueued > 0, JSON.stringify(r1.body));
  const r2 = await api('/api/admin/sync_all', { method: 'POST', body: JSON.stringify({ full: false }) });
  rec('L4.2 一轮未完成时第二次被拒(409)', r2.status === 409, JSON.stringify(r2.body));
  const t0 = Date.now();
  let remaining = -1;
  for (let i = 0; i < 200; i++) {
    await sleep(5000);
    const h = await api('/api/health');
    remaining = h.body?.scheduler?.sync_all_remaining ?? -1;
    process.stdout.write(`   remaining=${remaining}\n`);
    if (remaining === 0) break;
  }
  const ms = Date.now() - t0;
  rec('L4.3 整轮完成（remaining=0）', remaining === 0, `耗时 ${Math.round(ms / 1000)}s`);
}

// —— L5 全员终态检查 ——
console.log('\n== L5 全员状态终检 ==');
{
  const j = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
  const j2 = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
  const users = j.users;
  const rows = [];
  let syncing = 0, errors = 0, okCount = 0;
  for (const u of users) {
    for (const [p, v] of Object.entries(j.syncState)) {
      if (!v || !j.accounts[u.id]?.[p]?.account) continue;
      if (!v.account) continue;
      const [uid, plat] = p.split(':');
      if (uid !== u.id) continue;
      rows.push({ user: u.name, platform: plat, status: v.status, message: v.message });
      if (v.status === 'syncing') syncing++;
      if (v.status === 'error' || v.status === 'auth_required') errors++;
      if (v.status === 'ok') okCount++;
    }
  }
  rec('L5.1 无残留 syncing 状态', syncing === 0, `syncing=${syncing}`);
  rec('L5.2 错误数记录', true, `ok=${okCount} error/auth=${errors}`);
  const errs = rows.filter((r) => r.status === 'error' || r.status === 'auth_required');
  for (const e of errs) console.log(`   ${e.user}/${e.platform}: [${e.status}] ${e.message}`);
}

console.log(`\n===== 线上测试完成：${results.filter((r) => r.pass).length} 通过 / ${results.filter((r) => !r.pass).length} 失败 =====`);
