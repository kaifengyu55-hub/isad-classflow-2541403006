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
	got := srv.lanOrigin(r)
	if ip, _ := PickLANIP(""); ip != "127.0.0.1" {
		if got != "http://"+ip+":3000" {
			t.Fatalf("期望二维码指向当前局域网地址 http://%s:3000，实际 %s", ip, got)
		}
	}
	r2 := httptest.NewRequest(http.MethodGet, "http://192.168.1.23:3000/", nil)
	if got := srv.lanOrigin(r2); got != "http://192.168.1.23:3000" {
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
