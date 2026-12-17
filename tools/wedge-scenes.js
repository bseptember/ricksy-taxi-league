/* wedge-scenes.js — fixed set-ups: ball (or not) in a corner or on a wall, both taxis on it.
   Reports, per scene, the longest time the ball / either taxi stayed pinned. Usage: node tools/wedge-scenes.js [rootdir] */
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = process.argv[2] || path.join(__dirname, "..");
const src = ["01_constants.js", "02_math.js", "05_world.js", "06_sim.js", "07_ai.js", "08_events.js"]
  .map((f) => fs.readFileSync(path.join(ROOT, "js_parts", f), "utf8")).join("\n;\n");
(0, eval)(src + "\n;globalThis.RTL=RTL;");
const C = RTL.C, sim = RTL.sim, ai = RTL.ai;
const mk = (id, team, x, y, h) => ({ id, team, x, y, z: 0, vx: 0, vy: 0, vz: 0, heading: h, angVel: 0, boost: C.START_BOOST, boostHeld: false, jumping: false, jumpT: 0, airTime: 0, canJump: true, canFlip: true, flip: { active: false, t: 0, dx: 0, dy: 0 }, carrying: false, carryCd: 0, carryT: 0, demo: { active: false, t: 0 }, respawnT: 0, onGround: true, wheelspin: 0, wallDriveT: null });
const fresh = () => ({ throttle: 0, steer: 0, boost: false, jump: false, jumpEdge: false, shoot: false, shootEdge: false, carry: false, carryEdge: false, brake: false, moveVec: null });
function copyThink(d, t) { d.throttle = t.throttle; d.steer = t.steer; d.boost = !!t.boost; d.jumpEdge = !!t.jump; d.carry = !!t.carry; d.shoot = !!t.shoot; d.shootEdge = !!t.shoot; d.carryEdge = !!t.carry; d.brake = !!t.brake; }
const sp = (o) => Math.hypot(o.vx, o.vy);

/* corner (cx, cy) in {0,68}x{0,105}; inward unit vector (ix, iy) */
function scene(cx, cy, diff, p1mode, withBall, secs) {
  const ix = cx === 0 ? 1 : -1, iy = cy === 0 ? 1 : -1;
  const pa = Math.atan2(-iy, -ix);           // heading into the corner
  const cars = [mk("P1", "blue", cx + ix * 4, cy + iy * 3, pa), mk("AI", "orange", cx + ix * 3, cy + iy * 5.5, pa)];
  const ball = { x: withBall ? cx + ix * 1.2 : 34, y: withBall ? cy + iy * 1.2 : 52.5, z: C.BALL_RADIUS, vx: 0, vy: 0, vz: 0, spin: 0, lastTouch: null, guides: [] };
  const match = { mode: "match", state: "play", score: { blue: 0, orange: 0 }, t: 300, overtime: false, seed: 5, kickoffFor: "blue", events: [] };
  const rng = RTL.mathx.rngFrom(11 + diff);
  const p1 = fresh(), pa2 = fresh();
  let aiT = 0, runBall = 0, runCars = 0, runP1 = 0, runAI = 0, bb = 0, bc = 0, bp = 0, ba = 0;
  const dt = 1 / 60;
  for (let i = 0; i < secs * 60; i++) {
    aiT -= dt;
    if (p1mode === "carrypush") { p1.moveVec = { x: -ix, y: -iy }; p1.throttle = 1; p1.carry = true; p1.carryEdge = i % 20 === 0; }
    else if (p1mode === "push") { p1.moveVec = { x: -ix, y: -iy }; p1.throttle = 1; }
    else if (p1mode === "ai") { }
    else { p1.moveVec = null; p1.throttle = 0; p1.steer = 0; }
    if (aiT <= 0) { aiT = 1 / 30; copyThink(pa2, ai.think(match, cars, ball, diff, rng, 1 / 30)); if (p1mode === "ai") { p1.moveVec = null; copyThink(p1, ai.think(match, cars, ball, diff, rng, 1 / 30, "P1")); } }
    sim.tickClock(match, dt, cars, ball);
    sim.step(match, cars, ball, { P1: p1, AI: pa2 }, dt, rng);
    if (match.state !== "play") break;
    const bS = sp(ball) < 0.6 && ball.z < 1.5, cS = sp(cars[0]) < 0.6 && sp(cars[1]) < 0.6;
    runBall = bS ? runBall + dt : 0; bb = Math.max(bb, runBall);
    runCars = cS ? runCars + dt : 0; bc = Math.max(bc, runCars);
    runAI = sp(cars[1]) < 0.6 && Math.abs(pa2.throttle) > 0.5 ? runAI + dt : 0; ba = Math.max(ba, runAI);
    runP1 = sp(cars[0]) < 0.6 && (p1mode === "push" || p1mode === "carrypush") ? runP1 + dt : 0; bp = Math.max(bp, runP1);
  }
  return { ballPinned: bb, bothTaxisStill: bc, aiStill: ba, playerStillWhilePushing: bp, left: match.state !== "play" };
}
const worst = { ballPinned: 0, bothTaxisStill: 0, aiStill: 0, playerStillWhilePushing: 0 }, rows = [];
for (const [cx, cy] of [[0, 0], [68, 0], [0, 105], [68, 105]]) for (const diff of [0, 1, 2, 3]) for (const m of (process.env.P1 ? process.env.P1.split(",") : ["push", "carrypush", "idle", "ai"])) for (const wb of [true, false]) {
  const r = scene(cx, cy, diff, m, wb, 60);
  for (const k in worst) if (r[k] > worst[k]) worst[k] = r[k];
  if (r.ballPinned > 3 || r.bothTaxisStill > 3 || r.aiStill > 3 || r.playerStillWhilePushing > 3) rows.push(Object.assign({ corner: cx + "," + cy, diff, p1: m, ball: wb }, Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "number" ? +v.toFixed(1) : v]))));
}
console.log(JSON.stringify({ scenes: 4 * 4 * (process.env.P1 ? process.env.P1.split(",").length : 4) * 2, worstSeconds: Object.fromEntries(Object.entries(worst).map(([k, v]) => [k, +v.toFixed(1)])), over3s: rows.length }, null, 1));
if (process.env.ROWS) console.log(JSON.stringify(rows.slice(0, 30)));
