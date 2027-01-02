/* Full-stack node smoke test: loads ALL js_parts with a fake DOM/canvas and
   asserts bake + drawScene + camera + main-module construction. */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");

const FILES = [
  "01_constants.js", "02_math.js", "03_sprites.js", "03b_art.js", "03c_arenas.js", "04_audio.js",
  "05_world.js", "06_sim.js", "07_ai.js", "08_events.js",
  "09_render.js", "10_input.js", "11_camera.js", "12_ui.js",
];

/* ---- fake 2D context (no-ops, records calls) ---- */
function fakeCtx() {
  const calls = { drawImage: 0, fillRect: 0, path: 0, fillText: 0 };
  return new Proxy({ _calls: calls }, {
    get(t, prop) {
      if (prop === "_calls") return t._calls;
      if (prop === "canvas") return { width: 800, height: 600 };
      return (...args) => {
        if (prop === "drawImage") t._calls.drawImage++;
        if (prop === "fillRect") t._calls.fillRect++;
        if (prop === "fillText") t._calls.fillText++;
        if (prop === "beginPath" || prop === "fill" || prop === "stroke") t._calls.path++;
        if (prop === "createLinearGradient" || prop === "createRadialGradient") return { addColorStop() {} };
        if (prop === "measureText") return { width: 10 };
        return undefined;
      };
    },
    set() { return true; },
  });
}

/* ---- minimal DOM stub ---- */
const listeners = {};
const pushes = [];
const forwards = [];
global.window = {
  history: { state: null, pushState: (st) => { pushes.push(st); }, go: (n) => { if (n > 0) forwards.push(n); } },
  addEventListener: (n, f) => { (listeners[n] = listeners[n] || []).push(f); },
  removeEventListener: () => {},
  devicePixelRatio: 2,
  innerWidth: 390, innerHeight: 844,
  matchMedia: () => ({ matches: false }),
  dispatchEvent: () => {},
  AudioContext: undefined,
};
global.document = {
  createElement: (tag) => {
    if (tag === "canvas") {
      return { width: 0, height: 0, getContext: () => fakeCtx() };
    }
    return {
      style: {}, dataset: {},
      addEventListener: () => {}, appendChild: () => {},
      querySelector: () => null, querySelectorAll: () => [],
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 844 }),
    };
  },
  getElementById: () => ({
    width: 800, height: 600, style: {},
    getContext: () => fakeCtx(),
    addEventListener: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
  }),
  addEventListener: () => {},
  querySelector: () => null,
  readyState: "loading",
  body: { appendChild: () => {} },
  hidden: false,
};
global.localStorage = {
  getItem: () => null, setItem: () => {}, removeItem: () => {},
};
global.requestAnimationFrame = () => 0;

let passed = 0, failed = 0;
const ok = (c, n) => { if (c) { passed++; console.log("  PASS " + n); } else { failed++; console.log("  FAIL " + n); } };

const src = FILES.map((f) => fs.readFileSync(path.join(ROOT, "js_parts", f), "utf8")).join("\n;\n");
(0, eval)(src + "\n;globalThis.RTL = RTL;");

const RTL = globalThis.RTL;
console.log("Loaded RTL v" + RTL.VERSION + " with modules:", Object.keys(RTL).join(", "));

