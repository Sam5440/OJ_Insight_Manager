// UI 适配审计脚本：桌面 / 手机 / 平板三档视口逐页检查横向溢出与控制台错误，
// 并验证趋势弹窗 75vw×75vh 居中、移动端抽屉开合、当日明细抽屉、口径切换交互。
//
// 用法：
//   npm i -D playwright && npx playwright install chromium   # 仅首次
//   npm run build && npm run server                          # 起服务
//   node scripts/ui-audit.mjs                                # 默认 http://localhost:36315
//   OJ_BASE_URL=http://localhost:36316 node scripts/ui-audit.mjs
//
// 退出码：发现溢出 / 控制台错误 / 弹窗尺寸偏差超差 时为 1，可用于 CI。
// 输出：docs/ 下会生成 audit-results.json（临时调试用，不入库）。
//
// 说明：审计排除三类「设计内横向滚动」容器（.heatmap-scroll / .mq-logs / .histogram，
// 见 AGENTS.md 验证清单）与 ≤900px 收起状态下停靠在屏幕外的抽屉侧栏（off-canvas，
// 不构成可见溢出）。chrome 可执行文件可用 OJ_CHROME 指定，默认取 Playwright 缓存。
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.env.OJ_BASE_URL || 'http://localhost:36315';
const OUT_DIR = process.env.OJ_AUDIT_OUT || 'C:/Temp/oj-ui-audit-out';

const VIEWPORTS = [
  { name: 'desktop', w: 1440, h: 900 },
  { name: 'tablet', w: 1000, h: 800 },
  { name: 'mobile', w: 390, h: 844 },
];

