import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import app from "./dist/server/index.js";
import { database } from "./local.js";
const DB = database(":memory:"),
  url = "https://test.org/";
const html = await (await app.fetch(new Request(url), { DB })).text();
const delay = () => new Promise((r) => setTimeout(r, 100));
function ui(link) {
  const { window: w } = new JSDOM(html, {
    url: link,
    runScripts: "dangerously",
    beforeParse(w) {
      w.fetch = (path, opts) =>
        app.fetch(new Request(url + path.slice(1), opts), { DB });
      w.HTMLCanvasElement.prototype.getContext = () => ({ fillRect() {} });
      w.confirm = () => true;
      w.Blob = Blob;
      w.URL.createObjectURL = (b) => {
        w.csv = b;
        return "blob:mock";
      };
      w.URL.revokeObjectURL = () => {};
      w.HTMLAnchorElement.prototype.click = () => {};
      w.AbortSignal = AbortSignal;
    },
  });
  return [(s) => w.document.querySelector(s), w];
}
const [t, w] = ui(url);
await delay();
t("#course").value = "课堂";
t("#create button").click();
await delay();
assert.equal(t("#title").textContent, "课堂");
const id = DB.prepare("SELECT id FROM lessons").first().id;
const [s, v] = ui(url + "?join=" + id);
await delay();
s("#num").value = "100";
s("#nameBox").value = "甲";
s("#enroll button").click();
await delay();
t("[data-tab=答题]").click();
t("#question").value = "测验";
t("#options").value = "甲\n乙";
t("#quiz button").click();
await delay();
v.document.dispatchEvent(new v.Event("visibilitychange"));
await new Promise((r) => setTimeout(r, 3200));
assert.match(t("#panel").textContent, /暂无作答/);
s("[data-choice]").click();
await delay();
assert.match(s("#panel").textContent, /已提交 A/);
await new Promise((r) => setTimeout(r, 3300));
assert.match(t("#panel").textContent, /正确率 100.0%/);
t("[data-op=quizCSV]").click();
const csv = await w.csv.text();
assert(
  csv.includes("1,A,1,100.0%,1,100.0%") && csv.includes("1,B,0,0.0%,1,100.0%"),
);
t("[data-tab=报告]").click();
await delay();
assert.match(t("#panel").textContent, /答对 1\/1/);
console.log(
  "PASS teacher/student DOM, empty state, option rates, quiz CSV, score report",
);
w.close();
v.close();
