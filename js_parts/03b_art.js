/* ==========================================================================
   RICKSY TAXI LEAGUE — 03b_art.js
   Every picture in the game, made in code at load (no image files):
     - minibus taxis: a small voxel model ray-cast into 48 pre-rotated pixel
       sprites per team, per zoom step, on demand (one sprite is < 1 ms)
     - the ball: shaded sphere with a rolling panel pattern, drawn per frame
     - textures: floodlit turf with mow bands / wear / chalk, the township
       outside the ground, packed stands, ad boards, goal nets, boost pads
   Nothing here can break gameplay: with no ImageData (headless tests) every
   bake degrades to an empty canvas.
   ========================================================================== */
"use strict";

RTL.art = (function (C, m, S) {
  const TV = C.TV;
  let baked = false;
  const T = {};                 // baked textures by name
  const LE = (function () {     // little-endian check for Uint32 pixel writes
    try { return new Uint8Array(new Uint32Array([0x0a0b0c0d]).buffer)[0] === 0x0d; } catch (e) { return true; }
  })();

  /* ---------- colour helpers ---------- */
  function rgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function pack(r, g, b, a) {
    a = a == null ? 255 : a;
    return LE ? ((a << 24) | (b << 16) | (g << 8) | r) >>> 0 : ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
  }
  function packHex(hex, a) { const c = rgb(hex); return pack(c[0], c[1], c[2], a); }
  function mix(c1, c2, t) {
    return [c1[0] + (c2[0] - c1[0]) * t, c1[1] + (c2[1] - c1[1]) * t, c1[2] + (c2[2] - c1[2]) * t];
  }
  /* fast integer hash -> 0..1 */
  function h2(x, y) {
    let n = (x * 374761393 + y * 668265263) | 0;
    n = (n ^ (n >>> 13)) * 1274126177 | 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  /** paint a canvas through a Uint32 pixel buffer; fn(buf, w, h) */
  function paint(w, h, fn) {
    const cv = S.mk(w, h);
    const g = S.ctxOf(cv);
    if (!g) return cv;
    try {
      const id = g.createImageData(w, h);
      if (!id || !id.data) return cv;
      const buf = new Uint32Array(id.data.buffer);
      fn(buf, w, h);
      g.putImageData(id, 0, 0);
    } catch (e) { /* headless: leave empty */ }
    return cv;
  }
  function bRect(buf, W, H, x, y, w, h, col) {
    x |= 0; y |= 0; w |= 0; h |= 0;
    const x1 = Math.min(W, x + w), y1 = Math.min(H, y + h);
    for (let yy = Math.max(0, y); yy < y1; yy++) {
      for (let xx = Math.max(0, x); xx < x1; xx++) buf[yy * W + xx] = col;
    }
  }
  function bText(buf, W, H, str, x, y, col) {
    for (let i = 0; i < str.length; i++) {
      const gl = S.glyphBits(str[i]);
      if (!gl) { x += 4; continue; }
      for (let yy = 0; yy < gl.h; yy++) {
        for (let xx = 0; xx < gl.w; xx++) {
          if (gl.bits[yy][xx]) {
            const px = x + xx, py = y + yy;
            if (px >= 0 && py >= 0 && px < W && py < H) buf[py * W + px] = col;
          }
        }
      }
      x += gl.w + 1;
    }
    return x;
  }
  function textW(str) {
    let w = 0;
    for (let i = 0; i < str.length; i++) { const gl = S.glyphBits(str[i]); w += (gl ? gl.w : 3) + 1; }
    return w - 1;
  }

  /* =====================================================================
     TAXI — voxel model + ray-cast sprite bake
     Local frame (metres): x forward, y left, z up. Footprint about 4.3 x 1.9.
     ===================================================================== */
  const VX = 0.075;                       // voxel edge (m)
  const GX0 = -2.25, GY0 = -1.05;         // grid origin
  const NX = 60, NY = 28, NZ = 30;        // 4.5 x 2.1 x 2.25 m
  const M_BODY = 1, M_ROOF = 2, M_GLASS = 3, M_STRIPE = 4, M_TYRE = 5, M_RIM = 6,
    M_DARK = 7, M_HEAD = 8, M_TAIL = 9, M_SIGN = 10, M_MARKA = 11, M_MARKB = 12;
  let grid = null;

  function inWheel(x, ay, z) {
    if (ay < 0.64 || ay > 0.99) return 0;
    for (let i = 0; i < 2; i++) {
      const cx = i ? -1.32 : 1.32;
      const d2 = (x - cx) * (x - cx) + (z - 0.38) * (z - 0.38);
      if (d2 < 0.38 * 0.38) return d2 < 0.19 * 0.19 && ay > 0.86 ? M_RIM : M_TYRE;
    }
    return 0;
  }
  function solid(x, ay, z) {
    if (z < 0.3 || z > 2.02 || x < -2.12 || x > 2.12) return false;
    let halfW = 0.95;
    if (z > 1.8) halfW -= (z - 1.8) * 0.55;
    if (ay > halfW) return false;
    if (x > 1.3) {
      const zmax = x < 1.85 ? 2.02 - (x - 1.3) * (0.82 / 0.55) : 1.2 - (x - 1.85) * (0.2 / 0.27);
      if (z > zmax) return false;
    }
    if (x < -1.95 && z > 2.02 - (-1.95 - x) * 0.9) return false;
    if (ay > 0.6) {
      for (let i = 0; i < 2; i++) {
        const cx = i ? -1.32 : 1.32;
        if ((x - cx) * (x - cx) + (z - 0.38) * (z - 0.38) < 0.46 * 0.46) return false;
      }
    }
    return true;
  }
  function matAt(x, y, z) {
    const ay = Math.abs(y);
    const w = inWheel(x, ay, z);
    if (w) return w;
    if (!solid(x, ay, z)) {
      if (x > 0.3 && x < 0.9 && ay < 0.4 && z >= 2.02 && z < 2.2) return M_SIGN;
      return 0;
    }
    if (z < 0.52) return M_DARK;
    if (x > 1.3 && z > 1.22) return ay < 0.78 ? M_GLASS : M_BODY;          // windscreen
    if (x > 1.98) {
      if (z > 0.74 && z < 1.0 && ay > 0.48 && ay < 0.88) return M_HEAD;
      if (z < 0.74 && ay < 0.62) return M_DARK;
      return M_BODY;
    }
    if (x < -1.98) {
      if (z > 0.8 && z < 1.1 && ay > 0.52 && ay < 0.9) return M_TAIL;
      if (z > 1.3 && z < 1.8 && ay < 0.72) return M_GLASS;
      return M_BODY;
    }
    if (z > 1.86) {
      if (ay < 0.26 && x < 0.1 && x > -1.85) return M_MARKA;                // long centre stripe
      if ((x > -1.8 && x < -1.25) || (x > -0.8 && x < -0.25)) return M_MARKB;   // cross bands
      return M_ROOF;
    }
    if (ay > 0.78) {
      if (z > 1.25 && z < 1.76 && x < 1.22 && x > -1.88) {
        const p = ((x + 1.88) % 0.82);
        return p < 0.1 ? M_BODY : M_GLASS;
      }
      if (z > 0.8 && z < 1.03) return M_STRIPE;
    }
    return M_BODY;
  }
  function buildGrid() {
    grid = new Uint8Array(NX * NY * NZ);
    for (let iz = 0; iz < NZ; iz++) {
      for (let iy = 0; iy < NY; iy++) {
        for (let ix = 0; ix < NX; ix++) {
          grid[(iz * NY + iy) * NX + ix] =
            matAt(GX0 + (ix + 0.5) * VX, GY0 + (iy + 0.5) * VX, (iz + 0.5) * VX);
        }
      }
    }
  }

  /* 4-step ramps per material: [shadow, dark, mid, light] */
  function ramp(a, b, c, d) { return [packHex(a), packHex(b), packHex(c), packHex(d)]; }
  const RAMPS = {};
  function buildRamps() {
    const common = {};
    common[M_GLASS] = ramp("#0a1220", "#12233a", "#1d3a5c", "#6db4e6");
    common[M_STRIPE] = ramp("#8a6508", "#d1a312", "#ffd23f", "#fff0a0");
    common[M_TYRE] = ramp("#05070a", "#0b0e14", "#161a22", "#262c38");
    common[M_RIM] = ramp("#566072", "#96a2b4", "#d4dae6", "#ffffff");
    common[M_DARK] = ramp("#090c12", "#151c28", "#232d3e", "#3a475c");
    common[M_HEAD] = ramp("#d9c070", "#ffe98a", "#fff3c4", "#ffffff");
    common[M_TAIL] = ramp("#6a1014", "#b01c22", "#ff3b3b", "#ff9090");
    common[M_SIGN] = ramp("#b8860b", "#ffd23f", "#fff0a0", "#ffffff");
    const white = ramp("#7f8a9c", "#bcc6d6", "#eef0ea", "#ffffff");
    const blue = {}, orange = {};
    for (const k in common) { blue[k] = common[k]; orange[k] = common[k]; }
    blue[M_BODY] = ramp("#123a78", "#1b59b8", "#2f8fff", "#6cb6ff");
    blue[M_ROOF] = ramp("#1b59b8", "#2f8fff", "#3f9aff", "#58a8ff");
    blue[M_MARKA] = white; blue[M_MARKB] = blue[M_ROOF];
    orange[M_BODY] = ramp("#7a2f08", "#c45410", "#ff8a1f", "#ffb060");
    orange[M_ROOF] = ramp("#c45410", "#f47c14", "#ff8a1f", "#ffa040");
    orange[M_MARKA] = orange[M_ROOF]; orange[M_MARKB] = white;
    RAMPS.blue = blue; RAMPS.orange = orange;
    buildPaints(blue, white);
  }

  /* ---------- paint jobs for the player's taxi (C.SKINS) ----------
     A paint is a ramp set plus, for most, a pattern: fn(material, x, y, z) in
     the taxi's own metres returns another ramp for that voxel, or nothing.
     Glass, wheels, lamps and the sign never change, and none of them is
     orange: that is the other side. */
  const PATTERNS = {};
  const PAINT = { current: "blue" };
  function cellHash(x, y, z, s) { return h2(Math.floor((x + 8) / s) * 31 + Math.floor((z + 8) / s), Math.floor((y + 8) / s)); }
  function buildPaints(blue, white) {
    const job = function (id, parts, pattern) {
      const set = {};
      for (const k in blue) set[k] = blue[k];
      for (const k in parts) set[k] = parts[k];
      RAMPS[id] = set;
      if (pattern) PATTERNS[id] = pattern;
    };
    const painted = function (mt) { return mt === M_BODY || mt === M_ROOF || mt === M_MARKA || mt === M_MARKB || mt === M_STRIPE; };
    const solidPaint = function (body, roof, mark, cross, stripe) {
      const o = {};
      o[M_BODY] = body; o[M_ROOF] = roof; o[M_MARKA] = mark; o[M_MARKB] = cross; o[M_STRIPE] = stripe;
      return o;
    };

    const royal = ramp("#123a78", "#1b59b8", "#2f8fff", "#6cb6ff");
    const pearlW = ramp("#8b93a5", "#c3cbd9", "#f4f6f2", "#ffffff");
    job("pearl", solidPaint(pearlW, ramp("#aeb6c6", "#dbe0ea", "#f8f9f5", "#ffffff"), royal, royal, pearlW), function (mt, x, y, z) {
      if (mt !== M_STRIPE) return null;
      return ((Math.floor((x + 8) / 0.3) + (z > 0.915 ? 1 : 0)) & 1) ? royal : null;
    });

    const jac = ramp("#2c1458", "#4f2a9a", "#7c4dd8", "#a884f0");
    const bloom = ramp("#8a63c4", "#b992ee", "#e0c4ff", "#f6eaff");
    job("jacaranda", solidPaint(jac, ramp("#4f2a9a", "#7c4dd8", "#9566e8", "#b48cf6"), bloom, jac, pearlW), function (mt, x, y, z) {
      return painted(mt) && mt !== M_STRIPE && cellHash(x, y, z, 0.16) < 0.11 ? bloom : null;
    });

    const ink = ramp("#05070a", "#0d1017", "#181c24", "#2a303c");
    job("zebra", solidPaint(pearlW, pearlW, pearlW, pearlW, pearlW), function (mt, x, y, z) {
      if (!painted(mt)) return null;
      return m.mod(x + z * 0.6 + Math.abs(y) * 0.45, 0.72) < 0.32 ? ink : null;
    });

    const indigo = ramp("#0b1238", "#16216a", "#25349c", "#3d52c4");
    const cream = ramp("#a59a78", "#d6cba4", "#f6eed0", "#fffbe8");
    job("shweshwe", solidPaint(indigo, indigo, indigo, indigo, cream), function (mt, x, y, z) {
      if (!painted(mt) || mt === M_STRIPE) return null;
      const v = mt === M_ROOF || mt === M_MARKA || mt === M_MARKB ? y : z;
      const col = Math.floor((x + 8) / 0.3);
      return m.mod(x + 8, 0.3) < 0.13 && m.mod(v + (col & 1) * 0.15 + 8, 0.3) < 0.13 ? cream : null;
    });

    const pink = ramp("#7a1650", "#c22a7e", "#ff4fa8", "#ff8cc6");
    job("polka", solidPaint(pink, ramp("#c22a7e", "#ee3f98", "#ff5cb0", "#ff94ca"), pink, pink, pearlW), function (mt, x, y, z) {
      if (!painted(mt) || mt === M_STRIPE) return null;
      const v = mt === M_ROOF || mt === M_MARKA || mt === M_MARKB ? y : z;
      const col = Math.floor((x + 8) / 0.66);
      const dx = m.mod(x + 8, 0.66) - 0.33, dv = m.mod(v + (col & 1) * 0.33 + 8, 0.66) - 0.33;
      return dx * dx + dv * dv < 0.042 ? pearlW : null;
    });

    const navy = ramp("#070c1c", "#0e1a38", "#182c58", "#2a4680");
    const ice = ramp("#0f6a86", "#18a6c8", "#3fe0f6", "#a8f4ff");
    const hot = ramp("#7fbccd", "#b6e6f0", "#e6fdff", "#ffffff");
    job("flames", solidPaint(navy, navy, navy, navy, ice), function (mt, x, y, z) {
      if (!painted(mt)) return null;
      const v = mt === M_ROOF || mt === M_MARKA || mt === M_MARKB ? y * 1.4 : z;
      const tongue = Math.abs(((v * 3.1 + 40) % 2) - 1);      // zig-zag, one tongue per 0.65 m
      const reach = 1.55 - tongue * 2.3;                       // how far back this tongue licks
      if (x > 1.55 - tongue * 0.6) return hot;
      return x > reach ? ice : null;
    });

    const black = ramp("#04050a", "#0a0c16", "#141828", "#232a44");
    const cyan = ramp("#0f8a86", "#19c8c0", "#35fff0", "#c0fffa");
    const magenta = ramp("#8a1488", "#c81ec4", "#ff39f4", "#ffb0fb");
    job("neon", solidPaint(black, black, magenta, black, cyan), function (mt, x, y, z) {
      if (mt === M_BODY) return z > 0.56 && z < 0.68 ? magenta : null;
      if (mt === M_ROOF || mt === M_MARKB) return Math.abs(y) > 0.66 ? cyan : null;
      return null;
    });

    const steel = ramp("#4a5568", "#8994a8", "#c4cedd", "#eef3fb");
    const shine = ramp("#aeb9cc", "#dbe4f2", "#ffffff", "#ffffff");
    const gun = ramp("#1c2230", "#30394c", "#4a566c", "#6c7a94");
    job("chrome", solidPaint(steel, steel, gun, steel, gun), function (mt, x, y, z) {
      if (mt !== M_BODY && mt !== M_ROOF && mt !== M_MARKB) return null;
      return m.mod(x - z * 1.1 + y * 0.5, 1.25) < 0.24 ? shine : null;
    });
  }
  function setPaint(id) { PAINT.current = (id === "blue" || PATTERNS[id]) ? id : "blue"; }

  const DIRS = 48;
  const atlases = {};
  const OUTLINE = packHex("#070a10");
  const cell = { cv: null, sx: 0, sy: 0, w: 0, h: 0, ax: 0, ay: 0 };   // shared result

  function getAtlas(team, kq, sqq) {
    const key = team + "|" + kq + "|" + sqq;
    let a = atlases[key];
    if (a) return a;
    const cw = Math.ceil(5.3 * kq) + 3;
    const ch = Math.ceil((5.3 * sqq + 2.35) * kq) + 3;
    const cv = S.mk(cw * 8, ch * 6);
    const g = S.ctxOf(cv);
    let id = null;
    try { id = g ? g.createImageData(cw, ch) : null; } catch (e) { id = null; }
    a = {
      cv: cv, g: g, cw: cw, ch: ch, k: kq, sq: sqq, team: team,
      ax: Math.floor(cw / 2), ay: 1 + Math.ceil((2.65 * sqq + 2.3) * kq),
      id: id && id.data ? id : null,
      buf: id && id.data ? new Uint32Array(id.data.buffer) : null,
      mat: new Uint8Array(cw * ch), dep: new Float32Array(cw * ch),
      done: new Uint8Array(DIRS),
    };
    atlases[key] = a;
    return a;
  }

  /* ray-cast one facing into its atlas cell */
  const stats = { cells: 0 };
  let baked1 = 0;                  // facings ray-cast this frame
  function frameStart() { baked1 = 0; }
  function renderCell(a, dir) {
    stats.cells++;
    a.done[dir] = 1;
    if (!a.buf || !grid) return;
    const ang = dir * m.TAU / DIRS;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const k = a.k, sq = a.sq, cw = a.cw, ch = a.ch, buf = a.buf, matB = a.mat, dep = a.dep;
    const rmp = RAMPS[a.team], pattern = PATTERNS[a.team];
    const zTop = NZ * VX;
    const dz = VX * 0.5 / Math.sqrt(1 + 1 / (sq * sq));
    const steps = Math.ceil(zTop / dz);
    /* light in camera frame (rx right, ry toward viewer, z up) */
    const Lx = -0.48, Ly = 0.30, Lz = 0.82;
    for (let py = 0; py < ch; py++) {
      const sv = (py + 0.5 - a.ay) / k;
      for (let px = 0; px < cw; px++) {
        const o = py * cw + px;
        buf[o] = 0; matB[o] = 0; dep[o] = -9;
        const rx = (px + 0.5 - a.ax) / k;
        if (rx < -2.7 || rx > 2.7) continue;
        let pix = -1, piy = -1, piz = -1;
        for (let i = 0; i <= steps; i++) {
          const z = zTop - i * dz;
          const ry = (sv + z) / sq;
          const lx = rx * ca + ry * sa, ly = -rx * sa + ry * ca;
          const ix = Math.floor((lx - GX0) / VX), iy = Math.floor((ly - GY0) / VX), iz = Math.floor(z / VX);
          if (ix < 0 || iy < 0 || iz < 0 || ix >= NX || iy >= NY || iz >= NZ) { pix = ix; piy = iy; piz = iz; continue; }
          const mt = grid[(iz * NY + iy) * NX + ix];
          if (mt) {
            /* which face did the ray enter through */
            let nx = 0, ny = 0, nz = 0;
            if (piz !== iz) nz = 1;
            else if (pix !== ix && piy !== iy) { if (Math.abs(sa) > Math.abs(ca)) nx = pix > ix ? 1 : -1; else ny = piy > iy ? 1 : -1; }
            else if (pix !== ix) nx = pix > ix ? 1 : -1;
            else if (piy !== iy) ny = piy > iy ? 1 : -1;
            else nz = 1;
            /* local normal -> camera frame */
            const crx = nx * ca - ny * sa, cry = nx * sa + ny * ca;
            const d = crx * Lx + cry * Ly + nz * Lz;
            let s = d > 0.7 ? 3 : d > 0.22 ? 2 : d > -0.1 ? 1 : 0;
            if (mt === M_BODY && nz === 0 && z < 0.8 && s > 0) s--;       // sills sit in shade
            if (mt === M_GLASS && nz === 0) s = ((ix + iz) % 5 === 0) ? 3 : (s > 1 ? 1 : s);   // glint
            const other = pattern ? pattern(mt, lx, ly, z) : null;
            buf[o] = other ? other[s] : rmp[mt][s];
            matB[o] = mt; dep[o] = ry;
            break;
          }
          pix = ix; piy = iy; piz = iz;
        }
      }
    }
    /* outline the silhouette; darken strong depth steps inside it */
    for (let py = 0; py < ch; py++) {
      for (let px = 0; px < cw; px++) {
        const o = py * cw + px;
        if (matB[o]) {
          if (py + 1 < ch && matB[o + cw] && dep[o + cw] - dep[o] > 0.55 && matB[o] !== M_TYRE) buf[o] = rmp[matB[o]][0];
          continue;
        }
        if ((px > 0 && matB[o - 1]) || (px + 1 < cw && matB[o + 1]) ||
            (py > 0 && matB[o - cw]) || (py + 1 < ch && matB[o + cw])) buf[o] = OUTLINE;
      }
    }
    try { a.g.putImageData(a.id, (dir % 8) * cw, Math.floor(dir / 8) * ch); } catch (e) { /* */ }
  }

  /** idle warm-up: ray-cast the facings not yet cached, within budgetMs (default 2). Returns true while work is left. */
  function warm(budgetMs) {
    const t0 = (typeof performance !== "undefined" ? performance.now() : 0), lim = budgetMs == null ? 2 : budgetMs;
    let left = false;
    for (const key in atlases) {
      const a = atlases[key];
      for (let d = 0; d < DIRS; d++) {
        if (a.done[d]) continue;
        if (typeof performance !== "undefined" && performance.now() - t0 >= lim) return true;
        renderCell(a, d);
      }
    }
    return left;
  }

  /** quantise art px/metre so sprites are baked for a handful of sizes */
  function quantK(k) { return m.clamp(Math.round(k * 2) / 2, 2, 16); }
  function quantSq(sq) { return sq < 0.65 ? 0.5 : 0.8; }

  /**
   * taxi sprite for a team at k art-px/metre, camera squash sq and relative
   * facing angle (car heading + camera yaw). Returns a shared descriptor:
   * {cv, sx, sy, w, h, ax, ay} — (ax, ay) is the ground-centre anchor.
   */
  function taxi(team, k, sq, angle, paintId) {
    let a = getAtlas(team === "orange" ? "orange" : (paintId || PAINT.current), quantK(k), quantSq(sq));
    let dir = Math.round(m.mod(angle, m.TAU) / m.TAU * DIRS) % DIRS;
    if (dir < 0) dir += DIRS;
    if (!a.done[dir]) {
      /* at most one new facing is ray-cast per frame; the others borrow a cached look (a neighbouring facing, else the
         same facing at the nearest other zoom) until their turn comes */
      let ua = null, ud = -1;
      if (baked1 >= 1) {
        for (let o = 1; o <= 3 && ud < 0; o++) {
          const l = (dir + DIRS - o) % DIRS, r = (dir + o) % DIRS;
          if (a.done[l]) ud = l; else if (a.done[r]) ud = r;
        }
        if (ud >= 0) { ua = a; }
        else {
          let bd = 1e9;
          for (const key in atlases) {
            const c = atlases[key];
            if (c === a || c.team !== a.team || c.sq !== a.sq || !c.done[dir]) continue;
            const dk = Math.abs(c.k - a.k);
            if (dk < bd) { bd = dk; ua = c; ud = dir; }
          }
        }
      }
      if (ua) { a = ua; dir = ud; }
      else { renderCell(a, dir); baked1++; }
    }
    cell.cv = a.cv; cell.sx = (dir % 8) * a.cw; cell.sy = Math.floor(dir / 8) * a.ch;
    cell.w = a.cw; cell.h = a.ch; cell.ax = a.ax; cell.ay = a.ay;
    return cell;
  }

  /* =====================================================================
     BALL — shaded sphere, panel pattern rotated by a 3x3 orientation matrix
     ===================================================================== */
  const ICO = (function () {
    const p = (1 + Math.sqrt(5)) / 2, v = [], n = Math.sqrt(1 + p * p);
    const add = (x, y, z) => v.push(x / n, y / n, z / n);
    for (let i = -1; i <= 1; i += 2) for (let j = -1; j <= 1; j += 2) {
      add(0, i, j * p); add(i, j * p, 0); add(i * p, 0, j);
    }
    return v;
  })();
  const ballCv = {};
  const BALL_COL = {
    lit: packHex("#ffffff"), base: packHex("#e9ebe2"), shade: packHex("#aab3c2"), deep: packHex("#727d90"),
    pat: packHex("#141a24"), patLit: packHex("#2c3648"), out: packHex("#070a10"), rim: packHex("#f4f1e4"),
  };
  /** identity orientation; main rolls it with rollBall() */
  function ballOrient() { return [1, 0, 0, 0, 1, 0, 0, 0, 1]; }
  /** rotate orientation M by angle about world axis (ax, ay, 0) (unit) */
  function rollBall(M, ax, ay, ang) {
    const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
    const r00 = t * ax * ax + c, r01 = t * ax * ay, r02 = s * ay;
    const r10 = t * ax * ay, r11 = t * ay * ay + c, r12 = -s * ax;
    const r20 = -s * ay, r21 = s * ax, r22 = c;
    const a0 = M[0], a1 = M[1], a2 = M[2], a3 = M[3], a4 = M[4], a5 = M[5], a6 = M[6], a7 = M[7], a8 = M[8];
    M[0] = r00 * a0 + r01 * a3 + r02 * a6; M[1] = r00 * a1 + r01 * a4 + r02 * a7; M[2] = r00 * a2 + r01 * a5 + r02 * a8;
    M[3] = r10 * a0 + r11 * a3 + r12 * a6; M[4] = r10 * a1 + r11 * a4 + r12 * a7; M[5] = r10 * a2 + r11 * a5 + r12 * a8;
    M[6] = r20 * a0 + r21 * a3 + r22 * a6; M[7] = r20 * a1 + r21 * a4 + r22 * a7; M[8] = r20 * a2 + r21 * a5 + r22 * a8;
  }
  /**
   * draw the ball centred at (cx, cy) with radius r art px.
   * M = orientation (world), rot/sq = camera yaw + squash, sy = vertical squash factor.
   */
  function drawBall(ctx, cx, cy, r, M, rot, sq, sy) {
    const ri = Math.max(2, Math.round(r));
    const d = ri * 2 + 5;
    let e = ballCv[d];
    if (!e) {
      const cv = S.mk(d, d), g = S.ctxOf(cv);
      let id = null;
      try { id = g ? g.createImageData(d, d) : null; } catch (er) { id = null; }
      e = ballCv[d] = { cv: cv, g: g, id: id && id.data ? id : null, buf: id && id.data ? new Uint32Array(id.data.buffer) : null };
    }
    if (e.buf) {
      const buf = e.buf, c0 = (d - 1) / 2, rr = ri + 0.35;
      const cr = Math.cos(rot), sr = Math.sin(rot);
      const nv = Math.sqrt(1 + sq * sq);
      /* camera basis in (rx, ry, z): toward viewer w, screen-down dn */
      const wy = 1 / nv, wz = sq / nv, dy = sq / nv, dzz = -1 / nv;
      for (let py = 0; py < d; py++) {
        for (let px = 0; px < d; px++) {
          const o = py * d + px;
          const ux = (px - c0) / rr, uy = (py - c0) / rr;
          const q = ux * ux + uy * uy;
          if (q > 1) {
            /* dark outline, then a pale rim outside it: reads on green, on stands and on the dark roads */
            buf[o] = q < (1 + 1.6 / rr) * (1 + 1.6 / rr) ? BALL_COL.out : q < (1 + 2.7 / rr) * (1 + 2.7 / rr) ? BALL_COL.rim : 0;
            continue;
          }
          const uz = Math.sqrt(1 - q);
          /* view normal -> camera-frame (rx, ry, z) -> world (x, y, z) */
          const nrx = ux, nry = uy * dy + uz * wy, nz = uy * dzz + uz * wz;
          const wx = nrx * cr + nry * sr, wyy = -nrx * sr + nry * cr;
          /* pattern space = M^T * n */
          const tx = M[0] * wx + M[3] * wyy + M[6] * nz;
          const ty = M[1] * wx + M[4] * wyy + M[7] * nz;
          const tz = M[2] * wx + M[5] * wyy + M[8] * nz;
          let best = -1;
          for (let i = 0; i < 36; i += 3) {
            const dt = tx * ICO[i] + ty * ICO[i + 1] + tz * ICO[i + 2];
            if (dt > best) best = dt;
          }
          const lit = -ux * 0.5 - uy * 0.62 + uz * 0.6;
          if (best > 0.905) buf[o] = lit > 0.45 ? BALL_COL.patLit : BALL_COL.pat;
          else buf[o] = lit > 0.86 ? BALL_COL.lit : lit > 0.3 ? BALL_COL.base : lit > -0.12 ? BALL_COL.shade : BALL_COL.deep;
        }
      }
      try { e.g.putImageData(e.id, 0, 0); } catch (er) { /* */ }
    }
    const hh = Math.max(2, Math.round(d * (sy || 1)));
    ctx.drawImage(e.cv, Math.round(cx - d / 2), Math.round(cy - hh / 2), d, hh);
  }

  /* =====================================================================
     TEXTURES
     ===================================================================== */
  const PITCH_T = 6, PITCH_A = 7;          // texels per metre, apron metres
  const SUR_T = 2, SUR_M = 70;             // surround texels per metre, margin metres
  const CROWD_T = 3, STAND_DEPTH = 16;
  const BOARD_T = 5, BOARD_ROWS = 9;
  const NET_T = 6;

  /** is this spot (world metres, inside the ground) on a painted line? */
  function isLine(wx, wy, lw) {
    const PW = C.PITCH_W, PH = C.PITCH_H, gcx = PW / 2;
    if (wx < 2 * lw || wx > PW - 2 * lw || wy < 2 * lw || wy > PH - 2 * lw) return true;
    if (Math.abs(wy - 52.5) < lw) return true;
    const rc = Math.sqrt((wx - gcx) * (wx - gcx) + (wy - 52.5) * (wy - 52.5));
    if (Math.abs(rc - 9.15) < lw || rc < 0.45) return true;
    for (let e = 0; e < 2; e++) {
      const gy = e ? PH - wy : wy;              // distance from this goal line
      if (wx > 13.84 - lw && wx < 54.16 + lw && gy < 16.5 + lw) {
        if (Math.abs(wx - 13.84) < lw || Math.abs(wx - 54.16) < lw || Math.abs(gy - 16.5) < lw) return true;
      }
      if (wx > 24.84 - lw && wx < 43.16 + lw && gy < 5.5 + lw) {
        if (Math.abs(wx - 24.84) < lw || Math.abs(wx - 43.16) < lw || Math.abs(gy - 5.5) < lw) return true;
      }
      const rs = Math.sqrt((wx - gcx) * (wx - gcx) + (gy - 11) * (gy - 11));
      if (rs < 0.4) return true;
      if (gy > 16.5 && Math.abs(rs - 9.15) < lw) return true;
    }
    for (let cx2 = 0; cx2 < 2; cx2++) for (let cy2 = 0; cy2 < 2; cy2++) {
      const dx = wx - cx2 * PW, dy = wy - cy2 * PH;
      if (Math.abs(Math.sqrt(dx * dx + dy * dy) - 1.2) < lw * 0.8) return true;
    }
    return false;
  }

  function bakePitch() {
    const W = (C.PITCH_W + PITCH_A * 2) * PITCH_T, H = (C.PITCH_H + PITCH_A * 2) * PITCH_T;
    const turf = ["#14532a", "#1b6a31", "#22803a", "#2a9442", "#37aa4d", "#52c462", "#7bd97f"].map(function (c) { return packHex(c); });
    const chalk = packHex("#f4f1e4"), chalk2 = packHex("#cfe3c4");
    const dust = ["#3a2d24", "#4d3b2c", "#614a36", "#775b40", "#8c6d4c"].map(function (c) { return packHex(c); });
    const wornA = packHex("#5c7a3a"), wornB = packHex("#6f7d40");
    const PW = C.PITCH_W, PH = C.PITCH_H, gcx = PW / 2;
    const pools = [[17, 26], [51, 26], [17, 79], [51, 79]];
    T.pitch = paint(W, H, function (buf) {
      for (let ty = 0; ty < H; ty++) {
        const wy = (ty + 0.5) / PITCH_T - PITCH_A;
        for (let tx = 0; tx < W; tx++) {
          const wx = (tx + 0.5) / PITCH_T - PITCH_A;
          const n = h2(tx, ty), n2 = h2(tx >> 1, ty >> 1);
          /* floodlight level 0..1.4 */
          let lum = 0;
          for (let i = 0; i < 4; i++) {
            const dx = wx - pools[i][0], dy = wy - pools[i][1];
            lum += Math.exp(-(dx * dx + dy * dy) / 760);
          }
          const inside = wx >= 0 && wx <= PW && wy >= 0 && wy <= PH;
          const ox = wx < 0 ? -wx : wx > PW ? wx - PW : 0, oy = wy < 0 ? -wy : wy > PH ? wy - PH : 0;
          const out = Math.max(ox, oy);
          let col;
          if (out > 2.2) {
            /* dust apron, darker away from the lights */
            const lv = 3.2 - (out - 2.2) * 0.42 + lum * 0.9 + (n - 0.5) * 1.5;
            col = dust[m.clamp(Math.floor(lv), 0, 4)];
            if (n2 > 0.955) col = dust[0];
          } else {
            const band = Math.floor((wy + 52.5) / 5.25) & 1;
            const cross = Math.floor((wx + 34) / 8.5) & 1;
            let lv = 2.25 + band * 0.9 + (cross ? 0.22 : 0) + lum * 1.55 - (inside ? 0 : 0.9 + out * 0.5);
            lv += (n - 0.5) * 0.95;
            col = turf[m.clamp(Math.floor(lv), 0, 6)];
            if (inside) {
              /* wear: goal mouths, centre, the linesman's touchline */
              const g1 = ((wx - gcx) * (wx - gcx)) / 70 + ((wy - 3.5) * (wy - 3.5)) / 26;
              const g2 = ((wx - gcx) * (wx - gcx)) / 70 + ((wy - PH + 3.5) * (wy - PH + 3.5)) / 26;
              const cc = ((wx - gcx) * (wx - gcx) + (wy - 52.5) * (wy - 52.5)) / 22;
              const wear = Math.max(1 - g1, 1 - g2, (1 - cc) * 0.7);
              if (wear > 0 && n2 < wear * 0.8) col = n > 0.5 ? wornA : wornB;
              const line = isLine(wx, wy, 0.18);
              if (line && n > 0.06) col = n > 0.82 ? chalk2 : chalk;
            }
          }
          buf[ty * W + tx] = col;
        }
      }
    });
    T.pitchW = W; T.pitchH = H;
  }

  function bakeSurround() {
    const W = (C.PITCH_W + SUR_M * 2) * SUR_T, H = (C.PITCH_H + SUR_M * 2) * SUR_T;
    const bg = rgb(TV.night);
    T.surround = paint(W, H, function (buf) {
      const toT = function (v) { return Math.round((v + SUR_M) * SUR_T); };
      const dirt = ["#10151f", "#141a25", "#19202c", "#1f2734"].map(function (c) { return packHex(c); });
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const n = h2(x, y), n2 = h2(x >> 2, y >> 2);
        buf[y * W + x] = dirt[m.clamp(Math.floor(1.2 + n2 * 1.6 + (n - 0.5) * 1.2), 0, 3)];
      }
      /* concrete skirt under and around the stands */
      const con = packHex("#222b3a"), con2 = packHex("#1b2330");
      const sx0 = toT(-27), sy0 = toT(-27), sx1 = toT(C.PITCH_W + 27), sy1 = toT(C.PITCH_H + 27);
      for (let y = sy0; y < sy1; y++) for (let x = sx0; x < sx1; x++) buf[y * W + x] = h2(x, y) > 0.8 ? con2 : con;
      /* ring road with a dashed centre line */
      const tar = packHex("#0a0d14"), dash = packHex("#8a8f7a"), kerb = packHex("#2e394b");
      const road = function (x0, y0, x1, y1, horiz) {
        const ax = toT(x0), ay = toT(y0), bx = toT(x1), by = toT(y1);
        for (let y = ay; y < by; y++) for (let x = ax; x < bx; x++) {
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const edge = horiz ? (y === ay || y === by - 1) : (x === ax || x === bx - 1);
          const mid = horiz ? (y === ((ay + by) >> 1) && (x % 10) < 5) : (x === ((ax + bx) >> 1) && (y % 10) < 5);
          buf[y * W + x] = edge ? kerb : mid ? dash : tar;
        }
      };
      road(-44, -44, C.PITCH_W + 44, -35, true);
      road(-44, C.PITCH_H + 35, C.PITCH_W + 44, C.PITCH_H + 44, true);
      road(-44, -44, -35, C.PITCH_H + 44, false);
      road(C.PITCH_W + 35, -44, C.PITCH_W + 44, C.PITCH_H + 44, false);
      /* taxi rank: parked minibuses nose-in along the road */
      const tw = packHex("#d9dde6"), ts = packHex("#ffd23f"), tg = packHex("#0f1826");
      for (let i = 0; i < 26; i++) {
        const along = -30 + i * 6.4;
        if (along > C.PITCH_H + 30) break;
        if (h2(i, 91) < 0.2) continue;
        const px = toT(-34), py = toT(along);
        bRect(buf, W, H, px, py, 9, 4, tw);
        bRect(buf, W, H, px + 1, py + 1, 7, 1, ts);
        bRect(buf, W, H, px + 6, py, 2, 4, tg);
      }
      /* shacks: tin roofs in township colours, a warm window, a shadow */
      const roofs = ["#5a2f24", "#2f5a55", "#59606e", "#7a6a4a", "#3d4a6a", "#6a3a2a", "#4a5a3a"];
      const lit = packHex("#ffcf6a"), sh = packHex("#06080d");
      for (let i = 0; i < 330; i++) {
        const wx = -SUR_M + h2(i, 7) * (C.PITCH_W + SUR_M * 2), wy = -SUR_M + h2(i, 13) * (C.PITCH_H + SUR_M * 2);
        const ox = wx < -46 ? 1 : wx > C.PITCH_W + 46 ? 1 : 0, oy = wy < -46 ? 1 : wy > C.PITCH_H + 46 ? 1 : 0;
        if (!ox && !oy) continue;
        const w = 6 + Math.floor(h2(i, 3) * 8), hh = 5 + Math.floor(h2(i, 5) * 7);
        const px = toT(wx), py = toT(wy);
        const rc = rgb(roofs[Math.floor(h2(i, 17) * roofs.length)]);
        bRect(buf, W, H, px + 1, py + 2, w, hh, sh);
        for (let yy = 0; yy < hh; yy++) for (let xx = 0; xx < w; xx++) {
          const X = px + xx, Y = py + yy;
          if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
          const rib = (xx & 1) ? 0.82 : 1, edge = (xx === 0 || yy === 0) ? 1.25 : 1;
          buf[Y * W + X] = pack(Math.min(255, rc[0] * rib * edge), Math.min(255, rc[1] * rib * edge), Math.min(255, rc[2] * rib * edge));
        }
        if (h2(i, 23) > 0.45) bRect(buf, W, H, px + w, py + 1 + Math.floor(h2(i, 29) * (hh - 2)), 1, 1, lit);
      }
      /* street lamps: warm dithered pools on the road */
      for (let i = 0; i < 22; i++) {
        const side = i % 4;
        const t = (Math.floor(i / 4) + 0.5) / 5.5;
        const lx = side === 0 ? -33 : side === 1 ? C.PITCH_W + 33 : -40 + t * (C.PITCH_W + 80);
        const ly = side < 2 ? -40 + t * (C.PITCH_H + 80) : side === 2 ? -33 : C.PITCH_H + 33;
        const cx = toT(lx), cy = toT(ly);
        for (let yy = -12; yy <= 12; yy++) for (let xx = -12; xx <= 12; xx++) {
          const X = cx + xx, Y = cy + yy;
          if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
          const d = Math.sqrt(xx * xx + yy * yy) / 12;
          if (d > 1 || h2(X, Y) < d * d) continue;
          const o = Y * W + X, p = buf[o];
          const r = p & 255, g = (p >> 8) & 255, b = (p >> 16) & 255;
          buf[o] = pack(Math.min(255, r + 46 * (1 - d)), Math.min(255, g + 34 * (1 - d)), Math.min(255, b + 10 * (1 - d)));
        }
        bRect(buf, W, H, cx, cy, 1, 1, packHex("#fff3c4"));
      }
      /* trees */
      const leaf = [packHex("#12301f"), packHex("#1a4229"), packHex("#245636")];
      for (let i = 0; i < 70; i++) {
        const wx = -SUR_M + h2(i, 41) * (C.PITCH_W + SUR_M * 2), wy = -SUR_M + h2(i, 43) * (C.PITCH_H + SUR_M * 2);
        if (wx > -34 && wx < C.PITCH_W + 34 && wy > -34 && wy < C.PITCH_H + 34) continue;
        const cx = toT(wx), cy = toT(wy), r = 3 + Math.floor(h2(i, 47) * 3);
        for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) {
          if (xx * xx + yy * yy > r * r) continue;
          const X = cx + xx, Y = cy + yy;
          if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
          buf[Y * W + X] = leaf[(xx + yy < -1) ? 2 : (xx + yy > 2) ? 0 : 1];
        }
      }
      /* fade the outer rim into the night colour */
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const e = Math.min(x, y, W - 1 - x, H - 1 - y);
        if (e >= 28) continue;
        const o = y * W + x, p = buf[o], t = e / 28;
        if (h2(x, y) > t) buf[o] = pack(bg[0], bg[1], bg[2]);
        else if (t < 0.6) buf[o] = pack(((p & 255) + bg[0]) >> 1, (((p >> 8) & 255) + bg[1]) >> 1, (((p >> 16) & 255) + bg[2]) >> 1);
      }
    });
    T.surW = W; T.surH = H;
  }

  /* packed stand: u along the stand, v from the back row (0) to the front.
     st: {seat, stair, walk, empty (share of empty seats), shirts, banners,
     deco(buf, W, H, frame)} - three frames: sitting, stirring, on their feet */
  function crowdFrames(st) {
    const W = C.PITCH_H * CROWD_T, H = STAND_DEPTH * CROWD_T;
    const shirts = st.shirts.map(rgb);
    const skin = ["#8d5a3b", "#6b4226", "#a8714a", "#56331c"].map(rgb);
    const seat = rgb(st.seat), stair = rgb(st.stair), walk = rgb(st.walk);
    const banners = st.banners, empty = st.empty;
    const frames = [];
    for (let f = 0; f < 3; f++) {
      frames.push(paint(W, H, function (buf) {
        for (let v = 0; v < H; v++) {
          const lightV = 0.5 + 0.5 * (v / H);              // front rows catch more light
          for (let u = 0; u < W; u++) {
            let c = seat;
            const aisle = (u % 42) < 2;
            if (aisle) c = stair;
            else if (v >= 24 && v < 27) c = walk;
            else {
              const col = Math.floor(u / 2), row = Math.floor(v / 3);
              const id = col * 131 + row * 17;
              const here = h2(col, row) > empty;
              let up = 0;
              if (f === 1 && h2(col, row + 99) > 0.5) up = 1;
              if (f === 2) up = 1;
              const lv = (v + up) % 3, lu = u % 2;
              const prow = Math.floor((v + up) / 3);
              if (here && prow === row) {
                const zone = u / W;
                let si = Math.floor(h2(col + 5, row) * shirts.length);
                if (zone < 0.3 && h2(col, row + 7) < 0.7) si = 4;
                else if (zone > 0.7 && h2(col, row + 7) < 0.7) si = 5;
                if (lv === 0 && lu === 0) c = skin[id & 3];
                else if (lv === 0 && f === 2 && h2(col, row + 31) > 0.35) c = skin[id & 3];   // arms up
                else if (lv === 1) c = shirts[si];
                else if (lv === 2 && lu === 0) c = mix(shirts[si], seat, 0.55);
              }
            }
            buf[v * W + u] = pack(c[0] * lightV, c[1] * lightV, c[2] * lightV);
          }
        }
        if (st.deco) st.deco(buf, W, H, f);
        for (let i = 0; i < banners.length; i++) {
          const b = banners[i], tw = textW(b.text);
          const by = b.v - (f === 2 ? 1 : 0);
          bRect(buf, W, H, b.u - 2, by - 2, tw + 4, 11, packHex(b.bg));
          bText(buf, W, H, b.text, b.u, by, packHex(b.fg));
        }
      }));
    }
    return frames;
  }
  function bakeCrowd() {
    T.crowd = crowdFrames({
      seat: "#1c2433", stair: "#39465c", walk: "#2c3749", empty: 0.07,
      shirts: ["#ffd23f", "#e5383b", "#f4f1e4", "#3ddc6b", "#2f8fff", "#ff8a1f", "#f4f1e4", "#ffd23f"],
      banners: [
        { u: 30, v: 12, text: "AMANDLA FC", bg: "#16498f", fg: "#f4f1e4" },
        { u: 118, v: 30, text: "SHOOO!", bg: "#ffd23f", fg: "#0b0f18" },
        { u: 176, v: 9, text: "KASI DERBY", bg: "#f4f1e4", fg: "#e5383b" },
        { u: 250, v: 28, text: "IBHOKISI FC", bg: "#a8480f", fg: "#f4f1e4" },
      ],
    });
    T.crowdW = C.PITCH_H * CROWD_T; T.crowdH = STAND_DEPTH * CROWD_T;
  }

  /* perimeter boards: the six house brands end to end, plus a GOAL! strip */
  function bakeBoards() {
    const styles = [
      ["#0f2a52", "#6fd3ff"], ["#0b0f18", "#ffd23f"], ["#8f1d22", "#f4f1e4"],
      ["#1c7a3a", "#f4f1e4"], ["#f4f1e4", "#a8480f"], ["#ffd23f", "#16498f"],
    ];
    const items = [];
    let total = 0;
    for (let i = 0; i < C.BILLBOARDS.length; i++) {
      const t = C.BILLBOARDS[i].text, w = textW(t) + 12;
      items.push({ t: t, w: w, st: styles[i % styles.length] });
      total += w + 1;
    }
    const rail = packHex("#070a10"), railTop = packHex("#55647c");
    T.boards = paint(total, BOARD_ROWS, function (buf, W, H) {
      let x = 0;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        bRect(buf, W, H, x, 0, it.w, H, packHex(it.st[0]));
        bRect(buf, W, H, x, 0, it.w, 1, railTop);
        bText(buf, W, H, it.t, x + 6, 1, packHex(it.st[1]));
        bRect(buf, W, H, x + it.w, 0, 1, H, rail);
        x += it.w + 1;
      }
    });
    T.boardsW = total;
    const gw = textW("GOAL!") + 10;
    T.boardsGoal = [0, 1].map(function (f) {
      return paint(gw * 4, BOARD_ROWS, function (buf, W, H) {
        for (let i = 0; i < 4; i++) {
          const on = ((i + f) & 1) === 0;
          bRect(buf, W, H, i * gw, 0, gw, H, packHex(on ? "#ffd23f" : "#0b0f18"));
          bText(buf, W, H, "GOAL!", i * gw + 5, 1, packHex(on ? "#0b0f18" : "#ffd23f"));
        }
      });
    });
    T.boardsGoalW = gw * 4;
    /* back of a board, seen from the near side */
    T.boardBack = paint(8, 3, function (buf, W, H) {
      bRect(buf, W, H, 0, 0, W, H, packHex("#141c2b"));
      bRect(buf, W, H, 0, 0, W, 1, packHex("#46546c"));
      bRect(buf, W, H, 0, 1, 1, 2, packHex("#070a10"));
    });
  }

  function bakeNets() {
    const mesh = function (w, h, tint) {
      return paint(w, h, function (buf, W, H) {
        const c = rgb(tint);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const on = (x % 3 === 0) || (y % 3 === 0);
          buf[y * W + x] = on ? pack(c[0], c[1], c[2], 215) : pack(c[0], c[1], c[2], 34);
        }
      });
    };
    const gw = Math.round(C.GOAL_WIDTH * NET_T), gh = Math.round(C.GOAL_HEIGHT * NET_T), gd = Math.round(C.GOAL_DEPTH * NET_T);
    T.net = {
      blue: { back: mesh(gw, gh, "#cfe2ff"), side: mesh(gd, gh, "#a9c8f5"), roof: mesh(gw, gd, "#e6efff") },
      orange: { back: mesh(gw, gh, "#ffe2c4"), side: mesh(gd, gh, "#f5c79a"), roof: mesh(gw, gd, "#fff0e0") },
      gw: gw, gh: gh, gd: gd,
    };
  }

  /* boost pads, flat on the turf: [small, big] x [frame0, frame1, spent] */
  function bakePads() {
    const disc = function (n, ring, core, glow, spent, frame) {
      return paint(n, n, function (buf, W) {
        const c = (n - 1) / 2;
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
          const d = Math.sqrt((x - c) * (x - c) + (y - c) * (y - c)) / (n / 2);
          let col = 0;
          if (d < 1) {
            if (d > 0.74) col = packHex(spent ? "#2a3446" : ring);
            else if (spent) col = packHex("#141c2b", 150);
            else if (d < 0.34 + frame * 0.12) col = packHex(glow);
            else col = ((x + y + frame) & 1) ? packHex(core) : packHex(ring, 200);
          }
          buf[y * W + x] = col;
        }
      });
    };
    T.pad = {
      small: [disc(9, "#ffd23f", "#b8860b", "#fff0a0", false, 0), disc(9, "#ffd23f", "#b8860b", "#fff0a0", false, 1), disc(9, "", "", "", true, 0)],
      big: [disc(15, "#ff8a1f", "#a8480f", "#fff3c4", false, 0), disc(15, "#ff8a1f", "#a8480f", "#fff3c4", false, 1), disc(15, "", "", "", true, 0)],
    };
  }

  /* ---------- grounds: KASI NIGHT is this file's own; 03c_arenas.js adds the rest ---------- */
  const PARTS = ["pitch", "surround", "crowd"];
  const ARENAS = { kasi: { id: "kasi", sky: TV.night, wall: "#1a2333", lip: "#55647c", masts: "lamps", sun: null, arrow: "255,210,63", bake: null } };
  const made = {};
  const look = { theme: ARENAS.kasi };
  function addArena(id, def) { def.id = id; ARENAS[id] = def; }
  /** dress the ground: its textures (baked once, then kept) and its theme */
  function setArena(id) {
    bake();
    const def = ARENAS[id] || ARENAS.kasi;
    if (look.theme === def) return;
    if (!made.kasi) { made.kasi = {}; PARTS.forEach(function (p) { made.kasi[p] = T[p]; }); }
    if (!made[def.id]) made[def.id] = def.bake();
    PARTS.forEach(function (p) { T[p] = made[def.id][p]; });
    look.theme = def;
  }

  function bake() {
    if (baked) return;
    baked = true;
    S.bake();
    buildGrid();
    buildRamps();
    bakePitch();
    bakeSurround();
    bakeCrowd();
    bakeBoards();
    bakeNets();
    bakePads();
  }

  /* legacy loader shape (the PNG art is no longer used) */
  function load(onDone) { bake(); if (onDone) onDone(); }
  function has() { return false; }
  function get() { return null; }

  return {
    bake, load, has, get, T,
    look, addArena, setArena, crowdFrames,
    kit: { paint: paint, h2: h2, rgb: rgb, pack: pack, packHex: packHex, bRect: bRect, isLine: isLine },
    taxi, setPaint, paint: PAINT, warm, stats, frameStart, drawBall, ballOrient, rollBall, quantK,
    PITCH_T, PITCH_A, SUR_T, SUR_M, CROWD_T, STAND_DEPTH, BOARD_T, BOARD_ROWS, NET_T, DIRS,
    _atlases: atlases,
  };
})(RTL.C, RTL.mathx, RTL.spr);
