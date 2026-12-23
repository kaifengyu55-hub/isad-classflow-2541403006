// draft-test.js — 本地预设草稿（点评/题目，不调用外部 AI）DOM 验证
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import app from "../dist/server/index.js";
import { database } from "../local.js";
const DB = database(":memory:"),
  url = "https://test.org/";
const key = crypto.randomUUID();
async function call(op, body) {
  const r = await app.fetch(
    new Request(url + "v3/" + op, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    { DB },
  );
  assert.equal(r.status, 200, op);
  return r.json();
}
const roster = [
  { num: "2503408001", name: "甲" },
  { num: "2503408002", name: "乙" },
];
const { id } = await call("create", { key, title: "草稿测试", minutes: 10, roster });
const a = { id, num: "2503408001", token: crypto.randomUUID() };
const b = { id, num: "2503408002", token: crypto.randomUUID() };
await call("join", { ...a, name: "甲" });
await call("join", { ...b, name: "乙" });
await call("quiz", { key, id, question: "1+1", options: ["1", "2"], correct: 1 });
const q = (await call("state", a)).quizzes[0];
await call("answer", { ...a, uid: q.uid, choice: 1 });
await call("answer", { ...b, uid: q.uid, choice: 0 });
await call("stop", { key, id, uid: q.uid });
const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const html = await (await app.fetch(new Request(url), { DB })).text();
const { window: w } = new JSDOM(html, {
  url: url + "?room=" + id + "#" + key,
  runScripts: "dangerously",
  beforeParse(w) {
    w.fetch = (path, opts) => app.fetch(new Request(url + path.slice(1), opts), { DB });
    w.HTMLCanvasElement.prototype.getContext = () => ({ fillRect() {} });
    w.confirm = () => true;
    w.Blob = Blob;
    w.URL.createObjectURL = () => "blob:mock";
    w.URL.revokeObjectURL = () => {};
    w.HTMLAnchorElement.prototype.click = () => {};
    w.AbortSignal = AbortSignal;
    w.navigator.clipboard = { writeText: async (x) => { w.__clip = x; } };
  },
});
const t = (s) => w.document.querySelector(s);
await wait(400);
t("[data-tab=报告]").click();
await wait(120);
assert.ok(t('[data-pro="draft:comment"]'), "报告页应有生成点评草稿按钮");
t('[data-pro="draft:comment"]').click();
await wait(80);
const draft = t("#draftBox").textContent;
assert.match(draft, /课堂点评草稿/);
assert.match(draft, /签到 2 \/ 2 人/);
assert.match(draft, /正确率 50%/);
assert.match(draft, /需要重点回顾：第 1 题/);
assert.match(draft, /本地预设模板生成，未调用外部 AI/);
t('[data-pro="draftcopy"]').click();
await wait(80);
assert.equal(w.__clip, draft);
t("[data-tab=答题]").click();
await wait(150);
assert.ok(t('[data-pro="draftq"]'), "发题表单应有填入预设题目草稿按钮");
assert.match(t("#formArea").textContent, /本地预设语言，不调用外部 AI/);
t('[data-pro="draftq"]').click();
await wait(80);
assert.ok(t("#question").value.length > 5);
assert.equal(t("#options").value.split("\n").length, 4);
assert.equal(t("#correct").value, "1");
console.log("PASS 本地预设草稿：点评草稿生成/复制、题目草稿填入表单（未调用外部 AI）");
w.close();
