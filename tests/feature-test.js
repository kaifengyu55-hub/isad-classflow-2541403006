// feature-test.js — 新增功能单元验证（内存 SQLite，本地，无外网/无生产写入）
import assert from "node:assert/strict";
import app from "../app.js";
import { database } from "../local.js";
import { records } from "../records.js";

const DB = database(":memory:");
const key = crypto.randomUUID();
const base = "https://test.org/";
async function call(route, body, status = 200, method = "POST") {
  const res = await app.fetch(
    new Request(base + route, {
      method,
      ...(method === "POST"
        ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
        : {}),
    }),
    { DB },
  );
  if (status === "text") return [res.status, await res.text()];
  const v = await res.json();
  assert.equal(res.status, status, route + " -> " + JSON.stringify(v).slice(0, 80));
  return v;
}

// 1) 学号必须为 8–12 位数字
await call("create", { key, title: "bad", minutes: 5, roster: [{ num: "1234567", name: "短号" }] }, 400);
await call("create", { key, title: "bad", minutes: 5, roster: [{ num: "1234567890123", name: "超长" }] }, 400);

const roster = [
  { num: "2503408001", name: "甲", major: "图情档" },
  { num: "2503408002", name: "乙" },
];
const { id } = await call("create", { key, title: "新功能", minutes: 10, roster });
const t = { key, id };
const s1 = { id, num: "2503408001", token: crypto.randomUUID() };
const s2 = { id, num: "2503408002", token: crypto.randomUUID() };
await call("join", { ...s1, name: "甲" });
await call("join", { ...s2, name: "乙" });

// 2) 六态考勤 + 备注 + 点名只排除请假/缺勤
for (const st of ["迟到", "早退", "其他", "正常"]) await call("status", { ...t, num: s1.num, status: st });
await call("remark", { ...t, num: s1.num, remark: "迟到 5 分钟，已说明原因" });
await call("status", { ...t, num: s2.num, status: "请假" });
let st = await call("state", t);
assert.equal(st.rows.find((r) => r.num === s1.num).status, "正常");
assert.equal(st.rows.find((r) => r.num === s1.num).remark, "迟到 5 分钟，已说明原因");
await call("call", t);
st = await call("state", t);
assert.deepEqual(st.calls[0].val.pool, [s1.num]); // 请假被排除，正常者入池
await call("status", { ...t, num: s1.num, status: "迟到" });
await call("call", t);
st = await call("state", t);
assert.equal(st.calls[1].num, s1.num); // 迟到可被点名

// 3) 课件翻页联动
assert.equal(await call("slide", s1, 403), "仅教师可以同步课件");
await call("slide", { ...t, index: 0, total: 2 }, 400);
await call("slide", { ...t, index: 2, total: 4, slideTitle: "数据设计" });
st = await call("state", s1);
assert.deepEqual(st.slide, { index: 2, total: 4, title: "数据设计" });

// 4) 异常发言预警
const orig = Date.now;
let now = orig();
Date.now = () => now;
const mk = (n) => ({ id, num: n.num, token: n.token });
await call("chat", { ...mk(s1), message: "重复刷屏内容" });
now += 2100;
await call("chat", { ...mk(s1), message: "重复刷屏内容" });
Date.now = orig;
st = await call("state", t);
assert.ok(st.chatAlerts.some((a) => a.num === s1.num && a.repeated >= 2));
const s2st = await call("state", s2);
assert.equal(s2st.chatAlerts, undefined);

// 5) 公开随堂练 + 教材嵌入资源
const pr = await call("practice", { chapter: "ch02" });
assert.equal(pr.chapter.code, "ch02");
assert.equal(pr.questions.length, 3);
assert(pr.questions.every((q) => q.stem && q.options.length === 4 && Number.isInteger(q.answer)));
const [code1, js] = await call("embed.js", {}, "text", "GET");
assert.equal(code1, 200);
assert.ok(js.includes("window.ClassFlowEmbed") && js.includes("/v3/practice"));
const [code2, html] = await call("textbook/ch03", {}, "text", "GET");
assert.equal(code2, 200);
assert.ok(html.includes("/embed.js") && html.includes('data-chapter="ch03"') && html.includes("数字教材嵌入"));

// 6) 归档：完整可读文本 + 备注 + 6–7 位数字不误伤
await call("quiz", { ...t, question: "题干 123456 与 7654321", options: ["甲", "乙"], correct: 1 });
const qview = await call("state", s1);
await call("answer", { ...s1, uid: qview.quizzes[0].uid, choice: 1 });
await call("stop", { ...t, uid: qview.quizzes[0].uid });
const pack = records(DB, id);
assert.equal(Object.keys(pack.local).length, 7);
const qJson = JSON.parse(Object.entries(pack.local).find(([k]) => k.endsWith("questions.json"))[1]);
assert.equal(qJson[0].question, "题干 123456 与 7654321");
assert.equal(qJson[0].correct, 1);
const rJson = JSON.parse(Object.entries(pack.local).find(([k]) => k.endsWith("roster.json"))[1]);
assert.equal(rJson.find((r) => r.remark === "迟到 5 分钟，已说明原因")?.status, "迟到");
const dJson = JSON.parse(Object.entries(pack.local).find(([k]) => k.endsWith("danmaku.json"))[1]);
assert.ok(dJson.length >= 2 && dJson[0].text === "重复刷屏内容");

console.log("PASS 学号规则、六态考勤备注、翻页联动、异常发言预警、随堂练/教材嵌入、完整归档字段");
