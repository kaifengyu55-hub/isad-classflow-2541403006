/* ===========================================================
   ClassFlow v2.0 · 《信息系统分析与设计》课堂悬浮条
   优化内容：
   - [A1] 名单导入健壮性：重复学号高亮、非法学号行号提示、专业缺省补全、成功/跳过汇总
   - [A2] 云端互动可靠性：ID 集合双重去重、连续失败熔断降级、可见时补拉、无定时器叠加
   - [A3] 教师身份改进：对接加盐 SHA-256 与一次性课堂码，UI 明确安全边界
   - [A4] 答题统计增强：选项占比 + 正确率 + 防重复作答 + 智能学情提示 + CSV 导出 + 空状态
   - [A5] 方向1+2：可复现公平随机点名 + 过程化课堂数据规范入仓（含学号脱敏与仓库可配置）
   =========================================================== */
(function(){
  "use strict";

  var STORE_KEY = "isad_classflow_roster_v1";
  var SESSION_KEY = "isad_classflow_prompted_v1";
  var QMETA_KEY = "isad_classflow_qmeta_v2";
  var ROLLCALL_KEY = "isad_classflow_rollcall_v2";
  var REPO_CFG_KEY = "isad_classflow_repo_cfg_v2";
  var ROSTER_URL = "../%E9%80%89%E8%AF%BE%E5%90%8D%E5%8D%95.json";
  var REPO_FILE = "选课名单.json";
  var XLSX_LIB = "../vendor/xlsx.full.min.js";
  var DB_NAME = "isad-classflow";
  var GH_TOKEN_KEY = "isad_classflow_github_token_v1";
  var PROTECTED_REPO = "DSDH-ar/ISAD";
  var STATUS = ["正常", "请假", "缺勤", "迟到", "早退", "其他"];
  var STATUS_CODE = {"正常":"normal", "请假":"leave", "缺勤":"absent", "迟到":"late", "早退":"early", "其他":"other"};
  var SEEDS = [
    "欢迎来到《信息系统分析与设计》课堂",
    "ClassFlow 弹幕已开启，请文明发言",
    "有疑问可以课后在课程仓库提 Issue",
    "第 1—9 章实验共用同一项目主线",
    "记得保存学习进度与练习证据"
  ];

  var state = {
    roster: {课程:"信息系统分析与设计", 更新时间:"", 学生:[]},
    modal: null,
    lastFocus: null,
    toastTimer: null,
    danmakuOn: false,
    danmakuTimer: null,
    rosterView: {filter:"全部", keyword:""},
    xlsxPromise: null,
    githubToken: "",
    repoCfg: {ownerRepo:"kaifengyu55-hub/isad-classflow-2541403006", branch:"main", maskSid:true, autoArchive:false},
    autoArchiveTimer: null,
    questionMeta: {},
    answeredQids: {},
    rollCallLog: [],
    live: {
      dmStop: null,
      qStop: null,
      lastDm: 0,
      lastQ: 0,
      seenDmIds: {},
      seenQIds: {},
      currentQ: 0,
      degraded: false,
      visibilityBound: false
    }
  };

  function cloud(){ return window.ClassFlowCloud || null; }

  /* ---------------- 通用工具 ---------------- */
  function esc(v){
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function trim(v){ return String(v == null ? "" : v).trim(); }
  function byId(id){ return document.getElementById(id); }
  function decodeURIComponentSafe(s){
    try { return decodeURIComponent(s); } catch(e){ return s; }
  }
  function baseHref(){
    try { return decodeURIComponent(location.pathname).indexOf("html教材") > -1 ? "" : "../html教材/"; }
    catch(e){ return ""; }
  }
  function isHomepage(){
    return /index\.html$/.test(location.pathname) && decodeURIComponentSafe(location.pathname).indexOf("html教材") > -1;
  }
  function todayStr(){
    var d = new Date();
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + "-" + (m < 10 ? "0" + m : m) + "-" + (day < 10 ? "0" + day : day);
  }
  function maskStudentId(sid){
    var s = trim(sid);
    if(/^\d{8,12}$/.test(s)){
      return s.slice(0, 3) + "****" + s.slice(-3);
    }
    return s;
  }
  function toast(msg, type){
    if(typeof document === "undefined") return;
    var t = byId("cfToast");
    if(!t){
      t = document.createElement("div");
      t.id = "cfToast";
      t.className = "cf-toast";
      t.setAttribute("role", "status");
      t.setAttribute("aria-live", "polite");
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.className = "cf-toast show" + (type ? " " + type : "");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function(){ t.className = "cf-toast"; }, 3200);
  }

  /* ---------------- 名单解析与 [A1] 健壮性校验 ---------------- */
  function detectDelimiter(line){
    var s = String(line || "");
    var tabs = (s.match(/\t/g) || []).length;
    var commas = (s.match(/,/g) || []).length;
    var cn = (s.match(/，/g) || []).length;
    var semi = (s.match(/;/g) || []).length;
    var best = null, max = 0;
    if(tabs > max){ best = "\t"; max = tabs; }
    if(commas > max){ best = ","; max = commas; }
    if(cn > max){ best = "，"; max = cn; }
    if(semi > max){ best = ";"; max = semi; }
    return best;
  }
  function parseCsvLine(line){
    var out = [], cur = "", quoted = false;
    for(var i = 0; i < line.length; i++){
      var c = line.charAt(i);
      if(c === '"'){
        if(quoted && line.charAt(i + 1) === '"'){ cur += '"'; i++; }
        else quoted = !quoted;
      }else if(c === "," && !quoted){
        out.push(cur.trim()); cur = "";
      }else cur += c;
    }
    out.push(cur.trim());
    return out;
  }
  function splitLine(line, delim){
    if(delim === null) return line.trim().split(/\s{2,}/).map(trim);
    if(delim === ",") return parseCsvLine(line);
    return line.split(delim).map(trim);
  }
  function pick(o, keys){
    for(var i = 0; i < keys.length; i++){
      var v = o[keys[i]];
      if(v !== undefined && v !== null && v !== "") return v;
    }
    return "";
  }
  function normalizeData(data){
    var arr = Array.isArray(data) ? data : ((data && (data.学生 || data.students || data.data)) || []);
    if(!Array.isArray(arr)) return [];
    return arr.map(function(o){
      return {
        序号: pick(o, ["序号", "no", "NO", "index", "order"]),
        学号: pick(o, ["学号", "studentId", "student_id", "sid", "id", "ID"]),
        姓名: pick(o, ["姓名", "name", "Name"]),
        专业: pick(o, ["专业", "major", "Major", "院系"]),
        状态: pick(o, ["状态", "status", "statusText"]),
        备注: pick(o, ["备注", "note", "remark"])
      };
    });
  }
  function parseRosterText(text){
    var t = String(text || "").trim();
    if(!t) return {header:[], rows:[], hasHeader:false};
    if(t.charAt(0) === "[" || t.charAt(0) === "{"){
      var data;
      try { data = JSON.parse(t); }
      catch(e){ throw new Error("JSON 解析失败：" + e.message); }
      var arr = normalizeData(data);
      if(!arr.length) throw new Error("JSON 中没有读到学生记录");
      var keys = ["序号", "学号", "姓名", "专业", "状态", "备注"];
      return {
        header: keys,
        rows: arr.map(function(s){ return keys.map(function(k){ return s[k] || ""; }); }),
        hasHeader: true,
        json: true
      };
    }
    var lines = t.split(/\r?\n/).filter(function(l){ return l.trim(); });
    var delim = detectDelimiter(lines[0]);
    var matrix = lines.map(function(l){ return splitLine(l, delim); });
    var width = 0;
    matrix.forEach(function(r){ if(r.length > width) width = r.length; });
    if(width > 12) width = 12;
    matrix.forEach(function(r){ while(r.length < width) r.push(""); });
    var hasHeader = matrix[0].some(function(c){
      return /学号|姓名|专业|序号|student|name|major|^id$|^no\.?$/i.test(trim(c));
    });
    var header = hasHeader ? matrix[0].slice(0, width) : [];
    if(!hasHeader){ for(var i = 0; i < width; i++) header.push("第" + (i + 1) + "列"); }
    var rows = hasHeader ? matrix.slice(1) : matrix;
    return {header:header, rows:rows, hasHeader:hasHeader, delimiter:delim};
  }
  function guessMapping(parsed){
    var g = {};
    var patterns = {
      学号: /学号|student\s*id|^id$|^sno$|^no\./i,
      姓名: /姓名|名字|^name$/i,
      专业: /专业|major|院系/i,
      状态: /状态|考勤|status/i,
      备注: /备注|说明|note|remark/i,
      序号: /序号|^no\.?$|编号|index|序/i
    };
    ["学号", "姓名", "专业", "状态", "备注", "序号"].forEach(function(k){
      for(var i = 0; i < parsed.header.length; i++){
        if(g[k] === undefined && patterns[k].test(trim(parsed.header[i]))) g[k] = i;
      }
    });
    if(!parsed.hasHeader){
      if(parsed.header.length >= 4){ g.序号 = 0; g.学号 = 1; g.姓名 = 2; g.专业 = 3; }
      else if(parsed.header.length === 3){ g.学号 = 0; g.姓名 = 1; g.专业 = 2; }
      else if(parsed.header.length === 2){ g.学号 = 0; g.姓名 = 1; }
    }
    return g;
  }

  function isValidStudentId(sid){
    return /^\d{8,12}$/.test(trim(sid));
  }

  /* [A1] 统一名单校验器：检测重复学号、非法学号（非 8-12 位数字）、缺失专业自动补「未填写」 */
  function validateRosterRows(parsed, mapping, existingList){
    var existingSeen = {};
    (existingList || []).forEach(function(s){
      if(s && s.学号) existingSeen[String(s.学号)] = true;
    });
    var batchSeen = {};
    var valid = [];
    var skipped = [];
    var rowMeta = [];
    var filledMajorCount = 0;
    var rowOffset = parsed.hasHeader ? 2 : 1;

    (parsed.rows || []).forEach(function(row, idx){
      var lineNo = idx + rowOffset;
      var sid = mapping.学号 !== undefined ? trim(row[mapping.学号]) : "";
      var name = mapping.姓名 !== undefined ? trim(row[mapping.姓名]) : "";
      var rawMajor = mapping.专业 !== undefined ? trim(row[mapping.专业]) : "";
      var rawStatus = mapping.状态 !== undefined ? trim(row[mapping.状态]) : "";
      var remark = mapping.备注 !== undefined ? trim(row[mapping.备注]) : "";
      var no = mapping.序号 !== undefined ? trim(row[mapping.序号]) : "";

      if(!sid && !name){
        skipped.push({line: lineNo, reason: "空行（学号与姓名均为空）", type: "empty"});
        rowMeta.push({line: lineNo, status: "skip", type: "empty", message: "第 " + lineNo + " 行：空行已跳过"});
        return;
      }
      if(mapping.学号 !== undefined && !isValidStudentId(sid)){
        skipped.push({line: lineNo, sid: sid, name: name, reason: "学号格式非法（需为 8–12 位数字）", type: "invalid_sid"});
        rowMeta.push({line: lineNo, status: "skip", type: "invalid_sid", message: "第 " + lineNo + " 行：学号“" + (sid || "空") + "”非法（需 8–12 位数字）"});
        return;
      }
      if(sid && (existingSeen[sid] || batchSeen[sid])){
        var dupSrc = existingSeen[sid] ? "与现有名单学号重复" : "与本次导入前文重复";
        skipped.push({line: lineNo, sid: sid, name: name, reason: "重复学号（" + dupSrc + "）", type: "duplicate"});
        rowMeta.push({line: lineNo, status: "skip", type: "duplicate", message: "第 " + lineNo + " 行：学号 " + sid + " 重复（" + dupSrc + "）"});
        return;
      }
      var majorFilled = !rawMajor;
      var major = majorFilled ? "未填写" : rawMajor;
      if(majorFilled) filledMajorCount++;
      var record = {
        序号: no || (valid.length + 1),
        学号: sid || ("—" + (valid.length + 1)),
        姓名: name || "（未填）",
        专业: major,
        状态: STATUS.indexOf(rawStatus) > -1 ? rawStatus : "正常",
        备注: remark
      };
      if(sid) batchSeen[sid] = true;
      valid.push(record);
      rowMeta.push({
        line: lineNo,
        status: "ok",
        type: majorFilled ? "major_filled" : "ok",
        majorFilled: majorFilled,
        message: majorFilled ? ("第 " + lineNo + " 行：专业为空，已自动填“未填写”") : ""
      });
    });

    return {
      valid: valid,
      skipped: skipped,
      rowMeta: rowMeta,
      filledMajorCount: filledMajorCount,
      summaryText: "成功 " + valid.length + " 行 / 跳过 " + skipped.length + " 行"
    };
  }

  /* ---------------- 存取、脱敏与 JSON ---------------- */
  function loadLocal(){
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var data = raw ? JSON.parse(raw) : null;
      return data && Array.isArray(data.学生) ? data : null;
    } catch(e){ return null; }
  }
  function saveLocal(){
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state.roster));
      return true;
    } catch(e){
      toast("本机存储不可用，状态可能无法保留", "warn");
      return false;
    }
  }
  function loadExtraState(){
    try {
      var qm = localStorage.getItem(QMETA_KEY);
      if(qm) state.questionMeta = JSON.parse(qm) || {};
    } catch(e){}
    try {
      var rc = localStorage.getItem(ROLLCALL_KEY);
      if(rc) state.rollCallLog = JSON.parse(rc) || [];
    } catch(e){}
    try {
      var cfg = localStorage.getItem(REPO_CFG_KEY);
      if(cfg){
        var p = JSON.parse(cfg);
        if(p && typeof p === "object"){
          state.repoCfg.ownerRepo = trim(p.ownerRepo) || "kaifengyu55-hub/isad-classflow-2541403006";
          state.repoCfg.branch = trim(p.branch) || "main";
          state.repoCfg.maskSid = p.maskSid !== false;
        }
      }
    } catch(e){}
  }
  function saveQMeta(){
    try { localStorage.setItem(QMETA_KEY, JSON.stringify(state.questionMeta)); } catch(e){}
  }
  function saveRollCallLog(){
    try { localStorage.setItem(ROLLCALL_KEY, JSON.stringify(state.rollCallLog)); } catch(e){}
  }
  function saveRepoCfg(){
    try { localStorage.setItem(REPO_CFG_KEY, JSON.stringify(state.repoCfg)); } catch(e){}
  }
  function hasRoster(){ return state.roster.学生.length > 0; }
  function rosterJson(maskSid){
    return JSON.stringify({
      课程: state.roster.课程 || "信息系统分析与设计",
      更新时间: state.roster.更新时间 || "",
      隐私策略: maskSid ? "学号已脱敏（保留前3位与后3位）" : "原始学号（仅限授权私有场景）",
      学生: state.roster.学生.map(function(s){
        return {
          序号: Number(s.序号) || 0,
          学号: maskSid ? maskStudentId(s.学号) : String(s.学号 || ""),
          姓名: String(s.姓名 || ""),
          专业: String(s.专业 || "未填写"),
          状态: STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常",
          备注: String(s.备注 || "")
        };
      })
    }, null, 2);
  }
  function downloadText(filename, text, mime){
    try {
      var blob = new Blob([text], {type: mime || "application/json;charset=utf-8"});
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
      return true;
    } catch(e){ return false; }
  }
  function downloadJson(text){ return downloadText("选课名单.json", text, "application/json;charset=utf-8"); }

  /* ---------------- [方向 2] 可复现公平随机点名（Mulberry32 PRNG） ---------------- */
  function hashSeedStr(str){
    var h = 2166136261 >>> 0;
    var s = String(str || "");
    for(var i = 0; i < s.length; i++){
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function mulberry32(a){
    return function(){
      var t = a += 0x6D2B79F5;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function seededRollCall(students, seedText, historyCounts){
    var pool = (students || []).filter(function(s){
      return s && s.状态 !== "请假" && s.状态 !== "缺勤";
    });
    if(!pool.length) return null;
    var counts = historyCounts || {};
    var rng = mulberry32(hashSeedStr(seedText));
    /* 公平加权：weight = 1 / (1 + 历史被点次数)，确保每人机会均等且可复现 */
    var weights = pool.map(function(s){
      var c = counts[String(s.学号)] || 0;
      return 1 / (1 + c);
    });
    var totalW = weights.reduce(function(acc, w){ return acc + w; }, 0);
    var r = rng() * totalW;
    var acc = 0;
    var picked = pool[pool.length - 1];
    for(var i = 0; i < pool.length; i++){
      acc += weights[i];
      if(r <= acc){ picked = pool[i]; break; }
    }
    return {
      seed: seedText,
      picked: picked,
      eligibleCount: pool.length,
      weight: weights[pool.indexOf(picked)],
      timestamp: new Date().toISOString()
    };
  }

  /* ---------------- [A4 + 方向 2] 答题统计增强（防重复作答 + 正确率 + 智能学情 + CSV） ---------------- */
  function computeAnswerStats(rows, correctIndex){
    var totalRaw = (rows || []).length;
    var firstByStudent = {};
    var dedupRows = [];
    var duplicateCount = 0;
    (rows || []).forEach(function(r){
      var key = trim(r.display_name || "匿名") || "匿名";
      if(firstByStudent[key]){
        duplicateCount++;
        return;
      }
      firstByStudent[key] = true;
      dedupRows.push(r);
    });
    var total = dedupRows.length;
    var counts = [0, 0, 0, 0];
    dedupRows.forEach(function(r){
      if(r.choice >= 0 && r.choice < 4) counts[r.choice]++;
    });
    var ratios = counts.map(function(c){ return total ? Number((c * 100 / total).toFixed(1)) : 0; });
    var hasAnswerKey = typeof correctIndex === "number" && correctIndex >= 0 && correctIndex < 4;
    var correctCount = hasAnswerKey ? counts[correctIndex] : null;
    var accuracy = (hasAnswerKey && total) ? Number((correctCount * 100 / total).toFixed(1)) : null;

    /* 智能学情诊断 */
    var insight = "暂无学生作答，等待提交。";
    var difficulty = "未评估";
    var topDistractor = null;
    if(total > 0 && hasAnswerKey){
      if(accuracy >= 80) difficulty = "偏易（掌握良好）";
      else if(accuracy >= 50) difficulty = "适中（存在分化）";
      else difficulty = "偏难（建议重点讲解）";

      var maxWrong = 0;
      for(var i = 0; i < 4; i++){
        if(i !== correctIndex && counts[i] > maxWrong){
          maxWrong = counts[i];
          topDistractor = {option: "ABCD"[i], count: counts[i], ratio: ratios[i]};
        }
      }
      insight = "有效作答 " + total + " 人，正确率 " + accuracy + "%（" + difficulty + "）";
      if(topDistractor && topDistractor.count > 0){
        insight += "；最高频错选项为 " + topDistractor.option + "（" + topDistractor.count + " 人，" + topDistractor.ratio + "%），建议针对该干扰项辨析。";
      }else{
        insight += "；全员答对。";
      }
      if(duplicateCount > 0){
        insight += " 已自动剔除 " + duplicateCount + " 次重复提交。";
      }
    }else if(total > 0){
      insight = "有效作答 " + total + " 人（未缓存标准答案，仅展示选项分布）。";
    }

    return {
      totalRaw: totalRaw,
      total: total,
      duplicateCount: duplicateCount,
      counts: counts,
      ratios: ratios,
      correctIndex: hasAnswerKey ? correctIndex : null,
      correctCount: correctCount,
      accuracy: accuracy,
      difficulty: difficulty,
      topDistractor: topDistractor,
      insight: insight,
      dedupRows: dedupRows
    };
  }
  function buildStatsCsv(qid, stats){
    var lines = ["\uFEFF题目ID,学生昵称,提交选项,是否正确,提交时间"];
    (stats.dedupRows || []).forEach(function(r){
      var opt = "ABCD"[r.choice] || String(r.choice);
      var isRight = stats.correctIndex === null ? "未知" : (r.choice === stats.correctIndex ? "正确" : "错误");
      var nick = String(r.display_name || "").replace(/"/g, '""');
      lines.push([qid, '"' + nick + '"', opt, isRight, r.created_at || ""].join(","));
    });
    return lines.join("\r\n");
  }

  /* ---------------- [方向 1] 过程化课堂数据入仓打包 ---------------- */
  function buildArchiveBundle(roomSnapshot, maskSid){
    var dateStr = todayStr();
    var room = (roomSnapshot && roomSnapshot.room) || (cloud() && cloud().getIdentity() && cloud().getIdentity().room) || "ISAD-TEST";
    var baseDir = "classroom-data/" + dateStr + "_" + room.replace(/[^a-zA-Z0-9_-]/g, "_");
    var rosterObj = JSON.parse(rosterJson(maskSid !== false));
    var dmList = (roomSnapshot && roomSnapshot.danmaku) || [];
    var qList = (roomSnapshot && roomSnapshot.questions) || [];
    var aList = (roomSnapshot && roomSnapshot.answers) || [];
    var summary = {
      schema_version: "2.0",
      course: state.roster.课程 || "信息系统分析与设计",
      room: room,
      date: dateStr,
      generated_at: new Date().toISOString(),
      privacy_masked: maskSid !== false,
      counts: {
        students: rosterObj.学生.length,
        danmaku: dmList.length,
        questions: qList.length,
        answers: aList.length,
        rollcalls: state.rollCallLog.length
      }
    };
    var summaryCsvLines = ["\uFEFF指标,数值"];
    summaryCsvLines.push("课堂号," + room);
    summaryCsvLines.push("日期," + dateStr);
    summaryCsvLines.push("学生人数," + summary.counts.students);
    summaryCsvLines.push("弹幕条数," + summary.counts.danmaku);
    summaryCsvLines.push("随堂题数," + summary.counts.questions);
    summaryCsvLines.push("答卷总数," + summary.counts.answers);
    summaryCsvLines.push("随机点名次数," + summary.counts.rollcalls);

    var bundleObj = {
      baseDir: baseDir,
      files: [
        {path: baseDir + "/roster.json", content: JSON.stringify(rosterObj, null, 2)},
        {path: baseDir + "/danmaku.json", content: JSON.stringify(dmList, null, 2)},
        {path: baseDir + "/questions.json", content: JSON.stringify(qList, null, 2)},
        {path: baseDir + "/answers.json", content: JSON.stringify(aList, null, 2)},
        {path: baseDir + "/rollcall.json", content: JSON.stringify(state.rollCallLog, null, 2)},
        {path: baseDir + "/summary.json", content: JSON.stringify(summary, null, 2)},
        {path: baseDir + "/summary.csv", content: summaryCsvLines.join("\r\n")}
      ],
      summary: summary
    };
    saveArchiveHistory(bundleObj);
    return bundleObj;
  }

  /* ---------------- [拓展 1] 限时答题倒计时与状态判定 ---------------- */
  function getQuestionTimerState(q, nowMs){
    var now = typeof nowMs === "number" ? nowMs : Date.now();
    var dur = parseInt((q && q.duration_sec) || 0, 10) || 0;
    var deadlineMs = null;
    if(q && q.deadline_at){
      var parsed = Date.parse(q.deadline_at);
      if(!isNaN(parsed)) deadlineMs = parsed;
    }else if(dur > 0 && q && q.created_at){
      var cMs = Date.parse(q.created_at);
      if(!isNaN(cMs)) deadlineMs = cMs + dur * 1000;
    }
    if(!deadlineMs || dur <= 0){
      return {limited: false, durationSec: 0, deadlineMs: null, remainingSec: null, expired: false};
    }
    var rem = Math.max(0, Math.ceil((deadlineMs - now) / 1000));
    return {limited: true, durationSec: dur, deadlineMs: deadlineMs, remainingSec: rem, expired: rem <= 0};
  }

  /* ---------------- [拓展 2] 教师端多题学情驾驶舱与本地 SVG 柱状图 ---------------- */
  function computeDashboardMetrics(rosterObj, questions, answersByQid, qMeta){
    var students = (rosterObj && rosterObj.学生) ? rosterObj.学生 : [];
    var totalStudents = students.length;
    var absentCount = 0;
    students.forEach(function(s){
      var st = trim(s.状态 || "在勤");
      if(st === "缺勤" || st === "请假") absentCount++;
    });
    var presentCount = Math.max(0, totalStudents - absentCount);
    var attendanceRate = totalStudents ? Number((presentCount * 100 / totalStudents).toFixed(1)) : 0;

    var qList = questions || [];
    var participantSet = {};
    var perQuestion = [];
    var accSum = 0, accCount = 0;
    var weakest = null;

    qList.forEach(function(q, idx){
      var qidStr = String(q.id);
      var rows = (answersByQid && answersByQid[qidStr]) ? answersByQid[qidStr] : [];
      var meta = (qMeta && qMeta[qidStr]) ? qMeta[qidStr] : null;
      var ansIdx = (meta && typeof meta.answer_index === "number") ? meta.answer_index : (typeof q.answer_index === "number" ? q.answer_index : null);
      var st = computeAnswerStats(rows, ansIdx);
      st.dedupRows.forEach(function(r){ participantSet[trim(r.display_name || "匿名") || "匿名"] = true; });
      var item = {
        qid: q.id,
        label: "第" + (idx + 1) + "题",
        stem: q.stem || ("题目 #" + q.id),
        total: st.total,
        accuracy: st.accuracy,
        difficulty: st.difficulty,
        insight: st.insight
      };
      perQuestion.push(item);
      if(st.accuracy !== null){
        accSum += st.accuracy;
        accCount++;
        if(!weakest || st.accuracy < weakest.accuracy) weakest = item;
      }
    });

    var participantCount = Object.keys(participantSet).length;
    var baseDenom = presentCount || totalStudents;
    var participationRate = baseDenom ? Number(Math.min(100, participantCount * 100 / baseDenom).toFixed(1)) : 0;
    var avgAccuracy = accCount ? Number((accSum / accCount).toFixed(1)) : null;
    var teachingAdvice = "暂无随堂测验数据，发布题目并收集作答后将自动生成学情建议。";
    if(weakest && weakest.accuracy < 70){
      teachingAdvice = weakest.label + "（#" + weakest.qid + "）正确率较低（" + weakest.accuracy + "%），建议教师重点回顾对应知识点。";
    }else if(accCount > 0){
      teachingAdvice = "本节共 " + accCount + " 道已评分题目，平均正确率 " + avgAccuracy + "%，整体掌握良好。";
    }

    return {
      totalStudents: totalStudents,
      presentCount: presentCount,
      attendanceRate: attendanceRate,
      questionCount: qList.length,
      participantCount: participantCount,
      participationRate: participationRate,
      avgAccuracy: avgAccuracy,
      perQuestion: perQuestion,
      weakestQuestion: weakest,
      teachingAdvice: teachingAdvice
    };
  }

  function renderAccuracyBarSvg(items){
    var list = (items || []).filter(function(x){ return x && typeof x.value === "number"; });
    if(!list.length) return '<div class="cf-empty">暂无可绘制的统计图表数据</div>';
    var w = 440, h = 150, padL = 32, padB = 26, padT = 18;
    var chartH = h - padB - padT;
    var step = (w - padL - 12) / list.length;
    var barW = Math.min(40, Math.max(16, step * 0.56));
    var bars = list.map(function(it, i){
      var val = Math.max(0, Math.min(100, it.value));
      var bh = Math.round(chartH * val / 100);
      var x = Math.round(padL + i * step + (step - barW) / 2);
      var y = padT + (chartH - bh);
      var fill = it.color || (val >= 80 ? "#059669" : (val >= 50 ? "#d97706" : "#dc2626"));
      return '<rect x="' + x + '" y="' + y + '" width="' + barW + '" height="' + bh + '" rx="4" fill="' + fill + '"></rect>' +
        '<text x="' + (x + barW / 2) + '" y="' + Math.max(12, y - 4) + '" text-anchor="middle" font-size="10" fill="#1e293b">' + val + '%</text>' +
        '<text x="' + (x + barW / 2) + '" y="' + (h - 8) + '" text-anchor="middle" font-size="10" fill="#475569">' + esc(it.label) + '</text>';
    }).join("");
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="' + h + '" role="img" aria-label="答题统计柱状图" style="display:block;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin:8px 0;">' +
      '<line x1="' + padL + '" y1="' + (padT + chartH) + '" x2="' + (w - 8) + '" y2="' + (padT + chartH) + '" stroke="#cbd5e1" stroke-width="1"/>' +
      '<text x="4" y="' + (padT + 4) + '" font-size="9" fill="#94a3b8">100%</text>' +
      '<text x="10" y="' + (padT + chartH) + '" font-size="9" fill="#94a3b8">0%</text>' +
      bars +
    '</svg>';
  }

  /* ---------------- [拓展 3] 课堂历史归档本地索引与查询 ---------------- */
  var ARCHIVE_HISTORY_KEY = "cf_archive_history_v2";
  function loadArchiveHistory(){
    try {
      if(typeof localStorage === "undefined") return [];
      var raw = localStorage.getItem(ARCHIVE_HISTORY_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch(e){ return []; }
  }
  function saveArchiveHistory(bundle){
    if(!bundle || !bundle.summary) return loadArchiveHistory();
    var list = loadArchiveHistory().filter(function(x){ return x.baseDir !== bundle.baseDir; });
    list.unshift({
      baseDir: bundle.baseDir,
      summary: bundle.summary,
      files: bundle.files || []
    });
    if(list.length > 20) list = list.slice(0, 20);
    try {
      if(typeof localStorage !== "undefined") localStorage.setItem(ARCHIVE_HISTORY_KEY, JSON.stringify(list));
    } catch(e){}
    return list;
  }
  function searchArchiveHistory(keyword, sourceList){
    var list = Array.isArray(sourceList) ? sourceList : loadArchiveHistory();
    var kw = trim(keyword).toLowerCase();
    if(!kw) return list;
    return list.filter(function(item){
      var s = item.summary || {};
      var hay = [item.baseDir, s.room, s.date, s.course].join(" ").toLowerCase();
      return hay.indexOf(kw) >= 0;
    });
  }

  /* ---------------- [拓展 4] 课堂脉搏：举手队列与听课节奏投票 ---------------- */
  var PULSE_KEY = "cf_pulse_state_v2";
  function loadPulseState(){
    try {
      if(typeof localStorage !== "undefined"){
        var raw = localStorage.getItem(PULSE_KEY);
        if(raw){
          var obj = JSON.parse(raw);
          if(obj && Array.isArray(obj.hands) && obj.moods) return obj;
        }
      }
    } catch(e){}
    return {hands: [], moods: {ok: 0, fast: 0, repeat: 0}};
  }
  function savePulseState(ps){
    try {
      if(typeof localStorage !== "undefined") localStorage.setItem(PULSE_KEY, JSON.stringify(ps));
    } catch(e){}
    return ps;
  }
  function raiseHand(nickname, topic, pulseObj){
    var ps = pulseObj || loadPulseState();
    var nick = trim(nickname) || "匿名同学";
    var exists = ps.hands.some(function(h){ return h.nickname === nick && !h.resolved; });
    if(!exists){
      ps.hands.push({
        id: "H" + Date.now() + "_" + (ps.hands.length + 1),
        nickname: nick,
        topic: trim(topic).slice(0, 80) || "请求发言提问",
        created_at: new Date().toISOString(),
        resolved: false
      });
    }
    if(!pulseObj) savePulseState(ps);
    return ps;
  }
  function resolveHand(handId, pulseObj){
    var ps = pulseObj || loadPulseState();
    ps.hands.forEach(function(h){ if(h.id === handId) h.resolved = true; });
    if(!pulseObj) savePulseState(ps);
    return ps;
  }
  function submitMood(moodType, pulseObj){
    var ps = pulseObj || loadPulseState();
    if(moodType === "ok" || moodType === "fast" || moodType === "repeat"){
      ps.moods[moodType] = (ps.moods[moodType] || 0) + 1;
    }
    if(!pulseObj) savePulseState(ps);
    return ps;
  }
  function summarizeMood(moods){
    var m = moods || {ok: 0, fast: 0, repeat: 0};
    var ok = m.ok || 0, fast = m.fast || 0, repeat = m.repeat || 0;
    var total = ok + fast + repeat;
    var okPct = total ? Number((ok * 100 / total).toFixed(1)) : 0;
    var fastPct = total ? Number((fast * 100 / total).toFixed(1)) : 0;
    var repeatPct = total ? Number((repeat * 100 / total).toFixed(1)) : 0;
    var needSlowDown = total > 0 && ((fast + repeat) * 100 / total) >= 35;
    var advice = !total ? "暂无节奏反馈，学生可随时点击下方按钮反馈听课状态。"
      : (needSlowDown ? "超过 35% 的反馈认为节奏偏快或需重讲，建议放慢语速并补充示例。"
      : "课堂理解度良好（" + okPct + "% 听懂了），可按当前节奏推进。");
    return {total: total, ok: ok, fast: fast, repeat: repeat, okPct: okPct, fastPct: fastPct, repeatPct: repeatPct, needSlowDown: needSlowDown, advice: advice};
  }

  /* ---------------- [拓展 5] 学生个人学情成绩单与 CSV 导出 ---------------- */
  function buildStudentScorecard(rosterObj, questions, answersByQid, qMeta){
    var students = (rosterObj && rosterObj.学生) ? rosterObj.学生 : [];
    var byName = {};
    students.forEach(function(s){
      var n = trim(s.姓名);
      if(n) byName[n] = {sid: s.学号 || "", name: n, status: trim(s.状态 || "在勤"), answered: 0, correct: 0};
    });
    (questions || []).forEach(function(q){
      var qidStr = String(q.id);
      var rows = (answersByQid && answersByQid[qidStr]) ? answersByQid[qidStr] : [];
      var meta = (qMeta && qMeta[qidStr]) ? qMeta[qidStr] : null;
      var ansIdx = (meta && typeof meta.answer_index === "number") ? meta.answer_index : (typeof q.answer_index === "number" ? q.answer_index : null);
      var st = computeAnswerStats(rows, ansIdx);
      st.dedupRows.forEach(function(r){
        var nick = trim(r.display_name || "匿名") || "匿名";
        if(!byName[nick]) byName[nick] = {sid: "-", name: nick, status: "旁听/未在册", answered: 0, correct: 0};
        byName[nick].answered++;
        if(ansIdx !== null && r.choice === ansIdx) byName[nick].correct++;
      });
    });
    return Object.keys(byName).map(function(k){
      var u = byName[k];
      u.accuracy = u.answered ? Number((u.correct * 100 / u.answered).toFixed(1)) : 0;
      return u;
    }).sort(function(a, b){ return b.accuracy - a.accuracy || b.answered - a.answered; });
  }
  function buildScorecardCsv(cards){
    var lines = ["﻿学号,姓名,考勤状态,作答题数,答对题数,个人正确率(%)"];
    (cards || []).forEach(function(c){
      lines.push([maskStudentId(c.sid), '"' + String(c.name || "").replace(/"/g, '""') + '"', c.status, c.answered, c.correct, c.accuracy].join(","));
    });
    return lines.join("\r\n");
  }

  /* ---------------- [拓展 6] 课堂破冰小游戏（真心话大冒险 + 快问快答） ---------------- */
  var GAME_TRUTH_POOL = [
    "做这门课或小组项目时，最让你崩溃或反转的一个瞬间是什么？",
    "如果可以把大学某一项繁琐流程改造成智能体，你最想改造什么？",
    "选这门课之前，你对「信息系统分析与设计」的第一印象是什么？",
    "用三个关键词形容你心目中理想的期末上机作品。",
    "如果现在让你给全班推荐一个你离不开的效率工具，你会选哪一个？",
    "小组分工时，你最擅长（或最怕承担）的角色是产品、开发、文档还是答辩？",
    "你用 AI 辅助写代码或写文档时，遇到过最离谱的一次“一本正经胡说八道”是什么？",
    "如果给你一节自由发挥的实验课，你最想在课堂上做一个什么好玩的小程序？",
    "回想这学期，哪一个知识点曾让你一头雾水、后来突然顿悟？",
    "假如明天就要上台 3 分钟答辩，你最有把握亮出来的王牌功能是什么？",
    "如果让你给 ClassFlow 提一条最想吐槽或最想加的脑洞需求，是什么？",
    "你平时更喜欢早八清醒写代码，还是深夜灵感爆发赶进度？"
  ];
  var GAME_DARE_POOL = [
    "【大冒险】用 15 秒向全班安利一个你手机里最常用的学习/效率 App！",
    "【大冒险】用一句完全不带专业术语的大白话，向大家解释什么是「需求分析」。",
    "【大冒险】现场发一条最有创意的课堂弹幕，让大家猜是不是你发的！",
    "【大冒险】站在座位上，用 10 秒快速说出 3 个信息系统或智能体关键词（如 ER图、RAG、API）。",
    "【大冒险】邀请你左手边或前排的一位同学，两人合作 15 秒总结今天讲的一个核心概念。",
    "【大冒险】模仿产品经理向“甲方老师”用一句话推销你最喜欢的一个软件功能。",
    "【大冒险】在 20 秒内打开练习题库随机答 1 道 ISAD 真题，答对全班鼓掌！",
    "【大冒险】用一句话给正在赶期末项目的全班同学送上最接地气的打气祝福。",
    "【大冒险】比划一个动作或表情，让大家猜一个软件工程词汇（如“死循环”“需求变更”“404”）。",
    "【大冒险】用“先夸后提建议”的三明治法则，给当前演示的系统提一条改进想法。"
  ];
  var gameState = {
    usedTruth: {},
    usedDare: {},
    customTruth: [],
    customDare: [],
    history: [],
    blitzTimer: null
  };

  function addCustomGameCard(kind, text){
    var clean = trim(text).slice(0, 120);
    if(!clean) return false;
    if(kind === "dare") gameState.customDare.push(clean);
    else gameState.customTruth.push(clean);
    return true;
  }

  function drawGameCard(mode, linkRoster, rosterObj){
    var kind = mode;
    if(kind !== "truth" && kind !== "dare"){
      kind = Math.random() < 0.5 ? "truth" : "dare";
    }
    var pool = (kind === "truth" ? GAME_TRUTH_POOL.concat(gameState.customTruth) : GAME_DARE_POOL.concat(gameState.customDare));
    var used = kind === "truth" ? gameState.usedTruth : gameState.usedDare;
    var avail = pool.filter(function(x){ return !used[x]; });
    if(!avail.length){
      if(kind === "truth") gameState.usedTruth = {};
      else gameState.usedDare = {};
      used = kind === "truth" ? gameState.usedTruth : gameState.usedDare;
      avail = pool.slice();
    }
    var pickedText = avail[Math.floor(Math.random() * avail.length)];
    used[pickedText] = true;

    var student = null;
    if(linkRoster){
      var list = (rosterObj && rosterObj.学生) ? rosterObj.学生 : (state.roster && state.roster.学生 ? state.roster.学生 : []);
      var eligible = list.filter(function(s){
        var st = trim(s.状态 || "在勤");
        return st !== "缺勤" && st !== "请假";
      });
      if(eligible.length){
        student = eligible[Math.floor(Math.random() * eligible.length)];
      }
    }
    var rec = {
      kind: kind,
      label: kind === "truth" ? "真心话" : "大冒险",
      text: pickedText,
      student: student ? (student.姓名 + (student.学号 ? ("（" + maskStudentId(student.学号) + "）") : "")) : null,
      at: new Date().toISOString()
    };
    gameState.history.unshift(rec);
    if(gameState.history.length > 20) gameState.history = gameState.history.slice(0, 20);
    return rec;
  }

  function getTextbookBank(){
    if(typeof window !== "undefined" && window.ISAD_TEXTBOOK_BANK) return window.ISAD_TEXTBOOK_BANK;
    if(typeof globalThis !== "undefined" && globalThis.ISAD_TEXTBOOK_BANK) return globalThis.ISAD_TEXTBOOK_BANK;
    return {
      source: "https://github.com/DSDH-ar/ISAD",
      chapters: [
        {code: "ch01", title: "第 01 章 · 信息系统与智能体概述", url: "https://dsdh-ar.github.io/ISAD/html%E6%95%99%E6%9D%90/ch01.html"},
        {code: "ch02", title: "第 02 章 · 规划与可行性", url: "https://dsdh-ar.github.io/ISAD/html%E6%95%99%E6%9D%90/ch02.html"},
        {code: "ch03", title: "第 03 章 · 需求分析", url: "https://dsdh-ar.github.io/ISAD/html%E6%95%99%E6%9D%90/ch03.html"},
        {code: "ch04", title: "第 04 章 · 总体设计与架构", url: "https://dsdh-ar.github.io/ISAD/html%E6%95%99%E6%9D%90/ch04.html"},
        {code: "ch05", title: "第 05 章 · 知识库与提示词", url: "https://dsdh-ar.github.io/ISAD/html%E6%95%99%E6%9D%90/ch05.html"},
        {code: "ch06", title: "第 06 章 · 记忆与多模态", url: "https://dsdh-ar.github.io/ISAD/html%E6%95%99%E6%9D%90/ch06.html"},
        {code: "ch07", title: "第 07 章 · 工作流与多智能体", url: "https://dsdh-ar.github.io/ISAD/html%E6%95%99%E6%9D%90/ch07.html"},
        {code: "ch08", title: "第 08 章 · 低代码与 AI 编程", url: "https://dsdh-ar.github.io/ISAD/html%E6%95%99%E6%9D%90/ch08.html"},
        {code: "ch09", title: "第 09 章 · 实施测试与项目管理", url: "https://dsdh-ar.github.io/ISAD/html%E6%95%99%E6%9D%90/ch09.html"}
      ],
      questions: []
    };
  }

  var PRACTICE_PROG_KEY = "cf_isad_practice_prog_v2";
  function loadPracticeProg(){
    try {
      if(typeof localStorage !== "undefined"){
        var raw = localStorage.getItem(PRACTICE_PROG_KEY);
        if(raw) return JSON.parse(raw);
      }
    } catch(e){}
    return {answered: {}, wrongIds: []};
  }
  function savePracticeProg(p){
    try {
      if(typeof localStorage !== "undefined") localStorage.setItem(PRACTICE_PROG_KEY, JSON.stringify(p));
    } catch(e){}
    return p;
  }

  /* ---------------- 本地目录写入（保留 v1.0 能力） ---------------- */
  function openDb(){
    return new Promise(function(resolve, reject){
      if(!window.indexedDB){ reject(new Error("浏览器不支持目录记忆")); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function(){ req.result.createObjectStore("settings"); };
      req.onsuccess = function(){ resolve(req.result); };
      req.onerror = function(){ reject(req.error || new Error("数据库打开失败")); };
    });
  }
  function getRepoHandle(){
    return openDb().then(function(db){
      return new Promise(function(resolve, reject){
        var req = db.transaction("settings", "readonly").objectStore("settings").get("repoDir");
        req.onsuccess = function(){ resolve(req.result || null); };
        req.onerror = function(){ reject(req.error); };
      });
    }).catch(function(){ return null; });
  }
  function setRepoHandle(handle){
    return openDb().then(function(db){
      return new Promise(function(resolve, reject){
        var tx = db.transaction("settings", "readwrite");
        tx.objectStore("settings").put(handle, "repoDir");
        tx.oncomplete = function(){ resolve(true); };
        tx.onerror = function(){ reject(tx.error); };
      });
    }).catch(function(){ return false; });
  }
  function canWrite(handle){
    if(!handle || !handle.queryPermission) return Promise.resolve(false);
    return handle.queryPermission({mode:"readwrite"}).then(function(p){ return p === "granted"; }).catch(function(){ return false; });
  }
  function askWrite(handle){
    if(!handle || !handle.requestPermission) return Promise.resolve(false);
    return handle.requestPermission({mode:"readwrite"}).then(function(p){ return p === "granted"; }).catch(function(){ return false; });
  }
  function writeToDir(handle, text){
    return handle.getFileHandle(REPO_FILE, {create:true})
      .then(function(fh){ return fh.createWritable(); })
      .then(function(w){ return w.write(text).then(function(){ return w.close(); }); });
  }
  function updateRepoState(){
    var el = byId("cfRepoState");
    if(!el) return;
    if(!window.showDirectoryPicker){ el.textContent = "本地目录：当前浏览器不支持直接写入，可使用下载方式。"; return; }
    getRepoHandle().then(function(h){
      if(!h){ el.textContent = "本地目录：尚未绑定，点「写入本地目录」时选择个人 ISAD 仓库根目录。"; return; }
      canWrite(h).then(function(ok){
        el.textContent = ok ? "本地目录：已绑定，可一键写入 " + REPO_FILE + "。" : "本地目录：已绑定，写入时会请求重新授权。";
      });
    });
  }
  function saveToRepo(forcePick){
    var text = rosterJson(false);
    if(!hasRoster()){ openImport(); return; }
    if(!window.showDirectoryPicker){
      downloadJson(text);
      toast("当前浏览器不支持直接写入目录，已下载 " + REPO_FILE);
      return;
    }
    getRepoHandle().then(function(handle){
      if(forcePick || !handle) return null;
      return canWrite(handle).then(function(ok){
        if(ok) return handle;
        return askWrite(handle).then(function(ok2){ return ok2 ? handle : null; });
      });
    }).then(function(handle){
      if(handle) return handle;
      return window.showDirectoryPicker({id:"isad-repo", mode:"readwrite"}).then(function(picked){
        return setRepoHandle(picked).then(function(){ return picked; });
      });
    }).then(function(handle){
      if(!handle) return;
      return writeToDir(handle, text).then(function(){
        toast("已写入仓库目录：" + REPO_FILE);
        updateRepoState();
      });
    }).catch(function(e){
      if(e && e.name === "AbortError"){ toast("已取消导出", "warn"); return; }
      downloadJson(text);
      toast("直接写入失败，已改为下载 JSON", "warn");
    });
  }
  function loadXlsxLib(){
    if(window.XLSX) return Promise.resolve(window.XLSX);
    if(state.xlsxPromise) return state.xlsxPromise;
    state.xlsxPromise = new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = XLSX_LIB;
      s.onload = function(){ window.XLSX ? resolve(window.XLSX) : reject(new Error("解析库未就绪")); };
      s.onerror = function(){ state.xlsxPromise = null; reject(new Error("解析库加载失败")); };
      document.head.appendChild(s);
    });
    return state.xlsxPromise;
  }
  function loadFromRepo(silent){
    return fetch(ROSTER_URL + "?t=" + Date.now(), {cache:"no-store"})
      .then(function(r){ if(!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function(data){
        var arr = normalizeData(data);
        if(!arr.length) throw new Error("仓库名单为空");
        state.roster.学生 = arr.map(function(s, i){
          return {
            序号: s.序号 || (i + 1),
            学号: trim(s.学号),
            姓名: trim(s.姓名),
            专业: trim(s.专业) || "未填写",
            状态: STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常",
            备注: trim(s.备注)
          };
        });
        state.roster.更新时间 = (data && data.更新时间) || new Date().toLocaleString("zh-CN");
        saveLocal();
        refreshRosterRows();
        if(!silent) toast("已从仓库载入 " + arr.length + " 人");
        return arr.length;
      })
      .catch(function(e){
        if(!silent) toast("读取仓库名单失败：" + e.message, "warn");
        throw e;
      });
  }

  /* ---------------- 上传到个人 GitHub 仓库（GitHub Contents API，可配置目标仓库） ---------------- */
  function toBase64(str){
    if(window.TextEncoder){
      var bytes = new TextEncoder().encode(str), bin = "";
      for(var i = 0; i < bytes.length; i += 0x8000){
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return btoa(bin);
    }
    return btoa(unescape(encodeURIComponent(str)));
  }
  function ghHeaders(token){
    return {
      "Authorization": "Bearer " + token,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json"
    };
  }
  function encodeGhPath(path){
    return String(path).split("/").map(encodeURIComponent).join("/");
  }
  function getOnlineSha(token, ownerRepo, branch, filePath){
    var api = "https://api.github.com/repos/" + ownerRepo;
    return fetch(api + "/contents/" + encodeGhPath(filePath) + "?ref=" + encodeURIComponent(branch), {headers:ghHeaders(token)})
      .then(function(r){
        if(r.status === 200) return r.json().then(function(j){ return j.sha || null; });
        if(r.status === 404) return null;
        if(r.status === 401) throw new Error("令牌无效或已过期");
        if(r.status === 403) throw new Error("没有访问权限或请求过于频繁");
        throw new Error("HTTP " + r.status);
      });
  }
  function putOnline(token, ownerRepo, branch, filePath, text, sha, message){
    var api = "https://api.github.com/repos/" + ownerRepo;
    var payload = {message: message || ("ClassFlow: 归档 " + filePath), content: toBase64(text), branch: branch};
    if(sha) payload.sha = sha;
    return fetch(api + "/contents/" + encodeGhPath(filePath), {
      method:"PUT", headers:ghHeaders(token), body:JSON.stringify(payload)
    }).then(function(r){
      return r.json().then(function(j){
        var failed = (typeof r.status === "number") ? (r.status >= 400) : !r.ok;
        if(failed) throw new Error(j.message || ("HTTP " + (r.status || "")));
        return j;
      });
    });
  }
  function getToken(){
    if(state.githubToken) return state.githubToken;
    try { return sessionStorage.getItem(GH_TOKEN_KEY) || ""; } catch(e){ return ""; }
  }
  function openUploadModal(){
    var token = getToken();
    var body =
      '<p class="cf-sub">将过程化课堂数据（名单考勤、弹幕、题目、答卷、点名记录、汇总表）按 <code>classroom-data/YYYY-MM-DD_&lt;课堂号&gt;/</code> 规范提交到你的个人 GitHub 仓库。</p>' +
      '<label class="cf-field"><span>目标仓库（owner/repo，禁止直连课程生产库）</span>' +
        '<input type="text" id="cfRepoTarget" placeholder="例如：yourname/isad-classflow-2541403006" value="' + esc(state.repoCfg.ownerRepo) + '">' +
      '</label>' +
      '<label class="cf-field"><span>目标分支</span>' +
        '<input type="text" id="cfRepoBranch" value="' + esc(state.repoCfg.branch || "main") + '">' +
      '</label>' +
      '<label class="cf-check"><input type="checkbox" id="cfMaskSid"' + (state.repoCfg.maskSid ? " checked" : "") + '> 隐私脱敏：入仓时隐藏学号中间 4 位（推荐）</label>' +
      '<label class="cf-field"><span>GitHub Personal Access Token（仅会话内存活）</span>' +
        '<input type="password" id="cfToken" autocomplete="off" spellcheck="false" placeholder="ghp_… 或 github_pat_…" value="' + esc(token) + '">' +
      '</label>' +
      '<label class="cf-check"><input type="checkbox" id="cfRememberToken"' + (token ? " checked" : "") + '> 本次浏览器会话记住令牌（关闭标签页自动清除，绝不写入仓库）</label>' +
      '<label class="cf-check"><input type="checkbox" id="cfAutoArchive"' + (state.repoCfg.autoArchive ? " checked" : "") + '> 开启自动归档：每 3 分钟自动将最新课堂数据同步到上述 GitHub 仓库</label>' +
      '<p class="cf-sub" id="cfUploadStatus">提示：也可点击「离线下载数据包」先在本地核验格式，无需 PAT。</p>';
    var foot =
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="downloadBundle">离线下载数据包</button>' +
      '<button type="button" class="cf-btn" data-cf-modal="doUpload">归档并提交到 GitHub</button>';
    openModal("过程化课堂数据入仓", body, foot);
  }
  function collectArchivePromise(){
    var mask = byId("cfMaskSid") ? byId("cfMaskSid").checked : state.repoCfg.maskSid;
    var p = (hasCloud() && cloud().exportRoomSnapshot)
      ? cloud().exportRoomSnapshot().catch(function(){ return {room:"LOCAL", danmaku:[], questions:[], answers:[]}; })
      : Promise.resolve({room:"LOCAL", danmaku:[], questions:[], answers:[]});
    return p.then(function(snap){ return buildArchiveBundle(snap, mask); });
  }
  function performUpload(){
    var ownerRepo = trim(byId("cfRepoTarget") && byId("cfRepoTarget").value);
    var branch = trim(byId("cfRepoBranch") && byId("cfRepoBranch").value) || "main";
    var mask = byId("cfMaskSid") ? byId("cfMaskSid").checked : true;
    var token = trim(byId("cfToken") && byId("cfToken").value);
    if(!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(ownerRepo)){
      toast("请填写合法的目标仓库（如 username/isad-classflow-学号）", "warn"); return;
    }
    if(ownerRepo.toLowerCase() === PROTECTED_REPO.toLowerCase() && branch.toLowerCase() === "main"){
      toast("安全拦截：禁止直接写入课程线上生产分支 " + PROTECTED_REPO + "@main", "warn"); return;
    }
    if(!token){ toast("请输入 GitHub 令牌", "warn"); return; }

    var autoArch = byId("cfAutoArchive") ? byId("cfAutoArchive").checked : !!state.repoCfg.autoArchive;
    state.repoCfg = {ownerRepo: ownerRepo, branch: branch, maskSid: mask, autoArchive: autoArch};
    toggleAutoArchive(autoArch);
    saveRepoCfg();
    state.githubToken = token;
    try {
      if(byId("cfRememberToken").checked) sessionStorage.setItem(GH_TOKEN_KEY, token);
      else sessionStorage.removeItem(GH_TOKEN_KEY);
    } catch(e){}

    var status = byId("cfUploadStatus");
    status.textContent = "正在汇总课堂过程数据…";
    collectArchivePromise().then(function(bundle){
      var seq = Promise.resolve();
      var done = 0;
      bundle.files.forEach(function(f){
        seq = seq.then(function(){
          status.textContent = "正在提交 (" + (done + 1) + "/" + bundle.files.length + ")：" + f.path;
          return getOnlineSha(token, ownerRepo, branch, f.path).then(function(sha){
            return putOnline(token, ownerRepo, branch, f.path, f.content, sha, "chore(classroom-data): 归档 " + f.path);
          }).then(function(){ done++; });
        });
      });
      return seq.then(function(){ return bundle; });
    }).then(function(bundle){
      var url = "https://github.com/" + ownerRepo + "/tree/" + encodeURIComponent(branch) + "/" + encodeGhPath(bundle.baseDir);
      status.innerHTML = '✓ 已归档 ' + bundle.files.length + ' 个文件至 <code>' + esc(bundle.baseDir) + '</code> · <a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">查看仓库目录 →</a>';
      status.className = "cf-sub cf-ok-inline";
      toast("课堂过程数据已入仓");
    }).catch(function(e){
      var msg = (e && e.message) || "未知错误";
      if(msg.indexOf("fetch") > -1 || msg.indexOf("Failed") > -1) msg = "网络请求失败，请检查网络后重试";
      status.textContent = "提交失败：" + msg;
      status.className = "cf-sub";
      toast("提交失败：" + msg, "warn");
    });
  }

  /* ---------------- 悬浮条 ---------------- */
  function initDock(){
    if(byId("cfDock")) return;
    var dock = document.createElement("aside");
    dock.id = "cfDock";
    dock.className = "cf-dock";
    dock.setAttribute("aria-label", "ClassFlow 课堂工具");
    dock.innerHTML =
      '<div class="cf-tools" id="cfTools" hidden>' +
        '<button type="button" class="cf-tool" data-cf="roster"><span class="cf-ico">名</span><span>名单</span></button>' +
        '<button type="button" class="cf-tool" data-cf="live"><span class="cf-ico">互</span><span>互动</span></button>' +
        '<button type="button" class="cf-tool" data-cf="pulse"><span class="cf-ico">脉</span><span>脉搏</span></button>' +
        '<button type="button" class="cf-tool" data-cf="danmaku" aria-pressed="false"><span class="cf-ico">弹</span><span>弹幕</span></button>' +
        '<button type="button" class="cf-tool" data-cf="practice"><span class="cf-ico">练</span><span>练习</span></button><button type="button" class="cf-tool" data-cf="game"><span class="cf-ico">游</span><span>游戏</span></button><button type="button" class="cf-tool" data-cf="slides"><span class="cf-ico">片</span><span>课件</span></button>' +
        '<button type="button" class="cf-tool" data-cf="export" title="归档过程化课堂数据到 GitHub"><span class="cf-ico">云</span><span>入仓</span></button>' +
      '</div>' +
      '<button type="button" class="cf-toggle" id="cfToggle" aria-expanded="false" aria-controls="cfTools" aria-label="展开 ClassFlow 课堂工具">' +
        '<span class="cf-mark">CF</span><span class="cf-name">ClassFlow</span><span class="cf-arrow" aria-hidden="true">›</span>' +
      '</button>';
    document.body.appendChild(dock);

    byId("cfToggle").addEventListener("click", function(){
      var tools = byId("cfTools");
      var open = tools.hidden;
      tools.hidden = !open;
      dock.classList.toggle("open", open);
      this.setAttribute("aria-expanded", String(open));
      this.setAttribute("aria-label", (open ? "收起" : "展开") + " ClassFlow 课堂工具");
      if(open && !hasRoster() && isHomepage()){
        var prompted = false;
        try { prompted = sessionStorage.getItem(SESSION_KEY) === "1"; } catch(e){}
        if(!prompted){
          try { sessionStorage.setItem(SESSION_KEY, "1"); } catch(e){}
          openImport();
        }
      }
    });

    dock.addEventListener("click", function(e){
      var btn = e.target.closest ? e.target.closest(".cf-tool") : null;
      if(!btn) return;
      var action = btn.getAttribute("data-cf");
      if(action === "roster"){ hasRoster() ? openRoster() : openImport(); }
      else if(action === "live") openLivePanel();
      else if(action === "pulse") openPulsePanel();
      else if(action === "danmaku") toggleDanmaku(btn);
      else if(action === "practice") openPractice();
      else if(action === "game") openGamePanel();
      else if(action === "slides") openSlideMode();
      else if(action === "export") openUploadModal();
    });
  }

  /* ---------------- 弹窗 ---------------- */
  function ensureModal(){
    if(state.modal) return state.modal;
    var m = document.createElement("div");
    m.className = "cf-modal";
    m.id = "cfModal";
    m.hidden = true;
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    m.setAttribute("aria-labelledby", "cfModalTitle");
    m.innerHTML =
      '<div class="cf-modal-card">' +
        '<header class="cf-modal-head"><h3 class="cf-modal-title" id="cfModalTitle"></h3>' +
        '<button type="button" class="cf-modal-close" data-cf-modal="close" aria-label="关闭弹窗">×</button></header>' +
        '<div class="cf-modal-body"></div><footer class="cf-modal-foot"></footer>' +
      '</div>';
    document.body.appendChild(m);
    state.modal = m;
    m.addEventListener("click", function(e){
      if(e.target === m) closeModal();
    });
    m.querySelector(".cf-modal-close").addEventListener("click", closeModal);
    document.addEventListener("keydown", function(e){
      if(!state.modal || state.modal.hidden) return;
      if(e.key === "Escape"){ closeModal(); return; }
      if(e.key !== "Tab") return;
      var f = state.modal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]');
      if(!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
      else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
    });
    return m;
  }
  function wireFoot(){
    var foot = state.modal.querySelector(".cf-modal-foot");
    function handle(e){
      var b = e.target.closest ? e.target.closest("[data-cf-modal]") : null;
      if(!b) return;
      var a = b.getAttribute("data-cf-modal");
      if(a === "close") closeModal();
      else if(a === "liveEnter") enterLive();
      else if(a === "genSessionCode"){
        var code = cloud().generateSessionCode();
        var box = byId("cfSessionCodeHint");
        if(box) box.textContent = "已生成本次会话一次性课堂码：" + code + "（仅存于本标签页 sessionStorage，关闭即失效）";
        var inp = byId("cfTeacherCode");
        if(inp) inp.value = code;
      }
      else if(a === "liveSwitch"){ cloud().clearIdentity(); stopLiveSync(); closeModal(); openLiveEntry(); }
      else if(a === "liveReconnect"){
        state.live.degraded = false;
        if(state.live.dmStop && state.live.dmStop.triggerNow) state.live.dmStop.triggerNow();
        if(state.live.qStop && state.live.qStop.triggerNow) state.live.qStop.triggerNow();
        toast("正在尝试重新连接同步…");
        updateSyncBanner();
      }
      else if(a === "livePublish"){
        var stem = byId("cfQStem"), opts = byId("cfQOpts"), ans = byId("cfQAnswer"), durEl = byId("cfQDuration");
        if(!stem || !stem.value.trim()){ toast("请输入题干", "warn"); return; }
        var list = opts.value.split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean);
        if(list.length < 2){ toast("至少填写两个选项", "warn"); return; }
        var ansIdx = parseInt(ans.value, 10) || 0;
        var durSec = durEl ? (parseInt(durEl.value, 10) || 0) : 0;
        cloud().publishQuestion({stem:stem.value, options:list, answer_index:ansIdx, duration_sec:durSec}).then(function(rows){
          var qid = rows && rows[0] && rows[0].id;
          var deadlineAt = (rows && rows[0] && rows[0].deadline_at) || (durSec > 0 ? new Date(Date.now() + durSec * 1000).toISOString() : null);
          if(qid){
            state.questionMeta[String(qid)] = {answer_index: ansIdx, stem: stem.value.trim(), options: list, duration_sec: durSec, deadline_at: deadlineAt};
            saveQMeta();
          }
          toast(durSec > 0 ? ("限时题目（" + durSec + " 秒）已发布") : "题目已发布给学生端");
          stem.value = ""; opts.value = ""; refreshTeacherList();
        }).catch(function(err){ toast(err.message, "warn"); });
      }
      else if(a === "liveDashboard") openDashboard();
      else if(a === "liveHistory") openArchiveHistory();
      else if(a === "livePulse") openPulsePanel();
      else if(a === "liveSend") sendLive();
      else if(a === "liveBack") openTeacherPanel(liveIdentity());
      else if(a === "rollCall") openRollCallModal();
      else if(a === "doRollCall") runRollCallInModal();
      else if(a === "save") openUploadModal();
      else if(a === "doUpload") performUpload();
      else if(a === "downloadBundle"){
        collectArchivePromise().then(function(bundle){
          downloadText("classroom-archive-" + todayStr() + ".json", JSON.stringify(bundle, null, 2));
          toast("已离线导出过程化数据包（" + bundle.files.length + " 个规范文件）");
        });
      }
      else if(a === "localSave") saveToRepo();
      else if(a === "download"){ downloadJson(rosterJson(false)); toast("已下载 选课名单.json"); }
      else if(a === "roster") openRoster();
      else if(a === "import") openImport();
      else if(a === "reload") loadFromRepo(false).catch(function(){});
      else if(a === "rebind") saveToRepo(true);
      else if(a === "send"){
        var input = byId("cfDanmakuText");
        if(input && input.value.trim()){ shoot(input.value.trim()); input.value = ""; input.focus(); }
        else toast("请输入弹幕内容", "warn");
      }
      else if(a === "stop"){
        var dockBtn = document.querySelector('#cfDock [data-cf="danmaku"]');
        closeModal();
        toggleDanmaku(dockBtn);
      }
      else if(a === "clear"){
        if(confirm("确定清空本机名单吗？仓库中的 JSON 文件不会被删除。")){
          state.roster.学生 = [];
          state.roster.更新时间 = "";
          saveLocal();
          closeModal();
          toast("名单已清空");
        }
      }
    }
    foot.onclick = handle;
    var mb = state.modal.querySelector(".cf-modal-body");
    if(mb) mb.addEventListener("click", handle);
  }
  function openModal(title, bodyHtml, footHtml){
    var m = ensureModal();
    state.lastFocus = document.activeElement;
    m.querySelector(".cf-modal-title").textContent = title;
    var oldBody = m.querySelector(".cf-modal-body");
    var freshBody = oldBody.cloneNode(false);
    oldBody.parentNode.replaceChild(freshBody, oldBody);
    freshBody.innerHTML = bodyHtml;
    m.querySelector(".cf-modal-foot").innerHTML = footHtml || "";
    m.hidden = false;
    document.body.classList.add("cf-lock");
    wireFoot();
    var f = m.querySelector(".cf-modal-body button, .cf-modal-body input, .cf-modal-body textarea, .cf-modal-body select");
    if(f) f.focus();
    return m;
  }
  function closeModal(){
    if(!state.modal || state.modal.hidden) return;
    state.modal.hidden = true;
    document.body.classList.remove("cf-lock");
    if(state.lastFocus && typeof state.lastFocus.focus === "function") state.lastFocus.focus();
    state.lastFocus = null;
  }

  /* ---------------- [A1] 导入名单（高亮重复、非法行号、专业缺省、成功/跳过汇总） ---------------- */
  function openImport(){
    var body =
      '<p class="cf-sub">支持 Excel 复制粘贴、<b>.xls / .xlsx</b>、CSV / TSV / TXT / JSON；自动检测重复学号、校验 8–12 位数字学号并补全缺失专业为“未填写”。</p>' +
      '<label class="cf-field"><span>粘贴名单</span><textarea id="cfInput" rows="8" spellcheck="false" placeholder="序号,学号,姓名,专业&#10;1,2503408001,张三,信息资源管理&#10;2,2503408002,李四,"></textarea></label>' +
      '<label class="cf-field"><span>或选择文件（.xls / .xlsx / .csv / .tsv / .txt / .json）</span><input type="file" id="cfFile" accept=".xls,.xlsx,.csv,.tsv,.txt,.json,text/csv,application/json,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>' +
      '<p class="cf-sub" id="cfRepoState"></p>' +
      '<div id="cfPreview" class="cf-preview" hidden></div>';
    var foot =
      '<label class="cf-check"><input type="radio" name="cfMode" value="replace" checked> 替换现有名单</label>' +
      '<label class="cf-check"><input type="radio" name="cfMode" value="append"' + (hasRoster() ? "" : " disabled") + '> 追加到现有名单</label>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn" id="cfParse">解析并校验预览</button>';
    openModal("导入选课名单", body, foot);
    updateRepoState();

    byId("cfFile").addEventListener("change", function(e){
      var file = e.target.files && e.target.files[0];
      if(!file) return;
      var name = file.name.toLowerCase();
      var reader = new FileReader();
      if(/\.(xls|xlsx)$/.test(name)){
        reader.onload = function(){
          loadXlsxLib().then(function(XLSX){
            var wb = XLSX.read(new Uint8Array(reader.result), {type:"array"});
            var sheet = wb.SheetNames[0];
            if(!sheet) throw new Error("工作簿中没有工作表");
            var csv = XLSX.utils.sheet_to_csv(wb.Sheets[sheet], {blankrows:false});
            byId("cfInput").value = csv;
            toast("已读取工作表“" + sheet + "”，请点击“解析并校验预览”");
          }).catch(function(err){
            toast("Excel 读取失败：" + err.message + "；可另存为 CSV 后导入", "warn");
          });
        };
        reader.onerror = function(){ toast("文件读取失败", "warn"); };
        reader.readAsArrayBuffer(file);
        return;
      }
      reader.onload = function(){ byId("cfInput").value = String(reader.result || ""); toast("文件已读入，请点击“解析并校验预览”"); };
      reader.onerror = function(){ toast("文件读取失败", "warn"); };
      reader.readAsText(file, "UTF-8");
    });
    byId("cfParse").addEventListener("click", function(){
      var text = byId("cfInput").value;
      if(!text.trim()){ toast("请先粘贴名单或选择文件", "warn"); return; }
      var parsed;
      try { parsed = parseRosterText(text); }
      catch(err){ toast(err.message, "warn"); return; }
      if(!parsed.rows.length){ toast("没有读到数据行", "warn"); return; }
      renderPreview(parsed);
    });
  }
  function currentMappingFromPreview(){
    var mapping = {};
    var box = byId("cfPreview");
    if(!box) return mapping;
    Array.prototype.forEach.call(box.querySelectorAll("select[data-col]"), function(s){
      if(s.value) mapping[s.value] = parseInt(s.getAttribute("data-col"), 10);
    });
    return mapping;
  }
  function renderPreview(parsed){
    var box = byId("cfPreview");
    if(!box) return;
    var guess = guessMapping(parsed);
    var keys = ["序号", "学号", "姓名", "专业", "状态", "备注"];
    var selects = parsed.header.map(function(h, i){
      return '<th><select data-col="' + i + '" aria-label="第' + (i + 1) + '列映射" style="min-width:78px;padding:4px 6px;border-radius:6px;border:1px solid #cbd5e1;">' +
        '<option value="">不使用</option>' +
        keys.map(function(k){ return '<option value="' + k + '"' + (guess[k] === i ? " selected" : "") + '>' + k + "</option>"; }).join("") +
        "</select></th>";
    }).join("");

    function paintValidation(mapping){
      var modeEl = document.querySelector('input[name="cfMode"]:checked');
      var existing = (modeEl && modeEl.value === "append") ? state.roster.学生 : [];
      var check = validateRosterRows(parsed, mapping, existing);
      var head = "<tr><th>行号</th>" + selects + "<th>校验状态</th></tr>" +
        "<tr><th>#</th>" + parsed.header.map(function(h){ return "<th>" + esc(h) + "</th>"; }).join("") + "<th>说明</th></tr>";
      var body = parsed.rows.map(function(row, idx){
        var meta = check.rowMeta[idx] || {line: idx + 1, status: "ok", type: "ok", message: ""};
        var rowStyle = meta.status === "skip"
          ? ' style="background:#fee2e2;color:#991b1b;"'
          : (meta.majorFilled ? ' style="background:#fef3c7;"' : "");
        var cells = row.map(function(c, ci){
          var text = esc(c);
          if(mapping.专业 === ci && !trim(c)) text = '<em>未填写（自动补全）</em>';
          return "<td>" + text + "</td>";
        }).join("");
        var badge = meta.status === "skip"
          ? ("✕ " + esc(meta.message))
          : (meta.majorFilled ? "⚠ 专业已补“未填写”" : "✓ 正常");
        return "<tr" + rowStyle + "><td>" + meta.line + "</td>" + cells + "<td>" + badge + "</td></tr>";
      }).join("");

      var issuesHtml = check.skipped.length
        ? '<div class="cf-sub" style="color:#991b1b;margin-top:6px;"><b>异常行提示（共 ' + check.skipped.length + ' 行将被跳过）：</b><br>' +
          check.skipped.slice(0, 8).map(function(x){ return "· 第 " + x.line + " 行：" + esc(x.reason) + (x.sid ? "（学号：" + esc(x.sid) + "）" : ""); }).join("<br>") +
          (check.skipped.length > 8 ? "<br>· …其余 " + (check.skipped.length - 8) + " 行略" : "") + "</div>"
        : '<div class="cf-sub" style="color:#065f46;margin-top:6px;">✓ 全部数据校验通过，无重复或非法学号。</div>';

      box.innerHTML =
        '<div class="cf-preview-head">共识别 ' + parsed.rows.length + ' 行 · 预校验：<b>' + esc(check.summaryText) + '</b>' +
          (check.filledMajorCount ? (' · 自动补全专业 ' + check.filledMajorCount + ' 行') : "") + '</div>' +
        '<div class="cf-table-scroll" style="max-height:360px;overflow-y:auto;"><table class="cf-table cf-preview-table"><thead style="position:sticky;top:0;z-index:2;">' + head + "</thead><tbody>" + body + "</tbody></table></div>" +
        issuesHtml +
        '<button type="button" class="cf-btn" id="cfConfirm">确认导入（' + check.valid.length + ' 行）</button>';
      box.hidden = false;
      Array.prototype.forEach.call(box.querySelectorAll("select[data-col]"), function(s){
        var ci = parseInt(s.getAttribute("data-col"), 10);
        Object.keys(mapping).forEach(function(k){ if(mapping[k] === ci) s.value = k; });
        s.addEventListener("change", function(){ paintValidation(currentMappingFromPreview()); });
      });
      byId("cfConfirm").addEventListener("click", function(){ confirmImport(parsed); });
    }

    paintValidation(guess);
    box.scrollIntoView({behavior:"smooth", block:"nearest"});
  }
  function confirmImport(parsed){
    var mapping = currentMappingFromPreview();
    if(mapping.学号 === undefined && mapping.姓名 === undefined){
      toast("请至少指定“学号”或“姓名”列", "warn"); return;
    }
    var mode = "replace";
    var checked = document.querySelector('input[name="cfMode"]:checked');
    if(checked) mode = checked.value;
    if(mode === "append" && !hasRoster()) mode = "replace";

    var existing = mode === "append" ? state.roster.学生.slice() : [];
    var report = validateRosterRows(parsed, mapping, existing);
    if(!report.valid.length){
      toast("没有可导入的有效行（" + report.summaryText + "）", "warn"); return;
    }
    var list = existing.concat(report.valid);
    list.forEach(function(s, i){ s.序号 = i + 1; });
    state.roster.学生 = list;
    state.roster.更新时间 = new Date().toLocaleString("zh-CN");
    saveLocal();
    var json = rosterJson(false);
    downloadJson(json);
    showImportSuccess(report, json);
  }
  function showImportSuccess(report, json){
    var m = state.modal;
    m.querySelector(".cf-modal-title").textContent = "导入完成";
    var skipHtml = report.skipped.length
      ? '<p class="cf-sub" style="color:#991b1b;">跳过明细：' + report.skipped.slice(0, 6).map(function(x){
          return "第" + x.line + "行(" + esc(x.reason) + ")";
        }).join("；") + "</p>"
      : "";
    m.querySelector(".cf-modal-body").innerHTML =
      '<div class="cf-ok"><b>✓ 导入汇总：' + esc(report.summaryText) + "</b>" +
      (report.filledMajorCount ? ("<p>其中 " + report.filledMajorCount + " 行缺失专业已自动补全为「未填写」。</p>") : "") +
      skipHtml +
      "<p>已生成 <code>选课名单.json</code> 并自动下载了一份；点击「过程化数据入仓」可按规范归档至个人仓库。</p></div>" +
      '<pre class="cf-json-preview">' + esc(json.slice(0, 1200)) + (json.length > 1200 ? "\n…" : "") + "</pre>";
    m.querySelector(".cf-modal-foot").innerHTML =
      '<button type="button" class="cf-btn" data-cf-modal="save">过程化数据入仓</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="localSave">写入本地目录</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="download">重新下载 JSON</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="roster">查看全班名单</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>';
    wireFoot();
  }

  /* ---------------- 全班名单、考勤与可复现随机点名 ---------------- */
  function statsHtml(){
    var c = {全部:state.roster.学生.length};
    STATUS.forEach(function(s){ c[s] = 0; });
    state.roster.学生.forEach(function(s){
      var k = STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常";
      c[k]++;
    });
    var keys = ["全部"].concat(STATUS);
    return '<div class="cf-stats">' + keys.map(function(k){
      return '<span class="cf-stat">' + k + " <b>" + c[k] + "</b></span>";
    }).join("") + "</div>";
  }
  function rowsHtml(){
    var kw = state.rosterView.keyword.toLowerCase();
    var filter = state.rosterView.filter;
    var rows = [];
    state.roster.学生.forEach(function(s, i){
      if(filter !== "全部" && (STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常") !== filter) return;
      var hay = [s.序号, s.学号, s.姓名, s.专业, s.备注].join(" ").toLowerCase();
      if(kw && hay.indexOf(kw) < 0) return;
      rows.push({i:i, s:s});
    });
    if(!rows.length) return '<tr><td colspan="6" class="cf-empty">没有符合条件的学生</td></tr>';
    return rows.map(function(r){
      var s = r.s, st = STATUS.indexOf(s.状态) > -1 ? s.状态 : "正常";
      return "<tr>" +
        "<td>" + esc(s.序号) + "</td>" +
        "<td>" + esc(s.学号) + "</td>" +
        "<td><b>" + esc(s.姓名) + "</b></td>" +
        "<td>" + esc(s.专业 || "未填写") + "</td>" +
        '<td><select class="cf-status cf-s-' + STATUS_CODE[st] + '" data-status="' + r.i + '" aria-label="' + esc(s.姓名) + '的考勤状态">' +
          STATUS.map(function(k){ return '<option value="' + k + '"' + (k === st ? " selected" : "") + ">" + k + "</option>"; }).join("") +
        "</select></td>" +
        '<td><input class="cf-remark" data-remark="' + r.i + '" value="' + esc(s.备注) + '" placeholder="备注" aria-label="' + esc(s.姓名) + '的备注"></td>' +
      "</tr>";
    }).join("");
  }
  function refreshRosterRows(){
    var m = state.modal;
    if(!m || m.hidden) return;
    var body = m.querySelector(".cf-modal-body");
    var tbody = byId("cfRosterRows");
    if(!body || !tbody) return;
    tbody.innerHTML = rowsHtml();
    var stats = byId("cfStats");
    if(stats) stats.innerHTML = statsHtml();
    Array.prototype.forEach.call(body.querySelectorAll(".cf-chip"), function(chip){
      chip.classList.toggle("on", chip.getAttribute("data-filter") === state.rosterView.filter);
    });
  }
  function openRoster(){
    state.rosterView = {filter:"全部", keyword:""};
    var body =
      '<div id="cfStats">' + statsHtml() + "</div>" +
      '<div class="cf-toolbar"><input id="cfSearch" class="cf-search" type="search" placeholder="搜索学号 / 姓名 / 专业" aria-label="搜索名单">' +
      '<div class="cf-chips">' + ["全部"].concat(STATUS).map(function(k){
        return '<button type="button" class="cf-chip' + (k === "全部" ? " on" : "") + '" data-filter="' + k + '">' + k + "</button>";
      }).join("") + "</div></div>" +
      '<div class="cf-table-scroll"><table class="cf-table"><thead><tr>' +
        "<th>序号</th><th>学号</th><th>姓名</th><th>专业</th><th>状态</th><th>备注</th>" +
      "</tr></thead><tbody id=\"cfRosterRows\">" + rowsHtml() + "</tbody></table></div>" +
      '<p class="cf-sub" id="cfRepoState"></p>' +
      '<p class="cf-sub">状态与备注保存在本机浏览器，可通过「过程化数据入仓」同步至个人仓库。更新时间：' + esc(state.roster.更新时间 || "—") + "</p>";
    var foot =
      '<button type="button" class="cf-btn" data-cf-modal="rollCall">公平随机点名</button>' +
      '<button type="button" class="cf-btn" data-cf-modal="save">过程化数据入仓</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="localSave">写入本地目录</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="download">下载 JSON</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="reload">从仓库载入</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="import">重新导入</button>' +
      '<button type="button" class="cf-btn danger" data-cf-modal="clear">清空名单</button>';
    var m = openModal("全班名单 · 考勤与公平点名", body, foot);
    updateRepoState();
    var mb = m.querySelector(".cf-modal-body");
    mb.addEventListener("input", function(e){
      if(e.target.id === "cfSearch"){
        state.rosterView.keyword = e.target.value.trim();
        refreshRosterRows();
      }
      if(e.target.matches && e.target.matches("[data-remark]")){
        var i = parseInt(e.target.getAttribute("data-remark"), 10);
        if(state.roster.学生[i]){
          state.roster.学生[i].备注 = e.target.value;
          state.roster.更新时间 = new Date().toLocaleString("zh-CN");
          saveLocal();
        }
      }
    });
    mb.addEventListener("change", function(e){
      if(!e.target.matches || !e.target.matches("[data-status]")) return;
      var i = parseInt(e.target.getAttribute("data-status"), 10);
      var s = state.roster.学生[i];
      if(!s) return;
      s.状态 = e.target.value;
      s.备注 = s.备注 || "";
      state.roster.更新时间 = new Date().toLocaleString("zh-CN");
      saveLocal();
      e.target.className = "cf-status cf-s-" + (STATUS_CODE[s.状态] || "other");
      refreshRosterRows();
      toast(s.姓名 + " 已标记为“" + s.状态 + "”");
    });
    mb.addEventListener("click", function(e){
      var chip = e.target.closest ? e.target.closest("[data-filter]") : null;
      if(!chip) return;
      state.rosterView.filter = chip.getAttribute("data-filter");
      refreshRosterRows();
    });
  }
  function openRollCallModal(){
    var defaultSeed = todayStr() + "-" + ((liveIdentity() && liveIdentity().room) || "ISAD-TEST") + "-R" + (state.rollCallLog.length + 1);
    var body =
      '<p class="cf-sub">基于 Mulberry32 确定性伪随机算法：相同种子与出勤名单必产出同一结果（可复现）；已点名学生权重按 <code>1/(1+被点次数)</code> 递减，保障答题机会均等，自动排除请假/缺勤人员。</p>' +
      '<label class="cf-field"><span>可复现随机种子（Seed）</span><input id="cfRollSeed" type="text" value="' + esc(defaultSeed) + '"></label>' +
      '<div id="cfRollResult" class="cf-ok" hidden></div>' +
      '<h4 class="cf-h4">点名审计日志（最近 10 条）</h4>' +
      '<div id="cfRollLog" class="cf-live-list">' + renderRollCallLogHtml() + '</div>';
    var foot =
      '<button type="button" class="cf-btn ghost" data-cf-modal="roster">返回名单</button>' +
      '<button type="button" class="cf-btn" data-cf-modal="doRollCall">执行公平点名</button>';
    openModal("可复现公平随机点名", body, foot);
  }
  function renderRollCallLogHtml(){
    if(!state.rollCallLog.length) return '<div class="cf-empty">暂无点名记录</div>';
    return state.rollCallLog.slice(-10).reverse().map(function(x){
      return '<div class="cf-dm-row"><span class="cf-dm-nick">' + esc(x.name) + '（' + esc(maskStudentId(x.sid)) + '）</span>' +
        '<span class="cf-dm-text">种子：' + esc(x.seed) + ' · 权重 ' + Number(x.weight).toFixed(2) + '</span></div>';
    }).join("");
  }
  function runRollCallInModal(){
    var seed = trim(byId("cfRollSeed") && byId("cfRollSeed").value) || (todayStr() + "-ISAD");
    var counts = {};
    state.rollCallLog.forEach(function(x){ counts[String(x.sid)] = (counts[String(x.sid)] || 0) + 1; });
    var res = seededRollCall(state.roster.学生, seed, counts);
    var box = byId("cfRollResult");
    if(!res){
      toast("没有可点名的在勤学生（请先导入名单）", "warn"); return;
    }
    state.rollCallLog.push({
      seed: res.seed,
      sid: res.picked.学号,
      name: res.picked.姓名,
      weight: res.weight,
      eligibleCount: res.eligibleCount,
      timestamp: res.timestamp
    });
    saveRollCallLog();
    if(box){
      box.hidden = false;
      box.innerHTML = '<b>抽中同学：' + esc(res.picked.姓名) + '（' + esc(maskStudentId(res.picked.学号)) + ' · ' + esc(res.picked.专业) + '）</b>' +
        '<p class="cf-sub">种子：<code>' + esc(res.seed) + '</code> · 在勤候选 ' + res.eligibleCount + ' 人 · 公平权重 ' + res.weight.toFixed(2) + '</p>';
    }
    var logEl = byId("cfRollLog");
    if(logEl) logEl.innerHTML = renderRollCallLogHtml();
    byId("cfRollSeed").value = todayStr() + "-" + ((liveIdentity() && liveIdentity().room) || "ISAD-TEST") + "-R" + (state.rollCallLog.length + 1);
  }

  /* ---------------- [A2 + A3] 云端师生互动 ---------------- */
  function hasCloud(){ return !!cloud(); }
  function liveIdentity(){ return hasCloud() ? cloud().getIdentity() : null; }

  function openLiveEntry(){
    if(!hasCloud()){ toast("互动模块未加载", "warn"); return; }
    var id = liveIdentity();
    if(id){ openLivePanel(); return; }
    var mockChecked = cloud().isMockMode() ? " checked" : "";
    var body =
      '<p class="cf-sub">输入课堂号与昵称即可进入；同一课堂号内学生弹幕与答题自动去重并秒级同步。</p>' +
      '<label class="cf-check"><input type="checkbox" id="cfMockMode"' + mockChecked + '> 本地 Mock 沙箱模式（考试演示/自测推荐，绝不写入线上生产库）</label>' +
      '<label class="cf-field"><span>身份</span><select id="cfLiveRole">' +
        '<option value="student">学生（发弹幕 / 答题）</option>' +
        '<option value="teacher">教师（发布题目 / 管理弹幕 / 统计）</option>' +
      '</select></label>' +
      '<label class="cf-field"><span>课堂号</span><input id="cfLiveRoom" type="text" maxlength="24" value="' + esc(cloud().config.defaultRoom) + '" placeholder="ISAD-TEST"></label>' +
      '<label class="cf-field"><span>昵称 / 姓名</span><input id="cfLiveName" type="text" maxlength="40" placeholder="例如：张三"></label>' +
      '<div id="cfTeacherGate" hidden>' +
        '<label class="cf-field"><span>教师口令 / 一次性课堂码</span><input id="cfTeacherCode" type="password" autocomplete="off" placeholder="输入教师口令或下方生成的一次性课堂码"></label>' +
        '<button type="button" class="cf-btn ghost" data-cf-modal="genSessionCode">生成本次会话一次性课堂码</button>' +
        '<p class="cf-sub" id="cfSessionCodeHint"></p>' +
        '<p class="cf-sub"><b>安全边界说明：</b>已移除前端明文口令，改用加盐 SHA-256 哈希与一次性课堂码校验，且源码与控制台不输出凭据。因纯静态站无自建鉴权后端，该机制仅防源码直视与普通误入；严格生产鉴权需接入 OAuth / 服务端 JWT。</p>' +
      '</div>';
    var foot =
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">取消</button>' +
      '<button type="button" class="cf-btn" data-cf-modal="liveEnter">进入课堂</button>';
    openModal("进入课堂互动", body, foot);
    var role = byId("cfLiveRole");
    role.addEventListener("change", function(){ byId("cfTeacherGate").hidden = role.value !== "teacher"; });
  }
  function enterLive(){
    var mockEl = byId("cfMockMode");
    if(mockEl) cloud().enableMockMode(mockEl.checked);
    var role = byId("cfLiveRole").value;
    var room = byId("cfLiveRoom").value.trim();
    var name = byId("cfLiveName").value.trim();
    if(!name){ toast("请输入昵称", "warn"); return; }
    if(role === "teacher" && !cloud().checkTeacherCode(byId("cfTeacherCode").value)){
      toast("教师身份校验失败（口令或一次性课堂码不匹配）", "warn"); return;
    }
    cloud().setIdentity(role, room, name);
    startLiveSync();
    openLivePanel();
    toast("已进入课堂：" + (room || cloud().config.defaultRoom) + (cloud().isMockMode() ? "（本地 Mock）" : ""));
  }
  function updateSyncBanner(){
    var el = byId("cfSyncStatus");
    if(!el) return;
    if(state.live.degraded){
      el.innerHTML = '<span style="color:#991b1b;">⚠ 云端同步连续失败，已降级暂停空转。</span> <button type="button" class="cf-btn ghost" data-cf-modal="liveReconnect">手动重连</button>';
    }else{
      el.textContent = "同步状态：正常（ID 去重已启用，切回标签页自动补拉）";
    }
  }
  function stopLiveSync(){
    if(state.live.dmStop){ state.live.dmStop(); state.live.dmStop = null; }
    if(state.live.qStop){ state.live.qStop(); state.live.qStop = null; }
    state.live.degraded = false;
  }
  function bindVisibilityCatchUp(){
    if(state.live.visibilityBound || typeof document === "undefined") return;
    state.live.visibilityBound = true;
    document.addEventListener("visibilitychange", function(){
      if(document.visibilityState === "visible" && liveIdentity()){
        if(state.live.dmStop && state.live.dmStop.triggerNow) state.live.dmStop.triggerNow();
        if(state.live.qStop && state.live.qStop.triggerNow) state.live.qStop.triggerNow();
      }
    });
  }
  function startLiveSync(){
    stopLiveSync();
    var id = liveIdentity();
    if(!id || !hasCloud()) return;
    state.live.lastDm = 0;
    state.live.lastQ = 0;
    state.live.seenDmIds = {};
    state.live.seenQIds = {};
    state.live.degraded = false;
    bindVisibilityCatchUp();

    var pollHooks = {
      intervalMs: cloud().config.pollMs || 2000,
      maxFailures: 3,
      onDegrade: function(){
        state.live.degraded = true;
        toast("网络异常，云端轮询已自动降级停止，请点击重连", "warn");
        updateSyncBanner();
      },
      onRecover: function(){
        state.live.degraded = false;
        updateSyncBanner();
      }
    };

    state.live.dmStop = cloud().poll(function(){
      return cloud().fetchDanmaku(state.live.lastDm).then(function(rows){
        if(!rows || !rows.length) return;
        var hasNew = false;
        rows.forEach(function(r){
          var rid = Number(r.id);
          if(state.live.seenDmIds[rid]) return;
          state.live.seenDmIds[rid] = true;
          hasNew = true;
          state.live.lastDm = Math.max(state.live.lastDm, rid);
          if(r.visible !== false && (id.role === "teacher" || r.nickname !== id.nickname)) shoot(r.content);
        });
        if(hasNew && id.role === "teacher") refreshTeacherList();
      });
    }, pollHooks);

    state.live.qStop = cloud().poll(function(){
      return cloud().fetchQuestions(state.live.lastQ).then(function(rows){
        if(!rows || !rows.length) return;
        var fresh = [];
        rows.forEach(function(r){
          var rid = Number(r.id);
          if(state.live.seenQIds[rid]) return;
          state.live.seenQIds[rid] = true;
          state.live.lastQ = Math.max(state.live.lastQ, rid);
          fresh.push(r);
        });
        if(!fresh.length) return;
        if(id.role === "student") showIncomingQuestion(fresh[fresh.length - 1]);
        else refreshTeacherList();
      });
    }, pollHooks);
  }

  function refreshTeacherList(){
    var m = state.modal;
    if(!m || m.hidden) return;
    var box = byId("cfLiveDmList");
    if(box){
      cloud().fetchDanmaku(0, 100).then(function(rows){
        box.innerHTML = rows.length ? rows.slice().reverse().map(function(r){
          return '<div class="cf-dm-row"><span class="cf-dm-nick">' + esc(r.nickname) + "</span>" +
            '<span class="cf-dm-text">' + esc(r.content) + "</span>" +
            (r.visible !== false ? '<button type="button" class="cf-dm-hide" data-hide="' + r.id + '">隐藏</button>' : '<span class="cf-dm-hidden">已隐藏</span>') +
            "</div>";
        }).join("") : '<div class="cf-empty">暂无弹幕</div>';
      }).catch(function(){});
    }
    var qbox = byId("cfLiveQuestionList");
    if(qbox){
      cloud().fetchQuestions(0).then(function(rows){
        qbox.innerHTML = rows.length ? rows.slice().reverse().map(function(r){
          var opts = parseOptions(r.options);
          return '<div class="cf-q-row"><b>#' + r.id + " " + esc(r.stem) + "</b>" +
            '<span class="cf-sub">' + opts.map(function(o, i){ return "ABCD"[i] + ". " + esc(o); }).join(" · ") + "</span>" +
            '<button type="button" class="cf-btn ghost" data-stats="' + r.id + '">答题统计</button>' +
            '<button type="button" class="cf-btn ghost" data-withdraw="' + r.id + '">撤回</button></div>';
        }).join("") : '<div class="cf-empty">暂无已发布题目</div>';
      }).catch(function(){});
    }
  }
  function parseOptions(raw){
    if(Array.isArray(raw)) return raw;
    try { var a = JSON.parse(raw || "[]"); return Array.isArray(a) ? a : []; } catch(e){ return []; }
  }
  function openLivePanel(){
    var id = liveIdentity();
    if(!id) return openLiveEntry();
    if(id.role === "teacher") openTeacherPanel(id);
    else openStudentPanel(id);
  }
  function openTeacherPanel(id){
    var body =
      '<div class="cf-live-head"><span class="cf-badge teacher">教师端</span> 课堂 ' + esc(id.room || cloud().config.defaultRoom) + ' · ' + esc(id.nickname) +
      (cloud().isMockMode() ? ' <span class="cf-badge">Mock 沙箱</span>' : "") +
      ' <button type="button" class="cf-btn ghost" data-cf-modal="liveSwitch">切换身份</button></div>' +
      '<p class="cf-sub" id="cfSyncStatus"></p>' +
      '<h4 class="cf-h4">发布随堂题</h4>' +
      '<label class="cf-field"><span>题干</span><textarea id="cfQStem" rows="2" maxlength="500" placeholder="例如：需求分析阶段的核心产出是什么？"></textarea></label>' +
      '<label class="cf-field"><span>选项（每行一个，A/B/C/D）</span><textarea id="cfQOpts" rows="4" placeholder="需求规格说明书&#10;项目计划&#10;测试报告&#10;用户手册"></textarea></label>' +
      '<label class="cf-field"><span>正确答案</span><select id="cfQAnswer"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select></label>' +
      '<label class="cf-field"><span>限时答题（超时自动锁题）</span><select id="cfQDuration"><option value="0">不限时</option><option value="30">30 秒</option><option value="60" selected>60 秒</option><option value="120">120 秒</option><option value="180">180 秒</option></select></label>' +
      '<button type="button" class="cf-btn" data-cf-modal="livePublish">发布题目</button>' +
      '<h4 class="cf-h4">弹幕管理</h4><div id="cfLiveDmList" class="cf-live-list"><div class="cf-empty">加载中…</div></div>' +
      '<h4 class="cf-h4">已发布题目</h4><div id="cfLiveQuestionList" class="cf-live-list"><div class="cf-empty">加载中…</div></div>';
    var foot =
      '<button type="button" class="cf-btn" data-cf-modal="liveDashboard">学情驾驶舱</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="liveHistory">历史查询</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="save">归档课堂数据</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>';
    openModal("课堂互动 · 教师端", body, foot);
    updateSyncBanner();
    refreshTeacherList();
    var mb = state.modal.querySelector(".cf-modal-body");
    mb.addEventListener("click", function(e){
      var t = e.target;
      if(t.matches && t.matches("[data-hide]")){
        cloud().hideDanmaku(t.getAttribute("data-hide")).then(function(){ toast("已隐藏该弹幕"); refreshTeacherList(); }).catch(function(err){ toast(err.message, "warn"); });
      }
      if(t.matches && t.matches("[data-withdraw]")){
        cloud().withdrawQuestion(t.getAttribute("data-withdraw")).then(function(){ toast("题目已撤回"); refreshTeacherList(); }).catch(function(err){ toast(err.message, "warn"); });
      }
      if(t.matches && t.matches("[data-stats]")) showStats(t.getAttribute("data-stats"));
    });
  }

  /* ---------------- [A4] 答题统计增强 ---------------- */
  function showStats(qid){
    var meta = state.questionMeta[String(qid)] || null;
    var correctIdx = meta ? meta.answer_index : null;
    cloud().fetchAnswers(qid).then(function(rows){
      var stats = computeAnswerStats(rows || [], correctIdx);
      var body = "";
      if(!stats.total){
        body =
          '<div class="cf-empty" style="padding:24px 12px;text-align:center;">' +
            '<b>题目 #' + esc(qid) + ' 暂无学生作答</b>' +
            '<p class="cf-sub">请确认学生已进入同一课堂号并提交答案，点击下方按钮可刷新。</p>' +
          '</div>';
      }else{
        body =
          '<p class="cf-sub">题目 #' + esc(qid) + ' · 有效作答 <b>' + stats.total + '</b> 人' +
            (stats.duplicateCount ? ('（已过滤重复提交 ' + stats.duplicateCount + ' 次）') : "") +
            (stats.accuracy !== null ? (' · 正确率 <b>' + stats.accuracy + '%</b>（标准答案 ' + "ABCD"[stats.correctIndex] + '）') : "") +
          '</p>' +
          '<div class="cf-stats">' +
            ["A", "B", "C", "D"].map(function(k, i){
              var isAns = stats.correctIndex === i;
              return '<span class="cf-stat"' + (isAns ? ' style="border:1px solid #059669;background:#ecfdf5;"' : "") + '>' +
                k + (isAns ? " ✓" : "") + " <b>" + stats.counts[i] + "</b> 人（" + stats.ratios[i] + "%）</span>";
            }).join("") +
          '</div>' +
          renderAccuracyBarSvg(["A", "B", "C", "D"].map(function(k, i){
            return {label: k + (stats.correctIndex === i ? "✓" : ""), value: stats.ratios[i], color: stats.correctIndex === i ? "#059669" : "#3b82f6"};
          })) +
          '<div class="cf-ok" style="margin:10px 0;"><b>智能学情提示：</b>' + esc(stats.insight) + '</div>' +
          '<div class="cf-live-list">' + stats.dedupRows.slice(-30).map(function(r){
            var tag = stats.correctIndex === null ? "" : (r.choice === stats.correctIndex ? " ✓" : " ✕");
            return '<div class="cf-dm-row"><span class="cf-dm-nick">' + esc(r.display_name) + '</span><span class="cf-dm-text">' + "ABCD"[r.choice] + tag + "</span></div>";
          }).join("") + "</div>";
      }
      var foot =
        '<button type="button" class="cf-btn ghost" data-cf-modal="liveBack">返回教师端</button>' +
        (stats.total ? '<button type="button" class="cf-btn" id="cfExportStatsCsv">导出统计 CSV</button>' : "");
      openModal("答题统计 · #" + qid, body, foot);
      var expBtn = byId("cfExportStatsCsv");
      if(expBtn){
        expBtn.addEventListener("click", function(){
          downloadText("question-" + qid + "-stats.csv", buildStatsCsv(qid, stats), "text/csv;charset=utf-8");
          toast("已导出答题统计 CSV");
        });
      }
    }).catch(function(err){ toast(err.message, "warn"); });
  }

  /* ---------------- [拓展 2 UI] 教师端学情数据分析驾驶舱 ---------------- */
  function openDashboard(){
    cloud().fetchQuestions(0).then(function(qRows){
      var qs = qRows || [];
      return Promise.all(qs.map(function(q){
        return cloud().fetchAnswers(q.id).then(function(aRows){ return {qid: String(q.id), rows: aRows || []}; });
      })).then(function(pairs){
        var map = {};
        pairs.forEach(function(p){ map[p.qid] = p.rows; });
        var m = computeDashboardMetrics(state.roster, qs, map, state.questionMeta);
        var svg = renderAccuracyBarSvg(m.perQuestion.filter(function(x){ return x.accuracy !== null; }).map(function(x){
          return {label: x.label, value: x.accuracy};
        }));
        var body =
          '<div class="cf-stats" style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-bottom:10px;">' +
            '<span class="cf-stat">应到 / 实到：<b>' + m.totalStudents + ' / ' + m.presentCount + '</b>（出勤率 ' + m.attendanceRate + '%）</span>' +
            '<span class="cf-stat">答题参与：<b>' + m.participantCount + '</b> 人（参与率 ' + m.participationRate + '%）</span>' +
            '<span class="cf-stat">已发布题目：<b>' + m.questionCount + '</b> 道</span>' +
            '<span class="cf-stat">平均正确率：<b>' + (m.avgAccuracy !== null ? (m.avgAccuracy + "%") : "暂无") + '</b></span>' +
          '</div>' +
          '<h4 class="cf-h4">各题正确率分布（零依赖本地 SVG 图表）</h4>' + svg +
          '<div class="cf-ok" style="margin:10px 0;"><b>综合学情诊断：</b>' + esc(m.teachingAdvice) + '</div>' +
          '<div class="cf-live-list">' + (m.perQuestion.length ? m.perQuestion.map(function(it){
            return '<div class="cf-dm-row"><span class="cf-dm-nick">' + esc(it.label) + '</span><span class="cf-dm-text">' +
              esc(it.stem.slice(0, 32)) + ' · ' + it.total + '人 · ' + (it.accuracy !== null ? (it.accuracy + "%") : "未评分") + '</span></div>';
          }).join("") : '<div class="cf-empty">尚未发布随堂题目</div>') + '</div>';
        var scorecards = buildStudentScorecard(state.roster, qs, map, state.questionMeta);
        body += '<h4 class="cf-h4">学生个人学情成绩单（共 ' + scorecards.length + ' 人）</h4>' +
          (scorecards.length ? '<div class="cf-table-scroll" style="max-height:280px;overflow-y:auto;"><table class="cf-table"><thead style="position:sticky;top:0;z-index:2;"><tr><th>姓名</th><th>考勤</th><th>已答</th><th>答对</th><th>正确率</th></tr></thead><tbody>' +
            scorecards.map(function(c){
              return '<tr><td>' + esc(c.name) + '</td><td>' + esc(c.status) + '</td><td>' + c.answered + '</td><td>' + c.correct + '</td><td><b>' + c.accuracy + '%</b></td></tr>';
            }).join("") + '</tbody></table></div>' : '<div class="cf-empty">暂无学生成绩记录</div>');
        var foot =
          '<button type="button" class="cf-btn ghost" data-cf-modal="liveBack">返回教师端</button>' +
          (scorecards.length ? '<button type="button" class="cf-btn ghost" id="cfExportScoreCsv">导出成绩单 CSV</button>' : "") +
          '<button type="button" class="cf-btn" data-cf-modal="save">一键归档本节数据</button>';
        openModal("教师端学情驾驶舱", body, foot);
        var scBtn = byId("cfExportScoreCsv");
        if(scBtn){
          scBtn.addEventListener("click", function(){
            downloadText("classroom-scorecard.csv", buildScorecardCsv(scorecards), "text/csv;charset=utf-8");
            toast("已导出全班学情成绩单 CSV");
          });
        }
      });
    }).catch(function(err){ toast(err.message, "warn"); });
  }

  /* ---------------- [拓展 3 UI] 课堂历史归档查询面板 ---------------- */
  function openArchiveHistory(keyword){
    var kw = trim(keyword || "");
    var items = searchArchiveHistory(kw);
    var listHtml = items.length ? items.map(function(it, idx){
      var s = it.summary || {};
      var c = s.counts || {};
      return '<div class="cf-q-row"><b>' + esc(it.baseDir) + '</b>' +
        '<span class="cf-sub">课堂 ' + esc(s.room || "-") + ' · 日期 ' + esc(s.date || "-") +
        ' · 学生 ' + (c.students || 0) + ' / 弹幕 ' + (c.danmaku || 0) + ' / 题目 ' + (c.questions || 0) + ' / 答卷 ' + (c.answers || 0) + '</span>' +
        '<button type="button" class="cf-btn ghost" data-hist-dl="' + idx + '">导出摘要 JSON</button></div>';
    }).join("") : '<div class="cf-empty">暂无匹配的本地归档记录（点击“归档课堂数据”后将自动记录在此）。</div>';
    var body =
      '<label class="cf-field"><span>按课堂号或日期检索历史记录</span><input id="cfHistSearch" type="text" value="' + esc(kw) + '" placeholder="输入课堂号或 YYYY-MM-DD 回车检索"></label>' +
      '<div id="cfHistList" class="cf-live-list">' + listHtml + '</div>';
    var foot =
      '<button type="button" class="cf-btn ghost" data-cf-modal="liveBack">返回教师端</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>';
    openModal("课堂历史归档查询", body, foot);
    var inp = byId("cfHistSearch");
    if(inp){
      inp.addEventListener("keydown", function(e){
        if(e.key === "Enter"){ e.preventDefault(); openArchiveHistory(inp.value); }
      });
    }
    var mb = state.modal && state.modal.querySelector(".cf-modal-body");
    if(mb){
      mb.addEventListener("click", function(e){
        var b = e.target.closest ? e.target.closest("[data-hist-dl]") : null;
        if(!b) return;
        var item = items[parseInt(b.getAttribute("data-hist-dl"), 10)];
        if(item){
          downloadText((item.summary && item.summary.room ? item.summary.room : "classroom") + "-summary.json", JSON.stringify(item.summary, null, 2), "application/json;charset=utf-8");
          toast("已导出历史课堂摘要 JSON");
        }
      });
    }
  }

  /* ---------------- [拓展 4 UI] 课堂脉搏：举手排队与节奏反馈 ---------------- */
  function openPulsePanel(){
    var ps = loadPulseState();
    var sum = summarizeMood(ps.moods);
    var activeHands = ps.hands.filter(function(h){ return !h.resolved; });
    var barHtml = sum.total ? (
      '<div style="display:flex;height:14px;border-radius:999px;overflow:hidden;background:#e2e8f0;margin:8px 0;">' +
        '<div style="width:' + sum.okPct + '%;background:#10b981;" title="听懂了"></div>' +
        '<div style="width:' + sum.fastPct + '%;background:#f59e0b;" title="有点快"></div>' +
        '<div style="width:' + sum.repeatPct + '%;background:#ef4444;" title="再讲一遍"></div>' +
      '</div>'
    ) : '<div style="height:10px;border-radius:999px;background:#e2e8f0;margin:8px 0;"></div>';
    var body =
      '<h4 class="cf-h4">课堂听课节奏反馈（共 ' + sum.total + ' 票）</h4>' +
      barHtml +
      '<div class="cf-stats">' +
        '<span class="cf-stat">听懂了 <b>' + sum.ok + '</b>（' + sum.okPct + '%）</span>' +
        '<span class="cf-stat">有点快 <b>' + sum.fast + '</b>（' + sum.fastPct + '%）</span>' +
        '<span class="cf-stat">再讲一遍 <b>' + sum.repeat + '</b>（' + sum.repeatPct + '%）</span>' +
      '</div>' +
      '<div class="cf-ok" style="margin:8px 0;' + (sum.needSlowDown ? 'background:#fef2f2;border-color:#fecaca;color:#991b1b;' : '') + '"><b>节奏诊断：</b>' + esc(sum.advice) + '</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:8px;margin:10px 0;">' +
        '<button type="button" class="cf-btn ghost" data-pulse-mood="ok">👍 听懂了</button>' +
        '<button type="button" class="cf-btn ghost" data-pulse-mood="fast">⚡ 有点快</button>' +
        '<button type="button" class="cf-btn ghost" data-pulse-mood="repeat">🔁 再讲一遍</button>' +
      '</div>' +
      '<h4 class="cf-h4">举手提问队列（待解答 ' + activeHands.length + ' 人）</h4>' +
      '<div style="display:flex;gap:8px;margin:8px 0;">' +
        '<input id="cfHandTopic" type="text" maxlength="80" placeholder="输入想提问的知识点（选填）" style="flex:1;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;">' +
        '<button type="button" class="cf-btn" id="cfRaiseHandBtn">✋ 举手排队</button>' +
      '</div>' +
      '<div class="cf-live-list">' + (activeHands.length ? activeHands.map(function(h, idx){
        return '<div class="cf-dm-row"><span class="cf-dm-nick">#' + (idx + 1) + ' ' + esc(h.nickname) + '</span>' +
          '<span class="cf-dm-text">' + esc(h.topic) + '</span>' +
          '<button type="button" class="cf-btn ghost" data-resolve-hand="' + esc(h.id) + '">已解答</button></div>';
      }).join("") : '<div class="cf-empty">当前无人举手，欢迎点击上方按钮举手排队。</div>') + '</div>';
    var foot =
      '<button type="button" class="cf-btn ghost" id="cfResetPulseBtn">清空本节脉搏</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>';
    openModal("课堂脉搏 · 举手与节奏反馈", body, foot);
    var mb = state.modal && state.modal.querySelector(".cf-modal-body");
    if(mb){
      mb.addEventListener("click", function(e){
        var mBtn = e.target.closest ? e.target.closest("[data-pulse-mood]") : null;
        if(mBtn){
          submitMood(mBtn.getAttribute("data-pulse-mood"));
          toast("已记录课堂节奏反馈");
          openPulsePanel();
          return;
        }
        var rBtn = e.target.closest ? e.target.closest("[data-resolve-hand]") : null;
        if(rBtn){
          resolveHand(rBtn.getAttribute("data-resolve-hand"));
          toast("已标记该同学提问为已解答");
          openPulsePanel();
        }
      });
    }
    var rhBtn = byId("cfRaiseHandBtn");
    if(rhBtn){
      rhBtn.addEventListener("click", function(){
        var id = liveIdentity();
        var nick = (id && id.nickname) || "课堂同学";
        var topic = byId("cfHandTopic") ? byId("cfHandTopic").value : "";
        raiseHand(nick, topic);
        toast("已加入举手排队队列");
        openPulsePanel();
      });
    }
    var rstBtn = byId("cfResetPulseBtn");
    if(rstBtn){
      rstBtn.addEventListener("click", function(){
        savePulseState({hands: [], moods: {ok: 0, fast: 0, repeat: 0}});
        toast("已重置课堂脉搏记录");
        openPulsePanel();
      });
    }
  }

  /* ---------------- 一键载入演示课堂数据（方便现场零配置演示） ---------------- */
  function seedDemoClassroom(){
    if(!hasCloud()) return Promise.reject(new Error("云端模块未加载"));
    cloud().enableMockMode(true);
    cloud().resetMockDb();
    state.roster = {
      课程: "信息系统分析与设计",
      更新日期: todayStr(),
      学生: [
        {学号: "2541403006", 姓名: "俞楷锋", 专业: "信息资源管理", 状态: "在勤"},
        {学号: "2541403011", 姓名: "林清雅", 专业: "信息资源管理", 状态: "在勤"},
        {学号: "2541403012", 姓名: "周明远", 专业: "信息管理与信息系统", 状态: "在勤"},
        {学号: "2541403013", 姓名: "陈思涵", 专业: "信息资源管理", 状态: "在勤"},
        {学号: "2541403014", 姓名: "陆景川", 专业: "数据科学", 状态: "在勤"},
        {学号: "2541403015", 姓名: "许嘉宁", 专业: "信息资源管理", 状态: "请假"},
        {学号: "2541403016", 姓名: "宋知夏", 专业: "档案学", 状态: "缺勤"},
        {学号: "2541403017", 姓名: "顾言深", 专业: "信息资源管理", 状态: "在勤"}
      ]
    };
    saveLocal();
    cloud().setIdentity("teacher", "ISAD-DEMO", "丁老师");
    return cloud().sendDanmaku("欢迎来到信息系统分析与设计演示课堂！")
      .then(function(){ return cloud().sendDanmaku("老师，列级权限和 RLS 的区别能再举个例子吗？"); })
      .then(function(){
        return cloud().publishQuestion({
          stem: "需求分析阶段的核心交付物是什么？",
          options: ["需求规格说明书（SRS）", "部署脚本", "硬件采购清单", "运维值班表"],
          answer_index: 0,
          duration_sec: 60
        });
      })
      .then(function(r1){
        var q1 = r1[0].id;
        state.questionMeta[String(q1)] = {answer_index: 0, stem: r1[0].stem, options: parseOptions(r1[0].options), duration_sec: 60, deadline_at: r1[0].deadline_at};
        return cloud().publishQuestion({
          stem: "为防止学生端读取测验标准答案，应采用哪种数据库保护措施？",
          options: ["前端隐藏按钮", "列级权限隔离 answer_index", "注释掉 HTML", "修改字体颜色"],
          answer_index: 1,
          duration_sec: 90
        }).then(function(r2){
          var q2 = r2[0].id;
          state.questionMeta[String(q2)] = {answer_index: 1, stem: r2[0].stem, options: parseOptions(r2[0].options), duration_sec: 90, deadline_at: r2[0].deadline_at};
          saveQMeta();
          var demoAns = [
            {nick: "俞楷锋", q1: 0, q2: 1},
            {nick: "林清雅", q1: 0, q2: 1},
            {nick: "周明远", q1: 0, q2: 0},
            {nick: "陈思涵", q1: 0, q2: 2},
            {nick: "陆景川", q1: 1, q2: 0},
            {nick: "顾言深", q1: 0, q2: 1}
          ];
          var chain = Promise.resolve();
          demoAns.forEach(function(a){
            chain = chain.then(function(){
              cloud().setIdentity("student", "ISAD-DEMO", a.nick);
              return cloud().submitAnswer(q1, a.q1).then(function(){
                return cloud().submitAnswer(q2, a.q2);
              });
            });
          });
          return chain.then(function(){
            cloud().setIdentity("teacher", "ISAD-DEMO", "丁老师");
            savePulseState({
              hands: [
                {id: "H_DEMO_1", nickname: "林清雅", topic: "ER 图外键约束在 Supabase 中如何建索引？", created_at: new Date().toISOString(), resolved: false},
                {id: "H_DEMO_2", nickname: "周明远", topic: "GitHub Contents API 409 冲突怎么自动处理？", created_at: new Date().toISOString(), resolved: false}
              ],
              moods: {ok: 14, fast: 4, repeat: 2}
            });
            return cloud().exportRoomSnapshot().then(function(snap){
              buildArchiveBundle(snap, true);
              startLiveSync();
              return {room: "ISAD-DEMO", students: state.roster.学生.length, questions: 2};
            });
          });
        });
      });
  }

  function openStudentPanel(id){
    var body =
      '<div class="cf-live-head"><span class="cf-badge">学生端</span> 课堂 ' + esc(id.room || cloud().config.defaultRoom) + ' · ' + esc(id.nickname) +
      (cloud().isMockMode() ? ' <span class="cf-badge">Mock 沙箱</span>' : "") +
      ' <button type="button" class="cf-btn ghost" data-cf-modal="liveSwitch">切换身份</button></div>' +
      '<p class="cf-sub" id="cfSyncStatus"></p>' +
      '<label class="cf-field"><span>发送弹幕到教师端</span><input id="cfLiveDmText" type="text" maxlength="200" placeholder="输入弹幕，回车发送"></label>' +
      '<button type="button" class="cf-btn" data-cf-modal="liveSend">发送弹幕</button>' +
      '<h4 class="cf-h4">当前题目</h4><div id="cfLiveQuestion" class="cf-q-card"><div class="cf-empty">等待教师发布题目…</div></div>' +
      '<p class="cf-sub">弹幕与题目每 2 秒自动同步并去重；每题仅计首次有效提交。</p>';
    openModal("课堂互动 · 学生端", body, '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>');
    updateSyncBanner();
    var f = byId("cfLiveDmText");
    f.addEventListener("keydown", function(e){ if(e.key === "Enter"){ e.preventDefault(); sendLive(); } });
  }
  function sendLive(){
    var f = byId("cfLiveDmText");
    if(!f || !f.value.trim()){ toast("请输入弹幕内容", "warn"); return; }
    var text = f.value.trim();
    cloud().sendDanmaku(text).then(function(){ f.value = ""; shoot(text); f.focus(); }).catch(function(err){ toast(err.message, "warn"); });
  }
  function showIncomingQuestion(q){
    var box = byId("cfLiveQuestion");
    if(!box) return;
    if(state.live.currentQ === q.id) return;
    state.live.currentQ = q.id;
    if(state.live.qCountdownTimer){ clearInterval(state.live.qCountdownTimer); state.live.qCountdownTimer = null; }
    var meta = state.questionMeta[String(q.id)] || {};
    var qMerged = {
      id: q.id,
      stem: q.stem,
      options: q.options,
      created_at: q.created_at,
      duration_sec: q.duration_sec || meta.duration_sec || 0,
      deadline_at: q.deadline_at || meta.deadline_at || null
    };
    var opts = parseOptions(qMerged.options);
    var already = state.answeredQids[String(q.id)];
    var tState = getQuestionTimerState(qMerged);
    var lockedInit = already !== undefined || tState.expired;
    box.innerHTML = '<div class="cf-q-stem">#' + q.id + " " + esc(q.stem) + "</div>" +
      (tState.limited ? '<p class="cf-sub" id="cfQTimer" style="color:#b45309;font-weight:600;">' + (tState.expired ? "⏱ 本题已超时截止，禁止提交" : ("⏱ 限时答题剩余：" + tState.remainingSec + " 秒")) + '</p>' : "") +
      opts.map(function(o, i){
        var disabled = lockedInit ? " disabled" : "";
        var pickedCls = already === i ? " picked" : "";
        return '<button type="button" class="cf-q-opt' + pickedCls + '" data-answer="' + q.id + ":" + i + '"' + disabled + '>' + "ABCD"[i] + ". " + esc(o) + "</button>";
      }).join("") +
      (already !== undefined ? '<p class="cf-sub">✓ 你已完成本题作答（已防重复提交）</p>' : "");
    if(tState.limited && !tState.expired && already === undefined){
      state.live.qCountdownTimer = setInterval(function(){
        var cur = getQuestionTimerState(qMerged);
        var el = byId("cfQTimer");
        if(cur.expired){
          clearInterval(state.live.qCountdownTimer);
          state.live.qCountdownTimer = null;
          if(el) el.textContent = "⏱ 本题已超时截止，已自动锁题";
          Array.prototype.forEach.call(box.querySelectorAll(".cf-q-opt"), function(x){ x.disabled = true; });
        }else if(el){
          el.textContent = "⏱ 限时答题剩余：" + cur.remainingSec + " 秒";
        }
      }, 1000);
    }
    var mb = state.modal && state.modal.querySelector(".cf-modal-body");
    if(!mb) return;
    mb.onclick = function(e){
      var b = e.target.closest ? e.target.closest("[data-answer]") : null;
      if(!b || b.disabled) return;
      var parts = b.getAttribute("data-answer").split(":");
      var qidStr = parts[0], ansIdx = parseInt(parts[1], 10);
      if(state.answeredQids[qidStr] !== undefined){
        toast("本题已提交，禁止重复作答", "warn"); return;
      }
      if(getQuestionTimerState(qMerged).expired){
        toast("本题已超时截止，无法提交", "warn");
        Array.prototype.forEach.call(box.querySelectorAll(".cf-q-opt"), function(x){ x.disabled = true; });
        return;
      }
      cloud().submitAnswer(qidStr, ansIdx).then(function(){
        state.answeredQids[qidStr] = ansIdx;
        if(state.live.qCountdownTimer){ clearInterval(state.live.qCountdownTimer); state.live.qCountdownTimer = null; }
        toast("已提交答案 " + "ABCD"[ansIdx]);
        Array.prototype.forEach.call(box.querySelectorAll(".cf-q-opt"), function(x){
          x.classList.remove("picked");
          x.disabled = true;
        });
        b.classList.add("picked");
      }).catch(function(err){ toast(err.message, "warn"); });
    };
  }

  /* ---------------- 弹幕（保留 v1.0 能力） ---------------- */
  function shoot(text){
    if(typeof document === "undefined") return;
    var layer = byId("cfDanmaku");
    if(!layer || layer.hidden || !text) return;
    while(layer.childNodes.length >= 18) layer.removeChild(layer.firstChild);
    var item = document.createElement("span");
    item.className = "cf-danmaku-item";
    item.textContent = text;
    item.style.top = (6 + Math.random() * 76) + "%";
    item.style.animationDuration = (10 + Math.random() * 5) + "s";
    layer.appendChild(item);
    item.addEventListener("animationend", function(){ item.remove(); });
  }
  function toggleDanmaku(btn){
    state.danmakuOn = !state.danmakuOn;
    var layer = byId("cfDanmaku");
    if(!layer){
      layer = document.createElement("div");
      layer.id = "cfDanmaku";
      layer.className = "cf-danmaku";
      layer.hidden = true;
      layer.setAttribute("aria-hidden", "true");
      document.body.appendChild(layer);
    }
    layer.hidden = !state.danmakuOn;
    if(btn){
      btn.classList.toggle("on", state.danmakuOn);
      btn.setAttribute("aria-pressed", String(state.danmakuOn));
    }
    if(state.danmakuOn){
      shoot("ClassFlow 弹幕已开启");
      state.danmakuTimer = setInterval(function(){
        shoot(SEEDS[Math.floor(Math.random() * SEEDS.length)]);
      }, 2800);
      openDanmakuInput();
    }else{
      clearInterval(state.danmakuTimer);
      state.danmakuTimer = null;
      layer.innerHTML = "";
      toast("弹幕已关闭");
    }
  }
  function openDanmakuInput(){
    var body =
      '<p class="cf-sub">弹幕仅在本机显示，不上传、不共享。输入内容后点击发送。</p>' +
      '<label class="cf-field"><span>弹幕内容</span><input id="cfDanmakuText" type="text" maxlength="60" placeholder="例如：这道题我选 B，对吗？"></label>';
    var foot =
      '<button type="button" class="cf-btn" data-cf-modal="send">发送弹幕</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="stop">关闭弹幕</button>' +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭面板</button>';
    openModal("课堂弹幕", body, foot);
    var f = byId("cfDanmakuText");
    f.addEventListener("keydown", function(e){
      if(e.key === "Enter"){
        e.preventDefault();
        if(f.value.trim()){ shoot(f.value.trim()); f.value = ""; f.focus(); }
        else toast("请输入弹幕内容", "warn");
      }
    });
  }

  /* ---------------- [升级] 教材真题练习中心（直连 DSDH-ar/ISAD 题库与九章教材） ---------------- */
  function openPractice(opts){
    var cfg = opts || {};
    var tab = cfg.tab || "quiz";
    var filter = cfg.filter || "all";
    var bank = getTextbookBank();
    var allQs = bank.questions || [];
    var prog = loadPracticeProg();
    var wrongSet = {};
    (prog.wrongIds || []).forEach(function(id){ wrongSet[id] = true; });

    var filtered = allQs.filter(function(q){
      if(filter === "isad") return q.category === "信息系统分析与设计";
      if(filter === "agent") return q.category === "智能体专题";
      if(filter === "wrong") return !!wrongSet[q.id];
      return true;
    });
    var idx = typeof cfg.index === "number" ? cfg.index : 0;
    if(idx < 0 || idx >= filtered.length) idx = 0;
    var curQ = filtered[idx] || null;

    var doneCount = Object.keys(prog.answered || {}).length;
    var rightCount = Object.keys(prog.answered || {}).filter(function(k){ return prog.answered[k] === true; }).length;
    var acc = doneCount ? Math.round(rightCount * 100 / doneCount) : 0;

    var tabBar =
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">' +
        '<button type="button" class="cf-btn' + (tab === "quiz" ? "" : " ghost") + '" data-prac-tab="quiz">📝 教材真题刷题（' + allQs.length + ' 题）</button>' +
        '<button type="button" class="cf-btn' + (tab === "chapters" ? "" : " ghost") + '" data-prac-tab="chapters">📚 ISAD 在线教材章节直达</button>' +
      '</div>';

    var body = tabBar;
    if(tab === "chapters"){
      var cards = (bank.chapters || []).map(function(c){
        return '<a class="cf-dm-row" style="text-decoration:none;color:inherit;justify-content:space-between;" href="' + esc(c.url) + '" target="_blank" rel="noopener noreferrer">' +
          '<span><b>' + esc(c.title) + '</b></span><span class="cf-badge">打开在线教材 ↗</span></a>';
      }).join("");
      body +=
        '<p class="cf-sub">直接对接官方仓库 <code>https://github.com/DSDH-ar/ISAD</code> 在线教材与实验体系页面。</p>' +
        '<div class="cf-live-list" style="max-height:360px;">' + cards + '</div>';
    }else{
      var filterBar =
        '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">' +
          '<button type="button" class="cf-btn' + (filter === "all" ? "" : " ghost") + '" data-prac-filter="all">全部(' + allQs.length + ')</button>' +
          '<button type="button" class="cf-btn' + (filter === "isad" ? "" : " ghost") + '" data-prac-filter="isad">信息系统(70)</button>' +
          '<button type="button" class="cf-btn' + (filter === "agent" ? "" : " ghost") + '" data-prac-filter="agent">智能体(30)</button>' +
          '<button type="button" class="cf-btn' + (filter === "wrong" ? "" : " ghost") + '" data-prac-filter="wrong">错题本(' + (prog.wrongIds || []).length + ')</button>' +
        '</div>' +
        '<div class="cf-stats">' +
          '<span class="cf-stat">来源：<b>DSDH-ar/ISAD 课程题库</b></span>' +
          '<span class="cf-stat">已刷 <b>' + doneCount + '</b> / ' + allQs.length + '</span>' +
          '<span class="cf-stat">正确率 <b>' + acc + '%</b></span>' +
        '</div>';

      if(!curQ){
        body += filterBar + '<div class="cf-empty">' + (filter === "wrong" ? "错题本目前为空，太棒了！请切换其他分类继续刷题。" : "题库未加载，请确保已引入 isad-textbook-bank.js。") + '</div>';
      }else{
        var picked = typeof cfg.picked === "number" ? cfg.picked : null;
        var optsHtml = curQ.options.map(function(o, i){
          var cls = "cf-q-opt";
          var extra = "";
          if(picked !== null){
            if(i === curQ.answer) extra = ' style="border-color:#059669;background:rgba(5,150,105,0.12);font-weight:600;"';
            else if(i === picked && picked !== curQ.answer) extra = ' style="border-color:#dc2626;background:rgba(220,38,38,0.10);"';
          }
          return '<button type="button" class="' + cls + '" data-prac-opt="' + i + '"' + extra + '>' + "ABCD"[i] + ". " + esc(o) + "</button>";
        }).join("");
        var feedbackHtml = "";
        if(picked !== null){
          var isRight = picked === curQ.answer;
          feedbackHtml = '<div class="cf-ok" style="margin:10px 0;' + (isRight ? "" : "background:#fef2f2;border-color:#fecaca;color:#991b1b;") + '">' +
            '<b>' + (isRight ? "✓ 回答正确！" : ("✕ 回答错误，正确答案是 " + "ABCD"[curQ.answer] + "。")) + '</b> ' +
            esc(curQ.explain || "") + '</div>';
        }
        body += filterBar +
          '<div class="cf-q-row" style="flex-direction:column;align-items:stretch;">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
              '<span class="cf-badge">' + esc(curQ.category) + '</span>' +
              '<span class="cf-sub">第 ' + (idx + 1) + ' / ' + filtered.length + ' 题（题库编号 #' + curQ.id + '）</span>' +
            '</div>' +
            '<div style="font-size:15px;font-weight:700;margin:6px 0;">' + esc(curQ.stem) + '</div>' +
            optsHtml +
            feedbackHtml +
          '</div>';
      }
    }

    var foot =
      (tab === "quiz" && curQ ? (
        '<button type="button" class="cf-btn ghost" id="cfPracPrev">上一题</button>' +
        '<button type="button" class="cf-btn ghost" id="cfPracRand">🎲 随机一题</button>' +
        '<button type="button" class="cf-btn" id="cfPracNext">下一题</button>' +
        '<button type="button" class="cf-btn ghost" id="cfPracPush">📤 推送到课堂测验</button>'
      ) : "") +
      '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>';

    openModal("教材真题练习中心 · DSDH-ar/ISAD", body, foot);
    var mb = state.modal && state.modal.querySelector(".cf-modal-body");
    if(mb){
      mb.addEventListener("click", function(e){
        var tBtn = e.target.closest ? e.target.closest("[data-prac-tab]") : null;
        if(tBtn){ openPractice({tab: tBtn.getAttribute("data-prac-tab"), filter: filter, index: idx}); return; }
        var fBtn = e.target.closest ? e.target.closest("[data-prac-filter]") : null;
        if(fBtn){ openPractice({tab: "quiz", filter: fBtn.getAttribute("data-prac-filter"), index: 0}); return; }
        var oBtn = e.target.closest ? e.target.closest("[data-prac-opt]") : null;
        if(oBtn && curQ){
          var ch = parseInt(oBtn.getAttribute("data-prac-opt"), 10);
          var ok = ch === curQ.answer;
          prog.answered[String(curQ.id)] = ok;
          prog.wrongIds = (prog.wrongIds || []).filter(function(x){ return x !== curQ.id; });
          if(!ok) prog.wrongIds.push(curQ.id);
          savePracticeProg(prog);
          openPractice({tab: "quiz", filter: filter, index: idx, picked: ch});
        }
      });
    }
    var prevBtn = byId("cfPracPrev");
    if(prevBtn) prevBtn.addEventListener("click", function(){ openPractice({tab: "quiz", filter: filter, index: (idx - 1 + filtered.length) % filtered.length}); });
    var nextBtn = byId("cfPracNext");
    if(nextBtn) nextBtn.addEventListener("click", function(){ openPractice({tab: "quiz", filter: filter, index: (idx + 1) % filtered.length}); });
    var randBtn = byId("cfPracRand");
    if(randBtn) randBtn.addEventListener("click", function(){ openPractice({tab: "quiz", filter: filter, index: Math.floor(Math.random() * filtered.length)}); });
    var pushBtn = byId("cfPracPush");
    if(pushBtn && curQ){
      pushBtn.addEventListener("click", function(){
        var id = liveIdentity();
        if(!id || id.role !== "teacher"){
          toast("请先以教师身份进入课堂（或点「一键载入演示课堂」）再推送题目", "warn");
          return;
        }
        cloud().publishQuestion({
          stem: "[教材真题 #" + curQ.id + "] " + curQ.stem,
          options: curQ.options,
          answer_index: curQ.answer,
          duration_sec: 60
        }).then(function(rows){
          var qid = rows && rows[0] && rows[0].id;
          if(qid){
            state.questionMeta[String(qid)] = {answer_index: curQ.answer, stem: curQ.stem, options: curQ.options, duration_sec: 60, deadline_at: rows[0].deadline_at};
            saveQMeta();
          }
          toast("已将教材真题 #" + curQ.id + " 推送到课堂（限时 60 秒）");
        }).catch(function(err){ toast(err.message, "warn"); });
      });
    }
  }

  /* ---------------- [拓展 6 UI] 课堂破冰小游戏（真心话大冒险 + 30秒真题快问快答） ---------------- */
  function openGamePanel(opts){
    if(gameState.blitzTimer){ clearInterval(gameState.blitzTimer); gameState.blitzTimer = null; }
    var cfg = opts || {};
    var tab = cfg.tab || "tod";
    var linkRoster = cfg.linkRoster !== false;
    var lastCard = cfg.card || null;

    var tabBar =
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">' +
        '<button type="button" class="cf-btn' + (tab === "tod" ? "" : " ghost") + '" data-game-tab="tod">🎲 真心话大冒险</button>' +
        '<button type="button" class="cf-btn' + (tab === "blitz" ? "" : " ghost") + '" data-game-tab="blitz">⚡ 30秒真题快问快答</button>' +
      '</div>';

    var body = tabBar;
    if(tab === "tod"){
      var cardHtml = lastCard ? (
        '<div style="padding:18px;border-radius:14px;border:2px solid ' + (lastCard.kind === "truth" ? "#2563eb" : "#d97706") + ';background:' + (lastCard.kind === "truth" ? "rgba(37,99,235,0.08)" : "rgba(217,119,6,0.10)") + ';margin:10px 0;">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
            '<span class="cf-badge' + (lastCard.kind === "dare" ? " teacher" : "") + '">' + esc(lastCard.label) + '</span>' +
            (lastCard.student ? '<span class="cf-badge">🎯 幸运同学：' + esc(lastCard.student) + '</span>' : '<span class="cf-sub">未联动名单</span>') +
          '</div>' +
          '<div style="font-size:17px;font-weight:700;line-height:1.5;">' + esc(lastCard.text) + '</div>' +
        '</div>'
      ) : '<div class="cf-empty" style="padding:24px;">点击下方按钮抽取「真心话」「大冒险」或「随机盲盒」，活跃课堂气氛！</div>';

      body +=
        '<label class="cf-check"><input type="checkbox" id="cfGameLinkRoster"' + (linkRoster ? " checked" : "") + '> 联动班级名单随机抽人（自动跳过请假/缺勤）</label>' +
        cardHtml +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0;">' +
          '<button type="button" class="cf-btn" data-game-draw="truth">💬 抽真心话</button>' +
          '<button type="button" class="cf-btn" style="background:linear-gradient(135deg,#d97706,#ea580c);" data-game-draw="dare">🔥 抽大冒险</button>' +
          '<button type="button" class="cf-btn ghost" data-game-draw="random">🎁 随机盲盒</button>' +
        '</div>' +
        '<h4 class="cf-h4">自定义添加班级专属卡片</h4>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0;">' +
          '<select id="cfGameCustomKind" style="padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;min-height:42px;"><option value="truth">真心话</option><option value="dare">大冒险</option></select>' +
          '<input id="cfGameCustomText" type="text" maxlength="120" placeholder="输入自定义趣味问题或小挑战…" style="flex:1;min-width:180px;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;min-height:42px;">' +
          '<button type="button" class="cf-btn ghost" id="cfGameAddCard">添加卡片</button>' +
        '</div>' +
        '<h4 class="cf-h4">本轮抽取记录（已防重复抽取）</h4>' +
        '<div class="cf-live-list">' + (gameState.history.length ? gameState.history.slice(0, 6).map(function(h){
          return '<div class="cf-dm-row"><span class="cf-badge' + (h.kind === "dare" ? " teacher" : "") + '">' + esc(h.label) + '</span>' +
            (h.student ? '<span class="cf-dm-nick">' + esc(h.student) + '</span>' : "") +
            '<span class="cf-dm-text">' + esc(h.text) + '</span></div>';
        }).join("") : '<div class="cf-empty">暂无抽取记录</div>') + '</div>';
    }else{
      var bank = getTextbookBank();
      var qs = bank.questions || [];
      body +=
        '<div class="cf-stats">' +
          '<span class="cf-stat">剩余时间：<b id="cfBlitzSec">30</b> 秒</span>' +
          '<span class="cf-stat">当前得分：<b id="cfBlitzScore">0</b> 分</span>' +
          '<span class="cf-stat">当前连击：<b id="cfBlitzStreak">0</b> 题</span>' +
        '</div>' +
        '<div id="cfBlitzArena" class="cf-q-row" style="flex-direction:column;align-items:stretch;">' +
          '<div class="cf-empty">题库来源：<code>DSDH-ar/ISAD</code>（' + qs.length + ' 道真题）。点击下方「开始 30 秒挑战」，答对 +10 分、连对额外加分！</div>' +
        '</div>' +
        '<div style="margin-top:10px;"><button type="button" class="cf-btn" id="cfBlitzStart">⚡ 开始 30 秒快问快答</button></div>';
    }

    openModal("课堂破冰小游戏 · 真心话大冒险 & 快问快答", body, '<button type="button" class="cf-btn ghost" data-cf-modal="close">关闭</button>');

    var mb = state.modal && state.modal.querySelector(".cf-modal-body");
    if(mb){
      mb.addEventListener("click", function(e){
        var tBtn = e.target.closest ? e.target.closest("[data-game-tab]") : null;
        if(tBtn){ openGamePanel({tab: tBtn.getAttribute("data-game-tab"), linkRoster: linkRoster}); return; }
        var dBtn = e.target.closest ? e.target.closest("[data-game-draw]") : null;
        if(dBtn){
          var lr = byId("cfGameLinkRoster") ? byId("cfGameLinkRoster").checked : true;
          var card = drawGameCard(dBtn.getAttribute("data-game-draw"), lr);
          openGamePanel({tab: "tod", linkRoster: lr, card: card});
        }
      });
    }
    var addBtn = byId("cfGameAddCard");
    if(addBtn){
      addBtn.addEventListener("click", function(){
        var k = byId("cfGameCustomKind") ? byId("cfGameCustomKind").value : "truth";
        var tEl = byId("cfGameCustomText");
        if(!tEl || !tEl.value.trim()){ toast("请输入卡片内容", "warn"); return; }
        addCustomGameCard(k, tEl.value);
        toast("已加入本轮" + (k === "dare" ? "大冒险" : "真心话") + "卡池");
        tEl.value = "";
      });
    }
    var startBtn = byId("cfBlitzStart");
    if(startBtn){
      startBtn.addEventListener("click", function(){
        var qs = getTextbookBank().questions || [];
        if(!qs.length){ toast("未加载教材题库", "warn"); return; }
        if(gameState.blitzTimer) clearInterval(gameState.blitzTimer);
        var left = 30, score = 0, streak = 0, bestStreak = 0, active = true;
        function renderBlitzQ(){
          var arena = byId("cfBlitzArena");
          if(!arena || !active) return;
          var q = qs[Math.floor(Math.random() * qs.length)];
          arena.innerHTML =
            '<div style="font-weight:700;font-size:15px;margin-bottom:6px;">[' + esc(q.category) + '] ' + esc(q.stem) + '</div>' +
            q.options.map(function(o, i){
              return '<button type="button" class="cf-q-opt" data-blitz-opt="' + i + '">' + "ABCD"[i] + ". " + esc(o) + "</button>";
            }).join("");
          arena.onclick = function(ev){
            if(!active) return;
            var ob = ev.target.closest ? ev.target.closest("[data-blitz-opt]") : null;
            if(!ob) return;
            var pick = parseInt(ob.getAttribute("data-blitz-opt"), 10);
            if(pick === q.answer){
              streak++;
              if(streak > bestStreak) bestStreak = streak;
              score += 10 + (streak >= 3 ? 5 : 0);
              toast("答对！+" + (streak >= 3 ? 15 : 10) + " 分");
            }else{
              streak = 0;
              toast("答错啦！正确答案是 " + "ABCD"[q.answer], "warn");
            }
            if(byId("cfBlitzScore")) byId("cfBlitzScore").textContent = String(score);
            if(byId("cfBlitzStreak")) byId("cfBlitzStreak").textContent = String(streak);
            renderBlitzQ();
          };
        }
        if(byId("cfBlitzSec")) byId("cfBlitzSec").textContent = "30";
        if(byId("cfBlitzScore")) byId("cfBlitzScore").textContent = "0";
        if(byId("cfBlitzStreak")) byId("cfBlitzStreak").textContent = "0";
        renderBlitzQ();
        gameState.blitzTimer = setInterval(function(){
          left--;
          if(byId("cfBlitzSec")) byId("cfBlitzSec").textContent = String(Math.max(0, left));
          if(left <= 0){
            active = false;
            clearInterval(gameState.blitzTimer);
            gameState.blitzTimer = null;
            var arena = byId("cfBlitzArena");
            if(arena){
              arena.innerHTML = '<div class="cf-ok" style="text-align:center;padding:18px;"><b>⏱ 时间到！最终得分：' + score + ' 分 · 最高连击：' + bestStreak + ' 题</b><p class="cf-sub">点击下方按钮可再来一局挑战！</p></div>';
            }
          }
        }, 1000);
      });
    }
  }

  /* ---------------- [方向 1 增强] 定时自动归档到 GitHub ---------------- */
  function toggleAutoArchive(enable){
    if(state.autoArchiveTimer){ clearInterval(state.autoArchiveTimer); state.autoArchiveTimer = null; }
    state.repoCfg.autoArchive = !!enable;
    saveRepoCfg();
    if(!enable) return false;
    state.autoArchiveTimer = setInterval(function(){
      var token = getToken();
      var repo = state.repoCfg.ownerRepo;
      var branch = state.repoCfg.branch || "main";
      if(!token || !repo) return;
      if(repo.toLowerCase() === PROTECTED_REPO.toLowerCase() && branch.toLowerCase() === "main") return;
      collectArchivePromise().then(function(bundle){
        var chain = Promise.resolve();
        bundle.files.forEach(function(f){
          chain = chain.then(function(){
            return getRemoteSha(token, repo, branch, f.path).then(function(sha){
              return putOnline(token, repo, branch, f.path, f.content, sha, "chore(auto-archive): 自动归档 " + f.path);
            });
          });
        });
        return chain.then(function(){
          toast("已自动同步 " + bundle.files.length + " 个课堂数据文件到 " + repo);
        });
      }).catch(function(){
        toggleAutoArchive(false);
        toast("自动归档失败，已自动暂停定时任务，请检查 PAT 或网络", "warn");
      });
    }, 180000);
    return true;
  }

  /* ---------------- [方向 3] 课件播放模式（PPT 放片 + 弹幕 + 一键发题 + 扫码进班） ---------------- */
  function buildJoinUrl(room, baseUrl, sharecode){
    var r = trim(room) || (liveIdentity() && liveIdentity().room) || (hasCloud() && cloud().config.defaultRoom) || "ISAD-DEMO";
    var sc = trim(sharecode) || ("CF-" + r.replace(/[^a-zA-Z0-9]/g, "").slice(0, 6).toUpperCase());
    var base = trim(baseUrl);
    if(!base && typeof location !== "undefined" && location.href && /^https?:/.test(location.href)){
      base = location.href.split("?")[0].split("#")[0];
    }
    if(!base) base = "https://kaifengyu55-hub.github.io/isad-classflow-2541403006/05-%E5%AE%9E%E6%96%BD%E6%88%90%E6%9E%9C/demo-sandbox.html";
    return base + "?room=" + encodeURIComponent(r) + "&role=student&sharecode=" + encodeURIComponent(sc);
  }

  function parseJoinParams(searchStr){
    var s = typeof searchStr === "string" ? searchStr : (typeof location !== "undefined" ? (location.search || "") : "");
    var out = {room: "", role: "", sharecode: ""};
    s.replace(/^\?/, "").split("&").forEach(function(pair){
      if(!pair) return;
      var idx = pair.indexOf("=");
      if(idx < 0) return;
      var k = decodeURIComponent(pair.slice(0, idx));
      var v = decodeURIComponent(pair.slice(idx + 1).replace(/\+/g, " "));
      if(k === "room" || k === "role" || k === "sharecode") out[k] = trim(v);
    });
    return out;
  }

  function renderQrSvg(text, px){
    var qrLib = (typeof window !== "undefined" && window.ClassFlowQR) || (typeof globalThis !== "undefined" && globalThis.ClassFlowQR);
    if(qrLib && qrLib.renderQrSvg) return qrLib.renderQrSvg(text, px || 180);
    return '<div class="cf-empty">二维码模块未加载（请引入 qr-lite.js）</div>';
  }

  var DEFAULT_SLIDES = [
    {
      tag: "第 01 章 · 课程导论",
      title: "信息系统分析与设计 × 智能体",
      bullets: [
        "系统是由相互联系、相互制约的要素构成的有机整体",
        "WSR 方法论实践准则：懂物理 → 明事理 → 通人理",
        "DIKW 价值链：数据 → 信息 → 知识 → 智慧"
      ],
      note: "提示：点击底部「扫码进班」让学生加入，或点「一键发题」检验掌握度"
    },
    {
      tag: "第 03 章 · 需求分析",
      title: "把模糊诉求转化为可验证的 SRS 需求",
      bullets: [
        "用例图三要素：参与者、用例、include / extend 关系",
        "用户故事标准格式：作为 [角色]，我希望 [目标]，以便 [价值]",
        "非功能需求必须可度量（如：500 行名册解析 <= 1 秒）"
      ],
      note: "课堂互动：可用右侧弹幕请学生举一个“不可度量需求”的反例"
    },
    {
      tag: "第 04 章 · 总体与详细设计",
      title: "架构分层、信任边界与数据安全",
      bullets: [
        "明确浏览器端、云端数据库、GitHub 仓库之间的信任边界",
        "列级权限隔离：禁止学生端读取 cf_questions.answer_index",
        "前端去明文口令：采用加盐 SHA-256 摘要 + 一次性课堂码"
      ],
      note: "点击底部「一键发题」可从 ISAD 100 题库直接抽取随堂题"
    },
    {
      tag: "第 07 章 · 过程化数据与公平考核",
      title: "让每一次课堂互动可追溯、可复核",
      bullets: [
        "Mulberry32 种子点名：相同种子可复现，自动跳过请假/缺勤",
        "限时答题倒计时锁题 + 防重复提交去重统计",
        "7 文件文本化归档至 GitHub（默认脱敏学号中间 4 位）"
      ],
      note: "本页可直接点击「看统计」或「学情驾驶舱」实时投屏复盘"
    },
    {
      tag: "课堂总结 · Q&A",
      title: "请发送弹幕或扫码提交本节随堂测验",
      bullets: [
        "使用键盘 ← / → 方向键即可流畅切换幻灯片",
        "支持点击「导入本地图片课件」将 PPT 导出的图片直接放映",
        "下课后可一键将本节考勤、弹幕、答卷归档至个人 GitHub 仓库"
      ],
      note: "按 Esc 或点击右下角「退出放映」返回工作台"
    }
  ];

  function openSlideMode(customSlides){
    if(typeof document === "undefined") return;
    var slides = (Array.isArray(customSlides) && customSlides.length) ? customSlides : DEFAULT_SLIDES.slice();
    var idx = 0;
    var qrVisible = false;
    var lastPushedQid = null;

    var old = byId("cfSlideOverlay");
    if(old) old.remove();

    var overlay = document.createElement("div");
    overlay.id = "cfSlideOverlay";
    overlay.style.cssText = "position:fixed;inset:0;z-index:10010;background:linear-gradient(135deg,#0f172a 0%,#1e293b 55%,#0f172a 100%);color:#f8fafc;display:flex;flex-direction:column;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;";
    document.body.appendChild(overlay);

    /* 确保全屏放课件时弹幕层悬浮在课件之上 */
    var dmLayer = byId("cfDanmaku");
    if(dmLayer) dmLayer.style.zIndex = "10025";

    function renderSlide(){
      var s = slides[idx];
      var id = liveIdentity();
      var room = (id && id.room) || "ISAD-DEMO";
      var joinUrl = buildJoinUrl(room);
      var stageHtml = s.imageUrl
        ? '<img src="' + esc(s.imageUrl) + '" alt="课件图片" style="max-width:100%;max-height:70vh;border-radius:12px;box-shadow:0 20px 50px rgba(0,0,0,.45);object-fit:contain;">'
        : (
          '<div style="width:min(920px,92vw);background:rgba(255,255,255,0.06);border:1px solid rgba(148,163,184,0.22);border-radius:22px;padding:42px 46px;box-shadow:0 24px 64px rgba(0,0,0,.45);">' +
            '<div style="display:inline-block;padding:5px 12px;border-radius:999px;background:rgba(59,130,246,0.22);color:#93c5fd;font-size:13px;font-weight:600;margin-bottom:14px;">' + esc(s.tag || ("第 " + (idx + 1) + " 页")) + '</div>' +
            '<h2 style="margin:0 0 22px;font-size:clamp(24px,3.6vw,40px);line-height:1.25;letter-spacing:-0.02em;color:#ffffff;">' + esc(s.title) + '</h2>' +
            '<ul style="margin:0;padding-left:22px;font-size:clamp(16px,2vw,22px);line-height:1.75;color:#e2e8f0;">' +
              (s.bullets || []).map(function(b){ return '<li style="margin:10px 0;">' + esc(b) + '</li>'; }).join("") +
            '</ul>' +
            (s.note ? '<p style="margin:26px 0 0;padding-top:14px;border-top:1px solid rgba(148,163,184,0.2);font-size:14px;color:#94a3b8;">' + esc(s.note) + '</p>' : "") +
          '</div>'
        );

      var qrBoxHtml = qrVisible ? (
        '<div style="position:fixed;right:24px;top:72px;z-index:10020;width:240px;background:#ffffff;color:#0f172a;border-radius:16px;padding:16px;box-shadow:0 20px 50px rgba(0,0,0,.45);text-align:center;">' +
          '<div style="font-weight:700;font-size:15px;margin-bottom:6px;">📱 扫码进入课堂</div>' +
          '<div style="font-size:12px;color:#475569;margin-bottom:10px;">课堂号：<b>' + esc(room) + '</b></div>' +
          '<div style="display:flex;justify-content:center;">' + renderQrSvg(joinUrl, 176) + '</div>' +
          '<button type="button" id="cfSlideCopyUrl" class="cf-btn" style="width:100%;margin-top:10px;min-height:38px;">复制学生入班链接</button>' +
        '</div>'
      ) : "";

      overlay.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center;padding:12px 22px;background:rgba(15,23,42,0.75);border-bottom:1px solid rgba(148,163,184,0.18);">' +
          '<div style="display:flex;align-items:center;gap:10px;">' +
            '<span style="background:#2563eb;color:#fff;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;">课件播放模式</span>' +
            '<span style="font-size:14px;color:#cbd5e1;">课堂 <b>' + esc(room) + '</b> · 第 ' + (idx + 1) + ' / ' + slides.length + ' 页</span>' +
          '</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
            '<label class="cf-btn ghost" style="min-height:36px;padding:6px 12px;cursor:pointer;background:rgba(255,255,255,0.08);color:#fff;border-color:rgba(148,163,184,0.3);">📂 导入图片课件<input id="cfSlideImgInput" type="file" accept="image/*" multiple hidden></label>' +
            '<button type="button" id="cfSlideFs" class="cf-btn ghost" style="min-height:36px;padding:6px 12px;background:rgba(255,255,255,0.08);color:#fff;border-color:rgba(148,163,184,0.3);">⛶ 全屏</button>' +
            '<button type="button" id="cfSlideExit" class="cf-btn danger" style="min-height:36px;padding:6px 12px;">退出放映</button>' +
          '</div>' +
        '</div>' +
        '<div style="flex:1;display:flex;align-items:center;justify-content:center;padding:20px;overflow:auto;">' + stageHtml + '</div>' +
        qrBoxHtml +
        '<div style="display:flex;justify-content:center;align-items:center;gap:8px;flex-wrap:wrap;padding:12px 18px;background:rgba(15,23,42,0.88);border-top:1px solid rgba(148,163,184,0.18);">' +
          '<button type="button" id="cfSlidePrev" class="cf-btn ghost" style="background:rgba(255,255,255,0.1);color:#fff;border-color:rgba(148,163,184,0.3);">← 上一页</button>' +
          '<button type="button" id="cfSlideNext" class="cf-btn ghost" style="background:rgba(255,255,255,0.1);color:#fff;border-color:rgba(148,163,184,0.3);">下一页 →</button>' +
          '<button type="button" id="cfSlideQr" class="cf-btn" style="background:#059669;">' + (qrVisible ? "隐藏二维码" : "📱 扫码进入课堂") + '</button>' +
          '<button type="button" id="cfSlideQuiz" class="cf-btn">📝 放映时一键发题(60s)</button>' +
          '<button type="button" id="cfSlideDm" class="cf-btn ghost" style="background:rgba(255,255,255,0.1);color:#fff;border-color:rgba(148,163,184,0.3);">' + (state.danmakuOn ? "💬 关闭弹幕" : "💬 开启弹幕") + '</button>' +
          '<button type="button" id="cfSlideShoot" class="cf-btn ghost" style="background:rgba(255,255,255,0.1);color:#fff;border-color:rgba(148,163,184,0.3);">✨ 演示弹幕</button>' +
          (lastPushedQid ? '<button type="button" id="cfSlideStats" class="cf-btn ghost" style="background:rgba(255,255,255,0.1);color:#fff;border-color:rgba(148,163,184,0.3);">📊 当前题统计</button>' : "") +
        '</div>';

      byId("cfSlidePrev").onclick = function(){ idx = (idx - 1 + slides.length) % slides.length; renderSlide(); };
      byId("cfSlideNext").onclick = function(){ idx = (idx + 1) % slides.length; renderSlide(); };
      byId("cfSlideQr").onclick = function(){ qrVisible = !qrVisible; renderSlide(); };
      byId("cfSlideExit").onclick = closeSlides;
      byId("cfSlideFs").onclick = function(){
        if(!document.fullscreenElement && overlay.requestFullscreen) overlay.requestFullscreen().catch(function(){});
        else if(document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function(){});
      };
      byId("cfSlideDm").onclick = function(){
        toggleDanmaku();
        var l = byId("cfDanmaku");
        if(l) l.style.zIndex = "10025";
        renderSlide();
      };
      byId("cfSlideShoot").onclick = function(){
        if(!state.danmakuOn) toggleDanmaku();
        var l = byId("cfDanmaku");
        if(l) l.style.zIndex = "10025";
        shoot("【课件第" + (idx + 1) + "页】老师讲得很清楚，DIKW 链瞬间懂了！");
      };
      byId("cfSlideQuiz").onclick = function(){
        var curId = liveIdentity();
        if(!curId || curId.role !== "teacher"){
          cloud().enableMockMode(true);
          cloud().setIdentity("teacher", room, "丁老师");
        }
        var qs = getTextbookBank().questions || [];
        var pick = qs.length ? qs[Math.floor(Math.random() * qs.length)] : {
          id: 1, stem: "需求分析阶段的核心产出是什么？", options: ["SRS 需求规格说明书", "部署脚本", "硬件采购单", "值班表"], answer: 0
        };
        cloud().publishQuestion({
          stem: "[课件随堂题 #" + pick.id + "] " + pick.stem,
          options: pick.options,
          answer_index: pick.answer,
          duration_sec: 60
        }).then(function(rows){
          lastPushedQid = rows && rows[0] && rows[0].id;
          if(lastPushedQid){
            state.questionMeta[String(lastPushedQid)] = {answer_index: pick.answer, stem: pick.stem, options: pick.options, duration_sec: 60, deadline_at: rows[0].deadline_at};
            saveQMeta();
          }
          toast("已在放映中发布限时题 #" + pick.id + "（60秒）");
          renderSlide();
        }).catch(function(err){ toast(err.message, "warn"); });
      };
      if(byId("cfSlideStats")){
        byId("cfSlideStats").onclick = function(){
          if(state.modal) state.modal.style.zIndex = "10030";
          showStats(lastPushedQid);
          if(state.modal) state.modal.style.zIndex = "10030";
        };
      }
      if(byId("cfSlideCopyUrl")){
        byId("cfSlideCopyUrl").onclick = function(){
          if(navigator.clipboard && navigator.clipboard.writeText){
            navigator.clipboard.writeText(joinUrl).then(function(){ toast("已复制学生入班链接"); }).catch(function(){ toast(joinUrl); });
          }else{
            toast("入班链接：" + joinUrl);
          }
        };
      }
      var imgInput = byId("cfSlideImgInput");
      if(imgInput){
        imgInput.onchange = function(){
          var files = Array.prototype.slice.call(imgInput.files || []);
          if(!files.length) return;
          slides = files.map(function(f, i){
            return {tag: "导入课件", title: f.name, imageUrl: URL.createObjectURL(f)};
          });
          idx = 0;
          toast("已导入 " + slides.length + " 页图片课件");
          renderSlide();
        };
      }
    }

    function onKey(e){
      if(e.key === "ArrowRight" || e.key === "PageDown"){ idx = (idx + 1) % slides.length; renderSlide(); }
      else if(e.key === "ArrowLeft" || e.key === "PageUp"){ idx = (idx - 1 + slides.length) % slides.length; renderSlide(); }
      else if(e.key === "Escape"){ closeSlides(); }
    }
    function closeSlides(){
      document.removeEventListener("keydown", onKey);
      if(document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function(){});
      overlay.remove();
    }
    document.addEventListener("keydown", onKey);
    renderSlide();
  }

  /* ---------------- 启动 ---------------- */
  if(typeof document !== "undefined"){
    document.addEventListener("DOMContentLoaded", function(){
      loadExtraState();
      var local = loadLocal();
      if(local) state.roster = local;
      else loadFromRepo(true).catch(function(){});
      initDock();
      if(cloud() && cloud().getIdentity()){
        cloud().ready().then(startLiveSync).catch(function(){});
      }
    });
  }

  /* 供自动化检查与单元测试使用 */
  window.ClassFlow = {
    version: "2.0.0",
    parseText: parseRosterText,
    guessMapping: guessMapping,
    validateRosterRows: validateRosterRows,
    isValidStudentId: isValidStudentId,
    maskStudentId: maskStudentId,
    computeAnswerStats: computeAnswerStats,
    buildStatsCsv: buildStatsCsv,
    seededRollCall: seededRollCall,
    buildArchiveBundle: buildArchiveBundle,
    getQuestionTimerState: getQuestionTimerState,
    computeDashboardMetrics: computeDashboardMetrics,
    renderAccuracyBarSvg: renderAccuracyBarSvg,
    saveArchiveHistory: saveArchiveHistory,
    loadArchiveHistory: loadArchiveHistory,
    searchArchiveHistory: searchArchiveHistory,
    raiseHand: raiseHand,
    resolveHand: resolveHand,
    submitMood: submitMood,
    summarizeMood: summarizeMood,
    buildStudentScorecard: buildStudentScorecard,
    buildScorecardCsv: buildScorecardCsv,
    seedDemoClassroom: seedDemoClassroom,
    openRoster: function(){ return hasRoster() ? openRoster() : openImport(); },
    openImport: openImport,
    openLive: openLivePanel,
    openDashboard: openDashboard,
    openArchiveHistory: openArchiveHistory,
    openPulsePanel: openPulsePanel,
    openUpload: openUploadModal,
    openPractice: openPractice,
    openGamePanel: openGamePanel,
    drawGameCard: drawGameCard,
    addCustomGameCard: addCustomGameCard,
    getTextbookBank: getTextbookBank,
    openSlideMode: openSlideMode,
    buildJoinUrl: buildJoinUrl,
    parseJoinParams: parseJoinParams,
    renderQrSvg: renderQrSvg,
    toggleAutoArchive: toggleAutoArchive,
    getRepoCfg: function(){ return state.repoCfg; },
    toggleDanmaku: toggleDanmaku,
    rosterJson: rosterJson,
    getRoster: function(){ return state.roster; }
  };
})();
