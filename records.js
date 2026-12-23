import { mkdirSync, writeFileSync, renameSync } from "node:fs";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { createHash } from "node:crypto";
// 归档推送目标优先读取环境变量，缺省保持原有仓库与分支，避免把目标写死在代码里。
const project =
  process.env.CLASSFLOW_ARCHIVE_REPO ||
  "kaifengyu55-hub/isad-classflow-2541403006";
const branch = process.env.CLASSFLOW_ARCHIVE_BRANCH || "classroom-archives";
const baseBranch = process.env.CLASSFLOW_ARCHIVE_BASE_BRANCH || "exam-lan";
function gh(args, data) {
  return new Promise((resolve, reject) => {
    const p = execFile(
      "gh",
      ["api", ...args],
      { timeout: 45000, windowsHide: true },
      (err, stdout) => {
        if (err)
          return reject(
            Error(
              "本地已保存。推送失败，请检查 GitHub CLI、gh auth login、网络及仓库权限",
            ),
          );
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(Error("GitHub 响应异常"));
        }
      },
    );
    p.stdin.on("error", () => {});
    p.stdin.end(data ? JSON.stringify(data) : "");
  });
}
export async function push(files, api = gh) {
  const url = "repos/" + project + "/git/";
  let refs = await api([url + "matching-refs/heads/" + branch]);
  let head = refs.find((r) => r.ref === "refs/heads/" + branch)?.object.sha;
  if (!head) {
    head = (await api([url + "ref/heads/" + baseBranch])).object.sha;
    await api([url + "refs", "--input", "-"], {
      ref: "refs/heads/" + branch,
      sha: head,
    });
  }
  const additions = Object.entries(files).map(([path, s]) => ({
    path,
    contents: Buffer.from(s).toString("base64"),
  }));
  const result = await api(["graphql", "--input", "-"], {
    query:
      "mutation($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{url}}}",
    variables: {
      input: {
        branch: { repositoryNameWithOwner: project, branchName: branch },
        expectedHeadOid: head,
        message: { headline: "归档脱敏课堂统计" },
        fileChanges: { additions },
      },
    },
  });
  return result.data.createCommitOnBranch.commit.url;
}
export function records(DB, id) {
  const read = (s) => DB.prepare(s).bind(id).all().results;
  const l = read("SELECT * FROM lessons WHERE id=?")[0];
  const people = JSON.parse(
    read("SELECT roster FROM rooms WHERE id=?")[0]?.roster || "[]",
  );
  const marks = read("SELECT num,ts,name FROM marks WHERE id=?");
  const events = read("SELECT * FROM events WHERE id=? ORDER BY rowid").map(
    (e) => ({ ...e, val: JSON.parse(e.val) }),
  );
  const by = (k) => events.filter((e) => e.kind === k);
  const date = new Date(l.started + 28800000).toISOString().slice(0, 10);
  const path =
    "classroom-data/" + date + "_" + id.replace(/^cf-/, "").slice(0, 8) + "/";
  const alias = (n) =>
    createHash("sha256")
      .update(l.owner + id + n)
      .digest("hex")
      .slice(0, 12);
  const mask = (n) => {
    const k = Math.floor((n.length - 4) / 2);
    return n.length < 8 ? "****" : n.slice(0, k) + "****" + n.slice(k + 4);
  };
  const group = people.length ? people : marks;
  // 仅遮蔽形似学号的 8–12 位独立数字（前后不接数字或小数点），
  // 避免旧规则 \d{6,} 把题干中 6–7 位普通数字（如 123456、7654321）误替换为占位符。
  const clean = (s) =>
    group
      .reduce(
        (t, r) => t.replaceAll(r.name, "[姓名]").replaceAll(r.num, "[学号]"),
        s,
      )
      .replace(/(?<![\d.])\d{8,12}(?![\d.])/g, "[数字]");
  const roster = group.map((r) => ({
    student: alias(r.num),
    number: mask(r.num),
    major: clean(r.major || "未填写"),
    at: marks.find((x) => x.num === r.num)?.ts,
    status:
      by("status")
        .filter((e) => e.num === r.num)
        .at(-1)?.val ||
      (marks.some((m) => m.num === r.num) ? "正常" : "未签到"),
    remark: clean(
      by("remark")
        .filter((e) => e.num === r.num)
        .at(-1)?.val || "",
    ),
  }));
  const questions = by("quiz").map((e) => ({
    uid: e.uid,
    ts: e.ts,
    question: clean(e.val.question),
    options: e.val.options.map(clean),
    ref: e.val.ref,
    deadline: e.val.deadline,
    correct:
      l.finished ||
      by("stop").some((a) => a.uid === e.uid) ||
      (e.val.deadline && Date.now() >= e.val.deadline)
        ? e.val.correct
        : undefined,
  }));
  const answers = by("answer").map((e) => ({
    student: alias(e.num),
    uid: e.uid,
    choice: e.val,
    ts: e.ts,
  }));
  const danmaku = by("chat").map((e) => ({
    student: e.num ? alias(e.num) : "teacher",
    ts: e.ts,
    text: clean(e.val),
  }));
  const rollcall = by("call").map((e) => ({
    student: alias(e.num),
    ts: e.ts,
    ...e.val,
    pool: e.val.pool.map(alias),
  }));
  const summary = {
    registered: roster.length,
    present: roster.filter((r) => r.status === "正常").length,
    questions: questions.length,
    answers: answers.length,
    correct: answers.filter(
      (a) => questions.find((q) => q.uid === a.uid)?.correct === a.choice,
    ).length,
    calls: rollcall.length,
    comments: danmaku.length,
  };
  const output = (pub) => {
    const files = {};
    const data = { roster, questions, answers, danmaku, rollcall, summary };
    if (pub) {
      data.roster = roster.map(({ student, status }) => ({ student, status }));
      data.danmaku = danmaku.map(({ student, ts }) => ({ student, ts }));
      data.questions = questions.map(({ uid, ts, ref, options }) => ({
        uid,
        ts,
        ref,
        count: options.length,
      }));
    }
    for (const [key, val] of Object.entries(data))
      files[path + key + ".json"] = JSON.stringify(val, null, 2);
    files[path + "summary.csv"] =
      Object.keys(summary).join(",") +
      "\n" +
      Object.values(summary).join(",") +
      "\n";
    return files;
  };
  return { path, local: output(false), publicFiles: output(true) };
}
export function storeFor(DB, root = ".") {
  const jobs = new Map();
  return async ({ id, mode }) => {
    const save = () => {
      const pack = records(DB, id);
      mkdirSync(join(root, pack.path), { recursive: true });
      for (const [name, text] of Object.entries(pack.local)) {
        const file = join(root, name);
        writeFileSync(file + ".tmp", text);
        renameSync(file + ".tmp", file);
      }
      return pack;
    };
    try {
      if (mode === "off") {
        clearInterval(jobs.get(id)?.timer);
        jobs.delete(id);
        return Response.json("定时归档已关闭");
      }
      if (mode === "status")
        return Response.json(jobs.get(id)?.status || "未开启定时归档");
      const pack = save();
      if (mode === "auto") {
        clearInterval(jobs.get(id)?.timer);
        const job = { status: "每 3 分钟本地归档 · 已保存" };
        job.timer = setInterval(() => {
          try {
            save();
            job.status = "最近归档 " + new Date().toLocaleTimeString();
            if (
              DB.prepare("SELECT finished FROM rooms WHERE id=?")
                .bind(id)
                .first()?.finished
            ) {
              clearInterval(job.timer);
              jobs.delete(id);
            }
          } catch {
            job.status = "归档失败，请检查目录权限";
          }
        }, 180000);
        job.timer.unref();
        jobs.set(id, job);
      }
      // 推送脱敏后的完整可读 7 文件版（保留清洗后的题干、选项、弹幕与正确答案），而非只剩索引的裁剪版。
      if (mode === "push") return Response.json(await push(pack.local));
      return Response.json(
        (mode === "auto" ? "每 3 分钟自动归档 · " : "已保存到 ") + pack.path,
      );
    } catch (e) {
      return Response.json(
        e.message.startsWith("本地已")
          ? e.message
          : "归档失败，请检查目录权限或 GitHub CLI",
        { status: 500 },
      );
    }
  };
}
