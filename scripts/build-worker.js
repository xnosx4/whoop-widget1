// Bundles the sign-in Worker into one file you can paste into the Cloudflare editor.
const esbuild = require("esbuild");
const path = require("path");

const root = path.join(__dirname, "..");
const out = process.env.WORKER_OUT || path.join(root, "worker", "dist-paste", "worker.js");

esbuild.buildSync({
  absWorkingDir: root,
  entryPoints: ["worker/src/index.ts"],
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  legalComments: "none",
  outfile: out,
});
