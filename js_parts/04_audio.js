/* ==========================================================================
   RICKSY TAXI LEAGUE — 04_audio.js
   Web Audio synthesis for the "16-bit football TV broadcast" skin. ZERO files.

     play(name, x)      one-shot SFX (table below), x = optional intensity
     engine(dt, opts)   continuous player engine voice
     crowd(dt, opts)    continuous stadium crowd bed (+ distant vuvuzela toots)
     music(state)       generative bed: 'menu' | 'match' | 'tense' | 'none'

   MIX:  one-shots + engine ─┐
         music -> musicBus ──┼─> compressor -> master -> destination
         crowd -> crowdBus ──┘
   Music and crowd sit on their own (quiet) gain buses, so the SFX and the
   engine always read on top; the shared compressor ducks the beds a little
   under a big hit, the way a broadcast mix does.

   HARD RULES
   - every entry point try/catch'd — audio can never break gameplay.
   - nothing is created and nothing sounds before init() (first user press).
   - Chrome 63 syntax only (no ?. / ?? / bare catch), reads RTL.C only.
   - no per-frame node creation: continuous voices are built once and steered
     at 25 Hz with setTargetAtTime; every one-shot stop()s all its sources.
   ========================================================================== */
"use strict";

RTL.audio = (function (C) {
  let ac = null;          // AudioContext
  let master = null;
  let comp = null;
  let musicBus = null;    // music sits here (quiet bed)
  let crowdBus = null;    // crowd bed + distant toots sit here
  let noiseBuf = null;
  let broken = false;     // context failed -> permanent no-op
  let musicState = "none";
  let schedTimer = null;
  let nextBeat = 0;       // next scheduled 16th-note time
  let beatNo = 0;
  let muted = false;
  let lastBoost = -1;

  const MASTER_GAIN = 0.5;
  const MUSIC_GAIN = 0.38;   // music is a bed: ~38% of its pre-broadcast level
  const CROWD_GAIN = 0.5;
  const hasOwn = Object.prototype.hasOwnProperty;

  const now = () => { try { return ac ? ac.currentTime : 0; } catch (e) { return 0; } };

  /* small local math — audio.js may only READ RTL.C, so it deliberately does
     not pull RTL.mathx (module load order + purity of the audio surface). */
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const num = (v) => (typeof v === "number" && isFinite(v) ? v : 0);
  /** optional numeric arg with a default / the same clamped to 0..1 */
  const arg = (x, def) => (typeof x === "number" && isFinite(x) ? x : def);
  const arg01 = (x, def) => clamp01(arg(x, def));
  /** frame-rate independent exponential approach */
  function damp(cur, tgt, rate, dt) { return cur + (tgt - cur) * (1 - Math.exp(-rate * dt)); }
  /** per-trigger pitch variation, about +-4%: repeats never sound identical */
  function detune() { return 1 + (Math.random() * 2 - 1) * 0.04; }

  function init() {
    if (ac || broken) { resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { broken = true; return; }
      ac = new AC();
      comp = ac.createDynamicsCompressor();
      master = ac.createGain();
      master.gain.value = muted ? 0 : MASTER_GAIN;   // honour a mute restored before init
      comp.connect(master);
      master.connect(ac.destination);
      musicBus = ac.createGain(); musicBus.gain.value = MUSIC_GAIN; musicBus.connect(comp);
      crowdBus = ac.createGain(); crowdBus.gain.value = CROWD_GAIN; crowdBus.connect(comp);
      /* shared noise buffer (2 s white noise; one-shots start at random offsets) */
      noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      /* music scheduler runs always; gated by musicState / mute / ctx state */
      nextBeat = ac.currentTime + 0.1;
      schedTimer = setInterval(schedule, 100);
      document.addEventListener("visibilitychange", () => {
        try {
          if (document.hidden) {
            if (ac) { const p = ac.suspend(); if (p && p.catch) p.catch(() => {}); }
          } else resume();
        } catch (e) { /* */ }
      });
    } catch (e) {
      broken = true; ac = null;
    }
  }

  function resume() {
    try {
      if (ac && ac.state === "suspended") {
        const p = ac.resume();
        if (p && p.catch) p.catch(() => {});
      }
    } catch (e) { /* */ }
  }

  /* ---------- one-shot voice bookkeeping ----------
     Every helper books the stop time of the sources it starts; play() turns
     that into one "live one-shot" entry so the caps below can be enforced
     without tracking nodes. */
  const SHOT_MAX = 24;      // global cap on simultaneously live one-shots
  const SHOT_GAP = 0.03;    // same name re-triggered inside 30 ms is dropped
  const shotEnds = [];      // end time of every live one-shot
  const shotLast = {};      // name -> last trigger time
  let voiceEnd = 0;         // latest stop time booked during the current build
  function book(tEnd) { if (tEnd > voiceEnd) voiceEnd = tEnd; }

  /* ---------- tiny synth helpers ---------- */
  /** percussive envelope: fast rise to peak, exponential fall */
  function env(gainNode, t0, a, peak, dec) {
    const g = gainNode.gain;
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a);
    g.exponentialRampToValueAtTime(0.0001, t0 + a + dec);
  }
  /** gated envelope: rise, hold at peak for `sus`, release */
  function envHold(gainNode, t0, a, peak, sus, rel) {
    const g = gainNode.gain;
    const p = Math.max(0.0002, peak);
    g.setValueAtTime(0.0001, t0);
    g.linearRampToValueAtTime(p, t0 + a);
    g.setValueAtTime(p, t0 + a + sus);
    g.linearRampToValueAtTime(0.0001, t0 + a + sus + rel);
  }
  /** plucked/percussive oscillator. f1 = optional glide target reached after
      fDur (default: the whole note). */
  function tone(type, f0, t0, dur, peak, f1, dest, atk, fDur) {
    const o = ac.createOscillator();
    const g = ac.createGain();
    const a = atk || 0.008;
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + (fDur || dur));
    env(g, t0, a, peak, dur);
    o.connect(g); g.connect(dest || comp);
    o.start(t0); o.stop(t0 + a + dur + 0.06);
    book(t0 + a + dur + 0.06);
  }
  /** gated (organ-like) oscillator note */
  function toneHold(type, f, t0, dur, peak, dest) {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t0);
    envHold(g, t0, 0.006, peak, dur, 0.05);
    o.connect(g); g.connect(dest || comp);
    o.start(t0); o.stop(t0 + dur + 0.1);
    book(t0 + dur + 0.1);
  }
  /** filtered noise burst. f1 = optional filter sweep target. */
  function nz(t0, dur, peak, filterType, freq, q, dest, f1, atk) {
    const src = ac.createBufferSource();
    src.buffer = noiseBuf; src.loop = true;
    const f = ac.createBiquadFilter();
    const a = atk || 0.005;
    f.type = filterType || "bandpass";
    f.frequency.value = freq || 1200;
    f.Q.value = q || 0.8;
    if (f1) {
      f.frequency.setValueAtTime(freq || 1200, t0);
      f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + a + dur);
    }
    const g = ac.createGain();
    env(g, t0, a, peak, dur);
    src.connect(f); f.connect(g); g.connect(dest || comp);
    src.start(t0, Math.random() * 1.5); src.stop(t0 + a + dur + 0.06);
    book(t0 + a + dur + 0.06);
  }
  /** sustained sawtooth chord through ONE shared filter (vuvuzela / groan /
      hum family). Pitch goes f*b0 -> f (first quarter) -> f*b1 (end). */
  function horn(t0, freqs, dur, peak, b0, b1, fType, fHz, fQ, dest) {
    const f = ac.createBiquadFilter();
    f.type = fType; f.frequency.value = fHz; f.Q.value = fQ;
    const g = ac.createGain();
    const rel = Math.min(0.25, dur * 0.4);
    envHold(g, t0, 0.05, peak, Math.max(0.01, dur - 0.05 - rel), rel);
    f.connect(g); g.connect(dest || comp);
    for (let i = 0; i < freqs.length; i++) {
      const o = ac.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(freqs[i] * b0, t0);
      o.frequency.linearRampToValueAtTime(freqs[i], t0 + dur * 0.25);
      o.frequency.linearRampToValueAtTime(Math.max(20, freqs[i] * b1), t0 + dur);
      o.connect(f);
      o.start(t0); o.stop(t0 + dur + 0.08);
    }
    book(t0 + dur + 0.08);
  }
  /** referee's pea whistle: two close tones (square + triangle) with a fast
      trill LFO on pitch AND amplitude, plus a breath-noise layer. ONE voice
      gated into several blasts. `blasts` = flat [offset, dur, offset, dur...] */
  function peaWhistle(t0, blasts, d) {
    const fA = 2180 * d, fB = 2330 * d;
    const oA = ac.createOscillator(), oB = ac.createOscillator();
    oA.type = "square"; oB.type = "triangle";
    const lfo = ac.createOscillator();
    lfo.type = "sine"; lfo.frequency.value = 22 + Math.random() * 6;   // the pea
    const lfoF = ac.createGain(); lfoF.gain.value = 70;      // +-70 Hz pitch trill
    const lfoA = ac.createGain(); lfoA.gain.value = 0.14;    // amplitude trill
    const toneG = ac.createGain(); toneG.gain.value = 0.36;
    const out = ac.createGain(); out.gain.setValueAtTime(0.0001, t0);
    const br = ac.createBufferSource(); br.buffer = noiseBuf; br.loop = true;
    const brF = ac.createBiquadFilter(); brF.type = "bandpass"; brF.frequency.value = 3300; brF.Q.value = 0.7;
    const brG = ac.createGain(); brG.gain.value = 0.45;
    lfo.connect(lfoF); lfoF.connect(oA.frequency); lfoF.connect(oB.frequency);
    lfo.connect(lfoA); lfoA.connect(toneG.gain);
    oA.connect(toneG); oB.connect(toneG); toneG.connect(out);
    br.connect(brF); brF.connect(brG); brG.connect(out);
    out.connect(comp);
    let end = t0;
    for (let i = 0; i + 1 < blasts.length; i += 2) {
      const b0 = t0 + blasts[i], bd = blasts[i + 1];
      /* each blast scoops up into pitch, like breath pressure building */
      oA.frequency.setValueAtTime(fA * 0.94, b0); oA.frequency.linearRampToValueAtTime(fA, b0 + 0.025);
      oB.frequency.setValueAtTime(fB * 0.94, b0); oB.frequency.linearRampToValueAtTime(fB, b0 + 0.025);
      out.gain.setValueAtTime(0.0001, b0);
      out.gain.linearRampToValueAtTime(0.16, b0 + 0.012);
      out.gain.setValueAtTime(0.16, b0 + Math.max(0.014, bd - 0.03));
      out.gain.linearRampToValueAtTime(0.0001, b0 + bd);
      end = b0 + bd;
    }
    oA.start(t0); oB.start(t0); lfo.start(t0); br.start(t0, Math.random() * 1.5);
    oA.stop(end + 0.05); oB.stop(end + 0.05); lfo.stop(end + 0.05); br.stop(end + 0.05);
    book(end + 0.05);
  }
  /** broadcast pip: gated sine + a quiet octave partial so it cuts on a phone */
  function beep(t0, f, dur, peak) {
    toneHold("sine", f, t0, dur, peak);
    toneHold("triangle", f * 2, t0, dur, peak * 0.22);
  }

  /* ---------- SFX ----------
     play(name, x) — `x` is an OPTIONAL number: a 0..1 intensity normalised by
     the caller, or a raw magnitude the sound clamps itself (documented per
     sound). Every tonal part is multiplied by `d`, a fresh +-4% detune per
     trigger. Unknown names are silent no-ops.

       ui_move ui_ok ui_back ui_toggle(x: 1 on / 0 off)   ui = ui_ok
       kick(x: ball m/s) shot(x: power 0..1) wall(x: 0..1) bounce(x: 0..1)
       jump flip land(x: 0..1) boost boost_on demo save chant
       carry carry_drop coin pad pad_big respawn
       goal(x: shot m/s) goal_against whistle whistle_long
       countdown(x: 3|2|1) countdown_go overtime win lose draw
       score_slam score_tick(x: row index) stamp
       lights_out lights_on cam pause resume                              */
  const SFX = {
    /* ---- menu / UI ---- */
    ui_move(t, x, d) {
      tone("sine", 1500 * d, t, 0.022, 0.06, 1100 * d);
    },
    ui_ok(t, x, d) {
      tone("square", 784 * d, t, 0.05, 0.12);
      tone("square", 1175 * d, t + 0.065, 0.09, 0.12);
    },
    ui_back(t, x, d) {
      tone("square", 660 * d, t, 0.05, 0.115);
      tone("square", 440 * d, t + 0.065, 0.09, 0.115);
    },
    ui_toggle(t, x, d) {
      const on = !(x === 0 || x === false);
      nz(t, 0.008, 0.05, "highpass", 4000);
      if (on) tone("triangle", 520 * d, t, 0.1, 0.13, 1040 * d, null, 0.006, 0.07);
      else tone("triangle", 1040 * d, t, 0.1, 0.13, 520 * d, null, 0.006, 0.07);
    },
    cam(t, x, d) {
      tone("triangle", 980 * d, t, 0.04, 0.1);
      tone("sine", 1960 * d, t, 0.02, 0.03);
    },
    pause(t, x, d) {
      tone("sine", 700 * d, t, 0.06, 0.13);
      tone("sine", 466 * d, t + 0.085, 0.09, 0.13);
    },
    resume(t, x, d) {
      tone("sine", 466 * d, t, 0.06, 0.13);
      tone("sine", 700 * d, t + 0.085, 0.09, 0.13);
    },

    /* ---- ball ---- */
    kick(t, x, d) {
      /* x = ball speed in m/s. No arg = legacy mid-strength hit; explicit 0 =
         a feather touch. A 5 km/h nudge and a 90 km/h banger differ. */
      const k = typeof x === "number" && isFinite(x) ? clamp01(x / 30) : 0.5;
      nz(t, 0.06 + 0.05 * k, 0.22 + 0.32 * k, "bandpass", 700 + 1500 * k, 1.1);
      tone("triangle", (1250 + 900 * k) * d, t, 0.035, 0.05 + 0.11 * k);
      tone("sine", (130 + 45 * k) * d, t, 0.1 + 0.06 * k, 0.26 + 0.34 * k, 52);
      if (k > 0.7) nz(t + 0.004, 0.11, 0.14 * k, "highpass", 2600);
    },
    shot(t, x, d) {
      /* deliberate shot: punchy thwack + airy whoosh, heavier with power */
      const p = arg01(x, 0.6);
      tone("sine", (170 + 70 * p) * d, t, 0.11 + 0.05 * p, 0.34 + 0.3 * p, 50);
      tone("square", (420 + 260 * p) * d, t, 0.03, 0.06 + 0.08 * p, 160);
      nz(t, 0.045, 0.24 + 0.26 * p, "bandpass", 1500 + 1300 * p, 0.9);
      nz(t + 0.015, 0.2 + 0.14 * p, 0.07 + 0.13 * p, "bandpass", 900, 1.4, null, 3000 + 1800 * p, 0.05);
    },
    wall(t, x, d) {
      const w = typeof x === "number" && isFinite(x) ? clamp01(x) : 0.45;
      nz(t, 0.04 + 0.04 * w, 0.14 + 0.28 * w, "highpass", 2200 + 2600 * w);
      tone("triangle", (180 + 120 * w) * d, t, 0.05, 0.1 + 0.16 * w, 70);
    },
    bounce(t, x, d) {
      /* ball on turf: soft, low, short */
      const k = arg01(x, 0.5);
      tone("sine", (105 + 35 * k) * d, t, 0.08 + 0.03 * k, 0.1 + 0.24 * k, 58);
      nz(t, 0.035, 0.04 + 0.1 * k, "lowpass", 420 + 260 * k, 0.7);
    },
    carry(t, x, d) {
      /* suction pop (pitch snaps UP) then a rising blip */
      tone("sine", 190 * d, t, 0.05, 0.3, 980 * d, null, 0.004, 0.035);
      nz(t, 0.02, 0.14, "bandpass", 1700, 3);
      tone("square", 740 * d, t + 0.06, 0.09, 0.08, 1480 * d, null, 0.006, 0.07);
    },
    carry_drop(t, x, d) {
      tone("square", 1100 * d, t, 0.13, 0.13, 370 * d);
      nz(t, 0.03, 0.12, "lowpass", 700, 0.7);
    },

    /* ---- car ---- */
    jump(t, x, d) {
      tone("square", 300 * d, t, 0.12, 0.14, 600 * d);
    },
    flip(t, x, d) {
      /* fast whoosh: band sweeps up then back down, with a faint tonal ghost */
      const src = ac.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      const f = ac.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 1.6;
      f.frequency.setValueAtTime(500 * d, t);
      f.frequency.exponentialRampToValueAtTime(2900 * d, t + 0.11);
      f.frequency.exponentialRampToValueAtTime(650 * d, t + 0.27);
      const g = ac.createGain(); env(g, t, 0.07, 0.42, 0.2);
      src.connect(f); f.connect(g); g.connect(comp);
      src.start(t, Math.random() * 1.5); src.stop(t + 0.33);
      const o = ac.createOscillator(), og = ac.createGain();
      o.type = "triangle";
      o.frequency.setValueAtTime(300 * d, t);
      o.frequency.exponentialRampToValueAtTime(820 * d, t + 0.1);
      o.frequency.exponentialRampToValueAtTime(360 * d, t + 0.25);
      env(og, t, 0.05, 0.09, 0.2);
      o.connect(og); og.connect(comp);
      o.start(t); o.stop(t + 0.33);
      book(t + 0.33);
    },
    land(t, x, d) {
      /* suspension thud + a tiny bodywork rattle (one source, three ticks) */
      const k = arg01(x, 0.5);
      tone("sine", (92 + 20 * k) * d, t, 0.11 + 0.05 * k, 0.2 + 0.32 * k, 44);
      nz(t, 0.05, 0.08 + 0.14 * k, "lowpass", 360, 0.7);
      const src = ac.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      const f = ac.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 3400 * d; f.Q.value = 4;
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t);
      const pk = 0.05 + 0.07 * k;
      for (let i = 0; i < 3; i++) {
        const r0 = t + 0.05 + i * 0.034;
        g.gain.setValueAtTime(0.0001, r0);
        g.gain.linearRampToValueAtTime(pk * (1 - i * 0.3), r0 + 0.003);
        g.gain.linearRampToValueAtTime(0.0001, r0 + 0.02);
      }
      src.connect(f); f.connect(g); g.connect(comp);
      src.start(t, Math.random() * 1.5); src.stop(t + 0.2);
      book(t + 0.2);
    },
    boost(t) {
      /* sustained boost hiss tick — self rate-limited to 6 per second */
      if (t - lastBoost > 1 / 6) {
        nz(t, 0.1, 0.14, "highpass", 2500);
        lastBoost = t;
      }
    },
    boost_on(t, x, d) {
      /* ignition: short burst, pitch climbing */
      tone("sawtooth", 130 * d, t, 0.2, 0.14, 520 * d, null, 0.015);
      tone("square", 65 * d, t, 0.14, 0.08, 240 * d);
      nz(t, 0.22, 0.24, "bandpass", 1400, 0.8, null, 5200, 0.02);
    },
    demo(t, x, d) {
      nz(t, 0.4, 0.6, "lowpass", 900);
      tone("sine", 200 * d, t, 0.4, 0.7, 40);
    },
    respawn(t, x, d) {
      /* descending whistle, then the car thumps down */
      tone("sine", 1800 * d, t, 0.26, 0.09, 420 * d, null, 0.02);
      tone("sine", 125 * d, t + 0.28, 0.14, 0.34, 44);
      nz(t + 0.28, 0.05, 0.12, "lowpass", 400, 0.7);
    },

    /* ---- pickups ---- */
    coin(t, x, d) {
      tone("square", 660 * d, t, 0.05, 0.12);
      tone("square", 880 * d, t + 0.05, 0.05, 0.12);
      tone("square", 1320 * d, t + 0.1, 0.06, 0.12);
    },
    pad(t, x, d) {
      tone("square", 1047 * d, t, 0.045, 0.12);
      tone("square", 1568 * d, t + 0.05, 0.07, 0.12);
    },
    pad_big(t, x, d) {
      /* full refill: 4-note rising arpeggio + shimmer tail */
      const ARP = [523.25, 659.25, 783.99, 1046.5];
      for (let i = 0; i < 4; i++) {
        const last = i === 3;
        tone("square", ARP[i] * d, t + i * 0.055, last ? 0.22 : 0.06, 0.12);
        tone("triangle", ARP[i] * 2 * d, t + i * 0.055, last ? 0.2 : 0.05, 0.06);
      }
      tone("sine", 2093 * d * 1.003, t + 0.19, 0.4, 0.04);
      tone("sine", 3136 * d * 0.997, t + 0.21, 0.36, 0.03);
      nz(t + 0.17, 0.3, 0.05, "highpass", 7000, 0.7, null, 0, 0.03);
    },

    /* ---- match events ---- */
    save(t, x, d) {
      tone("square", 660 * d, t, 0.08, 0.16);
      tone("square", 990 * d, t + 0.09, 0.12, 0.16);
    },
    chant(t) {
      nz(t, 0.5, 0.4, "bandpass", 500, 0.6);
      nz(t + 0.55, 0.35, 0.55, "bandpass", 800, 0.6);
    },
    goal(t, x, d) {
      /* vuvuzela chord bending up + net swish + crowd roar.
         x = shot speed in m/s: scales the roar (no arg = a decent strike). */
      const k = typeof x === "number" && isFinite(x) ? clamp01(x / 40) : 0.6;
      horn(t, [233.08 * d, 293.66 * d * 1.006, 349.23 * d * 0.995], 1.05, 0.24, 0.93, 1.06, "bandpass", 640, 0.8);
      tone("sawtooth", 116.54 * d, t, 0.9, 0.1, 124 * d, null, 0.04);
      nz(t, 0.2, 0.2, "highpass", 5200, 0.7, null, 1900);
      nz(t + 0.03, 1.5 + 0.9 * k, 0.26 + 0.26 * k, "bandpass", 620, 0.5, null, 0, 0.14);
      nz(t + 0.1, 1.2 + 0.8 * k, 0.16 + 0.2 * k, "bandpass", 1500, 0.5, null, 0, 0.22);
      if (k > 0.5) nz(t + 0.2, 1 + 0.6 * k, 0.14 * k, "bandpass", 2700, 0.6, null, 0, 0.3);
      /* the crowd bed (if it is running) swells too, then settles */
      CRW.bump = 0.6 + 0.4 * k; CRW.bumpAt = t;
    },
    goal_against(t, x, d) {
      /* crowd groan: detuned low minor chord sagging + dull noise */
      horn(t, [174.61 * d, 207.65 * d * 1.014, 261.63 * d * 0.988], 1.25, 0.13, 1, 0.83, "lowpass", 620, 0.7);
      nz(t, 1.2, 0.17, "lowpass", 480, 0.6, null, 260, 0.16);
      nz(t + 0.05, 0.9, 0.07, "bandpass", 900, 0.5, null, 500, 0.2);
    },
    whistle(t, x, d) {
      peaWhistle(t, [0, 0.1, 0.15, 0.14], 1 + (d - 1) * 0.5);
    },
    whistle_long(t, x, d) {
      peaWhistle(t, [0, 0.16, 0.22, 0.16, 0.44, 0.62], 1 + (d - 1) * 0.5);
    },
    countdown(t, x) {
      /* x = 3 | 2 | 1: same pitch and timbre (broadcast pips), a touch firmer
         as it nears zero. Deliberately NOT detuned: pips must match. */
      const n = Math.max(1, Math.min(3, arg(x, 2)));
      beep(t, 660, 0.13, 0.14 + 0.015 * (3 - n));
    },
    countdown_go(t) {
      beep(t, 1320, 0.42, 0.16);
    },
    overtime(t, x, d) {
      /* tense rising sting: tritone pair climbing an octave into a hit */
      horn(t, [110 * d, 155.56 * d * 1.005], 0.85, 0.15, 0.94, 2, "lowpass", 1500, 2);
      nz(t, 0.7, 0.09, "highpass", 1500, 0.7, null, 6000, 0.5);
      tone("sine", 90 * d, t + 0.85, 0.22, 0.4, 44);
      tone("square", 440 * d, t + 0.85, 0.22, 0.07);
      tone("square", 466.16 * d, t + 0.85, 0.22, 0.07);
      nz(t + 0.85, 0.12, 0.16, "highpass", 3000);
    },
    win(t, x, d) {
      /* "ta-ta-ta TAAA" major fanfare, ~1.2 s */
      const F = [523.25, 659.25, 783.99];
      for (let i = 0; i < 3; i++) {
        toneHold("square", F[i] * d, t + i * 0.13, 0.08, 0.09);
        toneHold("triangle", F[i] * 0.5 * d, t + i * 0.13, 0.08, 0.08);
      }
      toneHold("square", 1046.5 * d, t + 0.39, 0.62, 0.085);
      toneHold("square", 783.99 * d, t + 0.39, 0.62, 0.05);
      toneHold("triangle", 659.25 * d, t + 0.39, 0.62, 0.08);
      toneHold("triangle", 130.81 * d, t + 0.39, 0.62, 0.12);
      nz(t + 0.39, 0.5, 0.07, "highpass", 5000, 0.7);
    },
    lose(t, x, d) {
      /* falling minor line into a sagging low chord */
      toneHold("triangle", 440 * d, t, 0.11, 0.12);
      toneHold("triangle", 349.23 * d, t + 0.16, 0.11, 0.12);
      toneHold("triangle", 293.66 * d, t + 0.32, 0.11, 0.12);
      horn(t + 0.48, [220 * d, 261.63 * d * 1.01], 0.62, 0.13, 1, 0.9, "lowpass", 900, 0.7);
    },
    draw(t, x, d) {
      /* neutral: a note, then the same note with an open fifth */
      toneHold("triangle", 440 * d, t, 0.13, 0.12);
      toneHold("triangle", 440 * d, t + 0.2, 0.3, 0.1);
      toneHold("triangle", 660 * d, t + 0.2, 0.3, 0.08);
    },

    /* ---- result screen ---- */
    score_slam(t, x, d) {
      /* big digit lands: low thump + metallic click */
      tone("sine", 150 * d, t, 0.2, 0.55, 40);
      nz(t, 0.06, 0.25, "lowpass", 320, 0.7);
      tone("square", 2140 * d, t, 0.03, 0.05);
      tone("square", 3190 * d, t, 0.025, 0.04);
      nz(t, 0.02, 0.12, "bandpass", 5200, 5);
    },
    score_tick(t, x, d) {
      /* x = row index: one semitone up per row (detune kept small so the
         climb stays audible) */
      const r = Math.max(0, Math.min(12, arg(x, 0)));
      const f = 1500 * Math.pow(1.0595, r) * (1 + (d - 1) * 0.25);
      tone("triangle", f, t, 0.022, 0.08, f * 0.8);
      nz(t, 0.008, 0.05, "highpass", 5000);
    },
    stamp(t, x, d) {
      tone("sine", 118 * d, t, 0.13, 0.5, 46);
      tone("square", 240 * d, t, 0.04, 0.08, 90);
      nz(t, 0.07, 0.32, "bandpass", 1900, 0.7);
      nz(t, 0.1, 0.2, "lowpass", 650, 0.7);
    },

    /* ---- load-shedding ---- */
    lights_out(t, x, d) {
      /* breaker clunk, then the mains hum winds down */
      nz(t, 0.03, 0.4, "bandpass", 850, 2.2);
      tone("square", 96 * d, t, 0.05, 0.16, 48);
      horn(t + 0.03, [100 * d, 200 * d * 1.004], 0.95, 0.17, 1, 0.3, "lowpass", 700, 1.2);
    },
    lights_on(t, x, d) {
      /* clunk, generator putters up to speed, lights flick on */
      nz(t, 0.03, 0.36, "bandpass", 850, 2.2);
      tone("square", 96 * d, t, 0.05, 0.14, 48);
      horn(t + 0.03, [100 * d, 200 * d * 1.004], 0.9, 0.15, 0.3, 1.08, "lowpass", 800, 1.2);
      tone("square", 30 * d, t + 0.03, 0.5, 0.08, 75 * d);
      nz(t + 0.6, 0.02, 0.08, "highpass", 6000);
      nz(t + 0.68, 0.02, 0.08, "highpass", 6000);
    },
  };
  SFX.ui = SFX.ui_ok;   // legacy alias
  /* never dropped by the global voice cap */
  const SHOT_PRIORITY = {
    goal: 1, goal_against: 1, whistle: 1, whistle_long: 1, countdown: 1, countdown_go: 1,
    overtime: 1, win: 1, lose: 1, draw: 1,
  };

  function play(name, x) {
    try {
      if (!ac || broken || muted) return;
      if (typeof name !== "string" || !hasOwn.call(SFX, name)) return;
      resume();
      const tn = now();
      const last = shotLast[name];
      if (last !== undefined && tn >= last && tn - last < SHOT_GAP) return;
      /* drop finished one-shots, then enforce the global cap */
      let n = 0;
      for (let i = 0; i < shotEnds.length; i++) if (shotEnds[i] > tn) shotEnds[n++] = shotEnds[i];
      shotEnds.length = n;
      if (n >= SHOT_MAX && !SHOT_PRIORITY[name]) return;
      shotLast[name] = tn;
      voiceEnd = 0;
      SFX[name](tn + 0.01, x, detune());
      if (voiceEnd > 0) shotEnds.push(voiceEnd);
    } catch (e) { /* never break gameplay */ }
  }

  /* ======================================================================
     PLAYER ENGINE VOICE — a continuous sound source.
     A single always-running synth voice whose pitch, brightness and
     loudness track the player's car speed and boost state, so
     acceleration, top speed and boosting are all *audible*.

     WIRING (13_main.js frame loop, once per rendered frame):
         audio.engine(dt, {
           active:    S.screen === "playing" && !S.paused,
           speed:     Math.hypot(car.vx, car.vy),   // m/s
           boost:     car.boost / C.MAX_BOOST,      // 0..1 remaining
           boosting:  car.boostHeld,                // bool, for the rev burst
           onGround:  car.onGround,
         });
     `active:false` (or mute) fades the voice out and releases every node,
     so menus, pause and full-time cost zero audio CPU.

     COST: 5 oscillators + 1 looped noise source, built ONCE and reused;
     params are only touched at ~25 Hz via setTargetAtTime (no zipper noise,
     no per-frame node churn — keeps the "60fps on a mid phone" invariant).
     SAFETY: every entry point is try/catch'd; a single throw sets
     ENG.dead and the voice is permanently off. Audio can never break
     gameplay (AGENTS.md invariant 5).
     ====================================================================== */
  const ENG = {
    v: null,       // live voice node refs, or null when torn down
    dead: false,   // a throw happened -> permanently disabled
    hold: false,   // caller wants the engine audible
    sp: 0,         // smoothed speed 0..1
    bst: 0,        // smoothed boost 0..1
    air: 0,        // smoothed airborne 0..1
    acc: 0,        // param-write accumulator
    revCd: 0,      // rev-burst cooldown (s)
  };
  const ENG_IDLE_HZ = 54;   // Hz at a standstill
  const ENG_TOP_HZ = 214;   // Hz flat out
  const ENG_SPAN = 26;      // m/s that maps to full throttle (sim tops ~24)
  const ENG_TICK = 0.04;    // param writes at 25 Hz

  function buildEngine() {
    const t = ac.currentTime;
    const out = ac.createGain(); out.gain.value = 0;
    /* body: detuned saw + square through a lowpass that opens with revs */
    const lp = ac.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = 620; lp.Q.value = 0.7;
    const bodyG = ac.createGain(); bodyG.gain.value = 0.5;
    const o1 = ac.createOscillator(); o1.type = "sawtooth"; o1.frequency.value = ENG_IDLE_HZ;
    const o2 = ac.createOscillator(); o2.type = "square"; o2.frequency.value = ENG_IDLE_HZ * 2;
    o2.detune.value = 7;
    const sub = ac.createOscillator(); sub.type = "sine"; sub.frequency.value = ENG_IDLE_HZ * 0.5;
    const subG = ac.createGain(); subG.gain.value = 0.55;
    /* boost harmonic layer (3rd) — the "it caught air" growl */
    const o3 = ac.createOscillator(); o3.type = "square"; o3.frequency.value = ENG_IDLE_HZ * 3;
    const harmG = ac.createGain(); harmG.gain.value = 0;
    /* wind/air: looped noise, bandpass opens with speed */
    const airSrc = ac.createBufferSource(); airSrc.buffer = noiseBuf; airSrc.loop = true;
    const airF = ac.createBiquadFilter(); airF.type = "bandpass"; airF.frequency.value = 700; airF.Q.value = 1.2;
    const airG = ac.createGain(); airG.gain.value = 0;
    /* idle rumble: slow LFO on the voice gain so a parked taxi still lives */
    const lfo = ac.createOscillator(); lfo.type = "sine"; lfo.frequency.value = 5.5;
    const lfoG = ac.createGain(); lfoG.gain.value = 0.012;

    o1.connect(bodyG); o2.connect(bodyG); bodyG.connect(lp);
    sub.connect(subG); subG.connect(lp);
    o3.connect(harmG); harmG.connect(lp);
    airSrc.connect(airF); airF.connect(airG); airG.connect(lp);
    lp.connect(out);
    lfo.connect(lfoG); lfoG.connect(out.gain);
    out.connect(comp);
    for (const o of [o1, o2, o3, sub, lfo]) o.start(t);
    airSrc.start(t);
    return { out, lp, o1, o2, o3, sub, harmG, airF, airG, airSrc, lfo, lfoG };
  }

  /** ramp the voice out and release every node it owns */
  function killEngine() {
    const v = ENG.v; ENG.v = null;
    try {
      if (!v || !ac) return;
      const t = ac.currentTime;
      try { v.out.gain.cancelScheduledValues(t); v.out.gain.setTargetAtTime(0, t, 0.04); } catch (e) { /* */ }
      const stopAt = t + 0.4;
      for (const o of [v.o1, v.o2, v.o3, v.sub, v.lfo, v.airSrc]) { try { o.stop(stopAt); } catch (e) { /* */ } }
      try { v.lfoG.disconnect(); v.out.disconnect(); } catch (e) { /* */ }
    } catch (e) { /* */ }
  }

  /** push the current smoothed state onto the live voice */
  function applyEngine() {
    const v = ENG.v;
    if (!v) return;
    const t = ac.currentTime;
    const sp = ENG.sp, bs = ENG.bst, air = ENG.air;
    /* exponential pitch map: reads like a gearbox, not a siren */
    const hz = ENG_IDLE_HZ * Math.pow(ENG_TOP_HZ / ENG_IDLE_HZ, sp);
    const lvl = ENG.hold ? 0.055 + 0.115 * sp + 0.05 * bs : 0;
    v.o1.frequency.setTargetAtTime(hz, t, 0.045);
    v.o2.frequency.setTargetAtTime(hz * 2, t, 0.045);
    v.o3.frequency.setTargetAtTime(hz * 3, t, 0.045);
    v.sub.frequency.setTargetAtTime(hz * 0.5, t, 0.06);
    v.lp.frequency.setTargetAtTime(620 + 2100 * sp + 1400 * bs, t, 0.06);
    v.harmG.gain.setTargetAtTime(0.05 + 0.2 * bs, t, 0.05);
    v.airF.frequency.setTargetAtTime(600 + 2600 * sp, t, 0.08);
    v.airG.gain.setTargetAtTime(0.02 + 0.1 * sp * sp + 0.09 * bs + 0.03 * air, t, 0.08);
    v.lfoG.gain.setTargetAtTime(0.012 * (1 - 0.75 * sp), t, 0.1);
    v.out.gain.setTargetAtTime(lvl, t, ENG.hold ? 0.06 : 0.05);
  }

  /** one-shot "rev up" chirp + hiss when the boost actually engages */
  function revBurst() {
    try {
      if (!ENG.v || !ac) return;
      const t = ac.currentTime;
      const f0 = Math.max(30, ENG_IDLE_HZ * Math.pow(ENG_TOP_HZ / ENG_IDLE_HZ, ENG.sp) * 0.9);
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f0 * 1.7, t + 0.22);
      env(g, t, 0.02, 0.09, 0.24);
      o.connect(g); g.connect(comp);
      o.start(t); o.stop(t + 0.36);
      const n = ac.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
      const nf = ac.createBiquadFilter(); nf.type = "highpass"; nf.frequency.value = 2200;
      const ng = ac.createGain(); env(ng, t, 0.01, 0.07, 0.2);
      n.connect(nf); nf.connect(ng); ng.connect(comp);
      n.start(t); n.stop(t + 0.32);
    } catch (e) { /* the rev is cosmetic */ }
  }

  /** per-frame entry point. opts: {active, speed, boost, boosting, onGround} */
  function engine(dt, o) {
    try {
      if (ENG.dead || broken) return;
      const p = o || {};
      const d = num(dt) > 0 ? Math.min(num(dt), 0.25) : 1 / 60;
      /* no context yet (or it died) -> stay silent, remember nothing */
      if (!ac || !comp || !noiseBuf) { ENG.hold = false; return; }
      if (p.active === false || muted) {  /* explicit off / muted: fade + release */
        ENG.hold = false; ENG.sp = 0; ENG.bst = 0; ENG.air = 0; ENG.acc = 0;
        if (ENG.v) { killEngine(); }
        return;
      }
      ENG.hold = true;
      /* first frame writes params immediately (ENG.acc pre-loaded past the
         25 Hz gate) so the voice never starts with a silent 50 ms gap */
      if (!ENG.v) { ENG.v = buildEngine(); ENG.acc = ENG_TICK; }
      /* boost-engage edge -> rev chirp (checked every frame, not rate-limited) */
      const bsT = clamp01(num(p.boost)) || (p.boosting ? 1 : 0);
      ENG.revCd -= d;
      if (bsT > 0.5 && ENG.bst <= 0.5 && ENG.revCd <= 0) { revBurst(); ENG.revCd = 0.5; }
      /* smooth toward targets, then write params at 25 Hz */
      ENG.acc += d;
      if (ENG.acc < ENG_TICK) return;
      const sdt = ENG.acc; ENG.acc = 0;
      const spT = clamp01(num(p.speed) / ENG_SPAN);
      ENG.sp = damp(ENG.sp, spT, spT > ENG.sp ? 5.5 : 3.2, sdt);
      ENG.bst = damp(ENG.bst, bsT, bsT > ENG.bst ? 9 : 4.5, sdt);
      ENG.air = damp(ENG.air, p.onGround === false ? 1 : 0, 4, sdt);
      applyEngine();
    } catch (e) { ENG.dead = true; ENG.v = null; }
  }

  /** hard stop (menu quit / match end / teardown) */
  function engineStop() {
    try { ENG.hold = false; ENG.sp = 0; ENG.bst = 0; ENG.air = 0; killEngine(); }
    catch (e) { ENG.dead = true; ENG.v = null; }
  }

  /* ======================================================================
     CROWD BED — the stadium breathing under the match.
     Two looped noise sources through two band-passes: a low MURMUR band
     (~350-600 Hz) and a higher PRESENCE band (~1.2-2 kHz). Level and both
     bands wander slowly and slightly randomly so it never sounds like a
     static hiss. `excite` (0..1) raises level and brightness, damped with a
     fast attack and a slow release. At rest it is deliberately QUIET — well
     under the engine and every SFX.

     WIRING (once per rendered frame, same lifecycle as engine()):
         audio.crowd(dt, { active: inMatch && !paused, excite: 0..1 });
     `active:false` (or mute) fades out and releases the nodes; crowdStop()
     is the hard stop. While active a very quiet, distant vuvuzela toot is
     played every 6-14 s on the crowd bus. play("goal") also bumps the
     excitement on its own, so a goal swells the bed even with excite:0.

     COST: 2 looped noise sources + 2 filters + 2 gains, built ONCE; params
     written at 25 Hz via setTargetAtTime. A toot is 3 short-lived nodes.
     ====================================================================== */
  const CRW = {
    v: null,       // live voice node refs, or null when torn down
    dead: false,   // a throw happened -> permanently disabled
    hold: false,   // caller wants the crowd audible
    ex: 0,         // smoothed excitement 0..1
    bump: 0,       // excitement impulse set by play("goal")...
    bumpAt: 0,     // ...and when (audio clock): it decays from there
    lvl: 0,        // last level written to the voice gain
    acc: 0,        // param-write accumulator
    w1: 0, w2: 0,  // slow random "breathing" walkers, -1..1
    w1T: 0, w2T: 0,
    wIn: 0,        // seconds until the walkers pick new targets
    tootIn: 0,     // seconds until the next distant vuvuzela
  };
  const CRW_TICK = 0.04;    // param writes at 25 Hz

  function buildCrowd() {
    const t = ac.currentTime;
    const out = ac.createGain(); out.gain.value = 0;
    const s1 = ac.createBufferSource(); s1.buffer = noiseBuf; s1.loop = true;
    const s2 = ac.createBufferSource(); s2.buffer = noiseBuf; s2.loop = true;
    /* different read speeds: the two bands never loop in step */
    try { s1.playbackRate.value = 0.87; s2.playbackRate.value = 1.19; } catch (e) { /* */ }
    const fL = ac.createBiquadFilter(); fL.type = "bandpass"; fL.frequency.value = 400; fL.Q.value = 0.8;
    const fH = ac.createBiquadFilter(); fH.type = "bandpass"; fH.frequency.value = 1320; fH.Q.value = 0.9;
    const gH = ac.createGain(); gH.gain.value = 0.12;
    s1.connect(fL); fL.connect(out);
    s2.connect(fH); fH.connect(gH); gH.connect(out);
    out.connect(crowdBus);
    s1.start(t, 0.3); s2.start(t, 1.1);
    return { out, s1, s2, fL, fH, gH };
  }

  /** fade the bed out and release its nodes (sources stop after the fade) */
  function killCrowd() {
    const v = CRW.v; CRW.v = null; CRW.lvl = 0;
    try {
      if (!v || !ac) return;
      const t = ac.currentTime;
      try { v.out.gain.cancelScheduledValues(t); v.out.gain.setTargetAtTime(0, t, 0.12); } catch (e) { /* */ }
      try { v.s1.stop(t + 0.8); } catch (e) { /* */ }
      try { v.s2.stop(t + 0.8); } catch (e) { /* */ }
    } catch (e) { /* */ }
  }

  function applyCrowd() {
    const v = CRW.v;
    if (!v) return;
    const t = ac.currentTime;
    const ex = CRW.ex;
    const lvl = CRW.hold ? (0.14 + 0.5 * ex) * (1 + 0.28 * CRW.w1) : 0;
    v.out.gain.setTargetAtTime(lvl, t, 0.18);
    v.gH.gain.setTargetAtTime((0.12 + 0.45 * ex) * (1 + 0.35 * CRW.w2), t, 0.2);
    v.fL.frequency.setTargetAtTime(380 + 200 * ex + 30 * CRW.w2, t, 0.25);
    v.fH.frequency.setTargetAtTime(1320 + 600 * ex + 80 * CRW.w1, t, 0.25);
    CRW.lvl = lvl;
  }

  /** very quiet, distant vuvuzela on the crowd bus */
  function toot() {
    try {
      if (!ac || !crowdBus || ac.state !== "running") return;
      const dur = 0.5 + Math.random() * 0.4;
      horn(ac.currentTime + 0.02, [233.08 * detune()], dur, 0.045 + 0.03 * CRW.ex,
        1.012, 0.955, "bandpass", 620, 1.3, crowdBus);
    } catch (e) { /* cosmetic */ }
  }

  function crowdReset() {
    CRW.hold = false; CRW.ex = 0; CRW.bump = 0; CRW.acc = 0;
    CRW.w1 = 0; CRW.w2 = 0; CRW.w1T = 0; CRW.w2T = 0; CRW.wIn = 0;
  }

  /** per-frame entry point. opts: {active: bool, excite: 0..1} */
  function crowd(dt, o) {
    try {
      if (CRW.dead || broken) return;
      const p = o || {};
      const d = num(dt) > 0 ? Math.min(num(dt), 0.25) : 1 / 60;
      /* no context yet (or it died) -> stay silent, remember nothing */
      if (!ac || !comp || !noiseBuf || !crowdBus) { CRW.hold = false; return; }
      if (p.active === false || muted) {  /* explicit off / muted: fade + release */
        crowdReset();
        if (CRW.v) killCrowd();
        return;
      }
      CRW.hold = true;
      if (!CRW.v) {
        CRW.v = buildCrowd();
        CRW.acc = CRW_TICK;                       // write params on this frame
        CRW.tootIn = 6 + Math.random() * 8;
      }
      CRW.acc += d;
      if (CRW.acc < CRW_TICK) return;
      const sdt = CRW.acc; CRW.acc = 0;
      /* excitement: quick to rise, slow to settle */
      const imp = CRW.bump > 0 ? CRW.bump * Math.exp(-0.45 * Math.max(0, ac.currentTime - CRW.bumpAt)) : 0;
      if (imp < 0.002) CRW.bump = 0;
      const exT = Math.max(clamp01(num(p.excite)), imp);
      CRW.ex = damp(CRW.ex, exT, exT > CRW.ex ? 3.5 : 0.6, sdt);
      /* breathing: two slow random walkers */
      CRW.wIn -= sdt;
      if (CRW.wIn <= 0) {
        CRW.w1T = Math.random() * 2 - 1;
        CRW.w2T = Math.random() * 2 - 1;
        CRW.wIn = 0.7 + Math.random() * 1.6;
      }
      CRW.w1 = damp(CRW.w1, CRW.w1T, 1.4, sdt);
      CRW.w2 = damp(CRW.w2, CRW.w2T, 1.1, sdt);
      applyCrowd();
      CRW.tootIn -= sdt;
      if (CRW.tootIn <= 0) { CRW.tootIn = 6 + Math.random() * 8; toot(); }
    } catch (e) { CRW.dead = true; CRW.v = null; }
  }

  /** hard stop (menu quit / match end / teardown) */
  function crowdStop() {
    try { crowdReset(); killCrowd(); }
    catch (e) { CRW.dead = true; CRW.v = null; }
  }

  /* QA/debug handle (same style as RTL.spr._cache) — read-only snapshot of
     the live voices. Returns zeroes when a voice is not running. */
  function debug() {
    const v = ENG.v, c = CRW.v;
    return {
      live: !!v, hold: ENG.hold, dead: ENG.dead,
      sp: ENG.sp, bst: ENG.bst,
      hz: v ? v.o1.frequency.value : 0,
      out: v ? v.out.gain.value : 0,
      lp: v ? v.lp.frequency.value : 0,
      harm: v ? v.harmG.gain.value : 0,
      air: v ? v.airG.gain.value : 0,
      /* crowd bed */
      crowdLive: !!c, crowdHold: CRW.hold, crowdDead: CRW.dead,
      crowdEx: CRW.ex,
      crowdLevel: c ? c.out.gain.value : 0,          // bed gain before the crowd bus
      crowdHi: c ? c.gH.gain.value : 0,              // presence-band share
      crowdLowHz: c ? c.fL.frequency.value : 0,
      crowdHiHz: c ? c.fH.frequency.value : 0,
      /* mix */
      master: master ? master.gain.value : 0,
      musicBus: musicBus ? musicBus.gain.value : 0,
      crowdBus: crowdBus ? crowdBus.gain.value : 0,
      music: musicState,
      shots: shotEnds.length,
    };
  }

  /* ======================================================================
     MUSIC — generative, pattern-table driven, on the quiet music bus.
     All patterns are 16th-note step tables; the only randomness is a small
     seeded generator (ghost notes, the odd skipped stab), re-seeded on every
     state change so each state always opens the same way.
       menu   112 bpm  amapiano-adjacent: log-drum bass, off-beat shaker,
                       sparse triangle chord stabs (A minor pentatonic)
       match  124 bpm  sparse percussion + a light bass pulse; the crowd and
                       the engine carry the match
       tense  148 bpm  tight driving pulse + tremolo drone
     ====================================================================== */
  const MUSIC_SEED = 0x2f6e2b1;
  let mseed = MUSIC_SEED;
  function mrand() {
    mseed = (Math.imul(mseed, 1664525) + 1013904223) >>> 0;
    return mseed / 4294967296;
  }
  const R = -99;   // rest
  /* log-drum line, 2 bars of 16ths, semitones from A2 (110 Hz) */
  const LOG = [
    0, R, R, 0, R, R, 3, R, R, R, 0, R, R, R, -2, R,
    0, R, R, 0, R, R, R, 5, R, R, 7, R, R, 3, R, -2,
  ];
  /* chord stabs: A minor pentatonic voicings (A C D E G only) */
  const STABS = [
    [220, 261.63, 329.63, 392],
    [196, 261.63, 329.63, 440],
    [220, 293.66, 392, 440],
    [196, 293.66, 329.63, 392],
  ];

  function mKick(t, peak) { tone("sine", 108, t, 0.1, peak, 46, musicBus); }
  function mShaker(t, peak, hz) { nz(t, 0.035, peak, "highpass", hz || 6500, 0.7, musicBus); }
  /** amapiano "log drum": sine with a fast downward pitch drop, short, plus a
      quiet octave so the note still reads on a phone speaker */
  function logDrum(t, f, peak) {
    tone("sine", f * 2.5, t, 0.24, peak, f, musicBus, 0.006, 0.055);
    tone("triangle", f * 3, t, 0.13, peak * 0.3, f * 2, musicBus, 0.006, 0.05);
  }
  function stab(t, chord) {
    for (let i = 0; i < chord.length; i++) tone("triangle", chord[i], t, 0.32, 0.045, 0, musicBus, 0.015);
  }
  /** tremolo drone (tense): sawtooth with a 7 Hz amplitude LFO */
  function drone(t, f, dur) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = "sawtooth"; o.frequency.value = f;
    const lfo = ac.createOscillator(), lg = ac.createGain();
    lfo.frequency.value = 7; lg.gain.value = 0.035;
    lfo.connect(lg); lg.connect(g.gain);
    envHold(g, t, 0.05, 0.05, Math.max(0.05, dur - 0.17), 0.12);
    o.connect(g); g.connect(musicBus);
    o.start(t); o.stop(t + dur + 0.05);
    lfo.start(t); lfo.stop(t + dur + 0.05);
  }

  /* s = step inside the pattern, ph = how many times the pattern has looped */
  function stepMenu(t, s, ph, step) {
    const sw = (s & 1) ? step * 0.14 : 0;          // light swing on the odd 16ths
    const n = LOG[s];
    if (n !== R) logDrum(t + sw, 110 * Math.pow(2, n / 12), s % 16 === 0 ? 0.3 : 0.24);
    if (s % 4 === 0) mKick(t, 0.1);
    if (s % 4 === 2) mShaker(t, 0.05);
    else if ((s & 1) && mrand() < 0.3) mShaker(t + sw, 0.022, 7500);
    if (s === 0) stab(t, STABS[ph % 4]);
    else if (s === 22 && mrand() < 0.65) stab(t, STABS[(ph + 1) % 4]);
  }
  function stepMatch(t, s) {
    const bar = s >> 4, q = s & 15;
    if (q === 0 || q === 10) mKick(t, 0.16);
    else if (q === 14 && mrand() < 0.15) mKick(t, 0.08);
    if (q === 4 || q === 12) nz(t, 0.02, 0.06, "bandpass", 2300, 3, musicBus);   // rim
    if (q % 4 === 2) mShaker(t, 0.035);
    if (q === 0 || q === 6) {                                                  // bass pulse
      const root = bar === 3 ? 98 : 110;
      tone("triangle", root, t, 0.16, q ? 0.08 : 0.12, 0, musicBus);
      tone("sine", root * 2, t, 0.1, 0.03, 0, musicBus);
    }
    if (bar === 3 && (q === 12 || q === 14)) tone("sine", q === 12 ? 165 : 131, t, 0.12, 0.12, 80, musicBus);
  }
  function stepTense(t, s, ph, step) {
    if (s % 2 === 0) tone("sawtooth", s < 16 ? 110 : 116.54, t, 0.1, 0.12, 0, musicBus);
    nz(t, 0.025, (s & 1) ? 0.035 : 0.07, "highpass", 6500, 0.7, musicBus);
    if (s % 4 === 0) mKick(t, 0.17);
    if (s % 8 === 4) nz(t, 0.06, 0.09, "bandpass", 1900, 0.8, musicBus);
    if (s % 16 === 0) drone(t, s < 16 ? 220 : 233.08, step * 10);
  }
  const MUSIC = {
    menu: { bpm: 112, len: 32, fn: stepMenu },
    match: { bpm: 124, len: 64, fn: stepMatch },
    tense: { bpm: 148, len: 32, fn: stepTense },
  };

  function schedule() {
    try {
      if (!ac || broken || muted || !musicBus) return;
      if (!hasOwn.call(MUSIC, musicState)) return;           // 'none'
      if (ac.state !== "running") return;
      const def = MUSIC[musicState];
      const tn = ac.currentTime;
      /* woke up after mute / 'none' / a suspended tab: skip what was missed —
         never play a backlog */
      if (nextBeat < tn - 0.02) nextBeat = tn + 0.05;
      const step = 15 / def.bpm;                             // one 16th
      let guard = 0;
      while (nextBeat < tn + 0.25 && guard++ < 6) {
        def.fn(nextBeat, beatNo % def.len, Math.floor(beatNo / def.len), step);
        beatNo++;
        nextBeat += step;
      }
    } catch (e) { /* */ }
  }

  function music(state) {
    try {
      const s = typeof state === "string" && hasOwn.call(MUSIC, state) ? state : "none";
      if (s !== musicState) { musicState = s; beatNo = 0; mseed = MUSIC_SEED; }
      if (ac) nextBeat = Math.max(nextBeat, ac.currentTime + 0.05);
    } catch (e) { /* */ }
  }

  function setMuted(v) {
    muted = !!v;
    try {
      if (master) {
        const g = muted ? 0 : MASTER_GAIN;
        try {
          master.gain.cancelScheduledValues(ac.currentTime);
          master.gain.setValueAtTime(g, ac.currentTime);
        } catch (e) { /* */ }
        master.gain.value = g;
      }
    } catch (e) { /* */ }
    /* muted: drop the continuous voices so a muted game costs no audio CPU;
       engine()/crowd() rebuild them on the first frame after un-mute */
    if (muted) {
      try { ENG.hold = false; ENG.sp = 0; ENG.bst = 0; ENG.air = 0; ENG.acc = 0; killEngine(); } catch (e) { /* */ }
      try { crowdReset(); killCrowd(); } catch (e) { /* */ }
    }
  }
  function update(dt) { /* scheduler runs on setInterval; nothing needed */ }

  return {
    init, play, music, setMuted, update,
    /* engine voice (speed/boost tracked) */
    engine, engineStop, debug,
    /* crowd bed (excitement tracked) */
    crowd, crowdStop,
    get muted() { return muted; },
    get engineOn() { return ENG.v !== null && ENG.hold; },
    get crowdOn() { return CRW.v !== null && CRW.hold; },
  };
})(RTL.C);