/* ---- fonts + art bake with a fake canvas (no pixel access in node) ---- */
RTL.spr._makeCanvas = (w, h) => ({ width: w, height: h, getContext: () => fakeCtx() });
RTL.spr.bake();
ok(RTL.spr._cache.font_board && RTL.spr._cache.font_derby && RTL.spr._cache.icons, "bitmap fonts + icon atlas baked");
{
  /* DEMOLISHED must not read as OEMOLISHEO: in the display face a D keeps its
     square stem corners and an O stays round */
  const dD = RTL.spr.derbyBits("D"), dO = RTL.spr.derbyBits("O");
  const last = dD.h - 1;
  ok(dD.bits[0][0] === 1 && dD.bits[last][0] === 1, "display face: D has square stem corners");
  ok(dO.bits[0][0] === 0 && dO.bits[last][0] === 0, "display face: O stays round");
  let diff = 0;
  for (let y = 0; y < dD.h; y++) for (let x = 0; x < dD.w; x++) if (dD.bits[y][x] !== dO.bits[y][x]) diff++;
  ok(diff >= 6, "display face: D and O differ at both stem corners (" + diff + " px)");
}
{
  /* W0 D1 L0 must not read as WO D1 LO: the zero has a slash, the O does not */
  const a = RTL.spr.glyphBits("0"), b = RTL.spr.glyphBits("O");
  ok(JSON.stringify(a.bits || a) !== JSON.stringify(b.bits || b), "scoreboard face: 0 and O are different shapes");
  const c = RTL.spr.derbyBits("0"), d = RTL.spr.derbyBits("O");
  ok(JSON.stringify(c.bits) === JSON.stringify(d.bits), "display face (big score digits): the plain 0 is kept");
}
{
  /* the ball stays at least 12 picture pixels wide (with its rim) however far the camera pulls out; physics radius untouched */
  const wide = 2 * RTL.render.ballDrawR(0.05) + 5;
  ok(wide >= 12 && RTL.C.BALL_RADIUS === 0.35, "ball is at least 12 px at the widest camera (" + wide + " px), hit size unchanged");
}
ok(RTL.spr.measure("GOAL!") > 20 && RTL.spr.measure("GOAL!", "d") > 2 * RTL.spr.measure("GOAL!") - 6, "text measures on the pixel grid");
{
  let need = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:-+!%./ ";
  let missing = "";
  for (const ch of need) if (ch !== " " && !RTL.spr._fonts.b.map[ch]) missing += ch;
  ok(missing === "", "every character the UI prints has a glyph (missing: '" + missing + "')");
}
let artThrew = false;
try { RTL.art.bake(); } catch (e) { artThrew = true; console.log(e); }
ok(!artThrew && RTL.art.T.pitch && RTL.art.T.crowd.length === 3 && RTL.art.T.boards, "stadium art bakes (pitch, 3 crowd frames, ad boards)");
{
  const sp = RTL.art.taxi("blue", 8.5, 0.8, 0.3), sp2 = RTL.art.taxi("orange", 8.5, 0.8, 2.1);
  ok(sp.w > 20 && sp.h > 20 && sp2.cv !== undefined, "taxi sprite cells exist for both teams");
}

/* ---- drawScene with fake ctx ---- */
const ctx = fakeCtx();
const world = RTL.world;
const cars = [
  { id: "P1", team: "blue", x: 34, y: 40, z: 0, vx: 0, vy: 0, vz: 0, heading: 1.5, angVel: 0, boost: 50, boostHeld: false, jumping: false, jumpT: 0, airTime: 0, canJump: true, canFlip: true, flip: { active: false, t: 0, dx: 0, dy: 0 }, carrying: false, carryCd: 0, demo: { active: false, t: 0 }, respawnT: 0, onGround: true, wheelspin: 0 },
  { id: "AI", team: "orange", x: 34, y: 65, z: 0, vx: 0, vy: 0, vz: 0, heading: -1.5, angVel: 0, boost: 50, boostHeld: false, jumping: false, jumpT: 0, airTime: 0, canJump: true, canFlip: true, flip: { active: false, t: 0, dx: 0, dy: 0 }, carrying: true, carryCd: 0, demo: { active: false, t: 0 }, respawnT: 0, onGround: true, wheelspin: 0 },
];
const ball = { x: 34, y: 52.5, z: 2, vx: 0, vy: 0, vz: 0, spin: 0, lastTouch: null, guides: [] };
const view = {
  w: 800, h: 600, x0: 0, y0: 0, f: 1, q: 2, cam: { ox: 400, oy: 300, zoom: 4, mode: "CAR", rot: -Math.PI / 4, sq: 0.8 },
  cars, ball, match: { state: "play", score: { blue: 1, orange: 0 }, t: 100 },
  fx: [{ kind: "spark", x: 34, y: 52, z: 1, life: 1, t: 0.2 }],
  camera: { mode: "CAR" }, lightFlicker: 0.7, time: 1.2,
  guides: { active: true, landX: 40, landY: 70, landT: 0.8 },
  trail: [{ x: 34, y: 50, z: 2 }],
  pads: world.boostPads(),
};
let threw = false;
try { RTL.render.drawScene(ctx, view); } catch (e) { threw = true; console.log(e); }
ok(!threw, "drawScene runs without throwing");
ok(ctx._calls.drawImage > 10, "drawScene painted sprites (drawImage x" + ctx._calls.drawImage + ")");

