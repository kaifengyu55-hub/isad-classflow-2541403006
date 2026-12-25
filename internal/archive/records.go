package archive

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"classflow-go/internal/store"
)

type Pack struct {
	Path        string
	Local       map[string]string
	PublicFiles map[string]string
}

type quizVal struct {
	Question string   `json:"question"`
	Options  []string `json:"options"`
	Ref      int      `json:"ref,omitempty"`
	Deadline int64    `json:"deadline"`
	Correct  int      `json:"correct"`
}

type callVal struct {
	Seed      uint32   `json:"seed"`
	Pool      []string `json:"pool"`
	Algorithm string   `json:"algorithm"`
	Task      string   `json:"task"`
}

// cleanLongDigits mirrors /(?<![\d.])\d{8,12}(?![\d.])/g in Go RE2 (no lookaround).
func cleanLongDigits(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	n := len(s)
	i := 0
	for i < n {
		if s[i] >= '0' && s[i] <= '9' {
			start := i
			for i < n && s[i] >= '0' && s[i] <= '9' {
				i++
			}
			end := i
			length := end - start
			prevBad := start > 0 && ((s[start-1] >= '0' && s[start-1] <= '9') || s[start-1] == '.')
			nextBad := end < n && ((s[end] >= '0' && s[end] <= '9') || s[end] == '.')
			if length >= 8 && length <= 12 && !prevBad && !nextBad {
				b.WriteString("[数字]")
			} else {
				b.WriteString(s[start:end])
			}
			continue
		}
		b.WriteByte(s[i])
		i++
	}
	return b.String()
}

func maskNum(n string) string {
	if len(n) < 8 {
		return "****"
	}
	k := (len(n) - 4) / 2
	return n[:k] + "****" + n[k+4:]
}

func aliasHash(owner, id, num string) string {
	sum := sha256.Sum256([]byte(owner + id + num))
	return hex.EncodeToString(sum[:])[:12]
}