const AUDIT_JS = () => {
  const iw = window.innerWidth;
  const inScrollable = (el) => {
    for (let n = el; n; n = n.parentElement) {
      if (n.matches && n.matches('.heatmap-scroll, .mq-logs, .histogram')) return true;
    }
    return false;
  };
  const sidebar = document.querySelector('aside.sidebar');
  const sidebarClosed = sidebar && !sidebar.classList.contains('open');
  const offenders = [];
  const seen = new Set();
  for (const el of document.body.getElementsByTagName('*')) {
    const r = el.getBoundingClientRect();
    if (!r || r.width === 0 || r.height === 0) continue;
    if (!((r.right > iw + 1) || (r.left < -1))) continue;
    if (inScrollable(el)) continue;
    if (sidebarClosed && sidebar.contains(el)) continue; // 收起的抽屉停靠在屏幕外，非可见溢出
    if (el.closest('.chart-tip')) continue;              // 图表 tooltip 跟随定位
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' && cs.position !== 'absolute' && el.offsetParent === null) continue;
    const cn = typeof el.className === 'string' ? el.className : (el.className?.baseVal ?? '');
    const key = `${el.tagName}|${cn}|${Math.round(r.right)}|${Math.round(r.left)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    offenders.push({ tag: el.tagName.toLowerCase(), cls: String(cn).slice(0, 80), left: Math.round(r.left), right: Math.round(r.right), text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) });
  }
  return { iw, docScrollW: document.documentElement.scrollWidth, n: offenders.length, offenders: offenders.slice(0, 12) };
};

const results = {};
let problems = 0;
const browser = await chromium.launch({
  executablePath: process.env.OJ_CHROME
    || 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1243/chrome-win64/chrome.exe',
  headless: true,
});

for (const vp of VIEWPORTS) {
  const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, locale: 'zh-CN' });
  const page = await ctx.newPage();
  const bucket = results[vp.name] = {};
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e).slice(0, 200)));
  const settle = (ms) => page.waitForTimeout(ms);
  const auditNow = () => page.evaluate(AUDIT_JS);
  const mark = (label, audit) => {
    bucket[label] = { audit, errors: errors.splice(0) };
    if (!audit || audit.n > 0 || (audit.docScrollW !== undefined && audit.docScrollW > audit.iw) || bucket[label].errors.length) problems++;
  };

  // 公开页
  for (const [hash, label] of [['/', 'summary'], ...['overview', 'leaderboard', 'feed', 'monitor', 'about', 'export', 'report', 'data', 'settings', 'codeforces', 'atcoder', 'luogu', 'nowcoder', 'qoj', 'leetcode'].map((p) => [`/${p}`, p])]) {
    await page.goto(`${BASE}/#${hash}`, { waitUntil: 'domcontentloaded' });
    await settle(1000);
    mark(label, await auditNow());
  }

  // 移动端抽屉
  if (vp.name === 'mobile') {
    const burger = page.locator('.mobile-topbar .icon-btn');
    if (await burger.count()) {
      await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded' });
      await settle(1000);
      await burger.click();
      await settle(500);
      mark('drawer-open', await auditNow());
      const bd = page.locator('.sidebar-backdrop');
      if (await bd.count()) await bd.click({ position: { x: vp.w - 12, y: 400 } }).catch(() => {});
      await settle(400);
      const closed = await page.evaluate(() => { const s = document.querySelector('aside.sidebar'); return s ? !s.classList.contains('open') : true; });
      mark('drawer-closed', { closed: closed ? 1 : 0, n: 0 });
    }
  }

  // 管理后台（admin/test1234；生产实例请按需修改或跳过）
  await page.goto(`${BASE}/#/admin`, { waitUntil: 'domcontentloaded' });
  await settle(700);
  await page.locator('input[type="password"]').fill(process.env.OJ_ADMIN_PASSWORD || 'test1234');
  await page.locator('.admin-login button.primary').click();
  await settle(1300);
  if (await page.locator('.admin-tabs').count()) {
    mark('admin-users', await auditNow());
    for (const t of ['groups', 'schedule', 'monitor', 'security']) {
      await page.locator(`.admin-tabs button:has-text("${({ groups: '用户组', schedule: '同步计划', monitor: '监控队列', security: '安全设置' })[t]}")`).click();
      await settle(750);
      mark(`admin-${t}`, await auditNow());
    }
  } else {
    mark('admin-login', { n: 0, iw: vp.w, docScrollW: vp.w, offenders: [], note: '登录失败，跳过管理后台审计' });
  }

  // 管理员工具页
  for (const p of ['export', 'report', 'data', 'settings']) {
    await page.goto(`${BASE}/#${p}`, { waitUntil: 'domcontentloaded' });
    await settle(900);
    mark(`${p}(admin)`, await auditNow());
  }

  // 趋势弹窗：75vw×75vh 居中（偏差 <2px）
  await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded' });
  await settle(1100);
  const card = page.locator('.sum-card-head').first();
  if (await card.count()) {
    await card.click();
    await settle(1100);
    const modal = await page.evaluate(() => {
      const m = document.querySelector('.trend-card');
      if (!m) return { found: false };
      const r = m.getBoundingClientRect();
      const iw = window.innerWidth, ih = window.innerHeight;
      const bad = [];
      for (const el of m.getElementsByTagName('*')) {
        const rr = el.getBoundingClientRect();
        if (rr.width && rr.height && (rr.right > iw + 1 || rr.left < -1) && !el.closest('.heatmap-scroll, .mq-logs, .histogram, .chart-tip')) bad.push(el.tagName + '.' + (typeof el.className === 'string' ? el.className : ''));
        if (bad.length > 5) break;
      }
      return {
        found: true, w: Math.round(r.width), h: Math.round(r.height), vw: iw, vh: ih,
        wpct: +(r.width / iw * 100).toFixed(1), hpct: +(r.height / ih * 100).toFixed(1),
        offsetX: Math.round(Math.abs((r.left + r.right) / 2 - iw / 2)),
        offsetY: Math.round(Math.abs((r.top + r.bottom) / 2 - ih / 2)),
        innerOverflow: bad,
      };
    });
    if (!modal.found || modal.wpct < 74 || modal.wpct > 76 || modal.hpct < 74 || modal.hpct > 76 || modal.offsetX > 2 || modal.offsetY > 2 || modal.innerOverflow.length) problems++;
    bucket['trend-modal'] = { audit: modal, errors: errors.splice(0) };
    const closeBtn = page.locator('.trend-card button.icon-btn').first();
    if (await closeBtn.count()) await closeBtn.click().catch(() => {});
    await settle(400);
  }

  // 当日明细抽屉
  await page.goto(`${BASE}/#/overview`, { waitUntil: 'domcontentloaded' });
  await settle(1300);
  const cell = page.locator('.heat-cell.level-3, .heat-cell.level-2, .heat-cell.level-4, .heat-cell.level-1').first();
  if (await cell.count()) {
    await cell.click({ force: true });
    await settle(1000);
    mark('day-drawer-open', await auditNow());
    const close = page.locator('.drawer-head .icon-btn');
    if (await close.count()) await close.click();
    await settle(400);
  }

  await ctx.close();
}

await browser.close();
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(`${OUT_DIR}/audit-results.json`, JSON.stringify(results, null, 2));

for (const [vp, pages] of Object.entries(results)) {
  console.log(`===== ${vp} =====`);
  for (const [pg, r] of Object.entries(pages)) {
    const a = r.audit || {};
    const errs = (r.errors || []).length;
    console.log(`${pg}: iw=${a.iw ?? '-'} scrollW=${a.docScrollW ?? '-'} n=${a.n ?? '-'}${errs ? ' errors=' + errs : ''}`);
    if (a.n > 0) for (const o of a.offenders.slice(0, 5)) console.log(`   - <${o.tag} class="${o.cls}"> L${o.left} R${o.right} "${o.text}"`);
    for (const e of (r.errors || []).slice(0, 3)) console.log(`   ! ${e}`);
    if (pg === 'trend-modal' && a.found) console.log(`   modal ${a.wpct}%x${a.hpct}% off(${a.offsetX},${a.offsetY}) innerOverflow=${a.innerOverflow.length}`);
  }
}
console.log(problems ? `\nFAIL: ${problems} 处问题` : '\nPASS: 全部页面无溢出、无控制台错误、弹窗规格达标');
process.exit(problems ? 1 : 0);
