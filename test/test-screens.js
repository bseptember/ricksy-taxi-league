/* Menus and the in-match overlay, checked by watching what gets drawn where:
   two rough spots found on phones, then the ground and paint job choosers.
   node test/test-screens.js [dir-with-js_parts] */
"use strict";
const fs = require("fs");
const path = require("path");
const DIR = path.resolve(process.argv[2] || path.join(__dirname, "..", "js_parts"));
const FILES = fs.readdirSync(DIR).filter((f) => /\.js$/.test(f) && f < "13").sort();

function rec() {
  const t = { fillStyle: "", globalAlpha: 1 };
  return new Proxy(t, {
    get(o, p) {
      if (p in o) return o[p];
      if (p === "measureText") return () => ({ width: 10 });
      return () => undefined;
    },
    set(o, p, v) { o[p] = v; return true; },
  });
}
global.window = { history: { state: null, pushState() {}, go() {} }, addEventListener() {}, devicePixelRatio: 2, innerWidth: 774, innerHeight: 304, matchMedia: () => ({ matches: false }) };
global.document = { createElement: (tag) => (tag === "canvas" ? { width: 0, height: 0, getContext: () => rec() } : { style: {}, dataset: {}, addEventListener() {}, appendChild() {}, querySelector: () => null }), getElementById: () => null, addEventListener() {}, querySelector: () => null, readyState: "loading", body: { appendChild() {} }, hidden: false };
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
global.requestAnimationFrame = () => 0;
(0, eval)(FILES.map((f) => fs.readFileSync(path.join(DIR, f), "utf8")).join("\n;\n") + "\n;globalThis.RTL = RTL;");
const RTL = globalThis.RTL;
RTL.spr._makeCanvas = (w, h) => ({ width: w, height: h, getContext: () => rec() });
RTL.spr.bake();

let passed = 0, failed = 0;
const ok = (c, n) => { if (c) { passed++; console.log("  PASS " + n); } else { failed++; console.log("  FAIL " + n); } };

/* watch the lettering */
let texts = [], icons = [];
const realText = RTL.spr.text, realIcon = RTL.spr.icon;
RTL.spr.text = function (ctx, str, x, y, o) {
  const scale = (o && o.scale) || 1, font = o && o.font;
  const w = RTL.spr.measure(String(str), font) * scale;
  const align = o && o.align;
  texts.push({ str: String(str), x: align === "center" ? x - w / 2 : align === "right" ? x - w : x, y, w, h: (font === "d" ? 14 : 7) * scale });
  return realText.apply(this, arguments);
};
RTL.spr.icon = function (ctx, name, x, y, o) { icons.push({ name, x, y }); return realIcon.apply(this, arguments); };

const R = (x, y, w, h) => ({ x, y, w, h });
/* a sideways phone, 774 x 304 CSS px: side decks, 2 CSS px per UI px */
function side() {
  return { UW: 387, UH: 152, u: 2, artCss: 1, deck: "sides", touch: true, safe: { t: 3, r: 3, b: 3, l: 3 },
    playU: R(74, 0, 222, 152), btn: {}, stick: null, fs: R(358, 3, 24, 24), home: null, gauge: null, scoreBox: R(4, 3, 66, 46), left: null, right: null };
}
/* an upright phone, 390 x 844 */
function up() {
  return { UW: 195, UH: 422, u: 2, artCss: 1, deck: "bottom", touch: true, safe: { t: 3, r: 3, b: 3, l: 3 },
    playU: R(0, 26, 195, 264), btn: {}, stick: null, fs: R(169, 1, 24, 24), home: null, gauge: R(4, 295, 187, 13), scoreBox: R(2, 1, 165, 24), bottom: null, top: null };
}
function session(extra) {
  return Object.assign({ screen: "menu", screenT: 9, ftT: 9, rm: false, difficulty: 1, assisted: true, muted: false, guides: true, defaultCam: "CAR",
    fsShown: true, scoreT: { blue: 9, orange: 9 }, stats: { played: 0, wins: 0, goals: 0, conceded: 0 }, skin: "blue", preview: "blue", arena: "kasi" }, extra);
}
function menu(layout, ui) {
  texts = []; icons = [];
  const hits = [];
  const hit = { add(x, y, w, h, action, o) { hits.push({ x, y, w, h, action, id: (o && o.id) || action, noFocus: !!(o && o.noFocus) }); } };
  const v = { w: layout.UW, h: layout.UH, L: layout, match: { state: "play", score: { blue: 0, orange: 0 }, t: 285 }, time: 1, cam: {}, playerCar: null, cars: [], ball: null };
  RTL.ui.drawMenu(rec(), v, ui, hit);
  return { hits, texts, icons };
}
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

