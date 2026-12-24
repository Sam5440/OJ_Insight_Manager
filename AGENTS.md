# AGENTS.md — OJ Insight Manager 开发指南

> 本文件面向后续参与开发的 AI 编码代理与人类协作者。改动前请通读「架构」「硬性约定」「踩坑记录」三节。

## 项目是什么

**OJ_Insight Manager**（`sam5440/OJ_Insight_Manager`）是基于 [Whalica/OJ_Insight](https://github.com/Whalica/OJ_Insight) v0.2.0 的二次开发版本：一个多平台（Codeforces / AtCoder / 洛谷 / 牛客 / QOJ / LeetCode）刷题数据聚合面板。

存在**两套运行时，共享同一前端**：

| 运行时 | 后端 | 说明 |
|---|---|---|
| 桌面版 | Rust (Tauri v2, `src-tauri/`) + SQLite | 原仓库功能，保持可用 |
| Web 版（主要开发方向） | Node ≥22 内置 http（`server/`），零 npm 依赖 | 多用户 + 管理后台 + 调度器 |

前端是同一个 React SPA；`src/lib/api.ts` 通过 `isTauri = '__TAURI_INTERNALS__' in window` 在运行时双分支。Web 版所有新功能只做浏览器分支；桌面分支没有的能力（多用户、管理后台等）返回合理的降级值或直接不支持。

## 目录结构

```
server/                  # Web 后端（纯 ESM .mjs，无第三方依赖）
  index.mjs              # HTTP 路由 + 静态托管 dist/（SPA 回退）
  store.mjs              # 数据存储（JSON 文件持久化）+ 全部查询/统计逻辑
  auth.mjs               # 管理员登录（scrypt+盐）与内存 Bearer token
  scheduler.mjs          # 自动同步调度器（唯一 setInterval 驱动槽位）
  monitor.mjs            # 监控队列快照（活动任务、下次计划时间）
  gate.mjs               # ★ 共享限流计时器 + 最近 200 条请求日志环形缓冲
  sync.mjs               # 六个平台的抓取 provider（getText/getJson/postJson 必须经 gate）
  util.mjs               # PLATFORMS、UTC+8 日界工具、id/时间工具
  data-root/             # 运行数据（gitignore！含账号 Cookie 与密码哈希，严禁提交）
src/
  App.tsx                # 前台 SPA：页面切换、用户切换、hash 同步、权限门
  Admin.tsx              # 管理后台（#/admin）：用户/分组/同步计划/监控/安全 五个 tab
  main.tsx               # hash 路由：#/admin → AdminPage，其余 → App
  lib/api.ts             # ★ API 双分支封装 + adminApi；req() 一律 cache:'no-store'
  lib/export.ts          # 热力图 PNG/SVG 导出 + CSV 导出（浏览器下载 / Tauri 另存为）
  components/            # Sidebar(抽屉)、TrendModal、MonitorBoard、Heatmap、DayDrawer、StatCards
dist/                    # vite 构建产物（gitignore）
```

## 常用命令

```bash
npm install                       # 安装前端依赖
npm run web                       # 构建 + 启动生产服务（默认 0.0.0.0:36315，自动开浏览器）
npm run server                    # 仅启动后端（复用已有 dist/）；--host / HOST 可覆盖绑定地址
npm run dev                       # Vite 开发服 :1420（已代理 /api → :36315，需另起 server）

npm run build                     # tsc && vite build —— 提交前必须零错误
node --check server/index.mjs     # 后端快速语法检查（改哪个查哪个）
cargo check --manifest-path src-tauri/Cargo.toml   # 动了 src-tauri/ 后必须通过
```

调试入口：前台 `http://localhost:36315/#/`，管理后台 `/#/admin`（默认 `admin/qwe123`，可在「安全设置」修改；密码哈希存于数据文件的 `auth` 字段）。

## 数据模型（Web 版）

持久化为单文件 JSON：`server/data-root/data/oj-insight.json`，结构：

```text
groups[]            { id, name, createdAt }
users[]             { id(u_*), name, groupId|null, createdAt, adminOnly? }   // 数组顺序 = 调度错开顺序；adminOnly=仅管理员可见
accounts{}          [userId][platform] -> { account, secret }
submissions[]       { userId, platform, submission_id, problem_key, problem_id,
                      problem_name, problem_url, epoch_second, language, difficulty|null }
dailyCounts[]       { userId, platform, day(YYYY-MM-DD UTC+8), metric, count }
dailyAggregates[]   同上 + note（洛谷/LeetCode 的活动量来源说明）
platformStats{}     "userId:platform" -> { activity_only:'0'|'1', solved_count?,
                      notes(JSON数组字符串), "<uid>:<plat>:first_seen"? -> 见下 }
difficultyStats[]   { userId, platform, label, count, order }    // 有显式值时优先于推导
syncState{}         "userId:platform" -> { account, status, message,
                      last_attempt, last_success, cursor_epoch }
clistRatings{}      "platform:problem_key" -> { rating:number|null, checked_at, platform,
                      problem_key, problem_name, problem_url, matched_url }  // 全成员共享的 Clist Rating 缓存
settings{}          { schedule:{enabled,startHour,intervalHours,userStaggerMinutes},
                      summary:{defaultPeriod:'week'|'month'|'year'|'total'},
                      difficulty:{scheme:'native'|'clist'},   // 方案 A / 方案 B（默认 clist）
                      query:{maxRangeDays},                    // 自定义查询范围上限，默认 0 = 无限制（后台可改 0–36500）
                      clist:{api_key,last_error,last_error_at,last_success_at} }
auth                { username, salt, hash }   // scrypt(password, salt)
```

`metric` 四种口径：`first_ac` / `daily_unique` / `accepted_submissions` / `activity`。
逐题平台由 `_recomputeRawDaily()` 从 submissions 重算前三种；聚合型平台（洛谷、LeetCode）只写外部给的活动量到 `activity`。

**序列化命名约定（极易踩坑）**：对外 JSON 一律 snake_case（如 `epoch_second`、`cached_records`、`metric_available`）；仅两个例外使用 camelCase——`StorageInfo` 与 `UpdateInfo`（沿用原 Rust serde 配置）。新增字段请遵循同一规则。

## HTTP API 契约

公开（无需登录，CORS \*，响应一律 `cache-control: no-store`）：

```
GET  /api/health | storage_info | users | public_settings | check_updates
     // public_settings 额外返回 difficulty_scheme（native|clist）与 clist_configured
GET  /api/statuses?userId=
GET  /api/cards?period=week|month|year|total[&anchor=YYYY-MM-DD]   // 周期卡片；anchor 回溯历史周/月/年
GET  /api/cards?start=YYYY-MM-DD&end=YYYY-MM-DD                     // 自定义区间卡片（对照=紧邻的前一等长区间）
GET  /api/leaderboard?period=&groupId=&mode=period|global|both   GET /api/summary?limit=&start=&end=
GET  /api/user_trend?userId=&days=30|180[&start=&end=]   GET /api/team_feed?limit=&userId=&groupId=&start=&end=
GET  /api/records?userId=(空=全部)&start=&end=   （CSV 数据源，按时间升序）
GET  /api/monitor                    （监控队列：hosts/platforms/logs，无需登录）
POST /api/snapshot                   { userId, platform|null, startDay, endDay, metric }
POST /api/day_detail                 { day, userId, platform|null }
POST /api/sync                       { userId, platform, full }   // 手动增量/重建
POST /api/open_external              { url }                      // 白名单校验
```

管理（`Authorization: Bearer <token>`；token 为内存 Map，**服务重启即全体登出**）：

```
POST /api/admin/login {username,password} -> {token}
GET  /api/admin/verify | overview
PUT  /api/admin/groups {id|null,name}      DELETE /api/admin/groups/:id
PUT  /api/admin/users  {id|null,name,groupId}   DELETE /api/admin/users/:id   // 删除级联清数据
PUT  /api/admin/users/:id/accounts {platform,account,secret}
POST /api/admin/clear {userId, platform|null}
PUT  /api/admin/settings {schedule?, summary?:{defaultPeriod}, proxy?, theme?, difficulty?:{scheme}, clist?:{api_key?|clear_api_key?}}
POST /api/admin/clist_refresh {force?}   // 手动重跑缺失的 Clist 题目评分补全（需方案 B + API Key；运行中 409）
POST /api/admin/clist_test | luogu_test    // 测试已保存的 Clist API Key / 洛谷 Cookie 可用性（经 gate 与代理，成功/失败会更新 runtime 状态；失败 400）
POST /api/admin/password {oldPassword,newPassword}     POST /api/admin/sync {userId,platform|null,full}
POST /api/admin/sync_all {full}     // 一键刷新全部用户：入队后立即返回 {enqueued, skipped}；一轮未完成时 409；剩余数见 /api/health 的 scheduler.sync_all_remaining
POST /api/admin/logout
```

错误统一 `{ error: string }` + 相应状态码；401 时前端 `adminReq` 会清除本地 token 并要求重新登录。

## 核心机制与硬性约定

### 1. 共享限流计时器（gate.mjs）
对 OJ 的**每一次**出站请求必须走 `gate.acquire(url)` → fetch → `gate.release(url, info)`（`sync.mjs` 的 getText/postJson 已封装）。全局只有一个 `setInterval(120ms)` tick 按各平台 `MIN_GAP` 放行队列（CF≥2100ms、AtCoder/kenkoooo≥1100ms、洛谷≥600ms、牛客≥300ms、QOJ≥400ms、LC≥200ms、clist.by≥6500ms）。不要在 provider 里绕过它直连 fetch；`polite_sleep` 仅作为翻页间的额外礼让保留。release 会写请求日志（环形 200 条），供监控页展示。

### 2. 时间基准全部是 UTC+8
`util.mjs` 的 `dayUtc8 / dayStartEpoch / dayEndEpoch / todayUtc8` 是唯一起点。任何"周/月/年"区间先换算成日期串再比较。卡片周期定义见 `store.cards()`：周从周一开始；`prev` 区间紧邻 `cur`。

### 3. 统计口径
- **难度分数双方案（全局，`settings.difficulty.scheme`，后台「同步与代理」可切换）**：方案 B = `clist`（默认，参考 Codeforces Better! / AtCoder Better!）通过 `server/clist.mjs` 的 `ClistBackfill` 队列向 clist.by `/api/v4/problem/` 按题目 URL 精确匹配评分（`gate` 固定 6.5s 间隔 ≈ 10 次/分钟；需在后台填 API Key 或环境变量 `CLIST_API_KEY`），按 `clistRatings` 全成员共享缓存；未收录/未配置时回退平台可用值（CF 官方 rating、AtCoder 用 kenkoooo 原值做 `400/e^((400-d)/400)` 非负换算、其余 null）。方案 A = `native` 原样返回存储值（AtCoder 可为负数）。**原始 difficulty 始终存储在 submissions/attempts 中，不随方案切换改写**；所有对外读取路径统一走 `store._effectiveDifficulty()`，切换后即时生效。洛谷/LeetCode 仅有聚合 difficultyStats，仍沿用原生标签。
- **Rating 曲线**：`syncOne` 完成后独立抓取 Rating 历史并写入 `ratings`（失败只记日志不阻塞主同步）；支持 Codeforces、AtCoder、牛客（`/acm/contest/rating-history`）与 LeetCode。前台 `RatingPanel` 将全部可用平台合并到同一时间轴图表，图例与坐标使用平台全名，每个节点标注分数；悬停/触摸显示比赛与分数，点击节点展开该平台全部比赛及每次分数变化。
- **提交详情链接与源码读取**：`store._withDifficulty()` 为所有对外记录附加派生的 `submission_url`（`util.submissionPageUrl`：CF `/{contest|gym}/{id}/submission/{sid}`、AtCoder `/contests/{contest}/submissions/{sid}`、牛客 `view-submission?submissionId=...`、QOJ `/submission/{sid}`、洛谷数字 ID `/record/{id}`、LeetCode `/submissions/detail/{id}/`）；洛谷按天合成行（`lg-*`）无法映射真实提交，回退到 `_submissionListUrl()` 的该用户平台提交记录页。前端所有记录跳转统一用 `preferredRecordUrl(row) = submission_url || problem_url`（`src/lib/submissions.ts`）。管理员源码查看（`GET /api/submission_code`）保留 CF/AtCoder/QOJ（QOJ 需 UOJSESSID Cookie），实测直连时 CF 被 Cloudflare 403、AtCoder 需登录、牛客/洛谷/LeetCode 无公开逐条源码，失败时对话框展示「打开提交」回退链接。
- 查询范围上限：`settings.query.maxRangeDays`（默认 0 = 无限制，后台可设 0–36500），由 `store._validateQueryRange()` 统一校验（仅 >0 时生效，超出报「查询范围不能超过 N 天」），日序列生成上限同步使用该值；前端「总计」周期始终全量拉取数据，不受上限约束；后端 `_validateScopedQueryRange()` 将「结束日为今天且起始日不晚于相关用户最早记录日」视为全历史区间（兼容旧客户端 `2000-01-01`）。
- 卡片（`store.cards`）：提交类平台统计**唯一 AC 题数**（按 `problem_key` 去重，`_countUniqueInRange`）；`activity_only` 平台（洛谷/LeetCode）回退为 dailyCounts 活动量并在 cell 上标 `approx:true`（前端渲染黄色 ＊）。
- 曲线（`store.userTrend`）：逐日逐平台同样去重；approx 平台用活动量。返回 `points[].by[platform] = {n, n_first, approx}`。
- 生涯解题数：优先 `platform_stats.solved_count`，否则 distinct problem_key。
- **AC 数量双口径**（cells 同时携带两种）：`cur/prev` = **本期去重**（周期内 problem_key 去重，现状口径）；`cur_first/prev_first` = **全期去重**（仅统计「历史上首次 AC 落在区间内」的题目，由 `_firstSolveMap`（platform → problem_key → 最早 epoch）+ `_countFirstInRange` 计算，旧题重刷/补题不计，数值 ≤ 本期去重）。`period='total'` 时两口径恒等。前端三段切换 `CountMode = period|global|both`（localStorage `oj_count_mode`，**全局默认 `both`** 一并显示）：`global/both` 显示 cur_first；`both` 主值为全期去重、右下角括号附注本期去重（两值相等自动省略）。排行榜 `mode` 参数决定排名口径（`both` 按全期去重排），响应带 `mode` 与行内 `cur_first/prev_first`；趋势弹窗的 `count_first`/`by[p].n_first` 为纯本地切换无需重新请求。首次 AC 基于**本地已存提交历史**——增量同步起点之前的历史缺失时全期去重可能偏大。
- `GET /api/cards` 传 `adminView`（访客视角过滤 adminOnly 用户，与 §9 一致）。
- **周期回溯与自定义区间**：`store.cards(period, adminView, { anchor })` 支持按 `anchor` 回溯历史周/月/年（落在当前周期时区间截止今天，历史周期取完整周期）；`store.customCards(start, end)` 用于任意区间，`prev` = 紧邻其前的**等长**区间，供卡片对照列展示。两者共用 `_buildCards()`。
- **全站统一时间筛选**：`App.tsx` 持有唯一 `TimeState`（`base/period/anchor/rangeSel/draftStart/draftEnd`）并解析为 `TimeFilter`（`src/lib/range.ts` 的 `resolveTimeFilter`，`period='total'` 映射为「最早记录日..today」：个人页取 `/api/users` 返回的 `first_day`，多用户页取可见用户最小 `first_day`，无记录时回退今天）；`ProgressRangeControls` 将「周期进度」与「区间进度」合并为**同一面板双行显示**（第一行周期+翻页，第二行预设/自定义区间），所有时间相关子界面（进度总览、个人总览/单平台、团队动态、提交记录、跨用户比较、报告、导出、用户详情弹窗）共用同一 `time: TimeFilterControls`，因此切换页面后筛选保持、全站状态一致；监控队列/账号绑定/数据源/关于等无时间维度页面不显示。hash 查询串在所有前台页面同步（`period+anchor` 或 `start/end` 深链接；`shiftAnchor` 翻页仅作用于周期模式），统一时间状态变化用 `replaceHash` 不堆历史。个人总览的 snapshot、团队动态/最近提交、提交记录、跨用户比较、报告、导出、用户详情的 trend/records 全部按该区间请求。
- **深链 URL 参数**（hash 查询串，`hashParts()` 解析）：全站汇总 `#/?period=week|month|year|total&anchor=YYYY-MM-DD`；自定义统计 `#/customstats?semester=YYYY`（Y-09-01 ~ Y+1-01-31，未结束截止今天）/ `?year=YYYY` / `?month=YYYY-MM` / `?day=YYYY-MM-DD` / `?start=&end=`。页面内切换周期或日期会用 `history.replaceState` 回写最简参数（`replaceHash`），不堆浏览历史。

### 4. 洛谷合成提交（重要语义）
洛谷公开接口拿不到逐题历史，provider 会：
- 抓 practice.passed 得到题目 pid 列表 → 写入 `platformStats["uid:luogu:first_seen"].map`，**首次扫描时所有题目的首次发现日期 = 本次扫描日期**，之后新出现的题以发现当日为准；
- 对每个活动量>0 的历史日期生成一条**合成提交**：`submission_id = lg-{day}`、时间固定当天 **23:59:59 UTC+8**、题名含免责声明「因为平台限制无法获得具体题目信息（23:59 仅为当日汇总提交时间，不代表洛谷正式提交日期）」。
这些行会出现在最近列表 / 当日抽屉 / CSV 里，属于有意设计；改文案时三处免责声明语义必须保留。`replaceSubmissions=true` 使每次全量重建合成行，幂等。

### 5. 调度器（scheduler.mjs）
槽位 = 每天 `startHour + k*intervalHours` 点（k≥0，含起始时刻）；同槽内第 i 个用户延后 `i * userStaggerMinutes` 分钟。默认 0 点起、每 4 小时、错开 10 分钟。错过槽位超过 30 分钟（MAX_LAG）不补跑。任务进串行 Promise 队列执行，自动任务日志 tag=`auto`，手动为 `manual`。

### 6. 前端页面与权限
- 页面集合 `Page = overview|summary|customstats|leaderboard|feed|monitor|export|report|data|settings|about|平台名`；**hash ↔ page 双向同步**（`pageFromHash/hashFromPage`），深链接可用。
- **默认首页是「全站汇总」**：空 hash / 未知 hash 都落在 `summary`，`hashFromPage('summary') = '#/'`；`overview` 使用深链接 `#/overview`。全站汇总默认周期来自 `settings.summary.defaultPeriod`（当前为 `week`）。
- `TOOLS` 区（export/data/settings/about）**仅管理员登录可见**：App 挂载时 `verifyAdmin()`（带 Bearer 调 `/api/admin/verify`）决定；未登录访问这些路由渲染 `AdminRequired` 引导页。桌面 Tauri 视为始终管理员。
- 侧栏 ≤900px 是抽屉（汉堡 `.mobile-topbar` + `.sidebar-backdrop`），选菜单/切用户自动关闭。

### 7. 缓存策略（防"改了没生效"）
- HTML：`no-cache`；带 hash 的 assets：immutable；**JSON API：`no-store`**；前端 `fetch` 全部 `cache:'no-store'`。
- 浏览器验证新构建时，若行为像旧版，用带随机 query 的地址强制刷新（旧缓存条目可能无视 no-cache 头）。

### 8. 弹窗与移动端
- `TrendModal` 固定 **75vw × 75vh 屏幕正中**；左图右详情；图表每天有透明热区 rect（hover 出 tooltip 显示当日合计+分平台去重数，click 加载右侧当日明细）。
- 全站已适配移动端：≤900px 抽屉导航、各网格塌缩单列；横向溢出审计方法见下。
- **≤900px 时 `.topbar` 必须 `flex-wrap: wrap`**（`.topbar > .topbar-actions { width: 100% }` 会把标题列挤塌缩成 0 宽，历史上导致标题一字一行）；`.panel-head` 同样允许换行，`width:100%` 只作用于页面级 topbar 的直接子元素，不要恢复为对全部 `.topbar-actions` 生效。

### 9. 用户可见性（adminOnly，仅管理员可见）
- 每个 user 可带 `adminOnly: true`（管理后台「用户与绑定 → 编辑用户」勾选，或新建用户时勾选）。开启后该用户对访客完全不可见：不出现在 `/api/users`、全站汇总卡片、最近提交、排行榜、团队动态、`/api/records` CSV，监控队列也不展示其条目；单用户接口（statuses/snapshot/day_detail/user_trend/ratings/sync）对访客统一报 `用户不存在`（不泄露存在性）。
- **判定方式**：公开接口统一用 `auth.verify(bearerToken(req))` 识别管理员——前端 `req()` 对所有公开接口附带本地管理员 token，管理员登录后可见全部数据。周报（管理员侧产物）与 `store.teamFeed(..., true)` 显式含 adminOnly 用户。
- 公开分享链接同样受限：adminOnly 用户的 user 分享对访客返回「分享不存在或已被删除」；group 分享的榜单排除 adminOnly 用户。
- `PUT /api/admin/users` 中 `adminOnly` 字段**缺省时保留原值**（防止旧的纯资料保存把开关重置掉）。

## 踩坑记录（务必先读再动手）

1. **字段大小写**：后端漏写 snake_case 或前端用错驼峰不会报编译错，只会运行时 undefined（曾导致白屏）。
2. **React 受控输入**：自动化测试里 `el.value='x'` 直接赋值会污染 React 值跟踪器，导致后续真实输入失效；必须用原型 setter + input 事件，或交给 Playwright 的 fill()。
3. **SVG 元素没有 `.click()`**：对 svg 内 rect 用 `el.click()` 会抛 TypeError；用 Playwright locator.click() 或 `dispatchEvent(new MouseEvent('click', {bubbles:true}))`。
4. **token 在内存**：重启后端后所有管理员会话失效属预期；前端收到 401 会自动清 token 并跳登录页。
5. **删除用户/分组**：删组把成员移到未分组；删用户会级联删除其全部 submissions/counts/stats/syncState。
6. **`body{min-width:1024px}` 已在 ≤1023px 解除**——这是当年"手机完全没适配"的根因，别加回来。
7. **静态资源缓存**：index.html no-cache 但浏览器旧条目可能仍命中；自测新构建时用 `?v=n` 或强制刷新。
8. **clipboard.readText** 在部分浏览器会拒绝：涉及粘贴的功能必须同时提供文本框手动粘贴路径。
9. **洛谷反爬**：匿名 record/list 易触发验证码；provider 只用个人页 + practice（x-lentille-request 头）。触发限制时错误信息要能区分"需要 UID""触发验证"两种场景。
10. **改 Rust 后**必须 `cargo check`；改前端必须 `npm run build`（tsc 会抓住大部分跨文件类型问题）。

## 验证清单（提交前）

```bash
npm run build                                        # 必须 ✓
node --check <改动过的 server/*.mjs>                   # 必须 ✓
cargo check --manifest-path src-tauri/Cargo.toml     # 动了 src-tauri 才需要
```

浏览器冒烟（Playwright 或手测）：
1. 前台总览/全站汇总/监控队列/导出/数据源 各开一次，控制台零 error；
2. 未登录访问 `#/export` 应看到管理员引导页；登录后恢复；
3. 手机尺寸（390×844）横向溢出审计：遍历元素 `right > innerWidth+1` 且排除 `.heatmap-scroll/.mq-logs/.histogram`（它们本就横向滚动），应为 0 条；
4. 弹窗卡片宽高 ≈ 视口 75%、居中偏差 <2px。

## Git 约定

- 远端：`https://github.com/sam5440/OJ_Insight_Manager`（main）。
- 提交信息英文 conventional 风格（feat:/fix:/style:…），正文列要点。
- **严禁提交** `server/data-root/`（账号凭据+密码哈希）、`dist/`、`node_modules/`、截图等临时产物（均已 gitignore）。
- 发布：打 `vX.Y.Z` tag 并创建 GitHub Release（About 页更新检查读 latest release）。

## 后续可做的方向（候选）

- 洛谷 first_seen 差集：连续两次扫描对比即可识别"新解题目"，可用于周报/新题提醒（数据已在 platformStats.first_seen）。
- 监控页增加每个平台的实时限流倒计时可视化（gate.snapshotHosts 已有 nextAt）。
- 用户维度导出（单用户 PDF/图片报告）。
- 桌面 Tauri 版补齐多用户能力（当前桌面为单用户本地模式，verifyAdmin 恒真）。
