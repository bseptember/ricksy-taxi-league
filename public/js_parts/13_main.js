/* ==========================================================================
   RICKSY TAXI LEAGUE — 13_main.js
   Boot, game loop (fixed-dt sim + rAF render), match flow, boost pads,
   effects pool, juice, layout, Back handling, quality governor, save/load.

   The picture is one small pixel buffer scaled up by whole device pixels
   (render.pickSizes); the UI is laid out on a coarser "UI pixel" grid so
   text is the same physical size on a phone, a laptop and a TV.
   ========================================================================== */
"use strict";

RTL.main = (function (C, m, W, sim, ai, events, audio, input, cam, ui, render, art) {
  /* ---------------- persistent (same key; skin and arena were added, old saves load as they are) ---------------- */
  function save() {
    try {
      localStorage.setItem(C.SAVE_KEY, JSON.stringify({
        muted: audio.muted, guides: S.guides, defaultCam: S.defaultCam,
        difficulty: S.difficulty, assisted: S.assisted,
        stats: S.stats, forceTouch: S.forceTouch, skin: S.skin, arena: S.arena,
      }));
    } catch (e) { /* private mode etc. */ }
  }
  function load() {
    try {
      const raw = localStorage.getItem(C.SAVE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      S.guides = !!d.guides;
      S.defaultCam = C.CAMS.indexOf(d.defaultCam) >= 0 ? d.defaultCam : "CAR";
      S.difficulty = m.clamp(d.difficulty | 0, 0, 3);
      S.assisted = d.assisted !== false;
      S.stats = d.stats || S.stats;
      S.forceTouch = !!d.forceTouch;
      S.arena = arenaOf(d.arena).id;
      /* a paint job the record has not earned (or one that no longer exists) falls back */
      S.skin = events.paintOpen(d.skin, S.stats) ? d.skin : "blue";
      if (d.muted) audio.setMuted(true);
    } catch (e) { /* corrupt save = ignore */ }
  }

  /* ---------------- session state ---------------- */
  const S = {
    screen: "boot",         // boot|menu|matchSetup|settings|controls|playing|fulltime
    paused: false,
    guides: true,
    defaultCam: "CAR",
    difficulty: 1,
    assisted: true,
    unlimitedFreeBoost: true,
    forceTouch: false,
    stats: { played: 0, wins: 0, goals: 0, conceded: 0 },
    banner: null,           // {text, sub, tag, t, total, big, color}
    countdown: null,        // '3'|'2'|'1'|'GO!'
    touchMode: false,
    focus: null,            // focused control id
    press: null,            // control id under a held pointer
    focusItems: [],
    lightFlicker: 1,
    screenT: 0,             // seconds on the current screen
    ftT: 0,                 // seconds since full time (result card timeline)
    scoreT: { blue: 9, orange: 9 },   // seconds since each side last scored (score-bug flip)
    kickoffNo: 0,
    rm: false,              // prefers-reduced-motion
    muted: false,
    arena: "kasi",          // the ground (C.ARENAS)
    skin: "blue",           // your paint job (C.SKINS)
    preview: "blue",        // the one being looked at in MY TAXI
    fade: 0,                // seconds left of the fade into a new scene
  };

  function arenaOf(id) {
    for (let i = 0; i < C.ARENAS.length; i++) if (C.ARENAS[i].id === id) return C.ARENAS[i];
    return C.ARENAS[0];
  }
  /* the chosen ground and paint, on screen and under the ball */
  function dress() {
    art.setArena(S.arena);
    art.setPaint(S.skin);
    match.feel = arenaOf(S.arena).feel;
    if (!arenaOf(S.arena).night) S.lightFlicker = 1;
  }

  const match = {
    mode: "match", score: { blue: 0, orange: 0 }, t: C.MATCH_SECONDS,
    state: "countdown", stateT: 0, overtime: false, overtimeGoal: false,
    seed: (Math.random() * 1e9) | 0, kickoffFor: "blue", events: [],
    stats: {},
  };
  const cars = [
    mkCar("P1", "blue"), mkCar("AI", "orange"),
  ];
  function mkCar(id, team) {
    return { id, team, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, heading: 0, angVel: 0,
      boost: C.START_BOOST, boostHeld: false, jumping: false, jumpT: 0, airTime: 0,
      canJump: true, canFlip: true, flip: { active: false, t: 0, dx: 0, dy: 0 },
      carrying: false, carryCd: 0, carryT: 0,
      demo: { active: false, t: 0 }, respawnT: 0, onGround: true, wheelspin: 0 };
  }
  const ball = { x: 34, y: 52.5, z: C.BALL_RADIUS, vx: 0, vy: 0, vz: 0, spin: 0,
    lastTouch: null, guides: [] };

  const camState = { ox: 0, oy: 0, zoom: 1, mode: S.defaultCam, shakeT: 0, shakeAmp: 0, vw: 800, vh: 600 };
  const drawCam = { ox: 0, oy: 0, zoom: 1, rot: -Math.PI / 4, sq: 0.8 };   // camera + recoil, for the renderer
  let pads = W.boostPads();
  let rng = m.rngFrom(match.seed);
  let acc = 0, lastT = 0, timeNow = 0;
  let hitStopT = 0;   // seconds of frozen simulation remaining (impact juice)
  let aiTimer = 0;
  function freshInput() {
    return { throttle: 0, steer: 0, boost: false, jump: false, jumpEdge: false,
      shoot: false, shootEdge: false, carry: false, carryEdge: false,
      brake: false, fly: false };
  }
  const inputs = { P1: freshInput(), AI: freshInput() };

  /* ---------------- juice: everything that is feel, nothing that is rules ---------------- */
  const J = {
    flash: 0, bulge0: 0, bulge1: 0, bulgeT0: 9, bulgeT1: 9, hype: 0, boardsGoal: false,
    ballM: art.ballOrient(), ballSy: 1, attack: 0, you: 0,
    kickX: 0, kickY: 0,
    reach: { t: 0, x: 0, y: 0, r: 0 },   // "this is how close you have to be", after a SHOT or CARRY at air
    car: { P1: { sy: 1, spin: 0, wasGround: true, wasBoost: false, wasCarry: false, wasDemo: false, lastH: 0 },
      AI: { sy: 1, spin: 0, wasGround: true, wasBoost: false, wasCarry: false, wasDemo: false, lastH: 0 } },
    prevBallVz: 0, lightsOutPlayed: false,
  };

  /* ---------------- fx pool (fixed size, no allocation after boot) ---------------- */
  const fx = [];
  for (let i = 0; i < C.FX_POOL + 40; i++) {
    fx.push({ dead: true, kind: "spark", x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, t: 0, c: 0, r: 0, g: 14 });
  }
  let fxNext = 0, fxSeed = 1;
  function frand() { fxSeed = (fxSeed * 1664525 + 1013904223) >>> 0; return fxSeed / 4294967296; }
  function fxCap() { return Q.level > 1 ? fx.length : Q.level === 1 ? 150 : 90; }
  function spawnFx(kind, x, y, z, n, o) {
    if (S.rm && kind !== "boom" && kind !== "ring") n = Math.ceil(n / 3);
    if (Q.level < 2 && n > 2) n = Math.ceil(n * (Q.level === 1 ? 0.6 : 0.35));
    const cap = fxCap();
    for (let i = 0; i < n; i++) {
      const p = fx[fxNext]; fxNext = (fxNext + 1) % cap;
      p.dead = false; p.kind = kind; p.x = x; p.y = y; p.z = z; p.t = 0;
      p.c = (frand() * 6) | 0; p.g = 14; p.r = o && o.r ? o.r : 2.4;
      if (kind === "boom") { p.z = 0.1; p.vx = p.vy = p.vz = 0; p.life = 0.85; continue; }
      if (kind === "ring") { p.z = 0.05; p.vx = p.vy = p.vz = 0; p.life = 0.35; continue; }
      const sp = o && o.speed != null ? o.speed
        : kind === "goalfx" ? 16 : kind === "confetti" ? 7 : kind === "smoke" ? 2.5 : kind === "dust" ? 2.2 : kind === "flame" ? 1.2 : 7;
      const an = frand() * m.TAU, r = Math.sqrt(frand()) * sp;
      p.vx = Math.cos(an) * r + (o && o.vx ? o.vx : 0);
      p.vy = Math.sin(an) * r + (o && o.vy ? o.vy : 0);
      p.vz = kind === "goalfx" ? frand() * 13 + 4 : kind === "confetti" ? frand() * 6 + 3
        : kind === "smoke" ? frand() * 2 + 1 : kind === "dust" ? frand() * 1.5 + 0.4
        : kind === "flame" ? frand() * 1.2 : frand() * 6 + 1.5;
      p.life = kind === "goalfx" ? 2.1 : kind === "confetti" ? 1.9 : kind === "smoke" ? 0.9 + frand() * 0.4
        : kind === "dust" ? 0.4 + frand() * 0.25 : kind === "flame" ? 0.18 + frand() * 0.12 : 0.32 + frand() * 0.3;
      if (kind === "confetti" || kind === "goalfx") p.g = 7;      // paper falls slowly
      if (kind === "smoke") p.g = -1.5;                             // smoke rises
      if (kind === "dust") p.g = 3;
      if (kind === "flame") p.g = 0;
    }
  }
  function stepFx(dt) {
    for (let i = 0; i < fx.length; i++) {
      const p = fx[i];
      if (p.dead) continue;
      p.t += dt;
      if (p.t >= p.life) { p.dead = true; continue; }
      if (p.kind === "boom" || p.kind === "ring") continue;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.z += p.vz * dt; p.vz -= p.g * dt;
      if (p.kind === "confetti" || p.kind === "goalfx" || p.kind === "smoke" || p.kind === "dust") {
        const d = Math.max(0, 1 - 2.2 * dt); p.vx *= d; p.vy *= d;
      }
      if (p.z < 0) { p.z = 0; p.vz *= -0.35; p.vx *= 0.6; p.vy *= 0.6; }
    }
  }
  function clearFx() { for (let i = 0; i < fx.length; i++) fx[i].dead = true; }

  /* ball trail: fixed ring of points, oldest first */
  const trail = [];
  let trailN = 0;
  for (let i = 0; i < C.TRAIL_LENGTH; i++) trail.push({ x: 0, y: 0, z: 0 });
  const trailView = [];
  function pushTrail() {
    if (trailN < C.TRAIL_LENGTH) { trailN++; trailView.push(trail[trailN - 1]); }
    else {
      const first = trailView[0];
      for (let i = 0; i < trailN - 1; i++) trailView[i] = trailView[i + 1];
      trailView[trailN - 1] = first;
    }
    const p = trailView[trailN - 1];
    p.x = ball.x; p.y = ball.y; p.z = ball.z;
  }
  function clearTrail() { trailN = 0; trailView.length = 0; }

  /* ---------------- quality governor ---------------- */
  const Q = { level: 2, ema: 16, slow: 0, fast: 0, drops: 0, pin: false, coarse: 0 };
  function govern(ms) {
    if (Q.pin || ms > 250) return;
    Q.ema += (ms - Q.ema) * 0.08;
    if (Q.ema > 23) { Q.slow++; Q.fast = 0; } else if (Q.ema < 15) { Q.fast++; Q.slow = 0; } else { Q.slow = 0; Q.fast = 0; }
    if (Q.slow > 75) {
      Q.slow = 0;
      if (Q.level > 0) { Q.level--; Q.drops++; }
      else if (Q.coarse < 1 && L.vw * L.vh > 120000) { Q.coarse++; resize(); }
    } else if (Q.fast > 900 && Q.level < 2 && Q.drops < 3) { Q.fast = 0; Q.level++; }
  }

  /* ---------------- canvas + layout ---------------- */
  let homeEl = null, fsEl = null, touchEl = null, probeEl = null;
  let canvas = null, ctx = null;
  const L = {
    cssW: 800, cssH: 600, pd: 3, artCss: 3, vw: 267, vh: 200, u: 1, UW: 267, UH: 200,
    camDpr: 1, f: 1 / 3, deck: "none", touch: false,
    play: { x: 0, y: 0, w: 267, h: 200 },          // art px
    playU: { x: 0, y: 0, w: 267, h: 200 },         // UI px
    safe: { t: 4, r: 4, b: 4, l: 4 },              // UI px
    left: null, right: null, bottom: null, top: null,   // deck panels (UI px rects) or null
    stick: null, btn: {}, fs: null, home: null,
  };
  function rectU(x, y, w, h) { return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }; }

  function wantTouch() {
    try {
      return S.forceTouch || ("ontouchstart" in window && window.matchMedia("(pointer: coarse)").matches);
    } catch (e) { return S.forceTouch; }
  }
  function safeInsets() {
    const o = { t: 0, r: 0, b: 0, l: 0 };
    try {
      if (!probeEl || !window.getComputedStyle) return o;
      const cs = window.getComputedStyle(probeEl);
      o.t = parseFloat(cs.paddingTop) || 0; o.r = parseFloat(cs.paddingRight) || 0;
      o.b = parseFloat(cs.paddingBottom) || 0; o.l = parseFloat(cs.paddingLeft) || 0;
    } catch (e) { /* no insets */ }
    return o;
  }

  /* A page zoomed to 200% (or a very small screen) has too few CSS pixels for the cards at
     their usual size. Then the lettering is drawn as large as still fits, never larger. */
  function fitUi(pick, want, cssW, cssH, dpr) {
    let best = null;
    for (let pd = Math.max(1, pick.pd - 2); pd <= pick.pd; pd++) {
      for (let u = 1; u <= 8; u++) {
        const up = pd * u / dpr;
        if (up > want + 0.001) break;
        if ((cssW * dpr / pd) * (cssH * dpr / pd) > 620000) continue;
        if (!best || up >= best.up - 0.001) best = { pd: pd, u: u, up: up };
      }
    }
    if (!best) return;
    pick.pd = best.pd; pick.u = best.u; pick.artCss = best.pd / dpr;
    pick.vw = Math.max(64, Math.ceil(cssW / pick.artCss)); pick.vh = Math.max(64, Math.ceil(cssH / pick.artCss));
  }

  function resize() {
    if (!canvas) return;
    const cssW = Math.max(160, window.innerWidth || 800), cssH = Math.max(120, window.innerHeight || 600);
    const dpr = window.devicePixelRatio || 1;
    const touch = wantTouch();
    const ins = safeInsets();
    /* decks (CSS px): sideways phones get side panels, upright phones a bottom deck */
    let deck = "none", lp = 0, rp = 0, bp = 0, tp = 0;
    const flat = cssW >= cssH * 1.25;
    /* 1 on every usual screen; less when the page is zoomed in or the screen is tiny */
    const k = Math.min(1, cssW / (flat ? 560 : 300), cssH / (flat ? 210 : 440));
    L.tap = k < 0.75 ? Math.max(24, 44 * k) : 44;
    if (touch) {
      if (flat) {
        deck = "sides";
        lp = Math.round(m.clamp(cssW * 0.19, 124 * k, 168)) + ins.l;
        rp = Math.round(m.clamp(cssW * 0.235, 158 * k, 196)) + ins.r;
      } else {
        deck = "bottom";
        bp = Math.round(m.clamp(cssH * 0.3, 204 * k, 264)) + ins.b;
        tp = Math.round(52 * k) + ins.t;
      }
    }
    const pick = render.pickSizes(cssW - lp - rp, cssH - bp - tp, dpr, cssW, cssH, Q.coarse);
    if (k < 1) fitUi(pick, 2 * k, cssW, cssH, dpr);
    L.cssW = cssW; L.cssH = cssH; L.pd = pick.pd; L.artCss = pick.artCss; L.u = pick.u;
    L.vw = pick.vw; L.vh = pick.vh; L.camDpr = pick.camDpr;
    L.f = 1 / (pick.artCss * pick.camDpr);
    L.UW = Math.floor(L.vw / L.u); L.UH = Math.floor(L.vh / L.u);
    L.deck = deck; L.touch = touch;
    const up = L.artCss * L.u;                    // CSS px per UI px
    const toU = function (v) { return Math.round(v / up); };
    /* safe area: notch insets on phones, 5% title-safe on big screens */
    const tv = !touch;
    /* 5% of the SCREEN (not the buffer, which can overhang it), rounded up, plus one unit for the overhang */
    const tvH = Math.ceil(cssH * 0.05 / up) + 1, tvW = Math.ceil(cssW * 0.05 / up) + 1;
    L.safe.t = Math.max(toU(ins.t) + 3, tv ? tvH : 0);
    L.safe.b = Math.max(toU(ins.b) + 3, tv ? tvH : 0);
    L.safe.l = Math.max(toU(ins.l) + 3, tv ? tvW : 0);
    L.safe.r = Math.max(toU(ins.r) + 3, tv ? tvW : 0);
    const LP = toU(lp), RP = toU(rp), BP = toU(bp), TP = toU(tp);
    L.playU = rectU(LP, TP, L.UW - LP - RP, L.UH - TP - BP);
    L.play.x = L.playU.x * L.u; L.play.y = L.playU.y * L.u;
    L.play.w = L.playU.w * L.u; L.play.h = L.playU.h * L.u;
    L.left = deck === "sides" ? rectU(0, 0, LP, L.UH) : null;
    L.right = deck === "sides" ? rectU(L.UW - RP, 0, RP, L.UH) : null;
    L.bottom = deck === "bottom" ? rectU(0, L.UH - BP, L.UW, BP) : null;
    L.top = deck === "bottom" ? rectU(0, 0, L.UW, TP) : null;
    L.btn = {}; L.stick = null; L.fs = null;
    const il = toU(ins.l), ir = toU(ins.r), ib = toU(ins.b), it = toU(ins.t);
    const sm = Math.max(24, Math.ceil(L.tap / up));      // camera, pause, full screen: 44 CSS px on tablets too
    if (deck === "sides") {
      const rx = L.UW - RP + 3, rw = RP - 6 - ir;
      const gap = Math.max(2, Math.floor((rw - sm * 3) / 2));
      L.btn.cam = rectU(rx, 3 + it, sm, sm);
      L.btn.pause = rectU(rx + sm + gap, 3 + it, sm, sm);
      L.fs = rectU(rx + (sm + gap) * 2, 3 + it, sm, sm);
      const gy = 3 + it + sm + 3;
      L.gauge = rectU(rx, gy, rw, 15);
      const by0 = gy + 15 + 4, bh = Math.floor((L.UH - ib - 3 - by0 - 4) / 2), bw = Math.floor((rw - 4) / 2);
      L.btn.carry = rectU(rx, by0, bw, bh);
      L.btn.shoot = rectU(rx + bw + 4, by0, bw, bh);
      L.btn.jump = rectU(rx, by0 + bh + 4, bw, bh);
      L.btn.boost = rectU(rx + bw + 4, by0 + bh + 4, bw, bh);
      const sTop = 3 + it + 50;
      L.stick = rectU(0, sTop, LP, L.UH - sTop);
      L.scoreBox = rectU(il + 3, 3 + it, LP - il - 6, 46);
    } else if (deck === "bottom") {
      const dy = L.UH - BP, dh = BP - ib;
      L.gauge = rectU(4, dy + 5, L.UW - 8, 13);
      const by0 = dy + 22, bh = Math.floor((dh - 22 - 4 - 4) / 2);
      const bw = Math.min(42, Math.floor(L.UW * 0.23));
      const rx = L.UW - 4 - bw * 2 - 4;
      L.btn.carry = rectU(rx, by0, bw, bh);
      L.btn.shoot = rectU(rx + bw + 4, by0, bw, bh);
      L.btn.jump = rectU(rx, by0 + bh + 4, bw, bh);
      L.btn.boost = rectU(rx + bw + 4, by0 + bh + 4, bw, bh);
      const mw = sm, mx = rx - mw - 5;
      L.btn.cam = rectU(mx, by0, mw, bh);
      L.btn.pause = rectU(mx, by0 + bh + 4, mw, bh);
      L.stick = rectU(0, by0 - 2, mx - 3, dh - 20);
      L.fs = rectU(L.UW - sm - 2, it + 1, sm, sm);
      L.scoreBox = rectU(2, it + 1, L.UW - sm - 6, TP - it - 2);
    } else {
      L.gauge = null; L.scoreBox = null;
      /* touch without a deck never happens; desktop/TV keeps a corner pause button */
      L.btn.pause = rectU(L.UW - L.safe.r - 16, L.safe.t, 16, 14);
    }
    L.home = null;      // the title screen places it (ui)
    /* the buffer */
    canvas.width = L.vw; canvas.height = L.vh;
    canvas.style.width = (L.vw * L.artCss) + "px";
    canvas.style.height = (L.vh * L.artCss) + "px";
    camState.vw = L.play.w / L.f; camState.vh = L.play.h / L.f;
    if (ctx) ctx.imageSmoothingEnabled = false;
    placeDom();
  }

  /* DOM controls are invisible hit areas; the canvas draws what you see */
  function setBox(el, r) {
    if (!el || !r) return;
    const up = L.artCss * L.u;
    el.style.left = (r.x * up) + "px"; el.style.top = (r.y * up) + "px";
    el.style.width = (r.w * up) + "px"; el.style.height = (r.h * up) + "px";
  }
  function placeDom() {
    if (homeEl) setBox(homeEl, L.home);
    if (fsEl) setBox(fsEl, L.fs || rectU(L.UW - L.safe.r - 24, L.safe.t, 24, 24));
    if (touchEl) {
      setBox(touchEl.querySelector("#rtl-stick"), L.stick);
      const ids = ["boost", "jump", "shoot", "carry", "cam", "pause"];
      for (let i = 0; i < ids.length; i++) setBox(touchEl.querySelector("#rtl-b-" + ids[i]), L.btn[ids[i]]);
    }
  }

  /* ---------------- ball landing guide ---------------- */
  const guide = { landX: 0, landY: 0, landT: 0, active: false };
  function computeGuide() {
    guide.active = false;
    if (!S.guides || ball.z <= C.BALL_RADIUS + 0.05) return;
    /* ballistic prediction with drag+bounce, up to 3s */
    let x = ball.x, y = ball.y, z = ball.z, vx = ball.vx, vy = ball.vy, vz = ball.vz;
    const dt = 1 / 60;
    for (let t = 0; t < 3; t += dt) {
      vz -= C.GRAVITY * dt;
      x += vx * dt; y += vy * dt; z += vz * dt;
      const cl = W.clampToPitch(x, y, z, C.BALL_RADIUS);
      x = cl.x; y = cl.y;
      if (cl.hitWall) { vx *= -C.BALL_WALL_BOUNCE; vy *= -C.BALL_WALL_BOUNCE; }
      if (z <= C.BALL_RADIUS) {
        guide.landX = x; guide.landY = y; guide.landT = t; guide.active = true;
        return;
      }
    }
    guide.landX = x; guide.landY = y; guide.landT = 3; guide.active = true;
  }

  /* ---------------- match flow ---------------- */
  function resetJuice() {
    J.flash = 0; J.bulge0 = J.bulge1 = 0; J.bulgeT0 = J.bulgeT1 = 9; J.ballSy = 1; J.kickX = J.kickY = 0;
    J.car.P1.sy = J.car.AI.sy = 1; J.car.P1.spin = J.car.AI.spin = 0;
    J.car.P1.wasGround = J.car.AI.wasGround = true;
    J.car.P1.wasBoost = J.car.AI.wasBoost = false;
    J.car.P1.wasCarry = J.car.AI.wasCarry = false;
    J.car.P1.wasDemo = J.car.AI.wasDemo = false;
    hitStopT = 0;
  }
  function startMatch(mode) {
    match.mode = mode;
    dress();
    S.saidLast = false; S.lastTick = 0; S.boostDry = 0; J.reach.t = 0;
    if (mode !== "attract") S.fade = 0.35;
    match.score.blue = 0; match.score.orange = 0;
    match.t = C.MATCH_SECONDS;
    match.firstDriveT = null;   // hint timer: null until kickoff countdown ends
    match.overtime = false; match.overtimeGoal = false;
    match.seed = (Math.random() * 1e9) | 0;
    match.kickoffFor = "blue";
    match.deadBallT = 0;
    match.events.length = 0;
    /* the sim owns the scoreboard/stats shape now (06_sim.js) */
    match.stats = sim.blankStats();
    rng = m.rngFrom(match.seed);
    pads = W.boostPads();
    clearFx(); clearTrail(); resetJuice();
    camState.mode = mode === "attract" ? "CAR" : S.defaultCam;
    S.kickoffNo = 0;
    S.scoreT.blue = S.scoreT.orange = 9;
    S.banner = null; S.countdown = null; S.goalFocus = null;
    S._lastCount = -1;
    acc = 0; aiTimer = 0;
    inputs.P1 = freshInput(); inputs.AI = freshInput();
    input.flush();
    doKickoff(true);
    if (mode === "attract") return;
    S.screen = "playing"; S.paused = false; S.screenT = 0;
    S.focus = null; S.press = null;
    S.won = null;
    /* touch screens only (keys and remotes have their own bar), until one match has been finished */
    S.lesson = L.touch && !S.stats.played ? 1 : 0; S.lessonT = 0;
    audio.music("match");
  }

  function doKickoff(first) {
    sim.kickoff(match, cars, ball);
    /* align cars to events.kickoffPose formation (heading + variety) */
    const pose = events.kickoffPose(match);
    for (const p of pose.cars) {
      const car = cars.find((c) => c.id === p.id);
      if (car) { car.x = p.x; car.y = p.y; car.heading = p.heading; }
    }
    ball.x = pose.ball.x; ball.y = pose.ball.y;
    ball.z = C.BALL_RADIUS; ball.vx = 0; ball.vy = 0; ball.vz = 0; ball.lastTouch = null;
    clearTrail();
    guide.active = false;
    S.kickoffNo++;
    const live = match.mode !== "attract";
    if (!first && live) audio.play("whistle");
    /* load-shedding brown-out on some kickoffs (deterministic per seed):
       one slow sag and one recovery, never a strobe */
    const shed = arenaOf(S.arena).night && Math.floor(m.hash(match.seed + S.kickoffNo * 7) * 3) === 0;
    S.lightFlicker = shed && !S.rm ? 0.5 : 1;
    J.lightsOutPlayed = false;
    if (shed && live) audio.play("lights_out");
    if (canvas && match.mode !== "attract") {
      cam.snap(camState, cars[0], ball, 1 / 60, { w: camState.vw, h: camState.vh });
    }
  }

  function endMatch() {
    match.state = "over";
    S.screen = "fulltime"; S.screenT = 0; S.ftT = 0; S.ftBeat = 0;
    S.focus = "rematch"; S.press = null;
    S.banner = null; S.countdown = null;
    /* WIN / LOSS / DRAW — the flow the player actually feels. Derived from
       the final score, recorded once, and surfaced on the full-time screen. */
    const b = match.score.blue, o = match.score.orange;
    S.won = b > o ? "win" : o > b ? "loss" : "draw";
    S.unlocked = [];
    if (match.mode === "match") {
      const shut = C.SKINS.filter((k) => !events.paintOpen(k.id, S.stats));
      S.stats.played++;
      if (S.won === "win") S.stats.wins++;
      if (S.won === "loss") S.stats.losses = (S.stats.losses || 0) + 1;
      if (S.won === "draw") S.stats.draws = (S.stats.draws || 0) + 1;
      S.stats.goals += b;
      S.stats.conceded = (S.stats.conceded || 0) + o;   // old saves lack it (was NaN -> null)
      /* form: last 5 results, newest last ("WLDWW") */
      S.stats.form = (S.stats.form || "").concat(S.won === "win" ? "W" : S.won === "loss" ? "L" : "D").slice(-5);
      S.lastResult = {
        score: b + "-" + o, won: S.won, at: Date.now(),
        diff: S.difficulty, stats: Object.assign({}, match.stats),
      };
      S.unlocked = shut.filter((k) => events.paintOpen(k.id, S.stats)).map((k) => k.name);
    }
    /* on the session, not the ui module: drawMenu reads it from S */
    S.fullTime = events.fullTime(match, S);
    S.fullTime.mode = match.mode;
    S.fullTime.unlocked = S.unlocked;
    save();
    audio.engineStop();
    audio.music("menu");
    audio.play("whistle_long");
    if (S.won === "win") spawnFx("goalfx", ball.x, ball.y, 2, 30);
  }

  /* the title and menus play a live AI-vs-AI derby behind them */
  function startAttract() {
    startMatch("attract");
    match.t = 150 + ((Math.random() * 100) | 0);
    match.state = "play"; match.stateT = 0;      // straight into open play
    S.countdown = null;
  }
  function gotoMenu() {
    S.screen = "menu"; S.paused = false; S.screenT = 0;
    S.focus = "playMatch"; S.press = null; S.banner = null; S.countdown = null;
    S.fade = 0;
    audio.engineStop();
    audio.music("menu");
    startAttract();
  }

  /* ---------------- per-frame event drain ---------------- */
  function drainEvents() {
    const live = match.mode !== "attract";
    for (const e of match.events) {
      if (live) taught(e);
      if (e.type === "goal") {
        /* the score is ALREADY applied by the sim's goal detector
           (06_sim.js scoreGoal) — do not increment it again here, or the
           scoreboard double-counts every goal. */
        const info = events.goal(match, e.team, e.speed);
        const mine = e.team === "blue";
        if (live) {
          S.banner = { text: info.banner, sub: info.sub.replace("!", "") + "  " + Math.round(e.speed * 3.6) + " KM/H",
            tag: events.describe(e.speed), t: info.freezeS, total: info.freezeS, big: true,
            color: mine ? C.TV.blue : C.TV.orange, team: e.team };
          audio.play(mine || match.mode === "free" ? "goal" : "goal_against", e.speed);
          if (e.speed >= 25) audio.play("chant");
          hitStopT = S.rm ? 0 : 0.12;
        }
        S.scoreT[e.team] = 0;
        if (!S.rm) { camState.shakeT = 0.4; camState.shakeAmp = 7; J.flash = 1; }
        /* GOAL CELEBRATION: net bulge, shockwave ring at the scoring mouth,
           fireworks, paper from the stands. */
        {
          /* spawn ON the goal line, not beyond it — off-pitch coords fall
             outside the camera frame and the effect was never visible */
          const mouthY = e.team === "blue" ? C.PITCH_H - 0.4 : 0.4;
          S.goalFocus = { x: W.GOAL_CX, y: mouthY };
          if (e.team === "blue") J.bulgeT1 = 0; else J.bulgeT0 = 0;
          spawnFx("boom", W.GOAL_CX, mouthY, 0, 1);
          spawnFx("goalfx", W.GOAL_CX, mouthY, 1.2, 46);
          spawnFx("confetti", ball.x, ball.y, 2, 26);
          spawnFx("confetti", W.GOAL_CX - 14, mouthY + (mine ? 7 : -7), 7, 16, { speed: 5 });
          spawnFx("confetti", W.GOAL_CX + 14, mouthY + (mine ? 7 : -7), 7, 16, { speed: 5 });
        }
        if (match.overtime) match.overtimeGoal = true;
      } else if (e.type === "wallbang") {
        if (live) audio.play("wall", e.hard ? 0.9 : 0.4);
        spawnFx("spark", e.x, e.y, 0.6, e.hard ? 8 : 3);
      } else if (e.type === "demo") {
        if (live) audio.play("demo");
        if (!S.rm) { camState.shakeT = 0.3; camState.shakeAmp = 5; }
        const v = cars.find((c) => c.id === e.victim);
        if (v) {
          spawnFx("smoke", v.x, v.y, 1, 14);
          spawnFx("spark", v.x, v.y, 1, 16, { speed: 11 });
          spawnFx("ring", v.x, v.y, 0, 1, { r: 5 });
        }
        match.stats[e.by === "P1" ? "demosBlue" : "demosOrange"]++;
        if (live && e.by === "P1") S.banner = { text: "DEMOLITION!", sub: "", t: 1.2, total: 1.2, big: false, color: C.TV.yellow };
      } else if (e.type === "save") {
        if (live) {
          audio.play("save");
          S.banner = { text: "WHAT A SAVE!", sub: "", t: 1.2, total: 1.2, big: false, color: C.TV.green };
        }
        match.stats[e.team === "blue" ? "savesBlue" : "savesOrange"]++;
      } else if (e.type === "shot") {
        match.stats[e.team === "blue" ? "shotsBlue" : "shotsOrange"]++;
        if (live && e.team === "blue") audio.play("shot", m.clamp(Math.hypot(ball.vx, ball.vy) / C.SHOT_SPEED_MAX, 0, 1));
      } else if (e.type === "kick") {
        /* FEEL: every car-ball contact gets sound, sparks and (for a hard
           one) hit-stop plus a camera recoil in the direction of the hit. */
        const spd = Math.hypot(ball.vx, ball.vy);
        if (live) audio.play("kick", spd);
        spawnFx("spark", ball.x, ball.y, ball.z, e.hard ? 9 : 4);
        if (e.hard) {
          spawnFx("ring", ball.x, ball.y, 0, 1, { r: 2.6 });
          if (!S.rm) {
            camState.shakeT = 0.22; camState.shakeAmp = 4.5;
            /* recoil: push the picture along the ball's new direction (camera px) */
            const rot = camState.rot != null ? camState.rot : -Math.PI / 4;
            const c = Math.cos(rot), s = Math.sin(rot), sq = camState.sq || 0.8;
            const k = m.clamp(spd / 34, 0.3, 1) * 9;
            J.kickX = (ball.vx * c - ball.vy * s) / (spd || 1) * k;
            J.kickY = (ball.vx * s + ball.vy * c) * sq / (spd || 1) * k;
            /* hit-stop scales with the hit so a rocket feels different from a nudge */
            hitStopT = spd > 40 ? 0.09 : 0.055;
          }
        }
      } else if (e.type === "jump") {
        if (live && e.who === "P1") audio.play("jump");
        const jc = J.car[e.who];
        if (jc) jc.sy = 1.2;
        const c2 = cars.find((c) => c.id === e.who);
        if (c2) spawnFx("dust", c2.x, c2.y, 0.1, 5);
      } else if (e.type === "carry") {
        if (live && e.who === "P1") audio.play("carry");
      } else if (e.type === "kickoff") {
        /* main drives kickoffs */
      }
    }
    match.events.length = 0;
  }

  /* ---------------- boost pads (main-owned) ---------------- */
  function stepPads(dt) {
    for (const p of pads) {
      if (!p.active) { p.t -= dt; if (p.t <= 0) p.active = true; continue; }
      for (const car of cars) {
        if (car.demo.active) continue;
        const d2 = m.dist2(car.x, car.y, p.x, p.y);
        const r = p.big ? 2.2 : 1.6;
        if (d2 < r * r && car.boost < C.MAX_BOOST) {
          car.boost = Math.min(C.MAX_BOOST, car.boost + (p.big ? 100 : 12));
          p.active = false; p.t = p.big ? 10 : 4;
          spawnFx("ring", p.x, p.y, 0, 1, { r: p.big ? 3.4 : 2 });
          spawnFx("spark", p.x, p.y, 0.4, p.big ? 8 : 3, { speed: 4 });
          if (car.id === "P1" && match.mode !== "attract") { audio.play(p.big ? "pad_big" : "pad"); S.boostPop = 0; }
        }
      }
    }
  }

  /* ---------------- assisted fly (G key / fly input) ---------------- */
  function stepFly(car, inp, dt) {
    if (!S.assisted || !inp.fly || car.onGround || car.demo.active) return;
    const dx = ball.x - car.x, dy = ball.y - car.y, dz = ball.z - car.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    if (l > 26) return;
    const a = C.FLY_BOOST_AIR_ACCEL * dt / l;
    car.vx += dx * a; car.vy += dy * a;
    if (dz > 0.5) car.vz += Math.min(10, dz) * dt * 8;
  }

  function copyThink(dst, think) {
    dst.throttle = think.throttle; dst.steer = think.steer;
    dst.boost = !!think.boost; dst.jumpEdge = !!think.jump;
    /* the sim reads inp.carry / inp.shoot (level-triggered), while only the
       edge latches were wired — so the bot could never carry or shoot, the
       two ways it scores. Mirror the latches onto the held flags. */
    dst.carry = !!think.carry; dst.shoot = !!think.shoot;
    dst.shootEdge = !!think.shoot; dst.carryEdge = !!think.carry;
    dst.brake = !!think.brake;
    dst.moveVec = think.moveVec || null;
    dst.ease = !!think.ease;
  }

  /* ---------------- "why did nothing happen?" ---------------- */
  function lastSeconds() {
    if (match.state !== "play" || match.overtime) return;
    if (!S.saidLast && match.t <= 60 && match.t > 55) {
      S.saidLast = true;
      S.banner = { text: "LAST MINUTE!", sub: "", t: 1.4, total: 1.4, big: false, color: C.TV.yellow };
      audio.play("whistle");
    }
    const n = Math.ceil(match.t);
    if (n <= 5 && n > 0 && n !== S.lastTick) { S.lastTick = n; audio.play("score_tick", 6 - n); }
  }
  /* a newcomer's first steps on a phone (S.lesson, drawn by ui): 1 push the stick,
     2 hit the ball, 3 use SHOT, 0 done. Words only: nothing in the match changes. */
  function teach(p1, dt) {
    if (!S.lesson || match.state !== "play") return;
    if (S.lesson === 1 && Math.abs(p1.steer) + Math.abs(p1.throttle) > 0.05) S.lesson = 2;
    else if (S.lesson === 3) { S.lessonT += dt; if (S.lessonT > 12) S.lesson = 0; }
  }
  function taught(e) {
    if (S.lesson === 2 && (e.type === "kick" || e.type === "carry") && e.who === "P1") {
      S.lesson = 3;
      if (!S.banner) S.banner = { text: "FIRST TOUCH!", sub: "", t: 1.2, total: 1.2, big: false, color: C.TV.green };
    } else if (S.lesson === 3 && e.type === "shot" && e.team === "blue" && inputs.P1.shoot) S.lesson = 0;
  }
  /* SHOT or CARRY with the ball out of reach shows the reach; BOOST on an empty tank clicks */
  let was = { shoot: false, carry: false, boost: false };
  function missed(p1, car) {
    const shoot = !!p1.shoot, carry = !!p1.carry, boost = !!p1.boost;
    if (!car.demo.active) {
      const fx0 = Math.cos(car.heading), fy0 = Math.sin(car.heading);
      const dx = ball.x - car.x, dy = ball.y - car.y, d = Math.hypot(dx, dy);
      const front = d > 0 ? (dx * fx0 + dy * fy0) / d : 0;
      const nose = m.dist(car.x + fx0 * 2.2, car.y + fy0 * 2.2, ball.x, ball.y);
      const noShot = shoot && !was.shoot && !car.carrying && !(d < C.TAP_SHOT_RANGE && front > 0.5);
      const noCarry = carry && !was.carry && !car.carrying && !(nose < C.EASE.CARRY_RANGE && ball.z < 1.4);
      if (noShot || noCarry) { J.reach.t = 0.45; J.reach.r = noCarry ? C.EASE.CARRY_RANGE : 2.2; }
      if (boost && !was.boost && car.boost <= 0) { S.boostDry = 0.5; audio.play("ui_toggle", 0); }
    }
    was.shoot = shoot; was.carry = carry; was.boost = boost;
  }

  /* ---------------- SIM step (fixed dt) ---------------- */
  function simTick(dt) {
    const attract = match.mode === "attract";
    /* build P1 input */
    const p1 = inputs.P1;
    p1.ease = !attract;          // a person drives on the easier numbers (C.EASE); the bot never does
    if (!attract) {
      input.sample(p1);
      /* ASSISTED: convert screen stick/keys into a WORLD move vector using the
         camera rotation (screen up = away from viewer). This is the Retro League
         "push where you want to go" feel. CLASSIC keeps throttle/steer. */
      if (S.assisted) {
        const sx = p1.steer, sy = -p1.throttle;      // screen x, screen y (up = -y)
        if (Math.abs(sx) + Math.abs(sy) > 0.05) {
          const rot = camState.rot || 0;
          const cr = Math.cos(rot), sr = Math.sin(rot);
          // screen->world: INVERSE rotation (world = R(-rot) * screen). The old
          // R(+rot) mapping rotated controls 90 deg away from what the camera
          // shows at iso angles (measured: W moved the car LEFT on screen) —
          // the core "unplayable" feel. R(-rot) makes push match point.
          p1.moveVec = { x: sx * cr + sy * sr, y: -sx * sr + sy * cr };
        } else p1.moveVec = null;
      } else p1.moveVec = null;
    }
    /* AI thinks at 30 Hz */
    aiTimer -= dt;
    if (aiTimer <= 0) {
      aiTimer = 1 / 30;
      copyThink(inputs.AI, ai.think(match, cars, ball, attract ? 2 : S.difficulty, rng, 1 / 30));
      if (attract) { p1.moveVec = null; copyThink(p1, ai.think(match, cars, ball, 3, rng, 1 / 30, "P1")); }
    }
    /* unlimited boost in free play (his game's default) */
    if (match.mode === "free" && S.unlimitedFreeBoost) {
      cars[0].boost = C.MAX_BOOST;
    }

    /* MATCH STATE MACHINE + SCOREBOARD.
       Moved into 06_sim.js (sim.tickClock) so the sim is the single source of
       truth — see docs/DIAGNOSIS-0-0.md. Main now only reacts to the returned
       descriptor with presentation: audio, banner, menu. The per-match stats
       (carry, shots, saves, demos, top speed) accumulate there too, so a
       headless run and the live match compute identical numbers. */
    const tr = sim.tickClock(match, dt, cars, ball);

    if (match.state === "countdown") {
      const n = Math.ceil(match.stateT);
      S.countdown = n >= 3 ? "3" : n === 2 ? "2" : n === 1 ? "1" : "GO!";
      if (n !== S._lastCount) { S._lastCount = n; S.countT = 0; if (!attract) audio.play("countdown", n); }
    } else if (S.countdown !== "GO!" || (S.countT || 0) > 0.7) S.countdown = null;

    if (tr) {
      if (tr.kind === "kickoffEnd") {
        S.countdown = attract ? null : "GO!"; S.countT = 0; S._lastCount = -1;
        match.firstDriveT = 0;   // first-drive hint timer (ui)
        if (!attract) audio.play("countdown_go");
      } else if (tr.kind === "overtime") {
        if (attract) { startAttract(); return; }
        audio.music("tense");
        audio.play("whistle");
        audio.play("overtime");
        match.events.push({ type: "whistle" });
        S.banner = { text: "GOLDEN GOAL!", sub: "NEXT GOAL WINS", t: 1.6, total: 1.6,
          big: false, color: C.TV.yellow };
      } else if (tr.kind === "restart") {
        S.banner = null;
        S.goalFocus = null;   // release the goal camera before the kickoff
        doKickoff(false);
      } else if (tr.kind === "fulltime") {
        if (attract) { startAttract(); return; }
        endMatch();
        return;
      }
    }

    if (match.state === "play" && match.firstDriveT != null && match.firstDriveT < 8) {
      match.firstDriveT += dt;
    }
    if (S.banner) S.banner.t -= dt;
    if (!attract) { lastSeconds(); teach(p1, dt); }
    if (!attract && match.state === "play") missed(p1, cars[0]);

    sim.step(match, cars, ball, { P1: p1, AI: inputs.AI }, dt, rng);
    if (match.state === "play" && !attract) stepFly(cars[0], p1, dt);
    stepPads(dt);
    drainEvents();
  }

  /* ---------------- per-frame feel (never touches the rules) ---------------- */
  function stepJuice(dt) {
    const live = match.mode !== "attract";
    J.flash = Math.max(0, J.flash - dt * 4.5);
    J.kickX *= Math.max(0, 1 - 12 * dt); J.kickY *= Math.max(0, 1 - 12 * dt);
    /* net bulge: a damped spring, 0.9 s */
    J.bulgeT0 += dt; J.bulgeT1 += dt;
    J.bulge0 = J.bulgeT0 < 0.9 ? 1.5 * Math.exp(-4.5 * J.bulgeT0) * Math.abs(Math.cos(9 * J.bulgeT0)) : 0;
    J.bulge1 = J.bulgeT1 < 0.9 ? 1.5 * Math.exp(-4.5 * J.bulgeT1) * Math.abs(Math.cos(9 * J.bulgeT1)) : 0;
    J.boardsGoal = match.state === "goal";
    /* crowd excitement: the ball near a goal, a fast ball, a goal */
    const near = 1 - Math.min(ball.y, C.PITCH_H - ball.y) / 45;
    const bs = Math.hypot(ball.vx, ball.vy);
    const want = match.state === "goal" ? 1 : m.clamp(0.12 + Math.max(0, near) * 0.5 + (bs > 24 ? 0.25 : 0), 0, 0.85);
    J.hype = m.damp(J.hype, want, want > J.hype ? 6 : 1.2, dt);
    S.scoreT.blue += dt; S.scoreT.orange += dt;
    if (S.boostPop != null) { S.boostPop += dt; if (S.boostPop > 0.4) S.boostPop = null; }
    if (S.boostDry > 0) S.boostDry = Math.max(0, S.boostDry - dt);
    if (J.reach.t > 0) {
      J.reach.t = Math.max(0, J.reach.t - dt);
      J.reach.x = cars[0].x + Math.cos(cars[0].heading) * 2.2; J.reach.y = cars[0].y + Math.sin(cars[0].heading) * 2.2;
    }
    if (S.countT != null) S.countT += dt;
    /* roll the ball */
    if (bs > 0.3) art.rollBall(J.ballM, -ball.vy / bs, ball.vx / bs, bs * dt / C.BALL_DRAW_RADIUS * 0.6);
    /* bounce squash */
    if (J.prevBallVz < -3 && ball.vz >= 0 && ball.z < C.BALL_RADIUS + 0.25) {
      const hard = m.clamp(-J.prevBallVz / 16, 0, 1);
      J.ballSy = S.rm ? 1 : 1 - 0.34 * hard;
      spawnFx("dust", ball.x, ball.y, 0.05, 3 + Math.round(hard * 5));
      if (hard > 0.3) spawnFx("ring", ball.x, ball.y, 0, 1, { r: 1.4 + hard });
      if (live) audio.play("bounce", hard);
    }
    J.prevBallVz = ball.vz;
    J.ballSy += (1 - J.ballSy) * Math.min(1, 16 * dt);
    /* attack chevrons + YOU tag: the first seconds of the first kickoff */
    const intro = live && S.screen === "playing" && S.kickoffNo === 1 &&
      (match.state === "countdown" || (match.firstDriveT != null && match.firstDriveT < 3.5));
    J.attack = m.damp(J.attack, intro ? 1 : 0, 5, dt);
    /* cars */
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i], jc = J.car[car.id];
      const mine = car.id === "P1" && live;
      const sp = Math.hypot(car.vx, car.vy);
      if (car.demo.active) {
        jc.wasDemo = true; jc.wasGround = true; jc.wasBoost = false; jc.sy = 1; jc.spin = 0;
        /* the wreck keeps smoking so you can see where it happened */
        if (frand() < 0.2) spawnFx("smoke", car.x, car.y, 0.6, 1, { speed: 0.8 });
        continue;
      }
      if (jc.wasDemo) {                     // dropped back in
        jc.wasDemo = false; jc.sy = S.rm ? 1 : 0.7;
        spawnFx("ring", car.x, car.y, 0, 1, { r: 3 });
        spawnFx("dust", car.x, car.y, 0.1, 8);
        if (mine) audio.play("respawn");
      }
      /* landing: squash, dust, thud */
      if (car.onGround && !jc.wasGround) {
        jc.sy = S.rm ? 1 : 0.76;
        spawnFx("dust", car.x, car.y, 0.05, 8);
        if (mine) audio.play("land", 0.7);
      }
      jc.wasGround = car.onGround;
      /* flip: one full turn of the body over the flip time */
      if (car.flip.active) {
        if (jc.spin === 0 && mine) audio.play("flip");
        jc.spin = S.rm ? 0 : (1 - car.flip.t / C.CAR_FLIP_SECONDS) * m.TAU + 0.0001;
      } else jc.spin = 0;
      /* boost: ignition burst, then a flame trail */
      if (car.boostHeld && !jc.wasBoost) {
        if (mine) audio.play("boost_on");
        spawnFx("flame", car.x - Math.cos(car.heading) * 2.3, car.y - Math.sin(car.heading) * 2.3, car.z + 0.7, 6, { speed: 3 });
      }
      if (car.boostHeld && Q.level > 0) {
        spawnFx("flame", car.x - Math.cos(car.heading) * 2.5, car.y - Math.sin(car.heading) * 2.5, car.z + 0.7, 1,
          { vx: -car.vx * 0.15, vy: -car.vy * 0.15 });
      }
      jc.wasBoost = car.boostHeld;
      /* carry released */
      if (jc.wasCarry && !car.carrying && mine) audio.play("carry_drop");
      jc.wasCarry = car.carrying;
      /* hard turns kick up dust; wall rides throw sparks */
      let dh = car.heading - jc.lastH;
      while (dh > Math.PI) dh -= m.TAU;
      while (dh < -Math.PI) dh += m.TAU;
      jc.lastH = car.heading;
      if (car.onGround && sp > 13 && Math.abs(dh) > 2.6 * dt && Q.level > 0 && frand() < 0.5) {
        spawnFx("dust", car.x - Math.cos(car.heading) * 1.6, car.y - Math.sin(car.heading) * 1.6, 0.05, 1);
      }
      if (car.wallDriveT != null && car.wallDriveT > 0 && frand() < 0.6) spawnFx("spark", car.x, car.y, 0.3, 1, { speed: 4 });
      /* countdown: engines shudder on the line */
      if (match.state === "countdown" && !S.rm) jc.sy = 1 + (Math.floor(timeNow * 24) & 1 ? 0.03 : -0.01);
      else jc.sy += (1 - jc.sy) * Math.min(1, 13 * dt);
    }
    /* floodlights recover from a brown-out */
    if (S.lightFlicker < 1) {
      S.lightFlicker = Math.min(1, S.lightFlicker + dt * (S.lightFlicker < 0.62 ? 0.1 : 0.5));
      if (S.lightFlicker >= 0.62 && !J.lightsOutPlayed) { J.lightsOutPlayed = true; if (live) audio.play("lights_on"); }
    }
  }

  /* ---------------- menu actions ---------------- */
  function act(a) {
    audio.init();
    if (!a) return;
    if (a === "playMatch") { audio.play("ui_ok"); S.screen = "arena"; S.screenT = 0; S.focus = "arenaNext"; }
    else if (a === "arenaNext") { audio.play("ui_ok"); S.screen = "matchSetup"; S.screenT = 0; S.focus = "kickoff"; }
    else if (a === "arenaBack") { audio.play("ui_back"); S.screen = "arena"; S.screenT = 0; S.focus = "arenaNext"; }
    else if (a.indexOf("arena:") === 0) { S.arena = arenaOf(a.slice(6)).id; dress(); audio.play("ui_toggle", 1); save(); }
    else if (a === "garage") { audio.play("ui_ok"); S.screen = "garage"; S.screenT = 0; S.preview = S.skin; S.focus = "skin:" + S.skin; }
    else if (a.indexOf("skin:") === 0) {
      /* a locked one can be looked at, not worn */
      S.preview = a.slice(5);
      const open = events.paintOpen(S.preview, S.stats);
      if (open) { S.skin = S.preview; dress(); save(); }
      audio.play("ui_toggle", open ? 1 : 0);
    }
    else if (a === "freePlay") { audio.play("ui_ok"); startMatch("free"); }
    else if (a === "settings") { audio.play("ui_ok"); S.screen = "settings"; S.screenT = 0; S.focus = "toggleSound"; }
    else if (a === "controls") { audio.play("ui_ok"); S.screen = "controls"; S.screenT = 0; S.focus = "menu"; }
    else if (a === "menu") { audio.play("ui_back"); gotoMenu(); }
    else if (a.indexOf("diff:") === 0) { S.difficulty = +a.slice(5); audio.play("ui_toggle", 1); save(); }
    else if (a === "assisted") { S.assisted = true; audio.play("ui_toggle", 1); save(); }
    else if (a === "classic") { S.assisted = false; audio.play("ui_toggle", 0); save(); }
    else if (a === "kickoff") { audio.play("ui_ok"); startMatch("match"); }
    else if (a === "toggleSound") { audio.setMuted(!audio.muted); audio.play("ui_toggle", audio.muted ? 0 : 1); save(); }
    else if (a === "toggleGuides") { S.guides = !S.guides; audio.play("ui_toggle", S.guides ? 1 : 0); save(); }
    else if (a === "cycleCam") {
      const i = (C.CAMS.indexOf(S.defaultCam) + 1) % C.CAMS.length;
      S.defaultCam = C.CAMS[i]; audio.play("ui_toggle", 1); save();
    }
    else if (a === "toggleTouch") { S.forceTouch = !S.forceTouch; audio.play("ui_toggle", S.forceTouch ? 1 : 0); save(); resize(); }
    else if (a === "pause") { setPaused(true); }
    else if (a === "resume") { setPaused(false); }
    else if (a === "restartMatch") { audio.play("ui_ok"); startMatch(match.mode); }
    else if (a === "quit") { audio.play("ui_back"); gotoMenu(); }
    else if (a === "rematch") { audio.play("ui_ok"); startMatch(S.fullTime && S.fullTime.mode === "free" ? "free" : "match"); }
    else if (a === "home") { try { if (homeEl && homeEl.href) window.location.href = homeEl.href; } catch (e) { /* */ } }
    else if (a === "boot") { gotoMenu(); }
  }
  function setPaused(v) {
    if (S.screen !== "playing" || S.paused === v) return;
    S.paused = v; S.screenT = 0; S.press = null;
    S.focus = v ? "resume" : null;
    audio.play(v ? "pause" : "resume");
    if (v) audio.engineStop();
    audio.music(v ? "menu" : match.overtime ? "tense" : "match");
  }

  /* ---------------- ways out: Back never leaves the site mid-view ----------------
     Chrome on Android skips history entries that were written without a
     touch, so entries are written ONLY from real presses (pointerup / key),
     never inside popstate. A run keeps NAV_RUN entries in hand and every Back in
     a match steps forward onto the last one again, so only presses that come
     faster than the page can answer use them up. */
  const NAV_RUN = 12;
  const nav = { depth: 0, ignore: 0, top: 0 };      // top: the last entry written by a press
  function navWant() {
    return S.screen === "menu" || S.screen === "boot" ? 0 : S.screen === "playing" ? NAV_RUN : S.screen === "matchSetup" ? 2 : 1;
  }
  function navArm() {
    try {
      if (nav.ignore > 0) return;
      /* one real press may write all the entries it wants (Chrome counts the press, not the entries) */
      while (nav.depth < navWant()) {
        window.history.pushState({ rtl: nav.depth + 1 }, "");
        nav.top = ++nav.depth;      // a new entry ends the list
      }
    } catch (e) { /* history unavailable: Back simply leaves */ }
  }
  function navDrop() {
    if (S.screen !== "menu" || nav.depth <= 0 || nav.ignore > 0) return;
    const n = nav.depth;
    try { nav.ignore++; nav.depth = 0; window.history.go(-n); navSettle(); } catch (e) { nav.ignore = 0; }
  }
  /* if the browser never reports our own unwind, stop waiting for it */
  function navSettle() {
    try { setTimeout(function () { nav.ignore = 0; }, 600); } catch (e) { nav.ignore = 0; }
  }
  function backAction() {
    if (S.screen === "matchSetup") { act("arenaBack"); return true; }
    if (S.screen === "arena" || S.screen === "garage" || S.screen === "settings" || S.screen === "controls" || S.screen === "fulltime") {
      audio.play("ui_back"); gotoMenu(); return true;
    }
    if (S.screen === "playing") { setPaused(!S.paused); return true; }
    return false;
  }
  function onPop(e) {
    const d = e && e.state && typeof e.state.rtl === "number" ? e.state.rtl : 0;
    if (nav.ignore > 0) {
      nav.ignore--; nav.depth = d;
      /* a slow phone: a card or a match was opened while the title was still putting its
         history in order, so nothing was written for it. Step onto the old entries instead. */
      const to = Math.min(nav.top, navWant());
      if (nav.ignore === 0 && to > d) { try { window.history.go(to - d); } catch (err) { /* history unavailable */ } }
      return;
    }
    const back = d < nav.depth;
    nav.depth = d;
    if (!back) return;
    const inMatch = S.screen === "playing";
    backAction(); navDrop();
    /* the match goes on: step forward onto the last entry again.
       Nothing new is written, so Back again and again stays in the match. */
    if (inMatch && nav.top > d) { try { window.history.go(nav.top - d); } catch (err) { /* history unavailable */ } }
  }

  /* ---------------- pointer + keys for menus ---------------- */
  let hitRegions = [];
  const hit = {
    add(x, y, w, h, action, o) {
      const r = { x, y, w, h, action, id: (o && o.id) || action, noFocus: !!(o && o.noFocus) };
      hitRegions.push(r);
      if (!r.noFocus) S.focusItems.push(r);
    },
  };
  function menuOpen() { return S.screen !== "playing" || S.paused; }
  function regionAt(e) {
    const r = canvas.getBoundingClientRect();
    const up = L.artCss * L.u;
    const ux = (e.clientX - r.left) / up, uy = (e.clientY - r.top) / up;
    for (let i = hitRegions.length - 1; i >= 0; i--) {
      const h = hitRegions[i];
      if (ux >= h.x && ux <= h.x + h.w && uy >= h.y && uy <= h.y + h.h) return h;
    }
    return null;
  }
  function onDown(e) {
    audio.init();
    if (S.screen === "boot") { act("boot"); return; }
    const h = regionAt(e);
    /* the sound button on a card cannot hold focus: pressing it must not take focus off the card */
    if (h) { S.press = h.id; if (menuOpen() && !h.noFocus) S.focus = h.id; }
  }
  function onMove(e) {
    if (!menuOpen() || (e.pointerType && e.pointerType !== "mouse")) return;
    const h = regionAt(e);
    if (h && S.focus !== h.id && !h.noFocus) S.focus = h.id;
  }
  function onUp(e) {
    const h = regionAt(e);
    const was = S.press; S.press = null;
    if (h && was === h.id) act(h.action);
    navArm();
    navDrop();
  }
  function moveFocus(dx, dy) {
    const items = S.focusItems;
    if (!items.length) return;
    let cur = null;
    for (let i = 0; i < items.length; i++) if (items[i].id === S.focus) cur = items[i];
    if (!cur) { S.focus = items[0].id; audio.play("ui_move"); return; }
    const cx = cur.x + cur.w / 2, cy = cur.y + cur.h / 2;
    let best = null, bestD = 1e9;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it === cur) continue;
      const ox = it.x + it.w / 2 - cx, oy = it.y + it.h / 2 - cy;
      const along = ox * dx + oy * dy, across = Math.abs(ox * dy) + Math.abs(oy * dx);
      if (along < 2) continue;
      const d = along + across * 2.5;
      if (d < bestD) { bestD = d; best = it; }
    }
    /* nothing further that way (HOME / MUTE sit alone at the edge): Up or Down wraps back to the first control */
    if (!best && dy !== 0 && items[0] !== cur) best = items[0];
    if (best) { S.focus = best.id; audio.play("ui_move"); }
    /* someone who came by Tab and goes on with the arrows: the old outline must not stay behind */
    const a = document.activeElement;
    if (a && a.blur && ((fsEl && a === fsEl) || (homeEl && a === homeEl && S.focus !== "home"))) a.blur();
  }
  function onKey(e) {
    const k = input.keyName(e);
    audio.init();
    if (S.screen === "boot") { act("boot"); navArm(); return; }
    /* the full-screen button reached by Tab: OK belongs to it, not to the menu behind it */
    if (fsEl && document.activeElement === fsEl && menuOpen() && (k === "Enter" || k === "NumpadEnter" || k === "Space")) return;
    if (k === "Escape" || k === "Backspace" || k === "BrowserBack") {
      if (backAction()) { if (e.preventDefault) e.preventDefault(); navDrop(); }
      return;
    }
    if (k === "KeyP" && S.screen === "playing") { setPaused(!S.paused); navArm(); return; }
    if (!menuOpen()) { navArm(); return; }       // gameplay keys belong to input
    if (k === "Enter" || k === "NumpadEnter" || k === "Space") {
      let a = null;
      for (let i = 0; i < S.focusItems.length; i++) if (S.focusItems[i].id === S.focus) a = S.focusItems[i].action;
      if (a) { S.press = null; act(a); }
      if (e.preventDefault) e.preventDefault();
    } else if (k === "ArrowDown" || k === "KeyS") { moveFocus(0, 1); if (e.preventDefault) e.preventDefault(); }
    else if (k === "ArrowUp" || k === "KeyW") { moveFocus(0, -1); if (e.preventDefault) e.preventDefault(); }
    else if (k === "ArrowLeft" || k === "KeyA") { moveFocus(-1, 0); if (e.preventDefault) e.preventDefault(); }
    else if (k === "ArrowRight" || k === "KeyD") { moveFocus(1, 0); if (e.preventDefault) e.preventDefault(); }
    else if (k === "KeyR" && S.screen === "playing" && S.paused) act("restartMatch");
    navArm();
    navDrop();
  }

  /* ---------------- touch overlay ---------------- */
  function ensureTouch() {
    const want = wantTouch();
    if (want !== L.touch) resize();
    S.touchMode = want;
    /* controls only in a live match: on menus they would eat menu taps */
    const show = want && S.screen === "playing" && !S.paused;
    if (want && !touchEl) {
      touchEl = ui.touchOverlay(document.body, show);
      input.bindTouch(touchEl);
      /* cam + pause buttons route to intents */
      touchEl.querySelector('[data-btn="cam"]').addEventListener("touchstart", (e) => {
        e.preventDefault(); input.state.camToggle = true;
      }, { passive: false });
      touchEl.querySelector('[data-btn="pause"]').addEventListener("touchstart", (e) => {
        e.preventDefault(); input.state.pauseToggle = true;
      }, { passive: false });
      placeDom();
    } else if (touchEl) {
      const disp = show ? "block" : "none";
      if (touchEl.style.display !== disp) {
        touchEl.style.display = disp;
        if (!show) {
          /* a hidden overlay may never see the touchend: drop held input */
          const T = input.touch;
          T.stick.id = null; T.stick.dx = 0; T.stick.dy = 0;
          for (const k in T.btn) T.btn[k] = false;
        }
      }
    }
  }

  /* ---------------- full-screen toggle (phones have no F11) ----------------
     A real <button> outside the touch overlay: the overlay's [data-btn]
     touchstart preventDefault used to swallow its click, so on phones the
     old button was dead. Touch + supported only (never a dead button on
     iPhone Safari). The canvas draws it; the button is the hit area. */
  const fsOn = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const fsOk = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  function fsSync() {
    const on = fsOn();
    S.fsOn = on;
    fsEl.classList.toggle("on", on);
    fsEl.setAttribute("aria-pressed", on ? "true" : "false");
    fsEl.setAttribute("aria-label", on ? "Exit full screen" : "Full screen");
  }
  function fsToggle() {
    const d = document, el = d.documentElement;
    try {
      const p = fsOn()
        ? (d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen && d.webkitExitFullscreen())
        : (el.requestFullscreen ? el.requestFullscreen({ navigationUI: "hide" })
          : el.webkitRequestFullscreen && el.webkitRequestFullscreen());
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* refused: stay as we are */ }
  }
  function setupFullscreen() {
    fsEl = document.getElementById("rtl-fs");
    if (!fsEl || !fsEl.classList) { fsEl = null; return; }
    const stop = (e) => e.stopPropagation();   // never a game or menu tap
    fsEl.addEventListener("pointerdown", stop);
    fsEl.addEventListener("touchstart", stop, { passive: true });
    fsEl.addEventListener("click", (e) => { e.stopPropagation(); fsToggle(); if (e.detail && fsEl.blur) fsEl.blur(); });   // a finger leaves no focus behind
    /* also follows the Android back gesture leaving full screen */
    document.addEventListener("fullscreenchange", fsSync);
    document.addEventListener("webkitfullscreenchange", fsSync);
    fsSync();
  }

  /* ---------------- title camera: a slow broadcast follow ---------------- */
  function menuCam(dt) {
    const w = camState.vw, h = camState.vh;
    const adapt = m.clamp(w / (C.CAR_CAM.refW || 1264), 0.55, 1.6);
    const tz = C.CAR_CAM.zoom * adapt * 0.6;
    const lx = S.rm ? 34 : m.clamp(ball.x * 0.7 + 34 * 0.3, 12, 56);
    const ly = S.rm ? 52.5 : m.clamp(ball.y * 0.8 + 52.5 * 0.2, 14, 91);
    const rot = -Math.PI / 4, sq = 0.8;
    const c = Math.cos(rot), s = Math.sin(rot);
    const tx = w / 2 - (lx * c - ly * s) * tz;
    const ty = h * 0.56 - (lx * s + ly * c) * sq * tz;
    const first = !camState.menuReady;
    camState.menuReady = true;
    camState.rot = rot; camState.sq = sq;
    camState.zoom = first ? tz : m.damp(camState.zoom, tz, 2, dt);
    camState.ox = first ? tx : m.damp(camState.ox, tx, 1.6, dt);
    camState.oy = first ? ty : m.damp(camState.oy, ty, 1.6, dt);
    camState.shakeT = 0;
  }

  /* ---------------- main loop ---------------- */
  function runSim(dt) {
    /* fixed-dt accumulator
       SPIRAL FIX: frame() clamps dt to 0.1s = 12 sim steps at 1/120, but the
       loop only ran 8, so any frame slower than 66.7ms let `acc` grow faster
       than it drained — permanent slow motion plus input drift. Cap the
       accumulator too so a stall can never bank more than one frame. */
    acc += dt;
    acc = Math.min(acc, C.FIXED_DT * 12);
    let steps = 0;
    /* HIT-STOP: on a big hit, drop a few sim ticks so the impact lands with
       weight. Implemented as SKIPPED TICKS, never a scaled dt — scaling dt
       would make the simulation input-rate dependent and break determinism
       (see the deterministic-test flags in docs/CONTRACT.md). */
    if (hitStopT > 0) {
      hitStopT -= dt;
    } else {
      const mode = match.mode, scr = S.screen;
      while (acc >= C.FIXED_DT && steps < 12) {
        simTick(C.FIXED_DT);
        acc -= C.FIXED_DT; steps++;
        if (S.screen !== scr || match.mode !== mode) break; // match ended / restarted inside tick
      }
    }
  }

  function frame(t) {
    requestAnimationFrame(frame);
    if (!ctx) return;
    const raw = t - lastT;
    const dt = Math.min(raw / 1000 || 0.016, 0.1);
    lastT = t; timeNow += dt; S.screenT += dt;
    govern(raw);

    /* global intents */
    const st = input.state;
    if (st.muteToggle) { st.muteToggle = false; audio.setMuted(!audio.muted); save(); }
    if (S.screen === "playing") {
      if (st.pauseToggle) { st.pauseToggle = false; setPaused(!S.paused); }
      if (st.camToggle) {
        st.camToggle = false;
        if (!S.paused && cam.toggle(camState)) audio.play("cam");
      }
    } else {
      st.pauseToggle = false; st.camToggle = false;
    }
    st.restart = false; st.enter = false;
    S.muted = audio.muted;

    ensureTouch();
    if (S.fade > 0) S.fade = Math.max(0, S.fade - dt);
    if (homeEl) homeEl.style.display = S.screen === "menu" ? "block" : "none";
    if (fsEl) fsEl.style.display = S.touchMode && fsOk() && !(S.screen === "playing" && S.paused) ? "block" : "none";
    S.fsShown = !!(fsEl && S.touchMode && fsOk());

    /* menus rebuild their press targets every frame */
    hitRegions = []; S.focusItems = [];

    const playing = S.screen === "playing";
    if (playing && !S.paused) {
      runSim(dt);
      if (S.screen === "playing") {
        stepFx(dt);
        stepJuice(dt);
        computeGuide();
        pushTrail();
        /* camera */
        if (S.rm) camState.shakeT = 0;
        cam.update(camState, cars[0], ball, dt, {
          w: camState.vw, h: camState.vh,
          /* hold on the scoring mouth during the goal freeze so the player
             actually sees the celebration instead of the kickoff */
          goalFocus: (match.state === "goal" && S.goalFocus) ? S.goalFocus : null,
        });
        camState.menuReady = false;
        const car = cars[0];
        audio.engine(dt, {
          active: !car.demo.active, speed: Math.hypot(car.vx, car.vy),
          boost: car.boostHeld ? 1 : 0, boosting: car.boostHeld, onGround: car.onGround,
        });
      }
    } else if (!playing && S.screen !== "fulltime") {
      /* live title: the attract derby keeps playing */
      runSim(dt);
      stepFx(dt);
      stepJuice(dt);
      pushTrail();
      guide.active = false;
      menuCam(dt);
    } else if (S.screen === "fulltime") {
      stepFx(dt);
      S.ftT += dt;
      J.hype = m.damp(J.hype, S.won === "loss" ? 0.15 : 0.9, 2, dt);
      J.flash = Math.max(0, J.flash - dt * 4.5);
      J.boardsGoal = false;
      fullTimeBeats();
    }
    audio.crowd(dt, { active: !(playing && S.paused), excite: J.hype });

    draw();
  }

  /* result card timeline: each beat lands once, with its own sound */
  function fullTimeBeats() {
    const beats = [0.45, 0.75, 1.15];
    while (S.ftBeat < beats.length && S.ftT >= beats[S.ftBeat]) {
      if (S.ftBeat < 2) audio.play("score_slam");
      else { audio.play("stamp"); audio.play(S.won === "win" ? "win" : S.won === "loss" ? "lose" : "draw"); }
      S.ftBeat++;
    }
    const n = S.fullTime ? S.fullTime.lines.length : 0;
    while (S.ftBeat >= 3 && S.ftBeat < 3 + n && S.ftT >= 1.5 + (S.ftBeat - 3) * 0.09) {
      audio.play("score_tick", S.ftBeat - 3);
      S.ftBeat++;
    }
  }

  const view = {
    w: 0, h: 0, x0: 0, y0: 0, f: 1, cam: drawCam, cars, ball, match, fx,
    lightFlicker: 1, time: 0, guides: null, trail: trailView, pads: null,
    q: 2, rm: false, juice: J, clip: false, playerCar: cars[0],
  };
  const hudView = { L, match, time: 0, cam: camState, playerCar: cars[0], cars, ball, touchMode: false, w: 0, h: 0 };

  function draw() {
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    const playing = S.screen === "playing";
    /* menus use the whole buffer; a match uses the play viewport */
    const full = !playing;
    drawCam.ox = camState.ox + (S.rm ? 0 : J.kickX); drawCam.oy = camState.oy + (S.rm ? 0 : J.kickY);
    drawCam.zoom = camState.zoom; drawCam.rot = camState.rot; drawCam.sq = camState.sq;
    view.f = L.f; view.lightFlicker = S.lightFlicker; view.time = timeNow;
    view.guides = playing && guide.active ? guide : null;
    view.pads = pads; view.q = Q.level; view.rm = S.rm;
    if (full) {
      /* the camera framed the play viewport: keep its centre, fill the buffer.
         Sideways, the title's menu column sits on the left, so the action
         shifts right into the clear part of the picture. */
      let x0 = Math.round(L.vw / 2 - L.play.w / 2);
      const y0 = Math.round(L.vh / 2 - L.play.h / 2);
      if (S.screen !== "fulltime" && L.vw > L.vh * 1.1) x0 += Math.round(L.vw * 0.17);
      drawFull(x0, y0);
    } else {
      view.x0 = L.play.x; view.y0 = L.play.y; view.w = L.play.w; view.h = L.play.h;
      view.clip = L.deck !== "none";
      render.drawScene(ctx, view);
    }
    ctx.setTransform(L.u, 0, 0, L.u, 0, 0);
    hudView.time = timeNow; hudView.touchMode = S.touchMode; hudView.w = L.UW; hudView.h = L.UH;
    if (playing) {
      ui.hud(ctx, hudView, S, hit);
      if (S.paused) ui.drawMenu(ctx, hudView, S, hit, "paused");
    } else {
      ui.drawMenu(ctx, hudView, S, hit);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    /* into a match from black, so the cut is not a jolt */
    if (S.fade > 0 && !S.rm) {
      ctx.fillStyle = "rgba(7,10,16," + Math.min(1, S.fade / 0.35).toFixed(3) + ")";
      ctx.fillRect(0, 0, L.vw, L.vh);
    }
    if (L.domDirty) { L.domDirty = false; placeDom(); }
  }
  /* menu scene: camera offset keeps its viewport-relative origin, but the
     scene fills (and is culled against) the whole buffer */
  const fullView = Object.assign({}, view);
  function drawFull(x0, y0) {
    fullView.cam = fullCam; fullView.f = 1;
    fullCam.ox = drawCam.ox * L.f + x0; fullCam.oy = drawCam.oy * L.f + y0;
    fullCam.zoom = drawCam.zoom * L.f; fullCam.rot = drawCam.rot; fullCam.sq = drawCam.sq;
    fullView.x0 = 0; fullView.y0 = 0; fullView.w = L.vw; fullView.h = L.vh; fullView.clip = false;
    fullView.lightFlicker = view.lightFlicker; fullView.time = view.time; fullView.guides = null;
    fullView.pads = view.pads; fullView.q = view.q; fullView.rm = view.rm;
    fullView.trail = trailView; fullView.juice = J; fullView.fx = fx;
    render.drawScene(ctx, fullView);
  }
  const fullCam = { ox: 0, oy: 0, zoom: 1, rot: -Math.PI / 4, sq: 0.8 };

  /* A menu acts when the finger lifts, so the title and its iMidlalo link can be in
     place before the browser makes that same tap's click: the link only opens for a
     press that began on it (a keyboard or remote click has no count). */
  function guardLink(el) {
    let pressed = false;
    el.addEventListener("pointerdown", () => { pressed = true; });
    el.addEventListener("click", (e) => { if (e.detail && !pressed) e.preventDefault(); pressed = false; });
  }

  /* ---------------- boot ---------------- */
  function boot() {
    load();
    camState.mode = S.defaultCam;
    canvas = document.getElementById("game");
    homeEl = document.getElementById("rtl-home");
    probeEl = document.getElementById("rtl-safe");
    setupFullscreen();
    ctx = canvas.getContext("2d");
    try {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      S.rm = !!mq.matches;
      const onRm = function () { S.rm = !!mq.matches; };
      if (mq.addEventListener) mq.addEventListener("change", onRm);
      else if (mq.addListener) mq.addListener(onRm);
    } catch (e) { S.rm = false; }
    RTL.spr.bake();
    art.bake();
    resize();
    input.attach(canvas);
    window.addEventListener("resize", resize);
    window.addEventListener("orientationchange", () => setTimeout(resize, 120));
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    /* window-level so every real press (also on the touch controls) can
       write its one history entry */
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", () => { S.press = null; });
    window.addEventListener("keydown", onKey);
    window.addEventListener("popstate", onPop);
    if (homeEl && homeEl.addEventListener) {
      homeEl.addEventListener("focus", () => { S.focus = "home"; });
      guardLink(homeEl);
    }
    /* a reload inside a pushed entry: fall back to the base entry */
    try {
      const hs = window.history.state;
      if (hs && typeof hs.rtl === "number" && hs.rtl > 0) { nav.ignore++; nav.top = hs.rtl; window.history.go(-hs.rtl); navSettle(); }
    } catch (e) { /* */ }
    /* pause on hide; never bank a giant frame on return */
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (S.screen === "playing" && !S.paused) setPaused(true);
        audio.engineStop(); audio.crowdStop();
      } else lastT = performance.now();
    });
    audio.music("none");
    S.screen = "menu"; S.focus = "playMatch";
    startAttract();
    try { window.dispatchEvent(new Event("rtl:booted")); } catch (e) { /* old browsers */ }
    requestAnimationFrame((t) => { lastT = t; requestAnimationFrame(frame); });
  }

  /* QA/debug handle (harmless in prod, used by automated verification) */
  const QA = { get match() { return match; }, get cars() { return cars; }, get ball() { return ball; },
    get cam() { return camState; }, get ui() { return S; }, get fx() { return fx; }, get hitStopT() { return hitStopT; },
    get layout() { return L; }, get quality() { return Q; }, get nav() { return nav; }, get juice() { return J; },
    get hits() { return hitRegions; },
    startMatch, endMatch, act, backAction, frame, draw, resize };

  if (typeof document !== "undefined") {
    const start = () => boot();
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
  }

  return { boot, startMatch, act, QA, S, save, load, guardLink };
})(RTL.C, RTL.mathx, RTL.world, RTL.sim, RTL.ai, RTL.events,
     RTL.audio, RTL.input, RTL.camera, RTL.ui, RTL.render, RTL.art);
