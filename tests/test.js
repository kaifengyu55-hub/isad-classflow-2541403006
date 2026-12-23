import { database } from "../local.js";
import app from "../app.js";
import assert from "node:assert/strict";
const DB = database(":memory:"),
  key = crypto.randomUUID();
async function call(route, args, status = 200) {
  const r = await app.fetch(
    new Request("https://example.org/" + route, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    }),
    { DB },
  );
  assert.equal(r.status, status);
  return r.json();
}
const { id } = await call("create", { key, title: "数学", minutes: 5 });
const d = await call("state", { key, id });
assert.equal(d.link, "https://example.org/?join=" + id);
assert.equal(d.qr.length, d.size * d.size);
assert.equal((await call("info", { id })).title, "数学");
const student = { token: crypto.randomUUID(), id, name: "测试", num: "2503408001" };
await call("join", student);
await call("join", student, 409);
assert.equal((await call("state", { key, id })).rows.length, 1);
assert.equal((await call("courses", { key: crypto.randomUUID() })).length, 0);
await call("close", { key, id });
await call("join", { ...student, num: "2503408002" }, 410);
const roster = [
  { num: "2503408001", name: "甲" },
  { num: "2503408002", name: "乙" },
];
const config = { key, title: "云课堂", minutes: 10, roster };
await call("create", { ...config, roster: [roster[0], roster[0]] }, 400);
const room = (await call("create", config)).id;
const t = { id: room, key },
  students = roster.map((r) => ({
    ...r,
    id: room,
    token: crypto.randomUUID(),
  }));
await call("join", { ...students[0], name: "错" }, 403);
for (const s of students) await call("join", s);
await call("close", t);
await call("state", { ...students[0], token: "bad" }, 403);
await call("call", students[0], 400);
await call("call", t);
await call("call", t);
await call("quiz", { ...t, question: "1+1", options: ["1", "2"], correct: 1 });
const state = await call("state", students[0]);
assert(!state.rows && !state.roster);
assert.equal(state.quizzes[0].correct, null);
const uid = state.quizzes[0].uid;
const answer = { ...students[0], uid, choice: 1 };
await call("answer", answer);
await call("answer", answer, 409);
await call("chat", { ...students[1], message: "收到" });
await call("stop", { ...t, uid });
await call("answer", { ...students[1], uid, choice: 0 }, 400);
assert.equal((await call("state", students[0])).quizzes[0].correct, 1);
const result = await call("state", t);
assert.notEqual(result.calls[0].num, result.calls[1].num);
assert.equal(result.chat.length, 1);
assert.equal(result.quizzes[0].answers.length, 1);
await call("finish", t);
await call("chat", { ...students[0], message: "结束" }, 410);
assert.equal((await call("state", t)).finished, 1);
assert.equal((await call("courses", { key })).length, 2);
