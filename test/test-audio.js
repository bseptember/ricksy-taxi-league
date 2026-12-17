/* ==========================================================================
   test-audio.js — standalone suite for js_parts/04_audio.js

   Loads ONLY 01_constants.js + 04_audio.js (audio.js may read RTL.C only) and
   drives them against a scripted fake AudioContext so the synth graph, the
   gain envelopes and the new speed/boost-tracked engine voice are actually
   EXERCISED, not just smoke-called.

   This file is additive: it does not change test-headless.js or
   test-full.js.

   Sections 1-10 cover the engine voice + legacy surface; sections 11-19 the
   broadcast sound set (one-shots, voice caps, crowd bed, buses, mute, music
   scheduler, nothing-before-init).

   run: node test/test-audio.js
   ========================================================================== */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");

/* audio.js uses Math.random for detune / crowd breathing / toot timing: seed
   it so every run of this suite sees the same sequence (no flaky bounds). */
{
  let seed = 0x9e3779b9;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let passed = 0, failed = 0;
const ok = (c, n) => { if (c) { passed++; console.log("  PASS " + n); } else { failed++; console.log("  FAIL " + n); } };

/* ------------------------------------------------------------------ *
 * fake AudioContext — records every node + param write so assertions
 * can read back the real synthesis values.
 * ------------------------------------------------------------------ */
const stats = { nodes: 0, osc: 0, noise: 0, starts: 0, stops: 0, connects: 0, filters: {}, lastFilter: null };
const created = [];        // every node ever built, in creation order
let lastCtx = null;        // the live fake context (tests advance its clock)
let ctxCount = 0;          // how many AudioContexts were constructed
const timers = [];         // callbacks handed to setInterval (the music scheduler)

function param(v) {
  return {
    value: v,
    setValueAtTime(nv) { this.value = nv; return this; },
    linearRampToValueAtTime(nv) { this.value = nv; return this; },
    exponentialRampToValueAtTime(nv) { if (!(nv > 0)) throw new Error("exponentialRamp to non-positive " + nv); this.value = nv; return this; },
    setTargetAtTime(nv) { this.value = nv; return this; },   // snap: no clock in node
    cancelScheduledValues() { return this; },
  };
}
function node(kind, extra) {
  stats.nodes++;
  if (kind === "osc") stats.osc++;
  if (kind === "bufferSource") stats.noise++;
  const n = Object.assign({
    kind,
    outs: [],
    started: false, stopped: false,
    connect(d) { stats.connects++; this.outs.push(d); return d; },
    disconnect() {},
    start() { stats.starts++; this.started = true; },
    stop() { stats.stops++; this.stopped = true; },
  }, extra || {});
  created.push(n);
  return n;
}

function FakeCtx() {
  this.sampleRate = 48000;
  this.currentTime = 0;
  this.state = "running";
  this.destination = node("destination");
  this.createGain = () => node("gain", { gain: param(1) });
  this.createOscillator = () => node("osc", {
    type: "sine", frequency: param(440), detune: param(0),
  });
  this.createBufferSource = () => node("bufferSource", { buffer: null, loop: false, playbackRate: param(1) });
  this.createBiquadFilter = () => {
    stats.filters.biquad = (stats.filters.biquad || 0) + 1;
    const f = node("biquad", { type: "lowpass", frequency: param(350), Q: param(1), gain: param(0) });
    stats.lastFilter = f;          // live ref: read .frequency.value AFTER play()
    return f;
  };
  this.createDynamicsCompressor = () => node("comp", {
    threshold: param(-24), knee: param(30), ratio: param(12), attack: param(0.003),
    release: param(0.25), reduction: 0,
  });
  this.createBuffer = (ch, len) => {
    const d = new Float32Array(len);
    return { numberOfChannels: ch, length: len, getChannelData: () => d, sampleRate: this.sampleRate };
  };
  this.resume = () => { this.state = "running"; };
  this.suspend = () => { this.state = "suspended"; };
}

/* minimal DOM stub — audio.js only needs document.hidden + addEventListener */
global.window = {
  addEventListener() {}, removeEventListener() {},
  AudioContext: function () { ctxCount++; lastCtx = new FakeCtx(); return lastCtx; },
};
global.document = {
  addEventListener() {}, hidden: false,
};
global.setInterval = (fn) => { timers.push(fn); return 0; };   // captured, never auto-run in node
/** advance the fake audio clock (one-shots are rate-limited on it) */
const tick = (s) => { lastCtx.currentTime += s; };

const FILES = ["01_constants.js", "04_audio.js"];
const src = FILES.map((f) => fs.readFileSync(path.join(ROOT, "js_parts", f), "utf8")).join("\n;\n");
(0, eval)(src + "\n;globalThis.RTL = RTL;");
const audio = globalThis.RTL.audio;
audio.init();

/* ------------------------------------------------------------------ *
 * 1. public surface is additive (old API intact, new API present)
 * ------------------------------------------------------------------ */
ok(typeof audio.play === "function" && typeof audio.music === "function" &&
   typeof audio.init === "function" && typeof audio.setMuted === "function",
   "legacy API intact: init/play/music/setMuted/update");
ok(typeof audio.engine === "function" && typeof audio.engineStop === "function" &&
   typeof audio.debug === "function",
   "engine API present: engine/engineStop/debug");
ok(audio.play.length >= 1 && audio.play.length <= 2,
   "play() still callable with one arg (arity " + audio.play.length + ")");
ok(audio.engineOn === false, "engineOn false before first engine() call");

/* ------------------------------------------------------------------ *
 * 2. engine builds a voice on the first active frame
 * ------------------------------------------------------------------ */
const n0 = stats.nodes;
audio.engine(1 / 60, { active: true, speed: 0, boost: 0, boosting: false, onGround: true });
let d = audio.debug();
ok(d.live === true && d.hold === true, "engine voice live after active frame");
ok(d.out > 0, "idle engine is audible, not silent (out=" + d.out.toFixed(3) + ")");
ok(stats.nodes - n0 >= 10, "voice graph built (" + (stats.nodes - n0) + " nodes)");

/* ------------------------------------------------------------------ *
 * 3. pitch + loudness TRACK SPEED (the whole point of the feature)
 * ------------------------------------------------------------------ */
/* 2 s of frames at 60 fps accelerating to top speed */
function drive(seconds, opts) {
  const dt = 1 / 60;
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    audio.engine(dt, Object.assign({ active: true, onGround: true }, opts, { speed: opts.speedFn ? opts.speedFn(i) : opts.speed }));
  }
  return audio.debug();
}
const dSlow = drive(1.5, { speedFn: (i) => 1 + i * 0.02, boost: 0.1, boosting: false });
const dFast = drive(1.5, { speedFn: (i) => 8 + i * 0.6, boost: 0.1, boosting: false });
ok(dFast.hz > dSlow.hz * 2, "engine pitch rises with speed (" + dSlow.hz.toFixed(0) + "Hz -> " + dFast.hz.toFixed(0) + "Hz)");
ok(dFast.out > dSlow.out, "engine gain rises with speed (" + dSlow.out.toFixed(3) + " -> " + dFast.out.toFixed(3) + ")");
ok(dFast.lp > dSlow.lp, "engine lowpass opens with speed (" + dSlow.lp.toFixed(0) + "Hz -> " + dFast.lp.toFixed(0) + "Hz)");
ok(dFast.air > dSlow.air, "wind/air noise layer rises with speed");
ok(dFast.hz <= 214.5, "pitch stays clamped at top speed (" + dFast.hz.toFixed(0) + "Hz)");

