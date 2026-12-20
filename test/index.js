/* Runs every test/test-*.js; fails if any of them fails. run: npm test */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const failed = [];
const files = fs.readdirSync(__dirname).filter((f) => /^test-.*\.js$/.test(f)).sort();
for (const f of files) {
  console.log("\n== " + f);
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { stdio: "inherit" });
  if (r.status !== 0) failed.push(f);
}
console.log("\n" + (files.length - failed.length) + "/" + files.length + " suites passed" + (failed.length ? " - FAILED: " + failed.join(", ") : ""));
process.exit(failed.length || !files.length ? 1 : 0);
