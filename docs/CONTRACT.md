# RICKSY TAXI LEAGUE — module contract (all agents read this, nobody edits it)

> **Contract version 2 (polish 1217).** The picture pipeline changed: all art is
> now made in code and drawn into one small pixel buffer. The signatures that
> changed are `RTL.spr`, `RTL.art`, `RTL.render`, `RTL.ui`, `RTL.input` and the
> additions to `RTL.audio`; they are marked **v2** below. Entity shapes, the sim,
> the AI, events, the camera, the save key and the save format are unchanged.

> **Contract version 3 (voice asks, Dec 2026).** Nothing above changed meaning; RELAXED and
> CASUAL play exactly as before.
> - `inp.ease` (set by main while a person drives): the sim uses the `C.EASE` handling
>   numbers. SHARP and NEURAL now set it too.
> - `RTL.ai.think` at SHARP and NEURAL also returns `moveVec` and `ease` (it drives the way
>   a person does, and stands between the ball and its goal when you will get there first).
>   `RTL.ai.TUNE` is the difficulty table, exposed for `tools/handling.js`.
> - `match.feel = {roll, bounce} | null`: how the ball runs on the chosen ground, the same
>   for both sides. `null` is the original ground.
> - `03c_arenas.js` (new, after 03b): `RTL.arenas.thumb(id, w, h)`; it registers the other
>   grounds with `RTL.art.addArena(id, def)`. `RTL.art` also gained `setArena(id)`,
>   `look.theme`, `crowdFrames(style)`, `kit`, `setPaint(id)`, `paint`, and an optional
>   fifth argument to `taxi(team, k, sq, angle, paintId)`.
> - `C.ARENAS`, `C.SKINS`; `RTL.events.paintProgress(skin, stats)`, `paintOpen(id, stats)`;
>   `RTL.input.shapeStick(x, y)`.
> - Save: same `localStorage` key, two new fields `skin` and `arena`. Saves without them
>   load unchanged.

## What this game is
Isometric retro pixel car-soccer (Rocket-League-inspired, 100% original code/art/audio).
You drive a minibus taxi, hit the ball into the opponent's goal. 5:00 match, first to
more goals at 0:00 wins; golden goal in overtime.
Theme: Mzansi taxis play car soccer. Blue = AMANDLA FC (player), Orange = IBHOKISI FC (AI).
South-African flavor: crowd chants "shooo!", minibus taxis, kasi pitch, load-shedding
floodlight flicker on some kickoffs. NO crime/violence themes — keep it family-friendly.

## Fixed conventions (DO NOT DEVIATE)
- No build step, no npm, no framework. Files load in order (see index.html).
- **v2 — language level:** the owner's TV runs Chrome 63 (2017). No `?.`, `??`,
  `catch {}` without a binding, `flat`, `Object.fromEntries`, `globalThis`; in CSS no
  `clamp()`, `min()`/`max()`, `aspect-ratio`, `inset`, flex `gap`, and `env()` only as a
  second declaration after a plain fallback. `test/test-compat.js` enforces this.
- Every js file attaches to ONE global namespace object `RTL` (defined in 01_constants.js):
  `RTL.fx`, `RTL.mathx`, `RTL.spr`, `RTL.render`, `RTL.world`, `RTL.sim`, `RTL.ai`,
  `RTL.events`, `RTL.audio`, `RTL.input`, `RTL.camera`, `RTL.ui`, `RTL.main`.
- Units: 1 world unit = 1 metre. Pitch: X in [0,68], Y in [0,105] (football size).
  Z = height above ground, Z>=0. Goal: at Y=0 and Y=105, mouth X in [30.66,37.34] (6.68m
  wide centered), crossbar Z = 2.44. Ball radius 0.35. Car footprint 4.2 x 1.9 x 1.5.
- Physics at fixed dt = 1/120 s. Rendering interpolated between last two sim states.
- iso projection (02_math.js `RTL.mathx.iso()`): world (x,y,z) -> screen. ONLY the mathx
  version may be used by renderer/sprites/camera modules.
- RNG: every stochastic system takes an `rng` function parameter. The match runs with
  `RTL.mathx.rngFrom(seed)` so replays/tests are deterministic.
- Persistence: ONLY via `RTL.main.save()` / `RTL.main.load()` (localStorage key
  `ricksy_taxi_league_v1`). Modules never touch localStorage directly.
- Audio: ONLY via `RTL.audio.play(name)` / `RTL.audio.music(state)`. Fire-and-forget.
  All audio calls must be wrapped in try/catch inside audio.js (never break gameplay).
- Text/language: English (Latin alphabet) only, everywhere.

