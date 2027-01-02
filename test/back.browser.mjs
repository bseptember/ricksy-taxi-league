/* The phone's Back button, in a real browser: it closes the open card or pauses,
   never throws a player out of a match, and from the title it still leaves.

   Chrome's own Back skips history entries that were written without a touch;
   history.back() and page.goBack() do not. So this uses the browser's own Back
   (chrome.tabs.goBack from a two-line test extension in .tmp/, full Chromium) after
   real taps; the first checks prove that it skips. Alt+Left would not do: that key
   reaches the page and sometimes counts as a touch. Playwright's evaluate() counts
   as one too, so every look into the page goes through ev(), which does not.

   Not part of npm test (it needs a browser; see fit.browser.mjs for the install):
     node test/back.browser.mjs [only=<part of a name>] [root=<another copy of public/>]
   It serves public/ itself on a free port and closes it at the end. Under a minute. */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(path.join(ROOT, ".tmp", "x.js"))("playwright");
const ONLY = (process.argv.find((a) => a.startsWith("only=")) || "only=").slice(5);
const PUB = path.resolve((process.argv.find((a) => a.startsWith("root=")) || "root=" + path.join(ROOT, "public")).slice(5));
const TYPES = { ".html": "text/html", ".js": "text/javascript" };
const PLAIN = "<meta name=viewport content='width=device-width'><body style='height:100vh'>before";
const server = http.createServer((q, s) => {
  const url = q.url.split("?")[0];
  if (url === "/before" || url === "/untouched") {
    s.writeHead(200, { "content-type": "text/html" });
    s.end(PLAIN + (url === "/before" ? "" : "<script>setTimeout(function(){history.pushState(1,'','#added')},100)</script>"));
    return;
  }
  const p = path.join(PUB, path.normalize(decodeURIComponent(url)).replace(/\/$/, "/index.html"));
  fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(p)] || "text/plain" }); s.end(e ? "" : d); });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = "http://127.0.0.1:" + server.address().port;
const EXT = path.join(ROOT, ".tmp", "back-ext");
fs.mkdirSync(EXT, { recursive: true });
fs.writeFileSync(path.join(EXT, "manifest.json"), JSON.stringify({ manifest_version: 3, name: "back", version: "1", permissions: ["tabs"], background: { service_worker: "sw.js" } }));
fs.writeFileSync(path.join(EXT, "sw.js"), "self.tab = async (u) => (await chrome.tabs.query({})).find((t) => t.url.startsWith(u)).id;\nself.back = (id) => chrome.tabs.goBack(id).catch(() => {});");

/* one phone (a browser of its own: extensions need that), used for one check after another */
async function device() {
  const c = await chromium.launchPersistentContext("", { channel: "chromium", args: ["--disable-extensions-except=" + EXT, "--load-extension=" + EXT],
    viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  return { c, sw: c.serviceWorkers()[0] || await c.waitForEvent("serviceworker", { timeout: 10000 }) };
}
/* a new tab on it, with the game open and a page before it */
async function phone({ c, sw }, first) {
  const p = await c.newPage(), cdp = await c.newCDPSession(p);
  const ev = async (js) => {
    const r = await cdp.send("Runtime.evaluate", { expression: js, returnByValue: true, userGesture: false });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text);
    return r.result.value;
  };
  const sleep = (ms) => p.waitForTimeout(ms);
  const ready = async () => {
    for (let i = 0; i < 160; i++) {
      if (await ev("typeof RTL!=='undefined'&&!!RTL.main&&RTL.main.QA.hits.length>0&&!document.getElementById('splash')").catch(() => false)) return;
      await sleep(50);
    }
    throw new Error("the game did not start");
  };
  await p.goto(BASE + "/before");
  await p.goto(BASE + (first || "/"));
  if (!first) await ready();
  const tab = await sw.evaluate((u) => self.tab(u), BASE);
  const f = {
    p, c, ev, ready, sleep,
    touch: (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts }),
    slow: (rate) => cdp.send("Emulation.setCPUThrottlingRate", { rate }),
    back: async (n, gap) => { for (let i = 0; i < (n || 1); i++) { await sw.evaluate((id) => self.back(id), tab); await sleep(gap == null ? 300 : gap); } await sleep(500); },
    at: (id) => ev("(function(i){var Q=RTL.main.QA,L=Q.layout,u=L.artCss*L.u,h=Q.hits.find(function(x){return x.id===i})||L.btn[i]||(i==='stick'&&L.stick);return{x:(h.x+h.w/2)*u,y:(h.y+h.h/2)*u}})('" + id + "')"),
    async tap(id, wait) { const q = await f.at(id); await p.touchscreen.tap(q.x, q.y); await sleep(wait == null ? 150 : wait); },
    async toMatch() { for (const id of ["playMatch", "arenaNext", "kickoff"]) await f.tap(id); await ev("RTL.main.QA.match.mark=1;RTL.main.QA.match.score.blue=3;0"); },
    /* where the player is now */
    async where() {
      if (new URL(p.url()).pathname !== "/") return "left";
      return ev("(function(){var Q=RTL.main.QA,S=Q.ui;return S.screen+(S.screen==='playing'?(S.paused?' paused':'')+(Q.match.mark&&Q.match.score.blue!==3?' RUN LOST':''):'')})()").catch(() => "left");
    },
  };
  return f;
}

