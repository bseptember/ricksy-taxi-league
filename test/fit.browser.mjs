/* Walks every screen at many sizes in a real browser and looks for words that
   are cut off or run out of their box, things on top of each other, buttons
   too small to tap, and focus that is invisible, lost or cannot get somewhere.

   Not part of npm test (it needs a browser):
     npm install --no-save --prefix .tmp playwright
     node .tmp/node_modules/playwright/cli.js install chromium
     node test/fit.browser.mjs [only=<size or screen text>] [shots=<dir>] [src=1]
   It serves public/ itself on 127.0.0.1:3799 and closes it at the end. */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(path.join(ROOT, ".tmp", "x.js"))("playwright");
const arg = (k) => { const a = process.argv.find((s) => s.startsWith(k + "=")); return a ? a.slice(k.length + 1) : ""; };
const ONLY = arg("only"), SHOTS = arg("shots"), PORT = 3799;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
/* src=1: take the scripts from js_parts/ itself, before they are copied to public/ */
const SRC = arg("src");
const server = http.createServer((q, s) => {
  const p = path.join(ROOT, SRC && q.url.startsWith("/js_parts/") ? "" : "public", path.normalize(decodeURIComponent(q.url.split("?")[0])).replace(/\/$/, "/index.html"));
  fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(p)] || "text/plain", "cache-control": "no-store" }); s.end(e ? "" : d); });
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

const TV = "Mozilla/5.0 (SMART-TV; LINUX; Tizen 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Version/5.0 TV Safari/537.36";
/* zoom: the page seen at 200% has half the CSS pixels and twice the density;
   44 px under the finger is then 22 of its own pixels */
