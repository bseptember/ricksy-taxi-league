/* A person's taxi is easier to drive (C.EASE); the two hard bots get the same tyres.
   node test/test-handling.js [dir-with-js_parts] */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const DIR = path.resolve(process.argv[2] || path.join(__dirname, "..", "js_parts"));
const ctx = { console, Math };
vm.createContext(ctx);
vm.runInContext(["01_constants.js", "02_math.js", "05_world.js", "06_sim.js", "07_ai.js"]
  .map((f) => fs.readFileSync(path.join(DIR, f), "utf8")).join("\n;\n") + "\n;this.RTL = RTL;", ctx);
const RTL = ctx.RTL, C = RTL.C, m = RTL.mathx, sim = RTL.sim, DT = 1 / 120;

let passed = 0, failed = 0;
const ok = (c, n) => { if (c) { passed++; console.log("  PASS " + n); } else { failed++; console.log("  FAIL " + n); } };

function scene(x, y, ease) {
  const car = { id: "P1", team: "blue", x, y, z: 0, vx: 0, vy: 0, vz: 0, heading: Math.PI / 2, angVel: 0, boost: 0, boostHeld: false,
    jumping: false, jumpT: 0, airTime: 0, canJump: true, canFlip: true, flip: { active: false, t: 0, dx: 0, dy: 0 },
    carrying: false, carryCd: 0, carryT: 0, demo: { active: false, t: 0 }, respawnT: 0, onGround: true, wheelspin: 0 };
  const ball = { x: 3, y: 3, z: C.BALL_RADIUS, vx: 0, vy: 0, vz: 0, spin: 0, lastTouch: null };
  const match = { mode: "match", score: { blue: 0, orange: 0 }, t: 300, state: "play", stateT: 0, overtime: false, events: [] };
  const rng = m.rngFrom(1);
  const go = (moveVec, secs, extra) => {
    for (let i = 0; i < Math.round(secs / DT); i++) {
      sim.step(match, [car], ball, { P1: Object.assign({ throttle: 0, steer: 0, boost: false, jump: false, shoot: false, carry: false, brake: false, moveVec, ease }, extra || {}) }, DT, rng);
    }
  };
  return { car, ball, match, go };
}
function corner(ease) {
  const s = scene(14, 20, ease);
  s.go({ x: 0, y: 1 }, 1.5);
  const y0 = s.car.y; let t = 0;
  while (t < 6 && Math.abs(m.angDiff(Math.atan2(s.car.vy, s.car.vx), 0)) > 10 * Math.PI / 180) { s.go({ x: 1, y: 0 }, DT); t += DT; }
  return { t, wide: s.car.y - y0 };
}
function roll(ease) {
  const s = scene(34, 6, ease);
  s.go({ x: 0, y: 1 }, 1);
  const y0 = s.car.y; let t = 0;
  while (t < 20 && Math.hypot(s.car.vx, s.car.vy) > 1) { s.go(null, DT); t += DT; }
  return s.car.y - y0;
}

const mine = corner(true), bots = corner(false);
ok(mine.t < 1.8 && mine.wide < 25, "a person's right-angle turn is done in " + mine.t.toFixed(2) + " s, " + mine.wide.toFixed(1) + " m wide (under 1.8 s, 25 m)");
ok(mine.wide > 15, "it still drifts (" + mine.wide.toFixed(1) + " m), so it stays a bit tricky");
ok(bots.wide > 28 && bots.t > 2, "without the easy tyres the numbers are the old ones (" + bots.t.toFixed(2) + " s, " + bots.wide.toFixed(1) + " m)");
ok(roll(true) < 45, "letting go stops within 45 m (" + roll(true).toFixed(1) + " m)");
ok(roll(false) > 150, "the old roll is kept for anyone else (" + roll(false).toFixed(1) + " m)");
{
  /* classic keys: the same eased tyres turn tighter */
  const turn = (ease) => {
    const s = scene(34, 20, ease);
    s.go(null, 1.5, { throttle: 1 });
    const h0 = s.car.heading;
    s.go(null, 0.5, { throttle: 1, steer: 1 });
    return Math.abs(s.car.heading - h0);
  };
  ok(turn(true) > turn(false) * 1.2, "classic steering turns tighter for a person (" + turn(true).toFixed(2) + " v " + turn(false).toFixed(2) + " rad in half a second)");
}
{
  const s = scene(34, 45, true);
  Object.assign(s.ball, { x: 34, y: 45 + 2.2 + 2.9, z: C.BALL_RADIUS });
  s.go(null, DT, { carry: true });
  ok(s.car.carrying === true, "CARRY catches a ball a little further off the nose");
}
console.log("-- the two hard bots drive and keep goal; the two easy ones play as before");
{
  const think = (level, me, ball, foe) => {
    const car = (id, team, p) => Object.assign({ id, team, x: 34, y: 52, z: 0, vx: 0, vy: 0, heading: -Math.PI / 2, angVel: 0, boost: 0,
      carrying: false, carryCd: 0, onGround: true, demo: { active: false, t: 0 } }, p);
    return RTL.ai.think({ state: "play", t: 200 }, [car("P1", "blue", foe), car("AI", "orange", me)],
      Object.assign({ x: 34, y: 52.5, z: C.BALL_RADIUS, vx: 0, vy: 0, vz: 0 }, ball), level, () => 0.5, 1 / 30, "AI");
  };
  for (const level of [0, 1]) {
    const o = think(level, { x: 20, y: 80 }, { x: 34, y: 60 }, { x: 34, y: 58 });
    ok(!o.moveVec && !o.ease, C.AI_DIFFICULTIES[level] + " still drives on tank keys, no easy tyres");
  }
  for (const level of [2, 3]) {
    /* you are on a rolling ball, the bot is behind you: it goes to the line between the ball and its own goal (y = 105) */
    const o = think(level, { x: 50, y: 75 }, { x: 34, y: 60, vx: 2 }, { x: 34, y: 58 });
    const spot = { x: 34, y: 63 }, a = Math.atan2(spot.y - 75, spot.x - 50);
    ok(o.ease === true && o.moveVec && Math.abs(m.angDiff(Math.atan2(o.moveVec.y, o.moveVec.x), a)) < 0.1,
      C.AI_DIFFICULTIES[level] + " drives the way you do and gets goal side of the ball you are reaching first");
    /* a ball on its own roof is taken toward your goal (y = 0) */
    const c = think(level, { x: 50, y: 60, carrying: true }, { x: 50, y: 58 }, { x: 10, y: 90 });
    ok(c.moveVec && Math.abs(m.angDiff(Math.atan2(c.moveVec.y, c.moveVec.x), Math.atan2(-60, -16))) < 0.1, C.AI_DIFFICULTIES[level] + " carries the ball toward your goal");
  }
}
console.log("\n==============================\nPASSED: " + passed + "  FAILED: " + failed);
process.exit(failed ? 1 : 0);