/* ---- pickSizes ---- */
const ps = RTL.render.pickSizes(390, 844, 3);
ok(ps.pixelScale >= 1 && ps.cssW <= 390, "pickSizes mobile sane: " + JSON.stringify(ps));

/* ---- camera ---- */
const cam = { ox: 0, oy: 0, zoom: 4, mode: "CAR", shakeT: 0, shakeAmp: 0 };
RTL.camera.update(cam, cars[0], ball, 0.016, { w: 800, h: 600 });
ok(Number.isFinite(cam.ox) && Number.isFinite(cam.oy) && cam.ready, "CAR cam update finite");
RTL.camera.setMode(cam, "BALL");
RTL.camera.update(cam, cars[0], ball, 0.016, { w: 800, h: 600 });
ok(Number.isFinite(cam.ox) && cam.mode === "BALL", "BALL cam update finite");
RTL.camera.toggle(cam);
ok(cam.mode === "CAR", "toggle cycles back to CAR (TUNNEL retired from cycle)");

/* ---- events ---- */
const g = RTL.events.goal({ score: {} }, "blue", 28);
ok(g.banner === "GOAL!" && g.freezeS > 0, "goal event info");
ok(RTL.events.describe(31) === "TBAGRA!" && RTL.events.describe(9) === "", "describe hype strings");
const ft = RTL.events.fullTime({ overtime: true, score: { blue: 2, orange: 1 }, stats: { shotsBlue: 5, shotsOrange: 3, carryMaxBlue: 4.2, carryMaxOrange: 1.1, demosBlue: 1, demosOrange: 0, savesBlue: 0, savesOrange: 2 } }, {
  played: 12, wins: 7, losses: 3, draws: 2, goals: 24, conceded: 13, form: "WWLWDW", stats: {
    shotsBlue: 5, shotsOrange: 3, carryMaxBlue: 4.2, carryMaxOrange: 1.1, demosBlue: 1, demosOrange: 0, savesBlue: 0, savesOrange: 2, touchesBlue: 10, touchesOrange: 7, topSpeedBlue: 24.8, topSpeedOrange: 18.6, wallDrives: 2, goalTimes: [30, 60]
  }
});
ok(ft.title === "GOLDEN GOAL" && ft.lines.some((l) => l.indexOf("SHOTS 5 - 3") >= 0) && ft.verdict, "fullTime stats lines");

/* ---- audio no-op safety in node ---- */
let aThrew = false;
try {
  RTL.audio.init(); RTL.audio.play("kick"); RTL.audio.music("match");
  RTL.audio.setMuted(true); RTL.audio.update(0.1); RTL.audio.setMuted(false);
} catch (e) { aThrew = true; console.log(e); }
ok(!aThrew, "audio safe no-ops in node");

/* ---- input module shape ---- */
ok(typeof RTL.input.sample === "function" && typeof RTL.input.attach === "function", "input API present");
const snap = RTL.input.sample({});
ok(typeof snap.throttle === "number", "input sample returns snapshot");

/* ---- ui shape ---- */
ok(typeof RTL.ui.hud === "function" && typeof RTL.ui.drawMenu === "function", "ui API present");

/* ---- fx at negative coords (orange-goal confetti spills past y=0) ---- */
{
  const negView = Object.assign({}, view, { fx: [
    { kind: "goalfx", x: -1.3, y: -0.7, z: 1, life: 1, t: 0.1 },
    { kind: "confetti", x: -2.6, y: -0.2, z: 1, life: 1, t: 0.1 },
  ] });
  let negThrew = false;
  try { RTL.render.drawScene(fakeCtx(), negView); } catch (e) { negThrew = true; console.log(e); }
  ok(!negThrew, "drawScene survives fx particles at negative coords");
}

