package server

import (
	"bytes"
	"embed"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"classflow-go/internal/archive"
	"classflow-go/internal/bank"
	"classflow-go/internal/store"

	qrcode "github.com/skip2/go-qrcode"
)

//go:embed web/*
var webFS embed.FS

var (
	uuidRe  = regexp.MustCompile(`^[a-f0-9-]{36}$`)
	numRe   = regexp.MustCompile(`^\d{8,12}$`)
	shortRe = regexp.MustCompile(`^/s/([a-f0-9]{10})$`)
)

type Server struct {
	Store        *store.Store
	Bank         *bank.Bank
	Archive      *archive.Manager
	Hub          *SSEHub
	Tunnel       *TunnelManager
	TeacherURL   string
	PublicOrigin string
	Port         int
	LastActivity time.Time
	actMu        sync.Mutex
	webSub       fs.FS
}

func New(s *store.Store, b *bank.Bank, root string, port int, publicOrigin string) (*Server, error) {
	sub, err := fs.Sub(webFS, "web")
	if err != nil {
		return nil, err
	}
	if publicOrigin == "" {
		publicOrigin = fmt.Sprintf("http://127.0.0.1:%d", port)
	}
	return &Server{
		Store:        s,
		Bank:         b,
		Archive:      archive.NewManager(s, root),
		Hub:          NewSSEHub(),
		Tunnel:       NewTunnelManager(),
		TeacherURL:   fmt.Sprintf("http://127.0.0.1:%d", port),
		PublicOrigin: publicOrigin,
		Port:         port,
		LastActivity: time.Now(),
		webSub:       sub,
	}, nil
}

func (s *Server) TouchActivity() {
	s.actMu.Lock()
	s.LastActivity = time.Now()
	s.actMu.Unlock()
}

func (s *Server) GetLastActivity() time.Time {
	s.actMu.Lock()
	defer s.actMu.Unlock()
	return s.LastActivity
}

func setSecHeaders(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Frame-Options", "DENY")
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	setSecHeaders(w)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func validStr(x string, maxLen int) bool {
	t := strings.TrimSpace(x)
	return t != "" && len([]rune(x)) <= maxLen
}

func isAllowedMinutes(m int) bool {
	switch m {
	case 2, 5, 10, 15, 30, 60:
		return true
	}
	return false
}

func isAllowedStatus(st string) bool {
	switch st {
	case "正常", "请假", "缺勤", "迟到", "早退", "其他":
		return true
	}
	return false
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.TouchActivity()
	path := r.URL.Path

	if path == "/classflow-alive" {
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusNoContent)
		return
	}

	if r.Method == http.MethodGet {
		if path == "/v3/stream" {
			s.Hub.ServeHTTP(w, r)
			return
		}
		if m := shortRe.FindStringSubmatch(strings.ToLower(path)); m != nil {
			s.handleShortLink(w, m[1])
			return
		}
		switch path {
		case "/embed.js":
			raw, err := fs.ReadFile(s.webSub, "embed.js")
			if err != nil {
				http.NotFound(w, r)
				return
			}
			setSecHeaders(w)
			w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
			w.Header().Set("Access-Control-Allow-Origin", "*")
			_, _ = w.Write(raw)
			return
		case "/quiz.html":
			raw, err := fs.ReadFile(s.webSub, "quiz.html")
			if err != nil {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("Referrer-Policy", "no-referrer")
			w.Header().Set("X-Frame-Options", "SAMEORIGIN")
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write(raw)
			return
		case "/assets/app.css", "/assets/app.js", "/assets/zip-browser.js":
			name := strings.TrimPrefix(path, "/assets/")
			raw, err := fs.ReadFile(s.webSub, name)
			if err != nil {
				http.NotFound(w, r)
				return
			}
			setSecHeaders(w)
			if strings.HasSuffix(name, ".css") {
				w.Header().Set("Content-Type", "text/css; charset=utf-8")
			} else {
				w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
			}
			_, _ = w.Write(raw)
			return
		}
		if strings.HasPrefix(path, "/textbook/") {
			code := strings.TrimPrefix(path, "/textbook/")
			if dec, err := url.PathUnescape(code); err == nil {
				code = dec
			}
			s.handleTextbook(w, code)
			return
		}
		raw, err := fs.ReadFile(s.webSub, "index.html")
		if err != nil {
			http.Error(w, "ui missing", http.StatusInternalServerError)
			return
		}
		setSecHeaders(w)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write(raw)
		return
	}

	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusBadRequest, "请求无效")
		return
	}
	ct := r.Header.Get("Content-Type")
	if !strings.HasPrefix(ct, "application/json") {
		writeJSON(w, http.StatusBadRequest, "请求无效")
		return
	}
	bodyBytes, err := io.ReadAll(io.LimitReader(r.Body, 70001))
	if err != nil || len(bodyBytes) > 70000 {
		writeJSON(w, http.StatusBadRequest, "请求无效")
		return
	}

	var b apiRequest
	if len(bytes.TrimSpace(bodyBytes)) > 0 {
		if err := json.Unmarshal(bodyBytes, &b); err != nil {
			writeJSON(w, http.StatusBadRequest, "请求无效")
			return
		}
	}

	op := strings.TrimPrefix(strings.TrimPrefix(path, "/"), "v3/")
	s.handleAPI(w, r, op, b)
	if b.ID != "" && op != "state" && op != "info" && op != "bank" && op != "courses" && op != "practice" {
		s.Hub.Notify(b.ID, op)
	}
}

func (s *Server) handleShortLink(w http.ResponseWriter, code string) {
	now := time.Now().UnixMilli()
	rows, err := s.Store.DB.Query(
		`SELECT id FROM lessons WHERE substr(replace(id,'-',''),3,10)=? AND ends>? LIMIT 2`,
		code, now,
	)
	if err != nil {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.WriteHeader(http.StatusGone)
		_, _ = w.Write([]byte("签到已结束或短地址无效，请重新扫码"))
		return
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	if len(ids) != 1 {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.WriteHeader(http.StatusGone)
		_, _ = w.Write([]byte("签到已结束或短地址无效，请重新扫码"))
		return
	}
	w.Header().Set("Location", "/?join="+ids[0])
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusFound)
}

func (s *Server) handleTextbook(w http.ResponseWriter, code string) {
	ch := s.Bank.FindChapter(code)
	tplBytes, err := fs.ReadFile(s.webSub, "textbook.html")
	if err != nil {
		http.Error(w, "template missing", http.StatusInternalServerError)
		return
	}
	tpl := string(tplBytes)
	tpl = strings.ReplaceAll(tpl, "{{CODE}}", html.EscapeString(ch.Code))
	tpl = strings.ReplaceAll(tpl, "{{TITLE}}", html.EscapeString(ch.Title))
	tpl = strings.ReplaceAll(tpl, "{{URL}}", html.EscapeString(ch.URL))
	setSecHeaders(w)
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = w.Write([]byte(tpl))
}

type apiRequest struct {
	Key        string             `json:"key"`
	ID         string             `json:"id"`
	Title      string             `json:"title"`
	Minutes    int                `json:"minutes"`
	Name       string             `json:"name"`
	Num        string             `json:"num"`
	Token      string             `json:"token"`
	Roster     []store.RosterItem `json:"roster"`
	Question   string             `json:"question"`
	Options    []string           `json:"options"`
	Correct    *int               `json:"correct"`
	Ref        int                `json:"ref"`
	Seconds    int                `json:"seconds"`
	UID        string             `json:"uid"`
	Choice     *int               `json:"choice"`
	Message    string             `json:"message"`
	Status     string             `json:"status"`
	Remark     string             `json:"remark"`
	Game       bool               `json:"game"`
	Index      int                `json:"index"`
	Total      int                `json:"total"`
	SlideTitle string             `json:"slideTitle"`
	Chapter    string             `json:"chapter"`
	Mode       string             `json:"mode"`
	Reason     string             `json:"reason"`
	Points     int                `json:"points"`
	Action     string             `json:"action"`
	Word       string             `json:"word"`
	ReplyTo    string             `json:"replyTo"`
	LanIP      string             `json:"lanIp"`
}