const two = async (f) => { const a = await f.where(); await f.back(); return a + ", " + await f.where(); };
const CHECKS = {
  "the browser's own Back skips an entry written without a touch (or this test proves nothing)": [async (f) => {
    await f.sleep(500); const a = f.p.url().slice(BASE.length); await f.back(); return a + " to " + f.p.url().slice(BASE.length);
  }, "/untouched#added to /before", "/untouched"],
  "and does not skip one written after a touch": [async (f) => { await f.p.touchscreen.tap(100, 100); await f.sleep(500); await f.back(); return f.p.url().slice(BASE.length); }, "/untouched", "/untouched"],
  "title: Back leaves": [async (f) => { await f.back(); return f.where(); }, "left"],
};
for (const [name, id] of [["grounds", "playMatch"], ["my taxi", "garage"], ["settings", "settings"], ["controls", "controls"]]) {
  CHECKS[name + ": Back closes it, the next one leaves"] = [async (f) => { await f.tap(id); await f.back(); return two(f); }, "menu, left"];
}
Object.assign(CHECKS, {
  "match setup: Back, Back, Back goes grounds, title, out": [async (f) => { await f.tap("playMatch"); await f.tap("arenaNext"); const a = []; for (let i = 0; i < 3; i++) { await f.back(); a.push(await f.where()); } return a.join(", "); }, "arena, menu, left"],
  "a match: Back pauses": [async (f) => { await f.toMatch(); await f.back(); return f.where(); }, "playing paused"],
  "a match: Back seven times, slowly": [async (f) => { await f.toMatch(); await f.back(7); return f.where(); }, "playing paused"],
  "free play, one tap from the title: Back pauses": [async (f) => { await f.tap("freePlay"); await f.back(); return f.where(); }, "playing paused"],
  "free play: Back seven times, slowly": [async (f) => { await f.tap("freePlay"); await f.back(7); return f.where(); }, "playing paused"],
  "a match with the thumb on the stick: Back pauses": [async (f) => {
    await f.toMatch(); const q = await f.at("stick");
    await f.touch("touchStart", [q]); await f.touch("touchMove", [{ x: q.x + 30, y: q.y }]);
    await f.back(); return f.where();
  }, "playing paused"],
  "paused by Back, RESUME, Back again pauses": [async (f) => { await f.toMatch(); await f.back(); await f.tap("resume"); await f.back(); return f.where(); }, "playing paused"],
  "QUIT, then Back leaves": [async (f) => { await f.toMatch(); await f.tap("pause"); await f.tap("quit", 800); return two(f); }, "menu, left"],
  "QUIT, then FREE PLAY at once: Back stays": [async (f) => { await f.toMatch(); await f.tap("pause"); await f.ev("RTL.main.QA.match.mark=0"); await f.tap("quit", 30); await f.tap("freePlay", 700); await f.back(2); return f.where(); }, "playing"],
  "a card closed with its button and FREE PLAY at once: Back stays": [async (f) => { await f.tap("settings"); await f.tap("menu", 30); await f.tap("freePlay", 700); await f.back(2); return f.where(); }, "playing"],
  "a card closed with Back and FREE PLAY at once: Back stays": [async (f) => { await f.tap("settings"); await f.back(1, 0); await f.tap("freePlay", 0); await f.back(2); return f.where(); }, "playing"],
  "the result: Back goes to the title, the next one leaves": [async (f) => { await f.toMatch(); await f.ev("RTL.main.QA.endMatch()"); await f.sleep(200); await f.back(); return two(f); }, "menu, left"],
  "a reload in a match, then Back leaves": [async (f) => { await f.toMatch(); await f.p.reload(); await f.ready(); await f.sleep(700); return two(f); }, "menu, left"],
  "a reload in a match, a new match: Back pauses": [async (f) => { await f.toMatch(); await f.p.reload(); await f.ready(); await f.tap("freePlay"); await f.back(); return f.where(); }, "playing paused"],
});
/* the phone is slow: the tap on FREE PLAY comes before the title has put its history in order */
for (const gap of [0, 1, 5, 10, 15, 20, 40, 120]) {
  const go = async (f) => { const q = await f.at("freePlay"); return async () => { await f.p.touchscreen.tap(q.x, q.y); await f.sleep(900); await f.back(1); return f.where(); }; };
  CHECKS["a card closed with its button, FREE PLAY " + gap + " ms later, slow phone: Back pauses"] = [async (f) => { const play = await go(f); await f.tap("settings"); await f.slow(6); await f.tap("menu", gap); return play(); }, "playing paused"];
  if (gap % 20 === 0) CHECKS["a reload in a match, FREE PLAY " + gap + " ms after the title shows, slow phone: Back pauses"] = [async (f) => { const play = await go(f); await f.toMatch(); await f.slow(4); await f.p.reload({ waitUntil: "commit" }); for (let i = 0; i < 400 && !await f.ev("typeof RTL!=='undefined'&&!!RTL.main&&RTL.main.QA.hits.length>0").catch(() => false); i++) await f.sleep(5); await f.sleep(gap); return play(); }, "playing paused"];
  CHECKS["QUIT, FREE PLAY " + gap + " ms later, slow phone: Back pauses"] = [async (f) => { const play = await go(f); await f.toMatch(); await f.tap("pause"); await f.ev("RTL.main.QA.match.mark=0"); await f.slow(6); await f.tap("quit", gap); return play(); }, "playing paused"];
}
for (const n of [2, 3, 4, 5, 6, 8]) for (const [say, gap, slow] of [["in one burst", 0, 1], ["quickly", 60, 1], ["in one burst on a slow phone", 0, 6], ["quickly on a slow phone", 90, 6]]) {
  CHECKS["a match: Back " + n + " times, " + say] = [async (f) => { await f.toMatch(); await f.slow(slow); await f.back(n, gap); await f.slow(1); await f.sleep(200); return (await f.where()).replace(" paused", ""); }, "playing"];
}

let failed = 0, done = 0;
const todo = Object.keys(CHECKS).filter((k) => !ONLY || k.includes(ONLY));
async function worker() {
  const d = await device();
  for (let name = todo.shift(); name; name = todo.shift()) {
    const [run, want, first] = CHECKS[name];
    let got, f = null;
    try { f = await phone(d, first); got = await run(f); } catch (e) { got = "error: " + e.message.split("\n")[0]; }
    for (const p of d.c.pages().slice(1)) await p.close();      // the first tab keeps the browser open
    done++;
    if (got !== want) failed++;
    console.log("  " + (got === want ? "PASS " : "FAIL ") + name + (got === want ? "" : ": " + got + " (should be: " + want + ")"));
  }
  await d.c.close();
}
await Promise.all([worker(), worker(), worker(), worker()]);
server.close();
console.log("\n" + (done - failed) + " of " + done + " pass");
process.exit(failed ? 1 : 0);