/* ---- TV remotes send keyCode with no `code` ---- */
{
  const I = RTL.input;
  ok(I.keyName({ keyCode: 39, code: "" }) === "ArrowRight" && I.keyName({ keyCode: 13 }) === "Enter" &&
     I.keyName({ keyCode: 10009 }) === "BrowserBack" && I.keyName({ keyCode: 461 }) === "BrowserBack" &&
     I.keyName({ keyCode: 8 }) === "Backspace" && I.keyName({ code: "KeyW", keyCode: 87 }) === "KeyW",
     "keyName maps arrows / Enter / Back from bare keyCodes");
  I.attach({ addEventListener: () => {}, removeEventListener: () => {} });
  const kd = listeners.keydown[listeners.keydown.length - 1], ku = listeners.keyup[listeners.keyup.length - 1];
  kd({ keyCode: 39, preventDefault() {} });
  const s1 = I.sample({});
  ku({ keyCode: 39, preventDefault() {} });
  ok(s1.steer === 1 && I.sample({}).steer === 0, "a remote's right arrow steers (keyCode only)");
  kd({ keyCode: 13, preventDefault() {} });
  const s2 = I.sample({});
  ku({ keyCode: 13, preventDefault() {} });
  ok(s2.boost === true && s2.shootEdge === true && I.sample({}).boost === false, "OK button = shoot on press, boost while held");
  I.dispose();
}

