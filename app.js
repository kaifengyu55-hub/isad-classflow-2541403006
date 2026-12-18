import QR from "qrcode/lib/core/qrcode.js";
import page from "./page.js";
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
const number = (x) => typeof x === "string" && /^\w[\w-]{0,31}$/.test(x);
export default {
  async fetch(req, { DB }) {
    const u = new URL(req.url),
      op = u.pathname.slice(1).replace(/^v3[/]/, "");
    if (req.method === "GET")
      return new Response(page, {
        headers: { ...headers, "Content-Type": "text/html;charset=utf-8" },
      });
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
          JSON.stringify(roster.map(({ num, name }) => ({ num, name }))),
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
    if (op === "state" && student && l.finished) return out(info);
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
    if (op === "chat" && valid(message, 160)) {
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
    const open =
      last &&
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
      await add("quiz", { question, options, correct });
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
    const calls = es.filter((e) => e.kind === "call");
    if (teacher && op === "call") {
      if (!rows.length) return bad("暂无已签到学生");
      const counts = rows.map(
        (r) => calls.filter((c) => c.num === r.num).length,
      );
      const pool = rows
        .filter((r, i) => counts[i] === Math.min(...counts))
        .map((r) => r.num)
        .sort();
      const seed = crypto.getRandomValues(new Uint32Array(1))[0],
        chosen = pool[Math.floor((seed / 4294967296) * pool.length)];
      await add("call", { seed, pool }, chosen);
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
    const chat = es
      .filter((e) => e.kind === "chat")
      .slice(-80)
      .map((e) => ({
        text: e.val,
        ts: e.ts,
        by: !e.num
          ? "教师"
          : teacher
            ? rows.find((r) => r.num === e.num)?.name
            : e.num === num
              ? "我"
              : "同学",
      }));
    if (!teacher)
      return out({
        ...info,
        chat,
        quizzes,
        called: calls.at(-1)?.num === num ? calls.at(-1).ts : 0,
      });
    const link = u.origin + "/?join=" + id,
      m = QR.create(link).modules;
    return out({
      ...info,
      chat,
      quizzes,
      calls,
      rows,
      roster: people,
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