console.log("-- the arrow on a chosen settings row must not sit on its label");
{
  const d = menu(side(), session({ screen: "settings", focus: "toggleSound" }));
  const chev = d.icons.find((i) => i.name === "right"), label = d.texts.find((t) => t.str === "SOUND");
  ok(chev && label && chev.x + RTL.spr.iconW("right") + 1 <= label.x, "SOUND starts clear of the arrow (arrow " + (chev && chev.x) + ", word " + (label && label.x) + ")");
}

console.log("-- the countdown must not cover the YOU tag over your taxi");
{
  texts = []; icons = [];
  const L = side();
  const car = { x: 34, y: 20, z: 0, vx: 0, vy: 0, heading: 1.57, boost: 45, boostHeld: false, carrying: false, demo: { active: false, t: 0 } };
  /* camera: the taxi a little under the middle of the picture, as in a kickoff */
  RTL.render.drawScene(rec(), { w: 444, h: 304, x0: 148, y0: 0, f: 1, q: 2, cam: { ox: 0, oy: 0, zoom: 6, rot: 0, sq: 0.8 }, cars: [], ball: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    match: { state: "countdown", score: { blue: 0, orange: 0 }, t: 300 }, fx: [], lightFlicker: 1, time: 1, pads: [], juice: null, rm: false });
  const P = RTL.render.toScreen(34, 20, 3.4);
  const wantX = (L.playU.x + L.playU.w / 2) * 2, wantY = L.playU.h * 0.52 * 2;
  RTL.render.drawScene(rec(), { w: 444, h: 304, x0: 148, y0: 0, f: 1, q: 2, cam: { ox: wantX - P.x, oy: wantY - P.y, zoom: 6, rot: 0, sq: 0.8 }, cars: [], ball: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    match: { state: "countdown", score: { blue: 0, orange: 0 }, t: 300 }, fx: [], lightFlicker: 1, time: 1, pads: [], juice: null, rm: false });
  const v = { w: L.UW, h: L.UH, L, match: { state: "countdown", stateT: 2.5, score: { blue: 0, orange: 0 }, t: 300 }, time: 1, cam: {}, playerCar: car, cars: [car], ball: { x: 34, y: 22, z: 0.35 } };
  RTL.ui.hud(rec(), v, session({ screen: "playing", kickoffNo: 1, countdown: "3", countT: 0.3 }), { add() {} });
  const you = texts.filter((t) => t.str === "YOU" && t.y > 30).pop(), three = texts.filter((t) => t.str === "3").pop();
  ok(you && three, "both are on screen");
  ok(you && three && !overlap(three, { x: you.x - 4, y: you.y - 2, w: you.w + 8, h: you.h + 4 }),
    "the number ends above the tag (number " + (three && three.y + "-" + (three.y + three.h)) + ", tag from " + (you && you.y - 2) + ")");
}

