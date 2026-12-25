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
  const DRAFT_COMMENTS = [
    "概念界定准确，能够结合信息系统边界进行分析。",
    "建议补充业务流程中的数据流向与异常处理分支。",
    "思考维度清晰，可进一步对比不同方案的实施成本。",
    "回答切中要点，请同学对照教材本章框架再复核一次。",
  ];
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
  ];

  const params = new URLSearchParams(location.search);
  const joinId = params.get("join") || params.get("room");
  const isTeacher = !joinId;
  if (!isTeacher) document.body.classList.add("student-mode");

  if (isTeacher && location.hostname === "127.0.0.1") {
    setInterval(() => {
      fetch("/classflow-alive", { cache: "no-store" }).catch(() => {});
    }, 30000);
  }

  let roomId = joinId || "";
  let auth = {};
  let stateData = null;
  let bankData = null;
  let activeTab = isTeacher ? "考勤" : "答题";
  let pollTimer = null;
  let failCount = 0;
  let pollPaused = false;
  let toastTimer = null;
  let importTable = null;
  let seenChats = new Set();
  let lastRenderSig = "";
  let slides = [
    { title: "欢迎进入 ClassFlow 教学工作台", body: "连接同一局域网 Wi-Fi，扫码即可加入课堂互动" },
  ];
  let slideIdx = 0;
  let archiveStatusText = "未开启定时归档";
  let studentCache = null;

  function loadTeacherKey() {
    let hashKey = location.hash.replace(/^#/, "");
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

  /* ===== 名单导入解析（CSV/TSV/粘贴/JSON/XLSX） ===== */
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

  function validateRosterTable(tbl) {
    if (!tbl || !tbl.rows.length) return { valid: [], errors: [], total: 0 };
    const start = tbl.hasHeader ? 1 : 0;
    const seen = new Set();
    const valid = [];
    const errors = [];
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
        errors.push({ line: r.line, reason: `姓名为空` });
        continue;
      }
      if (seen.has(num)) {
        errors.push({ line: r.line, reason: `重复学号：${num}` });
        continue;
      }
      seen.add(num);
      valid.push({
        line: r.line,
        num,
        name,
        major: majorRaw || "未填写",
        majorDefaulted: !majorRaw,
      });
    }
    return { valid, errors, total: valid.length + errors.length };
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
          `<tr><td>第 ${v.line} 行</td><td>${esc(v.num)}</td><td>${esc(v.name)}</td><td>${esc(v.major)}${v.majorDefaulted ? ' <span class="pill pill-warn">缺省</span>' : ""}</td></tr>`,
      )
      .join("");
    box.innerHTML = `
      <div class="alert alert-info">
        <span>导入校验：成功 <strong>${res.valid.length}</strong> 行 / 跳过 <strong>${res.errors.length}</strong> 行</span>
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
    $("chkHasHeader").onchange = (e) => {
      importTable.hasHeader = e.target.checked;
      renderImportPreview();
    };
    $("mapNum").onchange = (e) => {
      importTable.map.num = Number(e.target.value);
      renderImportPreview();
    };
    $("mapName").onchange = (e) => {
      importTable.map.name = Number(e.target.value);
      renderImportPreview();
    };
    $("mapMajor").onchange = (e) => {
      importTable.map.major = Number(e.target.value);
      renderImportPreview();
    };
  }

  /* ===== 导航渲染 ===== */
  const teacherTabs = [
    { id: "考勤", label: "考勤与名单" },
    { id: "弹幕", label: "互动弹幕" },
    { id: "测验", label: "随堂测验" },
    { id: "点名", label: "公平点名" },
    { id: "课件", label: "课件与嵌入" },
    { id: "归档", label: "数据归档" },
  ];
  const studentTabs = [
    { id: "答题", label: "随堂答题" },
    { id: "弹幕", label: "互动弹幕" },
    { id: "脉搏", label: "课堂脉搏" },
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
      if (tid === "测验" || tid === "答题") return stateData.quizzes?.length || 0;
      if (tid === "点名") return stateData.calls?.length || 0;
      return "";
    };
    side.innerHTML = list
      .map((t) => {
        const c = countFor(t.id);
        return `<button type="button" class="nav-item ${activeTab === t.id ? "active" : ""}" data-tab="${t.id}"><span>${t.label}</span>${c !== "" ? `<span class="nav-count">${c}</span>` : ""}</button>`;
      })
      .join("");
    mobile.innerHTML = list
      .map(
        (t) =>
          `<button type="button" class="btn btn-sm ${activeTab === t.id ? "btn-primary" : ""}" data-tab="${t.id}">${t.label}</button>`,
      )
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
    $("home").hidden = false;
    $("room").hidden = true;
    $("pageTitle").textContent = "全部课堂";
    $("pageSub").textContent = "Go 单二进制 + SQLite WAL · 局域网免安装教学工作台";
    $("roleBadge").textContent = "教师工作台";
    $("topbarActions").innerHTML = `<button type="button" class="btn btn-soft btn-sm" id="btnTopTextbook">教材嵌入演示 ↗</button>`;
    $("btnTopTextbook").onclick = () => window.open("/textbook/ch01", "_blank", "noopener");
    renderNav();

    const courses = await api("courses").catch(() => []);
    const courseHtml = courses.length
      ? courses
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
          .join("")
      : `<div class="empty-state">暂无历史课堂，在右侧表单新建一堂课即可开始。</div>`;

    $("home").innerHTML = `
      <div class="banner">
        <div>
          <h2>面向真实课堂的 ClassFlow 工作台</h2>
          <p>扫码签到、公平点名、弹幕互动、随堂测验、教材嵌入与脱敏数据归档——单文件运行，无需 Node 或 Python。</p>
        </div>
        <span class="banner-tag">Go 架构 · 现代工作台 UI</span>
      </div>
      <div class="home-grid">
        <div class="card">
          <div class="card-head">
            <h2>历史课堂</h2>
            <span class="pill pill-brand">${courses.length} 堂课</span>
          </div>
          ${courseHtml}
        </div>
        <form class="card" id="createForm">
          <div class="card-head"><h2>新建课堂</h2></div>
          <label>课程名称<input id="fTitle" maxlength="50" required placeholder="例如：信息系统分析与设计 第15周"></label>
          <label>签到有效时长<select id="fMinutes">
            <option value="5">5 分钟</option>
            <option value="10" selected>10 分钟</option>
            <option value="15">15 分钟</option>
            <option value="30">30 分钟</option>
            <option value="60">60 分钟</option>
          </select></label>
          <label>导入名单（可选 · 粘贴 CSV/TSV/空格分隔）
            <textarea id="fRoster" rows="4" placeholder="202500010001,张三,信息资源管理&#10;202500010002,李四,"></textarea>
          </label>
          <label>或上传名单文件（CSV / TXT / JSON / XLSX）
            <input id="fFile" type="file" accept=".csv,.txt,.json,.xlsx">
          </label>
          <div id="importPreview"></div>
          <div class="row" style="margin-top:12px">
            <button type="submit" class="btn btn-primary" style="flex:1">创建课堂</button>
            <button type="button" class="btn btn-soft" id="btnCreateAndCast">一键开课并放映</button>
          </div>
        </form>
      </div>
    `;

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
      try {
        let rows;
        if (/\.json$/i.test(file.name)) {
          rows = rowsFromJson(JSON.parse(await file.text()));
          importTable = { rows, hasHeader: false, map: { num: 0, name: 1, major: 2 } };
        } else if (/\.xlsx$/i.test(file.name)) {
          rows = await readXlsxRows(await file.arrayBuffer());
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
        say(err.message || "文件解析失败");
      }
    };

    let autoCast = false;
    $("btnCreateAndCast").onclick = () => {
      autoCast = true;
      $("createForm").requestSubmit();
    };

    $("createForm").onsubmit = async (e) => {
      e.preventDefault();
      const title = $("fTitle").value.trim();
      const minutes = Number($("fMinutes").value);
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

    document.querySelectorAll("[data-open]").forEach((btn) => {
      btn.onclick = () => {
        roomId = btn.dataset.open;
        activeTab = "考勤";
        lastRenderSig = "";
        enterRoom();
      };
    });
  }

  /* ===== 学生加入页 ===== */
  async function renderStudentJoin() {
    $("home").hidden = false;
    $("room").hidden = true;
    $("roleBadge").textContent = "学生端";
    $("topbarActions").innerHTML = "";
    renderNav();

    const saved = JSON.parse(localStorage.getItem("cf_student_" + roomId) || "null");
    let info;
    try {
      info = await api("info");
    } catch (err) {
      $("pageTitle").textContent = "无法加入课堂";
      $("home").innerHTML = `<div class="card"><div class="alert alert-danger">${esc(err.message)}</div><p class="muted">请联系教师重新开启签到或确认课堂链接是否正确。</p></div>`;
      return;
    }
    $("pageTitle").textContent = info.title;
    $("pageSub").textContent = "输入姓名与 8–12 位学号完成本设备签到";

    if (saved && saved.num && saved.token) {
      auth = { num: saved.num, token: saved.token };
      try {
        stateData = await api("state");
        studentCache = saved;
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
        <label>姓名<input id="sName" maxlength="32" required placeholder="请输入真实姓名"></label>
        <label>学号（8–12 位数字）<input id="sNum" required pattern="\\d{8,12}" placeholder="例如：202500010001"></label>
        <label style="display:flex;align-items:center;gap:8px;font-weight:500">
          <input type="checkbox" id="sRemember" style="width:auto;margin:0" checked> 记住我（同设备自动回到课堂）
        </label>
        <button type="submit" class="btn btn-primary btn-wide" style="margin-top:10px">立即签到进入课堂</button>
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
        if ($("sRemember").checked) {
          localStorage.setItem("cf_student_" + roomId, JSON.stringify(studentCache));
        }
        say("签到成功");
        await enterRoom();
      } catch (err) {
        say(err.message);
      }
    };
  }

  /* ===== 课堂主视图 ===== */
  async function enterRoom() {
    $("home").hidden = true;
    $("room").hidden = false;
    $("formArea").innerHTML = "";
    renderNav();
    await pullState(true);
    startPoll();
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
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && roomId && !pollPaused) pullState(false);
  });

  async function pullState(force) {
    if (!roomId) return;
    try {
      const next = await api("state");
      failCount = 0;
      setConn(true, "已同步");
      stateData = next;
      const sig = JSON.stringify({
        tab: activeTab,
        fin: next.finished,
        chat: next.chat?.length,
        rows: next.rows?.length,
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
      if ($("wallDialog").open) updateWall();
    } catch (err) {
      failCount++;
      setConn(false, "同步异常");
      if (failCount >= 3) {
        pollPaused = true;
        stopPoll();
        $("notice").innerHTML = `<div class="alert alert-danger"><span>连续 ${failCount} 次同步失败，已暂停自动轮询避免空转（${esc(err.message)}）</span><button type="button" class="btn btn-sm" id="btnRetryPoll">重新连接</button></div>`;
        const rb = $("btnRetryPoll");
        if (rb) rb.onclick = () => { failCount = 0; $("notice").innerHTML = ""; startPoll(); pullState(true); };
      }
    }
  }

  function renderRoom() {
    const d = stateData;
    if (!d) return;
    $("pageTitle").textContent = d.title;
    $("pageSub").textContent = d.finished
      ? "课堂已结束（仅只读查看与归档）"
      : isTeacher
        ? `课堂码 ${d.roomCode || ""} · 签到截止 ${fmtTime(d.ends)}`
        : `${studentCache?.name || ""} · ${auth.num || ""}`;

    if (isTeacher) {
      $("topbarActions").innerHTML = `
        <button type="button" class="btn btn-sm" id="btnShowQR">二维码</button>
        <button type="button" class="btn btn-sm" id="btnOpenWall">弹幕墙</button>
        <button type="button" class="btn btn-sm btn-soft" id="btnOpenStage">放映课件</button>
        ${d.finished ? "" : `<button type="button" class="btn btn-sm btn-danger" id="btnFinish">结束课堂</button>`}
      `;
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
      $("topbarActions").innerHTML = d.slide ? `<span class="pill pill-brand">课件第 ${d.slide.index}/${d.slide.total} 页</span>` : "";
    }

    // 异常发言预警 & 点名提醒
    const notices = [];
    if (isTeacher && d.chatAlerts?.length) {
      notices.push(`<div class="alert alert-warn"><span>异常发言预警：${d.chatAlerts.map((a) => `${esc(a.name)}（1分钟 ${a.count} 条 / 重复 ${a.repeated} 次）`).join("、")}</span></div>`);
    }
    if (!isTeacher && d.called) {
      notices.push(`<div class="alert alert-info"><span><strong>你被点名啦！</strong> ${esc(d.task || "请配合教师回答问题")}</span></div>`);
    }
    if (!pollPaused) $("notice").innerHTML = notices.join("");

    // KPI Cards
    if (isTeacher) {
      const reg = d.roster?.length || d.rows?.length || 0;
      const present = (d.rows || []).filter((r) => r.status === "正常").length;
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
        <div class="kpi-card"><div class="kpi-label">实到 / 应到</div><div class="kpi-val">${present} / ${reg}</div><div class="kpi-hint">出勤率 ${rate}%</div></div>
        <div class="kpi-card"><div class="kpi-label">互动弹幕</div><div class="kpi-val">${d.chat?.length || 0}</div><div class="kpi-hint">${d.chatPaused ? "已暂停发言" : "实时开放中"}</div></div>
        <div class="kpi-card"><div class="kpi-label">随堂正确率</div><div class="kpi-val">${acc}</div><div class="kpi-hint">累计作答 ${totalAns} 人次</div></div>
        <div class="kpi-card"><div class="kpi-label">待答举手</div><div class="kpi-val">${d.hands?.length || 0}</div><div class="kpi-hint">公平点名 ${d.calls?.length || 0} 次</div></div>
      `;
    } else {
      const answered = (d.quizzes || []).filter((q) => q.mine != null).length;
      $("kpiGrid").innerHTML = `
        <div class="kpi-card"><div class="kpi-label">随堂作答</div><div class="kpi-val">${answered} / ${d.quizzes?.length || 0}</div><div class="kpi-hint">即时反馈</div></div>
        <div class="kpi-card"><div class="kpi-label">课堂弹幕</div><div class="kpi-val">${d.chat?.length || 0}</div><div class="kpi-hint">${d.chatPaused ? "教师已暂停" : "可发送观点"}</div></div>
      `;
    }

    renderNav();
    const panel = $("panel");
    if (isTeacher) {
      if (activeTab === "考勤") renderAttendance(panel, d);
      else if (activeTab === "弹幕") renderChatPanel(panel, d);
      else if (activeTab === "测验") renderQuizTeacher(panel, d);
      else if (activeTab === "点名") renderCallTeacher(panel, d);
      else if (activeTab === "课件") renderSlidesTeacher(panel, d);
      else if (activeTab === "归档") renderArchiveTeacher(panel, d);
    } else {
      if (activeTab === "答题") renderQuizStudent(panel, d);
      else if (activeTab === "弹幕") renderChatPanel(panel, d);
      else if (activeTab === "脉搏") renderPulseStudent(panel, d);
    }
  }

  function renderAttendance(panel, d) {
    const rows = d.rows || [];
    const listHtml = rows.length
      ? rows
          .map(
            (r) => `<tr>
              <td><strong>${esc(r.name)}</strong></td>
              <td>${esc(r.num)}</td>
              <td><span class="pill ${STATUS_PILL[r.status] || "pill-muted"}">${esc(r.status)}</span></td>
              <td><select data-status="${esc(r.num)}" ${d.finished ? "disabled" : ""}>${STATUS_LIST.map((s) => `<option ${r.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></td>
              <td><input data-remark="${esc(r.num)}" maxlength="100" value="${esc(r.remark || "")}" placeholder="备注（回车保存）" ${d.finished ? "disabled" : ""}></td>
            </tr>`,
          )
          .join("")
      : `<tr><td colspan="5" class="empty-state">暂无学生签到，点击右侧「放大投屏」展示二维码。</td></tr>`;

    panel.innerHTML = `
      <div class="home-grid">
        <div class="card">
          <div class="card-head">
            <h2>签到记录（${rows.length} 人）</h2>
            ${d.finished ? "" : `<button type="button" class="btn btn-sm" id="btnCloseSign">截止签到</button>`}
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>姓名</th><th>学号</th><th>当前</th><th>修改状态</th><th>备注</th></tr></thead>
              <tbody>${listHtml}</tbody>
            </table>
          </div>
        </div>
        <div class="card" style="text-align:center">
          <h2>扫码入班</h2>
          <p class="muted">短地址：<strong>${esc(d.shortLink || "")}</strong></p>
          <canvas id="miniQR" class="qr-preview" width="220" height="220"></canvas>
          <div class="row" style="justify-content:center;margin-top:12px">
            <button type="button" class="btn btn-primary btn-sm" id="btnMiniCast">放大投屏</button>
            <button type="button" class="btn btn-sm" id="btnCopyJoin">复制链接</button>
          </div>
          <p class="small" style="margin-top:10px;word-break:break-all">${esc(d.link || "")}</p>
        </div>
      </div>
    `;
    drawQR($("miniQR"), d.qr, d.size);
    $("btnMiniCast").onclick = () => $("btnShowQR")?.click();
    $("btnCopyJoin").onclick = () => {
      navigator.clipboard?.writeText(d.link || "").then(() => say("已复制入班链接"), () => say("复制失败"));
    };
    const cs = $("btnCloseSign");
    if (cs) cs.onclick = async () => { try { await api("close"); say("已截止签到"); pullState(true); } catch (e) { say(e.message); } };
    panel.querySelectorAll("[data-status]").forEach((el) => {
      el.onchange = async () => {
        try { await api("status", { num: el.dataset.status, status: el.value }); say("状态已更新"); pullState(true); } catch (e) { say(e.message); }
      };
    });
    panel.querySelectorAll("[data-remark]").forEach((el) => {
      el.onchange = async () => {
        try { await api("remark", { num: el.dataset.remark, remark: el.value }); say("备注已保存"); } catch (e) { say(e.message); }
      };
    });
  }

  function renderChatPanel(panel, d) {
    const items = (d.chat || [])
      .slice()
      .reverse()
      .map(
        (c) => `<div class="chat-item">
          <div>
            <strong>${esc(c.by)}</strong> <span class="small">${fmtTime(c.ts)}</span>
            <p>${esc(c.text)}</p>
          </div>
          ${isTeacher && !d.finished ? `<button type="button" class="btn btn-sm btn-ghost" data-hide="${esc(c.uid)}">隐藏</button>` : ""}
        </div>`,
      )
      .join("");
    panel.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2>实时弹幕（${d.chat?.length || 0}）</h2>
          ${
            isTeacher && !d.finished
              ? `<div class="row">
                   <button type="button" class="btn btn-sm" id="btnToggleChat">${d.chatPaused ? "恢复发言" : "暂停发言"}</button>
                   <button type="button" class="btn btn-sm btn-soft" id="btnWallFromTab">打开弹幕墙</button>
                 </div>`
              : ""
          }
        </div>
        ${
          d.finished
            ? ""
            : `<form id="chatForm" class="row" style="margin-bottom:14px">
                 <input id="chatInput" maxlength="160" placeholder="${d.chatPaused ? "教师已暂停学生发言" : "发送观点或提问（最多 160 字）"}" style="flex:1;margin:0">
                 <button type="submit" class="btn btn-primary">发送</button>
               </form>`
        }
        <div class="chat-log">${items || `<div class="empty-state">还没有弹幕，来发第一条吧。</div>`}</div>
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
    const tg = $("btnToggleChat");
    if (tg) tg.onclick = async () => { try { await api(d.chatPaused ? "resumeChat" : "pauseChat"); pullState(true); } catch (e) { say(e.message); } };
    const wf = $("btnWallFromTab");
    if (wf) wf.onclick = () => $("btnOpenWall")?.click();
    panel.querySelectorAll("[data-hide]").forEach((btn) => {
      btn.onclick = async () => { try { await api("hideChat", { uid: btn.dataset.hide }); say("已隐藏"); pullState(true); } catch (e) { say(e.message); } };
    });
  }

  function renderQuizTeacher(panel, d) {
    const quizzes = d.quizzes || [];
    const last = quizzes[quizzes.length - 1];
    const hasOpen = last && !last.closed;
    const statsHtml = quizzes
      .slice()
      .reverse()
      .map((q) => {
        const ans = q.answers || [];
        const total = ans.length;
        const okCount = ans.filter((a) => a.choice === q.correct).length;
        const acc = total ? Math.round((okCount / total) * 100) + "%" : "暂无作答";
        const bars = q.options
          .map((opt, i) => {
            const cnt = ans.filter((a) => a.choice === i).length;
            const pct = total ? Math.round((cnt / total) * 100) : 0;
            return `<div>
              <div class="row between"><span class="small">${String.fromCharCode(65 + i)}. ${esc(opt)} ${i === q.correct ? '<span class="pill pill-ok">正确</span>' : ""}</span><span class="small">${cnt} 人 (${pct}%)</span></div>
              <div class="bar-track"><div class="bar-fill ${i === q.correct ? "ok" : ""}" style="width:${pct}%"></div></div>
            </div>`;
          })
          .join("");
        return `<div class="card">
          <div class="card-head">
            <h3>${esc(q.question)}</h3>
            <span class="pill ${q.closed ? "pill-muted" : "pill-ok"}">${q.closed ? "已收题" : "作答中"}</span>
          </div>
          <p class="muted">作答 ${total} 人 · 正确率 ${acc}</p>
          ${bars}
          <div class="row" style="margin-top:8px">
            ${!q.closed && !d.finished ? `<button type="button" class="btn btn-sm btn-danger" data-stop="${esc(q.uid)}">立即收题</button>` : ""}
            <button type="button" class="btn btn-sm" data-csv="${esc(q.uid)}">导出统计 CSV</button>
          </div>
        </div>`;
      })
      .join("");

    panel.innerHTML = `
      <div class="home-grid">
        <div>${statsHtml || `<div class="card empty-state">尚未发布随堂测验，请在右侧创建题目或从题库抽题。</div>`}</div>
        <form class="card" id="quizForm">
          <div class="card-head">
            <h2>发布随堂测</h2>
            <button type="button" class="btn btn-sm btn-soft" id="btnPickBank">从 100 题库抽题</button>
          </div>
          <label>题干<textarea id="qStem" rows="3" maxlength="300" required placeholder="输入题目内容" ${hasOpen || d.finished ? "disabled" : ""}></textarea></label>
          <label>选项（每行一个，2–6 个）<textarea id="qOpts" rows="4" required placeholder="选项 A&#10;选项 B&#10;选项 C&#10;选项 D" ${hasOpen || d.finished ? "disabled" : ""}></textarea></label>
          <div class="two-col">
            <label>正确答案序号（从 1 开始）<input id="qCorrect" type="number" min="1" max="6" value="1" ${hasOpen || d.finished ? "disabled" : ""}></label>
            <label>限时<select id="qSec" ${hasOpen || d.finished ? "disabled" : ""}><option value="0">不限时</option><option value="30">30 秒</option><option value="60">60 秒</option></select></label>
          </div>
          <input type="hidden" id="qRef" value="0">
          <button type="submit" class="btn btn-primary btn-wide" ${hasOpen || d.finished ? "disabled" : ""}>${hasOpen ? "请先收题再发布新题" : "发布题目"}</button>
          <hr style="border:0;border-top:1px solid var(--border);margin:18px 0">
          <h3 style="margin-bottom:8px">本地预设草稿（不调用外部 AI）</h3>
          <div class="row">
            <button type="button" class="btn btn-sm" id="btnDraftQuiz">填入预设题目</button>
            <button type="button" class="btn btn-sm" id="btnDraftComment">复制预设点评</button>
          </div>
        </form>
      </div>
    `;

    $("btnPickBank").onclick = async () => {
      try {
        if (!bankData) bankData = await api("bank");
        const q = bankData.questions[Math.floor(Math.random() * bankData.questions.length)];
        $("qStem").value = q.stem;
        $("qOpts").value = q.options.join("\n");
        $("qCorrect").value = q.answer + 1;
        $("qRef").value = q.id;
        say(`已载入题库第 ${q.id} 题`);
      } catch (e) { say(e.message); }
    };
    $("btnDraftQuiz").onclick = () => {
      const dq = DRAFT_QUIZZES[Math.floor(Math.random() * DRAFT_QUIZZES.length)];
      $("qStem").value = dq.question;
      $("qOpts").value = dq.options.join("\n");
      $("qCorrect").value = dq.correct + 1;
      $("qRef").value = "0";
      say("已填入本地预设题目");
    };
    $("btnDraftComment").onclick = () => {
      const text = DRAFT_COMMENTS[Math.floor(Math.random() * DRAFT_COMMENTS.length)];
      navigator.clipboard?.writeText(text).then(() => say("已复制：" + text), () => say(text));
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
      btn.onclick = async () => { try { await api("stop", { uid: btn.dataset.stop }); say("已收题"); pullState(true); } catch (e) { say(e.message); } };
    });
    panel.querySelectorAll("[data-csv]").forEach((btn) => {
      btn.onclick = () => {
        const q = quizzes.find((x) => x.uid === btn.dataset.csv);
        if (!q) return;
        const rows = [["选项", "内容", "人数", "是否正确答案"]];
        q.options.forEach((opt, i) => {
          const cnt = (q.answers || []).filter((a) => a.choice === i).length;
          rows.push([String.fromCharCode(65 + i), `"${opt.replaceAll('"', '""')}"`, cnt, i === q.correct ? "是" : "否"]);
        });
        const blob = new Blob(["\uFEFF" + rows.map((r) => r.join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "quiz-stats.csv";
        a.click();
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
              ? `<p class="muted">已提交答案：${String.fromCharCode(65 + q.mine)}（等待收题揭晓）</p>`
              : "";
        return `<div class="card">
          <div class="card-head"><h3>${esc(q.question)}</h3><span class="pill ${q.closed ? "pill-muted" : "pill-ok"}">${q.closed ? "已结束" : "作答中"}</span></div>
          ${opts}${fb}
        </div>`;
      })
      .join("");
    panel.querySelectorAll("[data-ans-q]").forEach((btn) => {
      btn.onclick = async () => {
        try {
          await api("answer", { uid: btn.dataset.ansQ, choice: Number(btn.dataset.ansI) });
          say("已提交作答");
          pullState(true);
        } catch (e) { say(e.message); }
      };
    });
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
            <h2>Mulberry32 公平点名</h2>
            <div class="row">
              <button type="button" class="btn btn-primary btn-sm" id="btnCallOne" ${d.finished ? "disabled" : ""}>随机点名</button>
              <button type="button" class="btn btn-soft btn-sm" id="btnCallGame" ${d.finished ? "disabled" : ""}>破冰抽卡</button>
            </div>
          </div>
          <p class="muted">优先从被点次数最少的在席学生池中抽取，保存随机种子与候选池以供审计复核。</p>
          ${calls
            .slice()
            .reverse()
            .map(
              (c) => `<div class="chat-item"><div><strong>${esc(nameOf(c.num))}</strong> <span class="small">${esc(c.num)} · 种子 ${c.val?.seed}</span><p class="small">${esc(c.val?.task || "常规提问")} · 候选池 ${c.val?.pool?.length || 0} 人</p></div></div>`,
            )
            .join("") || `<div class="empty-state">暂无点名记录</div>`}
        </div>
        <div class="card">
          <div class="card-head"><h2>举手排队 & 课堂脉搏</h2></div>
          <p class="muted">听课节奏：跟得上 ${pulse[0]} · 稍快 ${pulse[1]} · 需再讲 ${pulse[2]}</p>
          ${hands.length ? hands.map((h) => `<div class="chat-item"><span><strong>${esc(nameOf(h.num))}</strong> (${esc(h.num)})</span><button type="button" class="btn btn-sm" data-done="${esc(h.uid)}">已解答</button></div>`).join("") : `<div class="empty-state">暂无举手提问</div>`}
        </div>
      </div>
    `;
    const c1 = $("btnCallOne");
    if (c1) c1.onclick = async () => { try { await api("call"); say("已完成公平点名"); pullState(true); } catch (e) { say(e.message); } };
    const cg = $("btnCallGame");
    if (cg) cg.onclick = async () => { try { await api("call", { game: true }); say("已抽取破冰任务"); pullState(true); } catch (e) { say(e.message); } };
    panel.querySelectorAll("[data-done]").forEach((btn) => {
      btn.onclick = async () => { try { await api("done", { uid: btn.dataset.done }); pullState(true); } catch (e) { say(e.message); } };
    });
  }

  function renderPulseStudent(panel, d) {
    const labels = ["跟得上", "稍微有点快", "请再讲一遍"];
    panel.innerHTML = `
      <div class="card">
        <h2>课堂理解节奏反馈</h2>
        <p class="muted">教师端将实时汇总匿名统计，帮助你调整授课节奏。</p>
        <div class="row" style="margin-top:12px">
          ${labels.map((lb, i) => `<button type="button" class="btn ${d.vote === i ? "btn-primary" : ""}" data-vote="${i}" style="flex:1">${lb}</button>`).join("")}
        </div>
        <hr style="border:0;border-top:1px solid var(--border);margin:20px 0">
        <h3>举手提问</h3>
        <button type="button" class="btn ${d.raised ? "btn-soft" : "btn-primary"} btn-wide" id="btnHand" ${d.raised ? "disabled" : ""}>${d.raised ? "已举手，请等待教师点名" : "我要举手提问"}</button>
      </div>
    `;
    panel.querySelectorAll("[data-vote]").forEach((btn) => {
      btn.onclick = async () => { try { await api("pulse", { choice: Number(btn.dataset.vote) }); say("反馈已发送"); pullState(true); } catch (e) { say(e.message); } };
    });
    const hb = $("btnHand");
    if (hb) hb.onclick = async () => { try { await api("hand"); say("已举手"); pullState(true); } catch (e) { say(e.message); } };
  }

  function renderSlidesTeacher(panel, d) {
    const pptLink = `${location.origin}/?room=${encodeURIComponent(roomId)}`;
    panel.innerHTML = `
      <div class="two-col">
        <div class="card">
          <div class="card-head"><h2>PPT 外链面板 & 课件放映</h2></div>
          <p class="muted">在 PowerPoint / WPS 中添加超链接指向以下地址，放映时即可一键拉起互动面板。</p>
          <input readonly value="${esc(pptLink)}">
          <div class="row">
            <button type="button" class="btn btn-primary btn-sm" id="btnCopyPPT">复制 PPT 外链</button>
            <button type="button" class="btn btn-soft btn-sm" id="btnStageFromTab">开始网页放映</button>
          </div>
          <p class="small" style="margin-top:10px">当前同步页码：${d.slide ? `第 ${d.slide.index} / ${d.slide.total} 页` : "尚未翻页联动"}</p>
        </div>
        <div class="card">
          <div class="card-head"><h2>数字教材嵌入（embed.js）</h2></div>
          <p class="muted">在教材 HTML 页面底部加入一行脚本即可启用本章随堂练：</p>
          <input readonly value='&lt;script src="/embed.js" data-chapter="ch01"&gt;&lt;/script&gt;'>
          <div class="row">
            <a class="btn btn-sm btn-soft" href="/textbook/ch01" target="_blank" rel="noopener">打开 ch01 演示页 ↗</a>
            <a class="btn btn-sm" href="/textbook/ch04" target="_blank" rel="noopener">打开 ch04 演示页 ↗</a>
          </div>
        </div>
      </div>
    `;
    $("btnCopyPPT").onclick = () => navigator.clipboard?.writeText(pptLink).then(() => say("已复制 PPT 外链"), () => say("复制失败"));
    $("btnStageFromTab").onclick = openStage;
  }

  function renderArchiveTeacher(panel, d) {
    panel.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2>过程化脱敏数据归档</h2>
          <span class="pill ${d.local ? "pill-ok" : "pill-muted"}">${d.local ? "本机教师可用" : "仅本机 127.0.0.1 可写"}</span>
        </div>
        <p class="muted">导出 7 个可读文本文件（roster / questions / answers / danmaku / rollcall / summary.json + summary.csv），自动对学号掩码、姓名替换与 SHA-256 匿名化。</p>
        <p class="small">定时归档状态：<strong>${esc(archiveStatusText)}</strong></p>
        <div class="row" style="margin-top:12px">
          <button type="button" class="btn btn-primary" id="btnSaveLocal" ${d.local ? "" : "disabled"}>立即保存到本地仓库</button>
          <button type="button" class="btn btn-soft" id="btnAutoOn" ${d.local ? "" : "disabled"}>开启 3 分钟自动归档</button>
          <button type="button" class="btn" id="btnAutoOff" ${d.local ? "" : "disabled"}>关闭自动归档</button>
          <button type="button" class="btn" id="btnPushGH" ${d.local ? "" : "disabled"}>推送到 GitHub 分支</button>
        </div>
      </div>
    `;
    const runMode = async (mode) => {
      try {
        const msg = await api("store", { mode });
        archiveStatusText = msg;
        say(msg);
        renderArchiveTeacher(panel, d);
      } catch (e) { say(e.message); }
    };
    $("btnSaveLocal").onclick = () => runMode("save");
    $("btnAutoOn").onclick = () => runMode("auto");
    $("btnAutoOff").onclick = () => runMode("off");
    $("btnPushGH").onclick = () => runMode("push");
  }

  /* ===== 弹幕墙与放映舞台 ===== */
  function updateWall() {
    const lane = $("wallLane");
    const empty = $("wallEmpty");
    const chats = stateData?.chat || [];
    empty.hidden = chats.length > 0;
    chats.forEach((c) => {
      if (seenChats.has(c.uid)) return;
      seenChats.add(c.uid);
      const el = document.createElement("div");
      el.className = "wall-bubble";
      el.style.top = (10 + Math.random() * 72) + "%";
      el.textContent = `${c.by}: ${c.text}`;
      lane.appendChild(el);
      setTimeout(() => el.remove(), 10500);
    });
  }

  function renderSlide() {
    const s = slides[slideIdx];
    $("slideCounter").textContent = `${slideIdx + 1} / ${slides.length}`;
    $("slideView").innerHTML = s.img
      ? `<img src="${esc(s.img)}" alt="">`
      : `<div><h1>${esc(s.title)}</h1><p>${esc(s.body)}</p></div>`;
    if (isTeacher && roomId) {
      api("slide", { index: slideIdx + 1, total: slides.length, slideTitle: s.title || "" }).catch(() => {});
    }
  }

  function openStage() {
    $("stage").hidden = false;
    renderSlide();
  }

  /* ===== 全局事件绑定 ===== */
  $("btnQuickBack").onclick = () => renderHome();
  $("btnCloseQR").onclick = () => $("qrDialog").close();
  $("btnCloseWall").onclick = () => $("wallDialog").close();
  $("btnStageClose").onclick = () => { $("stage").hidden = true; };
  $("btnStageQR").onclick = () => $("btnShowQR")?.click();
  $("btnSlidePrev").onclick = () => { slideIdx = Math.max(0, slideIdx - 1); renderSlide(); };
  $("btnSlideNext").onclick = () => { slideIdx = Math.min(slides.length - 1, slideIdx + 1); renderSlide(); };

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("stage").hidden) $("stage").hidden = true;
    }
  });

  // Boot
  if (isTeacher) {
    auth = { key: loadTeacherKey() };
    if (params.get("room")) {
      roomId = params.get("room");
      enterRoom();
    } else {
      renderHome();
    }
  } else {
    renderStudentJoin();
  }
})();
