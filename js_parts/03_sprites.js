/* ==========================================================================
   RICKSY TAXI LEAGUE — 03_sprites.js
   Pixel lettering and icons, all made in code. Two bitmap faces:
     "b"  Board 5x7   — labels, menus, stats
     "d"  Derby       — heavy display face, built from Board by pixel
                        smoothing (scale2x) and weighting
   Glyphs are baked once into white atlases and tinted per colour, so text is
   a handful of drawImage calls and always lands on the pixel grid.
   bake() is idempotent; _makeCanvas is override-able for headless tests.
   ========================================================================== */
"use strict";

RTL.spr = (function (C, m) {
  const cache = {};            // name -> [canvas] (kept for tests / debugging)
  let baked = false;

  /* ---- canvas factory (override in tests) ---- */
  function _makeCanvas(w, h) {
    const el = document.createElement("canvas");
    el.width = w; el.height = h;
    return el;
  }
  function mk(w, h) { return api._makeCanvas(Math.max(1, w | 0), Math.max(1, h | 0)); }
  function ctxOf(cv) {
    try { return cv.getContext("2d") || null; } catch (e) { return null; }
  }

  /* ---- Board 5x7: rows separated by "/" ; "#" = ink ---- */
  const G = {
    "A": ".###./#...#/#...#/#####/#...#/#...#/#...#",
    "B": "####./#...#/#...#/####./#...#/#...#/####.",
    "C": ".###./#...#/#..../#..../#..../#...#/.###.",
    "D": "####./#...#/#...#/#...#/#...#/#...#/####.",
    "E": "#####/#..../#..../####./#..../#..../#####",
    "F": "#####/#..../#..../####./#..../#..../#....",
    "G": ".###./#...#/#..../#.###/#...#/#...#/.###.",
    "H": "#...#/#...#/#...#/#####/#...#/#...#/#...#",
    "I": "###/.#./.#./.#./.#./.#./###",
    "J": "..###/...#./...#./...#./...#./#..#./.##..",
    "K": "#...#/#..#./#.#../##.../#.#../#..#./#...#",
    "L": "#..../#..../#..../#..../#..../#..../#####",
    "M": "#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#",
    "N": "#...#/##..#/#.#.#/#..##/#...#/#...#/#...#",
    "O": ".###./#...#/#...#/#...#/#...#/#...#/.###.",
    "P": "####./#...#/#...#/####./#..../#..../#....",
    "Q": ".###./#...#/#...#/#...#/#.#.#/#..#./.##.#",
    "R": "####./#...#/#...#/####./#.#../#..#./#...#",
    "S": ".####/#..../#..../.###./....#/....#/####.",
    "T": "#####/..#../..#../..#../..#../..#../..#..",
    "U": "#...#/#...#/#...#/#...#/#...#/#...#/.###.",
    "V": "#...#/#...#/#...#/#...#/#...#/.#.#./..#..",
    "W": "#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#",
    "X": "#...#/#...#/.#.#./..#../.#.#./#...#/#...#",
    "Y": "#...#/#...#/.#.#./..#../..#../..#../..#..",
    "Z": "#####/....#/...#./..#../.#.../#..../#####",
    "0": ".###./#...#/#...#/#...#/#...#/#...#/.###.",
    "1": "..#../.##../..#../..#../..#../..#../.###.",
    "2": ".###./#...#/....#/...#./..#../.#.../#####",
    "3": "####./....#/....#/.###./....#/....#/####.",
    "4": "...#./..##./.#.#./#..#./#####/...#./...#.",
    "5": "#####/#..../####./....#/....#/#...#/.###.",
    "6": "..##./.#.../#..../####./#...#/#...#/.###.",
    "7": "#####/....#/...#./..#../.#.../.#.../.#...",
    "8": ".###./#...#/#...#/.###./#...#/#...#/.###.",
    "9": ".###./#...#/#...#/.####/....#/...#./.##..",
    " ": ".../.../.../.../.../.../...",
    ".": "./././././#/#",
    ",": "../../../../../.#/#.",
    ":": "././#/././#/.",
    "!": "#/#/#/#/#/./#",
    "?": ".###./#...#/....#/...#./..#../...../..#..",
    "-": "..../..../..../####/..../..../....",
    "+": "...../..#../..#../#####/..#../..#../.....",
    "/": "....#/....#/...#./..#../.#.../#..../#....",
    "'": "#/#/././././.",
    "\"": "#.#/#.#/.../.../.../.../...",
    "(": ".#/#./#./#./#./#./.#",
    ")": "#./.#/.#/.#/.#/.#/#.",
    "%": "##..#/##..#/...#./..#../.#.../#..##/#..##",
    "<": "...#/..#./.#../#.../.#../..#./...#",
    ">": "#.../.#../..#./...#/..#./.#../#...",
    "=": "..../..../####/..../####/..../....",
    "*": "...../#.#.#/.###./#####/.###./#.#.#/.....",
    "#": ".#.#./.#.#./#####/.#.#./#####/.#.#./.#.#.",
    "&": ".##../#..#./#.#../.#.../#.#.#/#..#./.##.#",
    "_": "...../...../...../...../...../...../#####",
    "x": "...../...../#...#/.#.#./..#../.#.#./#...#",   // small multiply sign
    "v": "...../...../...../#...#/#...#/.#.#./..#..",   // small "v" for "v" fixtures
  };

  /* ---- icons (same atlas, addressed by name) ---- */
  const ICON = {
    spk: "...#..../..##..../####..../####..../####..../..##..../...#....",
    spkOn: "...#..#./..##...#/####.#.#/####.#.#/####.#.#/..##...#/...#..#.",
    spkOff: "...#..../..##.#.#/####.#.#/####..#./####.#.#/..##.#.#/...#....",
    pause: "##.##/##.##/##.##/##.##/##.##/##.##/##.##",
    play: "#..../##.../###../####./###../##.../#....",
    cam: "..##.../#######/#.....#/#.###.#/#.###.#/#.....#/#######",
    bolt: "...##/..##./.##../#####/..##./.##../##...",
    left: "...#./..##./.###./####./.###./..##./...#.",
    right: ".#.../.##../.###./.####/.###./.##../.#...",
    up: "...#.../..###../.#####./#######/......./......./.......",
    down: "......./......./......./#######/.#####./..###../...#...",
    ball: ".###./#####/##.##/#####/.###.",
    dot: "##/##",
    tri: "#####/.###./..#..",
    jump: "..#../.###./#####/..#../..#../..#../.....",
    shot: ".....#./.##..##/####.../####.##/.##...#/......./.......",
    carry: ".###./.###./...../#####/#...#/#...#/.....",
    fs: "##.##/#...#/...../...../...../#...#/##.##",
    home: "..#../.###./#####/.###./.#.#./.#.#./.....",
    lock: "...../...../...../...../...../...../.....",
  };

  /* ---- font tables: glyph -> {x, w} in the atlas ---- */
  const FONTS = {
    b: { h: 7, gap: 1, map: {}, atlas: null, tint: {}, w: 0 },
    d: { h: 14, gap: 1, map: {}, atlas: null, tint: {}, w: 0 },
    i: { h: 7, gap: 1, map: {}, atlas: null, tint: {}, w: 0 },   // icons
  };

  function rowsOf(str) { return str.split("/"); }
  function toBits(str) {
    const rows = rowsOf(str);
    let w = 0;
    for (let i = 0; i < rows.length; i++) if (rows[i].length > w) w = rows[i].length;
    const bits = [];
    for (let y = 0; y < rows.length; y++) {
      const r = [];
      for (let x = 0; x < w; x++) r.push(rows[y][x] === "#" ? 1 : 0);
      bits.push(r);
    }
    return { w: w, h: rows.length, bits: bits };
  }

  /* scale2x (EPX) then widen every stroke by one pixel: Board -> Derby */
  function derby(g) {
    const W = g.w, H = g.h, src = g.bits;
    const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? 0 : src[y][x];
    const out = [];
    for (let y = 0; y < H * 2; y++) { out.push(new Array(W * 2).fill(0)); }
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const P = at(x, y), A = at(x, y - 1), B = at(x + 1, y), Cc = at(x - 1, y), D = at(x, y + 1);
        let e0 = P, e1 = P, e2 = P, e3 = P;
        if (Cc === A && Cc !== D && A !== B) e0 = A;
        if (A === B && A !== Cc && B !== D) e1 = B;
        if (D === Cc && D !== B && Cc !== A) e2 = Cc;
        if (B === D && B !== A && D !== Cc) e3 = D;
        /* a stem meeting a bar is a real corner: keep it square, so D, B, E
           and P never soften into O-shapes. Only diagonals get rounded. */
        if (P) {
          if (B && D) e0 = 1;
          if (Cc && D) e1 = 1;
          if (A && B) e2 = 1;
          if (A && Cc) e3 = 1;
        }
        out[y * 2][x * 2] = e0; out[y * 2][x * 2 + 1] = e1;
        out[y * 2 + 1][x * 2] = e2; out[y * 2 + 1][x * 2 + 1] = e3;
      }
    }
    /* weight: dilate one pixel to the right */
    const W2 = W * 2 + 1, res = [];
    for (let y = 0; y < H * 2; y++) {
      const r = new Array(W2).fill(0);
      for (let x = 0; x < W * 2; x++) if (out[y][x]) { r[x] = 1; r[x + 1] = 1; }
      res.push(r);
    }
    return { w: W2, h: H * 2, bits: res };
  }

  function buildFont(font, glyphs) {
    const keys = Object.keys(glyphs);
    let total = 0;
    for (let i = 0; i < keys.length; i++) total += glyphs[keys[i]].w + 1;
    const cv = mk(total, font.h);
    const g = ctxOf(cv);
    let x = 0;
    if (g) { try { g.fillStyle = "#ffffff"; } catch (e) { /* fake ctx */ } }
    for (let i = 0; i < keys.length; i++) {
      const gl = glyphs[keys[i]];
      font.map[keys[i]] = { x: x, w: gl.w };
      if (g) {
        for (let yy = 0; yy < gl.h && yy < font.h; yy++) {
          for (let xx = 0; xx < gl.w; xx++) {
            if (gl.bits[yy][xx]) { try { g.fillRect(x + xx, yy, 1, 1); } catch (e) { /* */ } }
          }
        }
      }
      x += gl.w + 1;
    }
    font.atlas = cv; font.w = total; font.tint = {};
  }

  function bake() {
    if (baked) return;
    baked = true;
    const bG = {}, dG = {}, iG = {};
    for (const k in G) {
      bG[k] = toBits(G[k]);
      dG[k] = derby(bG[k]);
    }
    /* small text only: a slashed zero, so "W0 D1 L0" never reads as "WO D1 LO" (the big score digits stay plain) */
    bG["0"] = toBits(ZERO_SLASHED);
    for (const k in ICON) iG[k] = toBits(ICON[k]);
    buildFont(FONTS.b, bG);
    buildFont(FONTS.d, dG);
    buildFont(FONTS.i, iG);
    cache.font_board = [FONTS.b.atlas];
    cache.font_derby = [FONTS.d.atlas];
    cache.icons = [FONTS.i.atlas];
  }

  /* tinted copy of an atlas (lazy, one per colour actually used) */
  function tinted(font, color) {
    let t = font.tint[color];
    if (t) return t;
    t = mk(font.w, font.h);
    const g = ctxOf(t);
    if (g) {
      try {
        g.drawImage(font.atlas, 0, 0);
        g.globalCompositeOperation = "source-in";
        g.fillStyle = color;
        g.fillRect(0, 0, font.w, font.h);
      } catch (e) { /* fake ctx */ }
    }
    font.tint[color] = t;
    return t;
  }

  /** width of a string in font pixels (before scale) */
  function measure(str, fontKey) {
    const f = FONTS[fontKey || "b"];
    let w = 0;
    for (let i = 0; i < str.length; i++) {
      const gl = f.map[str[i]] || f.map["?"];
      if (gl) w += gl.w + f.gap;
    }
    return w > 0 ? w - f.gap : 0;
  }

  /**
   * Draw text on the pixel grid.
   * o: {font:'b'|'d', color, scale (int), align:'left'|'center'|'right',
   *     shadow: colour of a 1px hard drop, alpha, slant: italic shear in px}
   * Returns the drawn width.
   */
  function text(ctx, str, x, y, o) {
    if (!baked) bake();
    o = o || {};
    str = String(str);
    const f = FONTS[o.font || "b"];
    const sc = o.scale || 1;
    const wAll = measure(str, o.font) * sc;
    let x0 = Math.round(x), y0 = Math.round(y);
    if (o.align === "center") x0 = Math.round(x - wAll / 2);
    else if (o.align === "right") x0 = Math.round(x - wAll);
    const hadAlpha = o.alpha != null && o.alpha < 1;
    if (hadAlpha) { ctx.save(); ctx.globalAlpha = Math.max(0, o.alpha); }
    const sl = o.slant || 0;
    const sCv = strCanvas(f, o, str, sc, sl, wAll);
    if (sCv) ctx.drawImage(sCv, x0, y0);
    else {
      if (o.shadow) run(ctx, f, tinted(f, o.shadow), str, x0 + sc, y0 + sc, sc, sl);
      run(ctx, f, tinted(f, o.color || C.TV.paper), str, x0, y0, sc, sl);
    }
    if (hadAlpha) ctx.restore();
    return wAll;
  }
  /* a whole string drawn once into its own small canvas, then one drawImage per frame instead of one per letter */
  const strCache = Object.create(null);
  let strCount = 0;
  function strCanvas(f, o, str, sc, sl, wAll) {
    if (wAll <= 0 || str.length > 48) return null;
    const key = (o.font || "b") + "|" + (o.color || "") + "|" + (o.shadow || "") + "|" + sc + "|" + sl + "|" + str;
    let c = strCache[key];
    if (c !== undefined) return c;
    if (strCount > 400) { for (const k in strCache) delete strCache[k]; strCount = 0; }
    const w = Math.ceil(wAll + sc + sl * sc + 1), h = f.h * sc + sc;
    const cv = mk(w, h), g = ctxOf(cv);
    c = null;
    if (g) {
      try {
        if (o.shadow) run(g, f, tinted(f, o.shadow), str, sc, sc, sc, sl);
        run(g, f, tinted(f, o.color || C.TV.paper), str, 0, 0, sc, sl);
        c = cv;
      } catch (e) { c = null; }
    }
    strCache[key] = c; strCount++;
    return c;
  }
  function run(ctx, f, atlas, str, x, y, sc, slant) {
    for (let i = 0; i < str.length; i++) {
      let gl = f.map[str[i]];
      if (!gl) gl = f.map[str[i].toUpperCase()] || f.map["?"];
      if (!gl) continue;
      if (str[i] !== " ") {
        if (slant) {
          /* italic: draw the glyph in horizontal bands, upper bands pushed right */
          const bands = 4, bh = f.h / bands;
          for (let b = 0; b < bands; b++) {
            const sy = Math.round(b * bh), sh = Math.round((b + 1) * bh) - sy;
            ctx.drawImage(atlas, gl.x, sy, gl.w, sh,
              x + Math.round((bands - 1 - b) * slant * sc / (bands - 1)), y + sy * sc, gl.w * sc, sh * sc);
          }
        } else {
          ctx.drawImage(atlas, gl.x, 0, gl.w, f.h, x, y, gl.w * sc, f.h * sc);
        }
      }
      x += (gl.w + f.gap) * sc;
    }
  }

  /** icon by name; o: {color, scale, shadow, alpha, align:'center'} — returns width */
  function icon(ctx, name, x, y, o) {
    if (!baked) bake();
    o = o || {};
    const f = FONTS.i, gl = f.map[name];
    if (!gl) return 0;
    const sc = o.scale || 1;
    let x0 = Math.round(x), y0 = Math.round(y);
    if (o.align === "center") { x0 = Math.round(x - gl.w * sc / 2); y0 = Math.round(y - f.h * sc / 2); }
    const hadAlpha = o.alpha != null && o.alpha < 1;
    if (hadAlpha) { ctx.save(); ctx.globalAlpha = Math.max(0, o.alpha); }
    if (o.shadow) ctx.drawImage(tinted(f, o.shadow), gl.x, 0, gl.w, f.h, x0 + sc, y0 + sc, gl.w * sc, f.h * sc);
    ctx.drawImage(tinted(f, o.color || C.TV.paper), gl.x, 0, gl.w, f.h, x0, y0, gl.w * sc, f.h * sc);
    if (hadAlpha) ctx.restore();
    return gl.w * sc;
  }
  function iconW(name) { const gl = FONTS.i.map[name]; return gl ? gl.w : 0; }

  /** raw glyph bits (art module paints banners / boards with them) */
  const ZERO_SLASHED = ".###./#..##/#.#.#/#.#.#/##..#/#...#/.###.";
  function glyphBits(ch) { return ch === "0" ? toBits(ZERO_SLASHED) : G[ch] ? toBits(G[ch]) : null; }
  /** the same glyph in the display face (tests read letter shapes from it) */
  function derbyBits(ch) { return G[ch] ? derby(toBits(G[ch])) : null; }

  /* legacy entry points kept so older callers/tests never throw */
  function draw() { /* sprites are owned by RTL.art now */ }
  function shadow() { /* shadows are owned by RTL.render now */ }

  const api = {
    bake, text, measure, icon, iconW, glyphBits, derbyBits, draw, shadow,
    _makeCanvas, _cache: cache, _fonts: FONTS, mk, ctxOf,
    fontH: function (k) { return FONTS[k || "b"].h; },
  };
  return api;
})(RTL.C, RTL.mathx);
