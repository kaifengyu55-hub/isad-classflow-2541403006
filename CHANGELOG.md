# 变更说明（CHANGELOG）

本文件按**功能模块**记录当前交付（知堂教学工作台 / ClassFlow Go 版，`exam-lan` 分支，Go 1.27 + SQLite 单二进制）相对于老师原版静态网页 ClassFlow v1.0（`classflow.js` + `classflow-cloud.js` 静态站点原型）的全部改动；并保留各历史版本摘要。当前主入口为 `05-实施成果/ClassFlow.exe`（对应交付包 `ClassFlow-go.exe`；源码：`cmd/classflow/main.go`、`internal/server/server.go`、`internal/server/archive/records.go`、`internal/server/web/app.js`、`internal/server/web/app.css`、`internal/server/web/index.html`）。旧 Node.js 版（`classroom.cjs` 及 `local.js`/`records.js`/`client.js`/`extras.js`/`page.js` 等）保留在提交 `5539b77` 及更早历史中。

## [2026-12-25] Go 单二进制重构、墨绿 UI 与功能修复

### 改动文件与内容

| 文件/目录 | 改动 |
| --- | --- |
| `cmd/classflow/main.go`、`internal/store/`、`internal/server/server.go`、`internal/server/archive/`、`internal/server/bank/` | 以 Go 1.27 + `net/http` + `modernc.org/sqlite` 重构后端：保留 5 张 SQLite 表结构、SHA-256 摘要、Mulberry32 可复现点名、全部 25 个 `/v3/*` 操作、`/s/<短码>` 短链、`/embed.js`、`/textbook/<chapter>`、`/classflow-alive` 探活与 7 文件脱敏归档；`//go:embed` 内嵌全部前端资源与题库 |
| `internal/server/web/index.html`、`app.css` | 重写现代教学工作台 UI：暖纸白 `#f4f4f0`、深石墨侧栏 `#121417`、墨绿主色 `#0f766e`；桌面端侧边栏 + 吸顶操作栏 + 4 列 KPI 卡；≤760px 单列移动布局与 ≥44px 触控高度；品牌名「知堂教学工作台」 |
| `internal/server/web/app.js` | 重写教师/学生工作台、考试与互动逻辑；名单导入新增原生 Excel 97-2003 二进制 `.xls` 解析（OLE2 FAT/DIFAT/MiniFAT + BIFF8 SST/LABELSST/LABEL/NUMBER/RK/MULRK/FORMULA/BOOLERR，纯 JS 零依赖）与 `.xlsx`/`.pptx` 解析；提交创建前兜底解析与「有效行 0」拦截，预览显示「创建后应到 N 人」；新增课堂内「导入 / 更新名单」入口，调用 `/v3/roster` 即时刷新应到人数；KPI 应到人数严格取名单总人数（未导入时标注提示） |
| `internal/server/web/quiz.html` | 内嵌课程题库（100 道单选题，题干/选项/答案/解析/分类），作为 `GET /quiz.html` 提供自测页；移除原页底部 `/embed.js` 注入避免与放映混淆 |
| `internal/server/web/app.js`（放映） | 放映舞台默认自动载入 `/quiz.html` 题库并逐题放映，点击选项显示正确答案与解析，翻页同步学生端页码；保留图片/PPTX 导入覆盖与「恢复课程题库」；放映工具栏新增「题库自测页」 |
| `internal/server/web/zip-browser.js` | 还原为普通 UMD 脚本（此前误以 ES module `export default` 形式加载，导致浏览器 `window.fflate` 未定义、xlsx/pptx 解析失败）；名单文件解析错误改为持久显示在导入预览区 |
| `internal/server/server.go`（扫码） | 二维码地址改为按当前请求主机与实时网卡计算（`lanOrigin`），切换 Wi-Fi/手机热点后刷新即生效；`PickLANIP` 排除 `169.254.*` 链路本地与蓝牙/虚拟网卡，优先手机热点网段（`192.168.137.*`、`172.20.10.*`） |
| `internal/server/lan_test.go` | 新增回归测试：二维码实时地址、课程题库内嵌、`/v3/roster` 名单更新与应到人数、`zip-browser.js` 普通脚本校验 |
| `05-实施成果/README.md`、`README.md`、`GO_ARCHITECTURE.md`、`01`–`04`/`06`/`07` 文档 | 运行卡与 README 重写为 Go 版；D1–D4、D6、D7 中旧 Node 文件名与命令同步为 Go 版对应项（`cmd/classflow/main.go`、`internal/server/server.go`、`internal/server/archive/records.go`、`internal/server/web/app.js`、`go test ./...`、`go build`），D8 保持原样 |

