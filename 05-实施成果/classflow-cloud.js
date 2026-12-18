/* ===========================================================
   ClassFlow Cloud v2.0 · 师生双向互动数据层
   依赖：vendor/workbuddy-cloud-sdk.global.js（本地内置，CDN 兜底）
   优化亮点：
   1. [A3] 移除前端明文教师口令，改用加盐 SHA-256 哈希 + 一次性课堂码校验
   2. [A2] poll() 增加并发锁、连续失败熔断降级与手动补拉/恢复机制
   3. [安全测试] 内置本地 Mock 沙箱模式，避免考试验证期间写入生产云端表
   4. [方向1] 提供课堂过程数据快照导出，支撑 GitHub 仓库规范化留存
   =========================================================== */
(function(){
  "use strict";

  var CFG = {
    endpoint: "https://isad-classflow.app.workbuddy.host",
    oauthRelayBaseUrl: "https://www.workbuddy.cn/v2/as/genie-baas/oauth",
    publishableKey: "wbpk_toVO64kJ8hHUM8rxfKeMGi_DJbJQYTwlr8gceOzDv9EeggtRH553m6N",
    sdkLocal: "../vendor/workbuddy-cloud-sdk.global.js",
    sdkCdn: "https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@dev/lib/index.global.js",
    /* [A3] 仅保存加盐 SHA-256 哈希，不保存明文口令 */
    teacherAuthSalt: "isad-cf-v2-salt",
    teacherCodeHash: "741401bef47836f6a211ec481f6bf110836cbd6a4584114183340f7780a3265f",
    defaultRoom: "ISAD-TEST",
    pollMs: 2000,
    maxPollFailures: 3
  };

  var ID_KEY = "isad_classflow_live_identity_v2";
  var SESSION_CODE_KEY = "isad_classflow_session_code_v2";
  var MOCK_STORE_KEY = "isad_classflow_mock_db_v2";

  var state = {
    client: null,
    readyPromise: null,
    identity: null,
    mockMode: false,
    mockDb: null
  };

  /* ---------------- 纯 JS SHA-256（兼容 file:// 与无 crypto.subtle 环境） ---------------- */
  function sha256Hex(ascii){
    function rightRotate(value, amount){
      return (value >>> amount) | (value << (32 - amount));
    }
    var mathPow = Math.pow;
    var maxWord = mathPow(2, 32);
    var i, j, result = "";
    var words = [];
    /* UTF-8 编码 */
    var utf8 = unescape(encodeURIComponent(String(ascii == null ? "" : ascii)));
    var asciiBitLength = utf8.length * 8;
    var hash = [];
    var k = [];
    var primeCounter = 0;
    var isComposite = {};
    for(var candidate = 2; primeCounter < 64; candidate++){
      if(!isComposite[candidate]){
        for(i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    utf8 += "\x80";
    while((utf8.length % 64) - 56) utf8 += "\x00";
    for(i = 0; i < utf8.length; i++){
      j = utf8.charCodeAt(i);
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words.length] = ((asciiBitLength / maxWord) | 0);
    words[words.length] = (asciiBitLength | 0);
    for(j = 0; j < words.length;){
      var w = words.slice(j, j += 16);
      var oldHash = hash.slice(0);
      hash = hash.slice(0, 8);
      for(i = 0; i < 64; i++){
        var w15 = w[i - 15], w2 = w[i - 2];
        var a = hash[0], e = hash[4];
        var temp1 = hash[7]
          + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25))
          + ((e & hash[5]) ^ ((~e) & hash[6]))
          + k[i]
          + (w[i] = (i < 16) ? w[i] : (
            w[i - 16]
            + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3))
            + w[i - 7]
            + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
          ) | 0);
        var temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22))
          + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for(i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for(i = 0; i < 8; i++){
      for(j = 3; j + 1; j--){
        var b = (hash[i] >> (j * 8)) & 255;
        result += ((b < 16) ? "0" : "") + b.toString(16);
      }
    }
    return result;
  }

  function constantTimeEqual(a, b){
    if(typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
    var diff = 0;
    for(var i = 0; i < a.length; i++) diff |= (a.charCodeAt(i) ^ b.charCodeAt(i));
    return diff === 0;
  }

  function trim(v){ return String(v == null ? "" : v).trim(); }
  function roomOf(){ return (state.identity && state.identity.room) || CFG.defaultRoom; }

  /* ---------------- 身份与 [A3] 安全鉴权 ---------------- */
  function loadIdentity(){
    try {
      var raw = localStorage.getItem(ID_KEY);
      var obj = raw ? JSON.parse(raw) : null;
      return obj && obj.role && obj.nickname ? obj : null;
    } catch(e){ return null; }
  }
  function setIdentity(role, room, nickname){
    state.identity = {
      role: role,
      room: trim(room) || CFG.defaultRoom,
      nickname: trim(nickname) || "同学"
    };
    try { localStorage.setItem(ID_KEY, JSON.stringify(state.identity)); } catch(e){}
    return state.identity;
  }
  function clearIdentity(){
    state.identity = null;
    try { localStorage.removeItem(ID_KEY); } catch(e){}
  }

  function hashPasscode(code){
    return sha256Hex(CFG.teacherAuthSalt + ":" + trim(code));
  }
  function getSessionCodeHash(){
    try { return sessionStorage.getItem(SESSION_CODE_KEY) || ""; } catch(e){ return ""; }
  }
  function generateSessionCode(){
    var chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    var code = "CF-";
    for(var i = 0; i < 6; i++){
      var idx = Math.floor(Math.random() * chars.length);
      code += chars.charAt(idx);
    }
    var h = hashPasscode(code);
    try { sessionStorage.setItem(SESSION_CODE_KEY, h); } catch(e){}
    return code;
  }
  function clearSessionCode(){
    try { sessionStorage.removeItem(SESSION_CODE_KEY); } catch(e){}
  }
  /* 支持：1) 预设加盐 SHA-256 哈希；2) 当前会话生成的一次性课堂码哈希 */
  function checkTeacherCode(code){
    var clean = trim(code);
    if(!clean) return false;
    var candidateHash = hashPasscode(clean);
    if(constantTimeEqual(candidateHash, CFG.teacherCodeHash)) return true;
    var sessionHash = getSessionCodeHash();
    if(sessionHash && constantTimeEqual(candidateHash, sessionHash)) return true;
    return false;
  }

  /* ---------------- 本地 Mock 沙箱（保护生产数据库） ---------------- */
  function loadMockDb(){
    if(state.mockDb) return state.mockDb;
    try {
      var raw = localStorage.getItem(MOCK_STORE_KEY);
      if(raw){
        var parsed = JSON.parse(raw);
        if(parsed && Array.isArray(parsed.danmaku) && Array.isArray(parsed.questions) && Array.isArray(parsed.answers)){
          state.mockDb = parsed;
          return state.mockDb;
        }
      }
    } catch(e){}
    state.mockDb = {seq:{dm:1, q:1, a:1}, danmaku:[], questions:[], answers:[]};
    return state.mockDb;
  }
  function saveMockDb(){
    if(!state.mockDb) return;
    try { localStorage.setItem(MOCK_STORE_KEY, JSON.stringify(state.mockDb)); } catch(e){}
  }
  function enableMockMode(flag){
    state.mockMode = flag !== false;
    if(state.mockMode) loadMockDb();
    return state.mockMode;
  }
  function isMockMode(){ return !!state.mockMode; }
  function resetMockDb(){
    state.mockDb = {seq:{dm:1, q:1, a:1}, danmaku:[], questions:[], answers:[]};
    saveMockDb();
  }

  /* ---------------- 云端 SDK 加载 ---------------- */
  function loadScript(src){
    return new Promise(function(resolve, reject){
      var s = document.createElement("script");
      s.src = src;
      s.onload = function(){ resolve(true); };
      s.onerror = function(){ reject(new Error("加载失败：" + src)); };
      document.head.appendChild(s);
    });
  }
  function ensureClient(){
    if(state.mockMode) return Promise.resolve({mock:true});
    if(state.client) return Promise.resolve(state.client);
    if(state.readyPromise) return state.readyPromise;
    state.readyPromise = (window.WorkBuddyCloud
        ? Promise.resolve(true)
        : loadScript(CFG.sdkLocal).catch(function(){ return loadScript(CFG.sdkCdn); })
      ).then(function(){
        if(!window.WorkBuddyCloud || typeof window.WorkBuddyCloud.createWorkBuddyCloud !== "function"){
          throw new Error("云端 SDK 未就绪");
        }
        state.client = window.WorkBuddyCloud.createWorkBuddyCloud({
          endpoint: CFG.endpoint,
          oauthRelayBaseUrl: CFG.oauthRelayBaseUrl,
          publishableKey: CFG.publishableKey
        });
        return state.client;
      }).catch(function(e){
        state.readyPromise = null;
        throw e;
      });
    return state.readyPromise;
  }
  function unwrap(res){
    if(res && res.error) throw new Error(res.error.message || "云端请求失败");
    return (res && res.data) || [];
  }

  /* ---------------- 弹幕 ---------------- */
  function sendDanmaku(text){
    var id = state.identity;
    if(!id) return Promise.reject(new Error("请先进入课堂"));
    var content = trim(text).slice(0, 200);
    if(!content) return Promise.reject(new Error("弹幕内容不能为空"));
    if(state.mockMode){
      var db = loadMockDb();
      var row = {
        id: db.seq.dm++,
        room: id.room,
        content: content,
        nickname: id.nickname,
        visible: true,
        created_at: new Date().toISOString()
      };
      db.danmaku.push(row);
      saveMockDb();
      return Promise.resolve([row]);
    }
    return ensureClient().then(function(c){
      return c.database.from("cf_danmaku").insert({
        room: id.room, content: content, nickname: id.nickname, visible: true
      }).select("id, content, nickname, created_at");
    }).then(unwrap);
  }
  function fetchDanmaku(sinceId, limit){
    var n = parseInt(sinceId, 10) || 0;
    var lim = Math.min(parseInt(limit, 10) || 50, 100);
    if(state.mockMode){
      var db = loadMockDb();
      var room = roomOf();
      var rows = db.danmaku.filter(function(r){ return r.room === room && r.id > n; }).slice(0, lim);
      return Promise.resolve(rows);
    }
    return ensureClient().then(function(c){
      return c.database.from("cf_danmaku")
        .select("id, room, content, nickname, visible, created_at")
        .eq("room", roomOf())
        .gt("id", n)
        .order("id", {ascending:true})
        .limit(lim);
    }).then(unwrap);
  }
  function hideDanmaku(id){
    if(!state.identity || state.identity.role !== "teacher") return Promise.reject(new Error("仅教师可隐藏弹幕"));
    var targetId = parseInt(id, 10);
    if(state.mockMode){
      var db = loadMockDb();
      var found = null;
      db.danmaku.forEach(function(r){ if(r.id === targetId){ r.visible = false; found = r; } });
      saveMockDb();
      return Promise.resolve(found ? [{id: found.id, visible: false}] : []);
    }
    return ensureClient().then(function(c){
      return c.database.from("cf_danmaku").update({visible:false}).eq("id", targetId).select("id, visible");
    }).then(unwrap);
  }

  /* ---------------- 题目 ---------------- */
  function publishQuestion(q){
    if(!state.identity || state.identity.role !== "teacher") return Promise.reject(new Error("仅教师可发布题目"));
    var stem = trim(q.stem).slice(0, 500);
    if(!stem) return Promise.reject(new Error("题干不能为空"));
    var opts = (q.options || []).map(function(o){ return trim(o).slice(0, 120); }).filter(Boolean);
    var ansIdx = parseInt(q.answer_index, 10) >= 0 ? parseInt(q.answer_index, 10) : 0;
    var payload = {
      room: roomOf(),
      stem: stem,
      options: JSON.stringify(opts),
      answer_index: ansIdx,
      explanation: trim(q.explanation || "").slice(0, 500),
      published: true,
      updated_at: new Date().toISOString()
    };
    if(state.mockMode){
      var db = loadMockDb();
      var durSec = parseInt(q.duration_sec, 10) > 0 ? parseInt(q.duration_sec, 10) : 0;
      var deadlineIso = durSec > 0 ? new Date(Date.now() + durSec * 1000).toISOString() : null;
      var row = {
        id: db.seq.q++,
        room: payload.room,
        stem: payload.stem,
        options: payload.options,
        answer_index: payload.answer_index,
        explanation: payload.explanation,
        duration_sec: durSec,
        deadline_at: deadlineIso,
        published: true,
        created_at: payload.updated_at
      };
      db.questions.push(row);
      saveMockDb();
      /* 模拟列级权限隔离：返回值不暴露 answer_index 给学生通道 */
      return Promise.resolve([{id: row.id, stem: row.stem, options: row.options, duration_sec: row.duration_sec, deadline_at: row.deadline_at, published: true, created_at: row.created_at}]);
    }
    return ensureClient().then(function(c){
      return c.database.from("cf_questions").insert(payload).select("id, stem, options, published, created_at");
    }).then(unwrap);
  }
  function fetchQuestions(sinceId){
    var n = parseInt(sinceId, 10) || 0;
    if(state.mockMode){
      var db = loadMockDb();
      var room = roomOf();
      /* 严格模拟学生端列级权限隔离：仅返回安全字段，不含 answer_index */
      var rows = db.questions
        .filter(function(r){ return r.room === room && r.published && r.id > n; })
        .map(function(r){
          return {id: r.id, room: r.room, stem: r.stem, options: r.options, duration_sec: r.duration_sec || 0, deadline_at: r.deadline_at || null, published: r.published, created_at: r.created_at};
        });
      return Promise.resolve(rows);
    }
    return ensureClient().then(function(c){
      return c.database.from("cf_questions")
        .select("id, room, stem, options, published, created_at")
        .eq("room", roomOf())
        .eq("published", true)
        .gt("id", n)
        .order("id", {ascending:true})
        .limit(100);
    }).then(unwrap);
  }
  function withdrawQuestion(id){
    if(!state.identity || state.identity.role !== "teacher") return Promise.reject(new Error("仅教师可撤回题目"));
    var targetId = parseInt(id, 10);
    if(state.mockMode){
      var db = loadMockDb();
      var found = null;
      db.questions.forEach(function(r){ if(r.id === targetId){ r.published = false; found = r; } });
      saveMockDb();
      return Promise.resolve(found ? [{id: found.id, published: false}] : []);
    }
    return ensureClient().then(function(c){
      return c.database.from("cf_questions").update({published:false, updated_at:new Date().toISOString()}).eq("id", targetId).select("id, published");
    }).then(unwrap);
  }

  /* ---------------- 答卷 ---------------- */
  function submitAnswer(questionId, choice){
    if(!state.identity) return Promise.reject(new Error("请先进入课堂"));
    var qid = parseInt(questionId, 10);
    var idx = parseInt(choice, 10);
    if(!qid || isNaN(idx) || idx < 0) return Promise.reject(new Error("作答无效"));
    if(state.mockMode){
      var db = loadMockDb();
      var row = {
        id: db.seq.a++,
        question_id: qid,
        room: roomOf(),
        display_name: state.identity.nickname,
        choice: idx,
        created_at: new Date().toISOString()
      };
      db.answers.push(row);
      saveMockDb();
      return Promise.resolve([{id: row.id, question_id: row.question_id, choice: row.choice, created_at: row.created_at}]);
    }
    return ensureClient().then(function(c){
      return c.database.from("cf_answers").insert({
        question_id: qid, room: roomOf(), display_name: state.identity.nickname, choice: idx
      }).select("id, question_id, choice, created_at");
    }).then(unwrap);
  }
  function fetchAnswers(questionId){
    var qid = parseInt(questionId, 10);
    if(state.mockMode){
      var db = loadMockDb();
      var room = roomOf();
      var rows = db.answers.filter(function(r){ return r.room === room && r.question_id === qid; }).slice(0, 500);
      return Promise.resolve(rows);
    }
    return ensureClient().then(function(c){
      return c.database.from("cf_answers")
        .select("id, question_id, display_name, choice, created_at")
        .eq("room", roomOf())
        .eq("question_id", qid)
        .order("id", {ascending:true})
        .limit(500);
    }).then(unwrap);
  }

  /* ---------------- [方向 1] 导出当前课堂过程数据快照 ---------------- */
  function exportRoomSnapshot(){
    var room = roomOf();
    return Promise.all([
      fetchDanmaku(0, 100),
      fetchQuestions(0)
    ]).then(function(pair){
      var danmaku = pair[0] || [];
      var questions = pair[1] || [];
      return Promise.all(questions.map(function(q){
        return fetchAnswers(q.id).then(function(ans){ return {question_id: q.id, answers: ans || []}; });
      })).then(function(ansList){
        var allAnswers = [];
        ansList.forEach(function(item){
          item.answers.forEach(function(a){ allAnswers.push(a); });
        });
        return {
          room: room,
          exported_at: new Date().toISOString(),
          mode: state.mockMode ? "local-mock" : "cloud",
          danmaku: danmaku,
          questions: questions,
          answers: allAnswers
        };
      });
    });
  }

  /* ---------------- [A2] 高可靠轮询调度（并发锁 + 失败熔断 + 手动补拉） ---------------- */
  function poll(task, optsOrMs){
    var opts = (typeof optsOrMs === "number" || !optsOrMs)
      ? {intervalMs: optsOrMs || CFG.pollMs}
      : optsOrMs;
    var intervalMs = opts.intervalMs || CFG.pollMs;
    var maxFailures = opts.maxFailures || CFG.maxPollFailures;
    var timer = null;
    var stopped = false;
    var degraded = false;
    var inFlight = false;
    var consecutiveFailures = 0;

    function run(){
      if(stopped || degraded || inFlight) return Promise.resolve();
      inFlight = true;
      return Promise.resolve().then(task).then(function(res){
        inFlight = false;
        if(consecutiveFailures > 0){
          consecutiveFailures = 0;
          if(typeof opts.onRecover === "function") opts.onRecover();
        }
        return res;
      }).catch(function(err){
        inFlight = false;
        consecutiveFailures++;
        if(typeof opts.onFail === "function") opts.onFail(err, consecutiveFailures);
        if(consecutiveFailures >= maxFailures){
          degraded = true;
          if(timer){ clearInterval(timer); timer = null; }
          if(typeof opts.onDegrade === "function") opts.onDegrade(err, consecutiveFailures);
        }
      });
    }

    function startTimer(){
      if(timer) clearInterval(timer);
      timer = setInterval(run, intervalMs);
    }

    function stop(){
      stopped = true;
      if(timer){ clearInterval(timer); timer = null; }
    }

    function triggerNow(){
      if(stopped) return Promise.resolve();
      if(degraded){
        degraded = false;
        consecutiveFailures = 0;
        startTimer();
      }
      return run();
    }

    run();
    startTimer();

    /* 保持向后兼容：返回可调用的 stop 函数，同时挂载控制方法 */
    stop.stop = stop;
    stop.triggerNow = triggerNow;
    stop.getStatus = function(){
      return {stopped: stopped, degraded: degraded, inFlight: inFlight, consecutiveFailures: consecutiveFailures};
    };
    return stop;
  }

  state.identity = loadIdentity();

  window.ClassFlowCloud = {
    config: CFG,
    ready: ensureClient,
    getIdentity: function(){ return state.identity; },
    setIdentity: setIdentity,
    clearIdentity: clearIdentity,
    checkTeacherCode: checkTeacherCode,
    hashPasscode: hashPasscode,
    generateSessionCode: generateSessionCode,
    clearSessionCode: clearSessionCode,
    enableMockMode: enableMockMode,
    isMockMode: isMockMode,
    resetMockDb: resetMockDb,
    sendDanmaku: sendDanmaku,
    fetchDanmaku: fetchDanmaku,
    hideDanmaku: hideDanmaku,
    publishQuestion: publishQuestion,
    fetchQuestions: fetchQuestions,
    withdrawQuestion: withdrawQuestion,
    submitAnswer: submitAnswer,
    fetchAnswers: fetchAnswers,
    exportRoomSnapshot: exportRoomSnapshot,
    poll: poll
  };
})();