const SIZES = [
  ["320x568", 320, 568, 2, 1], ["360x740", 360, 740, 3, 1], ["412x915", 412, 915, 2.625, 1],
  ["568x320 sideways", 568, 320, 2, 1], ["740x360 sideways", 740, 360, 3, 1], ["915x412 sideways", 915, 412, 2.625, 1],
  ["280x653", 280, 653, 3, 1], ["320x480", 320, 480, 2, 1], ["360x560", 360, 560, 3, 1], ["640x360 sideways", 640, 360, 3, 1], ["689x219 sideways", 689, 219, 2, 1],
  ["768x1024", 768, 1024, 2, 1], ["1024x768 tablet", 1024, 768, 2, 1],
  ["768x1024 mouse", 768, 1024, 1, 0], ["1366x768", 1366, 768, 1, 0], ["1920x1080", 1920, 1080, 1, 0],
  ["1920x1080 TV", 1920, 1080, 1, 0, 1, TV], ["960x540 TV", 960, 540, 2, 0, 1, TV],
  ["320x568 at 200%", 160, 284, 4, 1, 2], ["360x740 at 200%", 180, 370, 6, 1, 2], ["412x915 at 200%", 206, 458, 5.25, 1, 2],
  ["740x360 at 200%", 370, 180, 6, 1, 2], ["768x1024 at 200%", 384, 512, 4, 1, 2],
  ["1366x768 at 200%", 683, 384, 2, 0, 2], ["1920x1080 at 200%", 960, 540, 2, 0, 2],
];
/* every screen, and every state of it that says something else */
const SCREENS = {
  title: "S.stats={played:0,wins:0,goals:0,conceded:0}",
  "title, record": "S.stats={played:88,wins:44,losses:22,draws:22,goals:188,conceded:77,form:'WLDWW'}",
  grounds: "act('playMatch')",
  "my taxi": "act('garage')",
  "my taxi, locked": "act('garage');act('skin:flames')",
  "match setup": "act('playMatch');act('arenaNext')",
  "match setup, own paint": "S.skin='pearl';act('playMatch');act('arenaNext')",
  settings: "act('settings')",
  "settings, other values": "act('settings');S.defaultCam='BALL';S.guides=false;act('toggleSound')",
  help: "act('controls')",
  "play, countdown": "act('kickoff');step(40)",
  "play, countdown, own paint": "S.skin='zebra';act('kickoff');step(40)",
  "play, go": "act('kickoff');step(190)",
  "play, hints": "act('kickoff');step(260)",
  "play, goal": "act('kickoff');step(260);S.kickoffNo=2;M.score.blue=10;M.score.orange=12;S.banner={text:'GOAL!',sub:'IBHOKISI FC SCORES  128 KM/H',tag:'SHOOO!',t:1,total:1.8,big:true,team:'orange'}",
  "play, save": "act('kickoff');step(260);S.kickoffNo=2;S.banner={text:'WHAT A SAVE!',sub:'',t:.8,total:1.2,big:false,color:'#3ddc6b'}",
  "play, demolition": "act('kickoff');step(260);S.kickoffNo=2;S.banner={text:'DEMOLITION!',sub:'',t:.8,total:1.2,big:false}",
  "play, golden goal": "act('kickoff');step(260);S.kickoffNo=2;M.overtime=true;S.banner={text:'GOLDEN GOAL!',sub:'NEXT GOAL WINS',t:.8,total:1.6,big:false}",
  "play, overtime": "act('kickoff');step(900);M.overtime=true",
  "play, wrecked": "act('kickoff');step(260);QA.cars[0].demo.active=true;QA.cars[0].demo.t=2;QA.cars[0].respawnT=2",
  "play, no boost": "act('kickoff');step(260);QA.cars[0].boost=0;S.boostDry=.49",
  "play, low boost": "act('kickoff');step(260);QA.cars[0].boost=8",
  "play, sound off": "act('toggleSound');act('kickoff');step(900)",
  paused: "act('kickoff');step(260);act('pause')",
  "result, win": "act('kickoff');step(260);M.score.blue=3;M.score.orange=1;QA.endMatch();step(200)",
  "result, loss": "act('kickoff');step(260);M.score.blue=10;M.score.orange=12;M.stats.topSpeedBlue=120;QA.endMatch();step(200)",
  "result, draw": "act('freePlay');step(260);QA.endMatch();step(200)",
  "result, paint won": "S.stats={played:4,wins:0,goals:4,conceded:3,form:'LLDL',losses:3,draws:1};act('kickoff');step(260);M.score.blue=1;M.overtime=true;QA.endMatch();step(200)",
  "result, two paints won": "S.stats={played:4,wins:0,goals:3,conceded:3,form:'LLDL',losses:3,draws:1};act('kickoff');step(260);M.score.blue=3;QA.endMatch();step(200)",
};

