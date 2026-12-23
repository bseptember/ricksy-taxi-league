/* wedge.js — finds taxis and balls that stay wedged. Runs whole matches headless
   (60 Hz sim, AI at 30 Hz, goals, restarts, overtime) with the player car driven by
   a script, and records the longest time in play that:
     frozen  = both taxis and the ball are all (nearly) still
     ballPin = the ball is (nearly) still with a taxi within 5 m of it
     aiStuck = the AI taxi is (nearly) still while its throttle is pushed
     pushed  = the player taxi is (nearly) still while its stick is pushed
   Usage: node tools/wedge.js [matches] [rootdir]      (JSON out)  */
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = process.argv[3] || path.join(__dirname, "..");
const src = ["01_constants.js", "02_math.js", "05_world.js", "06_sim.js", "07_ai.js", "08_events.js"]
  .map((f) => fs.readFileSync(path.join(ROOT, "js_parts", f), "utf8")).join("\n;\n");
(0, eval)(src + "\n;globalThis.RTL=RTL;");
const C = RTL.C, sim = RTL.sim, ai = RTL.ai, events = RTL.events;

const mk = (id, team) => ({
  id, team, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, heading: 0, angVel: 0, boost: C.START_BOOST,
  boostHeld: false, jumping: false, jumpT: 0, airTime: 0, canJump: true, canFlip: true,
  flip: { active: false, t: 0, dx: 0, dy: 0 }, carrying: false, carryCd: 0, carryT: 0,
  demo: { active: false, t: 0 }, respawnT: 0, onGround: true, wheelspin: 0, wallDriveT: null,
});
const fresh = () => ({ throttle: 0, steer: 0, boost: false, jump: false, jumpEdge: false, shoot: false, shootEdge: false, carry: false, carryEdge: false, brake: false, moveVec: null });
function copyThink(d, t) {
  d.throttle = t.throttle; d.steer = t.steer; d.boost = !!t.boost; d.jumpEdge = !!t.jump;
  d.carry = !!t.carry; d.shoot = !!t.shoot; d.shootEdge = !!t.shoot; d.carryEdge = !!t.carry; d.brake = !!t.brake;
  d.moveVec = t.moveVec || null; d.ease = !!t.ease;   // as js_parts/13_main.js hands it over
}
const CORNERS = [[2, 2], [66, 2], [2, 103], [66, 103]];

