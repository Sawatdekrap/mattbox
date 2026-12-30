# Wobble

A word hunt for a room. The big screen deals a board of letter dice, and everyone drags a finger
from die to die on their phone (diagonals count) to spell words, letting go to submit. When time's
up, the big screen reveals every word found, shortest to longest and building to the longest, with
who found each. Then a podium, and "the ones that got away": the longest words nobody spotted.

It's a port of the standalone [wobble-game](https://github.com/sawatdekrap/wobble-game), in
TypeScript.

The house style that every game shares is in [docs/STYLE.md](../../docs/STYLE.md). This file covers
what is specific to Wobble.

## Where things are

| Path                                    | What                                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------- |
| `src/game/wobble/game.ts`               | The rules: phases, settings, word checks, reveal, results, players. The referee.   |
| `src/game/wobble/messages.ts`           | Types for every message between the game and the pages, both ways (types only)     |
| `src/game/wobble/shared.ts`             | What the rules and pages share: `AVATARS`, `points()`, the shared-word mode labels |
| `src/game/wobble/board.ts`              | Dice sets, board generation, path checks, solver                                   |
| `src/game/wobble/dictionary.ts`         | The DAWG word list (browser-safe); `dictionaryFile.ts` reads it from disk in Node  |
| `src/game/wobble/words.dawg`            | The committed dictionary (~753 KB). Rebuild with `npm run build:dictionary`.       |
| `client/wobble/index.html`, `play.ts`   | Phone page                                                                         |
| `client/wobble/host.html`, `host.ts`    | Big screen                                                                         |
| `client/wobble/common.ts`, `common.css` | Shared: DOM helpers, connection, clock, sound, board drawing, confetti, palette    |
| `client/wobble/phone.css`, `host.css`   | Per-screen styles                                                                  |

The pages import what they need from `common.ts` and `src/game/wobble/shared.ts`, and their message
types from `src/game/wobble/messages.ts`. Phones never import `game.ts`, so they don't bundle the
rules.

## How a session flows

Phases (`game.ts`): **lobby → countdown (3 s) → playing → time's up (3 s) → reveal → results**. From
the results, Play again goes straight to the countdown, and Back to lobby goes back to the lobby.

