// embed-test.js — 数字教材嵌入组件（/textbook/ch01 + /embed.js + /v3/practice）DOM 验证
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import app from "../dist/server/index.js";
import { database } from "../local.js";
import { embedScript } from "../embed.js";
const DB = database(":memory:"),
  url = "https://test.org/";
const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const res = await app.fetch(new Request(url + "textbook/ch01"), { DB });
assert.equal(res.status, 200);
const raw = await res.text();
assert.ok(raw.includes("数字教材嵌入演示") && raw.includes("/embed.js"));
const html = raw.replace(
  '<script src="/embed.js" data-chapter="ch01"></script>',
  `<script>${embedScript}</script>`,
);
const { window: w } = new JSDOM(html, {
  url: url + "textbook/ch01",
  runScripts: "dangerously",
  beforeParse(w) {
    w.fetch = (path, opts) => app.fetch(new Request(url + path.slice(1), opts), { DB });
    w.AbortSignal = AbortSignal;
  },
});
await wait(250);
const doc = w.document;
const btn = doc.querySelector("#cf-embed-btn");
assert.ok(btn && btn.textContent.includes("随堂练 · ch01"), "应注入右下角随堂练按钮");
assert.equal(doc.querySelector("#cf-embed-panel").hidden, true);
btn.click();
await wait(300);
const panel = doc.querySelector("#cf-embed-panel");
assert.equal(panel.hidden, false);
assert.match(panel.textContent, /本章随堂练/);
const stem = panel.querySelector(".cf-q").textContent;
assert.ok(stem.length > 4);
const practice = await (
  await app.fetch(
    new Request(url + "v3/practice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chapter: "ch01" }),
    }),
    { DB },
  )
).json();
assert.equal(practice.questions.length, 3);
const q1 = practice.questions[0];
const opts = [...panel.querySelectorAll(".cf-opt")];
assert.equal(opts.length, q1.options.length);
opts[q1.answer].click();
await wait(80);
assert.match(panel.textContent, /回答正确/);
assert.ok(panel.querySelector(".cf-next"));
panel.querySelector(".cf-next").click();
await wait(80);
assert.match(panel.textContent, /第 2 \/ 3 题/);
assert.equal(w.ClassFlowEmbed.chapter, "ch01");
console.log("PASS 数字教材嵌入组件：/embed.js 注入、随堂练拉题、即时判分与下一题");
w.close();
