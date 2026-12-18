#!/usr/bin/env node
/**
 * ClassFlow v2.0 提交前安全与合规自动扫描脚本
 * 检查：无明文教师口令、无 GitHub PAT、无遗留 console.log、8 项交付物 D1-D8 齐全
 */
"use strict";

const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const requiredDeliverables = [
  "01-规划与可行性.md",
  "02-需求分析.md",
  "03-总体设计.md",
  "04-详细设计.md",
  "05-实施成果/classflow.js",
  "05-实施成果/classflow-cloud.js",
  "05-实施成果/test-classflow.js",
  "05-实施成果/demo-sandbox.html",
  "CHANGELOG.md",
  "06-测试报告.md",
  "07-部署交付.md",
  "08-AI交互过程证明.md"
];

let errors = 0;

console.log("=== 1. 交付物完整性检查（D1-D8） ===");
requiredDeliverables.forEach((rel) => {
  const full = path.join(repoRoot, rel);
  if(!fs.existsSync(full)){
    console.error(`[FAIL] 缺失交付物：${rel}`);
    errors++;
  }else{
    console.log(`[PASS] 存在：${rel}`);
  }
});

console.log("\n=== 2. 安全凭据与调试输出扫描 ===");
const codeFiles = [
  "05-实施成果/classflow.js",
  "05-实施成果/classflow-cloud.js",
  "05-实施成果/demo-sandbox.html"
];
const forbiddenPatterns = [
  { name: "明文教师口令", regex: /isad-teacher-2026/ },
  { name: "GitHub 经典 PAT", regex: /ghp_[A-Za-z0-9]{20,}/ },
  { name: "GitHub Fine-grained PAT", regex: /github_pat_[A-Za-z0-9_]{20,}/ },
  { name: "遗留 console.log", regex: /console\.log\s*\(/ }
];

codeFiles.forEach((rel) => {
  const txt = fs.readFileSync(path.join(repoRoot, rel), "utf8");
  forbiddenPatterns.forEach((rule) => {
    if(rule.regex.test(txt)){
      console.error(`[FAIL] ${rel} 命中违规项：${rule.name}`);
      errors++;
    }
  });
});

if(errors === 0){
  console.log("[PASS] 全部核心代码与演示页零明文口令、零 PAT、零 console.log 残留！");
  console.log("\n=== 安全与合规扫描全部通过（0 错误） ===");
}else{
  console.error(`\n=== 扫描发现 ${errors} 个问题，请修复后再提交 ===`);
  process.exit(1);
}
