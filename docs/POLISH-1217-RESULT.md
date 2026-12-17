# Polish 1217 — result

Item: IMIDLALO-GAME-POLISH, Ricksy Taxi League.
Branch: `claude/upbeat-albattani-moh6vh` (the build environment would not allow
`feat/polish-1217`; it was cut from `origin/develop` at `783d60c`).
Direction: [POLISH-1217-DIRECTION.md](POLISH-1217-DIRECTION.md) — a Friday-night kasi
derby, live on a 1994 television broadcast.

Rules, balance, scoring, difficulty levels, the save key and its seven fields, the
link back to iMidlalo and the phone full-screen button are unchanged. `06_sim.js`,
`07_ai.js`, `08_events.js`, `05_world.js` and `11_camera.js` were not edited.

## Before / after

| Area | Before | After |
|---|---|---|
| Picture | Smooth-scaled generated PNG taxis on a flat pitch, drawn at screen resolution. | One low-res pixel buffer scaled by whole device pixels, so every pixel is the same size on every screen. |
| Art | 4.9 MB of PNGs fetched at start, with string-map sprites as fallback. | Every picture is made in code at boot: voxel taxis lit from 48 angles, a ball that really rolls, pitch, township, stands, boards, nets. |
| World | Pitch on a plain backdrop. | Stadium with a moving crowd, ad boards, floodlight masts, a township with a ring road, street lamps and a taxi rank behind the stands, and mown stripes and worn patches on the grass. |
| Light | Flat. | Night match: floodlight pools on the turf, four floodlight shadows under every taxi and the ball, headlights, and load-shedding as a slow brown-out instead of a hard flicker. |
| First 10 seconds | A "press to start" screen, then a static menu, then setup: three presses. | The title is a live AI-vs-AI match under the wordmark; PLAY MATCH then KICK OFF: two presses. |
| Goal understood | Nothing told you which goal was yours. | A kick-off card says "YOU ARE BLUE / SCORE IN THE ORANGE GOAL", road arrows on the grass point the way, and a YOU tag follows your taxi. |
| Lettering | Press Start 2P web font (12 KB) through `fillText`. | Two bitmap faces drawn in code, a scoreboard face and a heavy display face; no font file. |
| HUD | Text rows in the corners. | A broadcast score bug with team codes, a clock that blinks in the last ten seconds, and a segmented boost meter with a LOW warning. |
| Goal moment | Banner and a chant. | Hit-stop, net bulge, one flash, confetti in the scorer's colours, crowd surge, a slanted lower third with the shot speed, and the score digit dropping into the bug. |
| Feel | Car and ball moved as rigid sprites. | Squash on landing, recoil on shots, ball squash on impact, boost flame and dust, a camera kick on hard shots; all presentation only. |
| Demolition | The player's taxi vanished for three seconds without a word. | A "DEMOLISHED / BACK IN n" tag with wreck smoke, and a "DEMOLITION!" banner when you do it. |
| Sound | 14 effects and three music states. | 41 effects with small pitch changes, a crowd bed that swells with the play, an engine note, and nothing at all before the first press. |
| Mute | Inside settings. | A speaker button on every menu and on pause, remembered in the existing save field. |
| Touch controls | DOM buttons floating over the pitch. | A designed control deck beside (landscape) or under (portrait) the picture; nothing covers the play area, targets are at least 44 px. |
| 774x304 | Buttons and text sat on the pitch. | Picture in the middle, score and stick on the left deck, action keys on the right deck, nothing cut off. |
| Full time | A stats list. | The score slams in, a WIN / LOSE / DRAW stamp lands, stats count up, your career record and last-five form show, and REMATCH has focus. |
| Retry | Back through setup. | REMATCH restarts in one press, well under a second. |
| Back | Browser or phone Back left the site. | Back closes the top view: sheet to title, match to pause, pause to match; one history entry per real press, none written inside `popstate`. |
| TV remote | Needed a keyboard. | Arrows, OK and Back (Escape, Backspace, 10009, 461) reach everything; focus is a yellow slab with a keyline and a chevron; a 5% safe frame on non-touch screens. |
| Old browsers | CSS used `inset`, `gap`, `:focus-visible` and `env()` through custom properties. | Chrome 63 syntax only, with a lint test that fails the suite if newer syntax comes back. |
| Reduced motion | Not read. | Shake, flash, hit-stop, squash and the camera kick are switched off, banners cut in instead of sliding, and particle counts drop to a third. |
| Slow phones | Fixed cost. | The buffer is capped at 520K pixels, effects are pooled and pre-baked, a governor sheds effects in two steps when frames run long, and the loop stops when the tab is hidden. |
| Favicon | An emoji. | A pixel taxi drawn as inline SVG. |

## Checks