func BuildRecords(s *store.Store, id string) (*Pack, error) {
	l, err := s.GetLesson(id)
	if err != nil {
		return nil, err
	}
	if l == nil {
		return nil, errors.New("课堂不存在")
	}
	var people []store.RosterItem
	_ = json.Unmarshal([]byte(l.Roster), &people)
	marks, err := s.ListMarks(id)
	if err != nil {
		return nil, err
	}
	events, err := s.ListEvents(id)
	if err != nil {
		return nil, err
	}

	by := func(kind string) []store.EventRow {
		var out []store.EventRow
		for _, e := range events {
			if e.Kind == kind {
				out = append(out, e)
			}
		}
		return out
	}

	cst := time.FixedZone("CST", 8*3600)
	date := time.UnixMilli(l.Started).In(cst).Format("2006-01-02")
	shortID := strings.TrimPrefix(id, "cf-")
	if len(shortID) > 8 {
		shortID = shortID[:8]
	}
	dirPath := "classroom-data/" + date + "_" + shortID + "/"

	type person struct {
		Num   string
		Name  string
		Major string
	}
	var group []person
	if len(people) > 0 {
		for _, r := range people {
			major := r.Major
			if strings.TrimSpace(major) == "" {
				major = "未填写"
			}
			group = append(group, person{Num: r.Num, Name: r.Name, Major: major})
		}
	} else {
		for _, m := range marks {
			group = append(group, person{Num: m.Num, Name: m.Name, Major: "未填写"})
		}
	}

	clean := func(text string) string {
		t := text
		for _, p := range group {
			if p.Name != "" {
				t = strings.ReplaceAll(t, p.Name, "[姓名]")
			}
			if p.Num != "" {
				t = strings.ReplaceAll(t, p.Num, "[学号]")
			}
		}
		return cleanLongDigits(t)
	}

	markByNum := make(map[string]store.MarkRow, len(marks))
	for _, m := range marks {
		markByNum[m.Num] = m
	}
	latestStatus := make(map[string]string)
	for _, e := range by("status") {
		var v string
		if json.Unmarshal(e.Val, &v) == nil {
			latestStatus[e.Num] = v
		}
	}
	latestRemark := make(map[string]string)
	for _, e := range by("remark") {
		var v string
		if json.Unmarshal(e.Val, &v) == nil {
			latestRemark[e.Num] = v
		}
	}

	rosterOut := make([]map[string]any, 0, len(group))
	present := 0
	for _, r := range group {
		st, ok := latestStatus[r.Num]
		m, marked := markByNum[r.Num]
		if !ok {
			if marked {
				st = "正常"
			} else {
				st = "未签到"
			}
		}
		if st == "正常" {
			present++
		}
		item := map[string]any{
			"student": aliasHash(l.Owner, id, r.Num),
			"number":  maskNum(r.Num),
			"major":   clean(r.Major),
			"status":  st,
			"remark":  clean(latestRemark[r.Num]),
		}
		if marked {
			item["at"] = m.TS
		}
		rosterOut = append(rosterOut, item)
	}

	stopped := make(map[string]bool)
	for _, e := range by("stop") {
		stopped[e.UID] = true
	}
	now := time.Now().UnixMilli()

	questionsOut := make([]map[string]any, 0)
	correctMap := make(map[string]int)
	hasCorrect := make(map[string]bool)
	for _, e := range by("quiz") {
		var q quizVal
		if err := json.Unmarshal(e.Val, &q); err != nil {
			continue
		}
		opts := make([]string, len(q.Options))
		for i, o := range q.Options {
			opts[i] = clean(o)
		}
		item := map[string]any{
			"uid":      e.UID,
			"ts":       e.TS,
			"question": clean(q.Question),
			"options":  opts,
			"deadline": q.Deadline,
		}
		if q.Ref > 0 {
			item["ref"] = q.Ref
		}
		if l.Finished != 0 || stopped[e.UID] || (q.Deadline > 0 && now >= q.Deadline) {
			item["correct"] = q.Correct
			correctMap[e.UID] = q.Correct
			hasCorrect[e.UID] = true
		}
		questionsOut = append(questionsOut, item)
	}

	answersOut := make([]map[string]any, 0)
	correctCount := 0
	for _, e := range by("answer") {
		var choice int
		if err := json.Unmarshal(e.Val, &choice); err != nil {
			continue
		}
		if hasCorrect[e.UID] && correctMap[e.UID] == choice {
			correctCount++
		}
		answersOut = append(answersOut, map[string]any{
			"student": aliasHash(l.Owner, id, e.Num),
			"uid":     e.UID,
			"choice":  choice,
			"ts":      e.TS,
		})
	}

	danmakuOut := make([]map[string]any, 0)
	for _, e := range by("chat") {
		var msg string
		_ = json.Unmarshal(e.Val, &msg)
		who := "teacher"
		if e.Num != "" {
			who = aliasHash(l.Owner, id, e.Num)
		}
		danmakuOut = append(danmakuOut, map[string]any{
			"student": who,
			"ts":      e.TS,
			"text":    clean(msg),
		})
	}

	rollcallOut := make([]map[string]any, 0)
	for _, e := range by("call") {
		var c callVal
		if err := json.Unmarshal(e.Val, &c); err != nil {
			continue
		}
		poolAliases := make([]string, len(c.Pool))
		for i, n := range c.Pool {
			poolAliases[i] = aliasHash(l.Owner, id, n)
		}
		rollcallOut = append(rollcallOut, map[string]any{
			"student":   aliasHash(l.Owner, id, e.Num),
			"ts":        e.TS,
			"seed":      c.Seed,
			"pool":      poolAliases,
			"algorithm": c.Algorithm,
			"task":      c.Task,
		})
	}

	summary := map[string]int{
		"registered": len(rosterOut),
		"present":    present,
		"questions":  len(questionsOut),
		"answers":    len(answersOut),
		"correct":    correctCount,
		"calls":      len(rollcallOut),
		"comments":   len(danmakuOut),
	}

	render := func(pub bool) map[string]string {
		files := make(map[string]string, 7)
		data := map[string]any{
			"roster":    rosterOut,
			"questions": questionsOut,
			"answers":   answersOut,
			"danmaku":   danmakuOut,
			"rollcall":  rollcallOut,
			"summary":   summary,
		}
		if pub {
			pr := make([]map[string]any, 0, len(rosterOut))
			for _, r := range rosterOut {
				pr = append(pr, map[string]any{"student": r["student"], "status": r["status"]})
			}
			pd := make([]map[string]any, 0, len(danmakuOut))
			for _, d := range danmakuOut {
				pd = append(pd, map[string]any{"student": d["student"], "ts": d["ts"]})
			}
			pq := make([]map[string]any, 0, len(questionsOut))
			for _, q := range questionsOut {
				opts, _ := q["options"].([]string)
				pq = append(pq, map[string]any{"uid": q["uid"], "ts": q["ts"], "ref": q["ref"], "count": len(opts)})
			}
			data["roster"] = pr
			data["danmaku"] = pd
			data["questions"] = pq
		}
		for k, v := range data {
			raw, _ := json.MarshalIndent(v, "", "  ")
			files[dirPath+k+".json"] = string(raw)
		}
		keys := []string{"registered", "present", "questions", "answers", "correct", "calls", "comments"}
		vals := make([]string, len(keys))
		for i, k := range keys {
			vals[i] = strconv.Itoa(summary[k])
		}
		files[dirPath+"summary.csv"] = strings.Join(keys, ",") + "\n" + strings.Join(vals, ",") + "\n"
		return files
	}

	return &Pack{
		Path:        dirPath,
		Local:       render(false),
		PublicFiles: render(true),
	}, nil
}

