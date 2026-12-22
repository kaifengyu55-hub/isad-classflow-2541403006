// exam-e2e.js — 期末验收独立自动化测试（仅本地 127.0.0.1 + 临时 SQLite + 虚构名单）
// 运行：node exam-e2e.js        （不会访问线上仓库、云端数据库或真实课堂数据）
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { mulberry } from "./app.js";

let passed = 0;
const ok = (label) => {
  passed++;
  console.log(`[PASS] ${String(passed).padStart(2, "0")} ${label}`);
};

const cwd = mkdtempSync(join(tmpdir(), "cf-exam-e2e-"));
const port = 36000 + Math.floor(Math.random() * 8000);
const base = `http://127.0.0.1:${port}`;
console.log(`[INFO] 临时工作目录 ${cwd}`);
console.log(`[INFO] 本地服务 ${base}（仅本机回环地址）`);

const child = spawn(
  process.execPath,
  [resolve("05-实施成果/classroom.cjs")],
  {
    cwd,
    env: {
      ...process.env,
      PORT: String(port),
      LAN_IP: "127.0.0.1",
      OPEN_BROWSER: "0",
      CLASSFLOW_IDLE_MS: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let stderr = "";
child.stderr.on("data", (d) => (stderr += d));

async function waitReady() {
  for await (const line of createInterface({ input: child.stdout })) {
    if (line.includes("教师工作台")) return;
  }
  throw Error("服务未就绪：" + stderr);
}

async function post(op, body, status = 200, withOrigin = false) {
  const headers = { "Content-Type": "application/json" };
  if (withOrigin) headers.Origin = base;
  const r = await fetch(base + "/v3/" + op, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  assert.equal(
    r.status,
    status,
    `${op} 期望 HTTP ${status}，实际 ${r.status}：${text}`,
  );
  return json;
}

const newToken = () => randomBytes(18).toString("hex");

try {
  await waitReady();
  const key = randomUUID(); // 教师凭据（随机 UUID，服务端只保存其 SHA-256 摘要）
  const roster = [
    { num: "90000001", name: "模拟甲", major: "图情档" },
    { num: "90000002", name: "模拟乙" },
  ];

  // 1. 开课与重复学号拦截
  const dup = await post(
    "create",
    {
      key,
      title: "E2E 测试课堂",
      minutes: 5,
      roster: [roster[0], { ...roster[0], name: "重号学生" }],
    },
    400,
  );
  assert.equal(dup, "名单存在重复学号或无效字段");
  const created = await post("create", {
    key,
    title: "E2E 测试课堂",
    minutes: 5,
    roster,
  });
  assert.ok(created.id.startsWith("cf-"));
  const id = created.id;
  ok("开课成功且重复学号名单被 400 拦截");

  // 2. 学生签到
  const students = roster.map((r) => ({ ...r, id, token: newToken() }));
  const wrong = await post(
    "join",
    { ...students[0], name: "冒名者" },
    403,
  );
  assert.equal(wrong, "与教师名单不符");
  for (const s of students) {
    const ts = await post("join", s);
    assert.equal(typeof ts.ts, "number");
  }
  const dupJoin = await post("join", students[0], 409);
  assert.equal(dupJoin, "该学号已签到，请用原设备进入");
  const info = await post("info", { id });
  assert.equal(info.title, "E2E 测试课堂");
  ok("学生签到、名单姓名校验与重复签到拦截");

  // 3. 发题、答案隔离与防重复作答
  const question = "2+2 等于几？题干保留 123456 与 7654321 和 2+2";
  await post("quiz", {
    key,
    id,
    question,
    options: ["3", "4"],
    correct: 1,
    seconds: 60,
  });
  const st0 = await post("state", students[0]);
  assert.equal(st0.quizzes.length, 1);
  assert.equal(st0.quizzes[0].correct, null); // 收题前学生端不返回正确答案
  assert.equal(st0.quizzes[0].answers, undefined); // 学生端看不到他人答卷
  assert.equal(st0.rows, undefined); // 学生端看不到教师名单与签到表
  const uid = st0.quizzes[0].uid;
  await post("answer", { ...students[0], uid, choice: 1 });
  const again = await post(
    "answer",
    { ...students[0], uid, choice: 0 },
    409,
  );
  assert.equal(again, "已作答");
  await post("answer", { ...students[1], uid, choice: 0 });
  await post("stop", { key, id, uid });
  const st1 = await post("state", students[0]);
  assert.equal(st1.quizzes[0].correct, 1);
  assert.equal(st1.quizzes[0].mine, 1);
  const tState = await post("state", { key, id });
  assert.equal(tState.quizzes[0].answers.length, 2);
  assert.equal(
    tState.quizzes[0].answers.filter((a) => a.choice === 1).length,
    1,
  );
  ok("发题、答案隔离、收题公布与防重复作答（409）");

  // 4. 公平点名与 Mulberry32 种子复算
  await post("call", { key, id });
  await post("call", { key, id });
  const afterCalls = await post("state", { key, id });
  const calls = afterCalls.calls;
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].num, calls[1].num); // 两人初始次数相同，连续两次必不同
  // 第一次点名候选为两名学生；第二次只剩「被点次数最少」的那一名
  assert.deepEqual(calls[0].val.pool, ["90000001", "90000002"]);
  assert.equal(calls[1].val.pool.length, 1);
  assert.equal(calls[1].val.pool[0], calls[1].num);
  for (const c of calls) {
    assert.equal(c.val.algorithm, "Mulberry32");
    const idx = Math.floor(mulberry(c.val.seed) * c.val.pool.length);
    assert.equal(
      c.val.pool[idx],
      c.num,
      `seed=${c.val.seed} 复算结果应等于被点名学生 ${c.num}`,
    );
  }
  ok("公平点名：最小次数轮转、连续两次不同人、种子复算一致");

  // 5. 弹幕限频、越权、暂停/恢复与隐藏
  const chatA = await post("chat", {
    ...students[0],
    message: "老师好 学号 12345678",
  });
  assert.equal(chatA, true);
  const burst = await post(
    "chat",
    { ...students[0], message: "连发测试" },
    400,
  );
  assert.equal(burst, "请稍后再发");
  await post("chat", { ...students[1], message: "收到 123456 与 7654321" });
  const noPerm = await post(
    "hideChat",
    { ...students[0], uid: "any" },
    403,
  );
  assert.equal(noPerm, "仅教师可以管理弹幕");
  const before = await post("state", { key, id });
  const target = before.chat.find((m) => m.text.startsWith("老师好"));
  assert.ok(target, "教师端应能看到学生弹幕");
  await post("hideChat", { key, id, uid: target.uid });
  const hiddenState = await post("state", { key, id });
  assert.ok(!hiddenState.chat.some((m) => m.uid === target.uid));
  await post("pauseChat", { key, id });
  const paused = await post("state", students[0]);
  assert.equal(paused.chatPaused, true);
  const blocked = await post(
    "chat",
    { ...students[1], message: "暂停期间发言" },
    403,
  );
  assert.equal(blocked, "教师已暂停弹幕");
  await post("resumeChat", { key, id });
  await post("chat", { key, id, message: "题干 12345678 是故意给的" });
  ok("弹幕 2 秒限频、越权 403、教师隐藏、暂停与恢复");

  // 6. 本地七份归档文件（仅 127.0.0.1 + 教师 Origin 可用）
  const saved = await post("store", { key, id }, 200, true);
  assert.ok(saved.startsWith("已保存到 classroom-data/"), saved);
  const dir = readdirSync(join(cwd, "classroom-data"));
  assert.equal(dir.length, 1);
  const outDir = join(cwd, "classroom-data", dir[0]);
  const names = readdirSync(outDir).sort();
  assert.deepEqual(names, [
    "answers.json",
    "danmaku.json",
    "questions.json",
    "rollcall.json",
    "roster.json",
    "summary.csv",
    "summary.json",
  ]);
  assert.equal(names.length, 7);
  const read = (n) => JSON.parse(readFileSync(join(outDir, n), "utf8"));
  const aRoster = read("roster.json");
  const aQuestions = read("questions.json");
  const aAnswers = read("answers.json");
  const aDanmaku = read("danmaku.json");
  const aRollcall = read("rollcall.json");
  const aSummary = read("summary.json");
  assert.equal(aRoster.length, 2);
  assert.equal(aRoster[0].student.length, 12); // sha256 alias 前 12 位
  assert.equal(aRoster[0].number, "90****01"); // 学号掩码 90****01
  assert.equal(aQuestions[0].question, question); // 6 位、7 位数字未被误伤
  assert.equal(aQuestions[0].correct, 1);
  assert.equal(aAnswers.length, 2);
  assert.equal(aDanmaku.length, 3); // 本地原始归档保留被隐藏弹幕，用于审计
  const dmByText = new Map(aDanmaku.map((d) => [d.text, d]));
  assert.equal(
    dmByText.get("老师好 学号 [数字]")?.student.length,
    12,
    "8 位数字学号形态在归档中被脱敏",
  );
  assert.ok(dmByText.has("收到 123456 与 7654321"));
  assert.ok(dmByText.has("题干 [数字] 是故意给的"));
  assert.equal(aRollcall.length, 2);
  assert.equal(aRollcall[0].algorithm, "Mulberry32");
  assert.equal(aRollcall[0].pool.length, 2);
  assert.equal(aSummary.registered, 2);
  assert.equal(aSummary.present, 2);
  assert.equal(aSummary.questions, 1);
  assert.equal(aSummary.answers, 2);
  assert.equal(aSummary.correct, 1);
  assert.equal(aSummary.calls, 2);
  assert.equal(aSummary.comments, 3);
  const csv = readFileSync(join(outDir, "summary.csv"), "utf8");
  assert.ok(csv.startsWith("registered,present,questions,answers,correct,calls,comments"));
  ok("本地归档生成 7 份文件，字段/脱敏/统计一致");

  // 7. 环境变量覆盖归档仓库与分支（模拟 GitHub API，不联网）
  const { push } = await import("./records.js");
  process.env.CLASSFLOW_ARCHIVE_REPO = "demo-owner/demo-repo";
  process.env.CLASSFLOW_ARCHIVE_BRANCH = "demo-archives";
  process.env.CLASSFLOW_ARCHIVE_BASE_BRANCH = "main";
  const { push: pushCustom } = await import(
    "./records.js?e2e=" + Date.now()
  );
  void push;
  const seen = [];
  const fakeApi = async (args, data) => {
    seen.push({ args, data });
    if (args[0].includes("matching-refs/heads/demo-archives")) return [];
    if (args[0] === "repos/demo-owner/demo-repo/git/ref/heads/main")
      return { object: { sha: "base-sha" } };
    if (args[0] === "repos/demo-owner/demo-repo/git/refs") return {};
    if (args[0] === "graphql")
      return {
        data: {
          createCommitOnBranch: {
            commit: { url: "https://github.com/demo-owner/demo-repo/commit/demo" },
          },
        },
      };
    throw Error("未预期的 API 调用：" + args[0]);
  };
  const commitUrl = await pushCustom(
    { "classroom-data/demo/summary.json": "{}" },
    fakeApi,
  );
  assert.equal(
    commitUrl,
    "https://github.com/demo-owner/demo-repo/commit/demo",
  );
  assert.equal(
    seen[0].args[0],
    "repos/demo-owner/demo-repo/git/matching-refs/heads/demo-archives",
  );
  assert.equal(
    seen[1].args[0],
    "repos/demo-owner/demo-repo/git/ref/heads/main",
  );
  const gql = seen.find((x) => x.args[0] === "graphql");
  assert.equal(
    gql.data.variables.input.branch.repositoryNameWithOwner,
    "demo-owner/demo-repo",
  );
  assert.equal(gql.data.variables.input.branch.branchName, "demo-archives");
  // 未设置环境变量时回退原有默认值
  delete process.env.CLASSFLOW_ARCHIVE_REPO;
  delete process.env.CLASSFLOW_ARCHIVE_BRANCH;
  delete process.env.CLASSFLOW_ARCHIVE_BASE_BRANCH;
  const { push: pushDefault } = await import(
    "./records.js?e2e-default=" + Date.now()
  );
  const seenDefault = [];
  await pushDefault(
    { "classroom-data/demo/summary.json": "{}" },
    async (args, data) => {
      seenDefault.push({ args, data });
      if (args[0].includes("matching-refs/heads/classroom-archives"))
        return [{ ref: "refs/heads/classroom-archives", object: { sha: "h" } }];
      if (args[0] === "graphql")
        return {
          data: {
            createCommitOnBranch: {
              commit: { url: "https://github.com/demo/commit" },
            },
          },
        };
      throw Error("未预期的默认分支 API：" + args[0]);
    },
  );
  assert.ok(
    seenDefault[0].args[0].includes(
      "repos/kaifengyu55-hub/isad-classflow-2541403006/git/matching-refs/heads/classroom-archives",
    ),
  );
  ok("归档仓库/分支环境变量覆盖生效，未设置时回退原默认值");

  // 8. 打包产物一致性检查
  const bundle = readFileSync("05-实施成果/classroom.cjs", "utf8");
  assert.ok(bundle.includes("CLASSFLOW_ARCHIVE_REPO"));
  assert.ok(bundle.includes("CLASSFLOW_ARCHIVE_BRANCH"));
  assert.ok(bundle.includes("CLASSFLOW_ARCHIVE_BASE_BRANCH"));
  assert.ok(!bundle.includes("\\d{6,}"), "旧的全量 6 位以上数字替换应已移除");
  ok("打包产物 classroom.cjs 已包含 env 覆盖与修正后的正则");

  console.log(`\n=== exam-e2e 全部通过：${passed} 项检查，0 失败 ===`);
} catch (err) {
  console.error("[FAIL]", err);
  if (stderr) console.error("[server stderr]\n" + stderr);
  process.exitCode = 1;
} finally {
  child.kill();
}
