package server

import (
	"bytes"
	"encoding/json"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLANOriginUsesCurrentNetwork(t *testing.T) {
	srv := &Server{PublicOrigin: "http://127.0.0.1:3000", Port: 3000}
	r := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:3000/", nil)
	got := srv.lanOrigin(r, "")
	if ip, _ := PickLANIP(""); ip != "127.0.0.1" {
		if got != "http://"+ip+":3000" {
			t.Fatalf("期望二维码指向当前局域网地址 http://%s:3000，实际 %s", ip, got)
		}
	}
	r2 := httptest.NewRequest(http.MethodGet, "http://192.168.1.23:3000/", nil)
	if got := srv.lanOrigin(r2, ""); got != "http://192.168.1.23:3000" {
		t.Fatalf("通过局域网地址访问时应沿用该地址，实际 %s", got)
	}
}

func TestCourseQuizEmbedded(t *testing.T) {
	raw, err := fs.ReadFile(webFS, "web/quiz.html")
	if err != nil {
		t.Fatalf("内嵌课程题库失败: %v", err)
	}
	if !bytes.Contains(raw, []byte(`const DATA=[`)) || !bytes.Contains(raw, []byte(`"no":100`)) {
		t.Fatal("内嵌课程题库缺少 100 题数据")
	}
	if strings.Contains(string(raw), `src="/embed.js"`) {
		t.Fatal("题库自测页不应再注入随堂练面板脚本")
	}
}

func TestZipBrowserIsPlainScript(t *testing.T) {
	raw, err := fs.ReadFile(webFS, "web/zip-browser.js")
	if err != nil {
		t.Fatalf("读取 zip-browser.js 失败: %v", err)
	}
	if bytes.HasPrefix(bytes.TrimSpace(raw), []byte("export default")) {
		t.Fatal("zip-browser.js 不能是 ES module，否则浏览器以普通 script 加载时 fflate 未定义")
	}
	if !bytes.Contains(raw, []byte("fflate")) {
		t.Fatal("zip-browser.js 缺少 fflate 定义")
	}
}

func TestRosterUpdateSetsExpectedCount(t *testing.T) {
	srv, _ := newTestServer(t)
	key := "11111111-2222-4333-8444-555555555555"
	rec := postJSON(t, srv, "/v3/create", map[string]any{
		"key": key, "title": "名单测试课", "minutes": 10, "roster": []any{},
	}, true)
	if rec.Code != http.StatusOK {
		t.Fatalf("创建课堂失败: %d %s", rec.Code, rec.Body.String())
	}
	var created map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &created)
	id, _ := created["id"].(string)
	if id == "" {
		t.Fatal("创建响应缺少课堂 id")
	}
	roster := []map[string]string{
		{"num": "202500010001", "name": "张三", "major": "信息资源管理"},
		{"num": "202500010002", "name": "李四", "major": ""},
		{"num": "202500010003", "name": "王五", "major": "信息资源管理"},
	}
	rec = postJSON(t, srv, "/v3/roster", map[string]any{"key": key, "id": id, "roster": roster}, true)
	if rec.Code != http.StatusOK {
		t.Fatalf("更新名单失败: %d %s", rec.Code, rec.Body.String())
	}
	var updated map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &updated)
	if updated["count"] != float64(3) {
		t.Fatalf("期望名单人数 3，实际 %v", updated["count"])
	}
	rec = postJSON(t, srv, "/v3/state", map[string]any{"key": key, "id": id}, true)
	if rec.Code != http.StatusOK {
		t.Fatalf("读取课堂状态失败: %d %s", rec.Code, rec.Body.String())
	}
	var state map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &state)
	people, ok := state["roster"].([]any)
	if !ok || len(people) != 3 {
		t.Fatalf("期望 state.roster 返回 3 人（应到人数），实际 %v", state["roster"])
	}
	// 学生端不可修改名单
	rec = postJSON(t, srv, "/v3/roster", map[string]any{"id": id, "roster": roster}, false)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("学生端调用 roster 应被拒绝，实际 %d", rec.Code)
	}
}