/* ---- main: full time, menus, focus, Back ---- */
{
  (0, eval)(fs.readFileSync(path.join(ROOT, "js_parts", "13_main.js"), "utf8"));
  const M = RTL.main, Q = M.QA;
  M.boot();   // stub DOM: gives main its canvas, no rAF loop runs
  ok(M.S.screen === "menu" && M.S.focus === "playMatch" && Q.match.mode === "attract",
    "boots straight to a live title with PLAY MATCH focused");
  const L = Q.layout;
  ok(L.vw > 0 && L.vh > 0 && L.UW * L.u <= L.vw && L.play.w > 0, "layout: buffer " + L.vw + "x" + L.vh + ", UI grid " + L.UW + "x" + L.UH);

  /* every screen registers its controls, and each has a way out */
  const ids = () => { Q.draw(); return Q.hits.map((h) => h.action); };
  const has = (list, want) => want.every((w) => list.indexOf(w) >= 0);
  Q.frame(16);
  ok(has(ids(), ["playMatch", "freePlay", "controls", "settings", "home", "toggleSound"]), "title: play, free play, controls, settings, hub link, sound");
  M.act("playMatch"); Q.frame(32);
  ok(M.S.screen === "arena" && M.S.focus === "arenaNext" &&
     has(ids(), ["arena:kasi", "arena:karoo", "arena:coast", "arena:roof", "arenaNext", "menu"]), "PLAY MATCH shows the grounds, NEXT focused, BACK present");
  M.act("arenaNext"); Q.frame(40);
  ok(M.S.screen === "matchSetup" && M.S.focus === "kickoff" &&
     has(ids(), ["kickoff", "arenaBack", "diff:0", "diff:3", "assisted", "classic"]), "setup: KICK OFF focused, BACK present");
  ok(Q.backAction() === true && M.S.screen === "arena", "Back on the setup sheet goes back to the grounds");
  ok(Q.backAction() === true && M.S.screen === "menu", "Back on the grounds goes to the title");
  M.act("settings"); Q.frame(48);
  ok(has(ids(), ["toggleSound", "toggleGuides", "cycleCam", "toggleTouch", "menu"]), "settings: four switches + BACK");
  Q.backAction();
  M.act("controls"); Q.frame(64);
  ok(has(ids(), ["menu"]) && Q.backAction() && M.S.screen === "menu", "how-to-play has BACK and closes on Back");
  ok(Q.backAction() === false, "Back on the title is left to the browser (leaves to the hub)");

  /* one history entry per real press, never from popstate */
  const press = () => listeners.pointerup.forEach((f) => f({ clientX: -5, clientY: -5 }));
  const pop = (d) => listeners.popstate.forEach((f) => f({ state: d ? { rtl: d } : null }));
  pushes.length = 0;
  press();
  ok(pushes.length === 0, "no history entry is written on the title");
  M.act("playMatch"); press(); press();
  ok(pushes.length === 1 && Q.nav.depth === 1, "a sheet holds exactly one entry however many presses");
  M.act("arenaNext"); press(); press();
  ok(pushes.length === 2 && Q.nav.depth === 2, "the setup sheet over the grounds holds two, one for each Back");
  M.act("kickoff");
  ok(M.S.screen === "playing" && Q.match.mode === "match", "KICK OFF starts the match");
  press();
  ok(Q.nav.depth === 12, "ONE press in a run banks all twelve entries, so a burst of Backs with no touch stays on the site");
  press(); press(); press();
  ok(pushes.length === 12 && Q.nav.depth === 12, "a run banks up to twelve entries and no more");
  /* (two were already in hand from the grounds and setup sheets) */
  const before = pushes.length;
  forwards.length = 0;
  pop(11);
  ok(M.S.screen === "playing" && M.S.paused === true && pushes.length === before, "Back during a run pauses; popstate writes nothing");
  ok(forwards.join() === "1", "and steps forward onto the entry just left, so the next Back finds them all in hand");
  pop(12);
  ok(M.S.paused === true, "that step forward is not taken for a Back");
  pop(11);
  ok(M.S.screen === "playing" && M.S.paused === false && pushes.length === before, "Back again closes the pause sheet; still in the game");
  forwards.length = 0;
  pop(0);
  ok(M.S.screen === "playing" && M.S.paused === true, "a burst that eats them all still lands inside the game");
  ok(forwards.join() === "12" && pushes.length === before, "and puts all twelve back in hand, writing nothing");
  pop(12);
  ok(has(ids(), ["resume", "restartMatch", "toggleSound", "quit"]), "pause sheet: resume, restart, sound, quit");
  M.act("resume");

  M.startMatch("match");
  ok(Q.match.score.blue === 0 && Q.match.t === RTL.C.MATCH_SECONDS && M.S.screen === "playing", "startMatch resets score and clock");
  Q.match.score.blue = 2; Q.match.score.orange = 1;
  Q.endMatch();
  ok(M.S.screen === "fulltime" && M.S.fullTime && M.S.fullTime.verdict === "YOU WIN", "endMatch puts the full-time result on the session");
  ok(M.S.stats.conceded === 1 && M.S.fullTime.lines.some((l) => l.indexOf("POSSESSION") === 0), "conceded counted from 0, possession labelled as such");
  ok(M.S.focus === "rematch", "full time: REMATCH is focused (retry in one press)");
  const acts = [];
  let ftThrew = false;
  try {
    RTL.ui.drawMenu(fakeCtx(), { w: 180, h: 400, time: 1 }, M.S, { add: (x, y, w, h, a) => acts.push(a) });
    RTL.ui.drawMenu(fakeCtx(), { w: 387, h: 152, time: 1 }, M.S, { add: () => {} });
  } catch (e) { ftThrew = true; console.log(e); }
  ok(!ftThrew && acts.indexOf("rematch") >= 0 && acts.indexOf("menu") >= 0, "full-time screen draws with REMATCH + MENU tap targets");
  ok(M.S.fullTime.lines.slice(1).every((l) => /^GOALS /.test(l) || RTL.ui.parseStat(l)), "every stat line parses into the table");
  let noFtThrew = false;
  try { RTL.ui.drawMenu(fakeCtx(), { w: 180, h: 400, time: 1 }, { screen: "fulltime" }, { add: () => {} }); } catch (e) { noFtThrew = true; console.log(e); }
  ok(!noFtThrew, "full-time screen without a result does not throw");
  M.act("rematch");
  ok(M.S.screen === "playing" && Q.match.score.blue === 0, "REMATCH restarts at once");

  /* a loss is recorded as a loss; save format keeps its keys */
  Q.match.score.blue = 0; Q.match.score.orange = 3;
  let saved = null;
  global.localStorage.setItem = (k, v) => { saved = { k, v: JSON.parse(v) }; };
  Q.endMatch();
  ok(M.S.fullTime.verdict === "YOU LOSE" && M.S.stats.losses === 1 && M.S.stats.form.slice(-2) === "WL", "a defeat lands as YOU LOSE and joins the form line");
  ok(saved && saved.k === RTL.C.SAVE_KEY &&
     ["muted", "guides", "defaultCam", "difficulty", "assisted", "stats", "forceTouch", "skin", "arena"].every((k) => k in saved.v) &&
     Object.keys(saved.v).length === 9, "same save key: the seven old fields plus skin and arena");
  ok(Q.backAction() && M.S.screen === "menu", "Back on full time returns to the title");

  /* HUD draws in every layout without throwing */
  M.startMatch("match");
  let hudThrew = false;
  try {
    for (const sz of [[390, 844], [844, 390], [774, 304], [1280, 720], [1920, 1080]]) {
      window.innerWidth = sz[0]; window.innerHeight = sz[1];
      Q.resize(); Q.frame(1000 + sz[0]); Q.draw();
    }
  } catch (e) { hudThrew = true; console.log(e); }
  ok(!hudThrew, "match HUD draws at phone upright, sideways, 774x304, 720p and 1080p");
  {
    window.innerWidth = 1280; window.innerHeight = 720; window.devicePixelRatio = 1; Q.resize();
    const L2 = Q.layout;
    ok(L2.safe.l >= Math.floor(L2.UW * 0.05) && L2.safe.t >= Math.floor(L2.UH * 0.05), "big screens keep a 5% title-safe margin");
  }

  /* TV remote: arrows + OK reach every control on every screen, at 720p and
     1080p, and nothing a remote can focus sits in the outer 5% */
  {
    const key = (kc) => listeners.keydown.forEach((f) => f({ keyCode: kc, preventDefault() {} }));
    const screens = [
      ["title", () => { M.act("menu"); }],
      ["grounds", () => { M.act("menu"); M.act("playMatch"); }],
      ["setup", () => { M.act("menu"); M.act("playMatch"); M.act("arenaNext"); }],
      ["my taxi", () => { M.act("menu"); M.act("garage"); }],
      ["settings", () => { M.act("menu"); M.act("settings"); }],
      ["how to play", () => { M.act("menu"); M.act("controls"); }],
      ["pause", () => { M.startMatch("match"); M.act("pause"); }],
      ["full time", () => { M.startMatch("match"); Q.endMatch(); }],
    ];
    let tick = 5000;
    for (const sz of [[1280, 720], [1920, 1080]]) {
      window.innerWidth = sz[0]; window.innerHeight = sz[1]; window.devicePixelRatio = 1; Q.resize();
      const L3 = Q.layout;
      const lost = [], edge = [];
      for (const [name, go] of screens) {
        go(); Q.frame(tick += 16);
        const items = Q.hits.filter((h) => !h.noFocus);
        const start = M.S.focus;
        const seen = {}; seen[start] = true;
        const queue = [start];
        while (queue.length) {
          const id = queue.shift();
          for (const kc of [37, 38, 39, 40]) {
            M.S.focus = id; key(kc);
            if (!seen[M.S.focus]) { seen[M.S.focus] = true; queue.push(M.S.focus); }
          }
        }
        M.S.focus = start;
        for (const it of items) {
          if (!seen[it.id]) lost.push(name + ":" + it.id);
          if (it.x < L3.UW * 0.05 - 0.5 || it.y < L3.UH * 0.05 - 0.5 ||
              it.x + it.w > L3.UW * 0.95 + 0.5 || it.y + it.h > L3.UH * 0.95 + 0.5) edge.push(name + ":" + it.id);
        }
        if (!items.length || !start) lost.push(name + ":(nothing focused)");
      }
      ok(lost.length === 0, sz.join("x") + ": every control is reachable with arrows" + (lost.length ? " -> " + lost.join(", ") : ""));
      ok(edge.length === 0, sz.join("x") + ": no control in the outer 5%" + (edge.length ? " -> " + edge.join(", ") : ""));
    }
    /* OK presses the focused control; Back (10009) closes a sheet */
    M.act("menu"); Q.frame(tick += 16);
    key(13); Q.frame(tick += 16);
    ok(M.S.screen === "arena", "OK on the title opens the grounds");
    key(10009);
    ok(M.S.screen === "menu", "the remote's Back key closes it");
    Q.frame(tick += 16); key(13); Q.frame(tick += 16); key(13); Q.frame(tick += 16); key(13);
    ok(M.S.screen === "playing" && Q.match.mode === "match", "OK, OK, OK from the title is a match");
    key(10009);
    ok(M.S.paused === true, "Back during play pauses");
    key(8);
    ok(M.S.paused === false, "Backspace resumes");
    M.act("menu");
  }
}