func isLocalTeacherRequest(r *http.Request, port int, teacherURL string) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	if host != "127.0.0.1" && host != "::1" {
		return false
	}
	expectedHost := fmt.Sprintf("127.0.0.1:%d", port)
	if r.Host != expectedHost {
		return false
	}
	if origin := r.Header.Get("Origin"); origin != "" && origin != teacherURL {
		return false
	}
	return true
}

func sanitizeRoster(raw []store.RosterItem) ([]store.RosterItem, error) {
	if len(raw) > 500 {
		return nil, fmt.Errorf("名单人数不能超过 500 人")
	}
	seen := make(map[string]bool, len(raw))
	clean := make([]store.RosterItem, 0, len(raw))
	for _, item := range raw {
		idNo := strings.ToUpper(strings.TrimSpace(item.Num))
		if !numRe.MatchString(idNo) || !validStr(item.Name, 32) || seen[idNo] {
			return nil, fmt.Errorf("名单存在重复学号或无效字段")
		}
		seen[idNo] = true
		major := strings.TrimSpace(item.Major)
		if major == "" || len([]rune(major)) > 64 {
			major = "未填写"
		}
		clean = append(clean, store.RosterItem{
			Num:   idNo,
			Name:  strings.TrimSpace(item.Name),
			Major: major,
		})
	}
	return clean, nil
}

