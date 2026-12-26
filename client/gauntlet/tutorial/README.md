# Gauntlet tutorials

How every Gauntlet minigame teaches itself, and how to build a tutorial for a new one. Whack-a-Mole
(`moles.ts`) is a good example to start from. **Every minigame has a tutorial built this way, and any
added from now on needs one too.**

## What a tutorial is

- **When:** with the lobby's **Tutorials** switch on, the first time a minigame comes up in a party,
  its round starts by announcing it: the intro's screen, saying a tutorial is coming up. Then comes the
  tutorial, then the usual intro with its countdown, and the round itself. The switch covers every
  minigame.
- **Skipping:** a quiet Skip button in the top right corner votes to skip. Once every connected player in
  the match has voted, it goes straight to the intro. The big screen shows the votes.
- **Where:** on the phones. The big screen says "Look at your phone!".
- **What:** the real minigame, playing a scripted plan on a clock the script controls, with drawn
  hands playing it. Everything but what matters is dimmed, and a card says what to do.

## Rules

These are decided. Keep to them so that every tutorial looks and sounds the same.

1. **One tutorial for each minigame, the same in every round.** Never vary it by level.
2. **Cover every part of the game:** each thing you do, and each thing that scores or costs you,
   including things that only turn up in later rounds. Whack-a-Mole shows bombs, though they start in
   round 8.
3. **Leave out what is only difficulty,** such as fake-outs, disguises, swerves, leaks or more speed.
   Players find those out for themselves.
4. **Never mention the bar** or what it takes to survive. The intro and the big screen show it.
5. **Use the real minigame's graphics.** Never redraw them, and never fake a result: the drawn hand
   really plays it.
6. **Use only the shared hands, spotlights, cross and card.** No art or styles for one tutorial. If
   something is missing, add it to the shared files, and to the gallery, for all of them.
7. **Keep it short:** two to four steps, one idea each, about 12 seconds in all and 15 at most, not counting reading time (see
   "Building one").
   Order them as: the main thing to do, then what makes it harder, then what not to do.