### 验证命令与实测结果（2026-12-25）

```bash
go test -v ./...                                   # internal/server 全部 PASS（含新增 4 项回归测试）
go build -o 05-实施成果/ClassFlow.exe ./cmd/classflow   # 退出码 0，单文件约 17 MB
node --check internal/server/web/app.js            # 退出码 0
node 05-实施成果/audit-security.js                  # 0 错误
```

- 真实 `.xls`（学生记分册 75 人）上传：导入汇总「成功 75 行 / 跳过 0 行 · 创建后应到 75 人」，首末记录与表格解析一致。
- 手机扫码：局域网地址 `http://172.20.10.3:3000` 返回 200，`/quiz.html` 200 且含 100 题。
- 交付包：`ClassFlow-go-win-x64.zip`（约 9.8 MB，含 `ClassFlow-go.exe`、`Start-Go.cmd`、`README.md`、`GO_ARCHITECTURE.md`、`THIRD-PARTY.txt`）。

## [2026-12-23] 功能补齐：A1/A2、方向 1/3/4、预警与无障碍

### 改动文件与内容

| 文件 | 改动 |
| --- | --- |
| `app.js` | 学号校验收紧为 `^\d{8,12}$`；新增公开 `practice`、教师 `slide`/`remark` 操作；`status` 扩展为六态（正常/请假/缺勤/迟到/早退/其他）；点名候选改为排除请假/缺勤；`state` 增加 `slide`、`chatAlerts`（教师）与 `remark`；新增 `GET /embed.js`、`GET /textbook/<chapter>` |
| `embed.js`（新增） | 教材注入组件 `embedScript`（`window.ClassFlowEmbed` 独立命名空间、右下角随堂练）、`textbookHtml()`、`practiceQuestions()` |
| `build.js` | 构建时额外输出 `05-实施成果/embed.js` |
| `client.js` | 名单导入重写（8–12 位学号校验、逐行问题行号与「成功 N / 跳过 M」、表头识别与列映射、粘贴/CSV/TXT/JSON/XLSX 及 HTML/文本型 .xls）；`poll()` 连续失败 3 次停止调度并显示重试按钮；修复「一键开课并放映」与「记住我自动签到」的 `requestSubmit` 问题；学生端显示课件页码、教师端显示异常发言预警与学情提示；支持 `?room=<id>` 直接进入课堂（PPT 外链面板） |
| `extras.js` | 课件 `page()` 通过 `send("slide", …)` 翻页联动；考勤卡片六态下拉 + 备注输入；新增「复制 PPT 外链」；题库章节加「本地嵌入页」链接；归档推送文案改为完整可读脱敏版 |
| `page.js` | 增加 `:focus-visible` 焦点环、移动端控件最小高度 44px、`prefers-reduced-motion` 降速、`.linkBtn` 样式 |
| `records.js` | 归档 `roster.json` 增加 `remark`；`push` 从裁剪版 `publicFiles` 改为脱敏后可读完整版 `pack.local`（保留清洗后的题干、选项、答案与弹幕文本） |
| `test.js`、`tests/ui-test.js` | 适配 8–12 位学号测试数据 |
| `tests/feature-test.js`、`tests/import-test.js`、`tests/ui2-test.js`、`tests/embed-test.js`（新增） | 覆盖新增功能：学号/六态/联动/预警/嵌入/归档、导入与列映射/XLSX/JSON、按钮/自动签到/PPT 面板/降级、教材嵌入组件 |
| `package.json` | `verify` 加入上述 4 个新测试 |
| `05-实施成果/classroom.cjs`、`05-实施成果/embed.js`、`verification.txt`、`exam-e2e.log` | 重建产物与真实日志刷新 |
| `01/02/03/04/05/06 文档与 README` | 同步更新需求、接口（25 个 `/v3/*` op）、事件类型、归档字段、嵌入与 PPT 方案、测试记录；`07`/`08` 未改动（保留现场与人工补录占位） |

### 验证命令与实测结果（2026-12-23）

```bash
npm run verify   # 退出码 0：test.js 1/1、lan-test、pro-test、ui-test、feature-test、import-test、ui2-test、embed-test、旧版 21 项、安全扫描 0 错误
node exam-e2e.js # 退出码 0：8 项检查全 PASS
```

