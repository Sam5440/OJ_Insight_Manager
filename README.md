<div align="center">

<img src="public/icon.svg" alt="OJ Insight Manager Logo" width="84" height="84" />

# OJ Insight Manager

**一站式多平台算法刷题数据面板 · 个人复盘 & 集训队管理**

把散落在 **Codeforces / AtCoder / 洛谷 / 牛客 / QOJ / LeetCode** 六大 OJ 的刷题记录、难度分布、Rating 曲线与尝试历史聚合在一起。<br />
既能作为 **本地优先的桌面客户端** 独自使用，也能作为 **零外部依赖的 Web 多用户平台** 部署给整个 ACM/ICPC 集训队或学习小组。

<p>
  <a href="https://github.com/sam5440/OJ_Insight_Manager/releases/latest"><img src="https://img.shields.io/badge/version-v0.2.0-16a34a?style=flat-square" alt="Version" /></a>
  <a href="https://github.com/sam5440/OJ_Insight_Manager/actions/workflows/macos-build.yml"><img src="https://img.shields.io/github/actions/workflow/status/sam5440/OJ_Insight_Manager/macos-build.yml?branch=main&style=flat-square&label=macOS" alt="macOS Build" /></a>
  <a href="https://github.com/sam5440/OJ_Insight_Manager/actions/workflows/windows-build.yml"><img src="https://img.shields.io/github/actions/workflow/status/sam5440/OJ_Insight_Manager/windows-build.yml?branch=main&style=flat-square&label=Windows" alt="Windows Build" /></a>
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A522%20(zero%20deps)-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 22+" />
  <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Theme-Light%20%26%20Dark-18181b?style=flat-square" alt="Light & Dark Theme" />
  <img src="https://img.shields.io/badge/i18n-%E4%B8%AD%E6%96%87%20%7C%20EN-2563eb?style=flat-square" alt="i18n" />
</p>

<p>
  <a href="#-快速开始"><b>🚀 快速开始</b></a> ·
  <a href="#-全功能演示"><b>🎬 全功能演示</b></a> ·
  <a href="#-界面预览"><b>🖼️ 界面预览</b></a> ·
  <a href="#-支持的平台"><b>🧩 支持平台</b></a> ·
  <a href="#-架构与工作原理"><b>⚙️ 工作原理</b></a> ·
  <a href="#-进阶与部署"><b>📖 进阶文档</b></a>
</p>

<br />

<!-- 亮暗自适应主视觉 -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/hero-light.png" />
  <img src="docs/assets/hero-light.png" alt="OJ Insight Manager 进度总览主界面" width="100%" />
</picture>

<sub>上方截图与下文演示均使用虚构脱敏数据生成，支持自动适配 GitHub 亮色 / 暗色模式。</sub>

</div>

---

## ✨ 为什么做 OJ Insight Manager？

训练刷题时，我们常遇到三个头疼问题：
1. **数据分散**：今天打 CF，明天补 ABC，平时在洛谷刷模板、在牛客打月赛——想复盘「这个月到底刷了多少题、难度有没有上升」得打开五六个网站手动数。
2. **团队难统计**：集训队教练或队长想看每周每人进度、谁连续打卡、谁卡在某道硬骨头上，靠群里接龙或 Excel 表格太费时。
3. **重复统计失真**：同一道旧题反复提交、不同平台难度体系打架、直接高频爬虫容易触发限流或验证码。

**OJ Insight Manager 用一套统一面板解决它们：**

