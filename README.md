# ClassFlow 期末上机 · 同网扫码课堂
[课堂增强版说明与更新](UPGRADE.md) · 旧免安装包需要更新 classroom.cjs。

[下载免安装离线版](https://github.com/kaifengyu55-hub/isad-classflow-2541403006/releases/tag/lan-v1.1.0) · 离线包自带 Node.js 24，解压后直接启动。以下安装要求仅针对源码包。
[运行卡](05-实施成果/README.md) · [考试设计 v1.3](https://github.com/DSDH-ar/ISAD/blob/main/期末上机考试设计.md) · [测试记录](06-测试报告.md) · [AI 使用说明](08-AI交互过程证明.md)

当前交付分支 exam-lan。下载本分支 ZIP 并解压，电脑安装 Node.js 24 LTS，进入 05-实施成果，Windows 双击 Start.cmd，其他平台运行 node classroom.cjs。教师端 http://127.0.0.1:3000 。先连好 Wi-Fi，再新建模拟课堂。学生扫码加入。无需把电脑接入公网。

## 问题与选择
用户手机已显示 chatgpt.site 安全服务的拒绝页，说明扫码器读出了地址，访问在进入课堂前被拒绝。页面未提供具体规则，无法判定是网络出口、浏览器、地区还是其他策略。旧部署的服务端测试仅证明当时的测试环境可访问。新版本直接在教师设备运行，二维码与短地址均连接本地服务。若不同 Wi-Fi、接入点隔离或只开 5G，则无法直连。旧站没有改动。

## 验收路径
- A3 教师管理凭据在浏览器随机生成，服务器校验其 SHA-256 摘要。独立学生票据绑定课堂与学号。异主查询返回 403。此模式验证链接持有者，不证明学校身份。
- A4 每题人数、百分比、正确率、零作答提示和 CSV。收题前仅教师可看正确项。
- A5 同网扫码与短地址、按最少点名次数抽取、单题防重答。仅虚构课堂的七份记录样例在 classroom-data/ISAD-MOCK。
- D1–D8 文档（[01](01-规划与可行性.md) · [02](02-需求分析.md) · [03](03-总体设计.md) · [04](04-详细设计.md) · [05 运行卡](05-实施成果/README.md) · [06 测试](06-测试报告.md) · [07 部署](07-部署交付.md) · [08 AI](08-AI交互过程证明.md)）已按当前局域网版（Node.js + SQLite、`/v3/*` 接口、5 张表）真实代码重写；`05-实施成果/` 中的 classflow.js、classflow-cloud.js 与 demo-sandbox.html 保留为前期方案与兼容演示。原沙箱的部分导入格式、手工六态考勤等未移植到局域网版，差异见 CHANGELOG 与 01 文档。不要用本考试版连接生产云库或老师生产仓库。
- 2026-12-23 补齐：名单 8–12 位学号/列映射/JSON/XLSX/成功跳过汇总、六态考勤与备注、A2 失败 3 次停止空转、PPT 外链面板与课件翻页联动、数字教材注入组件 `/embed.js` + `/textbook/<chapter>`、异常发言预警与学情提示、本地预设点评/题目草稿（不调用外部 AI，教师修改后使用）、完整可读脱敏归档推送、无障碍/移动端样式及两处 `requestSubmit` 修复（`/v3/*` 共 25 个 op，见 `03-总体设计.md` §5.2）。
- 开发复验采用 `npm ci`、`npm run verify`（含 `tests/feature-test.js`、`tests/import-test.js`、`tests/ui2-test.js`、`tests/embed-test.js`）与独立验收 `node exam-e2e.js`（日志：`05-实施成果/verification.txt`、`05-实施成果/exam-e2e.log`）。CI 仅本地测试和打包。历史 archive.js、github.sh 面向旧部署，不用于本次演示。不要运行旧版云端上传或生产部署；归档推送目标可用 `CLASSFLOW_ARCHIVE_REPO/BRANCH/BASE_BRANCH` 覆盖（默认值不变）。

## 交付状态
当前为可运行演示成品，现场记录与原始 AI 附件尚需本人核实补齐。按题面先演示，再由本人提交 Issue。禁止伪造验证结果、记录或时间。
