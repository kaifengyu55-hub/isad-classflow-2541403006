(function(){
  if (window.ClassFlowEmbed) return;
  var script = document.currentScript || document.querySelector('script[src*="/embed.js"]');
  var chapter = (script && script.dataset.chapter) || document.documentElement.dataset.chapter || "ch01";
  var server = (script && script.dataset.server) || "";
  var state = { open: false, idx: 0, chosen: null, done: 0, data: null, loading: false, error: "" };
  var style = document.createElement("style");
  style.textContent =
    "#cf-embed-btn{position:fixed;right:20px;bottom:20px;z-index:2147483000;min-height:48px;padding:12px 20px;border:0;border-radius:12px;background:#3b5bdb;color:#fff;font:600 14px/1 system-ui,'Microsoft YaHei',sans-serif;box-shadow:0 10px 26px rgba(59,91,219,.34);cursor:pointer}" +
    "#cf-embed-btn:hover{background:#2f4ac0}" +
    "#cf-embed-btn:focus-visible,#cf-embed-panel button:focus-visible{outline:3px solid #f59f00;outline-offset:2px}" +
    "#cf-embed-panel{position:fixed;right:20px;bottom:80px;z-index:2147483000;width:min(430px,calc(100vw - 24px));max-height:78vh;overflow:auto;background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-radius:16px;box-shadow:0 18px 48px rgba(15,23,42,.2);padding:20px;font:14px/1.6 system-ui,'Microsoft YaHei',sans-serif}" +
    "#cf-embed-panel[hidden]{display:none}" +
    "#cf-embed-panel h2{font-size:16px;margin:0 0 4px;padding-right:64px}" +
    "#cf-embed-panel .cf-sub{color:#64748b;font-size:12px;margin:0 0 12px}" +
    "#cf-embed-panel .cf-close{position:absolute;top:14px;right:14px;min-height:32px;padding:4px 10px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafd;color:#475569;cursor:pointer}" +
    "#cf-embed-panel .cf-q{font-weight:600;margin:8px 0 12px;font-size:15px}" +
    "#cf-embed-panel .cf-opt{display:block;width:100%;text-align:left;min-height:44px;margin:6px 0;padding:10px 12px;border:1px solid #e2e8f0;border-radius:10px;background:#fff;color:#0f172a;cursor:pointer;font:inherit}" +
    "#cf-embed-panel .cf-opt:hover:not(:disabled){border-color:#3b5bdb;background:#eef2ff}" +
    "#cf-embed-panel .cf-opt.ok{border-color:#0ca678;background:#e6fcf5;color:#087f5b;font-weight:600}" +
    "#cf-embed-panel .cf-opt.bad{border-color:#dc2626;background:#fee2e2;color:#b91c1c}" +
    "#cf-embed-panel .cf-fb{margin:12px 0 4px;padding:10px 12px;border-radius:10px;background:#f8fafd;border:1px solid #e2e8f0;font-size:13px}" +
    "#cf-embed-panel .cf-next{min-height:42px;margin-top:10px;padding:8px 16px;border:0;border-radius:10px;background:#3b5bdb;color:#fff;font-weight:600;cursor:pointer}";
  document.head.appendChild(style);
  var btn = document.createElement("button");
  btn.id = "cf-embed-btn"; btn.type = "button"; btn.textContent = "随堂练 · " + chapter;
  btn.setAttribute("aria-expanded", "false"); btn.setAttribute("aria-controls", "cf-embed-panel");
  var panel = document.createElement("section");
  panel.id = "cf-embed-panel"; panel.hidden = true; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "本章随堂练");
  document.body.appendChild(btn); document.body.appendChild(panel);
  function close(){ state.open = false; panel.hidden = true; btn.setAttribute("aria-expanded", "false"); btn.focus(); }
  function load(){
    if (state.loading) return;
    state.loading = true; state.error = "";
    render();
    fetch(server + "/v3/practice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chapter: chapter }) })
      .then(function(r){ if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function(d){ state.data = d; state.idx = 0; state.chosen = null; state.done = 0; state.loading = false; render(); })
      .catch(function(e){ state.loading = false; state.error = "随堂练暂时连不上课堂服务（" + e.message + "）"; render(); });
  }
  function answer(i){
    if (state.chosen != null) return;
    state.chosen = i;
    if (i === state.data.questions[state.idx].answer) state.done++;
    render();
  }
  function next(){
    if (state.idx >= state.data.questions.length - 1) { close(); return; }
    state.idx++; state.chosen = null; render();
  }
  function text(tag, cls, txt){ var el = document.createElement(tag); if (cls) el.className = cls; el.textContent = txt; return el; }
  function render(){
    panel.textContent = "";
    var closeBtn = text("button", "cf-close", "关闭"); closeBtn.type = "button"; closeBtn.onclick = close; panel.appendChild(closeBtn);
    panel.appendChild(text("h2", "", state.data ? state.data.chapter.title : "本章随堂练"));
    panel.appendChild(text("p", "cf-sub", state.data ? "章节 " + chapter + " · 共 " + state.data.questions.length + " 题 · 即时判分" : "章节 " + chapter));
    if (state.loading) { panel.appendChild(text("p", "", "正在加载练习题…")); return; }
    if (state.error) {
      panel.appendChild(text("p", "cf-sub", state.error));
      var retry = text("button", "cf-next", "重试"); retry.type = "button"; retry.onclick = load; panel.appendChild(retry); return;
    }
    if (!state.data) return;
    var q = state.data.questions[state.idx];
    panel.appendChild(text("p", "cf-sub", "第 " + (state.idx + 1) + " / " + state.data.questions.length + " 题 · 已答对 " + state.done + " 题"));
    panel.appendChild(text("p", "cf-q", q.stem));
    q.options.forEach(function(opt, i){
      var b = document.createElement("button"); b.type = "button"; b.className = "cf-opt";
      b.textContent = String.fromCharCode(65 + i) + "  " + opt;
      if (state.chosen != null) {
        b.disabled = true;
        if (i === q.answer) b.className += " ok";
        else if (i === state.chosen) b.className += " bad";
      }
      b.onclick = function(){ answer(i); };
      panel.appendChild(b);
    });
    if (state.chosen != null) {
      var fb = text("div", "cf-fb", (state.chosen === q.answer ? "回答正确。" : "回答错误，正确答案是 " + String.fromCharCode(65 + q.answer) + "。") + " " + (q.explain || ""));
      panel.appendChild(fb);
      var nx = text("button", "cf-next", state.idx >= state.data.questions.length - 1 ? "完成练习" : "下一题"); nx.type = "button"; nx.onclick = next; panel.appendChild(nx);
    }
  }
  btn.addEventListener("click", function(){
    if (state.open) return close();
    state.open = true; panel.hidden = false; btn.setAttribute("aria-expanded", "true");
    if (!state.data) load(); else render();
  });
  document.addEventListener("keydown", function(e){ if (e.key === "Escape" && state.open) close(); });
  window.ClassFlowEmbed = { version: "2.0-go", chapter: chapter, open: function(){ btn.click(); }, close: close };
})();