关键新增输出：`PASS 学号规则、六态考勤备注、翻页联动、异常发言预警、随堂练/教材嵌入、完整归档字段`；`PASS 粘贴名单：成功3/跳过2…`；`PASS XLSX 导入、列映射提交与落库名单（2 人，专业缺省为「未填写」）`；`PASS 一键开课并放映…`；`PASS 记住我自动签到…`；`PASS PPT 外链面板直达课堂 + 课件翻页联动…`；`PASS 轮询连续失败 3 次后停止空转…`；`PASS 数字教材嵌入组件…`。完整日志见 `05-实施成果/verification.txt`。

### 已知边界（未做即如实声明）

- 未做成原生 Office/WPS 任务窗格插件：方向 3 采用题目允许的「外链面板」+ 浏览器课件翻页联动；真实 PowerPoint 中超链接打开面板的截图需现场演示补充。
- 未直接修改老师 `html教材/` 源文件（仓库内无该目录）：方向 4 提供可注入脚本 `/embed.js` 与本地演示页 `/textbook/<chapter>`，实际教材页需本人加一行 `<script>` 或同源部署。
- 旧版 OLE 二进制 `.xls` 无法在前端解析，提示另存为 `.xlsx`/CSV；HTML/文本型 `.xls` 可读取。
- 无障碍/375px 为 CSS 与 jsdom 层面改进，尚无真实手机截图。

## [2026-12-23 追加] 本地预设草稿（点评 / 题目，不调用外部 AI）

- `extras.js`：新增 `QUESTION_DRAFTS`（6 道预置 ISAD 单选题）与 `localComment(d)`（按签到、正确率、薄弱题、脉搏、异常发言套用本地预设语言生成教师点评草稿，文末注明「本地预设模板生成，未调用外部 AI」）；报告页新增「生成点评草稿 / 复制点评草稿」卡片（`#draftBox`）。
- `client.js`：发题表单新增「填入预设题目草稿」按钮（`data-pro="draftq"`），自动填入题干、选项与正确答案，教师可修改后发布。
- `tests/draft-test.js`（新增）：jsdom 验证点评草稿生成/复制、题目草稿填入与按钮文案；`package.json` 的 `verify` 已加入该测试。
- 文档：`02`（FR-13）、`04`（§4.3）、`05-实施成果/README.md`、`06`（2.4 新增输出与 TC-21）与根 `README.md` 同步补充；`07`/`08` 未改动。
- 验证：`npm run verify` 退出码 0（含 `tests/draft-test.js`）、`node exam-e2e.js` 8/8。

## [2026-12-22] 归档配置外置与脱敏正则修正（本次补全）

### 改动文件、原因与内容

| 文件 | 改动 | 原因 |
| --- | --- | --- |
| `records.js` L5–9 | 仓库名、归档分支、基线分支改为优先读取环境变量 `CLASSFLOW_ARCHIVE_REPO`、`CLASSFLOW_ARCHIVE_BRANCH`、`CLASSFLOW_ARCHIVE_BASE_BRANCH`，缺省回退 `kaifengyu55-hub/isad-classflow-2541403006`、`classroom-archives`、`exam-lan` | 原先把目标仓库/分支写死在源码中，换仓库只能改代码，且存在误推第三方仓库的风险 |
| `records.js` `clean()` | 将 `.replace(/\d{6,}/g, "[数字]")` 改为 `.replace(/(?<![\d.])\d{8,12}(?![\d.])/g, "[数字]")` | 旧正则把题干/弹幕中所有 6 位以上普通数字（如 `123456`、`7654321`）误替换为占位符；新规则仅遮蔽形似学号的 8–12 位独立数字，且不切断小数与长数字 |
| `05-实施成果/classroom.cjs` | `npm run build` 重新打包生成 | 使运行产物与 `records.js` 源码一致 |
| `exam-e2e.js`（新增） | 独立端到端验收脚本（临时 SQLite、虚构名单、本地 127.0.0.1 服务、模拟 GitHub API） | 用真实运行日志证明上述修复与核心流程，不触碰生产数据 |
| `05-实施成果/exam-e2e.log`（新增） | 上述脚本真实标准输出 | 测试证据留存 |
| `05-实施成果/verification.txt` | 重新执行 `npm run verify` 并覆盖保存 | 回归证据与当前代码同步 |
| `01–04、06–08、CHANGELOG.md、05-实施成果/README.md` | 按局域网版真实代码重写/补齐（见下） | 旧文档仍描述云端/静态页方案，存在“文档与实现不一致”扣分风险 |
| `.gitignore` | 增加 `classroom-data/*` 并保留 `!classroom-data/ISAD-MOCK/` | 防止真实课堂归档被误提交，仅保留虚构样例 |

### 验证命令与实测结果（真实终端输出）

