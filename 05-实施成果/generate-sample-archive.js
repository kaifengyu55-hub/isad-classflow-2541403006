#!/usr/bin/env node
/**
 * 自动化生成真实过程化课堂数据归档样例（classroom-data/2026-12-15_ISAD-TEST/）
 * 直接调用 ClassFlow v2.0 生产逻辑（Mock 沙箱模式），验证方向 1（7 文件脱敏入仓）与 NFR-01（500 行解析耗时）
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

function createMemoryStorage(){
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); }
  };
}

const sandbox = {
  console, setTimeout, clearTimeout, setInterval, clearInterval,
  Date, Math, JSON, Promise, Error, Array, Object, String, Number, RegExp, Map, Set,
  encodeURIComponent, decodeURIComponent, unescape,
  localStorage: createMemoryStorage(),
  sessionStorage: createMemoryStorage(),
  location: { pathname: "/html教材/index.html" },
  document: {
    visibilityState: "visible",
    addEventListener: () => {},
    getElementById: () => null,
    createElement: () => ({ setAttribute: () => {}, appendChild: () => {}, addEventListener: () => {} }),
    body: { appendChild: () => {}, classList: { add: () => {}, remove: () => {} } },
    head: { appendChild: () => {} }
  }
};
sandbox.window = sandbox;

vm.runInNewContext(fs.readFileSync(path.join(__dirname, "classflow-cloud.js"), "utf8"), sandbox);
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "classflow.js"), "utf8"), sandbox);

const CF = sandbox.window.ClassFlow;
const Cloud = sandbox.window.ClassFlowCloud;

(async function main(){
  /* 1. NFR-01 性能基准测试：500 行名单解析与健壮性校验耗时 */
  const lines = ["序号,学号,姓名,专业"];
  for(let i = 1; i <= 500; i++){
    const sid = String(2503400000 + i);
    const major = i % 25 === 0 ? "" : "信息资源管理";
    lines.push(`${i},${sid},示例同学${i},${major}`);
  }
  const bigCsv = lines.join("\n");
  const t0 = Date.now();
  const parsed = CF.parseText(bigCsv);
  const mapping = CF.guessMapping(parsed);
  const report = CF.validateRosterRows(parsed, mapping, []);
  const elapsedMs = Date.now() - t0;
  console.log(`[BENCHMARK] NFR-01 500 行名单解析与校验耗时：${elapsedMs} ms（目标 <= 1000 ms），有效 ${report.valid.length} 行，补全专业 ${report.filledMajorCount} 行`);

  /* 2. 生成真实脱敏过程化课堂数据归档样例（使用虚构测试数据，绝不含真实学生信息） */
  const sampleStudents = [
    { 序号: 1, 学号: "2503408001", 姓名: "测试同学甲", 专业: "信息资源管理", 状态: "正常", 备注: "" },
    { 序号: 2, 学号: "2503408002", 姓名: "测试同学乙", 专业: "图书馆学", 状态: "迟到", 备注: "迟到5分钟" },
    { 序号: 3, 学号: "2503408003", 姓名: "测试同学丙", 专业: "档案学", 状态: "请假", 备注: "病假" },
    { 序号: 4, 学号: "2503408004", 姓名: "测试同学丁", 专业: "未填写", 状态: "正常", 备注: "" }
  ];
  CF.getRoster().学生 = sampleStudents;
  CF.getRoster().更新时间 = "2026-12-15 16:55:00";

  Cloud.enableMockMode(true);
  Cloud.resetMockDb();
  Cloud.setIdentity("teacher", "ISAD-TEST", "演示教师");
  await Cloud.sendDanmaku("本节聚焦 ClassFlow v2.0 过程化数据入仓演示");
  await Cloud.sendDanmaku("收到，已打开课堂互动面板");
  const qRes = await Cloud.publishQuestion({
    stem: "下列哪项属于系统需求分析阶段的核心产出？",
    options: ["需求规格说明书（SRS）", "源代码仓库", "服务器部署清单", "用户培训视频"],
    answer_index: 0
  });
  const qid = qRes[0].id;
  Cloud.setIdentity("student", "ISAD-TEST", "测试同学甲");
  await Cloud.submitAnswer(qid, 0);
  Cloud.setIdentity("student", "ISAD-TEST", "测试同学乙");
  await Cloud.submitAnswer(qid, 1);
  Cloud.setIdentity("student", "ISAD-TEST", "测试同学丁");
  await Cloud.submitAnswer(qid, 0);
  Cloud.setIdentity("teacher", "ISAD-TEST", "演示教师");

  /* 生成 1 条可复现随机点名记录 */
  const rc = CF.seededRollCall(sampleStudents, "2026-12-15-ISAD-TEST-R1", {});
  const snap = await Cloud.exportRoomSnapshot();
  const bundle = CF.buildArchiveBundle(snap, true);

  /* 将点名记录同步写入 rollcall.json（脱敏学号） */
  const rcRecord = [{
    seed: rc.seed,
    sid: CF.maskStudentId(rc.picked.学号),
    name: rc.picked.姓名,
    weight: rc.weight,
    eligibleCount: rc.eligibleCount,
    timestamp: rc.timestamp
  }];
  bundle.files.forEach((f) => {
    if(f.path.endsWith("/rollcall.json")) f.content = JSON.stringify(rcRecord, null, 2);
  });

  const repoRoot = path.resolve(__dirname, "..");
  bundle.files.forEach((f) => {
    const outPath = path.join(repoRoot, f.path);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, f.content, "utf8");
  });

  console.log(`[ARCHIVE] 已生成 ${bundle.files.length} 个规范化过程文件至 ${bundle.baseDir}/`);
})();
