# 变更说明（CHANGELOG）

## [v2.0.0] - 2026-12-15

### 1. 改动文件清单与改动原因

| 改动文件 | 变更类型 | 改动原因与核心内容 |
| --- | --- | --- |
| `05-实施成果/classflow-cloud.js` | 优化重构 | **A3 安全改造**：移除前端明文教师口令，改用纯 JS 加盐 SHA-256 哈希与一次性课堂码校验；**A2 可靠性改造**：`poll()` 增加 `inFlight` 并发锁、连续失败 3 次熔断降级（`onDegrade`）与 `triggerNow()` 补拉恢复；**安全沙箱**：新增 `enableMockMode()` 本地 Mock 模式保护生产云端表；**方向 1**：新增 `exportRoomSnapshot()` 导出全过程数据快照。 |
| `05-实施成果/classflow.js` | 优化重构 | **A1 名单健壮性**：新增 `validateRosterRows()`，检测重复学号并红底高亮、非 8–12 位非法学号逐行给出行号提示、缺失专业自动补全「未填写」、汇总显示「成功 N 行 / 跳过 M 行」；**A2 可靠同步**：新增 `seenDmIds`/`seenQIds` 双重去重与 `visibilitychange` 可见补拉；**A4 统计增强**：新增 `computeAnswerStats()` 与 `buildStatsCsv()`，支持选项占比、正确率、防重复作答、智能学情提示、UTF-8 BOM CSV 导出与 0 作答空状态；**A5 方向 1+2**：新增 `seededRollCall()` 可复现公平随机点名与 `buildArchiveBundle()` 7 文件脱敏入仓（修复原 v1.0 硬编码 `DSDH-Python/ISAD` 缺陷并拦截直连 `DSDH-ar/ISAD@main`）。 |
| `05-实施成果/test-classflow.js` | 新增 | Node.js 自动化测试脚本，覆盖正常、边界、异常、安全、兼容与 v1.0 回归共 12 条测试用例（全程离线 Mock）。 |
| `05-实施成果/demo-sandbox.html` | 新增 | 独立离线演示沙箱页面，默认启用 Mock 模式，支持 375px 移动端与桌面端课堂现场演示。 |

### 2. 过程化课堂数据入仓规范（方向 1）

- **仓库路径**：`classroom-data/YYYY-MM-DD_<room>/`
- **文件与格式**：
  - `roster.json`（名单与六态考勤，默认开启学号脱敏 `250****001`）
  - `danmaku.json`（互动弹幕全量文本记录）
  - `questions.json`（随堂题元数据，严格不含 `answer_index`）
  - `answers.json`（学生答卷记录）
  - `rollcall.json`（可复现随机点名种子、权重与审计日志）
  - `summary.json` / `summary.csv`（机器可读与 Excel 直开汇总表）
- **提交频率**：课中数据汇聚于云端表/Mock 沙箱，每节课结束前由教师触发 1 次批量归档提交（或离线导出数据包后通过 Git 提交）。

### 3. 验证命令与实测结果

在 `05-实施成果/` 目录下执行：

```bash
node --check classflow.js && node --check classflow-cloud.js && node test-classflow.js
```

**实测结果**：
- `node --check classflow.js`：退出码 `0`（通过）
- `node --check classflow-cloud.js`：退出码 `0`（通过）
- `node test-classflow.js`：**通过 12 项，失败 0 项**（TC-01 至 TC-12 全部 PASS）

### 4. 建议语义化 Git Commit 清单（提交个人仓库时使用）

- `docs(planning): 添加 D1 规划与可行性、D2 需求分析与 D3 总体设计文档`
- `docs(design): 添加 D4 详细设计说明书与数据入仓规范`
- `feat(classflow): 实现名单健壮性校验(A1)、高可靠去重轮询(A2)与加盐哈希鉴权(A3)`
- `feat(assessment): 实现答题统计增强与学情提示(A4)、可复现公平点名与过程数据入仓(A5)`
- `test(classflow): 添加 Node.js 自动化测试脚本(12项全通过)与离线演示沙箱`
- `docs(delivery): 添加 D6 测试报告、D7 部署交付手册与 D8 AI交互过程证明`

## [v2.1.0] - 2026-12-18（俞楷锋 2541403006 拓展增强）