func (s *Server) handleAPI(w http.ResponseWriter, r *http.Request, op string, b apiRequest) {
	now := time.Now().UnixMilli()
	num := strings.ToUpper(strings.TrimSpace(b.Num))

	if op == "practice" {
		ch := b.Chapter
		if ch == "" {
			ch = "ch01"
		}
		writeJSON(w, http.StatusOK, s.Bank.PracticeQuestions(ch))
		return
	}

	var owner string
	if uuidRe.MatchString(b.Key) {
		owner = store.HashDecimal(b.Key)
	}

	if op == "create" {
		if owner == "" {
			writeJSON(w, http.StatusForbidden, "需要教师凭据")
			return
		}
		if !validStr(b.Title, 50) || !isAllowedMinutes(b.Minutes) || len(b.Roster) > 500 {
			writeJSON(w, http.StatusBadRequest, "请检查课程名称、时长与名单人数")
			return
		}
		cleanRoster, err := sanitizeRoster(b.Roster)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, err.Error())
			return
		}
		rid := "cf-" + store.RandomUUID()
		rosterJSON, _ := json.Marshal(cleanRoster)
		tx, err := s.Store.DB.Begin()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, "创建失败")
			return
		}
		if _, err := tx.Exec(`INSERT INTO rooms(id,roster) VALUES(?,?)`, rid, string(rosterJSON)); err != nil {
			_ = tx.Rollback()
			writeJSON(w, http.StatusInternalServerError, "创建失败")
			return
		}
		if _, err := tx.Exec(`INSERT INTO lessons(id,owner,title,ends,started) VALUES(?,?,?,?,?)`, rid, owner, strings.TrimSpace(b.Title), now+int64(b.Minutes)*60000, now); err != nil {
			_ = tx.Rollback()
			writeJSON(w, http.StatusInternalServerError, "创建失败")
			return
		}
		if err := tx.Commit(); err != nil {
			writeJSON(w, http.StatusInternalServerError, "创建失败")
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"id": rid})
		return
	}

	if op == "courses" && owner != "" {
		rows, err := s.Store.DB.Query(`
			SELECT l.id, l.title, l.started, l.ends, COALESCE(r.finished, 0)
			FROM lessons l LEFT JOIN rooms r ON l.id = r.id
			WHERE l.owner = ? ORDER BY l.started DESC
		`, owner)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, "查询失败")
			return
		}
		defer rows.Close()
		out := make([]map[string]any, 0)
		for rows.Next() {
			var id, title string
			var started, ends int64
			var finished int
			if rows.Scan(&id, &title, &started, &ends, &finished) == nil {
				out = append(out, map[string]any{
					"id":       id,
					"title":    title,
					"started":  started,
					"ends":     ends,
					"finished": finished,
				})
			}
		}
		writeJSON(w, http.StatusOK, out)
		return
	}

	if b.ID == "" {
		writeJSON(w, http.StatusBadRequest, "请求无效")
		return
	}
	l, err := s.Store.GetLesson(b.ID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, "查询失败")
		return
	}
	if l == nil || (strings.HasPrefix(b.ID, "cf-") && !l.RoomID.Valid) {
		writeJSON(w, http.StatusNotFound, "课堂不存在")
		return
	}

	var people []store.RosterItem
	_ = json.Unmarshal([]byte(l.Roster), &people)
	teacher := owner != "" && owner == l.Owner
	info := map[string]any{
		"title":    l.Title,
		"ends":     l.Ends,
		"now":      now,
		"finished": l.Finished,
	}

	if op == "join" || op == "info" {
		if l.Ends <= now || l.Finished != 0 {
			writeJSON(w, http.StatusGone, "签到已结束")
			return
		}
		if op == "info" {
			writeJSON(w, http.StatusOK, info)
			return
		}
		if !validStr(b.Name, 32) || !numRe.MatchString(num) || !validStr(b.Token, 80) || len(b.Token) < 32 {
			writeJSON(w, http.StatusBadRequest, "请检查姓名和学号")
			return
		}
		if len(people) > 0 {
			found := false
			nameTrim := strings.TrimSpace(b.Name)
			for _, p := range people {
				if p.Num == num && p.Name == nameTrim {
					found = true
					break
				}
			}
			if !found {
				writeJSON(w, http.StatusForbidden, "与教师名单不符")
				return
			}
		}
		secret := store.HashDecimal(b.Token)
		stamp := time.Now().UnixMilli()
		tx, err := s.Store.DB.Begin()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, "签到失败")
			return
		}
		_, _ = tx.Exec(`
			INSERT OR IGNORE INTO tickets
			SELECT id, ?, ? FROM lessons
			WHERE id = ? AND ends > ? AND NOT EXISTS (SELECT 1 FROM marks WHERE id = ? AND num = ?)
		`, num, secret, b.ID, stamp, b.ID, num)
		res, err := tx.Exec(`
			INSERT OR IGNORE INTO marks
			SELECT id, ?, ?, ? FROM lessons WHERE id = ? AND ends > ?
		`, num, strings.TrimSpace(b.Name), now, b.ID, stamp)
		if err != nil {
			_ = tx.Rollback()
			writeJSON(w, http.StatusInternalServerError, "签到失败")
			return
		}
		affected, _ := res.RowsAffected()
		if err := tx.Commit(); err != nil {
			writeJSON(w, http.StatusInternalServerError, "签到失败")
			return
		}
		if affected == 0 {
			writeJSON(w, http.StatusConflict, "该学号已签到，请用原设备进入")
			return
		}
		writeJSON(w, http.StatusOK, map[string]int64{"ts": now})
		return
	}

	student := false
	if !teacher && numRe.MatchString(num) && validStr(b.Token, 80) {
		var one int
		err := s.Store.DB.QueryRow(
			`SELECT 1 FROM tickets WHERE id = ? AND num = ? AND secret = ?`,
			b.ID, num, store.HashDecimal(b.Token),
		).Scan(&one)
		student = err == nil && one == 1
	}
	if !teacher && !student {
		writeJSON(w, http.StatusForbidden, "请用原设备或管理链接进入")
		return
	}

	if teacher && op == "bank" {
		writeJSON(w, http.StatusOK, s.Bank)
		return
	}
	if teacher && op == "store" && isLocalTeacherRequest(r, s.Port, s.TeacherURL) {
		msg, code := s.Archive.Handle(b.ID, b.Mode)
		writeJSON(w, code, msg)
		return
	}
	if teacher && op == "tunnel" {
		if !isLocalTeacherRequest(r, s.Port, s.TeacherURL) {
			writeJSON(w, http.StatusForbidden, "仅本机教师可控制公网穿透")
			return
		}
		switch b.Action {
		case "start":
			err := s.Tunnel.Start(s.TeacherURL, func() {
				s.Hub.Notify(b.ID, "tunnel")
			})
			if err != nil {
				writeJSON(w, http.StatusBadRequest, err.Error())
				return
			}
			writeJSON(w, http.StatusOK, s.Tunnel.Status())
			return
		case "stop":
			s.Tunnel.Stop()
			s.Hub.Notify(b.ID, "tunnel")
			writeJSON(w, http.StatusOK, s.Tunnel.Status())
			return
		default:
			writeJSON(w, http.StatusOK, s.Tunnel.Status())
			return
		}
	}
	if op == "slides" && teacher && now > l.Ends && l.Finished == 0 {
		_, _ = s.Store.DB.Exec(`UPDATE lessons SET ends = ? WHERE id = ?`, now+300000, b.ID)
		writeJSON(w, http.StatusOK, true)
		return
	}
	if op != "state" && l.Finished != 0 {
		writeJSON(w, http.StatusGone, "课堂已结束")
		return
	}

	switch op {
	case "roster":
		if !teacher {
			writeJSON(w, http.StatusForbidden, "仅教师可以导入名单")
			return
		}
		if l.Finished != 0 {
			writeJSON(w, http.StatusGone, "课堂已结束，无法修改名单")
			return
		}
		clean, err := sanitizeRoster(b.Roster)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, err.Error())
			return
		}
		rosterJSON, _ := json.Marshal(clean)
		if _, err := s.Store.DB.Exec(
			`INSERT INTO rooms(id,roster) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET roster=excluded.roster`,
			b.ID, string(rosterJSON),
		); err != nil {
			writeJSON(w, http.StatusInternalServerError, "名单保存失败")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "count": len(clean)})
		return
	case "slide":
		if !teacher {
			writeJSON(w, http.StatusForbidden, "仅教师可以同步课件")
			return
		}
		if b.Index < 1 || b.Index > 999 || b.Total < 1 || b.Total > 999 {
			writeJSON(w, http.StatusBadRequest, "请求无效")
			return
		}
		st := ""
		if validStr(b.SlideTitle, 80) {
			st = strings.TrimSpace(b.SlideTitle)
		}
		_, _ = s.Store.AddEvent(b.ID, "slide", map[string]any{"index": b.Index, "total": b.Total, "title": st}, "", "", now)
		writeJSON(w, http.StatusOK, true)
		return
	case "pauseChat", "resumeChat":
		if !teacher {
			writeJSON(w, http.StatusForbidden, "仅教师可以管理弹幕")
			return
		}
		_, _ = s.Store.AddEvent(b.ID, "chatGate", op == "pauseChat", "", "", now)
		writeJSON(w, http.StatusOK, true)
		return
	case "hideChat":
		if !teacher {
			writeJSON(w, http.StatusForbidden, "仅教师可以管理弹幕")
			return
		}
		if !validStr(b.UID, 64) {
			writeJSON(w, http.StatusNotFound, "找不到弹幕")
			return
		}
		var one int
		if s.Store.DB.QueryRow(`SELECT 1 FROM events WHERE id=? AND kind='chat' AND uid=?`, b.ID, b.UID).Scan(&one) != nil {
			writeJSON(w, http.StatusNotFound, "找不到弹幕")
			return
		}
		_, _ = s.Store.AddEvent(b.ID, "hiddenChat", true, "", b.UID, now)
		writeJSON(w, http.StatusOK, true)
		return
	case "pinChat":
		if !teacher {
			writeJSON(w, http.StatusForbidden, "仅教师可以管理弹幕")
			return
		}
		if !validStr(b.UID, 64) {
			writeJSON(w, http.StatusBadRequest, "请求无效")
			return
		}
		var one int
		if s.Store.DB.QueryRow(`SELECT 1 FROM events WHERE id=? AND kind='chat' AND uid=?`, b.ID, b.UID).Scan(&one) != nil {
			writeJSON(w, http.StatusNotFound, "找不到弹幕")
			return
		}
		var cur string
		_ = s.Store.DB.QueryRow(`SELECT val FROM events WHERE id=? AND kind='pinnedChat' AND uid=? ORDER BY rowid DESC LIMIT 1`, b.ID, b.UID).Scan(&cur)
		nextVal := cur != "true"
		_, _ = s.Store.DB.Exec(`DELETE FROM events WHERE id=? AND kind='pinnedChat' AND uid=?`, b.ID, b.UID)
		if nextVal {
			_, _ = s.Store.AddEvent(b.ID, "pinnedChat", true, "", b.UID, now)
		}
		writeJSON(w, http.StatusOK, nextVal)
		return
	case "clearChat":
		if !teacher {
			writeJSON(w, http.StatusForbidden, "仅教师可以管理弹幕")
			return
		}
		rowsChat, err := s.Store.DB.Query(`SELECT uid FROM events WHERE id=? AND kind='chat'`, b.ID)
		if err == nil {
			var uids []string
			for rowsChat.Next() {
				var u string
				if rowsChat.Scan(&u) == nil {
					uids = append(uids, u)
				}
			}
			rowsChat.Close()
			for _, u := range uids {
				_, _ = s.Store.AddEvent(b.ID, "hiddenChat", true, "", u, now)
			}
		}
		writeJSON(w, http.StatusOK, true)
		return
	case "muteWord", "unmuteWord":
		if !teacher {
			writeJSON(w, http.StatusForbidden, "仅教师可以管理弹幕")
			return
		}
		wTrim := strings.TrimSpace(b.Word)
		if !validStr(wTrim, 30) {
			writeJSON(w, http.StatusBadRequest, "请输入 1 至 30 字关键词")
			return
		}
		if op == "muteWord" {
			_, _ = s.Store.AddEvent(b.ID, "muteWord", true, "", strings.ToLower(wTrim), now)
		} else {
			_, _ = s.Store.DB.Exec(`DELETE FROM events WHERE id=? AND kind='muteWord' AND uid=?`, b.ID, strings.ToLower(wTrim))
		}
		writeJSON(w, http.StatusOK, true)
		return
	case "chat":
		if !validStr(b.Message, 160) {
			writeJSON(w, http.StatusBadRequest, "请求无效")
			return
		}
		var gate string
		_ = s.Store.DB.QueryRow(`SELECT val FROM events WHERE id=? AND kind='chatGate' ORDER BY rowid DESC LIMIT 1`, b.ID).Scan(&gate)
		if gate == "true" {
			writeJSON(w, http.StatusForbidden, "教师已暂停弹幕")
			return
		}
		msgTrim := strings.TrimSpace(b.Message)
		if !teacher {
			mRows, err := s.Store.DB.Query(`SELECT uid FROM events WHERE id=? AND kind='muteWord'`, b.ID)
			if err == nil {
				msgLow := strings.ToLower(msgTrim)
				var blocked bool
				for mRows.Next() {
					var mw string
					if mRows.Scan(&mw) == nil && mw != "" && strings.Contains(msgLow, mw) {
						blocked = true
						break
					}
				}
				mRows.Close()
				if blocked {
					writeJSON(w, http.StatusBadRequest, "内容包含教师设置的课堂屏蔽词")
					return
				}
			}
		}
		who := num
		if teacher {
			who = ""
		}
		var one int
		if s.Store.DB.QueryRow(`SELECT 1 FROM events WHERE id=? AND kind='chat' AND num=? AND ts>?`, b.ID, who, now-2000).Scan(&one) == nil {
			writeJSON(w, http.StatusBadRequest, "请稍后再发")
			return
		}
		_, _ = s.Store.AddEvent(b.ID, "chat", msgTrim, who, "", now)
		writeJSON(w, http.StatusOK, true)
		return
	case "praise":
		if !teacher {
			writeJSON(w, http.StatusForbidden, "仅教师可以表扬学生")
			return
		}
		if !numRe.MatchString(num) {
			writeJSON(w, http.StatusBadRequest, "请选择有效学号")
			return
		}
		pts := b.Points
		if pts < 1 || pts > 5 {
			pts = 1
		}
		reason := strings.TrimSpace(b.Reason)
		if reason == "" {
			reason = "课堂积极互动"
		}
		if rs := []rune(reason); len(rs) > 60 {
			reason = string(rs[:60])
		}
		_, _ = s.Store.AddEvent(b.ID, "praise", map[string]any{
			"reason": reason,
			"points": pts,
		}, num, "", now)
		writeJSON(w, http.StatusOK, true)
		return
	case "comment":
		if !validStr(b.Message, 500) {
			writeJSON(w, http.StatusBadRequest, "评论内容需在 1 至 500 字以内")
			return
		}
		who := num
		if teacher {
			who = ""
		}
		var one int
		if s.Store.DB.QueryRow(`SELECT 1 FROM events WHERE id=? AND kind='comment' AND num=? AND ts>?`, b.ID, who, now-2000).Scan(&one) == nil {
			writeJSON(w, http.StatusBadRequest, "评论发送太快，请稍后再试")
			return
		}
		replyTo := ""
		if validStr(b.ReplyTo, 64) {
			replyTo = strings.TrimSpace(b.ReplyTo)
		}
		_, _ = s.Store.AddEvent(b.ID, "comment", map[string]any{
			"text":    strings.TrimSpace(b.Message),
			"replyTo": replyTo,
		}, who, "", now)
		writeJSON(w, http.StatusOK, true)
		return
	case "hideComment":
		if !teacher || !validStr(b.UID, 64) {
			writeJSON(w, http.StatusForbidden, "仅教师可以管理评论")
			return
		}
		_, _ = s.Store.AddEvent(b.ID, "hiddenComment", true, "", b.UID, now)
		writeJSON(w, http.StatusOK, true)
		return
	case "pinComment":
		if !teacher || !validStr(b.UID, 64) {
			writeJSON(w, http.StatusForbidden, "仅教师可以置顶评论")
			return
		}
		var cur string
		_ = s.Store.DB.QueryRow(`SELECT val FROM events WHERE id=? AND kind='pinnedComment' AND uid=? LIMIT 1`, b.ID, b.UID).Scan(&cur)
		_, _ = s.Store.DB.Exec(`DELETE FROM events WHERE id=? AND kind='pinnedComment' AND uid=?`, b.ID, b.UID)
		if cur != "true" {
			_, _ = s.Store.AddEvent(b.ID, "pinnedComment", true, "", b.UID, now)
		}
		writeJSON(w, http.StatusOK, cur != "true")
		return
	case "close":
		if !teacher {
			writeJSON(w, http.StatusBadRequest, "请求无效")
			return
		}
		_, _ = s.Store.DB.Exec(`UPDATE lessons SET ends = min(ends, ?) WHERE id = ?`, now, b.ID)
		writeJSON(w, http.StatusOK, true)
		return
	case "finish":
		if !teacher {
			writeJSON(w, http.StatusBadRequest, "请求无效")
			return
		}
		_, _ = s.Store.DB.Exec(`UPDATE lessons SET ends = min(ends, ?) WHERE id = ?`, now, b.ID)
		_, _ = s.Store.DB.Exec(`INSERT INTO rooms VALUES(?,'[]',1) ON CONFLICT(id) DO UPDATE SET finished=1`, b.ID)
		writeJSON(w, http.StatusOK, true)
		return
	}

	es, err := s.Store.ListEvents(b.ID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, "读取失败")
		return
	}

	type quizParsed struct {
		UID      string
		Question string
		Options  []string
		Correct  int
		Ref      int
		Explain  string
		Deadline int64
	}
	var questions []quizParsed
	stopped := make(map[string]bool)
	hidden := make(map[string]bool)
	pinnedChats := make(map[string]bool)
	hiddenComments := make(map[string]bool)
	pinnedComments := make(map[string]bool)
	doneHands := make(map[string]bool)
	buzzStopped := make(map[string]bool)
	mutedWordsMap := make(map[string]bool)
	statusMap := make(map[string]string)
	remarkMap := make(map[string]string)
	votesMap := make(map[string]int)
	chatPaused := false

	type buzzRoundParsed struct {
		UID   string
		Title string
		TS    int64
	}
	var lastBuzz *buzzRoundParsed

	for _, e := range es {
		switch e.Kind {
		case "quiz":
			var q struct {
				Question string   `json:"question"`
				Options  []string `json:"options"`
				Correct  int      `json:"correct"`
				Ref      int      `json:"ref"`
				Explain  string   `json:"explain"`
				Deadline int64    `json:"deadline"`
			}
			if json.Unmarshal(e.Val, &q) == nil {
				questions = append(questions, quizParsed{
					UID: e.UID, Question: q.Question, Options: q.Options,
					Correct: q.Correct, Ref: q.Ref, Explain: q.Explain, Deadline: q.Deadline,
				})
			}
		case "stop":
			stopped[e.UID] = true
		case "hiddenChat":
			hidden[e.UID] = true
		case "pinnedChat":
			pinnedChats[e.UID] = true
		case "hiddenComment":
			hiddenComments[e.UID] = true
		case "pinnedComment":
			pinnedComments[e.UID] = true
		case "muteWord":
			if e.UID != "" {
				mutedWordsMap[e.UID] = true
			}
		case "done":
			doneHands[e.UID] = true
		case "buzzRound":
			var br struct {
				Title string `json:"title"`
			}
			_ = json.Unmarshal(e.Val, &br)
			lastBuzz = &buzzRoundParsed{UID: e.UID, Title: br.Title, TS: e.TS}
		case "buzzStop":
			buzzStopped[e.UID] = true
		case "status":
			var v string
			if json.Unmarshal(e.Val, &v) == nil {
				statusMap[e.Num] = v
			}
		case "remark":
			var v string
			if json.Unmarshal(e.Val, &v) == nil {
				remarkMap[e.Num] = v
			}
		case "pulse":
			var v int
			if json.Unmarshal(e.Val, &v) == nil {
				votesMap[e.Num] = v
			}
		case "chatGate":
			var v bool
			if json.Unmarshal(e.Val, &v) == nil {
				chatPaused = v
			}
		}
	}

	var hands []map[string]any
	hasHandByNum := make(map[string]bool)
	handUIDSet := make(map[string]bool)
	for _, e := range es {
		if e.Kind == "hand" && !doneHands[e.UID] {
			hands = append(hands, map[string]any{"uid": e.UID, "num": e.Num, "ts": e.TS})
			hasHandByNum[e.Num] = true
			handUIDSet[e.UID] = true
		}
	}
	if hands == nil {
		hands = []map[string]any{}
	}

	var lastQuiz *quizParsed
	quizOpen := false
	if len(questions) > 0 {
		lastQuiz = &questions[len(questions)-1]
		quizOpen = (lastQuiz.Deadline == 0 || lastQuiz.Deadline > now) && l.Finished == 0 && !stopped[lastQuiz.UID]
	}

	switch op {
	case "pulse":
		if !student || b.Choice == nil || (*b.Choice < 0 || *b.Choice > 2) {
			writeJSON(w, http.StatusBadRequest, "请求无效")
			return
		}
		_, _ = s.Store.AddEvent(b.ID, "pulse", *b.Choice, num, "", now)
		writeJSON(w, http.StatusOK, true)
		return
	case "hand":
		if !student {
			writeJSON(w, http.StatusBadRequest, "请求无效")
			return
		}
		if !hasHandByNum[num] {
			_, _ = s.Store.AddEvent(b.ID, "hand", true, num, "", now)
		}
		writeJSON(w, http.StatusOK, true)
		return
	case "done":
		if !teacher || !handUIDSet[b.UID] {
			writeJSON(w, http.StatusBadRequest, "请求无效")
			return
		}
		_, _ = s.Store.AddEvent(b.ID, "done", true, "", b.UID, now)
		writeJSON(w, http.StatusOK, true)
		return
	case "likeComment":
		if !validStr(b.UID, 64) {
			writeJSON(w, http.StatusBadRequest, "请求无效")
			return
		}
		actor := num
		if teacher {
			actor = "teacher"
		}
		var exists int
		if s.Store.DB.QueryRow(`SELECT 1 FROM events WHERE id=? AND kind='commentLike' AND uid=? AND num=?`, b.ID, b.UID, actor).Scan(&exists) == nil {
			_, _ = s.Store.DB.Exec(`DELETE FROM events WHERE id=? AND kind='commentLike' AND uid=? AND num=?`, b.ID, b.UID, actor)
			writeJSON(w, http.StatusOK, false)
			return
		}
		_, _ = s.Store.AddEvent(b.ID, "commentLike", true, actor, b.UID, now)
		writeJSON(w, http.StatusOK, true)
		return
	case "timer":
		if !teacher {
			writeJSON(w, http.StatusForbidden, "仅教师可以控制课堂计时器")
			return
		}
		if b.Action == "stop" {
			_, _ = s.Store.AddEvent(b.ID, "timer", map[string]any{"ends": 0, "label": ""}, "", "", now)
			writeJSON(w, http.StatusOK, true)
			return
		}
		sec := b.Seconds
		if sec < 10 || sec > 3600 {
			sec = 180
		}
		label := strings.TrimSpace(b.Title)
		if label == "" {
			label = "分组讨论倒计时"
		}
		_, _ = s.Store.AddEvent(b.ID, "timer", map[string]any{"ends": now + int64(sec)*1000, "label": label}, "", "", now)
		writeJSON(w, http.StatusOK, true)
		return
	case "buzz":
		switch b.Action {
		case "start":
			if !teacher {
				writeJSON(w, http.StatusForbidden, "仅教师可以发起抢答")
				return
			}
			if lastBuzz != nil && !buzzStopped[lastBuzz.UID] {
				_, _ = s.Store.AddEvent(b.ID, "buzzStop", true, "", lastBuzz.UID, now)
			}
			title := strings.TrimSpace(b.Title)
			if title == "" {
				title = "课堂限时抢答"
			}
			if rs := []rune(title); len(rs) > 80 {
				title = string(rs[:80])
			}
			_, _ = s.Store.AddEvent(b.ID, "buzzRound", map[string]any{"title": title}, "", "", now)
			writeJSON(w, http.StatusOK, true)
			return
		case "stop":
			if !teacher {
				writeJSON(w, http.StatusForbidden, "仅教师可以结束抢答")
				return
			}
			if lastBuzz != nil && !buzzStopped[lastBuzz.UID] {
				_, _ = s.Store.AddEvent(b.ID, "buzzStop", true, "", lastBuzz.UID, now)
			}
			writeJSON(w, http.StatusOK, true)
			return
		case "grab":
			if !student {
				writeJSON(w, http.StatusBadRequest, "仅学生可参与抢答")
				return
			}
			if lastBuzz == nil || buzzStopped[lastBuzz.UID] || l.Finished != 0 {
				writeJSON(w, http.StatusBadRequest, "当前没有进行中的抢答")
				return
			}
			n, _ := s.Store.AddEvent(b.ID, "buzz", true, num, lastBuzz.UID, now)
			if n == 0 {
				writeJSON(w, http.StatusConflict, "本轮你已抢答过")
				return
			}
			writeJSON(w, http.StatusOK, true)
			return
		default:
			writeJSON(w, http.StatusBadRequest, "无效的抢答操作")
			return
		}
	case "status":
		if !teacher || !isAllowedStatus(b.Status) || !numRe.MatchString(num) {
			writeJSON(w, http.StatusBadRequest, "请求无效")
			return
		}
		_, _ = s.Store.AddEvent(b.ID, "status", b.Status, num, "", now)
		writeJSON(w, http.StatusOK, true)
		return
	case "remark":
		if !teacher || !numRe.MatchString(num) {
			writeJSON(w, http.StatusBadRequest, "请求无效")
			return
		}
		rm := strings.TrimSpace(b.Remark)
		rs := []rune(rm)
		if len(rs) > 100 {
			rm = string(rs[:100])
		}
		_, _ = s.Store.AddEvent(b.ID, "remark", rm, num, "", now)
		writeJSON(w, http.StatusOK, true)
		return
	case "answer":
		if !student {
			writeJSON(w, http.StatusBadRequest, "请求无效")
			return
		}
		if !quizOpen || lastQuiz == nil || b.UID != lastQuiz.UID || b.Choice == nil || *b.Choice < 0 || *b.Choice >= len(lastQuiz.Options) {
			writeJSON(w, http.StatusBadRequest, "题目已关闭或选项无效")
			return
		}
		n, _ := s.Store.AddEvent(b.ID, "answer", *b.Choice, num, b.UID, now)
		if n == 0 {
			writeJSON(w, http.StatusConflict, "已作答")
			return
		}
		writeJSON(w, http.StatusOK, true)
		return
	case "quiz":
		if !teacher {
			writeJSON(w, http.StatusBadRequest, "请求无效")
			return
		}
		if quizOpen || !validStr(b.Question, 300) || len(b.Options) < 2 || len(b.Options) > 6 || b.Correct == nil || *b.Correct < 0 || *b.Correct >= len(b.Options) {
			writeJSON(w, http.StatusBadRequest, "请先收题，并填写 2 至 6 个不同选项和正确答案")
			return
		}
		seenOpt := make(map[string]bool)
		for _, o := range b.Options {
			if !validStr(o, 100) || seenOpt[o] {
				writeJSON(w, http.StatusBadRequest, "请先收题，并填写 2 至 6 个不同选项和正确答案")
				return
			}
			seenOpt[o] = true
		}
		var deadline int64
		if b.Seconds == 30 || b.Seconds == 60 {
			deadline = now + int64(b.Seconds)*1000
		}
		qv := map[string]any{
			"question": b.Question,
			"options":  b.Options,
			"correct":  *b.Correct,
			"deadline": deadline,
		}
		if ref := s.Bank.MatchRef(b.Ref, b.Question, *b.Correct, b.Options); ref != nil {
			qv["ref"] = ref.ID
			qv["explain"] = ref.Explain
		}
		_, _ = s.Store.AddEvent(b.ID, "quiz", qv, "", "", now)
		writeJSON(w, http.StatusOK, true)
		return
	case "stop":
		if !teacher || !quizOpen || lastQuiz == nil || lastQuiz.UID != b.UID {
			writeJSON(w, http.StatusBadRequest, "请求无效")
			return
		}
		_, _ = s.Store.AddEvent(b.ID, "stop", true, "", b.UID, now)
		writeJSON(w, http.StatusOK, true)
		return
	}

	var rows []store.MarkRow
	if teacher {
		rows, _ = s.Store.ListMarks(b.ID)
		for i := range rows {
			if st, ok := statusMap[rows[i].Num]; ok {
				rows[i].Status = st
			} else {
				rows[i].Status = "正常"
			}
			rows[i].Remark = remarkMap[rows[i].Num]
		}
	}
	if rows == nil {
		rows = []store.MarkRow{}
	}
	for i := range people {
		people[i].Status = statusMap[people[i].Num]
		people[i].Remark = remarkMap[people[i].Num]
	}

	var calls []map[string]any
	callCount := make(map[string]int)
	var lastCallNum string
	var lastCallTask string
	var lastCallTS int64
	for _, e := range es {
		if e.Kind == "call" {
			var cv map[string]any
			_ = json.Unmarshal(e.Val, &cv)
			calls = append(calls, map[string]any{
				"kind": "call", "uid": e.UID, "num": e.Num, "ts": e.TS, "val": cv,
			})
			callCount[e.Num]++
			lastCallNum = e.Num
			lastCallTS = e.TS
			if t, ok := cv["task"].(string); ok {
				lastCallTask = t
			}
		}
	}
	if calls == nil {
		calls = []map[string]any{}
	}

	if teacher && op == "call" {
		var eligible []store.MarkRow
		for _, r := range rows {
			if r.Status != "请假" && r.Status != "缺勤" {
				eligible = append(eligible, r)
			}
		}
		if len(eligible) == 0 {
			writeJSON(w, http.StatusBadRequest, "暂无可点名学生")
			return
		}
		minCount := callCount[eligible[0].Num]
		for _, r := range eligible[1:] {
			if callCount[r.Num] < minCount {
				minCount = callCount[r.Num]
			}
		}
		var pool []string
		for _, r := range eligible {
			if callCount[r.Num] == minCount {
				pool = append(pool, r.Num)
			}
		}
		sort.Strings(pool)
		seed := store.RandomSeed()
		idx := int(store.Mulberry32(seed) * float64(len(pool)))
		if idx >= len(pool) {
			idx = len(pool) - 1
		}
		chosen := pool[idx]
		tasks := []string{
			"真心话 · 最想改进的课堂环节是什么？",
			"大冒险 · 用三个关键词概括今天的内容",
			"真心话 · 最容易混淆的概念是什么？",
			"大冒险 · 用一个生活场景解释系统边界",
		}
		task := ""
		if b.Game {
			task = tasks[int(seed)%len(tasks)]
		}
		_, _ = s.Store.AddEvent(b.ID, "call", map[string]any{
			"seed":      seed,
			"pool":      pool,
			"algorithm": "Mulberry32",
			"task":      task,
		}, chosen, "", now)
		writeJSON(w, http.StatusOK, true)
		return
	}

	if op != "state" {
		writeJSON(w, http.StatusBadRequest, "请求无效")
		return
	}

	quizzesOut := make([]map[string]any, 0, len(questions))
	for _, q := range questions {
		closed := !quizOpen || lastQuiz == nil || q.UID != lastQuiz.UID
		item := map[string]any{
			"uid":      q.UID,
			"question": q.Question,
			"deadline": q.Deadline,
			"options":  q.Options,
			"closed":   closed,
			"correct":  nil,
		}
		if q.Ref > 0 {
			item["ref"] = q.Ref
		}
		if teacher || closed {
			item["correct"] = q.Correct
			if q.Explain != "" {
				item["explain"] = q.Explain
			}
		}
		if teacher {
			answers := make([]map[string]any, 0)
			for _, e := range es {
				if e.Kind == "answer" && e.UID == q.UID {
					var c int
					_ = json.Unmarshal(e.Val, &c)
					answers = append(answers, map[string]any{"num": e.Num, "choice": c, "ts": e.TS})
				}
			}
			item["answers"] = answers
		} else {
			for _, e := range es {
				if e.Kind == "answer" && e.UID == q.UID && e.Num == num {
					var c int
					_ = json.Unmarshal(e.Val, &c)
					item["mine"] = c
					break
				}
			}
		}
		quizzesOut = append(quizzesOut, item)
	}

	nameByNum := make(map[string]string, len(rows))
	for _, r := range rows {
		nameByNum[r.Num] = r.Name
	}
	if !teacher {
		if marksAll, err := s.Store.ListMarks(b.ID); err == nil {
			for _, m := range marksAll {
				nameByNum[m.Num] = m.Name
			}
		}
	}
	for _, p := range people {
		if _, ok := nameByNum[p.Num]; !ok {
			nameByNum[p.Num] = p.Name
		}
	}

	var visibleChats []store.EventRow
	chatFreq := make(map[string]int)
	for _, e := range es {
		if e.Kind == "chat" && !hidden[e.UID] {
			visibleChats = append(visibleChats, e)
			var txt string
			if json.Unmarshal(e.Val, &txt) == nil {
				t := strings.TrimSpace(txt)
				if t != "" {
					chatFreq[t]++
				}
			}
		}
	}
	chatHighlights := make([]map[string]any, 0)
	for txt, cnt := range chatFreq {
		if cnt >= 3 {
			chatHighlights = append(chatHighlights, map[string]any{"text": txt, "count": cnt})
		}
	}
	sort.Slice(chatHighlights, func(i, j int) bool {
		ci, cj := chatHighlights[i]["count"].(int), chatHighlights[j]["count"].(int)
		if ci != cj {
			return ci > cj
		}
		return chatHighlights[i]["text"].(string) < chatHighlights[j]["text"].(string)
	})

	if len(visibleChats) > 80 {
		visibleChats = visibleChats[len(visibleChats)-80:]
	}
	chatOut := make([]map[string]any, 0, len(visibleChats))
	for _, e := range visibleChats {
		var txt string
		_ = json.Unmarshal(e.Val, &txt)
		by := "同学"
		if e.Num == "" {
			by = "教师"
		} else if teacher {
			if nm, ok := nameByNum[e.Num]; ok && nm != "" {
				by = nm
			} else {
				by = e.Num
			}
		} else if e.Num == num {
			by = "我"
		}
		item := map[string]any{
			"text":   txt,
			"uid":    e.UID,
			"ts":     e.TS,
			"by":     by,
			"pinned": pinnedChats[e.UID],
			"freq":   chatFreq[strings.TrimSpace(txt)],
		}
		if teacher && e.Num != "" {
			item["num"] = e.Num
		}
		chatOut = append(chatOut, item)
	}

	// Comments & Likes (讨论区与点赞热度)
	commentLikes := make(map[string]int)
	myLikedComments := make(map[string]bool)
	actorKey := num
	if teacher {
		actorKey = "teacher"
	}
	for _, e := range es {
		if e.Kind == "commentLike" {
			commentLikes[e.UID]++
			if e.Num == actorKey {
				myLikedComments[e.UID] = true
			}
		}
	}
	commentsOut := make([]map[string]any, 0)
	for _, e := range es {
		if e.Kind != "comment" || hiddenComments[e.UID] {
			continue
		}
		var cv struct {
			Text    string `json:"text"`
			ReplyTo string `json:"replyTo"`
		}
		if json.Unmarshal(e.Val, &cv) != nil {
			continue
		}
		by := "同学"
		if e.Num == "" {
			by = "教师"
		} else if nm, ok := nameByNum[e.Num]; ok && nm != "" {
			by = nm
		}
		cItem := map[string]any{
			"uid":       e.UID,
			"text":      cv.Text,
			"replyTo":   cv.ReplyTo,
			"ts":        e.TS,
			"by":        by,
			"pinned":    pinnedComments[e.UID],
			"likes":     commentLikes[e.UID],
			"likedByMe": myLikedComments[e.UID],
			"isMine":    e.Num != "" && e.Num == num,
		}
		if teacher && e.Num != "" {
			cItem["num"] = e.Num
		}
		commentsOut = append(commentsOut, cItem)
	}

	// Classroom Timer (讨论倒计时)
	var timerOut any = nil
	for i := len(es) - 1; i >= 0; i-- {
		if es[i].Kind == "timer" {
			var tv struct {
				Ends  int64  `json:"ends"`
				Label string `json:"label"`
			}
			if json.Unmarshal(es[i].Val, &tv) == nil && tv.Ends > now {
				timerOut = map[string]any{"ends": tv.Ends, "label": tv.Label}
			}
			break
		}
	}

	// Buzz (抢答)
	var buzzOut map[string]any
	if lastBuzz != nil {
		winners := make([]map[string]any, 0)
		rank := 0
		myGrabbed := false
		for _, e := range es {
			if e.Kind == "buzz" && e.UID == lastBuzz.UID {
				rank++
				nm := nameByNum[e.Num]
				if nm == "" {
					nm = "同学"
				}
				wItem := map[string]any{
					"rank": rank,
					"name": nm,
					"ts":   e.TS,
				}
				if teacher || e.Num == num {
					wItem["num"] = e.Num
				}
				if e.Num == num {
					myGrabbed = true
				}
				winners = append(winners, wItem)
			}
		}
		buzzOut = map[string]any{
			"uid":       lastBuzz.UID,
			"title":     lastBuzz.Title,
			"open":      !buzzStopped[lastBuzz.UID] && l.Finished == 0,
			"ts":        lastBuzz.TS,
			"winners":   winners,
			"myGrabbed": myGrabbed,
		}
	}

	// Praises & Leaderboard (表扬与积分排行榜：答对题数 + 老师表扬)
	type scoreAgg struct {
		Num          string
		Name         string
		CorrectCount int
		PraiseCount  int
		PraisePoints int
	}
	scoreMap := make(map[string]*scoreAgg)
	ensureScore := func(sNum string) *scoreAgg {
		if sNum == "" {
			return nil
		}
		if agg, ok := scoreMap[sNum]; ok {
			return agg
		}
		nm := nameByNum[sNum]
		if nm == "" {
			nm = sNum
		}
		agg := &scoreAgg{Num: sNum, Name: nm}
		scoreMap[sNum] = agg
		return agg
	}
	for sNum := range nameByNum {
		ensureScore(sNum)
	}
	quizCorrectByUID := make(map[string]int)
	for _, q := range questions {
		closed := !quizOpen || lastQuiz == nil || q.UID != lastQuiz.UID
		if closed {
			quizCorrectByUID[q.UID] = q.Correct
		}
	}
	for _, e := range es {
		if e.Kind == "answer" && e.Num != "" {
			if corr, ok := quizCorrectByUID[e.UID]; ok {
				var c int
				if json.Unmarshal(e.Val, &c) == nil && c == corr {
					if agg := ensureScore(e.Num); agg != nil {
						agg.CorrectCount++
					}
				}
			}
		}
	}

	praisesOut := make([]map[string]any, 0)
	myPraises := make([]map[string]any, 0)
	for _, e := range es {
		if e.Kind != "praise" || e.Num == "" {
			continue
		}
		var pv struct {
			Reason string `json:"reason"`
			Points int    `json:"points"`
		}
		if json.Unmarshal(e.Val, &pv) != nil {
			continue
		}
		if pv.Points <= 0 {
			pv.Points = 1
		}
		if agg := ensureScore(e.Num); agg != nil {
			agg.PraiseCount++
			agg.PraisePoints += pv.Points
		}
		nm := nameByNum[e.Num]
		if nm == "" {
			nm = e.Num
		}
		pItem := map[string]any{
			"uid":    e.UID,
			"num":    e.Num,
			"name":   nm,
			"reason": pv.Reason,
			"points": pv.Points,
			"ts":     e.TS,
		}
		praisesOut = append(praisesOut, pItem)
		if !teacher && e.Num == num {
			myPraises = append(myPraises, pItem)
		}
	}

	lbList := make([]*scoreAgg, 0, len(scoreMap))
	for _, agg := range scoreMap {
		lbList = append(lbList, agg)
	}
	sort.Slice(lbList, func(i, j int) bool {
		si := lbList[i].CorrectCount + lbList[i].PraisePoints
		sj := lbList[j].CorrectCount + lbList[j].PraisePoints
		if si != sj {
			return si > sj
		}
		if lbList[i].CorrectCount != lbList[j].CorrectCount {
			return lbList[i].CorrectCount > lbList[j].CorrectCount
		}
		return lbList[i].Num < lbList[j].Num
	})
	leaderboard := make([]map[string]any, 0, len(lbList))
	myScore := 0
	for i, agg := range lbList {
		total := agg.CorrectCount + agg.PraisePoints
		if agg.Num == num {
			myScore = total
		}
		entry := map[string]any{
			"rank":         i + 1,
			"name":         agg.Name,
			"correctCount": agg.CorrectCount,
			"praiseCount":  agg.PraiseCount,
			"praisePoints": agg.PraisePoints,
			"totalScore":   total,
			"isMine":       agg.Num == num,
		}
		if teacher || agg.Num == num {
			entry["num"] = agg.Num
		}
		leaderboard = append(leaderboard, entry)
	}

	mutedWords := make([]string, 0, len(mutedWordsMap))
	for mw := range mutedWordsMap {
		mutedWords = append(mutedWords, mw)
	}
	sort.Strings(mutedWords)

	var slide any = nil
	for i := len(es) - 1; i >= 0; i-- {
		if es[i].Kind == "slide" {
			var sv map[string]any
			if json.Unmarshal(es[i].Val, &sv) == nil {
				slide = sv
			}
			break
		}
	}

	if !teacher {
		resp := map[string]any{
			"title":          l.Title,
			"ends":           l.Ends,
			"now":            now,
			"finished":       l.Finished,
			"chatPaused":     chatPaused,
			"chat":           chatOut,
			"chatHighlights": chatHighlights,
			"comments":       commentsOut,
			"timer":          timerOut,
			"buzz":           buzzOut,
			"leaderboard":    leaderboard,
			"myPraises":      myPraises,
			"myScore":        myScore,
			"quizzes":        quizzesOut,
			"slide":          slide,
			"raised":         hasHandByNum[num],
			"task":           "",
			"called":         int64(0),
		}
		if v, ok := votesMap[num]; ok {
			resp["vote"] = v
		}
		if lastCallNum == num {
			resp["task"] = lastCallTask
			resp["called"] = lastCallTS
		}
		writeJSON(w, http.StatusOK, resp)
		return
	}

	cutoff := now - 60000
	type alertAgg struct {
		Num   string
		Count int
		Texts map[string]int
	}
	alertsMap := make(map[string]*alertAgg)
	for _, e := range es {
		if e.Kind != "chat" || e.TS < cutoff {
			continue
		}
		var txt string
		_ = json.Unmarshal(e.Val, &txt)
		a, ok := alertsMap[e.Num]
		if !ok {
			a = &alertAgg{Num: e.Num, Texts: make(map[string]int)}
			alertsMap[e.Num] = a
		}
		a.Count++
		a.Texts[txt]++
	}
	chatAlerts := make([]map[string]any, 0)
	for _, a := range alertsMap {
		rep := 0
		for _, c := range a.Texts {
			if c > rep {
				rep = c
			}
		}
		if a.Count >= 5 || rep >= 2 {
			nm := "教师"
			if a.Num != "" {
				if v, ok := nameByNum[a.Num]; ok && v != "" {
					nm = v
				} else {
					nm = a.Num
				}
			}
			chatAlerts = append(chatAlerts, map[string]any{
				"num":      a.Num,
				"name":     nm,
				"count":    a.Count,
				"repeated": rep,
			})
		}
	}

	pulse := []int{0, 0, 0}
	for _, v := range votesMap {
		if v >= 0 && v <= 2 {
			pulse[v]++
		}
	}

	origin := s.lanOrigin(r, b.LanIP)
	lanCandidates := ListLANIPs()
	link := origin + "/?join=" + b.ID
	shortLink := link
	if strings.HasPrefix(origin, "http://") && strings.HasPrefix(b.ID, "cf-") {
		cleanID := strings.ReplaceAll(b.ID, "-", "")
		if len(cleanID) >= 12 {
			shortLink = origin + "/s/" + cleanID[2:12]
		}
	}
	roomCode := strings.TrimPrefix(b.ID, "cf-")
	if len(roomCode) > 8 {
		roomCode = roomCode[:8]
	}

	qrFlat := make([]int, 0)
	qrSize := 0
	if q, err := qrcode.New(link, qrcode.Medium); err == nil {
		bmp := q.Bitmap()
		qrSize = len(bmp)
		qrFlat = make([]int, 0, qrSize*qrSize)
		for _, row := range bmp {
			for _, cell := range row {
				if cell {
					qrFlat = append(qrFlat, 1)
				} else {
					qrFlat = append(qrFlat, 0)
				}
			}
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"title":          l.Title,
		"ends":           l.Ends,
		"now":            now,
		"finished":       l.Finished,
		"chatPaused":     chatPaused,
		"chat":           chatOut,
		"chatAlerts":     chatAlerts,
		"chatHighlights": chatHighlights,
		"mutedWords":     mutedWords,
		"comments":       commentsOut,
		"timer":          timerOut,
		"buzz":           buzzOut,
		"praises":        praisesOut,
		"leaderboard":    leaderboard,
		"lanCandidates":  lanCandidates,
		"tunnel":         s.Tunnel.Status(),
		"quizzes":        quizzesOut,
		"slide":          slide,
		"calls":          calls,
		"rows":           rows,
		"roster":         people,
		"local":          isLocalTeacherRequest(r, s.Port, s.TeacherURL),
		"roomCode":       roomCode,
		"hands":          hands,
		"pulse":          pulse,
		"link":           link,
		"shortLink":      shortLink,
		"qr":             qrFlat,
		"size":           qrSize,
		"started":        l.Started,
	})
}

