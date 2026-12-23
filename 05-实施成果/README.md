# ClassFlow 局域网考试版 · 运行卡与成果索引

本目录是期末上机考试的可运行成果入口（D5）。**当前主程序是 `classroom.cjs`**：单文件打包产物，自带 HTTP 服务、SQLite 访问、二维码生成与前端页面，数据落在程序旁的 `attendance.sqlite`。源码在仓库根目录（`app.js`、`local.js`、`records.js`、`client.js`、`extras.js`、`page.js`），执行 `npm run build` 重新生成本目录的 `classroom.cjs`。

## 一、进入与运行

1. 教师电脑与学生手机连接同一个允许设备互访的可信 Wi-Fi（或教师电脑热点）。仅使用虚构名单与模拟数据。
2. 运行方式二选一：
   - 免安装包：内置 `runtime/node.exe`，Windows 双击 `Start.cmd`；macOS 在终端执行 `sh Start.command`；任意平台也可执行 `runtime/node classroom.cjs`（或 `node classroom.cjs`，需 Node 24 LTS，最低含 `node:sqlite` 的 24.x）。
   - 源码方式：仓库根目录 `npm ci && npm run build && npm start`（等价于 `node local.js`，默认端口 3000，冲突时自动尝试 3001–3010）。
3. 浏览器打开教师工作台 `http://127.0.0.1:3000`（以启动窗口输出为准）。新建课堂、选签到时长（2/5/10/15/30/60 分钟）、粘贴或上传名单（`学号 姓名 专业`，专业可空，CSV/TXT 或粘贴，≤500 人）。
4. 学生用系统相机扫教师投屏二维码，或打开窗口/运行卡里的短地址 `/s/<10位短码>`，在系统浏览器签到。签到后留在原浏览器参与答题、脉搏反馈与弹幕。
5. 下课后教师点「结束课堂」。按 `Ctrl+C` 或关闭启动窗口停止服务；停服后可整目录备份 `attendance.sqlite`。

### 可用环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 监听端口；被占用且未显式指定时自动试 3001–3010 |
| `LAN_IP` | 自动评分选择 | 指定学生访问的本机 IPv4（必须属于本机网卡） |
| `PUBLIC_URL` | 无 | 反向代理/公网入口时覆盖展示与校验用 origin |
| `OPEN_BROWSER` | 未设置 | 设为 `1` 时启动后自动打开教师工作台 |
| `CLASSFLOW_IDLE_MS` | 无 | 空闲自动退出毫秒数（按需启动器使用） |
| `CLASSFLOW_ARCHIVE_REPO` | `kaifengyu55-hub/isad-classflow-2541403006` | 教师端「推送到 GitHub」目标仓库 `owner/repo`（`records.js` 读取） |
| `CLASSFLOW_ARCHIVE_BRANCH` | `classroom-archives` | 归档目标分支（`records.js` 读取） |
| `CLASSFLOW_ARCHIVE_BASE_BRANCH` | `exam-lan` | 不存在归档分支时作为起点的分支（`records.js` 读取） |

说明：只有教师本机 `127.0.0.1` 且带正确 `Host/Origin` 的请求才会启用 `store` 归档；本地保存不依赖网络；`push` 依赖本机已登录的 GitHub CLI 与目标仓库写权限，推送失败时本地已保存的 7 份文件不受影响。

## 二、目录清单

| 路径 | 用途 |
| --- | --- |
| `classroom.cjs` | **当前主交付程序**（由根目录源码经 `build.js` 打包） |
| `Start.cmd` / `Start.command` | Windows / macOS 启动脚本（需配套 `runtime/` 或系统 Node） |
| `verification.txt` | 本次 `npm run verify` 真实终端输出（含 `test.js`、`tests/lan-test.js`、`tests/pro-test.js`、`tests/ui-test.js`、`test-classflow.js`、`audit-security.js`） |
| `exam-e2e.log` | 独立验收脚本 `exam-e2e.js` 的真实运行日志（8 项检查全通过） |
| `embed.js` | 数字教材注入组件（`embed.js` 源码导出；由 `build.js` 生成，也可复制到教材页 `<script src="/embed.js" data-chapter="ch01">`） |
| `THIRD-PARTY.txt` | 第三方依赖许可说明 |
| `classflow.js`、`classflow-cloud.js`、`demo-sandbox.html`、`test-classflow.js`、`audit-security.js`、`generate-sample-archive.js`、`isad-textbook-bank.js`、`qr-lite.js`、`package.json` | 前期网页端 / Mock 沙箱方案与 v1.0 兼容演示资料，**不是当前局域网版的运行入口**；不要用它们连接生产云端或生产仓库 |

说明：免安装 ZIP 中的 `runtime/`（Node 可执行文件）不随仓库提交；本仓库保留源码与打包产物，按上节运行方式使用即可。

## 三、数据、归档与隐私

