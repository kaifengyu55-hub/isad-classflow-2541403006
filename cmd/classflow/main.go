package main

import (
	"context"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"runtime"
	"strconv"
	"syscall"
	"time"

	"classflow-go/internal/bank"
	"classflow-go/internal/server"
	"classflow-go/internal/store"
)

func openBrowser(target string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", target)
	case "darwin":
		cmd = exec.Command("open", target)
	default:
		cmd = exec.Command("xdg-open", target)
	}
	if err := cmd.Start(); err != nil {
		log.Printf("请手动打开教师网址: %s", target)
	}
}

func main() {
	dbPath := os.Getenv("CLASSFLOW_DB")
	if dbPath == "" {
		dbPath = "attendance.sqlite"
	}
	st, err := store.Open(dbPath)
	if err != nil {
		log.Fatalf("初始化数据库失败: %v", err)
	}
	defer st.Close()

	bk, err := bank.Default()
	if err != nil {
		log.Fatalf("加载内置题库失败: %v", err)
	}

	port := 3000
	customPort := false
	if v := os.Getenv("PORT"); v != "" {
		p, err := strconv.Atoi(v)
		if err != nil || p < 1 || p > 65535 {
			log.Fatalf("PORT 无效: %s", v)
		}
		port = p
		customPort = true
	}

	lanIP, err := server.PickLANIP(os.Getenv("LAN_IP"))
	if err != nil {
		log.Fatal(err)
	}
	if lanIP == "127.0.0.1" {
		log.Println("提示：未检测到局域网网卡，当前仅限本机访问。连接 Wi-Fi 或热点后重启可扫码入班。")
	}

	publicURL := os.Getenv("PUBLIC_URL")
	var ln net.Listener
	for {
		ln, err = net.Listen("tcp", fmt.Sprintf("0.0.0.0:%d", port))
		if err == nil {
			break
		}
		if !customPort && publicURL == "" && port < 3010 {
			port++
			continue
		}
		log.Fatalf("端口 %d 启动失败: %v", port, err)
	}

	origin := fmt.Sprintf("http://%s:%d", lanIP, port)
	if publicURL != "" {
		u, err := url.Parse(publicURL)
		if err == nil && u.Scheme != "" && u.Host != "" {
			origin = u.Scheme + "://" + u.Host
		}
	}

	srv, err := server.New(st, bk, ".", port, origin)
	if err != nil {
		log.Fatalf("初始化服务失败: %v", err)
	}

	httpServer := &http.Server{
		Handler:      srv,
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 90 * time.Second,
	}

	fmt.Printf("知堂教学工作台（ClassFlow Go）已启动\n")
	fmt.Printf("教师工作台: %s\n", srv.TeacherURL)
	fmt.Printf("学生访问地址: %s\n", srv.PublicOrigin)
	fmt.Printf("单文件无外部运行时依赖 · 数据保存在 %s\n", dbPath)

	if os.Getenv("OPEN_BROWSER") == "1" {
		go openBrowser(srv.TeacherURL)
	}

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)

	if idleStr := os.Getenv("CLASSFLOW_IDLE_MS"); idleStr != "" {
		if idleMs, err := strconv.ParseInt(idleStr, 10, 64); err == nil && idleMs > 0 {
			go func() {
				interval := time.Duration(idleMs) * time.Millisecond
				if interval > 10*time.Second {
					interval = 10 * time.Second
				}
				t := time.NewTicker(interval)
				defer t.Stop()
				for range t.C {
					if time.Since(srv.GetLastActivity()) >= time.Duration(idleMs)*time.Millisecond {
						stop <- syscall.SIGTERM
						return
					}
				}
			}()
		}
	}

	go func() {
		if err := httpServer.Serve(ln); err != nil && err != http.ErrServerClosed {
			log.Fatalf("HTTP 服务异常: %v", err)
		}
	}()

	<-stop
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = httpServer.Shutdown(ctx)
}