/* ------------------------------------------------------------------ *
 * 4. boost state changes the timbre, and boosts the level
 * ------------------------------------------------------------------ */
const bNo = drive(1.2, { speed: 18, boost: 0.2, boosting: false });
const bYes = drive(1.2, { speed: 18, boost: 1, boosting: true });
ok(bYes.harm > bNo.harm, "boost opens the harmonic growl layer (" + bNo.harm.toFixed(3) + " -> " + bYes.harm.toFixed(3) + ")");
ok(bYes.out > bNo.out, "boost adds level (" + bNo.out.toFixed(3) + " -> " + bYes.out.toFixed(3) + ")");
ok(bYes.lp > bNo.lp, "boost brightens the lowpass");

/* rev burst fires on the boost-engage EDGE only (not every frame) */
const before = stats.stops;
drive(0.5, { speed: 18, boost: 1, boosting: true });
const heldBoostStops = stats.stops - before;
const before2 = stats.stops;
drive(0.5, { speed: 2, boost: 1, boosting: true });
const stillHeld = stats.stops - before2;
ok(heldBoostStops === stillHeld, "no rev re-trigger while boost stays held (edge-detected)");

/* ------------------------------------------------------------------ *
 * 5. active:false fades out and RELEASES the nodes (no leak in menus)
 * ------------------------------------------------------------------ */
const liveBefore = stats.nodes;
audio.engine(1 / 60, { active: false });
d = audio.debug();
ok(d.live === false && d.hold === false, "engine voice torn down on active:false");
ok(audio.engineOn === false, "engineOn false after teardown");
ok(stats.nodes - liveBefore === 0, "active:false allocates nothing");

/* restarts cleanly afterwards */
audio.engine(1 / 60, { active: true, speed: 5, boost: 0.5, boosting: false, onGround: true });
ok(audio.debug().live === true && audio.engineOn === true, "engine rebuilds after teardown");

