import { writeFileSync } from "node:fs";
import { embedScript } from "./embed.js";
import { build } from "esbuild";
await build({
  entryPoints: ["app.js"],
  bundle: true,
  format: "esm",
  outfile: "dist/server/index.js",
});
await build({
  entryPoints: ["local.js"],
  platform: "node",
  format: "cjs",
  bundle: true,
  define: { "import.meta.main": "true" },
  outfile: "05-实施成果/classroom.cjs",
  charset: "utf8",
  legalComments: "inline",
});
writeFileSync("05-实施成果/embed.js", embedScript);
