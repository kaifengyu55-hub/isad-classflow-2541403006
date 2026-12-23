import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import app from "../dist/server/index.js";
import { database } from "../local.js";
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
s("#num").value = "2503408001";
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
t("[data-tab=脉搏]").click();
s("[data-tab=脉搏]").click();
s('[data-pro="vote:1"]').click();
await delay();
s("[data-pro=hand]").click();
await delay();
await new Promise((r) => setTimeout(r, 2200));
assert.match(t("#panel").textContent, /请减速/);
t('[data-pro^="done:"]').click();
await delay();
assert.match(t("#panel").textContent, /暂无举手/);
s("[data-tab=弹幕]").click();
s("#message").value = "<b>提问</b>";
s("#chat button").click();
await new Promise(r=>setTimeout(r,2600));
t("[data-tab=弹幕]").click();
t("[data-op=wall]").click();
assert.equal(t("#cfWall article").textContent,"<b>提问</b>");
assert(!t("#cfWall article b"));
const flying = t("#cfWall article");
assert(parseFloat(flying.style.animationDuration)>0);
assert.match(w.getComputedStyle(flying).animation,/drift/);
flying.dispatchEvent(new w.Event("animationend"));
assert(!t("#cfWall article"));
t("#cfWall button").click();
assert(!t("#cfWall"));
await delay();
t("[data-op=pauseChat]").click();
await delay();
assert(t("#message").disabled);
t("[data-op=hideChat]").click();
await delay();
assert(!t(".cfHide"));
t("[data-op=resumeChat]").click();
await delay();
assert(!t("#message").disabled);
console.log("PASS student danmaku, safe wall, moderation");
t("[data-tab=课件]").click();
const { zipSync, strToU8 } = await import("fflate");
const z = zipSync(
  Object.fromEntries(
    Object.entries({
      "ppt/presentation.xml": '<p:sldId xmlns:p="x" xmlns:r="y" r:id="foo"/>',
      "ppt/_rels/presentation.xml.rels":
        '<Relationship Id="foo" Target="slides/slide1.xml"/>',
      "ppt/slides/slide1.xml": '<a:blip xmlns:a="x" xmlns:r="y" r:embed="x"/>',
      "ppt/slides/_rels/slide1.xml.rels":
        '<Relationship Id="x" Target="../media/image1.png"/>',
      "ppt/media/image1.png": "PNG",
    }).map(([n, v]) => [n, strToU8(v)]),
  ),
);
Object.defineProperty(t("#deck"), "files", {
  value: [
    { name: "test.pptx", arrayBuffer: async () => new w.Uint8Array(z).buffer },
  ],
});
t("#deck").dispatchEvent(new w.Event("change", { bubbles: true }));
await delay();
assert.match(t("#deckInfo").textContent, /已导入 1 页/);
t("[data-pro=show]").click();
t("[data-pro=qr]").click();
assert.equal(t("#projection").hidden, false);
t("[data-pro=exit]").click();
t("[data-tab=题库]").click();
await delay();
assert.equal(w.document.querySelectorAll("#cards .record").length, 100);
t("[data-tab=答题]").click();
t("[data-op=stop]").click();
await delay();
t("[data-tab=题库]").click();
await delay();
t('[data-pro="issue:1"]').click();
await delay();
assert.match(t("#panel").textContent, /系统最本质/);
assert(t(".remaining").textContent.includes("秒"));
t("[data-tab=报告]").click();
assert.equal(w.document.querySelectorAll("#panel svg").length, 2);
console.log(
  "PASS pace warning, hand queue, image PPTX, projection, bank push, countdown, SVG",
);

w.close();
v.close();
