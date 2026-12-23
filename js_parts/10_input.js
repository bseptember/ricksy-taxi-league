/* ==========================================================================
   RICKSY TAXI LEAGUE — 10_input.js
   Keyboard + mouse + touch + TV remote -> RTL.input.state snapshot each frame.
   Mobile-first: virtual stick + action buttons, safe-area aware.
   Owns its listeners; exposes dispose().
   TV remotes (arrows, Enter, Back) often send no `code`, only a keyCode,
   so every key goes through keyName().
   ========================================================================== */
"use strict";

RTL.input = (function (C, m) {
  const state = {
    /* unified per-frame action state */
    throttle: 0, steer: 0,
    boost: false, jump: false, shoot: false, carry: false, brake: false,
    /* UI intents (consumed by main each frame) */
    camToggle: false, pauseToggle: false,
    /* raw */
    keys: {}, pointerDown: false,
  };

  /* touch UI state written by ui module / DOM overlay */
  const touch = {
    active: false,           // touch mode engaged?
    stick: { id: null, cx: 0, cy: 0, dx: 0, dy: 0 },
    btn: { boost: false, jump: false, shoot: false, carry: false },
    btnIds: {},
  };

  /* ---- keyboard ---- */
  const KEYMAP = {
    KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down",
    KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right",
    Space: "jump", KeyF: "shoot", KeyC: "carry",
    KeyG: "fly", KeyV: "brake",
    ShiftLeft: "boost", ShiftRight: "boost",
  };
  /* keyCode -> code, for browsers and remotes that leave `code` empty */
  const CODES = { 8: "Backspace", 13: "Enter", 16: "ShiftLeft", 27: "Escape", 32: "Space",
    37: "ArrowLeft", 38: "ArrowUp", 39: "ArrowRight", 40: "ArrowDown",
    461: "BrowserBack", 10009: "BrowserBack" };
  function keyName(e) {
    const kc = e.keyCode || e.which || 0;
    if (kc === 10009 || kc === 461) return "BrowserBack";
    if (e.code) return e.code;
    if (CODES[kc]) return CODES[kc];
    if (kc >= 65 && kc <= 90) return "Key" + String.fromCharCode(kc);
    if (e.key === "GoBack" || e.key === "BrowserBack") return "BrowserBack";
    return e.key || "";
  }
  const onKey = (e, down) => {
    const code = keyName(e);
    const k = KEYMAP[code];
    /* one-button play for a TV remote: Enter shoots on the press and
       boosts while held (arrows drive) */
    if (code === "Enter" || code === "NumpadEnter") {
      if (down && !state.boostKey2) state.shootEdge = true;
      state.boostKey2 = down;
    }
    if (k) {
      if (down && (k === "jump" || k === "shoot" || k === "carry")) {
        if (!state[k]) state[k + "Edge"] = true;  // edge latch, main consumes
      }
      state[k] = down;
      if (k !== "boost" && k !== "fly" && k !== "brake" && e.preventDefault) e.preventDefault();
    }
    /* meta keys (pause and Back belong to main: one owner, no double toggle) */
    if (down) {
      if (code === "KeyB") state.camToggle = true;      // B = toggle camera
      if (code === "KeyM") state.muteToggle = true;
      if (code === "Enter") state.enter = true;
      if (code === "KeyR") state.restart = true;
    }
  };
  const kd = (e) => onKey(e, true);
  const ku = (e) => onKey(e, false);
  /* alt-tab / tab switch never delivers the keyup: drop everything held,
     or the taxi keeps driving/boosting on return */
  const releaseAll = () => {
    for (const k in KEYMAP) state[KEYMAP[k]] = false;
    state.pointerDown = false; state.boostKey2 = false;
    touch.stick.id = null; touch.stick.dx = 0; touch.stick.dy = 0;
    for (const b in touch.btn) touch.btn[b] = false;
  };
  const onVis = () => { if (document.hidden) releaseAll(); };

  /* ---- mouse (desktop: LMB = boost, RMB = jump alt) ---- */
  let canvasEl = null;
  const onMD = (e) => {
    if (!canvasEl) return;
    if (e.button === 0) { state.boost = true; state.pointerDown = true; }
    if (e.button === 2) onKey({ code: "Space", preventDefault() {} }, true);
  };
  const onMU = (e) => {
    if (e.button === 0) { state.boost = false; state.pointerDown = false; }
    if (e.button === 2) onKey({ code: "Space", preventDefault() {} }, false);
  };
  const onCtx = (e) => e.preventDefault();

  const STICK_R = 46;   // CSS px of thumb travel for full lock
  const STICK_DEAD = 0.14, STICK_FULL = 0.85;   // a resting thumb does nothing; full speed just short of the edge
  /* raw thumb offset (-1..1 each way) to what the taxi gets */
  function shapeStick(x, y) {
    const len = Math.hypot(x, y);
    if (len <= STICK_DEAD) return { x: 0, y: 0 };
    const k = Math.min(1, (len - STICK_DEAD) / (STICK_FULL - STICK_DEAD)) / len;
    return { x: x * k, y: y * k };
  }
  /* ---- touch (registered on overlay elements by 12_ui via RTL.input.bindTouch) ---- */
  function bindTouch(el) {
    const r = () => el.getBoundingClientRect();
    /* virtual stick */
    const sDown = (e) => {
      /* one thumb owns the stick; a second finger is never a new stick */
      if (touch.stick.id !== null) return;
      const b = r();
      touch.active = true;
      const t = e.changedTouches[0];
      touch.stick.id = t.identifier;
      touch.stick.cx = t.clientX; touch.stick.cy = t.clientY;
      touch.stick.px = t.clientX; touch.stick.py = t.clientY;
      touch.stick.dx = 0; touch.stick.dy = 0;
      e.preventDefault();
    };
    const sMove = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === touch.stick.id) {
          let dx = t.clientX - touch.stick.cx, dy = t.clientY - touch.stick.cy;
          let len = Math.hypot(dx, dy) || 1;
          if (len > STICK_R) {
            /* the stick follows a thumb that wanders off, so turning back is a short move, not a long one */
            touch.stick.cx += dx * (len - STICK_R) / len; touch.stick.cy += dy * (len - STICK_R) / len;
            dx = dx * STICK_R / len; dy = dy * STICK_R / len; len = STICK_R;
          }
          touch.stick.dx = dx / STICK_R;
          touch.stick.dy = dy / STICK_R;
          touch.stick.px = t.clientX; touch.stick.py = t.clientY;
        }
      }
      e.preventDefault();
    };
    const sUp = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === touch.stick.id) {
          touch.stick.id = null; touch.stick.dx = 0; touch.stick.dy = 0;
        }
      }
      e.preventDefault();
    };
    /* stick only: button touches bubble up to the overlay and used to
       steal the stick (steering froze while BOOST was held) */
    (el.querySelector("#rtl-stick") || el).addEventListener("touchstart", sDown, { passive: false });
    el.addEventListener("touchmove", sMove, { passive: false });
    el.addEventListener("touchend", sUp, { passive: false });
    el.addEventListener("touchcancel", sUp, { passive: false });

    /* action buttons live in DOM with data-btn="boost|jump|shoot|carry" */
    el.querySelectorAll("[data-btn]").forEach((btn) => {
      const key = btn.dataset.btn;
      const on = (e) => {
        e.preventDefault();
        touch.btn[key] = true;
        if (key === "jump" || key === "shoot" || key === "carry") state[key + "Edge"] = true;
      };
      const off = (e) => { e.preventDefault(); touch.btn[key] = false; };
      btn.addEventListener("touchstart", on, { passive: false });
      btn.addEventListener("touchend", off, { passive: false });
      btn.addEventListener("touchcancel", off, { passive: false });
      /* mouse for desktop testing of the overlay */
      btn.addEventListener("mousedown", on);
      btn.addEventListener("mouseup", off);
    });
    return el;
  }

  /** per-frame snapshot — merges kb/mouse/touch into the sim input shape */
  function sample(out) {
    const k = state;
    let throttle = 0, steer = 0;
    if (k.up) throttle += 1;
    if (k.down) throttle -= 1;
    if (k.left) steer -= 1;
    if (k.right) steer += 1;
    /* touch stick overrides (stick up = throttle, left/right = steer) */
    if (touch.stick.id !== null) {
      const v = shapeStick(touch.stick.dx, touch.stick.dy);
      throttle = -v.y;
      steer = v.x;
    }
    out.throttle = m.clamp(throttle, -1, 1);
    out.steer = m.clamp(steer, -1, 1);
    out.boost = !!(k.boost || k.boostKey2 || touch.btn.boost);
    out.jump = !!(k.jump || touch.btn.jump);
    out.shoot = !!(k.shoot || touch.btn.shoot);
    out.carry = !!(k.carry || touch.btn.carry);
    out.brake = !!k.brake;
    out.fly = !!k.fly;
    /* consume edges */
    out.jumpEdge = !!k.jumpEdge; k.jumpEdge = false;
    out.shootEdge = !!k.shootEdge; k.shootEdge = false;
    out.carryEdge = !!k.carryEdge; k.carryEdge = false;
    /* UI intents */
    out.camToggle = k.camToggle; k.camToggle = false;
    out.pauseToggle = k.pauseToggle; k.pauseToggle = false;
    out.muteToggle = k.muteToggle; k.muteToggle = false;
    out.enter = k.enter; k.enter = false;
    out.restart = k.restart; k.restart = false;
    return out;
  }

  function attach(el) {
    canvasEl = el;
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    el.addEventListener("mousedown", onMD);
    window.addEventListener("mouseup", onMU);
    el.addEventListener("contextmenu", onCtx);
    window.addEventListener("blur", releaseAll);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVis);
  }
  function dispose() {
    window.removeEventListener("keydown", kd);
    window.removeEventListener("keyup", ku);
    window.removeEventListener("blur", releaseAll);
    if (typeof document !== "undefined" && document.removeEventListener) document.removeEventListener("visibilitychange", onVis);
    if (canvasEl) {
      canvasEl.removeEventListener("mousedown", onMD);
      canvasEl.removeEventListener("mouseup", onMU);
      canvasEl.removeEventListener("contextmenu", onCtx);
    }
  }

  /** forget latched presses (a menu press must never fire in the match) */
  function flush() {
    state.jumpEdge = false; state.shootEdge = false; state.carryEdge = false;
    state.camToggle = false; state.pauseToggle = false; state.enter = false; state.restart = false;
  }

  return { state, touch, sample, attach, dispose, bindTouch, keyName, flush, shapeStick, STICK_R, STICK_DEAD };
})(RTL.C, RTL.mathx);