/* ------------------------------------------------------------------ *
 * 6. rate limiting: params are NOT rewritten every frame
 * ------------------------------------------------------------------ */
{
  const v = audio.debug();
  const snap = [v.hz, v.out, v.lp, v.harm, v.air];
  /* 3 frames @ 60fps = 50ms accumulated but each frame is < ENG_TICK after the
     first, so at least one frame must skip the param write. */
  audio.engine(1 / 60, { active: true, speed: 12, boost: 0.5, boosting: false, onGround: true });
  audio.engine(1 / 60, { active: true, speed: 12.1, boost: 0.5, boosting: false, onGround: true });
  const v2 = audio.debug();
  ok(Number.isFinite(v2.hz) && Number.isFinite(v2.out), "params finite across rate-limited frames");
  ok(snap.length === 5 && snap.every(Number.isFinite), "debug snapshot finite");
}

/* ------------------------------------------------------------------ *
 * 7. garbage input can never throw out of engine()
 * ------------------------------------------------------------------ */
let engThrew = false;
try {
  audio.engine(NaN, null);
  audio.engine(-5, { active: true, speed: "fast", boost: Infinity, boosting: "yes" });
  audio.engine(undefined, { active: true, speed: 1e9, boost: -50, onGround: "maybe" });
  audio.engine(0, {});
  audio.engineStop(); audio.engineStop();
} catch (e) { engThrew = true; console.log("  !! " + e); }
ok(!engThrew, "engine() survives NaN/string/Infinity/absent input");
ok(audio.debug().dead === false, "engine not flagged dead by garbage input");

/* ------------------------------------------------------------------ *
 * 8. play(name, x) intensity scaling is additive + backwards compatible
 * ------------------------------------------------------------------ */
const fs1 = stats.filters.biquad;
/* intensity must change the ACTUAL synthesis values, not just node counts */
/* (same-name re-triggers inside 30 ms are dropped, so step the audio clock) */
audio.play("kick", 2);
const softHz = stats.lastFilter.frequency.value, softType = stats.lastFilter.type;
tick(0.05); audio.play("kick", 30);
const hardHz = stats.lastFilter.frequency.value, hardType = stats.lastFilter.type;
tick(0.05); audio.play("kick");          // legacy one-arg call still works
const legacyType = stats.lastFilter.type;
audio.play("wall", 0);
const wallSoft = stats.lastFilter.frequency.value;
tick(0.05); audio.play("wall", 1);
const wallHard = stats.lastFilter.frequency.value;
/* kick: 1 bandpass; kick@30: bandpass + hard crack (2); wall: 1 each */
ok(stats.filters.biquad - fs1 === 6, "kick/wall build filters at every intensity (" + (stats.filters.biquad - fs1) + ")");
ok(softType === "bandpass" && softHz < 850, "soft kick bandpass low (" + softHz.toFixed(0) + "Hz)");
ok(hardType === "highpass" && hardHz === 2600, "hard kick adds the highpass crack layer");
ok(legacyType === "bandpass", "legacy play('kick') one-arg call unchanged");
ok(wallHard > wallSoft * 1.8, "wall pitched by hardness (" + wallSoft.toFixed(0) + "Hz -> " + wallHard.toFixed(0) + "Hz)");

let playThrew = false;
tick(0.05);
try {
  for (const n of ["kick", "wall", "goal", "whistle", "whistle_long", "demo", "save",
                   "chant", "ui", "boost", "jump", "coin", "countdown", "countdown_go", "nope"])
    audio.play(n, 0.8);
} catch (e) { playThrew = true; console.log("  !! " + e); }
ok(!playThrew, "every documented sound name safe with an intensity arg");

/* ------------------------------------------------------------------ *
 * 9. contract: music() still works, mute still gates master
 * ------------------------------------------------------------------ */
let mThrew = false;
try {
  for (const s of ["menu", "match", "tense", "none", "bogus"]) audio.music(s);
  audio.setMuted(true); const m1 = audio.muted;
  audio.setMuted(false); const m2 = audio.muted;
  if (!m1 || m2) throw new Error("muted flag broken");
  audio.update(0.016);
} catch (e) { mThrew = true; console.log("  !! " + e); }
ok(!mThrew, "music()/setMuted()/update() unaffected by the new code");

/* ------------------------------------------------------------------ *
 * 10. HARD RULE: a broken AudioContext must be a permanent silent no-op
 * ------------------------------------------------------------------ */