type Manager struct {
	store *store.Store
	root  string
	mu    sync.Mutex
	jobs  map[string]*autoJob
}

type autoJob struct {
	status string
	stop   chan struct{}
}

func NewManager(s *store.Store, root string) *Manager {
	if root == "" {
		root = "."
	}
	return &Manager{
		store: s,
		root:  root,
		jobs:  make(map[string]*autoJob),
	}
}

func (m *Manager) saveLocal(id string) (*Pack, error) {
	pack, err := BuildRecords(m.store, id)
	if err != nil {
		return nil, err
	}
	fullDir := filepath.Join(m.root, filepath.FromSlash(pack.Path))
	if err := os.MkdirAll(fullDir, 0o755); err != nil {
		return nil, err
	}
	for name, text := range pack.Local {
		target := filepath.Join(m.root, filepath.FromSlash(name))
		tmp := target + ".tmp"
		if err := os.WriteFile(tmp, []byte(text), 0o644); err != nil {
			return nil, err
		}
		if err := os.Rename(tmp, target); err != nil {
			return nil, err
		}
	}
	return pack, nil
}

func (m *Manager) Handle(id, mode string) (string, int) {
	m.mu.Lock()
	defer m.mu.Unlock()

	switch mode {
	case "off":
		if j, ok := m.jobs[id]; ok {
			close(j.stop)
			delete(m.jobs, id)
		}
		return "定时归档已关闭", 200
	case "status":
		if j, ok := m.jobs[id]; ok {
			return j.status, 200
		}
		return "未开启定时归档", 200
	}

	pack, err := m.saveLocal(id)
	if err != nil {
		return "归档失败，请检查目录权限或 GitHub CLI", 500
	}

	if mode == "auto" {
		if j, ok := m.jobs[id]; ok {
			close(j.stop)
		}
		j := &autoJob{
			status: "每 3 分钟本地归档 · 已保存",
			stop:   make(chan struct{}),
		}
		m.jobs[id] = j
		go func(lessonID string, job *autoJob) {
			ticker := time.NewTicker(3 * time.Minute)
			defer ticker.Stop()
			for {
				select {
				case <-job.stop:
					return
				case <-ticker.C:
					_, err := m.saveLocal(lessonID)
					m.mu.Lock()
					if err != nil {
						job.status = "归档失败，请检查目录权限"
					} else {
						job.status = "最近归档 " + time.Now().Format("15:04:05")
					}
					l, _ := m.store.GetLesson(lessonID)
					if l != nil && l.Finished != 0 {
						delete(m.jobs, lessonID)
						m.mu.Unlock()
						return
					}
					m.mu.Unlock()
				}
			}
		}(id, j)
		return "每 3 分钟自动归档 · " + pack.Path, 200
	}

	if mode == "push" {
		url, err := pushGitHub(pack.Local)
		if err != nil {
			return err.Error(), 500
		}
		return url, 200
	}

	return "已保存到 " + pack.Path, 200
}