/* grounds, paint jobs and what the save keeps */
{
  const M = RTL.main, Q = M.QA, C = RTL.C;
  console.log("-- grounds and paint jobs");
  ok(C.ARENAS.length >= 4 && C.SKINS.length >= 7, C.ARENAS.length + " grounds, " + C.SKINS.length + " paint jobs");
  ok(C.SKINS.filter((k) => !k.need).length >= 3 && C.SKINS.filter((k) => k.need).length >= 3, "a few are free, the rest are earned by wins or goals");
  const fresh = { played: 0, wins: 0, goals: 0 };
  ok(RTL.events.paintOpen("pearl", fresh) && !RTL.events.paintOpen("zebra", fresh) && RTL.events.paintOpen("zebra", { wins: 1 }) &&
     !RTL.events.paintOpen("chrome", { goals: 29 }) && RTL.events.paintOpen("chrome", { goals: 30 }) && !RTL.events.paintOpen("nonsense", fresh),
     "a career opens them at the stated number and not before");

  const stored = {};
  global.localStorage.setItem = (k, v) => { stored[k] = v; };
  global.localStorage.getItem = (k) => (k in stored ? stored[k] : null);
  /* a save written by the game before grounds and paint jobs existed */
  stored[C.SAVE_KEY] = JSON.stringify({ muted: false, guides: false, defaultCam: "BALL", difficulty: 3, assisted: false,
    stats: { played: 9, wins: 4, goals: 17, conceded: 8, losses: 3, draws: 2, form: "WLDWW" }, forceTouch: false });
  M.S.skin = "neon"; M.S.arena = "roof";
  M.load();
  ok(M.S.stats.wins === 4 && M.S.stats.goals === 17 && M.S.difficulty === 3 && M.S.assisted === false && M.S.guides === false && M.S.defaultCam === "BALL",
    "an old save loads with its record and settings untouched");
  ok(M.S.skin === "blue" && M.S.arena === "kasi", "and starts on the old ground in the old blue");
  M.act("menu"); M.act("garage");
  M.act("skin:chrome");
  ok(M.S.preview === "chrome" && M.S.skin === "blue", "a locked paint job can be looked at but not worn");
  M.act("skin:shweshwe");
  ok(M.S.skin === "shweshwe" && RTL.art.paint.current === "shweshwe", "an earned one goes straight onto the taxi (17 goals opens SHWESHWE)");
  M.act("menu"); M.act("playMatch"); M.act("arena:coast");
  ok(M.S.arena === "coast" && RTL.art.look.theme.id === "coast" && Q.match.feel === C.ARENAS[2].feel, "picking a ground dresses it and sets how the ball runs");
  const again = JSON.parse(stored[C.SAVE_KEY]);
  ok(again.skin === "shweshwe" && again.arena === "coast" && again.stats.wins === 4, "both are saved beside the old record");
  M.S.skin = "blue"; M.S.arena = "kasi"; M.load();
  ok(M.S.skin === "shweshwe" && M.S.arena === "coast", "and come back after a reload");
  stored[C.SAVE_KEY] = JSON.stringify(Object.assign({}, again, { skin: "chrome", arena: "moon" }));
  M.load();
  ok(M.S.skin === "blue" && M.S.arena === "kasi", "a paint job not yet earned, or a ground that does not exist, falls back");

  /* winning opens paint jobs and the full-time card says so */
  M.S.stats = { played: 0, wins: 0, goals: 0, conceded: 0 }; M.S.arena = "karoo";
  {
    /* the game hands the hard bot its stick: facing east, it still heads straight for a ball to the north */
    const was = M.S.difficulty;
    M.S.difficulty = 3; M.startMatch("match"); Q.match.state = "play"; Q.match.stateT = 0;
    Object.assign(Q.cars[1], { x: 34, y: 80, vx: 0, vy: 0, heading: 0 });
    Object.assign(Q.cars[0], { x: 5, y: 5, vx: 0, vy: 0 });
    Object.assign(Q.ball, { x: 34, y: 55, vx: 0, vy: 0 });
    for (let k = 1; k <= 30; k++) Q.frame(40000 + k * 16);
    ok(Q.cars[1].vy < -3 && Math.abs(Q.cars[1].vx) < -Q.cars[1].vy, "the hard bot drives the way a person does (" + Q.cars[1].vx.toFixed(1) + ", " + Q.cars[1].vy.toFixed(1) + " m/s)");
    M.S.difficulty = was;
  }
  M.startMatch("match");
  Q.match.score.blue = 6; Q.match.score.orange = 0;
  Q.endMatch();
  ok(M.S.fullTime.unlocked.join() === "ZEBRA CROSS,SHWESHWE", "a 6-0 first win opens ZEBRA CROSS and SHWESHWE (" + M.S.fullTime.unlocked.join() + ")");
  M.startMatch("free"); Q.match.score.blue = 40; Q.endMatch();
  ok(M.S.fullTime.unlocked.length === 0 && M.S.stats.goals === 6, "free play opens nothing");

  /* every ground plays: no brown-outs by day, both sides on the same turf, and the game still scores */
  for (const a of C.ARENAS) {
    M.S.arena = a.id; M.S.stats = fresh;
    let dim = 0;
    for (let i = 0; i < 24; i++) { M.startMatch("match"); if (M.S.lightFlicker < 1) dim++; }
    ok(a.night ? true : dim === 0, a.name + ": " + (a.night ? "brown-outs allowed at night (" + dim + " of 24 kickoffs)" : "no brown-out by day"));
    let drew = true;
    try { Q.frame(9000); Q.draw(); M.act("menu"); Q.frame(9016); Q.draw(); } catch (e) { drew = false; console.log(e); }
    ok(drew, a.name + ": match and title draw");
  }
  M.S.arena = "kasi"; M.S.skin = "blue"; M.act("menu");
}

