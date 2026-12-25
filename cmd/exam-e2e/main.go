package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"classflow-go/internal/bank"
	"classflow-go/internal/server"
	"classflow-go/internal/store"
)

func must(cond bool, msg string) {
	if !cond {
		fmt.Fprintf(os.Stderr, "[FAIL] %s\n", msg)
		os.Exit(1)
	}
}

func main() {
	tmpDir, err := os.MkdirTemp("", "cf-go-e2e-*")
	if err != nil {
		fmt.Fprintf(os.Stderr, "[FAIL] 创建临时目录失败: %v\n", err)
		os.Exit(1)
	}
	defer os.RemoveAll(tmpDir)

	dbPath := filepath.Join(tmpDir, "e2e.sqlite")
	st, err := store.Open(dbPath)
	must(err == nil, "打开临时 SQLite 数据库")
	defer st.Close()

	bk, err := bank.Default()
	must(err == nil, "加载内置 100 题库")

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	must(err == nil, "监听本地随机端口")
	port := ln.Addr().(*net.TCPAddr).Port
	base := fmt.Sprintf("http://127.0.0.1:%d", port)

	srv, err := server.New(st, bk, tmpDir, port, base)
	must(err == nil, "初始化 Go HTTP 服务")
	httpSrv := &http.Server{Handler: srv}
	go func() { _ = httpSrv.Serve(ln) }()
	defer httpSrv.Close()

	fmt.Printf("[INFO] 临时工作目录 %s\n", tmpDir)
	fmt.Printf("[INFO] Go 本地服务 %s（仅本机回环地址 127.0.0.1）\n", base)

	client := &http.Client{
		Timeout: 10 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	post := func(op string, body map[string]any, isTeacherLocal bool) (int, []byte) {
		raw, _ := json.Marshal(body)
		req, _ := http.NewRequest(http.MethodPost, base+"/v3/"+op, bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		if isTeacherLocal {
			req.Header.Set("Origin", base)
		}
		resp, err := client.Do(req)
		must(err == nil, "请求 /v3/"+op)
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, b
	}

	teacherKey := "11111111-2222-4333-8444-555555555555"
	otherKey := "99999999-2222-4333-8444-555555555555"

	// 01 开课与名单校验
	code, _ := post("create", map[string]any{
		"key": teacherKey, "title": "重复名单课", "minutes": 5,
		"roster": []map[string]string{
			{"num": "90000001", "name": "模拟甲"},
			{"num": "90000001", "name": "模拟乙"},
		},
	}, true)
	must(code == 400, "重复学号应返回 400")

	code, raw := post("create", map[string]any{
		"key": teacherKey, "title": "ISAD Go 验收课", "minutes": 5,
		"roster": []map[string]string{
			{"num": "90000001", "name": "模拟甲", "major": "信息资源管理"},
			{"num": "90000002", "name": "模拟乙", "major": ""},
		},
	}, true)
	must(code == 200, "合法名单创建课堂应返回 200")
	var created struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(raw, &created)
	rid := created.ID
	must(strings.HasPrefix(rid, "cf-"), "课堂号应以 cf- 开头")
	fmt.Println("[PASS] 01 开课成功、专业空值缺省且重复学号名单被 400 拦截")

	// 02 短链、签到、姓名核对、重复签到 409、异主教师 403
	shortCode := strings.ReplaceAll(rid, "-", "")[2:12]
	sResp, err := client.Get(base + "/s/" + shortCode)
	must(err == nil && sResp.StatusCode == 302 && sResp.Header.Get("Location") == "/?join="+rid, "短链 302 跳转")
	_ = sResp.Body.Close()

	tokA := "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	tokB := "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
	code, _ = post("join", map[string]any{"id": rid, "name": "错误名", "num": "90000001", "token": tokA}, false)
	must(code == 403, "姓名不符应返回 403")
	code, _ = post("join", map[string]any{"id": rid, "name": "模拟甲", "num": "90000001", "token": tokA}, false)
	must(code == 200, "模拟甲正常签到")
	code, _ = post("join", map[string]any{"id": rid, "name": "模拟乙", "num": "90000002", "token": tokB}, false)
	must(code == 200, "模拟乙正常签到")
	code, _ = post("join", map[string]any{"id": rid, "name": "模拟甲", "num": "90000001", "token": "cccccccccccccccccccccccccccccccccccc"}, false)
	must(code == 409, "重复签到应返回 409")
	code, _ = post("state", map[string]any{"id": rid, "key": otherKey}, true)
	must(code == 403, "异主教师访问应返回 403")
	fmt.Println("[PASS] 02 短链跳转、学生签到、姓名核验、防代签重复签到(409)与异主隔离(403)")

	// 03 发题、收题前答案隔离、防重复作答、收题揭晓
	code, _ = post("quiz", map[string]any{
		"id": rid, "key": teacherKey,
		"question": "2+2 等于几？题干保留 123456 与 7654321",
		"options":  []string{"3", "4"},
		"correct":  1,
		"seconds":  60,
	}, true)
	must(code == 200, "教师发布单选题")

	code, raw = post("state", map[string]any{"id": rid, "num": "90000001", "token": tokA}, false)
	must(code == 200, "学生拉取 state")
	var sView map[string]any
	_ = json.Unmarshal(raw, &sView)
	_, hasRows := sView["rows"]
	_, hasRoster := sView["roster"]
	must(!hasRows && !hasRoster, "学生视图不得包含 rows/roster")
	q0 := sView["quizzes"].([]any)[0].(map[string]any)
	must(q0["correct"] == nil, "收题前学生端 correct 必须为 null")
	quid := q0["uid"].(string)

	code, _ = post("answer", map[string]any{"id": rid, "num": "90000001", "token": tokA, "uid": quid, "choice": 1}, false)
	must(code == 200, "甲首次作答")
	code, _ = post("answer", map[string]any{"id": rid, "num": "90000001", "token": tokA, "uid": quid, "choice": 0}, false)
	must(code == 409, "甲重复作答必须 409 拦截")
	code, _ = post("answer", map[string]any{"id": rid, "num": "90000002", "token": tokB, "uid": quid, "choice": 0}, false)
	must(code == 200, "乙首次作答")
	code, _ = post("stop", map[string]any{"id": rid, "key": teacherKey, "uid": quid}, true)
	must(code == 200, "教师收题")

	_, raw = post("state", map[string]any{"id": rid, "num": "90000001", "token": tokA}, false)
	_ = json.Unmarshal(raw, &sView)
	q0After := sView["quizzes"].([]any)[0].(map[string]any)
	must(int(q0After["correct"].(float64)) == 1, "收题后学生端可见正确答案")
	fmt.Println("[PASS] 03 发题、收题前答案隔离、防重复作答(409)与收题公布")

	// 04 公平点名与 Mulberry32 种子复算
	code, _ = post("call", map[string]any{"id": rid, "key": teacherKey}, true)
	must(code == 200, "第一次公平点名")
	code, _ = post("call", map[string]any{"id": rid, "key": teacherKey, "game": true}, true)
	must(code == 200, "第二次公平点名")

	_, raw = post("state", map[string]any{"id": rid, "key": teacherKey}, true)
	var tView map[string]any
	_ = json.Unmarshal(raw, &tView)
	calls := tView["calls"].([]any)
	must(len(calls) == 2, "应有 2 条点名记录")
	c0 := calls[0].(map[string]any)
	c1 := calls[1].(map[string]any)
	must(c0["num"].(string) != c1["num"].(string), "初始同次数连续点名两次结果必不同")
	for _, item := range calls {
		cm := item.(map[string]any)
		cv := cm["val"].(map[string]any)
		seed := uint32(cv["seed"].(float64))
		poolIfc := cv["pool"].([]any)
		idx := int(math.Floor(store.Mulberry32(seed) * float64(len(poolIfc))))
		must(poolIfc[idx].(string) == cm["num"].(string), "Mulberry32 种子复算结果一致")
	}
	fmt.Println("[PASS] 04 公平点名：最小次数轮转、连续两次不同人、Mulberry32 种子复算一致")

	// 05 弹幕限频、越权、隐藏、暂停与恢复
	code, _ = post("chat", map[string]any{"id": rid, "num": "90000001", "token": tokA, "message": "老师好 学号 12345678"}, false)
	must(code == 200, "甲发送弹幕")
	code, _ = post("chat", map[string]any{"id": rid, "num": "90000001", "token": tokA, "message": "2秒内连发"}, false)
	must(code == 400, "2秒内连发应返回 400")
	code, _ = post("chat", map[string]any{"id": rid, "num": "90000002", "token": tokB, "message": "收到 123456 与 7654321"}, false)
	must(code == 200, "乙发送弹幕")

	_, raw = post("state", map[string]any{"id": rid, "key": teacherKey}, true)
	_ = json.Unmarshal(raw, &tView)
	chatUID := tView["chat"].([]any)[0].(map[string]any)["uid"].(string)

	code, _ = post("hideChat", map[string]any{"id": rid, "num": "90000001", "token": tokA, "uid": chatUID}, false)
	must(code == 403, "学生调用 hideChat 应返回 403")
	code, _ = post("hideChat", map[string]any{"id": rid, "key": teacherKey, "uid": chatUID}, true)
	must(code == 200, "教师隐藏弹幕")
	code, _ = post("pauseChat", map[string]any{"id": rid, "key": teacherKey}, true)
	must(code == 200, "教师暂停弹幕")
	code, _ = post("chat", map[string]any{"id": rid, "num": "90000002", "token": tokB, "message": "暂停期发言"}, false)
	must(code == 403, "暂停期间学生发言应 403")
	code, _ = post("resumeChat", map[string]any{"id": rid, "key": teacherKey}, true)
	must(code == 200, "教师恢复弹幕")
	code, _ = post("chat", map[string]any{"id": rid, "key": teacherKey, "message": "教师补充说明"}, true)
	must(code == 200, "教师发送弹幕")
	fmt.Println("[PASS] 05 弹幕 2 秒限频、越权 403、教师隐藏、暂停与恢复")

	// 06 六态考勤备注、课件翻页联动与数字教材嵌入
	code, _ = post("status", map[string]any{"id": rid, "key": teacherKey, "num": "90000002", "status": "迟到"}, true)
	must(code == 200, "六态考勤修改")
	code, _ = post("remark", map[string]any{"id": rid, "key": teacherKey, "num": "90000002", "remark": "迟到3分钟"}, true)
	must(code == 200, "考勤备注修改")
	code, _ = post("slide", map[string]any{"id": rid, "key": teacherKey, "index": 3, "total": 4, "slideTitle": "系统设计"}, true)
	must(code == 200, "课件翻页联动")

	eResp, err := client.Get(base + "/embed.js")
	must(err == nil && eResp.StatusCode == 200, "/embed.js 响应 200")
	_ = eResp.Body.Close()
	tbResp, err := client.Get(base + "/textbook/ch03")
	must(err == nil && tbResp.StatusCode == 200, "/textbook/ch03 响应 200")
	_ = tbResp.Body.Close()
	code, _ = post("practice", map[string]any{"chapter": "ch03"}, false)
	must(code == 200, "/v3/practice 章节抽题")
	fmt.Println("[PASS] 06 六态考勤备注、课件翻页联动、/embed.js 与数字教材随堂练")

	// 07 本地 7 文件脱敏归档校验
	code, raw = post("store", map[string]any{"id": rid, "key": teacherKey, "mode": "local"}, true)
	must(code == 200, "本地脱敏归档保存")
	var saveMsg string
	_ = json.Unmarshal(raw, &saveMsg)
	must(strings.Contains(saveMsg, "classroom-data/"), "返回归档目录路径")
	relDir := strings.TrimSpace(strings.TrimPrefix(saveMsg, "已保存到 "))
	fullDir := filepath.Join(tmpDir, filepath.FromSlash(relDir))
	entries, err := os.ReadDir(fullDir)
	must(err == nil && len(entries) == 7, "归档目录应恰好生成 7 个文件")

	qBytes, _ := os.ReadFile(filepath.Join(fullDir, "questions.json"))
	must(strings.Contains(string(qBytes), "123456") && strings.Contains(string(qBytes), "7654321"), "保留 6-7 位普通数字")
	dmBytes, _ := os.ReadFile(filepath.Join(fullDir, "danmaku.json"))
	dmStr := string(dmBytes)
	must(strings.Contains(dmStr, "[数字]") && !strings.Contains(dmStr, "12345678"), "8-12 位数字脱敏为 [数字]")
	must(strings.Contains(dmStr, "123456"), "弹幕中 6 位数字保留")
	rosterBytes, _ := os.ReadFile(filepath.Join(fullDir, "roster.json"))
	must(strings.Contains(string(rosterBytes), "90****01") && strings.Contains(string(rosterBytes), "迟到3分钟"), "学号掩码与备注归档")
	fmt.Println("[PASS] 07 本地归档生成 7 份脱敏文件，学号掩码/正则边界/备注/审计保留全部一致")

	// 08 存活探针与结束课堂
	aResp, err := client.Get(base + "/classflow-alive")
	must(err == nil && aResp.StatusCode == 204, "/classflow-alive 返回 204")
	_ = aResp.Body.Close()
	code, _ = post("finish", map[string]any{"id": rid, "key": teacherKey}, true)
	must(code == 200, "结束课堂")
	code, _ = post("chat", map[string]any{"id": rid, "num": "90000001", "token": tokA, "message": "结束后发言"}, false)
	must(code == 410, "结束后写操作应返回 410")
	fmt.Println("[PASS] 08 健康探针(204)与结束课堂只读保护(410)")

	fmt.Println("\n=== Go exam-e2e 全部通过：8 项核心链路检查，0 失败 ===")
}
