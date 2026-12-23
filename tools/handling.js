/* How hard is the taxi to drive? Scripted drivers against the real engine.
   node tools/handling.js [dir-with-js_parts] [--matches N]
   The same drivers run on any copy of the engine, so two copies compare fairly:
     drills   turn round, turn a corner, let go, catch the ball, score alone, walls
     matches  a scripted player (screen stick, 0.2 s slow hands) against the AI
     ai       AI against AI (the opponent's own strength)                      */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), crypto = require("crypto");
const args = process.argv.slice(2);
const DIR = path.resolve(args[0] && args[0][0] !== "-" ? args[0] : path.join(__dirname, "..", "js_parts"));
const N = args.indexOf("--matches") >= 0 ? +args[args.indexOf("--matches") + 1] : 40;
const ARENA = args.indexOf("--arena") >= 0 ? args[args.indexOf("--arena") + 1] : "";

const ctx = { console, Math, Object, Array, JSON, Number, String };
vm.createContext(ctx);
const src = ["01_constants.js", "02_math.js", "05_world.js", "06_sim.js", "07_ai.js", "08_events.js"]
  .map((f) => fs.readFileSync(path.join(DIR, f), "utf8")).join("\n;\n");
vm.runInContext(src + "\n;this.RTL = RTL;", ctx);
if (process.env.EASE && ctx.RTL.C.EASE) Object.assign(ctx.RTL.C.EASE, JSON.parse(process.env.EASE));
/* try other bot numbers: BOT='{"3":{"speed":0.9}}' */
if (process.env.BOT) { const o = JSON.parse(process.env.BOT); for (const k in o) Object.assign(ctx.RTL.ai.TUNE[+k], o[k]); }
const RTL = ctx.RTL, C = RTL.C, m = RTL.mathx, W = RTL.world, sim = RTL.sim, ai = RTL.ai, events = RTL.events;
const DT = C.FIXED_DT;

const mkCar = (id, team) => ({ id, team, x: 34, y: 38, z: 0, vx: 0, vy: 0, vz: 0, heading: Math.PI / 2, angVel: 0,
  boost: C.START_BOOST, boostHeld: false, jumping: false, jumpT: 0, airTime: 0, canJump: true, canFlip: true,
  flip: { active: false, t: 0, dx: 0, dy: 0 }, carrying: false, carryCd: 0, carryT: 0, demo: { active: false, t: 0 },
  respawnT: 0, onGround: true, wheelspin: 0 });
const mkBall = () => ({ x: 34, y: 52.5, z: C.BALL_RADIUS, vx: 0, vy: 0, vz: 0, spin: 0, lastTouch: null, guides: [] });
const mkMatch = (seed) => {
  const match = { mode: "match", score: { blue: 0, orange: 0 }, t: C.MATCH_SECONDS, state: "play", stateT: 0, overtime: false,
    overtimeGoal: false, seed: seed, kickoffFor: "blue", events: [], stats: sim.blankStats() };
  if (ARENA && C.ARENAS) { const a = C.ARENAS.filter((x) => x.id === ARENA)[0]; match.feel = a ? a.feel : null; }
  return match;
};
const idle = () => ({ throttle: 0, steer: 0, boost: false, jump: false, jumpEdge: false, shoot: false, shootEdge: false,
  carry: false, carryEdge: false, brake: false, fly: false, moveVec: null });
/* what main.js builds for the player in ASSISTED mode: a world move vector from the stick */
const stick = (dx, dy, extra) => Object.assign(idle(), { moveVec: { x: dx, y: dy }, ease: true }, extra || {});
const release = () => Object.assign(idle(), { ease: true });

function drive(match, cars, ball, inp, rng, aiInp) {
  sim.step(match, cars, ball, { P1: inp, AI: aiInp || idle() }, DT, rng);
  match.events.length = 0;
}
const solo = (seed) => { const match = mkMatch(seed); const car = mkCar("P1", "blue"); return { match, car, cars: [car], ball: mkBall(), rng: m.rngFrom(seed) }; };
const farBall = (b) => { b.x = 3; b.y = 3; b.vx = b.vy = 0; };