/* frame cost: a taxi facing must never be ray-cast in the middle of a frame once the idle warm-up has run, and
   text must be one drawImage per string (found on a vivo: 86 drawImage calls a frame, hitching on new facings) */
{
  const A = RTL.art;
  ok(typeof A.warm === "function" && A.stats, "art exposes warm() and stats");
  if (A.warm && A.stats) {
    A.taxi("blue", 6, 0.8, 0.1);
    for (let i = 0; i < 400 && A.warm(50); i++) { /* idle warm-up finishes every facing of every atlas in use */ }
    const before = A.stats.cells;
    for (let d = 0; d < A.DIRS; d++) A.taxi("blue", 6, 0.8, d / A.DIRS * Math.PI * 2);
    ok(A.stats.cells === before, "after warm-up all " + A.DIRS + " facings are cached (cells baked during frames: " + (A.stats.cells - before) + ")");
  }
  let calls = 0;
  const ctxN = { drawImage() { calls++; }, save() {}, restore() {}, fillRect() {}, set globalAlpha(v) {}, get globalAlpha() { return 1; } };
  RTL.spr.bake();
  RTL.spr.text(ctxN, "AMANDLA FC SCORES", 4, 4, { color: "#fff", shadow: "#000" });
  calls = 0;
  RTL.spr.text(ctxN, "AMANDLA FC SCORES", 4, 4, { color: "#fff", shadow: "#000" });
  ok(calls <= 1, "a repeated string is one drawImage (" + calls + ")");
}

