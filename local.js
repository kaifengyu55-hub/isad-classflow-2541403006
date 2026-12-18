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

import { createInterface } from "node:readline/promises";
import { spawn } from "node:child_process";
export async function start() {
  const DB = database("attendance.sqlite");
  const port = Number(process.env.PORT || 3000);
  const ips = Object.entries(networkInterfaces()).flatMap(([name, list]) =>
    list
      .filter((i) => i.family === "IPv4" && !i.internal)
      .map((i) => ({ name, address: i.address })),
  );
  let ip = process.env.LAN_IP;
  if (!ip && ips.length > 1 && process.stdin.isTTY) {
    ips.forEach((i, n) => console.log(n + 1, i.name, i.address));
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    const index = Number(
      (await rl.question("选择学生所在 Wi-Fi 或热点的网卡编号 [1] ")) || 1,
    );
    rl.close();
    if (!ips[index - 1]) throw Error("网卡编号无效，请重新启动");
    ip = ips[index - 1].address;
  }
  ip = ip || ips[0]?.address || "127.0.0.1";
  if (ip !== "127.0.0.1" && !ips.some((i) => i.address === ip))
    throw Error("该地址不属于本机网卡");
  const origin = process.env.PUBLIC_URL
    ? new URL(process.env.PUBLIC_URL).origin
    : "http://" + ip + ":" + port;
  const teacher = "http://127.0.0.1:" + port;
  if (ip === "127.0.0.1")
    console.warn("仅能在本机测试。请先连接 Wi-Fi 或打开热点，再重新运行。");
  const server = createServer(async (req, res) => {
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
        { DB },
      );
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(await r.text());
    } catch {
      res.writeHead(400);
      res.end("Invalid request");
    }
  });
  server.on("error", (e) => {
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
          ? ["cmd", "/c", "start", "", teacher]
          : [process.platform === "darwin" ? "open" : "xdg-open", teacher];
      spawn(bin, args, { stdio: "ignore" }).on("error", () =>
        console.warn("请手动打开教师网址"),
      );
    }
  });
  return server;
}
if (import.meta.main) start();