// lanOrigin resolves the QR address at request time, supporting reverse proxy
// headers (X-Forwarded-Proto / X-Forwarded-Host) as well as Wi-Fi/hotspot switching.
func (s *Server) lanOrigin(r *http.Request, preferredIP string) string {
	if preferredIP != "" && preferredIP != "tunnel" {
		if ip, err := PickLANIP(preferredIP); err == nil && ip != "127.0.0.1" {
			return "http://" + net.JoinHostPort(ip, strconv.Itoa(s.Port))
		}
	}
	if s.Tunnel != nil {
		if tURL := s.Tunnel.PublicURL(); tURL != "" {
			return tURL
		}
	}
	if xfHost := strings.TrimSpace(strings.Split(r.Header.Get("X-Forwarded-Host"), ",")[0]); xfHost != "" {
		proto := strings.TrimSpace(strings.Split(r.Header.Get("X-Forwarded-Proto"), ",")[0])
		if proto != "https" {
			proto = "http"
		}
		return proto + "://" + xfHost
	}
	if host, _, err := net.SplitHostPort(r.Host); err == nil {
		ip := net.ParseIP(strings.Trim(host, "[]"))
		if ip != nil && ip.To4() != nil && !ip.IsLoopback() && !ip.IsUnspecified() && !ip.IsLinkLocalUnicast() {
			return "http://" + net.JoinHostPort(host, strconv.Itoa(s.Port))
		}
	}
	if ip, err := PickLANIP(""); err == nil && ip != "127.0.0.1" {
		return "http://" + net.JoinHostPort(ip, strconv.Itoa(s.Port))
	}
	if s.PublicOrigin != "" {
		return s.PublicOrigin
	}
	return "http://" + r.Host
}

