# Ricksy Taxi League

Retro pixel isometric car-soccer, Mzansi style. Drive a minibus taxi, carry the
ball on the roof, bang goals in the 5-minute kasi derby. It is presented as a
Friday-night match on a 16-bit television broadcast: score bug, lower thirds,
a crowd that reacts.
**Live at [ricksytaxi.imidlalo.co.za](https://ricksytaxi.imidlalo.co.za)** — part of the
[iMidlalo](https://imidlalo.co.za) arcade.

100% original code, pixel art and audio. Inspired by the car-soccer genre
(Rocket League, and robkodev's itch.io Retro League for the assisted-control
idea) — no assets or code copied from either.

## Play

| Action | Desktop | Mobile |
|---|---|---|
| Drive | W/S or Up/Down | left stick |
| Steer | A/D or Left/Right | left stick |
| Jump / double-jump / flip | SPACE (tap, tap again) | JUMP button |
| Boost | SHIFT or Left Mouse | BOOST button |
| Shoot | F | SHOT button |
| Carry the ball | C (hold) | CARRY button |
| **Camera: CAR / BALL / TUNNEL** | **B** | CAM button |
| Pause | P or ESC | pause button |

TV remote: arrows drive and move through menus, OK (Enter) shoots on the press and
boosts while held, Back pauses. Back (browser, phone or remote) always closes the
view on top and never leaves the site.

Grounds (picked before a match): KASI NIGHT, KAROO DUST, BEACH BASH and RANK ROOF.
The ball runs a little differently on each, the same for both sides.
MY TAXI holds nine paint jobs: three free, six earned by matches won or goals scored.

Match: 5:00, AMANDLA FC (you, blue) vs IBHOKISI FC (AI, orange) in four
difficulties — RELAXED, CASUAL, SHARP, NEURAL. Golden goal in overtime.
Free Play mode for an open pitch.

## Tech

- Zero build step, zero npm, zero asset files loaded. 15 plain script modules in
  `js_parts/`, loaded in order by `public/index.html`, one shared `RTL` namespace.
  The code stays inside what Chrome 63 understands (the owner's TV).
- Fixed-timestep simulation (120 Hz) + rAF rendering with camera damping.
- The whole picture is drawn into one small pixel buffer and scaled up by whole
  device pixels. Every picture is made in code at boot (`03b_art.js`): the pitch,
  the township, the crowd, the ad boards, the voxel taxis, the rolling ball.
- Lettering is two bitmap fonts drawn in code (`03_sprites.js`); no web font.
- All audio is Web Audio synthesis (41 sounds, a crowd bed, an engine, generative
  music states). Nothing sounds before the first press.
- Deterministic matches via seeded mulberry32 RNG — the headless harness replays them.
- No backend, no tracking, no external requests at runtime.

## Dev

```bash
# serve public/ on any static server, e.g.
cd public && python -m http.server 8124

# run all tests (node, no browser needed)
npm test                    # all of test/test-*.js, same as CI
node test/test-headless.js   # physics/AI/match sim: 40 tests
node test/test-full.js       # fonts/art/render/input/UI/Back/TV remote: 60 tests
node test/test-audio.js      # every sound, mute, crowd, engine: 98 tests
node test/test-rl3d.js       # archived 3D build: 12 tests
node test/test-compat.js     # Chrome 63 lint, no external hosts, public/ in sync
```

After editing `js_parts/*.js`, copy to `public/js_parts/` (deploy serves `public/`).

## Deploy

Cloudflare Worker static assets, custom domain in `wrangler.jsonc`:

```bash
node C:/Projects/imidlalo-website/node_modules/wrangler/bin/wrangler.js deploy
```

## Docs

- [DESIGN.md](DESIGN.md) — game design: feel, mechanics, theme, tuning tables.
- [docs/POLISH-1217-DIRECTION.md](docs/POLISH-1217-DIRECTION.md) — the art direction.
- [docs/POLISH-1217-RESULT.md](docs/POLISH-1217-RESULT.md) — what the polish pass changed and what was checked.
- [AGENTS.md](AGENTS.md) — operating manual for AI assistants working in this repo.
- [docs/CONTRACT.md](docs/CONTRACT.md) — frozen module contract (entity shapes, APIs).