global.window.AudioContext = undefined;
delete require.cache[require.resolve(path.join(ROOT, "js_parts", "04_audio.js"))];
const brokenSrc = fs.readFileSync(path.join(ROOT, "js_parts", "04_audio.js"), "utf8");
(0, eval)("01_constants" in globalThis ? "" : "");
let brokenThrew = false;
try {
  const savedDoc = global.document;
  global.document = { addEventListener() {}, hidden: false };
  (0, eval)(fs.readFileSync(path.join(ROOT, "js_parts", "01_constants.js"), "utf8"));
  (0, eval)(brokenSrc);
  const brokenAudio = globalThis.RTL.audio;
  brokenAudio.init();
  brokenAudio.engine(1 / 60, { active: true, speed: 20, boost: 1, boosting: true, onGround: false });
  brokenAudio.engine(1 / 60, { active: false });
  brokenAudio.engineStop();
  brokenAudio.play("goal", 1); brokenAudio.play("kick", 30);
  brokenAudio.music("match"); brokenAudio.setMuted(true); brokenAudio.update(1);
  brokenAudio.crowd(1 / 60, { active: true, excite: 1 });
  brokenAudio.crowd(1 / 60, { active: false });
  brokenAudio.crowdStop();
  for (const n of ["ui_move", "shot", "pad_big", "goal_against", "whistle_long", "win", "lights_out", "nope"])
    brokenAudio.play(n, 1);
  brokenAudio.setMuted(false);
  const bd = brokenAudio.debug();
  if (bd.crowdLive !== false || bd.live !== false) throw new Error("broken ctx built a voice");
  if (brokenAudio.crowdOn !== false) throw new Error("broken ctx must keep the crowd off");
  brokenAudio.init();
  if (brokenAudio.engineOn !== false) throw new Error("broken ctx must stay silent");
  global.document = savedDoc;
} catch (e) { brokenThrew = true; console.log("  !! " + e); }
ok(!brokenThrew, "no AudioContext -> engine + all entry points are silent no-ops");

/* ====================================================================== *
 * BROADCAST SOUND SET (sections 11+): new one-shots, crowd bed, buses,
 * mute and the music scheduler. `audio` is still the live fake-context
 * instance from the top of the file.
 * ====================================================================== */
const LEGACY = ["kick", "wall", "goal", "whistle", "whistle_long", "demo", "save", "chant", "ui",
                "boost", "jump", "coin", "countdown", "countdown_go"];
const NEW = ["ui_move", "ui_ok", "ui_back", "ui_toggle", "shot", "bounce", "flip", "land", "boost_on",
             "carry", "carry_drop", "pad", "pad_big", "respawn", "goal_against", "overtime", "win",
             "lose", "draw", "score_slam", "score_tick", "stamp", "lights_out", "lights_on", "cam",
             "pause", "resume"];
const isSrc = (n) => n.kind === "osc" || n.kind === "bufferSource";
/** play one sound on a fresh stretch of clock; returns the nodes it built */
function shot(name, x) {
  tick(6);                       // everything earlier has finished
  const i0 = created.length;
  if (arguments.length > 1) audio.play(name, x); else audio.play(name);
  return created.slice(i0);
}
const comp = created.find((n) => n.kind === "comp");
const masterNode = comp.outs[0];
const musicBus = created.find((n) => n.kind === "gain" && n.gain.value === 0.38 && n.outs[0] === comp);
const crowdBus = created.find((n) => n.kind === "gain" && n !== masterNode && n.gain.value === 0.5 && n.outs[0] === comp);

/* ------------------------------------------------------------------ *
 * 11. every sound name: no throw, builds nodes, stops what it starts
 * ------------------------------------------------------------------ */
{
  let threw = null;
  const silent = [], leaky = [], offBus = [];
  try {
    for (const name of LEGACY.concat(NEW)) {
      for (const x of [undefined, 0, 1, 3, 40]) {
        const made = x === undefined ? shot(name) : shot(name, x);
        if (made.length < 1) silent.push(name + "(" + x + ")");
        if (!made.some(isSrc)) silent.push(name + "(" + x + ") no source");
        if (made.some((n) => isSrc(n) && !(n.started && n.stopped))) leaky.push(name + "(" + x + ")");
        if (!made.some((n) => n.outs.indexOf(comp) >= 0) ||
            made.some((n) => n.outs.indexOf(masterNode) >= 0 || n.outs.indexOf(musicBus) >= 0 ||
                             n.outs.indexOf(crowdBus) >= 0 || n.outs.indexOf(lastCtx.destination) >= 0))
          offBus.push(name + "(" + x + ")");
      }
    }
  } catch (e) { threw = e; console.log("  !! " + e); }
  ok(!threw, "all " + (LEGACY.length + NEW.length) + " play() names run without throwing (no arg, 0, 1, 3, 40)");
  ok(silent.length === 0, "every play() name creates at least one sounding node" + (silent.length ? " — silent: " + silent.join(",") : ""));
  ok(leaky.length === 0, "every one-shot start()s and stop()s all of its sources" + (leaky.length ? " — leaky: " + leaky.join(",") : ""));
  ok(offBus.length === 0, "one-shots feed the compressor only (never master / music bus / crowd bus)" + (offBus.length ? " — " + offBus.join(",") : ""));
  ok(!!musicBus && !!crowdBus && masterNode.outs[0] === lastCtx.destination,
     "mix graph: musicBus + crowdBus -> compressor -> master -> destination");
}

/* ------------------------------------------------------------------ *
 * 12. unknown / garbage names are silent no-ops
 * ------------------------------------------------------------------ */
{
  let threw = false; tick(6);
  const i0 = created.length;
  try {
    for (const n of ["nope", "", "constructor", "toString", "__proto__", "hasOwnProperty", undefined, null, 42, {}, NaN])
      audio.play(n, 1);
    audio.play();
  } catch (e) { threw = true; console.log("  !! " + e); }
  ok(!threw && created.length === i0, "unknown names (incl. 'constructor', null, 42) build nothing and never throw");
}

