# 知堂教学工作台（ClassFlow Go 版）· 运行卡与成果索引

> [!IMPORTANT]
> **公网穿透联网前提**：本地开公网穿透时，教师电脑本身需要能连上互联网并访问 Cloudflare（完全断网时只能用局域网或热点模式）。

本目录是期末上机考试的可运行成果入口（D5）。**当前主程序是 `ClassFlow.exe`**（Go 单二进制，与交付包中的 `ClassFlow-go.exe` 为同一份程序）：内置 HTTP 服务、SSE 实时广播、SQLite（纯 Go 驱动 `modernc.org/sqlite`）、二维码生成、前端页面与课程题库，数据落在程序旁的 `attendance.sqlite`。源码在仓库根目录 `cmd/classflow/main.go`、`internal/server/` 与 `internal/server/web/`，执行 `go build -o 05-实施成果/ClassFlow.exe ./cmd/classflow` 重新生成。

## 一、进入与运行

1. 教师电脑与学生手机连接同一个允许设备互访的可信 Wi-Fi（或使用教师电脑热点）。仅使用虚构名单与模拟数据。
2. 运行方式：
   - 免安装包：解压 `ClassFlow-go-win-x64.zip`，Windows 双击 `Start-Go.cmd`（或直接运行 `ClassFlow-go.exe`），默认端口 3000，冲突时自动尝试 3001–3010 并自动打开教师工作台。
   - 源码方式：仓库根目录 `go run ./cmd/classflow`，或 `go build -o 05-实施成果/ClassFlow.exe ./cmd/classflow` 后运行。
3. 浏览器打开教师工作台 `http://127.0.0.1:3000`（以启动窗口输出为准）。新建课堂、选签到时长（2/5/10/15/30/60 分钟）、粘贴或上传名单：支持 `学号 姓名 专业` 文本、CSV/TXT/JSON/XLSX 与原生 Excel 97-2003 二进制 `.xls`，专业可空（记为「未填写」），≤500 人。
4. 学生用系统相机扫教师投屏二维码，或打开启动窗口显示的学生地址 / 短地址 `/s/<10位短码>`，在系统浏览器签到。签到后留在原浏览器参与答题、脉搏反馈与弹幕。
5. 课件放映默认自动载入课程 `quiz.html` 的 100 道单选题，逐题翻页并同步到手机端；也可导入图片或 PPTX 覆盖，并一键恢复课程题库。
6. 下课后教师点「结束课堂」。按 `Ctrl+C` 或关闭启动窗口停止服务；停服后可整目录备份 `attendance.sqlite`。

### 可用环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 监听端口；被占用且未显式指定时自动试 3001–3010 |
| `LAN_IP` | 自动评分选择 | 指定学生访问的本机 IPv4（必须属于本机网卡） |
| `PUBLIC_URL` | 无 | 反向代理/公网入口时覆盖展示用 origin |
| `OPEN_BROWSER` | 未设置 | 设为 `1` 时启动后自动打开教师工作台 |
| `CLASSFLOW_TUNNEL` | 未设置 | 设为 `1` 时启动自动开启 Cloudflare 公网穿透（等价 `-tunnel`） |
| `CLASSFLOW_IDLE_MS` | 无 | 空闲自动退出毫秒数（按需启动器使用） |

## 二、目录清单

| 路径 | 用途 |
| --- | --- |
| `ClassFlow.exe` | 单二进制主程序（编译产物，对应交付包 `ClassFlow-go.exe`） |
| `Start.cmd` | Windows 启动脚本（优先运行本目录 `ClassFlow.exe`，否则 `go run ../cmd/classflow`） |
| `Start.command` | macOS 启动脚本 |
| `audit-security.js` | 交付物完整性与安全扫描脚本（0 错误通过） |
| `embed.js` | 数字教材注入组件（`window.ClassFlowEmbed` 独立命名空间） |
| `THIRD-PARTY.txt` | 第三方依赖许可说明 |
| `classflow.js`、`classflow-cloud.js`、`demo-sandbox.html`、`test-classflow.js`、`generate-sample-archive.js`、`isad-textbook-bank.js`、`qr-lite.js` | 前期网页端 / Mock 沙箱方案与 v1.0 兼容演示资料，**不是当前局域网版的运行入口** |
| `verification.txt`、`exam-e2e.log` | 验证输出记录 |