/* in the page: the loop is turned by hand, and every word, icon, press area and box is noted */
function instrument() {
  try { localStorage.clear(); } catch (e) { /* */ }
  let q = null, now = 1000;
  window.requestAnimationFrame = (f) => { q = f; return 1; };
  let seed = 7;
  Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  /* only the last frame is painted: the ones on the way there run in full, but nobody looks at them */
  let blind = false;
  window.BLIND = false;
  window.step = (n) => { n = n || 1; for (let i = 0; i < n; i++) { const f = q; q = null; now += 16; blind = window.BLIND || i < n - 1; if (f) f(now); } blind = false; };
  window.addEventListener("rtl:booted", () => {
    const R = RTL, QA = R.main.QA, cv = document.getElementById("game"), ctx = cv.getContext("2d");
    window.QA = QA; window.act = QA.act; window.M = QA.match;
    Object.defineProperty(window, "S", { get: () => QA.ui });
    QA.quality.pin = true;
    const rec = window.REC = { on: false, ops: [], clip: [] };
    const U = (x, y, w, h) => { const t = ctx.getTransform(), u = QA.layout.u; return { x: (x * t.a + t.e) / u, y: (y * t.d + t.f) / u, w: w * t.a / u, h: h * t.d / u }; };
    const stack = []; let cur = null, pend = null;
    const wrap = (k, f) => { const o = ctx[k]; ctx[k] = function () { f.apply(null, arguments); return o.apply(ctx, arguments); }; };
    wrap("save", () => stack.push(cur)); wrap("restore", () => { cur = stack.pop() || null; });
    wrap("beginPath", () => { pend = null; }); wrap("rect", (x, y, w, h) => { pend = U(x, y, w, h); }); wrap("clip", () => { cur = pend; });
    let inText = 0;
    wrap("fillRect", (x, y, w, h) => { if (rec.on && !inText && ctx.globalAlpha === 1) rec.ops.push(Object.assign(U(x, y, w, h), { k: "fill", c: ctx.fillStyle })); });
    for (const k of ["drawImage", "fillRect", "fill", "stroke"]) { const o = ctx[k]; ctx[k] = function () { if (!blind) o.apply(ctx, arguments); }; }
    const text = R.spr.text, icon = R.spr.icon;
    R.spr.text = function (c, str, x, y, o) {
      if (rec.on && c === ctx && String(str)) {
        const sc = (o && o.scale) || 1, font = (o && o.font) || "b", w = R.spr.measure(String(str), font) * sc, a = o && o.align;
        rec.ops.push(Object.assign(U(a === "center" ? x - w / 2 : a === "right" ? x - w : x, y, w, (font === "d" ? 14 : 7) * sc), { k: "text", s: String(str), clip: cur }));
      }
      inText++; try { return text.apply(this, arguments); } finally { inText--; }
    };
    R.spr.icon = function (c, name, x, y, o) {
      if (rec.on && c === ctx) {
        const sc = (o && o.scale) || 1, w = R.spr.iconW(name) * sc, h = 7 * sc, mid = o && o.align === "center";
        rec.ops.push(Object.assign(U(mid ? x - w / 2 : x, mid ? y - h / 2 : y, w, h), { k: "icon", s: name }));
      }
      inText++; try { return icon.apply(this, arguments); } finally { inText--; }
    };
    /* a menu over the match: what is under it does not count */
    const dm = R.ui.drawMenu, hd = R.ui.hud;
    R.ui.drawMenu = function () { rec.ops = []; rec.on = true; try { return dm.apply(this, arguments); } finally { rec.on = false; } };
    R.ui.hud = function () { rec.ops = []; rec.on = true; try { return hd.apply(this, arguments); } finally { rec.on = false; } };
  });
}

