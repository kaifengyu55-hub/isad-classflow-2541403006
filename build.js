import { build } from "esbuild";
await build({
  entryPoints: ["app.js"],
  bundle: true,
  format: "esm",
  outfile: "dist/server/index.js",
});