console.log("-- the empty-tank warning fits its gauge, sideways and upright");
for (const L of [Object.assign(side(), { gauge: R(309, 30, 75, 15) }), up()]) {
  texts = []; icons = [];
  const car = { x: 34, y: 20, z: 0, vx: 0, vy: 0, heading: 1.57, boost: 0, boostHeld: false, carrying: false, demo: { active: false, t: 0 } };
  const v = { w: L.UW, h: L.UH, L, match: { state: "play", stateT: 0, score: { blue: 0, orange: 0 }, t: 200 }, time: 1, cam: {}, playerCar: car, cars: [car], ball: { x: 34, y: 22, z: 0.35 } };
  RTL.ui.hud(rec(), v, session({ screen: "playing", kickoffNo: 2, boostDry: 0.4 }), { add() {} });
  const t = texts.find((s) => s.str.indexOf("EMPTY") === 0);
  ok(t && t.x >= L.gauge.x + 10 && t.x + t.w <= L.gauge.x + L.gauge.w, '"' + (t && t.str) + '" sits inside the gauge (' + (t && t.x) + ".." + (t && t.x + t.w) + " of " + L.gauge.x + ".." + (L.gauge.x + L.gauge.w) + ")");
}

console.log("-- the new cards on a phone, upright and sideways: 44 px, on the screen, not on top of each other");
/* the narrowest common phones: 360 x 640 upright and 667 x 320 sideways */
const small = () => Object.assign(up(), { UW: 180, UH: 320, fs: R(154, 1, 24, 24) });
const low = () => Object.assign(side(), { UW: 333, UH: 160, fs: R(304, 3, 24, 24) });
for (const [shape, make] of [["390x844", up], ["774x304", side], ["360x640", small], ["667x320", low]]) {
  for (const [screen, want] of [["menu", RTL.C.ARENAS.length * 0 + 6], ["arena", RTL.C.ARENAS.length + 2], ["garage", RTL.C.SKINS.length + 1], ["matchSetup", 8]]) {
    const L = make();
    if (screen === "menu") L.playU = R(0, 0, L.UW, L.UH);
    const d = menu(L, session({ screen: screen, focus: "x" }));
    const a = d.hits.filter((h) => h.id !== "mute");
    const tiny = a.filter((h) => h.h * L.artCss * L.u < 44 || h.w * L.artCss * L.u < 44);
    const off = a.filter((h) => h.x < 0 || h.y < 0 || h.x + h.w > L.UW || h.y + h.h > L.UH);
    let clash = [];
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) if (overlap(a[i], a[j])) clash.push(a[i].id + "/" + a[j].id);
    const mute = d.hits.find((h) => h.id === "mute");
    if (mute) for (const h of a) if (overlap(h, mute)) clash.push(h.id + "/mute");
    ok(a.length >= want && !tiny.length && !off.length && !clash.length,
      shape + " " + screen + ": " + a.length + " controls" + (tiny.length ? ", small: " + tiny.map((h) => h.id) : "") + (off.length ? ", off screen: " + off.map((h) => h.id) : "") + (clash.length ? ", overlapping: " + clash : ""));
  }
}

console.log("-- a card's name must not run into the little lamps beside it (seen on a 360 px phone)");
for (const [shape, make] of [["360x640", small], ["390x844", up], ["774x304", side]]) {
  for (const screen of ["arena", "matchSetup", "garage"]) {
    const rects = [], L = make(), ctx = rec();
    ctx.fillRect = (x, y, w, h) => rects.push({ x, y, w, h });
    RTL.ui.drawMenu(ctx, { w: L.UW, h: L.UH, L, match: { state: "play", score: { blue: 0, orange: 0 }, t: 285 }, time: 1, cam: {}, playerCar: null, cars: [], ball: null }, session({ screen, focus: "x" }), { add() {} });
    const lamps = rects.filter((r) => r.w === 3 && r.h === 5);
    const name = rects.filter((r) => r.h <= 2 && r.w >= 40 && lamps.some((l) => r.y < l.y + l.h && l.y < r.y + r.h));
    const hit = lamps.filter((l) => name.some((r) => overlap(l, r)));
    ok(!hit.length, shape + " " + screen + ": " + (hit.length ? hit.length + " lamps under the name strip" : "the name and the lamps are apart"));
  }
}