```bash
node --check records.js && node --check app.js && node --check local.js   # 退出码 0
npm run build                                                              # 生成 05-实施成果/classroom.cjs
node exam-e2e.js                                                           # 8 项检查全部 PASS（日志：05-实施成果/exam-e2e.log）
npm run verify                                                             # 全部 PASS（日志：05-实施成果/verification.txt）
```

`exam-e2e.js` 实测覆盖：① 开课与重复学号 400 拦截；② 学生签到、姓名不符 403、重复签到 409；③ 发题、答案隔离、收题公布与重复作答 409；④ 公平点名最小次数轮转、连续两次不同人、`mulberry(seed)` 复算一致；⑤ 弹幕 2 秒限频 400、越权 403、教师隐藏、暂停/恢复；⑥ 本地 7 份归档文件生成与字段/脱敏校验；⑦ 环境变量覆盖仓库/分支生效、未设置时回退默认值；⑧ 打包产物包含新逻辑且不再含旧 `\d{6,}` 正则。`npm run verify` 中 `test.js` 1/1、`tests/lan-test.js`、`tests/pro-test.js`、`tests/ui-test.js`、`test-classflow.js` 21/21、`audit-security.js`（0 错误）全部通过。

---

## 一、相对 ClassFlow v1.0 的全部功能改动（按模块）

### 1. 运行形态与数据层

| 原版 v1.0 | 当前实现 | 说明 |
| --- | --- | --- |
| 纯静态网页 + GitHub Pages；数据分散在浏览器 `localStorage`（名单、考勤、点名等）与云端三表（弹幕/题目/答卷） | Node.js 本地 HTTP 服务（`local.js`）+ 统一请求入口 `app.js`（`app.fetch`）+ 内置 `node:sqlite` 数据库 `attendance.sqlite` | 教师机单进程同时服务教师端（`127.0.0.1:3000`）与同网学生端（局域网 IP:3000），不依赖外网域名 |
| 云表三张（`cf_danmaku` / `cf_questions` / `cf_answers`） | 五张 SQLite 表：`lessons`、`marks`、`rooms`、`tickets`、`events`（事件溯源，记录 `quiz/stop/answer/call/status/chat/chatGate/hiddenChat/pulse/hand/done` 等事件） | 结构见 `04-详细设计.md`；表定义来自 `app.js` 的 `schema` 数组 |
| 无本地归档与健康检查 | 教师机本地归档目录 `classroom-data/YYYY-MM-DD_<id8>/`（7 份文件）；`GET /classflow-alive` 返回 204；学生短链 `GET /s/<10位短码>` 302 到 `/?join=<id>`（失效返回 410 文本） | 归档写入受 `127.0.0.1` + `Host` + `Origin` 三重限制（`local.js`） |
| 手工部署静态文件 | `build.js` 用 esbuild 打包为单文件 `05-实施成果/classroom.cjs`（含前端页面、二维码库、题库、服务端） | 支持 `Start.cmd` / `Start.command` / `node classroom.cjs` 启动 |
| 端口/网卡固定或人工配置 | 自动评分选择私网 IPv4；`LAN_IP`、`PORT`、`PUBLIC_URL` 可覆盖；端口占用且未显式指定时在 3000–3010 间顺延；`CLASSFLOW_IDLE_MS` 支持空闲退出 | `local.js` |

### 2. 身份认证与访问控制

| 原版 v1.0 | 当前实现 |
| --- | --- |
| 教师口令明文写在前端（`isad-teacher-2026`），仅前端比对 | 教师凭据为浏览器随机 UUID，保存在 `localStorage.teacher` 与 URL hash（`#<uuid>`）；服务端只保存 `SHA-256(key)` 摘要（`hash()` 输出以 `-` 连接的十进制字节串，`Uint8Array` 直接 `join("-")`）作为 `lessons.owner`，所有教师操作按 `owner === l.owner` 判定；源码与日志中不出现明文口令 |
| 云端以表级/列级权限隔离答案 | 学生签到签发 `token`（36 位十六进制，存浏览器），服务端只存 `SHA-256(token)` 写入 `tickets(id,num,secret)`；每次学生请求校验 `id + num + token`；学生 `state` 不返回 `rows`/`roster`、未收题的正确项与他人的 `answers`（仅返回本人 `mine`） |
| 无防重复作答 | `events` 主键 `(id,kind,uid,num)` 保证同一题同一学生只有一条 `answer`，重复提交返回 `409 已作答` |
| 教师操作无独立校验 | `bank`、`store`、`slides`、`pauseChat`、`resumeChat`、`hideChat`、`close`、`finish`、`quiz`、`stop`、`call`、`status`、`done` 均要求教师身份，否则 `403`；学生越权 `hideChat`/`pauseChat` 已在测试中验证返回 `403` |
| — | 管理链接即凭据：`teacherLink` 复制带 `#key` 的链接用于教师换设备；运行卡/界面提示“持有管理链接即可查看名单”及 HTTP 明文边界 |

