import "./05-实施成果/isad-textbook-bank.js";
const bank = globalThis.ISAD_TEXTBOOK_BANK;
export function mulberry(seed) {
  let a = (seed + 0x6d2b79f5) | 0;
  let z = Math.imul(a ^ (a >>> 15), a | 1);
  z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
  return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
}
import QR from "qrcode/lib/core/qrcode.js";
import page from "./page.js";
import { embedScript, practiceQuestions, textbookHtml } from "./embed.js";
const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
};
const hash = async (x) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(x)),
    ),
  ).join("-");
const schema = [
  "lessons(id TEXT PRIMARY KEY,owner TEXT,title TEXT,ends INTEGER,started INTEGER)",
  "marks(id TEXT,num TEXT,name TEXT,ts INTEGER,PRIMARY KEY(id,num))",
  "rooms(id TEXT PRIMARY KEY, roster TEXT, finished INTEGER DEFAULT 0)",
  "tickets(id TEXT,num TEXT,secret TEXT,PRIMARY KEY(id,num))",
  "events(id TEXT,kind TEXT,uid TEXT,num TEXT,val TEXT,ts INTEGER,PRIMARY KEY(id,kind,uid,num))",
];
let initialized;
const valid = (x, n) => typeof x === "string" && x.trim() && x.length <= n;
const number = (x) => typeof x === "string" && /^\d{8,12}$/.test(x);
export default {
  async fetch(req, { DB, files }) {
    const u = new URL(req.url),
      op = u.pathname.slice(1).replace(/^v3[/]/, "");
    if (req.method === "GET") {
      if (u.pathname === "/embed.js")
        return new Response(embedScript, {
          headers: {
            ...headers,
            "Content-Type": "application/javascript;charset=utf-8",
            "Access-Control-Allow-Origin": "*",
          },
        });
      if (u.pathname.startsWith("/textbook/")) {
        const code = decodeURIComponent(u.pathname.slice("/textbook/".length));
        return new Response(textbookHtml(bank, code), {
          headers: { ...headers, "Content-Type": "text/html;charset=utf-8" },
        });
      }
      return new Response(page, {
        headers: { ...headers, "Content-Type": "text/html;charset=utf-8" },
      });
    }
    const out = (x, status = 200) => Response.json(x, { status, headers });
    const bad = (msg = "请求无效", s = 400) => out(msg, s);
    if (
      req.method !== "POST" ||
      req.headers.get("content-type") !== "application/json"
    )
      return bad();
    const raw = await req.text();
    if (raw.length > 70000) return bad();
    let b;
    try {
      b = JSON.parse(raw) || {};
    } catch {
      return bad();
    }
    const {
      key,
      id,
      title,
      minutes,
      name,
      token,
      roster = [],
      question,
      options,
      correct,
      uid,
      choice,
      message,
    } = b;
    const num = typeof b.num === "string" ? b.num.toUpperCase() : "";
    const sql = (s, ...p) => DB.prepare(s).bind(...p);
    const all = async (...a) => (await sql(...a).all()).results;
    const run = async (...a) => (await sql(...a).run()).meta.changes;
    if (initialized !== DB) {
      for (const s of schema)
        await DB.prepare("CREATE TABLE IF NOT EXISTS " + s).run();
      initialized = DB;
    }
    const now = Date.now();
    if (op === "practice")
      return out(
        practiceQuestions(bank, typeof b.chapter === "string" ? b.chapter : "ch01"),
      );
    const owner =
      typeof key === "string" && /^[a-f0-9-]{36}$/.test(key)
        ? await hash(key)
        : "";
    if (op === "create") {
      if (!owner) return bad("需要教师凭据", 403);
      if (
        !valid(title, 50) ||
        ![2, 5, 10, 15, 30, 60].includes(minutes) ||
        !Array.isArray(roster) ||
        roster.length > 500
      )
        return bad("请检查课程名称、时长与名单人数");
      const seen = new Set();
      for (const r of roster) {
        if (
          !number(r?.num) ||
          !valid(r.name, 32) ||
          seen.has(r.num.toUpperCase())
        )
          return bad("名单存在重复学号或无效字段");
        r.num = r.num.toUpperCase();
        seen.add(r.num);
      }
      const rid = "cf-" + crypto.randomUUID();
      await DB.batch([
        sql(
          "INSERT INTO rooms(id,roster) VALUES(?,?)",
          rid,
          JSON.stringify(
            roster.map(({ num, name, major }) => ({
              num,
              name,
              major: valid(major, 64) ? major.trim() : "未填写",
            })),
          ),
        ),
        sql(
          "INSERT INTO lessons VALUES(?,?,?,?,?)",
          rid,
          owner,
          title.trim(),
          now + minutes * 60000,
          now,
        ),
      ]);
      return out({ id: rid });
    }
    if (op === "courses" && owner)
      return out(
        await all(
          "SELECT l.id,title,started,ends,r.finished FROM lessons l LEFT JOIN rooms r ON l.id=r.id WHERE owner=? ORDER BY started DESC",
          owner,
        ),
      );
    if (typeof id !== "string") return bad();
    const l = await sql(
      "SELECT l.*,r.id AS roomId,COALESCE(r.roster,'[]') roster,COALESCE(r.finished,0) finished FROM lessons l LEFT JOIN rooms r ON r.id=l.id WHERE l.id=?",
      id,
    ).first();
    if (!l || (id.startsWith("cf-") && !l.roomId))
      return bad("课堂不存在", 404);
    const people = JSON.parse(l.roster),
      teacher = owner === l.owner;
    const info = { title: l.title, ends: l.ends, now, finished: l.finished };
    if (op === "join" || op === "info") {
      if (l.ends <= now || l.finished) return bad("签到已结束", 410);
      if (op === "info") return out(info);
      if (
        !valid(name, 32) ||
        !number(num) ||
        !valid(token, 80) ||
        token.length < 32
      )
        return bad("请检查姓名和学号");
      if (
        people.length &&
        !people.some((r) => r.num === num && r.name === name.trim())
      )
        return bad("与教师名单不符", 403);
      const secret = await hash(token);
      const stamp = Date.now();
      const [, inserted] = await DB.batch([
        sql(
          "INSERT OR IGNORE INTO tickets SELECT id,?,? FROM lessons WHERE id=? AND ends>? AND NOT EXISTS (SELECT 1 FROM marks WHERE id=? AND num=?)",
          num,
          secret,
          id,
          stamp,
          id,
          num,
        ),
        sql(
          "INSERT OR IGNORE INTO marks SELECT id,?,?,? FROM lessons WHERE id=? AND ends>?",
          num,
          name.trim(),
          now,
          id,
          stamp,
        ),
      ]);
      if (!inserted.meta.changes)
        return bad("该学号已签到，请用原设备进入", 409);
      return out({ ts: now });
    }
    const student =
      !teacher &&
      number(num) &&
      valid(token, 80) &&
      (await sql(
        "SELECT 1 FROM tickets WHERE id=? AND num=? AND secret=?",
        id,
        num,
        await hash(token),
      ).first());
    if (!teacher && !student) return bad("请用原设备或管理链接进入", 403);
    if (teacher && op === "bank") return out(bank);
    if (teacher && op === "store" && files) return files(b);
    if (op === "slides" && teacher && now > l.ends && !l.finished) {
      await run("UPDATE lessons SET ends=? WHERE id=?", now + 300000, id);
      return out(true);
    }
    if (op !== "state" && l.finished) return bad("课堂已结束", 410);
    const events = async () =>
      (
        await all(
          "SELECT kind,uid,num,val,ts FROM events WHERE id=? ORDER BY rowid",
          id,
        )
      ).map((e) => ({ ...e, val: JSON.parse(e.val) }));
    const add = (kind, value, n = "", q = crypto.randomUUID()) =>
      run(
        "INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,?)",
        id,
        kind,
        q,
        n,
        JSON.stringify(value),
        now,
      );
    if (op === "slide") {
      if (!teacher) return bad("仅教师可以同步课件", 403);
      if (
        !Number.isInteger(b.index) ||
        b.index < 1 ||
        b.index > 999 ||
        !Number.isInteger(b.total) ||
        b.total < 1 ||
        b.total > 999
      )
        return bad();
      await add("slide", {
        index: b.index,
        total: b.total,
        title: valid(b.slideTitle, 80) ? b.slideTitle.trim() : "",
      });
      return out(true);
    }
    if (op === "pauseChat" || op === "resumeChat" || op === "hideChat") {
      if (!teacher) return bad("仅教师可以管理弹幕", 403);
      if (op === "hideChat") {
        if (!valid(uid, 64) || !(await sql("SELECT 1 FROM events WHERE id=? AND kind='chat' AND uid=?", id, uid).first()))
          return bad("找不到弹幕", 404);
        await add("hiddenChat", true, "", uid);
      } else await add("chatGate", op === "pauseChat");
      return out(true);
    }
    if (op === "chat" && valid(message, 160)) {
      const gate = await sql("SELECT val FROM events WHERE id=? AND kind='chatGate' ORDER BY rowid DESC LIMIT 1", id).first();
      if (gate?.val === "true") return bad("教师已暂停弹幕", 403);
      if (
        await sql(
          "SELECT 1 FROM events WHERE id=? AND kind='chat' AND num=? AND ts>?",
          id,
          teacher ? "" : num,
          now - 2000,
        ).first()
      )
        return bad("请稍后再发");
      await add("chat", message.trim(), teacher ? "" : num);
      return out(true);
    }
    if (teacher && op === "close") {
      await run("UPDATE lessons SET ends=min(ends,?) WHERE id=?", now, id);
      return out(true);
    }
    if (teacher && op === "finish") {
      await run("UPDATE lessons SET ends=min(ends,?) WHERE id=?", now, id);
      await run(
        "INSERT INTO rooms VALUES(?,'[]',1) ON CONFLICT(id) DO UPDATE SET finished=1",
        id,
      );
      return out(true);
    }
    const es = await events(),
      questions = es.filter((e) => e.kind === "quiz"),
      last = questions.at(-1);
    const latest = (kind) =>
      new Map(es.filter((e) => e.kind === kind).map((e) => [e.num, e.val]));
    const status = latest("status"),
      remarks = latest("remark"),
      votes = latest("pulse");
    const hands = es.filter(
      (e) =>
        e.kind === "hand" &&
        !es.some((a) => a.kind === "done" && a.uid === e.uid),
    );
    if (student && op === "pulse" && [0, 1, 2].includes(choice)) {
      await add("pulse", choice, num);
      return out(true);
    }
    if (student && op === "hand") {
      if (!hands.some((e) => e.num === num)) await add("hand", true, num);
      return out(true);
    }
    if (teacher && op === "done" && hands.some((h) => h.uid === uid)) {
      await add("done", true, "", uid);
      return out(true);
    }
    if (
      teacher &&
      op === "status" &&
      ["正常", "请假", "缺勤", "迟到", "早退", "其他"].includes(b.status) &&
      number(num)
    ) {
      await add("status", b.status, num);
      return out(true);
    }
    if (teacher && op === "remark" && number(num)) {
      await add(
        "remark",
        typeof b.remark === "string" ? b.remark.trim().slice(0, 100) : "",
        num,
      );
      return out(true);
    }
    const open =
      last &&
      (!last.val.deadline || last.val.deadline > now) &&
      !l.finished &&
      !es.some((e) => e.kind === "stop" && e.uid === last.uid);
    if (op === "answer" && student) {
      if (
        !open ||
        uid !== last.uid ||
        !Number.isInteger(choice) ||
        !last.val.options[choice]
      )
        return bad("题目已关闭或选项无效");
      return (await add("answer", choice, num, uid))
        ? out(true)
        : bad("已作答", 409);
    }
    if (teacher && op === "quiz") {
      if (
        open ||
        !valid(question, 300) ||
        !Array.isArray(options) ||
        options.length < 2 ||
        options.length > 6 ||
        !options.every((x) => valid(x, 100)) ||
        !Number.isInteger(correct) ||
        !options[correct] ||
        new Set(options).size !== options.length
      )
        return bad("请先收题，并填写 2 至 6 个不同选项和正确答案");
      const ref = bank.questions.find(
        (x) =>
          x.id === b.ref &&
          x.stem === question &&
          x.answer === correct &&
          JSON.stringify(x.options) === JSON.stringify(options),
      );
      await add("quiz", {
        question,
        options,
        correct,
        ref: ref?.id,
        explain: ref?.explain,
        deadline: [30, 60].includes(b.seconds) ? now + b.seconds * 1000 : 0,
      });
      return out(true);
    }
    if (teacher && op === "stop" && open && last.uid === uid) {
      await add("stop", true, "", uid);
      return out(true);
    }
    const rows = teacher
      ? await all(
          "SELECT num,name,ts FROM marks WHERE id=? ORDER BY ts DESC",
          id,
        )
      : [];
    for (const r of rows) {
      r.status = status.get(r.num) || "正常";
      r.remark = remarks.get(r.num) || "";
    }
    for (const r of people) {
      r.status = status.get(r.num) || "";
      r.remark = remarks.get(r.num) || "";
    }
    const calls = es.filter((e) => e.kind === "call");
    if (teacher && op === "call") {
      const eligible = rows.filter(
        (r) => r.status !== "请假" && r.status !== "缺勤",
      );
      if (!eligible.length) return bad("暂无可点名学生");
      const counts = eligible.map(
        (r) => calls.filter((c) => c.num === r.num).length,
      );
      const pool = eligible
        .filter((r, i) => counts[i] === Math.min(...counts))
        .map((r) => r.num)
        .sort();
      const seed = crypto.getRandomValues(new Uint32Array(1))[0];
      const chosen = pool[Math.floor(mulberry(seed) * pool.length)];
      const tasks = [
        "真心话 · 最想改进的课堂环节是什么？",
        "大冒险 · 用三个关键词概括今天的内容",
        "真心话 · 最容易混淆的概念是什么？",
        "大冒险 · 用一个生活场景解释系统边界",
      ];
      await add(
        "call",
        {
          seed,
          pool,
          algorithm: "Mulberry32",
          task: b.game ? tasks[seed % tasks.length] : "",
        },
        chosen,
      );
      return out(true);
    }
    if (op !== "state") return bad();
    const quizzes = questions.map((q) => {
      const closed = !open || q.uid !== last.uid;
      const responses = es.filter(
        (e) => e.kind === "answer" && e.uid === q.uid,
      );
      return {
        uid: q.uid,
        question: q.val.question,
        deadline: q.val.deadline || 0,
        ref: q.val.ref,
        explain: teacher || closed ? q.val.explain : undefined,
        options: q.val.options,
        closed,
        correct: teacher || closed ? q.val.correct : null,
        ...(teacher
          ? {
              answers: responses.map((e) => ({
                num: e.num,
                choice: e.val,
                ts: e.ts,
              })),
            }
          : { mine: responses.find((e) => e.num === num)?.val }),
      };
    });
    const hidden = new Set(es.filter(e => e.kind === "hiddenChat").map(e => e.uid));
    const chatPaused = latest("chatGate").get("") === true;
    const chat = es
      .filter((e) => e.kind === "chat" && !hidden.has(e.uid))
      .slice(-80)
      .map((e) => ({
        text: e.val,
        uid: e.uid,
        ts: e.ts,
        by: !e.num
          ? "教师"
          : teacher
            ? rows.find((r) => r.num === e.num)?.name
            : e.num === num
              ? "我"
              : "同学",
      }));
    const slide = es.filter((e) => e.kind === "slide").at(-1)?.val || null;
    if (!teacher)
      return out({
        ...info,
        chatPaused, chat,
        quizzes,
        slide,
        vote: votes.get(num),
        raised: hands.some((h) => h.num === num),
        task: calls.at(-1)?.num === num ? calls.at(-1).val.task : "",
        called: calls.at(-1)?.num === num ? calls.at(-1).ts : 0,
      });
    const cutoff = now - 60000;
    const alertMap = new Map();
    for (const e of es) {
      if (e.kind !== "chat" || e.ts < cutoff) continue;
      const key2 = e.num || "";
      const a = alertMap.get(key2) || { num: key2, count: 0, texts: new Map() };
      a.count++;
      a.texts.set(e.val, (a.texts.get(e.val) || 0) + 1);
      alertMap.set(key2, a);
    }
    const chatAlerts = [...alertMap.values()]
      .map((a) => ({
        num: a.num,
        name: a.num ? rows.find((r) => r.num === a.num)?.name || a.num : "教师",
        count: a.count,
        repeated: Math.max(0, ...a.texts.values()),
      }))
      .filter((a) => a.count >= 5 || a.repeated >= 2);
    const link = u.origin + "/?join=" + id,
      m = QR.create(link).modules;
    return out({
      ...info,
      chatPaused, chat,
      chatAlerts,
      quizzes,
      slide,
      calls,
      rows,
      roster: people,
      local: !!files,
      roomCode: id.replace("cf-", "").slice(0, 8),
      hands: hands.map((h) => ({ uid: h.uid, num: h.num, ts: h.ts })),
      pulse: [0, 1, 2].map(
        (i) => [...votes.values()].filter((v) => v === i).length,
      ),
      link,
      shortLink:
        u.protocol === "http:" && id.startsWith("cf-")
          ? u.origin + "/s/" + id.replaceAll("-", "").slice(2, 12)
          : link,
      qr: Array.from(m.data),
      size: m.size,
      started: l.started,
    });
  },
};
