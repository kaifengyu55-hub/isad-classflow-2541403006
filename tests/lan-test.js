import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir, networkInterfaces } from "node:os";
import { resolve, join } from "node:path";
import { once } from "node:events";
import { createInterface } from "node:readline";
import jsQR from "jsqr";
const cwd = mkdtempSync(join(tmpdir(), "cf-test-"));
const ip =
  Object.values(networkInterfaces())
    .flat()
    .find((i) => !i.internal && i.family === "IPv4")?.address || "127.0.0.1";
const port = 32000 + Math.floor(Math.random() * 9000);
const child = spawn(process.execPath, [resolve("05-实施成果/classroom.cjs")], {
  cwd,
  env: {
    ...process.env,
    PORT: String(port),
    LAN_IP: ip,
    PUBLIC_URL: "",
    OPEN_BROWSER: "0",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
const base = "http://127.0.0.1:" + port;
async function post(path, args, status = 200, origin = base) {
  const res = await fetch(origin + "/v3/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  assert.equal(res.status, status, path);
  return res.json();
}
try {
  for await (const line of createInterface({ input: child.stdout })) {
    if (line.includes("教师工作台")) break;
  }
  const key = crypto.randomUUID(),
    roster = [
      { num: "90000001", name: "模拟甲" },
      { num: "90000002", name: "模拟乙" },
    ];
  const { id } = await post("create", {
    key,
    title: "ISAD-MOCK",
    minutes: 5,
    roster,
  });
  const t = { key, id },
    state = () => post("state", t);
  const d = await state();
  const n = (d.size + 8) * 8,
    pixels = new Uint8ClampedArray(n * n * 4).fill(255);
  for (let y = 0; y < d.size * 8; y++)
    for (let x = 0; x < d.size * 8; x++)
      if (d.qr[(y >> 3) * d.size + (x >> 3)]) {
        let off = ((y + 32) * n + x + 32) * 4;
        pixels.fill(0, off, off + 3);
      }
  const link = jsQR(pixels, n, n).data;
  assert.equal(link, "http://" + ip + ":" + port + "/?join=" + id);
  assert(!link.includes(key));
  const origin = new URL(link).origin;
  const landing = await fetch(link);
  assert.equal(landing.status, 200);
  assert((await landing.text()).includes("ClassFlow"));
  assert.equal((await fetch(d.shortLink)).url, link);
  console.log("PASS 01-03 QR decode, student HTTP page, short URL redirect");
  const students = roster.map((r) => ({
    ...r,
    id,
    token: crypto.randomUUID(),
  }));
  await post("join", { ...students[0], name: "错误" }, 403, origin);
  for (const s of students) await post("join", s, 200, origin);
  await post("join", students[0], 409, origin);
  await post("state", { id, key: crypto.randomUUID() }, 403);
  console.log("PASS 04-06 roster, duplicate rejection, teacher isolation");
  await post("close", t);
  assert.equal((await fetch(d.shortLink)).status, 410);
  await post("quiz", {
    ...t,
    question: "2+2",
    options: ["3", "4"],
    correct: 1,
  });
  const q = (await post("state", students[0])).quizzes[0];
  assert.equal(q.correct, null);
  const answer = { ...students[0], uid: q.uid, choice: 1 };
  await post("answer", answer);
  await post("answer", answer, 409);
  await post("answer", { ...students[1], uid: q.uid, choice: 0 });
  await post("stop", { ...t, uid: q.uid });
  assert.equal((await post("state", students[0])).quizzes[0].correct, 1);
  await post("call", t);
  await post("call", t);
  await post("chat", { ...students[1], message: "模拟提问" });
  const mid = (await state()).chat[0].uid;
  await post("hideChat", {...students[0],uid:mid},403);
  await post("pauseChat", students[0],403);
  await post("pauseChat", t);
  assert.equal((await state()).chatPaused,true);
  await post("chat",{...students[0],message:"暂停测试"},403);
  await post("hideChat",{...t,uid:mid});
  assert.equal((await post("state",students[0])).chat.length,0);
  await post("resumeChat",t);
  await post("chat",{...students[0],message:"模拟提问"});
  console.log("PASS danmaku permissions, pause, hide, resume");
  await post("finish", t);
  const f = await state();
  assert.notEqual(f.calls[0].num, f.calls[1].num);
  assert.equal(f.quizzes[0].answers.length, 2);
  assert.equal(f.quizzes[0].answers.filter((x) => x.choice === 1).length, 1);
  assert.equal(f.chat.length, 1);
  assert.equal(f.finished, 1);
  console.log(
    "PASS 07-12 expired link, answer privacy, duplicate answer, reveal, fair calls, 1/2 correct",
  );
  if (process.argv.includes("--sample")) {
    const dir = "classroom-data/ISAD-MOCK";
    mkdirSync(dir, { recursive: true });
    const alias = (n) => "S" + (roster.findIndex((r) => r.num === n) + 1);
    const sample = {
      roster: f.rows.map((r) => ({ student: alias(r.num), present: true })),
      danmaku: f.chat.map((e) => ({ text: e.text, at: e.ts })),
      questions: f.quizzes.map((q, i) => ({
        qid: i + 1,
        text: q.question,
        options: q.options,
        correct: q.correct,
      })),
      answers: f.quizzes.flatMap((q, i) =>
        q.answers.map((a) => ({
          qid: i + 1,
          student: alias(a.num),
          choice: a.choice,
          at: a.ts,
        })),
      ),
      rollcall: f.calls.map((c) => ({
        student: alias(c.num),
        seed: c.val.seed,
        pool: c.val.pool.map(alias),
      })),
      summary: {
        mock: true,
        present: f.rows.length,
        answers: f.quizzes[0].answers.length,
        correct: f.quizzes[0].answers.filter((x) => x.choice === 1).length,
      },
    };
    for (const [name, value] of Object.entries(sample))
      writeFileSync(join(dir, name + ".json"), JSON.stringify(value, null, 2));
    writeFileSync(
      join(dir, "summary.csv"),
      Object.keys(sample.summary).join(",") +
        "\n" +
        Object.values(sample.summary).join(",") +
        "\n",
    );
  }
} finally {
  child.kill();
}