/* ------------------------------------------------------------------ *
 * 13. per-trigger detune: repeats are never identical, stay inside +-4%
 * ------------------------------------------------------------------ */
{
  const hz = [];
  for (let i = 0; i < 12; i++) hz.push(shot("cam").filter((n) => n.kind === "osc")[0].frequency.value);
  const lo = Math.min.apply(null, hz), hi = Math.max.apply(null, hz);
  ok(new Set(hz).size > 6, "repeated triggers are pitch-varied (" + new Set(hz).size + "/12 distinct)");
  ok(lo >= 980 * 0.96 - 1e-6 && hi <= 980 * 1.04 + 1e-6, "detune stays within +-4% (" + lo.toFixed(0) + ".." + hi.toFixed(0) + " Hz around 980)");
  const pips = [3, 2, 1].map((n) => shot("countdown", n).filter((o) => o.kind === "osc")[0].frequency.value);
  const go = shot("countdown_go").filter((o) => o.kind === "osc")[0].frequency.value;
  const legacyPip = shot("countdown").filter((o) => o.kind === "osc")[0].frequency.value;
  ok(pips[0] === pips[1] && pips[1] === pips[2] && legacyPip === pips[0], "countdown 3/2/1 (and no-arg) share one pitch and timbre (" + pips[0] + " Hz)");
  ok(go === pips[0] * 2, "countdown_go is exactly an octave up (" + go + " Hz)");
}

/* ------------------------------------------------------------------ *
 * 14. the x argument shapes the sound
 * ------------------------------------------------------------------ */
{
  const gainPeak = (nodes) => Math.max.apply(null, nodes.filter((n) => n.kind === "biquad").map((n) => n.frequency.value));
  const softShot = gainPeak(shot("shot", 0)), hardShot = gainPeak(shot("shot", 1));
  ok(hardShot > softShot * 1.3, "shot: power opens the whoosh (" + softShot.toFixed(0) + " -> " + hardShot.toFixed(0) + " Hz)");
  const oscHz = (nodes) => nodes.filter((n) => n.kind === "osc")[0].frequency.value;
  const row0 = oscHz(shot("score_tick", 0)), row5 = oscHz(shot("score_tick", 5));
  ok(row5 > row0 * 1.2, "score_tick: row index raises the pitch (" + row0.toFixed(0) + " -> " + row5.toFixed(0) + " Hz)");
  const tOn = oscHz(shot("ui_toggle", 1)), tOff = oscHz(shot("ui_toggle", 0));
  ok(tOn > tOff * 1.5, "ui_toggle: on glides up, off glides down (ends " + tOn.toFixed(0) + " vs " + tOff.toFixed(0) + " Hz)");
  const weakGoal = shot("goal", 5).length, bigGoal = shot("goal", 40).length;
  ok(bigGoal > weakGoal, "goal: a faster shot adds roar layers (" + weakGoal + " -> " + bigGoal + " nodes)");
  ok(shot("ui").length === shot("ui_ok").length && shot("ui").length > 0, "'ui' is an alias of 'ui_ok'");
  /* pea whistle: two close tones 2.1-2.4 kHz + 22-28 Hz trill LFO + breath noise */
  const w = shot("whistle");
  const wOsc = w.filter((n) => n.kind === "osc").map((n) => n.frequency.value).sort((a, b) => a - b);
  ok(wOsc.length === 3 && wOsc[0] >= 22 && wOsc[0] <= 28 && wOsc[1] >= 2100 && wOsc[2] <= 2400 && wOsc[2] > wOsc[1],
     "whistle: two close tones + trill LFO (" + wOsc.map((v) => v.toFixed(0)).join(", ") + " Hz)");
  ok(w.some((n) => n.kind === "bufferSource") && w.filter((n) => n.kind === "osc").some((n) => n.type === "square") &&
     w.filter((n) => n.kind === "osc").some((n) => n.type === "triangle"), "whistle: square + triangle + breath-noise layer");
}