/* player script: idle | forward (throttle 1, steer 0) | corner (push toward a corner, stick never released) | ball (push at the ball) | ai (same brain as the bot) */
function run(opts) {
  const seed = opts.seed, diff = opts.diff, pmode = opts.pmode;
  const cars = [mk("P1", "blue"), mk("AI", "orange")];
  const ball = { x: 34, y: 52.5, z: C.BALL_RADIUS, vx: 0, vy: 0, vz: 0, spin: 0, lastTouch: null, guides: [] };
  const match = { mode: "match", state: "countdown", stateT: 1, score: { blue: 0, orange: 0 }, t: opts.secs || 300, overtime: false, seed, kickoffFor: "blue", events: [] };
  const rng = RTL.mathx.rngFrom(seed);
  const inp = { P1: fresh(), AI: fresh() };
  let aiTimer = 0, T = 0;
  const kick = () => { sim.kickoff(match, cars, ball); const pose = events.kickoffPose(match); for (const p of pose.cars) { const c = cars.find((x) => x.id === p.id); if (c) { c.x = p.x; c.y = p.y; c.heading = p.heading; } } ball.x = pose.ball.x; ball.y = pose.ball.y; ball.z = C.BALL_RADIUS; ball.vx = ball.vy = ball.vz = 0; };
  kick();
  const run = { frozen: 0, ballPin: 0, aiStuck: 0, pushed: 0, pair: 0 }, best = { frozen: 0, ballPin: 0, aiStuck: 0, pushed: 0, pair: 0 };
  const where = {}; let topP = 0, topA = 0;
  const dt = 1 / 60;
  let corner = CORNERS[(seed >> 1) % 4];
  for (let i = 0; i < 60 * (310 + 70 + 30); i++) {
    T += dt;
    aiTimer -= dt;
    const p1 = inp.P1;
    if (pmode === "idle") { p1.throttle = 0; p1.steer = 0; p1.moveVec = null; }
    else if (pmode === "forward") { p1.throttle = 1; p1.steer = 0; p1.moveVec = null; }
    else if (pmode === "corner") { const c = cars[0]; const dx = corner[0] - c.x, dy = corner[1] - c.y, l = Math.hypot(dx, dy) || 1; p1.moveVec = { x: dx / l, y: dy / l }; p1.throttle = 1; if (i % 1200 === 1199) corner = CORNERS[Math.floor(rng() * 4)]; }
    else if (pmode === "carry") { const c = cars[0]; const tg = c.carrying ? corner : [ball.x, ball.y]; const dx = tg[0] - c.x, dy = tg[1] - c.y, l = Math.hypot(dx, dy) || 1; p1.moveVec = { x: dx / l, y: dy / l }; p1.throttle = 1; p1.carry = true; p1.carryEdge = i % 30 === 0; if (i % 1800 === 1799) corner = CORNERS[Math.floor(rng() * 4)]; }
    else if (pmode === "fixedup") { p1.moveVec = { x: 0.7071, y: -0.7071 }; p1.throttle = 1; p1.carry = true; p1.carryEdge = i % 40 === 0; p1.shoot = i % 900 === 450; p1.shootEdge = p1.shoot; }
    else if (pmode === "ball") { const c = cars[0]; const dx = ball.x - c.x, dy = ball.y - c.y, l = Math.hypot(dx, dy) || 1; p1.moveVec = { x: dx / l, y: dy / l }; p1.throttle = 1; }
    if (aiTimer <= 0) {
      aiTimer = 1 / 30;
      copyThink(inp.AI, ai.think(match, cars, ball, diff, rng, 1 / 30));
      if (pmode === "ai") { p1.moveVec = null; copyThink(p1, ai.think(match, cars, ball, diff, rng, 1 / 30, "P1")); }
    }
    const tr = sim.tickClock(match, dt, cars, ball);
    if (tr && tr.kind === "restart") kick();
    if (tr && tr.kind === "fulltime") break;
    sim.step(match, cars, ball, { P1: p1, AI: inp.AI }, dt, rng);
    if (match.state !== "play") { for (const k in run) run[k] = 0; continue; }
    const sp = (o) => Math.hypot(o.vx, o.vy);
    topP = Math.max(topP, sp(cars[0])); topA = Math.max(topA, sp(cars[1]));
    const [a, b] = cars, bs = sp(ball);
    const aS = sp(a) < 0.6 && !a.demo.active, bS = sp(b) < 0.6 && !b.demo.active;
    const tick = (k, on) => { if (on) { run[k] += dt; if (run[k] > best[k]) { best[k] = run[k]; where[k] = { t: +T.toFixed(1), ball: [+ball.x.toFixed(1), +ball.y.toFixed(1)], p1: [+a.x.toFixed(1), +a.y.toFixed(1)], ai: [+b.x.toFixed(1), +b.y.toFixed(1)] }; } } else run[k] = 0; };
    tick("frozen", aS && bS && bs < 0.6);
    const near = Math.min(Math.hypot(a.x - ball.x, a.y - ball.y), Math.hypot(b.x - ball.x, b.y - ball.y)) < 5;
    tick("ballPin", bs < 0.6 && near && ball.z < 1.5);
    tick("pair", aS && bS && Math.hypot(a.x - b.x, a.y - b.y) < 6);
    tick("aiStuck", bS && Math.abs(inp.AI.throttle) > 0.5);
    tick("pushed", aS && (pmode === "forward" || pmode === "corner" || pmode === "ball" || pmode === "carry" || pmode === "fixedup"));
  }
  return { best, where, score: match.score, seconds: +T.toFixed(0), topP, topA };
}

if (require.main === module) {
  const N = +process.argv[2] || 40;
  const modes = process.env.MODES ? process.env.MODES.split(",") : ["ai", "idle", "forward", "corner", "ball"];
  const worst = { frozen: 0, ballPin: 0, aiStuck: 0, pushed: 0, pair: 0 }, who = {};
  let n = 0, TP = 0, TA = 0;
  for (let s = 1; s <= N; s++) {
    const pmode = modes[s % modes.length], diff = s % 4;
    const r = run({ seed: 1000 + s * 37, diff, pmode });
    n++; TP = Math.max(TP, r.topP); TA = Math.max(TA, r.topA);
    for (const k in worst) if (r.best[k] > worst[k]) { worst[k] = r.best[k]; who[k] = { seed: 1000 + s * 37, diff, pmode, at: r.where[k] }; }
  }
  const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +v.toFixed(1)]));
  console.log(JSON.stringify({ matches: n, longestSeconds: round(worst), topSpeedKmh: { p1: Math.round(TP * 3.6), ai: Math.round(TA * 3.6) }, worstCase: who }, null, 1));
}
module.exports = { run };