- 运行数据库：启动目录 `attendance.sqlite`（5 张表：`lessons`、`marks`、`rooms`、`tickets`、`events`），**不要提交到 Git**（已被 `.gitignore` 的 `*.sqlite*` 忽略）。
- 归档文件：教师端「报告 → 课堂归档」保存到 `classroom-data/YYYY-MM-DD_<课堂前8位>/` 下 7 份文件：`roster.json`、`questions.json`、`answers.json`、`danmaku.json`、`rollcall.json`、`summary.json`、`summary.csv`。学号掩码形如 `90****01`，学生以 `sha256(owner+课堂id+学号)` 前 12 位别名出现，文本经姓名/学号替换与 8–12 位学号形态数字脱敏（6–7 位普通数字保留）。隐藏弹幕仅影响界面展示，本地原始归档仍保留全部发言以供审计。
- `store` 的 `push` 只推送 `publicFiles` 脱敏版本（去除弹幕/题干/选项文本与正确答案），推送目标可用上表环境变量覆盖；**禁止**将其指向老师课程生产仓库 `DSDH-ar/ISAD@main`。
- 仓库内 `classroom-data/ISAD-MOCK/` 是虚构样例（7 份），用于展示归档格式；真实课堂归档请勿提交。

## 四、2026-12-23 补齐能力速览

- **A1 名单导入**：学号须为 8–12 位数字；粘贴 / CSV / TXT / JSON / XLSX（兼容 HTML/文本型 .xls）与表头识别、列映射；预览显示「成功 N 行 / 跳过 M 行」，逐行提示重复学号、非法学号与姓名问题；专业空值记「未填写」；考勤六态（正常/请假/缺勤/迟到/早退/其他）与备注。
- **A2 可靠性**：轮询失败指数退避到 30 秒，连续失败 3 次后停止调度并显示「同步已暂停 · 点此重试」，点击或页面重新可见时立即补拉。
- **方向 3（PPT 外链面板 + 翻页联动）**：教师端「考勤 → 复制 PPT 外链」得到 `http://<IP>:3000/?room=<课堂号>#<教师key>`，在 PowerPoint 中设为超链接/动作按钮即可打开教师面板；浏览器课件放映翻页会写 `slide` 事件并在学生端显示「老师正在讲：第 X / N 页」。不是原生 Office 任务窗格。
- **方向 4（数字教材嵌入）**：`GET /embed.js` 注入脚本（`window.ClassFlowEmbed` 独立命名空间）、`GET /textbook/<chapter>` 本地演示章节页、公开 `POST /v3/practice` 返回本章 3 题随堂练；题库页章节列表新增「本地嵌入页」入口。**仓库不含老师 `html教材/` 源文件，未修改原教材页**；实际嵌入需把脚本标签加入目标章节页或同源部署。
- **预警/学情/不调用外部 AI 的预设草稿/无障碍**：教师弹幕页显示「异常发言预警」；报告页显示「学情提示」；报告页可一键「生成点评草稿 / 复制点评草稿」（按当前课堂数据套用本地预设语言，注明未调用外部 AI），答题页发题表单可「填入预设题目草稿」（6 道预置单选题，教师修改后发布）；`page.js` 增加焦点环、移动端 44px 可点区与 `prefers-reduced-motion` 降速；修复「一键开课并放映」与「记住我自动签到」的 `requestSubmit` 问题。
- `/v3/*` 业务操作共 25 个（新增 `practice`、`slide`、`remark`）；完整清单见 `03-总体设计.md` §5.2。

## 五、测试与复核

- 独立验收：`node exam-e2e.js`（使用临时目录的 SQLite 与虚构名单 90000001/90000002，启动本地 `127.0.0.1` 服务，覆盖开课、重复学号拦截、签到、防重答、点名种子复算、弹幕限频/隐藏、7 文件归档、环境变量覆盖；日志见 `exam-e2e.log`）。
- 全量回归：`npm run verify`（见 `verification.txt`；包含 `tests/feature-test.js`、`tests/import-test.js`、`tests/ui2-test.js`、`tests/embed-test.js` 四个新增测试，覆盖导入、六态考勤、翻页联动、预警、嵌入组件、完整归档与降级）。
- 更多运行约束、回滚与监控指标见仓库根目录 `07-部署交付.md`；测试用例与缺陷修复见 `06-测试报告.md`。

## 六、连不上时

- 显示旧站安全拦截页表示扫到了旧云端码，局域网版必须在本机新建课堂，新旧数据独立。确认电脑与手机同一 Wi-Fi 且未开启访客隔离/只走蜂窝数据；先访问终端显示的学生网络根地址，再检查防火墙对专用网络 Node 入站许可与端口。
- 短地址显示过期或 410：签到时长已到或教师停止了签到；已签到者可用原浏览器继续。
- 二维码必须是局域网地址，不能是 `127.0.0.1`（仅本机可用）。多网卡选错时用 `LAN_IP` 指定本机热点或 Wi-Fi 的 IPv4 后重启。
- 局域网 HTTP 不加密：仅限可信网络与虚构数据；正式跨网授课需学校批准的 HTTPS 服务与身份认证。