/* one frame must not ray-cast more than one new taxi facing (a vivo hitched: 195 cells at ~3 ms in a 14 s match) */
{
  const A = RTL.art;
  if (A.frameStart) {
    A.frameStart(); A.taxi("orange", 8.5, 0.8, 0); A.warm(1e9);   // a donor zoom that is already fully built
    A.frameStart();
    const c0 = A.stats.cells;
    for (let d = 0; d < A.DIRS; d++) A.taxi("orange", 9, 0.8, d / A.DIRS * Math.PI * 2);
    ok(A.stats.cells - c0 <= 2, "one frame bakes at most 2 new facings (baked " + (A.stats.cells - c0) + ")");
    for (let f = 0; f < 120; f++) { A.frameStart(); for (let d = 0; d < A.DIRS; d++) A.taxi("orange", 9, 0.8, d / A.DIRS * Math.PI * 2); }
    ok(A.stats.cells - c0 >= A.DIRS, "and over later frames every facing still gets built (" + (A.stats.cells - c0) + ")");
  } else ok(false, "art exposes frameStart()");
}

/* seen on a phone: a finger on BACK brought up the title, and the same tap then opened the iMidlalo link under it */
{
  const got = {};
  const link = { addEventListener: (n, f) => { got[n] = f; } };
  const click = (detail) => { let stopped = false; if (got.click) got.click({ detail, preventDefault: () => { stopped = true; } }); return got.click ? stopped : null; };
  if (RTL.main.guardLink) RTL.main.guardLink(link);
  ok(click(1) === true, "a tap that began on another screen does not open the iMidlalo link");
  if (got.pointerdown) got.pointerdown({});
  ok(click(1) === false, "a tap that begins on the link opens it");
  ok(click(1) === true, "and the next stray one is stopped again");
  ok(click(0) === false, "Enter from a keyboard or a remote still opens it");
}

console.log("\n==============================");
console.log(`PASSED: ${passed}  FAILED: ${failed}`);
if (failed) process.exit(1);