说明：原版 `classflow.js` / `classflow-cloud.js` 的 8 个云端方法（`sendDanmaku`、`fetchDanmaku`、`hideDanmaku`、`publishQuestion`、`fetchQuestions`、`withdrawQuestion`、`submitAnswer`、`fetchAnswers`）与 `checkTeacherCode` 作为前期网页/Mock 沙箱的兼容资料保留在 `05-实施成果/`，当前局域网版不再调用任何云端数据库。

### 3. 名单导入与考勤

- **课堂创建与名单校验**（`app.js` `op === "create"`；`client.js` `parse()`）：课程名 ≤50 字；签到时长限 `2/5/10/15/30/60` 分钟；名单 ≤500 人；学号规则 `^\w[\w-]{0,31}$`（首位为字母/数字/下划线，允许 `-`）；姓名 ≤32；专业 ≤64，为空或非法时存为「未填写」；重复学号由服务端返回 `400 名单存在重复学号或无效字段`。
- **前端预览**：粘贴/选择 `.csv`/`.txt` 后实时提示“有效名单 N 人 · 专业未填写 M 人”；重复学号行以红底列出“第 i 行 · 重复学号 xxx”；`parse()` 抛错时显示行号 `名单第 i 行格式错误或学号重复`。
- **与 v1.0 的差异（未移植）**：原版的 XLS/XLSX/JSON 解析、列映射猜测、六态考勤（正常/请假/缺勤/迟到/早退/其他）与备注、任意格式追加导入未进入局域网版；当前考勤状态仅 **正常 / 请假 / 缺勤** 三种（`app.js` `status` 白名单），由教师在「考勤」页下拉调整，事件写入 `events(kind='status')`；未签到名单由名单与 `marks` 差集计算展示。
- **签到**：`join` 需姓名与学号同时匹配名单（名单非空时），否则 `403 与教师名单不符`；已签到学号重复签到返回 `409 该学号已签到，请用原设备进入`；签到截止或课堂结束后 `join/info` 返回 `410 签到已结束`；`close` 立即停止签到（`ends = min(ends, now)`），`slides` 在已截止且未结束时为教师重开 5 分钟签到（`ends = now + 300000`）。
- **扫码入班**：教师端「考勤 → 扫码加入」展示服务端用 `qrcode` 生成的点阵在 `<canvas>` 绘制（`client.js` `draw()`）；`/s/<10位hex>` 短链由 `local.js` 查 `lessons` 表匹配（`substr(replace(id,'-',''),3,10)`）并校验未截止。

### 4. 随堂答题、统计与题库

- **发题**（`app.js` `op === "quiz"`）：教师端可手动发单选题（题干 ≤300、2–6 个互不相同选项各 ≤100、正确答案索引），或从内置题库选 1 题发布；`seconds` 仅接受 `30`/`60`（否则不限时），服务端记录 `deadline = now + seconds*1000` 并随 `state` 同步；同一时间只允许一道未收题（`open` 为真时报错并提示先收题）。
- **作答与公布**：学生端 `answer` 仅接受当前开放题、`uid === last.uid`、整数选项索引；重复提交 `409 已作答`；收题 `stop` 后或截止时间后 `closed` 生效，`state` 才向学生返回 `correct` 与 `explain`（来自题库 `ref` 匹配到的解析）；收题前 `correct` 为 `null`。学生端可查看「错题本」（本课已收题中本人答错的题与解析）。
- **统计**：教师端「答题」显示每题选项人数/百分比、正确率与进度条，无作答显示“暂无作答”；`quizCSV` 导出 `逐题统计.csv`（列：题号/选项/人数/占比/作答人数/正确率，UTF-8 BOM）；学生端 `state` 只含本人答案。
- **导出与防 CSV 注入**：`报告` 页提供「导出成绩 CSV」（含学号、姓名、状态、作答、答对、点名、签到时间、专业、正确率与各题答案；对以 `=+-@` 开头的单元格前置 `'` 并用 BOM）、「导出课堂详情」（`课堂详情.json`，含 `rows/roster/quizzes/calls/chat/title/started` 原始数据，仅教师保存）、「下载脱敏归档数据」（`summary()` 统计 JSON）。
- **题库与教材衔接**：`05-实施成果/isad-textbook-bank.js` 内置 `ISAD_TEXTBOOK_BANK`：12 个章节/资源直达链接（ch01–ch09、lab、packs、env，指向 `https://dsdh-ar.github.io/ISAD/html教材/...`）与 100 道单选题（分类：信息系统分析与设计、智能体专题，含选项、答案、解析）；`app.js` `op === "bank"` 返回整包，`quiz` 校验 `ref` 与题库题干/选项/答案一致后写入解析。教师端「题库」页可搜索题号/关键词并点击发布；「30 秒快答」随机抽题发布 30 秒限时题。
- **30 秒倒计时**：`extras.js` 每 400ms 更新 `.remaining` 与禁用超时按钮；服务端 `deadline` 为最终判定（客户端仅展示）。

