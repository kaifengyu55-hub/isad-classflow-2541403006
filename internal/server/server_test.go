package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"classflow-go/internal/archive"
	"classflow-go/internal/bank"
	"classflow-go/internal/store"
)

func newTestServer(t *testing.T) (*Server, string) {
	t.Helper()
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatalf("open memory sqlite: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	bk, err := bank.Default()
	if err != nil {
		t.Fatalf("load bank: %v", err)
	}
	tmp := t.TempDir()
	srv, err := New(st, bk, tmp, 3000, "http://127.0.0.1:3000")
	if err != nil {
		t.Fatalf("new server: %v", err)
	}
	return srv, tmp
}

func postJSON(t *testing.T, srv *Server, path string, body map[string]any, localTeacher bool) *httptest.ResponseRecorder {
	t.Helper()
	raw, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	if localTeacher {
		req.RemoteAddr = "127.0.0.1:54321"
		req.Host = "127.0.0.1:3000"
		req.Header.Set("Origin", "http://127.0.0.1:3000")
	} else {
		req.RemoteAddr = "192.168.1.50:54321"
		req.Host = "192.168.1.10:3000"
	}
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	return rec
}

func TestFullClassroomFlowAndArchive(t *testing.T) {
	srv, tmp := newTestServer(t)
	teacherKey := "11111111-2222-4333-8444-555555555555"

	// 1. Alive probe
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/classflow-alive", nil))
	if rec.Code != http.StatusNoContent {
		t.Fatalf("alive expected 204, got %d", rec.Code)
	}

	// 2. Embed script & Textbook HTML
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/embed.js", nil))
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "ClassFlowEmbed") {
		t.Fatalf("embed.js failed: %d", rec.Code)
	}
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/textbook/ch01", nil))
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "ch01") {
		t.Fatalf("textbook/ch01 failed: %d", rec.Code)
	}

	// 3. Practice endpoint
	rec = postJSON(t, srv, "/v3/practice", map[string]any{"chapter": "ch02"}, false)
	if rec.Code != 200 {
		t.Fatalf("practice failed: %d %s", rec.Code, rec.Body.String())
	}
	var pr bank.PracticeResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &pr); err != nil || len(pr.Questions) != 3 {
		t.Fatalf("expected 3 practice questions, got %+v", pr)
	}

	// 4. Reject invalid roster (duplicate / bad id)
	rec = postJSON(t, srv, "/v3/create", map[string]any{
		"key":     teacherKey,
		"title":   "非法名单测试",
		"minutes": 10,
		"roster": []map[string]string{
			{"num": "123", "name": "张三"},
		},
	}, true)
	if rec.Code != 400 {
		t.Fatalf("expected 400 for short student id, got %d", rec.Code)
	}

	// 5. Create valid room with roster (default major check)
	rec = postJSON(t, srv, "/v3/create", map[string]any{
		"key":     teacherKey,
		"title":   "ISAD Go 架构验证课",
		"minutes": 10,
		"roster": []map[string]string{
			{"num": "202500010001", "name": "张三", "major": ""},
			{"num": "202500010002", "name": "李四", "major": "信息资源管理"},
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

	// 6. Short link redirect
	shortCode := strings.ReplaceAll(rid, "-", "")[2:12]
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/s/"+shortCode, nil))
	if rec.Code != http.StatusFound || rec.Header().Get("Location") != "/?join="+rid {
		t.Fatalf("short link redirect failed: %d %s", rec.Code, rec.Header().Get("Location"))
	}

	// 7. Student join & anti-duplicate check
	tok1 := "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	rec = postJSON(t, srv, "/v3/join", map[string]any{"id": rid, "name": "张三", "num": "202500010001", "token": tok1}, false)
	if rec.Code != 200 {
		t.Fatalf("student join failed: %d %s", rec.Code, rec.Body.String())
	}
	rec = postJSON(t, srv, "/v3/join", map[string]any{"id": rid, "name": "张三", "num": "202500010001", "token": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}, false)
	if rec.Code != http.StatusConflict {
		t.Fatalf("duplicate join should 409, got %d", rec.Code)
	}

	// 8. Six-state attendance + remark + slide sync
	if r := postJSON(t, srv, "/v3/status", map[string]any{"id": rid, "key": teacherKey, "num": "202500010001", "status": "迟到"}, true); r.Code != 200 {
		t.Fatalf("status failed: %d", r.Code)
	}
	if r := postJSON(t, srv, "/v3/remark", map[string]any{"id": rid, "key": teacherKey, "num": "202500010001", "remark": "前排入座"}, true); r.Code != 200 {
		t.Fatalf("remark failed: %d", r.Code)
	}
	if r := postJSON(t, srv, "/v3/slide", map[string]any{"id": rid, "key": teacherKey, "index": 2, "total": 10, "slideTitle": "系统架构"}, true); r.Code != 200 {
		t.Fatalf("slide failed: %d", r.Code)
	}

	// 9. Chat & pause/resume & hide
	if r := postJSON(t, srv, "/v3/chat", map[string]any{"id": rid, "num": "202500010001", "token": tok1, "message": "张三学号202500010001，题干数字123456"}, false); r.Code != 200 {
		t.Fatalf("chat failed: %d %s", r.Code, r.Body.String())
	}
	if r := postJSON(t, srv, "/v3/pauseChat", map[string]any{"id": rid, "key": teacherKey}, true); r.Code != 200 {
		t.Fatalf("pauseChat failed: %d", r.Code)
	}
	if r := postJSON(t, srv, "/v3/chat", map[string]any{"id": rid, "num": "202500010001", "token": tok1, "message": "不应成功"}, false); r.Code != 403 {
		t.Fatalf("paused chat should 403, got %d", r.Code)
	}
	if r := postJSON(t, srv, "/v3/resumeChat", map[string]any{"id": rid, "key": teacherKey}, true); r.Code != 200 {
		t.Fatalf("resumeChat failed: %d", r.Code)
	}

	// 10. Quiz publish -> student answer -> teacher stop
	rec = postJSON(t, srv, "/v3/quiz", map[string]any{
		"id": rid, "key": teacherKey,
		"question": "测试题：1+1=?", "options": []string{"1", "2", "3"}, "correct": 1, "seconds": 30,
	}, true)
	if rec.Code != 200 {
		t.Fatalf("quiz publish failed: %d %s", rec.Code, rec.Body.String())
	}
	rec = postJSON(t, srv, "/v3/state", map[string]any{"id": rid, "num": "202500010001", "token": tok1}, false)
	var sState map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &sState)
	qs := sState["quizzes"].([]any)
	q0 := qs[0].(map[string]any)
	if q0["correct"] != nil {
		t.Fatalf("student must not see correct answer before stop")
	}
	quid := q0["uid"].(string)
	if r := postJSON(t, srv, "/v3/answer", map[string]any{"id": rid, "num": "202500010001", "token": tok1, "uid": quid, "choice": 1}, false); r.Code != 200 {
		t.Fatalf("answer failed: %d", r.Code)
	}
	if r := postJSON(t, srv, "/v3/stop", map[string]any{"id": rid, "key": teacherKey, "uid": quid}, true); r.Code != 200 {
		t.Fatalf("stop failed: %d", r.Code)
	}

	// 11. Mulberry32 fair call
	if r := postJSON(t, srv, "/v3/call", map[string]any{"id": rid, "key": teacherKey, "game": true}, true); r.Code != 200 {
		t.Fatalf("call failed: %d %s", r.Code, r.Body.String())
	}

	// 12. Archive 7 files + redaction boundary
	pack, err := archive.BuildRecords(srv.Store, rid)
	if err != nil {
		t.Fatalf("build records: %v", err)
	}
	if len(pack.Local) != 7 {
		t.Fatalf("expected 7 archive files, got %d", len(pack.Local))
	}
	dm := pack.Local[pack.Path+"danmaku.json"]
	if strings.Contains(dm, "张三") || strings.Contains(dm, "202500010001") {
		t.Fatalf("danmaku leaked PII: %s", dm)
	}
	if !strings.Contains(dm, "123456") {
		t.Fatalf("danmaku should keep 6-digit number 123456: %s", dm)
	}

	// Local store save via API
	rec = postJSON(t, srv, "/v3/store", map[string]any{"id": rid, "key": teacherKey, "mode": "save"}, true)
	if rec.Code != 200 {
		t.Fatalf("store save failed: %d %s", rec.Code, rec.Body.String())
	}
	if _, err := os.Stat(filepath.Join(tmp, filepath.FromSlash(pack.Path+"summary.csv"))); err != nil {
		t.Fatalf("summary.csv missing: %v", err)
	}
}