### 新增（Added）
1. **限时答题倒计时与超时自动锁题（`05-实施成果/classflow.js`、`05-实施成果/classflow-cloud.js`）**
   - 教师端发题新增限时选项（不限时 / 30s / 60s / 120s / 180s），Mock 通道同步 `duration_sec` 与 `deadline_at`（仍严格隔离 `answer_index`）。
   - 新增纯函数 `getQuestionTimerState(q, nowMs)` 与学生端实时倒计时 `#cfQTimer`，超时后自动禁用选项并拦截迟交。
2. **教师端多题学情驾驶舱与零依赖本地 SVG 柱状图（`05-实施成果/classflow.js`）**
   - 新增 `computeDashboardMetrics()` 与 `renderAccuracyBarSvg()`，离线渲染出勤率、答题参与率、平均正确率及各题正确率柱状图，并自动定位最薄弱题目给出讲解建议；单题 `showStats()` 同步内嵌选项分布 SVG 柱状图。
3. **课堂历史归档本地索引与查询面板（`05-实施成果/classflow.js`）**
   - 新增 `saveArchiveHistory()`、`loadArchiveHistory()`、`searchArchiveHistory()` 与 `openArchiveHistory()`，每次打包归档自动留存索引，支持按课堂号/日期检索并一键导出摘要 JSON。

### 验证命令与结果（Verified）
- `node --check 05-实施成果/classflow.js && node --check 05-实施成果/classflow-cloud.js` → 退出码 `0`。
- `node 05-实施成果/test-classflow.js` → `通过 15 项，失败 0 项`（新增 TC-13 至 TC-15）。
- `node 05-实施成果/audit-security.js` → `安全与合规扫描全部通过（0 错误）`。

## [v2.2.0] - 2026-12-18（高审美互动 UI + 课堂脉搏 + 个人成绩单 + 一键演示）

### 新增与优化（Added & Changed）
1. **高审美工作台与全卡片直达交互（`05-实施成果/demo-sandbox.html`）**
   - 重构演示页为毛玻璃双主题工作台（浅色办公模式 + 深色教室投影模式，持久化于 `localStorage`），新增实时 4 项 KPI 概览带与 6 张直接可点击的功能卡片，全面适配 `375px` 移动端 `44px` 触控热区。
   - 新增顶部「一键载入演示课堂」按钮（`seedDemoClassroom()`），一键填充模拟名册、2 道限时随堂题、6 名学生作答、弹幕、举手队列与节奏反馈，即开即演。
2. **课堂脉搏：举手排队与听课节奏反馈（`05-实施成果/classflow.js`）**
   - 新增 `raiseHand()`、`resolveHand()`、`submitMood()`、`summarizeMood()` 与 `openPulsePanel()`，支持学生举手去重排队、教师一键标记已解答、可视化听课理解度进度条及 `>= 35%` 偏快/重讲预警。
3. **全班个人学情成绩单与脱敏 CSV 导出（`05-实施成果/classflow.js`）**
   - 新增 `buildStudentScorecard()` 与 `buildScorecardCsv()`，嵌入学情驾驶舱并支持学号脱敏导出。
4. **悬浮栏交互修复**
   - 修复悬浮栏点击「互动」时优先打开当前身份面板（`openLivePanel()`），并新增「脉搏」快捷入口。

### 验证命令与结果（Verified）
- `node --check 05-实施成果/classflow.js && node --check 05-实施成果/classflow-cloud.js` → 退出码 `0`。
- `node 05-实施成果/test-classflow.js` → `通过 17 项，失败 0 项`（新增 TC-16 至 TC-17）。
- `node 05-实施成果/audit-security.js` → `安全与合规扫描全部通过（0 错误）`。

## [v2.3.0] - 2026-12-18（ISAD 100 题真实教材练习中心 + 课堂破冰小游戏）

### 新增（Added）
1. **直连 `DSDH-ar/ISAD` 教材与 100 道课程真题（`05-实施成果/isad-textbook-bank.js`、`05-实施成果/classflow.js`）**
   - 直接解析课程官方仓库 `课程题库-ISAD与智能体.md` 全部 **100 道单选题**（信息系统分析与设计 70 题 + 智能体专题 30 题）及官方参考答案与解析，并内置 9 章在线教材与 3 个实验体系页面的 `dsdh-ar.github.io/ISAD` 直达链接。
   - 「练习」面板全面升级为交互式刷题中心：支持分类筛选、错题本自动收录、实时解析，以及教师端「一键推送本题到课堂限时测验」。