| 对比维度 | 传统手工统计 / 单站主页 | OJ Insight Manager |
| :--- | :--- | :--- |
| **多平台聚合** | 逐个打开 6 个网站翻记录 | **一屏汇总** CF / AtCoder / 洛谷 / 牛客 / QOJ / LeetCode |
| **统计严谨度** | 容易把重刷题、重复 AC 算成新题 | 严格区分 **Career 生涯** 与 **当前区间**；支持 **全期去重 / 本期去重 / 一并显示** |
| **难度与趋势** | 各站评级割裂，看不出成长曲线 | **双方案难度**（原生 / Clist 统一评分）、**多平台难度变化曲线** 与 **合并 Rating 走势** |
| **激励与趣味** | 只有枯燥的解题数字 | 内置 **荣誉殿堂**，包含 **殿堂总奖牌榜** 与 **24 项荣誉榜单**（拼搏/爆发/赛场/精准/彩蛋） |
| **运行形态** | 只能自己看或依赖第三方托管 | **个人桌面版**（Tauri + SQLite）与 **团队 Web 版**（Node 零依赖 + 后台调度）任选 |
| **稳定性与隐私** | 数据托管在他人服务器、容易被封 IP | **数据完全本地掌控**；全局共享 **限流网关**（`gate.mjs`）控制各站请求间隔，支持出站代理 |

