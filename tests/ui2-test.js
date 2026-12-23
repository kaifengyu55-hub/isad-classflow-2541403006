// ui2-test.js — 修复后的快捷按钮、记住我自动签到、PPT 外链面板与翻页联动、轮询降级
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import app from "../dist/server/index.js";
import { database } from "../local.js";
const DB = database(":memory:"),
  url = "https://test.org/";
const html = await (await app.fetch(new Request(url), { DB })).text();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function ui(link, { profile, before } = {}) {
  const { window: w } = new JSDOM(html, {
    url: link,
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
      if (profile) w.localStorage.cfProfile = JSON.stringify(profile);
      if (before) before(w);
    },
  });
  return [(s) => w.document.querySelector(s), w];
}

// 1) 一键开课并放映（原先 requestSubmit 无 submitter 会抛 TypeError）
let [t1, w1] = ui(url);
await wait(250);
t1("#quick").click();
await wait(500);
assert.match(t1("#title").textContent, /^ISAD · /);
assert.equal(t1("#stage").hidden, false, "快捷开课后应进入全屏放映视图");
const id = DB.prepare("SELECT id FROM lessons").first().id;
const key = w1.location.hash.slice(1);
console.log("PASS 一键开课并放映（requestSubmit 传 submitter 修复）");
w1.close();

// 2) 记住我：扫码后自动签到（原先无参 requestSubmit 吞错）
const [t2, w2] = ui(url + "?join=" + id, {
  profile: { num: "2503408005", name: "甲" },
});
await wait(700);
assert.equal(t2("#room").hidden, false);
assert.equal(t2("#title").textContent.startsWith("ISAD · "), true);
assert.ok(DB.prepare("SELECT * FROM marks WHERE num=?").bind("2503408005").first());
console.log("PASS 记住我自动签到（自动提交并生成票据）");
w2.close();

// 3) PPT 外链面板（?room=#key 直接进入课堂） + 课件翻页联动写入 slide 事件、学生端 state.slide
const [t3, w3] = ui(url + "?room=" + id + "#" + key);
await wait(400);
assert.equal(t3("#room").hidden, false);
assert.match(t3("#title").textContent, /^ISAD · /);
t3("[data-tab=课件]").click();
await wait(100);
t3("[data-pro=show]").click();
await wait(350);
let ev = DB.prepare("SELECT val FROM events WHERE kind='slide' ORDER BY rowid DESC LIMIT 1").first();
assert.ok(ev && JSON.parse(ev.val).index === 1, "放映第一页应写入 slide 事件 index=1");
t3("[data-pro=next]").click();
await wait(350);
ev = DB.prepare("SELECT val FROM events WHERE kind='slide' ORDER BY rowid DESC LIMIT 1").first();
assert.equal(JSON.parse(ev.val).index, 2, "翻到第二页应同步 slide index=2");
const teacherState = await (
  await app.fetch(
    new Request(url + "v3/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, key }),
    }),
    { DB },
  )
).json();
assert.equal(teacherState.slide.index, 2);
assert.equal(teacherState.slide.total, 4);
console.log("PASS PPT 外链面板直达课堂 + 课件翻页联动（slide 事件与 state.slide）");
w3.close();

// 4) 同步连续失败 3 次：停止空转并显示重试按钮；点击重试恢复
let failState = false;
const [t4, w4] = ui(url + "?room=" + id + "#" + key, {
  before(w) {
    const real = w.fetch;
    w.fetch = (path, opts) => {
      if (failState && path.startsWith("/v3/state")) return Promise.reject(Error("模拟断网"));
      return real(path, opts);
    };
  },
});
await wait(400);
failState = true;
await wait(15500);
assert.match(t4("#status").textContent, /同步已暂停/);
assert.ok(t4("#status .linkBtn"), "降级后应出现重试按钮");
const countBefore = DB.prepare("SELECT COUNT(*) AS n FROM events").first().n;
await wait(3000); // 降级期间不应再有新请求导致的异常空转
failState = false;
t4("#status .linkBtn").click();
await wait(500);
assert.match(t4("#status").textContent, /同步于/);
assert.equal(DB.prepare("SELECT COUNT(*) AS n FROM events").first().n, countBefore);
console.log("PASS 轮询连续失败 3 次后停止空转、显示重试并在恢复后补拉");
w4.close();
