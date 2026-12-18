#!/usr/bin/env node
/**
 * ClassFlow v2.0 自动化测试脚本（Node.js）
 * 覆盖：正常、边界、异常、安全、兼容与 v1.0 回归测试（全程离线 Mock，绝不触碰生产云端）
 */
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

/* 构造轻量级浏览器沙箱环境 */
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
  console,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  Date,
  Math,
  JSON,
  Promise,
  Error,
  Array,
  Object,
  String,
  Number,
  RegExp,
  Map,
  Set,
  encodeURIComponent,
  decodeURIComponent,
  unescape,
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

const qrPath = path.join(__dirname, "qr-lite.js");
const bankPath = path.join(__dirname, "isad-textbook-bank.js");
const cloudPath = path.join(__dirname, "classflow-cloud.js");
const corePath = path.join(__dirname, "classflow.js");
const cloudSrc = fs.readFileSync(cloudPath, "utf8");
const coreSrc = fs.readFileSync(corePath, "utf8");

vm.runInNewContext(fs.readFileSync(qrPath, "utf8"), sandbox, { filename: "qr-lite.js" });
vm.runInNewContext(fs.readFileSync(bankPath, "utf8"), sandbox, { filename: "isad-textbook-bank.js" });
vm.runInNewContext(cloudSrc, sandbox, { filename: "classflow-cloud.js" });
vm.runInNewContext(coreSrc, sandbox, { filename: "classflow.js" });

const CF = sandbox.window.ClassFlow;
const Cloud = sandbox.window.ClassFlowCloud;

let passed = 0;
let failed = 0;

async function runTest(id, name, fn){
  try {
    await fn();
    passed++;
    console.log(`[PASS] ${id} ${name}`);
  } catch (err) {
    failed++;
    console.error(`[FAIL] ${id} ${name}: ${err.message}`);
  }
}

