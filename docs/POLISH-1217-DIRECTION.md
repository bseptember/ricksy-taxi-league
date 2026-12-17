# Polish 12-17 — art direction (one page)

Item: IMIDLALO-GAME-POLISH. Game: Ricksy Taxi League. Written before the build.

## Idea

**"Friday night kasi derby, live on TV, 1994."** The match is a 16-bit football
broadcast: the whole world is drawn into one small pixel buffer (about 430 x 240)
and scaled up by whole numbers, so every pixel on screen is the same size and
perfectly crisp, like a Mega Drive sports cartridge. The stadium is floodlit, the
township glows beyond the stands, and everything the player reads (score bug,
lower-third banners, result card) is a TV graphic that slides, wipes and stamps
like a broadcast package. No painted PNG art: every sprite, texture, letter and
sound is made in code at load.

What makes it this game and no other on the site: minibus taxis rendered as
pre-rotated pixel sprites (48 facings, real headlights and brake lights), the
four-way floodlight shadow under every car and the ball, a packed stand that
bounces on goals, hand-painted ad boards for the fake kasi brands, and
load-shedding kickoffs where the floodlights brown out and the generator kicks
back in.

## Palette (dusk under floodlights, no purple-to-blue)

| Role | Colours |
|---|---|
| Turf | `#2f9e44` / `#27873b` mow bands, `#1c6b33` shade, `#6fd36b` light pools |
| Lines, light | `#f4f1e4` chalk, `#fff3c4` lamp, `#ffd23f` taxi yellow |
| Night / ground | `#0e1420` asphalt, `#1a2333` concrete, `#2a3446` steel, `#5b4636` kasi dust |
| Teams | AMANDLA `#2f8fff` / `#16498f`, IBHOKISI `#ff8a1f` / `#a8480f` |
| TV graphics | ink `#0b0f18`, plate `#141c2b`, paper `#f4f1e4`, red `#e5383b`, green `#3ddc6b` |
| Crowd | yellow, red, white, green, blue, orange scarves on dark seats |

Team identity is never colour alone: the player has a "YOU" chevron, taxis carry
different roof markings, the score bug carries team codes and sides.

## Type

Two bitmap faces drawn in code (no font file is needed to play):
- **Board 5x7** — caps, digits, punctuation; all labels, menus, stats.
- **Derby** — heavy display face built from Board by pixel-smoothing and
  weighting, italic for the wordmark; used for the title, GOAL, FULL TIME,
  countdown and the big score. Always drawn with a hard one-pixel drop and an
  extruded block shadow, never a gradient.

Text is laid out on a UI pixel grid: about 2 CSS px per pixel on phones, 3 on a
laptop, 4 on a 1080p TV, so body text is readable from a sofa.

## Light

Four floodlight masts give each car and the ball a cross of four soft shadows
that close up as the ball lands (it doubles as the height cue). Light pools are
dithered into the turf. Taxis throw a headlight cone and show brake lights.
Load-shedding kickoffs dim the scene in one slow brown-out and one recovery
(never a strobe). The township outside is dark with warm window and fire lights.

## Motion

- Title is live: an AI-vs-AI derby plays behind the wordmark from the first frame.
- Anticipation: countdown digits slam in, taxis rev and shudder on the line.
- Squash and stretch on jumps, landings and ball bounces; recoil kick on the
  camera in the direction of every hard hit; hit-stop on big hits and goals.
- Goals: net bulge, one flash, stand bounce, confetti, scoreboard digit flip,
  lower-third banner with the shot speed.
- Full time: whistle, wipe, score digits land one at a time, verdict stamp,
  stats tick in, REMATCH already focused.
- Reduced motion: no shake, no flash, no zoom punch, cuts instead of slides.

## Sound

Quiet stadium bed (crowd murmur that swells with the action, distant vuvuzela),
taxi engine that follows speed and boost, and a separate synthesized sound for
every action (kick, shot, bounce, wall, jump, flip, land, boost, carry, pad,
demo, respawn, save, goal for, goal against, whistles, countdown, UI move /
confirm / back, result-card slams). Small random pitch change on every repeat.
Nothing plays before the first press; M or the speaker button mutes and it is
remembered.

## Ranked changes

1. Pixel-buffer renderer: one low-resolution canvas, whole-number upscaling,
   capped pixel ratio (also the main speed win on a cheap phone).
2. Code-made taxis (48 pre-rotated facings from a voxel model), rolling ball,
   four-way shadows, headlights; drop the 4.8 MB of PNG art from the download.
3. Stadium: baked turf with mow pattern, wear and light pools; goals with real
   nets; ad boards; four packed stands; floodlight masts; township surround.
4. TV graphics HUD: score bug, clock, boost meter, lower-third banners,
   kickoff card, off-screen ball pointer.
5. Title and menus rebuilt: live title, PLAY focused, two presses to kickoff,
   full arrow / Enter / Back navigation with an obvious focus cursor.
6. Feel pass: squash, recoil, hit-stop, particles with meaning, net bulge.
7. Designed full-time card with one-press rematch.
8. Sound pass: crowd bed, engine wired in, a sound per action.
9. Ways out: Back handling through real history entries written on presses.
10. Access and TV: reduced motion, flash limit, safe areas, Chrome 63 syntax
    and CSS fallbacks, touch targets of 44 px or more.
11. Speed: pooled effects, pre-rendered textures, automatic quality drop,
    full stop when the tab is hidden.

Kept exactly: name, story, rules, physics and balance (sim and AI files are not
touched), scoring, save key and format, copy for brands and banners, the
iMidlalo link, the phone full-screen button.
