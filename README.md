# 知堂教学工作台（ClassFlow）· ISAD 期末上机

> [!IMPORTANT]
> **公网穿透联网前提**：本地开公网穿透时，教师电脑本身需要能连上互联网并访问 Cloudflare（完全断网时只能用局域网或热点模式）。

课堂增强版：支持**局域网离线直连**与**一键公网穿透 / 云端自动 HTTPS**（Go 单二进制版，`refactor/go-modern-ui` 开发，同步至 `exam-lan`）。旧 Node.js 版本保留在提交 `5539b77` 及更早历史中；D1–D7 文档已同步更新为 Go 2.1 架构与全部扩展功能。

## 快速开始

1. 免安装包：下载 `ClassFlow-go-win-x64.zip` 并解压，Windows 双击 `Start-Go.cmd`（单个 `ClassFlow-go.exe`，无需安装 Node.js、Python 或数据库），教师端 `http://127.0.0.1:3000`。支持同网扫码（可实时切换网卡），或点击界面「一键开启公网穿透」让 4G/5G 手机直接扫码。
2. 源码与容器方式：仓库根目录执行 `go test ./...`、`go run ./cmd/classflow`（支持 `-port`、`-db`、`-lan-ip`、`-public-url`、`-open`、`-tunnel`）；跨平台六端编译运行 `.\build-all.ps1`；云服务器可使用 `docker compose up -d`（内置 `Caddyfile` 自动签发 HTTPS 证书）。

## 功能覆盖

- 名单导入：粘贴 / CSV / TXT / JSON / XLSX / 原生 Excel 97-2003 二进制 `.xls`（内置 OLE2 + BIFF8 解析），8–12 位学号校验、表头识别与列映射、「成功 N 行 / 跳过 M 行 · 创建后应到 N 人」预览；已开课堂可在「考勤与名单」页「导入 / 更新名单」直接补录，应到人数等于名单总人数。
- 课堂互动：SSE 实时推送（`GET /v3/stream`）+ 2 秒轮询兜底；六态考勤与备注、公平点名（Mulberry32 可复算）、举手动画提醒、随堂测验（限时、一题一次、收题公布答案、正确率与逐题 CSV）；屏幕横向划过弹幕、超 5 条相同弹幕标红高亮提醒、热词词云与屏蔽词/置顶/清屏管理；500 字评论区（回复、点赞与热度排序）、毫秒级抢答、同步倒计时、教师表扬与实时积分排行榜（答对题数 + 表扬分）。
- 公网与多环境：内置 `cloudflared` 一键公网穿透（`/v3/tunnel`）、`X-Forwarded-Proto`/`X-Forwarded-Host` 反向代理感知、Docker + Caddy 自动 HTTPS 与六平台交叉编译（Windows/Linux/macOS）。
- 课件与教材：放映舞台默认自动载入课程 `quiz.html` 的 100 道单选题，逐题翻页、点击显示答案与解析、向学生端同步页码；支持导入图片/PPTX 覆盖与一键恢复题库；`/embed.js` 数字教材随堂练组件与 `/textbook/<chapter>` 演示页；PPT 外链面板 `/?room=<id>#<key>`。
- 数据与安全：内置 SQLite 五表（`lessons`/`marks`/`rooms`/`tickets`/`events`，WAL + 单写连接）；教师 UUID 仅存 SHA-256 摘要；学生票据绑定课堂与学号；7 文件本地脱敏归档（学号掩码、SHA-256 别名、独立学号数字清洗）；`store` 归档推送仅限教师本机回环。

## 文档入口

- D1–D8：[01 规划与可行性](01-规划与可行性.md) · [02 需求分析](02-需求分析.md) · [03 总体设计](03-总体设计.md) · [04 详细设计](04-详细设计.md) · [05 运行卡](05-实施成果/README.md) · [06 测试报告](06-测试报告.md) · [07 部署交付](07-部署交付.md) · [08 AI 交互过程证明](08-AI交互过程证明.md)（D8 保持原样，记录历史交互）
- [GO_ARCHITECTURE.md](GO_ARCHITECTURE.md)：Go 单二进制架构、UI 配色、题库放映与手机扫码实时地址说明
- [CHANGELOG.md](CHANGELOG.md)：按模块记录全部功能改动（含 2026-12-25 Go 重构与修复）

## 验证与边界

- 自动化验证：`go test -v ./...`（`internal/server/server_test.go`、`lan_test.go`）、`go run ./cmd/exam-e2e`、`node --check internal/server/web/app.js`、`node 05-实施成果/audit-security.js`。
- 现场演示后请如实填写 `07-部署交付.md` 的现场验证记录，并在课程仓库按 `[期末上机] 2541403006-姓名` 格式提交 Issue；禁止伪造验证结果、记录或时间。
- 局域网直连采用 HTTP 明文，仅限可信 Wi-Fi 与虚构数据；跨网或外网访问请使用内置 Cloudflare 公网穿透或 Docker + Caddy 自动 HTTPS，并注意不要把教师管理链接中的 `#key` 凭据发给学生，也不要连接课程原版云端生产库或老师生产仓库。归档推送目标可用 `CLASSFLOW_ARCHIVE_REPO/BRANCH/BASE_BRANCH` 覆盖。