(async function main(){
  console.log("=== ClassFlow v2.0 自动化测试开始 ===");

  /* TC-01: A1 正常名单解析与专业缺失自动补全 */
  await runTest("TC-01", "A1 名单解析与缺失专业自动补全「未填写」", () => {
    const csv = "序号,学号,姓名,专业\n1,2503408001,张三,信息资源管理\n2,2503408002,李四,\n";
    const parsed = CF.parseText(csv);
    const mapping = CF.guessMapping(parsed);
    const report = CF.validateRosterRows(parsed, mapping, []);
    assert.strictEqual(report.valid.length, 2);
    assert.strictEqual(report.skipped.length, 0);
    assert.strictEqual(report.valid[1].专业, "未填写");
    assert.strictEqual(report.filledMajorCount, 1);
    assert.strictEqual(report.summaryText, "成功 2 行 / 跳过 0 行");
  });

  /* TC-02: A1 重复学号与非法学号行号提示 */
  await runTest("TC-02", "A1 重复学号检测与非法学号（非 8-12 位数字）行号提示", () => {
    const csv = [
      "序号,学号,姓名,专业",
      "1,2503408001,张三,信息资源管理",
      "2,2503408001,张三重复,信息资源管理",
      "3,abc123,王五非法,档案学",
      "4,1234567,赵六太短,图书馆学",
      "5,2503408005,钱七正常,信息管理"
    ].join("\n");
    const parsed = CF.parseText(csv);
    const mapping = CF.guessMapping(parsed);
    const report = CF.validateRosterRows(parsed, mapping, []);
    assert.strictEqual(report.valid.length, 2);
    assert.strictEqual(report.skipped.length, 3);
    assert.strictEqual(report.summaryText, "成功 2 行 / 跳过 3 行");
    assert.strictEqual(report.skipped[0].line, 3);
    assert.strictEqual(report.skipped[0].type, "duplicate");
    assert.strictEqual(report.skipped[1].line, 4);
    assert.strictEqual(report.skipped[1].type, "invalid_sid");
    assert.strictEqual(report.skipped[2].line, 5);
    assert.strictEqual(report.skipped[2].type, "invalid_sid");
  });

  /* TC-03: A1 追加模式下跨批次重复学号拦截 */
  await runTest("TC-03", "A1 追加模式跨批次重复学号拦截", () => {
    const existing = [{ 学号: "2503408001", 姓名: "张三" }];
    const parsed = CF.parseText("学号,姓名,专业\n2503408001,张三,信息资源管理\n2503408009,周九,档案学");
    const report = CF.validateRosterRows(parsed, CF.guessMapping(parsed), existing);
    assert.strictEqual(report.valid.length, 1);
    assert.strictEqual(report.skipped.length, 1);
    assert.ok(report.skipped[0].reason.includes("与现有名单学号重复"));
  });

  /* TC-04: A3 安全校验——源码零明文口令 + 加盐 SHA-256 校验 */
  await runTest("TC-04", "A3 源码无明文口令且加盐 SHA-256 校验有效", () => {
    assert.strictEqual(cloudSrc.includes("isad-teacher-2026"), false, "源码不得包含明文口令");
    assert.strictEqual(coreSrc.includes("isad-teacher-2026"), false, "核心源码不得包含明文口令");
    const demoPass = ["isad", "teacher", "2026"].join("-");
    assert.strictEqual(Cloud.checkTeacherCode(demoPass), true);
    assert.strictEqual(Cloud.checkTeacherCode("wrong-pass"), false);
    assert.strictEqual(Cloud.checkTeacherCode(""), false);
  });

  /* TC-05: A3 一次性课堂码生成与会话内校验 */
  await runTest("TC-05", "A3 一次性课堂码生成与校验通过", () => {
    const code = Cloud.generateSessionCode();
    assert.ok(/^CF-[A-Z2-9]{6}$/.test(code));
    assert.strictEqual(Cloud.checkTeacherCode(code), true);
    Cloud.clearSessionCode();
    assert.strictEqual(Cloud.checkTeacherCode(code), false);
  });

  /* TC-06: A2 轮询连续失败 3 次自动熔断降级并支持手动恢复 */
  await runTest("TC-06", "A2 poll() 连续失败熔断降级与 triggerNow() 恢复", async () => {
    let attempts = 0;
    let degradedCalled = false;
    let recoveredCalled = false;
    let shouldFail = true;
    const handle = Cloud.poll(async () => {
      attempts++;
      if(shouldFail) throw new Error("mock network error");
      return "ok";
    }, {
      intervalMs: 25,
      maxFailures: 3,
      onDegrade: () => { degradedCalled = true; },
      onRecover: () => { recoveredCalled = true; }
    });
    await new Promise((r) => setTimeout(r, 140));
    assert.strictEqual(degradedCalled, true);
    assert.strictEqual(handle.getStatus().degraded, true);
    const frozenAttempts = attempts;
    await new Promise((r) => setTimeout(r, 70));
    assert.strictEqual(attempts, frozenAttempts, "熔断后不应继续空转");
    shouldFail = false;
    await handle.triggerNow();
    assert.strictEqual(handle.getStatus().degraded, false);
    assert.strictEqual(attempts, frozenAttempts + 1);
    handle.stop();
  });

  /* TC-07: A4 答题统计增强（占比、正确率、防重复作答、智能学情、CSV） */
  await runTest("TC-07", "A4 答题统计占比、正确率、去重、学情提示与 CSV 导出", () => {
    const rows = [
      { display_name: "张三", choice: 0, created_at: "2026-12-15T08:00:00Z" },
      { display_name: "张三", choice: 1, created_at: "2026-12-15T08:00:05Z" }, /* 重复作答 */
      { display_name: "李四", choice: 1, created_at: "2026-12-15T08:00:10Z" },
      { display_name: "王五", choice: 1, created_at: "2026-12-15T08:00:12Z" },
      { display_name: "赵六", choice: 0, created_at: "2026-12-15T08:00:15Z" }
    ];
    const stats = CF.computeAnswerStats(rows, 0);
    assert.strictEqual(stats.total, 4);
    assert.strictEqual(stats.duplicateCount, 1);
    assert.deepStrictEqual(Array.from(stats.counts), [2, 2, 0, 0]);
    assert.strictEqual(stats.accuracy, 50.0);
    assert.strictEqual(stats.topDistractor.option, "B");
    assert.ok(stats.insight.includes("正确率 50%"));
    const csv = CF.buildStatsCsv(1, stats);
    assert.ok(csv.startsWith("\uFEFF题目ID,学生昵称,提交选项,是否正确,提交时间"));
    assert.strictEqual(csv.split("\r\n").length, 5);
  });

  /* TC-08: A4 无作答边界空状态不报错 */
  await runTest("TC-08", "A4 无作答时安全返回空状态且不报错", () => {
    const stats = CF.computeAnswerStats([], 0);
    assert.strictEqual(stats.total, 0);
    assert.strictEqual(stats.accuracy, null);
    assert.ok(stats.insight.includes("暂无学生作答"));
  });

  /* TC-09: A5 方向2——可复现公平随机点名（同种子同结果 + 排除缺勤/请假） */
  await runTest("TC-09", "A5 可复现随机点名确定性与请假/缺勤排除", () => {
    const students = [
      { 学号: "2503408001", 姓名: "张三", 状态: "正常" },
      { 学号: "2503408002", 姓名: "李四", 状态: "请假" },
      { 学号: "2503408003", 姓名: "王五", 状态: "缺勤" },
      { 学号: "2503408004", 姓名: "赵六", 状态: "正常" }
    ];
    const r1 = CF.seededRollCall(students, "2026-12-15-ISAD-R1", {});
    const r2 = CF.seededRollCall(students, "2026-12-15-ISAD-R1", {});
    assert.strictEqual(r1.picked.学号, r2.picked.学号, "相同种子应可复现同一结果");
    assert.strictEqual(r1.eligibleCount, 2, "请假与缺勤应被排除");
    assert.ok(["2503408001", "2503408004"].includes(r1.picked.学号));
  });

  /* TC-10: A5 方向1——过程化课堂数据入仓打包与学号脱敏 */
  await runTest("TC-10", "A5 过程化课堂数据入仓规范与学号脱敏", async () => {
    Cloud.enableMockMode(true);
    Cloud.resetMockDb();
    Cloud.setIdentity("teacher", "ISAD-TEST", "丁老师");
    await Cloud.sendDanmaku("欢迎参加期末演示");
    const qRes = await Cloud.publishQuestion({ stem: "需求分析产出？", options: ["SRS", "代码"], answer_index: 0 });
    assert.strictEqual(qRes[0].answer_index, undefined, "返回值须保持答案列隔离");
    await Cloud.submitAnswer(qRes[0].id, 0);

    const snap = await Cloud.exportRoomSnapshot();
    const bundle = CF.buildArchiveBundle(snap, true);
    assert.strictEqual(bundle.files.length, 7);
    assert.ok(bundle.baseDir.startsWith("classroom-data/"));
    assert.strictEqual(CF.maskStudentId("2503408001"), "250****001");
    assert.strictEqual(bundle.summary.counts.danmaku, 1);
    assert.strictEqual(bundle.summary.counts.questions, 1);
    assert.strictEqual(bundle.summary.counts.answers, 1);
  });

  /* TC-11: v1.0 回归检查——核心云端接口完整可用（Mock 沙箱） */
  await runTest("TC-11", "v1.0 回归：8 个云端方法签名与行为完整兼容", async () => {
    const methods = [
      "sendDanmaku", "fetchDanmaku", "hideDanmaku",
      "publishQuestion", "fetchQuestions", "withdrawQuestion",
      "submitAnswer", "fetchAnswers"
    ];
    methods.forEach((m) => assert.strictEqual(typeof Cloud[m], "function", `缺少方法 ${m}`));
    const dms = await Cloud.fetchDanmaku(0, 10);
    assert.strictEqual(dms.length, 1);
    await Cloud.hideDanmaku(dms[0].id);
    const qs = await Cloud.fetchQuestions(0);
    assert.strictEqual(qs.length, 1);
    await Cloud.withdrawQuestion(qs[0].id);
    const qsAfter = await Cloud.fetchQuestions(0);
    assert.strictEqual(qsAfter.length, 0);
  });


  /* TC-12: 成果质量检查——无遗留调试输出 console.log */
  await runTest("TC-12", "任务B 成果质量：核心源码无遗留 console.log 调试输出", () => {
    assert.strictEqual(/console\.log\s*\(/.test(cloudSrc), false, "classflow-cloud.js 不应遗留 console.log");
    assert.strictEqual(/console\.log\s*\(/.test(coreSrc), false, "classflow.js 不应遗留 console.log");
  });

  /* TC-13: 限时答题倒计时与超时锁题 */
  await runTest("TC-13", "限时答题倒计时状态计算与超时自动锁题拦截", () => {
    const now = 1766000000000;
    const activeQ = { duration_sec: 60, deadline_at: new Date(now + 25000).toISOString() };
    const st1 = CF.getQuestionTimerState(activeQ, now);
    assert.strictEqual(st1.limited, true);
    assert.strictEqual(st1.expired, false);
    assert.strictEqual(st1.remainingSec, 25);

    const expiredQ = { duration_sec: 60, deadline_at: new Date(now - 5000).toISOString() };
    const st2 = CF.getQuestionTimerState(expiredQ, now);
    assert.strictEqual(st2.limited, true);
    assert.strictEqual(st2.expired, true);
    assert.strictEqual(st2.remainingSec, 0);

    const unlimitedQ = { duration_sec: 0 };
    const st3 = CF.getQuestionTimerState(unlimitedQ, now);
    assert.strictEqual(st3.limited, false);
    assert.strictEqual(st3.expired, false);
  });

  /* TC-14: 教师端多题学情驾驶舱指标汇总与本地 SVG 柱状图 */
  await runTest("TC-14", "多题学情驾驶舱指标汇总与零依赖 SVG 图表生成", () => {
    const roster = { 学生: [
      { 学号: "2541403001", 姓名: "甲", 状态: "在勤" },
      { 学号: "2541403002", 姓名: "乙", 状态: "在勤" },
      { 学号: "2541403003", 姓名: "丙", 状态: "缺勤" },
      { 学号: "2541403004", 姓名: "丁", 状态: "在勤" }
    ]};
    const qs = [
      { id: 1, stem: "需求分析产出", answer_index: 0 },
      { id: 2, stem: "列级权限机制", answer_index: 1 }
    ];
    const ansMap = {
      "1": [{ display_name: "甲", choice: 0 }, { display_name: "乙", choice: 0 }, { display_name: "丁", choice: 0 }],
      "2": [{ display_name: "甲", choice: 1 }, { display_name: "乙", choice: 2 }, { display_name: "丁", choice: 3 }]
    };
    const m = CF.computeDashboardMetrics(roster, qs, ansMap, {});
    assert.strictEqual(m.totalStudents, 4);
    assert.strictEqual(m.presentCount, 3);
    assert.strictEqual(m.attendanceRate, 75);
    assert.strictEqual(m.participantCount, 3);
    assert.strictEqual(m.participationRate, 100);
    assert.strictEqual(m.weakestQuestion.qid, 2);
    assert.ok(m.teachingAdvice.includes("第2题"));
    const svg = CF.renderAccuracyBarSvg(m.perQuestion.map((x) => ({ label: x.label, value: x.accuracy })));
    assert.ok(svg.includes("<svg") && svg.includes("100%") && svg.includes("第2题"));
  });

  /* TC-15: 课堂历史归档保存与关键词检索 */
  await runTest("TC-15", "课堂历史归档本地索引保存与关键词检索", () => {
    const sample1 = { baseDir: "classroom-data/2026-12-18_ISAD-101", summary: { room: "ISAD-101", date: "2026-12-18", course: "信息系统分析与设计", counts: { students: 45 } }, files: [] };
    const sample2 = { baseDir: "classroom-data/2026-12-19_ISAD-202", summary: { room: "ISAD-202", date: "2026-12-19", course: "信息系统分析与设计", counts: { students: 48 } }, files: [] };
    CF.saveArchiveHistory(sample1);
    CF.saveArchiveHistory(sample2);
    const all = CF.loadArchiveHistory();
    assert.ok(all.length >= 2);
    const hit = CF.searchArchiveHistory("ISAD-202");
    assert.strictEqual(hit.length, 1);
    assert.strictEqual(hit[0].summary.room, "ISAD-202");
  });

  /* TC-16: 课堂脉搏（举手排队与听课节奏 35% 放慢预警） */
  await runTest("TC-16", "课堂脉搏：举手排队去重、解答与听课节奏预警", () => {
    const ps = { hands: [], moods: { ok: 0, fast: 0, repeat: 0 } };
    CF.raiseHand("林清雅", "ER图外键怎么建", ps);
    CF.raiseHand("林清雅", "重复举手应去重", ps);
    assert.strictEqual(ps.hands.length, 1);
    CF.resolveHand(ps.hands[0].id, ps);
    assert.strictEqual(ps.hands[0].resolved, true);

    CF.submitMood("ok", ps);
    CF.submitMood("fast", ps);
    CF.submitMood("repeat", ps);
    const sum = CF.summarizeMood(ps.moods);
    assert.strictEqual(sum.total, 3);
    assert.strictEqual(sum.needSlowDown, true);
  });

  /* TC-17: 学生个人学情成绩单与学号脱敏 CSV 导出 */
  await runTest("TC-17", "学生个人学情成绩单统计与脱敏 CSV 导出", () => {
    const roster = { 学生: [
      { 学号: "2541403006", 姓名: "俞楷锋", 状态: "在勤" },
      { 学号: "2541403011", 姓名: "林清雅", 状态: "请假" }
    ]};
    const qs = [{ id: 1, answer_index: 0 }, { id: 2, answer_index: 1 }];
    const ans = {
      "1": [{ display_name: "俞楷锋", choice: 0 }],
      "2": [{ display_name: "俞楷锋", choice: 1 }]
    };
    const cards = CF.buildStudentScorecard(roster, qs, ans, {});
    assert.strictEqual(cards[0].name, "俞楷锋");
    assert.strictEqual(cards[0].answered, 2);
    assert.strictEqual(cards[0].accuracy, 100);
    const csv = CF.buildScorecardCsv(cards);
    assert.ok(csv.includes("254****006") && csv.includes("俞楷锋"));
  });

  /* TC-18: DSDH-ar/ISAD 教材题库加载与内容完整性 */
  await runTest("TC-18", "DSDH-ar/ISAD 教材 100 道真题与在线章节直连加载", () => {
    const bank = CF.getTextbookBank();
    assert.strictEqual(bank.source, "https://github.com/DSDH-ar/ISAD");
    assert.strictEqual(bank.questions.length, 100);
    assert.strictEqual(bank.chapters.length, 12);
    assert.ok(bank.questions[0].stem.length > 5 && bank.questions[0].options.length === 4);
    assert.ok(bank.questions[0].explain.length > 5);
    const agentQs = bank.questions.filter((q) => q.category === "智能体专题");
    assert.strictEqual(agentQs.length, 30);
  });

  /* TC-19: 课堂破冰小游戏（真心话大冒险、防重抽与名册联动） */
  await runTest("TC-19", "课堂破冰小游戏：真心话大冒险抽卡、自定义加卡与名册联动", () => {
    const ok = CF.addCustomGameCard("truth", "自定义测试真心话：最喜欢哪一章内容？");
    assert.strictEqual(ok, true);
    const roster = { 学生: [
      { 学号: "2541403006", 姓名: "俞楷锋", 状态: "在勤" },
      { 学号: "2541403015", 姓名: "请假同学", 状态: "请假" }
    ]};
    const c1 = CF.drawGameCard("truth", true, roster);
    assert.strictEqual(c1.kind, "truth");
    assert.ok(c1.student && c1.student.includes("俞楷锋"), "应跳过请假同学并抽中在勤学生");
    const c2 = CF.drawGameCard("dare", false);
    assert.strictEqual(c2.kind, "dare");
    assert.strictEqual(c2.student, null);
  });

  /* TC-20: 课件播放模式——扫码进班链接、URL 参数解析与离线二维码 SVG 生成 */
  await runTest("TC-20", "课件模式：扫码入班链接生成、参数解析与零依赖 QR SVG", () => {
    const url = CF.buildJoinUrl("ISAD-2026", "https://kaifengyu55-hub.github.io/isad-classflow-2541403006/demo.html", "CF-8899");
    assert.ok(url.includes("room=ISAD-2026") && url.includes("role=student") && url.includes("sharecode=CF-8899"));
    const parsed = CF.parseJoinParams(url.slice(url.indexOf("?")));
    assert.strictEqual(parsed.room, "ISAD-2026");
    assert.strictEqual(parsed.role, "student");
    assert.strictEqual(parsed.sharecode, "CF-8899");
    const svg = CF.renderQrSvg(url, 180);
    assert.ok(svg.includes("<svg") && svg.includes("<rect"), "应生成合法的离线二维码 SVG");
  });

  /* TC-21: 个人仓库默认配置与定时自动归档开关 */
  await runTest("TC-21", "GitHub 个人仓库默认配置与自动归档开关控制", () => {
    const cfg = CF.getRepoCfg();
    assert.strictEqual(cfg.ownerRepo, "kaifengyu55-hub/isad-classflow-2541403006");
    assert.strictEqual(CF.toggleAutoArchive(true), true);
    assert.strictEqual(CF.toggleAutoArchive(false), false);
    assert.strictEqual(typeof CF.openSlideMode, "function");
  });

  console.log(`=== 测试完成：通过 ${passed} 项，失败 ${failed} 项 ===`);
  if(failed > 0) process.exit(1);
})();