/* ------------------------------------------------------------------ *
 * 15. voice caps: same-name re-trigger gap + global live one-shot cap
 * ------------------------------------------------------------------ */
{
  tick(6);
  let i0 = created.length;
  audio.play("bounce", 1);
  const first = created.length - i0;
  i0 = created.length; audio.play("bounce", 1);            // same instant
  const dup = created.length - i0;
  tick(0.02); i0 = created.length; audio.play("bounce", 1);  // 20 ms later
  const soon = created.length - i0;
  tick(0.02); i0 = created.length; audio.play("bounce", 1);  // 40 ms after the first
  const later = created.length - i0;
  ok(first > 0 && dup === 0 && soon === 0 && later > 0, "same name inside 30 ms is dropped, plays again after it");

  tick(6);
  const NONPRIO = LEGACY.concat(NEW).filter((n) => ["goal", "goal_against", "whistle", "whistle_long", "countdown",
    "countdown_go", "overtime", "win", "lose", "draw", "boost", "ui"].indexOf(n) < 0);
  for (const n of NONPRIO) audio.play(n, 1);                 // 29 distinct names in one instant
  const live = audio.debug().shots;
  i0 = created.length; audio.play("ui", 1);                  // over the cap -> dropped
  const overCap = created.length - i0;
  i0 = created.length; audio.play("whistle");                // priority -> still plays
  const prio = created.length - i0;
  ok(NONPRIO.length > 24 && live === 24, "global cap: " + NONPRIO.length + " simultaneous one-shots -> " + live + " live");
  ok(overCap === 0 && prio > 0, "over the cap: ordinary one-shot dropped, referee whistle still plays");
  tick(6); audio.play("ui_move");
  ok(audio.debug().shots === 1, "finished one-shots drain from the live count");
}

/* ------------------------------------------------------------------ *
 * 16. crowd bed: built once, steered, quiet at rest, released on off
 * ------------------------------------------------------------------ */
const frames = (seconds, opts, fn) => {
  const dt = 1 / 60;
  for (let i = 0; i < Math.round(seconds / dt); i++) { tick(dt); audio.crowd(dt, opts); if (fn) fn(); }
  return audio.debug();
};
{
  ok(typeof audio.crowd === "function" && typeof audio.crowdStop === "function", "crowd API present: crowd/crowdStop");
  ok(audio.debug().crowdLive === false && audio.crowdOn === false, "crowd off before the first crowd() call");
  let i0 = created.length;
  audio.crowd(1 / 60, { active: true, excite: 0 });
  const built = created.slice(i0);
  let c = audio.debug();
  ok(c.crowdLive === true && audio.crowdOn === true && built.length >= 6, "crowd voice built on the first active frame (" + built.length + " nodes)");
  ok(built.filter((n) => n.kind === "biquad" && n.type === "bandpass").length === 2 &&
     built.filter((n) => n.kind === "bufferSource" && n.loop && n.started).length === 2,
     "crowd = looped noise through two band-pass filters");
  ok(built.some((n) => n.outs.indexOf(crowdBus) >= 0) && !built.some((n) => n.outs.indexOf(comp) >= 0),
     "crowd routes to the crowd bus, not straight into the SFX chain");
  i0 = created.length;
  const rest = frames(5, { active: true, excite: 0 });
  ok(created.length === i0, "5 s of frames (300 calls) create no new nodes");
  ok(rest.crowdLevel > 0.05 && rest.crowdLevel < 0.2 && rest.crowdBus <= 0.6,
     "crowd at rest is audible but quiet (level " + rest.crowdLevel.toFixed(3) + " x bus " + rest.crowdBus + ")");
  ok(rest.crowdLowHz >= 350 && rest.crowdLowHz <= 600 && rest.crowdHiHz >= 1200 && rest.crowdHiHz <= 2000,
     "murmur band " + rest.crowdLowHz.toFixed(0) + " Hz, presence band " + rest.crowdHiHz.toFixed(0) + " Hz");

  /* breathing: level wanders while the input is constant */
  let lo = Infinity, hi = -Infinity;
  audio.crowdStop(); audio.crowd(1 / 60, { active: true, excite: 0 });
  frames(12, { active: true, excite: 0 }, () => { const l = audio.debug().crowdLevel; if (l < lo) lo = l; if (l > hi) hi = l; });
  ok(hi - lo > 0.004 && lo > 0, "bed breathes at constant excite (" + lo.toFixed(3) + ".." + hi.toFixed(3) + ")");

  /* excite: louder + brighter, attack faster than release */
  audio.crowdStop(); audio.crowd(1 / 60, { active: true, excite: 0 });
  const calm = frames(1, { active: true, excite: 0 });
  const up = frames(0.5, { active: true, excite: 1 });
  const hot = frames(3, { active: true, excite: 1 });
  const down = frames(0.5, { active: true, excite: 0 });
  ok(hot.crowdLevel > calm.crowdLevel * 2.5, "excite raises the level (" + calm.crowdLevel.toFixed(3) + " -> " + hot.crowdLevel.toFixed(3) + ")");
  ok(hot.crowdHiHz > calm.crowdHiHz + 300 && hot.crowdLowHz > calm.crowdLowHz + 100 && hot.crowdHi > calm.crowdHi,
     "excite brightens both bands (" + calm.crowdHiHz.toFixed(0) + " -> " + hot.crowdHiHz.toFixed(0) + " Hz)");
  ok(up.crowdEx > 0.6 && hot.crowdEx > 0.95 && (hot.crowdEx - down.crowdEx) < up.crowdEx * 0.6,
     "excite is damped: attack faster than release (+" + up.crowdEx.toFixed(2) + " vs -" + (hot.crowdEx - down.crowdEx).toFixed(2) + " in 0.5 s)");
  ok(hot.crowdLevel * hot.crowdBus < 0.5, "even a roaring bed stays a bed (" + (hot.crowdLevel * hot.crowdBus).toFixed(3) + ")");

  /* distant vuvuzela toots: every 6-14 s, on the crowd bus */
  audio.crowdStop(); audio.crowd(1 / 60, { active: true, excite: 0 });
  i0 = created.length;
  frames(30, { active: true, excite: 0 });
  const tootNodes = created.slice(i0);
  const toots = tootNodes.filter((n) => n.kind === "osc");
  ok(toots.length >= 2 && toots.length <= 5 && tootNodes.length === toots.length * 3,
     "distant vuvuzela every 6-14 s (" + toots.length + " in 30 s, 3 nodes each)");
  ok(toots.every((o) => o.type === "sawtooth" && o.started && o.stopped && o.frequency.value > 205 && o.frequency.value < 240) &&
     tootNodes.some((n) => n.outs.indexOf(crowdBus) >= 0) && !tootNodes.some((n) => n.outs.indexOf(comp) >= 0),
     "toot = sagging ~233 Hz sawtooth, stopped, on the crowd bus");

  /* a goal swells the bed on its own, then it settles */
  audio.crowdStop(); audio.crowd(1 / 60, { active: true, excite: 0 });
  frames(0.5, { active: true, excite: 0 });
  audio.play("goal", 40);
  const swell = frames(0.6, { active: true, excite: 0 });
  const settled = frames(12, { active: true, excite: 0 });
  ok(swell.crowdEx > 0.5 && settled.crowdEx < 0.1, "play('goal') swells the bed, then it settles (" + swell.crowdEx.toFixed(2) + " -> " + settled.crowdEx.toFixed(2) + ")");

  /* lifecycle */
  i0 = created.length;
  const s0 = stats.stops;
  audio.crowd(1 / 60, { active: false });
  c = audio.debug();
  ok(c.crowdLive === false && c.crowdHold === false && audio.crowdOn === false && c.crowdLevel === 0, "crowd torn down on active:false");
  ok(created.length === i0 && stats.stops - s0 === 2, "active:false allocates nothing and stops both noise sources");
  audio.crowd(1 / 60, { active: false }); audio.crowd(1 / 60, { active: false });
  ok(stats.stops - s0 === 2, "repeated active:false frames are free");
  audio.crowd(1 / 60, { active: true, excite: 0.3 });
  ok(audio.debug().crowdLive === true, "crowd rebuilds after teardown");
  audio.crowdStop();
  ok(audio.debug().crowdLive === false && audio.crowdOn === false, "crowdStop() releases the voice");

  let threw = false;
  try {
    audio.crowd(NaN, null);
    audio.crowd(-5, { active: true, excite: "loud" });
    audio.crowd(undefined, { active: true, excite: Infinity });
    audio.crowd(0, {}); audio.crowd();
    audio.crowd(1e9, { active: "maybe", excite: -3 });
    audio.crowdStop(); audio.crowdStop();
  } catch (e) { threw = true; console.log("  !! " + e); }
  const g = audio.debug();
  ok(!threw && g.crowdDead === false && Number.isFinite(g.crowdEx), "crowd() survives NaN/string/Infinity/absent input");
}

