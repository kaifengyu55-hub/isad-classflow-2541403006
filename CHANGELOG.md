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
