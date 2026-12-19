import { storeFor } from "./records.js";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import app from "./app.js";
export function database(path) {
  const db = new DatabaseSync(path);
  return {
    batch(statements) {
      db.exec("BEGIN");
      try {
        const results = statements.map((x) => x.run());
        db.exec("COMMIT");
        return results;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    prepare(s) {
      const q = db.prepare(s);
      const bind = (...p) => ({
        first: () => q.get(...p),
        all: () => ({ results: q.all(...p) }),
        run: () => ({ meta: q.run(...p) }),
      });
      return { ...bind(), bind };
    },
  };
}

import { spawn } from "node:child_process";
export async function start() {
  const DB = database("attendance.sqlite");
  let port = Number(process.env.PORT || 3000);
  const ips = Object.entries(networkInterfaces()).flatMap(([name, list]) =>
    list
      .filter((i) => i.family === "IPv4" && !i.internal)
      .map((i) => ({ name, address: i.address })),
  );
  let ip = process.env.LAN_IP;
  // Prefer a physical private LAN over a tunnel or VM adapter.
  const score = ({ name, address }) =>
    (/virtual|vmnet|docker|veth|vpn|tun|bridge|wsl|tailscale/i.test(name)
      ? -80
      : 0) +
    (/^192\.168\.137\./.test(address) ? 50 : 0) +
    (/^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(address) ? 15 : 0) +
    (/wi-?fi|wlan|无线|en0|wlp/i.test(name) ? 10 : 0);
  ips.sort((a, b) => score(b) - score(a));
  if (ips.length > 1)
    console.log(
      "自动选用",
      ip || ips[0].address,
      "，可用 LAN_IP 指定其他本机地址。",
    );
  ip = ip || ips[0]?.address || "127.0.0.1";
  if (ip !== "127.0.0.1" && !ips.some((i) => i.address === ip))
    throw Error("该地址不属于本机网卡");
  let origin = process.env.PUBLIC_URL
    ? new URL(process.env.PUBLIC_URL).origin
    : "http://" + ip + ":" + port;
  let teacher = "http://127.0.0.1:" + port;
  if (ip === "127.0.0.1")
    console.warn("仅能在本机测试。请先连接 Wi-Fi 或打开热点，再重新运行。");
  const save = storeFor(DB);
  // Only the on-demand Windows launcher sets this timeout.
  const idleMs = Number(process.env.CLASSFLOW_IDLE_MS);
  let lastActivity = Date.now();
  const server = createServer(async (req, res) => {
    lastActivity = Date.now();
    if (req.url === "/classflow-alive") {
      res.writeHead(204, { "Cache-Control": "no-store" });
      return res.end();
    }
    try {
      const url = new URL(req.url, origin);
      if (url.origin !== origin) throw Error();
      const match = url.pathname.match(/^\/s\/([a-f0-9]{10})$/i);
      if (match && req.method === "GET") {
        const found = DB.prepare(
          "SELECT id FROM lessons WHERE substr(replace(id,'-',''),3,10)=? AND ends>? LIMIT 2",
        )
          .bind(match[1].toLowerCase(), Date.now())
          .all().results;
        if (found.length !== 1) {
          res.writeHead(410, { "Content-Type": "text/plain;charset=utf-8" });
          res.end("签到已结束或短地址无效，请重新扫码");
          return;
        }
        res.writeHead(302, {
          Location: "/?join=" + found[0].id,
          "Cache-Control": "no-store",
        });
        res.end();
        return;
      }
      req.setEncoding("utf8");
      let body = "";
      for await (const part of req) {
        body += part;
        if (body.length > 70000) throw Error();
      }
      const r = await app.fetch(
        new Request(url, {
          method: req.method,
          headers: req.headers,
          body: body || undefined,
        }),
        {
          DB,
          files:
            req.socket.remoteAddress === "127.0.0.1" &&
            req.headers.host === "127.0.0.1:" + port &&
            req.headers.origin === teacher
              ? save
              : undefined,
        },
      );
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(await r.text());
    } catch {
      res.writeHead(400);
      res.end("Invalid request");
    }
  });
  server.on("error", (e) => {
    if (
      e.code === "EADDRINUSE" &&
      !process.env.PORT &&
      !process.env.PUBLIC_URL &&
      port < 3010
    ) {
      port++;
      origin = "http://" + ip + ":" + port;
      teacher = "http://127.0.0.1:" + port;
      server.listen(port, "0.0.0.0");
      return;
    }
    console.error(
      e.code === "EADDRINUSE"
        ? "端口已被占用，请关闭旧窗口或设置 PORT"
        : e.message,
    );
    process.exitCode = 1;
  });
  server.listen(port, "0.0.0.0", () => {
    console.log(
      "教师工作台",
      teacher,
      "\n学生网络",
      origin,
      "\n使用虚构数据。学生连接同一可信 Wi-Fi，关闭窗口将停止服务。",
    );
    if (process.env.OPEN_BROWSER === "1") {
      const [bin, ...args] =
        process.platform === "win32"
          ? ["rundll32.exe", "url.dll,FileProtocolHandler", teacher]
          : [process.platform === "darwin" ? "open" : "xdg-open", teacher];
      spawn(bin, args, { stdio: "ignore" }).on("error", () =>
        console.warn("请手动打开教师网址"),
      );
    }
  });
  if (idleMs > 0) {
    const timer = setInterval(() => {
      if (Date.now() - lastActivity < idleMs) return;
      clearInterval(timer);
      server.close();
    }, Math.min(10000, idleMs));
    timer.unref();
    server.once("close", () => clearInterval(timer));
  }
  return server;
}
if (import.meta.main) start();