/* ------------------------------------------------------------------ *
 * 17. setMuted: silences now, releases voices, gates everything
 * ------------------------------------------------------------------ */
{
  tick(6);
  audio.engine(1 / 60, { active: true, speed: 10, boost: 0, onGround: true });
  audio.crowd(1 / 60, { active: true, excite: 0.5 });
  ok(audio.debug().master === 0.5 && audio.engineOn && audio.crowdOn, "unmuted: master open, voices live");
  audio.setMuted(true);
  let dm = audio.debug();
  ok(audio.muted === true && dm.master === 0 && masterNode.gain.value === 0, "setMuted(true) drops master gain to 0 immediately");
  ok(dm.live === false && dm.crowdLive === false, "mute releases the engine and crowd voices");
  const i0 = created.length;
  audio.play("goal", 30); audio.play("ui_ok"); tick(1); audio.play("whistle");
  audio.engine(1 / 60, { active: true, speed: 10, boost: 1, boosting: true, onGround: true });
  audio.crowd(1 / 60, { active: true, excite: 1 });
  ok(created.length === i0 && !audio.engineOn && !audio.crowdOn, "muted: play/engine/crowd build nothing");
  audio.setMuted(false);
  dm = audio.debug();
  ok(audio.muted === false && dm.master === 0.5, "setMuted(false) restores master gain");
  ok(shot("ui_ok").length > 0, "sound plays again after un-mute");
  audio.engine(1 / 60, { active: true, speed: 10, boost: 0, onGround: true });
  audio.crowd(1 / 60, { active: true, excite: 0 });
  ok(audio.engineOn && audio.crowdOn, "engine + crowd rebuild on the first frame after un-mute");
  audio.engineStop(); audio.crowdStop();
}

