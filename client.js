export default function client(extras) {
  const $ = (id) => document.getElementById(id),
    esc = (v) =>
      String(v ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
  const date = (t) => new Date(t).toLocaleString("zh-CN", { hour12: false }),
    clock = (t) => date(t).split(" ").pop();
  const random = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(18)), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
  const join = new URLSearchParams(location.search).get("join"),
    teacher = !join;
  if (teacher && location.hostname === "127.0.0.1")
    setInterval(() => fetch("/classflow-alive", {cache:"no-store"}).catch(() => {}), 30000);
  let id = join,
    auth = {},
    data,
    tab = teacher ? "考勤" : "答题",
    timer,
    previous = "",
    pending = false,
    toast,
    delay = 2000;
  function say(x) {
    $("msg").textContent = x;
    clearTimeout(toast);
    toast = setTimeout(() => ($("msg").textContent = ""), 4000);
  }
  async function api(op, args = {}) {
    const r = await fetch("/v3/" + op + "?r=" + random(), {
      cache: "no-store",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...auth, ...args }),
      signal: AbortSignal.timeout?.(op === "store" ? 90000 : 12000),
    });
    const v = await r.json();
    if (!r.ok) throw Error(v);
    return v;
  }
  const hero = (a, b) =>
    `<div class=hero><svg viewBox="0 0 360 180"><circle cx="200" cy="100" r="132" fill="#ffffff0b"/><circle cx="200" cy="100" r="100" stroke="#ffffff25" fill="none"/><g transform="translate(35,4) rotate(-9 160 90)"><path d="M80 82V124Q158 175 236 124V82" fill="#92b1ff"/><path d="M30 73L158 19L290 73L158 130Z" fill="#edf4ff"/><path d="M158 73L262 90V133" stroke="#febf54" stroke-width="6" fill="none"/><circle cx="262" cy="135" r="9" fill="#ffca67"/></g><path d="M65 12v28m-14-14h28M325 95v22m-11-11h22" stroke="#92e8ff" stroke-width="4"/></svg><h1>${esc(a)}</h1><p>${esc(b)}</p></div>`;
  function parse() {
    const lines = $("people")
        .value.replace(/^\uFEFF/, "")
        .split(/\r?\n/),
      seen = new Set(),
      result = [];
    lines.forEach((s, i) => {
      if (!s.trim()) return;
      const [num, name, major, ...rest] = s.trim().split(/\s*[,，\t]\s*|\s+/);
      if (!result.length && num === "学号" && name === "姓名") return;
      if (
        rest.length ||
        !/^\w[\w-]{0,31}$/.test(num) ||
        !name ||
        name.length > 32 ||
        seen.has(num.toUpperCase())
      )
        throw Error("名单第 " + (i + 1) + " 行格式错误或学号重复");
      seen.add(num.toUpperCase());
      result.push({ num, name, major: major || "未填写" });
    });
    if (result.length > 500) throw Error("最多 500 人");
    return result;
  }
  async function home() {
    pro.reset();
    id = null;
    clearTimeout(timer);
    $("room").hidden = true;
    $("home").hidden = false;
    $("home").innerHTML =
      hero("我的课堂", "发起签到，和学生一起进入互动课堂。") +
      `<div class=grid><section class=card><div class=row><h2>课堂记录</h2><small id=total></small></div><div id=list>正在同步…</div></section><section class=card><h2>新建课堂</h2><form id=create><label>课程名称<input required maxlength=50 id=course placeholder="例如：信息系统分析与设计"></label><label>扫码签到时长<select id=duration>${[2, 5, 10, 15, 30, 60].map((x) => "<option " + (x === 10 ? "selected" : "") + " value=" + x + ">" + x + " 分钟</option>").join("")}</select></label><details><summary>导入学生名单（可选）</summary><small>仅限名单内学生签到。支持学号、姓名、专业三列，第三列可空。</small><input type=file accept=".csv,.txt" id=file><textarea id=people rows=4 placeholder="学号,姓名,专业&#10;001,张同学"></textarea><small id=preview></small></details><button class="blue wide">创建并发起签到</button></form><p style="margin-top:18px">持有管理链接即可查看名单。请保密并隐藏地址栏。局域网 HTTP 仅限可信网络与模拟数据。</p><button id=save>复制管理链接</button></section></div>`;
    $("list").insertAdjacentHTML(
      "beforebegin",
      '<input id="findCourse" placeholder="按课名、日期或课堂号查找">',
    );
    $("findCourse").oninput = () => {
      for (const btn of $("list").querySelectorAll("button"))
        btn.hidden = !btn.textContent
          .toLowerCase()
          .includes($("findCourse").value.trim().toLowerCase());
    };
    $("save").insertAdjacentHTML(
      "beforebegin",
      '<button id="quick" class="blue wide" type="button">一键开课并放映</button>',
    );
    $("quick").onclick = () => {
      if (!$("course").value.trim())
        $("course").value = "ISAD · " + date(Date.now());
      quick = true;
      $("create").requestSubmit();
    };
    $("save").onclick = () => copy(location.href);
    $("people").oninput = () => {
      const lines = $("people")
        .value.split(/\r?\n/)
        .map((t) => t.trim().split(/[,，\t\s]+/));
      const nums = lines.map((a) => a[0].toUpperCase());
      const duplicates = lines
        .map((r, i) =>
          nums[i] && nums.indexOf(nums[i]) !== nums.lastIndexOf(nums[i])
            ? '<div style="color:#ae1026;background:#ffeded">第 ' +
              (i + 1) +
              " 行 · 重复学号 " +
              esc(r[0]) +
              "</div>"
            : "",
        )
        .join("");
      if (duplicates) {
        $("preview").innerHTML = duplicates;
        return;
      }
      try {
        $("preview").textContent =
          "有效名单 " +
          parse().length +
          " 人 · 专业未填写 " +
          parse().filter((r) => r.major === "未填写").length +
          " 人";
      } catch (e) {
        $("preview").textContent = e.message;
      }
    };
    $("file").onchange = async () => {
      if ($("file").files[0]) {
        $("people").value = await $("file").files[0].text();
        $("people").oninput();
      }
    };
    $("create").onsubmit = async (e) => {
      e.preventDefault();
      const btn = e.submitter;
      btn.disabled = true;
      try {
        const r = await api("create", {
          title: $("course").value,
          minutes: +$("duration").value,
          roster: parse(),
        });
        enter(r.id);
        if (quick) {
          quick = false;
          autoShow = true;
        }
      } catch (e) {
        say(e.message);
      } finally {
        quick = false;
        btn.disabled = false;
      }
    };
    const courses = await api("courses");
    if (!$("list")) return;
    $("total").textContent = courses.length + " 次课堂";
    $("list").innerHTML =
      courses
        .map(
          (c) =>
            `<button class=course data-room="${c.id}"><div>${esc(c.title)}<br><small>${date(c.started)} · ${esc(c.id.replace("cf-", "").slice(0, 8))}</small></div><span class=pill>${c.finished ? "已结束" : c.ends > Date.now() ? "签到中" : "查看课堂"}</span></button>`,
        )
        .join("") ||
      "<div class=empty>还没有课堂记录<br><small>创建第一堂课后，学生即可扫码加入</small></div>";
  }
  async function student() {
    $("role").textContent = "学生端";
    $("back").hidden = $("finish").hidden = true;
    $("home").className = "mobile";
    $("room").className = "mobile";
    const saved = localStorage["class-" + id];
    if (saved) {
      auth = JSON.parse(saved);
      enter(id);
      return;
    }
    try {
      const info = await api("info");
      $("home").innerHTML =
        hero(info.title, "学生签到") +
        `<form class=card id=enroll><label>姓名<input required maxlength=32 id=nameBox></label><label>学号<input required id=num maxlength=32></label><p>教师可查看姓名、学号、作答与发言。签到后请留在当前浏览器参与课堂。</p><label><input style="width:auto" type=checkbox id=remember> 私人设备记住我，下次扫码自动签到</label><button class="blue wide">签到并进入课堂</button></form>`;
      $("enroll").onsubmit = async (e) => {
        e.preventDefault();
        e.submitter.disabled = true;
        try {
          auth = { num: $("num").value.trim(), token: random() };
          await api("join", { name: $("nameBox").value.trim() });
          if ($("remember").checked)
            localStorage.cfProfile = JSON.stringify({
              num: auth.num,
              name: $("nameBox").value.trim(),
            });
          else localStorage.removeItem("cfProfile");
          localStorage["class-" + id] = JSON.stringify(auth);
          say("签到成功");
          enter(id);
        } catch (err) {
          say(err.message);
          e.submitter.disabled = false;
        }
      };
      if (localStorage.cfProfile) {
        const profile = JSON.parse(localStorage.cfProfile);
        $("nameBox").value = profile.name;
        $("num").value = profile.num;
        $("remember").checked = true;
        $("enroll").requestSubmit();
      }
    } catch (e) {
      $("home").innerHTML =
        "<section class=card>" + esc(e.message) + "</section>";
    }
  }
  function enter(room) {
    pro.reset();
    id = room;
    data = null;
    previous = "";
    tab = teacher ? "考勤" : "答题";
    delete $("formArea").dataset.template;
    $("home").hidden = true;
    $("room").hidden = false;
    for (const x of ["title", "stats", "notice", "panel", "tabs", "formArea"])
      $(x).innerHTML = "";
    poll();
  }
  let pollSeq = 0;
  async function poll() {
    const seq = ++pollSeq;
    clearTimeout(timer);
    const room = id;
    if (!room) return;
    try {
      const d = await api("state");
      if (room !== id || seq !== pollSeq) return;
      data = d;
      delay = 2000;
      $("status").textContent =
        (teacher ? "" : "已签到 · ") +
        (d.finished ? "课堂已结束" : "同步于 " + clock(Date.now()));
      $("title").textContent = d.title;
      $("finish").hidden = !teacher || !!d.finished;
      pro.tick(d);
      const sig =
        JSON.stringify({ ...d, now: 0, qr: null }) + tab + (d.ends > d.now);
      if (previous !== sig) {
        render();
        previous = sig;
      }
    } catch (e) {
      delay = Math.min(30000, delay * 2);
      $("status").textContent = "同步失败，正在重试 · " + e.message;
    }
    if (id === room && seq === pollSeq) timer = setTimeout(poll, delay);
  }
  function draw(el) {
    const n = data.size;
    el.width = el.height = (n + 8) * 8;
    const ctx = el.getContext("2d");
    ctx.fillStyle = "#102240";
    data.qr.forEach((v, i) => {
      if (v) ctx.fillRect(((i % n) + 4) * 8, (Math.floor(i / n) + 4) * 8, 8, 8);
    });
  }
  function remaining() {
    if (!$("timer")) return;
    const t = Math.max(
      0,
      Math.ceil((data.ends - data.now - (Date.now() - sync)) / 1000),
    );
    $("timer").textContent =
      "剩余 " + Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0");
  }
  let sync = 0;
  setInterval(remaining, 500);
  const card = (title, body) =>
    "<section class=card><h2>" + title + "</h2>" + body + "</section>";
  const empty = (s) => "<div class=empty>" + s + "</div>";
  const stat = (a, b) =>
    "<div><small>" + a + "</small><b class=num>" + b + "</b></div>";
  const abc = "ABCDEF";
  const action = (op, text, cls = "") =>
    `<button class="${cls}" data-op="${op}">${text}</button>`;
  let quick = false,
    autoShow = false;
  const pro = extras({
    $,
    api,
    send,
    esc,
    say,
    draw,
    action,
    card,
    teacher,
    abc,
    date,
    clock,
    percent,
    random,
    get: () => data,
    go: (x) => {
      tab = x;
      previous = "";
      render();
    },
  });
  function render() {
    const d = data,
      { rows, roster, quizzes, calls, finished } = d;
    const last = quizzes.at(-1),
      open = last && !last.closed;
    $("notice").innerHTML = d.called
      ? card(
          "轮到你了",
          "老师在 " + clock(d.called) + " 点到了你，请准备回答。",
        )
      : "";
    if (teacher)
      $("stats").innerHTML =
        '<div class="card row">' +
        stat("已签到", rows.length) +
        stat("未签到", roster.length ? roster.length - rows.length : "—") +
        stat("随堂题", quizzes.length) +
        stat("点名次数", calls.length) +
        "</div>";
    $("tabs").innerHTML = (
      teacher
        ? ["考勤", "课件", "脉搏", "题库", "答题", "点名", "弹幕", "报告"]
        : ["答题", "脉搏", "弹幕", "错题本"]
    )
      .map(
        (x) =>
          `<button data-tab="${x}" class="${tab === x ? "active" : ""}">${x}${open && x === "答题" ? " · 进行中" : ""}</button>`,
      )
      .join("");
    let panel = "",
      form = "";
    const label = (n) =>
      esc(rows.find((r) => r.num === n)?.name) + " · " + esc(n);
    if (tab === "考勤") {
      const active = d.ends > d.now && !finished;
      const absent = roster.filter((r) => !rows.some((x) => x.num === r.num));
      panel =
        "<div class=grid>" +
        card(
          "签到名单",
          rows
            .map(
              (r) =>
                `<div class="record row">${label(r.num)}<small>${clock(r.ts)}</small></div>`,
            )
            .join("") || empty("等待学生扫码签到"),
        ) +
        "<div>" +
        card(
          active ? "扫码加入" : "签到已关闭",
          active
            ? `<div class=center><canvas id=qr></canvas><div id=timer></div><p>${d.link.startsWith("http:") ? "手机连接同一局域网，在系统浏览器打开" : "使用手机相机扫码加入"}</p><p style="overflow-wrap:anywhere"><b>${esc(d.shortLink)}</b></p></div><div class=row>${action("screen", "全屏投码", "blue")}${action("copy", "学生链接")}${action("close", "停止签到")}</div>`
            : "<p>已签到学生可继续参与，直到教师结束课堂。</p>",
        ) +
        (absent.length
          ? card(
              "未签到",
              absent.map((r) => esc(r.name) + " · " + esc(r.num)).join("<br>"),
            )
          : "") +
        "</div></div>";
    }
    if (tab === "点名")
      panel =
        card(
          "公平点名",
          "<p>优先从已签到且被点次数最少的同学中随机抽取。</p><div class=center><h1>" +
            (calls.length ? label(calls.at(-1).num) : "等待抽取") +
            "</h1>" +
            (!finished ? action("call", "随机点名", "blue") : "") +
            "</div>",
        ) +
        card(
          "点名记录",
          calls
            .slice()
            .reverse()
            .map(
              (c) =>
                '<div class="record row">' +
                label(c.num) +
                "<small>" +
                clock(c.ts) +
                " · 候选 " +
                c.val.pool.length +
                " 人 · 种子 " +
                c.val.seed +
                "</small></div>",
            )
            .join("") || empty("暂无记录"),
        );
    if (tab === "答题") {
      if (teacher && !finished && !open)
        form = `<form class=card id=quiz><h2>发布单选题</h2><input required id=question maxlength=300 placeholder="输入题干"><label>选项（每行一个，2 至 6 项）<textarea required id=options rows=3 placeholder="选项一&#10;选项二"></textarea></label><label>正确答案<select id=correct>${[...abc].map((x, i) => "<option value=" + i + ">" + x + "</option>").join("")}</select></label><button class=blue>发布题目</button></form>`;
      panel =
        quizzes
          .slice()
          .reverse()
          .map((q) => {
            const total = q.answers?.length;
            return card(
              esc(q.question) +
                (q.closed && q.explain
                  ? "<p>解析 · " + esc(q.explain) + "</p>"
                  : ""),
              "<p>" +
                (q.closed ? "已收题" : "作答中") +
                (teacher
                  ? " · " +
                    (total
                      ? total +
                        " 人已答 · 正确率 " +
                        percent(
                          q.answers.filter((a) => a.choice === q.correct)
                            .length,
                          total,
                        )
                      : "暂无作答")
                  : "") +
                "</p>" +
                q.options
                  .map((x, i) => {
                    const count = q.answers?.filter(
                      (a) => a.choice === i,
                    ).length;
                    const txt = abc[i] + "　" + esc(x);
                    if (teacher)
                      return (
                        "<div class=row><span>" +
                        txt +
                        (i === q.correct ? " ✓" : "") +
                        "</span><b>" +
                        count +
                        " 人 · " +
                        percent(count, total) +
                        ' </b></div><div class=bar><div style="width:' +
                        (100 * count) / (total || 1) +
                        '%"></div></div>'
                      );
                    return `<button data-choice="${i}" data-uid="${q.uid}" class="wide ${i === q.correct ? "correct" : i === q.mine ? "active" : ""}" ${q.closed || q.mine != null ? "disabled" : ""}>${txt}</button>`;
                  })
                  .join("") +
                (teacher
                  ? q.closed
                    ? ""
                    : action("stop", "收题并公布答案", "blue")
                  : `<p>${q.mine != null ? "已提交 " + abc[q.mine] : "未作答"} ${q.closed ? " · 正确答案 " + abc[q.correct] : ""}</p>`),
            );
          })
          .join("") ||
        (!teacher ? card("随堂答题", empty("已签到，等待老师发布题目")) : "");
    }
    if (tab === "答题" && teacher && quizzes.length)
      panel = action("quizCSV", "导出逐题统计 CSV", "wide") + panel;
    if (tab === "弹幕") {
      if (!finished)
        form =
          '<form class=card id=chat><label for=message>发弹幕 · 最多 160 字，每 2 秒一条</label><input id=message required maxlength=160 placeholder="输入问题或想法，按回车发送"><button class=blue>发送弹幕</button></form>';
      panel = card(
        "课堂弹幕 · " + d.chat.length + (d.chatPaused ? " · 已暂停" : ""),
        (teacher ? action("wall","投屏弹幕墙","blue") + (finished ? "" : action(d.chatPaused ? "resumeChat" : "pauseChat", d.chatPaused ? "恢复发送" : "暂停发送")) : "<small>投屏不显示姓名，教师可查看发言人。</small>") +
        (d.chat
          .slice()
          .reverse()
          .map(
            (x) =>
              "<div class=record><small>" +
              esc(x.by) +
              " · " +
              clock(x.ts) +
              "</small>" + (teacher && !finished ? '<button class="cfHide" data-op="hideChat" data-uid="'+esc(x.uid)+'">隐藏</button>' : "") + "<div style='overflow-wrap:anywhere'>" +
              esc(x.text) +
              "</div></div>",
          )
          .join("") || empty("还没有弹幕，来发第一条吧")),
      );
    }
    if (tab === "报告") {
      const a = summary();
      panel =
        card(
          "学情概览",
          "<div class=row>" +
            stat(
              "签到率",
              roster.length
                ? Math.round((rows.length / roster.length) * 100) + "%"
                : "—",
            ) +
            stat("作答数", a.answers) +
            stat("答对数", a.correct) +
            stat(
              "正确率",
              a.answers ? Math.round((a.correct / a.answers) * 100) + "%" : "—",
            ) +
            "</div><p>正确率按已提交答案计算。完整名单仅供教师保存。</p><div class=row>" +
            action("csv", "导出成绩 CSV", "blue") +
            action("json", "导出课堂详情") +
            action("archive", "下载脱敏归档数据") +
            "</div>",
        ) +
        card(
          "个人表现",
          results()
            .map(
              (r) =>
                '<div class="record row">' +
                esc(r[1]) +
                " · " +
                esc(r[0]) +
                "<small>" +
                r[2] +
                " · 答对 " +
                r[4] +
                "/" +
                r[3] +
                " · 点名 " +
                r[5] +
                "</small></div>",
            )
            .join("") || empty("暂无记录"),
        );
    }
    if ($("formArea").dataset.template !== form) {
      $("formArea").innerHTML = form;
      $("formArea").dataset.template = form;
    }
    if ($("message")) {
      $("message").disabled = $("chat").querySelector("button").disabled = d.chatPaused;
      $("message").placeholder = d.chatPaused ? "教师已暂停弹幕" : "输入问题或想法，按回车发送";
    }
    if ($("cfWall")?.hasAttribute("open")) refreshWall();
    const keepSearch =
      tab === "题库" &&
      document.activeElement === $("searchBank") &&
      $("searchBank");
    const pos = keepSearch?.selectionStart;
    $("panel").innerHTML = pro.decorate(tab, panel);
    if (keepSearch)
      queueMicrotask(() =>
        queueMicrotask(() => {
          if ($("searchBank")) {
            $("searchBank").focus({ preventScroll: true });
            $("searchBank").setSelectionRange(pos, pos);
          }
        }),
      );
    pro.after(tab);
    if (autoShow) {
      autoShow = false;
      pro.show();
    }
    if ($("qr")) {
      draw($("qr"));
      sync = Date.now();
      remaining();
    } else document.querySelector("dialog").close?.();
  }
  function percent(n, d) {
    return d ? ((100 * n) / d).toFixed(1) + "%" : "—";
  }
  function results() {
    return (data.roster.length ? data.roster : data.rows).map((r) => {
      const answers = data.quizzes.filter((q) =>
        q.answers.some((a) => a.num === r.num),
      );
      const mark = data.rows.find((x) => x.num === r.num);
      return [
        r.num,
        r.name,
        r.status && r.status !== "正常" ? r.status : mark ? "已签到" : "未签到",
        answers.length,
        answers.filter((q) =>
          q.answers.some((a) => a.num === r.num && a.choice === q.correct),
        ).length,
        data.calls.filter((c) => c.num === r.num).length,
        mark ? date(mark.ts) : "",
        r.major || "未填写",
        percent(
          answers.filter((q) =>
            q.answers.some((a) => a.num === r.num && a.choice === q.correct),
          ).length,
          answers.length,
        ),
        ...data.quizzes.map((q) => {
          const a = q.answers.find((a) => a.num === r.num);
          return !a
            ? "未答"
            : abc[a.choice] + (q.correct === a.choice ? " ✓" : " ×");
        }),
      ];
    });
  }
  function summary() {
    const a = results();
    return {
      started: data.started,
      registered: data.roster.length,
      attendance: data.rows.length,
      questions: data.quizzes.length,
      answers: a.reduce((s, r) => s + r[3], 0),
      correct: a.reduce((s, r) => s + r[4], 0),
      calls: data.calls.length,
      discussion: data.chat.length,
      counts: data.quizzes.map((q) =>
        q.options.map((_, i) => q.answers.filter((a) => a.choice === i).length),
      ),
    };
  }
  function download(name, body) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body]));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function copy(x) {
    try {
      await navigator.clipboard.writeText(x);
      say("已复制");
    } catch {
      prompt("复制链接", x);
    }
  }
  function refreshWall() {
    const wall = $("cfWall");
    wall.querySelector("strong").textContent = data.finished ? "课堂已结束" : data.chatPaused ? "已暂停发送" : "讨论中";
    const list = wall.querySelector("section");
    const visible = new Set(data.chat.map(m => m.uid));
    for (const item of list.querySelectorAll("article"))
      if (!visible.has(item.dataset.uid)) item.remove();
    const incoming = list.seen ? data.chat : data.chat.slice(-12);
    const seen = list.seen || new Set();
    list.seen = visible;
    const speed = Math.max(95, window.innerWidth / 9);
    const now = performance.now();
    for (const msg of incoming) {
      if (seen.has(msg.uid)) continue;
      const lane = list.free.indexOf(Math.min(...list.free));
      const item = document.createElement("article");
      item.dataset.uid = msg.uid;
      item.textContent = msg.text;
      item.style.top = ((lane + 0.5) * 100 / list.free.length) + "%";
      item.style.setProperty("--tone", ["#78f4dc","#ffe49b","#d9c1ff","#9cdcff"][lane % 4]);
      list.append(item);
      const width = item.offsetWidth;
      const delay = Math.max(0, list.free[lane] - now);
      item.style.animationDuration = ((window.innerWidth + width) / speed) + "s";
      item.style.animationDelay = delay + "ms";
      list.free[lane] = now + delay + (width + 72) * 1000 / speed;
      item.addEventListener("animationend", () => item.remove(), { once: true });
    }
  }
  function openWall() {
    const wall = document.createElement("dialog");
    wall.id = "cfWall";
    wall.innerHTML = '<form method="dialog"><button>退出投屏</button></form><strong></strong><h1>课堂弹幕</h1><section aria-live="polite"></section>';
    wall.onclose = () => wall.remove();
    document.body.append(wall);

    if (wall.showModal) wall.showModal();
    else {
      wall.setAttribute("open","");
      wall.style.cssText = "display:block;position:fixed;inset:0;z-index:9999";
    }
    const tracks = wall.querySelector("section");
    tracks.free = Array(Math.max(1,Math.min(8,Math.floor(tracks.clientHeight / 78)))).fill(0);
    refreshWall();
    wall.querySelector("button").onclick = e => { e.preventDefault(); wall.remove(); };
  }
  async function send(op, args = {}) {
    if (pending) return;
    pending = true;
    try {
      await api(op, args);
      if (op === "chat" && $("message")) $("message").value = "";
      await poll();
    } catch (e) {
      say(e.message);
    } finally {
      pending = false;
    }
  }
  document.addEventListener("submit", (e) => {
    if (e.target.id === "quiz") {
      e.preventDefault();
      send("quiz", {
        question: $("question").value.trim(),
        options: $("options")
          .value.split("\n")
          .map((x) => x.trim())
          .filter(Boolean),
        correct: +$("correct").value,
      });
    }
    if (e.target.id === "chat") {
      e.preventDefault();
      send("chat", { message: $("message").value.trim() });
    }
  });
  $("finish").onclick = () => {
    if (confirm("结束课堂将停止签到、作答和讨论，确定结束？")) send("finish");
  };
  $("back").onclick = () => home().catch((e) => say(e.message));
  document.querySelector("dialog").onclose = () => {
    if (document.fullscreenElement) document.exitFullscreen();
  };
  $("dismiss").onclick = () => document.querySelector("dialog").close();
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const { room, choice, uid, op, tab: t } = btn.dataset;
    if (room) return enter(room);
    if (t) {
      tab = t;
      previous = "";
      render();
      return;
    }
    if (choice != null) return send("answer", { uid, choice: +choice });
    if (!op) return;
    if (op === "wall") return openWall();
    if (op === "pauseChat" || op === "resumeChat") return send(op);
    if (op === "hideChat") return send(op, { uid });
    if (op === "copy") return copy(data.link);
    if (op === "screen") {
      draw($("large"));
      $("help").textContent = data.link.startsWith("http:")
        ? "连接同一 Wi-Fi，用系统相机扫码或在浏览器输入"
        : "扫码或打开学生链接";
      $("short").textContent = data.shortLink;
      const dlg = document.querySelector("dialog");
      dlg.showModal();
      dlg.requestFullscreen?.().catch(() => say("请隐藏地址栏后投屏"));
      return;
    }
    if (op === "quizCSV") {
      const lines = [["题号", "选项", "人数", "占比", "作答人数", "正确率"]];
      data.quizzes.forEach((q, index) => {
        const n = q.answers.length;
        q.options.forEach((_, i) =>
          lines.push([
            index + 1,
            abc[i],
            q.answers.filter((a) => a.choice === i).length,
            percent(q.answers.filter((a) => a.choice === i).length, n),
            n,
            percent(q.answers.filter((a) => a.choice === q.correct).length, n),
          ]),
        );
      });
      return download(
        "逐题统计.csv",
        "\uFEFF" + lines.map((x) => x.join(",")).join("\r\n"),
      );
    }
    if (op === "csv")
      return download(
        "课堂成绩.csv",
        "\uFEFF" +
          [
            [
              "学号",
              "姓名",
              "状态",
              "作答",
              "答对",
              "点名",
              "签到时间",
              "专业",
              "正确率",
              ...data.quizzes.map((q, i) => "第" + (i + 1) + "题"),
            ],
            ...results(),
          ]
            .map((row) =>
              row
                .map(
                  (x, i) =>
                    '"' +
                    (typeof x === "string" && (i === 0 || /^\s*[=+@-]/.test(x))
                      ? "'"
                      : "") +
                    String(x).replaceAll('"', '""') +
                    '"',
                )
                .join(","),
            )
            .join("\r\n"),
      );
    if (op === "archive")
      return download("summary.json", JSON.stringify(summary(), null, 2));
    if (op === "json") {
      const { rows, roster, quizzes, calls, chat, title, started } = data;
      return download(
        "课堂详情.json",
        JSON.stringify(
          { title, started, rows, roster, quizzes, calls, chat },
          null,
          2,
        ),
      );
    }
    if (op === "close" && !confirm("停止新学生签到？已签到学生仍可互动。"))
      return;
    send(op, { uid: data.quizzes.at(-1)?.uid });
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && id && data) poll();
  });
  if (teacher) {
    auth.key = location.hash.slice(1) || localStorage.teacher || random();
    localStorage.teacher = auth.key;
    location.hash = auth.key;
    home().catch((e) => say(e.message));
  } else student();
}
