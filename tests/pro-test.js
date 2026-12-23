import assert from "node:assert/strict";
import { database } from "../local.js";
import app, { mulberry } from "../app.js";
import { records, storeFor, push } from "../records.js";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const DB = database(":memory:"),
  dir = mkdtempSync(join(tmpdir(), "classflow-")),
  files = storeFor(DB, dir);
const key = crypto.randomUUID();
async function request(op, b, status = 200) {
  const res = await app.fetch(
    new Request("https://test.org/v3/" + op, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(b),
    }),
    { DB, files },
  );
  const v = await res.json();
  assert.equal(res.status, status, op + JSON.stringify(v).slice(0, 60));
  return v;
}
const roster = Array.from({ length: 20 }, (_, i) => ({
  num: String(2026000000 + i),
  name: "模拟" + i,
}));
const { id } = await request("create", {
  key,
  roster,
  title: "模拟",
  minutes: 15,
});
const t = { id, key },
  s = roster.map((x) => ({ ...x, id, token: crypto.randomUUID() }));
const state = () => request("state", t);
for (const [i, r] of s.entries()) {
  await request("join", r);
  await request("pulse", { ...r, choice: i < 7 ? 1 : 0 });
}
assert.deepEqual((await state()).pulse, [13, 7, 0]);
await request("pulse", { ...s[0], choice: 2 });
assert.deepEqual((await state()).pulse, [13, 6, 1]);
await request("hand", s[1]);
await request("hand", s[1]);
await request("hand", s[2]);
const hands = (await state()).hands;
assert.equal(hands.length, 2);
await request("done", { ...t, uid: hands[0].uid });
assert.equal((await state()).hands[0].num, s[2].num);
for (const i of [0, 1])
  await request("status", { ...t, num: s[i].num, status: i ? "缺勤" : "请假" });
await request("call", { ...t, game: true });
const c = (await state()).calls[0];
assert.equal(c.val.pool.length, 18);
assert(c.val.task);
assert.equal(c.num, c.val.pool[Math.floor(mulberry(c.val.seed) * 18)]);
assert.equal(mulberry(1), 0.6270739405881613);
const bank = await request("bank", t);
assert.equal(bank.questions.length, 100);
await request("bank", s[0], 400);
const q = bank.questions[0];
const orig = Date.now;
let now = orig();
Date.now = () => now;
for (const seconds of [30, 60]) {
  await request("quiz", {
    ...t,
    seconds,
    ref: q.id,
    question: q.stem,
    options: q.options,
    correct: q.answer,
  });
  const a = (await request("state", s[0])).quizzes.at(-1);
  assert(!a.explain && a.deadline === now + seconds * 1000);
  await request("answer", { ...s[0], choice: 0, uid: a.uid });
  now += seconds * 1000;
  await request("answer", { ...s[1], choice: 2, uid: a.uid }, 400);
  assert.equal(
    (await request("state", s[1])).quizzes.at(-1).explain,
    q.explain,
  );
}
Date.now = orig;
await request("chat", { ...s[0], message: "模拟0 2026000000" });
const p = records(DB, id);
assert.equal(Object.keys(p.local).length, 7);
assert(!JSON.stringify(p.local).includes("2026000000"));
assert(!JSON.stringify(p.publicFiles).includes("模拟"));
await request("store", { ...t, mode: "auto" });
assert.equal(readdirSync(join(dir, p.path)).length, 7);
await request("store", { ...t, mode: "off" });
await request("store", { ...s[0], mode: "local" }, 400);
const fake = async (args, b) => {
  if (!b)
    return [{ ref: "refs/heads/classroom-archives", object: { sha: "mock" } }];
  assert.equal(b.variables.input.fileChanges.additions.length, 7);
  assert.equal(b.variables.input.branch.branchName, "classroom-archives");
  return { data: { createCommitOnBranch: { commit: { url: "mock" } } } };
};
assert.equal(await push(p.publicFiles, fake), "mock");
console.log(
  "PASS 20 votes, queue, attendance exclusion, Mulberry32, 100 questions, server deadlines, archive and mock GitHub commit",
);