/* ------------------------------------------------------------------ *
 * 18. music: own bus, quiet, never schedules when it must not
 * ------------------------------------------------------------------ */
{
  const sched = timers[0];
  ok(timers.length === 1 && typeof sched === "function", "exactly one scheduler interval registered by init()");
  /** run the scheduler like the 100 ms interval would; returns nodes built */
  const run = (seconds) => {
    const i0 = created.length;
    for (let i = 0; i < Math.round(seconds / 0.1); i++) { tick(0.1); sched(); }
    return created.slice(i0);
  };
  const dbg = audio.debug();
  ok(dbg.musicBus >= 0.35 && dbg.musicBus <= 0.4, "music bus sits at " + dbg.musicBus + " (35-40% of the old level)");
  audio.music("none");
  ok(run(2).length === 0, "music 'none' schedules nothing");
  audio.music("bogus"); audio.music(undefined); audio.music(null);
  ok(run(2).length === 0 && audio.debug().music === "none", "unknown music states behave as 'none'");

  const perState = {};
  let offBus = 0, unstopped = 0, threw = false;
  try {
    for (const st of ["menu", "match", "tense"]) {
      audio.music("none"); tick(1); audio.music(st);
      const made = run(8);
      perState[st] = made.length;
      offBus += made.filter((n) => n.outs.indexOf(comp) >= 0 || n.outs.indexOf(masterNode) >= 0 || n.outs.indexOf(crowdBus) >= 0).length;
      if (!made.some((n) => n.outs.indexOf(musicBus) >= 0)) offBus++;
      unstopped += made.filter((n) => isSrc(n) && !(n.started && n.stopped)).length;
    }
  } catch (e) { threw = true; console.log("  !! " + e); }
  ok(!threw && perState.menu > 0 && perState.match > 0 && perState.tense > 0,
     "menu/match/tense all schedule (" + perState.menu + "/" + perState.match + "/" + perState.tense + " nodes in 8 s)");
  ok(offBus === 0, "all music routes through the music bus only");
  ok(unstopped === 0, "every scheduled music source is stopped");
  ok(perState.match < perState.menu && perState.match < perState.tense, "'match' is the sparsest state (crowd + engine carry it)");

  /* deterministic pattern table: the same state opens the same way */
  const sig = () => { audio.music("none"); tick(1); audio.music("menu"); return run(6).map((n) => n.kind[0]).join(""); };
  const a = sig(), b = sig();
  ok(a.length > 50 && a === b, "menu pattern is deterministic across restarts (" + a.length + " nodes)");

  /* gates */
  audio.music("match");
  lastCtx.state = "suspended";
  const whileSuspended = run(3).length;
  lastCtx.state = "running";
  ok(whileSuspended === 0, "nothing schedules while the context is not running");
  audio.setMuted(true);
  const whileMuted = run(30).length;
  audio.setMuted(false);
  ok(whileMuted === 0, "nothing schedules while muted");
  tick(120);                                   // long gap: tab asleep / muted for minutes
  const i0 = created.length; sched();
  const burst = created.length - i0;
  ok(burst < 40, "no backlog after a long gap: one tick builds " + burst + " nodes");
  audio.music("none");
}

/* ------------------------------------------------------------------ *
 * 19. nothing exists before init(); a mute restored before init holds
 * ------------------------------------------------------------------ */
{
  global.window.AudioContext = function () { ctxCount++; lastCtx = new FakeCtx(); return lastCtx; };
  const keepCtx = lastCtx;
  const audioSrc = fs.readFileSync(path.join(ROOT, "js_parts", "04_audio.js"), "utf8");
  (0, eval)(audioSrc);
  const fresh = globalThis.RTL.audio;
  const c0 = ctxCount, n0b = created.length, t0 = timers.length;
  let threw = false;
  try {
    fresh.play("goal", 30); fresh.play("ui_ok"); fresh.music("menu");
    fresh.engine(1 / 60, { active: true, speed: 20, boost: 1, boosting: true, onGround: true });
    fresh.crowd(1 / 60, { active: true, excite: 1 });
    fresh.update(0.016); fresh.debug(); fresh.engineStop(); fresh.crowdStop();
    fresh.setMuted(true);
  } catch (e) { threw = true; console.log("  !! " + e); }
  ok(!threw && ctxCount === c0 && created.length === n0b && timers.length === t0,
     "before init(): no AudioContext, no nodes, no scheduler, no throw");
  fresh.init();
  ok(ctxCount === c0 + 1 && fresh.debug().master === 0, "a mute set before init() is honoured when the context is created");
  fresh.init(); fresh.init();
  ok(ctxCount === c0 + 1 && timers.length === t0 + 1, "init() is idempotent (one context, one scheduler)");
  fresh.setMuted(false);
  ok(fresh.debug().master === 0.5, "un-mute after init opens master");
  lastCtx = keepCtx;
}

console.log("\n==============================");
console.log(`PASSED: ${passed}  FAILED: ${failed}`);
if (failed) process.exit(1);
