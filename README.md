# ClassFlow v2.0 ——《信息系统分析与设计》期末上机考试成果仓

> 选题方向：**重点方向 1（过程化课堂数据入仓）+ 重点方向 2（课堂考核公平性与智能性）**
> 覆盖实现：**A1 名单健壮性 + A2 云端互动可靠性 + A3 教师身份改进 + A4 答题统计增强 + A5 过程入仓与公平点名**

## 交付物导航（D1–D8 完整闭环）

| 编号 | 交付物 | 文件路径 | 阶段 |
| --- | --- | --- | --- |
| D1 | 规划与可行性报告 | [`01-规划与可行性.md`](01-规划与可行性.md) | Week 14 |
| D2 | 需求分析说明书 | [`02-需求分析.md`](02-需求分析.md) | Week 14 |
| D3 | 总体设计说明书 | [`03-总体设计.md`](03-总体设计.md) | Week 14 |
| D4 | 详细设计说明书 | [`04-详细设计.md`](04-详细设计.md) | Week 15 |
| D5 | 实施成果与变更说明 | [`05-实施成果/`](05-实施成果/) + [`CHANGELOG.md`](CHANGELOG.md) | Week 15 |
| D6 | 系统测试报告 | [`06-测试报告.md`](06-测试报告.md) | Week 16 |
| D7 | 部署交付手册 | [`07-部署交付.md`](07-部署交付.md) | Week 16 |
| D8 | AI 交互过程证明 | [`08-AI交互过程证明.md`](08-AI交互过程证明.md) + [`08-AI交互过程证明/`](08-AI交互过程证明/) | 全程 |
| 样例 | 过程化课堂数据入仓样例 | [`classroom-data/2026-12-15_ISAD-TEST/`](classroom-data/2026-12-15_ISAD-TEST/) | 方向 1 实证 |

## 快速复核与现场演示

1. **语法检查、12 项自动化测试与安全合规扫描**：
   ```bash
   cd 05-实施成果
   node --check classflow.js && node --check classflow-cloud.js
   node test-classflow.js
   node audit-security.js
   ```
2. **安全离线课堂演示**：直接用浏览器打开 [`05-实施成果/demo-sandbox.html`](05-实施成果/demo-sandbox.html)，默认启用本地 Mock 沙箱模式，**零触碰课程线上生产云端数据库**。
3. **一键推送至个人 GitHub 仓库**（本压缩包已内置 6 条语义化 Git Commit）：
   ```bash
   git remote add origin https://github.com/<你的GitHub用户名>/isad-classflow-2541403006.git
   git push -u origin main
   ```
