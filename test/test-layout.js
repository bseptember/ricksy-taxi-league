/* Layout check: on a narrow upright phone the sound button (shown on the pause
   sheet) must not sit on top of the score bug. Found on a real Samsung A52. */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const FILES = ["01_constants.js", "02_math.js", "03_sprites.js", "03b_art.js", "04_audio.js", "05_world.js", "06_sim.js", "07_ai.js", "08_events.js", "09_render.js", "10_input.js", "11_camera.js", "12_ui.js"];
function rec() {
  const rects = [];
  const t = { fillStyle: "", globalAlpha: 1, rects };
  return new Proxy(t, {
    get(o, p) {
      if (p in o) return o[p];
      if (p === "fillRect") return (x, y, w, h) => rects.push({ x, y, w, h, c: o.fillStyle });
      if (p === "measureText") return () => ({ width: 10 });
      if (p === "createLinearGradient" || p === "createRadialGradient") return () => ({ addColorStop() {} });
      return () => undefined;
    },
    set(o, p, v) { o[p] = v; return true; },
  });
}
global.window = { history: { state: null, pushState() {}, go() {} }, addEventListener() {}, devicePixelRatio: 2, innerWidth: 390, innerHeight: 844, matchMedia: () => ({ matches: false }), AudioContext: undefined };
global.document = { createElement: (tag) => (tag === "canvas" ? { width: 0, height: 0, getContext: () => rec() } : { style: {}, dataset: {}, addEventListener() {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [] }), getElementById: () => null, addEventListener() {}, querySelector: () => null, readyState: "loading", body: { appendChild() {} }, hidden: false };
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.requestAnimationFrame = () => 0;
const src = FILES.map((f) => fs.readFileSync(path.join(ROOT, "js_parts", f), "utf8")).join("\n;\n");
(0, eval)(src + "\n;globalThis.RTL = RTL;");
const RTL = globalThis.RTL;
RTL.spr._makeCanvas = (w, h) => ({ width: w, height: h, getContext: () => rec() });
RTL.spr.bake();

let passed = 0, failed = 0;
const ok = (c, n) => { if (c) { passed++; console.log("  PASS " + n); } else { failed++; console.log("  FAIL " + n); } };

/* the upright phone layout main builds for a 384 x 718 CSS px screen: 180 x 337 UI units (2 buffer px each), bottom deck */
const UW = 180, UH = 337;
const R = (x, y, w, h) => ({ x, y, w, h });
function L() {
  return { UW, UH, u: 2, artCss: 1.0667, deck: "bottom", touch: true, safe: { t: 3, r: 3, b: 3, l: 3 },
    playU: R(0, 26, UW, 250), btn: { cam: R(120, 300, 24, 15), pause: R(120, 317, 24, 15) },
    stick: null, fs: R(UW - 26, 1, 24, 24), home: null, gauge: R(4, 280, UW - 8, 13), scoreBox: R(2, 1, UW - 30, 24) };
}
const match = { state: "play", score: { blue: 0, orange: 0 }, t: 285, overtime: false };
const cars = [];
function bugRight(scr) {
  const ctx = rec();
  const v = { w: UW, h: UH, L: L(), match, time: 1, cars, ball: { x: 0, y: 0, z: 0 }, cam: { mode: "CAR" }, playerCar: null };
  const ui = { screen: scr, fsShown: true, fsOn: false, muted: false, scoreT: { blue: 9, orange: 9 }, screenT: 1, rm: false, difficulty: 1, _hit: { add() {} } };
  RTL.ui.hud(ctx, v, ui, { add() {} });
  /* the orange team tab is the right-hand end of the bug */
  let right = 0;
  for (const r of ctx.rects) if (/^#ff8a1f$/i.test(r.c) && r.h === 16) right = Math.max(right, r.x + r.w);
  return right;
}
const mute = L().fs.x - 24 - 3;
const right = bugRight("paused");
ok(right > 0, "score bug drawn (orange tab right edge " + right + ")");
ok(right <= mute - 1, "score bug stays clear of the sound button (bug ends " + right + ", button starts " + mute + ")");

console.log("==============================\nPASSED: " + passed + "  FAILED: " + failed);
process.exit(failed ? 1 : 0);