console.log("-- a short sideways screen (vivo, address bar and bottom bar both showing: 689 x 219): every button on it");
{
  const short = () => Object.assign(side(), { UW: 345, UH: 110, playU: R(67, 0, 211, 110), fs: R(316, 3, 24, 24) });
  for (const screen of ["menu", "arena", "matchSetup", "garage", "settings", "controls", "paused"]) {
    const d = menu(short(), session({ screen, focus: "x" }));
    const a = d.hits.filter((h) => h.id !== "mute" && h.id !== "fs");
    const off = a.filter((h) => h.y + h.h > 110 || h.x + h.w > 345);
    const small = a.filter((h) => h.h < 22 || h.w < 22);
    let clash = [];
    for (let i = 0; i < d.hits.length; i++) for (let j = i + 1; j < d.hits.length; j++) if (overlap(d.hits[i], d.hits[j])) clash.push(d.hits[i].id + "/" + d.hits[j].id);
    ok(a.length > 0 && !off.length && !small.length && !clash.length, screen + ": " + a.length + " buttons" + (off.length ? ", OFF THE SCREEN: " + off.map((h) => h.id + " to " + (h.y + h.h) * 2) : "") + (small.length ? ", small: " + small.map((h) => h.id) : "") + (clash.length ? ", overlapping: " + clash : ""));
  }
}

console.log("-- on a TV the key hints name the buttons a remote has (it showed SHIFT, SPACE, F and C)");
{
  const desk = () => ({ UW: 480, UH: 270, u: 4, artCss: 1, deck: "none", touch: false, safe: { t: 3, r: 3, b: 3, l: 3 }, playU: R(0, 0, 480, 270), btn: {}, stick: null, fs: null, home: null, gauge: R(4, 250, 100, 13), scoreBox: null });
  const car = { x: 34, y: 20, z: 0, vx: 0, vy: 0, heading: 1.57, boost: 45, boostHeld: false, carrying: false, demo: { active: false, t: 0 } };
  const words = (ua) => {
    window.navigator = { userAgent: ua };
    texts = [];
    const L = desk(), v = { w: L.UW, h: L.UH, L, match: { state: "play", stateT: 0, firstDriveT: 1, score: { blue: 0, orange: 0 }, t: 290 }, time: 1, cam: {}, playerCar: car, cars: [car], ball: { x: 34, y: 22, z: 0.35 } };
    RTL.ui.hud(rec(), v, session({ screen: "playing", kickoffNo: 1 }), { add() {} });
    const bar = texts.map((x) => x.str);
    const help = menu(desk(), session({ screen: "controls", focus: "x" })).texts.map((x) => x.str);
    return { bar, help };
  };
  const tv = words("Mozilla/5.0 (SMART-TV; LINUX; Tizen 5.0) AppleWebKit/537.36 Version/5.0 TV Safari/537.36");
  const pc = words("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/158.0");
  const keys = ["SHIFT", "SPACE", "F", "C"];
  ok(tv.bar.includes("OK") && tv.bar.includes("SHOOT") && tv.bar.includes("BOOST") && !keys.some((k) => tv.bar.includes(k)), "TV match bar: " + tv.bar.slice(-8).join(" "));
  ok(!keys.some((k) => tv.help.includes(k)) && tv.help.includes("OK"), "TV how-to-play card has remote buttons only");
  ok(keys.every((k) => pc.bar.includes(k) && pc.help.includes(k)), "a computer keeps its keyboard hints");
}