| Phase     | Big screen                                                                                   | Phone                                                                     |
| --------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Join      | –                                                                                            | Code (hidden when it's in the link), name, "Pick a buddy", Join the game  |
| Lobby     | Wobbling logo, QR and code, players (click one to kick them), settings, Start round, End game       | Your buddy, rule pills, everyone's buddies; the VIP also gets Start round |
| Countdown | Blank dice rattle, 3-2-1 slams in                                                            | The same                                                                  |
| Playing   | Board, big clock, live race of word counts, toasts for long words, End round now, Stop match | Board, current word, score and clock, "My words"                          |
| Time's up | Dice slump, buzzer                                                                           | Board locks and greys, buzzer and buzz                                    |
| Reveal    | Word by word: path lit on the board, finders, running scores. Pause, speed, skip, Stop match | "Eyes on the big screen", and your verdict on each word                   |
| Results   | Podium with crown, the rest, "Together you found X of the Y words", the ones that got away   | Your place, score and longest word; VIP gets Play again / Back to lobby   |

The **VIP** is the longest-standing connected player. They can start rounds, and leave the results
for the lobby, from their phone, so a group can play without touching the big screen. Only the big screen
can cut a round short: **End round now** goes on to the reveal, and **Stop match** throws the round
away and goes to the lobby.

## Rules

- **Board:** 3×3 to 10×10. Up to 16 dice roll a classic 16-dice set, and bigger boards roll as many
  25-dice sets as they need. A Q face is the tile "Qu". The game rolls several candidate boards and
  keeps the one with the most words.
- **Settings** (big screen, lobby only):

  | Setting       | Default         | Options                                                 |
  | ------------- | --------------- | ------------------------------------------------------- |
  | Board size    | 5×5             | 3 to 10                                                 |
  | Timer         | 2 min           | 30 s, 1, 2, 3, 5 or 10 min                              |
  | Shortest word | 3 letters       | 2 to 6                                                  |
  | Shared words  | Everyone scores | Everyone scores, Solo finds double, Shared words cancel |

- **Points:** 3–4 letters 1, 5 letters 2, 6 letters 3, 7 letters 5, 8 letters 11, then +4 per letter.
  A 2-letter word, when allowed, scores 1.
- **Word checks** happen on the big screen's game: a real word, a connected path and long enough.
  Words still in flight at the buzzer count for 800 ms. Different players can each find the same
  word.
- **Reveal order:** by length; within a length, words more players found come first, then
  alphabetically. The reveal's pacing adapts to how many words there are, and the last three are
  given room to land.
- **Results:** sorted by score, then word count. Only equal scores share a place. Rank-1 players win
  a round only if they scored.
- **Players:** up to 24. A phone keeps a private key and rejoins as the same player after sleeping
  or reloading. Away players stay greyed out, and in the lobby they drop off after 90 s. Names are at
  most 16 characters. Buddies are one of 24 emoji, and colours come from 12 player colours.

## Look and feel

**Theme: a toy-box tabletop.** One ultramarine table, bone-white plastic dice. Everything is chunky
and tactile, like a physical toy: dice and buttons have a darker bottom edge as their "side" and
flat, offset drop shadows, never blurred ones.

| Colour    | Hex       | Used for                                                                  |
| --------- | --------- | ------------------------------------------------------------------------- |
| Table     | `#3046e8` | Page background                                                           |
| Deep      | `#1f2fb8` | Board tray, cards, panels, pills                                          |
| Table ink | `#16207a` | Shadows under display text, QR code                                       |
| Bone      | `#fff7e8` | Dice faces, inputs, the current word, toasts (side `#e6cfa6`)             |
| Ink       | `#1d1b3a` | Dark text on light surfaces                                               |
| Sun       | `#ffc93c` | Primary buttons, clock, highlights, the lit reveal path (side `#d99a12`)  |
| Mint      | `#34e0a1` | Accepted words                                                            |
| Tomato    | `#ff5a4e` | Rejected words, the last 10 seconds, armed destructive buttons, "Shared!" |
| Gum       | `#ff5da2` | Selected die when a player has no colour                                  |

- **Type:** Bagel Fat One for display (logo dice, clock, countdown, titles, scores, the code), Baloo 2
  for everything else (600 body, 800 buttons and dice letters).
- **Big screen sizes** scale with the window (`font-size: min(1.15vw, 1.85vh)`, then rem), so it
  reads from the sofa. Phones use px.
- **Dice:** 24% corner radius. A selected die sinks slightly and takes the player's colour. The word
  path is drawn over the dice's shadows but cut away from their faces, so it never covers a letter.
- **Motion** is bouncy (`cubic-bezier(0.34, 1.56, 0.64, 1)`). The logo dice rock, dice rattle in the
  countdown and roll in at the start, and slump at time's up. Good words hop letter by letter, bad
  ones shake, and repeats nudge. Countdown numbers and overlays slam in. Podium blocks rise, and
  confetti falls for winners and 7+ letter finds.
- **Sound** is all synthesised:
  - A pentatonic blip for each die dragged over, so any drag sounds like a tune.
  - A rising arpeggio for a good word, longer for longer words.
  - A buzzer at time's up, ticks in the last 10 seconds, and dings in the reveal that rise with word
    length.
  - A fanfare at the results.

  Phones also buzz, but have no mute button. The big screen's sound pill does both jobs: it asks for
  a click to start sound, and mutes.

- **Voice** is warm, plain and short, for example:
  - "Nobody's here yet. Scan the code to be first in."
  - "Those dice don't connect"
  - "Eyes on the big screen"
  - "The ones that got away"
  - "Nobody scored. Rematch?"

## Input and accessibility

- Dragging uses Pointer Events. A drag starts near a die's centre, and during a drag a die is only
  picked up close to its centre, so cutting past a corner doesn't snag neighbours. Fast swipes are
  filled in so no die is skipped. Sliding back onto the last die undoes it.
- Boards of 7×7 and up can be zoomed with a pinch.
- Big screen keys (host shortcuts): Enter starts. In the reveal, Space pauses, F changes speed and S
  skips. Every one also has a button.
- **Mouse play is left over from the original game.** The big screen and desktop browsers can still
  drag with a mouse and zoom with the wheel, but that isn't supported: players play on phones (see
  [docs/STYLE.md](../../docs/STYLE.md)). Don't build on it. Removing it is fine.
- Reduced motion turns off the rattle, roll-in, path drawing, confetti and the reveal whoosh. Sounds
  still play.
- Radio groups for settings and buddies, live regions for the current word and overlays, and visible
  3 px focus outlines.

## Rules for changes

- **Messages are typed on both sides.** A new or changed message goes in
  `src/game/wobble/messages.ts`, and both `game.ts` and the pages pick it up from there. The game
  still checks every field a page sends: it sees them as `Unchecked<…>`, all `unknown`.
- **Constants both sides need live in `shared.ts`**, never copied into the pages. Keep it free of
  the rules, since phones bundle it.
- **Player text never goes into `innerHTML` unescaped.** Use `esc()` from `common.ts` or
  `textContent`. Buddies and colours are interpolated unescaped only because the game accepts just
  its own emoji and assigns colours itself. Keep it that way.
- **The game is the referee.** Phones pre-check words only to save a round trip. Every rule lives in
  `src/game/wobble/`.
- **`pid` means two things.** In `hello` and `you` it's the phone's private rejoin key; in `found`,
  `kick` and `state` it's the public id. Never broadcast the key: a test guards this.
- **The board stays hidden** (`tiles: null`) during the countdown.
- **Destructive big-screen buttons take two clicks** within 3 seconds ("Click again to end").
- **Reduced motion and audio unlock** each have a CSS side and a JS side. Change both together.
- **After changing the word lists** (`EXTRA_WORDS`), run `npm run build:dictionary` and commit
  `words.dawg`. A test fails while it's out of date. Fuse checks words against the same
  dictionary and sorts its prompts by it, so try Fuse too.
- **Game rules must run in browsers.** The big screen runs `game.ts` itself when playing peer to
  peer, and `src/game/browserSafe.test.ts` enforces this.