8. **Words:** the title is what to do, in four words or so, starting with a verb where it can ("Tap
   the moles", "Be quick", "Don't tap these"). The text is one short line on why ("Each one is a
   point"). Plain words, sentence case, no exclamation marks and no full stop at the end.
9. **Showing a mistake is fine** when that's the lesson, as in "Be quick", where the hand is too slow.
   For things not to touch, use a `dont` spotlight and have the hand do the right thing instead.

`script.test.ts` checks what it can of these for every tutorial, without being told about new ones.

## Hands

See them all moving at <http://localhost:5173/gauntlet/gestures.html>. The same marks always mean the
same thing: a **yellow disc** is a finger touching the screen, a **ring spreading out** is a tap
landing, a **ring filling up** is a finger staying put, and a **yellow line** is where a finger has been.

| To show | Use | Looks like |
| --- | --- | --- |
| A tap | `tap(on, at)` | The finger dips and a ring spreads out |
| Fast taps | `tapFast(on, at, count)` | Quick dips, with rings overlapping |
| Left, right, left, right | `tapSides(left, right, at, count)` | A hand on each side. Light up each half with a `box` spotlight on `half('left')` or `half('right')`, starting further down, as in `half('left', 0.25)`, to leave room for the card |
| Picking a side | `tap(half('left'), at)` | One hand that moves to the right side, so it doesn't look like you must alternate |
| Press and hold | `hold(on, down, up)` | The finger stays down while a ring fills, then lifts |
| Drag and drop | `drag([from, to], down, up)` | The finger stays down and leaves a line, with an arrow |
| Drawing a shape | `drag(pathInDrawing(...), down, up)` | The same, along the shape |
| A swipe | `swipe(from, to, at)` | A quick flick, with a tail that fades |
| A pinch | Gallery only | No minigame pinches. To use it, first make `player.ts` send its two touches |

Times are in ms from the start of the step. Each also takes `{ from, until, side }`: when the hand
sets out, when it leaves, and which hand it is. A hand goes straight on from one touch to the next.

`on` is an anchor (`anchors.ts`), which finds a place in the running game every frame:
`onElement(selector)`, `inDrawing(svgSelector, x, y, radius)` or, for a rectangle,
`boxInDrawing(svgSelector, x, y, width, height)` in an SVG's own units, `inStage(x, y)` in
shares of the play area, or `half(side)`. `around(...)` makes one box of several. Never use fixed
pixels, as phones differ. Once a finger lands, its anchors are fixed until the step ends, so a drag may start on the thing it moves.

## Building one

Say the minigame's id is `tiles`. TypeScript flags a minigame with no words or no script.

1. **Read the minigame:** its row in the main README, its plan in `src/game/gauntlet/`, and its runner
   in `client/gauntlet/games/`. List every action and everything that scores or costs. Add what
   to cover to the table below.
2. **Let its runner take a plan,** as `runMoles` does, so the script decides what happens:
   `runTiles(ctx, plan: TilesPlan = tilesPlan(ctx.seed, ctx.level))`. Change nothing else about how
   it plays.
3. **Write the words** and each step's length in `TUTORIALS` in `src/game/gauntlet/tutorials.ts`. Every
   step starts with an extra second (`READ_MS`) when nothing happens, so there's time to read. It's added for
   you: lengths, and every time in a script, start after it. The
   server uses the lengths, so this file must stay free of DOM code.
4. **Write the script** in `client/gauntlet/tutorial/tiles.ts`, and add it to `SCRIPTS` in `index.ts`.
   For each step id it gives:
   - `clock`: `[time in the step, time on the game's clock]` pairs. Level pairs hold the game still
     while people read. It must start at 0, end at the step's length, and pick up where the last step
     left off.
   - `spots`: what to light up and when, as `do` (yellow) or `dont` (red, with a cross). The card
     puts itself beside them as the step starts. If something will turn up or move later in the
     step, add `keepClear(place, stepMs)`, which never lights but keeps the card away from there.
   - `hand`: the touches.
5. **Watch it** at <http://localhost:5173/gauntlet/tutorial.html?game=tiles>. It only needs
   `npm run dev:client`. Pause, slow it down, scrub, and try every phone size.
6. **Check it** (below), then show it to whoever asked for it before calling it done.

### Things to watch for

- **Holding the clock only holds what reads `ctx.now()`.** CSS animations, `setTimeout` and
  `performance.now()` keep going (Goalkeeper's dive and Birdwatching's glide use the last). Hold the
  clock when nothing like that is under way.
- **Reading time holds the clock too,** at the start of every step, so end each step with nothing under
  way that doesn't read `ctx.now()`.
- **The skip button** has the top right corner. A card that has to go up over the title bar gets
  narrower to miss it, so check its words still fit.
- **The round never ends by itself:** `ctx.endsAt` is days away. Red Light is the exception. It works
  out its own length, so keep its clock under 10 seconds.
- **`ctx.level` is 0,** so a runner that checks the level for its looks shows its easy side. The
  minigame's own "Need" or "Goal" label shows the first round's bar. Leave it be, but don't light it up.
- **Jumping to a step in the preview** skips the touches before it, so scores can differ from a full
  run. Judge it from the start.
- **Capturing a pointer** in a runner must go through `capture()` in `games/context.ts`. Browsers
  refuse `setPointerCapture` for drawn fingers.
- **Sounds and buzzes are real,** and every phone in the room makes them at once.

### Done means

- It keeps every rule above, and reads well at normal speed on the smallest phone in the preview.
- The card never covers what's lit up, and nothing lit up is cut off.
- The hand's touches really do what the words say: check the score on screen at the end.
- `npm run typecheck` and `npm test` pass. If a tap must hit something at a certain moment,
  add a test like `moles.test.ts`.
- You've seen it in a real match: open `host.html` with `npm run dev` running too, pick only that
  minigame, and start.

To check it from a script, open the preview at a phone's width (under 700px). It plays full screen,
and `window.tutorial` has `seek(ms)`, `at()` and `setSpeed(speed)`.

## What each one covers

If a minigame's rules change, change its tutorial and its row here. Add a row for a new one.

| Id | Minigame | Hands | Cover |
| --- | --- | --- | --- |
| `countdown` | Zero In | Tap | Watch the timer, look out for jumps, keep counting once it vanishes, tap at zero |
| `split` | Slice | Drag, tap | See the share, drag each dot so the line cuts it off, lock it in |
| `tiles` | Tile Dash | Fast taps | Tap the dark tile in the bottom row, go fast, tap both when a row has two, a wrong tap freezes you |
| `moles` | Whack-a-Mole | Tap | Tap moles, be quick, don't tap bunnies, gnomes or bombs |
| `candy` | Candy Jar | Fast taps | Tap fast to fill it, stop while the lid is shut, stop at 100 as extra candy spills and costs time |
| `count` | Head Count | Tap | Count the shapes, big and small, before they vanish, type how many, press the tick, get as close as you can |
| `maths` | Quick Maths | Tap | Type the answer, press the tick for a point and go on to the next, a wrong answer locks the keypad |
| `quickdraw` | Quick Draw | Tap | Wait for "DRAW!", firing early costs time and jams your gun, tap at once |
| `cups` | Cup Shuffle | Tap | See the ball, follow its cup, tap the cup it's under, you only get one guess |
| `balloon` | Balloon Pump | Left and right | Tap left, right, left, right, go fast, the same side twice stalls both pumps |
| `packing` | Pack It | Drag, tap | Drag boxes into the crate, tap one to turn it, fill it and the next crate comes |
| `trace` | Trace It | Draw | Remember the shape, it vanishes when you start, draw it in one go and lift to finish, match its place and size |
| `chess` | Chess Sweep | Tap | Take a piece that glows green, every move must take one, getting stuck starts it again, clear the board and the next comes |
| `darts` | Dart Wheel | Tap | Tap to throw, each dart that sticks is a point, hitting a pin or a dart stuns you, fill the wheel for the next |
| `redlight` | Red Light | Hold | Hold to run on green, every metre counts, let go on red, moving on red gets you caught |
| `keeper` | Goalkeeper | One hand, picking a side | Tap a side to dive one place that way, be there when the ball lands, tap twice to cross the goal |
| `birds` | Birdwatching | Drag, tap | Drag to look around, turn the focus ring until it's sharp, press the shutter, each bird only counts once |
| `pizza` | Pizza Maker | Tap | Read the order, tap each topping it lists, twice for 2×, finish it for a point, a wrong or extra one bins the pizza |

## Building several at once

When adding several minigames, each tutorial is its own file, so separate sessions can each take one
on their own branch, one minigame to a branch. They only share a line or two in `TUTORIALS` and
`SCRIPTS`: keep both in the order of `MINIGAME_IDS`, and when merging keep both sides. Need to change
a shared file (`player.ts`, `gestures.ts`, `gestureLayer.ts`, `script.ts`, `anchors.ts`, or the CSS)?
Do that on its own branch first, and check the tutorials that already exist still look right.

A prompt that's enough to start one:

> Build the Gauntlet tutorial for <title> (`<id>`). Follow client/gauntlet/tutorial/README.md.

## Files

| File | What it has |
| --- | --- |
| `src/game/gauntlet/tutorials.ts` | Every tutorial's words and lengths. Shared with the server |
| `index.ts`, `moles.ts` and the rest named by id | The scripts |
| `script.ts` | The shape of a script, and its timing |
| `gestures.ts` | The hand gestures, as sums |
| `gestureLayer.ts`, `gestures.css`, `art.ts` | How the hands and marks are drawn |
| `hand.ts` | The hand itself. Slapdash's intros use it and `gestures.ts` too |
| `anchors.ts` | Pointing at things in the game |
| `player.ts`, `tutorial.css` | Plays a script on a phone: clock, dimming, card, and real touches |
| `preview.ts`, `gallery.ts` | The two dev-only pages. Never built or deployed |

The server's side is the `tutorial` phase in `src/game/gauntlet/game.ts`.
