// 数字教材嵌入组件（方向 4）
// embedScript：可注入任意教材章节页的单文件脚本（由 /embed.js 提供，也写入 05-实施成果/embed.js）
// textbookHtml：本地演示章节页（/textbook/<chapter>），用 <script src="/embed.js" data-chapter="..."> 注入组件
// practiceQuestions：按章节从 100 题题库确定性抽取 3 道随堂练（/v3/practice）

export function findChapter(bank, code) {
  return bank.chapters.find((c) => c.code === code) || bank.chapters[0];
}

export function practiceQuestions(bank, code) {
  const ch = findChapter(bank, code);
  let h = 0;
  for (const c of String(ch.code)) h = (h * 31 + c.charCodeAt(0)) % 9973;
  const picked = [0, 1, 2].map(
    (i) => bank.questions[(h + i * 19) % bank.questions.length],
  );
  return {
    chapter: { code: ch.code, title: ch.title, url: ch.url },
    questions: picked.map(({ id, stem, options, answer, explain }) => ({
      id, stem, options, answer, explain,
    })),
  };
}

const escHtml = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

export function textbookHtml(bank, code) {
  const ch = findChapter(bank, code);
  return `<!doctype html><html lang="zh-CN" data-chapter="${escHtml(ch.code)}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escHtml(ch.title)} · 数字教材嵌入演示</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f4ee;color:#1f2a3d;font:17px/1.9 Georgia,"Songti SC","Microsoft YaHei",serif}
main{max-width:760px;margin:0 auto;padding:48px 24px 120px}
.tag{font:13px/1.5 system-ui,sans-serif;color:#7a6a4f;letter-spacing:1px;text-transform:uppercase}
h1{font-size:34px;line-height:1.35;margin:8px 0 24px}
p{margin:0 0 18px}a{color:#2e57dd}
.note{background:#fff;border:1px solid #e4ddcd;border-radius:14px;padding:18px 20px;font-size:15px;color:#59657a}
code{font-family:Consolas,monospace;font-size:.9em;background:#efeadd;padding:1px 5px;border-radius:4px}
</style>
<main id="cf-textbook"><p class="tag">数字教材嵌入演示 · 本地章节页</p><h1>${escHtml(ch.title)}</h1>
<p>阅读本章时，右下角的「随堂练」由 <code>embed.js</code> 注入：脚本读取章节编码，向本地课堂服务请求本章 3 道随堂练，答题后即时给出对错与解析，做到「读到哪、练到哪」。</p>
<p class="note">本页是本仓库提供的本地演示页（仓库内没有课程 <code>html教材/</code> 源文件，因此未直接改动老师教材页）。实际部署时，在目标章节页加入 <code>&lt;script src="/embed.js" data-chapter="${escHtml(ch.code)}"&gt;&lt;/script&gt;</code> 即可；组件只使用独立的 <code>window.ClassFlowEmbed</code> 命名空间，不改动既有 <code>app.js</code>／<code>classflow.js</code> 的全局变量。</p>
<p><a href="${escHtml(ch.url)}" target="_blank" rel="noopener">在新标签打开在线原章节 ↗</a></p></main>
<script src="/embed.js" data-chapter="${escHtml(ch.code)}"></script></html>`;
}

export const embedScript = `(function(){
  if (window.ClassFlowEmbed) return;
  var script = document.currentScript || document.querySelector('script[src*="/embed.js"]');
  var chapter = (script && script.dataset.chapter) || document.documentElement.dataset.chapter || "ch01";
  var server = (script && script.dataset.server) || "";
  var state = { open: false, idx: 0, chosen: null, done: 0, data: null, loading: false, error: "" };
  var style = document.createElement("style");
  style.textContent = "#cf-embed-btn{position:fixed;right:18px;bottom:18px;z-index:2147483000;min-height:48px;padding:12px 20px;border:0;border-radius:999px;background:#2e57dd;color:#fff;font:600 15px/1 system-ui,sans-serif;box-shadow:0 8px 24px rgba(20,40,110,.28);cursor:pointer}" +
    "#cf-embed-btn:focus-visible,#cf-embed-panel button:focus-visible{outline:3px solid #ffbf47;outline-offset:2px}" +
    "#cf-embed-panel{position:fixed;right:18px;bottom:78px;z-index:2147483000;width:min(420px,calc(100vw - 24px));max-height:76vh;overflow:auto;background:#fff;color:#1f2a3d;border:1px solid #d9e1f2;border-radius:18px;box-shadow:0 18px 48px rgba(20,40,110,.25);padding:18px;font:15px/1.65 system-ui,'Microsoft YaHei',sans-serif}" +
    "#cf-embed-panel[hidden]{display:none}" +
    "#cf-embed-panel h2{font-size:17px;margin:0 0 4px;padding-right:64px}" +
    "#cf-embed-panel .cf-sub{color:#63728b;font-size:13px;margin:0 0 12px}" +
    "#cf-embed-panel .cf-close{position:absolute;top:12px;right:12px;min-height:32px;padding:4px 10px;border:1px solid #d9e1f2;border-radius:8px;background:#fff;color:#3054c8;cursor:pointer}" +
    "#cf-embed-panel .cf-q{font-weight:600;margin:8px 0 10px}" +
    "#cf-embed-panel .cf-opt{display:block;width:100%;text-align:left;min-height:44px;margin:6px 0;padding:10px 12px;border:1px solid #d9e1f2;border-radius:10px;background:#fff;color:#1f2a3d;cursor:pointer;font:inherit}" +
    "#cf-embed-panel .cf-opt:hover{background:#f2f6ff}" +
    "#cf-embed-panel .cf-opt.ok{border-color:#0d9972;background:#eaf8f3}" +
    "#cf-embed-panel .cf-opt.bad{border-color:#d0384e;background:#fff0f2}" +
    "#cf-embed-panel .cf-fb{margin:10px 0 4px;padding:10px 12px;border-radius:10px;background:#f4f7ff;font-size:14px}" +
    "#cf-embed-panel .cf-next{min-height:44px;margin-top:8px;padding:9px 16px;border:0;border-radius:10px;background:#2e57dd;color:#fff;font-weight:600;cursor:pointer}" +
    "#cf-embed-panel .cf-next[hidden]{display:none}";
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
      .catch(function(e){ state.loading = false; state.error = "随堂练暂时连不上本地课堂服务（" + e.message + "）"; render(); });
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
    panel.appendChild(text("h2", "", state.data ? "本章随堂练 · " + state.data.chapter.title : "本章随堂练"));
    panel.appendChild(text("p", "cf-sub", state.data ? "章节 " + chapter + " · 共 " + state.data.questions.length + " 题 · 答题即时判分" : "章节 " + chapter));
    if (state.loading) { panel.appendChild(text("p", "", "正在读取本章练习题…")); return; }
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
      b.textContent = String.fromCharCode(65 + i) + "　" + opt;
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
      var nx = text("button", "cf-next", state.idx >= state.data.questions.length - 1 ? "完成本章练习" : "下一题"); nx.type = "button"; nx.onclick = next; panel.appendChild(nx);
    }
  }
  btn.addEventListener("click", function(){
    if (state.open) return close();
    state.open = true; panel.hidden = false; btn.setAttribute("aria-expanded", "true");
    if (!state.data) load(); else render();
  });
  document.addEventListener("keydown", function(e){ if (e.key === "Escape" && state.open) close(); });
  window.ClassFlowEmbed = { version: "1.0", chapter: chapter, open: function(){ btn.click(); }, close: close };
})();`;
