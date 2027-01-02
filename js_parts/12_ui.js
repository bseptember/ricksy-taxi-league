/* ==========================================================================
   RICKSY TAXI LEAGUE — 12_ui.js
   Everything that is lettering: the TV score bug, lower-third banners,
   countdown, title, sheets, the full-time card and the touch deck.

   All of it is drawn on the "UI pixel" grid main sets up (ctx is already
   scaled), with the two bitmap fonts from RTL.spr. No canvas fillText, no
   web fonts: every dot lands on the grid.

   Presses: each control registers a hit rect with main (hit.add); main owns
   focus, press state and the actions.
   ========================================================================== */
"use strict";

RTL.ui = (function (C, m, spr, render, input, events) {
  const T = C.TV;
  const TEAM = {
    blue: { name: events.BLUE_NAME, code: C.TEAM_CODE.blue, c: T.blue, dk: T.blueDk, lt: T.blueLt },
    orange: { name: events.ORANGE_NAME, code: C.TEAM_CODE.orange, c: T.orange, dk: T.orangeDk, lt: T.orangeLt },
  };

  /* ---------------- primitives ---------------- */
  function fill(ctx, x, y, w, h, c) {
    if (w <= 0 || h <= 0) return;
    ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function shade(ctx, x, y, w, h, a) {
    ctx.globalAlpha = a; fill(ctx, x, y, w, h, T.ink); ctx.globalAlpha = 1;
  }
  /* chunky slab: notched corners, top light, bottom shade */
  function slab(ctx, x, y, w, h, c, hi, lo) {
    fill(ctx, x + 1, y, w - 2, h, c); fill(ctx, x, y + 1, w, h - 2, c);
    if (hi) fill(ctx, x + 1, y, w - 2, 1, hi);
    if (lo) fill(ctx, x + 1, y + h - 1, w - 2, 1, lo);
  }
  function drop(ctx, x, y, w, h) {
    ctx.globalAlpha = 0.5; fill(ctx, x + 1, y + 2, w, h - 1, T.ink); ctx.globalAlpha = 1;
  }
  function frame(ctx, x, y, w, h, c) {
    fill(ctx, x, y, w, 1, c); fill(ctx, x, y + h - 1, w, 1, c);
    fill(ctx, x, y + 1, 1, h - 2, c); fill(ctx, x + w - 1, y + 1, 1, h - 2, c);
  }
  /* parallelogram leaning right (broadcast wipe shape), stepped every 2 rows */
  function slant(ctx, x, y, w, h, c) {
    ctx.fillStyle = c;
    for (let r = 0; r < h; r += 2) {
      const off = ((h - 2 - r) >> 2);
      ctx.fillRect(Math.round(x + off), Math.round(y + r), Math.round(w), Math.min(2, h - r));
    }
  }
  /* one reused options record: the HUD prints text every frame */
  const TXO = { color: null, align: null, font: null, scale: 0, shadow: null, alpha: null, slant: 0 };
  const NOOPT = {}, O_D = { font: "d" }, O_SH_BLUE = { shadow: T.blueDk }, O_LIT = { color: T.yellow, align: "center" };
  function tx(ctx, str, x, y, color, align, o) {
    const q = o || NOOPT;
    TXO.color = color; TXO.align = align; TXO.font = q.font; TXO.scale = q.scale;
    TXO.shadow = q.shadow; TXO.alpha = q.alpha; TXO.slant = q.slant;
    return spr.text(ctx, str, x, y, TXO);
  }
  function tw(str, font, scale) { return spr.measure(String(str), font) * (scale || 1); }
  function disc(ctx, cx, cy, r, c) {
    ctx.fillStyle = c;
    for (let dy = -r; dy <= r; dy++) {
      const half = Math.floor(Math.sqrt(r * r - dy * dy) + 0.35);
      ctx.fillRect(Math.round(cx - half), Math.round(cy + dy), half * 2 + 1, 1);
    }
  }
  function wrap(str, maxW) {
    const words = String(str).split(" "), out = [];
    let line = "";
    for (let i = 0; i < words.length; i++) {
      const tryL = line ? line + " " + words[i] : words[i];
      if (tw(tryL) > maxW && line) { out.push(line); line = words[i]; } else line = tryL;
    }
    if (line) out.push(line);
    return out;
  }
  function clock(t) {
    t = Math.max(0, t);
    const mm = Math.floor(t / 60), ss = Math.floor(t % 60);
    return mm + ":" + (ss < 10 ? "0" : "") + ss;
  }

  /* layout handed in by main; a plain fallback keeps headless callers alive */
  function layoutOf(v) {
    if (v && v.L) return v.L;
    const w = (v && v.w) || 320, h = (v && v.h) || 200;
    return { UW: w, UH: h, u: 1, artCss: 1, deck: "none", touch: false,
      safe: { t: 4, r: 4, b: 4, l: 4 }, playU: { x: 0, y: 0, w: w, h: h },
      btn: {}, stick: null, fs: null, home: null, gauge: null, scoreBox: null,
      left: null, right: null, bottom: null, top: null };
  }
  /* smallest comfortable press target in UI px (44 CSS px on touch; main lowers it on a zoomed page) */
  function pressH(L) {
    const up = (L.artCss || 1) * (L.u || 1);
    return L.touch ? Math.max(22, Math.ceil((L.tap || 44) / up)) : 18;
  }

  /* ---------------- controls ---------------- */
  /**
   * A button. Focus is never colour alone: the focused control turns yellow,
   * gains a paper keyline and a chevron; a pressed one sinks by a pixel.
   * o: {id, primary, icon, value, lamp, sel, sub, noFocus, small}
   */
  function button(ctx, hit, ui, x, y, w, h, label, action, o) {
    o = o || {};
    const id = o.id || action;
    hit.add(x, y, w, h, action, { id: id, noFocus: o.noFocus });
    const foc = ui.focus === id && !o.noFocus, prs = ui.press === id;
    const py = prs ? 1 : 0;
    let bg, fg, hi, lo;
    if (foc) { bg = prs ? T.yellowDk : T.yellow; fg = T.ink; hi = "#fff1a8"; lo = T.yellowDk; }
    else if (o.primary) { bg = prs ? T.redDk : T.red; fg = T.paper; hi = "#ff8076"; lo = T.redDk; }
    else { bg = prs ? T.plate : T.plate2; fg = o.sel === false ? T.dim : T.paper; hi = T.edge; lo = T.ink; }
    if (!prs) drop(ctx, x, y, w, h);
    slab(ctx, x, y + py, w, h, bg, hi, lo);
    if (foc) frame(ctx, x - 1, y - 1 + py, w + 2, h + 2, T.paper);
    const mid = y + py + Math.floor((h - 7) / 2);
    let lx = x + 5;
    if (foc && !o.icon && o.sel == null && w > tw(label) + 22) {
      const bob = ui.rm ? 0 : (Math.floor(ui.screenT * 3) & 1);
      spr.icon(ctx, "right", x + 3 + bob, mid, { color: fg });
    }
    if (o.icon) {
      if (!label) { spr.icon(ctx, o.icon, x + w / 2, y + py + h / 2, { color: fg, align: "center", scale: o.iconScale || 1 }); return; }
      spr.icon(ctx, o.icon, x + 5, mid, { color: fg });
      lx = x + 6 + spr.iconW(o.icon) + 3;
    }
    if (o.sel != null) {
      /* chip: chosen = filled lamp + underline, not chosen = hollow lamp */
      const lc = foc ? T.ink : o.sel ? T.yellow : T.mute;
      frame(ctx, x + 4, mid + 1, 5, 5, lc);
      if (o.sel) fill(ctx, x + 5, mid + 2, 3, 3, lc);
      if (o.sel && !foc) fill(ctx, x + 2, y + py + h - 2, w - 4, 1, T.yellow);
      const lx2 = x + 12 + Math.max(0, Math.floor((w - 16 - tw(label)) / 2));
      if (o.sub) {
        tx(ctx, label, lx2, y + py + Math.floor(h / 2) - 9, fg);
        tx(ctx, o.sub, lx2, y + py + Math.floor(h / 2), foc ? T.yellowDk : T.dim);
      } else tx(ctx, label, lx2, mid, fg);
      return;
    }
    if (o.value != null) {
      tx(ctx, label, x + (foc ? 12 : 6), mid, fg);      // room for the arrow
      const vw = tw(o.value);
      if (o.lamp != null) {
        const lc = foc ? T.ink : o.lamp ? T.green : T.mute;
        frame(ctx, x + w - vw - 15, mid + 1, 5, 5, lc);
        if (o.lamp) fill(ctx, x + w - vw - 14, mid + 2, 3, 3, lc);
      }
      tx(ctx, o.value, x + w - 6, mid, foc ? T.ink : T.yellow, "right");
      return;
    }
    if (o.icon) tx(ctx, label, lx, mid, fg);
    else if (o.big) tx(ctx, label, x + w / 2, y + py + Math.floor((h - 14) / 2), fg, "center", { font: "d" });
    else tx(ctx, label, x + w / 2, mid, fg, "center");
  }

  /* small square icon button (sound, full screen, pause) */
  function iconButton(ctx, hit, ui, r, icon, action, o) {
    button(ctx, hit, ui, r.x, r.y, r.w, r.h, "", action, { icon: icon, id: o && o.id, noFocus: o && o.noFocus,
      iconScale: r.w >= 22 ? 2 : 1 });
  }

  /* the box the corner buttons take up (sheets keep out of it) */
  function cornerBox(L, ui) {
    const s = L.touch ? Math.max(24, pressH(L)) : 18;
    let x = L.UW - L.safe.r - s, y = L.safe.t, w = s;
    if (L.fs && ui.fsShown) { x = L.fs.x - s - 3; y = L.fs.y; w = L.fs.x + L.fs.w - x; }
    return { x: x, y: y, w: w, h: s };
  }
  /* sound + full-screen, top right of every menu */
  function cornerButtons(ctx, L, ui, hit, focusable) {
    const s = L.touch ? Math.max(24, pressH(L)) : 18;
    let x = L.UW - L.safe.r - s, y = L.safe.t;
    if (L.fs && ui.fsShown) {
      const f = L.fs;
      drop(ctx, f.x, f.y, f.w, f.h);
      slab(ctx, f.x, f.y, f.w, f.h, T.plate2, T.edge, T.ink);
      spr.icon(ctx, "fs", f.x + f.w / 2, f.y + f.h / 2, { color: ui.fsOn ? T.yellow : T.paper, align: "center", scale: 2 });
      x = f.x - s - 3; y = f.y;
    }
    iconButton(ctx, hit, ui, { x: x, y: y, w: s, h: s }, ui.muted ? "spkOff" : "spkOn", "toggleSound",
      { id: "mute", noFocus: !focusable });
    return { x: x, y: y, w: s, h: s };
  }

  /* ---------------- score bug ---------------- */
  function digitCell(ctx, x, y, w, h, n, team, sinceGoal, rm) {
    const hot = sinceGoal < 0.9;
    fill(ctx, x, y, w, h, hot ? T.paper : T.ink);
    let dy = 0;
    if (hot && !rm && sinceGoal < 0.22) dy = -Math.round((1 - sinceGoal / 0.22) * 8);
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    tx(ctx, String(n), x + w / 2 + 1, y + Math.floor((h - 14) / 2) + dy, hot ? T.ink : T.paper, "center", O_D);
    ctx.restore();
  }
  function clockCell(ctx, x, y, w, h, match, time, rm) {
    const last = match.state === "play" && match.t <= 10 && !match.overtime;
    const blink = last && (rm || (Math.floor(time * 2) & 1) === 0);
    fill(ctx, x, y, w, h, blink ? T.red : T.plate2);
    tx(ctx, clock(match.t), x + w / 2, y + Math.floor((h - 7) / 2), match.overtime ? T.yellow : T.paper, "center");
  }
  function scoreW(n) { return n > 9 ? 27 : 15; }

  /* one row: [AMA][2][4:32][1][IBH] */
  function bugRow(ctx, x, y, match, ui, time, alignCenterW) {
    const h = 16, tabW = 23, cw = 29;
    const sb = scoreW(match.score.blue), so = scoreW(match.score.orange);
    const w = tabW + sb + cw + so + tabW;
    if (alignCenterW) x = Math.round(x + (alignCenterW - w) / 2);
    drop(ctx, x, y, w, h);
    fill(ctx, x, y, tabW, h, T.blue); fill(ctx, x, y, tabW, 1, T.blueLt);
    tx(ctx, TEAM.blue.code, x + tabW / 2 + 0.5, y + 5, T.paper, "center", O_SH_BLUE);
    digitCell(ctx, x + tabW, y, sb, h, match.score.blue, "blue", ui.scoreT ? ui.scoreT.blue : 9, ui.rm);
    clockCell(ctx, x + tabW + sb, y, cw, h, match, time, ui.rm);
    digitCell(ctx, x + tabW + sb + cw, y, so, h, match.score.orange, "orange", ui.scoreT ? ui.scoreT.orange : 9, ui.rm);
    const ox = x + tabW + sb + cw + so;
    fill(ctx, ox, y, tabW, h, T.orange); fill(ctx, ox, y, tabW, 1, T.orangeLt);
    tx(ctx, TEAM.orange.code, ox + tabW / 2 + 0.5, y + 5, T.ink, "center");
    return { x: x, y: y, w: w, h: h };
  }
  /* stacked, for the narrow side panel */
  function bugStack(ctx, r, match, ui, time) {
    const rowH = 16, x = r.x, w = r.w;
    const cell = Math.max(scoreW(match.score.blue), scoreW(match.score.orange));
    drop(ctx, x, r.y, w, rowH * 2 + 12);
    fill(ctx, x, r.y, w - cell, rowH, T.blue); fill(ctx, x, r.y, w - cell, 1, T.blueLt);
    tx(ctx, TEAM.blue.code, x + 4, r.y + 5, T.paper, "left", O_SH_BLUE);
    digitCell(ctx, x + w - cell, r.y, cell, rowH, match.score.blue, "blue", ui.scoreT ? ui.scoreT.blue : 9, ui.rm);
    fill(ctx, x, r.y + rowH, w - cell, rowH, T.orange); fill(ctx, x, r.y + rowH, w - cell, 1, T.orangeLt);
    tx(ctx, TEAM.orange.code, x + 4, r.y + rowH + 5, T.ink, "left");
    digitCell(ctx, x + w - cell, r.y + rowH, cell, rowH, match.score.orange, "orange", ui.scoreT ? ui.scoreT.orange : 9, ui.rm);
    clockCell(ctx, x, r.y + rowH * 2, w, 12, match, time, ui.rm);
    if (w > 58 && w - cell >= 42) tx(ctx, "YOU", x + w - cell - 3, r.y + 5, T.blueLt, "right");
  }

  /* ---------------- boost meter ---------------- */
  function boostMeter(ctx, r, car, ui, time) {
    if (!car) return;
    const frac = m.clamp(car.boost / C.MAX_BOOST, 0, 1);
    const low = frac < 0.25;
    drop(ctx, r.x, r.y, r.w, r.h);
    slab(ctx, r.x, r.y, r.w, r.h, T.ink, T.steel, null);
    const mid = r.y + Math.floor((r.h - 7) / 2);
    spr.icon(ctx, "bolt", r.x + 4, mid, { color: car.boostHeld ? T.paper : low ? T.red : T.yellow });
    const num = String(Math.round(car.boost));
    const nx = r.x + r.w - 4;
    tx(ctx, num, nx, mid, low ? T.red : T.paper, "right");
    const bx = r.x + 12, bw = r.w - 12 - 4 - 19, bh = Math.max(5, r.h - 6), by = r.y + Math.floor((r.h - bh) / 2);
    fill(ctx, bx, by, bw, bh, T.plate2);
    const segW = 4, n = Math.floor(bw / segW), lit = Math.round(n * frac);
    const col = low ? T.red : T.yellow, pop = ui.boostPop != null && ui.boostPop < 0.14;
    for (let i = 0; i < n; i++) {
      if (i < lit) fill(ctx, bx + i * segW, by, segW - 1, bh, pop ? T.paper : col);
    }
    if (lit > 0) fill(ctx, bx, by, lit * segW - 1, 1, pop ? T.paper : low ? "#ff8076" : "#fff1a8");
    if (low && !ui.rm) { /* words, not just red */ }
    if (ui.boostDry > 0) {
      if (ui.rm || (Math.floor(ui.boostDry * 12) & 1)) fill(ctx, bx, by, bw, bh, T.redDk);
      tx(ctx, tw("EMPTY - HIT A PAD") <= bw - 2 ? "EMPTY - HIT A PAD" : "EMPTY", bx + bw / 2, by + Math.floor((bh - 7) / 2), T.paper, "center");
    } else if (low) tx(ctx, "LOW", bx + bw / 2, by + Math.floor((bh - 7) / 2), T.paper, "center");
  }

  /* ---------------- touch deck (drawn; the DOM only catches fingers) ---------------- */
  const deck = { key: "", cv: null };
  function bakeDeck(L) {
    const key = L.UW + "x" + L.UH + ":" + L.deck + ":" + (L.left ? L.left.w : 0) + ":" + (L.bottom ? L.bottom.h : 0);
    if (deck.key === key && deck.cv) return deck.cv;
    deck.key = key;
    const cv = spr.mk(L.UW, L.UH), g = spr.ctxOf(cv);
    deck.cv = cv;
    if (!g) return cv;
    try {
      const panel = function (r, edge) {
        fill(g, r.x, r.y, r.w, r.h, T.plate);
        /* ribbed vinyl, like a taxi dashboard */
        g.fillStyle = "#101724";
        for (let y = r.y + 3; y < r.y + r.h; y += 4) g.fillRect(r.x, y, r.w, 1);
        if (edge === "r") { fill(g, r.x + r.w - 2, r.y, 1, r.h, T.edge); fill(g, r.x + r.w - 1, r.y, 1, r.h, T.ink); }
        if (edge === "l") { fill(g, r.x + 1, r.y, 1, r.h, T.edge); fill(g, r.x, r.y, 1, r.h, T.ink); }
        if (edge === "t") { fill(g, r.x, r.y + 1, r.w, 1, T.edge); fill(g, r.x, r.y, r.w, 1, T.ink); }
        if (edge === "b") { fill(g, r.x, r.y + r.h - 2, r.w, 1, T.edge); fill(g, r.x, r.y + r.h - 1, r.w, 1, T.ink); }
      };
      if (L.left) panel(L.left, "r");
      if (L.right) panel(L.right, "l");
      if (L.bottom) panel(L.bottom, "t");
      if (L.top) panel(L.top, "b");
      if (L.stick) {
        /* the stick's home: a dark well with a ring and four arrows */
        const s = L.stick, cx = Math.round(s.x + s.w / 2), cy = Math.round(s.y + s.h / 2);
        const R = Math.max(14, Math.min(27, Math.floor(Math.min(s.w, s.h) / 2) - 5));
        disc(g, cx, cy, R + 2, T.edge);
        disc(g, cx, cy, R + 1, T.ink);
        disc(g, cx, cy, R, "#0f1522");
        spr.icon(g, "up", cx, cy - R + 6, { color: T.mute, align: "center" });
        spr.icon(g, "down", cx, cy + R - 6, { color: T.mute, align: "center" });
        spr.icon(g, "left", cx - R + 5, cy, { color: T.mute, align: "center" });
        spr.icon(g, "right", cx + R - 5, cy, { color: T.mute, align: "center" });
        deck.R = R; deck.cx = cx; deck.cy = cy;
      }
    } catch (e) { /* headless canvas */ }
    return cv;
  }
  function keyCap(ctx, r, label, icon, c, dk, lt, fg, down, glow) {
    if (!r) return;
    const py = down ? 2 : 0;
    if (!down) fill(ctx, r.x, r.y + r.h - 2, r.w, 3, dk);      // the key's front lip
    slab(ctx, r.x, r.y + py, r.w, r.h - 1, down ? dk : c, down ? null : lt, null);
    if (glow) frame(ctx, r.x - 1, r.y - 1 + py, r.w + 2, r.h + 1, T.paper);
    const big = r.h >= 30 && r.w >= 30;
    const cx = r.x + r.w / 2, cy = r.y + py + (r.h - 1) / 2;
    if (!label) { spr.icon(ctx, icon, cx, cy, { color: fg, align: "center", scale: r.w >= 22 ? 2 : 1 }); return; }
    if (big) {
      spr.icon(ctx, icon, cx, cy - 6, { color: fg, align: "center", scale: 2 });
      tx(ctx, label, cx + 0.5, cy + 6, fg, "center");
    } else tx(ctx, label, cx + 0.5, cy - 3, fg, "center");
  }
  function drawDeck(ctx, L, v, ui) {
    const cv = bakeDeck(L);
    if (cv) ctx.drawImage(cv, 0, 0);
    const tb = input.touch.btn, car = v.playerCar;
    /* stick: springs to wherever the thumb lands */
    if (L.stick && deck.R) {
      const st = input.touch.stick, up = (L.artCss || 1) * (L.u || 1);
      let cx = deck.cx, cy = deck.cy;
      const live = st.id !== null;
      if (live) {
        cx = m.clamp(st.cx / up, L.stick.x + 12, L.stick.x + L.stick.w - 12);
        cy = m.clamp(st.cy / up, L.stick.y + 12, L.stick.y + L.stick.h - 12);
      }
      const reach = Math.min(deck.R - 6, 13);
      if (ui.lesson === 1 && !live && (ui.rm || (Math.floor(v.time * 2.5) & 1) === 0)) {
        /* a newcomer: the four arrows light up until the stick is pushed */
        spr.icon(ctx, "up", cx, cy - deck.R + 6, O_LIT); spr.icon(ctx, "down", cx, cy + deck.R - 6, O_LIT);
        spr.icon(ctx, "left", cx - deck.R + 5, cy, O_LIT); spr.icon(ctx, "right", cx + deck.R - 5, cy, O_LIT);
      }
      const kx = Math.round(cx + (live ? st.dx : 0) * reach), ky = Math.round(cy + (live ? st.dy : 0) * reach);
      disc(ctx, kx, ky + 2, 9, T.ink);
      disc(ctx, kx, ky, 9, live ? T.yellow : T.steel);
      disc(ctx, kx - 1, ky - 1, 6, live ? "#fff1a8" : T.edge);
      disc(ctx, kx, ky, 5, live ? T.yellow : T.steel);
    }
    const carrying = !!(car && car.carrying);
    keyCap(ctx, L.btn.carry, "CARRY", "carry", T.blue, T.blueDk, T.blueLt, T.paper, tb.carry, false);
    keyCap(ctx, L.btn.shoot, "SHOT", "shot", T.red, T.redDk, "#ff8076", T.paper, tb.shoot,
      carrying && (ui.rm || (Math.floor(v.time * 2.5) & 1) === 0));
    keyCap(ctx, L.btn.jump, "JUMP", "jump", T.paper, T.mute, "#ffffff", T.ink, tb.jump, false);
    keyCap(ctx, L.btn.boost, "BOOST", "bolt", T.yellow, T.yellowDk, "#fff1a8", T.ink, tb.boost, false);
    keyCap(ctx, L.btn.cam, "", "cam", T.plate2, T.ink, T.edge, T.paper, ui.press === "cam", false);
    keyCap(ctx, L.btn.pause, "", "pause", T.plate2, T.ink, T.edge, T.paper, false, false);
    if (L.fs && ui.fsShown) keyCap(ctx, L.fs, "", "fs", T.plate2, T.ink, T.edge, ui.fsOn ? T.yellow : T.paper, false, false);
  }

  /* ---------------- world-anchored tags ---------------- */
  const P0 = { x: 0, y: 0 };
  function toUI(L, x, y, z) {
    render.toScreen(x, y, z, P0);
    P0.x /= (L.u || 1); P0.y /= (L.u || 1);
    return P0;
  }
  function worldTags(ctx, L, v, ui) {
    const P = L.playU, car = v.playerCar, ball = v.ball, match = v.match;
    ui.youTop = null;
    if (!car || !ball) return;
    /* YOU: over the player's taxi on the first kickoff */
    const intro = ui.kickoffNo === 1 && (match.state === "countdown" || (match.firstDriveT != null && match.firstDriveT < 3.5));
    const cp = toUI(L, car.x, car.y, car.z + 3.4);
    const carSeen = cp.x > P.x && cp.x < P.x + P.w && cp.y > P.y + 8 && cp.y < P.y + P.h + 20;
    if (intro && !car.demo.active && carSeen) {
      const p = cp;
      const bob = ui.rm ? 0 : (Math.floor(v.time * 3) & 1);
      const x = Math.round(m.clamp(p.x, P.x + 14, P.x + P.w - 14)), y = Math.round(Math.max(P.y + 22, p.y)) - bob;
      ui.youTop = y - 14;
      slab(ctx, x - 12, y - 13, 25, 11, T.blue, T.blueLt, T.blueDk);
      tx(ctx, "YOU", x + 0.5, y - 11, T.paper, "center");
      spr.icon(ctx, "tri", x - 2, y - 2, { color: T.blue });
    } else if (!car.demo.active && carSeen && !car.carrying && match.state !== "goal") {
      /* after the intro a small pointer stays: paint jobs and the far end of the
         pitch must never leave you hunting for your own taxi */
      spr.icon(ctx, "tri", Math.round(cp.x) - 2, Math.round(cp.y) - 4, { color: T.blueLt, shadow: T.ink });
    }
    /* carry: how long the ball will stay on the roof */
    if (car.carrying) {
      const p = toUI(L, car.x, car.y, car.z + 4.6);
      const x = Math.round(p.x) - 10, y = Math.round(Math.max(P.y + 20, p.y));
      const left = m.clamp(1 - car.carryT / C.CARRY_MAX_SECONDS, 0, 1);
      fill(ctx, x - 1, y - 1, 22, 5, T.ink);
      fill(ctx, x, y, Math.round(20 * left), 3, left < 0.3 ? T.red : T.green);
    }
    /* off-screen ball: an arrow on the edge of the picture */
    const b = toUI(L, ball.x, ball.y, ball.z);
    const mg = 21;
    if (b.x < P.x + 2 || b.x > P.x + P.w - 2 || b.y < P.y + 2 || b.y > P.y + P.h - 2) {
      /* without a deck the score bug owns the top-left corner */
      const top = L.deck === "none" ? L.safe.t + 42 : mg + 6;
      const low = lessonOf(v, ui) ? 15 : 0;      // above a newcomer's line
      const x = Math.round(m.clamp(b.x, P.x + mg, P.x + P.w - mg)), y = Math.round(m.clamp(b.y, P.y + top, P.y + P.h - mg - low));
      const dx = b.x - x, dy = b.y - y;
      const ic = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? "left" : "right") : (dy < 0 ? "up" : "down");
      slab(ctx, x - 8, y - 8, 17, 17, T.ink, T.steel, null);
      spr.icon(ctx, "ball", x + 0.5, y + 0.5, { color: T.paper, align: "center" });
      const ox = ic === "left" ? -12 : ic === "right" ? 12 : 0, oy = ic === "up" ? -12 : ic === "down" ? 12 : 0;
      spr.icon(ctx, ic, x + 0.5 + ox, y + 0.5 + oy, { color: T.yellow, align: "center", shadow: T.ink });
    }
  }

  /* ---------------- lower third + countdown ---------------- */
  function banner(ctx, L, ui) {
    const b = ui.banner;
    if (!b || b.t <= 0) return;
    const P = L.playU, el = b.total - b.t;
    const inK = ui.rm ? 1 : m.easeOutCubic(m.clamp(el / 0.18, 0, 1));
    const outK = ui.rm ? 1 : m.clamp(b.t / 0.16, 0, 1);
    const cx = P.x + P.w / 2;
    const slide = Math.round((1 - inK) * -P.w + (1 - outK) * P.w);
    ctx.save(); ctx.beginPath(); ctx.rect(P.x, P.y, P.w, P.h); ctx.clip();
    if (b.big) {
      const tm = TEAM[b.team] || TEAM.blue;
      const wT = tw(b.text, "d", 2), pw = wT + 26, ph = 34;
      /* who scored and how fast: on two lines where one would be cut off */
      const subs = !b.sub ? [] : tw(b.sub) + 14 <= P.w - 8 ? [b.sub] : b.sub.split("  ");
      const x = Math.round(cx - pw / 2) + slide, y = P.y + Math.min(Math.round(P.h * 0.63), P.h - 45 - 9 * Math.max(1, subs.length));
      slant(ctx, x + 2, y + 3, pw, ph, T.ink);
      slant(ctx, x, y, pw, ph, tm.c);
      fill(ctx, x + 8, y, pw - 8, 1, tm.lt);
      tx(ctx, b.text, x + pw / 2 + 4, y + 4, T.paper, "center", { font: "d", scale: 2, shadow: tm.dk });
      if (subs.length) {
        let sw = pw;
        for (let i = 0; i < subs.length; i++) sw = Math.max(sw, tw(subs[i]) + 14);
        sw = Math.min(P.w - 8, sw);
        const sx = Math.round(cx - sw / 2) - slide, sh = 2 + 9 * subs.length;
        fill(ctx, sx, y + ph + 2, sw, sh, T.ink);
        for (let i = 0; i < subs.length; i++) tx(ctx, subs[i], sx + sw / 2 + 1, y + ph + 4 + i * 9, T.paper, "center");
      }
      if (b.tag && el > 0.25) {
        const gw = tw(b.tag) + 12;
        slant(ctx, x + pw - gw + 4, y - 9, gw, 12, T.yellow);
        tx(ctx, b.tag, x + pw - gw / 2 + 6, y - 7, T.ink, "center");
      }
    } else {
      const wT = tw(b.text, "d"), pw = wT + 22, ph = 20;
      const x = Math.round(cx - pw / 2) + slide, y = P.y + Math.round(P.h * 0.28);
      slant(ctx, x + 2, y + 2, pw, ph, T.ink);
      slant(ctx, x, y, pw, ph, b.color || T.yellow);
      tx(ctx, b.text, x + pw / 2 + 2, y + 3, T.ink, "center", { font: "d" });
      if (b.sub) {
        const sw = tw(b.sub) + 12;
        fill(ctx, Math.round(cx - sw / 2), y + ph + 2, sw, 11, T.ink);
        tx(ctx, b.sub, cx, y + ph + 4, T.paper, "center");
      }
    }
    ctx.restore();
  }
  function countdown(ctx, L, ui) {
    const n = ui.countdown;
    if (n == null) return;
    const P = L.playU, go = n === "GO!";
    const tt = ui.countT || 0;
    let sc = go ? 3 : 4;
    if (P.w < 130 || P.h < 110) sc--;
    if (!ui.rm && tt < 0.08) sc++;
    let y = P.y + Math.round(P.h * 0.3) - sc * 7;
    /* on a short screen the number would sit on the YOU tag: shrink and lift it */
    if (ui.youTop != null && y + sc * 14 + 1 > ui.youTop) {
      while (sc > 2 && ui.youTop - sc * 14 - 2 < P.y + 2) sc--;
      y = Math.max(P.y + 2, ui.youTop - sc * 14 - 2);
    }
    const x = P.x + P.w / 2 + 1;
    tx(ctx, n, x + sc, y + sc, T.ink, "center", { font: "d", scale: sc });
    tx(ctx, n, x, y, go ? T.green : T.paper, "center", { font: "d", scale: sc, shadow: go ? T.greenDk : T.redDk });
  }
  /* first kickoff: who is who and where to shoot, on a lower third */
  function introCard(ctx, L, v, ui) {
    const match = v.match;
    if (ui.kickoffNo !== 1 || match.state !== "countdown") return;
    const P = L.playU;
    const a = TEAM.blue.name, b = TEAM.orange.name;
    const wa = tw(a) + 10, wb = tw(b) + 10, w = wa + 11 + wb;
    const x = Math.round(P.x + (P.w - w) / 2);
    let y = P.y + Math.round(P.h * 0.66);
    /* never on top of your own taxi: below its back bumper, as far as the picture goes */
    const car = v.playerCar;
    let more = false;
    if (car) {
      const back = toUI(L, car.x - Math.cos(car.heading) * 2.6, car.y - Math.sin(car.heading) * 2.6, 0).y;
      let end = P.y + P.h - 1;
      if (L.deck === "none") end = L.UH - L.safe.b - (x < L.safe.l + 145 ? 16 : 0);      // the boost meter and speed
      if (back > y - 20) y = Math.max(y, Math.min(Math.round(back) + 3, end - 36));
      /* nor on the ball, where the picture is high enough for both */
      const by = v.ball ? Math.round(toUI(L, v.ball.x, v.ball.y, 0).y) + 7 : 0;
      if (by > y && by <= end - 36) y = by;
      more = ui.lesson === 1 && y + 45 <= end;
    }
    drop(ctx, x, y, w, 13);
    fill(ctx, x, y, wa, 13, T.blue); tx(ctx, a, x + 5, y + 3, T.paper, "left", { shadow: T.blueDk });
    fill(ctx, x + wa, y, 11, 13, T.ink); tx(ctx, "v", x + wa + 3, y + 3, T.paper);
    fill(ctx, x + wa + 11, y, wb, 13, T.orange); tx(ctx, b, x + wa + 16, y + 3, T.ink);
    const l1 = ui.skin && ui.skin !== "blue" ? "YOUR TAXI: " + skinOf(ui.skin).name : "YOU ARE BLUE", l2 = "SCORE IN THE ORANGE GOAL";
    const w2 = Math.max(tw(l2) + 12, w);
    const x2 = Math.round(P.x + (P.w - w2) / 2);
    fill(ctx, x2, y + 15, w2, more ? 30 : 21, T.ink);
    fill(ctx, x2, y + 15, w2, 1, T.steel);
    tx(ctx, l1, P.x + P.w / 2, y + 18, T.blueLt, "center");
    tx(ctx, l2, P.x + P.w / 2, y + 27, T.paper, "center");
    if (more) tx(ctx, LESSON[1], P.x + P.w / 2, y + 36, T.yellow, "center");
  }
  /* a newcomer on a phone: one line at the foot of the picture, next to the stick (main counts the steps) */
  const LESSON = [null, "PUSH THE STICK TO DRIVE", "HIT THE BALL", "TAP SHOT BY THE BALL"];
  function lessonOf(v, ui) {
    return v.match.state === "play" && !(ui.banner && ui.banner.t > 0) ? LESSON[ui.lesson || 0] : null;
  }
  function lesson(ctx, L, v, ui) {
    const s = lessonOf(v, ui);
    if (!s) return;
    const P = L.playU, w = tw(s) + 12, x = Math.round(P.x + (P.w - w) / 2), y = P.y + P.h - 15;
    fill(ctx, x, y, w, 13, T.ink);
    fill(ctx, x, y, w, 1, T.steel);
    tx(ctx, s, P.x + P.w / 2, y + 3, T.yellow, "center");
  }
  /* the player's taxi was demolished: say so, and when it is back */
  function wrecked(ctx, L, v, ui) {
    const car = v.playerCar;
    if (!car || !car.demo.active || v.match.state !== "play") return;
    if (ui.banner && ui.banner.t > 0) return;
    const P = L.playU;
    const left = Math.max(1, Math.ceil(Math.max(car.demo.t, car.respawnT)));
    const s1 = "DEMOLISHED", s2 = "BACK IN " + left;
    const w = Math.max(tw(s1, "d") + 22, tw(s2) + 14);
    const x = Math.round(P.x + (P.w - w) / 2), y = P.y + Math.round(P.h * 0.3);
    slant(ctx, x + 2, y + 2, w, 20, T.ink);
    slant(ctx, x, y, w, 20, T.red);
    tx(ctx, s1, P.x + P.w / 2 + 2, y + 3, T.paper, "center", { font: "d", shadow: T.redDk });
    fill(ctx, Math.round(P.x + (P.w - tw(s2) - 12) / 2), y + 22, tw(s2) + 12, 11, T.ink);
    tx(ctx, s2, P.x + P.w / 2, y + 24, T.paper, "center");
  }
  /* a TV remote has arrows, OK and Back only: never tell it to press SHIFT */
  function onTv() {
    const nav = window.navigator;
    return !!nav && /Tizen|SMART-TV|SmartTV|Web0S|NetCast|BRAVIA|AFT[A-Z]|GoogleTV|Android TV/i.test(nav.userAgent || "");
  }
  const HINT_KEYS = [["ARROWS", "DRIVE"], ["SHIFT", "BOOST"], ["SPACE", "JUMP"], ["F", "SHOOT"], ["C", "CARRY"]];
  const HINT_TV = [["ARROWS", "DRIVE"], ["OK", "SHOOT"], ["HOLD OK", "BOOST"], ["BACK", "PAUSE"]];
  function keyHints(ctx, L, v, ui) {
    const match = v.match;
    if (L.touch || match.firstDriveT == null || match.firstDriveT >= 8 || ui.kickoffNo !== 1) return;
    if ((ui.banner && ui.banner.t > 0) || ui.countdown != null) return;
    const P = L.playU;
    const rows = onTv() ? HINT_TV : HINT_KEYS;
    let w = 0;
    for (let i = 0; i < rows.length; i++) w += tw(rows[i][0]) + 6 + tw(rows[i][1]) + 10;
    w -= 4;
    if (w > P.w - 8) return;
    let x = Math.round(P.x + (P.w - w) / 2);
    /* top of the picture: the taxi lives in the lower half */
    const y = P.y + L.safe.t + 16 + 10 + 7;
    fill(ctx, x - 5, y - 3, w + 10, 15, T.ink);
    for (let i = 0; i < rows.length; i++) {
      const kw = tw(rows[i][0]) + 5;
      slab(ctx, x, y - 1, kw, 11, T.paper, null, T.mute);
      tx(ctx, rows[i][0], x + 3, y + 1, T.ink);
      tx(ctx, rows[i][1], x + kw + 3, y + 1, T.paper);
      x += kw + 3 + tw(rows[i][1]) + 8;
    }
  }

  /* ---------------- HUD (in-match) ---------------- */
  function hud(ctx, v, ui) {
    const L = layoutOf(v), match = v.match, car = v.playerCar;
    const P = L.playU;
    if (L.deck !== "none") drawDeck(ctx, L, v, ui);
    worldTags(ctx, L, v, ui);
    if (L.deck === "sides" && L.scoreBox) {
      bugStack(ctx, L.scoreBox, match, ui, v.time);
      if (match.overtime) tx(ctx, "GOLDEN GOAL", P.x + P.w / 2, P.y + 4, T.yellow, "center", { shadow: T.ink });
    } else if (L.deck === "bottom" && L.scoreBox) {
      const r = L.scoreBox;
      /* the sound button joins the full-screen one on the pause sheet: keep the bug clear of both */
      const cb = L.fs && ui.fsShown ? cornerBox(L, ui) : null;
      let room = cb ? Math.max(40, cb.x - 3 - r.x) : r.w;
      /* ten goals or more: the wider score takes the whole strip, or its left end was cut off */
      if (75 + scoreW(match.score.blue) + scoreW(match.score.orange) > room + 4) room = r.w;
      bugRow(ctx, r.x, r.y + Math.max(0, Math.floor((r.h - 16) / 2)), match, ui, v.time, Math.min(r.w, room));
      if (match.overtime) tx(ctx, "GOLDEN GOAL", P.x + P.w / 2, P.y + 4, T.yellow, "center", { shadow: T.ink });
    } else {
      const b = bugRow(ctx, L.safe.l, L.safe.t, match, ui, v.time, 0);
      /* who is who, under the bug */
      const dn = C.AI_DIFFICULTIES[ui.difficulty || 0];
      fill(ctx, b.x, b.y + b.h, 23, 10, T.ink);
      tx(ctx, "YOU", b.x + 3, b.y + b.h + 1, T.blueLt);
      fill(ctx, b.x + b.w - tw(dn) - 6, b.y + b.h, tw(dn) + 6, 10, T.ink);
      tx(ctx, dn, b.x + b.w - 3, b.y + b.h + 1, T.orangeLt, "right");
      if (match.overtime) {
        slant(ctx, b.x + b.w + 3, b.y + 2, tw("GOLDEN GOAL") + 12, 12, T.yellow);
        tx(ctx, "GOLDEN GOAL", b.x + b.w + 10, b.y + 4, T.ink);
      }
    }
    if (L.gauge) boostMeter(ctx, L.gauge, car, ui, v.time);
    else if (car) {
      const gw = 92, gx = L.safe.l, gy = L.UH - L.safe.b - 13;
      boostMeter(ctx, { x: gx, y: gy, w: gw, h: 13 }, car, ui, v.time);
      const kmh = Math.round(Math.hypot(car.vx, car.vy) * 3.6);
      tx(ctx, kmh + " KM/H", gx + gw + 5, gy + 3, T.paper, "left", { shadow: T.ink });
      if (v.cam && v.cam.mode) {
        const cs = v.cam.mode + " CAM", cw = tw(cs) + 8;
        fill(ctx, L.UW - L.safe.r - cw, gy, cw, 13, T.ink);
        tx(ctx, cs, L.UW - L.safe.r - 4, gy + 3, T.dim, "right");
      }
    }
    if (L.deck === "none" && L.btn.pause) {
      /* a visible way to pause with a mouse; keyboard and remote use P / Back */
      const r = L.btn.pause;
      ui._hit.add(r.x, r.y, r.w, r.h, "pause", { id: "pause", noFocus: true });
      slab(ctx, r.x, r.y, r.w, r.h, T.ink, T.steel, null);
      spr.icon(ctx, "pause", r.x + r.w / 2, r.y + r.h / 2, { color: T.paper, align: "center" });
      if (ui.muted) spr.icon(ctx, "spkOff", r.x - 6, r.y + r.h / 2, { color: T.dim, align: "center", shadow: T.ink });
    }
    introCard(ctx, L, v, ui);
    keyHints(ctx, L, v, ui);
    lesson(ctx, L, v, ui);
    wrecked(ctx, L, v, ui);
    banner(ctx, L, ui);
    countdown(ctx, L, ui);
  }

  /* ---------------- title ---------------- */
  function wordmark(ctx, x, y) {
    const o3 = { font: "d", scale: 2, slant: 3 };
    tx(ctx, "RICKSY", x + 4, y + 4, T.ink, "left", o3);
    tx(ctx, "RICKSY", x + 2, y + 2, T.redDk, "left", o3);
    tx(ctx, "RICKSY", x, y, T.yellow, "left", o3);
    const w1 = tw("RICKSY", "d", 2) + 6;
    /* taxi checker */
    for (let i = 0; i * 4 < w1 - 2; i++) {
      fill(ctx, x + i * 4, y + 32, 4, 2, i & 1 ? T.ink : T.yellow);
      fill(ctx, x + i * 4, y + 34, 4, 2, i & 1 ? T.yellow : T.ink);
    }
    const y2 = y + 39;
    tx(ctx, "TAXI", x + 4, y2 + 4, T.ink, "left", o3);
    tx(ctx, "TAXI", x + 2, y2 + 2, T.redDk, "left", o3);
    tx(ctx, "TAXI", x, y2, T.paper, "left", o3);
    const w2 = tw("TAXI", "d", 2) + 10;
    const bw = Math.max(46, w1 - w2 - 2);
    slant(ctx, x + w2 + 2, y2 + 10, bw, 14, T.ink);
    slant(ctx, x + w2, y2 + 8, bw, 14, T.red);
    tx(ctx, "LEAGUE", x + w2 + bw / 2 + 2, y2 + 11, T.paper, "center", { shadow: T.redDk });
    return { w: w1 + 4, h: 72 };
  }
  function ticker(ctx, L, v, ui, x, w, y) {
    const st = ui.stats || {};
    let s = "KASI CAR SOCCER - 5 MINUTE DERBY   +++   " + TEAM.blue.name + " v " + TEAM.orange.name;
    if (st.played) {
      s += "   +++   YOUR RECORD: PLAYED " + st.played + "  WON " + (st.wins || 0) +
        "  DRAWN " + (st.draws || 0) + "  LOST " + (st.losses || 0) + "  GOALS " + (st.goals || 0);
      if (st.form) s += "   +++   FORM " + st.form;
    } else s += "   +++   FIRST TO THE BALL, MOST GOALS WINS";
    s += "   +++   ";
    fill(ctx, x, y, w, 11, T.ink);
    fill(ctx, x, y, w, 1, T.steel);
    const lw = tw("LIVE") + 9;
    ctx.save(); ctx.beginPath(); ctx.rect(x + lw + 2, y, w - lw - 2, 11); ctx.clip();
    const sw = tw(s) + 1;
    const off = ui.rm ? 0 : Math.floor(v.time * 22) % sw;
    tx(ctx, s, x + lw + 5 - off, y + 3, T.paper);
    if (sw - off < w) tx(ctx, s, x + lw + 5 - off + sw, y + 3, T.paper);
    ctx.restore();
    fill(ctx, x, y, lw, 11, T.red);
    tx(ctx, "LIVE", x + 5, y + 3, T.paper);
  }
  function homeButton(ctx, L, ui, hit, r) {
    if (!L.home || L.home.x !== r.x || L.home.y !== r.y || L.home.w !== r.w || L.home.h !== r.h) {
      L.home = r; L.domDirty = true;
    }
    button(ctx, hit, ui, r.x, r.y, r.w, r.h, "IMIDLALO", "home", { icon: "left" });
  }
  function title(ctx, v, ui, hit) {
    const L = layoutOf(v), W = L.UW, H = L.UH, sf = L.safe;
    const portrait = H > W * 1.1;
    const bh = pressH(L), ph = bh + 6;
    if (portrait) {
      const cw = Math.min(W - sf.l - sf.r - 4, 176);
      const x = Math.round((W - cw) / 2);
      /* shade bands top and bottom: stepped, no gradients */
      const cb = cornerBox(L, ui), nameY = Math.max(sf.t + 30, cb.y + cb.h + 2);
      const topH = nameY + 78;
      shade(ctx, 0, 0, W, topH, 0.62); shade(ctx, 0, topH, W, 4, 0.4); shade(ctx, 0, topH + 4, W, 4, 0.2);
      const botH = ph + 3 + (bh + 3) * 3 + 13 + sf.b + 10;
      shade(ctx, 0, H - botH, W, botH, 0.66); shade(ctx, 0, H - botH - 4, W, 4, 0.4); shade(ctx, 0, H - botH - 8, W, 4, 0.2);
      const wmW = tw("RICKSY", "d", 2) + 10;
      wordmark(ctx, Math.round((W - wmW) / 2), nameY);
      let y = H - sf.b - 13 - (bh + 3) * 3 - ph - 3;
      button(ctx, hit, ui, x, y, cw, ph, "PLAY MATCH", "playMatch", { primary: true, big: true });
      y += ph + 3;
      const half = Math.floor((cw - 3) / 2);
      button(ctx, hit, ui, x, y, half, bh, "FREE PLAY", "freePlay");
      button(ctx, hit, ui, x + half + 3, y, cw - half - 3, bh, "MY TAXI", "garage");
      y += bh + 3;
      button(ctx, hit, ui, x, y, half, bh, "CONTROLS", "controls");
      button(ctx, hit, ui, x + half + 3, y, cw - half - 3, bh, "SETTINGS", "settings");
      y += bh + 3;
      homeButton(ctx, L, ui, hit, { x: x, y: y, w: cw, h: bh });
      ticker(ctx, L, v, ui, 0, W, H - sf.b - 10);
    } else {
      const cw = Math.max(168, Math.min(208, Math.round(W * 0.46)));
      const x = sf.l + 2;
      /* a dark wipe behind the menu column, leaning like a broadcast panel */
      const pw = x + cw + 14;
      ctx.globalAlpha = 0.7; ctx.fillStyle = T.ink;
      for (let r = 0; r < H; r += 4) ctx.fillRect(0, r, pw + ((H - r) >> 3), 4);
      ctx.globalAlpha = 0.35;
      for (let r = 0; r < H; r += 4) ctx.fillRect(pw + ((H - r) >> 3), r, 6, 4);
      ctx.globalAlpha = 1;
      /* a sideways phone with both browser bars showing is too short for the big name:
         then it goes on one line, so that no button drops off the bottom */
      const short = H - sf.b - 2 - bh - 3 - ph < sf.t + 2 + 76;
      if (short) {
        const scale = tw("RICKSY TAXI", "d", 2) <= cw ? 2 : 1, o = { font: "d", scale: scale, slant: 3 };
        tx(ctx, "RICKSY TAXI", x + 1 + scale, sf.t + 3 + scale, T.redDk, "left", o);
        tx(ctx, "RICKSY TAXI", x + 1, sf.t + 3, T.yellow, "left", o);
      } else wordmark(ctx, x, sf.t + 2);
      const tick = H >= 190;
      const third = Math.floor((cw - 6) / 3);
      let y = H - sf.b - (tick ? 15 : 2) - bh - 3 - ph;
      if (!short) y = Math.max(y, sf.t + 2 + 76);
      button(ctx, hit, ui, x, y, cw, ph, "PLAY MATCH", "playMatch", { primary: true, big: true });
      y += ph + 3;
      button(ctx, hit, ui, x, y, third, bh, "FREE PLAY", "freePlay");
      button(ctx, hit, ui, x + third + 3, y, third, bh, "CONTROLS", "controls");
      button(ctx, hit, ui, x + (third + 3) * 2, y, cw - (third + 3) * 2, bh, "SETTINGS", "settings");
      if (tick) ticker(ctx, L, v, ui, sf.l, W - sf.l - sf.r, H - sf.b - 11);
      const hw = 66;
      const hy = H - sf.b - (tick ? 15 : 0) - bh;
      /* sideways there is no room for a fourth button in the column: it sits over IMIDLALO */
      button(ctx, hit, ui, W - sf.r - hw, hy - bh - 3, hw, bh, "MY TAXI", "garage");
      homeButton(ctx, L, ui, hit, { x: W - sf.r - hw, y: hy, w: hw, h: bh });
    }
    cornerButtons(ctx, L, ui, hit, true);
  }

  /* ---------------- sheets ---------------- */
  /* where a card of this size ends up (it may get narrower beside the corner buttons) */
  function place(L, wWant, hWant) {
    const W = L.UW, H = L.UH, sf = L.safe;
    let w = Math.min(wWant, W - sf.l - sf.r - 2);
    const h = Math.min(hWant, H - sf.t - sf.b);
    let x = Math.round((W - w) / 2), y = Math.max(sf.t, Math.round((H - h) / 2));
    /* keep clear of the sound / full-screen buttons in the top right */
    const cb = cornerBox(L, NOW);
    if (x + w > cb.x - 3 && y < cb.y + cb.h + 3) {
      if (cb.y + cb.h + 3 + h <= H - sf.b) y = cb.y + cb.h + 3;
      else { w = Math.min(w, cb.x - 3 - sf.l - 1); x = Math.max(sf.l + 1, Math.min(x, cb.x - 3 - w)); }
    }
    return { x: x, y: y, w: w, h: h };
  }
  /* the height a card may have and still keep its full width under the corner buttons */
  function below(L) {
    const cb = cornerBox(L, NOW);
    return L.UH - L.safe.b - (cb.y + cb.h + 3);
  }
  function sheet(ctx, L, wWant, hWant, name) {
    shade(ctx, 0, 0, L.UW, L.UH, 0.6);
    const p = place(L, wWant, hWant), x = p.x, y = p.y, w = p.w, h = p.h;
    ctx.globalAlpha = 0.6; fill(ctx, x + 2, y + 3, w, h, T.ink); ctx.globalAlpha = 1;
    fill(ctx, x, y, w, h, T.plate);
    frame(ctx, x, y, w, h, T.edge);
    /* header: red tab with the sheet's name, like a caption strip */
    fill(ctx, x + 1, y + 1, w - 2, 15, T.ink);
    const nw = tw(name, "d") + 16;
    slant(ctx, x + 1, y + 1, nw, 15, T.red);
    tx(ctx, name, x + 8, y + 2, T.paper, "left", { font: "d", shadow: T.redDk });
    /* the little lamps, as many as the name leaves room for */
    for (let i = 0; i < 5; i++) { const lx = x + w - 8 - i * 5; if (lx >= x + nw + 6) fill(ctx, lx, y + 6, 3, 5, i & 1 ? T.yellow : T.steel); }
    return { x: x, y: y, w: w, h: h, cx: x + 5, cy: y + 20, cw: w - 10 };
  }

  function setup(ctx, v, ui, hit) {
    const L = layoutOf(v), bh = pressH(L);
    const ch = Math.max(bh, 22);      // two lines of lettering need 22, even with a mouse
    const tall = L.UH - L.safe.t - L.safe.b;
    const full = function (rows) { return 20 + 15 + 4 + 9 + rows * (bh + 3) + 2 + 9 + ch + 3 + 4 + bh + 8; };
    const bare = function (rows) { return 20 + rows * (bh + 3) + (ch + 3) + bh + 3; };
    let wide = L.UW - L.safe.l - L.safe.r >= 250;
    /* four in a row need 239 or RELAXED runs out of its button: then two and two */
    if (wide && place(L, 264, full(1) > tall ? bare(1) : full(1)).w < 239) wide = false;
    const rowsD = wide ? 1 : 2;
    const hFull = full(rowsD);
    /* too short for it all (sideways, both browser bars showing): the buttons only */
    const noTeams = !wide && hFull > tall && hFull - 17 <= tall;      // all but the two team names
    const short = hFull > tall && !noTeams;
    const s = sheet(ctx, L, wide ? 264 : 178, short ? bare(rowsD) : noTeams ? hFull - 17 : hFull, "MATCH SETUP");
    let y = s.cy;
    if (!short && !noTeams) {
    /* tonight's fixture */
    const halfW = Math.floor((s.cw - 13) / 2);
    fill(ctx, s.cx, y, halfW, 13, T.blue); fill(ctx, s.cx, y, halfW, 1, T.blueLt);
    tx(ctx, TEAM.blue.name, s.cx + halfW / 2, y + 3, T.paper, "center", { shadow: T.blueDk });
    tx(ctx, "v", s.cx + halfW + 4, y + 3, T.paper);
    fill(ctx, s.cx + halfW + 13, y, s.cw - halfW - 13, 13, T.orange); fill(ctx, s.cx + halfW + 13, y, s.cw - halfW - 13, 1, T.orangeLt);
    tx(ctx, TEAM.orange.name, s.cx + halfW + 13 + (s.cw - halfW - 13) / 2, y + 3, T.ink, "center");
    y += 13 + 4;
    }
    if (!short) {
    tx(ctx, "OPPONENT", s.cx + 1, y, T.dim);
    tx(ctx, ui.skin && ui.skin !== "blue" ? "YOU: " + skinOf(ui.skin).name : "YOU ARE BLUE", s.cx + s.cw - 1, y, T.blueLt, "right");
    y += 9;
    }
    const per = wide ? 4 : 2, dw = Math.floor((s.cw - (per - 1) * 3) / per);
    for (let i = 0; i < 4; i++) {
      const cx = s.cx + (i % per) * (dw + 3), cy = y + Math.floor(i / per) * (bh + 3);
      button(ctx, hit, ui, cx, cy, dw, bh, C.AI_DIFFICULTIES[i], "diff:" + i, { sel: ui.difficulty === i });
    }
    y += rowsD * (bh + 3);
    if (!short) { y += 2; tx(ctx, "CONTROL STYLE", s.cx + 1, y, T.dim); y += 9; }
    const cw2 = Math.floor((s.cw - 3) / 2);
    button(ctx, hit, ui, s.cx, y, cw2, ch, "ASSISTED", "assisted", { sel: !!ui.assisted, sub: "EASY" });
    button(ctx, hit, ui, s.cx + cw2 + 3, y, s.cw - cw2 - 3, ch, "CLASSIC", "classic", { sel: !ui.assisted, sub: "PRO" });
    y += ch + 3 + (short ? 0 : 4);
    const bw = Math.floor(s.cw * 0.32);
    button(ctx, hit, ui, s.cx, y, bw, bh, "BACK", "arenaBack", { icon: "left" });
    button(ctx, hit, ui, s.cx + bw + 3, y, s.cw - bw - 3, bh, "KICK OFF", "kickoff", { primary: true, big: bh >= 18 });
  }

  /* ---------------- grounds ---------------- */
  function arenaPick(ctx, v, ui, hit) {
    const L = layoutOf(v), bh = pressH(L), list = C.ARENAS;
    const room = L.UW - L.safe.l - L.safe.r - 2;
    const per = room >= 300 ? 4 : 2, rows = Math.ceil(list.length / per);
    const wWant = per === 4 ? Math.min(372, room) : Math.min(186, room);
    const spare = L.UH - L.safe.t - L.safe.b - 20 - bh - 4 - 8;
    const chMax = Math.floor((spare - (rows - 1) * 3) / rows);
    const cwGuess = Math.floor((wWant - 10 - (per - 1) * 3) / per);
    const ch = Math.max(34, Math.min(chMax, Math.round((cwGuess - 4) * 0.62) + 22));
    const s = sheet(ctx, L, wWant, 20 + rows * (ch + 3) + 1 + bh + 8, "PICK A GROUND");
    const cw = Math.floor((s.cw - (per - 1) * 3) / per);
    for (let i = 0; i < list.length; i++) {
      const a = list[i], id = "arena:" + a.id;
      const x = s.cx + (i % per) * (cw + 3), y = s.cy + Math.floor(i / per) * (ch + 3);
      hit.add(x, y, cw, ch, id, { id: id });
      const on = ui.arena === a.id, foc = ui.focus === id;
      drop(ctx, x, y, cw, ch);
      slab(ctx, x, y, cw, ch, on ? T.ink : T.plate2, T.edge, T.ink);
      const twd = cw - 4, thh = Math.max(12, ch - (ch >= 44 ? 22 : 13));
      const th = RTL.arenas ? RTL.arenas.thumb(a.id, twd, thh) : null;
      if (th) ctx.drawImage(th, x + 2, y + 2);
      const ty = y + 2 + thh + 1;
      if (on) fill(ctx, x + 2, ty, cw - 4, 9, T.yellow);
      tx(ctx, a.name, x + cw / 2, ty + 1, on ? T.ink : T.paper, "center");
      if (ch >= 44) tx(ctx, a.tag, x + cw / 2, ty + 10, on ? T.yellow : T.dim, "center");
      if (on) frame(ctx, x, y, cw, ch, T.yellow);
      if (foc) frame(ctx, x - 1, y - 1, cw + 2, ch + 2, T.paper);
    }
    const by = s.cy + rows * (ch + 3) + 1, bw = Math.floor(s.cw * 0.32);
    button(ctx, hit, ui, s.cx, by, bw, bh, "BACK", "menu", { icon: "left" });
    button(ctx, hit, ui, s.cx + bw + 3, by, s.cw - bw - 3, bh, "NEXT", "arenaNext", { primary: true, big: bh >= 18 });
  }

  /* ---------------- MY TAXI ---------------- */
  function skinOf(id) {
    for (let i = 0; i < C.SKINS.length; i++) if (C.SKINS[i].id === id) return C.SKINS[i];
    return C.SKINS[0];
  }
  /* a taxi of one paint job, standing on (cx, cy), about w UI px long */
  function taxiAt(ctx, L, id, cx, cy, w, angle) {
    let k = w * (L.u || 1) / 4.9, z = 1;
    while (k > 16) { k /= 2; z *= 2; }        // bigger than the sprites are baked: whole-number pixels, doubled
    const sp = RTL.art.taxi("blue", k, 0.8, angle, id);
    if (!sp || !sp.cv) return;
    const s = z / (L.u || 1);
    ctx.drawImage(sp.cv, sp.sx, sp.sy, sp.w, sp.h, cx - sp.ax * s, cy - sp.ay * s, sp.w * s, sp.h * s);
  }
  function padlock(ctx, x, y) {
    fill(ctx, x + 1, y, 5, 1, T.paper); fill(ctx, x + 1, y + 1, 1, 3, T.paper); fill(ctx, x + 5, y + 1, 1, 3, T.paper);
    fill(ctx, x, y + 3, 7, 5, T.yellow); fill(ctx, x + 3, y + 5, 1, 2, T.ink);
  }
  function garage(ctx, v, ui, hit) {
    const L = layoutOf(v), bh = pressH(L), list = C.SKINS;
    const room = L.UW - L.safe.l - L.safe.r - 2;
    const tall = L.UH - L.safe.t - L.safe.b;
    /* a small sideways phone: too short for one column, so the taxi stands beside a 3 x 3 paint shop */
    const snug = room < 300 && room >= 240 && tall < 20 + 36 + 22 + 3 * (Math.max(bh, 30) + 3) + 3 + bh + 8;
    const two = room >= 300 || snug;
    const per = two && !snug ? 5 : 3, rows = Math.ceil(list.length / per);
    const ch = snug ? Math.max(bh, Math.floor((tall - 20 - bh - 11) / rows) - 3) : two ? Math.max(bh, Math.min(38, Math.floor((tall - 20 - bh - 16) / rows))) : Math.max(bh, 30);
    const big = two ? 0 : Math.max(36, Math.min(80, tall - 20 - 24 - rows * (ch + 3) - bh - 18));
    const hWant = two ? 20 + Math.max(rows * (ch + 3) + bh + 3, 96) + 8 : 20 + big + 22 + rows * (ch + 3) + 3 + bh + 8;
    const s = sheet(ctx, L, two ? Math.min(360, room) : Math.min(186, room), hWant, "MY TAXI");
    const shown = skinOf(ui.preview || ui.skin), st = events.paintProgress(shown, ui.stats);
    /* the one being looked at, turning on its stand */
    const lw = two ? 104 : s.cw, ph = two ? Math.max(44, s.h - 20 - 22 - 8) : big;
    fill(ctx, s.cx, s.cy, lw, ph, T.ink);
    fill(ctx, s.cx, s.cy + ph - Math.round(ph * 0.34), lw, Math.round(ph * 0.34), T.plate2);
    frame(ctx, s.cx, s.cy, lw, ph, T.edge);
    ctx.globalAlpha = 0.45; disc(ctx, s.cx + lw / 2, s.cy + ph * 0.7, Math.round(Math.min(lw, ph * 2) * 0.2), T.ink); ctx.globalAlpha = 1;
    ctx.save(); ctx.beginPath(); ctx.rect(s.cx + 1, s.cy + 1, lw - 2, ph - 2); ctx.clip();
    taxiAt(ctx, L, shown.id, s.cx + lw / 2, s.cy + ph * 0.7, Math.min(lw * 0.62, ph * 1.05), ui.rm ? 0.6 : (v.time || 0) * 1.1);
    ctx.restore();
    let y = s.cy + ph + 3;
    tx(ctx, shown.name, s.cx + lw / 2, y, T.yellow, "center");
    const note = ui.skin === shown.id ? "ON YOUR TAXI" : st.open ? "TAP TO WEAR IT" : st.text;
    tx(ctx, note, s.cx + lw / 2, y + 9, st.open ? T.green : T.paper, "center");
    if (!st.open) tx(ctx, st.have + "/" + st.need, s.cx + lw - 2, s.cy + 3, T.paper, "right");
    /* the paint shop */
    const gx = two ? s.cx + lw + 5 : s.cx, gw = two ? s.cw - lw - 5 : s.cw, gy = two ? s.cy : y + 20;
    const cw = Math.floor((gw - (per - 1) * 3) / per);
    for (let i = 0; i < list.length; i++) {
      const k = list[i], id = "skin:" + k.id, open = events.paintProgress(k, ui.stats).open;
      const x = gx + (i % per) * (cw + 3), cy = gy + Math.floor(i / per) * (ch + 3);
      hit.add(x, cy, cw, ch, id, { id: id });
      const worn = ui.skin === k.id, foc = ui.focus === id;
      drop(ctx, x, cy, cw, ch);
      slab(ctx, x, cy, cw, ch, shown.id === k.id ? T.edge : T.plate2, T.edge, T.ink);
      ctx.globalAlpha = open ? 1 : 0.45;
      taxiAt(ctx, L, k.id, x + cw / 2, cy + ch * 0.72, Math.min(cw - 8, ch * 1.15), 0.55);
      ctx.globalAlpha = 1;
      if (!open) padlock(ctx, x + cw - 10, cy + 3);
      if (worn) { frame(ctx, x, cy, cw, ch, T.yellow); fill(ctx, x + 2, cy + 2, 4, 4, T.yellow); }
      if (foc) frame(ctx, x - 1, cy - 1, cw + 2, ch + 2, T.paper);
    }
    button(ctx, hit, ui, gx, gy + rows * (ch + 3), Math.min(gw, 90), bh, "BACK", "menu", { icon: "left" });
  }

  function settings(ctx, v, ui, hit) {
    const L = layoutOf(v), bh = pressH(L);
    const two = L.UH - L.safe.t - L.safe.b < 20 + 4 * (bh + 3) + bh + 12 && L.UW >= 260;
    const rows = two ? 2 : 4;
    const s = sheet(ctx, L, two ? 270 : 178, 20 + rows * (bh + 3) + 4 + bh + 8, "SETTINGS");
    const items = [
      ["SOUND", "toggleSound", ui.muted ? "OFF" : "ON", !ui.muted],
      ["BALL GUIDES", "toggleGuides", ui.guides ? "ON" : "OFF", !!ui.guides],
      ["CAMERA", "cycleCam", ui.defaultCam || "CAR", null],
      ["TOUCH PADS", "toggleTouch", ui.forceTouch ? "ON" : "AUTO", ui.forceTouch ? true : null],
    ];
    const per = two ? 2 : 1, cw = Math.floor((s.cw - (per - 1) * 3) / per);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      button(ctx, hit, ui, s.cx + (i % per) * (cw + 3), s.cy + Math.floor(i / per) * (bh + 3), cw, bh,
        it[0], it[1], { value: it[2], lamp: it[3] });
    }
    button(ctx, hit, ui, s.cx, s.cy + rows * (bh + 3) + 4, Math.min(s.cw, 90), bh, "BACK", "menu", { icon: "left" });
  }

  const HELP_TOUCH = [["STICK", "DRIVE WHERE YOU PUSH"], ["BOOST", "HOLD TO GO FASTER"],
    ["JUMP", "HOP. TWICE TO FLIP"], ["SHOT", "KICK THE BALL"], ["CARRY", "HOLD: BALL ON ROOF"]];
  const HELP_KEYS = [["ARROWS / WASD", "DRIVE"], ["SHIFT", "BOOST"], ["SPACE", "JUMP. TWICE TO FLIP"],
    ["F", "SHOOT"], ["C", "HOLD: CARRY THE BALL"], ["B", "SWITCH CAMERA"], ["P", "PAUSE"], ["M", "SOUND ON / OFF"],
    ["TV: OK", "SHOOT. HOLD TO BOOST"], ["TV: BACK", "PAUSE"]];
  const HELP_TV = [["ARROWS", "DRIVE"], ["OK", "SHOOT"], ["HOLD OK", "BOOST"], ["BACK", "PAUSE"]];
  function controls(ctx, v, ui, hit) {
    const L = layoutOf(v), bh = pressH(L);
    const rows = L.touch ? HELP_TOUCH : onTv() ? HELP_TV : HELP_KEYS;
    const wWant = L.UW >= 260 ? 250 : 178;
    const goal = "PUT THE BALL IN THE ORANGE GOAL. MOST GOALS IN 5 MINUTES WINS.";
    let kw = 0;
    for (let i = 0; i < rows.length; i++) kw = Math.max(kw, tw(rows[i][0]) + 6);
    /* wrap to the width the card really gets; what does not fit on one line goes on two */
    let lines, says, rh, hWant;
    const fit = function (w) {
      let n = 0;
      lines = wrap(goal, w - 12); says = [];
      for (let i = 0; i < rows.length; i++) { says.push(wrap(rows[i][1], w - 10 - kw - 6)); n += says[i].length - 1; }
      const rest = 20 + lines.length * 9 + 4 + n * 9 + 4 + bh + 8;
      rh = L.UH - L.safe.t - L.safe.b >= rest + rows.length * 11 ? 11 : 9;
      hWant = rest + rows.length * rh;
    };
    const w0 = Math.min(wWant, L.UW - L.safe.l - L.safe.r - 2);
    fit(w0);
    const w1 = place(L, wWant, hWant).w;
    if (w1 < w0) fit(w1);
    /* no room under the lines for BACK (sideways, both browser bars showing): it goes beside them */
    const beside = L.touch && hWant > L.UH - L.safe.t - L.safe.b && w1 >= 240;
    if (beside) hWant -= bh + 7;
    const s = sheet(ctx, L, wWant, hWant, "HOW TO PLAY");
    let y = s.cy;
    for (let i = 0; i < lines.length; i++) { tx(ctx, lines[i], s.cx + 1, y, T.yellow); y += 9; }
    y += 4;
    for (let i = 0; i < rows.length; i++) {
      fill(ctx, s.cx, y - 1, kw, 9, T.paper);
      if (rh >= 11) fill(ctx, s.cx, y + 8, kw, 1, T.mute);
      tx(ctx, rows[i][0], s.cx + kw / 2 + 0.5, y, T.ink, "center");
      for (let j = 0; j < says[i].length; j++) tx(ctx, says[i][j], s.cx + kw + 5, y + j * 9, T.paper);
      y += rh + (says[i].length - 1) * 9;
    }
    button(ctx, hit, ui, beside ? s.cx + s.cw - 84 : s.cx, s.y + s.h - bh - 5, beside ? 84 : Math.min(s.cw, 90), bh, "BACK", "menu", { icon: "left" });
  }

  function paused(ctx, v, ui, hit) {
    const L = layoutOf(v), bh = pressH(L);
    /* a short sideways phone cannot stack four 44 px buttons: use two columns */
    const two = L.UH - L.safe.t - L.safe.b < 20 + 4 * (bh + 3) + 5 && L.UW >= 260;
    const s = sheet(ctx, L, two ? 250 : 160, two ? 20 + 2 * (bh + 3) + 5 : 20 + 4 * (bh + 3) + 5, "PAUSED");
    let y = s.cy;
    if (two) {
      const cw = Math.floor((s.cw - 3) / 2), x2 = s.cx + cw + 3;
      button(ctx, hit, ui, s.cx, y, cw, bh, "RESUME", "resume", { primary: true });
      button(ctx, hit, ui, x2, y, s.cw - cw - 3, bh, "RESTART", "restartMatch"); y += bh + 3;
      button(ctx, hit, ui, s.cx, y, cw, bh, "SOUND", "toggleSound", { value: ui.muted ? "OFF" : "ON", lamp: !ui.muted });
      button(ctx, hit, ui, x2, y, s.cw - cw - 3, bh, "QUIT", "quit", { icon: "left" });
    } else {
      button(ctx, hit, ui, s.cx, y, s.cw, bh, "RESUME", "resume", { primary: true }); y += bh + 3;
      button(ctx, hit, ui, s.cx, y, s.cw, bh, "RESTART MATCH", "restartMatch"); y += bh + 3;
      button(ctx, hit, ui, s.cx, y, s.cw, bh, "SOUND", "toggleSound", { value: ui.muted ? "OFF" : "ON", lamp: !ui.muted }); y += bh + 3;
      button(ctx, hit, ui, s.cx, y, s.cw, bh, "QUIT TO MENU", "quit", { icon: "left" });
    }
    if (L.fs && ui.fsShown) cornerButtons(ctx, L, ui, hit, false);
  }

  /* ---------------- full time ---------------- */
  function parseStat(line) {
    const mt = /^([A-Z ]+?) ([0-9.]+s?) - ([0-9.]+s?)( KM\/H)?$/.exec(line);
    if (mt) return { label: mt[1] + (mt[4] ? " KM/H" : ""), a: mt[2], b: mt[3] };
    const p = /^POSSESSION (\d+)%$/.exec(line);
    if (p) return { label: "POSSESSION", a: p[1] + "%", b: (100 - (+p[1])) + "%" };
    return null;
  }
  function scoreBlock(ctx, x, y, w, ft, ui, t) {
    const parts = String(ft.score || "0-0").split("-");
    const cx = x + w / 2;
    const tabW = Math.floor((w - 74) / 2);
    fill(ctx, x, y + 6, tabW, 17, T.blue); fill(ctx, x, y + 6, tabW, 1, T.blueLt);
    tx(ctx, tabW > 62 ? TEAM.blue.name : TEAM.blue.code, x + tabW / 2, y + 11, T.paper, "center", { shadow: T.blueDk });
    fill(ctx, x + w - tabW, y + 6, tabW, 17, T.orange); fill(ctx, x + w - tabW, y + 6, tabW, 1, T.orangeLt);
    tx(ctx, tabW > 68 ? TEAM.orange.name : TEAM.orange.code, x + w - tabW / 2, y + 11, T.ink, "center");
    fill(ctx, cx - 37, y, 74, 30, T.ink);
    fill(ctx, cx - 1, y + 13, 3, 3, T.mute);
    /* two figures are twice as wide: at half the size they stay off each other */
    const big = Math.max(parts[0].length, (parts[1] || "0").length) > 1 ? 1 : 2;
    const sl = function (str, at, px) {
      if (t < at) return;
      const punch = !ui.rm && t - at < 0.09;
      const sc = punch ? big + 1 : big;
      tx(ctx, str, px + 1, y + (big === 1 ? 8 : 1) - (punch ? 7 : 0), punch ? T.yellow : T.paper, "center", { font: "d", scale: sc });
    };
    sl(parts[0], 0.45, cx - 19);
    sl(parts[1] || "0", 0.75, cx + 19);
    return 30;
  }
  function verdictStamp(ctx, x, y, w, ft, ui, t) {
    if (t < 1.15) return;
    const col = ft.won === "win" ? T.green : ft.won === "loss" ? T.red : T.yellow;
    const dk = ft.won === "win" ? T.greenDk : ft.won === "loss" ? T.redDk : T.yellowDk;
    const fg = ft.won === "loss" ? T.paper : T.ink;
    const sw = tw(ft.verdict || "", "d") + 22;
    const sx = Math.round(x + (w - sw) / 2);
    const punch = !ui.rm && t - 1.15 < 0.08 ? 2 : 0;
    fill(ctx, sx - punch + 2, y - punch + 2, sw + punch * 2, 22 + punch * 2, T.ink);
    fill(ctx, sx - punch, y - punch, sw + punch * 2, 22 + punch * 2, col);
    frame(ctx, sx + 1 - punch, y + 1 - punch, sw - 2 + punch * 2, 20 + punch * 2, dk);
    tx(ctx, ft.verdict || "", sx + sw / 2 + 1, y + 4, fg, "center", { font: "d" });
  }
  function statTable(ctx, x, y, w, ft, t) {
    let row = 0;
    for (let i = 1; i < ft.lines.length; i++) {
      const st = parseStat(ft.lines[i]);
      if (!st || st.label === "GOALS") continue;
      if (t >= 1.5 + row * 0.09) {
        if (row % 2 === 0) fill(ctx, x, y - 1, w, 9, T.plate2);
        tx(ctx, st.a, x + 4, y, T.blueLt);
        tx(ctx, st.label, x + w / 2, y, T.paper, "center");
        tx(ctx, st.b, x + w - 4, y, T.orangeLt, "right");
      }
      y += 9; row++;
    }
    return y;
  }
  function careerBlock(ctx, x, y, w, ft, ui) {
    const c = ft.career;
    if (!c || !c.played) {
      const says = ft.mode === "free" ? wrap("FREE PLAY - NOT ON YOUR RECORD", w) : [];
      for (let i = 0; i < says.length; i++) tx(ctx, says[i], x + w / 2, y + 2 + i * 9, T.dim, "center");
      return;
    }
    fill(ctx, x, y, w, 1, T.edge);
    tx(ctx, "YOUR RECORD", x + 1, y + 4, T.dim);
    tx(ctx, "W" + c.wins + " D" + c.draws + " L" + c.losses, x + w - 1, y + 4, T.paper, "right");
    /* last five, newest on the right; letters carry the meaning, not colour */
    const form = String(c.form || "");
    tx(ctx, "FORM", x + 1, y + 15, T.dim);
    for (let i = 0; i < form.length; i++) {
      const ch = form[i], fx = x + 28 + i * 10;
      const last = i === form.length - 1;
      fill(ctx, fx, y + 13, 9, 11, ch === "W" ? T.green : ch === "L" ? T.red : T.yellow);
      tx(ctx, ch, fx + 2, y + 15, ch === "L" ? T.paper : T.ink);
      if (last) fill(ctx, fx, y + 25, 9, 1, T.paper);
    }
    tx(ctx, "WON " + c.winRate + "%", x + w - 1, y + 15, T.paper, "right");
  }
  function fulltime(ctx, v, ui, hit) {
    const L = layoutOf(v), bh = pressH(L);
    const ft = ui.fullTime;
    const t = ui.ftT == null ? 99 : ui.ftT;
    const W = L.UW, H = L.UH, sf = L.safe;
    const room = W - sf.l - sf.r, under = below(L);
    if (!ft) {
      /* no result to show: still never a dead end */
      const s0 = sheet(ctx, L, 160, 20 + bh * 2 + 12, "FULL TIME");
      button(ctx, hit, ui, s0.cx, s0.cy, s0.cw, bh, "REMATCH", "rematch", { primary: true });
      button(ctx, hit, ui, s0.cx, s0.cy + bh + 3, s0.cw, bh, "MENU", "menu", { icon: "left" });
      return;
    }
    let nStat = 0;
    for (let i = 1; i < ft.lines.length; i++) { const st = parseStat(ft.lines[i]); if (st && st.label !== "GOALS") nStat++; }
    const won = ft.unlocked || [];
    const head = won.length > 1 ? won.length + " NEW PAINT JOBS IN MY TAXI!" :
      won.length ? "NEW PAINT JOB: " + won[0] + "!" : ft.lines[0] || "";
    let hl = wrap(head, Math.min(178, room - 2) - 14);
    /* one column: the full card, then one with closer lines, then one without the career record */
    const body = 20 + 30 + 22 + hl.length * 9 + nStat * 9 + bh * 2 + 3;
    const two = room >= 300 || (room >= 240 && body + 41 > under);
    if (two) {
      const wWant = Math.min(360, room - 2);
      const high = function (g, end) {
        return Math.max(20 + 30 + g + 22 + g + bh * 2 + 3 + end + 2, 20 + 2 + hl.length * 9 + nStat * 9 + (g > 2 ? 4 + 28 + 6 : 2 + 27 + 2));
      };
      const fit = function (g, end) {      // the top line wraps to the column it gets
        hl = [head];
        const w = place(L, wWant, high(g, end)).w - 10;
        hl = wrap(head, w - Math.floor(w * 0.46) - 8);
        return high(g, end);
      };
      let gap = 5, end = 6, hWant = fit(gap, end);
      if (hWant > under && place(L, wWant, hWant).w < 262) { gap = 2; end = 2; hWant = fit(gap, end); }
      if (hWant > L.UH - sf.t - sf.b) {
        /* shorter still (both browser bars showing): the top line goes into the red strip, the buttons
           side by side, and the career record waits for the title screen */
        const q = sheet(ctx, L, wWant, 20 + 30 + 1 + 22 + 3 + bh + 4, ft.title);
        const qw = Math.floor(q.cw * 0.46), qx = q.cx + qw + 8, qr = q.cw - qw - 8, qy = q.y + q.h - 4 - bh;
        const line = tw(ft.title, "d") + tw(head) + 34 <= q.w ? head : head.replace(" IN MY TAXI", "");
        fill(ctx, q.x + q.w - 32, q.y + 1, 31, 15, T.ink);
        tx(ctx, line, q.x + q.w - 5, q.y + 5, T.yellow, "right");
        verdictStamp(ctx, q.cx, q.cy + scoreBlock(ctx, q.cx, q.cy, qw, ft, ui, t) + 1, qw, ft, ui, t);
        statTable(ctx, qx, q.cy + 1, qr, ft, t);
        button(ctx, hit, ui, q.cx, qy, qw, bh, "REMATCH", "rematch", { primary: true, big: bh >= 18 });
        button(ctx, hit, ui, qx, qy, qr, bh, "MENU", "menu", { icon: "left" });
        if (L.fs && ui.fsShown) cornerButtons(ctx, L, ui, hit, false);
        return;
      }
      const s = sheet(ctx, L, wWant, hWant, ft.title);
      const lw = Math.floor(s.cw * 0.46), rx = s.cx + lw + 8, rw = s.cw - lw - 8;
      let y = s.cy + scoreBlock(ctx, s.cx, s.cy, lw, ft, ui, t) + gap;
      verdictStamp(ctx, s.cx, y, lw, ft, ui, t);
      const by = s.y + s.h - (gap > 2 ? 6 : 4) - bh * 2 - 3;
      button(ctx, hit, ui, s.cx, by, lw, bh, "REMATCH", "rematch", { primary: true, big: bh >= 18 });
      button(ctx, hit, ui, s.cx, by + bh + 3, lw, bh, "MENU", "menu", { icon: "left" });
      for (let i = 0; i < hl.length; i++) tx(ctx, hl[i], rx + rw / 2, s.cy + i * 9, T.yellow, "center");
      y = statTable(ctx, rx, s.cy + 2 + hl.length * 9, rw, ft, t) + (gap > 2 ? 4 : 2);
      careerBlock(ctx, rx, Math.min(y, s.y + s.h - (gap > 2 ? 32 : 28)), rw, ft, ui);
    } else {
      const snug = body + 57 > under, record = body + 41 <= under || !snug;
      const s = sheet(ctx, L, 178, body + (!snug ? 57 : record ? 41 : 12), ft.title);
      let y = s.cy + scoreBlock(ctx, s.cx, s.cy, s.cw, ft, ui, t) + (snug ? 2 : 5);
      verdictStamp(ctx, s.cx, y, s.cw, ft, ui, t);
      y += 22 + (snug ? 3 : 4);
      for (let i = 0; i < hl.length; i++) { tx(ctx, hl[i], s.cx + s.cw / 2, y, T.yellow, "center"); y += 9; }
      y = statTable(ctx, s.cx, y + (snug ? 1 : 3), s.cw, ft, t) + (snug ? 2 : 5);
      if (record) careerBlock(ctx, s.cx, y, s.cw, ft, ui);
      const by = s.y + s.h - (snug ? 4 : 6) - bh * 2 - 3;
      button(ctx, hit, ui, s.cx, by, s.cw, bh, "REMATCH", "rematch", { primary: true, big: bh >= 18 });
      button(ctx, hit, ui, s.cx, by + bh + 3, s.cw, bh, "MENU", "menu", { icon: "left" });
    }
    if (L.fs && ui.fsShown) cornerButtons(ctx, L, ui, hit, false);
  }

  /* ---------------- entry points ---------------- */
  let NOW = {};      // the session state of the menu being drawn
  function drawMenu(ctx, v, ui, hit, which) {
    const scr = which || ui.screen;
    NOW = ui;
    if (ui.screenT == null) ui.screenT = 0;
    /* a card slides up into place instead of popping in (press areas do not move) */
    const k = ui.rm ? 1 : m.clamp(ui.screenT / 0.16, 0, 1);
    const slide = scr !== "menu" && scr !== "boot" && k < 1;
    if (slide) { ctx.save(); ctx.translate(0, Math.round((1 - m.easeOutCubic(k)) * 14)); }
    if (scr === "menu" || scr === "boot") title(ctx, v, ui, hit);
    else if (scr === "arena") { arenaPick(ctx, v, ui, hit); cornerButtons(ctx, layoutOf(v), ui, hit, false); }
    else if (scr === "garage") { garage(ctx, v, ui, hit); cornerButtons(ctx, layoutOf(v), ui, hit, false); }
    else if (scr === "matchSetup") { setup(ctx, v, ui, hit); cornerButtons(ctx, layoutOf(v), ui, hit, false); }
    else if (scr === "settings") { settings(ctx, v, ui, hit); cornerButtons(ctx, layoutOf(v), ui, hit, false); }
    else if (scr === "controls") { controls(ctx, v, ui, hit); cornerButtons(ctx, layoutOf(v), ui, hit, false); }
    else if (scr === "paused") paused(ctx, v, ui, hit);
    else if (scr === "fulltime") fulltime(ctx, v, ui, hit);
    if (slide) ctx.restore();
  }
  function hudEntry(ctx, v, ui, hit) {
    ui._hit = hit || NOHIT;
    if (ui.screenT == null) ui.screenT = 0;
    hud(ctx, v, ui);
  }
  const NOHIT = { add: function () {} };

  /* DOM touch targets: invisible, positioned by main; the canvas draws them */
  function touchOverlay(root, show) {
    let el = root.querySelector("#rtl-touch");
    if (!el) {
      el = document.createElement("div");
      el.id = "rtl-touch";
      el.innerHTML =
        '<div id="rtl-stick" data-stick="1"></div>' +
        '<div class="rtl-btn" data-btn="shoot" id="rtl-b-shoot" role="button" aria-label="Shoot"></div>' +
        '<div class="rtl-btn" data-btn="carry" id="rtl-b-carry" role="button" aria-label="Carry"></div>' +
        '<div class="rtl-btn" data-btn="jump" id="rtl-b-jump" role="button" aria-label="Jump"></div>' +
        '<div class="rtl-btn" data-btn="boost" id="rtl-b-boost" role="button" aria-label="Boost"></div>' +
        '<div class="rtl-btn" data-btn="cam" id="rtl-b-cam" role="button" aria-label="Camera"></div>' +
        '<div class="rtl-btn" data-btn="pause" id="rtl-b-pause" role="button" aria-label="Pause"></div>';
      root.appendChild(el);
    }
    el.style.display = show ? "block" : "none";
    return el;
  }

  return { hud: hudEntry, drawMenu, touchOverlay, banner, countdown, button, pressH, layoutOf, wrap, parseStat };
})(RTL.C, RTL.mathx, RTL.spr, RTL.render, RTL.input, RTL.events);
