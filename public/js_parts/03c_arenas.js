/* ==========================================================================
   RICKSY TAXI LEAGUE — 03c_arenas.js
   The other grounds, made in code like the first one (C.ARENAS):
     karoo  a dirt pitch on a farm: tin-roof stands, koppies, windmills, sun
     coast  a sand pitch on the beach: the sea, umbrellas, palms, sun
     roof   a tar pitch on top of a taxi rank at dusk: the city, string lights
   Each one gives art its own ground, surroundings, stands, sky and lights, and
   a small picture for the chooser. KASI NIGHT stays in 03b_art.js.
   Headless (no ImageData) every bake is an empty canvas, as in art.
   ========================================================================== */
"use strict";

RTL.arenas = (function (C, m, S, A) {
  const K = A.kit;
  const h2 = K.h2, rgb = K.rgb, pack = K.pack, hex = K.packHex, rect = K.bRect;
  const PT = A.PITCH_T, PA = A.PITCH_A, ST = A.SUR_T, SM = A.SUR_M;
  const PW = C.PITCH_W, PH = C.PITCH_H;

  function ramp(list) { return list.map(function (c) { return hex(c); }); }
  function disc(buf, W, H, cx, cy, rx, ry, col) {
    for (let y = -ry; y <= ry; y++) {
      const half = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry + 0.01))) + 0.4);
      rect(buf, W, H, cx - half, cy + y, half * 2 + 1, 1, col);
    }
  }
  /* noise at two sizes, so ground is patchy and not just speckled */
  function grain(tx, ty) {
    return (h2(tx >> 4, ty >> 4) - 0.5) * 1.3 + (h2(tx >> 2, ty >> 2) - 0.5) * 0.8 + (h2(tx, ty) - 0.5) * 0.8;
  }

  /* ---------- the playing surface ----------
     inside(tx, ty, wx, wy) and apron(tx, ty, wx, wy, out) return a packed
     colour; the pitch lines are the same everywhere (A.kit.isLine). */
  function ground(st) {
    const W = (PW + PA * 2) * PT, H = (PH + PA * 2) * PT;
    const chalk = hex(st.chalk), chalk2 = hex(st.chalk2);
    return K.paint(W, H, function (buf) {
      for (let ty = 0; ty < H; ty++) {
        const wy = (ty + 0.5) / PT - PA;
        for (let tx = 0; tx < W; tx++) {
          const wx = (tx + 0.5) / PT - PA;
          const ox = wx < 0 ? -wx : wx > PW ? wx - PW : 0, oy = wy < 0 ? -wy : wy > PH ? wy - PH : 0;
          const out = Math.max(ox, oy);
          let col;
          if (out > 2.2) col = st.apron(tx, ty, wx, wy, out);
          else {
            col = st.inside(tx, ty, wx, wy);
            if (out === 0 && K.isLine(wx, wy, st.lineW) && h2(tx, ty) > 0.06) col = h2(ty, tx) > 0.82 ? chalk2 : chalk;
          }
          buf[ty * W + tx] = col;
        }
      }
    });
  }

  /* ---------- what lies beyond the stands ---------- */
  function outside(skyHex, fn) {
    const W = (PW + SM * 2) * ST, H = (PH + SM * 2) * ST;
    const bg = rgb(skyHex);
    return K.paint(W, H, function (buf) {
      const at = function (v) { return Math.round((v + SM) * ST); };
      fn(buf, W, H, at);
      /* fade the rim into this ground's sky colour */
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const e = Math.min(x, y, W - 1 - x, H - 1 - y);
        if (e >= 28) continue;
        const o = y * W + x;
        if (h2(x, y) > e / 28) buf[o] = pack(bg[0], bg[1], bg[2]);
      }
    });
  }
  /* true outside the ground and its stands */
  function beyond(wx, wy, by) { return wx < -by || wx > PW + by || wy < -by || wy > PH + by; }
  function fillBase(buf, W, H, cols, base) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      buf[y * W + x] = cols[m.clamp(Math.floor(base + grain(x * 2, y * 2)), 0, cols.length - 1)];
    }
  }

  /* ================= KAROO DUST ================= */
  function karoo() {
    const dirt = ramp(["#7a3f22", "#8f4c28", "#a35a30", "#b46a39", "#c27944", "#cf8a52", "#dc9e66"]);
    const veld = ramp(["#7d5c34", "#916d3d", "#a37f48", "#b39053", "#c2a061"]);
    const stone = hex("#5c3320"), pale = hex("#e8c28f"), tuft = hex("#7f8a3a");
    const pitch = ground({
      chalk: "#fbf3df", chalk2: "#e4cfa8", lineW: 0.2,
      inside: function (tx, ty, wx, wy) {
        const n = h2(tx + 7, ty + 3);
        if (n > 0.988) return n > 0.994 ? pale : stone;
        if (h2(tx >> 1, ty >> 1) > 0.996) return tuft;
        const rake = (Math.floor((wy + 52.5) / 5.25) & 1) * 0.55;
        return dirt[m.clamp(Math.floor(2.7 + rake + grain(tx, ty)), 0, 6)];
      },
      apron: function (tx, ty) {
        if (h2(tx >> 1, ty >> 1) > 0.985) return tuft;
        return veld[m.clamp(Math.floor(2.1 + grain(tx, ty)), 0, 4)];
      },
    });
    const surround = outside("#d8b47e", function (buf, W, H, at) {
      fillBase(buf, W, H, veld, 2.4);
      /* farm track */
      const track = hex("#c9a06a"), rut = hex("#8a5f37");
      for (let y = 0; y < H; y++) {
        const x0 = at(-42 + Math.sin(y / 37) * 3);
        rect(buf, W, H, x0, y, 14, 1, track); rect(buf, W, H, x0 + 3, y, 2, 1, rut); rect(buf, W, H, x0 + 9, y, 2, 1, rut);
      }
      /* bushes */
      const bush = [hex("#4f5a26"), hex("#6b7531"), hex("#8c9444")];
      for (let i = 0; i < 520; i++) {
        const wx = -SM + h2(i, 7) * (PW + SM * 2), wy = -SM + h2(i, 13) * (PH + SM * 2);
        if (!beyond(wx, wy, 25)) continue;
        const r = 2 + Math.floor(h2(i, 3) * 3), x = at(wx), y = at(wy);
        disc(buf, W, H, x + 1, y + 2, r, r - 1, stone);
        disc(buf, W, H, x, y, r, r, bush[0]); disc(buf, W, H, x - 1, y - 1, r - 1, r - 1, bush[1]);
        rect(buf, W, H, x - 1, y - r + 1, 2, 1, bush[2]);
      }
      /* flat-topped koppies: stacked rock ledges with a shadow to one side */
      const ledge = [hex("#6e3a22"), hex("#8a4a2a"), hex("#a65f34"), hex("#c27a45")];
      const hills = [[-55, 8, 14], [-52, 80, 11], [120, 30, 15], [116, 96, 12], [20, -52, 13], [60, 160, 14], [-20, 150, 10]];
      for (let i = 0; i < hills.length; i++) {
        const x = at(hills[i][0]), y = at(hills[i][1]), r = hills[i][2] * ST;
        disc(buf, W, H, x + 9, y + 9, r, (r * 0.7) | 0, hex("#6b4c2c"));
        for (let s = 0; s < 4; s++) {
          const rr = Math.round(r * (1 - s * 0.2));
          disc(buf, W, H, x - s * 2, y - s * 3, rr, (rr * 0.7) | 0, ledge[s]);
          disc(buf, W, H, x - s * 2 - 1, y - s * 3 - 1, rr - 3, (rr * 0.7 - 3) | 0, ledge[s]);
        }
      }
      /* a reservoir, a farmhouse and sheep */
      const dam = [[-46, 40], [112, 66]];
      for (let i = 0; i < dam.length; i++) {
        const x = at(dam[i][0]), y = at(dam[i][1]);
        disc(buf, W, H, x + 2, y + 3, 13, 10, stone);
        disc(buf, W, H, x, y, 13, 10, hex("#9aa3a6")); disc(buf, W, H, x, y, 10, 7, hex("#2f7f93"));
        rect(buf, W, H, x - 5, y - 3, 7, 1, hex("#9fd6dc"));
      }
      const fx = at(96), fy = at(-34);
      rect(buf, W, H, fx + 3, fy + 4, 30, 20, stone);
      rect(buf, W, H, fx, fy, 30, 10, hex("#b8442f")); rect(buf, W, H, fx, fy + 10, 30, 10, hex("#922f22"));
      rect(buf, W, H, fx + 3, fy + 20, 24, 5, hex("#f0e6d2")); rect(buf, W, H, fx + 7, fy + 21, 3, 3, hex("#3d5a80"));
      for (let i = 0; i < 46; i++) {
        const wx = -SM + h2(i, 61) * (PW + SM * 2), wy = -SM + h2(i, 67) * (PH + SM * 2);
        if (!beyond(wx, wy, 30)) continue;
        const x = at(wx), y = at(wy);
        rect(buf, W, H, x + 1, y + 3, 5, 1, stone);
        rect(buf, W, H, x, y, 5, 3, hex("#f4efe2")); rect(buf, W, H, x + 5, y, 2, 2, hex("#2a2018"));
      }
    });
    const crowd = A.crowdFrames({
      seat: "#6b4a30", stair: "#8a6a45", walk: "#523823", empty: 0.42,
      shirts: ["#f4f1e4", "#c9a66b", "#2f8fff", "#e5383b", "#7a8a3a", "#f4f1e4", "#5a7fb0", "#ffd23f"],
      banners: [
        { u: 30, v: 17, text: "AMANDLA FC", bg: "#16498f", fg: "#f4f1e4" },
        { u: 112, v: 32, text: "DUST DEVILS!", bg: "#c25a1e", fg: "#f4f1e4" },
        { u: 180, v: 15, text: "KAROO DERBY", bg: "#f4f1e4", fg: "#7a3f22" },
        { u: 252, v: 32, text: "IBHOKISI FC", bg: "#a8480f", fg: "#f4f1e4" },
      ],
      /* a corrugated tin roof over the back benches, with rust */
      deco: function (buf, W, H) {
        const tin = [hex("#e1e4e6"), hex("#a7aeb4"), hex("#c3c9ce"), hex("#8f969d")];
        for (let u = 0; u < W; u++) {
          const rust = h2(u >> 3, 5) > 0.7;
          for (let v = 0; v < 12; v++) buf[v * W + u] = rust && v > 3 && h2(u >> 1, v >> 1) > 0.45 ? hex(v & 1 ? "#a85a2c" : "#8a4420") : tin[u & 3];
          buf[12 * W + u] = hex("#3a2718");
          if (u % 21 === 0) for (let v = 13; v < 24; v++) buf[v * W + u] = hex("#3a2718");
        }
      },
    });
    return { pitch: pitch, surround: surround, crowd: crowd };
  }

  /* ================= BEACH BASH ================= */
  function coast() {
    const sand = ramp(["#b98a4e", "#c6985a", "#d0a462", "#d9b06d", "#e1bb79", "#e8c586", "#efd296"]);
    const wet = hex("#a97c46"), shell = hex("#fbeed0");
    const plank = ramp(["#6f4526", "#84542f", "#9a6639", "#b07945"]);
    const pitch = ground({
      chalk: "#155e86", chalk2: "#2178a3", lineW: 0.24,
      inside: function (tx, ty, wx, wy) {
        /* raked diagonals, footprints, the odd shell */
        const n = h2(tx + 3, ty + 11);
        if (n > 0.994) return shell;
        const fx = (tx + 5) % 13, fy = (ty + 2 * Math.floor(tx / 13)) % 17;
        if (h2(Math.floor((tx + 5) / 13), Math.floor(ty / 17)) > 0.72 && fx < 3 && fy < 5 && !(fx === 0 && fy === 0)) return wet;
        const rake = (Math.floor((wx + wy + 140) / 4.5) & 1) * 0.8;
        return sand[m.clamp(Math.floor(3 + rake + grain(tx, ty) * 0.7), 0, 6)];
      },
      apron: function (tx, ty) {
        if (ty % 7 === 0) return plank[0];
        return plank[m.clamp(Math.floor(2 + h2(Math.floor(tx / 23) + (ty / 7 | 0) * 3, ty / 7 | 0) * 2 - 1 + (h2(tx, ty) - 0.5)), 1, 3)];
      },
    });
    const surround = outside("#147f9c", function (buf, W, H, at) {
      fillBase(buf, W, H, sand, 3.2);
      /* the sea on one side, deeper further out, with rows of foam */
      const sea = ramp(["#0d5f86", "#0f6f96", "#1387a8", "#1ba3bb", "#38c0c6", "#74d8cf"]);
      const foam = hex("#f4fbf6");
      for (let y = 0; y < H; y++) {
        const shore = at(PW + 30 + Math.sin(y / 23) * 3 + Math.sin(y / 7) * 0.8);
        for (let x = Math.max(0, shore - 6); x < W; x++) {
          const d = x - shore;
          if (d < 0) { buf[y * W + x] = wet; continue; }
          let col = sea[m.clamp(5 - Math.floor(d / 14 + (h2(x >> 2, y >> 1) - 0.5)), 0, 5)];
          const wave = (d + Math.floor(Math.sin(y / 11 + d / 30) * 5) + 400) % 27;
          if (d < 2 || (wave < 2 && h2(x >> 3, y >> 2) > 0.3)) col = foam;
          buf[y * W + x] = col;
        }
      }
      /* two boats */
      for (let i = 0; i < 2; i++) {
        const x = at(PW + 52 + i * 8), y = at(18 + i * 66);
        rect(buf, W, H, x - 1, y + 15, 9, 3, foam);
        disc(buf, W, H, x + 3, y + 6, 4, 10, hex(i ? "#e5383b" : "#f4f1e4")); rect(buf, W, H, x + 1, y + 4, 5, 6, hex("#14324a"));
      }
      /* towels and umbrellas */
      const bright = ["#e5383b", "#ffd23f", "#2f8fff", "#ff4fa8", "#3ddc6b", "#ff8a1f"];
      for (let i = 0; i < 150; i++) {
        const wx = -SM + h2(i, 17) * (PW + SM + 24), wy = -SM + h2(i, 19) * (PH + SM * 2);
        if (!beyond(wx, wy, 25) || wx > PW + 25) continue;
        const x = at(wx), y = at(wy), c = hex(bright[i % bright.length]);
        if (h2(i, 23) > 0.55) {
          rect(buf, W, H, x, y, 6, 11, c); rect(buf, W, H, x, y + 3, 6, 1, foam); rect(buf, W, H, x, y + 7, 6, 1, foam);
        } else {
          const r = 6 + Math.floor(h2(i, 29) * 3);
          disc(buf, W, H, x + 4, y + 5, r, r - 2, wet);
          disc(buf, W, H, x, y, r, r, c);
          for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
            const px = x + b, py = y + a;
            if (a * a + b * b <= r * r && a * b > 0 && px >= 0 && py >= 0 && px < W && py < H) buf[py * W + px] = foam;
          }
          rect(buf, W, H, x, y, 2, 2, hex("#14324a"));
        }
      }
      /* a lifeguard hut */
      const hx = at(-36), hy = at(20);
      rect(buf, W, H, hx + 4, hy + 6, 14, 14, wet);
      rect(buf, W, H, hx, hy, 14, 14, foam);
      for (let k = 0; k < 14; k += 4) rect(buf, W, H, hx + k, hy, 2, 7, hex("#e5383b"));
    });
    const crowd = A.crowdFrames({
      seat: "#14707e", stair: "#e8d5a8", walk: "#c9a870", empty: 0.16,
      shirts: ["#ffd23f", "#ff4fa8", "#f4f1e4", "#3ddc6b", "#ff8a1f", "#7ee6f0", "#e5383b", "#f4f1e4"],
      banners: [
        { u: 30, v: 17, text: "AMANDLA FC", bg: "#16498f", fg: "#f4f1e4" },
        { u: 112, v: 33, text: "SHARP SHARP!", bg: "#ff4fa8", fg: "#f4f1e4" },
        { u: 182, v: 15, text: "BEACH BASH", bg: "#f4f1e4", fg: "#147f9c" },
        { u: 252, v: 33, text: "IBHOKISI FC", bg: "#a8480f", fg: "#f4f1e4" },
      ],
      /* striped umbrellas standing among the fans */
      deco: function (buf, W, H) {
        const tops = ["#e5383b", "#ffd23f", "#2f8fff", "#ff4fa8", "#ff8a1f"];
        const white = hex("#f4f1e4"), shadow = hex("#0c4852");
        for (let i = 0; i * 27 + 10 < W; i++) {
          const cx = i * 27 + 10 + Math.floor(h2(i, 3) * 8), cy = (i & 1) ? 7 : 24, c = hex(tops[i % tops.length]);
          disc(buf, W, H, cx + 2, cy + 3, 7, 4, shadow);
          disc(buf, W, H, cx, cy, 7, 5, c);
          for (let a = -5; a <= 5; a++) {
            const half = Math.floor(7 * Math.sqrt(Math.max(0, 1 - a * a / 26)));
            for (let b = -half; b <= half; b++) if ((Math.floor((b + 8) / 3) & 1) && cy + a >= 0 && cy + a < H) buf[(cy + a) * W + cx + b] = white;
          }
        }
      },
    });
    return { pitch: pitch, surround: surround, crowd: crowd };
  }

  /* ================= RANK ROOF ================= */
  function roof() {
    const tar = ramp(["#22212b", "#2a2934", "#32313e", "#3a3947", "#444352", "#4f4e5e", "#5b5a6b"]);
    const conc = ramp(["#59536a", "#6a637b", "#7b748c", "#8d869d"]);
    const bay = hex("#77758a"), oil = hex("#171620");
    const pitch = ground({
      chalk: "#ffd23f", chalk2: "#d1a312", lineW: 0.22,
      inside: function (tx, ty, wx, wy) {
        /* faded parking bays down both sides, oil drips, drains */
        if ((wx < 9 || wx > PW - 9) && m.mod(wy, 5.25) < 0.17 && h2(tx, ty) > 0.3) return bay;
        const oc = h2(tx >> 3, ty >> 3);
        if (oc > 0.992 && ((tx & 7) - 3) * ((tx & 7) - 3) + ((ty & 7) - 3) * ((ty & 7) - 3) < 11) return oil;
        const dx = Math.min(Math.abs(wx - 11), Math.abs(wx - PW + 11)), dy = Math.min(Math.abs(wy - 27), Math.abs(wy - PH + 27));
        if (dx < 1.1 && dy < 1.1) return (tx & 1) ? oil : conc[1];
        /* last sun from one corner: warmer and lighter there */
        const sun = Math.max(0, 1 - (wx + wy) / 130);
        const p = tar[m.clamp(Math.floor(2.6 + sun * 2.2 + grain(tx, ty) * 0.7), 0, 6)];
        if (sun < 0.05 || h2(tx, ty) > sun * 0.55) return p;
        return pack(Math.min(255, (p & 255) + 34), Math.min(255, ((p >> 8) & 255) + 12), (p >> 16) & 255);
      },
      apron: function (tx, ty, wx, wy, out) {
        if (out > 5) return (Math.floor((tx + ty) / 6) & 1) ? hex("#ffd23f") : hex("#14121c");
        return conc[m.clamp(Math.floor(1.6 + grain(tx, ty)), 0, 3)];
      },
    });
    const surround = outside("#3a2150", function (buf, W, H, at) {
      /* the streets far below */
      const street = ramp(["#100c1c", "#151026", "#1b1430"]);
      fillBase(buf, W, H, street, 1.2);
      const win = [hex("#ffcf6a"), hex("#ff9d5c"), hex("#9fd8ff")];
      const roofs = ["#4b2d4f", "#2f3360", "#6a3346", "#35475a", "#523a63", "#7a4a3a"].map(rgb);
      /* city blocks on a grid, lit windows down the near faces */
      for (let gy = 0; gy * 30 < H; gy++) for (let gx = 0; gx * 30 < W; gx++) {
        const x = gx * 30 + 3 + Math.floor(h2(gx, gy) * 4), y = gy * 30 + 3 + Math.floor(h2(gy, gx + 9) * 4);
        const w = 16 + Math.floor(h2(gx + 5, gy) * 8), hh = 13 + Math.floor(h2(gx, gy + 5) * 7);
        const c = roofs[Math.floor(h2(gx + 11, gy + 3) * roofs.length)];
        rect(buf, W, H, x + 4, y + 5, w, hh + 6, hex("#07050e"));
        rect(buf, W, H, x, y, w, hh, pack(c[0], c[1], c[2]));
        rect(buf, W, H, x, y, w, 1, pack(Math.min(255, c[0] + 90), Math.min(255, c[1] + 40), c[2]));
        rect(buf, W, H, x, y + hh, w, 7, pack(c[0] * 0.45, c[1] * 0.45, c[2] * 0.5));
        for (let wx = 2; wx < w - 2; wx += 3) for (let wy = 1; wy < 6; wy += 3) {
          if (h2(x + wx, y + wy) > 0.45) rect(buf, W, H, x + wx, y + hh + wy, 1, 2, win[(x + wx + wy) % 3]);
        }
        if (h2(gx + 2, gy + 8) > 0.7) { disc(buf, W, H, x + 7, y + 6, 4, 3, hex("#9aa3b8")); rect(buf, W, H, x + 5, y + 5, 5, 1, hex("#4a5268")); }
        if (h2(gx + 8, gy + 2) > 0.8) rect(buf, W, H, x + w - 9, y + 3, 6, 4, hex(h2(gx, gy + 1) > 0.5 ? "#ff39f4" : "#35fff0"));
      }
      /* head and tail lights in the streets between */
      for (let i = 0; i < 260; i++) {
        const lane = Math.floor(h2(i, 71) * (W / 30)) * 30 + (i & 1), t = Math.floor(h2(i, 73) * H);
        rect(buf, W, H, lane, t, 1, 4, hex((i & 1) ? "#ff3b3b" : "#fff3c4"));
      }
      /* the edge of this roof, and the drop beside it */
      const x0 = at(-30), y0 = at(-30), x1 = at(PW + 30), y1 = at(PH + 30);
      rect(buf, W, H, x0 + 8, y0 + 10, x1 - x0, y1 - y0, hex("#07050e"));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const e = Math.min(x - x0, y - y0, x1 - 1 - x, y1 - 1 - y);
        buf[y * W + x] = e < 3 ? hex("#b9aec4") : e < 5 ? hex("#2a2438") : conc[m.clamp(Math.floor(0.8 + grain(x * 2, y * 2)), 0, 3)];
      }
      /* sunset wash over the far city */
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const s = 1 - (x + y) / (W * 0.95);
        if (s <= 0 || h2(x, y) > s) continue;
        const o = y * W + x, p = buf[o];
        buf[o] = pack(Math.min(255, (p & 255) + 46), Math.min(255, ((p >> 8) & 255) + 12), (p >> 16) & 255);
      }
    });
    const crowd = A.crowdFrames({
      seat: "#2a2040", stair: "#7a6f92", walk: "#40365a", empty: 0.1,
      shirts: ["#35fff0", "#ff39f4", "#f4f1e4", "#ffd23f", "#2f8fff", "#ff8a1f", "#b48cf6", "#f4f1e4"],
      banners: [
        { u: 30, v: 13, text: "AMANDLA FC", bg: "#16498f", fg: "#f4f1e4" },
        { u: 112, v: 31, text: "NIGHT SHIFT", bg: "#14121c", fg: "#35fff0" },
        { u: 182, v: 11, text: "RANK ROOF", bg: "#14121c", fg: "#ff39f4" },
        { u: 252, v: 31, text: "IBHOKISI FC", bg: "#a8480f", fg: "#f4f1e4" },
      ],
      /* two strings of coloured bulbs, sagging between their poles */
      deco: function (buf, W, H, f) {
        const bulbs = [hex("#ffd23f"), hex("#ff39f4"), hex("#35fff0"), hex("#fff3c4")];
        for (let u = 0; u < W; u++) {
          const t = (u % 30) / 30, sag = Math.round(4 * t * (1 - t) * 3);
          for (let s = 0; s < 2; s++) {
            const v = (s ? 25 : 2) + sag;
            buf[v * W + u] = hex("#0c0916");
            if (u % 6 === 3) rect(buf, W, H, u, v + 1, 2, 2, bulbs[((u / 6 | 0) + s + (f === 2 ? 1 : 0)) % 4]);
          }
          if (u % 30 === 0) rect(buf, W, H, u, 0, 1, H, hex("#8a80a4"));
        }
      },
    });
    return { pitch: pitch, surround: surround, crowd: crowd };
  }

  /* what the renderer needs to know beyond the textures. sun = which way the
     shadows fall by day (null: the four floodlights, headlights, brown-outs) */
  A.addArena("karoo", { sky: "#d8b47e", wall: "#5a3a24", lip: "#a7aeb4", masts: "windmill", sun: [0.75, 0.35], arrow: "251,243,223", bake: karoo });
  A.addArena("coast", { sky: "#147f9c", wall: "#0f5a66", lip: "#f4f1e4", masts: "palm", sun: [-0.35, 0.5], arrow: "21,94,134", bake: coast });
  A.addArena("roof", { sky: "#3a2150", wall: "#2a2438", lip: "#b9aec4", masts: "lamps", sun: null, arrow: "255,210,63", bake: roof });

  /* ---------- the chooser's postcards ----------
     Sky over the horizon, a strip of crowd, the ground in perspective. */
  const thumbs = {};
  const LOOK = {
    kasi: { sky: ["#060a18", "#0b1430", "#152450"], ground: ["#2a9442", "#37aa4d"], line: "#f4f1e4", stand: "#1c2433", fans: ["#ffd23f", "#e5383b", "#2f8fff", "#f4f1e4"] },
    karoo: { sky: ["#6fb0d8", "#a8d0e0", "#f0d9a8"], ground: ["#b46a39", "#c27944"], line: "#fbf3df", stand: "#6b4a30", fans: ["#f4f1e4", "#c9a66b", "#2f8fff"] },
    coast: { sky: ["#2e9fe0", "#63c3ee", "#b8ecf4"], ground: ["#d9b06d", "#e8c586"], line: "#155e86", stand: "#14707e", fans: ["#ffd23f", "#ff4fa8", "#f4f1e4", "#3ddc6b"] },
    roof: { sky: ["#2a1b4d", "#8a3a78", "#ff8a4a"], ground: ["#32313e", "#3a3947"], line: "#ffd23f", stand: "#2a2040", fans: ["#35fff0", "#ff39f4", "#ffd23f"] },
  };
  function thumb(id, w, h) {
    const key = id + "|" + w + "x" + h;
    if (thumbs[key]) return thumbs[key];
    const st = LOOK[id] || LOOK.kasi;
    thumbs[key] = K.paint(w, h, function (buf, W, H) {
      const hor = Math.round(H * 0.46), stand = Math.max(4, Math.round(H * 0.13));
      for (let y = 0; y < hor; y++) rect(buf, W, H, 0, y, W, 1, hex(st.sky[Math.min(2, Math.floor(y / hor * 3))]));
      const sx = Math.round(W * 0.78), sy = Math.round(hor * 0.34), sr = Math.max(2, Math.round(H * 0.09));
      if (id === "kasi") {
        for (let i = 0; i < 22; i++) rect(buf, W, H, h2(i, 1) * W, h2(i, 2) * hor * 0.7, 1, 1, hex("#cfe2ff"));
        disc(buf, W, H, sx, sy, sr, sr, hex("#f4f1e4")); disc(buf, W, H, sx + 2, sy - 1, sr, sr, hex("#060a18"));
        for (let x = 2; x < W; x += 9) rect(buf, W, H, x, hor - 4 - h2(x, 3) * 5, 8, 9, hex("#070a14"));
        for (let i = 0; i < 2; i++) {
          const x = i ? W - 12 : 9;
          rect(buf, W, H, x, 6, 2, hor - 6, hex("#3c4a61")); rect(buf, W, H, x - 4, 4, 10, 4, hex("#fff3c4"));
        }
      } else if (id === "karoo") {
        disc(buf, W, H, sx, sy, sr + 1, sr + 1, hex("#fff3c4"));
        const hill = function (x, ww, hh, col) {
          for (let y = 0; y < hh; y++) rect(buf, W, H, x - y, hor - hh + y, ww + y * 2, 1, hex(col));
        };
        hill(Math.round(W * 0.1), Math.round(W * 0.2), Math.round(hor * 0.45), "#8a4a2a");
        hill(Math.round(W * 0.52), Math.round(W * 0.26), Math.round(hor * 0.3), "#a65f34");
        /* a farm windmill: splayed legs, a wheel of vanes and a tail */
        const wx = Math.round(W * 0.42), wr = Math.max(4, Math.round(H * 0.15)), wy = wr + 1, wood = hex("#3a2718");
        for (let y = wy; y < hor; y++) {
          const spread = Math.round((y - wy) * 0.28);
          rect(buf, W, H, wx - spread, y, 1, 1, wood); rect(buf, W, H, wx + spread, y, 1, 1, wood);
          if ((y - wy) % 4 === 3) rect(buf, W, H, wx - spread, y, spread * 2 + 1, 1, wood);
        }
        disc(buf, W, H, wx, wy, wr, wr, wood);
        for (let a = 0; a < 12; a++) {
          for (let d = 2; d < wr; d++) {
            rect(buf, W, H, wx + Math.round(Math.cos(a / 12 * m.TAU) * d), wy + Math.round(Math.sin(a / 12 * m.TAU) * d), 1, 1, hex(a & 1 ? "#a7aeb4" : "#f4f6f8"));
          }
        }
        rect(buf, W, H, wx + wr, wy, 4, 1, wood); rect(buf, W, H, wx + wr + 3, wy - 2, 3, 5, hex("#b8442f"));
      } else if (id === "coast") {
        disc(buf, W, H, sx, sy, sr + 1, sr + 1, hex("#ffe98a"));
        rect(buf, W, H, 0, hor - 9, W, 9, hex("#1387a8"));
        for (let x = 3; x < W; x += 11) rect(buf, W, H, x, hor - 7 + ((x / 11 | 0) & 1) * 3, 5, 1, hex("#f4fbf6"));
        const px = Math.round(W * 0.16);
        for (let y = 5; y < hor; y++) rect(buf, W, H, px + Math.round((hor - y) * 0.12), y, 2, 1, hex("#7a4a26"));
        const cx = px + Math.round(hor * 0.12);
        for (let i = 1; i <= 7; i++) { rect(buf, W, H, cx - i, 5 + (i >> 1), 2, 2, hex("#1f8a4a")); rect(buf, W, H, cx + i, 5 + (i >> 1), 2, 2, hex("#2fae5c")); rect(buf, W, H, cx + (i >> 1), 5 - (i >> 1), 2, 1, hex("#2fae5c")); }
      } else {
        disc(buf, W, H, Math.round(W * 0.5), hor - 3, sr * 2, sr * 2, hex("#ffd23f"));
        for (let x = 0, i = 0; x < W; i++) {
          const bw = 6 + Math.floor(h2(i, 31) * 7), bh = 5 + Math.floor(h2(i, 37) * (hor - 8));
          rect(buf, W, H, x, hor - bh, bw, bh, hex(i & 1 ? "#1c1232" : "#261640"));
          for (let yy = hor - bh + 2; yy < hor - 2; yy += 3) for (let xx = x + 1; xx < x + bw - 1; xx += 3) if (h2(xx, yy) > 0.6) rect(buf, W, H, xx, yy, 1, 1, hex("#ffcf6a"));
          x += bw + 1;
        }
      }
      /* the stand */
      rect(buf, W, H, 0, hor, W, stand, hex(st.stand));
      for (let y = hor + 1; y < hor + stand; y += 2) for (let x = y & 1; x < W; x += 2) {
        if (h2(x, y) > 0.3) rect(buf, W, H, x, y, 1, 1, hex(st.fans[Math.floor(h2(y, x) * st.fans.length)]));
      }
      if (id === "karoo") rect(buf, W, H, 0, hor, W, 2, hex("#c3c9ce"));
      if (id === "roof") for (let x = 2; x < W; x += 5) rect(buf, W, H, x, hor + 1, 1, 1, hex("#fff3c4"));
      /* the ground, coming towards you */
      const top = hor + stand, depth = H - top;
      rect(buf, W, H, 0, top, W, 1, hex("#070a10"));
      for (let y = top + 1; y < H; y++) {
        const t = (y - top) / depth;
        rect(buf, W, H, 0, y, W, 1, hex(st.ground[Math.floor(t * t * 5) & 1]));
      }
      const mid = top + Math.round(depth * 0.45), cx = W >> 1, rx = Math.round(W * 0.17), ry = Math.max(3, Math.round(depth * 0.27));
      rect(buf, W, H, 0, mid, W, 1, hex(st.line));
      for (let a = 0; a < 90; a++) rect(buf, W, H, cx + Math.round(Math.cos(a / 90 * m.TAU) * rx), mid + Math.round(Math.sin(a / 90 * m.TAU) * ry), 1, 1, hex(st.line));
      disc(buf, W, H, cx, mid, 2, 2, hex("#070a10")); disc(buf, W, H, cx, mid, 1, 1, hex("#f4f1e4"));
    });
    return thumbs[key];
  }

  return { thumb: thumb, LOOK: LOOK };
})(RTL.C, RTL.mathx, RTL.spr, RTL.art);