console.log("-- the goal nets hang from the crossbar and the ad boards read the right way up");
{
  const seen = [], fills = [];
  const ctx = (() => { const base = rec(); let tr = [1, 0, 0, 1, 0, 0], path = [];
    return new Proxy(base, { get(o, p) {
      if (p === "setTransform") return (...a) => { tr = a; };
      if (p === "drawImage") return (img, ...a) => { seen.push({ img, tr, h: a.length > 4 ? a[3] : 0 }); };
      if (p === "beginPath") return () => { path = []; };
      if (p === "moveTo" || p === "lineTo") return (x, y) => { path.push([x, y]); };
      if (p === "fill") return () => { fills.push({ style: o.fillStyle, path }); };
      return o[p];
    }, set(o, p, v) { o[p] = v; return true; } });
  })();
  const T = RTL.art.T, car = { id: "P1", team: "blue", x: 34, y: 30, z: 0, vx: 0, vy: 0, heading: 0.6, boost: 45, boostHeld: false, carrying: false, demo: { active: false, t: 0 } };
  RTL.render.drawScene(ctx, { w: 480, h: 270, x0: 0, y0: 0, f: 1, q: 2, cam: { ox: 100, oy: 60, zoom: 6, rot: -0.02, sq: 0.72 }, cars: [car], ball: { x: 34, y: 8, z: 0.35, vx: 0, vy: 0, vz: 0 },
    match: { state: "play", score: { blue: 0, orange: 0 }, t: 200 }, fx: [], lightFlicker: 1, time: 1, pads: [], juice: null, rm: false });
  const boards = seen.filter((s) => s.img === T.boards), kerb = seen.filter((s) => s.img === T.boardBack);
  ok(boards.length > 0 && boards.every((s) => s.tr[3] > 0), "ad boards: top row at the top (" + boards.length + " drawn)");
  ok(kerb.length > 0 && kerb.every((s) => s.tr[3] > 0), "near kerb: top edge at the top");
  const bar = RTL.render.toScreen(34, 0, 2.44).y, grass = RTL.render.toScreen(34, 0, 0).y;
  const sets = [T.net.blue, T.net.orange];
  const nets = seen.filter((s) => sets.some((n) => s.img === n.back || s.img === n.side) && s.tr[5] < RTL.render.toScreen(34, 20, 0).y);
  ok(nets.length > 0 && nets.every((s) => s.tr[5] + s.tr[3] * s.h <= grass + 1 && s.tr[3] > 0), "far net: from the bar down to the grass (" + nets.length + " drawn)");

  console.log("-- each floodlight shadow is joined to the taxi, not a loose tile beside it");
  const c = RTL.render.toScreen(car.x, car.y, 0);
  const inside = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], k = (b[0] - a[0]) * (c.y - a[1]) - (b[1] - a[1]) * (c.x - a[0]); if (Math.abs(k) < 1e-6) continue; if (s && Math.sign(k) !== s) return false; s = Math.sign(k); } return true; };
  const shades = fills.filter((f) => /^rgba\(4,10,8/.test(f.style) && f.path.length >= 4);
  ok(shades.length >= 5 && shades.every((f) => inside(f.path)), shades.filter((f) => inside(f.path)).length + " of " + shades.length + " shadows reach under the taxi");
}

console.log("-- the key hints wait until GO! has gone");
{
  texts = [];
  const L = { UW: 480, UH: 270, u: 4, artCss: 1, deck: "none", touch: false, safe: { t: 3, r: 3, b: 3, l: 3 }, playU: R(0, 0, 480, 270), btn: {}, stick: null, fs: null, home: null, gauge: R(4, 250, 100, 13), scoreBox: null };
  const car = { x: 34, y: 20, z: 0, vx: 0, vy: 0, heading: 1.57, boost: 45, boostHeld: false, carrying: false, demo: { active: false, t: 0 } };
  const v = { w: L.UW, h: L.UH, L, match: { state: "play", stateT: 0, firstDriveT: 0.2, score: { blue: 0, orange: 0 }, t: 299 }, time: 1, cam: {}, playerCar: car, cars: [car], ball: { x: 34, y: 22, z: 0.35 } };
  RTL.ui.hud(rec(), v, session({ screen: "playing", kickoffNo: 1, countdown: "GO!", countT: 0.2 }), { add() {} });
  ok(texts.some((t) => t.str === "GO!") && !texts.some((t) => t.str === "DRIVE"), "no hints under GO!");
}

