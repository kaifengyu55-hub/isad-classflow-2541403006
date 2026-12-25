(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (v) =>
    String(v ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const fmtTime = (t) =>
    new Date(t).toLocaleTimeString("zh-CN", { hour12: false });
  const fmtDate = (t) =>
    new Date(t).toLocaleString("zh-CN", { hour12: false });
  const randHex = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(18)), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
  const csvSafe = (val) => {
    let s = String(val ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replaceAll('"', '""')}"`;
  };
  function mulberry32(seed) {
    let a = (seed + 0x6d2b79f5) | 0;
    let z = Math.imul(a ^ (a >>> 15), a | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  }

  /* ===== 弹幕实时总结：完全相同文本超过 DUP_THRESHOLD 条即标记 ===== */
  const DUP_THRESHOLD = 5;
  function summarizeChat(chat) {
    const list = chat || [];
    const map = new Map();
    for (const c of list) {
      const key = String(c?.text ?? "").trim();
      if (!key) continue;
      const g = map.get(key) || { text: key, count: 0, last: 0 };
      g.count++;
      g.last = Math.max(g.last, c.ts || 0);
      map.set(key, g);
    }
    const groups = Array.from(map.values()).sort((a, b) => b.count - a.count || b.last - a.last);
    const repeated = groups.filter((g) => g.count > DUP_THRESHOLD);
    return {
      total: list.length,
      unique: groups.length,
      groups,
      repeated,
      dupMap: new Map(groups.filter((g) => g.count > DUP_THRESHOLD).map((g) => [g.text, g.count])),
    };
  }
  function repeatedAlertText(repeated) {
    return repeated.map((g) => `“${g.text}” 出现 ${g.count} 次`).join("；");
  }

  const ID_RE = /^\d{8,12}$/;
  const STATUS_LIST = ["正常", "请假", "缺勤", "迟到", "早退", "其他"];
  const STATUS_PILL = {
    正常: "pill-ok",
    请假: "pill-warn",
    迟到: "pill-warn",
    早退: "pill-warn",
    缺勤: "pill-danger",
    其他: "pill-muted",
    未签到: "pill-muted",
  };
  const DRAFT_QUIZZES = [
    {
      question: "在系统设计阶段，引入唯一票据与服务端摘要校验主要为了解决什么问题？",
      options: ["提升静态页面加载速度", "防止前端明文口令泄露与代签伪造", "减少浏览器缓存占用", "自动生成教学课件"],
      correct: 1,
    },
    {
      question: "过程化课堂数据归档时对学号进行脱敏和哈希别名处理，遵循的核心原则是？",
      options: ["性能最大化原则", "最小必要与隐私保护原则", "全量公开原则", "零冗余存储原则"],
      correct: 1,
    },
    {
      question: "SQLite 在单机并发 Web 场景下避免 SQLITE_BUSY 锁冲突的推荐配置是？",
      options: ["关闭事务日志", "启用 WAL 模式并设置 busy_timeout 与单写连接约束", "每次查询新建数据库文件", "禁用主键索引"],
      correct: 1,
    },
    {
      question: "需求追踪矩阵（RTM）在信息系统生命周期中的核心作用是？",
      options: ["替代单元测试代码", "建立需求、设计、实现与测试用例之间的双向可核验映射", "自动压缩前端静态资源", "生成数据库物理备份"],
      correct: 1,
    },
    {
      question: "随机点名保存 32 位随机种子（seed）与有序候选池（pool）的主要目的是？",
      options: ["加快前端动画渲染", "支持课后确定性复算，证明点名过程无人工干预", "替代学生签到流程", "隐藏被点名学生学号"],
      correct: 1,
    },
    {
      question: "数字教材通过独立命名空间脚本（embed.js）注入随堂练组件的架构优势是？",
      options: ["无需网络即可同步云端", "低耦合非侵入，不污染宿主教材页面的全局变量与原有逻辑", "绕过浏览器同源策略", "替代后端数据库存储"],
      correct: 1,
    },
  ];

  const params = new URLSearchParams(location.search);
  const roomParam = params.get("room");
  const joinParam = params.get("join");
  const isTeacher = !joinParam;
  if (!isTeacher) document.body.classList.add("student-mode");

  if (isTeacher && location.hostname === "127.0.0.1") {
    setInterval(() => {
      fetch("/classflow-alive", { cache: "no-store" }).catch(() => {});
    }, 30000);
  }

  let roomId = joinParam || roomParam || "";
  let auth = {};
  let stateData = null;
  let bankData = null;
  let bankKeyword = "";
  let activeTab = isTeacher ? "考勤" : "答题";
  let pollTimer = null;
  let failCount = 0;
  let pollPaused = false;
  let toastTimer = null;
  let importTable = null;
  let seenChats = new Set();
  let lastRenderSig = "";
  let slides = [
    { title: "第 1 页 · 课堂导入与目标", body: "明确本节核心问题，连接同一局域网 Wi-Fi 扫码签到" },
    { title: "第 2 页 · 系统边界与架构", body: "区分客户端、HTTP 网关、SQLite 存储与归档信任边界" },
    { title: "第 3 页 · 随堂测验与辨析", body: "请在手机端完成限时单选题，收题后共同复盘易错选项" },
    { title: "第 4 页 · 小结与过程归档", body: "汇总考勤、弹幕、答卷与公平点名记录，生成脱敏档案" },
  ];
  let quizData = [];
  let quizMode = true;
  let slideIdx = 0;
  let selectedLanIp = localStorage.getItem("cf_lan_ip") || "";
  let replyTarget = null;
  let flyEnabled = localStorage.getItem("cf_fly_enabled") !== "0";
  let flyInitialized = false;
  let screenSeenChats = new Set();
  let summaryFloatDismissed = false;
  let sseSource = null;
  let commentSortMode = "new";
  let countdownTicker = null;

  async function loadCourseQuiz() {
    try {
      const res = await fetch("/quiz.html", { cache: "no-store" });
      if (!res.ok) return;
      const html = await res.text();
      const m = html.match(/const\s+DATA\s*=\s*(\[[\s\S]*?\]);\s*\nconst\s+state/);
      if (!m) return;
      const data = JSON.parse(m[1]);
      if (!Array.isArray(data) || !data.length) return;
      quizData = data;
      slides = [
        {
          title: `ISAD 课程题库自测 · ${data.length} 题`,
          body: "已自动载入课程 quiz.html，按 → 逐题放映，学生端同步页码；点击选项可显示正确答案与解析",
        },
        ...data.map((q) => ({
          title: `第 ${q.no} 题 · ${q.text}`,
          quiz: q,
          body: "",
        })),
      ];
      slideIdx = 0;
      quizMode = true;
      if (!$("stage").hidden) renderSlide();
      if (activeTab === "课件" && stateData) renderSlidesTeacher($("panel"), stateData);
    } catch (_) {
      // 题库不可用时保留默认放映页
    }
  }
  let archiveStatusText = "未开启定时归档";
  let studentCache = null;

  function loadTeacherKey() {
    const hashKey = location.hash.replace(/^#/, "");
    if (/^[a-f0-9-]{36}$/.test(hashKey)) {
      localStorage.setItem("teacher", hashKey);
      return hashKey;
    }
    let k = localStorage.getItem("teacher") || "";
    if (!/^[a-f0-9-]{36}$/.test(k)) {
      k = crypto.randomUUID();
      localStorage.setItem("teacher", k);
    }
    return k;
  }

  function say(text) {
    $("msg").textContent = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      $("msg").textContent = "";
    }, 3800);
  }

  function setConn(ok, text) {
    const dot = $("connDot");
    dot.classList.toggle("err", !ok);
    $("connText").textContent = text;
  }

  async function api(op, args = {}) {
    const res = await fetch("/v3/" + op + "?r=" + randHex(), {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: roomId, ...auth, ...args }),
      signal: AbortSignal.timeout ? AbortSignal.timeout(op === "store" ? 90000 : 12000) : undefined,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(typeof data === "string" ? data : "请求失败");
    return data;
  }

  function drawQR(canvas, modules, size) {
    if (!canvas || !modules || !size) return;
    const ctx = canvas.getContext("2d");
    const pad = 2;
    const total = size + pad * 2;
    const scale = Math.max(4, Math.floor(canvas.width / total));
    canvas.width = total * scale;
    canvas.height = total * scale;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#0f172a";
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (modules[y * size + x]) {
          ctx.fillRect((x + pad) * scale, (y + pad) * scale, scale, scale);
        }
      }
    }
  }

  /* ===== 名单解析（粘贴 / CSV / TXT / JSON / XLSX / HTML或文本型 XLS） ===== */
  function splitDelimited(text) {
    return String(text || "")
      .replace(/^\uFEFF/, "")
      .split(/\r?\n/)
      .map((raw, idx) => ({ line: idx + 1, raw }))
      .filter((r) => r.raw.trim())
      .map((r) => ({
        line: r.line,
        cells: /[,，\t]/.test(r.raw)
          ? r.raw.split(/\s*[,，\t]\s*/).map((x) => x.trim())
          : r.raw.trim().split(/\s+/).map((x) => x.trim()),
      }));
  }

  function guessColumns(rows) {
    const first = (rows[0]?.cells || []).map((x) =>
      String(x || "").replace(/\s+/g, "").toLowerCase(),
    );
    const hasHeader = first.some((x) =>
      /学号|姓名|名字|专业|num|name|major|student/i.test(x),
    );
    let num = 0, name = 1, major = 2;
    if (hasHeader) {
      const find = (keys) => first.findIndex((k) => keys.some((t) => k === t || k.includes(t)));
      const n = find(["学号", "学生学号", "编号", "num", "number", "id"]);
      const nm = find(["姓名", "名字", "学生姓名", "name"]);
      const mj = find(["专业", "专业班级", "班级", "major"]);
      num = n >= 0 ? n : 0;
      name = nm >= 0 ? nm : 1;
      major = mj >= 0 ? mj : 2;
    }
    return { hasHeader, map: { num, name, major } };
  }

  function rowsFromJson(raw) {
    const arr = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.roster)
        ? raw.roster
        : Array.isArray(raw?.students)
          ? raw.students
          : null;
    if (!arr) throw new Error("JSON 名单应为数组，或包含 roster / students 数组");
    return arr.map((item, i) => {
      if (Array.isArray(item)) {
        return { line: i + 2, cells: item.map((x) => String(x ?? "").trim()) };
      }
      const o = item || {};
      return {
        line: i + 2,
        cells: [
          o.num ?? o.学号 ?? o.number ?? o.studentNo ?? o.id ?? "",
          o.name ?? o.姓名 ?? o.studentName ?? "",
          o.major ?? o.专业 ?? o.class ?? "",
        ].map((x) => String(x ?? "").trim()),
      };
    });
  }

  function readOleStream(buf, names) {
    const u8 = new Uint8Array(buf);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const u16 = (o) => dv.getUint16(o, true);
    const u32 = (o) => dv.getUint32(o, true);
    if (u8.length < 512 || u32(0) !== 0xe011cfd0 || u32(4) !== 0xe11ab1a1) {
      throw new Error("不是有效的 OLE2 .xls 文件");
    }
    const secSize = 1 << u16(30);
    const miniSize = 1 << u16(32);
    const numFat = u32(44);
    const firstDir = u32(48);
    const miniCutoff = u32(56);
    const firstMiniFat = u32(60);
    const numMiniFat = u32(64);
    const firstDifat = u32(68);
    const numDifat = u32(72);
    const readSec = (s) => u8.subarray((s + 1) * secSize, (s + 2) * secSize);
    const u32s = (bytes) => {
      const out = [];
      const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let i = 0; i + 4 <= bytes.length; i += 4) out.push(d.getUint32(i, true));
      return out;
    };
    const readChain = (table, start, getBlock) => {
      const parts = [];
      const seen = new Set();
      let s = start;
      while (s < 0xfffffffa && !seen.has(s) && s < table.length) {
        seen.add(s);
        const b = getBlock(s);
        if (b) parts.push(b);
        s = table[s];
      }
      const out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
      let off = 0;
      for (const b of parts) { out.set(b, off); off += b.length; }
      return out;
    };
    const difat = [];
    for (let i = 0; i < 109 && difat.length < numFat; i++) difat.push(u32(76 + i * 4));
    let ds = firstDifat;
    for (let n = 0; n < numDifat && ds < 0xfffffffa && difat.length < numFat; n++) {
      const arr = u32s(readSec(ds));
      for (let i = 0; i < arr.length - 1 && difat.length < numFat; i++) difat.push(arr[i]);
      ds = arr[arr.length - 1];
    }
    const fat = [];
    for (const s of difat) if (s < 0xfffffffa) fat.push(...u32s(readSec(s)));
    const dir = readChain(fat, firstDir, readSec);
    const dd = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
    let rootStart = -1;
    let stream = null;
    for (let o = 0; o + 128 <= dir.length; o += 128) {
      const nlen = dd.getUint16(o + 64, true);
      if (nlen < 2 || nlen > 64) continue;
      let name = "";
      for (let i = 0; i < nlen - 2; i += 2) name += String.fromCharCode(dd.getUint16(o + i, true));
      name = name.split("\0")[0];
      const type = dir[o + 66];
      const start = dd.getUint32(o + 116, true);
      const size = dd.getUint32(o + 120, true);
      if (type === 5) rootStart = start;
      if (type === 2 && names.includes(name)) stream = { start, size };
    }
    if (!stream) throw new Error("未找到 Workbook 数据流（可能不是 Excel .xls 文件）");
    if (stream.size >= miniCutoff) {
      return readChain(fat, stream.start, readSec).subarray(0, stream.size);
    }
    if (rootStart < 0) throw new Error("无法读取 .xls 迷你流");
    const miniFat = u32s(readChain(fat, firstMiniFat, readSec)).slice(0, numMiniFat * (secSize / 4));
    const miniBase = readChain(fat, rootStart, readSec);
    return readChain(miniFat, stream.start, (s) =>
      miniBase.subarray(s * miniSize, (s + 1) * miniSize),
    ).subarray(0, stream.size);
  }

  function readBiff8Rows(buf) {
    const wb = readOleStream(buf, ["Workbook", "Book"]);
    const dv = new DataView(wb.buffer, wb.byteOffset, wb.byteLength);
    const u16 = (o) => dv.getUint16(o, true);
    const u32 = (o) => dv.getUint32(o, true);
    const f64 = (o) => dv.getFloat64(o, true);
    const fmtNum = (v) => String(Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : "");
    const decodeRk = (rk) => {
      let v;
      if (rk & 1) v = rk >> 2;
      else {
        const b = new Uint8Array(8);
        const d = new DataView(b.buffer);
        d.setUint32(0, 0, true);
        d.setUint32(4, rk & 0xfffffffc, true);
        v = d.getFloat64(0, true);
      }
      if (rk & 2) v /= 100;
      return fmtNum(v);
    };
    const recs = [];
    for (let p = 0; p + 4 <= wb.length; ) {
      const id = u16(p), len = u16(p + 2);
      recs.push({ id, off: p + 4, len });
      p += 4 + len;
    }
    let sst = [];
    for (let i = 0; i < recs.length; i++) {
      if (recs[i].id !== 0x00fc) continue;
      const chunks = [wb.subarray(recs[i].off, recs[i].off + recs[i].len)];
      for (let j = i + 1; j < recs.length && recs[j].id === 0x003c; j++) {
        chunks.push(wb.subarray(recs[j].off, recs[j].off + recs[j].len));
      }
      let ci = 0, off = 0;
      const skipBytes = (n) => {
        while (n > 0 && ci < chunks.length) {
          if (off >= chunks[ci].length) { ci++; off = 0; continue; }
          const take = Math.min(n, chunks[ci].length - off);
          off += take; n -= take;
        }
      };
      const readByte = () => {
        if (off >= chunks[ci].length) { ci++; off = 0; }
        return chunks[ci][off++];
      };
      const readU16 = () => (readByte() | (readByte() << 8));
      readU16(); readU16();
      const unique = readU16() | (readU16() << 16);
      for (let n = 0; n < unique && ci < chunks.length; n++) {
        const cch = readU16();
        const flags = readByte();
        const high = (flags & 1) !== 0;
        if (flags & 0x02) skipBytes(readU16() | (readU16() << 16));
        if (flags & 0x04) skipBytes(readU16() * 4);
        let s = "", left = cch, curHigh = high;
        while (left > 0 && ci < chunks.length) {
          if (off >= chunks[ci].length) {
            ci++; off = 0;
            if (ci >= chunks.length) break;
            curHigh = (chunks[ci][off++] & 1) !== 0;
            continue;
          }
          const cb = curHigh ? 2 : 1;
          const take = Math.min(left, Math.floor((chunks[ci].length - off) / cb));
          for (let k = 0; k < take; k++) {
            const b = chunks[ci];
            s += String.fromCharCode(curHigh ? b[off] | (b[off + 1] << 8) : b[off]);
            off += cb;
          }
          left -= take;
        }
        sst.push(s);
      }
      break;
    }
    const grid = new Map();
    const setCell = (r, c, val) => {
      if (!grid.has(r)) grid.set(r, []);
      grid.get(r)[c] = String(val);
    };
    for (const rec of recs) {
      const o = rec.off, d = rec.len;
      if (rec.id === 0x00fd && d >= 10) {
        setCell(u16(o), u16(o + 2), sst[u32(o + 6)] ?? "");
      } else if (rec.id === 0x0204 && d >= 10) {
        const cch = u16(o + 6), hi = wb[o + 9] & 1;
        let s = "";
        for (let i = 0; i < cch; i++) s += String.fromCharCode(hi ? u16(o + 10 + i * 2) : wb[o + 10 + i]);
        setCell(u16(o), u16(o + 2), s);
      } else if (rec.id === 0x0203 && d >= 14) {
        setCell(u16(o), u16(o + 2), fmtNum(f64(o + 6)));
      } else if (rec.id === 0x027e && d >= 10) {
        setCell(u16(o), u16(o + 2), decodeRk(u32(o + 6)));
      } else if (rec.id === 0x00bd && d >= 14) {
        const r = u16(o), c0 = u16(o + 2), c1 = u16(o + d - 2);
        for (let c = c0; c <= c1 && c - c0 < 256; c++) {
          const p = o + 4 + (c - c0) * 6;
          if (p + 6 <= o + d) setCell(r, c, decodeRk(u32(p + 2)));
        }
      } else if (rec.id === 0x0006 && d >= 14 && wb[o + 6] === 0 && wb[o + 7] !== 0xff) {
        setCell(u16(o), u16(o + 2), fmtNum(f64(o + 6)));
      } else if (rec.id === 0x0205 && d >= 8) {
        setCell(u16(o), u16(o + 2), wb[o + 7] ? "TRUE" : "FALSE");
      }
    }
    const rows = [];
    for (const r of Array.from(grid.keys()).sort((a, b) => a - b)) {
      const cells = grid.get(r);
      const out = [];
      for (let c = 0; c < cells.length; c++) out.push(cells[c] ?? "");
      if (out.some((x) => x !== "")) rows.push({ line: r + 1, cells: out });
    }
    if (!rows.length) throw new Error("未能从 .xls 文件中提取到单元格数据");
    return rows;
  }

  function readXlsLike(buf) {
    const u8 = new Uint8Array(buf);
    if (u8.length >= 4 && u8[0] === 0xd0 && u8[1] === 0xcf && u8[2] === 0x11 && u8[3] === 0xe0) {
      return readBiff8Rows(buf);
    }
    const text = new TextDecoder().decode(u8);
    if (/<table[\s>]/i.test(text)) {
      const doc = new DOMParser().parseFromString(text, "text/html");
      const trs = Array.from(doc.querySelectorAll("tr"));
      return trs
        .map((tr, i) => ({
          line: i + 1,
          cells: Array.from(tr.querySelectorAll("th,td")).map((td) => (td.textContent || "").trim()),
        }))
        .filter((r) => r.cells.some(Boolean));
    }
    return splitDelimited(text);
  }

  async function readXlsxRows(buf) {
    if (typeof fflate === "undefined") throw new Error("XLSX 解析组件未加载");
    const zip = fflate.unzipSync(new Uint8Array(buf), {
      filter: (f) =>
        /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/.test(f.name),
    });
    const text = (n) => (zip[n] ? new TextDecoder().decode(zip[n]) : "");
    const xml = (s) => new DOMParser().parseFromString(s || "<x/>", "application/xml");
    const ss = Array.from(xml(text("xl/sharedStrings.xml")).getElementsByTagNameNS("*", "si")).map((si) =>
      Array.from(si.getElementsByTagNameNS("*", "t")).map((t) => t.textContent || "").join(""),
    );
    const sheetKey = Object.keys(zip).find((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k));
    if (!sheetKey) throw new Error("未找到工作表内容");
    const rows = [];
    const colIdx = (ref) => {
      const m = /^[A-Z]+/i.exec(ref || "");
      if (!m) return -1;
      return m[0].toUpperCase().split("").reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    };
    Array.from(xml(text(sheetKey)).getElementsByTagNameNS("*", "row")).forEach((tr, ri) => {
      const cells = [];
      Array.from(tr.getElementsByTagNameNS("*", "c")).forEach((c) => {
        const idx = colIdx(c.getAttribute("r"));
        const t = c.getAttribute("t");
        const vEl = c.getElementsByTagNameNS("*", "v")[0];
        const isEl = c.getElementsByTagNameNS("*", "t")[0];
        let val = "";
        if (t === "s" && vEl) val = ss[Number(vEl.textContent)] || "";
        else if (t === "inlineStr" && isEl) val = isEl.textContent || "";
        else if (vEl) val = vEl.textContent || "";
        if (idx >= 0) cells[idx] = val.trim();
      });
      if (cells.some(Boolean)) rows.push({ line: ri + 1, cells: cells.map((x) => x || "") });
    });
    return rows;
  }

  async function readPptxSlides(buf) {
    if (typeof fflate === "undefined") throw new Error("PPTX 解压组件未加载");
    const zip = fflate.unzipSync(new Uint8Array(buf));
    const slideRels = Object.keys(zip)
      .filter((k) => /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(k))
      .sort((a, b) => Number(/\d+/.exec(a)[0]) - Number(/\d+/.exec(b)[0]));
    if (!slideRels.length) throw new Error("未识别到 PPTX 幻灯片页面");
    const out = [];
    for (let i = 0; i < slideRels.length; i++) {
      const xml = new TextDecoder().decode(zip[slideRels[i]]);
      const imgs = Array.from(xml.matchAll(/Target="\.\.\/media\/([^"]+)"/gi)).map((m) => "ppt/media/" + m[1]);
      if (imgs.length !== 1 || !zip[imgs[0]]) {
        throw new Error(`第 ${i + 1} 页需恰好包含 1 张幻灯片图片（建议将课件导出为图片型 PPTX 或直接上传多张图片）`);
      }
      const ext = imgs[0].split(".").pop().toLowerCase();
      const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
      const url = URL.createObjectURL(new Blob([zip[imgs[0]]], { type: mime }));
      out.push({ title: `第 ${i + 1} 页`, img: url });
    }
    return out;
  }

  function validateRosterTable(tbl) {
    if (!tbl || !tbl.rows.length) return { valid: [], errors: [], defaultedMajor: 0 };
    const start = tbl.hasHeader ? 1 : 0;
    const seen = new Set();
    const valid = [];
    const errors = [];
    let defaultedMajor = 0;
    for (let i = start; i < tbl.rows.length; i++) {
      const r = tbl.rows[i];
      const num = String(r.cells[tbl.map.num] ?? "").trim().toUpperCase();
      const name = String(r.cells[tbl.map.name] ?? "").trim();
      const majorRaw = String(r.cells[tbl.map.major] ?? "").trim();
      if (!ID_RE.test(num)) {
        errors.push({ line: r.line, reason: `学号格式非法（需 8-12 位数字）：${num || "空"}` });
        continue;
      }
      if (!name) {
        errors.push({ line: r.line, reason: "姓名为空" });
        continue;
      }
      if (seen.has(num)) {
        errors.push({ line: r.line, reason: `重复学号：${num}` });
        continue;
      }
      seen.add(num);
      if (!majorRaw) defaultedMajor++;
      valid.push({
        line: r.line,
        num,
        name,
        major: majorRaw || "未填写",
        majorDefaulted: !majorRaw,
      });
    }
    return { valid, errors, defaultedMajor };
  }

  function renderImportPreview() {
    const box = $("importPreview");
    if (!box) return;
    if (!importTable || !importTable.rows.length) {
      box.innerHTML = "";
      return;
    }
    const maxCols = Math.max(3, ...importTable.rows.map((r) => r.cells.length));
    const colOpts = (sel) =>
      Array.from({ length: maxCols }, (_, i) => {
        const sample = importTable.rows[0]?.cells[i] || `列 ${i + 1}`;
        return `<option value="${i}" ${i === sel ? "selected" : ""}>列 ${i + 1}（${esc(sample.slice(0, 12))}）</option>`;
      }).join("");
    const res = validateRosterTable(importTable);
    const errRows = res.errors
      .slice(0, 10)
      .map((e) => `<tr class="row-err"><td>第 ${e.line} 行</td><td colspan="3">${esc(e.reason)}</td></tr>`)
      .join("");
    const okRows = res.valid
      .slice(0, 8)
      .map(
        (v) =>
          `<tr><td>第 ${v.line} 行</td><td>${esc(v.num)}</td><td>${esc(v.name)}</td><td>${esc(v.major)}${v.majorDefaulted ? ' <span class="pill pill-warn">未填写缺省</span>' : ""}</td></tr>`,
      )
      .join("");
    box.innerHTML = `
      <div class="alert alert-info">
        <span>导入汇总：成功 <strong>${res.valid.length}</strong> 行 / 跳过 <strong>${res.errors.length}</strong> 行（专业未填写 ${res.defaultedMajor} 人）· 创建后应到 <strong>${res.valid.length}</strong> 人</span>
        <label style="display:inline-flex;align-items:center;gap:6px;margin:0;font-weight:500">
          <input type="checkbox" id="chkHasHeader" style="width:auto;margin:0" ${importTable.hasHeader ? "checked" : ""}> 首行为表头
        </label>
      </div>
      <div class="two-col" style="grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">
        <label>学号列<select id="mapNum">${colOpts(importTable.map.num)}</select></label>
        <label>姓名列<select id="mapName">${colOpts(importTable.map.name)}</select></label>
        <label>专业列<select id="mapMajor">${colOpts(importTable.map.major)}</select></label>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>行号</th><th>学号</th><th>姓名</th><th>专业</th></tr></thead>
          <tbody>${errRows}${okRows}</tbody>
        </table>
      </div>
    `;
    $("chkHasHeader").onchange = (e) => { importTable.hasHeader = e.target.checked; renderImportPreview(); };
    $("mapNum").onchange = (e) => { importTable.map.num = Number(e.target.value); renderImportPreview(); };
    $("mapName").onchange = (e) => { importTable.map.name = Number(e.target.value); renderImportPreview(); };
    $("mapMajor").onchange = (e) => { importTable.map.major = Number(e.target.value); renderImportPreview(); };
  }

  /* ===== 导航 ===== */
  const teacherTabs = [
    { id: "考勤", label: "考勤与名单" },
    { id: "弹幕", label: "弹幕与管理" },
    { id: "评论", label: "评论区" },
    { id: "测验", label: "随堂测验" },
    { id: "抢答", label: "抢答与积分" },
    { id: "点名", label: "点名与举手" },
    { id: "题库", label: "教材与题库" },
    { id: "课件", label: "课件与 PPT" },
    { id: "归档", label: "学情与归档" },
  ];
  const studentTabs = [
    { id: "答题", label: "随堂答题" },
    { id: "抢答", label: "抢答" },
    { id: "弹幕", label: "弹幕" },
    { id: "评论", label: "评论区" },
    { id: "积分", label: "积分榜" },
    { id: "脉搏", label: "脉搏" },
    { id: "错题", label: "错题本" },
  ];

  function renderNav() {
    const side = $("sideNav");
    const mobile = $("mobileTabs");
    if (!roomId) {
      side.innerHTML = `<button type="button" class="nav-item active">全部课堂</button>`;
      $("btnQuickBack").hidden = true;
      mobile.innerHTML = "";
      return;
    }
    const list = isTeacher ? teacherTabs : studentTabs;
    const countFor = (tid) => {
      if (!stateData) return "";
      if (tid === "考勤") return stateData.rows?.length || 0;
      if (tid === "弹幕") return stateData.chat?.length || 0;
      if (tid === "评论") return stateData.comments?.length || 0;
      if (tid === "测验" || tid === "答题") return stateData.quizzes?.length || 0;
      if (tid === "点名") return stateData.hands?.length ? `✋${stateData.hands.length}` : (stateData.calls?.length || 0);
      if (tid === "抢答") return stateData.buzz?.open ? "LIVE" : (stateData.leaderboard?.length || "");
      if (tid === "积分") return stateData.myScore ?? "";
      return "";
    };
    side.innerHTML = list
      .map((t) => {
        const c = countFor(t.id);
        const pulseCls = t.id === "点名" && isTeacher && (stateData?.hands?.length || 0) > 0 ? " alert-pulse" : "";
        return `<button type="button" class="nav-item ${activeTab === t.id ? "active" : ""}" data-tab="${t.id}"><span>${t.label}</span>${c !== "" ? `<span class="nav-count${pulseCls}">${c}</span>` : ""}</button>`;
      })
      .join("");
    mobile.innerHTML = list
      .map((t) => `<button type="button" class="btn btn-sm ${activeTab === t.id ? "btn-primary" : ""}" data-tab="${t.id}">${t.label}</button>`)
      .join("");
    $("btnQuickBack").hidden = !isTeacher;
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.onclick = () => {
        activeTab = btn.dataset.tab;
        lastRenderSig = "";
        renderRoom();
      };
    });
  }

  /* ===== 教师首页 ===== */
  async function renderHome() {
    stopPoll();
    roomId = "";
    stateData = null;
    flyInitialized = false;
    screenSeenChats = new Set();
    if ($("liveSummaryFloat")) $("liveSummaryFloat").hidden = true;
    if ($("liveFlyLayer")) $("liveFlyLayer").innerHTML = "";
    $("home").hidden = false;
    $("room").hidden = true;
    $("pageTitle").textContent = "全部课堂";
    $("pageSub").textContent = "Go 单二进制 + SQLite WAL · 局域网免安装教学工作台";
    $("roleBadge").textContent = "教师工作台";
    $("topbarActions").innerHTML = `
      <button type="button" class="btn btn-sm" id="btnCopyAdminKey">复制管理凭据链接</button>
      <button type="button" class="btn btn-soft btn-sm" id="btnTopTextbook">教材嵌入演示 ↗</button>
    `;
    $("btnTopTextbook").onclick = () => window.open("/textbook/ch01", "_blank", "noopener");
    $("btnCopyAdminKey").onclick = () => {
      const url = `${location.origin}/#${auth.key}`;
      navigator.clipboard?.writeText(url).then(
        () => say("已复制教师管理链接（含 #key 密钥，请勿投屏或发给学生）"),
        () => say(url),
      );
    };
    renderNav();

    const courses = await api("courses").catch(() => []);
    const renderCourseItems = (kw = "") => {
      const q = kw.trim().toLowerCase();
      const filtered = courses.filter(
        (c) => !q || c.title.toLowerCase().includes(q) || c.id.toLowerCase().includes(q) || fmtDate(c.started).includes(q),
      );
      if (!filtered.length) return `<div class="empty-state">暂无匹配课堂，可在右侧新建课堂。</div>`;
      return filtered
        .map((c) => {
          const ended = c.finished || c.ends <= Date.now();
          return `<button type="button" class="course-item" data-open="${esc(c.id)}">
            <div>
              <strong>${esc(c.title)}</strong>
              <small>${fmtDate(c.started)} · 课堂码 ${esc(c.id.replace("cf-", "").slice(0, 8))}</small>
            </div>
            <span class="pill ${ended ? "pill-muted" : "pill-ok"}">${ended ? "已结束" : "进行中"}</span>
          </button>`;
        })
        .join("");
    };

    $("home").innerHTML = `
      <div class="banner">
        <div>
          <h2>知堂教学工作台 · Go 单二进制版</h2>
          <p>扫码签到、公平点名、弹幕互动、随堂测验、教材嵌入与 7 文件脱敏归档——零外部运行时，双击即用。</p>
        </div>
        <span class="banner-tag">Go + SQLite · 现代工作台 UI</span>
      </div>
      <div class="tunnel-warn-red" role="alert">
        ⚠️ 重要提示：本地开公网穿透时，教师电脑本身需要能连上互联网并访问 Cloudflare（完全断网时只能用局域网或热点模式）。
      </div>
      <div class="home-grid">
        <div class="card">
          <div class="card-head">
            <h2>历史课堂</h2>
            <span class="pill pill-brand">${courses.length} 堂课</span>
          </div>
          <input id="courseSearch" placeholder="按课程名、日期或课堂码搜索…" style="margin-top:0">
          <div id="courseListBox">${renderCourseItems()}</div>
          <p class="small" style="margin-top:10px">安全边界说明：教师身份由浏览器随机 UUID 凭据标识，服务端仅存 SHA-256 摘要，局域网 HTTP 请仅在可信 Wi-Fi 使用虚构或测试数据。</p>
        </div>
        <form class="card" id="createForm">
          <div class="card-head"><h2>新建课堂</h2></div>
          <label>课程名称<input id="fTitle" maxlength="50" required placeholder="例如：信息系统分析与设计 第15周"></label>
          <label>签到有效时长<select id="fMinutes">
            <option value="2">2 分钟</option>
            <option value="5">5 分钟</option>
            <option value="10" selected>10 分钟</option>
            <option value="15">15 分钟</option>
            <option value="30">30 分钟</option>
            <option value="60">60 分钟</option>
          </select></label>
          <label>导入名单（可选 · 粘贴 CSV / TSV / 空格分隔）
            <textarea id="fRoster" rows="4" placeholder="202500010001,张三,信息资源管理&#10;202500010002,李四,"></textarea>
          </label>
          <label>或上传名单文件（CSV / TXT / JSON / XLSX / XLS）
            <input id="fFile" type="file" accept=".csv,.txt,.json,.xlsx,.xls">
          </label>
          <div id="importPreview"></div>
          <div class="row" style="margin-top:12px">
            <button type="submit" class="btn btn-primary" id="btnSubmitCreate" style="flex:1">创建并发起签到</button>
            <button type="button" class="btn btn-soft" id="btnCreateAndCast">一键开课并放映</button>
          </div>
        </form>
      </div>
    `;

    const bindOpenButtons = () => {
      document.querySelectorAll("[data-open]").forEach((btn) => {
        btn.onclick = () => {
          roomId = btn.dataset.open;
          activeTab = "考勤";
          lastRenderSig = "";
          enterRoom();
        };
      });
    };
    bindOpenButtons();

    $("courseSearch").oninput = (e) => {
      $("courseListBox").innerHTML = renderCourseItems(e.target.value);
      bindOpenButtons();
    };

    $("fRoster").oninput = () => {
      const txt = $("fRoster").value.trim();
      if (!txt) {
        importTable = null;
        renderImportPreview();
        return;
      }
      const rows = splitDelimited(txt);
      const g = guessColumns(rows);
      importTable = { rows, hasHeader: g.hasHeader, map: g.map };
      renderImportPreview();
    };

    $("fFile").onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      importTable = null;
      $("importPreview").innerHTML = "";
      try {
        let rows;
        if (/\.json$/i.test(file.name)) {
          rows = rowsFromJson(JSON.parse(await file.text()));
          importTable = { rows, hasHeader: false, map: { num: 0, name: 1, major: 2 } };
        } else if (/\.xlsx$/i.test(file.name)) {
          rows = await readXlsxRows(await file.arrayBuffer());
          const g = guessColumns(rows);
          importTable = { rows, hasHeader: g.hasHeader, map: g.map };
        } else if (/\.xls$/i.test(file.name)) {
          rows = readXlsLike(await file.arrayBuffer());
          const g = guessColumns(rows);
          importTable = { rows, hasHeader: g.hasHeader, map: g.map };
        } else {
          rows = splitDelimited(await file.text());
          const g = guessColumns(rows);
          importTable = { rows, hasHeader: g.hasHeader, map: g.map };
        }
        renderImportPreview();
        say(`已解析 ${file.name}`);
      } catch (err) {
        importTable = null;
        $("importPreview").innerHTML = `<div class="alert alert-danger">名单文件解析失败：${esc(err.message || "未知错误")}。请改存为 CSV / TXT 或 .xlsx 后重新选择。</div>`;
        say(err.message || "文件解析失败");
      }
    };

    let autoCast = false;
    $("btnCreateAndCast").onclick = () => {
      if (!$("fTitle").value.trim()) $("fTitle").value = "信息系统分析与设计 随堂课";
      autoCast = true;
      $("createForm").requestSubmit($("btnSubmitCreate"));
    };

    $("createForm").onsubmit = async (e) => {
      e.preventDefault();
      const title = $("fTitle").value.trim();
      const minutes = Number($("fMinutes").value);
      if (!importTable && $("fRoster").value.trim()) {
        const rows = splitDelimited($("fRoster").value);
        const g = guessColumns(rows);
        importTable = { rows, hasHeader: g.hasHeader, map: g.map };
        renderImportPreview();
      }
      if ($("fFile").files?.length && !importTable) {
        say("名单文件尚未解析完成，请稍候或重新选择");
        return;
      }
      if (importTable?.rows.length && !validateRosterTable(importTable).valid.length) {
        say("名单未解析出有效行（学号须为 8-12 位数字且姓名非空），请检查列映射与导入汇总");
        return;
      }
      const roster = importTable
        ? validateRosterTable(importTable).valid.map(({ num, name, major }) => ({ num, name, major }))
        : [];
      try {
        const res = await api("create", { title, minutes, roster });
        importTable = null;
        roomId = res.id;
        activeTab = "考勤";
        lastRenderSig = "";
        say(roster.length ? `创建成功，已导入 ${roster.length} 名学生` : "创建成功");
        await enterRoom();
        if (autoCast) {
          autoCast = false;
          openStage();
        }
      } catch (err) {
        autoCast = false;
        say(err.message);
      }
    };
  }

  /* ===== 学生签到页 ===== */
  async function renderStudentJoin() {
    $("home").hidden = false;
    $("room").hidden = true;
    $("roleBadge").textContent = "学生端";
    $("topbarActions").innerHTML = "";
    renderNav();

    const savedTicket = JSON.parse(localStorage.getItem("cf_student_" + roomId) || "null");
    const savedProfile = JSON.parse(localStorage.getItem("cf_profile") || "null");
    let info;
    try {
      info = await api("info");
    } catch (err) {
      if (savedTicket?.num && savedTicket?.token) {
        auth = { num: savedTicket.num, token: savedTicket.token };
        try {
          stateData = await api("state");
          studentCache = savedTicket;
          await enterRoom();
          return;
        } catch {
          auth = {};
        }
      }
      $("pageTitle").textContent = "无法加入课堂";
      $("home").innerHTML = `<div class="card"><div class="alert alert-danger">${esc(err.message)}</div><p class="muted">请联系教师重新开启签到或确认二维码是否最新。</p></div>`;
      return;
    }
    $("pageTitle").textContent = info.title;
    $("pageSub").textContent = "输入姓名与 8–12 位学号完成本设备签到";

    if (savedTicket && savedTicket.num && savedTicket.token) {
      auth = { num: savedTicket.num, token: savedTicket.token };
      try {
        stateData = await api("state");
        studentCache = savedTicket;
        await enterRoom();
        return;
      } catch {
        auth = {};
      }
    }

    $("home").innerHTML = `
      <form class="card" id="joinForm" style="max-width:480px;margin:20px auto">
        <div class="card-head">
          <h2>扫码签到</h2>
          <span class="pill pill-ok">进行中</span>
        </div>
        <p class="muted">签到截止：${fmtDate(info.ends)}</p>
        <label>姓名<input id="sName" maxlength="32" required value="${esc(savedProfile?.name || "")}" placeholder="请输入真实姓名"></label>
        <label>学号（8–12 位数字）<input id="sNum" required pattern="\\d{8,12}" value="${esc(savedProfile?.num || "")}" placeholder="例如：202500010001"></label>
        <label style="display:flex;align-items:center;gap:8px;font-weight:500">
          <input type="checkbox" id="sRemember" style="width:auto;margin:0" checked> 记住我（下次扫码自动签到进入）
        </label>
        <button type="submit" class="btn btn-primary btn-wide" id="btnJoinSubmit" style="margin-top:10px">立即签到进入课堂</button>
      </form>
    `;
    $("joinForm").onsubmit = async (e) => {
      e.preventDefault();
      const name = $("sName").value.trim();
      const num = $("sNum").value.trim().toUpperCase();
      const token = randHex() + randHex();
      try {
        await api("join", { name, num, token });
        auth = { num, token };
        studentCache = { name, num, token };
        localStorage.setItem("cf_student_" + roomId, JSON.stringify(studentCache));
        if ($("sRemember").checked) {
          localStorage.setItem("cf_profile", JSON.stringify({ name, num }));
        } else {
          localStorage.removeItem("cf_profile");
        }
        say("签到成功");
        await enterRoom();
      } catch (err) {
        say(err.message);
      }
    };
    if (savedProfile?.name && savedProfile?.num) {
      $("joinForm").requestSubmit($("btnJoinSubmit"));
    }
  }

  /* ===== 课堂主循环 ===== */
  function startSSE() {
    stopSSE();
    if (typeof EventSource === "undefined" || !roomId) return;
    try {
      sseSource = new EventSource("/v3/stream?id=" + encodeURIComponent(roomId));
      sseSource.addEventListener("update", () => {
        if (!document.hidden && !pollPaused) pullState(false);
      });
    } catch {
      sseSource = null;
    }
  }

  function stopSSE() {
    if (sseSource) {
      sseSource.close();
      sseSource = null;
    }
  }

  async function enterRoom() {
    $("home").hidden = true;
    $("room").hidden = false;
    $("formArea").innerHTML = "";
    renderNav();
    await pullState(true);
    startPoll();
    startSSE();
  }

  function startPoll() {
    stopPoll();
    pollPaused = false;
    pollTimer = setInterval(() => {
      if (!document.hidden && !pollPaused) pullState(false);
    }, 2000);
  }

  function stopPoll() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    stopSSE();
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && roomId) {
      if (pollPaused) {
        failCount = 0;
        pollPaused = false;
        startPoll();
      }
      pullState(false);
    }
  });

  async function pullState(force) {
    if (!roomId) return;
    try {
      const next = await api("state", isTeacher && selectedLanIp ? { lanIp: selectedLanIp } : {});
      failCount = 0;
      setConn(true, "已同步 " + fmtTime(Date.now()));
      stateData = next;
      const sig = JSON.stringify({
        tab: activeTab,
        fin: next.finished,
        ends: next.ends,
        link: next.link,
        tun: next.tunnel ? `${next.tunnel.active}|${next.tunnel.starting}|${next.tunnel.url}|${next.tunnel.error}` : "",
        chat: next.chat?.map((x) => x.uid + (x.pinned ? "p" : "")),
        hl: next.chatHighlights?.length,
        mw: next.mutedWords?.length,
        cm: next.comments?.map((x) => x.uid + (x.pinned ? "p" : "") + (x.likes || 0)),
        tm: next.timer,
        bz: next.buzz,
        pr: next.praises?.length ?? next.myPraises?.length,
        lb: next.leaderboard?.map((x) => x.totalScore),
        rows: next.rows?.map((r) => r.num + r.status + r.remark),
        q: next.quizzes?.map((x) => x.uid + (x.closed ? "c" : "o") + (x.answers?.length ?? x.mine ?? "")),
        c: next.calls?.length,
        p: next.pulse,
        v: next.vote,
        h: next.hands?.length ?? next.raised,
        s: next.slide,
        cp: next.chatPaused,
        al: next.chatAlerts?.length,
      });
      if (force || sig !== lastRenderSig) {
        lastRenderSig = sig;
        renderRoom();
      }
      spawnScreenFlyDanmaku(next.chat || []);
      if (isTeacher) renderLiveSummaryFloat(next);
      if ($("wallDialog").open) updateWall();
    } catch (err) {
      failCount++;
      setConn(false, "同步异常");
      if (failCount >= 3) {
        pollPaused = true;
        stopPoll();
        $("notice").innerHTML = `<div class="alert alert-danger"><span>同步已暂停：连续 ${failCount} 次请求失败，已停止空转（${esc(err.message)}）</span><button type="button" class="btn btn-sm" id="btnRetryPoll">点此重试</button></div>`;
        const rb = $("btnRetryPoll");
        if (rb) rb.onclick = () => { failCount = 0; $("notice").innerHTML = ""; startPoll(); pullState(true); };
      }
    }
  }

  function renderRoom() {
    const d = stateData;
    if (!d) return;
    const signClosed = d.finished || d.ends <= d.now;
    $("pageTitle").textContent = d.title;
    $("pageSub").textContent = d.finished
      ? "课堂已结束（仅只读查看与导出归档）"
      : isTeacher
        ? `课堂码 ${d.roomCode || ""} · ${signClosed ? "签到已截止" : "签到截止 " + fmtTime(d.ends)}`
        : `${studentCache?.name || ""} · ${auth.num || ""}`;

    if (isTeacher) {
      $("topbarActions").innerHTML = `
        <button type="button" class="btn btn-sm ${flyEnabled ? "btn-accent" : ""}" id="btnToggleFly">屏幕弹幕：${flyEnabled ? "开" : "关"}</button>
        <button type="button" class="btn btn-sm" id="btnShowQR">投屏二维码</button>
        <button type="button" class="btn btn-sm" id="btnOpenWall">弹幕墙</button>
        <button type="button" class="btn btn-sm btn-soft" id="btnOpenStage">放映课件</button>
        ${d.finished ? "" : `<button type="button" class="btn btn-sm btn-danger" id="btnFinish">结束课堂</button>`}
      `;
      $("btnToggleFly").onclick = () => {
        flyEnabled = !flyEnabled;
        localStorage.setItem("cf_fly_enabled", flyEnabled ? "1" : "0");
        if (!flyEnabled && $("liveFlyLayer")) $("liveFlyLayer").innerHTML = "";
        say(flyEnabled ? "已开启屏幕横向弹幕" : "已关闭屏幕横向弹幕");
        renderRoom();
      };
      $("btnShowQR").onclick = () => {
        drawQR($("largeQR"), d.qr, d.size);
        $("qrHelp").textContent = d.link || "";
        $("qrShort").textContent = d.shortLink || d.roomCode || "";
        $("qrDialog").showModal();
      };
      $("btnOpenWall").onclick = () => {
        $("wallTitle").textContent = d.title + " · 互动弹幕墙";
        seenChats = new Set();
        $("wallLane").innerHTML = "";
        $("wallDialog").showModal();
        updateWall();
      };
      $("btnOpenStage").onclick = openStage;
      const finBtn = $("btnFinish");
      if (finBtn) {
        finBtn.onclick = async () => {
          if (!confirm("结束课堂将停止签到、作答与讨论，确定结束？")) return;
          try { await api("finish"); say("课堂已结束"); pullState(true); } catch (e) { say(e.message); }
        };
      }
    } else {
      $("topbarActions").innerHTML = d.slide
        ? `<span class="pill pill-brand">老师正在讲：第 ${d.slide.index} / ${d.slide.total} 页${d.slide.title ? " · " + esc(d.slide.title) : ""}</span>`
        : "";
    }

    const notices = [];
    if (isTeacher && d.hands?.length) {
      const handNames = d.hands.map((h) => d.rows?.find((r) => r.num === h.num)?.name || h.num).join("、");
      notices.push(`<div class="alert hand-alert-banner"><span><span class="bell-anim">✋</span> <strong>有 ${d.hands.length} 位同学正在举手提问：</strong>${esc(handNames)}</span><button type="button" class="btn btn-sm btn-danger" id="btnGoHands">立即处理</button></div>`);
    }
    if (isTeacher && d.chatHighlights?.length) {
      notices.push(`<div class="alert alert-warn"><span><strong>重点高频弹幕提醒（出现 ≥3 次）：</strong>${d.chatHighlights.map((h) => `“${esc(h.text)}” (${h.count} 次)`).join("；")}</span></div>`);
    }
    if (isTeacher && d.chatAlerts?.length) {
      notices.push(`<div class="alert alert-warn"><span>异常发言预警：${d.chatAlerts.map((a) => `${esc(a.name)}（近1分钟 ${a.count} 条 / 相同重复 ${a.repeated} 次）`).join("、")}</span></div>`);
    }
    const chatSummary = summarizeChat(d.chat || []);
    if (isTeacher && chatSummary.repeated.length) {
      notices.push(`<div class="alert alert-danger"><span><strong>重复弹幕提醒（超过 ${DUP_THRESHOLD} 条）：</strong>${esc(repeatedAlertText(chatSummary.repeated))}</span></div>`);
    }
    if (isTeacher) {
      const p = d.pulse || [0, 0, 0];
      const pTotal = p[0] + p[1] + p[2];
      if (pTotal > 0 && (p[1] + p[2]) / pTotal >= 0.35) {
        notices.push(`<div class="alert alert-warn"><span>听课节奏预警：${Math.round(((p[1] + p[2]) / pTotal) * 100)}% 反馈「稍快 / 需重讲」，建议放慢节奏或发起随堂测。</span></div>`);
      }
    }
    if (d.timer && d.timer.ends > Date.now()) {
      notices.push(`<div class="alert alert-info"><span><strong>⏱ ${esc(d.timer.label || "课堂倒计时")}：</strong><span id="liveCountdown" class="timer-pill">--:--</span></span>${isTeacher && !d.finished ? `<button type="button" class="btn btn-sm btn-danger" id="btnStopTimer">停止计时</button>` : ""}</div>`);
    }
    if (!isTeacher && d.myPraises?.length) {
      const lp = d.myPraises[d.myPraises.length - 1];
      notices.push(`<div class="alert praise-banner"><span><strong>收到老师表扬！</strong> +${lp.points} 分 · ${esc(lp.reason)}（累计获表扬 ${d.myPraises.length} 次）</span></div>`);
    }
    if (!isTeacher && d.buzz?.open && !d.buzz?.myGrabbed) {
      notices.push(`<div class="alert alert-info"><span><strong>抢答进行中：</strong>${esc(d.buzz.title)}</span><button type="button" class="btn btn-sm btn-accent" id="btnGoBuzz">去抢答</button></div>`);
    }
    if (!isTeacher && d.called) {
      notices.push(`<div class="alert alert-info"><span><strong>你被点名选中！</strong> ${esc(d.task || "请配合教师回答当前问题")}</span></div>`);
    }
    if (!pollPaused) $("notice").innerHTML = notices.join("");
    if (countdownTicker) { clearInterval(countdownTicker); countdownTicker = null; }
    if (d.timer && d.timer.ends > Date.now()) {
      const tick = () => {
        const el = $("liveCountdown");
        if (!el) return;
        const left = Math.max(0, Math.ceil((d.timer.ends - Date.now()) / 1000));
        const mm = String(Math.floor(left / 60)).padStart(2, "0");
        const ss = String(left % 60).padStart(2, "0");
        el.textContent = left > 0 ? `${mm}:${ss}` : "时间到";
      };
      tick();
      countdownTicker = setInterval(tick, 1000);
    }
    if ($("btnStopTimer")) $("btnStopTimer").onclick = async () => { try { await api("timer", { action: "stop" }); pullState(true); } catch (e) { say(e.message); } };
    if ($("btnGoHands")) $("btnGoHands").onclick = () => { activeTab = "点名"; lastRenderSig = ""; renderRoom(); };
    if ($("btnGoBuzz")) $("btnGoBuzz").onclick = () => { activeTab = "抢答"; lastRenderSig = ""; renderRoom(); };

    if (isTeacher) {
      const reg = d.roster?.length || d.rows?.length || 0;
      const present = (d.rows || []).filter((r) => r.status !== "请假" && r.status !== "缺勤").length;
      const rate = reg ? Math.round((present / reg) * 100) : 0;
      let totalAns = 0, totalOk = 0;
      (d.quizzes || []).forEach((q) => {
        (q.answers || []).forEach((a) => {
          totalAns++;
          if (a.choice === q.correct) totalOk++;
        });
      });
      const acc = totalAns ? Math.round((totalOk / totalAns) * 100) + "%" : "—";
      $("kpiGrid").innerHTML = `
        <div class="kpi-card"><div class="kpi-label">到课 / 应到</div><div class="kpi-val">${present} / ${reg}</div><div class="kpi-hint">出勤率 ${rate}%${!d.roster?.length ? " · 未导入名单" : ""}</div></div>
        <div class="kpi-card"><div class="kpi-label">互动弹幕</div><div class="kpi-val">${d.chat?.length || 0}</div><div class="kpi-hint">${d.chatPaused ? "已暂停发言" : "实时开放中"}</div></div>
        <div class="kpi-card"><div class="kpi-label">随堂正确率</div><div class="kpi-val">${acc}</div><div class="kpi-hint">累计作答 ${totalAns} 人次</div></div>
        <div class="kpi-card"><div class="kpi-label">待答举手</div><div class="kpi-val">${d.hands?.length || 0}</div><div class="kpi-hint">公平点名 ${d.calls?.length || 0} 次</div></div>
      `;
    } else {
      const answered = (d.quizzes || []).filter((q) => q.mine != null).length;
      $("kpiGrid").innerHTML = `
        <div class="kpi-card"><div class="kpi-label">随堂作答</div><div class="kpi-val">${answered} / ${d.quizzes?.length || 0}</div><div class="kpi-hint">一题一次</div></div>
        <div class="kpi-card"><div class="kpi-label">课堂弹幕</div><div class="kpi-val">${d.chat?.length || 0}</div><div class="kpi-hint">${d.chatPaused ? "教师已暂停" : "2 秒限频开放"}</div></div>
      `;
    }

    renderNav();
    const panel = $("panel");
    if (isTeacher) {
      if (activeTab === "考勤") renderAttendance(panel, d);
      else if (activeTab === "弹幕") renderChatPanel(panel, d);
      else if (activeTab === "评论") renderCommentsPanel(panel, d);
      else if (activeTab === "测验") renderQuizTeacher(panel, d);
      else if (activeTab === "抢答") renderBuzzAndLeaderboardTeacher(panel, d);
      else if (activeTab === "题库") renderBankTeacher(panel, d);
      else if (activeTab === "点名") renderCallTeacher(panel, d);
      else if (activeTab === "课件") renderSlidesTeacher(panel, d);
      else if (activeTab === "归档") renderArchiveTeacher(panel, d);
    } else {
      if (activeTab === "答题") renderQuizStudent(panel, d);
      else if (activeTab === "抢答") renderBuzzStudent(panel, d);
      else if (activeTab === "弹幕") renderChatPanel(panel, d);
      else if (activeTab === "评论") renderCommentsPanel(panel, d);
      else if (activeTab === "积分") renderLeaderboardPanel(panel, d);
      else if (activeTab === "脉搏") renderPulseStudent(panel, d);
      else if (activeTab === "错题") renderWrongBookStudent(panel, d);
    }
  }

  async function praiseStudent(num, name, defaultReason = "课堂积极互动") {
    if (!num) return;
    const reason = prompt(`表扬 ${name || num}（默认 +1 分，请输入表扬理由）：`, defaultReason);
    if (reason === null) return;
    try {
      await api("praise", { num, reason: reason.trim() || defaultReason, points: 1 });
      say(`已表扬 ${name || num}（+1 分）`);
      pullState(true);
    } catch (e) {
      say(e.message);
    }
  }

  function renderAttendance(panel, d) {
    const rows = d.rows || [];
    const signedSet = new Set(rows.map((r) => r.num));
    const unsigned = (d.roster || []).filter((r) => !signedSet.has(r.num));
    const signExpired = !d.finished && d.ends <= d.now;
    const listHtml = rows.length
      ? rows
          .map(
            (r) => `<tr>
              <td><strong>${esc(r.name)}</strong></td>
              <td>${esc(r.num)}</td>
              <td><span class="pill ${STATUS_PILL[r.status] || "pill-muted"}">${esc(r.status)}</span></td>
              <td><select data-status="${esc(r.num)}" ${d.finished ? "disabled" : ""}>${STATUS_LIST.map((s) => `<option ${r.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></td>
              <td><input data-remark="${esc(r.num)}" maxlength="100" value="${esc(r.remark || "")}" placeholder="备注（失焦保存）" ${d.finished ? "disabled" : ""}></td>
              <td>${d.finished ? "" : `<button type="button" class="btn btn-sm btn-praise" data-praise="${esc(r.num)}" data-pname="${esc(r.name)}">表扬+1</button>`}</td>
            </tr>`,
          )
          .join("")
      : `<tr><td colspan="6" class="empty-state">暂无学生签到，请点击右侧「放大投屏」展示二维码。</td></tr>`;

    panel.innerHTML = `
      <div class="home-grid">
        <div class="card">
          <div class="card-head">
            <h2>已签到（${rows.length} 人）${unsigned.length ? ` · 未签到 ${unsigned.length} 人` : ""}</h2>
            <div class="row">
              ${!d.finished && !signExpired ? `<button type="button" class="btn btn-sm" id="btnCloseSign">截止签到</button>` : ""}
              ${signExpired ? `<button type="button" class="btn btn-sm btn-soft" id="btnReopenSign">重开签到 5 分钟</button>` : ""}
            </div>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>姓名</th><th>学号</th><th>状态</th><th>调整考勤</th><th>备注</th><th>激励</th></tr></thead>
              <tbody>${listHtml}</tbody>
            </table>
          </div>
          ${
            unsigned.length
              ? `<details style="margin-top:12px"><summary class="small" style="cursor:pointer">查看未签到名单（${unsigned.length} 人）</summary><p class="small" style="margin-top:8px">${unsigned.map((u) => `${esc(u.name)}(${esc(u.num)})`).join("、")}</p></details>`
              : ""
          }
          ${
            d.finished
              ? ""
              : `<details id="rosterImportBox" style="margin-top:12px">
            <summary class="small" style="cursor:pointer">导入 / 更新名单（应到人数 = 名单总人数）</summary>
            <div style="margin-top:10px;text-align:left">
              <label>粘贴名单（学号 姓名 专业，逗号 / 制表符 / 空格分隔）
                <textarea id="classRosterText" rows="4" placeholder="202500010001,张三,信息资源管理&#10;202500010002,李四,"></textarea>
              </label>
              <label>或上传名单文件（CSV / TXT / JSON / XLSX / XLS）
                <input id="classRosterFile" type="file" accept=".csv,.txt,.json,.xlsx,.xls">
              </label>
              <div id="classRosterPreview"></div>
              <div class="row" style="margin-top:8px">
                <button type="button" class="btn btn-primary btn-sm" id="btnApplyRoster">保存名单并更新应到人数</button>
              </div>
            </div>
          </details>`
          }
        </div>
        <div class="card" style="text-align:center">
          <h2>学生扫码入班</h2>
          <p class="muted">短地址：<strong>${esc(d.shortLink || "")}</strong></p>
          <canvas id="miniQR" class="qr-preview" width="220" height="220"></canvas>
          ${
            d.local
              ? `<div style="text-align:left;margin-top:12px;padding:10px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface-alt)">
                   <div class="row between" style="margin-bottom:6px">
                     <strong style="font-size:13px">公网穿透（4G/5G 可连）</strong>
                     <span class="pill ${d.tunnel?.active ? "pill-ok" : d.tunnel?.starting ? "pill-warn" : "pill-muted"}">${d.tunnel?.active ? "已开启" : d.tunnel?.starting ? "连接中…" : "未开启"}</span>
                   </div>
                   <div class="row">
                     ${
                       d.tunnel?.active || d.tunnel?.starting
                         ? `<button type="button" class="btn btn-sm btn-danger" id="btnTunnelStop">关闭公网穿透</button>`
                         : `<button type="button" class="btn btn-sm btn-accent" id="btnTunnelStart" ${d.tunnel?.available ? "" : "disabled"}>一键开启公网穿透</button>`
                     }
                   </div>
                   ${d.tunnel?.url ? `<p class="small" style="margin-top:6px;word-break:break-all;color:var(--ok)">公网入口：${esc(d.tunnel.url)}</p>` : ""}
                   ${d.tunnel?.error ? `<p class="small" style="margin-top:6px;color:var(--danger)">${esc(d.tunnel.error)}</p>` : ""}
                   <p class="tunnel-warn-red" style="margin:8px 0 0;font-size:12px;padding:7px 9px">本地开公网穿透时，教师电脑本身需要能连上互联网并访问 Cloudflare（完全断网时只能用局域网或热点模式）</p>
                 </div>`
              : ""
          }
          ${
            (d.lanCandidates || []).length
              ? `<div style="text-align:left;margin-top:10px">
                   <label>切换局域网网卡（实时更新二维码）
                     <select id="lanSelect" style="margin-bottom:6px">
                       <option value="">自动（开启穿透时优先公网）</option>
                       ${(d.lanCandidates || []).map((c) => `<option value="${esc(c.ip)}" ${selectedLanIp === c.ip ? "selected" : ""}>${esc(c.name)} (${esc(c.ip)})</option>`).join("")}
                     </select>
                   </label>
                 </div>`
              : ""
          }
          <div class="row" style="justify-content:center;margin-top:8px">
            <button type="button" class="btn btn-primary btn-sm" id="btnMiniCast">放大投屏</button>
            <button type="button" class="btn btn-sm" id="btnCopyJoin">复制学生链接</button>
            <button type="button" class="btn btn-sm btn-soft" id="btnCopyPPTQuick">复制 PPT 外链</button>
          </div>
          <p class="small" style="margin-top:10px;word-break:break-all">${esc(d.link || "")}</p>
          <details style="margin-top:10px;text-align:left">
            <summary class="small" style="cursor:pointer;color:var(--accent)">手机扫不到 / 打不开？点此排查</summary>
            <p class="small" style="margin-top:6px">1. 校园网常开启 AP 隔离（电脑 <code>10.x</code> 与手机无法互访），请开启电脑「移动热点」或让电脑连手机热点后重新扫码；<br>2. 若 Windows 首次弹窗请允许「专用网络」访问，或以管理员运行 <code>Start-Go.cmd</code> 放行防火墙。</p>
          </details>
        </div>
      </div>
    `;
    drawQR($("miniQR"), d.qr, d.size);
    if ($("btnTunnelStart")) {
      $("btnTunnelStart").onclick = async () => {
        try {
          await api("tunnel", { action: "start" });
          selectedLanIp = "";
          localStorage.setItem("cf_lan_ip", "");
          say("正在连接 Cloudflare 公网穿透，请稍候几秒…");
          pullState(true);
        } catch (e) { say(e.message); }
      };
    }
    if ($("btnTunnelStop")) {
      $("btnTunnelStop").onclick = async () => {
        try {
          await api("tunnel", { action: "stop" });
          say("已关闭公网穿透，切回局域网模式");
          pullState(true);
        } catch (e) { say(e.message); }
      };
    }
    if ($("lanSelect")) {
      $("lanSelect").onchange = (e) => {
        selectedLanIp = e.target.value;
        localStorage.setItem("cf_lan_ip", selectedLanIp);
        pullState(true);
      };
    }
    panel.querySelectorAll("[data-praise]").forEach((btn) => {
      btn.onclick = () => praiseStudent(btn.dataset.praise, btn.dataset.pname);
    });
    $("btnMiniCast").onclick = () => $("btnShowQR")?.click();
    $("btnCopyJoin").onclick = () => navigator.clipboard?.writeText(d.link || "").then(() => say("已复制学生入班链接"), () => say("复制失败"));
    $("btnCopyPPTQuick").onclick = () => {
      const pptUrl = `${location.origin}/?room=${encodeURIComponent(roomId)}#${auth.key}`;
      navigator.clipboard?.writeText(pptUrl).then(() => say("已复制 PPT 外链面板地址"), () => say(pptUrl));
    };
    const cs = $("btnCloseSign");
    if (cs) cs.onclick = async () => { try { await api("close"); say("已截止签到"); pullState(true); } catch (e) { say(e.message); } };
    const ro = $("btnReopenSign");
    if (ro) ro.onclick = async () => { try { await api("slides"); say("已重新开放签到 5 分钟"); pullState(true); } catch (e) { say(e.message); } };
    if ($("classRosterText")) {
      let classRosterTable = null;
      const renderClassRosterPreview = () => {
        const box = $("classRosterPreview");
        if (!box) return;
        if (!classRosterTable || !classRosterTable.rows.length) { box.innerHTML = ""; return; }
        const res = validateRosterTable(classRosterTable);
        box.innerHTML = `<div class="alert alert-info"><span>有效 <strong>${res.valid.length}</strong> 行 / 跳过 <strong>${res.errors.length}</strong> 行 · 保存后应到 <strong>${res.valid.length}</strong> 人</span></div>`;
      };
      const parseClassRoster = (txt) => {
        const rows = splitDelimited(txt);
        const g = guessColumns(rows);
        classRosterTable = { rows, hasHeader: g.hasHeader, map: g.map };
        renderClassRosterPreview();
      };
      $("classRosterText").oninput = (e) => parseClassRoster(e.target.value.trim());
      $("classRosterFile").onchange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        classRosterTable = null;
        $("classRosterPreview").innerHTML = "";
        try {
          let rows;
          if (/\.json$/i.test(file.name)) {
            rows = rowsFromJson(JSON.parse(await file.text()));
            classRosterTable = { rows, hasHeader: false, map: { num: 0, name: 1, major: 2 } };
          } else {
            if (/\.xlsx$/i.test(file.name)) rows = await readXlsxRows(await file.arrayBuffer());
            else if (/\.xls$/i.test(file.name)) rows = readXlsLike(await file.arrayBuffer());
            else rows = splitDelimited(await file.text());
            const g = guessColumns(rows);
            classRosterTable = { rows, hasHeader: g.hasHeader, map: g.map };
          }
          $("classRosterText").value = rows.map((r) => r.cells.join(",")).join("\n");
          renderClassRosterPreview();
          say(`已解析 ${file.name}`);
        } catch (err) {
          classRosterTable = null;
          $("classRosterPreview").innerHTML = `<div class="alert alert-danger">名单文件解析失败：${esc(err.message || "未知错误")}。请改存为 CSV / TXT 或 .xlsx 后重新选择。</div>`;
          say(err.message || "文件解析失败");
        }
      };
      $("btnApplyRoster").onclick = async () => {
        if (!classRosterTable) return say("请先粘贴或上传名单");
        const res = validateRosterTable(classRosterTable);
        if (!res.valid.length) return say("名单未解析出有效行（学号须为 8-12 位数字且姓名非空）");
        try {
          const out = await api("roster", { roster: res.valid.map(({ num, name, major }) => ({ num, name, major })) });
          say(`名单已保存，应到 ${out.count ?? res.valid.length} 人`);
          pullState(true);
        } catch (err) {
          say(err.message);
        }
      };
    }
    panel.querySelectorAll("[data-status]").forEach((el) => {
      el.onchange = async () => {
        try { await api("status", { num: el.dataset.status, status: el.value }); say("考勤状态已更新"); pullState(true); } catch (e) { say(e.message); }
      };
    });
    panel.querySelectorAll("[data-remark]").forEach((el) => {
      el.onchange = async () => {
        try { await api("remark", { num: el.dataset.remark, remark: el.value }); say("备注已保存"); } catch (e) { say(e.message); }
      };
    });
  }

  function renderChatPanel(panel, d) {
    const summary = summarizeChat(d.chat || []);
    const dupMap = summary.dupMap;
    const hlSet = new Set((d.chatHighlights || []).map((h) => h.text));
    const items = (d.chat || [])
      .slice()
      .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.ts - a.ts)
      .map((c) => {
        const key = String(c.text ?? "").trim();
        const dup = dupMap.get(key) || 0;
        const isHl = hlSet.has(key);
        const cls = c.pinned ? "chat-pinned" : isHl || dup ? "chat-highlight" : "";
        return `<div class="chat-item ${cls}">
          <div>
            <strong>${esc(c.by)}</strong> <span class="small">${fmtTime(c.ts)}</span>
            ${c.pinned ? `<span class="pin-badge">重点置顶</span>` : ""}
            ${isHl ? `<span class="highlight-badge">重点高频 ×${c.freq || dup}</span>` : dup ? `<span class="dup-flag">重复 ×${dup}</span>` : ""}
            <p>${esc(c.text)}</p>
          </div>
          ${
            isTeacher && !d.finished
              ? `<div class="row">
                   ${c.num ? `<button type="button" class="btn btn-sm btn-praise" data-chat-praise="${esc(c.num)}" data-pname="${esc(c.by)}">表扬</button>` : ""}
                   <button type="button" class="btn btn-sm" data-pin-chat="${esc(c.uid)}">${c.pinned ? "取消重点" : "标为重点"}</button>
                   <button type="button" class="btn btn-sm btn-ghost" data-hide="${esc(c.uid)}">隐藏</button>
                 </div>`
              : ""
          }
        </div>`;
      })
      .join("");
    const topGroups = summary.groups.slice(0, 8);
    const maxCount = topGroups[0]?.count || 1;
    const summaryRows = topGroups.length
      ? topGroups
          .map((g) => {
            const isDup = g.count >= 3;
            return `<div class="summary-row${isDup ? " is-dup" : ""}">
              <span class="summary-bar" style="width:${Math.max(6, Math.round((g.count / maxCount) * 100))}%"></span>
              <span class="summary-text">${isDup ? "★ 重点：" : ""}${esc(g.text)}</span>
              <span class="summary-count">×${g.count}</span>
            </div>`;
          })
          .join("")
      : `<div class="empty-state" style="padding:14px">暂无弹幕数据</div>`;
    const mutedHtml = (d.mutedWords || [])
      .map((w) => `<span class="muted-chip">${esc(w)} <button type="button" data-unmute="${esc(w)}" title="移除屏蔽词">×</button></span>`)
      .join(" ");
    const wordMap = new Map();
    const stopWords = new Set(["这个", "那个", "什么", "老师", "同学", "可以", "没有", "就是", "还是", "觉得", "一下", "我们"]);
    (d.chat || []).concat(d.comments || []).forEach((item) => {
      const txt = String(item.text || "").trim();
      if (!txt) return;
      if (txt.length <= 8) {
        wordMap.set(txt, (wordMap.get(txt) || 0) + 1);
      } else {
        (txt.match(/[\u4e00-\u9fa5]{2,5}|[A-Za-z0-9]{2,12}/g) || []).forEach((w) => {
          if (!stopWords.has(w)) wordMap.set(w, (wordMap.get(w) || 0) + 1);
        });
      }
    });
    const wordCloud = Array.from(wordMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 16);
    const maxWc = wordCloud[0]?.[1] || 1;
    const wcHtml = wordCloud.length
      ? `<div class="word-cloud">${wordCloud.map(([w, c]) => {
          const sz = Math.round(12 + (c / maxWc) * 9);
          return `<span class="wc-tag" style="font-size:${sz}px">${esc(w)} <small>×${c}</small></span>`;
        }).join("")}</div>`
      : "";
    panel.innerHTML = `
      <div class="card chat-summary-card" style="margin-bottom:14px">
        <div class="card-head">
          <h2>高频重点弹幕汇总 & 课堂词云</h2>
          <span class="pill ${d.chatHighlights?.length || summary.repeated.length ? "pill-warn" : "pill-ok"}">共 ${summary.total} 条 · 去重 ${summary.unique} 条</span>
        </div>
        ${
          d.chatHighlights?.length
            ? `<div class="alert alert-warn"><span><strong>反复出现内容已标为重点：</strong>${d.chatHighlights.map((h) => `“${esc(h.text)}” (${h.count} 次)`).join("；")}</span></div>`
            : `<p class="small muted" style="margin:0 0 10px">当相同观点弹幕出现 ≥3 次时，系统自动标为「重点高频」提醒老师。</p>`
        }
        <div class="chat-summary-list">${summaryRows}</div>
        ${wcHtml ? `<div style="margin-top:12px;border-top:1px solid var(--border);padding-top:8px"><span class="small">课堂热词词云：</span>${wcHtml}</div>` : ""}
      </div>
      <div class="card">
        <div class="card-head">
          <h2>弹幕管理与实时流（${d.chat?.length || 0}）</h2>
          ${
            isTeacher && !d.finished
              ? `<div class="row">
                   <button type="button" class="btn btn-sm" id="btnToggleChat">${d.chatPaused ? "恢复发言" : "暂停发言"}</button>
                   <button type="button" class="btn btn-sm btn-danger" id="btnClearChat">清屏</button>
                   <button type="button" class="btn btn-sm btn-soft" id="btnWallFromTab">打开弹幕墙</button>
                 </div>`
              : ""
          }
        </div>
        ${
          isTeacher && !d.finished
            ? `<form id="muteForm" class="row" style="margin-bottom:12px">
                 <input id="muteInput" maxlength="30" placeholder="添加课堂屏蔽关键词（如：刷屏词）" style="flex:1;margin:0">
                 <button type="submit" class="btn btn-sm">添加屏蔽词</button>
               </form>
               ${mutedHtml ? `<div class="row" style="margin-bottom:12px"><span class="small">当前屏蔽词：</span>${mutedHtml}</div>` : ""}`
            : ""
        }
        ${
          d.finished
            ? ""
            : `<form id="chatForm" class="row" style="margin-bottom:14px">
                 <input id="chatInput" maxlength="160" placeholder="${d.chatPaused && !isTeacher ? "教师已暂停学生发言" : "发送观点或提问（最多 160 字）"}" style="flex:1;margin:0" ${d.chatPaused && !isTeacher ? "disabled" : ""}>
                 <button type="submit" class="btn btn-primary" ${d.chatPaused && !isTeacher ? "disabled" : ""}>发送</button>
               </form>`
        }
        <div class="chat-log">${items || `<div class="empty-state">还没有弹幕，来发第一条观点吧。</div>`}</div>
      </div>
    `;
    const cf = $("chatForm");
    if (cf) {
      cf.onsubmit = async (e) => {
        e.preventDefault();
        const message = $("chatInput").value.trim();
        if (!message) return;
        try { await api("chat", { message }); $("chatInput").value = ""; pullState(true); } catch (err) { say(err.message); }
      };
    }
    const mf = $("muteForm");
    if (mf) {
      mf.onsubmit = async (e) => {
        e.preventDefault();
        const word = $("muteInput").value.trim();
        if (!word) return;
        try { await api("muteWord", { word }); $("muteInput").value = ""; say("已添加屏蔽词"); pullState(true); } catch (err) { say(err.message); }
      };
    }
    panel.querySelectorAll("[data-unmute]").forEach((btn) => {
      btn.onclick = async () => { try { await api("unmuteWord", { word: btn.dataset.unmute }); pullState(true); } catch (e) { say(e.message); } };
    });
    const tg = $("btnToggleChat");
    if (tg) tg.onclick = async () => { try { await api(d.chatPaused ? "resumeChat" : "pauseChat"); pullState(true); } catch (e) { say(e.message); } };
    const cl = $("btnClearChat");
    if (cl) cl.onclick = async () => {
      if (!confirm("确定清空当前屏幕弹幕视图？（归档仍会保留完整审计记录）")) return;
      try { await api("clearChat"); say("已清屏"); pullState(true); } catch (e) { say(e.message); }
    };
    const wf = $("btnWallFromTab");
    if (wf) wf.onclick = () => $("btnOpenWall")?.click();
    panel.querySelectorAll("[data-pin-chat]").forEach((btn) => {
      btn.onclick = async () => { try { await api("pinChat", { uid: btn.dataset.pinChat }); pullState(true); } catch (e) { say(e.message); } };
    });
    panel.querySelectorAll("[data-chat-praise]").forEach((btn) => {
      btn.onclick = () => praiseStudent(btn.dataset.chatPraise, btn.dataset.pname, "优质弹幕发言");
    });
    panel.querySelectorAll("[data-hide]").forEach((btn) => {
      btn.onclick = async () => { try { await api("hideChat", { uid: btn.dataset.hide }); say("已从视图隐藏（归档仍保留审计记录）"); pullState(true); } catch (e) { say(e.message); } };
    });
  }

  function renderQuizTeacher(panel, d) {
    const quizzes = d.quizzes || [];
    const last = quizzes[quizzes.length - 1];
    const hasOpen = last && !last.closed;
    const statsHtml = quizzes
      .slice()
      .reverse()
      .map((q, idxRev) => {
        const qNo = quizzes.length - idxRev;
        const ans = q.answers || [];
        const total = ans.length;
        const okCount = ans.filter((a) => a.choice === q.correct).length;
        const acc = total ? Math.round((okCount / total) * 100) + "%" : "暂无作答（空状态）";
        const bars = q.options
          .map((opt, i) => {
            const cnt = ans.filter((a) => a.choice === i).length;
            const pct = total ? Math.round((cnt / total) * 100) : 0;
            return `<div>
              <div class="row between"><span class="small">${String.fromCharCode(65 + i)}. ${esc(opt)} ${i === q.correct ? '<span class="pill pill-ok">正确答案</span>' : ""}</span><span class="small">${cnt} 人 (${pct}%)</span></div>
              <div class="bar-track"><div class="bar-fill ${i === q.correct ? "ok" : ""}" style="width:${pct}%"></div></div>
            </div>`;
          })
          .join("");
        return `<div class="card">
          <div class="card-head">
            <h3>第 ${qNo} 题 · ${esc(q.question)}</h3>
            <span class="pill ${q.closed ? "pill-muted" : "pill-ok"}">${q.closed ? "已收题" : "作答中"}</span>
          </div>
          <p class="muted">已作答 ${total} 人 · 正确率 ${acc}</p>
          ${bars}
          <div class="row" style="margin-top:8px">
            ${!q.closed && !d.finished ? `<button type="button" class="btn btn-sm btn-danger" data-stop="${esc(q.uid)}">收题并公布答案</button>` : ""}
            <button type="button" class="btn btn-sm" data-csv="${esc(q.uid)}">导出逐题统计 CSV</button>
          </div>
        </div>`;
      })
      .join("");

    panel.innerHTML = `
      <div class="home-grid">
        <div>${statsHtml || `<div class="card empty-state">尚未发布随堂测验，可在右侧手动出题、填入预设草稿或前往「教材与题库」一键推送。</div>`}</div>
        <form class="card" id="quizForm">
          <div class="card-head">
            <h2>发布单选题</h2>
            <button type="button" class="btn btn-sm btn-soft" id="btnQuick30" ${hasOpen || d.finished ? "disabled" : ""}>30 秒题库快答</button>
          </div>
          <label>题干<textarea id="qStem" rows="3" maxlength="300" required placeholder="输入题目内容" ${hasOpen || d.finished ? "disabled" : ""}></textarea></label>
          <label>选项（每行一个，2–6 个不同选项）<textarea id="qOpts" rows="4" required placeholder="选项 A&#10;选项 B&#10;选项 C&#10;选项 D" ${hasOpen || d.finished ? "disabled" : ""}></textarea></label>
          <div class="two-col">
            <label>正确答案序号（1–6）<input id="qCorrect" type="number" min="1" max="6" value="1" ${hasOpen || d.finished ? "disabled" : ""}></label>
            <label>限时<select id="qSec" ${hasOpen || d.finished ? "disabled" : ""}><option value="0">不限时</option><option value="30">30 秒</option><option value="60">60 秒</option></select></label>
          </div>
          <input type="hidden" id="qRef" value="0">
          <button type="submit" class="btn btn-primary btn-wide" ${hasOpen || d.finished ? "disabled" : ""}>${hasOpen ? "请先收题再发新题" : "立即发布题目"}</button>
          <div class="row" style="margin-top:12px">
            <button type="button" class="btn btn-sm" id="btnDraftQuiz" ${hasOpen || d.finished ? "disabled" : ""}>填入预设题目草稿（本地模板）</button>
          </div>
        </form>
      </div>
    `;

    $("btnQuick30").onclick = async () => {
      try {
        if (!bankData) bankData = await api("bank");
        const q = bankData.questions[Math.floor(Math.random() * bankData.questions.length)];
        await api("quiz", { question: q.stem, options: q.options, correct: q.answer, seconds: 30, ref: q.id });
        say(`已推送题库第 ${q.id} 题（限时 30 秒）`);
        pullState(true);
      } catch (e) { say(e.message); }
    };
    $("btnDraftQuiz").onclick = () => {
      const dq = DRAFT_QUIZZES[Math.floor(Math.random() * DRAFT_QUIZZES.length)];
      $("qStem").value = dq.question;
      $("qOpts").value = dq.options.join("\n");
      $("qCorrect").value = dq.correct + 1;
      $("qRef").value = "0";
      say("已填入本地预设题目草稿（未调用外部 AI，可修改后发布）");
    };
    $("quizForm").onsubmit = async (e) => {
      e.preventDefault();
      const question = $("qStem").value.trim();
      const options = $("qOpts").value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      const correct = Number($("qCorrect").value) - 1;
      const seconds = Number($("qSec").value);
      const ref = Number($("qRef").value) || 0;
      try { await api("quiz", { question, options, correct, seconds, ref }); say("题目已发布"); pullState(true); } catch (err) { say(err.message); }
    };
    panel.querySelectorAll("[data-stop]").forEach((btn) => {
      btn.onclick = async () => { try { await api("stop", { uid: btn.dataset.stop }); say("已收题并向学生端公布答案"); pullState(true); } catch (e) { say(e.message); } };
    });
    panel.querySelectorAll("[data-csv]").forEach((btn) => {
      btn.onclick = () => {
        const qIdx = quizzes.findIndex((x) => x.uid === btn.dataset.csv);
        const q = quizzes[qIdx];
        if (!q) return;
        const total = (q.answers || []).length;
        const okCount = (q.answers || []).filter((a) => a.choice === q.correct).length;
        const acc = total ? Math.round((okCount / total) * 100) + "%" : "0%";
        const rows = [["题号", "选项", "内容", "人数", "占比", "总作答人数", "正确率"]];
        q.options.forEach((opt, i) => {
          const cnt = (q.answers || []).filter((a) => a.choice === i).length;
          const pct = total ? Math.round((cnt / total) * 100) + "%" : "0%";
          rows.push([qIdx + 1, String.fromCharCode(65 + i), csvSafe(opt), cnt, pct, total, acc]);
        });
        const blob = new Blob(["\uFEFF" + rows.map((r) => r.join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `quiz-${qIdx + 1}-stats.csv`;
        a.click();
      };
    });
  }

  async function renderBankTeacher(panel, d) {
    if (!bankData) {
      panel.innerHTML = `<div class="card empty-state">正在加载内置 100 道课程真题与 12 章数字教材目录…</div>`;
      try {
        bankData = await api("bank");
      } catch (e) {
        panel.innerHTML = `<div class="card"><div class="alert alert-danger">${esc(e.message)}</div></div>`;
        return;
      }
    }
    const last = (d.quizzes || [])[d.quizzes.length - 1];
    const hasOpen = last && !last.closed;
    const kw = bankKeyword.trim().toLowerCase();
    const list = bankData.questions.filter(
      (q) => !kw || String(q.id) === kw || q.stem.toLowerCase().includes(kw) || q.category.toLowerCase().includes(kw),
    );

    panel.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2>数字教材 12 章节直达 & 本地随堂练嵌入页</h2>
          <span class="pill pill-brand">方向 4</span>
        </div>
        <div class="two-col">
          ${bankData.chapters
            .map(
              (ch) => `<div class="chat-item">
                <div><strong>${esc(ch.title)}</strong><p class="small">编码：${esc(ch.code)}</p></div>
                <div class="row">
                  <a class="btn btn-sm btn-soft" href="/textbook/${encodeURIComponent(ch.code)}" target="_blank" rel="noopener">本地嵌入页</a>
                  <a class="btn btn-sm" href="${esc(ch.url)}" target="_blank" rel="noopener">在线原教材 ↗</a>
                </div>
              </div>`,
            )
            .join("")}
        </div>
      </div>
      <div class="card">
        <div class="card-head">
          <h2>《信息系统分析与设计》内置题库（${list.length} / ${bankData.questions.length} 题）</h2>
        </div>
        <input id="bankSearch" value="${esc(bankKeyword)}" placeholder="按题号、关键词或分类（信息系统分析与设计 / 智能体）检索…">
        <div>
          ${list
            .slice(0, 30)
            .map(
              (q) => `<div class="chat-item" style="margin-bottom:8px">
                <div>
                  <strong>#${q.id} [${esc(q.category)}]</strong> ${esc(q.stem)}
                  <p class="small">${q.options.map((o, i) => `${String.fromCharCode(65 + i)}. ${esc(o)}`).join(" ｜ ")}</p>
                </div>
                <button type="button" class="btn btn-sm btn-primary" data-push-q="${q.id}" ${hasOpen || d.finished ? "disabled" : ""}>发布 60 秒</button>
              </div>`,
            )
            .join("")}
        </div>
      </div>
    `;
    $("bankSearch").oninput = (e) => {
      bankKeyword = e.target.value;
      renderBankTeacher(panel, d);
    };
    panel.querySelectorAll("[data-push-q]").forEach((btn) => {
      btn.onclick = async () => {
        const q = bankData.questions.find((x) => x.id === Number(btn.dataset.pushQ));
        if (!q) return;
        try {
          await api("quiz", { question: q.stem, options: q.options, correct: q.answer, seconds: 60, ref: q.id });
          say(`已发布题库 #${q.id}（限时 60 秒）`);
          activeTab = "测验";
          pullState(true);
        } catch (e) { say(e.message); }
      };
    });
  }

  function renderQuizStudent(panel, d) {
    const quizzes = d.quizzes || [];
    if (!quizzes.length) {
      panel.innerHTML = `<div class="card empty-state">教师尚未发布随堂题目，请保持页面开启等待推送。</div>`;
      return;
    }
    panel.innerHTML = quizzes
      .slice()
      .reverse()
      .map((q) => {
        const answered = q.mine != null;
        const opts = q.options
          .map((opt, i) => {
            let cls = "opt-btn";
            if (q.closed || answered) {
              if (q.correct != null && i === q.correct) cls += " ok";
              else if (answered && i === q.mine && q.correct != null && i !== q.correct) cls += " bad";
            }
            return `<button type="button" class="${cls}" data-ans-q="${esc(q.uid)}" data-ans-i="${i}" ${q.closed || answered ? "disabled" : ""}>${String.fromCharCode(65 + i)}. ${esc(opt)}</button>`;
          })
          .join("");
        const fb =
          q.closed && q.correct != null
            ? `<div class="alert alert-info" style="margin-top:8px"><span>正确答案：${String.fromCharCode(65 + q.correct)}${q.explain ? " · " + esc(q.explain) : ""}</span></div>`
            : answered
              ? `<p class="muted">已提交选项 ${String.fromCharCode(65 + q.mine)}（收题后揭晓标准答案）</p>`
              : "";
        return `<div class="card">
          <div class="card-head"><h3>${esc(q.question)}</h3><span class="pill ${q.closed ? "pill-muted" : "pill-ok"}">${q.closed ? "已收题" : "作答中"}</span></div>
          ${opts}${fb}
        </div>`;
      })
      .join("");
    panel.querySelectorAll("[data-ans-q]").forEach((btn) => {
      btn.onclick = async () => {
        try {
          await api("answer", { uid: btn.dataset.ansQ, choice: Number(btn.dataset.ansI) });
          say("作答已提交");
          pullState(true);
        } catch (e) { say(e.message); }
      };
    });
  }

  function renderWrongBookStudent(panel, d) {
    const closed = (d.quizzes || []).filter((q) => q.closed && q.correct != null);
    const answered = closed.filter((q) => q.mine != null);
    const right = answered.filter((q) => q.mine === q.correct);
    const wrong = closed.filter((q) => q.mine != null && q.mine !== q.correct);

    panel.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2>个人学情与错题本</h2>
          <button type="button" class="btn btn-sm" id="btnMyCSV">导出个人脱敏成绩单 CSV</button>
        </div>
        <p class="muted">已揭晓 ${closed.length} 题 · 已答 ${answered.length} 题 · 答对 ${right.length} 题 · 错题 ${wrong.length} 题</p>
        ${
          wrong.length
            ? wrong
                .map(
                  (q) => `<div class="chat-item" style="margin-bottom:8px"><div>
                    <strong>${esc(q.question)}</strong>
                    <p class="small">你的选择：${String.fromCharCode(65 + q.mine)} ｜ 正确答案：${String.fromCharCode(65 + q.correct)}</p>
                    ${q.explain ? `<p class="small">解析：${esc(q.explain)}</p>` : ""}
                  </div></div>`,
                )
                .join("")
            : `<div class="empty-state">目前没有答错的已收题题目，继续保持！</div>`
        }
      </div>
    `;
    $("btnMyCSV").onclick = () => {
      const maskId = auth.num && auth.num.length >= 8 ? auth.num.slice(0, 2) + "****" + auth.num.slice(-2) : "****";
      const rows = [["学号(脱敏)", "题干", "我的选项", "正确答案", "结果"]];
      closed.forEach((q) => {
        const my = q.mine != null ? String.fromCharCode(65 + q.mine) : "未答";
        const ok = String.fromCharCode(65 + q.correct);
        rows.push([maskId, csvSafe(q.question), my, ok, q.mine === q.correct ? "正确" : "错误/未答"]);
      });
      const blob = new Blob(["\uFEFF" + rows.map((r) => r.join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "my-report.csv";
      a.click();
    };
  }

  function renderCallTeacher(panel, d) {
    const calls = d.calls || [];
    const nameOf = (num) => d.rows?.find((r) => r.num === num)?.name || num;
    const hands = d.hands || [];
    const pulse = d.pulse || [0, 0, 0];
    panel.innerHTML = `
      <div class="two-col">
        <div class="card">
          <div class="card-head">
            <h2>Mulberry32 公平点名与种子复核</h2>
            <div class="row">
              <button type="button" class="btn btn-primary btn-sm" id="btnCallOne" ${d.finished ? "disabled" : ""}>随机点名</button>
              <button type="button" class="btn btn-soft btn-sm" id="btnCallGame" ${d.finished ? "disabled" : ""}>破冰抽卡</button>
            </div>
          </div>
          <p class="muted">仅从已签到且非「请假 / 缺勤」的学生中按历史被点最少次数构建升序候选池，当场复算随机种子。</p>
          ${
            calls
              .slice()
              .reverse()
              .map((c) => {
                const pool = c.val?.pool || [];
                const seed = c.val?.seed >>> 0;
                const expected = pool.length ? pool[Math.floor(mulberry32(seed) * pool.length)] : "";
                const verified = expected === c.num;
                return `<div class="chat-item" style="margin-bottom:8px">
                  <div>
                    <strong>${esc(nameOf(c.num))}</strong> <span class="small">(${esc(c.num)})</span>
                    <p class="small">种子 ${seed} · 候选池 ${pool.length} 人 · ${esc(c.val?.task || "常规课堂提问")}</p>
                  </div>
                  <span class="pill ${verified ? "pill-ok" : "pill-danger"}">${verified ? "复核通过" : "复核异常"}</span>
                </div>`;
              })
              .join("") || `<div class="empty-state">暂无点名记录</div>`
          }
        </div>
        <div class="card">
          <div class="card-head">
            <h2><span class="${hands.length ? "bell-anim" : ""}">✋</span> 举手排队 (${hands.length}) & 听课脉搏</h2>
          </div>
          <p class="muted">跟得上 ${pulse[0]} 人 · 稍快 ${pulse[1]} 人 · 需重讲 ${pulse[2]} 人</p>
          ${
            hands.length
              ? hands
                  .map(
                    (h) => `<div class="chat-item hand-alert-banner" style="margin-bottom:8px">
                      <span><strong>${esc(nameOf(h.num))}</strong> (${esc(h.num)}) · ${fmtTime(h.ts)}</span>
                      <div class="row">
                        <button type="button" class="btn btn-sm btn-praise" data-hand-praise="${esc(h.num)}" data-pname="${esc(nameOf(h.num))}">表扬+1</button>
                        <button type="button" class="btn btn-sm" data-done="${esc(h.uid)}">标记已解答</button>
                      </div>
                    </div>`,
                  )
                  .join("")
              : `<div class="empty-state">当前无未解答的举手提问</div>`
          }
        </div>
      </div>
    `;
    const c1 = $("btnCallOne");
    if (c1) c1.onclick = async () => { try { await api("call"); say("已完成公平点名"); pullState(true); } catch (e) { say(e.message); } };
    const cg = $("btnCallGame");
    if (cg) cg.onclick = async () => { try { await api("call", { game: true }); say("已抽取破冰互动任务"); pullState(true); } catch (e) { say(e.message); } };
    panel.querySelectorAll("[data-hand-praise]").forEach((btn) => {
      btn.onclick = () => praiseStudent(btn.dataset.handPraise, btn.dataset.pname, "积极举手提问");
    });
    panel.querySelectorAll("[data-done]").forEach((btn) => {
      btn.onclick = async () => { try { await api("done", { uid: btn.dataset.done }); pullState(true); } catch (e) { say(e.message); } };
    });
  }

  /* ===== 评论区（师生长文讨论 + 回复 + 点赞热度排序 + 置顶/隐藏/表扬） ===== */
  function renderCommentsPanel(panel, d) {
    const comments = (d.comments || [])
      .slice()
      .sort((a, b) => {
        const pDiff = Number(!!b.pinned) - Number(!!a.pinned);
        if (pDiff !== 0) return pDiff;
        if (commentSortMode === "hot") return (b.likes || 0) - (a.likes || 0) || b.ts - a.ts;
        return b.ts - a.ts;
      });
    const byUID = new Map((d.comments || []).map((c) => [c.uid, c]));
    const htmlList = comments.length
      ? comments
          .map((c) => {
            const parent = c.replyTo ? byUID.get(c.replyTo) : null;
            return `<div class="comment-card ${c.pinned ? "comment-pinned" : ""}">
              <div class="row between">
                <div><strong>${esc(c.by)}</strong> <span class="small">${fmtTime(c.ts)}</span> ${c.pinned ? `<span class="pin-badge">精华置顶</span>` : ""}</div>
                <div class="row">
                  ${!d.finished ? `<button type="button" class="btn btn-sm ${c.likedByMe ? "btn-liked" : ""}" data-clike="${esc(c.uid)}">👍 ${c.likes || 0}</button>` : `<span class="small">👍 ${c.likes || 0}</span>`}
                  ${!d.finished ? `<button type="button" class="btn btn-sm btn-ghost" data-reply="${esc(c.uid)}">回复</button>` : ""}
                  ${isTeacher && !d.finished && c.num ? `<button type="button" class="btn btn-sm btn-praise" data-cpraise="${esc(c.num)}" data-pname="${esc(c.by)}">表扬</button>` : ""}
                  ${isTeacher && !d.finished ? `<button type="button" class="btn btn-sm" data-cpin="${esc(c.uid)}">${c.pinned ? "取消置顶" : "置顶"}</button><button type="button" class="btn btn-sm btn-ghost" data-chide="${esc(c.uid)}">隐藏</button>` : ""}
                </div>
              </div>
              ${parent ? `<div class="reply-quote">回复 ${esc(parent.by)}：${esc(parent.text.slice(0, 60))}</div>` : ""}
              <p style="margin:6px 0 0;overflow-wrap:anywhere">${esc(c.text)}</p>
            </div>`;
          })
          .join("")
      : `<div class="empty-state">评论区暂无讨论，欢迎发表深入思考或课后疑问。</div>`;

    panel.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2>课堂讨论评论区（${comments.length}）</h2>
          <div class="row">
            <button type="button" class="btn btn-sm ${commentSortMode === "new" ? "btn-primary" : ""}" id="btnSortNew">最新</button>
            <button type="button" class="btn btn-sm ${commentSortMode === "hot" ? "btn-primary" : ""}" id="btnSortHot">最热优先</button>
          </div>
        </div>
        ${
          replyTarget
            ? `<div class="alert alert-info"><span>正在回复 <strong>${esc(replyTarget.by)}</strong>：${esc(replyTarget.text.slice(0, 40))}</span><button type="button" class="btn btn-sm" id="btnCancelReply">取消回复</button></div>`
            : ""
        }
        ${
          d.finished
            ? ""
            : `<form id="commentForm">
                 <textarea id="commentInput" rows="3" maxlength="500" placeholder="写下你的观点、分析思路或疑问（最多 500 字）"></textarea>
                 <button type="submit" class="btn btn-primary">发表评论</button>
               </form>`
        }
        <div style="margin-top:16px">${htmlList}</div>
      </div>
    `;
    $("btnSortNew").onclick = () => { commentSortMode = "new"; renderCommentsPanel(panel, d); };
    $("btnSortHot").onclick = () => { commentSortMode = "hot"; renderCommentsPanel(panel, d); };
    if ($("btnCancelReply")) {
      $("btnCancelReply").onclick = () => { replyTarget = null; renderCommentsPanel(panel, d); };
    }
    const cf = $("commentForm");
    if (cf) {
      cf.onsubmit = async (e) => {
        e.preventDefault();
        const message = $("commentInput").value.trim();
        if (!message) return;
        try {
          await api("comment", { message, replyTo: replyTarget?.uid || "" });
          replyTarget = null;
          say("评论已发布");
          pullState(true);
        } catch (err) { say(err.message); }
      };
    }
    panel.querySelectorAll("[data-clike]").forEach((btn) => {
      btn.onclick = async () => { try { await api("likeComment", { uid: btn.dataset.clike }); pullState(true); } catch (e) { say(e.message); } };
    });
    panel.querySelectorAll("[data-reply]").forEach((btn) => {
      btn.onclick = () => {
        replyTarget = byUID.get(btn.dataset.reply) || null;
        renderCommentsPanel(panel, d);
        $("commentInput")?.focus();
      };
    });
    panel.querySelectorAll("[data-cpin]").forEach((btn) => {
      btn.onclick = async () => { try { await api("pinComment", { uid: btn.dataset.cpin }); pullState(true); } catch (e) { say(e.message); } };
    });
    panel.querySelectorAll("[data-chide]").forEach((btn) => {
      btn.onclick = async () => { try { await api("hideComment", { uid: btn.dataset.chide }); say("评论已隐藏"); pullState(true); } catch (e) { say(e.message); } };
    });
    panel.querySelectorAll("[data-cpraise]").forEach((btn) => {
      btn.onclick = () => praiseStudent(btn.dataset.cpraise, btn.dataset.pname, "评论区优质观点");
    });
  }

  /* ===== 抢答与积分排行榜（积分 = 答对题数 + 老师表扬） ===== */
  function renderLeaderboardHtml(d) {
    const lb = d.leaderboard || [];
    if (!lb.length) return `<div class="empty-state">暂无学生积分数据</div>`;
    return `<div class="table-wrap"><table>
      <thead><tr><th>排名</th><th>姓名</th><th>答对题数</th><th>获表扬</th><th>总积分</th>${isTeacher && !d.finished ? "<th>操作</th>" : ""}</tr></thead>
      <tbody>
        ${lb
          .map((row) => {
            const rc = row.rank <= 3 ? `rank-${row.rank}` : "";
            return `<tr class="${row.isMine ? "lb-mine" : ""}">
              <td><span class="rank-badge ${rc}">${row.rank}</span></td>
              <td><strong>${esc(row.name)}</strong>${row.isMine ? ' <span class="pill pill-brand">我</span>' : ""}</td>
              <td>${row.correctCount}</td>
              <td>${row.praiseCount} 次 (+${row.praisePoints})</td>
              <td><strong>${row.totalScore}</strong></td>
              ${isTeacher && !d.finished ? `<td><button type="button" class="btn btn-sm btn-praise" data-lb-praise="${esc(row.num)}" data-pname="${esc(row.name)}">表扬+1</button></td>` : ""}
            </tr>`;
          })
          .join("")}
      </tbody>
    </table></div>`;
  }

  function renderLeaderboardPanel(panel, d) {
    panel.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2>课堂积分排行榜</h2>
          <span class="pill pill-ok">积分 = 答对题数 + 教师表扬分</span>
        </div>
        ${renderLeaderboardHtml(d)}
      </div>
    `;
    panel.querySelectorAll("[data-lb-praise]").forEach((btn) => {
      btn.onclick = () => praiseStudent(btn.dataset.lbPraise, btn.dataset.pname, "排行榜表现优秀");
    });
  }

  function renderBuzzAndLeaderboardTeacher(panel, d) {
    const bz = d.buzz;
    const winners = bz?.winners || [];
    panel.innerHTML = `
      <div class="two-col">
        <div class="card">
          <div class="card-head">
            <h2>课堂抢答控制台</h2>
            <span class="pill ${bz?.open ? "pill-ok" : "pill-muted"}">${bz?.open ? "抢答进行中" : "未开启 / 已结束"}</span>
          </div>
          <label>抢答主题（可选）<input id="buzzTitleInput" maxlength="80" value="${esc(bz?.title || "课堂限时抢答")}" ${d.finished ? "disabled" : ""}></label>
          <div class="row" style="margin-bottom:14px">
            <button type="button" class="btn btn-accent" id="btnStartBuzz" ${d.finished ? "disabled" : ""}>${bz?.open ? "重新开启新一轮抢答" : "发起抢答"}</button>
            ${bz?.open && !d.finished ? `<button type="button" class="btn btn-danger" id="btnStopBuzz">结束抢答</button>` : ""}
            ${!d.finished ? `<button type="button" class="btn btn-sm" data-timer="60">⏱ 1分钟讨论</button><button type="button" class="btn btn-sm" data-timer="180">⏱ 3分钟讨论</button>` : ""}
          </div>
          <h3>抢答手速榜（按服务器入库顺序）</h3>
          ${
            winners.length
              ? winners
                  .map(
                    (w) => `<div class="chat-item ${w.rank === 1 ? "buzz-rank-1" : ""}" style="margin-top:8px">
                      <div><span class="rank-badge rank-${w.rank}">${w.rank}</span> <strong>${esc(w.name)}</strong> <span class="small">${esc(w.num || "")} · ${fmtTime(w.ts)}</span></div>
                      ${!d.finished && w.num ? `<button type="button" class="btn btn-sm btn-praise" data-bz-praise="${esc(w.num)}" data-pname="${esc(w.name)}">表扬+1</button>` : ""}
                    </div>`,
                  )
                  .join("")
              : `<div class="empty-state">发起抢答后，学生点击抢答按钮将按毫秒级顺序在此排队。</div>`
          }
        </div>
        <div class="card">
          <div class="card-head">
            <h2>实时积分排行榜</h2>
            <span class="pill pill-brand">答对 + 表扬</span>
          </div>
          ${renderLeaderboardHtml(d)}
        </div>
      </div>
    `;
    $("btnStartBuzz").onclick = async () => {
      try {
        await api("buzz", { action: "start", title: $("buzzTitleInput").value.trim() });
        say("已发起新一轮抢答");
        pullState(true);
      } catch (e) { say(e.message); }
    };
    if ($("btnStopBuzz")) {
      $("btnStopBuzz").onclick = async () => {
        try { await api("buzz", { action: "stop" }); say("已结束本轮抢答"); pullState(true); } catch (e) { say(e.message); }
      };
    }
    panel.querySelectorAll("[data-timer]").forEach((btn) => {
      btn.onclick = async () => { try { await api("timer", { action: "start", seconds: Number(btn.dataset.timer), title: "小组讨论倒计时" }); say("已启动课堂倒计时"); pullState(true); } catch (e) { say(e.message); } };
    });
    panel.querySelectorAll("[data-bz-praise]").forEach((btn) => {
      btn.onclick = () => praiseStudent(btn.dataset.bzPraise, btn.dataset.pname, "抢答优胜表扬");
    });
    panel.querySelectorAll("[data-lb-praise]").forEach((btn) => {
      btn.onclick = () => praiseStudent(btn.dataset.lbPraise, btn.dataset.pname, "排行榜表现优秀");
    });
  }

  function renderBuzzStudent(panel, d) {
    const bz = d.buzz;
    const winners = bz?.winners || [];
    const myRank = winners.find((w) => w.num === auth.num)?.rank;
    panel.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2>课堂抢答</h2>
          <span class="pill ${bz?.open ? "pill-ok" : "pill-muted"}">${bz?.open ? "抢答进行中" : "等待教师发起"}</span>
        </div>
        <div class="buzz-stage">
          <p class="muted">${bz ? esc(bz.title) : "教师尚未发起抢答"}</p>
          <button type="button" class="buzz-btn" id="btnGrabBuzz" ${!bz?.open || bz?.myGrabbed || d.finished ? "disabled" : ""}>
            ${!bz?.open ? "暂未开始" : bz?.myGrabbed ? `已抢答 (第 ${myRank || "-"} 名)` : "立即抢答！"}
          </button>
        </div>
        <h3>本轮抢答结果（${winners.length} 人）</h3>
        ${
          winners.length
            ? winners
                .map(
                  (w) => `<div class="chat-item ${w.rank === 1 ? "buzz-rank-1" : ""}" style="margin-top:8px">
                    <div><span class="rank-badge rank-${w.rank}">${w.rank}</span> <strong>${esc(w.name)}</strong></div>
                    <span class="small">${fmtTime(w.ts)}</span>
                  </div>`,
                )
                .join("")
            : `<div class="empty-state">暂无抢答记录</div>`
        }
      </div>
    `;
    const gb = $("btnGrabBuzz");
    if (gb) {
      gb.onclick = async () => {
        try { await api("buzz", { action: "grab" }); say("抢答成功！"); pullState(true); } catch (e) { say(e.message); }
      };
    }
  }

  function renderPulseStudent(panel, d) {
    const labels = ["跟得上", "稍微有点快", "请再讲一遍"];
    panel.innerHTML = `
      <div class="card">
        <h2>课堂理解节奏反馈</h2>
        <p class="muted">每人仅统计最新一次反馈，教师端在偏快比例 ≥35% 时将收到预警。</p>
        <div class="row" style="margin-top:12px">
          ${labels.map((lb, i) => `<button type="button" class="btn ${d.vote === i ? "btn-primary" : ""}" data-vote="${i}" style="flex:1">${lb}</button>`).join("")}
        </div>
        <hr style="border:0;border-top:1px solid var(--border);margin:20px 0">
        <h3>举手提问</h3>
        <button type="button" class="btn ${d.raised ? "btn-soft" : "btn-primary"} btn-wide" id="btnHand" ${d.raised ? "disabled" : ""}>${d.raised ? "已举手排队中，请等待教师解答" : "我要举手提问"}</button>
      </div>
    `;
    panel.querySelectorAll("[data-vote]").forEach((btn) => {
      btn.onclick = async () => { try { await api("pulse", { choice: Number(btn.dataset.vote) }); say("节奏反馈已更新"); pullState(true); } catch (e) { say(e.message); } };
    });
    const hb = $("btnHand");
    if (hb) hb.onclick = async () => { try { await api("hand"); say("已加入举手队列"); pullState(true); } catch (e) { say(e.message); } };
  }

  function renderSlidesTeacher(panel, d) {
    const pptLink = `${location.origin}/?room=${encodeURIComponent(roomId)}#${auth.key}`;
    panel.innerHTML = `
      <div class="two-col">
        <div class="card">
          <div class="card-head"><h2>课件导入放映 & 翻页联动</h2><span class="pill pill-brand">方向 3</span></div>
          <p class="muted">默认自动载入课程 quiz.html 的 ${quizData.length} 道单选题并逐题放映；也可导入多张幻灯片图片（JPG/PNG/WebP）或单图型 PPTX 覆盖。翻页自动向学生端同步并记录 slide 事件。</p>
          <label>选择图片或 PPTX 课件<input id="slideFile" type="file" multiple accept="image/*,.pptx"></label>
          <div class="row">
            <button type="button" class="btn btn-primary btn-sm" id="btnStageFromTab">启动全屏放映（共 ${slides.length} 页）</button>
            <button type="button" class="btn btn-sm btn-soft" id="btnRestoreQuiz">恢复课程题库</button>
            <a class="btn btn-sm btn-soft" href="/quiz.html" target="_blank" rel="noopener">打开题库自测页 ↗</a>
          </div>
          <p class="small" style="margin-top:10px">当前已同步页码：${d.slide ? `第 ${d.slide.index} / ${d.slide.total} 页` : "尚未触发翻页"}</p>
        </div>
        <div class="card">
          <div class="card-head"><h2>PowerPoint 外链面板 & 教材嵌入</h2></div>
          <p class="muted">在 PowerPoint / WPS 幻灯片动作按钮中填入以下外链，放映时一键呼出本课堂工作台（含 #key 仅限教师本机使用）：</p>
          <input readonly value="${esc(pptLink)}">
          <div class="row">
            <button type="button" class="btn btn-sm btn-soft" id="btnCopyPPT">复制 PPT 外链面板地址</button>
            <a class="btn btn-sm" href="/textbook/ch01" target="_blank" rel="noopener">数字教材嵌入演示 ↗</a>
          </div>
        </div>
      </div>
    `;
    $("btnCopyPPT").onclick = () => navigator.clipboard?.writeText(pptLink).then(() => say("已复制 PPT 外链地址"), () => say("复制失败"));
    $("btnStageFromTab").onclick = openStage;
    $("btnRestoreQuiz").onclick = () => {
      if (!quizData.length) return say("课程题库尚未载入");
      quizMode = true;
      slideIdx = 0;
      slides = [
        { title: `ISAD 课程题库自测 · ${quizData.length} 题`, body: "已自动载入课程 quiz.html，按 → 逐题放映" },
        ...quizData.map((q) => ({ title: `第 ${q.no} 题 · ${q.text}`, quiz: q, body: "" })),
      ];
      say(`已恢复课程题库（${quizData.length} 题）`);
      renderSlidesTeacher(panel, d);
    };
    $("slideFile").onchange = async (e) => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      try {
        if (files.length === 1 && /\.pptx$/i.test(files[0].name)) {
          slides = await readPptxSlides(await files[0].arrayBuffer());
        } else {
          slides = files.map((f, i) => ({ title: f.name, img: URL.createObjectURL(f) }));
        }
        quizMode = false;
        slideIdx = 0;
        say(`已载入 ${slides.length} 页课件`);
        renderSlidesTeacher(panel, d);
      } catch (err) {
        say(err.message || "课件解析失败");
      }
    };
  }

  function buildLocalCommentDraft(d) {
    const reg = d.roster?.length || d.rows?.length || 0;
    const present = (d.rows || []).filter((r) => r.status !== "请假" && r.status !== "缺勤").length;
    const qs = d.quizzes || [];
    let weakQ = [];
    qs.forEach((q, idx) => {
      const tot = (q.answers || []).length;
      if (!tot) return;
      const ok = (q.answers || []).filter((a) => a.choice === q.correct).length;
      const r = Math.round((ok / tot) * 100);
      if (r < 60) weakQ.push(`第${idx + 1}题(${r}%)`);
    });
    const p = d.pulse || [0, 0, 0];
    const pTot = p[0] + p[1] + p[2];
    const fastPct = pTot ? Math.round(((p[1] + p[2]) / pTot) * 100) : 0;
    return `【课堂小结草稿】本节《${d.title}》应到 ${reg} 人，实际到课 ${present} 人；共发布随堂测 ${qs.length} 题、互动弹幕 ${d.chat?.length || 0} 条、公平点名 ${d.calls?.length || 0} 人次。` +
      (weakQ.length ? `需重点复盘薄弱题目：${weakQ.join("、")}。` : "随堂测整体掌握良好。") +
      (fastPct >= 35 ? `听课脉搏显示 ${fastPct}% 同学反馈节奏偏快，下节课初建议先做 3 分钟回顾。` : "") +
      "（注：本段由本地确定性模板依据课堂实时数据生成，未调用外部 AI。）";
  }

  function renderArchiveTeacher(panel, d) {
    const qs = d.quizzes || [];
    const weakQuizzes = [];
    const studentStats = new Map();
    (d.rows || []).forEach((r) => studentStats.set(r.num, { name: r.name, ans: 0, ok: 0, status: r.status, remark: r.remark }));
    qs.forEach((q, i) => {
      const ans = q.answers || [];
      const ok = ans.filter((a) => a.choice === q.correct).length;
      if (ans.length && ok / ans.length < 0.6) {
        weakQuizzes.push(`第 ${i + 1} 题（正确率 ${Math.round((ok / ans.length) * 100)}%）`);
      }
      ans.forEach((a) => {
        const st = studentStats.get(a.num) || { name: a.num, ans: 0, ok: 0, status: "正常", remark: "" };
        st.ans++;
        if (a.choice === q.correct) st.ok++;
        studentStats.set(a.num, st);
      });
    });
    const weakStudents = [];
    studentStats.forEach((st, num) => {
      if (st.ans > 0 && st.ok / st.ans < 0.5) weakStudents.push(`${st.name}(${num})`);
    });

    panel.innerHTML = `
      <div class="two-col">
        <div class="card">
          <div class="card-head"><h2>智能学情提示 & 本地预设点评</h2><span class="pill pill-brand">方向 2</span></div>
          <p class="small">薄弱题目（正确率 &lt;60%）：<strong>${weakQuizzes.length ? esc(weakQuizzes.join("、")) : "暂无"}</strong></p>
          <p class="small">待关注学生（作答正确率 &lt;50%）：<strong>${weakStudents.length ? esc(weakStudents.join("、")) : "暂无"}</strong></p>
          <textarea id="draftCommentBox" rows="4" readonly>${esc(buildLocalCommentDraft(d))}</textarea>
          <div class="row">
            <button type="button" class="btn btn-sm btn-soft" id="btnCopyComment">复制点评草稿</button>
            <button type="button" class="btn btn-sm" id="btnExportScoreCSV">导出课堂成绩 CSV</button>
            <button type="button" class="btn btn-sm" id="btnExportJSON">导出课堂详情 JSON</button>
          </div>
        </div>
        <div class="card">
          <div class="card-head">
            <h2>过程化 7 文件脱敏归档</h2>
            <span class="pill ${d.local ? "pill-ok" : "pill-muted"}">${d.local ? "本机教师可写" : "仅本机 127.0.0.1 可写"}</span>
          </div>
          <p class="muted">落盘至 <code>classroom-data/日期_课堂码/</code>（roster / questions / answers / danmaku / rollcall / summary.json + summary.csv），自动执行学号掩码、SHA-256 别名与 8–12 位数字脱敏。</p>
          <p class="small">归档状态：<strong>${esc(archiveStatusText)}</strong></p>
          <div class="row" style="margin-top:12px">
            <button type="button" class="btn btn-primary btn-sm" id="btnSaveLocal" ${d.local ? "" : "disabled"}>保存到电脑</button>
            <button type="button" class="btn btn-soft btn-sm" id="btnAutoOn" ${d.local ? "" : "disabled"}>每 3 分钟自动保存</button>
            <button type="button" class="btn btn-sm" id="btnAutoOff" ${d.local ? "" : "disabled"}>关闭定时</button>
            <button type="button" class="btn btn-sm" id="btnPushGH" ${d.local ? "" : "disabled"}>推送到 GitHub 分支</button>
          </div>
        </div>
      </div>
    `;

    $("btnCopyComment").onclick = () => {
      const txt = $("draftCommentBox").value;
      navigator.clipboard?.writeText(txt).then(() => say("已复制点评草稿"), () => say("复制失败"));
    };
    $("btnExportScoreCSV").onclick = () => {
      const rows = [["学号", "姓名", "考勤状态", "作答数", "答对数", "正确率", "备注"]];
      studentStats.forEach((st, num) => {
        const rate = st.ans ? Math.round((st.ok / st.ans) * 100) + "%" : "0%";
        rows.push([csvSafe(num), csvSafe(st.name), csvSafe(st.status), st.ans, st.ok, rate, csvSafe(st.remark || "")]);
      });
      const blob = new Blob(["\uFEFF" + rows.map((r) => r.join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "classroom-scores.csv";
      a.click();
    };
    $("btnExportJSON").onclick = () => {
      const blob = new Blob([JSON.stringify(d, null, 2)], { type: "application/json;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "classroom-detail.json";
      a.click();
    };

    const runMode = async (mode) => {
      try {
        const msg = await api("store", { mode });
        archiveStatusText = msg;
        say(msg);
        renderArchiveTeacher(panel, d);
      } catch (e) { say(e.message); }
    };
    $("btnSaveLocal").onclick = () => runMode("local");
    $("btnAutoOn").onclick = () => runMode("auto");
    $("btnAutoOff").onclick = () => runMode("off");
    $("btnPushGH").onclick = () => runMode("push");
  }

  /* ===== 屏幕上横向划过弹幕 + 实时总结浮标 + 弹幕墙 ===== */
  function spawnScreenFlyDanmaku(chats) {
    const layer = $("liveFlyLayer");
    if (!layer) return;
    const summary = summarizeChat(chats);
    const dupMap = summary.dupMap;
    if (!flyInitialized) {
      flyInitialized = true;
      const tail = chats.slice(-3);
      chats.forEach((c) => screenSeenChats.add(c.uid));
      if (!flyEnabled || $("wallDialog").open) return;
      tail.forEach((c, idx) => setTimeout(() => launchFlyBubble(layer, c, dupMap), idx * 320));
      return;
    }
    chats.forEach((c) => {
      if (screenSeenChats.has(c.uid)) return;
      screenSeenChats.add(c.uid);
      if (!flyEnabled || $("wallDialog").open) return;
      launchFlyBubble(layer, c, dupMap);
    });
  }

  function launchFlyBubble(layer, c, dupMap) {
    const key = String(c.text ?? "").trim();
    const dupCount = dupMap.get(key) || 0;
    const el = document.createElement("div");
    el.className = "fly-bubble" + (dupCount > 0 ? " is-dup" : "");
    el.style.top = (8 + Math.random() * 68) + "%";
    el.textContent = dupCount > 0 ? `🔥 [超过5条 ×${dupCount}] ${c.text}` : c.text;
    layer.appendChild(el);
    setTimeout(() => el.remove(), 9800);
  }

  function renderLiveSummaryFloat(d) {
    const box = $("liveSummaryFloat");
    if (!box) return;
    const summary = summarizeChat(d.chat || []);
    if (!summary.total || (summaryFloatDismissed && !summary.repeated.length)) {
      box.hidden = true;
      return;
    }
    const hasDup = summary.repeated.length > 0;
    box.hidden = false;
    box.className = "live-summary-float" + (hasDup ? " has-dup" : "");
    const topItem = summary.groups[0];
    box.innerHTML = `
      <div class="live-summary-head">
        <strong>实时弹幕总结（${summary.total} 条 / 去重 ${summary.unique}）</strong>
        <div class="row">
          <button type="button" class="btn btn-sm btn-ghost" id="btnFloatToChat">管理</button>
          ${hasDup ? "" : `<button type="button" class="btn btn-sm btn-ghost" id="btnCloseFloat">×</button>`}
        </div>
      </div>
      <div class="small">高频内容：${topItem ? `“${esc(topItem.text)}” (${topItem.count} 次)` : "暂无"}</div>
      ${
        hasDup
          ? `<div class="live-summary-dup">⚠️ 超过 ${DUP_THRESHOLD} 条完全相同：${esc(repeatedAlertText(summary.repeated))}</div>`
          : ""
      }
    `;
    $("btnFloatToChat").onclick = () => { activeTab = "弹幕"; lastRenderSig = ""; renderRoom(); };
    if ($("btnCloseFloat")) $("btnCloseFloat").onclick = () => { summaryFloatDismissed = true; box.hidden = true; };
  }

  function updateWall() {
    const lane = $("wallLane");
    const empty = $("wallEmpty");
    const chats = stateData?.chat || [];
    const summary = summarizeChat(chats);
    const dupMap = summary.dupMap;
    if ($("wallSummary")) {
      $("wallSummary").textContent = `共 ${summary.total} 条 · 去重 ${summary.unique} 条`;
    }
    if ($("wallDupAlert")) {
      const box = $("wallDupAlert");
      if (summary.repeated.length) {
        box.hidden = false;
        box.textContent = `⚠️ 教师提醒（完全相同弹幕超过 ${DUP_THRESHOLD} 条）：${repeatedAlertText(summary.repeated)}`;
      } else {
        box.hidden = true;
        box.textContent = "";
      }
    }
    empty.hidden = chats.length > 0;
    chats.forEach((c) => {
      if (seenChats.has(c.uid)) return;
      seenChats.add(c.uid);
      const key = String(c.text ?? "").trim();
      const dupCount = dupMap.get(key) || 0;
      const el = document.createElement("div");
      el.className = "wall-bubble" + (dupCount > 0 ? " is-dup" : "");
      el.style.top = (10 + Math.random() * 72) + "%";
      el.textContent = dupCount > 0 ? `🔥 [×${dupCount}] ${c.text}` : c.text;
      lane.appendChild(el);
      setTimeout(() => el.remove(), 10500);
    });
  }

  function renderSlide() {
    const s = slides[slideIdx];
    if (!s) return;
    $("slideCounter").textContent = `${slideIdx + 1} / ${slides.length}`;
    if (s.quiz) {
      const q = s.quiz;
      const letters = "ABCD";
      const opts = (q.options || []).map((t, i) => {
        const ch = letters[i] || String(i);
        return `<button type="button" class="quiz-opt" data-ch="${esc(ch)}"><span class="quiz-badge">${esc(ch)}</span><span>${esc(t)}</span></button>`;
      }).join("");
      $("slideView").innerHTML = `<div class="quiz-stage">
        <div class="quiz-kicker">${q.category === "agent" ? "智能体模块" : "ISAD 课程"} · 第 ${esc(q.no)} / ${quizData.length} 题</div>
        <h1>${esc(q.text)}</h1>
        <div class="quiz-opts">${opts}</div>
        <div class="quiz-answer" id="quizAnswer" hidden></div>
      </div>`;
      $("slideView").querySelectorAll(".quiz-opt").forEach((btn) => {
        btn.onclick = () => {
          const ch = btn.dataset.ch;
          $("slideView").querySelectorAll(".quiz-opt").forEach((b) => {
            b.classList.toggle("is-correct", b.dataset.ch === q.answer);
            b.classList.toggle("is-wrong", b.dataset.ch === ch && ch !== q.answer);
          });
          const box = $("quizAnswer");
          box.hidden = false;
          box.innerHTML = `<strong>${ch === q.answer ? "回答正确" : "回答错误"}</strong> · 正确答案 <b>${esc(q.answer)}</b><br><span>${esc(q.explain || "")}</span>`;
        };
      });
    } else {
      $("slideView").innerHTML = s.img
        ? `<img src="${esc(s.img)}" alt="">`
        : `<div><h1>${esc(s.title)}</h1><p>${esc(s.body || "")}</p></div>`;
    }
    if (isTeacher && roomId) {
      api("slide", { index: slideIdx + 1, total: slides.length, slideTitle: s.title || "" }).catch(() => {});
    }
  }

  function openStage() {
    $("stage").hidden = false;
    renderSlide();
  }

  /* ===== 全局快捷键与按钮 ===== */
  $("btnQuickBack").onclick = () => renderHome();
  $("btnCloseQR").onclick = () => $("qrDialog").close();
  $("btnCloseWall").onclick = () => $("wallDialog").close();
  $("btnStageClose").onclick = () => { $("stage").hidden = true; };
  $("btnStageQR").onclick = () => $("btnShowQR")?.click();
  $("btnStageQuiz").onclick = () => window.open("/quiz.html", "_blank", "noopener");
  $("btnSlidePrev").onclick = () => { slideIdx = Math.max(0, slideIdx - 1); renderSlide(); };
  $("btnSlideNext").onclick = () => { slideIdx = Math.min(slides.length - 1, slideIdx + 1); renderSlide(); };

  document.addEventListener("keydown", (e) => {
    if (!$("stage").hidden) {
      if (e.key === "Escape") $("stage").hidden = true;
      else if (e.key === "ArrowRight" || e.key === "PageDown") { slideIdx = Math.min(slides.length - 1, slideIdx + 1); renderSlide(); }
      else if (e.key === "ArrowLeft" || e.key === "PageUp") { slideIdx = Math.max(0, slideIdx - 1); renderSlide(); }
      else if (e.key === "q" || e.key === "Q") $("btnShowQR")?.click();
    }
  });

  if (isTeacher) {
    auth = { key: loadTeacherKey() };
    loadCourseQuiz();
    if (roomParam) {
      roomId = roomParam;
      enterRoom();
    } else {
      renderHome();
    }
  } else {
    renderStudentJoin();
  }
})();