func envOr(k, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return fallback
}

func pushGitHub(files map[string]string) (string, error) {
	project := envOr("CLASSFLOW_ARCHIVE_REPO", "kaifengyu55-hub/isad-classflow-2541403006")
	branch := envOr("CLASSFLOW_ARCHIVE_BRANCH", "classroom-archives")
	baseBranch := envOr("CLASSFLOW_ARCHIVE_BASE_BRANCH", "exam-lan")

	ghAPI := func(args []string, body any) (map[string]any, error) {
		full := append([]string{"api"}, args...)
		cmd := exec.Command("gh", full...)
		var stdout, stderr bytes.Buffer
		cmd.Stdout = &stdout
		cmd.Stderr = &stderr
		if body != nil {
			b, _ := json.Marshal(body)
			cmd.Stdin = bytes.NewReader(b)
		}
		if err := cmd.Run(); err != nil {
			return nil, errors.New("本地已保存。推送失败，请检查 GitHub CLI、gh auth login、网络及仓库权限")
		}
		var out map[string]any
		if err := json.Unmarshal(stdout.Bytes(), &out); err != nil {
			var arr []any
			if err2 := json.Unmarshal(stdout.Bytes(), &arr); err2 == nil {
				return map[string]any{"_array": arr}, nil
			}
			return nil, errors.New("GitHub 响应异常")
		}
		return out, nil
	}

	prefix := "repos/" + project + "/git/"
	refsResp, err := ghAPI([]string{prefix + "matching-refs/heads/" + branch}, nil)
	if err != nil {
		return "", err
	}
	var head string
	if arr, ok := refsResp["_array"].([]any); ok {
		for _, item := range arr {
			mp, _ := item.(map[string]any)
			if mp["ref"] == "refs/heads/"+branch {
				obj, _ := mp["object"].(map[string]any)
				head, _ = obj["sha"].(string)
			}
		}
	}
	if head == "" {
		baseResp, err := ghAPI([]string{prefix + "ref/heads/" + baseBranch}, nil)
		if err != nil {
			return "", err
		}
		obj, _ := baseResp["object"].(map[string]any)
		head, _ = obj["sha"].(string)
		if _, err := ghAPI([]string{prefix + "refs", "--input", "-"}, map[string]any{
			"ref": "refs/heads/" + branch,
			"sha": head,
		}); err != nil {
			return "", err
		}
	}

	additions := make([]map[string]string, 0, len(files))
	for p, content := range files {
		additions = append(additions, map[string]string{
			"path":     p,
			"contents": base64.StdEncoding.EncodeToString([]byte(content)),
		})
	}
	res, err := ghAPI([]string{"graphql", "--input", "-"}, map[string]any{
		"query": "mutation($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{url}}}",
		"variables": map[string]any{
			"input": map[string]any{
				"branch": map[string]string{
					"repositoryNameWithOwner": project,
					"branchName":              branch,
				},
				"expectedHeadOid": head,
				"message":         map[string]string{"headline": "归档脱敏课堂统计"},
				"fileChanges":     map[string]any{"additions": additions},
			},
		},
	})
	if err != nil {
		return "", err
	}
	data, _ := res["data"].(map[string]any)
	create, _ := data["createCommitOnBranch"].(map[string]any)
	commit, _ := create["commit"].(map[string]any)
	url, _ := commit["url"].(string)
	if url == "" {
		return "", fmt.Errorf("GitHub 响应异常")
	}
	return url, nil
}