/* ---------------- drills ---------------- */
function uTurn() {
  const s = solo(1); farBall(s.ball); s.car.x = 40; s.car.y = 25;
  for (let i = 0; i < 180; i++) drive(s.match, s.cars, s.ball, stick(0, 1), s.rng);
  const y0 = s.car.y; let far = y0, t = 0;
  while (t < 6 && s.car.vy > -0.9 * C.CAR_MAX_SPEED) { drive(s.match, s.cars, s.ball, stick(0, -1), s.rng); t += DT; far = Math.max(far, s.car.y); }
  return { seconds: t, overshoot: far - y0 };
}
function cornerTurn() {
  const s = solo(2); farBall(s.ball); s.car.x = 14; s.car.y = 20;
  for (let i = 0; i < 180; i++) drive(s.match, s.cars, s.ball, stick(0, 1), s.rng);
  const y0 = s.car.y; let t = 0;
  while (t < 6 && Math.abs(m.angDiff(Math.atan2(s.car.vy, s.car.vx), 0)) > 10 * Math.PI / 180) { drive(s.match, s.cars, s.ball, stick(1, 0), s.rng); t += DT; }
  return { seconds: t, drift: s.car.y - y0 };
}
function letGo() {
  const s = solo(3); farBall(s.ball); s.car.x = 34; s.car.y = 6;
  for (let i = 0; i < 120; i++) drive(s.match, s.cars, s.ball, stick(0, 1), s.rng);
  const y0 = s.car.y; let t = 0;
  while (t < 20 && Math.hypot(s.car.vx, s.car.vy) > 1) { drive(s.match, s.cars, s.ball, release(), s.rng); t += DT; }
  return { seconds: t, metres: s.car.y - y0 };
}

/* a pair of slow hands: sees the world 0.2 s late, pushes the stick a little off true */
function hands(seed, lag, noise) {
  const rng = m.rngFrom(seed * 7919 + 1), seen = [];
  let dir = { x: 0, y: 0 }, t = 0;
  return function (car, ball, pick) {
    seen.push({ cx: car.x, cy: car.y, bx: ball.x, by: ball.y, bvx: ball.vx, bvy: ball.vy });
    if (seen.length > Math.round(lag / DT)) seen.shift();
    t -= DT;
    if (t <= 0) {
      t = 1 / 15;
      const s = seen[0], p = pick(s);
      const a = Math.atan2(p.y - s.cy, p.x - s.cx) + (rng() - 0.5) * noise;
      dir = { x: Math.cos(a), y: Math.sin(a) };
    }
    return dir;
  };
}

/* catch a standing ball: time to the first touch, passes that miss, and how far past it you fly */
function catchBall(n) {
  let touched = 0, time = 0, misses = 0, over = 0, firstGo = 0;
  for (let k = 0; k < n; k++) {
    const s = solo(100 + k), r = m.rngFrom(500 + k);
    s.car.x = 10 + r() * 48; s.car.y = 10 + r() * 85; s.car.heading = r() * m.TAU;
    do { s.ball.x = 8 + r() * 52; s.ball.y = 10 + r() * 85; } while (m.dist(s.ball.x, s.ball.y, s.car.x, s.car.y) < 18);
    const h = hands(k, 0.2, 0.3);
    let t = 0, near = false, missed = 0, worst = 0;
    while (t < 12) {
      const d = h(s.car, s.ball, (v) => ({ x: v.bx, y: v.by }));
      drive(s.match, s.cars, s.ball, stick(d.x, d.y), s.rng); t += DT;
      if (s.ball.lastTouch) break;
      const dist = m.dist(s.car.x, s.car.y, s.ball.x, s.ball.y);
      if (dist < 7) near = true;
      if (near) worst = Math.max(worst, dist);
      if (near && dist > 11) { missed++; near = false; }
    }
    if (s.ball.lastTouch) { touched++; time += t; if (!missed) firstGo++; }
    misses += missed; over += Math.max(0, worst - 4);
  }
  return { touchedPct: 100 * touched / n, seconds: time / Math.max(1, touched), firstGoPct: 100 * firstGo / n, missesPer: misses / n };
}

/* where a decent player aims: get behind the ball, then drive through it at goal */
function aimPoint(v) {
  const gx = W.GOAL_CX, gy = C.PITCH_H + 1;
  const ax = gx - v.bx, ay = gy - v.by, al = Math.hypot(ax, ay) || 1;
  const bx = v.bx + v.bvx * 0.3, by = v.by + v.bvy * 0.3;
  const behind = ((v.cx - bx) * ax + (v.cy - by) * ay) / al;
  if (behind > -1) { /* wrong side: swing round */
    const side = v.cx < bx ? -1 : 1;
    return { x: bx + side * 7, y: by - 8 };
  }
  const d = m.dist(v.cx, v.cy, bx, by);
  const back = d > 9 ? 4 : 0;
  return { x: bx - (ax / al) * back, y: by - (ay / al) * back };
}

