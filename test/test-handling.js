/* A person's taxi is easier to drive (C.EASE), the bot's is not.
   node test/test-handling.js [dir-with-js_parts] */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const DIR = path.resolve(process.argv[2] || path.join(__dirname, "..", "js_parts"));
const ctx = { console, Math };
vm.createContext(ctx);
vm.runInContext(["01_constants.js", "02_math.js", "05_world.js", "06_sim.js"]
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
console.log("\n==============================\nPASSED: " + passed + "  FAILED: " + failed);
process.exit(failed ? 1 : 0);
