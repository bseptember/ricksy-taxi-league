/* Camera framing check: with the taxi and ball in a corner of the pitch, the
   default view must still show mostly pitch, not a screenful of road and sky
   (the stadium surround now makes that very visible). Found on a real phone. */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const FILES = ["01_constants.js", "02_math.js", "11_camera.js"];
global.window = {};
const src = FILES.map((f) => fs.readFileSync(path.join(ROOT, "js_parts", f), "utf8").replace(/^"use strict";/m, "")).join("\n;\n") + "\n;globalThis.RTL = RTL;";
(0, eval)(src);
const RTL = globalThis.RTL;
let passed = 0, failed = 0;
const ok = (c, n) => { if (c) { passed++; console.log("  PASS " + n); } else { failed++; console.log("  FAIL " + n); } };

function settle(car, ball, w, h, heading) {
  const cam = { mode: "CAR", ox: 0, oy: 0, zoom: 0 };
  const target = { x: car.x, y: car.y, z: 0, vx: 0, vy: 0, vz: 0, heading: heading || 0 };
  RTL.camera.snap(cam, target, ball, 1 / 60, { w, h });
  for (let i = 0; i < 240; i++) RTL.camera.update(cam, target, ball, 1 / 60, { w, h });
  return cam;
}
/* share of the frame that is inside the pitch lines */
function pitchShare(cam, w, h) {
  const c = Math.cos(cam.rot), s = Math.sin(cam.rot);
  let inside = 0, n = 0;
  for (let sy = 4; sy < h; sy += 8) for (let sx = 4; sx < w; sx += 8) {
    const rx = (sx - cam.ox) / cam.zoom, ry = (sy - cam.oy) / cam.zoom / cam.sq;
    const x = rx * c + ry * s, y = -rx * s + ry * c;
    n++; if (x >= 0 && x <= 68 && y >= 0 && y <= 105) inside++;
  }
  return inside / n;
}
const W = 360, H = 520;
const centre = pitchShare(settle({ x: 34, y: 52 }, { x: 36, y: 54 }, W, H, 1), W, H);
const corner = pitchShare(settle({ x: 4, y: 4 }, { x: 6, y: 6 }, W, H, -2.3), W, H);
const corner2 = pitchShare(settle({ x: 64, y: 101 }, { x: 62, y: 99 }, W, H, 0.8), W, H);
console.log("  pitch share: centre " + centre.toFixed(2) + ", corner A " + corner.toFixed(2) + ", corner B " + corner2.toFixed(2));
ok(centre > 0.6, "mid-pitch: most of the frame is pitch");
ok(corner >= 0.4 && corner2 >= 0.4, "corner play: at least 40% of the frame is still pitch");
/* the taxi and the ball must still be on screen */
function onScreen(cam, x, y, w, h) {
  const c = Math.cos(cam.rot), s = Math.sin(cam.rot);
  const sx = cam.ox + (x * c - y * s) * cam.zoom, sy = cam.oy + (x * s + y * c) * cam.sq * cam.zoom;
  return sx > 8 && sx < w - 8 && sy > 8 && sy < h - 8;
}
for (const [W, H] of [[360, 520], [380, 250], [640, 360], [1264, 700]]) for (const [name, car, ball, hd] of [["corner A", { x: 2, y: 2 }, { x: 5, y: 4 }, -2.3], ["corner B", { x: 66, y: 103 }, { x: 62, y: 100 }, 0.8], ["corner C", { x: 66, y: 2 }, { x: 60, y: 6 }, 2.3], ["corner D", { x: 2, y: 103 }, { x: 6, y: 99 }, -0.8], ["touchline", { x: 1, y: 52 }, { x: 4, y: 50 }, 3.1]]) {
  const cam = settle(car, ball, W, H, hd);
  ok(onScreen(cam, car.x, car.y, W, H) && onScreen(cam, ball.x, ball.y, W, H), W + "x" + H + " " + name + ": taxi and ball both on screen");
}
console.log("==============================\nPASSED: " + passed + "  FAILED: " + failed);
process.exit(failed ? 1 : 0);