/* in the page: what is wrong with the picture just drawn */
function look(zoom) {
  const L = QA.layout, up = L.artCss * L.u, W = innerWidth / up, H = innerHeight / up, bad = [];
  const ops = REC.ops, texts = ops.filter((o) => o.k === "text"), hits = QA.hits.slice();
  const playing = S.screen === "playing" && !S.paused;
  const cut = (r, b, e) => r.x < b.x - e || r.y < b.y - e || r.x + r.w > b.x + b.w + e || r.y + r.h > b.y + b.h + e;
  const over = (a, b, e) => a.x < b.x + b.w - e && b.x < a.x + a.w - e && a.y < b.y + b.h - e && b.y < a.y + a.h - e;
  const screen = { x: 0, y: 0, w: W, h: H }, n = (r) => [r.x, r.y, r.w, r.h].map((v) => Math.round(v)).join(",");
  const boxes = hits.map((h) => ({ x: h.x, y: h.y, w: h.w, h: h.h, id: h.id }));
  if (playing) for (const k in L.btn) if (!boxes.some((b) => b.id === k)) boxes.push(Object.assign({ id: k }, L.btn[k]));
  const fs = document.getElementById("rtl-fs");
  if (fs && getComputedStyle(fs).display !== "none" && L.fs) boxes.push(Object.assign({ id: "fs" }, L.fs));
  if (playing && L.stick) boxes.push(Object.assign({ id: "stick" }, L.stick));
  for (const t of texts) {
    const ticker = t.s.indexOf("+++") >= 0;
    if (ticker) continue;
    if (cut(t, screen, 0.5)) bad.push("word leaves the screen: " + t.s + " at " + n(t) + " of " + n(screen));
    else if (t.clip && cut(t, t.clip, 0.6) && !/^\d+$/.test(t.s)) bad.push("word cut off: " + t.s + " at " + n(t) + " in " + n(t.clip));
    for (const b of boxes) if (b.id !== "stick" && over(t, b, 0.6) && cut(t, b, -0.9)) bad.push("word runs out of " + b.id + ": " + t.s + " " + n(t) + " box " + n(b));
    const i = ops.indexOf(t);
    for (let j = i + 1; j < ops.length; j++) {
      const o = ops[j];
      if (o.k === "fill" && over(t, o, 1) && !(o.w >= W - 2 && o.h >= H - 2)) { bad.push("word covered: " + t.s + " " + n(t) + " by " + n(o)); break; }
      if (o.k === "text" && o.s !== t.s && o.s.indexOf("+++") < 0 && over(t, o, 0.6)) bad.push("words on each other: " + t.s + " " + n(t) + " / " + o.s + " " + n(o));
      if (o.k === "icon" && over(t, o, 0.6)) bad.push("icon on a word: " + o.s + " / " + t.s);
    }
  }
  /* the card: the big plate-coloured box of a sheet holds all that is on it */
  const plate = ops.find((o) => o.k === "fill" && o.c === RTL.C.TV.plate.toLowerCase() && o.w > 90 && o.h > 40);
  if (!playing && S.screen !== "menu" && plate) {
    for (const t of texts) if (cut(t, plate, -1)) bad.push("word runs out of the card: " + t.s + " " + n(t) + " card " + n(plate));
    for (const b of boxes) if (b.id !== "mute" && b.id !== "fs" && b.id !== "pause" && cut(b, plate, 0)) bad.push("button runs out of the card: " + b.id + " " + n(b) + " card " + n(plate));
    for (const b of boxes) if ((b.id === "mute" || b.id === "fs") && over(b, plate, 0)) bad.push("card under the corner button " + b.id);
    if (cut(plate, screen, 0)) bad.push("card leaves the screen");
  }
  if (S.screen === "fulltime") {
    const won = S.fullTime.unlocked || [], all = texts.map((t) => t.s).join(" ");
    const want = won.length > 1 ? won.length + " NEW PAINT JOBS" : won.length ? "NEW PAINT JOB: " + won[0] + "!" : S.fullTime.lines[0];
    if (all.indexOf(want) < 0) bad.push("words missing: " + want);
  }
  if (S.screen === "playing" && S.kickoffNo === 1 && M.state === "countdown") {
    const you = texts.find((t) => t.s === "YOU" && t.y > L.playU.y + 15), card = texts.find((t) => t.s === "AMANDLA FC");
    if (you && card && over({ x: you.x, y: you.y, w: 17, h: 24 }, { x: 0, y: card.y - 3, w: W, h: 36 }, 0)) bad.push("the kickoff card lies on your taxi: taxi from " + Math.round(you.y) + ", card from " + Math.round(card.y));
  }
  boxes.forEach((b, i) => {
    if (b.id === "pause" && S.paused) return;
    if (cut(b, screen, b.id === "stick" ? 1 : 0.3)) bad.push("button leaves the screen: " + b.id + " " + n(b) + " of " + n(screen));
    const need = 44 / zoom - 0.5;
    if (L.touch && (b.w * up < need || b.h * up < need)) bad.push("too small to tap: " + b.id + " " + Math.round(b.w * up * zoom) + "x" + Math.round(b.h * up * zoom));
    for (let j = i + 1; j < boxes.length; j++) if (boxes[j].id !== b.id && !(boxes[j].id === "pause" && S.paused) && over(b, boxes[j], 0.01)) bad.push("buttons on each other: " + b.id + " / " + boxes[j].id);
  });
  return Array.from(new Set(bad));
}

