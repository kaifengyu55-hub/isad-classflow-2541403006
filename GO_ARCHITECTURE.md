# 知堂教学工作台（ClassFlow Go 版）架构与 UI 说明

## 一、架构升级概览

本次重构在分支 `refactor/go-modern-ui` 上完成，保留 `exam-lan` 原版 Node.js + SQLite 实现作为保底，同时交付一套功能完全等价的 Go + 纯 Go SQLite（`modernc.org/sqlite`）+ 内嵌前端单二进制实现。

1. 后端引擎：Go 1.27 + 标准库 `net/http` + `modernc.org/sqlite`（WAL 模式、`busy_timeout=5000`、`MaxOpenConns(1)` 序列化写入）。
2. 资源内嵌：通过 `//go:embed` 将 `index.html`、`app.css`、`app.js`、`zip-browser.js`、`embed.js`、`textbook.html`、课程题库 `quiz.html`（100 道单选题）与 `bank.json`（12 章节 + 100 道真题）全部编译进单一可执行文件。
3. 协议兼容与扩展：完整保留原有 5 张 SQLite 表（`lessons`、`marks`、`rooms`、`tickets`、`events`）、`SHA-256` 十进制摘要格式、Mulberry32 可复现点名算法、核心 25 个 `/v3/*` 业务操作及后续扩展的 SSE（`GET /v3/stream`）、公网穿透（`/v3/tunnel`）、抢答/表扬/评论点赞/倒计时/名单补录接口；完整保留 `/s/<short>` 短链、`/embed.js`、`/textbook/<chapter>` 与 `/classflow-alive` 探活。
   **公网穿透前提**：本地开公网穿透时，教师电脑本身需要能连上互联网并访问 Cloudflare（完全断网时只能用局域网或热点模式）。
4. 数据归档：等价实现 7 文件脱敏归档（`roster.json`、`questions.json`、`answers.json`、`danmaku.json`、`rollcall.json`、`summary.json`、`summary.csv`），自动执行姓名替换、学号掩码、`SHA-256` 匿名化别名以及 8 至 12 位独立数字正则清洗。

## 二、现代教学工作台 UI 重构

1. 视觉体系：采用暖纸白画布（`#f4f4f0`）、纯白圆角卡片（`#ffffff`）、深石墨左侧栏（`#121417`）、墨绿品牌主色（`#0f766e`）与清晰语义状态色（正常墨绿、预警琥珀、异常红）。
2. 桌面布局：左侧固定工作台侧边栏 + 顶部吸顶操作栏 + 4 列大字号 KPI 指标卡（实到/应到、互动弹幕、随堂正确率、待答举手），适合教室投影观看。
3. 移动与无障碍：≤760px 自动切换为单列布局与横向导航标签，全部按钮和输入控件最小触控高度 ≥ 44px，保留 `:focus-visible` 焦点环与 `prefers-reduced-motion` 降速。
4. 独立模块：全新重绘全屏暗色弹幕墙（`wallDialog`）、网页课件放映舞台（`stage`）、`/embed.js` 数字教材随堂练浮窗与 `/textbook/<chapter>` 演示页。
5. 课程题库放映：放映舞台默认自动载入内嵌的 `/quiz.html`（ISAD 课程 100 道单选题），支持逐题翻页、点击选项显示正确答案与解析、向手机端同步页码；仍可导入图片或 PPTX 覆盖，并可一键恢复课程题库。
6. 手机扫码自适应：二维码地址在请求时根据当前请求主机与实时网卡计算，切换 Wi-Fi 或手机热点后刷新页面即可生效，无需重启服务；自动排除 169.254 链路本地与虚拟网卡地址。

## 三、目录结构

1. `cmd/classflow/main.go`：程序入口，支持 `PORT`、`LAN_IP`、`PUBLIC_URL`、`CLASSFLOW_DB`、`CLASSFLOW_IDLE_MS`、`OPEN_BROWSER`。
2. `internal/bank/`：内置 100 道真题与章节数据加载、`PracticeQuestions` 确定性抽题。
3. `internal/store/`：SQLite 初始化、WAL 配置、`HashDecimal`、`Mulberry32` 与数据访问层。
4. `internal/archive/`：7 文件脱敏归档构建、本地原子写入、3 分钟定时归档、GitHub CLI 分支推送。
5. `internal/server/`：HTTP 路由、全部 `/v3/*` 业务操作、网卡优选与 Go 集成测试（`server_test.go`）。
6. `internal/server/web/`：重构后的全部前端静态资源。

## 四、运行与测试命令

1. 运行测试：`go test -v ./...`
2. 构建单文件：`CGO_ENABLED=0 go build -buildvcs=false -trimpath -ldflags="-s -w" -o 05-实施成果/ClassFlow-go.exe ./cmd/classflow`
3. 启动服务：双击 `05-实施成果/Start-Go.cmd`（无需安装 Node.js 或 Python）。
