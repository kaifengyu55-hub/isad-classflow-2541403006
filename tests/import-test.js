// import-test.js — 名单导入 A1 的 DOM 验证（粘贴 / 表头 / 列映射 / JSON / XLSX / 成功跳过汇总）
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { zipSync, strToU8 } from "fflate";
import app from "../dist/server/index.js";
import { database } from "../local.js";
const DB = database(":memory:"),
  url = "https://test.org/";
const html = await (await app.fetch(new Request(url), { DB })).text();
const wait = (ms = 120) => new Promise((r) => setTimeout(r, ms));
function ui(link) {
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
    },
  });
  return [(s) => w.document.querySelector(s), w];
}
const [t, w] = ui(url);
await wait(200);

// 1) 粘贴：表头 + 重复学号 + 非 8–12 位学号 + 空专业 + 有效 3 行
t("#people").value = `学号,姓名,专业
2503408001,张三,图情档
2503408002,李四,
2503408001,重复,某专业
1234567,短号,某专业
2503408003,王五,信息管理`;
t("#people").dispatchEvent(new w.Event("input", { bubbles: true }));
let preview = t("#preview").textContent;
assert.match(preview, /成功 3 行 \/ 跳过 2 行/);
assert.match(preview, /专业未填写 1 人/);
assert.match(preview, /第 4 行 · 学号 2503408001 · 重复学号（与第 2 行重复）/);
assert.match(preview, /第 5 行 · 学号 1234567 · 学号须为 8–12 位数字/);
assert.equal(t("#mapping").hidden, false);
assert.equal(t("#mapping").textContent.includes("已识别表头"), true);
console.log("PASS 粘贴名单：成功3/跳过2、重复行号高亮、学号格式行号提示、专业缺省统计");

// 2) 自定义列序：姓名,学号,专业 自动映射 + 手动切换列映射
t("#people").value = "姓名,学号,专业\n周九,2503408040,档案学";
t("#people").dispatchEvent(new w.Event("input", { bubbles: true }));
assert.match(t("#preview").textContent, /成功 1 行 \/ 跳过 0 行/);
t("#mapNum").value = "2";
t("#mapNum").dispatchEvent(new w.Event("change", { bubbles: true }));
assert.match(t("#preview").textContent, /成功 0 行 \/ 跳过 1 行/); // 学号列错映射到专业 → 学号格式非法被跳过
console.log("PASS 表头识别与列映射切换生效");

// 3) JSON 文件导入
Object.defineProperty(t("#file"), "files", {
  configurable: true,
  value: [
    {
      name: "roster.json",
      text: async () =>
        JSON.stringify([
          { 学号: "2503408010", 姓名: "赵六", 专业: "档案学" },
          { 学号: "bad", 姓名: "错号", 专业: "" },
        ]),
    },
  ],
});
t("#file").dispatchEvent(new w.Event("change", { bubbles: true }));
await wait();
assert.match(t("#preview").textContent, /成功 1 行 \/ 跳过 1 行/);
console.log("PASS JSON 名单导入与非法行提示");

// 4) XLSX 文件导入（最小工作簿：表头 + 有效 2 行 + 重复 1 行 + 空专业 1 行）
const shared = ["学号", "姓名", "专业", "钱七", "档案学", "孙八"];
const si = shared.map((s) => `<si><t>${s}</t></si>`).join("");
const cell = (r, c, v, type) =>
  `<c r="${c}${r}"${type ? ` t="${type}"` : ""}><v>${v}</v></c>`;
const sheetXml =
  `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>` +
  `<row r="1">${cell(1, "A", 0, "s")}${cell(1, "B", 1, "s")}${cell(1, "C", 2, "s")}</row>` +
  `<row r="2">${cell(2, "A", 2503408030)}${cell(2, "B", 3, "s")}${cell(2, "C", 4, "s")}</row>` +
  `<row r="3">${cell(3, "A", 2503408031)}${cell(3, "B", 5, "s")}</row>` +
  `<row r="4">${cell(4, "A", 2503408030)}${cell(4, "B", 3, "s")}${cell(4, "C", 4, "s")}</row>` +
  `</sheetData></worksheet>`;
const xlsx = zipSync(
  Object.fromEntries(
    Object.entries({
      "xl/workbook.xml":
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="名单" sheetId="1" r:id="rId1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels":
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/sharedStrings.xml":
        `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${si}</sst>`,
      "xl/worksheets/sheet1.xml": sheetXml,
    }).map(([n, v]) => [n, strToU8(v)]),
  ),
);
Object.defineProperty(t("#file"), "files", {
  configurable: true,
  value: [
    {
      name: "roster.xlsx",
      arrayBuffer: async () => new w.Uint8Array(xlsx).buffer,
    },
  ],
});
t("#file").dispatchEvent(new w.Event("change", { bubbles: true }));
await wait(250);
preview = t("#preview").textContent;
assert.match(preview, /成功 2 行 \/ 跳过 1 行/);
assert.match(preview, /第 4 行 · 学号 2503408030 · 重复学号（与第 2 行重复）/);
assert.match(preview, /专业未填写 1 人/);
assert.equal(t("#mapNum").value, "0");
assert.equal(t("#mapName").value, "1");

// 5) 用导入结果创建课堂，验证服务端收到有效 2 人名单
t("#course").value = "导入测试课堂";
t("#create button").click();
await wait(300);
assert.equal(t("#title").textContent, "导入测试课堂");
const saved = DB.prepare("SELECT roster, title FROM rooms JOIN lessons ON lessons.id=rooms.id").first();
assert.equal(saved.title, "导入测试课堂");
const savedRoster = JSON.parse(saved.roster);
assert.equal(savedRoster.length, 2);
assert.deepEqual(savedRoster.map((r) => r.num).sort(), ["2503408030", "2503408031"]);
assert.equal(savedRoster.find((r) => r.num === "2503408031").major, "未填写");
console.log("PASS XLSX 导入、列映射提交与落库名单（2 人，专业缺省为「未填写」）");
w.close();
