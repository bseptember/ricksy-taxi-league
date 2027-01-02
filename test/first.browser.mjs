/* The first match on a phone, in a real browser with real touches: the words that
   tell a newcomer how to drive, hit the ball and shoot come one at a time and go
   away, the ball is not under the kickoff card, and nobody else sees them.

   Not part of npm test (it needs a browser; see fit.browser.mjs for the install):
     node test/first.browser.mjs
   It serves public/ itself on a free port and closes it at the end. About 15 seconds. */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(path.join(ROOT, ".tmp", "x.js"))("playwright");
const TYPES = { ".html": "text/html", ".js": "text/javascript" };
const server = http.createServer((q, s) => {
  const p = path.join(ROOT, "public", path.normalize(decodeURIComponent(q.url.split("?")[0])).replace(/\/$/, "/index.html"));
  fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(p)] || "text/plain" }); s.end(e ? "" : d); });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
const STICK = "PUSH THE STICK TO DRIVE", BALL = "HIT THE BALL", SHOT = "TAP SHOT BY THE BALL", FIRST = "FIRST TOUCH!";
let failed = 0;
const ok = (good, what) => { if (!good) failed++; console.log("  " + (good ? "PASS " : "FAIL ") + what); };

async function open(width, height, touch, stats) {
  const c = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch, deviceScaleFactor: 2 });
  const p = await c.newPage(); p.setDefaultTimeout(8000);
  const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  if (stats) await p.addInitScript((s) => localStorage.setItem("ricksy_taxi_league_v1", JSON.stringify({ stats: s, guides: true, difficulty: 1 })), stats);
  await p.goto("http://127.0.0.1:" + server.address().port + "/");
  await p.waitForFunction(() => typeof RTL !== "undefined" && RTL.main && RTL.main.QA.hits.length);
  await p.evaluate(() => {
    window.said = {};         // word: when it was last drawn
    const t = RTL.spr.text; RTL.spr.text = function (c, s, x, y) { said[s] = performance.now(); if (s === "AMANDLA FC") said.card = y; return t.apply(this, arguments); };
  });
  await p.evaluate(() => RTL.main.QA.act("kickoff"));
  const sees = (w) => p.evaluate((s) => !!said[s] && performance.now() - said[s] < 120, w);
  return { c, p, errors, sees, cdp: await c.newCDPSession(p),
    until: (w, yes, ms) => p.waitForFunction(([s, y]) => (!!said[s] && performance.now() - said[s] < 120) === y, [w, yes], { timeout: ms || 4000 }).then(() => true, () => false) };
}

async function newcomer(name, width, height, upright) {
  const g = await open(width, height, true), { p } = g, say = (good, what) => ok(good, name + ": " + what);
  await p.waitForTimeout(500);
  if (upright) {
    say(await g.sees(STICK), "the kickoff card already says " + STICK);
    const gap = await p.evaluate(() => { const Q = RTL.main.QA; return said.card - 3 - RTL.render.toScreen(Q.ball.x, Q.ball.y, 0).y / Q.layout.u; });
    say(gap >= 3, "the ball is above the card, not under it (" + Math.round(gap) + ")");
  }
  await p.waitForFunction(() => RTL.main.QA.match.state === "play");
  say(await g.until(STICK, true), STICK + " stays while nothing is pressed");
  await p.waitForTimeout(1500);
  say(await g.sees(STICK) && !(await g.sees(FIRST)), "and a taxi that is only hit by others is not praised");
  const at = await p.evaluate(() => { const L = RTL.main.QA.layout, u = L.artCss * L.u; return [(L.stick.x + L.stick.w / 2) * u, (L.stick.y + L.stick.h / 2) * u, (L.btn.shoot.x + L.btn.shoot.w / 2) * u, (L.btn.shoot.y + L.btn.shoot.h / 2) * u]; });
  await g.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at[0], y: at[1] }] });
  await g.cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: at[0] + 35, y: at[1] }] });
  say(await g.until(BALL, true) && await g.until(STICK, false, 500), "push the stick: now " + BALL);
  await p.evaluate(() => { const Q = RTL.main.QA, a = Q.cars[0], o = Q.ball; a.demo.active = false; a.demo.t = a.respawnT = 0; a.x = 34; a.y = 30; a.vx = a.vy = 0; o.x = 36; o.y = 30; o.z = 0.35; o.vx = o.vy = o.vz = 0; Q.cars[1].x = 5; Q.cars[1].y = 100; });
  say(await g.until(FIRST, true), "touch the ball: " + FIRST);
  say(await g.until(SHOT, true), "then " + SHOT);
  await g.cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await p.evaluate(() => { const Q = RTL.main.QA, a = Q.cars[0], o = Q.ball; a.demo.active = false; a.vx = a.vy = 0; a.x = 34; a.y = 50; a.heading = Math.PI / 2; o.x = 34; o.y = 54; o.z = 0.35; o.vx = o.vy = o.vz = 0; });
  await p.touchscreen.tap(at[2], at[3]);
  say(await g.until(SHOT, false), "a shot ends it");
  say(!g.errors.length, "no errors " + g.errors.join("; "));
  await g.c.close();
}
async function others(name, width, height, touch, stats) {
  const g = await open(width, height, touch, stats);
  await g.p.waitForFunction(() => RTL.main.QA.match.state === "play");
  await g.p.waitForTimeout(400);
  const seen = await g.p.evaluate((w) => w.filter((s) => said[s]), [STICK, BALL, SHOT, FIRST]);
  ok(!seen.length, name + ": none of these words" + (seen.length ? ", but saw " + seen : ""));
  await g.c.close();
}
await Promise.all([
  newcomer("phone 360x740", 360, 740, true),
  newcomer("phone sideways 740x360", 740, 360, false),
  others("a phone with one match played", 360, 740, true, { played: 1, wins: 0, goals: 0, conceded: 1, losses: 1 }),
  others("a computer, first match", 1366, 768, false),
]);
await browser.close();
server.close();
console.log(failed ? "\n" + failed + " failed" : "\nall pass");
process.exit(failed ? 1 : 0);