type LANCandidate struct {
	Name string `json:"name"`
	IP   string `json:"ip"`
	sc   int
}

func collectLANIPs() []LANCandidate {
	ifaces, err := net.Interfaces()
	if err != nil {
		return nil
	}
	var cands []LANCandidate
	badName := regexp.MustCompile(`(?i)virtual|vmnet|docker|veth|vpn|tun|bridge|wsl|tailscale|bluetooth|蓝牙`)
	wifiName := regexp.MustCompile(`(?i)wi-?fi|wlan|无线|en0|wlp`)
	hotspotIP := regexp.MustCompile(`^(192\.168\.137\.|172\.20\.10\.)`)
	privIP := regexp.MustCompile(`^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)`)

	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, a := range addrs {
			ipNet, ok := a.(*net.IPNet)
			if !ok || ipNet.IP == nil {
				continue
			}
			v4 := ipNet.IP.To4()
			if v4 == nil || v4.IsLoopback() || v4.IsLinkLocalUnicast() || (v4[0] == 169 && v4[1] == 254) {
				continue
			}
			s := v4.String()
			sc := 0
			if badName.MatchString(iface.Name) {
				sc -= 80
			}
			if hotspotIP.MatchString(s) {
				sc += 60
			}
			if privIP.MatchString(s) {
				sc += 15
			}
			if wifiName.MatchString(iface.Name) {
				sc += 10
			}
			cands = append(cands, LANCandidate{Name: iface.Name, IP: s, sc: sc})
		}
	}
	sort.Slice(cands, func(i, j int) bool { return cands[i].sc > cands[j].sc })
	return cands
}

func ListLANIPs() []LANCandidate {
	cands := collectLANIPs()
	if cands == nil {
		return []LANCandidate{}
	}
	return cands
}

// PickLANIP selects the most likely physical LAN IPv4 address.
func PickLANIP(override string) (string, error) {
	cands := collectLANIPs()
	if override != "" {
		if override == "127.0.0.1" {
			return override, nil
		}
		for _, c := range cands {
			if c.IP == override {
				return override, nil
			}
		}
		return "", fmt.Errorf("该地址不属于本机网卡: %s", override)
	}
	if len(cands) > 0 {
		return cands[0].IP, nil
	}
	return "127.0.0.1", nil
}