## 三、数据、归档与隐私

- 运行数据库：启动目录 `attendance.sqlite`（5 张表：`lessons`、`marks`、`rooms`、`tickets`、`events`），**不要提交到 Git**（已被 `.gitignore` 的 `*.sqlite*` 忽略）。
- 归档文件：教师端「报告 → 课堂归档」保存 7 份文件：`roster.json`、`questions.json`、`answers.json`、`danmaku.json`、`rollcall.json`、`summary.json`、`summary.csv`。学号掩码形如 `90****01`，学生以 `sha256(owner+课堂id+学号)` 前 12 位别名出现，文本经姓名/学号替换与 8–12 位学号形态数字脱敏。隐藏弹幕仅影响界面展示，本地原始归档仍保留全部发言以供审计。
- `store` 的 `push` 仅推送脱敏版本，推送目标可用环境变量覆盖；**禁止**将其指向老师课程生产仓库 `DSDH-ar/ISAD@main`。
- 仓库内 `classroom-data/ISAD-MOCK/` 是虚构样例（7 份），用于展示归档格式；真实课堂归档请勿提交。

## 四、2026-12-25 Go 重构与补齐能力速览

- **Go 单二进制**：`go:embed` 内嵌前端、题库与 `quiz.html`；SQLite 使用 `modernc.org/sqlite`（WAL + `MaxOpenConns(1)`）；免装 Node.js / Python / 数据库。
- **名单导入与应到人数**：8–12 位学号校验、表头识别与列映射、成功/跳过汇总；原生 `.xls`（OLE2 + BIFF8）与 `.xlsx`、`.pptx` 由内嵌 `zip-browser.js` / 纯 JS 解析；已开课堂可「导入 / 更新名单」，应到人数严格等于名单总人数。
- **放映与题库**：放映舞台默认自动载入课程 `quiz.html` 的 100 题，逐题翻页、点击显示答案与解析、同步学生端页码。
- **手机扫码**：二维码地址按请求主机与实时网卡计算，切换 Wi-Fi 或手机热点后刷新即可生效；自动排除 `169.254.*` 与虚拟网卡，优先手机热点网段。
- **UI**：暖纸白画布 `#f4f4f0`、深石墨侧栏 `#121417`、墨绿主色 `#0f766e`；≤760px 移动端单列布局与 ≥44px 触控高度。
- **方向 3/4**：PPT 外链面板 `/?room=<id>#<key>` 与翻页联动；`/embed.js` 数字教材随堂练组件、`/textbook/<chapter>` 演示页与公开 `POST /v3/practice`。

## 五、测试与复核

- `go test -v ./...`：`internal/server/server_test.go`（完整课堂流程与 7 文件归档）、`lan_test.go`（二维码实时地址、题库内嵌、名单更新与应到人数、`zip-browser.js` 普通脚本校验）。
- `go run ./cmd/exam-e2e`：独立验收脚本（日志见 `exam-e2e.log`）。
- `node --check internal/server/web/app.js` 与 `node 05-实施成果/audit-security.js`：语法与安全扫描 0 错误。
- 更多运行约束、回滚与监控指标见仓库根目录 `07-部署交付.md`；测试用例与缺陷修复见 `06-测试报告.md`。

## 六、连不上手机时

1. 确认电脑与手机在同一 Wi-Fi 或手机热点，且未开启访客隔离、AP 隔离，手机未只走蜂窝数据。
2. 确认启动窗口显示的「学生访问地址」是局域网 IPv4（如 `172.20.10.3`），不能是 `127.0.0.1` 或 `169.254.*`。二维码地址会随当前网络与请求主机实时计算，切换网络后刷新教师页面即可；多网卡选错时用 `LAN_IP` 指定后重启。
3. 在手机浏览器直接打开该地址，确认能加载页面；若超时，检查 Windows 防火墙对 `classflow-go.exe` 的入站放行（公用与专用网络均需允许 TCP）。
4. 短地址显示过期或 410：签到时长已到或教师停止了签到；已签到者可用原浏览器继续。
- 局域网直连使用 HTTP 明文，仅限可信网络与虚构数据；如需外网或 4G/5G 手机直接访问，请在界面点击「一键开启公网穿透」（需联网访问 Cloudflare）或使用仓库内 Docker + Caddy 自动 HTTPS 部署。