console.log("-- the smallest phones (320 x 568 upright, 568 x 320 sideways): words stay in their box, buttons on the screen");
{
  const tiny = () => Object.assign(up(), { UW: 160, UH: 284, fs: R(134, 1, 24, 24), scoreBox: R(2, 1, 130, 24), playU: R(0, 26, 160, 156), gauge: R(4, 187, 152, 13) });
  const flat = () => Object.assign(side(), { UW: 284, UH: 160, fs: R(257, 3, 24, 24), playU: R(62, 0, 143, 160), scoreBox: R(3, 3, 56, 46) });
  const ft = { title: "FULL TIME", verdict: "YOU LOSE", won: "loss", score: "10-12", mode: "match", unlocked: [], career: { played: 2, wins: 1, draws: 0, losses: 1, winRate: 50, form: "WL" },
    lines: ["THE DERBY ENDS ALL SQUARE!", "GOALS 10 - 12", "SHOTS 1 - 2", "POSSESSION 50%", "TOP CARRY 1.0s - 2.0s", "TOP SPEED 122 - 97 KM/H", "SAVES 0 - 0", "DEMOS 0 - 0"] };
  for (const [shape, make] of [["320x568", tiny], ["568x320", flat]]) {
    for (const screen of ["menu", "arena", "garage", "matchSetup", "settings", "controls", "fulltime"]) {
      const L = make(), d = menu(L, session({ screen, focus: "x", fullTime: ft })), bad = [];
      for (const h of d.hits) if (h.x < 0 || h.y < 0 || h.x + h.w > L.UW || h.y + h.h > L.UH) bad.push(h.id + " off the screen");
      for (const t of d.texts) {
        if (t.str.indexOf("+++") >= 0) continue;
        if (t.x < 1 || t.x + t.w > L.UW - 1 || t.y + t.h > L.UH) bad.push(t.str + " cut off");
        for (const h of d.hits) if (overlap(t, h) && (t.x < h.x + 1 || t.x + t.w > h.x + h.w - 1)) bad.push(t.str + " runs out of " + h.id);
      }
      if (screen === "fulltime") {
        const a = d.texts.find((t) => t.str === "10"), b = d.texts.find((t) => t.str === "12");
        if (overlap(a, b)) bad.push("10 and 12 on each other");
      }
      ok(!bad.length, shape + " " + screen + (bad.length ? ": " + bad.join(", ") : ""));
    }
  }
  texts = [];
  const L = flat(), car = { x: 34, y: 20, z: 0, vx: 0, vy: 0, heading: 1.57, boost: 45, boostHeld: false, carrying: false, demo: { active: false, t: 0 } };
  const v = { w: L.UW, h: L.UH, L, match: { state: "goal", stateT: 1, score: { blue: 10, orange: 12 }, t: 200 }, time: 1, cam: {}, playerCar: car, cars: [car], ball: { x: 34, y: 22, z: 0.35 } };
  RTL.ui.hud(rec(), v, session({ screen: "playing", kickoffNo: 2, banner: { text: "GOAL!", sub: "IBHOKISI FC SCORES  128 KM/H", tag: "", t: 1, total: 1.8, big: true, team: "orange" } }), { add() {} });
  const subs = texts.filter((t) => /SCORES|KM\/H/.test(t.str) && t.y > 100);
  ok(subs.length && subs.every((t) => t.x >= L.playU.x && t.x + t.w <= L.playU.x + L.playU.w), "568x320 goal: who scored and how fast is not cut off");
  ok(!texts.some((a) => texts.some((b) => a.str === "AMA" && b.str === "YOU" && overlap(a, b))), "568x320 score of ten: YOU does not lie on AMA");
}

console.log("\n==============================\nPASSED: " + passed + "  FAILED: " + failed);
process.exit(failed ? 1 : 0);
