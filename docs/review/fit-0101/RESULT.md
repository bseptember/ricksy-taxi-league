# Result (RICKSY-FIT-0101)

**Nothing found cut off, overlapping or out of reach any more.** The walk over 783 screens
counted 3057 faults on the live game and 0 now. Not pushed, not deployed.

## What changed for a player

- At 200% a phone now shows the whole game; before, it could not be used.
- Small phones held sideways: My Taxi, the result and the help now fit on the screen.
- At the first kickoff the team card no longer lies on your own taxi.
- Scores of 10 and more are readable, and the goal message is no longer cut off.
- Keys and TV remote: focus no longer gets lost, and only one thing looks chosen.
- One wording slip: "CONTROLS STYLE" is now "CONTROL STYLE". At 689 x 219 only, the
  title says "2 NEW PAINT JOBS!" without "IN MY TAXI", for lack of room.

Speed, rules, scoring, controls, the computer player, the pitch and the taxis are not touched.
Only `12_ui.js` (the lettering) and `13_main.js` (sizes and menu focus) changed.
`wrangler.jsonc` and `package.json` are as they were.

## Prices to know about

- At 200% the letters are as large as fits, so on a phone not twice as large.
- On the very smallest screens (320 x 480, and 689 x 219 with both browser bars showing) the
  result card leaves out the career record. The title screen still shows it in the moving line.

## Tests

- `npm test`: 11 of 11 suites before and after. 16 new checks in `test/test-screens.js`;
  7 of them fail on the old code.
- `test/fit.browser.mjs` is the new walk. It needs a browser, so `npm test` does not run it. The
  first lines of the file say how. 25 sizes, text at 200%, reduced motion, arrow keys and OK, a TV.
- The two counts are not from exactly the same version of the walk: after the count on the live
  game I moved a few scenes past the opening YOU sign and made the walk faster.

## Not tried

No real phone, TV or Chrome 63. The TV was a browser that says it is a TV. The code passes the
project's own check for Chrome 63. 200% was tried as a zoomed page; a phone's own "larger text"
setting may act differently.

## A person may decide

Details are in `FINDINGS.md`. The three that matter most:

1. On a phone nothing tells a newcomer to push the stick. A short hint at the first kickoff, like
   keyboards and TVs already get, would do it.
2. Holding OK too long on the title may run on into a match.
3. Pinch to zoom is switched off on the page.

Pictures: `before/` and `after/`, same names in both.
