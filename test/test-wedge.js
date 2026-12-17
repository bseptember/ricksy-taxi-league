/* No taxi and no ball may stay wedged for more than about 2 seconds while a match is running.
   Found on a real phone: the AI taxi sat against the player's taxi in a corner for the rest of the match.
   Runs tools/wedge-pair.js (player held into a corner, AI starts around it) and tools/wedge.js (whole matches). */
"use strict";
const { execFileSync } = require("child_process");
const path = require("path");
const ROOT = path.join(__dirname, "..");
let passed = 0, failed = 0;
const ok = (c, n) => { if (c) { passed++; console.log("  PASS " + n); } else { failed++; console.log("  FAIL " + n); } };
const LIMIT = 2.5;
const pair = JSON.parse(execFileSync("node", [path.join(ROOT, "tools", "wedge-pair.js"), ROOT, "120"], { encoding: "utf8" }).split("\n")[0]);
console.log("  pair: " + JSON.stringify({ over3s: pair.over3s, ai: pair.longestAiStill, both: pair.longestPairStill, escape: pair.slowestPlayerEscapeSeconds }));
ok(pair.longestAiStill <= LIMIT, "AI taxi beside a taxi held into a corner never stays still over " + LIMIT + " s (longest " + pair.longestAiStill + ")");
ok(pair.longestPairStill <= LIMIT, "both taxis never stay still together over " + LIMIT + " s (longest " + pair.longestPairStill + ")");
ok(pair.slowestPlayerEscapeSeconds <= 2, "a player who turns the stick away or reverses is free within 2 s (slowest " + pair.slowestPlayerEscapeSeconds + ")");
const w = JSON.parse(execFileSync("node", [path.join(ROOT, "tools", "wedge.js"), "50"], { encoding: "utf8" }));
console.log("  matches: " + JSON.stringify(w.longestSeconds));
for (const k of ["frozen", "ballPin", "aiStuck", "pair"]) ok(w.longestSeconds[k] <= LIMIT, "50 whole matches: longest '" + k + "' <= " + LIMIT + " s (" + w.longestSeconds[k] + ")");
console.log("==============================\nPASSED: " + passed + "  FAILED: " + failed);
process.exit(failed ? 1 : 0);
