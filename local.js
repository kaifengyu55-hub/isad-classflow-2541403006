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
if (import.meta.main) {
  const DB = database("attendance.sqlite"),
    port = Number(process.env.PORT || 3000);
  const ip =
    Object.values(networkInterfaces())
      .flat()
      .find((i) => i.family === "IPv4" && !i.internal)?.address || "localhost";
  const origin = process.env.PUBLIC_URL || "http://" + ip + ":" + port;
  createServer(async (req, res) => {
    try {
      let body = "";
      for await (const part of req) {
        body += part;
        if (body.length > 70000) throw Error();
      }
      const r = await app.fetch(
        new Request(origin + req.url, {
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
      res.end();
    }
  }).listen(port, "0.0.0.0", () => console.log("教师端", origin));
}