func TestInteractiveSevenFeatures(t *testing.T) {
	srv, _ := newTestServer(t)
	teacherKey := "11111111-2222-4333-8444-555555555555"

	rec := postJSON(t, srv, "/v3/create", map[string]any{
		"key":     teacherKey,
		"title":   "七项互动功能测试课",
		"minutes": 10,
		"roster": []map[string]string{
			{"num": "202500010001", "name": "甲同学", "major": "信息资源管理"},
			{"num": "202500010002", "name": "乙同学", "major": "信息资源管理"},
		},
	}, true)
	if rec.Code != 200 {
		t.Fatalf("create failed: %d %s", rec.Code, rec.Body.String())
	}
	var created struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &created)
	rid := created.ID

	tok1 := "111111111111111111111111111111111111"
	tok2 := "222222222222222222222222222222222222"
	if r := postJSON(t, srv, "/v3/join", map[string]any{"id": rid, "name": "甲同学", "num": "202500010001", "token": tok1}, false); r.Code != 200 {
		t.Fatalf("join 1 failed: %d", r.Code)
	}
	if r := postJSON(t, srv, "/v3/join", map[string]any{"id": rid, "name": "乙同学", "num": "202500010002", "token": tok2}, false); r.Code != 200 {
		t.Fatalf("join 2 failed: %d", r.Code)
	}

	// 1. 弹幕屏蔽词 + 反复内容标为重点 + 置顶重点
	if r := postJSON(t, srv, "/v3/muteWord", map[string]any{"id": rid, "key": teacherKey, "word": "广告"}, true); r.Code != 200 {
		t.Fatalf("muteWord failed: %d", r.Code)
	}
	if r := postJSON(t, srv, "/v3/chat", map[string]any{"id": rid, "num": "202500010001", "token": tok1, "message": "发个广告"}, false); r.Code != 400 {
		t.Fatalf("muted word should be blocked with 400, got %d", r.Code)
	}
	for i := 0; i < 3; i++ {
		if r := postJSON(t, srv, "/v3/chat", map[string]any{"id": rid, "key": teacherKey, "message": "系统边界"}, true); r.Code != 200 {
			t.Fatalf("teacher chat failed: %d", r.Code)
		}
		_, _ = srv.Store.DB.Exec(`UPDATE events SET ts = ts - 5000 WHERE id=? AND kind='chat'`, rid)
	}

	// 2. 老师表扬学生 (+2 分)
	if r := postJSON(t, srv, "/v3/praise", map[string]any{"id": rid, "key": teacherKey, "num": "202500010002", "reason": "思路清晰", "points": 2}, true); r.Code != 200 {
		t.Fatalf("praise failed: %d", r.Code)
	}

	// 3. 评论区发表 + 置顶
	if r := postJSON(t, srv, "/v3/comment", map[string]any{"id": rid, "num": "202500010001", "token": tok1, "message": "我认为需求追踪矩阵很关键"}, false); r.Code != 200 {
		t.Fatalf("comment failed: %d", r.Code)
	}

	// 4. 抢答：开轮 + 甲乙抢答 + 防重
	if r := postJSON(t, srv, "/v3/buzz", map[string]any{"id": rid, "key": teacherKey, "action": "start", "title": "第一轮抢答"}, true); r.Code != 200 {
		t.Fatalf("buzz start failed: %d", r.Code)
	}
	if r := postJSON(t, srv, "/v3/buzz", map[string]any{"id": rid, "num": "202500010001", "token": tok1, "action": "grab"}, false); r.Code != 200 {
		t.Fatalf("buzz grab 1 failed: %d", r.Code)
	}
	if r := postJSON(t, srv, "/v3/buzz", map[string]any{"id": rid, "num": "202500010001", "token": tok1, "action": "grab"}, false); r.Code != 409 {
		t.Fatalf("duplicate buzz should 409, got %d", r.Code)
	}
	if r := postJSON(t, srv, "/v3/buzz", map[string]any{"id": rid, "num": "202500010002", "token": tok2, "action": "grab"}, false); r.Code != 200 {
		t.Fatalf("buzz grab 2 failed: %d", r.Code)
	}

	// 5. 发题 + 甲答对 (+1 分) + 收题 -> 排行榜乙 2 分第一、甲 1 分第二
	_ = postJSON(t, srv, "/v3/quiz", map[string]any{"id": rid, "key": teacherKey, "question": "Q1", "options": []string{"A", "B"}, "correct": 0}, true)
	stRec := postJSON(t, srv, "/v3/state", map[string]any{"id": rid, "key": teacherKey}, true)
	var tState map[string]any
	_ = json.Unmarshal(stRec.Body.Bytes(), &tState)
	quid := tState["quizzes"].([]any)[0].(map[string]any)["uid"].(string)
	_ = postJSON(t, srv, "/v3/answer", map[string]any{"id": rid, "num": "202500010001", "token": tok1, "uid": quid, "choice": 0}, false)
	_ = postJSON(t, srv, "/v3/stop", map[string]any{"id": rid, "key": teacherKey, "uid": quid}, true)

	stRec = postJSON(t, srv, "/v3/state", map[string]any{"id": rid, "key": teacherKey}, true)
	_ = json.Unmarshal(stRec.Body.Bytes(), &tState)

	hls := tState["chatHighlights"].([]any)
	if len(hls) != 1 || hls[0].(map[string]any)["text"] != "系统边界" {
		t.Fatalf("expected 系统边界 highlight, got %+v", hls)
	}
	comments := tState["comments"].([]any)
	if len(comments) != 1 {
		t.Fatalf("expected 1 comment, got %d", len(comments))
	}
	bz := tState["buzz"].(map[string]any)
	if len(bz["winners"].([]any)) != 2 {
		t.Fatalf("expected 2 buzz winners, got %+v", bz)
	}
	lb := tState["leaderboard"].([]any)
	if len(lb) != 2 || lb[0].(map[string]any)["name"] != "乙同学" || int(lb[0].(map[string]any)["totalScore"].(float64)) != 2 {
		t.Fatalf("unexpected leaderboard order: %+v", lb)
	}
	if int(lb[1].(map[string]any)["totalScore"].(float64)) != 1 {
		t.Fatalf("expected 甲同学 score 1, got %+v", lb[1])
	}
}