2. **课堂破冰小游戏（`05-实施成果/classflow.js`、`05-实施成果/demo-sandbox.html`）**
   - **真心话大冒险（课程趣味版）**：内置 12 条真心话 + 10 条大冒险，支持随机盲盒、本轮防重抽、自定义添加班级卡片，以及联动当前花名册随机抽取在勤同学（自动跳过请假/缺勤）。
   - **30 秒 ISAD 真题快问快答**：随机抽取教材真题进行 30 秒倒计时连击计分挑战。

### 验证命令与结果（Verified）
- `node --check 05-实施成果/isad-textbook-bank.js && node --check 05-实施成果/classflow.js && node --check 05-实施成果/classflow-cloud.js` → 退出码 `0`。
- `node 05-实施成果/test-classflow.js` → `通过 19 项，失败 0 项`（新增 TC-18 至 TC-19）。
- `node 05-实施成果/audit-security.js` → `安全与合规扫描全部通过（0 错误）`。

## [v2.4.0] - 2026-12-18（课件播放模式 PPT 互动 + 离线二维码 + GitHub 自动归档）

### 新增（Added）
1. **课件播放模式（方向三，`05-实施成果/classflow.js`、`05-实施成果/qr-lite.js`）**
   - 新增全屏/沉浸式课件播放台 `openSlideMode()`（内置 5 页课程幻灯片，支持键盘翻页与导入本地图片课件），播放时可在画面上方实时飘过弹幕、底部一键从 ISAD 100 题库发布 60 秒限时题并查看统计。
   - 新增零外部依赖标准二维码生成器 `qr-lite.js` 与 `buildJoinUrl()` / `parseJoinParams()`，播放课件时一键弹出可扫二维码，学生扫码打开页面自动预填课堂号与学生身份。
2. **GitHub 个人仓库预配置与自动归档（`05-实施成果/classflow.js`）**
   - 默认目标仓库预配置为 `kaifengyu55-hub/isad-classflow-2541403006`，在入仓弹窗中新增「每 3 分钟自动归档到 GitHub」开关（`toggleAutoArchive()`），仍严格拦截 `DSDH-ar/ISAD@main` 且 PAT 仅存当前会话内存。

### 验证命令与结果（Verified）
- `node --check` 全部 4 个核心 JS 文件退出码 `0`；`node 05-实施成果/test-classflow.js` → `通过 21 项，失败 0 项`；`node 05-实施成果/audit-security.js` → `0 错误`。

## exam-lan
- local.js、app.js、client.js、page.js、build.js：解决旧域名不可达时课堂无法开始的问题。增加网卡选择、学生短地址、逐题占比与 CSV、独立 Node 运行包。
- lan-test.js、ui-test.js 及 CI：只访问模拟服务。npm run verify 验证 HTTP、DOM、语法与旧版回归。结果见 05-实施成果/verification.txt。
- D1–D8 补充本次实现范围、证据和待现场验证项。样例仅来自本地虚构课堂。

## 课堂增强版
本地程序支持放映与图片课件、实时节奏和举手、题库与倒计时、状态过滤和可复现点名、成绩分析及分级归档。兼容历史 SQLite。npm run verify 包含模拟 GitHub 提交，不访问生产课堂。Windows 升级验证见 upgrade-test.ps1。

## 2026-12-19 · 现场核验工具
- 为区分模拟通过与现场通过，新增现场核验.html、考试交付指南.md、exam-check.js，更新 D6、D8 与验证输出。
- 影响仅限演示与校验材料，原课堂入口与数据库结构不变。回退时使用 f63319d 的材料，先另存已导出的记录。
2026-12-19 将讨论入口改为弹幕，新增独立投屏墙、教师暂停和隐藏功能。复用 events 表，旧版本不识别隐藏标记，回退时请勿投屏历史消息。
弹幕墙改为分行向左滚动，按消息宽度安排发射间隔，打开时回放最近 12 条。局域网版支持按需启动器设置闲置超时。