/* in the page: arrows and OK only. Every control must be reachable from where focus starts, and focus must always show */
function keys() {
  if (S.screen === "playing" && !S.paused) return [];
  window.BLIND = true;      // focus and press areas are worked out without painting
  const bad = [], press = (code) => { window.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true, cancelable: true })); window.dispatchEvent(new KeyboardEvent("keyup", { code, bubbles: true })); step(1); };
  const ids = () => S.focusItems.map((i) => i.id), start = S.focus;
  if (ids().indexOf(start) < 0) bad.push("no focus to be seen at the start (" + start + ")");
  const seen = {}, todo = [start]; seen[start] = 1;
  while (todo.length) {
    const at = todo.shift();
    for (const k of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]) {
      S.focus = at; press(k);
      if (ids().indexOf(S.focus) < 0) bad.push("focus lost: " + k + " from " + at);
      if (!seen[S.focus]) { seen[S.focus] = 1; todo.push(S.focus); }
    }
  }
  for (const id of ids()) if (!seen[id]) bad.push("arrows cannot reach " + id);
  S.focus = start; step(1);
  /* a click on something that cannot hold focus (the sound button on a card) must not take it away */
  const up = QA.layout.artCss * QA.layout.u, cv = document.getElementById("game"), mute = QA.hits.find((h) => h.id === "mute");
  if (mute) {
    const at = { clientX: (mute.x + 2) * up, clientY: (mute.y + 2) * up, bubbles: true, pointerType: "mouse" };
    for (let i = 0; i < 2; i++) { cv.dispatchEvent(new PointerEvent("pointerdown", at)); cv.dispatchEvent(new PointerEvent("pointerup", at)); }
    step(1);
    if (ids().indexOf(S.focus) < 0) bad.push("focus lost: after a click on the sound button");
  }
  /* Tab to the iMidlalo link, then the arrows: only one thing may look chosen */
  const home = document.getElementById("rtl-home");
  if (S.screen === "menu") {
    home.focus(); press("ArrowUp");
    if (S.focus !== "home" && document.activeElement === home) bad.push("two things look chosen: the iMidlalo link and " + S.focus);
  }
  /* the full-screen button is a real button: OK on it must not press the menu */
  const fs = document.getElementById("rtl-fs");
  if (getComputedStyle(fs).display !== "none") {
    const scr = S.screen; S.focus = start; fs.focus();
    press("Enter");
    if (S.screen !== scr || S.focus !== start) bad.push("OK on the full-screen button pressed " + start + " instead");
  }
  return bad;
}

const browser = await chromium.launch();
let total = 0, looked = 0; const kinds = {};
const report = (size, scr, bad) => {
  looked++;
  for (const b of bad) { total++; const k = b.split(":")[0]; kinds[k] = (kinds[k] || 0) + 1; console.log("  FAULT " + size + " | " + scr + " | " + b); }
};
const todo = SIZES.slice();
async function worker() {
  for (let row = todo.shift(); row; row = todo.shift()) await walk(row);
}
async function walk([size, width, height, dpr, touch, zoom, ua]) {
  for (const calm of [false, true]) {
    if (calm && !/^(360x740|1366x768)$/.test(size)) continue;
    const name = size + (calm ? " reduced motion" : "");
    const c = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: !!touch, isMobile: !!touch, userAgent: ua, reducedMotion: calm ? "reduce" : "no-preference" });
    await c.addInitScript(instrument);
    await c.route(/imidlalo\.co\.za/, (r) => r.abort());
    for (const scr of Object.keys(SCREENS)) {
      if (ONLY && (name + " | " + scr).indexOf(ONLY) < 0) continue;
      const p = await c.newPage();
      p.on("pageerror", (e) => report(name, scr, ["page error: " + e.message]));
      await p.goto("http://127.0.0.1:" + PORT + "/");
      await p.evaluate("step(3);" + SCREENS[scr] + ";step(" + (/^play/.test(scr) ? 2 : 20) + ")");
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await p.evaluate(() => { const s = document.getElementById("splash"); if (s) s.style.display = "none"; });
        await p.screenshot({ path: path.join(SHOTS, (name + "--" + scr).replace(/[^\w-]+/g, "_") + ".png") });
      }
      report(name, scr, (await p.evaluate(look, zoom || 1)).concat(await p.evaluate(keys)));
      await p.close();
    }
    await c.close();
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);
await browser.close();
server.close();
console.log("\n" + looked + " screens looked at, " + total + " faults " + JSON.stringify(kinds));
process.exit(total ? 1 : 0);
