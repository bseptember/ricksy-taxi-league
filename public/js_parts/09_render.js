/* ==========================================================================
   RICKSY TAXI LEAGUE — 09_render.js
   The floodlit stadium, drawn into a small pixel buffer.
   Everything flat (turf, township, stands, boards, nets, pads) is a baked
   texture mapped with one affine drawImage, so the whole world is a few
   dozen draw calls. Taxis are pre-rotated sprites; the ball is a shaded
   sphere; every car and the ball throws four floodlight shadows.
   No text here (the UI module owns all text). No per-frame allocations in
   the hot path; no shadowBlur, no filters.

   view = { w, h, x0, y0   play viewport in art px
            f              art px per camera px (camera works in its own units)
            cam, cars, ball, match, fx, trail, guides, pads, time,
            lightFlicker, q (0..2 quality), rm (reduced motion),
            juice: { flash, bulge0, bulge1, hype, boardsGoal, ballM,
                     ballSy, car:{P1:{sy,spin},AI:{...}}, attack, you } }
   ========================================================================== */
"use strict";

RTL.render = (function (C, m, W, S, A) {
  const TV = C.TV;
  let padList = null;

  /* frame camera in art px */
  const rc = { ox: 0, oy: 0, k: 1, c: 1, s: 0, sq: 0.8, rot: 0, x0: 0, y0: 0, w: 0, h: 0 };
  const P = { x: 0, y: 0 }, Q = { x: 0, y: 0 };

  function setCam(view) {
    const cam = view.cam, f = view.f || 1;
    rc.rot = cam.rot != null ? cam.rot : -Math.PI / 4;
    rc.sq = cam.sq != null ? cam.sq : 0.5;
    rc.c = Math.cos(rc.rot); rc.s = Math.sin(rc.rot);
    rc.k = cam.zoom * f;
    rc.x0 = view.x0 || 0; rc.y0 = view.y0 || 0;
    rc.ox = Math.round((cam.ox || 0) * f) + rc.x0;
    rc.oy = Math.round((cam.oy || 0) * f) + rc.y0;
    rc.w = view.w; rc.h = view.h;
  }
  function proj(x, y, z, out) {
    out.x = rc.ox + (x * rc.c - y * rc.s) * rc.k;
    out.y = rc.oy + ((x * rc.s + y * rc.c) * rc.sq - z) * rc.k;
    return out;
  }
  function depth(x, y) { return x * rc.s + y * rc.c; }
  /** world point -> art px of the last drawn frame (UI uses it for markers) */
  function toScreen(x, y, z, out) { return proj(x, y, z, out || { x: 0, y: 0 }); }
  function artK() { return rc.k; }

  /* affine-mapped planar texture: origin O, one-texel steps U and V (world).
     Rows run down the picture: a wall hung from its top edge needs V.z < 0 */
  function plane(ctx, tex, sx, sy, sw, sh, ox, oy, oz, ux, uy, uz, vx, vy, vz) {
    const k = rc.k, c = rc.c, s = rc.s, sq = rc.sq;
    ctx.setTransform(
      (ux * c - uy * s) * k, ((ux * s + uy * c) * sq - uz) * k,
      (vx * c - vy * s) * k, ((vx * s + vy * c) * sq - vz) * k,
      rc.ox + (ox * c - oy * s) * k, rc.oy + ((ox * s + oy * c) * sq - oz) * k);
    ctx.drawImage(tex, sx, sy, sw, sh, 0, 0, sw, sh);
  }
  function ident(ctx) { ctx.setTransform(1, 0, 0, 1, 0, 0); }

  /* flat-colour quad from four world points */
  function quad(ctx, col, x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3) {
    ctx.fillStyle = col;
    ctx.beginPath();
    proj(x0, y0, z0, P); ctx.moveTo(P.x, P.y);
    proj(x1, y1, z1, P); ctx.lineTo(P.x, P.y);
    proj(x2, y2, z2, P); ctx.lineTo(P.x, P.y);
    proj(x3, y3, z3, P); ctx.lineTo(P.x, P.y);
    ctx.closePath(); ctx.fill();
  }
  /* crisp pixel line (no anti-aliasing): thickness t */
  function pline(ctx, x0, y0, x1, y1, t, col) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    ctx.fillStyle = col;
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
    const n = Math.max(dx, dy);
    if (n === 0) { ctx.fillRect(x0, y0, t, t); return; }
    if (n > 600) return;
    for (let i = 0; i <= n; i++) {
      ctx.fillRect(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), t, t);
    }
  }
  function onScreen(x, y, pad) {
    return x > rc.x0 - pad && x < rc.x0 + rc.w + pad && y > rc.y0 - pad && y < rc.y0 + rc.h + pad;
  }

  /* ================= ground ================= */
  function drawGround(ctx) {
    ctx.fillStyle = A.look.theme.sky;
    ctx.fillRect(rc.x0, rc.y0, rc.w, rc.h);
    const T = A.T;
    if (T.surround) plane(ctx, T.surround, 0, 0, T.surW, T.surH, -A.SUR_M, -A.SUR_M, 0, 1 / A.SUR_T, 0, 0, 0, 1 / A.SUR_T, 0);
    if (T.pitch) plane(ctx, T.pitch, 0, 0, T.pitchW, T.pitchH, -A.PITCH_A, -A.PITCH_A, 0, 1 / A.PITCH_T, 0, 0, 0, 1 / A.PITCH_T, 0);
    ident(ctx);
  }

  /* boost pads: flat painted discs, drawn as crisp screen-space ellipses
     and cached per zoom step (no scaled bitmaps, no blur) */
  const padCache = {};
  let padCount = 0;
  function padSprite(big, state, k, sq) {
    const kq = Math.round(k * 2) / 2;
    const key = (big ? "B" : "S") + state + ":" + kq + ":" + sq;
    let sp = padCache[key];
    if (sp) return sp;
    if (padCount > 60) { for (const kk in padCache) delete padCache[kk]; padCount = 0; }
    const rx = Math.max(3, Math.round((big ? 1.75 : 1.15) * kq)), ry = Math.max(2, Math.round(rx * sq));
    const w = rx * 2 + 1, h = ry * 2 + 1;
    const cv = S.mk(w, h), g = S.ctxOf(cv);
    sp = padCache[key] = { cv: cv, w: w, h: h, ax: rx, ay: ry };
    padCount++;
    if (!g) return sp;
    try {
      const ring = big ? TV.orange : TV.yellow, ringDk = big ? TV.orangeDk : TV.yellowDk;
      const ell = function (r1, col) {
        if (r1 <= 0) return;
        g.fillStyle = col;
        const r2 = Math.max(1, Math.round(r1 * sq));
        for (let dy = -r2; dy <= r2; dy++) {
          const half = Math.floor(r1 * Math.sqrt(Math.max(0, 1 - (dy * dy) / (r2 * r2 + 0.01))) + 0.4);
          g.fillRect(rx - half, ry + dy, half * 2 + 1, 1);
        }
      };
      if (state === 2) {                    // spent: an empty painted ring
        /* only an outline: the turf shows through */
        const r2 = Math.max(1, Math.round(rx * sq));
        g.fillStyle = "rgba(11,15,24,0.5)";
        for (let dy = -r2; dy <= r2; dy++) {
          const half = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (r2 * r2 + 0.01))) + 0.4);
          const in1 = Math.abs(dy) >= r2 - 0 ? half : 1;
          g.fillRect(rx - half, ry + dy, in1, 1);
          if (in1 < half) g.fillRect(rx + half, ry + dy, 1, 1); else g.fillRect(rx, ry + dy, half + 1, 1);
        }
      } else {
        ell(rx, "#0b0f18"); ell(rx - 1, ring); ell(rx - (big ? 3 : 2), ringDk);
        ell(rx - (big ? 4 : 3), "#1c2a1e");
        const core = Math.max(1, Math.round(rx * (state === 1 ? 0.42 : 0.3)));
        ell(core, state === 1 ? TV.lamp : ring);
        if (big) {
          /* four ticks, like a painted taxi-rank bay */
          g.fillStyle = TV.lamp;
          g.fillRect(rx, 1, 1, 2); g.fillRect(rx, h - 3, 1, 2); g.fillRect(1, ry, 3, 1); g.fillRect(w - 4, ry, 3, 1);
        }
      }
    } catch (e) { /* headless canvas */ }
    return sp;
  }
  function drawPads(ctx, view) {
    const list = view.pads || padList || (padList = W.boostPads());
    const fr = view.rm ? 0 : Math.floor(view.time * 3) & 1;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      proj(p.x, p.y, 0, P);
      if (!onScreen(P.x, P.y, 24)) continue;
      const sp = padSprite(!!p.big, p.active ? fr : 2, rc.k, rc.sq);
      ctx.drawImage(sp.cv, Math.round(P.x) - sp.ax, Math.round(P.y) - sp.ay);
    }
  }

  /* chevrons on the turf pointing at the goal the player attacks */
  function drawAttack(ctx, view) {
    const a = view.juice ? view.juice.attack : 0;
    if (!(a > 0.02)) return;
    const gx = W.GOAL_CX;
    /* painted road arrows: shaft and head, so the direction reads from any angle */
    const pt = function (x, y, first) {
      proj(x, y, 0, P);
      if (first) ctx.moveTo(Math.round(P.x), Math.round(P.y)); else ctx.lineTo(Math.round(P.x), Math.round(P.y));
    };
    for (let i = 0; i < 3; i++) {
      const on = view.rm ? 1 : ((Math.floor(view.time * 4) % 3) === i ? 1 : 0.4);
      const y = 60 + i * 8;
      ctx.fillStyle = "rgba(" + A.look.theme.arrow + "," + (a * 0.85 * on).toFixed(2) + ")";
      ctx.beginPath();
      pt(gx - 0.7, y, true); pt(gx + 0.7, y); pt(gx + 0.7, y + 3); pt(gx + 2, y + 3);
      pt(gx, y + 5.4); pt(gx - 2, y + 3); pt(gx - 0.7, y + 3);
      ctx.closePath(); ctx.fill();
    }
  }

  /* ================= stands, boards, masts ================= */
  /* side: 0 y<0, 1 x>W, 2 y>H, 3 x<0. (sx,sy) start, (ax,ay) along, (nx,ny) outward */
  const SIDES = [
    { sx: 0, sy: 0, ax: 1, ay: 0, nx: 0, ny: -1, len: C.PITCH_W, goal: true },
    { sx: C.PITCH_W, sy: 0, ax: 0, ay: 1, nx: 1, ny: 0, len: C.PITCH_H, goal: false },
    { sx: 0, sy: C.PITCH_H, ax: 1, ay: 0, nx: 0, ny: 1, len: C.PITCH_W, goal: true },
    { sx: 0, sy: 0, ax: 0, ay: 1, nx: -1, ny: 0, len: C.PITCH_H, goal: false },
  ];
  const BOARD_OFF = 1.8, BOARD_H = 1.5, STAND_OFF = 5.5, STAND_Z0 = 1.4, STAND_RISE = 0.42;

  function isFar(sd) { return depth(sd.nx, sd.ny) < 0; }

  function drawBoardRun(ctx, view, sd, a0, a1, far) {
    const T = A.T;
    const bx = sd.sx + sd.nx * BOARD_OFF, by = sd.sy + sd.ny * BOARD_OFF;
    if (!far) {
      /* near side: a low kerb so nothing hides the touchline */
      if (!T.boardBack) return;
      const L = a1 - a0;
      plane(ctx, T.boardBack, 0, 0, 8, 3, bx + sd.ax * a0, by + sd.ay * a0, 0.55,
        sd.ax * L / 8, sd.ay * L / 8, 0, 0, 0, -0.55 / 3);
      return;
    }
    const goalOn = view.juice && view.juice.boardsGoal;
    const tex = goalOn ? T.boardsGoal[Math.floor(view.time * 2.5) & 1] : T.boards;
    const tw = goalOn ? T.boardsGoalW : T.boardsW;
    if (!tex) return;
    /* text must read left to right on screen */
    const dirX = sd.ax * rc.c - sd.ay * rc.s;
    const flip = dirX < 0;
    const need = Math.round((a1 - a0) * A.BOARD_T);
    let u = Math.round(a0 * A.BOARD_T * 1.7 + sd.len * 3) % tw, done = 0;
    while (done < need) {
      const run = Math.min(need - done, tw - u);
      const at = flip ? a1 - done / A.BOARD_T : a0 + done / A.BOARD_T;
      const dir = flip ? -1 : 1;
      plane(ctx, tex, u, 0, run, A.BOARD_ROWS,
        bx + sd.ax * at, by + sd.ay * at, BOARD_H,
        sd.ax * dir / A.BOARD_T, sd.ay * dir / A.BOARD_T, 0,
        0, 0, -BOARD_H / A.BOARD_ROWS);
      done += run; u = (u + run) % tw;
    }
  }
  function drawBoards(ctx, view, sd, far) {
    if (sd.goal) {
      drawBoardRun(ctx, view, sd, 0, 29.4, far);
      drawBoardRun(ctx, view, sd, 38.6, sd.len, far);
    } else drawBoardRun(ctx, view, sd, 0, sd.len, far);
    ident(ctx);
  }

  const NEAR_FALL = 0.3;      // near stands drop away below pitch level
  function drawStand(ctx, view, sd, far) {
    const T = A.T;
    if (!T.crowd) return;
    const D = A.STAND_DEPTH;
    const zf = far ? STAND_Z0 : -0.3, zb = far ? STAND_Z0 + D * STAND_RISE : -0.3 - D * NEAR_FALL;
    const fx = sd.sx + sd.nx * STAND_OFF, fy = sd.sy + sd.ny * STAND_OFF;          // front foot
    const bx = sd.sx + sd.nx * (STAND_OFF + D), by = sd.sy + sd.ny * (STAND_OFF + D);   // back foot
    const ex = sd.ax * sd.len, ey = sd.ay * sd.len;
    /* cull: all four corners off one side of the viewport */
    proj(fx, fy, zf, P); proj(bx + ex, by + ey, zb, Q);
    const minX = Math.min(P.x, Q.x), maxX = Math.max(P.x, Q.x);
    proj(fx + ex, fy + ey, zf, P); proj(bx, by, zb, Q);
    const lo = Math.min(minX, P.x, Q.x), hi = Math.max(maxX, P.x, Q.x);
    if (hi < rc.x0 - 4 || lo > rc.x0 + rc.w + 4) return;
    if (far) {
      /* front wall faces the camera */
      quad(ctx, A.look.theme.wall, fx, fy, 0, fx + ex, fy + ey, 0, fx + ex, fy + ey, zf, fx, fy, zf);
      quad(ctx, A.look.theme.lip, fx, fy, zf - 0.25, fx + ex, fy + ey, zf - 0.25, fx + ex, fy + ey, zf, fx, fy, zf);
    }
    const hype = view.juice ? view.juice.hype : 0;
    let fr;
    if (view.rm) fr = hype > 0.6 ? 2 : 0;
    else if (hype > 0.6) fr = (Math.floor(view.time * 3) & 1) ? 2 : 1;
    else fr = (Math.floor(view.time * (1.1 + hype)) & 1) ? 1 : 0;
    const tex = T.crowd[fr];
    const tw = Math.round(sd.len * A.CROWD_T), th = T.crowdH;
    const dirX = sd.ax * rc.c - sd.ay * rc.s;
    const flip = dirX < 0;
    const u0 = (sd.len < 100) ? 54 : 0;
    const dir = flip ? -1 : 1;
    if (far) {
      /* seats rise away from the pitch: texture row 0 is the back row */
      plane(ctx, tex, u0, 0, tw, th, flip ? bx + ex : bx, flip ? by + ey : by, zb,
        sd.ax * dir / A.CROWD_T, sd.ay * dir / A.CROWD_T, 0,
        -sd.nx / A.CROWD_T, -sd.ny / A.CROWD_T, (zf - zb) / th);
    } else {
      /* seen from above and behind: row 0 against the pitch, falling away */
      plane(ctx, tex, u0, 0, tw, th, flip ? fx + ex : fx, flip ? fy + ey : fy, zf,
        sd.ax * dir / A.CROWD_T, sd.ay * dir / A.CROWD_T, 0,
        sd.nx / A.CROWD_T, sd.ny / A.CROWD_T, (zb - zf) / th);
    }
    ident(ctx);
    if (!far) {
      /* a pale concrete lip where the terrace meets the track */
      quad(ctx, A.look.theme.lip, fx, fy, 0, fx + ex, fy + ey, 0, fx + ex, fy + ey, zf, fx, fy, zf);
    }
  }

  const MASTS = [[-7.5, -7.5], [C.PITCH_W + 7.5, -7.5], [-7.5, C.PITCH_H + 7.5], [C.PITCH_W + 7.5, C.PITCH_H + 7.5]];
  const MAST_H = 15;
  function drawMasts(ctx, view) {
    const mid = depth(C.PITCH_W / 2, C.PITCH_H / 2);
    const lit = view.lightFlicker == null ? 1 : view.lightFlicker;
    for (let i = 0; i < 4; i++) {
      const mx = MASTS[i][0], my = MASTS[i][1];
      if (depth(mx, my) > mid - 20) continue;         // only masts behind the play
      /* palms and windmills are shorter than the lamp masts, so their heads are in the picture */
      proj(mx, my, 0, P); proj(mx, my, A.look.theme.masts === "lamps" ? MAST_H : 7.5, Q);
      if (!onScreen(Q.x, Q.y, 40) && !onScreen(P.x, P.y, 40)) continue;
      const x = Math.round(P.x), yb = Math.round(P.y), yt = Math.round(Q.y);
      const kk = Math.max(1, Math.round(rc.k / 6));
      const stands = A.look.theme.masts;
      if (stands === "palm") { drawPalm(ctx, view, x, yb, yt, kk, i); continue; }
      if (stands === "windmill") { drawWindmill(ctx, view, x, yb, yt, kk, i); continue; }
      ctx.fillStyle = "#070a10"; ctx.fillRect(x - kk - 1, yt, kk * 2 + 2, yb - yt);
      ctx.fillStyle = "#3c4a61"; ctx.fillRect(x - kk, yt, kk, yb - yt);
      ctx.fillStyle = "#232d3e"; ctx.fillRect(x, yt, kk, yb - yt);
      /* lamp bank */
      const lw = Math.max(7, Math.round(rc.k * 1.5)), lh = Math.max(4, Math.round(rc.k * 0.8));
      ctx.fillStyle = "#070a10"; ctx.fillRect(x - lw - 1, yt - lh - 1, lw * 2 + 2, lh + 2);
      ctx.fillStyle = "#1a2333"; ctx.fillRect(x - lw, yt - lh, lw * 2, lh);
      const on = lit > 0.8 ? TV.lamp : lit > 0.6 ? "#b8a66a" : "#4a4636";
      ctx.fillStyle = on;
      const step = Math.max(2, Math.floor(lw / 3));
      for (let lx = -lw + 1; lx < lw - 1; lx += step) {
        ctx.fillRect(x + lx, yt - lh + 1, step - 1, Math.max(1, (lh >> 1) - 1));
        ctx.fillRect(x + lx, yt - (lh >> 1), step - 1, Math.max(1, (lh >> 1) - 1));
      }
      if (lit > 0.8) {
        ctx.fillStyle = "rgba(255,243,196,.28)";
        ctx.fillRect(x - lw - 3, yt - (lh >> 1) - 1, lw * 2 + 6, 1);
        ctx.fillRect(x - 1, yt - lh - 4, 1, lh + 7);
      }
    }
  }

  /* by day the corners hold something else than lamps */
  function drawPalm(ctx, view, x, yb, yt, kk, i) {
    const r = Math.max(8, Math.round(rc.k * 2.6)), sway = view.rm ? 0 : Math.round(Math.sin(view.time * 1.3 + i) * kk);
    const lean = (i & 1) ? -1 : 1;
    for (let y = yb; y > yt; y -= 3) {
      const bend = Math.round(lean * kk * 3 * Math.pow((yb - y) / Math.max(1, yb - yt), 2));
      ctx.fillStyle = "#070a10"; ctx.fillRect(x + bend - kk - 1, y - 3, kk * 2 + 2, 3);
      ctx.fillStyle = (y / 3) & 1 ? "#8a5a30" : "#a8713c"; ctx.fillRect(x + bend - kk, y - 3, kk * 2, 3);
    }
    const tx = x + lean * kk * 3 + sway;
    const leaf = [[-1, 0.25], [-0.85, -0.35], [-0.3, -0.65], [0.3, -0.65], [0.85, -0.35], [1, 0.25]];
    for (let l = 0; l < leaf.length; l++) {
      const ex = tx + leaf[l][0] * r * 1.3, ey = yt + leaf[l][1] * r;
      pline(ctx, tx, yt, ex, ey, kk + 2, "#0c3a24");
      pline(ctx, tx, yt - 1, ex, ey - 1, kk + 1, l & 1 ? "#2fae5c" : "#1f8a4a");
    }
    ctx.fillStyle = "#6b4226"; ctx.fillRect(tx - kk - 1, yt - 1, kk * 2 + 2, kk * 2);
  }
  function drawWindmill(ctx, view, x, yb, yt, kk, i) {
    const r = Math.max(8, Math.round(rc.k * 2.2)), top = yt + Math.round(r * 0.3);
    pline(ctx, x - kk * 4, yb, x, top, kk, "#3a2718");
    pline(ctx, x + kk * 4, yb, x, top, kk, "#3a2718");
    pline(ctx, x - kk * 3, yb - (yb - top) * 0.25, x + kk * 2, yb - (yb - top) * 0.5, 1, "#3a2718");
    pline(ctx, x + kk * 3, yb - (yb - top) * 0.25, x - kk * 2, yb - (yb - top) * 0.5, 1, "#3a2718");
    const turn = view.rm ? 0.4 : view.time * 1.1 + i;
    for (let b = 0; b < 8; b++) {
      const a = turn + b * m.TAU / 8;
      pline(ctx, x, top, x + Math.cos(a) * r, top + Math.sin(a) * r, kk + 1, "#3a2718");
      pline(ctx, x, top, x + Math.cos(a) * r * 0.92, top + Math.sin(a) * r * 0.92, kk, b & 1 ? "#e1e4e6" : "#a7aeb4");
    }
    ctx.fillStyle = "#b8442f"; ctx.fillRect(x - kk - 1, top - kk - 1, kk * 2 + 2, kk * 2 + 2);
  }

  /* ================= goals ================= */
  function drawGoal(ctx, view, end, pass) {
    const T = A.T.net;
    if (!T) return;
    const d = end === 0 ? -1 : 1;
    const team = end === 0 ? "blue" : "orange";          // the side that defends it
    const set = T[team];
    const bulge = view.juice ? (end === 0 ? view.juice.bulge0 : view.juice.bulge1) || 0 : 0;
    const gx = W.GOAL_CX, half = W.GOAL_HALF, Hh = C.GOAL_HEIGHT;
    const dep = C.GOAL_DEPTH + bulge;
    const yb = end + d * dep;
    const backFar = depth(0, yb) < depth(0, end);
    const NT = A.NET_T;
    const k = rc.k;
    const postW = Math.max(2, Math.round(k * 0.26));
    const netPass = backFar ? 0 : 1, framePass = backFar ? 1 : 0;
    if (pass === netPass) {
      const us = dep / T.gd;
      if (backFar) plane(ctx, set.back, 0, 0, T.gw, T.gh, gx - half, yb, Hh, 1 / NT, 0, 0, 0, 0, -Hh / T.gh);
      plane(ctx, set.side, 0, 0, T.gd, T.gh, gx - half, end, Hh, 0, d * us, 0, 0, 0, -Hh / T.gh);
      plane(ctx, set.side, 0, 0, T.gd, T.gh, gx + half, end, Hh, 0, d * us, 0, 0, 0, -Hh / T.gh);
      plane(ctx, set.roof, 0, 0, T.gw, T.gd, gx - half, end, Hh, 1 / NT, 0, 0, 0, d * us, 0);
      if (!backFar) plane(ctx, set.back, 0, 0, T.gw, T.gh, gx - half, yb, Hh, 1 / NT, 0, 0, 0, 0, -Hh / T.gh);
      ident(ctx);
      /* back stanchions */
      proj(gx - half, yb, 0, P); proj(gx - half, yb, Hh, Q);
      ctx.fillStyle = "#9fb0c6"; ctx.fillRect(Math.round(P.x), Math.round(Q.y), 1, Math.round(P.y - Q.y));
      proj(gx + half, yb, 0, P); proj(gx + half, yb, Hh, Q);
      ctx.fillRect(Math.round(P.x), Math.round(Q.y), 1, Math.round(P.y - Q.y));
    }
    if (pass === framePass) {
      const trim = team === "blue" ? TV.blue : TV.orange;
      /* crossbar, then posts with a dark keyline */
      proj(gx - half, end, Hh, P); proj(gx + half, end, Hh, Q);
      pline(ctx, P.x, P.y - postW, Q.x, Q.y - postW, postW + 1, "#070a10");
      pline(ctx, P.x, P.y - postW, Q.x, Q.y - postW, postW, TV.paper);
      for (let i = -1; i <= 1; i += 2) {
        proj(gx + i * half, end, 0, P); proj(gx + i * half, end, Hh, Q);
        const x = Math.round(P.x), yt = Math.round(Q.y) - postW, hh = Math.round(P.y) - yt;
        ctx.fillStyle = "#070a10"; ctx.fillRect(x - 1, yt - 1, postW + 2, hh + 2);
        ctx.fillStyle = TV.paper; ctx.fillRect(x, yt, postW, hh);
        ctx.fillStyle = "#b9c0cc"; ctx.fillRect(x + postW - 1, yt + 1, 1, hh - 1);
        ctx.fillStyle = trim; ctx.fillRect(x, Math.round(P.y) - Math.max(2, postW), postW, Math.max(2, postW));
      }
    }
  }

  /* ================= shadows + lights ================= */
  const LIGHT_Z = 26;
  function carShadows(ctx, view, car) {
    if (car.demo.active) return;
    const lit = view.lightFlicker == null ? 1 : view.lightFlicker;
    const sun = A.look.theme.sun;                    // one hard shadow by day
    const n = view.q > 0 && !sun ? 4 : 1;
    const hx = Math.cos(car.heading) * 2.15, hy = Math.sin(car.heading) * 2.15;
    const wx = -Math.sin(car.heading) * 0.98, wy = Math.cos(car.heading) * 0.98;
    ctx.fillStyle = "rgba(4,10,8," + (sun ? 0.3 : 0.16 * lit + 0.04).toFixed(3) + ")";
    /* the shadow of the whole body: its floor's shadow swept to its roof's, so on
       the ground it grows out from under the wheels instead of lying loose beside them */
    const z0 = car.z, z1 = car.z + 1.0;
    for (let i = 0; i < n; i++) {
      let ox = 0, oy = 0, dx = 0, dy = 0;
      if (sun) { ox = sun[0] * z0; oy = sun[1] * z0; dx = sun[0] * z1 - ox; dy = sun[1] * z1 - oy; }
      else if (n > 1) {
        const lx = car.x - MASTS[i][0], ly = car.y - MASTS[i][1];
        const f0 = z0 / (LIGHT_Z - z0), f1 = z1 / (LIGHT_Z - z1);
        ox = lx * f0; oy = ly * f0; dx = lx * f1 - ox; dy = ly * f1 - oy;
      }
      const cx = car.x + ox, cy = car.y + oy;
      ctx.beginPath();
      let first = true;
      for (let k = 0; k < 4; k++) {
        /* corner k sits between the walls before and after it; a wall facing the
           sweep takes the roof's corners, the others the floor's */
        const sf = k === 0 || k === 3 ? 1 : -1, ss = k < 2 ? 1 : -1;
        const px = cx + hx * sf + wx * ss, py = cy + hy * sf + wy * ss;
        const side = (wx * dx + wy * dy) * ss > 0, end = (hx * dx + hy * dy) * sf > 0;
        /* walls in order: side(+w) from 0 to 1, tail from 1 to 2, side(-w) from 2 to 3, nose from 3 to 0 */
        const before = k & 1 ? side : end, after = k & 1 ? end : side;
        for (let t = 0; t < 2; t++) {
          const roof = t ? after : before;
          if (t && before === after) break;
          proj(px + (roof ? dx : 0), py + (roof ? dy : 0), 0, P);
          if (first) { ctx.moveTo(P.x, P.y); first = false; } else ctx.lineTo(P.x, P.y);
        }
      }
      ctx.closePath(); ctx.fill();
    }
    /* contact shadow straight below */
    const fade = m.clamp(1 - car.z / 6, 0.25, 1);
    ctx.fillStyle = "rgba(4,10,8," + (0.3 * fade).toFixed(3) + ")";
    ctx.beginPath();
    proj(car.x + hx * 0.9 + wx * 0.85, car.y + hy * 0.9 + wy * 0.85, 0, P); ctx.moveTo(P.x, P.y);
    proj(car.x + hx * 0.9 - wx * 0.85, car.y + hy * 0.9 - wy * 0.85, 0, P); ctx.lineTo(P.x, P.y);
    proj(car.x - hx * 0.9 - wx * 0.85, car.y - hy * 0.9 - wy * 0.85, 0, P); ctx.lineTo(P.x, P.y);
    proj(car.x - hx * 0.9 + wx * 0.85, car.y - hy * 0.9 + wy * 0.85, 0, P); ctx.lineTo(P.x, P.y);
    ctx.closePath(); ctx.fill();
  }
  /* drawn ball radius in picture pixels. Never under 4.5 (a ball of about 14 CSS px with its rim on a phone), even
     with the camera at its widest; the physics radius is untouched */
  function ballDrawR(k) { return Math.max(4.5, C.BALL_DRAW_RADIUS * k); }
  function ballShadows(ctx, view) {
    const b = view.ball, lit = view.lightFlicker == null ? 1 : view.lightFlicker;
    const z = Math.max(0, b.z - C.BALL_RADIUS);
    const r = ballDrawR(rc.k);
    const sun = A.look.theme.sun;
    const n = sun ? 1 : view.q > 0 ? 4 : 0;
    ctx.fillStyle = "rgba(4,10,8," + (sun ? 0.3 : 0.17 * lit + 0.03).toFixed(3) + ")";
    for (let i = 0; i < n; i++) {
      const f = (z + 0.5) / (LIGHT_Z + 14 - z);
      if (sun) proj(b.x + sun[0] * (z + 1), b.y + sun[1] * (z + 1), 0, P);
      else proj(b.x + (b.x - MASTS[i][0]) * f, b.y + (b.y - MASTS[i][1]) * f, 0, P);
      ctx.beginPath(); ctx.ellipse(P.x, P.y, r * 0.95, r * 0.95 * rc.sq, 0, 0, m.TAU); ctx.fill();
    }
    const fade = m.clamp(1 - z / 14, 0.3, 1);
    proj(b.x, b.y, 0, P);
    ctx.fillStyle = "rgba(4,10,8," + (0.42 * fade).toFixed(3) + ")";
    ctx.beginPath(); ctx.ellipse(P.x, P.y, r * (0.55 + 0.4 * fade), r * (0.55 + 0.4 * fade) * rc.sq, 0, 0, m.TAU); ctx.fill();
  }
  function headlights(ctx, car, strength) {
    if (car.demo.active || car.z > 2.5 || A.look.theme.sun) return;
    const hx = Math.cos(car.heading), hy = Math.sin(car.heading);
    const ox = car.x + hx * 2.1, oy = car.y + hy * 2.1;
    for (let pass = 0; pass < 2; pass++) {
      const len = pass ? 6 : 11, spread = pass ? 0.2 : 0.36;
      ctx.fillStyle = "rgba(255,243,196," + (strength * (pass ? 0.1 : 0.06)).toFixed(3) + ")";
      ctx.beginPath();
      proj(ox - hy * 0.7, oy + hx * 0.7, 0, P); ctx.moveTo(P.x, P.y);
      proj(ox + hx * len - hy * (0.7 + len * spread), oy + hy * len + hx * (0.7 + len * spread), 0, P); ctx.lineTo(P.x, P.y);
      proj(ox + hx * (len + 1.2), oy + hy * (len + 1.2), 0, P); ctx.lineTo(P.x, P.y);
      proj(ox + hx * len + hy * (0.7 + len * spread), oy + hy * len - hx * (0.7 + len * spread), 0, P); ctx.lineTo(P.x, P.y);
      proj(ox + hy * 0.7, oy - hx * 0.7, 0, P); ctx.lineTo(P.x, P.y);
      ctx.closePath(); ctx.fill();
    }
  }

  /* ================= entities ================= */
  function drawCar(ctx, view, car) {
    if (car.demo.active) return;
    const j = view.juice && view.juice.car ? view.juice.car[car.id] : null;
    const spin = j ? j.spin || 0 : 0;
    const sy = j ? j.sy || 1 : 1;
    const sp = A.taxi(car.team, rc.k, rc.sq, car.heading + rc.rot + spin);
    proj(car.x, car.y, car.z, P);
    if (!onScreen(P.x, P.y, sp.w)) return;
    const sxs = 1 + (1 - sy) * 0.6;
    const dw = Math.round(sp.w * sxs), dh = Math.round(sp.h * sy);
    const dx = Math.round(P.x - sp.ax * sxs), dy = Math.round(P.y - sp.ay * sy);
    /* boost flame behind the tail */
    if (car.boostHeld) {
      const tx = car.x - Math.cos(car.heading) * 2.35, ty = car.y - Math.sin(car.heading) * 2.35;
      proj(tx, ty, car.z + 0.7, Q);
      const fl = (Math.floor(view.time * 30) & 1) ? 1 : 0;
      const r = Math.max(2, Math.round(rc.k * 0.42));
      ctx.fillStyle = "#ff8a1f"; ctx.fillRect(Math.round(Q.x) - r - fl, Math.round(Q.y) - r, r * 2 + fl * 2, r * 2);
      ctx.fillStyle = "#ffd23f"; ctx.fillRect(Math.round(Q.x) - r + 1, Math.round(Q.y) - r + 1, r * 2 - 2, r * 2 - 2);
      ctx.fillStyle = "#ffffff"; ctx.fillRect(Math.round(Q.x) - (r >> 1), Math.round(Q.y) - (r >> 1), r, r);
    }
    ctx.drawImage(sp.cv, sp.sx, sp.sy, sp.w, sp.h, dx, dy, dw, dh);
  }

  const TRAIL_COL = ["rgba(244,241,228,.30)", "rgba(244,241,228,.55)", "rgba(255,210,63,.6)", "rgba(255,138,31,.75)", "#fff3c4"];
  function drawBall(ctx, view) {
    const b = view.ball, k = rc.k;
    const lift = C.BALL_DRAW_RADIUS - C.BALL_RADIUS;
    const r = ballDrawR(k);
    /* trail: hotter with speed */
    const tr = view.trail;
    if (tr && view.q > 0) {
      const spd = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
      if (spd > 9) {
        const hot = spd > 30 ? 2 : spd > 20 ? 1 : 0;
        for (let i = 0; i < tr.length - 1; i++) {
          const fr = i / tr.length;
          proj(tr[i].x, tr[i].y, tr[i].z + lift, P);
          const sz = Math.max(1, Math.round(r * (0.25 + fr * 0.55)));
          ctx.fillStyle = TRAIL_COL[Math.min(4, (fr > 0.5 ? 1 : 0) + hot + (fr > 0.85 && hot ? 1 : 0))];
          ctx.fillRect(Math.round(P.x - sz / 2), Math.round(P.y - sz / 2), sz, sz);
        }
      }
    }
    proj(b.x, b.y, b.z + lift, P);
    /* height line: dotted, straight down to the turf */
    if (b.z > 1.6) {
      proj(b.x, b.y, 0, Q);
      ctx.fillStyle = "rgba(244,241,228,.5)";
      for (let y = Math.round(P.y + r + 2); y < Q.y - 1; y += 3) ctx.fillRect(Math.round(P.x), y, 1, 1);
    }
    const sy = view.juice ? view.juice.ballSy || 1 : 1;
    const M = view.juice && view.juice.ballM ? view.juice.ballM : IDM;
    A.drawBall(ctx, P.x, P.y + r * (1 - sy), r, M, rc.rot, rc.sq, sy);
  }
  const IDM = [1, 0, 0, 0, 1, 0, 0, 0, 1];

  /* landing marker for an airborne ball */
  function drawGuide(ctx, view) {
    const g = view.guides;
    if (!g || !g.active) return;
    proj(g.landX, g.landY, 0, P);
    const pul = view.rm ? 1 : 1 + 0.18 * Math.sin(view.time * 8);
    const r = C.BALL_DRAW_RADIUS * rc.k * 1.7 * pul;
    ctx.strokeStyle = "#0b0f18"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(P.x, P.y, r, r * rc.sq, 0, 0, m.TAU); ctx.stroke();
    ctx.strokeStyle = TV.yellow; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(P.x, P.y, r, r * rc.sq, 0, 0, m.TAU); ctx.stroke();
    ctx.fillStyle = TV.yellow;
    ctx.fillRect(Math.round(P.x) - 1, Math.round(P.y), 3, 1);
    ctx.fillRect(Math.round(P.x), Math.round(P.y) - 1, 1, 3);
  }

  /* the ring you would have to be inside: shown for a moment after a miss */
  function drawReach(ctx, view) {
    const g = view.juice ? view.juice.reach : null;
    if (!g || !(g.t > 0)) return;
    proj(g.x, g.y, 0, P);
    const r = g.r * rc.k, a = Math.min(1, g.t / 0.2);
    ctx.globalAlpha = a * 0.25;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.ellipse(P.x, P.y, r, r * rc.sq, 0, 0, m.TAU); ctx.fill();
    ctx.globalAlpha = a;
    ctx.strokeStyle = "#0b0f18"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(P.x, P.y, r, r * rc.sq, 0, 0, m.TAU); ctx.stroke();
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(P.x, P.y, r, r * rc.sq, 0, 0, m.TAU); ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /* ================= particles ================= */
  const CONF = ["#ffd23f", "#e5383b", "#f4f1e4", "#3ddc6b", "#2f8fff", "#ff8a1f"];
  const SPARK = ["#ffffff", "#fff3c4", "#ffd23f", "#ff8a1f", "#a8480f"];
  const SMOKE = ["#c8d0dc", "#9fb0c6", "#6a7b93", "#46546c", "#2a3446"];
  const DUST = ["#c9b08a", "#a8906c", "#8c6d4c", "#614a36", "#4d3b2c"];
  const FLAME = ["#ffffff", "#fff3c4", "#ffd23f", "#ff8a1f", "#8f1d22"];
  function drawFx(ctx, view) {
    const fx = view.fx;
    const k = rc.k;
    const unit = Math.max(1, Math.round(k / 7));
    for (let i = 0; i < fx.length; i++) {
      const p = fx[i];
      if (p.dead) continue;
      const a = 1 - p.t / p.life;
      if (a <= 0) continue;
      proj(p.x, p.y, p.z, P);
      if (p.kind === "boom" || p.kind === "ring") {
        const kk = 1 - a;
        const rad = (p.kind === "boom" ? 2 + kk * 15 : 0.6 + kk * (p.r || 2.4)) * k;
        ctx.lineWidth = p.kind === "boom" ? Math.max(1, Math.round(3 * a)) : 1;
        ctx.strokeStyle = a > 0.5 ? TV.lamp : a > 0.25 ? TV.yellow : TV.orange;
        ctx.beginPath(); ctx.ellipse(P.x, P.y, rad, rad * rc.sq, 0, 0, m.TAU); ctx.stroke();
        continue;
      }
      if (!onScreen(P.x, P.y, 4)) continue;
      const age = Math.min(4, Math.floor((1 - a) * 5));
      let sz = unit;
      if (p.kind === "spark") ctx.fillStyle = SPARK[age];
      else if (p.kind === "smoke") { ctx.fillStyle = SMOKE[age]; sz = unit * (2 + (age >> 1)); }
      else if (p.kind === "dust") { ctx.fillStyle = DUST[age]; sz = unit * (1 + (age >> 1)); }
      else if (p.kind === "flame") { ctx.fillStyle = FLAME[age]; sz = unit * (age < 2 ? 2 : 1); }
      else {
        ctx.fillStyle = CONF[(p.c | 0) % 6];
        sz = unit * (p.kind === "goalfx" ? 2 : 1);
        /* flutter: confetti flips between wide and thin */
        if (!view.rm && ((Math.floor(view.time * 8) + (p.c | 0)) & 1)) {
          ctx.fillRect(Math.round(P.x), Math.round(P.y), sz, Math.max(1, sz >> 1));
          continue;
        }
      }
      ctx.fillRect(Math.round(P.x - sz / 2), Math.round(P.y - sz / 2), sz, sz);
    }
  }

  /* ================= frame ================= */
  const ents = [{ d: 0, car: null }, { d: 0, car: null }, { d: 0, car: null }];
  const farSide = [false, false, false, false];

  function drawScene(ctx, view) {
    if (!A.T.pitch && !A.T.crowd) A.bake();
    if (A.frameStart) A.frameStart();
    setCam(view);
    const clip = (view.x0 || view.y0 || view.clip);
    if (clip) {
      ctx.save();
      ctx.beginPath(); ctx.rect(rc.x0, rc.y0, rc.w, rc.h); ctx.clip();
    }
    ctx.imageSmoothingEnabled = false;
    const lit = view.lightFlicker == null ? 1 : view.lightFlicker;

    drawGround(ctx);
    drawAttack(ctx, view);
    drawPads(ctx, view);

    /* far side first: stands, boards, masts, the far goal */
    for (let i = 0; i < 4; i++) farSide[i] = isFar(SIDES[i]);
    for (let i = 0; i < 4; i++) if (farSide[i]) drawStand(ctx, view, SIDES[i], true);
    drawMasts(ctx, view);
    for (let i = 0; i < 4; i++) if (farSide[i]) drawBoards(ctx, view, SIDES[i], true);
    const g0far = depth(0, -1) < depth(0, 0), g1far = depth(0, C.PITCH_H + 1) < depth(0, C.PITCH_H);
    if (g0far) drawGoal(ctx, view, 0, 0);
    if (g1far) drawGoal(ctx, view, C.PITCH_H, 0);

    /* light and shadow on the turf */
    const cars = view.cars;
    if (view.q > 0) for (let i = 0; i < cars.length; i++) headlights(ctx, cars[i], 1);
    for (let i = 0; i < cars.length; i++) carShadows(ctx, view, cars[i]);
    ballShadows(ctx, view);
    drawReach(ctx, view);
    drawGuide(ctx, view);

    if (g0far) drawGoal(ctx, view, 0, 1);
    if (g1far) drawGoal(ctx, view, C.PITCH_H, 1);
    if (!g0far) drawGoal(ctx, view, 0, 0);
    if (!g1far) drawGoal(ctx, view, C.PITCH_H, 0);

    /* cars and ball, back to front */
    let n = 0;
    for (let i = 0; i < cars.length && n < 2; i++) { ents[n].d = depth(cars[i].x, cars[i].y); ents[n].car = cars[i]; n++; }
    ents[n].d = depth(view.ball.x, view.ball.y) + 0.01; ents[n].car = null; n++;
    for (let a = 1; a < n; a++) {
      for (let b = a; b > 0 && ents[b - 1].d > ents[b].d; b--) {
        const td = ents[b].d, tc = ents[b].car;
        ents[b].d = ents[b - 1].d; ents[b].car = ents[b - 1].car;
        ents[b - 1].d = td; ents[b - 1].car = tc;
      }
    }
    for (let i = 0; i < n; i++) {
      if (ents[i].car) drawCar(ctx, view, ents[i].car);
      else drawBall(ctx, view);
    }
    drawFx(ctx, view);

    /* near side last */
    if (!g0far) drawGoal(ctx, view, 0, 1);
    if (!g1far) drawGoal(ctx, view, C.PITCH_H, 1);
    for (let i = 0; i < 4; i++) if (!farSide[i]) drawBoards(ctx, view, SIDES[i], false);
    for (let i = 0; i < 4; i++) if (!farSide[i]) drawStand(ctx, view, SIDES[i], false);

    /* load-shedding: the floodlights sag, the taxis' own lights take over */
    if (lit < 0.97) {
      ctx.fillStyle = "rgba(3,6,16," + ((1 - lit) * 1.25).toFixed(3) + ")";
      ctx.fillRect(rc.x0, rc.y0, rc.w, rc.h);
      for (let i = 0; i < cars.length; i++) headlights(ctx, cars[i], 1 + (1 - lit) * 3);
    }
    /* one soft flash on a goal (never with reduced motion) */
    const fl = view.juice ? view.juice.flash : 0;
    if (fl > 0.01 && !view.rm) {
      ctx.fillStyle = "rgba(255,243,196," + (fl * 0.45).toFixed(3) + ")";
      ctx.fillRect(rc.x0, rc.y0, rc.w, rc.h);
    }
    if (clip) ctx.restore();
  }

  /**
   * Pick the pixel buffer for a window.
   *   cssW/cssH  window size in CSS px, dpr = devicePixelRatio
   *   camDpr     the camera's own px-per-CSS-px (min(dpr, 2), as before)
   * Returns { pd: device px per art px (whole), artCss: CSS px per art px,
   *           vw, vh: buffer size, u: art px per UI px, pixelScale, cssW, cssH }.
   */
  /**
   * Buffer and grid sizes.
   * cssW/cssH: the PLAY viewport in CSS px (the camera frames this);
   * fullW/fullH: the whole window (the buffer covers this), default = play;
   * coarse: extra device pixels per art pixel (quality governor).
   * Returns pd (device px per art px), artCss (CSS px per art px), the
   * buffer size vw x vh, and u (art px per UI px: text stays ~2 CSS px/dot).
   */
  function pickSizes(cssW, cssH, dpr, fullW, fullH, coarse) {
    dpr = dpr || 1;
    fullW = fullW || cssW; fullH = fullH || cssH;
    const camDpr = Math.min(dpr, 2);
    const adapt = m.clamp(cssW * camDpr / (C.CAR_CAM.refW || 1264), 0.55, 1.6);
    const ideal = C.CAR_CAM.zoom * adapt / (camDpr * C.ART_PX_PER_M);   // CSS px per art px
    let pd = Math.max(1, Math.round(ideal * dpr)) + (coarse | 0);
    let artCss = pd / dpr;
    /* never let the buffer get huge on tall phones */
    while ((fullW / artCss) * (fullH / artCss) > 520000) { pd++; artCss = pd / dpr; }
    const vw = Math.max(64, Math.ceil(fullW / artCss)), vh = Math.max(64, Math.ceil(fullH / artCss));
    const u = Math.max(1, Math.round(1.9 / artCss));
    return { pd: pd, artCss: artCss, vw: vw, vh: vh, u: u, pixelScale: pd, cssW: cssW, cssH: cssH, camDpr: camDpr };
  }

  return { drawScene, pickSizes, toScreen, artK, MASTS, ballDrawR };
})(RTL.C, RTL.mathx, RTL.world, RTL.spr, RTL.art);