| Check | Result |
|---|---|
| `node test/test-headless.js` (physics, AI, match sim) | PASS — 40 / 0 |
| `node test/test-full.js` (fonts, art, render, input, UI, Back, TV remote, save format) | PASS — 63 / 0 |
| `node test/test-audio.js` (every sound, mute, crowd, engine) | PASS — 98 / 0 |
| `node test/test-rl3d.js` (archived 3D build, untouched) | PASS — 12 / 0 |
| `node test/test-compat.js` (Chrome 63 lint, no external hosts, `public/js_parts` in sync) | PASS — 36 / 0; the same test on the old code is 34 / 2 |
| `node --check` on every module | PASS |
| Typecheck | NOT RUN — the repo has no typechecker |
| Build | NOT RUN — there is no build step; `public/js_parts` is a copy and the lint test checks it matches |
| Headless Chromium, 1280x720, 375x812, 812x375, 774x304: title, setup, countdown, play, goal, pause, full time, settings, controls | PASS — no console errors or warnings |
| Three rounds by touch at the three phone sizes: a win, REMATCH, a loss, overtime golden goal, every menu and way out | PASS — save afterwards has the same seven fields |
| Keyboard only at 1280x720: two presses to play, Escape pauses and resumes | PASS |
| Back pressed twice, and three times, during a match | PASS — stays on the same URL, in the game |
| Arrow-key reachability and nothing important in the outer 5% at 1280x720 and 1920x1080 | PASS — in node and in a current Chromium only |
| The owner's TV (Chrome 63) | NOT RUN — only the syntax lint stands in for it |
| A real phone (touch feel, speaker, frame rate, notch, rotation) | NOT RUN |
| Sound by ear | NOT RUN — the sounds are tested as node graphs, nobody has listened to them |
| Reduced motion (emulated `prefers-reduced-motion`) | PASS |
| At most 3 flashes a second | PASS by reading the code (one flash per goal, clock blinks twice a second); not measured with a tool |
| Nothing by colour alone | PASS by review: team codes AMA / IBH, a YOU tag, W / L / D letters, LOW as a word |
| Network: requests on load | PASS — 15 (the page and 14 scripts), no images, no fonts, no other hosts |
| GitHub Actions | none started — every commit message ends with `[skip ci]` |

Bugs fixed test-first: the old CSS and emoji favicon (compat lint fails on the old
code), and "DEMOLISHED" reading as "OEMOLISHEO" in the display face (the letter-shape
test failed before the corner fix).

## Cost on the device (script time and canvas calls, not frame rate)

Measured in headless Chromium at 360x740 with the CPU slowed four times. These are
not phone numbers.

- Draw script time per frame: 2.5 ms on the title, 1.2 ms in play, 1.6 ms during a goal.
- Canvas calls per frame in play: about 80 to 125 `drawImage`, 310 to 370 `fillRect`, 20 to 27 path fills. No WebGL, so no triangles.
- One sim step: 0.024 ms. JS heap: about 10 MB.
- Page open to live title: 0.17 s unthrottled, 0.5 s with the CPU slowed four times.

## Download size

| | Before | After |
|---|---|---|
| Page + scripts, gzip -9 | 68.9 KB | 104.7 KB |
| Images fetched | 4,934 KB (14 PNGs) | 0 |
| Web font | 12.5 KB | 0 |

Extra code: **+35.8 KB compressed** (limit was about 300 KB). The first visit now
fetches about 4.9 MB less.

## What a phone tester should look at first

1. **Frame rate at kick-off and on a goal** on the cheap Android phone. If it drops, note whether the crowd stops moving (the governor's first step) and whether play then runs smoothly.
2. **Pixel evenness.** On a phone with a pixel ratio like 2.625 or 2.75, check that lettering is sharp and no row of pixels looks fatter than its neighbours.
3. **The touch deck.** Stick under the left thumb, BOOST and SHOT held together with the stick, JUMP double-tap; portrait and landscape, and landscape with the address bar showing.
4. **Sound on the phone speaker.** Silent until the first press; crowd bed not harsh; kick, shot and goal clearly different; the speaker button mutes at once and stays muted after a reload.
5. **Back.** In a match, Back pauses, Back again resumes, and a fast double Back must never leave the site; from settings and controls Back returns to the title.
6. **Notch and rounded corners** in landscape, both ways round, and the full-screen button.
7. **Rotate mid-match** and lock/unlock the phone: the game should pause when hidden and come back laid out correctly.
8. **Lose a match on purpose**, then REMATCH: the stamp, the record line and the restart speed.

## Later

- `public/art/*.png` (4.9 MB) and `public/fonts/pressstart2p.woff2` are no longer requested by the game; delete them once it is confirmed that `public/index-2d-archive.html` and the archived 3D build do not need them.
- `og-image.jpg` still shows the old look; it needs a new capture from the live game.
- The save format has no best score and could not change, so the "best" shown at full time is the career record: wins, draws, losses, last-five form and win rate.
- A player who sits still at kick-off is demolished by the AI within two seconds. That is a sim rule and was kept; only the feedback was added. Worth a balance look.
- A TV remote with only arrows, OK and Back can drive, shoot (OK) and boost (hold OK); jump and carry have no remote key. Giving them one means a control decision, so it was left.
- The audio has not been heard by a person; levels on a phone speaker and in mono may need a pass.
- `art.T.pad` is still baked but the renderer now draws boost pads another way; a few kilobytes of dead bake to remove.
- In headless Chromium with the CPU slowed, the governor drops to its lowest step because the raster is in software; that says nothing about a phone.
- The goal banner covers the lower part of the picture for the 2.6 s goal freeze. That is the designed moment, but check it on the 774x304 layout.
