# What I found (RICKSY-FIT-0101)

The walk (`test/fit.browser.mjs`) opens 29 states of every screen at 25 sizes, two of them
also with reduced motion: 783 pictures. It notes where every word, icon and button lands.
On the live code it counted 3057 faults. One broken screen can give many.

## Mended

| Where | What was wrong | Now |
|---|---|---|
| Any phone at 200% | Nothing fitted: cards collapsed to a strip, words on each other, score cut off, almost no pitch to see | Same layout as at 100%, with lettering as large as still fits |
| 568 x 320 sideways, My Taxi | Last row of paint jobs and BACK were off the screen | Taxi on the left, paint jobs and BACK on the right |
| 568 x 320 sideways, result | Buttons lay over the numbers, the record was off the screen | Two columns, all of it visible |
| 689 x 219 sideways (both browser bars) | Result: buttons over the verdict. Help: BACK over the last line | Buttons side by side; BACK beside the lines |
| 320 x 568, How to play | "DRIVE WHERE YOU PUSH" ran off the card | Goes on to a second line |
| 320 x 480, result | Card squeezed beside the sound button, words on each other | Fits; the career record is left out there |
| First kickoff, phones and tablets | The team card lay on your own taxi and its YOU sign | The card sits below the taxi |
| Result with 10 goals or more, every size | "10" and "12" ran into each other | Drawn smaller, apart |
| 10 goals or more during play | Left end of the score cut off (320), YOU on top of AMA (sideways) | Whole score visible; YOU gives way |
| Goal message, 568 x 320 | Who scored and how fast was cut off at both ends | Two lines |
| FREE PLAY and RELAXED buttons, small sideways phones | Words ran out of the button | Fit |
| Large phone or tablet sideways | Camera, pause and full screen were 36 to 37 px | 44 px |
| A click on the sound button on a card | Focus vanished; OK then did nothing | Focus stays where it was |
| Tab to the iMidlalo link, then arrows | Two things looked chosen | One |
| Tab to the full-screen button, then OK | Pressed the menu behind it | Works the full-screen button |
| Match setup | "CONTROLS STYLE" | "CONTROL STYLE" (the only slip in the wording) |
| 689 x 219 sideways, title after winning paint jobs | "2 NEW PAINT JOBS IN MY TAXI!" had no room | "2 NEW PAINT JOBS!" there; the full line everywhere else |

Arrow keys and OK reach every control on every screen, before and after.

## The first 30 seconds, seen as a newcomer

- **Title: clear.** PLAY MATCH is the largest thing, already chosen, and OK starts it.
- **Then two more cards** (pick a ground, match setup) before the ball. Both have a good choice
  ready, so three presses are enough, but nothing says so. "ASSISTED" and "NEURAL" mean little yet.
- **Kickoff: the goal is said once**, "SCORE IN THE ORANGE GOAL", for about three seconds. The
  orange goal is out of the picture then; an arrow on the grass points to it.
- **On a phone nothing tells you to push the stick.** Keyboards and TVs get a line of hints for
  eight seconds; phones get only the words on the buttons. The help is on the title, under CONTROLS.
- **If you press nothing:** in 60 pretend matches per level, on RELAXED and CASUAL (CASUAL is
  the one already chosen) more than half the matches ended without a goal against you. On SHARP and
  NEURAL the first goal came after about 32 and 39 seconds (middle of 60). The unluckiest match
  lost a goal within 3 seconds on every level.

## Seen, not changed

1. **Holding OK too long** on the title can run on through the cards into a match, because
   repeated key signals count as new presses. Read in the code, not tried on a real remote.
2. **A TV remote cannot jump, carry or change camera.** The TV help does not mention these.
3. **Large letters are slightly soft** (RICKSY, the countdown, the big score): they are enlarged
   with smoothing, though `DESIGN.md` says none. One line in `03_sprites.js` would do it.
4. **Pinch to zoom is switched off** on the page. Some people need it.
5. **With a mouse, buttons are about 34 px high.** Only touch screens get 44. Making them larger
   would change the look on computers.
6. A few words need knowing: DEMOS (taxis wrecked), AMA and IBH (the two teams).
