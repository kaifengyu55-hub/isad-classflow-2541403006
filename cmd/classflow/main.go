package main

import (
	"context"
	"flag"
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

const version = "2.1.0-go"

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

func envOrFlag(flagVal, envKey string) string {
	if flagVal != "" {
		return flagVal
	}
	return os.Getenv(envKey)
}

func main() {
	var (
		flagPort      int
		flagDB        string
		flagLanIP     string
		flagPublicURL string
		flagOpen      bool
		flagTunnel    bool
		flagVersion   bool
	)
	flag.IntVar(&flagPort, "port", 0, "监听端口（默认 3000，冲突自动顺延至 3010）")
	flag.StringVar(&flagDB, "db", "", "SQLite 数据库路径（默认 attendance.sqlite）")
	flag.StringVar(&flagLanIP, "lan-ip", "", "指定局域网网卡 IPv4")
	flag.StringVar(&flagPublicURL, "public-url", "", "外部/反代访问根地址（如 https://class.example.edu）")
	flag.BoolVar(&flagOpen, "open", false, "启动后自动打开教师工作台")
	flag.BoolVar(&flagTunnel, "tunnel", false, "自动开启 Cloudflare Quick Tunnel 公网穿透")
	flag.BoolVar(&flagVersion, "version", false, "打印版本号并退出")
	flag.Parse()

	if flagVersion {
		fmt.Printf("ClassFlow Go %s (%s/%s)\n", version, runtime.GOOS, runtime.GOARCH)
		return
	}

	dbPath := envOrFlag(flagDB, "CLASSFLOW_DB")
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
	if flagPort > 0 {
		if flagPort > 65535 {
			log.Fatalf("port 无效: %d", flagPort)
		}
		port = flagPort
		customPort = true
	} else if v := os.Getenv("PORT"); v != "" {
		p, err := strconv.Atoi(v)
		if err != nil || p < 1 || p > 65535 {
			log.Fatalf("PORT 无效: %s", v)
		}
		port = p
		customPort = true
	}

	lanIP, err := server.PickLANIP(envOrFlag(flagLanIP, "LAN_IP"))
	if err != nil {
		log.Fatal(err)
	}
	if lanIP == "127.0.0.1" {
		log.Println("提示：未检测到局域网网卡，当前仅限本机访问。连接 Wi-Fi 或热点后重启可扫码入班。")
	}

	publicURL := envOrFlag(flagPublicURL, "PUBLIC_URL")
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

	fmt.Printf("知堂教学工作台 Go %s 已启动 (%s/%s)\n", version, runtime.GOOS, runtime.GOARCH)
	fmt.Printf("教师工作台: %s\n", srv.TeacherURL)
	fmt.Printf("学生访问地址: %s\n", srv.PublicOrigin)
	fmt.Printf("单文件无外部运行时依赖 · 支持 SSE 实时推送 · 数据保存在 %s\n", dbPath)

	if flagOpen || os.Getenv("OPEN_BROWSER") == "1" {
		go openBrowser(srv.TeacherURL)
	}
	if flagTunnel || os.Getenv("CLASSFLOW_TUNNEL") == "1" {
		if err := srv.Tunnel.Start(srv.TeacherURL, nil); err != nil {
			log.Printf("提示：公网穿透启动失败（%v），已自动保留局域网模式", err)
		} else {
			log.Println("正在建立 Cloudflare Quick Tunnel 公网穿透，获取公网地址后将自动更新二维码…")
		}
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
	srv.Tunnel.Stop()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = httpServer.Shutdown(ctx)
}