### 5. 公平点名、课堂脉搏与课堂破冰

- **公平点名**（`app.js` `op === "call"`）：仅从已签到且 `status === "正常"` 的学生（`rows`）中选候选；取“被点次数最少”的候选集合按学号升序排序为 `pool`；用 `crypto.getRandomValues` 生成 `seed`，`chosen = pool[Math.floor(mulberry(seed) * pool.length)]`；事件记录 `seed / pool / algorithm: "Mulberry32" / task`。`extras.js`「复核抽签」以同一 `mulberry()` 复算并展示候选顺序、种子与是否一致；测试中用 `mulberry(seed)` 复算验证。请假/缺勤学生不参与抽取（`rows` 的 `r.status` 由 `events(kind='status')` 最新值或默认「正常」决定）。
- **课堂破冰**：`call` 可带 `game: true`，从 4 条固定任务按 `seed % 4` 生成 `task`；学生端 `state.task` 与 `called` 提示“轮到你了”。
- **课堂脉搏**：学生 `pulse` 提交 `0/1/2`（听懂/有点快/再讲一遍），`latest("pulse")` 按学号取最新一次；教师端显示三档人数与「偏快+重讲」占比，`pulse.warning` 在慢比例 `>= 35%` 为真并提示减速（`extras.js` 中同样按 0.35 阈值计算展示）；学生举手 `hand` 去重，教师 `done` 标记已解答后移出队列。
- **与原版差异**：原版 v1.0 无点名、无脉搏、无举手；当前新增均为事件溯源实现。

### 6. 弹幕与投屏

- **发送**（`app.js` `op === "chat"`）：消息 ≤160 字；教师可通过 `pauseChat/resumeChat` 写 `chatGate` 开关；暂停后发送返回 `403 教师已暂停弹幕`；同一发送者（学生按学号、教师按空 `num`）2 秒内再次发送返回 `400 请稍后再发`；教师也可发送弹幕（`by` 显示“教师”）。
- **教师管理**：`hideChat` 写入 `hiddenChat` 事件（`uid` 为被隐藏弹幕事件 `uid`），`state` 对所有角色过滤已隐藏项；**不删除原始记录**，本地归档仍保留（见 `exam-e2e.js` 归档断言）；`pauseChat/resumeChat` 写 `chatGate` 布尔事件。
- **展示**：教师端 `state` 返回最近 80 条（`.slice(-80)`），学生端 `by` 仅显示“我/同学/教师”（教师端可关联 `rows` 显示真实姓名）；`client.js` 提供全屏「投屏弹幕墙」`dialog#cfWall`（`openWall()`/`refreshWall()`：不显示姓名、按轨道从右向左滚动、打开时回放最近 12 条、`aria-live=polite`，并管理入墙去重与动画结束移除）；`extras.js` 仅负责课件放映时的 `#fly` 飘屏弹幕。
- **原有本地弹幕兜底**：v1.0 的 `toggleDanmaku()` 本地弹幕仅保留在旧沙箱/兼容文件，当前局域网版统一走服务端聊天事件与弹幕墙。

### 7. 课件放映与教材入口

- **课件**（`extras.js` `stage`）：内置 4 页幻灯片（“系统分析 / 需求建模 / 数据设计 / 课堂实践”），支持导入 JPG/PNG/WebP 图片与“每页恰好一张图”的 PPTX（浏览器端用 `zip-browser.js`/fflate 解压 `ppt/slides` 图片；不符合条件时报错提示）；方向键翻页、`Q` 显示签到码、`Esc` 退出、全屏 API；放映底部含“上一页 / 下一页 / 签到码 / 弹幕开关 / 发题 60 秒 / 快答 30 秒 / 退出”工具条；课件仅保存在页面内存（刷新即丢）。
- **与数字教材衔接**：题库页「在线教材 · 章节直达」渲染 `ISAD_TEXTBOOK_BANK.chapters` 的 12 个外部链接（`target=_blank rel=noopener`）；不修改教材页面，不是 iframe/脚本注入式嵌入。
- **与 v1.0 差异**：v1.0 没有课件放映、PPTX 导入、二维码投屏；当前版本也**不是** PPT 加载项/插件，PPT 放映联动属于未实现范围（见 `01-规划与可行性.md` Won't）。

