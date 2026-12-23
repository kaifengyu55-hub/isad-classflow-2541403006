export default function extras({
  $,
  api,
  send,
  esc,
  say,
  draw,
  card,
  teacher,
  abc,
  clock,
  percent,
  get,
  go,
}) {
  const btn = (k, t, cls = "") =>
    `<button type=button class="${cls}" data-pro="${k}">${t}</button>`;
  const built = [
    [
      "01 · 系统分析",
      "从真实课堂出发",
      "明确使用者、业务目标和可验证的成功标准。",
    ],
    [
      "02 · 需求建模",
      "谁在使用系统？",
      "教师发题 → 学生作答 → 系统校验 → 教师讲评",
    ],
    [
      "03 · 数据设计",
      "如何防止重复作答？",
      "课堂、题目和学生共同构成答卷唯一标识。",
    ],
    ["04 · 课堂实践", "验证设计", "用两台设备作答，对照选项分布与实际答卷。"],
  ];
  // 本地预设草稿语料（不调用外部 AI；教师可修改后再发布/使用）
  const QUESTION_DRAFTS = [
    {
      stem: "下列哪一项最能体现信息系统的整体性特征？",
      options: [
        "系统由若干要素简单相加构成",
        "各组成部分相互联系、相互制约并共同实现整体功能",
        "系统只关注硬件设备，不涉及人员与流程",
        "系统边界一旦确定就不能再调整",
      ],
      answer: 1,
      explain: "整体性强调要素之间的联系与整体功能，而非简单叠加。",
    },
    {
      stem: "在用例图中，两个用例之间的 include 关系表示？",
      options: [
        "被包含用例是可选的扩展行为",
        "基用例执行时一定会使用被包含用例",
        "两个用例必须由不同参与者发起",
        "被包含用例与基用例相互独立",
      ],
      answer: 1,
      explain: "include 表示基用例必然包含被包含用例的行为。",
    },
    {
      stem: "最适合描述订单状态随支付、发货等事件发生迁移的 UML 图是？",
      options: ["用例图", "类图", "状态图", "组件图"],
      answer: 2,
      explain: "状态图刻画对象在事件触发下的状态迁移。",
    },
    {
      stem: "总体设计中进行模块划分，最希望达到的目标是？",
      options: [
        "模块之间联系尽可能紧密，模块内部联系尽可能松散",
        "高内聚、低耦合",
        "让所有模块共享同一份数据表",
        "模块数量越多越好",
      ],
      answer: 1,
      explain: "模块划分追求高内聚、低耦合，以提高可维护性与可变更性。",
    },
    {
      stem: "关于关系数据库中的主键，下列说法正确的是？",
      options: [
        "一张表可以有多个主键值重复的行",
        "主键用于唯一标识表中的每一行记录",
        "主键必须由两个以上字段组成",
        "主键允许为空值",
      ],
      answer: 1,
      explain: "主键唯一标识行记录，不允许重复且不能为空。",
    },
    {
      stem: "在信息系统测试中，回归测试的主要目的是？",
      options: [
        "只测试新增加的功能，不关心旧功能",
        "验证修改后原有功能未被破坏",
        "用性能测试代替功能测试",
        "证明程序不存在任何缺陷",
      ],
      answer: 1,
      explain: "回归测试用于确认改动未引入新的回归缺陷、原有功能仍正常。",
    },
  ];
  function localComment(d) {
    const roster = d.roster.length || d.rows.length;
    const present = d.rows.length;
    const totalAnswers = d.quizzes.reduce((n, q) => n + q.answers.length, 0);
    const totalCorrect = d.quizzes.reduce(
      (n, q) => n + q.answers.filter((a) => a.choice === q.correct).length,
      0,
    );
    const rate = totalAnswers ? totalCorrect / totalAnswers : null;
    const weak = d.quizzes
      .map((q, i) => ({ i: i + 1, rate: q.answers.length ? q.answers.filter((a) => a.choice === q.correct).length / q.answers.length : null }))
      .filter((x) => x.rate != null && x.rate < 0.6);
    const lines = [];
    lines.push("【课堂点评草稿】");
    lines.push(
      "本节课签到 " +
        present +
        (roster ? " / " + roster + " 人" : " 人") +
        "，课堂出勤" +
        (!roster || present / roster >= 0.9 ? "整体良好，感谢同学们按时参与。" : "仍有少数同学未签到，请课后核实情况。"),
    );
    if (!d.quizzes.length) {
      lines.push("本节课以讲授与互动为主，暂未发布随堂题；建议课后结合本章重点完成自测。");
    } else if (rate >= 0.85) {
      lines.push("随堂 " + d.quizzes.length + " 题共收到 " + totalAnswers + " 份作答，正确率 " + Math.round(rate * 100) + "%，整体掌握扎实，可适当增加综合应用类练习。");
    } else if (rate >= 0.6) {
      lines.push("随堂 " + d.quizzes.length + " 题共收到 " + totalAnswers + " 份作答，正确率 " + Math.round(rate * 100) + "%，基本掌握但仍有巩固空间，建议针对易错项再举例说明。");
    } else {
      lines.push("随堂 " + d.quizzes.length + " 题共收到 " + totalAnswers + " 份作答，正确率 " + Math.round(rate * 100) + "%，部分知识点掌握不够牢固，建议放慢节奏、回顾关键概念后再做一次小测。");
    }
    if (weak.length)
      lines.push("需要重点回顾：" + weak.map((x) => "第 " + x.i + " 题（正确率 " + Math.round(x.rate * 100) + "%）").join("、") + "。");
    const slow = d.pulse && d.pulse[1] + d.pulse[2];
    const pulseTotal = d.pulse ? d.pulse.reduce((a, b) => a + b, 0) : 0;
    if (pulseTotal && slow / pulseTotal >= 0.35)
      lines.push("课堂脉搏显示较多同学反馈节奏偏快或希望重讲，下次课可用一个类比或实例再梳理本节难点。");
    if (d.chatAlerts && d.chatAlerts.length)
      lines.push("课堂讨论中出现 " + d.chatAlerts.length + " 条异常发言提醒，已按课堂规则处理，请同学们注意发言秩序。");
    lines.push("课后建议：对照教材完成本章练习，整理错题并在下次课前提交疑问。");
    lines.push("（本段为本地预设模板生成，未调用外部 AI；发布前请教师结合课堂实际修改。）");
    return lines.join("\n");
  }
  let slides = built,
    index = 0,
    bank,
    showQR = false,
    flying = true,
    seen = new Set(),
    offset = 0,
    report = "",
    query = "",
    selected = 1,
    draftText = "",
    draftIdx = 0;
  const labels = ["听懂了", "有点快", "再讲一遍"];
  function syncSlide() {
    if (stage.hidden || !get() || !slides.length) return;
    const s = slides[index];
    const title = typeof s === "string" ? "图片课件" : String(s[1] || "");
    Promise.resolve(
      send("slide", {
        index: index + 1,
        total: slides.length,
        slideTitle: title,
      }),
    ).catch(() => {});
  }
  const stage = document.createElement("section");
  stage.id = "stage";
  stage.hidden = true;
  stage.innerHTML =
    '<div id="slide"></div><div id="fly"></div><aside id="projection" hidden><canvas id="projectQR"></canvas><div id="projectLink"></div></aside><article id="questionLive" hidden></article><div id="tools">' +
    btn("prev", "上一页") +
    "<span id=pageNo></span>" +
    btn("next", "下一页") +
    btn("qr", "签到码") +
    btn("fly", "弹幕 · 开") +
    btn("publish", "发题 60 秒", "blue") +
    btn("speed", "快答 30 秒") +
    btn("exit", "退出") +
    '<span id="livePulse"></span></div>';
  document.body.append(stage);
  const lookup = (n) =>
    esc(
      get().rows.find((r) => r.num === n)?.name ||
        get().roster.find((r) => r.num === n)?.name,
    ) +
    " · " +
    esc(n);
  async function load() {
    if (!bank) bank = await api("bank");
    return bank;
  }
  function page() {
    const s = slides[index];
    $("slide").innerHTML =
      typeof s === "string"
        ? '<img alt="课件" src="' + s + '">'
        : "<div><span>" +
          esc(s[0]) +
          "</span><h1>" +
          esc(s[1]) +
          "</h1><div>" +
          esc(s[2]) +
          "</div></div>";
    $("pageNo").textContent = index + 1 + " / " + slides.length;
    if (!stage.hidden) syncSlide();
  }
  function exit() {
    if (document.fullscreenElement === stage) document.exitFullscreen();
    stage.hidden = true;
    showQR = false;
    $("projection").hidden = true;
    $("fly").replaceChildren();
  }
  function show() {
    stage.hidden = false;
    page();
    stage
      .requestFullscreen?.()
      .catch(() => say("已进入放映视图，可用 F11 全屏"));
    tick(get());
  }
  function reset() {
    exit();
    for (const s of slides) if (typeof s === "string") URL.revokeObjectURL(s);
    slides = built;
    index = 0;
    seen.clear();
    report = "";
    query = "";
    selected = 1;
  }
  function pulse(d) {
    const total = d.pulse.reduce((a, b) => a + b, 0);
    const slow = d.pulse[1] + d.pulse[2];
    return { total, slow, warning: total > 0 && slow / total >= 0.35 };
  }
  function tick(d) {
    offset = d.now - Date.now();
    if (stage.hidden) return;
    const visible = new Set(d.chat.map(m => m.uid));
    for (const el of [...$("fly").children])
      if (!visible.has(el.dataset.uid)) el.remove();
    const p = pulse(d);
    $("livePulse").textContent =
      (p.warning ? "请减速 · " : "") +
      "举手 " +
      d.hands.length +
      " · 到场 " +
      d.rows.length;
    for (const m of d.chat) {
      if (seen.has(m.uid)) continue;
      seen.add(m.uid);
      if (!flying || d.now - m.ts > 15000) continue;
      const item = document.createElement("div");
      item.dataset.uid = m.uid;
      item.textContent = m.text;
      item.style.top = 5 + (seen.size % 7) * 10 + "%";
      $("fly").append(item);
      setTimeout(() => item.remove(), 11000);
    }
    if (showQR && d.ends <= d.now) {
      showQR = false;
      $("projection").hidden = true;
    }
    const q = d.quizzes.at(-1);
    $("questionLive").hidden = !q || q.closed || showQR;
    if (q && !q.closed)
      $("questionLive").innerHTML =
        "<h2>" +
        esc(q.question) +
        "</h2>" +
        q.options
          .map((x, i) => "<div>" + abc[i] + "　" + esc(x) + "</div>")
          .join("") +
        "<p>" +
        q.answers.length +
        " 人作答 · <span class=remaining></span></p>" +
        btn("stop", "立即收题");
    countdown();
  }
  function countdown() {
    const q = get()?.quizzes?.at(-1);
    if (!q || q.closed) return;
    const left = Math.max(
      0,
      Math.ceil((q.deadline - Date.now() - offset) / 1000),
    );
    document
      .querySelectorAll(".remaining")
      .forEach(
        (n) =>
          (n.textContent = q.deadline
            ? left
              ? "剩余 " + left + " 秒"
              : "已截止"
            : "不限时"),
      );
    if (q.deadline && !left)
      document
        .querySelectorAll("[data-choice]")
        .forEach((n) => (n.disabled = true));
  }
  setInterval(countdown, 400);
  const chart = (q) => {
    const n = q.answers.length;
    const rate = n
      ? q.answers.filter((a) => a.choice === q.correct).length / n
      : 0;
    return (
      "<h3>" +
      esc(q.question) +
      '</h3><svg role="img" aria-label="选项人数和百分比" viewBox="0 0 400 ' +
      q.options.length * 30 +
      '" style="width:100%;max-width:570px">' +
      q.options
        .map((_, i) => {
          const v = q.answers.filter((a) => a.choice === i).length,
            y = i * 30;
          return `<text x="0" y="${y + 18}">${abc[i]}</text><rect x="24" y="${y + 4}" width="247" height="16" rx="6" fill="#edf2fc"/><rect x="24" y="${y + 4}" width="${(247 * v) / (n || 1)}" height="16" rx="6" fill="${q.correct === i ? "#0d9972" : "#416be9"}"/><text x="280" y="${y + 18}">${v} 人 · ${percent(v, n)}</text>`;
        })
        .join("") +
      "</svg><p>" +
      (!n
        ? "暂无作答"
        : "正确率 " +
          (rate * 100).toFixed(1) +
          "% · " +
          (rate < 0.6
            ? "建议重讲：对比正确项与易错项，换例再测。"
            : rate < 0.85
              ? "用反例澄清干扰项。"
              : "可进入下一知识点。")) +
      "</p>"
    );
  };
  function decorate(tab, panel) {
    const d = get(),
      q = d.quizzes.at(-1);
    let extra = "";
    if (!teacher && d.finished)
      extra = "<div class=card>本节课已结束，可查看答题记录和错题本。</div>";
    if (!teacher && d.task) extra += card("破冰任务", esc(d.task));
    if (teacher && pulse(d).warning)
      extra +=
        '<div class="card warn">节奏提醒 · 偏快与重讲达到 ' +
        percent(pulse(d).slow, pulse(d).total) +
        "，请减速讲解。</div>";
    if (teacher && d.hands.length && tab !== "脉搏")
      extra +=
        '<div class="row card">有 ' +
        d.hands.length +
        " 人等待提问" +
        btn("queue", "查看举手") +
        "</div>";
    if (q && !q.closed)
      extra +=
        '<section class="card row"><b>课堂作答中 · <span class=remaining></span></b>' +
        btn("quiz", "查看题目") +
        "</section>";
    if (tab === "课件")
      panel = card(
        "课件放映",
        '<p>支持 JPG、PNG、WebP 多图与每页一张图片的 PPTX。方向键翻页，Q 显示签到码，Esc 退出。课件仅保存在本次页面。</p><input id=deck type=file multiple accept=".pptx,image/jpeg,image/png,image/webp"><p id=deckInfo>共 ' +
          slides.length +
          " 页 · 可在题库选择放映题目</p><div class=row>" +
          btn("show", "全屏放映", "blue") +
          btn("built", "使用内置课件") +
          btn("speed", "30 秒真题快答") +
          "</div>",
      );
    if (tab === "脉搏") {
      if (teacher) {
        const p = pulse(d);
        panel =
          card(
            "节奏反馈 · " + p.total + " 人",
            labels
              .map(
                (x, i) =>
                  '<div class="row record">' +
                  x +
                  "<b>" +
                  d.pulse[i] +
                  " 人 · " +
                  percent(d.pulse[i], p.total) +
                  "</b></div>",
              )
              .join("") +
              '<h3 class="' +
              (p.warning ? "warn" : "") +
              '">' +
              (p.warning
                ? "请减速，建议回顾上一知识点"
                : "等待反馈或保持节奏") +
              " · 偏快与重讲 " +
              percent(p.slow, p.total) +
              "</h3>",
          ) +
          card(
            "举手队列",
            d.hands
              .map(
                (h) =>
                  '<div class="row record">' +
                  lookup(h.num) +
                  " · " +
                  clock(h.ts) +
                  btn("done:" + h.uid, "已解答") +
                  "</div>",
              )
              .join("") || "暂无举手",
          );
      } else
        panel = card(
          "现在的课堂节奏如何？",
          "<div class=row>" +
            labels
              .map((x, i) => btn("vote:" + i, x, d.vote === i ? "blue" : ""))
              .join("") +
            "</div><p>再次点击可更新反馈，每人只计最后一次。</p>" +
            btn("hand", d.raised ? "已举手，等待老师回应" : "举手提问", "wide"),
        );
    }
    if (tab === "题库")
      panel = card("ISAD · 100 道教材单选题", "<div id=library>加载中…</div>");
    if (tab === "错题本") {
      const errors = d.quizzes.filter(
        (x) => x.closed && x.mine != null && x.mine !== x.correct,
      );
      panel = card(
        "本课错题 · " + errors.length,
        errors
          .map(
            (x) =>
              "<div class=record><h3>" +
              esc(x.question) +
              "</h3>你的选择 " +
              abc[x.mine] +
              " · 正确答案 " +
              abc[x.correct] +
              " " +
              esc(x.options[x.correct]) +
              "<p>" +
              esc(x.explain || "教师自拟题，请参考课堂讲解。") +
              "</p></div>",
          )
          .join("") || "暂无错题",
      );
    }
    if (tab === "点名") {
      const c = d.calls.at(-1);
      panel =
        card(
          "课堂破冰",
          "<div class=row>" +
            btn("game", "真心话大冒险") +
            btn("speed", "30 秒真题快答") +
            "</div>" +
            (c?.val.task
              ? "<h3>" + lookup(c.num) + " · " + esc(c.val.task) + "</h3>"
              : "") +
            "<p>参与自愿，可跳过。抽取沿用公平点名规则。</p>",
        ) +
        panel +
        card(
          "复核抽签",
          d.calls
            .map((c) => {
              let a = (c.val.seed + 0x6d2b79f5) | 0,
                z = Math.imul(a ^ (a >>> 15), a | 1);
              z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
              const f = c.val.algorithm
                ? ((z ^ (z >>> 14)) >>> 0) / 4294967296
                : c.val.seed / 4294967296;
              return (
                "<details><summary>" +
                clock(c.ts) +
                " · " +
                (c.val.algorithm || "旧版") +
                " · " +
                (c.val.pool[Math.floor(f * c.val.pool.length)] === c.num
                  ? "校验通过"
                  : "不一致") +
                "</summary>种子 " +
                c.val.seed +
                " · 候选顺序 " +
                c.val.pool.map(esc).join("、") +
                "</details>"
              );
            })
            .join("") || "抽取后显示候选顺序与复算结果",
        );
    }
    if (tab === "考勤") {
      const members = d.roster.length ? d.roster : d.rows;
      panel =
        '<div class="card row"><b>课堂号 ' +
        esc(d.roomCode) +
        "</b>" +
        btn("show", "放映课件", "blue") +
        btn("teacherLink", "教师换设备") +
        btn("pptLink", "复制 PPT 外链") +
        btn("speed", "30 秒快答") +
        "</div>" +
        panel +
        card(
          "考勤调整 · 六态考勤与备注（请假、缺勤不参与抽取）",
          members
            .map(
              (r) =>
                '<div class="record row">' +
                lookup(r.num) +
                " · " +
                esc(r.major || "未填写") +
                '<select style="width:auto;margin:0" data-person="' +
                esc(r.num) +
                '">' + (!r.status&&!d.rows.some(x=>x.num===r.num)?'<option selected disabled>未签到</option>':'')+
                ["正常", "请假", "缺勤", "迟到", "早退", "其他"]
                  .map(
                    (x) =>
                      "<option " +
                      (r.status === x ? "selected" : "") +
                      ">" +
                      x +
                      "</option>",
                  )
                  .join("") +
                '</select><input maxlength="100" data-remark="' +
                esc(r.num) +
                '" style="width:130px;margin:0" placeholder="备注" value="' +
                esc(r.remark || "") +
                '"></div>',
            )
            .join("") || "暂无名单",
        );
    }
    if (tab === "报告") {
      panel =
        panel +
        card(
          "智能草稿 · 本地预设语言（不调用外部 AI）",
          "<p>按当前课堂数据生成教师点评草稿，教师可修改后使用；不联网、不调用任何大模型接口。</p><div class=row>" +
            btn("draft:comment", "生成点评草稿", "blue") +
            btn("draftcopy", "复制点评草稿") +
            "</div><pre id=draftBox style=\"white-space:pre-wrap;background:#f4f7ff;border-radius:10px;padding:12px;margin:8px 0 0;font:14px/1.7 inherit\">" +
            esc(draftText || "点击「生成点评草稿」生成本地预设语言草稿") +
            "</pre>",
        ) +
        card("逐题诊断", d.quizzes.map(chart).join("") || "暂无测验") +
        card(
          "课堂归档 · 七份文件",
          d.local
            ? "<div class=row>" +
                btn("store:local", "保存到电脑") +
                btn("store:auto", "每 3 分钟保存") +
                btn("store:off", "关闭定时") +
                btn("store:push", "推送到 GitHub") +
                "</div><p id=archiveMsg>" +
                esc(report) +
                "</p><small>仅教师电脑可用。定时保存至本机；「推送到 GitHub」推送脱敏但保留题目、选项、答案与弹幕文本的完整 7 文件版（姓名、学号与 8–12 位数字已替换）。</small>"
            : "请在教师电脑使用 127.0.0.1 地址保存归档。",
        );
    }
    return extra + panel;
  }
  function library() {
    if (!$("library")) return;
    $("library").innerHTML =
      "<details><summary>在线教材 · 章节直达</summary>" +
      bank.chapters
        .map(
          (c) =>
            '<p><a target=_blank rel=noopener href="' +
            esc(c.url) +
            '">' +
            esc(c.title) +
            '</a> · <a href="/textbook/' +
            esc(c.code) +
            '" target="_blank" rel="noopener">本地嵌入页</a></p>',
        )
        .join("") +
      '</details><input id=searchBank placeholder="题号、关键词或分类"><div id=cards></div>';
    $("searchBank").value = query;
    $("searchBank").oninput = () => {
      query = $("searchBank").value.trim();
      list();
    };
    list();
  }
  function list() {
    $("cards").innerHTML =
      bank.questions
        .filter(
          (q) =>
            !query ||
            String(q.id) === query ||
            q.stem.includes(query) ||
            q.category.includes(query),
        )
        .map(
          (q) =>
            "<div class=record><h3>" +
            q.id +
            " · " +
            esc(q.stem) +
            "</h3>" +
            q.options.map((x, i) => abc[i] + " " + esc(x)).join("<br>") +
            "<details><summary>参考解析</summary>" +
            abc[q.answer] +
            " · " +
            esc(q.explain) +
            "</details><div class=row>" +
            btn(
              "pick:" + q.id,
              selected === q.id ? "已选为放映题" : "选为放映题",
            ) +
            btn("issue:" + q.id, "发布 60 秒", "blue") +
            "</div></div>",
        )
        .join("") || "无匹配题目";
  }
  function after(tab) {
    countdown();
    if (tab === "题库")
      load()
        .then(library)
        .catch((e) => say(e.message));
    if (tab === "报告" && get().local && !report)
      api("store", { mode: "status" })
        .then((x) => {
          if ($("archiveMsg")) $("archiveMsg").textContent = x;
        })
        .catch((e) => say(e.message));
  }
  async function publish(n, seconds) {
    const q = (await load()).questions[n - 1];
    if (get().quizzes.some((q) => !q.closed)) throw Error("请先收题");
    showQR = false;
    $("projection").hidden = true;
    await send("quiz", {
      question: q.stem,
      options: q.options,
      correct: q.answer,
      ref: q.id,
      seconds,
    });
    if (stage.hidden) go("答题");
    if (seconds === 60) selected = (n % 100) + 1;
  }
  document.addEventListener("click", async (e) => {
    const key = e.target.closest("[data-pro]")?.dataset.pro;
    if (!key) return;
    const [op, v] = key.split(":");
    try {
      if (op === "quiz") go("答题");
      if (op === "queue") go("脉搏");
      if (
        op === "teacherLink" &&
        confirm("该链接可以管理所有课堂，仅可发送到你自己的设备。确定复制？")
      ) {
        const link = new URL(get().link).origin + "/" + location.hash;
        try {
          await navigator.clipboard.writeText(link);
          say("已复制教师链接");
        } catch {
          prompt("仅限教师本人", link);
        }
      }
      if (op === "draft:comment" || op === "draft") {
        draftText = localComment(get());
        if ($("draftBox")) $("draftBox").textContent = draftText;
        say("已生成本地点评草稿");
      }
      if (op === "draftcopy") {
        if (!draftText) {
          draftText = localComment(get());
          if ($("draftBox")) $("draftBox").textContent = draftText;
        }
        try {
          await navigator.clipboard.writeText(draftText);
          say("已复制点评草稿");
        } catch {
          prompt("点评草稿", draftText);
        }
      }
      if (op === "draftq") {
        const q = QUESTION_DRAFTS[draftIdx++ % QUESTION_DRAFTS.length];
        if ($("question")) {
          $("question").value = q.stem;
          $("options").value = q.options.join("\n");
          $("correct").value = String(q.answer);
          say("已填入预设题目草稿，请修改确认后发布");
        } else {
          say("请先切换到「答题」标签并收题后再填入草稿");
        }
      }
      if (op === "pptLink") {
        const link = new URL(get().link);
        const ppt =
          link.origin +
          "/?room=" +
          encodeURIComponent(link.searchParams.get("join") || "") +
          location.hash;
        try {
          await navigator.clipboard.writeText(ppt);
          say("已复制 PPT 外链，可在 PowerPoint 中设为超链接或动作按钮");
        } catch {
          prompt("PPT 外链地址", ppt);
        }
      }
      if (op === "show") show();
      if (op === "exit") exit();
      if (op === "built") {
        reset();
        go("课件");
      }
      if (op === "prev" || op === "next") {
        index =
          (index + (op === "prev" ? -1 : 1) + slides.length) % slides.length;
        page();
      }
      if (op === "qr") {
        if (get().ends <= get().now && !get().finished) {
          if (!confirm("签到已截止，重新开放 5 分钟？")) return;
          await send("slides");
        }
        if (get().finished) return;
        showQR = !showQR;
        $("projection").hidden = !showQR;
        draw($("projectQR"));
        $("projectLink").textContent = get().shortLink;
        tick(get());
      }
      if (op === "fly") {
        flying = !flying;
        $("fly").hidden = !flying;
        if (!flying) $("fly").replaceChildren();
        e.target.closest("button").textContent = flying ? "弹幕 · 开" : "弹幕 · 关";
      }
      if (op === "stop") await send("stop", { uid: get().quizzes.at(-1).uid });
      if (op === "pick") {
        selected = +v;
        list();
      }
      if (op === "issue" || op === "publish") await publish(+v || selected, 60);
      if (op === "speed")
        await publish(1 + Math.floor(Math.random() * 100), 30);
      if (op === "vote") await send("pulse", { choice: +v });
      if (op === "hand") await send("hand");
      if (op === "done") await send("done", { uid: v });
      if (op === "game") await send("call", { game: true });
      if (op === "store") {
        if (
          v === "push" &&
          !confirm(
            "将脱敏后的完整课堂归档（7 份文件，含清洗后的题干、选项、答案与弹幕文本）推送到已配置的 GitHub 归档分支。请确认允许推送。",
          )
        )
          return;
        report = await api("store", { mode: v });
        if ($("archiveMsg")) $("archiveMsg").textContent = report;
      }
    } catch (err) {
      say(err.message);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (stage.hidden) return;
    const key = {
      ArrowRight: "next",
      ArrowLeft: "prev",
      Escape: "exit",
      q: "qr",
      Q: "qr",
    }[e.key];
    if (key) {
      e.preventDefault();
      stage.querySelector('[data-pro="' + key + '"]').click();
    }
  });
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && !stage.hidden) exit();
  });
  document.addEventListener("change", async (e) => {
    if (e.target.dataset.person)
      return send("status", {
        num: e.target.dataset.person,
        status: e.target.value,
      });
    if (e.target.dataset.remark != null)
      return send("remark", {
        num: e.target.dataset.remark,
        remark: e.target.value,
      });
    if (e.target.id !== "deck") return;
    try {
      const files = Array.from(e.target.files).sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }),
      );
      if (!files.length) return;
      const pages = [];
      for (const file of files) {
        if (/\.pptx$/i.test(file.name)) {
          const parts = fflate.unzipSync(
            new Uint8Array(await file.arrayBuffer()),
            {
              filter: (x) =>
                /^ppt\/(slides\/|media\/|presentation.xml|_rels\/)/.test(
                  x.name,
                ),
            },
          );
          const xml = (p) =>
            new DOMParser().parseFromString(
              new TextDecoder().decode(parts[p]),
              "application/xml",
            );
          const rels = (p) =>
            Array.from(xml(p).getElementsByTagNameNS("*", "Relationship"));
          const ordered = Array.from(
            xml("ppt/presentation.xml").getElementsByTagNameNS("*", "sldId"),
          ).map((s) =>
            rels("ppt/_rels/presentation.xml.rels")
              .find((r) => r.getAttribute("Id") === s.getAttribute("r:id"))
              ?.getAttribute("Target")
              ?.split("/")
              .pop(),
          );
          for (const slide of ordered) {
            const refs = rels("ppt/slides/_rels/" + slide + ".rels");
            const pics = Array.from(
              xml("ppt/slides/" + slide).getElementsByTagNameNS("*", "blip"),
            )
              .map((b) =>
                refs
                  .find(
                    (r) => r.getAttribute("Id") === b.getAttribute("r:embed"),
                  )
                  ?.getAttribute("Target")
                  ?.split("/")
                  .pop(),
              )
              .filter((x) => /\.(png|jpe?g|webp)$/i.test(x));
            if (pics.length !== 1)
              throw Error(
                "请先将 PPT 各页导出为图片，或使用每页仅一张图的 PPTX",
              );
            const name = pics[0];
            const bytes = parts["ppt/media/" + name];
            if (!bytes) throw Error("图片缺失");
            pages.push(
              new Blob([bytes], {
                type: /png$/i.test(name)
                  ? "image/png"
                  : /webp$/i.test(name)
                    ? "image/webp"
                    : "image/jpeg",
              }),
            );
          }
        } else if (/^image\/(png|jpeg|webp)$/.test(file.type)) pages.push(file);
      }
      if (!pages.length) throw Error("未找到图片课件");
      for (const s of slides) if (typeof s === "string") URL.revokeObjectURL(s);
      slides = pages.map((f) => URL.createObjectURL(f));
      index = 0;
      if ($("deckInfo"))
        $("deckInfo").textContent = "已导入 " + slides.length + " 页";
    } catch (e) {
      say(e.message);
    }
  });
  return { tick, show, reset, decorate, after };
}