func TestSSEStreamLikesTimerAndReverseProxy(t *testing.T) {
	srv, _ := newTestServer(t)
	teacherKey := "11111111-2222-4333-8444-555555555555"

	// Reverse proxy origin detection
	pxReq := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:3000/", nil)
	pxReq.Header.Set("X-Forwarded-Proto", "https")
	pxReq.Header.Set("X-Forwarded-Host", "class.example.edu")
	if got := srv.lanOrigin(pxReq, ""); got != "https://class.example.edu" {
		t.Fatalf("expected reverse proxy origin https://class.example.edu, got %s", got)
	}

	rec := postJSON(t, srv, "/v3/create", map[string]any{
		"key": teacherKey, "title": "SSE与多环境课", "minutes": 10,
	}, true)
	var created struct{ ID string `json:"id"` }
	_ = json.Unmarshal(rec.Body.Bytes(), &created)
	rid := created.ID

	tok := "333333333333333333333333333333333333"
	_ = postJSON(t, srv, "/v3/join", map[string]any{"id": rid, "name": "丙同学", "num": "202500010003", "token": tok}, false)
	_ = postJSON(t, srv, "/v3/comment", map[string]any{"id": rid, "num": "202500010003", "token": tok, "message": "SSE推送测试"}, false)

	stRec := postJSON(t, srv, "/v3/state", map[string]any{"id": rid, "key": teacherKey}, true)
	var tState map[string]any
	_ = json.Unmarshal(stRec.Body.Bytes(), &tState)
	cuid := tState["comments"].([]any)[0].(map[string]any)["uid"].(string)

	// Like & toggle unlike
	if r := postJSON(t, srv, "/v3/likeComment", map[string]any{"id": rid, "num": "202500010003", "token": tok, "uid": cuid}, false); r.Code != 200 || strings.TrimSpace(r.Body.String()) != "true" {
		t.Fatalf("likeComment expected true, got %d %s", r.Code, r.Body.String())
	}
	// Timer start
	if r := postJSON(t, srv, "/v3/timer", map[string]any{"id": rid, "key": teacherKey, "action": "start", "seconds": 60, "title": "小组讨论"}, true); r.Code != 200 {
		t.Fatalf("timer start failed: %d", r.Code)
	}
	stRec = postJSON(t, srv, "/v3/state", map[string]any{"id": rid, "num": "202500010003", "token": tok}, false)
	_ = json.Unmarshal(stRec.Body.Bytes(), &tState)
	if int(tState["comments"].([]any)[0].(map[string]any)["likes"].(float64)) != 1 {
		t.Fatalf("expected 1 like on comment")
	}
	if tState["timer"] == nil {
		t.Fatalf("expected active timer in state")
	}
}

func TestTunnelStatusAndOriginPriority(t *testing.T) {
	srv, _ := newTestServer(t)
	teacherKey := "11111111-2222-4333-8444-555555555555"
	rec := postJSON(t, srv, "/v3/create", map[string]any{
		"key": teacherKey, "title": "公网穿透测试", "minutes": 10,
	}, true)
	var created struct{ ID string `json:"id"` }
	_ = json.Unmarshal(rec.Body.Bytes(), &created)
	rid := created.ID

	// Tunnel status endpoint (local teacher only)
	stRec := postJSON(t, srv, "/v3/tunnel", map[string]any{"id": rid, "key": teacherKey, "action": "status"}, true)
	if stRec.Code != 200 {
		t.Fatalf("tunnel status failed: %d", stRec.Code)
	}
	nonLocal := postJSON(t, srv, "/v3/tunnel", map[string]any{"id": rid, "key": teacherKey, "action": "status"}, false)
	if nonLocal.Code != 403 {
		t.Fatalf("non-local tunnel control must be 403, got %d", nonLocal.Code)
	}

	// Simulate active tunnel URL -> lanOrigin prefers tunnel URL unless specific LAN IP chosen
	srv.Tunnel.mu.Lock()
	srv.Tunnel.url = "https://demo-classflow.trycloudflare.com"
	srv.Tunnel.mu.Unlock()
	r := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:3000/", nil)
	if got := srv.lanOrigin(r, ""); got != "https://demo-classflow.trycloudflare.com" {
		t.Fatalf("expected tunnel URL when active, got %s", got)
	}
}