### 8. 过程化课堂数据归档（方向 1、2 支撑）

- **本地归档**（`records.js` `records()` / `storeFor()`）：按课堂 `id` 输出 7 份文本文件到 `classroom-data/<YYYY-MM-DD>_<id前8位>/`（日期按 `started + 8h` 的 UTC 日期计算）：
  `roster.json`（学生别名 `student`、掩码 `number`、`major`、`at`、`status`）、`questions.json`（`uid/ts/question/options/ref/deadline/correct`，收题前 `correct` 不落库）、`answers.json`（`student/uid/choice/ts`）、`danmaku.json`（`student/ts/text`，含被隐藏的原始发言）、`rollcall.json`（`student/ts/seed/pool/algorithm/task`，`pool` 转别名）、`summary.json`、`summary.csv`（`registered/present/questions/answers/correct/calls/comments`）。
- **脱敏规则**：学号别名 `sha256(owner + id + 学号)` 前 12 位；学号掩码保留前后各半（长度 <8 为 `****`）；文本 `clean()` 先按名单替换 `[姓名]`/`[学号]`，再用 2026-12-22 修正后的正则遮蔽 8–12 位独立数字为 `[数字]`（不再误伤 6–7 位普通数字）。
- **归档模式**：`store` 仅在教师本机 `127.0.0.1` 且 `Host`/`Origin` 校验通过时可用；`mode` 缺省/`"local"` 保存一次；`"auto"` 每 180000ms 定时保存（课堂 `finished` 后停止，任务仅存内存）；`"off"` 关闭定时；`"status"` 查询；`"push"` 调 GitHub API。
- **GitHub 推送**：`push()` 用本机 `gh api` 调用 `matching-refs/heads/<branch>`、必要时从 `baseBranch` 创建分支 `refs`、再以 `graphql` `createCommitOnBranch` 提交 `publicFiles`。提交内容为脱敏公开版：`roster` 仅 `{student,status}`、`danmaku` 仅 `{student,ts}`、`questions` 仅 `{uid,ts,ref,count}` 且不含 `correct`；`answers`、`rollcall` 仍含别名与 `choice/seed` 等。推送目标与分支在 2026-12-22 改为环境变量可覆盖（见顶部变更）。
- **与 v1.0 差异**：原版仅上传一份 `选课名单.json` 且硬编码旧仓库；当前支持完整 7 文件归档；没有云端生产表写入。

### 9. 前端界面与交互

- `page.js`：单页 HTML 外壳、`<header>/<div id=msg>/<main>/<dialog>`、全部 CSS；教师端顶栏含「全部课堂 / 状态 / 结束课堂」，学生端隐藏返回与结束按钮；移动端 `@media(max-width:760px)` 适配 375px。
- `client.js`：教师 8 个标签页 `考勤 / 课件 / 脉搏 / 题库 / 答题 / 点名 / 弹幕 / 报告`，学生 4 个标签页 `答题 / 脉搏 / 弹幕 / 错题本`；`poll()` 每 2 秒请求 `state`，失败指数退避至 30 秒，`visibilitychange` 可见时补拉，`seq` 防旧响应覆盖；`pending` 锁避免并发写入；`send()` 统一提交后立即 `poll()`；`toast` 4 秒自动消失；教师凭据 `location.hash` 与 `localStorage.teacher` 共用（首次随机生成）；学生凭据 `localStorage["class-"+id]` 持久化，“记住我”将姓名学号写入 `localStorage.cfProfile`；教师首页支持按课名/日期/课堂号筛选历史课堂。
- `extras.js`：课件放映、脉搏展示、举手队列、题库搜索与发布、点名复核、PPTX 图片解析挂载在页面底部；`client.js` 负责全屏投屏弹幕墙（`openWall()`/`refreshWall()`）并合并其 `decorate(tab,panel)` 输出。

### 10. 测试、安全扫描与运维材料