/* score on an empty net from a random start */
function soloGoal(n) {
  let goals = 0, time = 0, walls = 0, glued = 0, total = 0;
  for (let k = 0; k < n; k++) {
    const s = solo(900 + k), r = m.rngFrom(1300 + k);
    s.car.x = 10 + r() * 48; s.car.y = 15 + r() * 40; s.car.heading = r() * m.TAU;
    s.ball.x = 14 + r() * 40; s.ball.y = 45 + r() * 35;
    s.car.boost = 0;
    const h = hands(k + 41, 0.2, 0.3);
    let t = 0, goal = false, onWall = false;
    while (t < 30 && !goal) {
      const d = h(s.car, s.ball, aimPoint);
      const inp = stick(d.x, d.y, { shootEdge: m.dist(s.car.x, s.car.y, s.ball.x, s.ball.y) < 4 });
      sim.step(s.match, s.cars, s.ball, { P1: inp, AI: idle() }, DT, s.rng); t += DT;
      for (const e of s.match.events) if (e.type === "goal" && e.team === "blue") goal = true;
      s.match.events.length = 0;
      const hit = s.car.x <= 1.95 || s.car.x >= C.PITCH_W - 1.95 || s.car.y <= 1.95 || s.car.y >= C.PITCH_H - 1.95;
      if (hit && !onWall) walls++;
      if (hit) glued += DT;
      onWall = hit;
    }
    total += t;
    if (goal) { goals++; time += t; }
  }
  return { scoredPct: 100 * goals / n, seconds: time / Math.max(1, goals), wallHitsPerMin: walls / (total / 60), onWallPct: 100 * glued / total };
}

/* drive round spots painted near the boards: how often you end up in them, and how long each takes */
function tour(n) {
  let hits = 0, time = 0, done = 0, past = 0;
  for (let k = 0; k < n; k++) {
    const s = solo(2000 + k), r = m.rngFrom(2500 + k), h = hands(k + 7, 0.2, 0.3);
    farBall(s.ball); s.car.x = 34; s.car.y = 52; s.car.boost = 0;
    const spot = () => { const side = Math.floor(r() * 4), a = r();
      return side === 0 ? { x: 6, y: 8 + a * 89 } : side === 1 ? { x: C.PITCH_W - 6, y: 8 + a * 89 } : side === 2 ? { x: 8 + a * 52, y: 7 } : { x: 8 + a * 52, y: C.PITCH_H - 7 }; };
    let goal = spot(), onWall = false, t = 0, spent = 0, near = false, worst = 0;
    while (t < 30) {
      farBall(s.ball);
      const d = h(s.car, s.ball, () => goal);
      drive(s.match, s.cars, s.ball, stick(d.x, d.y), s.rng); t += DT; spent += DT;
      const hit = s.car.x <= 1.95 || s.car.x >= C.PITCH_W - 1.95 || s.car.y <= 1.95 || s.car.y >= C.PITCH_H - 1.95;
      if (hit && !onWall) hits++;
      onWall = hit;
      if (m.dist(s.car.x, s.car.y, goal.x, goal.y) < 4) { done++; time += spent; spent = 0; goal = spot(); }
    }
  }
  return { perSpot: time / Math.max(1, done), spots: done / n, wallPerSpot: hits / Math.max(1, done), wallPerMin: hits / (n * 0.5) };
}