## Entity shapes (frozen)
```js
// Car
{ id:'P1'|'AI', team:'blue'|'orange', x,y, z:0, vx,vy, vz,
  heading,            // radians, 0 = +X direction
  angVel,
  boost:0..100,       // starts 34 (RTL.C.START_BOOST)
  boostHeld:false, jumping:false, jumpT:0, airTime:0, canJump:true, canFlip:true,
  flip:{active:false,t:0,dx:0,dy:0}, carrying:false, carryCd:0,
  demo:{active:false,t:0}, respawnT:0, onGround:true, wheelspin:0 }
// Ball
{ x,y, z, vx,vy,vz, spin:0, lastTouch:null /*'P1'|'AI'|null*/, guides:[] }
// Match
{ mode:'free'|'match', score:{blue:0,orange:0}, t:300 /*seconds remaining*/,
  state:'countdown'|'play'|'goal'|'over', stateT, overtime:false, seed, kickoffFor:'blue' }
```

## Module ownership map (files and what they may define)
| File | Owner | May read | Must provide |
|---|---|---|---|
| 01_constants.js | me | — | `RTL`, `RTL.C` (all tunables), version |
| 02_math.js | me | 01 | `RTL.mathx` (vec, iso, rngFrom, clamp, lerp, angles, easing) |
| 03_sprites.js | agent A2 | 01,02 | **v2** `RTL.spr` — the two bitmap fonts and the icon set: `bake()`, `text()`, `measure()`, `icon()` |
| 03b_art.js | agent A2 | 01,02,03 | **v2** `RTL.art` — every picture, baked in code at boot: pitch, township, crowd, ad boards, nets, voxel taxis, the ball |
| 04_audio.js | agent A3 | 01 | `RTL.audio` — init() on first gesture, play(name), music(state), muted |
| 05_world.js | me | 01,02 | pitch geometry, walls, goals, floodlights, crowd seeds, `RTL.world` |
| 06_sim.js | agent A1 | 01,02,05 | `RTL.sim.step(state, inputs, dt, rng)` pure; car/ball/carry/flip/demo physics; goal/wall/bounds events pushed to `state.events` |
| 07_ai.js | agent A3 | 01,02,05,06(types only) | `RTL.ai.think(matchState, cars, ball, difficulty, rng, dt) -> {throttle,steer,boost,jump,shoot,carry,brake}` per tick, stateless |
| 08_events.js | agent A3 | 01,02 | `RTL.events` — pure processors for goal/kickoff/demo/streak; kickoff pose builder |
| 09_render.js | agent A2 | 01,02,03,03b,05 | **v2** `RTL.render.drawScene(ctx, view)` into the low-res buffer; `pickSizes()`; `toScreen()`. Draws NO text |
| 10_input.js | me | 01 | keyboard+mouse+touch+TV remote -> `RTL.input.state` snapshot {throttle,steer,boost,jump,shoot,carry,brake,camToggle...}; **v2** `keyName(e)`, `flush()` |
| 11_camera.js | me | 01,02 | `RTL.camera.update(cam, target, ball, dt)` + cam presets CAR/BALL/TUNNEL |
| 12_ui.js | me | 01,02,03,08,09,10 | **v2** all lettering: score bug, banners, title, sheets, full-time card, touch deck (canvas-drawn on the UI pixel grid; the DOM only holds invisible press areas) |
| 13_main.js | me | all | boot, loop with fixed-dt accumulator, state machine, save/load, match flow |