- 自动化：`test.js`（内存 SQLite API 单元测试）、`tests/lan-test.js`（真实启动 `classroom.cjs` + jsQR 解二维码 + HTTP 全流程）、`tests/pro-test.js`（公平点名/截止时间/归档与模拟 GitHub 提交）、`tests/ui-test.js`（jsdom 教师/学生端 DOM）、`exam-e2e.js`（本次独立验收）、`05-实施成果/test-classflow.js`（旧版功能回归 21 项）、`05-实施成果/audit-security.js`（D1–D8 存在性与零明文/零 PAT/零 `console.log` 扫描）、`exam-check.js`（现场核验页 7 项勾选门禁导出）。
- CI：`.github/workflows/ci.yml` 在 `ubuntu-latest` 运行 `npm ci && npm run verify`，并在 `release(lan-v1.1.0)` / `build(updater)` 前缀提交时构建离线包/上传 Release（仅仓库自动化的既有流程，本次未触发）。
- 运维材料：`05-实施成果/README.md`（运行卡、环境变量、目录说明）、`05-实施成果/verification.txt`（全量回归输出）、`05-实施成果/exam-e2e.log`（独立验收输出）、`现场核验.html`（现场逐项勾选与导出）、`ClassFlow-Update.cmd`（Windows 更新校验；CI 中按旧产物哈希 `4ebc0df…` 校验的流程未随本次改动调整，若发布新离线包需同步更新哈希）。

---

## 二、版本历史摘要

| 版本/日期 | 内容 | 验证记录 |
| --- | --- | --- |
| `v2.0.0` 2026-12-15 | 面向老师原版静态页的首轮改造：A1 名单校验、A2 轮询熔断、A3 加盐哈希/一次性课堂码、A4 统计与 CSV、A5 可复现点名与 7 文件入仓规范（`05-实施成果/classflow.js`、`classflow-cloud.js`、`demo-sandbox.html`） | `node 05-实施成果/test-classflow.js` 12/12 PASS；`audit-security.js` 0 错误 |
| `v2.1.0`–`v2.4.0` 2026-12-18 | 限时答题倒计时、多题学情驾驶舱、个人成绩单、课堂脉搏/举手、100 题题库与教材链接、课堂破冰、课件播放与离线二维码、个人仓库自动归档开关 | `test-classflow.js` 21/21 PASS；`audit-security.js` 0 错误 |
| `exam-lan` 2026-12-19 | 局域网重构：`local.js` + `app.js` + `records.js` + `client.js` + `extras.js` + `page.js`；5 张 SQLite 表；`/v3/*` 接口；二维码/短链/健康检查；投屏弹幕墙与教师隐藏/暂停；`verification.txt` | `npm run verify` 全部 PASS；`tests/lan-test.js`、`tests/ui-test.js` 等 PASS |
| `2026-12-22` 本次补全 | 归档仓库/分支环境变量化、`clean()` 正则修正、重建 `classroom.cjs`、新增 `exam-e2e.js` 与真实日志、按真实代码重写 D1–D4/D6–D8/运行卡/CHANGELOG、更新 `.gitignore` | `node exam-e2e.js` 8/8 PASS；`npm run verify` 全部 PASS（见 `05-实施成果/verification.txt`） |

## 三、本次建议的语义化提交信息（待确认后手动提交，不自动 push）

```text
fix(records): 归档仓库与分支改为环境变量覆盖并保留默认值
fix(records): 学号脱敏正则仅遮蔽 8-12 位独立数字，避免误伤题干数字
test(e2e): 增加本地端到端验收脚本并保存真实运行日志
docs(exam): 按局域网版真实代码重写 D1-D4 与 D6-D8 文档
docs(delivery): 更新运行卡、CHANGELOG 与 .gitignore 归档忽略规则
chore(build): 重新打包 05-实施成果/classroom.cjs
```


## [2026-12-25] Go + SQLite 单二进制重构与现代教学工作台 UI 大改（`refactor/go-modern-ui`）

1. 架构迁移：新增 `cmd/classflow/` 与 `internal/{bank,store,archive,server}/`，使用 Go + `modernc.org/sqlite` + `net/http` + `//go:embed` 实现单文件免安装服务，完全兼容原有 5 张 SQLite 表与全部 25 个 `/v3/*` 接口。
2. UI 大改：重写 `internal/server/web/{index.html,app.css,app.js,embed.js,textbook.html}`，采用现代教学工作台风（侧边栏 + 顶部操作栏 + 4 列投影友好 KPI 卡片 + 暗色弹幕墙/放映舞台 + ≥44px 移动端适配）。
3. 交付产物：新增 `05-实施成果/ClassFlow-go.exe`、`05-实施成果/Start-Go.cmd` 与 `GO_ARCHITECTURE.md`；保留 `exam-lan` 原版 Node.js 分支作为保底。
4. 验证：`go test -v ./...` 全部通过（`TestFullClassroomFlowAndArchive` PASS），`node --check` 语法检查与 `05-实施成果/audit-security.js` 安全扫描均 0 错误。
