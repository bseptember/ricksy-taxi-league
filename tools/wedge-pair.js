/* wedge-pair.js — the player's taxi held into a corner by a steady stick; the AI taxi starts at random spots and headings
   within 8 m of it, ball in the corner or at random. Reports the longest time the AI taxi (and the pair) stayed still. */
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = process.argv[2] || path.join(__dirname, "..");
const src = ["01_constants.js", "02_math.js", "05_world.js", "06_sim.js", "07_ai.js", "08_events.js"].map((f) => fs.readFileSync(path.join(ROOT, "js_parts", f), "utf8")).join("\n;\n");
(0, eval)(src + "\n;globalThis.RTL=RTL;");
const C = RTL.C, sim = RTL.sim, ai = RTL.ai;
const mk = (id, team, x, y, h) => ({ id, team, x, y, z: 0, vx: 0, vy: 0, vz: 0, heading: h, angVel: 0, boost: C.START_BOOST, boostHeld: false, jumping: false, jumpT: 0, airTime: 0, canJump: true, canFlip: true, flip: { active: false, t: 0, dx: 0, dy: 0 }, carrying: false, carryCd: 0, carryT: 0, demo: { active: false, t: 0 }, respawnT: 0, onGround: true, wheelspin: 0, wallDriveT: null });
const fresh = () => ({ throttle: 0, steer: 0, boost: false, jump: false, jumpEdge: false, shoot: false, shootEdge: false, carry: false, carryEdge: false, brake: false, moveVec: null });
const sp = (o) => Math.hypot(o.vx, o.vy);
let worst = { ai: 0, pair: 0, p1: 0, esc: 0 }, worstCfg = {}, n = 0, over3 = 0;
const N = +process.argv[3] || 400;
for (let t = process.env.ONLY ? +process.env.ONLY : 0; t < (process.env.ONLY ? +process.env.ONLY + 1 : N); t++) {
  const rng = RTL.mathx.rngFrom(900 + t), r = () => rng();
  const cx = r() < 0.5 ? 0 : 68, cy = r() < 0.5 ? 0 : 105, ix = cx === 0 ? 1 : -1, iy = cy === 0 ? 1 : -1;
  const diff = t % 4, ballMode = t % 3;
  const p = mk("P1", "blue", cx + ix * 1.9, cy + iy * 1.9, Math.atan2(-iy, -ix));
  const a = mk("AI", "orange", cx + ix * (2 + r() * 8), cy + iy * (2 + r() * 8), r() * 6.28 - 3.14);
  const ball = { x: ballMode === 0 ? cx + ix * 1.1 : ballMode === 1 ? cx + ix * (3 + r() * 6) : 34, y: ballMode === 0 ? cy + iy * 1.1 : ballMode === 1 ? cy + iy * (3 + r() * 6) : 52.5, z: C.BALL_RADIUS, vx: 0, vy: 0, vz: 0, spin: 0, lastTouch: null, guides: [] };
  const match = { mode: "match", state: "play", score: { blue: 0, orange: 0 }, t: 300, overtime: false, seed: 5 + t, kickoffFor: "blue", events: [] };
  const cars = [p, a], p1 = fresh(), ia = fresh();
  let esc = null, escT = null, px0 = 0, py0 = 0, aiT = 0, ra = 0, rp = 0, rq = 0, ba = 0, bp = 0, bq = 0;
  const dt = 1 / 60;
  for (let i = 0; i < 40 * 60; i++) {
    aiT -= dt;
    /* after 6 s the player turns the stick the other way (away from the corner, or classic: reverse) */
    if (i < 360) { p1.moveVec = { x: -ix, y: -iy }; p1.throttle = 1; p1.steer = 0; }
    else if (t % 2) { p1.moveVec = { x: ix, y: iy }; p1.throttle = 1; if (esc == null) esc = i; }
    else { p1.moveVec = null; p1.throttle = -1; p1.steer = 0; if (esc == null) esc = i; }
    if (esc != null && escT == null && Math.hypot(p.x - px0, p.y - py0) > 4) escT = (i - esc) / 60;
    if (i === 359) { px0 = p.x; py0 = p.y; }
    if (aiT <= 0) { aiT = 1 / 30; const o = ai.think(match, cars, ball, diff, rng, 1 / 30); ia.throttle = o.throttle; ia.steer = o.steer; ia.boost = !!o.boost; ia.jumpEdge = !!o.jump; ia.carry = !!o.carry; ia.shoot = !!o.shoot; ia.shootEdge = !!o.shoot; ia.carryEdge = !!o.carry; ia.brake = !!o.brake; ia.moveVec = o.moveVec || null; ia.ease = !!o.ease; }
    sim.tickClock(match, dt, cars, ball); sim.step(match, cars, ball, { P1: p1, AI: ia }, dt, rng);
    if (process.env.ONLY && i % 30 === 0 && i < 900) console.log(i, match.state, 'p', p.x.toFixed(1), p.y.toFixed(1), sp(p).toFixed(1), 'a', a.x.toFixed(1), a.y.toFixed(1), sp(a).toFixed(1), 'b', ball.x.toFixed(1), ball.y.toFixed(1), ball.z.toFixed(1), 'demo', p.demo.active);
    if (match.state !== "play") break;
    const as = sp(a) < 0.6 && !a.demo.active, ps = sp(p) < 0.6 && !p.demo.active;
    ra = as ? ra + dt : 0; rp = ps ? rp + dt : 0; rq = as && ps ? rq + dt : 0;
    ba = Math.max(ba, ra); bp = Math.max(bp, rp); bq = Math.max(bq, rq);
  }
  if (esc == null) escT = -1; else if (escT == null) escT = 99; (global.escs = global.escs || []).push([t, escT, t % 2 ? 'away' : 'rev', diff]); if (escT > worst.esc && escT < 90) { worst.esc = escT; worstCfg.esc = { t, diff, corner: [cx, cy], ballMode, mode: t % 2 ? 'stick away' : 'reverse' }; }
  n++; if (ba > 3 || bq > 3) over3++;
  if (ba > worst.ai) { worst.ai = ba; worstCfg.ai = { t, diff, corner: [cx, cy], ballMode }; }
  if (bq > worst.pair) { worst.pair = bq; worstCfg.pair = { t, diff, corner: [cx, cy], ballMode }; }
}
console.log(JSON.stringify({ trials: n, over3s: over3, longestAiStill: +worst.ai.toFixed(1), longestPairStill: +worst.pair.toFixed(1), slowestPlayerEscapeSeconds: +worst.esc.toFixed(1), worstCfg }));

const e = global.escs; const bad = e.filter((x) => x[1] > 2); const skipped = e.filter((x) => x[1] < 0).length; console.log('escape slower than 2s:', bad.length, 'of', e.length - skipped, '(skipped, a goal ended the 6 s hold:', skipped + ')', 'away:', bad.filter(x=>x[2]==='away').length, 'reverse:', bad.filter(x=>x[2]==='rev').length, JSON.stringify(bad.slice(0,6)));