/* ---------------- whole matches, main.js's loop without the drawing ---------------- */
function playMatch(seed, diff, player) {
  const match = mkMatch(seed), cars = [mkCar("P1", "blue"), mkCar("AI", "orange")], ball = mkBall();
  const rng = m.rngFrom(seed), pads = W.boostPads(), h = hands(seed, 0.2, 0.3), slow = hands(seed, 0.4, 1.0);
  const kickoff = () => {
    sim.kickoff(match, cars, ball);
    for (const p of events.kickoffPose(match).cars) { const c = cars.find((x) => x.id === p.id); c.x = p.x; c.y = p.y; c.heading = p.heading; }
  };
  kickoff();
  let aiT = 0, aiIn = idle(), p1 = idle(), guard = 0;
  while (match.state !== "over" && guard++ < 500 / DT) {
    aiT -= DT;
    const think = aiT <= 0;
    if (think) { aiT = 1 / 30; aiIn = ai.think(match, cars, ball, diff, rng, 1 / 30); aiIn.shootEdge = aiIn.shoot; aiIn.carryEdge = aiIn.carry; aiIn.jumpEdge = aiIn.jump; }
    if (player === "ai") {
      if (think) { p1 = ai.think(match, cars, ball, 3, rng, 1 / 30, "P1"); p1.shootEdge = p1.shoot; p1.jumpEdge = p1.jump; }
    } else if (player === "beginner") {
      /* late, rough hands that just drive at the ball, a bit goal-side of nothing in particular */
      const d = slow(cars[0], ball, (v) => ({ x: v.bx, y: v.by - 2 }));
      p1 = stick(d.x, d.y, { shootEdge: m.dist(cars[0].x, cars[0].y, ball.x, ball.y) < 4 && cars[0].y < ball.y });
    } else {
      const d = h(cars[0], ball, aimPoint);
      p1 = stick(d.x, d.y, { boost: cars[0].boost > 20 && m.dist(cars[0].x, cars[0].y, ball.x, ball.y) > 14,
        shootEdge: m.dist(cars[0].x, cars[0].y, ball.x, ball.y) < 4 && cars[0].y < ball.y });
    }
    const tr = sim.tickClock(match, DT, cars, ball);
    if (tr && tr.kind === "restart") kickoff();
    if (tr && tr.kind === "fulltime") break;
    sim.step(match, cars, ball, { P1: p1, AI: aiIn }, DT, rng);
    for (const p of pads) {
      if (!p.active) { p.t -= DT; if (p.t <= 0) p.active = true; continue; }
      for (const car of cars) {
        const r = p.big ? 2.2 : 1.6;
        if (!car.demo.active && m.dist2(car.x, car.y, p.x, p.y) < r * r && car.boost < C.MAX_BOOST) {
          car.boost = Math.min(C.MAX_BOOST, car.boost + (p.big ? 100 : 12)); p.active = false; p.t = p.big ? 10 : 4;
        }
      }
    }
    match.events.length = 0;
  }
  return [match.score.blue, match.score.orange];
}
function series(diff, player, n) {
  let w = 0, d = 0, l = 0, f = 0, a = 0;
  const all = [];
  for (let k = 0; k < n; k++) {
    const sc = playMatch(1000 + k * 37, diff, player);
    all.push(sc.join("-"));
    f += sc[0]; a += sc[1];
    if (sc[0] > sc[1]) w++; else if (sc[0] < sc[1]) l++; else d++;
  }
  return { w, d, l, for: +(f / n).toFixed(2), against: +(a / n).toFixed(2), digest: crypto.createHash("sha1").update(all.join(",")).digest("hex").slice(0, 8) };
}

const f = (x) => (+x).toFixed(2);
/* --quick: the matches only, no drills and no bot against bot */
const QUICK = args.indexOf("--quick") >= 0;
const LEVELS = (process.env.LEVELS || "0,1,2,3").split(",").map(Number);
const PLAYERS = (process.env.PLAYERS || "stick,beginner").split(",");
if (!QUICK) {
const u = uTurn(), c = cornerTurn(), g = letGo(), k = catchBall(300), s = soloGoal(300), to = tour(100);
console.log("engine: " + DIR + (ARENA ? "   arena: " + ARENA : ""));
console.log("turn right round at full speed:   " + f(u.seconds) + " s, carries on " + f(u.overshoot) + " m the old way");
console.log("turn a right angle at full speed: " + f(c.seconds) + " s, slides " + f(c.drift) + " m wide");
console.log("let go of the stick at full speed: rolls " + f(g.metres) + " m for " + f(g.seconds) + " s");
console.log("catch a standing ball: touched " + f(k.touchedPct) + "%, first go " + f(k.firstGoPct) + "%, " + f(k.seconds) + " s, " + f(k.missesPer) + " misses a try");
console.log("score on an empty net (30 s): " + f(s.scoredPct) + "%, " + f(s.seconds) + " s, wall hits " + f(s.wallHitsPerMin) + "/min, time on a wall " + f(s.onWallPct) + "%");
console.log("round of spots by the boards (30 s): " + f(to.spots) + " spots, " + f(to.perSpot) + " s each, " + f(to.wallPerMin) + " wall hits/min (" + f(to.wallPerSpot) + " a spot)");
}
if (N > 0) {
  const names = C.AI_DIFFICULTIES;
  for (const d of PLAYERS.indexOf("stick") >= 0 ? LEVELS : []) {
    const r = series(d, "stick", N);
    console.log("sharp scripted player v " + names[d] + " (" + N + "): won " + r.w + " drew " + r.d + " lost " + r.l + ", goals " + r.for + " - " + r.against);
  }
  for (const d of PLAYERS.indexOf("beginner") >= 0 ? LEVELS : []) {
    const r = series(d, "beginner", N);
    console.log("beginner scripted player v " + names[d] + " (" + N + "): won " + r.w + " drew " + r.d + " lost " + r.l + ", goals " + r.for + " - " + r.against);
  }
  for (let d = 0; d < 4 && !QUICK; d++) {
    const r = series(d, "ai", N);
    console.log("AI v AI " + names[d] + " (" + N + "): " + r.w + "/" + r.d + "/" + r.l + ", goals " + r.for + " - " + r.against + "  digest " + r.digest);
  }
}