> **致谢与来源**：本项目基于 [Whalica/OJ_Insight](https://github.com/Whalica/OJ_Insight)（v0.2.0）进行二次开发。原版桌面 Tauri 能力全部保留，本仓库新增了多用户 Web 后端、管理后台、荣誉殿堂、跨用户比较、难度趋势、合并 Rating 曲线、共享限流监控、代理/Webhook 周报、亮暗双主题、中英双语以及全套移动端适配。

---

## 🎬 全功能演示

一张动图速览核心工作流：**进度总览（亮/暗主题）→ 成员详情浮层 → 排行榜 → 荣誉殿堂（奖牌榜与奖项网格）→ 个人总览 & 热力图 → 多平台难度趋势 → 合并 Rating 曲线 → 跨用户比较 → 逐题提交时间线 → 管理后台 → 移动端自适应**。

<div align="center">
  <img src="docs/assets/demo-tour.gif" alt="OJ Insight Manager 全功能演示" width="100%" />
</div>

---

## 🖼️ 界面预览

### 1. 团队进度总览 · 排行榜 · 成员详情浮层

首页默认呈现全队进度卡片墙，**周期进度**（本周 / 本月 / 本年 / 总计，支持左右翻页回溯）与 **区间进度**（本学期 / 上学期 / 近 30 天 / 近 90 天 / 过去 365 天 / 自定义）合并为同一条全站共享时间筛选器。点击任意成员卡片即可弹出居中浮层查看曲线与逐题明细。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/leaderboard.png" alt="团队排行榜" />
      <br /><sub><b>排行榜视图</b>：排名升降箭头、分平台圆点明细与双口径 AC 计数</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/user-detail-modal.png" alt="成员详情浮层" />
      <br /><sub><b>成员详情弹窗</b>：近 180 天刷题曲线 + 逐题明细（标注 AC 前错误次数）</sub>
    </td>
  </tr>
</table>

---

### 2. 荣誉殿堂 · 总奖牌榜 & 24 项趣味榜单

从真实的提交与尝试记录里自动挖掘团队高光与彩蛋，支持按 **全部历史 / 自定义区间**、**分组**、**平台** 筛选，还可以点击 **「高亮 TA」** 在 24 项榜单中一键聚焦某位成员。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hall-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/hall-light.png" />
  <img src="docs/assets/hall-light.png" alt="荣誉殿堂总奖牌榜" width="100%" />
</picture>

<div align="center">
  <img src="docs/assets/hall-awards.png" alt="荣誉殿堂奖项卡片网格" width="100%" />
  <sub><b>24 项纪录型榜单</b>：允许同一成员凭不同题目、日期或场次多次占据前十席位，点击题目可直达原题。</sub>
</div>

<details>
<summary><b>📋 点击展开查看全部 24 项荣誉殿堂奖项清单（五大类）</b></summary>

| 分类 | 奖项名称 | 判定口径 |
| :--- | :--- | :--- |
| **拼搏与意志** | 顽强拼搏·终成正果奖 / 虽败犹荣奖 / 卧薪尝胆奖 / 千锤百炼奖 | 单题 AC 前最多错误并攻克、未 AC 最硬骨头、首错至首 AC 跨度最长、单日非 AC 最多 |
| **爆发与耐力** | 当日最强奖 / 当日奋斗奖 / 疾风连斩奖 / 单周霸榜奖 / 持之以恒奖 | 单日首 AC 最多、单日总提交最多、60 分钟内去重 AC 最多、单周 AC 最多、最长连续刷题天数 |
| **硬核与赛场** | 巅峰破局奖 / 硬核攻坚奖 / 蓝紫猎手奖 / 赛场巅峰奖 / 一飞冲天奖 | 最高单题难度分、已定级均分最高、洛谷蓝题及以上最多、Rated 最高分、单场涨幅最大 |
| **精准与打磨** | 百步穿杨奖 / 精益求精奖 / 模板宗师奖 / 纯粹匠心奖 | 连续 One-Shot 一次 AC 最长、单题重复 AC 最多、洛谷【模板】题最多、主力语言占比最高 |
| **作息与彩蛋** | 午夜战神奖 / 闻鸡起舞奖 / 晨曦自律奖 / 超时大师奖 / 编译杀手奖 / 越界艺术奖 | 凌晨/清晨/上午提交记录、单题 TLE 最多、单日 CE 最多、单题 RE 最多 |

</details>

---

### 3. 个人总览 · 热力图 · 难度变化与合并 Rating 走势

严格分离 **生涯统计（Career）** 与 **当前时间范围统计**；365 天活动热力图支持四种口径切换并可点击任意格子弹出当日明细。下方一并呈现各平台独立难度分布直方图、**多平台难度变化趋势曲线** 与 **四平台合并 Rating 走势图**。

<div align="center">
  <img src="docs/assets/overview-top.png" alt="个人总览与 365 天热力图" width="100%" />
  <sub><b>个人总览顶部</b>：Career 生涯卡（解题数 / AC 提交 / 活跃天数 / 最长连续 / 峰值日）+ 区间统计 + 365 天热力图。</sub>
</div>

<br />

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/overview-histogram.png" alt="平台概况与难度分布直方图" />
      <br /><sub><b>平台概况 & 难度分布</b>：保留各 OJ 自身难度体系绘制有序直方图</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/overview-diff-trend.png" alt="做题难度变化曲线" />
      <br /><sub><b>做题难度变化曲线</b>：支持最高分 / 平均分 / 去低分均分与趋势线叠加</sub>
    </td>
  </tr>
</table>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/overview-rating-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/overview-rating-light.png" />
  <img src="docs/assets/overview-rating-light.png" alt="多平台合并 Rating 走势" width="100%" />
</picture>

<div align="center">
  <sub><b>合并 Rating 走势</b>：将 Codeforces / AtCoder / 牛客 / LeetCode 四大平台赛后分数绘于同一时间轴，点击节点展开该平台完整比赛记录与涨跌明细；下方直接衔接个人全部提交记录检索。</sub>
</div>

---

### 4. 跨用户难度比较 · 逐题提交时间线

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/compare-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/compare-light.png" />
  <img src="docs/assets/compare-light.png" alt="跨用户难度分档比较" width="100%" />
</picture>

<div align="center">
  <sub><b>跨用户比较</b>：横向对比多名成员在不同难度分档下的题量，默认对数刻度避免头部差距遮蔽低分段，支持洛谷 8 级量化折算与柱条下钻。</sub>
</div>

<br />

<div align="center">
  <img src="docs/assets/submissions.png" alt="提交记录时间线展开" width="100%" />
  <sub><b>提交记录时间线</b>：每道题聚合展示首次 AC 与 AC 前尝试次数，展开即可查看完整的 WA / TLE / MLE / CE / AC 攻坚历程，并支持一键跳转提交详情页（CF/AtCoder/QOJ 支持管理员查看源码）。</sub>
</div>

---

### 5. 管理后台 · 自动同步 · 代理与插件生态

访问 `/#/admin` 进入独立管理后台，统一管理成员、分组（支持 **置顶排序** 与 **仅管理员可见隐身模式**）、6 平台账号绑定、自动同步计划、出站代理（HTTP / HTTPS / SOCKS5 及按平台覆盖）、Clist Rating 补全、洛谷 Cookie 与一键安装油猴脚本、Webhook 周报推送、数据备份恢复以及 **公开分享链接（`#/share/...`）**。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/admin-users.png" alt="管理后台用户与绑定" />
      <br /><sub><b>用户与平台绑定</b>：支持置顶、分组、隐身开关与 JSON 批量导入导出</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/admin-schedule.png" alt="管理后台同步与代理" />
      <br /><sub><b>同步计划 & 出站代理</b>：自定义槽位与错开间隔、一键全量同步、按平台配置代理</sub>
    </td>
  </tr>
</table>

---

### 6. 移动端自适应 · 中英双语切换

基于 Tailwind v4 + Base UI + Kubai Icons 重构的 Design Token 体系，**≤900px 自动切换为抽屉式导航 + 底部悬浮胶囊栏**，手机浏览器或 PWA 添加至主屏幕即可流畅使用。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/mobile-showcase-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/mobile-showcase-light.png" />
  <img src="docs/assets/mobile-showcase-light.png" alt="移动端自适应三联展示" width="100%" />
</picture>

<br />

<div align="center">
  <img src="docs/assets/insights-en.png" alt="English UI mode" width="92%" />
  <br /><sub><b>原生中英双语（i18n）</b>：左下角一键在简体中文与 English 之间无缝切换。</sub>
</div>

---

## 🎯 核心功能速览

| 模块 | 主要能力 |
| :--- | :--- |
| **团队视图** | 进度总览（卡片墙 / 排行榜 / 近期提交）、团队动态流、跨用户难度分档比较、公开分享页（`#/share/...`） |
| **荣誉体系** | 殿堂总奖牌榜（金/银/铜/前十入围）+ 24 项纪录型榜单，支持按范围/分组/平台筛选与成员高亮 |
| **个人复盘** | Career 与区间严格分离、365 天 Activity 热力图（4 种口径 + 日抽屉）、分平台难度直方图、难度变化曲线、合并 Rating 曲线 |
| **记录溯源** | 按成员/平台/关键词检索，每题聚合时间线还原 WA/TLE/CE/RE 到 AC 全过程；直达原提交详情，支持管理员拉取源码（CF/AtCoder/QOJ） |
| **难度引擎** | 全局双方案即时切换：**方案 A（Native 原生）** 与 **方案 B（Clist Rating 统一评分，默认）**，原始分永不覆写 |
| **同步调度** | 共享限流计时器（`gate.mjs`）全局队列管控 + 监控队列实时日志 + 自动定时槽位错开 + HTTP/HTTPS/SOCKS5 按平台代理 |
| **管理与通知** | 多用户与分组管理、置顶/排序/`adminOnly` 隐身、JSON 批量迁移、Webhook 周报与长时间未刷题提醒、自动备份恢复 |
| **导出与报告** | 热力图 PNG/SVG 导出（全站/单站/任意区间）、全量 AC CSV 导出、可打印周报与历史存档 |
| **体验与跨端** | 亮色/暗色双主题（默认亮色）、中英双语、移动端/折叠屏适配、PWA 支持、Tauri v2 桌面端（Win/macOS） |

---

## 🧩 支持的平台与数据边界

OJ Insight 尊重各 OJ 上游公开接口的真实能力，**绝不伪造逐题记录**；无法获取逐题历史的平台会以 `＊` 标注并在界面明确提示。

| 平台 | 账号填写格式 | 逐题 AC | 非 AC 尝试 | Rating 曲线 | 难度来源 | 限流间隔 |
| :--- | :--- | :---: | :---: | :---: | :--- | :---: |
| **Codeforces** | Handle | ✅ | ✅ | ✅ | CF 官方 / Clist | ≥ 2.1 s |
| **AtCoder** | 用户名 | ✅ | ✅ | ✅ | kenkoooo / Clist | ≥ 1.1 s |
| **洛谷** | 用户名或数字 UID | ✅<sup>1</sup> | ✅<sup>1</sup> | — | 官方 8 级标签<sup>2</sup> | ≥ 0.6 s |
| **牛客** | 个人主页数字 User ID | ✅ | ✅ | ✅ | Clist / 平台可用值 | ≥ 0.3 s |
| **QOJ** | 用户名 + `UOJSESSID` Cookie | ✅<sup>3</sup> | — | — | 平台可用值 | ≥ 0.4 s |
| **LeetCode** | 国际站填用户名；国服填 `cn:用户名` | 仅活动量<sup>4</sup> | — | ✅ | Easy / Medium / Hard | ≥ 0.2 s |

<sub>
<sup>1</sup> <b>洛谷</b>：管理后台配置完整 Cookie 后可直接抓取 <code>record/list</code> 真实逐题提交与非 AC 尝试（仓库附带 <a href="public/luogu-cookie-helper.user.js">油猴提取脚本</a> 一键复制，纯本地运行）；未配置 Cookie 时自动安全降级为活动量汇总模式。<br />
<sup>2</sup> 洛谷 8 级难度量化折算：入门 600 · 普及- 900 · 普及/提高- 1200 · 普及+/提高 1600 · 提高+/省选- 2000 · 省选/NOI- 2400 · NOI/NOI+/CTSC 2900。<br />
<sup>3</sup> <b>QOJ</b>：当前需登录才能查看完整提交列表，支持填写 <code>UOJSESSID=xxxx</code> 或仅粘贴 value 自动补齐。<br />
<sup>4</sup> <b>LeetCode</b>：国际站同步公开日历与难度计数；中国站因上游 schema 差异仅同步解题总数与 Easy/Medium/Hard，不向国服发送无效日历查询。
</sub>

---

## 🚀 快速开始

### 方式一：Web 多用户版（推荐 · 团队 / 个人自托管）

> 仅需 **Node.js ≥ 22**，后端采用纯 ESM 与内置 `node:http`，**零第三方后端依赖**。

```bash
# 1. 克隆仓库并安装前端构建依赖
git clone https://github.com/sam5440/OJ_Insight_Manager.git
cd OJ_Insight_Manager
npm install

# 2. 构建前端并启动服务（自动打开浏览器）
npm run web
```

- **前台地址**：`http://localhost:36315`（默认绑定 `0.0.0.0`，启动时会打印局域网访问地址）
- **管理后台**：`http://localhost:36315/#/admin`（默认账号 `admin` / `qwe123`，**首次登录后请立即在「安全与分享」修改密码**）
- **数据位置**：`server/data-root/`（已加入 `.gitignore`，包含 Cookie 与密码哈希，**请勿提交到公开仓库**）

<details>
<summary><b>🪟 Windows 一键启动 / 服务器无桌面部署 / 前后端联调</b></summary>

- **Windows 一键启动**：安装 Node.js 22+ 后直接双击根目录 [`start.bat`](start.bat)，脚本会自动补装缺失依赖、构建前端并拉起服务。
- **服务器 / 无桌面环境**：
  ```bash
  npm install --include=dev --include=optional
  npm run build
  npm run server                  # 仅启动后端，复用 dist/，不尝试打开浏览器
  ```
  > ⚠️ 请勿只把 `dist/` 放到 Nginx 等静态服务器——前端依赖同一 Node 服务提供的 `/api/*`。建议用反向代理指向 `http://127.0.0.1:36315` 或放行端口 `36315`。支持通过 `--port` / `--host` 或环境变量 `PORT` / `HOST` / `OJ_DATA_ROOT` 覆盖配置。
- **本地开发热更新**：
  ```bash
  npm run server                  # 终端 1：启动 API 后端 (:36315)
  npm run dev                     # 终端 2：启动 Vite (:1420)，已代理 /api → :36315
  ```

</details>

### 方式二：桌面客户端（Tauri v2 · 个人本地优先）

- **直接安装**：前往 [GitHub Releases](https://github.com/sam5440/OJ_Insight_Manager/releases/latest) 下载 Windows (`.exe` / `.msi`) 或 macOS (`.dmg` / `.app.zip`) 安装包。
- **从源码构建**：需要 Node.js 22+ 与 Rust stable；详细平台依赖请见 [`BUILD_WINDOWS.md`](BUILD_WINDOWS.md) 与 [`BUILD_MACOS.md`](BUILD_MACOS.md)。

```bash
npm install
npm run build
npm run tauri build
```

> 桌面版保留了原仓库的 SQLite 本地单用户模式：数据保存在 exe 同级目录（Windows 便携版）或 `~/Library/Application Support/com.ojinsight.app/`（macOS），启动、同步、导出均不弹窗不启动外部 shell。

---

## ⚙️ 架构与工作原理

Web 版后端通过唯一的调度器与共享限流网关协调多用户、多平台抓取，避免并发冲击上游 OJ，并确保所有读取请求始终即时响应本地缓存：

```mermaid
flowchart LR
  subgraph Client["前端 SPA (React 18 + Tailwind v4 + Base UI)"]
    UI["进度总览 / 荣誉殿堂 / 个人总览<br/>跨用户比较 / 提交记录 / 监控 / 后台"]
  end

  subgraph Server["Node.js ≥22 零依赖后端 (server/)"]
    HTTP["index.mjs<br/>HTTP 路由 & 静态托管"]
    STORE["store.mjs<br/>JSON 持久化 & 统计引擎"]
    HALL["hall.mjs<br/>荣誉殿堂 24 项榜单"]
    SCHED["scheduler.mjs<br/>定时槽位错开调度"]
    GATE["gate.mjs<br/>共享限流计时器 & 200条日志"]
    CLIST["clist.mjs<br/>Clist 评分队列"]
    SYNC["sync.mjs + proxy.mjs<br/>6 大 OJ Provider & 代理"]
  end

  OJS["Codeforces / AtCoder / 洛谷<br/>牛客 / QOJ / LeetCode / clist.by"]

  UI <-->|"/api/* (no-store)"| HTTP
  HTTP <--> STORE
  STORE <--> HALL
  SCHED --> SYNC
  CLIST --> GATE
  SYNC --> GATE
  GATE --> OJS
  SYNC --> STORE
```

---

## 📖 进阶与部署说明

<details>
<summary><b>📊 统计口径说明（Career / 双口径 AC / Activity 四口径）</b></summary>

- **Career 生涯统计**：始终基于本地已保存的全部历史，不随时间筛选变化。
- **双口径 AC 计数**：
  - **本期去重（`period`）**：同一道题在本周期内多次 AC 仅计 1 次。
  - **全期去重（`global`）**：仅统计**历史上首次 AC 落在当前周期内**的题目（旧题重刷、重复练习不计）。
  - **一并显示（`both`，默认）**：主值为全期去重，括号内附注本期去重（两者相等时自动省略）。
- **Activity 热力图四口径**：`First AC`（首次 AC 日计 1）、`Unique AC`（当日去重 AC）、`AC Submissions`（全部 AC 提交）、`Activity`（平台公开原始活动量）。
- **时间基准**：全站统一使用 **UTC+8**（周从周一开始；历史周期取完整周/月/年，进行中周期截止今天）。
- **查询范围上限**：默认 `0`（无限制），可在管理后台配置 `0–36500` 天。

</details>

<details>
<summary><b>🔑 洛谷 Cookie 与 QOJ 登录配置指引</b></summary>

- **洛谷（可选，强烈推荐）**：安装仓库内置的油猴脚本 [`public/luogu-cookie-helper.user.js`](public/luogu-cookie-helper.user.js)（需支持 `GM_cookie` 的 Tampermonkey v5+ 或 ScriptCat），在已登录的洛谷页面点击右下角「OJ Cookie」即可一键复制包含 `__client_id` 与 `_uid` 的完整 Cookie，粘贴到后台「同步与代理 → 洛谷 Cookie」并点击测试即可启用真实逐题与尝试记录同步。
- **QOJ**：浏览器登录 `qoj.ac` → 开发者工具 → Cookies → 找到 `UOJSESSID`，在管理后台账号绑定的 Secret 栏填入 `UOJSESSID=xxxxxxxx` 或直接粘贴 `xxxxxxxx`。
- **Clist Rating（方案 B 难度）**：在后台填入 `clist.by` API Key（或设置环境变量 `CLIST_API_KEY`），系统会以固定 6.5s 间隔安全队列化补全跨成员共享的题目评分缓存。

> 🔒 Cookie、API Key 与管理员密码哈希等价于敏感凭据，请勿上传 `server/data-root/`、数据库文件或未脱敏日志。

</details>

<details>
<summary><b>📂 目录结构与数据备份</b></summary>

```text
OJ_Insight_Manager/
├── server/                # Web 后端（纯 ESM .mjs，零 npm 依赖）
│   ├── index.mjs          # HTTP API 路由 & dist/ 静态托管（SPA 回退）
│   ├── store.mjs          # JSON 持久化、统计引擎 & 双难度方案
│   ├── hall.mjs           # 荣誉殿堂 24 项榜单与奖牌榜计算
│   ├── scheduler.mjs      # 定时同步调度器（槽位 + 用户错开）
│   ├── gate.mjs           # 全局共享限流计时器 + 最近 200 条日志缓冲
│   ├── monitor.mjs        # 监控队列快照
│   ├── clist.mjs          # Clist.by 统一难度异步补全队列
│   ├── proxy.mjs          # HTTP / HTTPS / SOCKS5 全局与按平台代理
│   ├── report.mjs         # 周报生成与 Webhook 推送
│   ├── sync.mjs           # 六大 OJ 平台抓取与 Rating 历史同步
│   └── data-root/         # 运行期数据目录（已 gitignore）
├── src/                   # 前端 SPA（React 18 + TypeScript + Tailwind v4 + Base UI）
│   ├── App.tsx            # 前台主应用 & 全站共享时间筛选
│   ├── Admin.tsx          # 管理后台（#/admin）
│   ├── components/        # 侧栏 / 热力图 / 荣誉殿堂 / 难度趋势 / 跨用户比较 / 弹窗
│   ├── lib/               # 双端 API 封装 / 导出 / 主题 / 中英 i18n
│   └── styles/            # Design Tokens 与亮暗主题变量
├── src-tauri/             # 桌面端（Tauri v2 + Rust + SQLite）
├── public/                # PWA 图标、manifest、sw.js 与洛谷油猴脚本
└── docs/assets/           # README 演示截图与全功能 GIF
```

备份 Web 版只需复制 `server/data-root/`（或直接利用管理后台的备份/恢复功能）；备份桌面版只需复制对应平台数据目录即可。

</details>

<details>
<summary><b>🛠️ 参与开发与验证命令</b></summary>

AI 编码代理与新协作者在改动代码前请先阅读 [`AGENTS.md`](AGENTS.md)（包含完整架构约定、数据模型、API 契约与踩坑记录）。

```bash
npm run build                                        # TypeScript 检查 + Vite 构建（提交前必须零错误）
node --check server/index.mjs                        # 后端模块语法检查（改哪个查哪个）
cargo check --manifest-path src-tauri/Cargo.toml     # 修改 Rust 桌面端后必跑
```

发布新版本时保持 `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json` 版本号一致并推送 `v*` tag，GitHub Actions 会自动打包 Windows（NSIS/MSI）与 macOS（DMG/`.app.zip`）。

</details>

---

## 🤝 致谢与社区

- 原项目：[Whalica/OJ_Insight](https://github.com/Whalica/OJ_Insight)（v0.2.0）——奠定了优秀的本地优先架构、六大 OJ provider 设计与严谨的统计口径。
- 图标与基础组件：[Base UI](https://base-ui.com/) · Kubai Icons · [Tailwind CSS](https://tailwindcss.com/) · [Tauri](https://tauri.app/)。
- 评分数据参考：[clist.by](https://clist.by/) · [kenkoooo AtCoder Problems](https://kenkoooo.com/atcoder/)。

如果这个项目对你的个人训练或集训队管理有帮助，欢迎点亮一个 ⭐️ **Star**，也欢迎提交 [Issue](https://github.com/sam5440/OJ_Insight_Manager/issues) 与 Pull Request！

<div align="center">
  <sub>Made with ❤️ for competitive programmers · Data stays under your control</sub>
</div>
