/* The deploy writes the commit SHA to __build. run: node test/test-build-marker.js */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const ROOT = path.join(__dirname, "..");

const out = fs.mkdtempSync(path.join(os.tmpdir(), "marker-"));
execFileSync(process.execPath, [path.join(ROOT, "tools", "build-marker.js"), out], {
  env: Object.assign({}, process.env, { WORKERS_CI_COMMIT_SHA: "abc123" }),
});
const got = fs.readFileSync(path.join(out, "__build"), "utf8");
const config = fs.readFileSync(path.join(ROOT, "wrangler.jsonc"), "utf8");
const ok = got === "abc123\n" && config.includes("node tools/build-marker.js");
console.log("  " + (ok ? "PASS" : "FAIL") + " __build holds the deployed commit and wrangler runs the script");
process.exit(ok ? 0 : 1);