## Interfaces between agents (call signatures — frozen)
```js
// 06_sim.js (A1)
RTL.sim.step(match, cars, ball, inputs, dt, rng) // mutates cars+ball, advances match
//   inputs: { P1:{throttle:-1..1, steer:-1..1, boost:bool, jump:bool(edge-detected inside),
//            shoot:bool, carry:bool, brake:bool}, AI:{...same} }
//   pushes to match.events: {type:'goal',team,speed}|{type:'kickoff'}|{type:'save'}|
//   {type:'wallbang',x,y}|{type:'demo',victim,by}|{type:'carry',who}|{type:'whistle'}
RTL.sim.kickoff(match, cars, ball) // reset poses per kickoffFor
RTL.sim.shootBall(car, ball)      // used by sim internally; exposed for tests

// 03_sprites.js (A2)  — v2
RTL.spr.bake()                         // idempotent; builds the font + icon atlases
RTL.spr.text(ctx, str, x, y, opts)     // opts: {font:'b'|'d', color, scale(int), align,
                                       //        shadow(colour), alpha, slant}; returns width
RTL.spr.measure(str, font)             // width in font pixels before scale
RTL.spr.icon(ctx, name, x, y, opts)    // 'spkOn','spkOff','pause','cam','bolt','left',
                                       // 'right','up','down','ball','jump','shot','carry','fs'...
RTL.spr.draw() / RTL.spr.shadow()      // kept as no-ops (v1 callers never throw)

// 03b_art.js (A2)  — v2
RTL.art.bake()                         // idempotent; everything below exists afterwards
RTL.art.T                              // textures: pitch, surround, crowd[3], boards,
                                       // boardsGoal[2], net{blue,orange}, ...
RTL.art.taxi(team, k, sq, angle)       // -> shared {cv,sx,sy,w,h,ax,ay}; k = art px per metre
RTL.art.drawBall(ctx, cx, cy, r, M, rot, sq, sy)
RTL.art.ballOrient() / RTL.art.rollBall(M, ax, ay, ang)   // 3x3 orientation of the ball
RTL.art.load(cb) / has() / get()       // v1 loader shape; the PNG art is no longer used

// 04_audio.js (A3)
RTL.audio.init()                       // first user gesture
RTL.audio.play(name, x)                // 'kick','wall','goal','whistle','boost','jump',
                                       // 'demo','save','chant','ui','countdown','coin'
                                       // v2 adds: 'ui_move','ui_ok','ui_back','ui_toggle',
                                       // 'cam','pause','resume','shot','bounce','carry',
                                       // 'carry_drop','flip','land','boost_on','respawn',
                                       // 'pad','pad_big','goal_against','whistle_long',
                                       // 'countdown_go','overtime','win','lose','draw',
                                       // 'score_slam','score_tick','stamp','lights_out',
                                       // 'lights_on'. Unknown names are silent no-ops.
RTL.audio.music(state)                 // 'menu'|'match'|'tense'|'none'
RTL.audio.setMuted(bool); RTL.audio.muted
RTL.audio.engine(dt, {active,speed,boost,boosting,onGround}); RTL.audio.engineStop()
RTL.audio.crowd(dt, {active, excite /*0..1*/}); RTL.audio.crowdStop()   // v2: stadium bed

// 07_ai.js (A3)
RTL.ai.think(match, cars, ball, diff /*0..3*/, rng, dt) -> input object (same shape as P1)

// 08_events.js (A3)
RTL.events.goal(match, team, speed) -> {banner, freezeS, chantLevel}
RTL.events.kickoffPose(match) -> {cars:[{id,x,y,heading}...], ball:{x,y}}
RTL.events.describe(streak) -> string   // 'BANGER!' 'SHOOO!' 'TBAGRA!' style hype text

// 09_render.js (A2)  — v2
RTL.render.drawScene(ctx, view)   // full scene incl. pitch, stands, cars, ball, fx; no text
//   view: { w,h,x0,y0 (play viewport in art px), f (art px per camera px), clip,
//           cam:{ox,oy,zoom,rot,sq}, cars, ball, match, fx[] (pooled: .dead), trail[],
//           guides, pads, time, lightFlicker, q (0..2 quality), rm (reduced motion),
//           juice:{flash,bulge0,bulge1,hype,boardsGoal,ballM,ballSy,car:{P1,AI},attack} }
RTL.render.pickSizes(playW, playH, dpr, fullW, fullH, coarse)
//   -> { pd (device px per art px), artCss, vw, vh (buffer), u (art px per UI px),
//        pixelScale (= pd), cssW, cssH, camDpr }
RTL.render.toScreen(x, y, z, out) // world -> art px, for the last view drawn

// 12_ui.js  — v2 (ctx is pre-scaled to the UI pixel grid by main)
RTL.ui.hud(ctx, view, session, hit)              // view: {L (layout), match, cars, ball, playerCar, cam, time}
RTL.ui.drawMenu(ctx, view, session, hit, which)  // which: 'paused' or the session's screen
//   hit.add(x, y, w, h, action, {id, noFocus})  // main owns focus, press state and actions
RTL.ui.touchOverlay(root, show)                  // builds the invisible DOM press areas

// 10_input.js  — v2 additions
RTL.input.keyName(e)   // e.code, or a name from the bare keyCode a TV remote sends
RTL.input.flush()      // forget latched presses (a menu press never fires in the match)
```

## Non-negotiables
1. NO copied assets/code from robkodev's Retro League. Same *genre mechanics* only.
2. Art: original only. **v2:** all art is made in code at boot (`03b_art.js`); no image
   files are loaded. The older generated PNGs in `public/art/` are unused.
3. All audio Web Audio synthesis, zero files, all calls safe (try/catch inside 04).
4. 60fps on a mid phone: single canvas, no per-frame allocations in hot paths,
   no shadowBlur, object pools for fx particles. **v2:** the buffer is capped at 520K
   pixels, effects shed automatically when frames run long, the game pauses when hidden.
5. Touch-first layout (mobile-first): thumb zones, camera button reachable, safe-area
   insets respected; desktop keyboard/mouse equally first-class.
6. Ball guides (landing marker + trail) ON by default (that's the OG's best feature).
7. Every feature must survive headless sim: tests/test-headless.mjs imports js_parts
   via a tiny loader and runs sim-only scenarios (no canvas, no audio, no DOM).
