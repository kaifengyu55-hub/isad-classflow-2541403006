package server

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"
)

var tryCloudflareRe = regexp.MustCompile(`https://[a-z0-9-]+\.trycloudflare\.com`)

type TunnelStatus struct {
	Available bool   `json:"available"`
	Active    bool   `json:"active"`
	Starting  bool   `json:"starting"`
	URL       string `json:"url"`
	Error     string `json:"error"`
}

// TunnelManager manages an optional cloudflared Quick Tunnel subprocess.
type TunnelManager struct {
	mu       sync.Mutex
	cmd      *exec.Cmd
	url      string
	starting bool
	lastErr  string
	binPath  string
}

func NewTunnelManager() *TunnelManager {
	return &TunnelManager{binPath: findCloudflared()}
}

func findCloudflared() string {
	if p, err := exec.LookPath("cloudflared"); err == nil {
		return p
	}
	if runtime.GOOS == "windows" {
		candidates := []string{
			filepath.Join(".", "cloudflared.exe"),
			`C:\Program Files (x86)\cloudflared\cloudflared.exe`,
			`C:\Program Files\cloudflared\cloudflared.exe`,
		}
		for _, c := range candidates {
			if st, err := os.Stat(c); err == nil && !st.IsDir() {
				return c
			}
		}
	}
	return ""
}

func (tm *TunnelManager) Status() TunnelStatus {
	tm.mu.Lock()
	defer tm.mu.Unlock()
	if tm.binPath == "" {
		tm.binPath = findCloudflared()
	}
	return TunnelStatus{
		Available: tm.binPath != "",
		Active:    tm.cmd != nil && tm.url != "",
		Starting:  tm.starting,
		URL:       tm.url,
		Error:     tm.lastErr,
	}
}

func (tm *TunnelManager) PublicURL() string {
	tm.mu.Lock()
	defer tm.mu.Unlock()
	return tm.url
}

func (tm *TunnelManager) Start(localURL string, onReady func()) error {
	tm.mu.Lock()
	if tm.binPath == "" {
		tm.binPath = findCloudflared()
	}
	if tm.binPath == "" {
		tm.lastErr = "未检测到 cloudflared，请先安装或将 cloudflared 放入程序目录"
		tm.mu.Unlock()
		return fmt.Errorf("%s", tm.lastErr)
	}
	if tm.cmd != nil && (tm.starting || tm.url != "") {
		tm.mu.Unlock()
		return nil
	}
	cmd := exec.Command(tm.binPath, "tunnel", "--no-autoupdate", "--url", localURL)
	stderr, err := cmd.StderrPipe()
	if err != nil {
		tm.lastErr = err.Error()
		tm.mu.Unlock()
		return err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		tm.lastErr = err.Error()
		tm.mu.Unlock()
		return err
	}
	if err := cmd.Start(); err != nil {
		tm.lastErr = err.Error()
		tm.mu.Unlock()
		return err
	}
	tm.cmd = cmd
	tm.url = ""
	tm.lastErr = ""
	tm.starting = true
	tm.mu.Unlock()

	scan := func(r io.Reader) {
		sc := bufio.NewScanner(r)
		for sc.Scan() {
			line := sc.Text()
			if m := tryCloudflareRe.FindString(line); m != "" {
				tm.mu.Lock()
				if tm.cmd == cmd {
					tm.url = m
					tm.starting = false
					tm.lastErr = ""
				}
				tm.mu.Unlock()
				if onReady != nil {
					onReady()
				}
			} else if strings.Contains(strings.ToLower(line), "failed") || strings.Contains(strings.ToLower(line), "error") {
				tm.mu.Lock()
				if tm.cmd == cmd && tm.url == "" {
					tm.lastErr = "无法连接 Cloudflare 穿透服务，请检查网络或切换局域网/热点模式"
				}
				tm.mu.Unlock()
			}
		}
	}
	go scan(stderr)
	go scan(stdout)

	go func() {
		time.Sleep(25 * time.Second)
		tm.mu.Lock()
		if tm.cmd == cmd && tm.starting && tm.url == "" {
			tm.starting = false
			if tm.lastErr == "" {
				tm.lastErr = "连接 Cloudflare 超时，请检查互联网连通性或使用局域网/热点"
			}
			_ = cmd.Process.Kill()
			tm.cmd = nil
		}
		tm.mu.Unlock()
		if onReady != nil {
			onReady()
		}
	}()

	go func() {
		_ = cmd.Wait()
		tm.mu.Lock()
		if tm.cmd == cmd {
			if tm.url == "" && tm.lastErr == "" {
				tm.lastErr = "cloudflared 进程已退出，请检查网络"
			}
			tm.cmd = nil
			tm.url = ""
			tm.starting = false
		}
		tm.mu.Unlock()
	}()

	return nil
}

func (tm *TunnelManager) Stop() {
	tm.mu.Lock()
	cmd := tm.cmd
	tm.cmd = nil
	tm.url = ""
	tm.starting = false
	tm.lastErr = ""
	tm.mu.Unlock()
	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
	}
}
