import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
const key = (
  await createInterface({ input: process.stdin })[Symbol.asyncIterator]().next()
).value;
if (!/^[a-f0-9-]{36}$/.test(key)) throw Error("管理凭据无效");
const url = "https://diandao-class-8kx29.reassuringoctopus5.chatgpt.site";
async function api(route, id) {
  const res = await fetch(url + "/v3/" + route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, id }),
    redirect: "error",
  });
  if (!res.ok) throw Error("同步失败 " + res.status);
  return res.json();
}
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const upload = process.argv.includes("--push");
async function sync() {
  const paths = [];
  for (const c of await api("courses")) {
    if (!c.finished) continue;
    const dir =
      "classroom-data/" +
      new Date(c.started).toISOString().slice(0, 10) +
      "_CF-" +
      createHash("sha256").update(c.id).digest("hex").slice(0, 12);
    paths.push(dir);
    if (existsSync(dir + "/summary.csv")) continue;
    const d = await api("state", c.id);
    const questions = d.quizzes.map((q) =>
      q.options.map((_, i) => q.answers.filter((a) => a.choice === i).length),
    );
    const answers = d.quizzes.map((q) => ({
      total: q.answers.length,
      correct: q.answers.filter((a) => a.choice === q.correct).length,
    }));
    const roster = { registered: d.roster.length, present: d.rows.length };
    const summary = {
      ...roster,
      questions: questions.length,
      answers: answers.reduce((s, x) => s + x.total, 0),
      correct: answers.reduce((s, x) => s + x.correct, 0),
      calls: d.calls.length,
    };
    mkdirSync(dir, { recursive: true });
    for (const [file, value] of Object.entries({
      roster,
      questions,
      answers,
      rollcall: d.calls.map((c) => c.val.pool.length),
      danmaku: { recentCount: d.chat.length },
      summary,
    }))
      writeFileSync(dir + "/" + file + ".json", JSON.stringify(value, null, 2));
    writeFileSync(
      dir + "/summary.csv",
      Object.keys(summary).join(",") +
        "\n" +
        Object.values(summary).join(",") +
        "\n",
    );
    console.log("已归档", dir);
  }
  if (upload && paths.length) {
    if (
      git("branch", "--show-current") !== "main" ||
      !git("remote", "get-url", "origin").includes(
        "kaifengyu55-hub/isad-classflow-2541403006",
      )
    )
      throw Error("请在指定 GitHub 仓库 main 分支执行");
    const files = paths.flatMap((p) =>
      [
        "summary.csv",
        "summary.json",
        "roster.json",
        "questions.json",
        "answers.json",
        "rollcall.json",
        "danmaku.json",
      ].map((f) => p + "/" + f),
    );
    git("add", "--", ...files);
    if (git("diff", "--cached", "--name-only", "--", ...files))
      git("commit", "--only", "-m", "归档已结束课堂的匿名统计", "--", ...files);
    git("push", "origin", "main");
  }
}
do {
  await sync();
  if (!process.argv.includes("--watch")) break;
  await new Promise((r) => setTimeout(r, 60000));
} while (true);
